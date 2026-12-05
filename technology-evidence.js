"use strict";

const crypto = require("node:crypto");
const express = require("express");
const B = require("./practical-skills/activity-blocks");
const { currentDocumentCheck } = require("./practical-skills/document-verification");

const PATH = "/integrations/mcp/technology-evidence";
const hash = (value) => crypto.createHash("sha256").update(value).digest("base64url");
const opaque = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const equal = (a, b) => opaque(a) && opaque(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const iso = (value) => {
    if (!value) return null;
    if (typeof value === "string" && !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return null;
    const time = new Date(value);
    return Number.isNaN(time.getTime()) ? null : time.toISOString();
};
const capabilities = () => ({ activityRecords: true, resources: false, actualActivityDates: false,
    historical: false, termFiltering: false, classFiltering: false });
const unavailable = (warning) => ({ source: "DTECH-HUB", availability: "unavailable", capabilities: capabilities(),
    dateFilterBasis: [], records: null, pagination: null, warnings: [warning] });

function validInput(body, domain) {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => !["email", "kind", "year", "term", "discipline", "class", "offset", "limit"].includes(key))) return false;
    if (typeof body.email !== "string" || body.email.length > 254 ||
        !/^[^\s@]+@[^\s@]+$/.test(body.email) || body.email !== body.email.toLowerCase() ||
        body.email.split("@")[1] !== domain || !["reviews", "tracker"].includes(body.kind) ||
        !Number.isInteger(body.year) || body.year < 2000 || body.year > 2100 ||
        !Number.isInteger(body.offset) || body.offset < 0 || body.offset > 100000 ||
        !Number.isInteger(body.limit) || body.limit < 1 || body.limit > 100) return false;
    if (body.term !== undefined && (!Number.isInteger(body.term) || body.term < 1 || body.term > 4)) return false;
    return [["discipline", 40], ["class", 100]].every(([key, max]) => body[key] === undefined ||
        (typeof body[key] === "string" && body[key].trim() === body[key] && body[key].length > 0 && body[key].length <= max));
}

function currentTeacherReview(check, progress, content, submission) {
    const index = Number(check.activity_index), activity = content?.activities?.[index], worksheet = content?.worksheets?.[index];
    if (check.method !== "teacher" || !check.reviewed_by || content?.deletedAt || !worksheet || worksheet.hidden ||
        worksheet.mergedInto !== undefined || !activity ||
        ![B.GOOGLE_DRAWING_POLICY, B.BLUEPRINT_REVIEW_POLICY].includes(activity.documentCheck) ||
        check.policy !== activity.documentCheck || typeof check.passed !== "boolean" || !iso(check.checked_at)) return false;
    const block = B.reviewLinkBlock(activity);
    const key = B.documentLinkKey(B.savedAnswers(activity, index, progress?.responses || {})[block?.id]);
    return currentDocumentCheck(check, { documentKey: key, policy: activity.documentCheck, startedAt: progress?.started_at,
        submittedAt: submission?.document_key === key ? submission.submitted_at : null });
}

function createEvidenceReader({ pool, origin = "https://dtech-hub2.onrender.com", getDefaultContent, filterActivities = (rows) => rows }) {
    const base = new URL(origin);
    if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
        throw new Error("HUB_PUBLIC_URL must be an HTTPS application origin.");
    }
    const common = (id, kind, title, url) => ({ id, kind, title, classCode: null, yearGroup: null, discipline: "DTECH",
        status: "", summary: "", term: null, activityDate: null, plannedDate: null, submittedAt: null, reviewedAt: null,
        submissionRange: null, counts: [], url: base.origin + url });
    async function table(name) {
        return Boolean((await pool.query("SELECT to_regclass($1) AS source_table", [name])).rows[0]?.source_table);
    }
    async function reviews(args) {
        if (!await table("practical_skills_document_checks")) return unavailable("Teacher Review storage is unavailable; no review result can be inferred.");
        const hasSubmissions = await table("practical_skills_submissions");
        const checks = (await pool.query(`SELECT c.kit_id,c.activity_index,c.document_key,c.policy,c.passed,c.method,c.reviewed_by,c.checked_at,
                p.responses,p.started_at,k.content,
                ${hasSubmissions ? "s.document_key AS submitted_key,s.submitted_at" : "NULL AS submitted_key,NULL AS submitted_at"}
            FROM practical_skills_document_checks c
            LEFT JOIN practical_skills_progress p ON p.student_email=c.student_email AND p.kit_id=c.kit_id
            LEFT JOIN practical_skills_kit_content k ON k.kit_id=c.kit_id
            ${hasSubmissions ? `LEFT JOIN practical_skills_submissions s ON s.student_email=c.student_email
                AND s.kit_id=c.kit_id AND s.activity_index=c.activity_index AND s.document_key=c.document_key` : ""}
            WHERE c.method='teacher' AND c.checked_at >= $1::timestamptz AND c.checked_at < $2::timestamptz
            ORDER BY c.kit_id,c.activity_index,c.checked_at`,
        [`${args.year}-01-01T00:00:00+13:00`, `${args.year + 1}-01-01T00:00:00+13:00`])).rows;
        const groups = new Map();
        for (const check of checks) {
            const content = B.withFilesFoldersLinks(check.content || getDefaultContent(check.kit_id), check.kit_id);
            if (!currentTeacherReview(check, check, content,
                check.submitted_key ? { document_key: check.submitted_key, submitted_at: check.submitted_at } : null)) continue;
            const id = `dtech:review:${check.kit_id}:${check.activity_index}:${args.year}`;
            if (!groups.has(id)) {
                groups.set(id, common(id, "teacher-reviewed-outcome",
                    String(content.worksheets[check.activity_index].activity || `Activity ${Number(check.activity_index) + 1}`),
                    "/practical-skills/teacher-results.html?kit=" + encodeURIComponent(check.kit_id)));
                Object.assign(groups.get(id), { status: "Teacher document review",
                    counts: [{ status: "passed=true", count: 0 }, { status: "passed=false", count: 0 }] });
            }
            const item = groups.get(id);
            item.counts[check.passed ? 0 : 1].count++;
            const reviewed = iso(check.checked_at);
            if (!item.reviewedAt || reviewed > item.reviewedAt) item.reviewedAt = reviewed;
        }
        for (const item of groups.values()) item.summary =
            `${item.counts[0].count} current teacher-confirmed document checks; ${item.counts[1].count} not confirmed. This is not a whole-project completion or grade.`;
        return finish(args, [...groups.values()], ["reviewedAt"],
            ["Review dates filter the retained checks, not when the class did the activity. Only the latest saved check is retained; this is not a complete historical archive.",
                "Class/cohort and activity dates are not recorded on these checks. Whole-project or team readiness is not inferred.",
                ...(!hasSubmissions ? ["Submission storage is missing; blueprint reviews could not be verified and are excluded."] : [])]);
    }
    async function tracker(args) {
        if (!await table("project_interests")) return unavailable("Student Work Tracker storage is unavailable.");
        const model = require("./student-work-tracker-model");
        const activities = filterActivities((await pool.query(`SELECT a.* FROM activities a
            LEFT JOIN activity_hub_visibility v ON v.activity_id=a.id::text AND v.hub_name=$1
            WHERE COALESCE(v.is_visible,TRUE)=TRUE`, ["DTECH-HUB"])).rows);
        const interests = (await pool.query(`SELECT project_id,student_email,evidence_steps,template_copies,
            standard_1,standard_2,digital_media_type FROM project_interests`)).rows;
        const internal = model.buildRecords({ activities, interests, courseByEmail: new Map(), emailToName: new Map(), origin: base.origin });
        const undated = internal.filter((record) => !iso(record.submittedAt));
        const dated = internal.filter((record) => {
            const submitted = iso(record.submittedAt);
            return submitted && Number(new Intl.DateTimeFormat("en", { timeZone: "Pacific/Auckland", year: "numeric" })
                .format(new Date(submitted))) === args.year;
        });
        const groups = model.aggregate([...dated, ...undated]);
        const records = groups.map((group) => {
            const id = "dtech:tracker:" + hash(JSON.stringify([group.activityId, group.taskTopic, args.year]));
            const item = common(id, "tracker-summary", group.activityName + " - " + group.taskTopic,
                "/teacher-student-work-task.html?task=" + encodeURIComponent(group.taskTopic));
            Object.assign(item, { status: "Task List completion and submission flags",
                summary: "Task List acknowledgement is completion authority; submission is a separate flag. Undated records have no verified publication year.",
                counts: Object.entries(group.counts).filter(([field]) => field !== "evidenceLinked")
                    .flatMap(([field, values]) => Object.entries(values).map(([value, count]) => ({ status: field + "=" + value, count }))),
                submittedAt: group.submissionRange?.to || null, submissionRange: group.submissionRange || null });
            return item;
        });
        return finish(args, records, ["submittedAt"], ["The year filter uses recorded submission dates only. Undated work is included for review; its activity year is unverified.",
            "Current directories are not used to invent historical classes. Activity dates and terms are unknown.",
            "Evidence-link subtotals are omitted because current course-specific tool requirements are not historical evidence."]);
    }
    function finish(args, records, basis, warnings) {
        records.sort((a, b) => a.id.localeCompare(b.id));
        return { source: "DTECH-HUB", availability: "partial", capabilities: capabilities(), dateFilterBasis: basis,
            records: records.slice(args.offset, args.offset + args.limit),
            pagination: { offset: args.offset, limit: args.limit, total: records.length,
                hasMore: args.offset + args.limit < records.length }, warnings };
    }
    return async (args) => {
        if (args.term || args.class) return unavailable("This source does not retain historical class membership or activity terms; the requested class/term filter cannot be applied.");
        if (args.discipline && args.discipline.toUpperCase() !== "DTECH") return unavailable("This source cannot separate the requested discipline from DTECH without guessing.");
        return args.kind === "reviews" ? reviews(args) : tracker(args);
    };
}

function registerTechnologyEvidence(app, { pool, env = process.env, schoolDomain, authorize, read }) {
    const reader = read || createEvidenceReader({ pool, origin: env.HUB_PUBLIC_URL, getDefaultContent: () => null });
    let active = 0, requests = 0, minute = 0;
    app.post(PATH, express.raw({ type: "application/json", limit: "8kb" }), async (req, res) => {
        res.set("Cache-Control", "no-store");
        const now = Date.now();
        const key = env.TECHNOLOGY_EVIDENCE_BRIDGE_KEY;
        if (!opaque(key)) return res.status(503).json({ error: "The read-only evidence bridge is not configured." });
        const time = req.get("x-whs-mcp-time"), digest = req.get("x-whs-mcp-digest"), signature = req.get("x-whs-mcp-signature");
        const expected = crypto.createHmac("sha256", key).update(time + "\nPOST\n" + PATH + "\n" + digest).digest("base64url");
        if (req.originalUrl !== PATH || !/^\d{13}$/.test(time || "") || Math.abs(now - Number(time)) > 60000 ||
            !Buffer.isBuffer(req.body) || !equal(digest, hash(req.body)) || !equal(signature, expected)) {
            return res.status(401).json({ error: "Invalid signed evidence request." });
        }
        let body;
        try { body = JSON.parse(req.body.toString("utf8")); }
        catch { return res.status(400).json({ error: "Invalid evidence JSON." }); }
        if (!validInput(body, schoolDomain)) return res.status(400).json({ error: "Invalid evidence query." });
        const period = Math.floor(now / 60000);
        if (period !== minute) { minute = period; requests = 0; }
        if (++requests > 120 || active >= 2) return res.status(429).json({ error: "Evidence read limit exceeded." });
        active++;
        try {
            if (!await authorize(body.email, body.kind)) return res.status(403).json({ error: "Current source HUB permission is required." });
            return res.json(await reader(body));
        } catch (error) {
            console.error("[technology-evidence] Read failed:", error.code || error.name);
            return res.status(503).json(unavailable("The source or its authorisation could not be read. This is not evidence of no activity."));
        } finally { active--; }
    });
    app.use(PATH, (error, req, res, next) => {
        if (!error) return next();
        console.error("[technology-evidence] Request rejected:", error.type || error.name);
        return res.status(error.type === "entity.too.large" ? 413 : 400).json({ error: "The signed evidence request could not be processed." });
    });
}

module.exports = { PATH, validInput, currentTeacherReview, createEvidenceReader, registerTechnologyEvidence };

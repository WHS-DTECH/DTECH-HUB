"use strict";
const B = require("./activity-blocks");
const { PASSAGES, checkPassage } = require("./passage-check");
const mammoth = require("mammoth");
const DRAWING_POLICY = B.GOOGLE_DRAWING_POLICY;
const BLUEPRINT_POLICY = B.BLUEPRINT_REVIEW_POLICY;
const POLICIES = new Set([...Object.keys(PASSAGES), DRAWING_POLICY, BLUEPRINT_POLICY]);
// Policies that only a teacher can pass; students Submit instead of running an automatic check.
const TEACHER_ONLY = new Set([DRAWING_POLICY, BLUEPRINT_POLICY]);

function currentDocumentCheck(row, { documentKey, policy, startedAt, submittedAt }) {
    if (!row || !documentKey || row.document_key !== documentKey || row.policy !== policy ||
        !row.checked_at || Number.isNaN(new Date(row.checked_at).getTime())) return false;
    if (startedAt && new Date(row.checked_at) < new Date(startedAt)) return false;
    if (policy !== BLUEPRINT_POLICY) return true;
    return Boolean(submittedAt && !Number.isNaN(new Date(submittedAt).getTime()) &&
        (!startedAt || new Date(submittedAt) >= new Date(startedAt)) &&
        new Date(row.checked_at) >= new Date(submittedAt));
}

function createDocumentVerification({ pool, getDefaultPracticalSkillsKitContent,
    syncCompletion, getRequestUserEmail, normalizeEmail, schoolDomain, verifyDriveTokenForStudent,
    driveApiRequest, requireAdminAccess, canReview, autoEmailKitCertificate, notifySubmission = async () => false,
    fileSubmission = async () => ({ filed: false }), fetchFile = fetch, blueprintTeams, shareBlueprint, sharedLinkKeys }) {
    let schema, submissionSchema, commentSchema;
    async function ensureCommentSchema() {
        if (!commentSchema) commentSchema = pool.query(`CREATE TABLE IF NOT EXISTS practical_skills_drawing_comments (
            student_email TEXT NOT NULL, kit_id TEXT NOT NULL, activity_index INTEGER NOT NULL,
            document_key TEXT NOT NULL, comment TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (student_email, kit_id, activity_index, document_key)
        )`).catch((error) => { commentSchema = null; throw error; });
        await commentSchema;
    }
    async function getComment(student, kit, index, documentKey) {
        if (!documentKey) return "";
        const row = (await pool.query(`SELECT comment FROM practical_skills_drawing_comments
            WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3 AND document_key = $4
            AND updated_at >= COALESCE((SELECT started_at FROM practical_skills_progress
                WHERE student_email = $1 AND kit_id = $2), '-infinity'::timestamptz)`,
        [student, kit, index, documentKey])).rows[0];
        return row?.comment || "";
    }
    async function ensureSchema() {
        if (!schema) schema = pool.query(`CREATE TABLE IF NOT EXISTS practical_skills_document_checks (
            student_email TEXT NOT NULL, kit_id TEXT NOT NULL, activity_index INTEGER NOT NULL,
            document_key TEXT NOT NULL, policy TEXT NOT NULL, passed BOOLEAN NOT NULL,
            method TEXT NOT NULL, feedback JSONB NOT NULL, reviewed_by TEXT,
            checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (student_email, kit_id, activity_index, document_key, policy)
        )`).catch((error) => { schema = null; throw error; });
        await schema;
    }
    async function ensureSubmissionSchema() {
        if (!submissionSchema) submissionSchema = pool.query(`CREATE TABLE IF NOT EXISTS practical_skills_submissions (
            student_email TEXT NOT NULL, kit_id TEXT NOT NULL, activity_index INTEGER NOT NULL,
            document_key TEXT NOT NULL, url TEXT NOT NULL, submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            notified_document_key TEXT,
            PRIMARY KEY (student_email, kit_id, activity_index)
        )`).then(() => pool.query("ALTER TABLE practical_skills_submissions ADD COLUMN IF NOT EXISTS filed_document_key TEXT"))
            .then(() => pool.query("ALTER TABLE practical_skills_submissions ADD COLUMN IF NOT EXISTS teacher_shared_document_key TEXT"))
            .then(() => pool.query("ALTER TABLE practical_skills_submissions ADD COLUMN IF NOT EXISTS teacher_share_attempted_at TIMESTAMPTZ"))
            .then(() => pool.query(`CREATE TABLE IF NOT EXISTS practical_skills_filed_drawings (
                student_email TEXT NOT NULL, document_key TEXT NOT NULL, filed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                PRIMARY KEY (student_email, document_key))`))
            .then(() => pool.query("ALTER TABLE practical_skills_filed_drawings ADD COLUMN IF NOT EXISTS synced BOOLEAN NOT NULL DEFAULT FALSE"))
            .then(() => pool.query("ALTER TABLE practical_skills_filed_drawings ADD COLUMN IF NOT EXISTS reason TEXT"))
            .catch((error) => { submissionSchema = null; throw error; });
        await submissionSchema;
    }
    // Outcomes the student can't fix by retrying (moved, someone else's file, not a drawing, deleted) stop the filing reminder.
    const FILING_RESOLVED = new Set(["not-owner", "not-drawing", "missing"]);
    async function markFiled(student, kit, index, documentKey, filing) {
        if (!filing?.filed && !FILING_RESOLVED.has(filing?.reason)) return;
        await ensureSubmissionSchema();
        await pool.query(`INSERT INTO practical_skills_filed_drawings (student_email, document_key, synced, reason) VALUES ($1,$2,$3,$4)
            ON CONFLICT (student_email, document_key) DO UPDATE SET synced = EXCLUDED.synced, reason = EXCLUDED.reason, filed_at = NOW()`,
        [student, documentKey, filing.filed === true, filing.reason || null]);
        await pool.query(`UPDATE practical_skills_submissions SET filed_document_key = $4
            WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3 AND document_key = $4`, [student, kit, index, documentKey]);
    }
    // Every drawing the student has submitted or saved on a teacher-ticked activity, minus those already moved.
    async function pendingFiling(student) {
        await ensureSubmissionSchema();
        const submitted = (await pool.query(`SELECT kit_id, activity_index, document_key, filed_document_key
            FROM practical_skills_submissions WHERE student_email = $1 AND document_key LIKE 'google-file:%'`, [student])).rows;
        const saved = (await pool.query("SELECT kit_id, responses FROM practical_skills_progress WHERE student_email = $1", [student])).rows;
        const filed = new Set((await pool.query("SELECT document_key, synced, reason FROM practical_skills_filed_drawings WHERE student_email = $1",
            [student])).rows.filter((row) => row.synced === true || FILING_RESOLVED.has(row.reason)).map((row) => row.document_key));
        const contents = new Map();
        const content = async (kit) => {
            if (!contents.has(kit)) contents.set(kit, await loadContent(kit).catch(() => null));
            const value = contents.get(kit);
            return value && !value.deletedAt ? value : null;
        };
        const candidates = submitted.map((row) => ({ kitId: row.kit_id, index: Number(row.activity_index), documentKey: row.document_key }));
        for (const row of saved) {
            const kit = await content(row.kit_id);
            (kit?.activities || []).forEach((activity, index) => {
                if (activity?.documentCheck !== DRAWING_POLICY) return;
                const { documentKey } = submission(activity, index, row.responses || {});
                if (documentKey) candidates.push({ kitId: row.kit_id, index, documentKey });
            });
        }
        const pending = [];
        const seen = new Set();
        for (const item of candidates.sort((a, b) => a.kitId.localeCompare(b.kitId) || a.index - b.index)) {
            if (!String(item.documentKey).startsWith("google-file:") || filed.has(item.documentKey) || seen.has(item.documentKey)) continue;
            const kit = await content(item.kitId);
            const worksheet = kit?.worksheets?.[item.index];
            if (!worksheet || worksheet.hidden || worksheet.mergedInto !== undefined ||
                kit.activities?.[item.index]?.documentCheck !== DRAWING_POLICY) continue;
            seen.add(item.documentKey);
            pending.push({ kitId: item.kitId, index: item.index, documentKey: item.documentKey, title: worksheet.activity || `Activity ${item.index + 1}` });
        }
        return pending;
    }
    const publicPending = (items) => items.map(({ kitId, index, title }) => ({ kitId, index, title }));
    async function getDrawingFiling(student, documentKey) {
        if (!documentKey) return null;
        await ensureSubmissionSchema();
        const row = (await pool.query("SELECT document_key, synced, reason FROM practical_skills_filed_drawings WHERE student_email = $1 AND document_key = $2",
            [student, documentKey])).rows[0];
        return { documentKey, filed: row?.synced === true, reason: row?.reason || "" };
    }
    // Submission for the student's current link only; a changed link means not yet submitted.
    async function getSubmission(student, kit, index, documentKey) {
        if (!documentKey) return null;
        if (!(await pool.query("SELECT to_regclass('practical_skills_submissions') AS submissions_table")).rows[0]?.submissions_table) return null;
        await ensureSubmissionSchema();
        const row = (await pool.query(`SELECT document_key, submitted_at, teacher_shared_document_key, teacher_share_attempted_at FROM practical_skills_submissions
            WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3 AND document_key = $4
            AND submitted_at >= COALESCE((SELECT started_at FROM practical_skills_progress
                WHERE student_email = $1 AND kit_id = $2), '-infinity'::timestamptz)`, [student, kit, index, documentKey])).rows[0];
        return row ? { documentKey: row.document_key, submittedAt: row.submitted_at,
            sharedWithTeacher: row.teacher_shared_document_key === row.document_key, shareAttemptedAt: row.teacher_share_attempted_at } : null;
    }
    function reviewedAfterSharingAttempt(confirmed, checkedAt, attemptedAt) {
        return confirmed && (!attemptedAt || new Date(checkedAt) >= new Date(attemptedAt));
    }
    function publicSubmission(submitted, verification, blueprint) {
        if (!submitted || !blueprint) return submitted;
        return { ...submitted, reviewedAfterSharingAttempt: reviewedAfterSharingAttempt(
            verification?.confirmed === true, verification?.checkedAt, submitted.shareAttemptedAt) };
    }
    function submission(activity, index, responses) {
        const block = B.reviewLinkBlock(activity);
        const url = B.savedAnswers(activity, index, responses)[block?.id];
        return { url, documentKey: B.documentLinkKey(url) };
    }
    async function get(student, kit, index, activity, responses) {
        const policy = activity?.documentCheck;
        if (!POLICIES.has(policy)) return null;
        const { documentKey } = submission(activity, index, responses);
        if (!documentKey) return null;
        if (!(await pool.query("SELECT to_regclass('practical_skills_document_checks') AS checks_table")).rows[0]?.checks_table) return null;
        const result = await pool.query(`SELECT document_key, policy, passed, method, feedback, reviewed_by, checked_at
            FROM practical_skills_document_checks WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3
            AND document_key = $4 AND policy = $5
            AND checked_at >= COALESCE((SELECT started_at FROM practical_skills_progress
                WHERE student_email = $1 AND kit_id = $2), '-infinity'::timestamptz)`, [student, kit, index, documentKey, policy]);
        const row = result.rows[0];
        const submitted = row && policy === BLUEPRINT_POLICY ? await getSubmission(student, kit, index, documentKey) : null;
        if (!currentDocumentCheck(row, { documentKey, policy, submittedAt: submitted?.submittedAt })) return null;
        const verification = { documentKey: row.document_key, policy: row.policy, passed: row.passed,
            method: row.method, feedback: row.feedback, reviewedBy: row.reviewed_by, checkedAt: row.checked_at };
        if (policy === BLUEPRINT_POLICY) {
            const ready = blueprintTeams ? await blueprintTeams.getReadiness(student) : { passed: true };
            return { ...verification, confirmed: row.passed === true, teamDetailsReady: ready.passed,
                passed: row.passed === true && ready.passed,
                feedback: { ...row.feedback, message: row.passed
                    ? ready.passed ? "Slideshow confirmed and your team details are ready. Activity completion is checked automatically."
                        : `Slideshow confirmed. ${ready.message}`
                    : row.feedback.message } };
        }
        return verification;
    }
    async function save(student, kit, index, documentKey, policy, passed, method, feedback, reviewer = null) {
        await ensureSchema();
        await pool.query(`INSERT INTO practical_skills_document_checks
            (student_email, kit_id, activity_index, document_key, policy, passed, method, feedback, reviewed_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
            ON CONFLICT (student_email, kit_id, activity_index, document_key, policy)
            DO UPDATE SET passed = EXCLUDED.passed, method = EXCLUDED.method, feedback = EXCLUDED.feedback,
            reviewed_by = EXCLUDED.reviewed_by, checked_at = NOW()`,
        [student, kit, index, documentKey, policy, passed, method, JSON.stringify(feedback), reviewer]);
    }
    async function loadContent(kit) {
        const stored = await pool.query("SELECT content FROM practical_skills_kit_content WHERE kit_id = $1", [kit]);
        return B.withFilesFoldersLinks(stored.rows[0]?.content || getDefaultPracticalSkillsKitContent(kit), kit);
    }
    async function withoutUnreviewedBlueprintTicks(row, content) {
        if (row.kit_id !== "kit-minecraft-builder-kit") return row;
        const definition = content || await loadContent(row.kit_id);
        const ticks = { ...row.completed_activities };
        let pending = false;
        for (const [index, activity] of (definition.activities || []).entries()) {
            if (activity?.documentCheck !== BLUEPRINT_POLICY || (!row.completed && !ticks[index])) continue;
            const review = await get(row.student_email, row.kit_id, index, activity, row.responses || {});
            if (review?.passed) continue;
            delete ticks[index];
            pending = true;
        }
        return pending ? { ...row, completed: false, completed_at: null, completed_activities: ticks } : row;
    }
    async function load(req, student) {
        const kit = String(req.params.kitId || "");
        if (!/^kit-[a-z0-9-]{1,60}$/.test(kit) || !/^\d+$/.test(req.params.activityIndex)) {
            throw Object.assign(new Error("Choose a valid kit activity."), { status: 400 });
        }
        const index = Number(req.params.activityIndex);
        const content = await loadContent(kit);
        const activity = content.activities?.[index];
        if (content.deletedAt || !content.worksheets?.[index] || content.worksheets[index].hidden ||
            content.worksheets[index].mergedInto !== undefined || !POLICIES.has(activity?.documentCheck)) {
            throw Object.assign(new Error("This activity does not support a document check."), { status: 404 });
        }
        const row = (await pool.query("SELECT responses FROM practical_skills_progress WHERE student_email = $1 AND kit_id = $2", [student, kit])).rows[0] || { responses: {} };
        return { kit, index, content, activity, policy: activity.documentCheck, row, ...submission(activity, index, row.responses) };
    }
    async function readBytes(url, token, limit) {
        const response = await fetchFile(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw Object.assign(new Error("Could not read the document. Check Google Drive access, or ask your teacher to review it."), { status: 422 });
        if (Number(response.headers.get("content-length")) > limit) {
            await response.body?.cancel();
            throw Object.assign(new Error("The document is too large for automatic checking. Ask your teacher to review it."), { status: 422 });
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.length;
            if (size > limit) throw Object.assign(new Error("The document is too large for automatic checking. Ask your teacher to review it."), { status: 422 });
            chunks.push(chunk);
        }
        return Buffer.concat(chunks);
    }
    function student(req, res) {
        const email = normalizeEmail(getRequestUserEmail(req));
        if (!email || !email.endsWith(`@${schoolDomain}`) || !req.auth_identity?.verified ||
            normalizeEmail(req.auth_identity.email) !== email) {
            res.status(401).json({ error: "Verify your school Google sign-in to check this document." });
            return "";
        }
        return email;
    }
    function failure(res, error) {
        console.error("[kit-document-check]", error.message);
        res.status(error.status || 500).json({ error: error.message || "Document check failed. Please retry or ask your teacher." });
    }
    function register(app) {
        async function reviewer(req, res, next) {
            try {
                if (!req.auth_identity?.verified || normalizeEmail(req.auth_identity.email) !== normalizeEmail(getRequestUserEmail(req))) {
                    return res.status(401).json({ error: "Verify your school Google sign-in before reviewing a document." });
                }
                if (!(await canReview(getRequestUserEmail(req)))) return res.status(403).json({ error: "Teacher document-review permission is required." });
                next();
            } catch (error) { failure(res, error); }
        }
        const base = "/api/practical-skills/blocks/:kitId/:activityIndex/document-check";
        app.get(base, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = student(req, res);
            if (!email) return;
            try {
                const item = await load(req, email);
                const verification = await get(email, item.kit, item.index, item.activity, item.row.responses);
                const submitted = TEACHER_ONLY.has(item.policy) ? await getSubmission(email, item.kit, item.index, item.documentKey) : null;
                res.json({ verification,
                    filing: item.policy === DRAWING_POLICY ? await getDrawingFiling(email, item.documentKey) : null,
                    submission: publicSubmission(submitted, verification, item.policy === BLUEPRINT_POLICY),
                    teacherComment: TEACHER_ONLY.has(item.policy) ? await getComment(email, item.kit, item.index, item.documentKey) : "" });
            } catch (error) { failure(res, error); }
        });
        app.post("/api/practical-skills/blocks/:kitId/:activityIndex/submit", async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = student(req, res);
            if (!email) return;
            try {
                const item = await load(req, email);
                if (!TEACHER_ONLY.has(item.policy)) throw Object.assign(new Error("This activity uses its own completion check."), { status: 404 });
                const blueprint = item.policy === BLUEPRINT_POLICY;
                const answers = B.savedAnswers(item.activity, item.index, item.row.responses);
                // A stand-in teacher receipt checks everything except the teacher's tick (valid link, other blocks, different file).
                const ready = B.grade(item.activity, answers, {}, { content: item.content, index: item.index, responses: item.row.responses,
                    documentVerification: { passed: true, policy: item.policy, documentKey: item.documentKey } });
                if (!item.documentKey || !ready.passed) {
                    throw Object.assign(new Error(ready.results.find((result) => !result.passed && result.message)?.message ||
                        `Save a valid HTTPS sharing link to your ${blueprint ? "slideshow" : "Google Drawing"} before submitting.`), { status: 422 });
                }
                if (blueprint) {
                    if (!shareBlueprint) throw Object.assign(new Error("Slideshow sharing is unavailable. Ask your teacher for help."), { status: 503 });
                    await ensureSubmissionSchema();
                    await pool.query(`UPDATE practical_skills_submissions SET teacher_shared_document_key = NULL, teacher_share_attempted_at = NOW()
                        WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3 AND document_key = $4`,
                    [email, item.kit, item.index, item.documentKey]);
                    await shareBlueprint({ studentEmail: email, documentKey: item.documentKey,
                        driveAccessToken: String(req.body?.driveAccessToken || "").trim() });
                    await syncCompletion(email, item.kit, item.content);
                }
                await ensureSubmissionSchema();
                await ensureCommentSchema();
                const existing = blueprint ? await getSubmission(email, item.kit, item.index, item.documentKey) : null;
                const previous = (!blueprint || existing) ? (await pool.query(`SELECT notified_document_key FROM practical_skills_submissions
                    WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3`, [email, item.kit, item.index])).rows[0] : null;
                if (!existing) await pool.query(`INSERT INTO practical_skills_submissions (student_email, kit_id, activity_index, document_key, url)
                    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (student_email, kit_id, activity_index)
                    DO UPDATE SET document_key = EXCLUDED.document_key, url = EXCLUDED.url, submitted_at = NOW(),
                    teacher_shared_document_key = NULL, teacher_share_attempted_at = NULL`,
                [email, item.kit, item.index, item.documentKey, item.url]);
                if (blueprint) await pool.query(`UPDATE practical_skills_submissions SET teacher_shared_document_key = $4
                    WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3 AND document_key = $4`,
                [email, item.kit, item.index, item.documentKey]);
                const activityTitle = item.content.worksheets[item.index].activity || `Activity ${item.index + 1}`;
                let filing = { filed: false, reason: "no-permission" };
                const driveAccessToken = String(req.body?.driveAccessToken || "").trim();
                if (!blueprint && driveAccessToken) {
                    try {
                        filing = await fileSubmission({ studentEmail: email, documentKey: item.documentKey, activityTitle, driveAccessToken });
                        await markFiled(email, item.kit, item.index, item.documentKey, filing);
                    } catch (error) {
                        console.error("[kit-submission] Could not file drawing:", error.message);
                        filing = { filed: false, reason: "error" };
                    }
                }
                let emailed = false;
                if (previous?.notified_document_key !== item.documentKey) {
                    try {
                        emailed = await notifySubmission({ studentEmail: email, kitId: item.kit, index: item.index, url: item.url,
                            subject: item.activity.submissionSubject || activityTitle, ...(blueprint ? { blueprint } : {}) });
                        if (emailed) await pool.query(`UPDATE practical_skills_submissions SET notified_document_key = $4
                            WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3`, [email, item.kit, item.index, item.documentKey]);
                    } catch (error) {
                        console.error("[kit-submission] Could not email teacher:", error.message);
                    }
                }
                const verification = await get(email, item.kit, item.index, item.activity, item.row.responses);
                const submitted = await getSubmission(email, item.kit, item.index, item.documentKey);
                res.json({ submission: publicSubmission(submitted, verification, blueprint), emailed,
                    ...(blueprint ? { sharedWithTeacher: true } : {}),
                    filing: blueprint ? null : { ...filing, ...await getDrawingFiling(email, item.documentKey), reason: filing.reason || "" },
                    verification,
                    teacherComment: await getComment(email, item.kit, item.index, item.documentKey) });
            } catch (error) { failure(res, error); }
        });
        // Submitted drawings not yet moved into the student's DTECH folder (e.g. submitted before auto-filing, or permission declined).
        const filingPath = "/api/practical-skills/drawing-filing";
        app.get(filingPath, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = student(req, res);
            if (!email) return;
            try {
                res.json({ pending: publicPending(await pendingFiling(email)) });
            } catch (error) { failure(res, error); }
        });
        app.post(filingPath, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = student(req, res);
            if (!email) return;
            try {
                const driveAccessToken = String(req.body?.driveAccessToken || "").trim();
                if (!driveAccessToken) throw Object.assign(new Error("Google Drive permission is required."), { status: 400 });
                await verifyDriveTokenForStudent(driveAccessToken, email);
                const results = [];
                for (const item of await pendingFiling(email)) {
                    let filing;
                    try {
                        filing = await fileSubmission({ studentEmail: email, documentKey: item.documentKey, activityTitle: item.title, driveAccessToken });
                    } catch (error) {
                        console.error("[kit-submission] Could not file drawing:", error.message);
                        filing = { filed: false, reason: "error" };
                    }
                    await markFiled(email, item.kitId, item.index, item.documentKey, filing);
                    results.push({ kitId: item.kitId, index: item.index, documentKey: item.documentKey, title: item.title, filed: Boolean(filing.filed),
                        reason: filing.reason || "", path: Array.isArray(filing.path) ? filing.path : null });
                }
                res.json({ results, pending: publicPending(await pendingFiling(email)) });
            } catch (error) { failure(res, error); }
        });
        app.get("/api/admin/kit-submissions", requireAdminAccess, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const kits = [...new Set(String(req.query.kits || "").split(","))].filter((kit) => /^kit-[a-z0-9-]{1,60}$/.test(kit)).slice(0, 40);
            try {
                await ensureSubmissionSchema();
                await ensureCommentSchema();
                const result = [];
                const filedDrawings = (await pool.query(`SELECT student_email, document_key, synced, reason FROM practical_skills_filed_drawings
                    WHERE student_email IN (SELECT student_email FROM practical_skills_progress WHERE kit_id = ANY($1::text[]))`, [kits])).rows;
                for (const kit of kits) {
                    const content = await loadContent(kit);
                    const filesFolders = /files\s*(?:&|and)\s*folders/i.test(String(content?.identity?.name || content?.bannerTitle || ""));
                    const linkBlocks = (activity) => (activity?.blocks || []).filter((block) => block.kind === "studentlink");
                    const walkthrough = (index) => kit === "kit-minecraft-builder-kit" &&
                        /^famous building challenge$/i.test(String(content.worksheets?.[index]?.activity || "").trim());
                    const linksOnly = (activity, index) => (filesFolders || kit === "kit-sketchup-kit" || walkthrough(index)) &&
                        !TEACHER_ONLY.has(activity?.documentCheck) && linkBlocks(activity).length > 0;
                    const activities = (content.worksheets || []).map((worksheet, index) => ({ worksheet, index, activity: content.activities?.[index] }))
                        .filter(({ worksheet, activity, index }) => worksheet && !worksheet.hidden && worksheet.mergedInto === undefined &&
                            (TEACHER_ONLY.has(activity?.documentCheck) || linksOnly(activity, index)));
                    if (content.deletedAt || !activities.length) continue;
                    const progress = (await pool.query("SELECT student_email, started_at, responses FROM practical_skills_progress WHERE kit_id = $1", [kit])).rows;
                    const tables = (await pool.query(`SELECT to_regclass('practical_skills_document_checks') AS checks_table,
                        to_regclass('practical_skills_submissions') AS submissions_table`)).rows[0] || {};
                    const checks = tables.checks_table ? (await pool.query(`SELECT student_email, activity_index, document_key, policy, passed, checked_at
                        FROM practical_skills_document_checks WHERE kit_id = $1`, [kit])).rows : [];
                    const submissions = tables.submissions_table ? (await pool.query(`SELECT student_email, activity_index, document_key, submitted_at, teacher_shared_document_key, teacher_share_attempted_at
                        FROM practical_skills_submissions WHERE kit_id = $1`, [kit])).rows : [];
                    const comments = (await pool.query(`SELECT student_email, activity_index, document_key, comment, updated_at
                        FROM practical_skills_drawing_comments WHERE kit_id = $1`, [kit])).rows;
                    const current = (row, email, started) => normalizeEmail(row.student_email) === email &&
                        (!started || new Date(row.checked_at || row.submitted_at || row.updated_at) >= new Date(started));
                    const students = {};
                    for (const row of progress) {
                        const email = normalizeEmail(row.student_email);
                        students[email] = Object.fromEntries(await Promise.all(activities.map(async ({ index, activity }) => {
                            if (linksOnly(activity, index)) {
                                const answers = B.savedAnswers(activity, index, row.responses || {});
                                const shared = B.needsSharedLinks(activity, answers) && sharedLinkKeys ? await sharedLinkKeys(email) : null;
                                return [index, { links: linkBlocks(activity).map((block) => {
                                    const url = B.studentUrl(answers[block.id], block.driveOnly, block.driveFolderOnly);
                                    const share = block.teacherShare === true && url && B.teacherShareKey(url)
                                        ? { shared: Boolean(shared && (shared instanceof Set ? shared : new Set(shared)).has(B.teacherShareKey(url))) } : {};
                                    return { title: block.title || "Student link", url, ...share };
                                }).filter((link) => link.url) }];
                            }
                            const { url, documentKey } = submission(activity, index, row.responses || {});
                            const mine = (list) => list.find((entry) => current(entry, email, row.started_at) &&
                                Number(entry.activity_index) === index && entry.document_key === documentKey && documentKey);
                            const check = mine(checks.filter((entry) => entry.policy === activity.documentCheck));
                            const submitted = mine(submissions);
                            const submittedAt = submitted?.submitted_at || null;
                            const blueprint = activity.documentCheck === BLUEPRINT_POLICY;
                            const confirmed = check?.passed === true && Boolean(submittedAt && new Date(check.checked_at) >= new Date(submittedAt));
                            return [index, { url: documentKey ? url : "", documentKey, submittedAt,
                                filed: !blueprint && filedDrawings.some((entry) => normalizeEmail(entry.student_email) === email && entry.document_key === documentKey && entry.synced === true),
                                completed: blueprint ? (await get(email, kit, index, activity, row.responses || {}))?.passed === true : check?.passed === true,
                                ...(blueprint ? { confirmed, sharedWithTeacher: Boolean(submitted && submitted.teacher_shared_document_key === documentKey),
                                    reviewedAfterSharingAttempt: reviewedAfterSharingAttempt(confirmed, check?.checked_at, submitted?.teacher_share_attempted_at) } : {}),
                                teacherComment: mine(comments)?.comment || "" }];
                        })));
                    }
                    result.push({ id: kit, activities: activities.map(({ worksheet, index, activity }) => ({
                        index, title: worksheet.activity || `Activity ${index + 1}`,
                        ...(activity.documentCheck === BLUEPRINT_POLICY ? { submissionType: "slideshow" } : linksOnly(activity, index) ? { submissionType: "links" } : {})
                    })), students });
                }
                res.json({ kits: result });
            } catch (error) {
                console.error("[kit-submission] Could not read submissions:", error.message);
                res.status(503).json({ error: "Could not read submitted links. No results have been changed." });
            }
        });
        app.post(base, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = student(req, res);
            if (!email) return;
            try {
                const item = await load(req, email);
                if (TEACHER_ONLY.has(item.policy)) throw Object.assign(new Error("Press Submit. Your teacher reviews this activity and marks it Completed."), { status: 409 });
                if (!item.documentKey.startsWith("google-file:")) throw Object.assign(new Error(
                    "Automatic checking supports Google Docs and Word (.docx) files in Google Drive. For OneDrive or other links, ask your teacher to review the document."), { status: 422 });
                const token = String(req.body?.driveAccessToken || "");
                if (!token) throw Object.assign(new Error("Google Drive permission is required to read your document."), { status: 400 });
                await verifyDriveTokenForStudent(token, email);
                const id = item.documentKey.slice("google-file:".length);
                const metadata = () => driveApiRequest(`/files/${encodeURIComponent(id)}`, {
                    accessToken: token, signal: AbortSignal.timeout(30000),
                    queryParams: { fields: "id,mimeType,trashed,modifiedTime,size", supportsAllDrives: true }
                });
                const before = await metadata();
                if (before.trashed) throw Object.assign(new Error("This document is in the bin. Restore it or submit the correct link."), { status: 422 });
                let text;
                if (before.mimeType === "application/vnd.google-apps.document") {
                    text = (await readBytes(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text%2Fplain`, token, 2 * 1024 * 1024)).toString("utf8");
                } else if (before.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
                    if (Number(before.size) > 5 * 1024 * 1024) throw Object.assign(new Error("The Word document is too large for automatic checking. Ask your teacher to review it."), { status: 422 });
                    const bytes = await readBytes(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, token, 5 * 1024 * 1024);
                    try {
                        text = (await mammoth.extractRawText({ buffer: bytes })).value;
                    } catch (error) {
                        console.error("[kit-document-check] Word text extraction failed:", error.message);
                        throw Object.assign(new Error("This Word file could not be read. Save it as .docx again, or ask your teacher to review it."), { status: 422 });
                    }
                } else throw Object.assign(new Error("Submit the typed Google Doc or Word (.docx) document, not a PDF, image, folder or scene file. Your teacher can review unsupported files."), { status: 422 });
                const result = checkPassage(item.policy, text);
                const after = await metadata();
                const current = await load(req, email);
                if (!before.modifiedTime || after.trashed || before.modifiedTime !== after.modifiedTime || item.documentKey !== current.documentKey) {
                    throw Object.assign(new Error("The document or submitted link changed during checking. Save your changes and check again."), { status: 409 });
                }
                await save(email, item.kit, item.index, item.documentKey, item.policy, result.passed, "automatic",
                    { ...result, modifiedTime: after.modifiedTime });
                const synced = await syncCompletion(email, item.kit, item.content, { recheckDocumentIndex: item.index });
                if (synced.completed) void autoEmailKitCertificate(req, item.kit);
                res.json({ verification: await get(email, item.kit, item.index, item.activity, current.row.responses),
                    completedActivities: synced.completed_activities });
            } catch (error) { failure(res, error); }
        });
        const review = "/api/admin/kit-document-review/:kitId/:activityIndex";
        app.get(review, requireAdminAccess, reviewer, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = normalizeEmail(req.query.email || "");
            if (!email.endsWith(`@${schoolDomain}`)) return res.status(400).json({ error: "Choose a school student." });
            try {
                const item = await load(req, email);
                res.json({ url: item.url || "", documentKey: item.documentKey,
                    verification: await get(email, item.kit, item.index, item.activity, item.row.responses),
                    teacherComment: TEACHER_ONLY.has(item.policy) ? await getComment(email, item.kit, item.index, item.documentKey) : "" });
            } catch (error) { failure(res, error); }
        });
        app.put(review, requireAdminAccess, reviewer, async (req, res) => {
            res.set("Cache-Control", "private, no-store");
            const email = normalizeEmail(req.body?.email || "");
            const commentOnly = Object.hasOwn(req.body || {}, "comment");
            if (!email.endsWith(`@${schoolDomain}`) ||
                (commentOnly ? typeof req.body.comment !== "string" || req.body.comment.length > 2000 ||
                    Object.hasOwn(req.body, "approved") : typeof req.body?.approved !== "boolean")) {
                return res.status(400).json({ error: "Choose a school student and an approval state." });
            }
            try {
                const item = await load(req, email);
                if (!item.documentKey || req.body.documentKey !== item.documentKey) throw Object.assign(new Error("The submitted link changed. Reload the review before approving."), { status: 409 });
                const drawing = item.policy === DRAWING_POLICY;
                const blueprint = item.policy === BLUEPRINT_POLICY;
                if (commentOnly) {
                    if (!TEACHER_ONLY.has(item.policy)) throw Object.assign(new Error("Comments are only available for teacher-reviewed submissions."), { status: 400 });
                    await ensureCommentSchema();
                    const comment = req.body.comment.trim();
                    await pool.query(`INSERT INTO practical_skills_drawing_comments (student_email, kit_id, activity_index, document_key, comment)
                        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (student_email, kit_id, activity_index, document_key)
                        DO UPDATE SET comment=EXCLUDED.comment, updated_at=NOW()`,
                    [email, item.kit, item.index, item.documentKey, comment]);
                    return res.json({ teacherComment: comment });
                }
                if (blueprint && req.body.approved &&
                    !await getSubmission(email, item.kit, item.index, item.documentKey)) {
                    throw Object.assign(new Error("The student needs to submit this slideshow before it can be confirmed."), { status: 409 });
                }
                await save(email, item.kit, item.index, item.documentKey, item.policy, req.body.approved, "teacher",
                    { message: req.body.approved
                        ? blueprint ? "Teacher reviewed and confirmed the slideshow."
                            : drawing ? "Teacher reviewed the drawing and marked it Completed." : "Teacher reviewed the document and approved text completion."
                        : blueprint ? "Teacher removed slideshow confirmation. Update your slideshow and select Submit to Teacher again."
                            : drawing ? "Teacher removed the Completed tick. Update your drawing and press Submit again." : "Teacher approval removed. Check the document again or request another review." },
                    normalizeEmail(getRequestUserEmail(req)));
                if (TEACHER_ONLY.has(item.policy) && !req.body.approved) {
                    // Lets the student Submit the same link again once fixed, which re-emails the teacher.
                    await ensureSubmissionSchema();
                    await pool.query(`DELETE FROM practical_skills_submissions WHERE student_email = $1 AND kit_id = $2 AND activity_index = $3`,
                        [email, item.kit, item.index]);
                }
                const synced = await syncCompletion(email, item.kit, item.content, { recheckDocumentIndex: item.index });
                if (synced.completed && req.body.approved) void autoEmailKitCertificate(req, item.kit, undefined, email);
                res.json({ verification: await get(email, item.kit, item.index, item.activity, item.row.responses),
                    completedActivities: synced.completed_activities, kitCompleted: Boolean(synced.completed) });
            } catch (error) { failure(res, error); }
        });
    }
    return { get, register, loadContent, withoutUnreviewedBlueprintTicks };
}

module.exports = { createDocumentVerification, currentDocumentCheck };

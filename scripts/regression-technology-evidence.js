"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const B = require("../practical-skills/activity-blocks");
const { PATH, createEvidenceReader, currentTeacherReview, registerTechnologyEvidence } = require("../technology-evidence");
const key = "a".repeat(43);
const args = { email: "teacher@school.test", kind: "reviews", year: 2026, offset: 0, limit: 1 };
const content = { worksheets: [{ activity: "Vector artwork" }, { activity: "Another drawing" }],
    activities: [0, 1].map(() => ({ documentCheck: B.GOOGLE_DRAWING_POLICY, blocks: [{ kind: "studentlink", id: "drawing" }] })) };
const check = { kit_id: "kit-evidence-test", activity_index: 0, document_key: "google-file:abc123",
    policy: B.GOOGLE_DRAWING_POLICY, passed: true, method: "teacher", reviewed_by: "private.teacher@school.test",
    checked_at: "2026-03-02T00:00:00Z", started_at: "2026-01-30T00:00:00Z",
    responses: { "0-blocks": { drawing: "https://docs.google.com/drawings/d/abc123/edit" },
        "1-blocks": { drawing: "https://docs.google.com/drawings/d/abc123/edit" } }, content };
function pool(rows, tables = true) {
    const sql = [];
    return { sql, query: async (text, params) => {
        assert.match(text.trim(), /^SELECT /i, "source evidence reads never mutate tables");
        assert.doesNotMatch(text, /\b(?:INSERT|UPDATE|ALTER|DELETE|CREATE)\b/i);
        sql.push({ text, params });
        if (text.includes("to_regclass")) return { rows: [{ source_table: tables ? "available" : null }] };
        if (text.includes("FROM practical_skills_document_checks")) return { rows };
        if (text.includes("FROM activities")) return { rows: [{ id: "49", name: "Process Assessment", activity_category: "Assessment",
            tasks_list: ["Project Management"], standard_details: ["91897"] }] };
        if (text.includes("FROM project_interests")) return { rows };
        assert.fail("Unexpected source query.");
    } };
}
test("review state rejects replaced documents, reset progress, stale submissions and hidden activities", () => {
    assert.equal(currentTeacherReview(check, check, content, null), true);
    assert.equal(currentTeacherReview({ ...check, document_key: "google-file:old" }, check, content, null), false);
    assert.equal(currentTeacherReview(check, { ...check, started_at: "2026-04-01T00:00:00Z" }, content, null), false);
    assert.equal(currentTeacherReview(check, check, { ...content, worksheets: [{ hidden: true }] }, null), false);
    const blueprint = { ...content, activities: [{ documentCheck: B.BLUEPRINT_REVIEW_POLICY,
        blocks: [{ kind: "studentlink", id: B.BLUEPRINT_LINK_ID }] }] };
    const progress = { responses: { "0-blocks": { [B.BLUEPRINT_LINK_ID]: "https://docs.google.com/presentation/d/abc123/edit" } } };
    const reviewed = { ...check, policy: B.BLUEPRINT_REVIEW_POLICY };
    assert.equal(currentTeacherReview(reviewed, progress, blueprint, null), false);
    assert.equal(currentTeacherReview(reviewed, progress, blueprint,
        { document_key: check.document_key, submitted_at: "2026-03-03T00:00:00Z" }), false);
});
test("review aggregates preserve checked dates and stable paging IDs without private data", async () => {
    const db = pool([check, { ...check, passed: false }, { ...check, activity_index: 1 }]);
    const read = createEvidenceReader({ pool: db, getDefaultContent: () => null });
    const first = await read(args);
    assert.equal(first.pagination.total, 2);
    assert.equal(first.pagination.hasMore, true);
    assert.equal(first.records[0].activityDate, null);
    assert.equal(first.records[0].term, null);
    assert.equal(first.records[0].reviewedAt, "2026-03-02T00:00:00.000Z");
    assert.deepEqual(first.records[0].counts, [{ status: "passed=true", count: 1 }, { status: "passed=false", count: 1 }]);
    const second = await read({ ...args, offset: 1 });
    assert.notEqual(first.records[0].id, second.records[0].id);
    assert.equal(first.records[0].id, (await read({ ...args, limit: 50 })).records[0].id);
    assert.doesNotMatch(JSON.stringify(first), /private.teacher|abc123|responses|drawing\/d/);
    assert.equal((await read({ ...args, term: 2 })).availability, "unavailable");
    assert.equal((await createEvidenceReader({ pool: pool([], false) })(args)).records, null);
});
test("tracker uses the shared Task List model, separating completion and actual submission markers", async () => {
    const interest = (email, done, submittedAt) => ({ project_id: "49", student_email: email, standard_1: "91897",
        evidence_steps: [{ standard: "91897", steps: [{ text: "Project Management", done }] },
            { standard: "task-topic:91897:project-management", steps: submittedAt ? [{ text: "SUBMITTED_AT|" + submittedAt }] : [] }] });
    const read = createEvidenceReader({ pool: pool([
        interest("private.one@school.test", true, null),
        interest("private.two@school.test", false, "2026-04-03T10:00:00+13:00"),
        interest("private.three@school.test", true, "2027-04-03T10:00:00+13:00")
    ]) });
    const result = await read({ ...args, kind: "tracker", limit: 100 });
    const group = result.records.find((row) => row.title.endsWith("Project Management"));
    assert.equal(group.kind, "tracker-summary");
    assert.deepEqual(group.counts, [{ status: "acknowledged=true", count: 1 }, { status: "acknowledged=false", count: 1 },
        { status: "submitted=true", count: 1 }, { status: "submitted=false", count: 1 }]);
    assert.equal(group.submissionRange.from, "2026-04-02T21:00:00.000Z");
    assert.equal(group.activityDate, null);
    assert.equal(group.reviewedAt, null);
    assert.equal(group.term, null);
    assert.match(group.url, /\?task=Project%20Management$/);
    assert.doesNotMatch(JSON.stringify(result), /private.one|private.two|private.three|student_email|evidence_steps/);
});
test("bridge verifies requester, bytes and timestamp before source access, and rechecks permissions", async t => {
    const app = express();
    let allowed = true, reads = 0, permissionChecks = 0;
    registerTechnologyEvidence(app, { env: { TECHNOLOGY_EVIDENCE_BRIDGE_KEY: key }, schoolDomain: "school.test",
        authorize: async (email, kind) => { permissionChecks++; assert.equal(email, args.email); assert.equal(kind, "reviews"); return allowed; },
        read: async () => { reads++; return { safe: true }; } });
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    async function call(body = args, { altered, time = Date.now(), secret = key, path = PATH } = {}) {
        const bytes = JSON.stringify(body), digest = crypto.createHash("sha256").update(bytes).digest("base64url");
        const signature = crypto.createHmac("sha256", secret).update(time + "\nPOST\n" + PATH + "\n" + digest).digest("base64url");
        return new Promise((resolve, reject) => {
            const request = http.request({ hostname: "127.0.0.1", port: server.address().port, path, method: "POST",
                headers: { "Content-Type": "application/json", "x-whs-mcp-time": String(time),
                    "x-whs-mcp-digest": digest, "x-whs-mcp-signature": signature } }, response => {
                response.resume(); response.on("end", () => resolve(response.statusCode));
            });
            request.on("error", reject);
            request.end(altered || bytes);
        });
    }
    for (let attempt = 0; attempt < 121; attempt++) {
        assert.equal(await call(args, { secret: "b".repeat(43) }), 401);
    }
    assert.equal(await call(args, { path: PATH + "?unsigned=1" }), 401);
    assert.equal(await call(), 200);
    assert.equal(await call(args, { altered: JSON.stringify({ ...args, email: "other@school.test" }) }), 401);
    assert.equal(await call(args, { time: Date.now() - 61000 }), 401);
    assert.equal(await call(args, { secret: "b".repeat(43) }), 401);
    assert.equal(reads, 1);
    assert.equal(permissionChecks, 1);
    allowed = false;
    assert.equal(await call(), 403);
    assert.equal(reads, 1);
    assert.equal(permissionChecks, 2);
    assert.equal(await call({ ...args, studentEmail: "private" }), 400);
});

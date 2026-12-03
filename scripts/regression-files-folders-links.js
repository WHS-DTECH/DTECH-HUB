"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const B = require("../practical-skills/activity-blocks");
const { registerActivityBlocks } = require("../practical-skills/activity-block-store");
const certificates = require("../practical-skills-certificate");
const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
const base = () => ({
    identity: { name: "Files & Folders Kit (Word Processing)" },
    worksheets: ["Rattlesnakes", "Weathering the Storm", "A Bibliography", "Fiction Books", "The Dream Survey Makeover"].map((activity) => ({ activity })),
    activities: [0, 1, 2, 3].map((index) => ({
        title: `Activity ${index}`, completionMode: "manual", blocks: [
            { id: "instructions", kind: "text", text: "Keep these instructions." },
            ...(index < 3 ? [{ id: "link", kind: "studentlink", required: index !== 1 }] : [])
        ]
    }))
});
const link = (index) => `https://westland-my.sharepoint.com/:w:/g/personal/student_school_nz/unique-file-${index}?e=abc`;
const answer = (content, index, url) => Object.fromEntries(content.activities[index].blocks
    .filter((b) => b.kind === "studentlink")
    .map((b) => [b.id, b.driveOnly ? `https://docs.google.com/document/d/google-copy-${index}/edit` : url]));
const responses = (content) => Object.fromEntries(content.activities.map((_a, i) => [`${i}-blocks`, answer(content, i, link(i))]));
const policies = ["rattlesnakes-v1", "weathering-storm-v1", "bibliography-v1"];
const sharedLinks = new Set([0, 1, 2, 3, 4].map((index) => `google-file:google-copy-${index}`).concat("google-file:original-google-copy"));
const verified = (index = 0) => ({ policy: policies[index], passed: true, documentKey: B.documentLinkKey(link(index)) });

test("Files & Folders requires all existing links, adds missing submissions and preserves instructions, IDs and other kits", () => {
    const original = base(), before = JSON.stringify(original);
    const content = B.withFilesFoldersLinks(original);
    assert.equal(JSON.stringify(original), before);
    assert.equal(content.activities.length, 5);
    content.activities.forEach((activity, index) => {
        B.validate(activity);
        assert.equal(activity.completionMode, "auto");
        assert.equal(activity.uniqueDocumentLinks, true);
        assert.equal(activity.documentCheck, undefined, "Typing passage checks are retired; a OneDrive link earns the tick");
        assert.equal(activity.noGoogleLinks, true);
        assert.equal(activity.blocks.filter((b) => b.kind === "studentlink" && b.required).length, index === 0 ? 2 : 1);
        if (index < 4) assert.equal(activity.blocks[0], original.activities[index].blocks[0]);
        if (index < 3) assert.equal(activity.blocks[1].id, "link");
    });

    test("Rattlesnakes keeps its Google field, adds OneDrive after MS Word and requires the correct link in each field", () => {
        const stored = base();
        stored.activities[0].blocks = [
            { id: "google-steps", kind: "tasks", title: "Google Browser Using Chromebook or Windows PC:", text: "Type the document.\nName it Rattlesnakes." },
            { id: "existing-google-link", kind: "studentlink", title: "Share the Google Docs link for Rattlesnakes", required: true },
            { id: "windows", kind: "tasks", title: "Using Windows PC:", text: "Download your document." },
            { id: "folders", kind: "tasks", title: "Create Folders - Windows PC", text: "Create your folders." },
            { id: "word", kind: "tasks", title: "Using MS Word", text: "Add a header and footer.\nSave and reopen." },
            { id: "resource", kind: "link", title: "Another resource", url: "https://example.test/resource" }
        ];
        const before = JSON.stringify(stored);
        const content = B.withFilesFoldersLinks(stored);
        const activity = content.activities[0];
        assert.equal(JSON.stringify(stored), before);
        assert.deepEqual(activity.blocks.map((block) => block.id), [
            "google-steps", "existing-google-link", "windows", "folders", "word", "rattlesnakes-onedrive-link", "resource"
        ]);
        assert.equal(activity.blocks[5].title, "Share the OneDrive link for Rattlesnakes");
        assert.equal(B.withFilesFoldersLinks(content), content, "Repeated loading does not add another field");
        const saved = responses(content);
        const own = saved["0-blocks"];
        const grade = () => B.grade(activity, own, {}, { content, index: 0, responses: saved, sharedLinks });
        assert.equal(grade().passed, true);
        own["existing-google-link"] = link(0);
        assert.equal(grade().passed, false, "The first field requires a Google share link");
        own["existing-google-link"] = "https://docs.google.com/document/d/original-google-copy/edit";
        own["rattlesnakes-onedrive-link"] = "https://docs.google.com/document/d/another-google-copy/edit";
        assert.equal(grade().passed, false, "The final field rejects Google links");
        assert.equal(grade().results.find((result) => result.id === "rattlesnakes-onedrive-link")?.message, B.GOOGLE_LINK_MESSAGE);
        own["rattlesnakes-onedrive-link"] = "";
        assert.equal(grade().passed, false, "Both sharing links are required");
        own["rattlesnakes-onedrive-link"] = link(0);
        assert.equal(grade().passed, true);
        const context = vm.createContext({ window: { ActivityBlocks: B }, structuredClone });
        for (const file of ["activity-block-view.js", "kit-worksheet-render.js"]) {
            vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "practical-skills", file), "utf8"), context);
        }
        const googleMarkup = context.window.ActivityBlockView.markup([activity.blocks[1]], own, false, { noGoogleLinks: true });
        assert.doesNotMatch(googleMarkup, /data-google-link-warning/);
        const finalMarkup = context.window.ActivityBlockView.markup([activity.blocks[5]],
            { "rattlesnakes-onedrive-link": "https://docs.google.com/document/d/wrong-copy/edit" }, false, { noGoogleLinks: true });
        assert.match(finalMarkup, /data-google-link-warning role="alert" >/);
        const host = { style: { setProperty() {} }, innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
        context.window.KitWorksheetRender.renderWorksheet(host, { ...activity, bannerTitle: "Rattlesnakes" }, { readOnly: true });
        assert.match(host.innerHTML, /Both links are required/);
        assert.doesNotMatch(host.innerHTML, /Google Docs and Google Drive links are not accepted/);
    });
    assert.equal(B.withFilesFoldersLinks(content), content);
    const other = { ...original, identity: { name: "Unity Setup kit" } };
    const shared = B.withFilesFoldersLinks(other);
    assert.deepEqual(shared.activities.map((a) => a.blocks.filter((b) => b.kind === "studentlink").map((b) => b.teacherShare)), [[true], [true], [true], []]);
    assert.equal(B.withFilesFoldersLinks(shared), shared);
});

test("file identity catches Google sharing/export URLs, Microsoft IDs and query/fragment variations", () => {
    const google = [
        "https://docs.google.com/document/d/same-file/edit?usp=sharing",
        "https://docs.google.com/document/u/0/d/same-file/view#heading",
        "https://drive.google.com/file/d/same-file/view",
        "https://drive.google.com/open?id=same-file",
        "https://docs.google.com/document/d/same-file/export?format=pdf"
    ];
    assert.equal(new Set(google.map(B.documentLinkKey)).size, 1);
    assert.notEqual(B.documentLinkKey(link(0)), B.documentLinkKey(link(1)));
    assert.equal(B.documentLinkKey("https://school.sharepoint.com/word.aspx?sourcedoc=%7BABC%7D&action=edit"),
        B.documentLinkKey("https://school.sharepoint.com/word.aspx?sourcedoc=abc&action=view"));
    assert.notEqual(B.documentLinkKey("https://onedrive.live.com/?resid=ABC"),
        B.documentLinkKey("https://onedrive.live.com/?resid=DEF"));
    assert.equal(B.documentLinkKey("https://example.test/work/doc?sharing=1#top"),
        B.documentLinkKey("https://example.test/work/doc?sharing=2"));
    for (const unsafe of ["file:///C:/work.docx", "http://example.test/work", "javascript:alert(1)", {}]) {
        assert.equal(B.documentLinkKey(unsafe), "");
    }
});

test("Files & Folders rejects Google Docs and Drive links with OneDrive instructions, and retires stored text checks", () => {
    const stored = base();
    stored.activities[0] = { ...stored.activities[0], documentCheck: "rattlesnakes-v1" };
    stored.activities[1] = { ...stored.activities[1], documentCheck: "weathering-storm-v1" };
    const content = B.withFilesFoldersLinks(stored);
    assert.deepEqual(content.activities.map((activity) => activity.documentCheck), [undefined, undefined, undefined, undefined, undefined]);
    const saved = responses(content);
    const grade = (index) => B.grade(content.activities[index], saved[`${index}-blocks`], {}, { content, index, responses: saved, sharedLinks });
    content.activities.forEach((_a, i) => assert.equal(grade(i).passed, true, "A OneDrive link alone earns the tick"));
    for (const google of ["https://docs.google.com/document/d/abc/edit?usp=sharing", "https://drive.google.com/file/d/abc/view",
        "https://drive.google.com/open?id=abc", "https://DOCS.GOOGLE.COM/document/d/abc/edit", "https://goo.gl/abc"]) {
        saved["2-blocks"] = answer(content, 2, google);
        const result = grade(2);
        assert.equal(result.passed, false, google);
        assert.equal(result.results[0].message, B.GOOGLE_LINK_MESSAGE);
        assert.match(result.results[0].message, /OneDrive/);
    }
    for (const other of ["https://1drv.ms/w/s!abc", "https://onedrive.live.com/?resid=ABC", "https://westland.sharepoint.com/sites/x/doc.docx",
        "https://example.test/notgoogle.com/file"]) {
        saved["2-blocks"] = answer(content, 2, other);
        assert.equal(grade(2).passed, true, other);
    }
    assert.equal(B.isGoogleLink("https://evilgoogle.com/doc"), false, "Only google.com and its subdomains count");
    const drawings = B.withGoogleDrawingsLinks({ identity: { name: "Google Drawings Kit" }, worksheets: [{ activity: "Ship" }], activities: [] });
    assert.equal(drawings.activities.some((activity) => activity?.noGoogleLinks), false, "Other kits still accept Google links");
});

test("unique links earn individual ticks, duplicates fail both activities and resolving them restores eligibility", () => {
    const content = B.withFilesFoldersLinks(base());
    const saved = responses(content);
    const grade = (index) => B.grade(content.activities[index], saved[`${index}-blocks`], {}, { content, index, responses: saved, documentVerification: verified(index), sharedLinks });
    content.activities.forEach((_a, i) => assert.equal(grade(i).passed, true));
    saved["1-blocks"] = answer(content, 1, link(0).replace("?e=abc", "?e=other"));
    assert.equal(grade(0).passed, false);
    assert.equal(grade(1).passed, false);
    assert.match(grade(1).results[0].message, /different document/);
    assert.equal(grade(2).passed, true);
    saved["1-blocks"] = answer(content, 1, link(1));
    assert.equal(grade(0).passed, true);
    assert.equal(grade(1).passed, true);
    saved["4-blocks"] = {};
    assert.equal(grade(4).passed, false);
    assert.equal(B.grade(content.activities[0], saved["0-blocks"]).passed, false, "Cannot grade unique links without whole-kit context");
});

test("server recalculation revokes stale/manual ticks and certificate eligibility for missing or duplicate links", async () => {
    const content = B.withFilesFoldersLinks(base());
    let row = { student_email: "student@school.nz", responses: responses(content),
        completed: true, completed_at: new Date().toISOString(),
        completed_activities: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, "old"])) };
    const ctx = vm.createContext({
        ...certificates, ActivityBlocks: B, hasDatabase: false, normalizeEmail: (value) => value,
        memoryPracticalSkillsProgress: new Map(), kitPublication: { available: async () => true },
        documentVerification: { get: async (_email, _kit, index) => verified(Number(index)) },
        sharedLinkReceipts: { keys: async () => sharedLinks },
        ensurePracticalSkillsProgressRow: async () => row,
        setPracticalSkillsActivityCompletion: async (_email, _kit, index, complete) => {
            if (complete) row.completed_activities[index] = "saved"; else delete row.completed_activities[index];
            return row;
        }
    });
    const start = source.indexOf("async function syncPracticalSkillsKitCompletion(");
    const end = source.indexOf("\nasync function getPracticalSkillsCertificate(", start);
    vm.runInContext(source.slice(start, end), ctx);
    const sync = async () => { row = await ctx.syncPracticalSkillsKitCompletion(row.student_email, "kit-files", content); return row; };
    assert.equal((await sync()).completed, true);
    row.responses["4-blocks"] = {};
    assert.equal((await sync()).completed, false);
    assert.equal(row.completed_activities[4], undefined);
    assert.equal(certificates.buildKitCertificate(content, row, "Student"), null);
    row.responses["4-blocks"] = answer(content, 4, link(4));
    assert.equal((await sync()).completed, true);
    row.responses["1-blocks"] = answer(content, 1, link(0));
    await sync();
    assert.equal(row.completed, false);
    assert.equal(row.completed_activities[0], undefined);
    assert.equal(row.completed_activities[1], undefined);
    row.responses["1-blocks"] = answer(content, 1, link(1));
    assert.equal((await sync()).completed, true);
    assert.equal(certificates.buildKitCertificate(content, row, "Student").activityCount, 5);
});

test("the stored Files & Folders kit is migrated once without replacing teacher content or saved block IDs", async () => {
    let stored = base();
    let writes = 0;
    const ctx = vm.createContext({
        ActivityBlocks: B, hasDatabase: true, withUnityHubLicence: (value) => value,
        ensurePracticalSkillsKitContentSchema: async () => {}, getDefaultPracticalSkillsKitContent: () => ({}),
        ...Object.fromEntries(["withShortLoginKit", "withLearningSitesActivity", "withLoginAppsActivity", "withLoginIdentityActivity", "withPasswordProblemsActivity"]
            .map((name) => [name, (_id, value) => value])),
        pool: { query: async (sql, params) => {
            if (sql.includes("SELECT content")) return { rows: [{ content: structuredClone(stored) }] };
            assert.match(sql, /UPDATE practical_skills_kit_content/);
            assert.equal(params[1], "kit-files");
            stored = JSON.parse(params[0]); writes++;
            return { rows: [] };
        } }
    });
    const start = source.indexOf("async function getStoredPracticalSkillsKitContent(");
    const end = source.indexOf("\nasync function savePracticalSkillsKitContent(", start);
    vm.runInContext(source.slice(start, end), ctx);
    const first = await ctx.getStoredPracticalSkillsKitContent("kit-files");
    assert.equal(writes, 1);
    assert.equal(first.activities[0].blocks[1].id, "link");
    assert.equal(first.activities[4].blocks[0].required, true);
    assert.deepEqual(JSON.parse(JSON.stringify(await ctx.getStoredPracticalSkillsKitContent("kit-files"))), JSON.parse(JSON.stringify(first)));
    assert.equal(writes, 1);
    const completionRoute = source.slice(source.indexOf('app.put("/api/practical-skills/progress/:kitId/activities/:activityIndex"'),
        source.indexOf("\nasync function getLearningSitesStudentProfile("));
    assert.match(completionRoute, /activity\?\.completionMode === "auto"/, "Existing manual tick bypass guard covers the migrated kit");
});

test("student completion bar shows Auto-Completed only after the saved automatic tick", () => {
    const controller = fs.readFileSync(path.join(__dirname, "..", "practical-skills", "kit-worksheet.js"), "utf8");
    const start = controller.indexOf("    function updateActivityCompleteBar(");
    const end = controller.indexOf("\n    function blockPath(", start);
    const nodes = new Map();
    const get = (id) => {
        if (!nodes.has(id)) nodes.set(id, { classList: { toggle() {} }, setAttribute() {}, removeAttribute() {} });
        return nodes.get(id);
    };
    const state = { email: "student@school.nz", progressLoaded: true, kitId: "kit-files",
        completedActivities: {}, content: B.withFilesFoldersLinks(base()) };
    const ctx = vm.createContext({
        state, preview: false, document: { getElementById: get }, getActivityIndexFromUrl: () => 0,
        window: { ActivityBlocks: B, KitWorksheetRender: { visibleLoginSites: () => [] } }
    });
    vm.runInContext(`function getCurrentActivityIndex() { return 0; }\n${controller.slice(start, end)}`, ctx);
    ctx.updateActivityCompleteBar();
    assert.equal(get("worksheet-activity-status-pill").textContent, "Not Completed");
    assert.equal(get("worksheet-activity-complete-btn").textContent, "Check & Save Activity");
    state.completedActivities[0] = "saved";
    ctx.updateActivityCompleteBar();
    assert.equal(get("worksheet-activity-status-pill").textContent, "Auto-Completed");
    delete state.completedActivities[0];
    ctx.updateActivityCompleteBar();
    assert.equal(get("worksheet-activity-status-pill").textContent, "Not Completed");
    assert.match(controller, /setTimeout\(\(\) => \{\s*checkBlockAnswers\(index\)/, "Link edits automatically save and check");
});

test("block save API rejects duplicates, returns all recalculated ticks and accepts a distinct replacement", async (t) => {
    const content = B.withFilesFoldersLinks(base());
    let row = { student_email: "student@school.nz", kit_id: "kit-files", responses: responses(content), completed_activities: { 0: "saved" } };
    let emails = 0;
    const app = express();
    app.use(express.json());
    registerActivityBlocks(app, {
        requireAdminAccess: (_req, res) => res.sendStatus(403),
        normalizeEmail: (value) => value || "", getRequestUserEmail: () => row.student_email, schoolDomain: "school.nz",
        getPracticalSkillsKitDefinition: () => true, getStoredPracticalSkillsKitContent: async () => content,
        getAllPracticalSkillsProgressRows: async () => [row],
        documentVerification: { get: async (_email, _kit, index) => verified(Number(index)) },
        sharedLinkReceipts: { keys: async () => sharedLinks },
        savePracticalSkillsKitResponses: async (_email, _kit, saved) => { row.responses = saved; },
        setPracticalSkillsActivityCompletion: async (_email, _kit, index, complete) => {
            if (complete) row.completed_activities[index] = "saved"; else delete row.completed_activities[index];
            return row;
        },
        syncPracticalSkillsKitCompletion: async () => {
            for (let i = 0; i < 5; i++) {
                const grade = B.grade(content.activities[i], row.responses[`${i}-blocks`], {}, { content, index: i, responses: row.responses, documentVerification: verified(i), sharedLinks });
                if (grade.passed) row.completed_activities[i] = "saved"; else delete row.completed_activities[i];
            }
            return row;
        },
        autoEmailKitCertificate: async () => { emails++; }
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    const save = async (url) => {
        const r = await fetch(`http://127.0.0.1:${server.address().port}/api/practical-skills/blocks/kit-files/1/check`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: answer(content, 1, url) }) });
        assert.equal(r.status, 200); return r.json();
    };
    let result = await save(link(0));
    assert.equal(result.passed, false);
    assert.equal(result.completedActivities[0], undefined);
    assert.equal(result.completedActivities[1], undefined);
    assert.equal(emails, 0);
    result = await save(link(1));
    assert.equal(result.passed, true);
    assert.equal(Object.keys(result.completedActivities).length, 5);
});

test("Rattlesnakes Google link earns its tick only after DTECH-HUB confirms teacher sharing; OneDrive links are unchanged", async (t) => {
    const { createSharedLinkReceipts } = require("../practical-skills/shared-link-receipts");
    const content = B.withFilesFoldersLinks(base());
    const google = content.activities[0].blocks.find((b) => b.kind === "studentlink" && b.driveOnly);
    assert.equal(google.teacherShare, true);
    assert.equal(content.activities[0].blocks.find((b) => b.id === "rattlesnakes-onedrive-link").teacherShare, undefined);
    B.validate(content.activities[0]);
    const saved = responses(content);
    const grade = (index, shared) => B.grade(content.activities[index], saved[`${index}-blocks`], {}, { content, index, responses: saved, sharedLinks: shared });
    assert.equal(grade(0).passed, false);
    assert.equal(grade(0).results.find((r) => r.id === google.id).message, B.TEACHER_SHARE_MESSAGE);
    assert.equal(grade(0, new Set(["google-file:google-copy-0"])).passed, true);
    saved["0-blocks"][google.id] = "https://docs.google.com/document/d/replacement-copy/edit";
    assert.equal(grade(0, new Set(["google-file:google-copy-0"])).passed, false, "A changed link needs sharing again");
    assert.equal(grade(2).passed, true, "OneDrive links do not need a sharing receipt");

    let row = { student_email: "student@school.nz", kit_id: "kit-files", responses: responses(content), completed_activities: {} };
    const receipts = createSharedLinkReceipts({ pool: null });
    const shares = [];
    let shareError = null;
    const app = express();
    app.use(express.json());
    registerActivityBlocks(app, {
        requireAdminAccess: (_req, res) => res.sendStatus(403),
        normalizeEmail: (value) => value || "", getRequestUserEmail: () => row.student_email, schoolDomain: "school.nz",
        getPracticalSkillsKitDefinition: () => true, getStoredPracticalSkillsKitContent: async () => content,
        getAllPracticalSkillsProgressRows: async () => [row], documentVerification: { get: async () => null },
        savePracticalSkillsKitResponses: async (_email, _kit, next) => { row.responses = next; },
        setPracticalSkillsActivityCompletion: async (_email, _kit, index, complete) => {
            if (complete) row.completed_activities[index] = "saved"; else delete row.completed_activities[index];
            return row;
        },
        syncPracticalSkillsKitCompletion: async () => row, autoEmailKitCertificate: async () => {},
        sharedLinkReceipts: receipts,
        shareDocument: async (args) => { shares.push(args); if (shareError) throw shareError; }
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    const url = (blockId) => `http://127.0.0.1:${server.address().port}/api/practical-skills/blocks/kit-files/0/share-link/${blockId}`;
    const share = (blockId, answers) => fetch(url(blockId), { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driveAccessToken: "student-token", answers }) });
    const answers = row.responses["0-blocks"];

    shareError = Object.assign(new Error("Your Google account cannot share this document."), { status: 403 });
    let response = await share(google.id, answers);
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /cannot share/);
    assert.equal(row.completed_activities[0], undefined, "A failed share never accepts the link");
    assert.equal((await (await fetch(url(google.id))).json()).shared, false);

    shareError = null;
    response = await share(google.id, answers);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.shared, true);
    assert.equal(result.passed, true);
    assert.equal(row.completed_activities[0], "saved");
    assert.deepEqual(shares.at(-1), { studentEmail: "student@school.nz", documentKey: "google-file:google-copy-0", driveAccessToken: "student-token" });
    assert.equal((await (await fetch(url(google.id))).json()).shared, true);
    assert.equal((await share("rattlesnakes-onedrive-link", answers)).status, 404, "OneDrive fields are not shared through Google");
});

test("Teacher Review lists every saved Files & Folders link read-only, without submit or tick state", async (t) => {
    const { createDocumentVerification } = require("../practical-skills/document-verification");
    const content = base();
    const saved = responses(B.withFilesFoldersLinks(content));
    saved["2-blocks"] = { link: "javascript:alert(1)" };
    delete saved["4-blocks"];
    const pool = { query: async (sql) => {
        if (/^\s*(CREATE|ALTER)/.test(sql)) return { rows: [] };
        if (sql.includes("FROM practical_skills_kit_content")) return { rows: [{ content }] };
        if (sql.includes("to_regclass")) return { rows: [{}] };
        if (sql.includes("SELECT student_email, started_at, responses")) return { rows: [{ student_email: "Student@school.nz", started_at: null, responses: saved }] };
        return { rows: [] };
    } };
    const app = express();
    createDocumentVerification({ pool, normalizeEmail: (value) => String(value || "").toLowerCase(),
        requireAdminAccess: (req, res, next) => req.headers["x-teacher"] === "yes" ? next() : res.sendStatus(403) }).register(app);
    const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    const url = `http://127.0.0.1:${server.address().port}/api/admin/kit-submissions?kits=kit-files-folders`;
    assert.equal((await fetch(url)).status, 403);
    const kit = (await (await fetch(url, { headers: { "x-teacher": "yes" } })).json()).kits[0];
    assert.deepEqual(kit.activities.map((activity) => [activity.title, activity.submissionType]),
        ["Rattlesnakes", "Weathering the Storm", "A Bibliography", "Fiction Books", "The Dream Survey Makeover"].map((title) => [title, "links"]));
    const student = kit.students["student@school.nz"];
    assert.deepEqual(student[0].links.map((entry) => entry.url).sort(),
        [link(0), "https://docs.google.com/document/d/google-copy-0/edit"].sort(), "Rattlesnakes shows both Google and OneDrive links");
    assert.deepEqual(student[1].links.map((entry) => entry.url), [link(1)]);
    assert.deepEqual(student[2].links, [], "Unsafe links are not shown");
    assert.deepEqual(student[4].links, []);
    assert.ok(Object.values(student).every((entry) => !("completed" in entry) && !("submittedAt" in entry)));
    const ui = fs.readFileSync(path.join(__dirname, "..", "practical-skills", "teacher-results.js"), "utf8");
    assert.match(ui, /submissionType === "links" \? \[activity\.title\]/, "Link-only activities have no Completed column");
});

test("Files & Folders shows a stand-out OneDrive reminder when a Google link is saved and hides it for OneDrive links", () => {
    const context = vm.createContext({ window: { ActivityBlocks: B }, structuredClone });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "practical-skills", "activity-block-view.js"), "utf8"), context);
    const blocks = [{ id: "link", kind: "studentlink", required: true }];
    const render = (value, noGoogleLinks = true) => context.window.ActivityBlockView.markup(blocks, { link: value }, false, { noGoogleLinks });
    const google = "https://docs.google.com/document/d/1234567890123456789012345/edit";
    assert.match(render(google), /data-google-link-warning role="alert" >/);
    assert.match(render(google), /will NOT earn your tick[\s\S]*OneDrive sharing link instead[\s\S]*Copy link/);
    assert.match(render(link(0)), /data-google-link-warning role="alert" hidden>/);
    assert.match(render(""), /data-google-link-warning role="alert" hidden>/);
    assert.doesNotMatch(render(google, false), /data-google-link-warning/);
    const render_ = fs.readFileSync(path.join(__dirname, "..", "practical-skills", "kit-worksheet-render.js"), "utf8");
    assert.match(render_, /noGoogleLinks: content\.noGoogleLinks === true/);
});

test("all kits require teacher sharing for new Google links but keep unchanged completed ones", () => {
    const content = B.withTeacherShareLinks({ activities: [
        { blocks: [{ id: "doc", kind: "studentlink", required: true }, { id: "off", kind: "studentlink", required: true, teacherShare: false }, { id: "od", kind: "studentlink", noGoogleLinks: true }] },
        { documentCheck: "google-drawings", blocks: [{ id: "drawing", kind: "studentlink", required: true }] }
    ] });
    assert.equal(content.activities[0].blocks[0].teacherShare, true);
    assert.equal(content.activities[0].blocks[1].teacherShare, false);
    assert.equal(content.activities[0].blocks[2].teacherShare, undefined);
    assert.equal(content.activities[1].blocks[0].teacherShare, undefined);
    assert.equal(B.teacherShareKey("https://drive.google.com/drive/folders/folder-123?usp=sharing"), "google-file:folder-123");
    const activity = { blocks: [content.activities[0].blocks[0]] };
    const old = "https://docs.google.com/document/d/old-doc/edit";
    const fresh = B.grade(activity, { doc: "https://docs.google.com/document/d/new-doc/edit" }, {}, { sharedLinks: new Set() });
    assert.equal(fresh.passed, false);
    const kept = B.grade(activity, { doc: old }, {}, { sharedLinks: new Set(), previouslyCompleted: true, previousAnswers: { doc: old } });
    assert.equal(kept.passed, true);
    assert.equal(kept.results[0].unshared, true);
    const changed = B.grade(activity, { doc: old }, {}, { sharedLinks: new Set(), previouslyCompleted: true, previousAnswers: { doc: "https://docs.google.com/document/d/other/edit" } });
    assert.equal(changed.passed, false);
    assert.equal(B.grade(activity, { doc: old }, {}, { sharedLinks: new Set(["google-file:old-doc"]) }).passed, true);
});
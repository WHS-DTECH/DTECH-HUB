"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash, randomUUID } = require("node:crypto");
const JSZip = require("jszip");
const submission = require("../submission-package");
const { createOutcomeArchiveStore, outcomeRepositories } = require("../github-outcome");
const { additionalSlideshowTemplateId, additionalSlideshowPdfTemplateId } = require("../submission-slideshows");

const email = "student@westlandhigh.school.nz";
const repositoryUrl = "https://github.com/student/outcome";
const sha = "a".repeat(40);
const date = "2026-10-22T00:00:00Z";
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const slideUrl = (id) => `https://docs.google.com/presentation/d/${id}/edit`;
const fileUrl = (id) => `https://drive.google.com/file/d/${id}/view`;

async function fixture() {
  const inner = new JSZip();
  inner.file("index.html", "<h1>Final outcome</h1>");
  const binaries = new Map([
    ["client-pdf", Buffer.from("%PDF-client presentation")], ["documentation-pdf", Buffer.from("%PDF-documentation")],
    ["outcome-zip", await inner.generateAsync({ type: "nodebuffer" })], ["trello-pdf", Buffer.from("%PDF-Trello board report")]
  ]);
  const files = new Map(Array.from(binaries, ([id, bytes]) => [id, {
    id, name: `${id}.file`, mimeType: id === "outcome-zip" ? "application/zip" : "application/pdf",
    parents: ["folder"], owners: [{ emailAddress: email }], size: String(bytes.length), md5Checksum: md5(bytes), modifiedTime: date
  }]));
  files.set("client-slides", { id: "client-slides", mimeType: "application/vnd.google-apps.presentation", version: "3", modifiedTime: date });
  files.set("documentation-slides", { id: "documentation-slides", mimeType: "application/vnd.google-apps.presentation", version: "5", modifiedTime: date });
  const documentationSource = { templateId: "submission-documentation-deck", fileUrl: slideUrl("documentation-slides"), documentation: { mode: "existing", readyForStage3: true } };
  const context = { email, activityId: "49", standard_1: "91907", standard_2: "91897", repositories: [{ url: repositoryUrl }],
    evidence: [{ steps: [
      { text: `GITHUB_REPO_URL|${repositoryUrl}` },
      { text: "TRELLO_CARD_URL|https://trello.com/b/abcdefgh" }
    ] }],
    copies: [
      { templateId: "final-client-presentation", fileUrl: slideUrl("client-slides") }, documentationSource,
      { templateId: "client-presentation-pdf", fileUrl: fileUrl("client-pdf"), pdfExport: { sourcePresentationId: "client-slides", sourceVersion: "3", sourceModifiedTime: date, bytes: binaries.get("client-pdf").length } },
      { templateId: "submission-documentation-pdf", fileUrl: fileUrl("documentation-pdf"), pdfExport: { sourcePresentationId: "documentation-slides", sourceVersion: "5", sourceModifiedTime: date, bytes: binaries.get("documentation-pdf").length } },
      { templateId: "final-digital-outcome-zip", fileUrl: fileUrl("outcome-zip"), finalOutcome: { repositoryUrl, commitSha: sha, bytes: binaries.get("outcome-zip").length } },
      { templateId: "submission-trello-report", fileUrl: fileUrl("trello-pdf"), trelloReport: { boardId: "board12345678", generatedAt: date, bytes: binaries.get("trello-pdf").length } },
      { templateId: "practice-trello-report", practiceSubmission: true, fileUrl: fileUrl("practice-pdf"), trelloReport: { boardId: "board12345678", generatedAt: date } },
      { templateId: "submission-additional-slideshows-answer", additionalSlideshows: { answer: "no" } }
    ] };
  context.copies.forEach((record) => {
    const id = submission.submissionDriveFileId(record.fileUrl);
    const metadata = record.pdfExport || record.finalOutcome || record.trelloReport;
    if (metadata && binaries.has(id)) metadata.md5Checksum = md5(binaries.get(id));
  });
  const state = { sha, lastActivity: "2026-10-21T00:00:00Z" };
  const dependencies = {
    driveApiRequest: async (url, options) => { assert.equal(options.accessToken, "student-token"); const id = decodeURIComponent(url.split("/").pop()); if (!files.has(id)) throw new Error("File unavailable"); return files.get(id); },
    githubApiRequest: async (url) => url.includes("/commits/") ? { sha: state.sha } : { private: false, default_branch: "main" },
    getStoredTrelloConnection: async (student) => { assert.equal(student, email); return { trello_token: "private-trello-token" }; },
    trelloApiRequest: async (_url, options) => { assert.equal(options.token, "private-trello-token"); return { id: "board12345678", name: "Final project", url: "https://trello.com/b/abcdefgh", dateLastActivity: state.lastActivity }; }
  };
  const inspect = () => submission.inspectSubmissionPackage({ context, documentationSource, folderId: "folder", token: "student-token", ...dependencies });
  const fetchBinary = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer student-token");
    assert.equal(options.redirect, "error");
    assert.ok(url.startsWith("https://www.googleapis.com/drive/v3/files/"));
    const id = new URL(url).pathname.split("/").pop();
    return new Response(binaries.get(id));
  };
  return { context, files, binaries, state, dependencies, inspect, fetchBinary, documentationSource };
}

async function testPlanAndArchive() {
  const data = await fixture();
  const plan = await data.inspect();
  assert.equal(plan.ready, true);
  data.documentationSource.documentation = { mode: "linked", readyForStage3: false, missingTopics: ["Usability", "Aesthetics"], partial: false };
  assert.equal((await data.inspect()).ready, true, "Expected missing topics do not prevent packaging a current documentation PDF");
  data.documentationSource.documentation.partial = true;
  assert.equal((await data.inspect()).ready, false, "A genuinely unfinished merge must still finish adding available slides");
  data.documentationSource.documentation.partial = false;
  assert.equal(plan.manifest.length, 4);
  assert.equal(plan.components.find((entry) => entry.key === "additional-slideshows-answer").displayStatus, "No");
  assert.equal(plan.components.find((entry) => entry.key === "additional-slideshows-pdf").displayStatus, "Not needed");
  assert.equal(plan.components.find((entry) => entry.key === "trello").fileId, "trello-pdf",
    "The final package uses only the Senior final-report record, not the separate MiddleDTECH practice report");
  assert.ok(!plan.manifest.some((entry) => entry.entryName.includes("practice")));
  data.context.copies = data.context.copies.filter((copy) => copy.templateId !== "submission-additional-slideshows-answer");
  const unanswered = await data.inspect();
  assert.equal(unanswered.ready, false, "The Final Package requires an explicit Stage 6 answer");
  assert.equal(unanswered.components.find((entry) => entry.key === "additional-slideshows-answer").displayStatus, "Choose Yes or No");
  data.context.copies.push({ templateId: "submission-additional-slideshows-answer", additionalSlideshows: { answer: "no" } });
  const response = await submission.createSubmissionZipResponse({ components: plan.components, token: "student-token", fetchRequest: data.fetchBinary });
  const archive = await JSZip.loadAsync(await response.arrayBuffer());
  assert.deepEqual(Object.keys(archive.files).sort(), plan.manifest.map((entry) => entry.entryName).sort(), "The submission contains exactly the files in the checked manifest");
  assert.deepEqual(Object.keys(archive.files).sort(), [
    "Client-Presentation.pdf", "GitHub-Outcome.zip", "Task-List-Documentation.pdf", "Trello-Report.pdf"
  ], "Core package files have readable names without internal identifiers");
  assert.deepEqual(await archive.file("GitHub-Outcome.zip").async("nodebuffer"), data.binaries.get("outcome-zip"), "The GitHub ZIP is kept intact, not unpacked or recompressed");
  assert.equal((await data.inspect()).manifestHash, plan.manifestHash);
  const originalChecksum = data.files.get("outcome-zip").md5Checksum;
  data.files.get("outcome-zip").md5Checksum = "b".repeat(32);
  assert.equal((await data.inspect()).ready, false, "A same-size edited outcome ZIP is not accepted as the original generated version");
  data.files.get("outcome-zip").md5Checksum = originalChecksum;
  const oldRecord = data.context.copies.find((copy) => copy.templateId === "client-presentation-pdf");
  const recordedChecksum = oldRecord.pdfExport.md5Checksum;
  delete oldRecord.pdfExport.md5Checksum;
  oldRecord.copiedAt = "2026-10-22T00:01:00Z";
  assert.equal((await data.inspect()).ready, true, "An unchanged legacy artifact can be verified against its saved timestamp");
  delete oldRecord.copiedAt;
  assert.equal((await data.inspect()).ready, false, "Legacy records without version provenance require regeneration");
  oldRecord.pdfExport.md5Checksum = recordedChecksum;
  data.files.get("client-slides").version = "4";
  assert.equal((await data.inspect()).ready, false, "Changed slides require a new PDF");
  data.files.get("client-slides").version = "3";
  data.state.sha = "b".repeat(40);
  assert.equal((await data.inspect()).ready, false, "A pushed GitHub commit requires a new outcome ZIP");
  data.state.sha = sha;
  data.state.lastActivity = "2026-10-23T00:00:00Z";
  assert.equal((await data.inspect()).ready, false, "New Trello activity requires a new report");
  data.state.lastActivity = "2026-10-21T00:00:00Z";
  data.files.get("client-pdf").parents = ["another-folder"];
  assert.equal((await data.inspect()).ready, false);
  data.files.get("client-pdf").parents = ["folder"];
  data.binaries.set("client-pdf", Buffer.from("%PDF-corrupted contents"));
  const corrupt = await submission.createSubmissionZipResponse({ components: plan.components, token: "student-token", fetchRequest: data.fetchBinary });
  await assert.rejects(corrupt.arrayBuffer(), /integrity|changed|aborted/i, "A corrupt input must abort the package rather than omit a file");
  data.context.copies = data.context.copies.filter((copy) => copy.templateId !== "submission-trello-report");
  assert.equal((await data.inspect()).components.find((entry) => entry.key === "trello").status, "missing");
}

async function testAdditionalSlideshowPackage() {
  const data = await fixture();
  const slideshowId = "550e8400-e29b-41d4-a716-446655440000";
  const sourceId = "additional-slides";
  const pdfId = "additional-pdf";
  const pdfBytes = Buffer.from("%PDF-additional slideshow");
  data.binaries.set(pdfId, pdfBytes);
  data.files.set(sourceId, {
    id: sourceId, mimeType: "application/vnd.google-apps.presentation", version: "7", modifiedTime: date
  });
  data.files.set(pdfId, {
    id: pdfId, name: "Additional-Slideshow.pdf", mimeType: "application/pdf",
    parents: ["folder"], owners: [{ emailAddress: email }], size: String(pdfBytes.length),
    md5Checksum: md5(pdfBytes), modifiedTime: date
  });
  data.context.copies = data.context.copies.filter((copy) => copy.templateId !== "submission-additional-slideshows-answer");
  data.context.copies.push(
    { templateId: "submission-additional-slideshows-answer", additionalSlideshows: { answer: "yes" } },
    { templateId: additionalSlideshowPdfTemplateId(slideshowId), fileName: "Additional-Slideshow.pdf", fileUrl: fileUrl(pdfId),
      pdfExport: { sourcePresentationId: sourceId, sourceVersion: "7", sourceModifiedTime: date, bytes: pdfBytes.length, md5Checksum: md5(pdfBytes) } }
  );
  assert.equal(submission.submissionSummary(data.context.copies).length, 6);
  const orphaned = await data.inspect();
  assert.equal(orphaned.ready, false, "A saved Stage 6 PDF without its linked source is not silently omitted");
  data.context.copies.push(
    { templateId: additionalSlideshowTemplateId(slideshowId), fileName: "Extra evidence", fileUrl: slideUrl(sourceId) }
  );
  const plan = await data.inspect();
  assert.equal(plan.ready, true);
  assert.equal(plan.manifest.length, 5);
  assert.equal(plan.components.find((entry) => entry.key === `additional-${slideshowId}`).entryName, "Additional-Slideshow-1-Extra-evidence.pdf");
  const response = await submission.createSubmissionZipResponse({ components: plan.components, token: "student-token", fetchRequest: data.fetchBinary });
  const archive = await JSZip.loadAsync(await response.arrayBuffer());
  assert.deepEqual(Object.keys(archive.files).sort(), plan.manifest.map((entry) => entry.entryName).sort());
  assert.deepEqual(await archive.file("Additional-Slideshow-1-Extra-evidence.pdf").async("nodebuffer"), pdfBytes);
  const secondId = "550e8400-e29b-41d4-a716-446655440001";
  const secondPdfId = "second-additional-pdf";
  const secondSourceId = "second-additional-slides";
  const secondBytes = Buffer.from("%PDF-second additional slideshow");
  data.binaries.set(secondPdfId, secondBytes);
  data.files.set(secondSourceId, { ...data.files.get(sourceId), id: secondSourceId });
  data.files.set(secondPdfId, { ...data.files.get(pdfId), id: secondPdfId, size: String(secondBytes.length), md5Checksum: md5(secondBytes) });
  data.context.copies.push(
    { templateId: additionalSlideshowTemplateId(secondId), fileName: "../Extra evidence.pdf", fileUrl: slideUrl(secondSourceId) },
    { templateId: additionalSlideshowPdfTemplateId(secondId), fileUrl: fileUrl(secondPdfId),
      pdfExport: { sourcePresentationId: secondSourceId, sourceVersion: "7", sourceModifiedTime: date,
        bytes: secondBytes.length, md5Checksum: md5(secondBytes) } }
  );
  const twoSlideshows = await data.inspect();
  assert.equal(twoSlideshows.ready, true);
  assert.equal(twoSlideshows.manifest.length, 6);
  const combined = await submission.createSubmissionZipResponse({ components: twoSlideshows.components, token: "student-token", fetchRequest: data.fetchBinary });
  const combinedArchive = await JSZip.loadAsync(await combined.arrayBuffer());
  assert.deepEqual(Object.keys(combinedArchive.files).sort(), [
    "Additional-Slideshow-1-Extra-evidence.pdf", "Additional-Slideshow-2-Extra-evidence.pdf",
    "Client-Presentation.pdf", "GitHub-Outcome.zip", "Task-List-Documentation.pdf", "Trello-Report.pdf"
  ], "Both additional PDFs and every required file are included, with unique path-safe names");
  for (const component of twoSlideshows.manifest) {
    assert.deepEqual(await combinedArchive.file(component.entryName).async("nodebuffer"), data.binaries.get(component.fileId));
  }
  assert.deepEqual(submission.submissionSummary(data.context.copies).filter((entry) => entry.entryName).map((entry) => entry.entryName),
    twoSlideshows.manifest.map((entry) => entry.entryName), "Displayed filenames match the archive");
  const secondPdf = data.context.copies.find((copy) => copy.templateId === additionalSlideshowPdfTemplateId(secondId));
  data.context.copies = data.context.copies.filter((copy) => copy !== secondPdf);
  assert.equal((await data.inspect()).ready, false, "A second selected slideshow without its PDF cannot claim readiness");
  data.context.copies.push(secondPdf);
  data.files.get(pdfId).md5Checksum = "b".repeat(32);
  assert.equal((await data.inspect()).ready, false, "A changed additional PDF blocks the package");
  data.files.get(pdfId).md5Checksum = md5(pdfBytes);
  data.files.get(sourceId).version = "8";
  assert.equal((await data.inspect()).ready, false, "A changed additional slideshow requires a fresh PDF");
}

async function testLargePackage() {
  const data = await fixture();
  const plan = await data.inspect();
  const block = Buffer.alloc(1048576);
  Buffer.from("PK\x03\x04").copy(block);
  const checksum = createHash("md5");
  for (let index = 0; index < 170; index += 1) checksum.update(block);
  const large = plan.components.find((entry) => entry.key === "outcome");
  large.bytes = 170 * 1048576;
  large.md5Checksum = checksum.digest("hex");
  const store = createOutcomeArchiveStore({});
  try {
    const snapshot = await store.prepareStream({ email, activityId: "49", metadata: { fileName: "Submission.zip" },
      open: () => submission.createSubmissionZipResponse({ components: plan.components, token: "student-token", fetchRequest: async (url, options) => {
        if (!url.includes("outcome-zip")) return data.fetchBinary(url, options);
        let remaining = 170;
        return new Response(new ReadableStream({ pull(controller) { if (remaining-- > 0) controller.enqueue(block); else controller.close(); } }));
      } }) });
    assert.ok(snapshot.bytes > 170 * 1048576);
    const lease = store.acquire(snapshot.snapshotId, email, "49");
    assert.equal(lease.archive.buffer, undefined, "The combined Otto-sized package is disk-backed");
    const handle = await fs.promises.open(lease.archive.filePath, "r");
    try {
      const footer = Buffer.alloc(22);
      await handle.read(footer, 0, 22, snapshot.bytes - 22);
      assert.equal(footer.readUInt32LE(0), 0x06054b50);
      assert.equal(footer.readUInt16LE(10), 4, "Large package still has all four ZIP entries");
    } finally { await handle.close(); lease.release(); }
  } finally { store.close(); }
}

async function testEndpoints() {
  const data = await fixture();
  const store = createOutcomeArchiveStore({});
  const handlers = new Map();
  const uploads = [];
  const emails = [];
  const notificationErrors = [];
  const moderationCalls = [];
  let programme = "SeniorDTECH";
  let emailFails = false;
  let existing = null;
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const context = vm.createContext({
    ...submission, ...data.dependencies, randomUUID, outcomeArchiveStore: store,
    createModerationSharing: () => async (args) => { moderationCalls.push(args); return { role: "reader", existing: false, discoverable: false }; },
    console: { error: (...args) => notificationErrors.push(args) },
    getPracticalSkillsCertificateTeacherRecipients: async () => ["lead@school.test", email],
    getResearchReportStudentDetails: async () => ({ studentName: "Student <Name>" }),
    sendConfiguredHubEmail: async (message) => { if (emailFails) throw new Error("SMTP unavailable"); emails.push(message); },
    createSubmissionZipResponse: (options) => submission.createSubmissionZipResponse({ ...options, fetchRequest: data.fetchBinary }),
    app: { get: (url, handler) => handlers.set(`GET ${url}`, handler), post: (url, ...chain) => handlers.set(`POST ${url}`, chain) },
    requireActivityWriteAccess: (req, res, next) => req.staff ? next() : res.status(403).json({ error: "Teacher/Admin access is required." }),
    normalizeEmail: (value) => String(value).trim().toLowerCase(),
    isSchoolEmail: (value) => value.endsWith("@westlandhigh.school.nz"),
    SCHOOL_EMAIL_DOMAIN: "westlandhigh.school.nz",
    hasDatabase: true,
    getRequestUserEmail: (req) => req.email,
    getStudentProgrammeFolder: async () => programme,
    normalizeEvidenceStepsPayload: (rows) => rows,
    outcomeRepositories,
    pool: { query: async (_sql, params) => ({ rows: params[1] === email ? [{
      standard_1: data.context.standard_1, standard_2: data.context.standard_2,
      evidence_steps: data.context.evidence, template_copies: data.context.copies
    }] : [] }) },
    resolveOwnedFinalPreparationFolder: async (student, token) => { assert.equal(student, email); assert.equal(token, "student-token"); return "folder"; },
    getDocumentationRecord: () => data.documentationSource,
    withFinalOutcomeLock: async (_key, action) => action(),
    verifyDriveTokenForStudent: async (token, student) => { assert.equal(token, "student-token"); assert.equal(student, email); },
    outcomeDriveUploader: { hasSession: () => false, upload: async (options) => {
      uploads.push(options);
      const archive = await JSZip.loadAsync(fs.readFileSync(options.filePath));
      assert.deepEqual(Object.keys(archive.files).sort(), [
        "Client-Presentation.pdf", "GitHub-Outcome.zip", "Task-List-Documentation.pdf", "Trello-Report.pdf"
      ], "The ZIP passed to Google Drive contains the PDFs as well as the GitHub ZIP");
      for (const [entryName, fileId] of [
        ["Client-Presentation.pdf", "client-pdf"],
        ["Task-List-Documentation.pdf", "documentation-pdf"],
        ["GitHub-Outcome.zip", "outcome-zip"],
        ["Trello-Report.pdf", "trello-pdf"]
      ]) {
        assert.deepEqual(await archive.file(entryName).async("nodebuffer"), data.binaries.get(fileId));
      }
      const file = { id: "submission-zip", mimeType: "application/zip", size: String(options.bytes), md5Checksum: options.md5Checksum };
      data.files.set(file.id, file);
      existing = file;
      return file;
    } },
    driveFindFileByNameInFolder: async () => existing,
    buildDriveFolderUrlFromId: (id) => `https://drive.google.com/drive/folders/${id}`,
    recordTemplateCopyInDb: async (_id, _email, entry) => { data.context.copies = data.context.copies.filter((copy) => copy.templateId !== entry.templateId).concat(entry); }
  });
  const contextStart = server.indexOf("async function loadFinalOutcomeContext(req)");
  const contextEnd = server.indexOf('\napp.post("/api/activities/:id/slideshow-pdf"', contextStart);
  assert.ok(contextStart >= 0 && contextEnd > contextStart);
  vm.runInContext(server.slice(contextStart, contextEnd), context);
  const start = server.indexOf("async function notifyFinalSubmissionPackage(");
  const end = server.indexOf("const outcomeArchiveStore = ", start);
  vm.runInContext(server.slice(start, end), context);
  const request = async (method, body = {}, identity = email) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    const handler = handlers.get(`${method} /api/activities/:id/submission-package`);
    await (Array.isArray(handler) ? handler[0] : handler)({ email: identity, params: { id: "49" }, body }, res);
    return res;
  };
  const notify = async (studentEmail, staff = true) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    const chain = handlers.get("POST /api/activities/:id/submission-package/notify");
    const req = { staff, params: { id: "49" }, body: { studentEmail } };
    await chain[0](req, res, () => chain[1](req, res));
    return res;
  };
  const confirm = async (ready = true, overrides = {}, identity = email) => {
    const current = data.context.copies.find((copy) => copy.templateId === "final-submission-package");
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    await handlers.get("POST /api/activities/:id/submission-package/ready")[0]({
      email: identity, params: { id: "49" },
      body: { ready, fileUrl: current?.fileUrl, builtAt: current?.submissionPackage?.builtAt, ...overrides }
    }, res);
    return res;
  };
  try {
    const share = async (body, identity = email) => {
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
      await handlers.get("POST /api/activities/:id/moderation-sharing")[0]({
        email: identity, params: { id: "49" }, body
      }, res);
      return res;
    };
    const chosen = { target: "selected", fileUrl: fileUrl("student-file"), confirmed: true, driveAccessToken: "student-token" };
    assert.equal((await share(chosen, "")).statusCode, 401, "Moderation sharing requires sign-in");
    programme = "MiddleDTECH";
    assert.equal((await share(chosen)).statusCode, 403, "Moderation sharing is limited to SeniorDTECH");
    programme = "SeniorDTECH";
    assert.equal((await share({ ...chosen, confirmed: false })).statusCode, 400, "Sharing requires explicit confirmation");
    assert.equal((await share({ ...chosen, target: "package" })).statusCode, 409, "A final ZIP must exist before sharing it");
    assert.equal(moderationCalls.length, 0);
    assert.equal((await share(chosen)).statusCode, 200);
    assert.equal(moderationCalls[0].studentEmail, email);
    assert.equal(moderationCalls[0].fileUrl, chosen.fileUrl);
    assert.equal((await confirm()).statusCode, 409, "No ZIP means no readiness confirmation");
    assert.equal((await confirm(true, {}, "")).statusCode, 401);
    assert.equal((await request("GET", {}, "")).statusCode, 401);
    assert.equal((await request("GET")).body.components.length, 6);
    assert.equal((await request("POST", { action: "check" })).statusCode, 400);
    const checked = await request("POST", { action: "check", driveAccessToken: "student-token" });
    assert.equal(checked.body.ready, true);
    assert.ok(!JSON.stringify(checked.body).includes("private-trello-token"));
    assert.equal((await request("POST", { action: "prepare", manifestHash: "old", driveAccessToken: "student-token" })).statusCode, 409);
    const prepared = await request("POST", { action: "prepare", manifestHash: checked.body.manifestHash, driveAccessToken: "student-token" });
    assert.equal(prepared.statusCode, 200);
    assert.equal(emails.length, 0, "Checking and preparing never notify teachers");
    assert.match(prepared.body.snapshot.fileName, /^Final-Submission-student-Task-49-\d{4}-\d{2}-\d{2}T[\d-]+Z\.zip$/,
      "The combined package uses a student/task/date filename, not a UUID or GitHub outcome label");
    const snapshotId = prepared.body.snapshot.snapshotId;
    const saved = await request("POST", { action: "save", snapshotId, driveAccessToken: "student-token" });
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.body.saved.submissionPackage.components.length, 4);
    assert.equal((await share({ ...chosen, target: "package" })).statusCode, 409, "A different ZIP cannot be shared as the saved package");
    assert.equal((await share({ ...chosen, target: "package", fileUrl: saved.body.saved.fileUrl })).statusCode, 200);
    assert.equal(moderationCalls[1].fileUrl, saved.body.saved.fileUrl);
    assert.equal(emails.length, 0, "Saving a package no longer emails teachers");
    assert.equal((await notify(email)).statusCode, 409, "Staff cannot claim readiness on the student's behalf");
    assert.equal((await confirm("true")).statusCode, 400);
    assert.equal((await confirm(true, { builtAt: "old" })).statusCode, 409, "Stale package confirmations are rejected");
    assert.equal((await confirm(true, { fileUrl: fileUrl("another-student") })).statusCode, 409);
    const packageRecord = data.context.copies.find((copy) => copy.templateId === "final-submission-package");
    packageRecord.submissionPackage.notifiedAt = date;
    assert.equal((await confirm()).body.emailNotification.status, "sent", "Legacy package notifications do not suppress readiness emails");
    assert.ok((await request("GET")).body.saved.submissionPackage.readyConfirmedAt);
    assert.ok((await request("GET")).body.saved.submissionPackage.readyNotifiedAt);
    assert.equal(emails.length, 1);
    assert.deepEqual(Array.from(emails[0].to), ["lead@school.test"]);
    assert.equal(emails[0].emailType, "final_submission_ready");
    assert.match(emails[0].subject, /Ready to submit/);
    assert.match(emails[0].html, /ticked the Final Step/);
    assert.match(emails[0].html, /Student &lt;Name&gt;/);
    assert.match(emails[0].html, /Task-List-Documentation.pdf/);
    assert.match(emails[0].html, /not submission to Hapara/);
    assert.match(emails[0].html, /https:\/\/drive.google.com\/file\/d\/submission-zip\/view/);
    assert.equal(emails[0].attachment, undefined, "Email links to the ZIP, not a large attachment");
    assert.equal(uploads[0].folderId, "folder");
    assert.equal(uploads[0].buffer, undefined);
    assert.equal((await request("GET")).body.saved.fileUrl, fileUrl("submission-zip"));
    assert.equal((await request("POST", { action: "save", snapshotId, driveAccessToken: "student-token" })).body.reused, true);
    assert.ok((await request("GET")).body.saved.submissionPackage.readyConfirmedAt,
      "Retrying the same ZIP save preserves the student's confirmation");
    assert.equal(uploads.length, 1);
    assert.equal(emails.length, 1, "Retrying the same saved package does not email again");
    assert.equal((await confirm()).body.emailNotification.status, "already_sent");
    assert.equal((await confirm(false)).body.saved.submissionPackage.readyConfirmedAt, "");
    assert.equal((await confirm()).body.emailNotification.status, "already_sent", "Reticking the same package does not spam teachers");
    delete data.context.copies.find((copy) => copy.templateId === "final-submission-package").submissionPackage.readyNotifiedAt;
    emailFails = true;
    const errorsBefore = notificationErrors.length;
    const failedNotification = await confirm();
    assert.equal(failedNotification.statusCode, 200, "An email failure does not invalidate a saved ZIP");
    assert.equal(failedNotification.body.emailNotification.status, "failed");
    assert.equal(notificationErrors.length, errorsBefore + 1, "Notification failure is logged");
    assert.ok(!failedNotification.body.saved.submissionPackage.readyNotifiedAt);
    assert.ok(failedNotification.body.saved.submissionPackage.readyConfirmedAt, "Email failure preserves readiness");
    emailFails = false;
    assert.equal((await confirm()).body.emailNotification.status, "sent");
    assert.equal(emails.length, 2, "A failed email can be retried on the same saved package");
    assert.equal((await notify(email, false)).statusCode, 403, "Students cannot trigger staff catch-up emails");
    assert.equal((await notify("invalid")).statusCode, 400);
    assert.equal((await notify("missing@westlandhigh.school.nz")).statusCode, 404);
    assert.equal((await notify(email)).body.emailNotification.status, "already_sent");
    delete data.context.copies.find((copy) => copy.templateId === "final-submission-package").submissionPackage.readyNotifiedAt;
    const originalBuiltAt = saved.body.saved.submissionPackage.builtAt;
    assert.equal((await notify(email)).body.emailNotification.status, "sent");
    assert.equal(emails.length, 3, "Staff can send a missing notification without rebuilding the package");
    assert.match(emails[2].html, new RegExp(originalBuiltAt.replace(/\./g, "\\.")));
    assert.equal((await notify(email)).body.emailNotification.status, "already_sent");
    existing = null;
    const rebuilt = await request("POST", { action: "prepare", manifestHash: checked.body.manifestHash, driveAccessToken: "student-token" });
    const newSaved = await request("POST", { action: "save", snapshotId: rebuilt.body.snapshot.snapshotId, driveAccessToken: "student-token" });
    assert.equal(newSaved.statusCode, 200);
    assert.ok(!newSaved.body.saved.submissionPackage.readyConfirmedAt, "New package needs a fresh confirmation");
    assert.ok(!newSaved.body.saved.submissionPackage.readyNotifiedAt);
    assert.equal(emails.length, 3, "Rebuilding alone sends no email");
    data.state.sha = "b".repeat(40);
    assert.equal((await request("POST", { action: "save", snapshotId, driveAccessToken: "student-token" })).statusCode, 409);
    assert.equal(uploads.length, 2, "A newly outdated package cannot be uploaded as current");
  } finally { store.close(); }
}

async function testFrontend() {
  const html = fs.readFileSync(path.join(__dirname, "..", "task-list.html"), "utf8");
  const packagePosition = html.indexOf('<h2 id="task-list-submission-title">');
  const haparaPosition = html.indexOf('<h2 id="task-list-hapara-title">Submit to Hapara</h2>');
  const checklistPosition = html.indexOf('<div class="task-list-main-column">', packagePosition);
  assert.ok(packagePosition >= 0 && haparaPosition > packagePosition && haparaPosition < checklistPosition,
    "Hapara hand-in instructions follow Final Package inside the shared senior final stages");
  assert.ok(!html.includes("https://bit.ly/3us9mgd"), "The public-view link must not appear in the hand-in card");
  assert.match(html.slice(haparaPosition, checklistPosition), /does not submit your assessment/);
  const source = fs.readFileSync(path.join(__dirname, "..", "task-list.js"), "utf8");
  assert.match(html, /id="task-list-hapara-dashboard" class="task-list-hapara-link task-list-hapara-backup" target="_blank" rel="noopener noreferrer" hidden/);
  assert.match(source, /window\.addEventListener\("hub-auth-state-changed", renderHaparaDashboardLink\)/,
    "Dashboard link updates when sign-in or role state changes");
  const finalCard = html.slice(haparaPosition, checklistPosition);
  assert.match(finalCard, /type="checkbox" id="task-list-final-ready" disabled/);
  assert.match(finalCard, /class="task-list-final-confirm-panel"/);
  assert.match(finalCard, /1\. Tick here before you submit/);
  assert.match(finalCard, /2\. Open Hapara and hand in your ZIP/);
  assert.ok(finalCard.indexOf('id="task-list-final-ready"') < finalCard.indexOf('id="task-list-hapara-dashboard"'),
    "The prominent confirmation comes before the dashboard button");
  assert.match(finalCard, /I have checked my Final Package and I am ready to submit/);
  assert.match(source, /handleFinalStepConfirmation\(event\.target\.checked\)/);
  assert.match(source, /#task-list-final-email-retry.*handleFinalStepConfirmation\(true\)/);
  const elements = new Map();
  const makeElement = () => ({ hidden: false, disabled: false, textContent: "", children: [], href: "",
    replaceChildren() { this.children = []; }, append(...children) { this.children.push(...children); },
    removeAttribute(name) { if (name === "href") this.href = ""; } });
  const document = { createElement: makeElement, querySelector: (selector) => {
    if (!elements.has(selector)) elements.set(selector, makeElement());
    return elements.get(selector);
  } };
  const components = submission.submissionSummary([]).map((component) => ({ ...component, status: "ready", message: "Ready" }));
  const saved = { fileUrl: fileUrl("submission-zip"), submissionPackage: { builtAt: date } };
  const state = { selectedId: "49", allItems: [{ id: "49" }], submissionBusy: false };
  const actions = [];
  let failSave = false;
  let emailNotificationFails = false;
  let confirmationFails = false;
  let outdated = false;
  let ready = true;
  let consent = true;
  let moderationResult = { role: "reader", existing: false, discoverable: false };
  const context = vm.createContext({
    document, taskListState: state, hubAccessState: { resolved: true, isStaff: false, isStudent: true },
    window: { confirm: () => consent },
    isSeniorSubmissionTask: () => true, buildTaskListHeaders: (headers) => headers,
    loadJson: async (url, options) => {
      if (url.endsWith("/moderation-sharing")) {
        const body = JSON.parse(options.body);
        assert.equal(body.confirmed, true);
        assert.equal(body.driveAccessToken, "student-token");
        actions.push(body.target);
        return moderationResult;
      }
      if (url.endsWith("/ready")) {
        if (confirmationFails) throw new Error("Readiness save failed");
        const body = JSON.parse(options.body);
        assert.equal(body.fileUrl, saved.fileUrl);
        assert.equal(body.builtAt, saved.submissionPackage.builtAt);
        actions.push("confirm");
        return { saved: { ...saved, submissionPackage: { ...saved.submissionPackage,
          readyConfirmedAt: body.ready ? date : "", readyNotifiedAt: emailNotificationFails ? "" : date } },
          emailNotification: { status: emailNotificationFails ? "failed" : "sent" } };
      }
      return { components: components.map((component) => ({ ...component, status: "unchecked" })), saved };
    },
    requestHubDriveAccessToken: async () => { actions.push("permission"); return { access_token: "student-token" }; },
    fetch: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.driveAccessToken, "student-token");
      actions.push(body.action);
      if (body.action === "check") return { ok: true, json: async () => ({ ready, manifestHash: "c".repeat(64), components }) };
      if (body.action === "prepare") return { ok: true, json: async () => ({ snapshot: { snapshotId: "prepared", expiresAt: Date.now() + 3600000 } }) };
      assert.equal(body.snapshotId, "prepared");
      return { ok: !failSave && !outdated, status: outdated ? 409 : 503,
        json: async () => outdated ? { error: "The final files changed. Check files again." } : failSave ? { error: "Drive unavailable" } : {
          saved
        } };
    }
  });
  const start = source.indexOf("function renderHaparaDashboardLink(");
  const end = source.indexOf("async function fetchMyEvidence(", start);
  vm.runInContext(source.slice(start, end), context);
  context.renderHaparaDashboardLink();
  const dashboard = document.querySelector("#task-list-hapara-dashboard");
  assert.equal(dashboard.href, "https://app.hapara.com/student/");
  assert.equal(dashboard.hidden, false);
  assert.match(dashboard.textContent, /Student Dashboard/);
  assert.ok(!dashboard.textContent.includes("backup"), "The dashboard is now the primary hand-in route");
  assert.ok(!document.querySelector("#task-list-hapara-dashboard-status").textContent.includes("Backup"));
  context.hubAccessState = { resolved: true, isStaff: true, isStudent: true };
  context.renderHaparaDashboardLink();
  assert.equal(dashboard.href, "https://app.hapara.com/");
  assert.match(dashboard.textContent, /Teacher Dashboard/);
  context.hubAccessState = { resolved: false, isStaff: true };
  context.renderHaparaDashboardLink();
  assert.equal(dashboard.hidden, true);
  assert.equal(dashboard.href, "");
  assert.match(document.querySelector("#task-list-hapara-dashboard-status").textContent, /Sign in/);
  delete context.hubAccessState;
  context.renderHaparaDashboardLink();
  assert.equal(dashboard.hidden, true, "No staff dashboard is guessed when access is unresolved or signed out");
  await context.loadSubmissionStage({ id: "49" });
  assert.equal(document.querySelector("#task-list-final-ready").disabled, false);
  assert.equal(document.querySelector("#task-list-final-ready").checked, false);
  const initiallySaved = state.submissionStage.saved;
  state.submissionStage.saved = null;
  context.renderSubmissionStage();
  assert.equal(document.querySelector("#task-list-final-ready").disabled, true, "Final Step requires a saved package");
  state.submissionStage.saved = initiallySaved;
  context.renderSubmissionStage();
  const moderationLink = document.querySelector("#task-list-moderation-link");
  const moderationLabel = document.querySelector("#task-list-moderation-link-label");
  const moderationStatus = document.querySelector("#task-list-moderation-status");
  const moderationInput = document.querySelector("#task-list-moderation-url");
  consent = false;
  await context.handleModerationSharing("package");
  assert.deepEqual(actions, [], "Cancelling does not request a token or share");
  consent = true;
  await context.handleModerationSharing("package");
  assert.equal(moderationLink.value, saved.fileUrl, "The final ZIP link can be copied after sharing");
  assert.equal(moderationLabel.hidden, false);
  assert.match(moderationStatus.textContent, /Viewer access/);
  moderationInput.value = "https://drive.google.com/drive/folders/own-folder";
  moderationResult = { role: "writer", existing: true, discoverable: false };
  await context.handleModerationSharing("selected");
  assert.equal(moderationLabel.hidden, true, "Existing Editor access is not misrepresented as Viewer");
  assert.match(moderationStatus.textContent, /not changed/);
  actions.length = 0;
  assert.equal(document.querySelector("#task-list-submission-files").children.length, 6);
  assert.equal(document.querySelector("#task-list-submission-build").disabled, true);
  assert.equal(document.querySelector("#task-list-submission-open").hidden, false, "Saved package link survives reload without claiming freshness");
  assert.match(document.querySelector("#task-list-submission-saved").textContent, /Last saved final submission ZIP/);
  const fileRow = document.querySelector("#task-list-submission-files").children[0];
  assert.equal(fileRow.children[1].textContent, "\u25cb Not checked", "Unverified files never receive a tick");
  assert.equal(document.querySelector("#task-list-submission-status").className, "");
  state.submissionStage.components = [{ label: "Missing PDF", entryName: "Missing.pdf", status: "missing" },
    { label: "Old PDF", entryName: "Old.pdf", status: "needs-update" }];
  context.renderSubmissionStage();
  assert.equal(document.querySelector("#task-list-submission-files").children[0].children[1].textContent, "\u2717 Missing");
  assert.equal(document.querySelector("#task-list-submission-files").children[1].children[1].textContent, "\u2717 Needs update");
  await context.handleSubmissionStageAction("build");
  assert.deepEqual(actions, [], "Unverified files cannot start a build");
  await context.handleSubmissionStageAction("check");
  assert.equal(document.querySelector("#task-list-submission-build").disabled, false);
  assert.match(state.submissionStage.message, /^4 files verified and ready to build\./,
    "Ready counts actual archive files, not Yes/No or Not needed rows");
  assert.match(state.submissionStage.message, /has not created a ZIP/);
  const firstFile = document.querySelector("#task-list-submission-files").children[0];
  assert.equal(firstFile.children[0].textContent, "Client presentation PDF");
  assert.equal(firstFile.children[1].textContent, "\u2713 Ready");
  assert.equal(firstFile.children[2].textContent, "Client-Presentation.pdf");
  assert.equal(firstFile.children[2].className, "task-list-submission-file-name");
  assert.equal(document.querySelector("#task-list-submission-status").className, "is-success");
  actions.length = 0;
  await context.handleSubmissionStageAction("build");
  assert.deepEqual(actions, ["permission", "prepare", "save"]);
  assert.match(state.submissionStage.message, /No assessment was submitted/);
  assert.match(state.submissionStage.message, /not the Stage 2 GitHub-only ZIP/);
  assert.equal(document.querySelector("#task-list-submission-retry").hidden, true);
  assert.equal(document.querySelector("#task-list-submission-status").className, "is-success");
  assert.ok(!JSON.stringify(state.submissionStage).includes("student-token"));
  failSave = true;
  const pendingBuild = context.handleSubmissionStageAction("build");
  assert.equal(document.querySelector("#task-list-submission-status").className, "",
    "A new operation clears the previous success style before awaiting Drive");
  await pendingBuild;
  assert.equal(document.querySelector("#task-list-submission-status").className, "is-error");
  assert.match(document.querySelector("#task-list-submission-status").textContent, /^\u2717 /);
  assert.equal(document.querySelector("#task-list-submission-retry").hidden, false);
  actions.length = 0;
  failSave = false;
  await context.handleSubmissionStageAction("retry");
  assert.deepEqual(actions, ["permission", "save"], "Retry saves the same package without rebuilding");
  emailNotificationFails = true;
  actions.length = 0;
  await context.handleFinalStepConfirmation(true);
  assert.deepEqual(actions, ["confirm"], "Final Step does not request Drive permission or rebuild");
  assert.match(document.querySelector("#task-list-final-ready-status").textContent, /readiness is saved, but the Lead Teacher email failed/);
  assert.equal(document.querySelector("#task-list-final-ready").checked, true);
  assert.equal(document.querySelector("#task-list-final-email-retry").hidden, false);
  assert.equal(document.querySelector("#task-list-submission-open").hidden, false, "Saved ZIP remains available when email fails");
  emailNotificationFails = false;
  await context.handleFinalStepConfirmation(true);
  assert.equal(document.querySelector("#task-list-final-email-retry").hidden, true);
  assert.match(document.querySelector("#task-list-final-ready-status").textContent, /Lead Teachers have been emailed/);
  await context.handleFinalStepConfirmation(false);
  assert.equal(document.querySelector("#task-list-final-ready").checked, false);
  confirmationFails = true;
  await context.handleFinalStepConfirmation(true);
  assert.equal(document.querySelector("#task-list-final-ready").checked, false, "Failed persistence cannot show a saved tick");
  assert.match(document.querySelector("#task-list-final-ready-status").textContent, /Readiness save failed/);
  confirmationFails = false;
  outdated = true;
  await context.handleSubmissionStageAction("build");
  assert.equal(state.submissionStage.ready, false);
  assert.equal(state.submissionStage.snapshot, null);
  assert.equal(document.querySelector("#task-list-submission-build").disabled, true);
  assert.equal(document.querySelector("#task-list-submission-retry").hidden, true);
  outdated = false;
  ready = false;
  await context.handleSubmissionStageAction("check");
  assert.equal(document.querySelector("#task-list-submission-build").disabled, true);
  assert.equal(document.querySelector("#task-list-submission-status").className, "is-error");
}

async function main() {
  await testPlanAndArchive();
  await testAdditionalSlideshowPackage();
  await testLargePackage();
  await testEndpoints();
  await testFrontend();
  console.log("Submission package regressions passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
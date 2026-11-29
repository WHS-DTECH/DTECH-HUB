"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const { PDFParse } = require("pdf-parse");
const report = require("../trello-report");
const { outcomeRepositories, createOutcomeArchiveStore, createGithubZipSizeReader } = require("../github-outcome");
const { createDriveResumableUploader } = require("../drive-resumable-upload");

const email = "student@westlandhigh.school.nz";
const board = { id: "board12345678", name: "VP-TaskList - DTECH26", url: "https://trello.com/b/abcdefgh" };
const lists = [{ id: "todo", name: "To Do", pos: 1 }, { id: "done", name: "Done", pos: 2 }];
const cards = [{ id: "card12345678", idList: "todo", name: "Survey client using Google Form", desc: "Folder organisation; Shared permissions; Version history; File naming conventions", url: "https://trello.com/c/ijklmnop", due: null, pos: 1 }];
const evidence = [{ standard: "project-management", steps: [{ text: `TRELLO_CARD_URL|${board.url}/my-board` }] }];

async function testPdfAndStore() {
  assert.equal(report.parseReportTrelloUrl("https://evil.test/b/abcdefgh"), null);
  assert.equal(report.parseReportTrelloUrl("https://trello.com.evil.test/b/abcdefgh"), null);
  assert.equal(report.trelloReportSources([...evidence, ...evidence]).length, 1);
  const boards = await report.resolveReportBoards([{ type: "c", id: "ijklmnop" }, { type: "b", id: board.id }], "student-token", async (url, options) => {
    assert.equal(options.token, "student-token");
    return url.includes("/cards/") ? { idBoard: board.id } : board;
  });
  assert.equal(boards.length, 1, "Card and board links resolve to one board");
  const options = { board, lists, cards, email, activityId: "49", generatedAt: "2026-10-22T00:00:00Z" };
  const buffer = await report.createTrelloReportPdf(options);
  const parser = new PDFParse({ data: buffer, verbosity: 0 });
  try {
    const pdf = await parser.getText();
    assert.equal(pdf.total, 2, "A short report has a cover and card details, not extra footer-only pages");
    for (const text of [board.name, "TRELLO BOARD REPORT", email, "Survey client using Google Form", "Folder organisation", "List: To Do", "Due: Not set", "Page 2 of 2"]) assert.ok(pdf.text.includes(text), text);
    assert.ok(!pdf.text.includes("1970"));
  } finally { await parser.destroy(); }
  const practicePdf = await report.createTrelloReportPdf({ ...options, practice: true });
  const practiceParser = new PDFParse({ data: practicePdf, verbosity: 0 });
  try {
    const pdf = await practiceParser.getText();
    assert.ok(pdf.text.includes("TRELLO REPORT - PRACTICE SUBMISSION (NOT FINAL)"));
    assert.ok(!pdf.text.includes("TRELLO BOARD REPORT"));
  } finally { await practiceParser.destroy(); }
  const smallBoardPdf = await report.createTrelloReportPdf({
    ...options,
    lists: [{ id: "todo", name: "TODO", pos: 1 }, { id: "doing", name: "DOING", pos: 2 }, { id: "done", name: "DONE", pos: 3 }],
    cards: [{ ...cards[0], idList: "todo", name: "Test the Trello Licence Kit", desc: "Pass: all steps worked." }]
  });
  const smallBoardParser = new PDFParse({ data: smallBoardPdf, verbosity: 0 });
  try {
    const pdf = await smallBoardParser.getText();
    for (const text of ["Test the Trello Licence Kit", "TODO: 1 card", "DOING: 0 cards", "DONE: 0 cards"]) assert.ok(pdf.text.includes(text), text);
  } finally { await smallBoardParser.destroy(); }
  const longPdf = await report.createTrelloReportPdf({ ...options, cards: [{ ...cards[0], desc: `${"Detailed project evidence. ".repeat(900)} END_OF_DESCRIPTION`, closed: true, due: "2026-11-01T00:00:00Z" }] });
  const longParser = new PDFParse({ data: longPdf, verbosity: 0 });
  try {
    const pdf = await longParser.getText();
    assert.ok(pdf.total > 2);
    assert.ok(pdf.text.includes("END_OF_DESCRIPTION"), "Long descriptions remain complete across page breaks");
    assert.ok(pdf.text.includes("Archived card"));
    assert.ok(pdf.text.includes(`Page ${pdf.total} of ${pdf.total}`));
  } finally { await longParser.destroy(); }
  assert.throws(() => report.createTrelloReportPdf({ ...options, cards: Array(501).fill(cards[0]) }), /500 cards/);
  assert.throws(() => report.createTrelloReportPdf({ ...options, cards: [{ ...cards[0], idList: "missing" }] }), /board changed/);
  let now = 100;
  const store = report.createTrelloReportStore({ now: () => now, ttlMs: 10, maxCacheBytes: buffer.length });
  const first = store.save({ ...options, buffer });
  assert.deepEqual(store.read(first.snapshotId, email, "49").buffer, buffer);
  assert.throws(() => store.read(first.snapshotId, "other@westlandhigh.school.nz", "49"), /expired/);
  const second = store.save({ ...options, buffer });
  assert.throws(() => store.read(first.snapshotId, email, "49"), /expired/);
  now += 11;
  assert.throws(() => store.read(second.snapshotId, email, "49"), /expired/);
}

async function testSavedRecordIsolation() {
  const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  let queryValues = null;
  const context = vm.createContext({
    hasDatabase: true,
    DOCUMENTATION_TEMPLATE_ID: "submission-documentation-deck",
    additionalSlideshowId: () => "",
    pool: { query: async (_query, values) => { queryValues = values; } }
  });
  const start = source.indexOf("async function recordTemplateCopyInDb(");
  const end = source.indexOf("async function canManagePracticalSchedule(", start);
  vm.runInContext(source.slice(start, end), context);
  await context.recordTemplateCopyInDb("49", email, {
    templateId: "practice-trello-report",
    templateTitle: "Trello Report Practice Submission",
    practiceSubmission: false,
    fileName: "Trello-Report-Practice.pdf",
    fileUrl: "https://drive.google.com/file/d/practice/view",
    trelloReport: { boardId: board.id, boardName: board.name, generatedAt: "2026-10-22T00:00:00Z", bytes: 42 }
  });
  const practice = JSON.parse(queryValues[3]);
  assert.equal(practice.templateId, "practice-trello-report");
  assert.equal(practice.practiceSubmission, true, "The server normalizes the practice marker instead of trusting client input");
  assert.equal(practice.trelloReport.boardId, board.id);
  await context.recordTemplateCopyInDb("49", email, { templateId: "submission-trello-report", fileUrl: "https://drive.google.com/file/d/final/view" });
  const final = JSON.parse(queryValues[3]);
  assert.equal(final.templateId, "submission-trello-report");
  assert.equal(final.practiceSubmission, undefined, "Senior final reports retain their existing record shape");
}

async function testEndpoints() {
  const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const handlers = new Map();
  let allocation = { standard_1: "91907", standard_2: "91897", evidence_steps: evidence, template_copies: [] };
  let connected = true;
  let programmeFolder = "SeniorDTECH";
  let ownerEmail = email;
  let existingFile = null;
  const uploads = [];
  const records = [];
  const permissionGrants = [];
  const context = vm.createContext({
    ...report, outcomeRepositories, createOutcomeArchiveStore, createGithubZipSizeReader, createDriveResumableUploader, createHash,
    GITHUB_TOKEN: "configured", SCHOOL_EMAIL_DOMAIN: "westlandhigh.school.nz", hasDatabase: true,
    normalizeEmail: (value) => String(value || "").trim().toLowerCase(), getRequestUserEmail: (req) => req.email,
    getStudentProgrammeFolder: async () => programmeFolder, normalizeEvidenceStepsPayload: (value) => value,
    getStudentTaskListDriveFolder: async () => ({ folderId: "middle-project", folderName: "MDTECH Project", programmeFolder }),
    getPracticalSkillsCertificateTeacherRecipients: async () => ["teacher@westlandhigh.school.nz"],
    isSchoolEmail: (value) => String(value || "").endsWith("@westlandhigh.school.nz"),
    withFinalOutcomeLock: async (_key, work) => work(),
    pool: { query: async () => ({ rows: allocation ? [allocation] : [] }) },
    app: { get: (url, handler) => handlers.set(`GET ${url}`, handler), post: (url, handler) => handlers.set(`POST ${url}`, handler) },
    requireActivityWriteAccess: (_req, _res, next) => next(),
    getStoredTrelloConnection: async () => connected ? { trello_token: "private-trello-token" } : null,
    trelloApiRequest: async (url, options) => {
      assert.equal(options.token, "private-trello-token");
      if (url.endsWith("/lists")) return lists;
      if (url.endsWith("/cards")) return cards;
      return board;
    },
    githubApiRequest() {}, withResearchReportLock: async (_key, work) => work(),
    verifyDriveTokenForStudent: async (token, student) => { assert.equal(token, "student-drive-token"); assert.equal(student, email); },
    resolveStudentDriveSetupState: async () => ({ processAssessmentFolderId: "folder" }),
    driveApiRequest: async (url, options = {}) => {
      if (url.endsWith("/uploaded-pdf/permissions")) {
        if (options.method === "POST") {
          permissionGrants.push({ fileId: "uploaded-pdf", ...options.body });
          return { id: "teacher-permission", ...options.body };
        }
        return { permissions: [] };
      }
      if (url.endsWith("/uploaded-pdf")) return { id: "uploaded-pdf", trashed: false, capabilities: { canShare: true } };
      if (url.endsWith("/folder")) return { id: "folder", name: "Process Assessment", mimeType: "application/vnd.google-apps.folder", owners: [{ emailAddress: ownerEmail }], parents: ["senior"] };
      if (url.endsWith("/middle-project")) return { id: "middle-project", name: "MDTECH Project", mimeType: "application/vnd.google-apps.folder", owners: [{ emailAddress: ownerEmail }], parents: ["middle-parent"] };
      if (url.endsWith("/middle-parent")) return { id: "middle-parent", name: "MiddleDTECH" };
      if (url.endsWith("/existing-pdf")) return { mimeType: "application/pdf", size: uploads[0].buffer.length, md5Checksum: createHash("md5").update(uploads[0].buffer).digest("hex") };
      return { id: "senior", name: "SeniorDTECH" };
    },
    driveFindFileByNameInFolder: async () => existingFile,
    driveUploadBinaryFile: async (options) => { uploads.push(options); return { id: "uploaded-pdf" }; },
    buildDriveFolderUrlFromId: (id) => `https://drive.google.com/drive/folders/${id}`,
    recordTemplateCopyInDb: async (_activityId, _email, entry) => records.push(entry)
  });
  const start = source.indexOf("const trelloReportStore = ");
  const end = source.indexOf("// Public-repo-only analysis:", start);
  const middleFolderStart = source.indexOf("async function resolveOwnedMiddleTaskListFolder(");
  const middleFolderEnd = source.indexOf("async function loadFinalOutcomeContext(", middleFolderStart);
  programmeFolder = "MiddleDTECH";
  vm.runInContext(source.slice(middleFolderStart, middleFolderEnd), context);
  assert.equal(await context.resolveOwnedMiddleTaskListFolder(email, "student-drive-token"), "middle-project");
  programmeFolder = "SeniorDTECH";
  vm.runInContext(source.slice(start, end), context);
  const request = async (method, body = {}, identity = email) => {
    const res = { statusCode: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; }, type(value) { this.contentType = value; return this; }, send(value) { this.body = value; return this; } };
    await handlers.get(`${method} /api/activities/:id/trello-report`)({ email: identity, params: { id: "49" }, body }, res);
    return res;
  };
  assert.equal((await request("GET", {}, "")).statusCode, 401);
  const loaded = await request("GET");
  assert.equal(loaded.body.boards.length, 1);
  assert.ok(!JSON.stringify(loaded.body).includes("private-trello-token"));
  assert.equal((await request("POST", { action: "prepare", boardId: "unlinked" })).statusCode, 400);
  connected = false;
  assert.equal((await request("GET")).body.connected, false);
  assert.equal((await request("POST", { action: "prepare", boardId: board.id })).statusCode, 409);
  connected = true;
  const prepared = await request("POST", { action: "prepare", boardId: board.id });
  assert.equal(prepared.statusCode, 200);
  const snapshotId = prepared.body.snapshot.snapshotId;
  programmeFolder = "MiddleDTECH";
  assert.equal((await request("POST", { action: "save", snapshotId, driveAccessToken: "student-drive-token" })).statusCode, 409,
    "A Senior report preview cannot be saved as a MiddleDTECH practice submission");
  programmeFolder = "SeniorDTECH";
  const download = await request("POST", { action: "download", snapshotId });
  assert.equal(download.contentType, "application/pdf");
  assert.equal(download.body.subarray(0, 4).toString(), "%PDF");
  ownerEmail = "teacher@westlandhigh.school.nz";
  assert.equal((await request("POST", { action: "save", snapshotId, driveAccessToken: "student-drive-token" })).statusCode, 409);
  assert.equal(uploads.length, 0);
  ownerEmail = email;
  const saved = await request("POST", { action: "save", snapshotId, driveAccessToken: "student-drive-token" });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(uploads[0].buffer, download.body, "The downloaded and uploaded PDF bytes match exactly");
  assert.equal(uploads[0].existingFileId, undefined);
  assert.equal(records[0].trelloReport.boardId, board.id);
  existingFile = { id: "existing-pdf" };
  assert.equal((await request("POST", { action: "save", snapshotId, driveAccessToken: "student-drive-token" })).body.reused, true);
  assert.equal(uploads.length, 1);
  allocation.template_copies = [records[0]];
  assert.equal((await request("GET")).body.saved.trelloReport.boardName, board.name);
  const seniorSaved = records[0];
  programmeFolder = "MiddleDTECH";
  ownerEmail = "teacher@westlandhigh.school.nz";
  const middleLoaded = await request("GET");
  assert.equal(middleLoaded.statusCode, 200);
  assert.equal(middleLoaded.body.practice, true);
  assert.equal(middleLoaded.body.saved, null, "A MiddleDTECH practice report cannot load the Senior final report record");
  const middlePrepared = await request("POST", { action: "prepare", boardId: board.id });
  assert.equal(middlePrepared.statusCode, 200);
  const middleSnapshotId = middlePrepared.body.snapshot.snapshotId;
  programmeFolder = "SeniorDTECH";
  assert.equal((await request("POST", { action: "save", snapshotId: middleSnapshotId, driveAccessToken: "student-drive-token" })).statusCode, 409,
    "A MiddleDTECH practice preview cannot be saved as a Senior final report");
  programmeFolder = "MiddleDTECH";
  const middleDownload = await request("POST", { action: "download", snapshotId: middleSnapshotId });
  const middleParser = new PDFParse({ data: middleDownload.body, verbosity: 0 });
  try {
    assert.ok((await middleParser.getText()).text.includes("PRACTICE SUBMISSION (NOT FINAL)"));
  } finally { await middleParser.destroy(); }
  const beforeMiddleSaveUploads = uploads.length;
  assert.equal((await request("POST", { action: "save", snapshotId: middleSnapshotId, driveAccessToken: "student-drive-token" })).statusCode, 409);
  assert.equal(uploads.length, beforeMiddleSaveUploads, "A report cannot save into a folder owned by someone else");
  ownerEmail = email;
  existingFile = null;
  const middleSaved = await request("POST", { action: "save", snapshotId: middleSnapshotId, driveAccessToken: "student-drive-token" });
  assert.equal(middleSaved.statusCode, 200);
  assert.equal(uploads[1].folderId, "middle-project");
  assert.match(middleSaved.body.saved.fileName, /Trello-Report-Practice/);
  const practiceSavedRecord = records[records.length - 1];
  assert.equal(practiceSavedRecord.templateId, "practice-trello-report");
  assert.equal(practiceSavedRecord.practiceSubmission, true);
  assert.equal(middleSaved.body.saved.practiceSubmission, true);
  assert.deepEqual(permissionGrants, [{ fileId: "uploaded-pdf", type: "user", role: "reader", emailAddress: "teacher@westlandhigh.school.nz" }],
    "Practice PDFs are shared read-only with the designated DTECH Lead Teacher");
  allocation.template_copies = [seniorSaved, practiceSavedRecord];
  assert.equal((await request("GET")).body.saved.templateId, "practice-trello-report");
  programmeFolder = "SeniorDTECH";
  assert.equal((await request("GET")).body.saved.templateId, "submission-trello-report");
  assert.equal(allocation.template_copies.length, 2, "Saving a practice report preserves the separate final report");
  programmeFolder = "Other";
  assert.equal((await request("GET")).statusCode, 403);
  programmeFolder = "SeniorDTECH";
  allocation.evidence_steps = [];
  assert.equal((await request("POST", { action: "download", snapshotId })).statusCode, 409);
  allocation = null;
  assert.equal((await request("GET")).statusCode, 404);
}

async function testFrontend() {
  const source = fs.readFileSync(path.join(__dirname, "..", "task-list.js"), "utf8");
  const elements = new Map();
  const makeElement = () => ({ hidden: false, disabled: false, value: "", textContent: "", children: [],
    replaceChildren() { this.children = []; }, append(child) { this.children.push(child); }, click() { this.clicked = true; }, remove() {} });
  const document = {
    querySelector: (selector) => { if (!elements.has(selector)) elements.set(selector, makeElement()); return elements.get(selector); },
    createElement: makeElement, body: makeElement()
  };
  const snapshot = { snapshotId: "pdf-preview", boardId: board.id, fileName: "trello-report.pdf", expiresAt: Date.now() + 900000 };
  let saved = { fileUrl: "https://drive.google.com/file/d/trello-pdf/view", trelloReport: { boardName: board.name, generatedAt: "2026-10-22T00:00:00Z" } };
  let connected = true;
  let boards = [board];
  let practice = false;
  let failSave = false;
  const actions = [];
  const taskListState = { selectedId: "49", allItems: [{ id: "49" }], trelloReportBusy: false };
  const context = vm.createContext({
    taskListState, document, isSeniorSubmissionTask: () => true, isTrelloReportTask: () => true, buildTaskListHeaders: (headers) => headers,
    loadJson: async (_url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (body.action) actions.push(body.action);
      if (body.action === "prepare") return { snapshot };
      if (body.action === "save") {
        assert.equal(body.snapshotId, snapshot.snapshotId);
        if (failSave) throw new Error("Drive upload unavailable");
        return { saved };
      }
      return { boards, connected, saved, practice };
    },
    fetch: async (_url, options) => { actions.push("download"); assert.equal(JSON.parse(options.body).snapshotId, snapshot.snapshotId); return { ok: true, blob: async () => Buffer.from("%PDF") }; },
    requestHubDriveAccessToken: async () => { actions.push("permission"); return { access_token: "student-drive-token" }; },
    URL: { createObjectURL: () => "blob:report", revokeObjectURL() {} }, setTimeout: (callback) => callback()
  });
  const start = source.indexOf("function renderTrelloReportState(");
  const end = source.indexOf("async function fetchMyEvidence(", start);
  vm.runInContext(source.slice(start, end), context);
  await context.loadTrelloReport({ id: "49" });
  assert.equal(taskListState.trelloReport.boardId, board.id);
  assert.equal(document.querySelector("#task-list-trello-report-open").hidden, false);
  await context.handleTrelloReportAction("generate");
  assert.deepEqual(actions, ["permission", "prepare", "download", "save"]);
  assert.equal(document.body.children[0].download, snapshot.fileName);
  assert.equal(document.body.children[0].clicked, true);
  assert.equal(document.querySelector("#task-list-trello-report-retry").hidden, true);
  failSave = true;
  await context.handleTrelloReportAction("generate");
  assert.match(taskListState.trelloReport.message, /PDF download started, but Google Drive save failed/);
  assert.equal(document.querySelector("#task-list-trello-report-retry").hidden, false);
  actions.length = 0;
  failSave = false;
  await context.handleTrelloReportAction("retry");
  assert.deepEqual(actions, ["permission", "save"], "Retry never regenerates or downloads a different report");
  assert.equal(document.querySelector("#task-list-trello-report-retry").hidden, true);
  taskListState.trelloReport.snapshot.expiresAt = Date.now() - 1;
  context.renderTrelloReportState();
  assert.equal(document.querySelector("#task-list-trello-report-retry").disabled, true);
  boards = [board, { ...board, id: "otherboard123" }];
  await context.loadTrelloReport({ id: "49" });
  assert.equal(taskListState.trelloReport.boardId, "");
  assert.equal(document.querySelector("#task-list-trello-report-generate").disabled, true);
  connected = false;
  boards = [];
  await context.loadTrelloReport({ id: "49" });
  assert.equal(document.querySelector("#task-list-trello-report-connect").hidden, false);
  connected = true;
  boards = [board];
  practice = true;
  snapshot.expiresAt = Date.now() + 900000;
  saved = { fileUrl: "https://drive.google.com/file/d/practice-pdf/view", trelloReport: { boardName: board.name, generatedAt: "2026-10-22T00:00:00Z" } };
  await context.loadTrelloReport({ id: "49" });
  assert.equal(document.querySelector("#task-list-trello-report-practice-note").hidden, false);
  assert.equal(document.querySelector("#task-list-trello-report-kicker").textContent, "PRACTICE SUBMISSION");
  assert.equal(document.querySelector("#task-list-trello-report-generate").textContent, "Create practice submission");
  actions.length = 0;
  await context.handleTrelloReportAction("generate");
  assert.match(taskListState.trelloReport.message, /Practice submission received and saved to MDTECH Project/);
}

function testTeacherPracticeReportRetrieval() {
  const source = fs.readFileSync(path.join(__dirname, "..", "teacher-view.js"), "utf8");
  const host = { children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
  const makeElement = () => ({ children: [], textContent: "", append(child) { this.children.push(child); } });
  const context = vm.createContext({
    practiceTrelloReportsHost: host,
    document: { createElement: makeElement }
  });
  const start = source.indexOf("function renderPracticeTrelloReports(");
  const end = source.indexOf("async function renderNzqaStandardsSnapshot(", start);
  vm.runInContext(source.slice(start, end), context);
  context.renderPracticeTrelloReports([{
    project_id: "49",
    project_name: "Trello Lesson 1",
    students: [{
      email,
      template_copies: [
        { templateId: "submission-trello-report", fileUrl: "https://drive.google.com/file/d/final/view" },
        { templateId: "practice-trello-report", practiceSubmission: true, fileUrl: "https://drive.google.com/file/d/practice-pdf/view",
          trelloReport: { boardName: board.name, generatedAt: "2026-10-22T00:00:00Z" } }
      ]
    }]
  }], new Map([["49", { name: "Trello Lesson 1" }]]));
  assert.equal(host.children.length, 1, "Only practice records are shown in the teacher practice-submissions list");
  const card = host.children[0];
  assert.ok(card.children.some((child) => child.textContent.includes("Practice submission")));
  assert.ok(card.children.some((child) => child.textContent.includes(email)));
  assert.ok(card.children.some((child) => child.textContent.includes(board.name)));
  assert.equal(card.children[card.children.length - 1].href, "https://drive.google.com/file/d/practice-pdf/view");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8"), /'template_copies', pi\.template_copies/,
    "The teacher-only project-interest response includes saved report records");
}

async function main() {
  await testPdfAndStore();
  await testSavedRecordIsolation();
  await testEndpoints();
  await testFrontend();
  testTeacherPracticeReportRetrieval();
  console.log("Trello report regressions passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
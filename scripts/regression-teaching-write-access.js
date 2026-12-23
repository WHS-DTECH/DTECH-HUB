"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const multer = require("multer");

const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
const teacher = "teacher@westlandhigh.school.nz";
const student = "student@westlandhigh.school.nz";

function extract(start, end = "\napp.") {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}

async function fixture(t) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const identity = { teacher, student, outside: "outside@example.com",
      malformed: `outside@example.com,${teacher}` }[req.get("authorization")];
    if (identity) {
      req.auth_identity = { verified: true, email: identity };
      req.authenticated_email = identity;
    }
    next();
  });
  const memoryPracticalEvents = [];
  const memoryUnitPlans = new Map();
  const memoryLessons = new Map();
  const memoryStudentTrackerComments = new Map();
  const sentEmails = [];
  let uploadsProcessed = 0;
  const upload = multer({ storage: multer.memoryStorage() });
  const context = vm.createContext({
    app, console, hasDatabase: false, memoryPracticalEvents, memoryPracticalEventId: 1,
    memoryUnitPlans, memoryLessons, memoryStudentTrackerComments,
    SCHOOL_EMAIL_DOMAIN: "westlandhigh.school.nz",
    smtpTransporter: {}, SMTP_FROM: "hub@westlandhigh.school.nz",
    sendConfiguredHubEmail: async (email) => { sentEmails.push(email); },
    normalizeEmail: (value) => String(value || "").trim().toLowerCase(),
    isSchoolEmail: (email) => email.endsWith("@westlandhigh.school.nz"),
    getRequestUserEmail: (req) => req.authenticated_email || req.headers["x-user-email"] || "",
    resolveActivityWriteAccess: async (email) => ({ email, allowed: email === teacher || email === `outside@example.com,${teacher}` }),
    effectiveAuthMode: "hybrid",
    normalizeDateOnly: (value) => String(value || ""),
    buildUnitPlanPayload: (body, email) => ({ ...body, created_by_email: email }),
    saveUnitPlanPayload: async (payload) => { memoryUnitPlans.set(payload.id, payload); return payload; },
    syncUnitPlanLessonsToLibrary: async () => 0,
    lessonResourceUpload: {
      fields: (fields) => {
        const handler = upload.fields(fields);
        return (req, res, next) => { uploadsProcessed++; handler(req, res, next); };
      }
    }
  });
  vm.runInContext([
    extract("function isSingleSchoolEmail(", "\nfunction parseTrelloCardIdentifier("),
    extract("async function requireActivityWriteAccess(", "\nfunction requireSchoolAccountAccess("),
    extract('app.post("/api/student-tracker/email-summary"'),
    extract('app.post("/api/practicals/events"'),
    extract('app.post("/api/unit-plans/resync-lessons"'),
    extract('app.post("/api/unit-plans",'),
    extract('app.put("/api/unit-plans/:id"'),
    extract('app.delete("/api/practicals/events/:id"'),
    extract('app.post("/api/lessons",')
  ].join("\n"), context);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const request = (url, method, auth, body) => fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method,
    headers: { "Content-Type": "application/json", "x-user-email": teacher, ...(auth ? { Authorization: auth } : {}) },
    body: JSON.stringify(body)
  });
  return { request, memoryPracticalEvents, memoryUnitPlans, memoryLessons, sentEmails, uploadsProcessed: () => uploadsProcessed };
}

test("teaching mutations require a verified teacher, ignoring forged body, query and header identities", async (t) => {
  const f = await fixture(t);
  const forged = { user_email: teacher, created_by_email: teacher, title: "Test", start_date: "2026-01-01",
    id: "unit", topic: "Topic", year_level: "7", lesson_title: "Lesson", lesson_type: "Lesson",
    activity_name: "Activity", lesson_year_level: "7", lesson_focus: "Focus" };
  const routes = [
    ["/api/practicals/events", "POST"],
    [`/api/practicals/events/1?user_email=${teacher}`, "DELETE"],
    [`/api/unit-plans/resync-lessons?user_email=${teacher}`, "POST"],
    ["/api/unit-plans", "POST"],
    ["/api/unit-plans/unit", "PUT"],
    ["/api/lessons", "POST"]
  ];
  for (const [url, method] of routes) {
    assert.equal((await f.request(url, method, "", forged)).status, 401, `${method} ${url}: unsigned`);
    assert.equal((await f.request(url, method, "outside", forged)).status, 401, `${method} ${url}: outside domain`);
    assert.equal((await f.request(url, method, "student", forged)).status, 403, `${method} ${url}: student`);
  }
  assert.equal(f.uploadsProcessed(), 0, "Unauthorized uploads are rejected before multipart processing");
  assert.equal(f.memoryPracticalEvents.length, 0);
  assert.equal(f.memoryUnitPlans.size, 0);
  assert.equal(f.memoryLessons.size, 0);
});

test("student summary emails accept only one school recipient", async (t) => {
  const f = await fixture(t);
  const summaries = [{ standard: "12345", label: "Progress", html: "<p>Example</p>" }];
  const invalid = [
    "outside@example.com,student@westlandhigh.school.nz",
    "student@westlandhigh.school.nz,outside@example.com",
    "Name <outside@example.com>, student@westlandhigh.school.nz",
    "outside@example.com;student@westlandhigh.school.nz",
    "student (comment)@westlandhigh.school.nz",
    "stu dent@westlandhigh.school.nz",
    ".student@westlandhigh.school.nz",
    "student..name@westlandhigh.school.nz"
  ];
  for (const student_email of invalid) {
    const response = await f.request("/api/student-tracker/email-summary", "POST", "teacher", { student_email, summaries });
    assert.equal(response.status, 400, student_email);
  }
  assert.equal((await f.request("/api/student-tracker/email-summary", "POST", "malformed",
    { student_email: student, summaries })).status, 400);
  assert.equal((await f.request("/api/student-tracker/email-summary", "POST", "student",
    { student_email: student, summaries })).status, 403);
  assert.equal(f.sentEmails.length, 0);

  const response = await f.request("/api/student-tracker/email-summary", "POST", "teacher",
    { student_email: "Student.Name@westlandhigh.school.nz", summaries });
  assert.equal(response.status, 200);
  assert.equal(f.sentEmails.length, 1);
  assert.equal(f.sentEmails[0].to, "student.name@westlandhigh.school.nz");
  assert.equal(f.sentEmails[0].cc, teacher);
});

test("verified teachers retain teaching workflows and actor attribution ignores supplied identities", async (t) => {
  const f = await fixture(t);
  const event = await f.request("/api/practicals/events", "POST", "teacher",
    { title: "Event", start_date: "2026-01-01", user_email: student });
  assert.equal(event.status, 201);
  assert.equal((await event.json()).created_by_email, teacher);
  const plan = { id: "unit", title: "Unit", topic: "Topic", year_level: "7", created_by_email: student };
  for (const [url, method] of [["/api/unit-plans", "POST"], ["/api/unit-plans/unit", "PUT"]]) {
    const response = await f.request(url, method, "teacher", plan);
    assert.equal(response.status, method === "POST" ? 201 : 200);
    assert.equal((await response.json()).created_by_email, teacher);
  }
  assert.equal((await f.request("/api/unit-plans/resync-lessons", "POST", "teacher", {})).status, 200);
  const lesson = await f.request("/api/lessons", "POST", "teacher", {
    id: "lesson", lesson_title: "Lesson", lesson_type: "Lesson", activity_name: "Activity",
    lesson_year_level: "7", lesson_focus: "Focus", created_by_email: student
  });
  assert.equal(lesson.status, 201);
  assert.equal((await lesson.json()).created_by_email, teacher);
  assert.equal((await f.request("/api/practicals/events/1", "DELETE", "teacher", { user_email: student })).status, 204);
});

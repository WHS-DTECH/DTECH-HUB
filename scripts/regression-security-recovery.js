"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const { registerSecurityAudit, validateReview } = require("../.security-notices/audit-store");

const review = {
  title: "Test", status: "in-progress", verification: "reported", progress: "unknown",
  classification: "database-only", reviewDate: "2026-12-23", nextReview: "2027-03-23",
  evidence: "Reported by administrator", findings: "", remediation: "", testing: "", justification: "",
  noSecrets: true
};

async function fixture(t, database = true) {
  const rows = new Map();
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("CREATE TABLE")) return { rows: [] };
      if (sql.includes("'system'")) {
        if (!rows.has(params[0])) rows.set(params[0], { record_key: params[0], kind: params[0].split(":")[0],
          details: JSON.parse(params[1]), history: [], version: 1, updated_by: "system" });
        return { rows: [] };
      }
      if (sql.startsWith("SELECT")) return { rows: [...rows.values()] };
      if (sql.startsWith("UPDATE")) {
        const [details, actor, key, kind, version] = params;
        const old = rows.get(key);
        if (!old || old.kind !== kind || old.version !== version) return { rows: [] };
        const row = { ...old, details: JSON.parse(details), version: version + 1, updated_by: actor,
          history: [...old.history, { details: old.details, version: old.version, updated_by: old.updated_by }] };
        rows.set(key, row);
        return { rows: [row] };
      }
      if (sql.startsWith("INSERT")) {
        const [key, kindOrDetails, detailsOrActor, maybeActor] = params;
        if (rows.has(key)) return { rows: [] };
        const kind = maybeActor ? kindOrDetails : "recovery";
        const details = JSON.parse(maybeActor ? detailsOrActor : kindOrDetails);
        const row = { record_key: key, kind, details, history: [], version: 1, updated_by: maybeActor || detailsOrActor };
        rows.set(key, row);
        return { rows: [row] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
  const app = express();
  app.use(express.json());
  registerSecurityAudit(app, {
    pool, hasDatabase: database,
    getVerifiedEmail: (req) => req.get("authorization") === "Bearer admin" ? "admin@school.nz"
      : req.get("authorization") === "Bearer student" ? "student@school.nz" : "",
    isAdmin: async (email) => email === "admin@school.nz"
  });
  app.get("/admin-security-recovery.html", (_req, res) => res.send("admin page"));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return {
    queries, rows,
    request: (url, options = {}) => fetch(`http://127.0.0.1:${server.address().port}${url}`, options)
  };
}
const admin = { Authorization: "Bearer admin" };
const json = (body, method = "PUT") => ({
  method, headers: { ...admin, "Content-Type": "application/json" }, body: JSON.stringify(body)
});

test("security module and API require verified administrators", async (t) => {
  const f = await fixture(t);
  for (const url of ["/admin-security-recovery.html", "/api/admin/security-recovery"]) {
    assert.equal((await f.request(url, { headers: { "x-user-role": "admin" } })).status, 401);
    assert.equal((await f.request(url, { headers: { Authorization: "Bearer student", "x-user-role": "admin" } })).status, 403);
    assert.equal((await f.request(url, { headers: admin })).status, 200);
  }
  const response = await f.request("/api/admin/security-recovery", { headers: admin });
  const data = await response.json();
  assert.equal(data.controls.length, 83);
  assert.equal(data.records.find((row) => row.record_key === "recovery:licence-kits").details.verification, "reported");
  assert.equal(data.records.find((row) => row.record_key === "control:AUTH-05").details.status, "in-progress");
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("reviews retain history and reject conflicting versions", async (t) => {
  const f = await fixture(t);
  const url = "/api/admin/security-recovery/control/MAINT-01";
  assert.equal((await f.request(url, json({ ...review, version: 0 }))).status, 200);
  assert.equal((await f.request(url, json({ ...review, version: 1, findings: "Updated" }))).status, 200);
  assert.equal((await f.request(url, json({ ...review, version: 1 }))).status, 409);
  const row = f.rows.get("control:MAINT-01");
  assert.equal(row.version, 2);
  assert.equal(row.history[0].details.findings, "");
  const update = f.queries.find(({ sql }) => sql.startsWith("UPDATE"));
  assert.match(update.sql, /history = history \|\| jsonb_build_array/);
  assert.match(update.sql, /version = \$5/);
});

test("permanent Drive audit criteria distinguish the Viewer policy from Editor access", async (t) => {
  const f = await fixture(t);
  const data = await (await f.request("/api/admin/security-recovery", { headers: admin })).json();
  for (const id of ["API-04", "PRIV-06"]) {
    const control = data.controls.find((item) => item.id === id);
    assert.ok(control);
    assert.match(control.context, /owner's and students' DTECH Drive folders and files/);
    assert.match(control.context, /anyone with the link Viewer access/);
    assert.match(control.context, /Viewer access is not a finding by itself/);
    assert.match(control.context, /anyone-with-the-link Editor access exceeds this policy/);
    assert.match(control.context, /record inaccessible items as unverified/);
    assert.match(control.context, /Do not change permissions without approval/);
  }
  assert.equal(data.controls.find((item) => item.id === "API-04").frequency, "termly");
});

test("reviews require evidence, justifications, recurring dates and secret confirmation", () => {
  const recurring = { frequency: "monthly" };
  assert.throws(() => validateReview({ ...review, noSecrets: false }, "control", recurring), /no secrets/);
  assert.throws(() => validateReview({ ...review, nextReview: "" }, "control", recurring), /next review/);
  assert.throws(() => validateReview({ ...review, status: "accepted-risk" }, "control", recurring), /justification/);
  assert.throws(() => validateReview({ ...review, evidence: "password=secret" }, "control", recurring), /without credentials/);
  assert.throws(() => validateReview({ ...review, progress: "deployed" }, "control", recurring), /testing/);
  assert.throws(() => validateReview({ ...review, reviewDate: "2026-02-30" }, "control", recurring), /valid review dates/);
  assert.equal(validateReview(review, "control", recurring).verification, "reported");
});

test("the security module does not fall back to ephemeral storage", async (t) => {
  const f = await fixture(t, false);
  const response = await f.request("/api/admin/security-recovery", { headers: admin });
  assert.equal(response.status, 503);
  assert.equal(f.queries.length, 0);
});

test("the review request limits checks to available access without misclassifying inaccessible controls", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "admin-security-recovery.html"), "utf8");
  const request = html.match(/<textarea id="audit-prompt-text" readonly>([\s\S]*?)<\/textarea>/)?.[1];
  assert.ok(request, "manual and copied review request must be available");
  assert.match(request, /without Google Workspace administrator privileges/);
  assert.match(request, /do not request administrator access, new privileged grants or credentials/);
  assert.match(request, /record the access limitation and outstanding risk/);
  assert.match(request, /do not mark them verified or not applicable solely because access is unavailable/);
  assert.match(request, /or close related notices without evidence/);
});

test("overview counts distinguish verified, unreviewed, open notices and reported accepted risks", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "admin-security-recovery.js"), "utf8");
  const end = source.indexOf("\n(() =>");
  assert.ok(end > 0);
  const context = vm.createContext({});
  vm.runInContext(source.slice(0, end), context);
  const data = {
    controls: ["A", "B", "C", "D", "E"].map((id) => ({ id })),
    records: [
      { record_key: "control:A", kind: "control", details: { status: "satisfied", verification: "independently-verified", nextReview: "2026-12-23" } },
      { record_key: "control:B", kind: "control", details: { status: "satisfied", verification: "reported" } },
      { record_key: "control:C", kind: "control", details: { status: "not-reviewed" } },
      { record_key: "control:D", kind: "control", details: { status: "not-applicable", nextReview: "2026-01-01" } },
      { record_key: "recovery:licence-kits", kind: "recovery", details: { status: "accepted-risk", verification: "reported" } }
    ]
  };
  const notices = [
    { details: { status: "resolved", severity: "critical" } },
    { details: { status: "in-progress", severity: "low" } },
    { details: { status: "verification-required", severity: "high" } }
  ];
  const result = context.buildSecurityOverview(data, notices, "2026-12-23");
  assert.equal(result.verified, 1);
  assert.equal(result.reviewed, 3);
  assert.equal(result.unreviewed, 2);
  assert.equal(result.accepted, 1);
  assert.equal(result.due.length, 1);
  assert.equal(result.openNotices.length, 2);
  assert.equal(result.openNotices[0].details.severity, "high");
  assert.equal(context.buildSecurityOverview(data, null, "2026-12-23").openNotices, null);
});

"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
const controls = require("./audit-controls");
const containsSecret = require("./sensitive-text");

const recoveryItems = [
  { id: "source", title: "Application source", classification: "source",
    context: "Reported: GitHub, OneDrive and three laptops retain source copies. Verify their availability and restoration." },
  { id: "configuration", title: "Application configuration", classification: "unknown",
    context: "Reported: multiple recovery locations. Verify availability without recording secret values." },
  { id: "resources", title: "Teaching resources, unit and lesson content", classification: "drive",
    context: "Reported: originals are independently stored in Google Drive. Verify access and identify exceptions." },
  { id: "assessment", title: "Student assessment evidence", classification: "drive",
    context: "Reported: SeniorDTECH work is in student Google Drives. Verify continued access and retention obligations." },
  { id: "database", title: "Other database-only records", classification: "unknown",
    context: "Inventory records and relationships unique to DTECH-HUB before deciding whether additional recovery is required." },
  { id: "licence-kits", title: "Licence Kit answers, completion and certificates", classification: "accepted-loss",
    context: "Reported accepted risk: these records may be lost and kits repeated for revision. Confirm they are not formal assessment records, mandatory safety certification or otherwise subject to retention requirements." }
];
const statuses = ["not-reviewed", "in-progress", "satisfied", "deferred", "accepted-risk", "not-applicable"];
const verificationLevels = ["unknown", "reported", "independently-verified"];
const progressValues = ["unknown", "not-implemented", "implemented", "tested", "deployed"];
const classifications = ["unknown", "source", "drive", "database-only", "accepted-loss"];

const acceptedLicenceRisk = {
  title: "Licence Kit answers, completion and certificates",
  status: "accepted-risk", verification: "reported", progress: "unknown", classification: "accepted-loss",
  reviewDate: "2026-12-22", nextReview: "",
  evidence: "School decision reported on 22 December 2026: dedicated backups of Licence Kit records are not required.",
  findings: "Verify that these records are not formal assessment records, mandatory safety certification or otherwise subject to retention requirements.",
  remediation: "", testing: "",
  justification: "The school accepts loss of these records; repeating kits can support revision and reinforcement."
};
const initialControls = [
  ["AUTH-05", {
    evidence: "Repository review identified TeacherFiles served through the repository static route. Local access tests exercise verified staff and student requests.",
    findings: "Student access was not limited to explicitly published files. The production fix and existing student links are not yet verified.",
    remediation: "Restrict staff files and maintain an explicit student publication list.",
    testing: "Local regression-teacher-files-access.js passes; deployed behaviour has not been tested."
  }],
  ["PERM-05", {
    evidence: "Teaching mutation routes were reviewed for server-side verified staff checks.",
    findings: "Earlier review found teaching write routes accessible without verified staff authority.",
    remediation: "Verified staff checks were added in commit 8b293b3.",
    testing: "Local teaching-write regression tests pass. The previous review reported the commit deployed on Render."
  }],
  ["API-01", {
    evidence: "Source inspection found a unified Google OAuth request for full Drive access.",
    findings: "Actual Google grants and the minimum scopes needed by each workflow remain to be verified.",
    remediation: "Test narrower scopes against required read and write workflows in the isolated Google project.",
    testing: "Isolated OAuth testing remains outstanding.",
    nextReview: "2027-03-23"
  }],
  ["VULN-11", {
    evidence: "Repository review found no central MIME sniffing, framing or referrer policy headers.",
    findings: "Header changes are implemented locally; deployed browser compatibility is not verified.",
    remediation: "Set conservative security response headers.",
    testing: "Browser compatibility and production deployment still require verification."
  }]
].map(([id, fields]) => [`control:${id}`, {
  title: "", status: "in-progress", verification: "independently-verified", progress: "unknown",
  classification: "", reviewDate: "2026-12-23", nextReview: "", evidence: "", findings: "",
  remediation: "", testing: "", justification: "", ...fields
}]);

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function validDate(value) {
  if (!value) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

function validateReview(body, kind, item) {
  if (body?.noSecrets !== true) throw invalid("Confirm this record contains no secrets or student details.");
  const result = {};
  for (const [field, limit] of Object.entries({ title: 200, evidence: 4000, findings: 4000, remediation: 4000, testing: 4000, justification: 4000 })) {
    if (typeof body[field] !== "string" || body[field].length > limit || containsSecret(body[field])) {
      throw invalid(`Enter valid ${field} text without credentials (maximum ${limit} characters).`);
    }
    result[field] = body[field].trim();
  }
  for (const field of ["reviewDate", "nextReview"]) {
    if (typeof body[field] !== "string" || !validDate(body[field])) throw invalid("Enter valid review dates.");
    result[field] = body[field];
  }
  if (!result.reviewDate || (result.nextReview && result.nextReview < result.reviewDate)) throw invalid("Enter a review date and a next review on or after it.");
  if (!statuses.includes(body.status) || !verificationLevels.includes(body.verification) || !progressValues.includes(body.progress)) {
    throw invalid("Select valid status, verification and progress values.");
  }
  if (["satisfied", "accepted-risk", "not-applicable"].includes(body.status) && !result.evidence) {
    throw invalid("Record evidence for this status.");
  }
  if (["deferred", "accepted-risk", "not-applicable"].includes(body.status) && !result.justification) {
    throw invalid("Record the justification for this status.");
  }
  if (body.verification === "independently-verified" && !result.evidence) throw invalid("Record independent verification evidence.");
  if (["tested", "deployed"].includes(body.progress) && !result.testing) throw invalid("Record testing before marking a change tested or deployed.");
  if (body.progress === "deployed" && !result.remediation) throw invalid("Record the deployed remediation.");
  if (kind === "control" && /monthly|termly|annually/.test(item.frequency) && body.status !== "not-applicable" && !result.nextReview) {
    throw invalid("Enter the next review date for this recurring control.");
  }
  if (kind === "recovery" && (!result.title || !classifications.includes(body.classification))) {
    throw invalid("Enter a title and select a recovery classification.");
  }
  return { ...result, status: body.status, verification: body.verification, progress: body.progress,
    classification: kind === "recovery" ? body.classification : "" };
}

function registerSecurityAudit(app, { pool, hasDatabase, getVerifiedEmail, isAdmin }) {
  let schema;
  async function ensureSchema() {
    if (!hasDatabase) throw Object.assign(new Error("Security reviews require the persistent database."), { status: 503 });
    if (!schema) {
      schema = (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS security_audit_records (
          record_key TEXT PRIMARY KEY, kind TEXT NOT NULL, details JSONB NOT NULL,
          history JSONB NOT NULL DEFAULT '[]'::jsonb, version INTEGER NOT NULL DEFAULT 1,
          updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await pool.query(`INSERT INTO security_audit_records (record_key, kind, details, updated_by)
          VALUES ($1, 'recovery', $2::jsonb, 'system') ON CONFLICT (record_key) DO NOTHING`,
        ["recovery:licence-kits", JSON.stringify(acceptedLicenceRisk)]);
        for (const [key, details] of initialControls) {
          await pool.query(`INSERT INTO security_audit_records (record_key, kind, details, updated_by)
            VALUES ($1, 'control', $2::jsonb, 'system') ON CONFLICT (record_key) DO NOTHING`,
          [key, JSON.stringify(details)]);
        }
      })().catch((error) => { schema = null; throw error; });
    }
    await schema;
  }
  async function authorize(req, res, next) {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    const email = getVerifiedEmail(req);
    if (!email) return res.status(401).json({ error: "Verified school Google sign-in is required." });
    try {
      if (!await isAdmin(email)) return res.status(403).json({ error: "Admin access is required." });
      req.security_audit_actor = email;
      return next();
    } catch (error) {
      console.error("[security-audit] Access check failed:", error);
      return res.status(503).json({ error: "Could not verify Admin access. Please retry." });
    }
  }
  function failure(res, error) {
    if (!error.status || error.status >= 500) console.error("[security-audit]", error);
    return res.status(error.status || 500).json({ error: error.status ? error.message : "Could not save or load security reviews." });
  }
  app.use((req, res, next) => {
    let requestPath;
    try { requestPath = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, "/")).toLowerCase(); }
    catch { return res.status(400).json({ error: "Invalid request path." }); }
    if (requestPath === "/admin-security-recovery.html") return authorize(req, res, next);
    return next();
  });
  app.use("/api/admin/security-recovery", authorize);
  app.get("/api/admin/security-recovery", async (_req, res) => {
    try {
      await ensureSchema();
      const { rows } = await pool.query("SELECT * FROM security_audit_records ORDER BY updated_at DESC, record_key");
      return res.json({ controls, recoveryItems, records: rows });
    } catch (error) { return failure(res, error); }
  });
  app.put("/api/admin/security-recovery/:kind/:id", async (req, res) => {
    const { kind, id } = req.params;
    const item = kind === "control" ? controls.find((entry) => entry.id === id)
      : kind === "recovery" ? recoveryItems.find((entry) => entry.id === id) : null;
    const custom = kind === "recovery" && /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
    if ((!item && !custom) || !Number.isSafeInteger(req.body?.version) || req.body.version < 0 || (custom && req.body.version === 0)) {
      return res.status(400).json({ error: "Select a valid record and version." });
    }
    try {
      const details = validateReview(req.body, kind, item || {});
      await ensureSchema();
      const key = `${kind}:${id}`;
      const { rows } = req.body.version === 0
        ? await pool.query(`INSERT INTO security_audit_records (record_key, kind, details, updated_by)
            VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT DO NOTHING RETURNING *`,
          [key, kind, JSON.stringify(details), req.security_audit_actor])
        : await pool.query(`UPDATE security_audit_records SET
            history = history || jsonb_build_array(jsonb_build_object('details', details, 'version', version,
              'updated_by', updated_by, 'updated_at', updated_at)),
            details = $1::jsonb, updated_by = $2, updated_at = NOW(), version = version + 1
            WHERE record_key = $3 AND kind = $4 AND version = $5 RETURNING *`,
          [JSON.stringify(details), req.security_audit_actor, key, kind, req.body.version]);
      if (!rows.length) return res.status(409).json({ error: "Review changed or no longer exists. Reload before saving." });
      return res.json({ record: rows[0] });
    } catch (error) { return failure(res, error); }
  });
  app.post("/api/admin/security-recovery", async (req, res) => {
    try {
      const details = validateReview(req.body, "recovery", {});
      await ensureSchema();
      const { rows } = await pool.query(`INSERT INTO security_audit_records (record_key, kind, details, updated_by)
        VALUES ($1, 'recovery', $2::jsonb, $3) RETURNING *`,
      [`recovery:custom-${crypto.randomUUID()}`, JSON.stringify(details), req.security_audit_actor]);
      return res.status(201).json({ record: rows[0] });
    } catch (error) { return failure(res, error); }
  });
}

module.exports = { registerSecurityAudit, validateReview, recoveryItems };

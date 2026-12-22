"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

// These student resources are explicitly linked by the existing relief-lesson page.
const existingStudentFiles = [
  "/TeacherFiles/Lesson Plans/Ozone_Day_Y7-8_Student_Slides.pptx",
  "/TeacherFiles/Lesson Plans/Ozone_Day_Y7-8_Student_Task_Sheet.docx",
  "/TeacherFiles/Lesson Plans/Ozone_Day_Y9-10_Student_Slides.pptx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y7-8_Student_Slides.pptx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y7-8_Student_Task_Sheet.docx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y9-10_Student_Slides.pptx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y9-10_Student_Task_Sheet.docx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y11-13_Student_Slides.pptx",
  "/TeacherFiles/Lesson Plans/Democracy/Democracy_Day_Y11-13_Student_Evidence_Brief.docx"
];

function normalizeFilePath(value) {
  if (typeof value !== "string" || value.length > 2000) return "";
  let decoded;
  try { decoded = decodeURIComponent(value.trim()); } catch { return ""; }
  if (/[\\%?#\x00-\x1f]/.test(decoded)) return "";
  const parts = decoded.split("/");
  if (parts[0] !== "" || parts[1] !== "TeacherFiles" || parts.length < 3 ||
      parts.slice(2).some((part) => !part || part.startsWith(".") || /[. ]$/.test(part))) return "";
  return parts.join("/");
}

function registerTeacherFilesAccess(app, { pool, hasDatabase, getVerifiedEmail, isStaff, root }) {
  let schema;
  async function ensureSchema() {
    if (!hasDatabase) throw new Error("Student resource publication requires the database.");
    if (!schema) {
      schema = (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS teacher_file_publications (
          file_path TEXT PRIMARY KEY, published BOOLEAN NOT NULL DEFAULT TRUE,
          updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        for (const file of existingStudentFiles) {
          await pool.query(`INSERT INTO teacher_file_publications (file_path, updated_by)
            VALUES ($1, 'existing student lesson link') ON CONFLICT (file_path) DO NOTHING`, [file]);
        }
      })().catch((error) => { schema = null; throw error; });
    }
    await schema;
  }
  async function staffOnly(req, res, next) {
    const email = getVerifiedEmail(req);
    if (!email) return res.status(401).json({ error: "Verified school sign-in is required." });
    try {
      if (!await isStaff(email)) return res.status(403).json({ error: "Teacher access is required." });
      req.teacherFileActor = email;
      return next();
    } catch (error) {
      console.error("[teacher-files] Staff access check failed:", error.message);
      return res.status(503).json({ error: "Could not verify teacher access. Please retry." });
    }
  }
  app.use("/api/teacher-files/publications", staffOnly);
  app.get("/api/teacher-files/publications", async (_req, res) => {
    try {
      await ensureSchema();
      const { rows } = await pool.query("SELECT file_path, updated_by, updated_at FROM teacher_file_publications WHERE published = TRUE ORDER BY file_path");
      return res.json({ files: rows });
    } catch (error) {
      console.error("[teacher-files] Could not load publications:", error.message);
      return res.status(503).json({ error: "Could not load student resources. Please retry." });
    }
  });
  app.put("/api/teacher-files/publications", async (req, res) => {
    const file = normalizeFilePath(req.body?.path);
    if (!file || typeof req.body?.published !== "boolean") {
      return res.status(400).json({ error: "Enter a valid /TeacherFiles/ path and publication choice." });
    }
    try {
      if (req.body.published) {
        const directory = await fs.realpath(path.join(root, "TeacherFiles"));
        const target = await fs.realpath(path.join(root, ...file.slice(1).split("/")));
        const relative = path.relative(directory, target);
        if (!relative || relative.startsWith(`..${path.sep}`) || relative === ".." ||
            path.isAbsolute(relative) || !(await fs.stat(target)).isFile()) {
          return res.status(400).json({ error: "Choose an existing file inside TeacherFiles." });
        }
      }
      await ensureSchema();
      await pool.query(`INSERT INTO teacher_file_publications (file_path, published, updated_by)
        VALUES ($1, $2, $3) ON CONFLICT (file_path) DO UPDATE SET
        published = EXCLUDED.published, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [file, req.body.published, req.teacherFileActor]);
      return res.json({ ok: true });
    } catch (error) {
      if (error.code === "ENOENT") return res.status(400).json({ error: "The file does not exist on this service." });
      console.error("[teacher-files] Could not update publication:", error.message);
      return res.status(503).json({ error: "Could not update student access. Please retry." });
    }
  });
  app.use(async (req, res, next) => {
    let decoded;
    try { decoded = decodeURIComponent(req.path).replace(/\\/g, "/"); }
    catch { return res.status(400).send("Invalid request path."); }
    const normalized = path.posix.normalize(decoded);
    const first = normalized.split("/")[1] || "";
    if (first.replace(/[. ]+$/, "").toLowerCase() !== "teacherfiles") return next();
    const file = normalizeFilePath(req.path);
    if (!file) return res.sendStatus(404);
    const email = getVerifiedEmail(req);
    if (!email) return res.status(401).send("School sign-in required.");
    try {
      if (await isStaff(email)) return next();
      await ensureSchema();
      const { rows } = await pool.query(
        "SELECT published FROM teacher_file_publications WHERE file_path = $1 AND published = TRUE", [file]
      );
      if (rows.length) return next();
      return res.sendStatus(403);
    } catch (error) {
      console.error("[teacher-files] Could not verify file access:", error.message);
      return res.status(503).send("Could not verify file access. Please retry.");
    }
  });
}

module.exports = { registerTeacherFilesAccess, normalizeFilePath };

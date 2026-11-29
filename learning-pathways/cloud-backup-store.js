"use strict";

const multer = require("multer");

function imageType(buffer) {
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
    if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "image/jpeg";
    if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    return "";
}

function registerCloudBackup(app, { pool, hasDatabase, schoolDomain, requireTeacherAccess }) {
    let schemaPromise;
    function ensureSchema() {
        if (!schemaPromise) schemaPromise = pool.query(`CREATE TABLE IF NOT EXISTS learning_pathways_cloud_backup_screenshots (
            student_email TEXT PRIMARY KEY, content_type TEXT NOT NULL, image BYTEA NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`).catch((error) => { schemaPromise = null; throw error; });
        return schemaPromise;
    }
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } }).single("screenshot");
    const schoolEmail = (email) => {
        const value = String(email || "").trim().toLowerCase();
        return /^[^\s@]+@[^\s@]+$/.test(value) && value.endsWith(`@${schoolDomain}`) ? value : "";
    };
    const requireVerified = (req, res, next) => {
        const email = req.auth_identity?.verified && schoolEmail(req.auth_identity.email);
        if (!email) return res.status(401).json({ error: "Verified school sign-in is required." });
        req.cloudBackupEmail = email;
        res.set("Cache-Control", "private, no-store");
        if (!hasDatabase) return res.status(503).json({ error: "Screenshot storage is unavailable. Please try again later." });
        return next();
    };
    async function sendScreenshot(email, res) {
        try {
            await ensureSchema();
            const result = await pool.query("SELECT content_type, image FROM learning_pathways_cloud_backup_screenshots WHERE student_email = $1", [email]);
            if (!result.rows[0]) return res.status(404).json({ error: "No screenshot has been saved for this student." });
            res.set("X-Content-Type-Options", "nosniff");
            return res.type(result.rows[0].content_type).send(result.rows[0].image);
        } catch (error) {
            console.error("[cloud-backup] Could not load screenshot:", error.message);
            return res.status(503).json({ error: "Could not load the saved screenshot. Please retry." });
        }
    }
    const base = "/api/learning-pathways/cloud-backup/screenshot";
    app.get(base, requireVerified, (req, res) => sendScreenshot(req.cloudBackupEmail, res));
    app.get(`${base}/teacher`, requireVerified, requireTeacherAccess, (req, res) => {
        const student = schoolEmail(req.query.email);
        if (!student) return res.status(400).json({ error: "Enter a valid student school email." });
        return sendScreenshot(student, res);
    });
    app.post(base, requireVerified, (req, res) => {
        upload(req, res, async (error) => {
            if (error) return res.status(400).json({ error: "Choose one image no larger than 5 MB." });
            const type = req.file && imageType(req.file.buffer);
            if (!type) return res.status(400).json({ error: "Choose a PNG, JPEG or WebP screenshot." });
            try {
                await ensureSchema();
                await pool.query(`INSERT INTO learning_pathways_cloud_backup_screenshots (student_email, content_type, image)
                    VALUES ($1, $2, $3) ON CONFLICT (student_email) DO UPDATE
                    SET content_type = EXCLUDED.content_type, image = EXCLUDED.image, updated_at = NOW()`,
                [req.cloudBackupEmail, type, req.file.buffer]);
                return res.json({ saved: true });
            } catch (saveError) {
                console.error("[cloud-backup] Could not save screenshot:", saveError.message);
                return res.status(503).json({ error: "Could not save your screenshot. Please retry." });
            }
        });
    });
}

module.exports = { registerCloudBackup };

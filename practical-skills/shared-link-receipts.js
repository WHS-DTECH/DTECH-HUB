"use strict";

// Receipts that DTECH-HUB confirmed the DTECH Lead Teacher can open a student's Google file.
function createSharedLinkReceipts({ pool }) {
    const memory = new Map();
    let schema = null;
    function ensureSchema() {
        if (!pool) return Promise.resolve();
        schema ||= pool.query(`CREATE TABLE IF NOT EXISTS practical_skills_shared_links (
            student_email TEXT NOT NULL, document_key TEXT NOT NULL, shared_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (student_email, document_key))`).catch((error) => { schema = null; throw error; });
        return schema;
    }
    async function keys(studentEmail) {
        if (!pool) return new Set(memory.get(studentEmail) || []);
        await ensureSchema();
        const result = await pool.query("SELECT document_key FROM practical_skills_shared_links WHERE student_email = $1", [studentEmail]);
        return new Set(result.rows.map((row) => row.document_key));
    }
    async function record(studentEmail, documentKey) {
        if (!pool) {
            memory.set(studentEmail, new Set([...(memory.get(studentEmail) || []), documentKey]));
            return;
        }
        await ensureSchema();
        await pool.query(`INSERT INTO practical_skills_shared_links (student_email, document_key) VALUES ($1, $2)
            ON CONFLICT (student_email, document_key) DO UPDATE SET shared_at = NOW()`, [studentEmail, documentKey]);
    }
    return { keys, record };
}

module.exports = { createSharedLinkReceipts };

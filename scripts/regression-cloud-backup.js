"use strict";

const assert = require("node:assert/strict");
const express = require("express");
const { registerCloudBackup } = require("../learning-pathways/cloud-backup-store");

async function main() {
    const stored = new Map();
    const pool = { async query(sql, params) {
        if (sql.includes("CREATE TABLE")) return { rows: [] };
        if (sql.includes("INSERT INTO")) {
            stored.set(params[0], { content_type: params[1], image: params[2] });
            return { rows: [] };
        }
        return { rows: stored.has(params[0]) ? [stored.get(params[0])] : [] };
    } };
    const app = express();
    app.use((req, _res, next) => {
        const email = req.get("test-user");
        req.auth_identity = { verified: Boolean(email), email };
        next();
    });
    registerCloudBackup(app, {
        pool, hasDatabase: true, schoolDomain: "example.school.nz",
        requireTeacherAccess: (req, res, next) => req.auth_identity.email === "teacher@example.school.nz"
            ? next() : res.status(403).json({ error: "Teacher access required." })
    });
    const server = await new Promise((resolve) => {
        const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const base = `http://127.0.0.1:${server.address().port}/api/learning-pathways/cloud-backup/screenshot`;
    const alice = { "test-user": "alice@example.school.nz" };
    const bob = { "test-user": "bob@example.school.nz" };
    const teacher = { "test-user": "teacher@example.school.nz" };
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    function fileBody(data, type = "image/png") {
        const body = new FormData();
        body.append("screenshot", new Blob([data], { type }), "screenshot.png");
        return body;
    }
    try {
        assert.equal((await fetch(base)).status, 401);
        assert.equal((await fetch(base, { headers: alice })).status, 404);
        assert.equal((await fetch(base, { method: "POST", headers: alice, body: fileBody(png) })).status, 200);
        const own = await fetch(base, { headers: alice });
        assert.equal(own.headers.get("content-type"), "image/png");
        assert.equal(own.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(Buffer.from(await own.arrayBuffer()), png);
        assert.equal((await fetch(base, { headers: bob })).status, 404);
        const teacherUrl = `${base}/teacher?email=alice%40example.school.nz`;
        assert.equal((await fetch(teacherUrl, { headers: bob })).status, 403);
        const review = await fetch(teacherUrl, { headers: teacher });
        assert.deepEqual(Buffer.from(await review.arrayBuffer()), png);
        assert.equal((await fetch(`${base}/teacher?email=other%40invalid.test`, { headers: teacher })).status, 400);
        assert.equal((await fetch(base, { method: "POST", headers: alice, body: fileBody(Buffer.from("not an image")) })).status, 400);
        assert.equal((await fetch(base, { method: "POST", headers: alice, body: fileBody(Buffer.alloc(5 * 1024 * 1024 + 1)) })).status, 400);
        assert.deepEqual(Buffer.from(await (await fetch(base, { headers: alice })).arrayBuffer()), png);
        const replacement = Buffer.from([255, 216, 255, 1]);
        assert.equal((await fetch(base, { method: "POST", headers: alice, body: fileBody(replacement, "image/jpeg") })).status, 200);
        assert.deepEqual(Buffer.from(await (await fetch(teacherUrl, { headers: teacher })).arrayBuffer()), replacement);
        console.log("Cloud backup screenshot upload, persistence and access regressions passed.");
    } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

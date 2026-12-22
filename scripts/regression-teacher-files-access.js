"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const express = require("express");
const { registerTeacherFilesAccess, normalizeFilePath } = require("../teacher-files-access");

async function fixture(t) {
  const publications = new Map();
  let unavailable = false;
  const pool = {
    async query(sql, params = []) {
      if (unavailable) throw new Error("database unavailable");
      if (sql.includes("CREATE TABLE")) return { rows: [] };
      if (sql.includes("'existing student lesson link'")) {
        if (!publications.has(params[0])) publications.set(params[0], true);
        return { rows: [] };
      }
      if (sql.startsWith("INSERT INTO")) {
        publications.set(params[0], params[1]);
        return { rows: [] };
      }
      if (sql.startsWith("SELECT published")) {
        return { rows: publications.get(params[0]) ? [{ published: true }] : [] };
      }
      if (sql.startsWith("SELECT file_path")) {
        return { rows: [...publications].filter(([, published]) => published).map(([file_path]) => ({ file_path })) };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
  const app = express();
  app.use(express.json());
  registerTeacherFilesAccess(app, {
    pool, hasDatabase: true, root: path.join(__dirname, ".."),
    getVerifiedEmail: (req) => req.get("x-test-identity") || "",
    isStaff: async (email) => email === "teacher@school.nz"
  });
  app.use((_req, res) => res.send("file"));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return {
    request: (url, email, options = {}) => fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      ...options, headers: { "x-test-identity": email || "", ...options.headers }
    }),
    setUnavailable: (value) => { unavailable = value; }
  };
}

test("students can access only explicitly published files; teachers retain access", async (t) => {
  const f = await fixture(t);
  const privateFile = "/TeacherFiles/Hapara%20Student%20Folders%20-%20Sheet1.csv";
  const studentFile = "/TeacherFiles/Lesson%20Plans/Ozone_Day_Y7-8_Student_Slides.pptx";
  assert.equal((await f.request(privateFile, "")).status, 401);
  assert.equal((await f.request(privateFile, "student@school.nz", { headers: { "x-user-role": "admin" } })).status, 403);
  assert.equal((await f.request(privateFile, "teacher@school.nz")).status, 200);
  assert.equal((await f.request(studentFile, "student@school.nz")).status, 200);
  assert.equal((await f.request("/api/teacher-files/publications", "student@school.nz")).status, 403);
  assert.equal((await f.request("/TeacherFiles/%252e%252e%252fexample", "student@school.nz")).status, 404);
  f.setUnavailable(true);
  assert.equal((await f.request(privateFile, "student@school.nz")).status, 503);
});

test("staff publication and revocation immediately change student access", async (t) => {
  const f = await fixture(t);
  const file = "/TeacherFiles/Hapara Student Folders - Sheet1.csv";
  const encoded = "/TeacherFiles/Hapara%20Student%20Folders%20-%20Sheet1.csv";
  const update = (email, published, value = file) => f.request("/api/teacher-files/publications", email, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: value, published })
  });
  assert.equal((await update("student@school.nz", true)).status, 403);
  assert.equal((await update("teacher@school.nz", true, "/TeacherFiles/missing-file.pdf")).status, 400);
  assert.equal((await update("teacher@school.nz", true)).status, 200);
  assert.equal((await f.request(encoded, "student@school.nz")).status, 200);
  assert.equal((await update("teacher@school.nz", false)).status, 200);
  assert.equal((await f.request(encoded, "student@school.nz")).status, 403);
  assert.equal((await f.request(encoded, "teacher@school.nz")).status, 200);
});

test("file paths reject traversal, ambiguous encoding and invalid aliases", () => {
  for (const value of [
    "/TeacherFiles/../server.js", "/TeacherFiles/%2e%2e/server.js",
    "/TeacherFiles/%252e%252e%252fserver.js", "/TeacherFiles\\secret.csv",
    "/TeacherFiles/private./file", "/TeacherFiles/file.pdf?x=1", "/TeacherFiles/.hidden"
  ]) assert.equal(normalizeFilePath(value), "", value);
  assert.equal(normalizeFilePath("/TeacherFiles/Lesson%20Plans/Student.pdf"),
    "/TeacherFiles/Lesson Plans/Student.pdf");
});

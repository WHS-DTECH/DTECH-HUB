"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createModerationSharing, moderationDriveFileId } = require("../moderation-sharing");

const email = "student@school.nz";
const link = "https://drive.google.com/drive/folders/file-123?resourcekey=key";

function fixture({ owner = email, mimeType = "application/vnd.google-apps.folder", canShare = true,
  pages = [{ permissions: [] }], tokenError = false, failCreate = false } = {}) {
  const calls = [];
  const share = createModerationSharing({
    normalizeEmail: (value) => String(value || "").trim().toLowerCase(),
    verifyDriveTokenForStudent: async (token, student) => {
      assert.equal(student, email);
      if (tokenError || token !== "student-token") throw Object.assign(new Error("Wrong account"), { status: 403 });
    },
    driveApiRequest: async (path, options) => {
      calls.push({ path, ...options });
      if (!path.endsWith("/permissions")) return { id: "file-123", mimeType, owners: [{ emailAddress: owner }], capabilities: { canShare } };
      if (options.method === "POST") {
        if (failCreate) throw Object.assign(new Error("private upstream error"), { status: 403 });
        return { id: "permission-id", ...options.body };
      }
      return options.queryParams.pageToken ? pages[1] : pages[0];
    }
  });
  return { calls, run: (overrides = {}) => share({ studentEmail: email, fileUrl: link,
    driveAccessToken: "student-token", ...overrides }) };
}

test("accepts Google Drive and Docs links but rejects unrelated or deceptive hosts", () => {
  for (const url of [link, "https://drive.google.com/file/d/file-123/view",
    "https://drive.google.com/open?id=file-123", "https://docs.google.com/document/d/file-123/edit",
    "https://docs.google.com/presentation/u/0/d/file-123/edit"]) {
    assert.equal(moderationDriveFileId(url), "file-123");
  }
  for (const url of ["https://drive.google.com.evil.test/file/d/file-123/view",
    "http://drive.google.com/file/d/file-123/view", "https://user@drive.google.com/file/d/file-123/view",
    "https://drive.google.com/open?id=bad%2Fid", "not a link"]) {
    assert.equal(moderationDriveFileId(url), "");
  }
});

test("shares only the selected owned item with link viewers", async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), { existing: false, role: "reader", discoverable: false });
  const created = f.calls.filter((call) => call.method === "POST");
  assert.equal(created.length, 1);
  assert.equal(created[0].path, "/files/file-123/permissions");
  assert.deepEqual(created[0].body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assert.ok(f.calls.every((call) => call.accessToken === "student-token"));
});

test("retains existing link permissions and reports stronger or discoverable access", async () => {
  const f = fixture({ canShare: false, pages: [{ permissions: [], nextPageToken: "next" },
    { permissions: [{ id: "existing", type: "anyone", role: "writer", allowFileDiscovery: true }] }] });
  assert.deepEqual(await f.run(), { existing: true, role: "writer", discoverable: true });
  assert.ok(f.calls.every((call) => !call.method));
  assert.equal(f.calls[2].queryParams.pageToken, "next");
  const unknown = fixture({ pages: [{ permissions: [{ type: "anyone", role: "reader" }] }] });
  assert.deepEqual(await unknown.run(), { existing: true, role: "reader", discoverable: null });
});

test("rejects another owner's item, shortcuts and mismatched accounts without changing permissions", async () => {
  for (const options of [{ owner: "teacher@school.nz" }, { mimeType: "application/vnd.google-apps.shortcut" }, { tokenError: true }]) {
    const f = fixture(options);
    await assert.rejects(f.run());
    assert.ok(f.calls.every((call) => call.method !== "POST"));
  }
  const invalid = fixture();
  await assert.rejects(invalid.run({ fileUrl: "https://example.com/file" }), /valid Google Drive/);
  assert.equal(invalid.calls.length, 0);
});

test("reports policy and sharing failures instead of claiming success", async () => {
  const noShare = fixture({ canShare: false });
  await assert.rejects(noShare.run(), /cannot change sharing/);
  assert.ok(noShare.calls.every((call) => call.method !== "POST"));
  await assert.rejects(fixture({ failCreate: true }).run(), (error) =>
    error.status === 502 && /could not confirm/.test(error.message) && !error.message.includes("private upstream error"));
});

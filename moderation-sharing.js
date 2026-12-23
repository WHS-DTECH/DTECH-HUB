"use strict";

function moderationDriveFileId(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    let match;
    if (url.hostname === "drive.google.com") {
      match = url.pathname.match(/^\/(?:file\/d|(?:drive\/(?:u\/\d+\/)?)?folders)\/([A-Za-z0-9_-]+)(?:\/|$)/);
      if (!match && url.pathname === "/open") {
        const id = url.searchParams.get("id") || "";
        return /^[A-Za-z0-9_-]+$/.test(id) ? id : "";
      }
    } else if (url.hostname === "docs.google.com") {
      match = url.pathname.match(/^\/(?:document|spreadsheets|presentation|drawings|forms)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    }
    return match?.[1] || "";
  } catch (_error) {
    return "";
  }
}

function createModerationSharing({ verifyDriveTokenForStudent, driveApiRequest, normalizeEmail }) {
  return async function shareForModeration({ studentEmail, fileUrl, driveAccessToken }) {
    const id = moderationDriveFileId(fileUrl);
    if (!id) throw Object.assign(new Error("Enter a valid Google Drive file or folder link."), { status: 400 });
    if (!driveAccessToken) throw Object.assign(new Error("Allow Google Drive access and try again."), { status: 400 });
    await verifyDriveTokenForStudent(driveAccessToken, studentEmail);
    const filePath = `/files/${encodeURIComponent(id)}`;
    let file;
    try {
      file = await driveApiRequest(filePath, {
        accessToken: driveAccessToken,
        queryParams: { fields: "id,name,mimeType,trashed,owners(emailAddress),capabilities(canShare)", supportsAllDrives: true }
      });
    } catch (error) {
      console.error("[moderation-sharing] Could not read file:", error.status || error.name);
      throw Object.assign(new Error("Google Drive could not open this file or folder. Check the link and account."), { status: 422 });
    }
    if (file.id !== id || file.trashed || !file.owners?.some((owner) => normalizeEmail(owner.emailAddress) === studentEmail)) {
      throw Object.assign(new Error("Choose a file or folder owned by your signed-in school account."), { status: 403 });
    }
    if (file.mimeType === "application/vnd.google-apps.shortcut") {
      throw Object.assign(new Error("Share the original file or folder, not a Google Drive shortcut."), { status: 400 });
    }
    try {
      let pageToken;
      do {
        const page = await driveApiRequest(`${filePath}/permissions`, {
          accessToken: driveAccessToken,
          queryParams: { fields: "nextPageToken,permissions(id,type,role,allowFileDiscovery)", pageSize: 100,
            supportsAllDrives: true, ...(pageToken ? { pageToken } : {}) }
        });
        if (!Array.isArray(page.permissions)) throw new Error("Invalid permissions response");
        const existing = page.permissions.find((permission) => permission.type === "anyone");
        if (existing) return { existing: true, role: existing.role, discoverable: existing.allowFileDiscovery ?? null };
        pageToken = page.nextPageToken;
      } while (pageToken);
      if (!file.capabilities?.canShare) {
        throw Object.assign(new Error("Your Google account cannot change sharing for this item. Ask your teacher for help."), { status: 403 });
      }
      const permission = await driveApiRequest(`${filePath}/permissions`, {
        accessToken: driveAccessToken, method: "POST",
        queryParams: { supportsAllDrives: true, fields: "id,type,role,allowFileDiscovery" },
        body: { type: "anyone", role: "reader", allowFileDiscovery: false }
      });
      if (!permission.id || permission.type !== "anyone" || permission.role !== "reader") {
        throw new Error("Google did not confirm Viewer permission");
      }
      return { existing: false, role: permission.role, discoverable: permission.allowFileDiscovery ?? null };
    } catch (error) {
      if (error.status === 403 && error.message.startsWith("Your Google account cannot")) throw error;
      console.error("[moderation-sharing] Could not confirm permission:", error.status || error.name);
      throw Object.assign(new Error("Google could not confirm link sharing. School sharing settings may prevent it; ask your teacher for help."), { status: 502 });
    }
  };
}

module.exports = { createModerationSharing, moderationDriveFileId };

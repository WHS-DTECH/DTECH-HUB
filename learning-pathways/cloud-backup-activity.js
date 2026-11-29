"use strict";

(() => {
    const base = "/api/learning-pathways/cloud-backup/screenshot";
    const form = document.querySelector("#cloud-screenshot-form");
    const input = document.querySelector("#cloud-screenshot");
    const status = document.querySelector("#cloud-screenshot-status");
    const preview = document.querySelector("#cloud-screenshot-preview");
    const teacherForm = document.querySelector("#cloud-teacher-form");
    const teacherStatus = document.querySelector("#cloud-teacher-status");
    const teacherPreview = document.querySelector("#cloud-teacher-preview");
    let generation = 0;
    let teacherGeneration = 0;

    for (const [image, message] of [[preview, status], [teacherPreview, teacherStatus]]) {
        image.addEventListener("error", () => {
            clearImage(image);
            message.textContent = "The saved file could not be displayed as an image. Please upload a valid screenshot.";
        });
    }

    function clearImage(image) {
        if (image.dataset.objectUrl) URL.revokeObjectURL(image.dataset.objectUrl);
        delete image.dataset.objectUrl;
        image.removeAttribute("src");
        image.hidden = true;
    }
    async function responseError(response) {
        if ((response.headers.get("content-type") || "").includes("application/json")) {
            const body = await response.json();
            if (body.error) return body.error;
        }
        return `Request failed (${response.status}). Please retry.`;
    }
    async function showImage(url, image, message, current) {
        clearImage(image);
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
            throw new Error(await responseError(response));
        }
        const blob = await response.blob();
        if (!current()) return;
        const objectUrl = URL.createObjectURL(blob);
        image.dataset.objectUrl = objectUrl;
        image.src = objectUrl;
        image.hidden = false;
        message.textContent = "Saved screenshot loaded.";
    }
    async function loadOwn() {
        const request = ++generation;
        clearImage(preview);
        clearImage(teacherPreview);
        teacherGeneration++;
        teacherStatus.textContent = "";
        status.textContent = "Loading your saved screenshot...";
        try {
            await showImage(base, preview, status, () => request === generation);
        } catch (error) {
            if (request === generation) status.textContent = error.message;
        }
    }
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const file = input.files[0];
        if (!file) { status.textContent = "Choose a screenshot first."; return; }
        const request = ++generation;
        const button = form.querySelector("button");
        button.disabled = true;
        status.textContent = "Uploading screenshot...";
        try {
            const data = new FormData();
            data.append("screenshot", file);
            const response = await fetch(base, { method: "POST", body: data });
            if (!response.ok) throw new Error(await responseError(response));
            const result = await response.json();
            if (result.saved !== true) throw new Error("Screenshot was not saved.");
            if (request !== generation) return;
            await showImage(base, preview, status, () => request === generation);
            if (request === generation) input.value = "";
        } catch (error) {
            if (request === generation) status.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
    teacherForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const request = ++teacherGeneration;
        const email = document.querySelector("#cloud-student-email").value.trim();
        teacherStatus.textContent = "Loading student screenshot...";
        try {
            await showImage(`${base}/teacher?email=${encodeURIComponent(email)}`, teacherPreview, teacherStatus, () => request === teacherGeneration);
        } catch (error) {
            if (request === teacherGeneration) teacherStatus.textContent = error.message;
        }
    });
    window.addEventListener("hub-auth-state-changed", () => { void loadOwn(); });
    void loadOwn();
})();

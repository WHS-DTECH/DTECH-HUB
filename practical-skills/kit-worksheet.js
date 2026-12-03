(() => {
    "use strict";

    const AUTH_STORAGE_KEY = "hub_google_auth_v1";
    const RESPONSE_SAVE_DEBOUNCE_MS = 800;
    const preview = new URLSearchParams(window.location.search || "").get("preview") === "1";

    const state = {
        email: "",
        kitId: "",
        content: null,
        responses: {},
        completedActivities: {},
        progressLoaded: false,
        sessionRevision: 0,
        savedSearchResponses: {},
        progressWritePromise: Promise.resolve(),
        actionsWired: false,
        signInWatcherId: 0,
        saveTimerId: 0,
        blockSaveTimerId: 0,
        blockRevision: 0,
        searchAutoMarkTimerId: 0,
        searchChoiceCheckTimers: {},
        searchChoiceCheckRevisions: {},
        driveSetup: null,
        huntProfile: null,
        certificate: null,
        driveSetupInProgress: false,
        documentCheckInProgress: false,
        submissions: {},
        drawingFiling: {}
    };
    window.addEventListener("hub-drawings-filed", (event) => {
        if (normalizeEmail(event.detail?.email) !== normalizeEmail(state.email)) return;
        for (const filing of event.detail.results || []) {
            if (filing.documentKey) state.drawingFiling[filing.documentKey] = filing;
        }
        updateActivityCompleteBar();
        const index = getCurrentActivityIndex();
        if (index !== null && isTeacherReview(state.content?.activities?.[index])) {
            showDocumentVerification(null, state.submissions[index]);
        }
    });

    function normalizeEmail(value) {
        return String(value || "").trim().toLowerCase();
    }

    function getKitIdFromUrl() {
        const params = new URLSearchParams(window.location.search || "");
        return String(params.get("kit") || "kit-login").trim();
    }

    function getActivityIndexFromUrl() {
        const value = new URLSearchParams(window.location.search || "").get("activity");
        if (value === null || !/^\d+$/.test(value)) return null;
        const index = Number.parseInt(value, 10);
        const mergedInto = state.content?.worksheets?.[index]?.mergedInto;
        const resolvedIndex = Number.isInteger(mergedInto) ? mergedInto : index;
        const worksheet = state.content?.worksheets?.[resolvedIndex];
        return worksheet?.hidden && !worksheet.libraryOnly ? null : resolvedIndex;
    }

    function getStoredAuthRaw() {
        let localValue = null;
        let sessionValue = null;
        try {
            localValue = localStorage.getItem(AUTH_STORAGE_KEY);
        } catch (_error) {
            localValue = null;
        }
        try {
            sessionValue = sessionStorage.getItem(AUTH_STORAGE_KEY);
        } catch (_error) {
            sessionValue = null;
        }
        return localValue || sessionValue;
    }

    function getSignedInEmail() {
        const raw = getStoredAuthRaw();
        if (!raw) return "";
        try {
            const parsed = JSON.parse(raw);
            if (!parsed?.expiresAt || Number(parsed.expiresAt) <= Date.now()) {
                return "";
            }
            return normalizeEmail(parsed?.profile?.email || "");
        } catch (_error) {
            return "";
        }
    }

    function withAuthHeaders(headers = {}, allowAccessToken = false) {
        const next = state.email ? { ...headers, "x-user-email": state.email } : { ...headers };
        const raw = getStoredAuthRaw();
        if (raw) {
            const auth = JSON.parse(raw);
            const token = typeof window.getActiveHubBearerToken === "function"
                ? window.getActiveHubBearerToken()
                : Number(auth.expiresAt) > Date.now() ? String(auth.idToken || auth.accessToken || "").trim() : "";
            if (token && (allowAccessToken || token.startsWith("eyJ") && token.split(".").length === 3)) {
                next.Authorization = `Bearer ${token}`;
            }
        }
        return next;
    }

    function showStatusMessage(message, isError = false) {
        const node = document.getElementById("worksheet-status-message");
        if (!node) return;
        if (!message) {
            node.hidden = true;
            node.textContent = "";
            node.classList.remove("is-error");
            return;
        }
        node.hidden = false;
        node.textContent = message;
        node.classList.toggle("is-error", Boolean(isError));
    }

    async function loadJson(url, options = {}) {
        const email = getSignedInEmail();
        const revision = state.sessionRevision;
        const response = await fetch(url, options);
        const payload = await response.json().catch(() => ({}));
        if (email !== getSignedInEmail() || revision !== state.sessionRevision) {
            throw new Error("Your signed-in account changed. Reopen this activity before saving.");
        }
        if (!response.ok) {
            throw Object.assign(new Error(payload?.error || `Request failed (${response.status})`), { code: payload?.code });
        }
        return payload;
    }

    function fetchKitContent(kitId) {
        return loadJson(`/api/practical-skills/kit-content/${encodeURIComponent(kitId)}${preview ? "?preview=1" : ""}`, {
            headers: withAuthHeaders({}, true)
        });
    }

    function fetchKitProgress(kitId) {
        return loadJson(`/api/practical-skills/progress/${encodeURIComponent(kitId)}`, { headers: withAuthHeaders({}, true) });
    }

    function completeKit(kitId) {
        return loadJson(`/api/practical-skills/progress/${encodeURIComponent(kitId)}/complete`, {
            method: "POST",
            headers: withAuthHeaders()
        });
    }

    function resetKit(kitId) {
        return loadJson(`/api/practical-skills/progress/${encodeURIComponent(kitId)}/reset`, {
            method: "POST",
            headers: withAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ confirmReset: true })
        });
    }

    async function saveResponses(kitId, responses) {
        const search = kitId === "kit-google-search";
        const submitted = search ? Object.fromEntries(Object.entries(responses).filter(([key, value]) =>
            JSON.stringify(value) !== JSON.stringify(state.savedSearchResponses[key]))) : responses;
        const saved = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(kitId)}/responses`, {
            method: "POST",
            headers: withAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ responses: submitted, ...(search ? { responseMode: "merge" } : {}) })
        });
        if (search) Object.assign(state.savedSearchResponses, JSON.parse(JSON.stringify(submitted)));
        return saved;
    }

    function queueProgressWrite(write) {
        const email = state.email;
        const revision = state.sessionRevision;
        const guarded = async () => {
            if (email !== getSignedInEmail() || revision !== state.sessionRevision) {
                throw new Error("Your signed-in account changed. Reopen this activity before saving.");
            }
            const result = await write();
            if (state.kitId === "kit-minecraft" && revision === state.sessionRevision) {
                window.dispatchEvent(new Event("hub-minecraft-progress-changed"));
            }
            return result;
        };
        state.progressWritePromise = state.progressWritePromise.then(guarded, guarded);
        return state.progressWritePromise;
    }

    function getCurrentActivityIndex() {
        const index = getActivityIndexFromUrl();
        return index !== null && state.content?.worksheets?.[index] ? index : null;
    }

    function updateActivityCompleteBar() {
        const bar = document.getElementById("worksheet-activity-complete-bar");
        const pill = document.getElementById("worksheet-activity-status-pill");
        const button = document.getElementById("worksheet-activity-complete-btn");
        const index = getCurrentActivityIndex();
        bar.hidden = !state.email || index === null;
        const previewNote = document.getElementById("worksheet-activity-preview-note");
        previewNote.hidden = !preview;
        const completed = !preview && Boolean(state.completedActivities[index]);
        const activity = state.content?.activities?.[index];
        const siteQuestions = window.KitWorksheetRender.visibleLoginSites(activity?.loginSites, state.huntProfile).some((site) => site.readinessQuestion);
        const selfMarking = Boolean(activity?.assessment || activity?.identityLessonVersion ||
            activity?.questionAutoMarkAssessmentId || activity?.researchReport || siteQuestions);
        const autoBlocks = activity?.completionMode === "auto" && !window.ActivityBlocks.specialised(activity);
        const blueprint = activity?.documentCheck === "blueprint-slideshow-teacher-v1";
        const teacherReview = blueprint || activity?.documentCheck === "google-drawing-teacher-v1";
        const linkBlock = teacherReview ? (blueprint ? window.ActivityBlocks.reviewLinkBlock(activity) : activity.blocks?.find((block) => block.kind === "studentlink")) : null;
        const currentKey = linkBlock ? window.ActivityBlocks.documentLinkKey(
            window.ActivityBlocks.savedAnswers(activity, index, state.responses)[linkBlock.id]) : "";
        const submitted = !preview && Boolean(currentKey) && state.submissions?.[index]?.documentKey === currentKey;
        const filed = !blueprint && state.drawingFiling?.[currentKey]?.filed === true;
        const received = blueprint ? submitted && (state.submissions[index].sharedWithTeacher === true ||
            state.submissions[index].reviewedAfterSharingAttempt === true) : filed;
        const submissionStatus = blueprint ? (submitted && state.submissions[index].sharedWithTeacher === true ? "Submitted - sharing confirmed"
            : received ? "Reviewed - teacher confirmed" : submitted ? "Submitted - share again needed" : "Saved - not submitted")
            : filed ? "Submitted - synced" : "Saved - sync needed";
        pill.textContent = completed ? autoBlocks && !teacherReview ? "Auto-Completed" : "Completed"
            : teacherReview && currentKey ? submissionStatus : "Not Completed";
        pill.classList.toggle("is-complete", completed);
        pill.classList.toggle("is-submitted", !completed && teacherReview && received);
        pill.classList.toggle("is-saved", !completed && teacherReview && Boolean(currentKey) && !received);
        if (completed) {
            pill.setAttribute("href", `./kit-worksheet.html?kit=${encodeURIComponent(state.kitId)}`);
            pill.setAttribute("aria-label", "Completed - return to kit activity menu");
            pill.setAttribute("title", "Return to kit activity menu");
        } else {
            pill.removeAttribute("href");
            pill.removeAttribute("aria-label");
            pill.removeAttribute("title");
        }
        button.textContent = blueprint ? submitted ? "Share with teacher again" : "Submit to Teacher"
            : teacherReview ? filed ? "Submitted - synced" : submitted || completed ? "Sync drawing" : "Submit" : activity?.documentCheck ? "Check my document" : activity?.unityTestProjectVersion ? "Completed" : autoBlocks ? "Check & Save Activity" : completed ? "Undo Completion" : siteQuestions ? "Check Activity Completion" : "Mark Activity Complete";
        button.classList.toggle("is-submit", teacherReview);
        button.disabled = preview || !state.progressLoaded || Boolean(state.documentCheckInProgress) ||
            (blueprint ? !currentKey : teacherReview && filed);
        button.hidden = !preview && selfMarking && !siteQuestions && !completed;
    }

    function blockPath(index) {
        return `/api/practical-skills/blocks/${encodeURIComponent(state.kitId)}/${index}`;
    }

    function showTeacherShareResults(results) {
        for (const item of results || []) {
            const status = document.querySelector(`[data-content-block="${item.id}"] [data-teacher-share-status]`);
            if (!status) continue;
            if (item.passed && !item.unshared) status.textContent = "Shared — your teacher can open this link.";
            else if (item.unshared || item.message === window.ActivityBlocks.TEACHER_SHARE_MESSAGE) status.textContent = "Not shared yet. Select Share with teacher and allow Google Drive access.";
        }
    }

    async function checkBlockAnswers(index, confirmCompletion = false) {
        if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh and try again.");
        const email = state.email;
        const revision = state.blockRevision;
        return queueProgressWrite(async () => {
            if (getSignedInEmail() !== email) throw new Error("Your signed-in account changed. Reopen this activity.");
            await saveResponses(state.kitId, state.responses);
            if (getSignedInEmail() !== email) throw new Error("Your signed-in account changed. Reopen this activity.");
            const result = await loadJson(`${blockPath(index)}/check`, {
                method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }),
                body: JSON.stringify({ answers: state.responses[`${index}-blocks`] || {}, confirmCompletion })
            });
            if (getSignedInEmail() !== email || revision !== state.blockRevision) return result;
            state.completedActivities = result.completedActivities;
            updateActivityCompleteBar();
            showTeacherShareResults(result.results);
            if (state.content.activities[index]?.documentCheck === window.ActivityBlocks.BLUEPRINT_REVIEW_POLICY) {
                document.querySelector("[data-blueprint-team]")?.dispatchEvent(new Event("blueprint-link-saved"));
            }
            const auto = state.content.activities[index].completionMode === "auto" && !window.ActivityBlocks.specialised(state.content.activities[index]);
            showStatusMessage(auto
                ? result.passed ? state.completedActivities[index] ? "Activity complete! Your answers and automatic tick are saved."
                    : "Answers saved. Select Check & Save Activity to earn your completion tick again."
                    : result.results.find((r) => r.message)?.message || `Answers saved. Complete ${result.results.filter((r) => !r.passed).length} remaining required block(s) to earn your tick.`
                : "Your activity answers are saved.");
            return result;
        });
    }

    function queueBlockAnswerSave(index) {
        window.clearTimeout(state.blockSaveTimerId);
        state.blockRevision += 1;
        const activity = state.content.activities[index];
        if (activity.completionMode === "auto" && !window.ActivityBlocks.specialised(activity)) {
            delete state.completedActivities[index];
            updateActivityCompleteBar();
        }
        showStatusMessage("Saving activity answers...");
        const documentStatus = document.getElementById("worksheet-document-check-status");
        if (documentStatus) documentStatus.textContent = isTeacherReview(activity)
            ? activity.documentCheck === "blueprint-slideshow-teacher-v1"
                ? "If you changed the slideshow link, select Submit to Teacher again."
                : "Answers changed. If you changed your Share Link, press Submit again so your teacher sees the new drawing."
            : "Answers changed. Save them and check the current document before relying on an earlier result.";
        state.blockSaveTimerId = window.setTimeout(() => {
            checkBlockAnswers(index).catch((error) => showStatusMessage(error.message, true));
        }, RESPONSE_SAVE_DEBOUNCE_MS);
    }

    function showDocumentVerification(verification, submission, teacherComment = "") {
        const host = document.getElementById("worksheet-document-check-status");
        if (!host) return;
        const when = (value) => new Date(value).toLocaleString("en-NZ");
        if (state.content?.activities?.[getCurrentActivityIndex()]?.documentCheck === "blueprint-slideshow-teacher-v1") {
            host.dataset.teacherComment = teacherComment;
            const sharing = submission
                ? submission.sharedWithTeacher === true
                    ? `Submitted ${when(submission.submittedAt)}. Sharing is not checked continuously. If your teacher cannot open it, select Share with teacher again and allow Google Drive access.`
                    : submission.reviewedAfterSharingAttempt === true
                        ? "Your teacher reviewed this slideshow. If your teacher cannot open it now, select Share with teacher again and allow Google Drive access."
                        : "Sharing has not been confirmed. Select Share with teacher again and allow Google Drive access."
                : "Paste your slideshow sharing link and select Submit to Teacher.";
            host.textContent = `${sharing}${verification?.feedback?.message ? ` ${verification.feedback.message}` : ""}` +
                (teacherComment ? ` Teacher feedback: ${teacherComment}` : "");
            return;
        }
        if (isTeacherReview(state.content?.activities?.[getCurrentActivityIndex()])) {
            const index = getCurrentActivityIndex();
            const activity = state.content.activities[index];
            const block = activity.blocks?.find((item) => item.kind === "studentlink");
            const key = block ? window.ActivityBlocks.documentLinkKey(window.ActivityBlocks.savedAnswers(activity, index, state.responses)[block.id]) : "";
            const filing = state.drawingFiling?.[key];
            const sync = filing?.filed === true ? "Submitted - synced to your DTECH folder."
                : key ? "Saved - sync needed. Press Submit or Sync drawing and allow Google permission to file it in your DTECH folder." : "";
            const problem = filing?.reason === "not-owner" ? " This drawing belongs to another account. Save and submit a link to your own drawing."
                : ["missing", "not-drawing"].includes(filing?.reason) ? " Check that your link opens your own Google Drawing, then save and submit the correct link." : "";
            host.textContent = `${sync}${problem} ${verification?.passed ? `Completed - your teacher marked this drawing Completed on ${when(verification.checkedAt)}.`
                : state.completedActivities[index] ? "Completed - your teacher marked this drawing Completed."
                    : submission ? `Link received ${when(submission.submittedAt)}. Your teacher will review your drawing and tick Completed.`
                    : verification ? `${verification.feedback.message} (${when(verification.checkedAt)})`
                        : "Save your Share Link, then press Submit."}`.trim();
            if (teacherComment) host.textContent += ` Teacher feedback: ${teacherComment}`;
            return;
        }
        host.textContent = verification
            ? `${verification.passed ? verification.method === "teacher" ? "Teacher approved" : "Text check passed" : "Not yet passed"} - ${when(verification.checkedAt)}. ${verification.feedback.message}`
            : "No saved text check or teacher approval for this link yet.";
    }

    async function submitForReview(index) {
        if (preview || !state.progressLoaded) throw new Error("Open the live activity after your progress has loaded.");
        if (state.documentCheckInProgress) throw new Error("Your submission is already being sent. Please wait.");
        const email = state.email;
        const blueprint = state.content?.activities?.[index]?.documentCheck === "blueprint-slideshow-teacher-v1";
        window.clearTimeout(state.blockSaveTimerId);
        window.clearTimeout(state.saveTimerId);
        state.documentCheckInProgress = true;
        state.driveSetupInProgress = true;
        updateActivityCompleteBar();
        try {
            // Started before other awaits so the Google permission popup keeps the Submit click's user gesture.
            const driveAccessToken = await getResearchReportDriveToken();
            await checkBlockAnswers(index);
            const revision = state.blockRevision;
            return await queueProgressWrite(async () => {
                if (getSignedInEmail() !== email || revision !== state.blockRevision) throw new Error("Your account or answers changed. Press Submit again.");
                showStatusMessage(blueprint ? "Submitting your slideshow to your teacher..." : "Submitting your drawing to your teacher...");
                let result;
                try {
                    result = await loadJson(`${blockPath(index)}/submit`, {
                        method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }, true),
                        body: JSON.stringify(driveAccessToken ? { driveAccessToken } : {})
                    });
                } catch (error) {
                    if (blueprint && getSignedInEmail() === email && revision === state.blockRevision && state.submissions[index]) {
                        state.submissions[index].sharedWithTeacher = false;
                        state.submissions[index].reviewedAfterSharingAttempt = false;
                        updateActivityCompleteBar();
                        const comment = document.getElementById("worksheet-document-check-status")?.dataset.teacherComment || "";
                        showDocumentVerification(null, state.submissions[index], comment);
                    }
                    throw error;
                }
                if (getSignedInEmail() !== email || revision !== state.blockRevision) return result;
                state.submissions[index] = result.submission;
                if (result.filing?.documentKey) state.drawingFiling[result.filing.documentKey] = result.filing;
                updateActivityCompleteBar();
                showDocumentVerification(result.verification, result.submission, result.teacherComment);
                if (blueprint) {
                    showStatusMessage("Slideshow shared with the DTECH Lead Teacher and submitted. Your teacher will review it; the mission completes when your team details are ready too.");
                    return result;
                }
                const filing = result.filing || {};
                const filed = filing.filed ? Array.isArray(filing.path) ? ` Your drawing is filed in ${filing.path.join(" > ")}.` : " Your drawing is filed in your DTECH folder."
                    : filing.reason === "not-owner" ? " This drawing belongs to someone else, so it wasn't moved to your folder."
                        : ["missing", "not-drawing"].includes(filing.reason) ? " Check that your link opens your own Google Drawing, then save and submit the correct link."
                        : " Press Sync drawing and allow Google permission to move it into your DTECH folder.";
                showStatusMessage(`${filing.filed ? "Submitted - synced!" : "Saved - sync needed."} Your teacher has your link for review.${filed}`);
                return result;
            });
        } finally {
            state.documentCheckInProgress = false;
            state.driveSetupInProgress = false;
            updateActivityCompleteBar();
        }
    }

    async function checkMyDocument(index) {
        if (preview || !state.progressLoaded) throw new Error("Open the live activity after your progress has loaded.");
        if (state.documentCheckInProgress) throw new Error("A document check is already running. Please wait for its result.");
        const email = state.email;
        const revision = state.blockRevision;
        window.clearTimeout(state.blockSaveTimerId);
        window.clearTimeout(state.saveTimerId);
        state.driveSetupInProgress = true;
        state.documentCheckInProgress = true;
        updateActivityCompleteBar();
        try {
            const activity = state.content.activities[index];
            const block = activity.blocks.find((block) => block.kind === "studentlink");
            const documentKey = window.ActivityBlocks.documentLinkKey(
                window.ActivityBlocks.savedAnswers(activity, index, state.responses)[block.id]);
            if (!documentKey.startsWith("google-file:")) {
                await checkBlockAnswers(index);
                throw new Error(documentKey
                    ? "Link saved. Automatic checking supports Google Docs and Word (.docx) in Google Drive. Ask your teacher to review other links."
                    : "Answers saved. Add a valid HTTPS document sharing link first.");
            }
            const permission = getResearchReportDriveToken().then(
                (token) => ({ token }), (error) => ({ error }));
            await checkBlockAnswers(index);
            const access = await permission;
            if (access.error) throw access.error;
            const token = access.token;
            if (getSignedInEmail() !== email || revision !== state.blockRevision) throw new Error("Your account or answers changed. Check the current document again.");
            return await queueProgressWrite(async () => {
                if (getSignedInEmail() !== email || revision !== state.blockRevision) throw new Error("Your account or answers changed. Check the current document again.");
                showStatusMessage("Reading your saved document and checking your typed text...");
                const result = await loadJson(`${blockPath(index)}/document-check`, {
                    method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ driveAccessToken: token })
                });
                if (getSignedInEmail() !== email || revision !== state.blockRevision) return result;
                state.completedActivities = result.completedActivities;
                updateActivityCompleteBar();
                showDocumentVerification(result.verification);
                showStatusMessage(result.verification.passed
                    ? state.completedActivities[index] ? "Text check passed and your activity tick is saved."
                        : "Text check passed. Complete the other required blocks and use a different document for each activity to earn the tick."
                    : result.verification.feedback.message, !result.verification.passed);
                return result;
            });
        } finally {
            state.driveSetupInProgress = false;
            state.documentCheckInProgress = false;
            updateActivityCompleteBar();
        }
    }

    function isTeacherReview(activity) {
        return activity?.documentCheck === "google-drawing-teacher-v1" || activity?.documentCheck === "blueprint-slideshow-teacher-v1";
    }

    function renderDocumentCheck(host, index) {
        const section = document.createElement("section");
        section.className = "sites-card";
        const activity = state.content.activities[index];
        const teacherReview = isTeacherReview(activity);
        const blueprint = activity.documentCheck === "blueprint-slideshow-teacher-v1";
        const drawing = teacherReview && !blueprint;
        const title = document.createElement("h3");
        title.textContent = blueprint ? "Submit your Blueprint Mission slideshow" : drawing ? "Submit your Google Drawing"
            : `Finish your ${state.content.worksheets?.[index]?.activity || "typed"} document`;
        const help = document.createElement("p");
        help.textContent = blueprint ? "Paste your Google Slides link, select Submit to Teacher and allow Google Drive access. The slideshow is shared with the DTECH Lead Teacher as a viewer. Your teacher confirms it independently; the mission completes when your own team details are ready too." : drawing
            ? "Save your Google Drawing's sharing link, then press Submit below and allow Google permission. Saved means sync is still needed; Submitted means your drawing has been filed in your DTECH folder. Your teacher receives your link and ticks Completed separately."
            : "Save your document and its sharing link, then use Check my document below. Google Docs and Word (.docx) files in Google Drive can be checked automatically. For other file types or OneDrive, ask your teacher to open the link and approve the completed text in Teacher Review.";
        const note = document.createElement("p");
        note.textContent = blueprint ? "If your teacher cannot open an existing submission, select Share with teacher again. If you cannot share the slideshow, ask its owner to share it with the DTECH Lead Teacher." : drawing
            ? "Set sharing so your teacher can open the drawing. If you change to a different drawing link, press Submit again."
            : "This checks that the expected passage is substantially present. It cannot prove you typed it yourself, check formatting, or confirm your teacher's sharing access. A saved result is a check at that time, not continuous monitoring. After editing the document, check again.";
        const status = document.createElement("p");
        status.id = "worksheet-document-check-status";
        status.setAttribute("role", "status");
        section.append(title, help, note, status);
        host.append(section);
        if (preview || !state.email || !state.progressLoaded) {
            status.textContent = teacherReview ? "Submitting is available only in the live activity after signing in." : "Document checking is available only in the live activity after signing in.";
            return;
        }
        const email = state.email, revision = state.blockRevision;
        loadJson(`${blockPath(index)}/document-check`, { headers: withAuthHeaders({}, teacherReview), cache: "no-store" })
            .then((result) => {
                if (!status.isConnected || email !== getSignedInEmail() || revision !== state.blockRevision) return;
                if (teacherReview) {
                    if (result.filing) state.drawingFiling[result.filing.documentKey] = result.filing;
                    if (result.submission) state.submissions[index] = result.submission;
                    else delete state.submissions[index];
                    updateActivityCompleteBar();
                }

                showDocumentVerification(result.verification, result.submission, result.teacherComment);
            })
            .catch((error) => {
                if (status.isConnected && email === getSignedInEmail()) status.textContent = `Could not read the saved check: ${error.message}`;
            });
    }

    async function checkLoginSiteCompletion(index, answers) {
        return queueProgressWrite(async () => {
            const payload = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${index}/check`, {
                method: "POST",
                headers: withAuthHeaders({ "Content-Type": "application/json" }),
                body: JSON.stringify({ answers })
            });
            const key = `${index}-login-sites-readiness-v1`;
            state.responses[key] = { ...state.responses[key], ...payload.answers };
            state.completedActivities = payload.completedActivities;
            updateActivityCompleteBar();
            return payload;
        });
    }

    function showLoginSiteCompletionResult(grade) {
        if (grade.passed) {
            showStatusMessage("Activity complete! Your activity tick has been saved.");
            return;
        }
        const sites = state.content.activities[getCurrentActivityIndex()].loginSites;
        const remaining = grade.results.filter((result) => !result.correct).map((result) =>
            sites.find((site) => site.readinessQuestion?.id === result.id)?.name || result.id);
        showStatusMessage(remaining.length ? `Not completed yet. Check these app answers: ${remaining.join(", ")}.` : "No app questions are enabled. Use Mark Activity Complete after exploring the websites.");
    }

    function queueResponseSave() {
        if (!state.email) return;
        const email = state.email, session = state.sessionRevision;
        window.clearTimeout(state.saveTimerId);
        state.saveTimerId = window.setTimeout(() => {
            if (email !== getSignedInEmail() || session !== state.sessionRevision) return;
            queueProgressWrite(() => saveResponses(state.kitId, state.responses)).catch(() => {
                showStatusMessage("Could not save your answers. Check your connection and try again.", true);
            });
        }, RESPONSE_SAVE_DEBOUNCE_MS);
    }

    function setSearchChoiceFeedback(questionId, message, status) {
        const feedback = Array.from(document.querySelectorAll("[data-question-feedback]")).find((node) =>
            node.getAttribute("data-question-feedback") === questionId);
        if (!feedback) return;
        feedback.hidden = false;
        feedback.textContent = message;
        feedback.classList.remove("is-correct", "is-retry", "is-pending", "is-error");
        feedback.classList.add(status);
    }

    const SEARCH_AND_FIND_FEEDBACK = {
        "search-find-giant-tree": "You found it! The kahikatea is New Zealand's tallest native tree. Great searching!",
        "search-find-gold-rush-town": "You found it! Ross is the historic gold-mining town south of Hokitika. Great searching!",
        "search-find-mountain-bird": "You found it! Roroa is the Māori name for the great spotted kiwi. Great searching!",
        "search-find-pancake-rocks": "You found it! The Pancake Rocks are made of limestone. Great searching!",
        "search-find-glacier-mystery": "You found it! Kā Roimata o Hine Hukatere is the Māori name for Franz Josef Glacier. Great searching!"
    };

    function searchAndFindFeedback(questionId, correct) {
        const baseId = Object.keys(SEARCH_AND_FIND_FEEDBACK).find((id) => questionId.endsWith(id));
        return correct
            ? SEARCH_AND_FIND_FEEDBACK[baseId] || "You found it! Great searching!"
            : "Good try! That's not quite it yet. Tap HINT or try different search words, then update your answer.";
    }

    function scheduleSearchChoiceCheck(activityIndex, assessmentId, questionId) {
        if (!["search-results-detective-v1", "search-and-find-v1"].includes(assessmentId)) return;
        const isTypedAnswer = assessmentId === "search-and-find-v1";
        if (isTypedAnswer && !String(state.responses[questionId] || "").trim()) {
            window.clearTimeout(state.searchChoiceCheckTimers[questionId]);
            state.searchChoiceCheckRevisions[questionId] = (state.searchChoiceCheckRevisions[questionId] || 0) + 1;
            const feedback = Array.from(document.querySelectorAll("[data-question-feedback]")).find((node) =>
                node.getAttribute("data-question-feedback") === questionId);
            if (feedback) feedback.hidden = true;
            return;
        }
        const itemLabel = isTypedAnswer ? "answer" : "choice";
        if (!state.email) {
            setSearchChoiceFeedback(questionId, `Sign in with your school account to check and save this ${itemLabel}. You can try again any time.`, "is-pending");
            return;
        }
        if (!state.progressLoaded) {
            setSearchChoiceFeedback(questionId, `Your ${itemLabel} is ready. We will check it as soon as your progress has loaded.`, "is-pending");
            return;
        }

        const revision = (state.searchChoiceCheckRevisions[questionId] || 0) + 1;
        const email = state.email, session = state.sessionRevision;
        state.searchChoiceCheckRevisions[questionId] = revision;
        window.clearTimeout(state.searchChoiceCheckTimers[questionId]);
        if (!isTypedAnswer) setSearchChoiceFeedback(questionId, "Checking your choice...", "is-pending");
        state.searchChoiceCheckTimers[questionId] = window.setTimeout(() => {
            if (email !== getSignedInEmail() || session !== state.sessionRevision) return;
            if (isTypedAnswer) setSearchChoiceFeedback(questionId, "Checking your answer...", "is-pending");
            const answers = { ...state.responses };
            queueProgressWrite(async () => {
                await saveResponses(state.kitId, answers);
                const grade = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${activityIndex}/check`, {
                    method: "POST",
                    headers: withAuthHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ answers })
                });
                state.completedActivities = grade.completedActivities;
                updateActivityCompleteBar();
                if (state.searchChoiceCheckRevisions[questionId] !== revision) return;
                const result = grade.results.find((entry) => entry.id === questionId);
                if (!result) throw new Error("This answer could not be checked. Refresh the activity and try again.");
                setSearchChoiceFeedback(questionId, isTypedAnswer
                    ? searchAndFindFeedback(questionId, result.correct)
                    : result.correct
                    ? questionId.endsWith("-search-result-doc-track")
                        ? "You found it! The Hokitika River flows through Hokitika Gorge. Great searching!"
                        : "Nice investigating! This result matches what you are looking for."
                    : "Good try! This result may not be the best match. Look for a result with the information in the question, then try again.",
                result.correct ? "is-correct" : "is-retry");
            }).catch(() => {
                if (state.searchChoiceCheckRevisions[questionId] !== revision) return;
                setSearchChoiceFeedback(questionId, `We could not check this ${itemLabel} just now. Your ${itemLabel} is still here—please try again in a moment.`, "is-error");
            });
        }, isTypedAnswer ? 900 : 250);
    }

    function showSavedSearchAndFindFeedback(activityIndex, questions) {
        if (!state.email || !state.progressLoaded) return;
        const answeredIds = questions.map((question) => question.id)
            .filter((id) => SEARCH_AND_FIND_FEEDBACK[id.replace(/^\d+-/, "")] && String(state.responses[id] || "").trim());
        if (!answeredIds.length) return;
        const revisions = Object.fromEntries(answeredIds.map((id) => [id, state.searchChoiceCheckRevisions[id] || 0]));
        queueProgressWrite(() => loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${activityIndex}/check`, {
            method: "POST",
            headers: withAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ answers: { ...state.responses }, passive: true })
        })).then((grade) => {
            state.completedActivities = grade.completedActivities;
            updateActivityCompleteBar();
            answeredIds.forEach((id) => {
                if ((state.searchChoiceCheckRevisions[id] || 0) !== revisions[id]) return;
                const result = grade.results.find((entry) => entry.id === id);
                if (result) setSearchChoiceFeedback(id, searchAndFindFeedback(id, result.correct), result.correct ? "is-correct" : "is-retry");
            });
        }).catch(() => {});
    }

    function scheduleSearchActivityAutoMark(activityIndex, assessmentId, passive = false) {
        if (!state.email || !state.progressLoaded || state.completedActivities[activityIndex]) return;
        const baseQuestionIds = assessmentId === "search-keyword-challenge-v1"
            ? [
                "keyword-pounamu-treasure",
                "keyword-too-many-results",
                "keyword-glowworm-mystery",
                "keyword-fix-the-search",
                "keyword-hokitika-founded"
            ]
            : assessmentId === "search-and-find-v1"
                ? [
                    "search-find-giant-tree",
                    "search-find-gold-rush-town",
                    "search-find-mountain-bird",
                    "search-find-pancake-rocks",
                    "search-find-glacier-mystery"
                ]
            : assessmentId === "search-results-detective-v1"
                ? [
                    "search-result-clock-tower",
                    "search-result-pool-hours",
                    "search-result-wrong-place",
                    "search-result-glowworm-time",
                    "search-result-doc-track"
                ]
            : [
                "search-penguin-name",
                "search-korora-food-search",
                "search-tallest-mountain",
                "search-penguin-location",
                "search-penguin-safety"
            ];
        const questionIds = baseQuestionIds.map((id) => activityIndex === 0 ? id : `${activityIndex}-${id}`);
        if (questionIds.some((id) => !String(state.responses[id] || "").trim())) return;

        window.clearTimeout(state.searchAutoMarkTimerId);
        const email = state.email, session = state.sessionRevision;
        state.searchAutoMarkTimerId = window.setTimeout(() => {
            if (email !== getSignedInEmail() || session !== state.sessionRevision) return;
            window.clearTimeout(state.saveTimerId);
            const answers = Object.fromEntries(questionIds.map((id) => [id, state.responses[id]]));
            queueProgressWrite(async () => {
                await saveResponses(state.kitId, state.responses);
                const grade = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${activityIndex}/check`, {
                    method: "POST",
                    headers: withAuthHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ answers, passive })
                });
                state.completedActivities = grade.completedActivities;
                updateActivityCompleteBar();
                showStatusMessage(assessmentId === "search-and-find-v1"
                    ? grade.passed
                        ? "Ka pai! You solved all five West Coast mysteries. Your activity tick is saved."
                        : "Keep investigating! Use the feedback under each mission to update your answers."
                    : grade.passed
                    ? "Ka pai! You found a useful result for every mission. Your activity tick is saved."
                    : "Keep investigating! Use the feedback beside each choice to try a different result.");
            }).catch((error) => {
                showStatusMessage(error?.message || "Could not check and save your answers. Please try again.", true);
            });
        }, 400);
    }

    function updateCompleteBar(kitSnapshot) {
        const bar = document.getElementById("worksheet-complete-bar");
        const pill = document.getElementById("worksheet-status-pill");
        const completeBtn = document.getElementById("worksheet-complete-btn");
        const resetBtn = document.getElementById("worksheet-reset-btn");
        if (!bar || !pill || !completeBtn || !resetBtn) return;

        if (preview || !state.email) {
            bar.hidden = true;
            updateCertificate();
            return;
        }

        bar.hidden = getCurrentActivityIndex() !== null;
        const isComplete = Boolean(kitSnapshot?.isComplete);
        pill.textContent = isComplete ? "Completed" : "Not Started";
        pill.classList.toggle("is-complete", isComplete);
        completeBtn.disabled = isComplete;
        completeBtn.hidden = Boolean(state.content?.worksheets?.some((worksheet) => worksheet && !worksheet.hidden && !worksheet.libraryOnly && worksheet.mergedInto === undefined));
        updateCertificate();
    }

    function updateCertificate() {
        const host = document.getElementById("worksheet-certificate");
        if (!host) return;
        const certificate = state.certificate;
        host.hidden = preview || !state.email || !certificate || getCurrentActivityIndex() !== null;
        if (host.hidden) return;
        const fields = {
            "certificate-student-name": certificate.studentName,
            "certificate-kit-title": certificate.kitTitle,
            "certificate-completion-details": `${certificate.activityCount} activities completed | ${certificate.completedDate}`,
            "certificate-issuer": certificate.issuer
        };
        for (const [id, value] of Object.entries(fields)) document.getElementById(id).textContent = value;
    }

    function certificateStatus(message, error = false) {
        const host = document.getElementById("certificate-status");
        host.textContent = message;
        host.classList.toggle("is-error", error);
    }

    function researchReportPath(activityIndex) {
        return `/api/practical-skills/research-report/${encodeURIComponent(state.kitId)}/${activityIndex}`;
    }

    async function getResearchReportDriveToken() {
        if (!window.requestHubDriveAccessToken) throw new Error("Google sign-in is still loading. Wait a moment and try again.");
        const email = state.email;
        const token = await window.requestHubDriveAccessToken();
        if (token?.error || !token?.access_token) {
            const message = String(token?.error || "");
            throw new Error(message.startsWith("Google ") ? message : "Google Drive permission was not granted. Try again, or ask your teacher for help.");
        }
        if (getSignedInEmail() !== email) throw new Error("Your signed-in account changed. Reopen this activity with your school account.");
        return token.access_token;
    }

    function renderPage() {
        const host = document.getElementById("worksheet-host");
        if (!host || !state.content) return;

        const activityIndex = getActivityIndexFromUrl();
        const worksheets = Array.isArray(state.content.worksheets) ? state.content.worksheets : [];
        const sitesSettings = document.getElementById("worksheet-sites-settings");
        if (sitesSettings) sitesSettings.hidden = !state.content.activities?.[activityIndex]?.loginSites || !state.huntProfile?.courseIds?.includes("STAFF");
        const backLink = document.getElementById("worksheet-back-link");
        const showingActivity = activityIndex !== null && Boolean(worksheets[activityIndex]);
        if (backLink) {
            backLink.href = showingActivity
                ? `./kit-worksheet.html?kit=${encodeURIComponent(state.kitId)}${preview ? "&preview=1" : ""}`
                : "/practical-skills/checklist.html";
            backLink.textContent = showingActivity ? "\u2190 Back to Kit Activity List" : "\u2190 Back to My Licence";
        }
        const verification = document.getElementById("worksheet-google-verification");
        if (verification) {
            host.after(verification);
            const activity = state.content.activities?.[activityIndex];
            const drawing = isTeacherReview(activity);
            verification.hidden = preview || !(drawing || activity?.identityLessonVersion);
            const help = document.getElementById("worksheet-google-verification-help");
            if (help) help.textContent = activity?.documentCheck === "blueprint-slideshow-teacher-v1"
                ? "Choose the same school Google account as your slideshow. Then select Submit to Teacher or Share with teacher again and allow Google Drive permission."
                : drawing
                ? "If Submit asks you to verify your school Google sign-in, use Sign in with Google here and choose the same school account. Your drawing link will stay in place. Then press Submit or Sync drawing below and allow Google Drive permission."
                : "Choose the same school Google account you used for your answers above. Once you have verified it, click Check your answers below. Your typed answers will stay in place.";
        }
        if (worksheets.length && (activityIndex === null || !worksheets[activityIndex])) {
            window.KitWorksheetRender.renderKitOverview(host, state.content, {
                kitId: state.kitId,
                preview,
                completedActivities: state.completedActivities,
                readOnly: preview || !state.email
            });
        } else {
            const worksheet = activityIndex === null ? null : worksheets[activityIndex];
            const activity = activityIndex === null ? null : state.content.activities?.[activityIndex];
            const isActivity = Boolean(worksheet);
            const questions = isActivity
                ? (Array.isArray(activity?.questions)
                    ? activity.questions.map((question) => activityIndex === 0
                        ? question
                        : { ...question, id: `${activityIndex}-${question.id}` })
                    : activityIndex === 0 ? state.content.questions || [] : [])
                : state.content.questions || [];
            const images = isActivity
                ? activity?.images || (activityIndex === 0 ? state.content.images || [] : [])
                : state.content.images || [];
            const activityContent = isActivity ? {
                ...state.content,
                bannerTitle: worksheet.activity || activity?.title || `Activity ${activityIndex + 1}`,
                bannerSubtitle: worksheet.establishes || activity?.establishes || "",
                questions,
                images,
                taskBrief: activity?.taskBrief,
                blocks: activity?.blocks,
                blockLayout: activity?.blockLayout,
                completionMode: activity?.completionMode,
                uniqueDocumentLinks: activity?.uniqueDocumentLinks,
                noGoogleLinks: activity?.noGoogleLinks,
                shareLinkCompletion: activity?.shareLinkCompletion,
                documentCheck: activity?.documentCheck,
                unityEditor: activity?.unityEditor,
                assessmentId: activity?.assessmentId,
                questionAutoMarkAssessmentId: activity?.questionAutoMarkAssessmentId,
                information: activity?.information,
                loginSites: activity?.loginSites,
                identityLessonVersion: activity?.identityLessonVersion,
                researchReport: activity?.researchReport,
                assessment: activity?.assessment
            } : state.content;
            const assessmentKey = `${activityIndex}-${activity?.assessment?.id || "login-sites-readiness-v1"}`;

            window.KitWorksheetRender.renderWorksheet(host, activityContent, {
                kitId: state.kitId,
                responses: state.responses,
                readOnly: preview || !state.email,
                blocksReadOnly: !state.progressLoaded,
                blockAnswers: state.responses[`${activityIndex}-blocks`] || {},
                onBlueprintTeamRequest: async (url, options = {}) => {
                    const result = await loadJson(url, {
                        ...options, headers: withAuthHeaders({ "Content-Type": "application/json" }, true), cache: "no-store"
                    });
                    if (result.completedActivities) {
                        state.completedActivities = result.completedActivities;
                        updateActivityCompleteBar();
                        if (getCurrentActivityIndex() === activityIndex) {
                            showDocumentVerification(result.verification, state.submissions[activityIndex],
                                document.getElementById("worksheet-document-check-status")?.dataset.teacherComment || "");
                        }
                    }
                    return result;
                },
                onBlueprintSlideSync: async (askPermission) => {
                    let token = window.getActiveHubDriveAccessToken?.();
                    if (!token && askPermission) token = await getResearchReportDriveToken();
                    if (!token) throw new Error("Google Drive permission is needed to update the team slide. Select Update team slide, or add the details manually.");
                    return loadJson("/api/practical-skills/blueprint-team/slides", {
                        method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }, true),
                        body: JSON.stringify({ driveAccessToken: token }), cache: "no-store"
                    });
                },
                onBlockChange: (answers) => {
                    state.responses[`${activityIndex}-blocks`] = answers;
                    queueBlockAnswerSave(activityIndex);
                },
                onBlockLegacyChange: (key, value) => { state.responses[key] = value; },
                onSchoolLicence: async (blockId) => {
                    const email = state.email;
                    const licence = await loadJson(`${blockPath(activityIndex)}/licences/${encodeURIComponent(blockId)}${preview ? "?preview=1" : ""}`, {
                        headers: withAuthHeaders({}, true), cache: "no-store"
                    });
                    if (getSignedInEmail() !== email) throw new Error("Your signed-in account changed. Reopen this activity.");
                    return licence;
                },
                onBlockShareStatus: preview ? null : (blockId) => loadJson(`${blockPath(activityIndex)}/share-link/${encodeURIComponent(blockId)}`, {
                    headers: withAuthHeaders(), cache: "no-store"
                }),
                onBlockShareLink: async (blockId) => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh and retry.");
                    const email = state.email;
                    const token = await getResearchReportDriveToken();
                    window.clearTimeout(state.blockSaveTimerId);
                    return queueProgressWrite(async () => {
                        if (getSignedInEmail() !== email) throw new Error("Your account changed. Reopen this activity.");
                        const result = await loadJson(`${blockPath(activityIndex)}/share-link/${encodeURIComponent(blockId)}`, {
                            method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify({ driveAccessToken: token, answers: state.responses[`${activityIndex}-blocks`] || {} })
                        });
                        if (getSignedInEmail() !== email) return result;
                        state.completedActivities = result.completedActivities;
                        updateActivityCompleteBar();
                        showStatusMessage(result.passed ? "Shared with your teacher. Activity complete!"
                            : result.results.find((r) => !r.passed && r.message)?.message || "Shared with your teacher. Complete the remaining required links to earn your tick.");
                        return result;
                    });
                },
                onBlockDocument: async (blockId) => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh and retry.");
                    const email = state.email;
                    state.driveSetupInProgress = true;
                    try {
                        const token = await getResearchReportDriveToken();
                        if (getSignedInEmail() !== email) throw new Error("Your account changed. Reopen this activity.");
                        const result = await loadJson(`${blockPath(activityIndex)}/documents/${encodeURIComponent(blockId)}`, {
                            method: "POST", headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify({ driveAccessToken: token })
                        });
                        if (getSignedInEmail() !== email) throw new Error("Your account changed. Reopen this activity.");
                        await checkBlockAnswers(activityIndex);
                        return result;
                    } finally { state.driveSetupInProgress = false; }
                },
                eyebrow: isActivity ? state.content.bannerTitle : "",
                identityVerified: Boolean(JSON.parse(getStoredAuthRaw() || "{}").idToken),
                driveSetup: state.driveSetup,
                huntProfile: state.huntProfile,
                onResearchReportStatus: () => loadJson(researchReportPath(activityIndex), { headers: withAuthHeaders() }),
                onResearchReportOpen: async () => loadJson(researchReportPath(activityIndex), {
                    method: "POST",
                    headers: withAuthHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ driveAccessToken: await getResearchReportDriveToken() })
                }),
                onResearchReportCheck: async () => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh the page and try again.");
                    const driveAccessToken = await getResearchReportDriveToken();
                    return queueProgressWrite(async () => {
                        const payload = await loadJson(`${researchReportPath(activityIndex)}/check`, {
                            method: "POST",
                            headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify({ driveAccessToken })
                        });
                        state.responses[`${activityIndex}-${activity.researchReport.id}`] = payload.answers;
                        state.completedActivities = payload.completedActivities;
                        updateActivityCompleteBar();
                        return payload;
                    });
                },
                onDriveSetup: async () => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh the page and try again.");
                    if (!window.requestHubDriveAccessToken) throw new Error("Google sign-in is still loading. Wait a moment and try again.");
                    const email = state.email;
                    state.driveSetupInProgress = true;
                    try {
                        const token = await window.requestHubDriveAccessToken({ forceConsent: true });
                        if (token?.error || !token?.access_token) {
                            const message = String(token?.error || "");
                            throw new Error(message.startsWith("Google ") ? message : "Google Drive permission was not granted. Try again, or ask your teacher for help.");
                        }
                        if (getSignedInEmail() !== email) throw new Error("Your signed-in account changed. Reopen this activity with your school account.");
                        const setup = await loadJson("/api/student/login-drive-setup", {
                            method: "POST",
                            headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify({ driveAccessToken: token.access_token })
                        });
                        state.driveSetup = setup;
                        return setup;
                    } finally {
                        state.driveSetupInProgress = false;
                    }
                },
                onAssessmentChange: (answers) => {
                    state.responses[`${activityIndex}-${activity.assessment.id}`] = answers;
                    queueResponseSave();
                },
                onIdentityCheck: async (answers) => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh the page and try again.");
                    return queueProgressWrite(async () => {
                        const payload = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${activityIndex}/check`, {
                            method: "POST",
                            headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify({ answers })
                        });
                        Object.assign(state.responses, payload.answers);
                        state.completedActivities = payload.completedActivities;
                        updateActivityCompleteBar();
                        return payload;
                    });
                },
                assessmentAnswers: activity?.assessment || activity?.loginSites
                    ? state.responses[assessmentKey] || {}
                    : {},
                onAssessmentCheck: async (answers) => {
                    if (!state.progressLoaded) throw new Error("Your progress has not loaded. Refresh the page and try again.");
                    window.clearTimeout(state.saveTimerId);
                    if (activity?.loginSites) {
                        const payload = await checkLoginSiteCompletion(activityIndex, answers);
                        showLoginSiteCompletionResult(payload);
                        return payload;
                    }
                    // Course folder creation needs Drive permission; ask only once every answer is filled in, and never block the tick.
                    let driveAccessToken = "";
                    if (activity?.assessment?.id === "learning-sites-treasure-v1" &&
                        ["science", "english", "food", "pe", "dtech", "course", "course-clue-1", "course-clue-2"].every((id) => String(answers?.[id] || "").trim())) {
                        driveAccessToken = await getResearchReportDriveToken().catch(() => "");
                    }
                    return queueProgressWrite(async () => {
                        await saveResponses(state.kitId, state.responses);
                        const payload = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${activityIndex}/check`, {
                            method: "POST",
                            headers: withAuthHeaders({ "Content-Type": "application/json" }),
                            body: JSON.stringify(driveAccessToken ? { answers, driveAccessToken } : { answers })
                        });
                        state.responses[assessmentKey] = payload.answers;
                        state.completedActivities = payload.completedActivities;
                        updateActivityCompleteBar();
                        if (payload.passed) showStatusMessage("Activity complete! Your activity tick has been saved.");
                        return payload;
                    });
                },
                onResponseChange: (questionId, value) => {
                    state.responses[questionId] = value;
                    queueResponseSave();
                    scheduleSearchChoiceCheck(activityIndex, activity?.questionAutoMarkAssessmentId, questionId);
                    if (!preview && ["search-penguin-missions-v1", "search-keyword-challenge-v1", "search-results-detective-v1", "search-and-find-v1"].includes(activity?.questionAutoMarkAssessmentId)) {
                        scheduleSearchActivityAutoMark(activityIndex, activity.questionAutoMarkAssessmentId);
                    }
                }
            });
            if (activity?.documentCheck) renderDocumentCheck(host, activityIndex);
            if (["search-penguin-missions-v1", "search-keyword-challenge-v1", "search-results-detective-v1", "search-and-find-v1"].includes(activity?.questionAutoMarkAssessmentId)) {
                scheduleSearchActivityAutoMark(activityIndex, activity.questionAutoMarkAssessmentId, true);
            }
            if (activity?.questionAutoMarkAssessmentId === "search-and-find-v1") {
                showSavedSearchAndFindFeedback(activityIndex, questions);
            }
            if (verification && activityContent.identityLessonVersion) {
                host.querySelector("#identity-result").before(verification);
            }
        }

        updateActivityCompleteBar();
        showStatusMessage(
            preview ? "" : state.email ? "" : "Sign in with your school Google account (top right) to save your answers and mark this kit complete."
        );
    }

    // Sign-in happens asynchronously via Google Identity Services after this script runs, so
    // poll briefly for a session rather than requiring a manual page refresh.
    function startSignInWatcher() {
        if (state.signInWatcherId || state.email) return;
        let attemptsLeft = 30;
        state.signInWatcherId = window.setInterval(() => {
            attemptsLeft -= 1;
            const email = getSignedInEmail();
            if (email) {
                window.clearInterval(state.signInWatcherId);
                state.signInWatcherId = 0;
                void init();
                return;
            }
            if (attemptsLeft <= 0) {
                window.clearInterval(state.signInWatcherId);
                state.signInWatcherId = 0;
            }
        }, 1000);
    }

    function wireActionButtons() {
        if (state.actionsWired) return;
        state.actionsWired = true;
        const completeBtn = document.getElementById("worksheet-complete-btn");
        const resetBtn = document.getElementById("worksheet-reset-btn");
        const activityCompleteBtn = document.getElementById("worksheet-activity-complete-btn");

        activityCompleteBtn.addEventListener("click", async () => {
            if (preview) return;
            const index = getCurrentActivityIndex();
            if (index === null || !state.progressLoaded) return;
            const completed = !state.completedActivities[index];
            activityCompleteBtn.disabled = true;
            try {
                window.clearTimeout(state.saveTimerId);
                window.clearTimeout(state.blockSaveTimerId);
                const activity = state.content?.activities?.[index];
                if (isTeacherReview(activity)) {
                    await submitForReview(index);
                    return;
                }
                if (activity?.documentCheck) {
                    await checkMyDocument(index);
                    return;
                }
                if (activity?.completionMode === "auto" && !window.ActivityBlocks.specialised(activity)) {
                    const email = state.email;
                    const revision = state.blockRevision;
                    const result = await checkBlockAnswers(index, true);
                    if (activity.unityTestProjectVersion && result.passed &&
                        email === getSignedInEmail() && revision === state.blockRevision) {
                        const remaining = state.content.worksheets.filter((worksheet, activityIndex) =>
                            worksheet && !worksheet.hidden && worksheet.mergedInto === undefined &&
                            !state.completedActivities[activityIndex]);
                        if (remaining.length) {
                            showStatusMessage("Your project link is saved. Complete all earlier activities before receiving your Unity Setup certificate.", true);
                        } else {
                            await queueProgressWrite(() => completeKit(state.kitId));
                            if (email === getSignedInEmail() && revision === state.blockRevision) {
                                window.location.href = `./kit-worksheet.html?kit=${encodeURIComponent(state.kitId)}`;
                            }
                        }
                    }
                    return;
                }
                const sites = state.content?.activities?.[index]?.loginSites;
                if (completed && window.KitWorksheetRender.visibleLoginSites(sites, state.huntProfile).some((site) => site.readinessQuestion)) {
                    const answers = { ...state.responses[`${index}-login-sites-readiness-v1`] };
                    document.getElementById("worksheet-host").querySelectorAll("[data-site-check] input").forEach((field) => { answers[field.name] = field.value; });
                    const grade = await checkLoginSiteCompletion(index, answers);
                    renderPage();
                    showLoginSiteCompletionResult(grade);
                    return;
                }
                await queueProgressWrite(async () => {
                    await saveResponses(state.kitId, state.responses);
                    const payload = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/activities/${index}`, {
                        method: "PUT",
                        headers: withAuthHeaders({ "Content-Type": "application/json" }),
                        body: JSON.stringify({ completed })
                    });
                    state.completedActivities = payload.completedActivities;
                });
                showStatusMessage(completed
                    ? activity?.unityEditor
                        ? "Unity Editor activity completed! Your tick is saved. Continue to Activity 3 - Unity Project Folder from the Kit Activity List."
                        : activity?.unityProjectFolderVersion
                            ? "Unity Project Folder activity completed! Your tick is saved. Continue to Activity 4 - Google Drive Backup from the Kit Activity List."
                            : activity?.unityDriveBackupVersion
                                ? "Google Drive Backup activity completed! Your tick is saved. Continue to Activity 5 - Unity Test Project from the Kit Activity List."
                                : "Activity completed! Your tick is saved. Return to the Kit Activity List to see your progress."
                    : "Activity completion removed.");
            } catch (error) {
                showStatusMessage(error?.message || "Could not save activity completion.", true);
            } finally {
                updateActivityCompleteBar();
            }
        });

        document.getElementById("certificate-print")?.addEventListener("click", () => {
            if (!state.certificate) return;
            document.body.classList.add("printing-certificate");
            try { window.print(); }
            finally { document.body.classList.remove("printing-certificate"); }
        });
        document.getElementById("certificate-download")?.addEventListener("click", async () => {
            const button = document.getElementById("certificate-download");
            const email = state.email;
            button.disabled = true;
            certificateStatus("Preparing your PDF...");
            try {
                const response = await fetch(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/certificate.pdf`, { headers: withAuthHeaders() });
                if (!response.ok) {
                    const payload = await response.json();
                    throw new Error(payload.error || `Download failed (${response.status})`);
                }
                if (email !== getSignedInEmail()) return;
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement("a");
                link.href = url;
                link.download = `${state.kitId}-certificate.pdf`;
                link.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 60000);
                certificateStatus("Your landscape PDF has been downloaded.");
            } catch (error) {
                if (email === getSignedInEmail()) certificateStatus(error.message || "Could not download your certificate.", true);
            } finally { button.disabled = false; }
        });
        document.getElementById("certificate-email")?.addEventListener("click", async () => {
            const button = document.getElementById("certificate-email");
            const email = state.email;
            button.disabled = true;
            certificateStatus("Sending your certificate...");
            try {
                const payload = await loadJson(`/api/practical-skills/progress/${encodeURIComponent(state.kitId)}/certificate/email`, { method: "POST", headers: withAuthHeaders() });
                if (email === getSignedInEmail()) certificateStatus(`Certificate sent to ${payload.recipient}. You can forward the email to share it.`);
            } catch (error) {
                if (email === getSignedInEmail()) certificateStatus(error.message || "Could not email your certificate.", true);
            } finally { button.disabled = false; }
        });

        completeBtn?.addEventListener("click", async () => {
            completeBtn.disabled = true;
            try {
                const snapshot = await completeKit(state.kitId);
                const kitEntry = (snapshot.kits || []).find((entry) => entry.id === state.kitId) || null;
                updateCompleteBar(kitEntry);
                showStatusMessage("Kit marked complete. Great work!");
                if (state.kitId === "kit-minecraft") window.dispatchEvent(new Event("hub-minecraft-progress-changed"));
            } catch (error) {
                completeBtn.disabled = false;
                showStatusMessage(error?.message || "Could not mark this kit complete.", true);
            }
        });

        resetBtn?.addEventListener("click", async () => {
            if (!window.confirm("Reset this kit? This clears ALL activity ticks and certificate eligibility. Your saved answers and Drive files will be kept.")) return;
            resetBtn.disabled = true;
            window.clearTimeout(state.blockSaveTimerId);
            state.blockRevision += 1;
            try {
                const snapshot = await queueProgressWrite(() => resetKit(state.kitId));
                state.completedActivities = {};
                state.submissions = {};
                state.drawingFiling = {};
                state.certificate = null;
                renderPage();
                const kitEntry = (snapshot.kits || []).find((entry) => entry.id === state.kitId) || null;
                updateCompleteBar(kitEntry);
                showStatusMessage("Kit progress reset.");
            } catch (error) {
                showStatusMessage(error?.message || "Could not reset this kit.", true);
            } finally {
                resetBtn.disabled = false;
            }
        });
    }

    async function init(identityDraft = {}) {
        const session = ++state.sessionRevision;
        state.kitId = getKitIdFromUrl();
        state.email = getSignedInEmail();
        state.progressLoaded = false;
        document.getElementById("worksheet-host").textContent = "Loading your saved kit progress...";
        document.getElementById("worksheet-activity-complete-bar").hidden = true;
        document.getElementById("worksheet-complete-bar").hidden = true;
        if (preview) {
            document.getElementById("worksheet-host").innerHTML = "";
            document.getElementById("worksheet-preview-banner").hidden = true;
            if (!state.email) {
                showStatusMessage("Sign in with your school teacher account to preview this kit.");
                startSignInWatcher();
                return;
            }
        }

        try {
            const contentPayload = await fetchKitContent(state.kitId);
            if (session !== state.sessionRevision) return;
            state.content = contentPayload?.content || null;
        } catch (error) {
            if (session !== state.sessionRevision) return;
            showStatusMessage(error?.message || "Could not load this kit.", true);
            if (error?.code === "minecraft-builder-locked" || error?.code === "minecraft-hub-paused") {
                const link = document.createElement("a");
                link.href = "./kit-worksheet.html?kit=kit-minecraft";
                link.textContent = "Open Minecraft Player Kit";
                document.getElementById("worksheet-status-message").append(" ", link);
            }
            return;
        }

        if (preview) {
            document.getElementById("worksheet-preview-banner").hidden = false;
            renderPage();
            updateCompleteBar(null);
            return;
        }

        if (!state.email) {
            renderPage();
            updateCompleteBar(null);
            startSignInWatcher();
            return;
        }

        try {
            const progressPayload = await fetchKitProgress(state.kitId);
            if (session !== state.sessionRevision) return;
            if (!progressPayload?.responses || typeof progressPayload.responses !== "object" || Array.isArray(progressPayload.responses) ||
                !progressPayload.completedActivities || typeof progressPayload.completedActivities !== "object" || Array.isArray(progressPayload.completedActivities)) {
                throw new Error("The server did not return valid saved progress. Retry before continuing.");
            }
            state.responses = { ...progressPayload?.responses, ...identityDraft };
            state.savedSearchResponses = JSON.parse(JSON.stringify(progressPayload?.responses || {}));
            (state.content.activities || []).forEach((activity, index) => {
                if (activity?.blocks) state.responses[`${index}-blocks`] = window.ActivityBlocks.savedAnswers(activity, index, state.responses);
            });
            state.completedActivities = progressPayload?.completedActivities || {};
            state.submissions = {};
            state.drawingFiling = {};
            state.certificate = progressPayload?.certificate || null;
            state.progressLoaded = true;
            const currentActivity = state.content?.activities?.[getCurrentActivityIndex()];
            if (currentActivity?.assessment?.id === "learning-sites-treasure-v1" || currentActivity?.loginSites) {
                state.huntProfile = await loadJson("/api/practical-skills/learning-sites/profile", { headers: withAuthHeaders() });
            }
            let siteGrade;
            const index = getCurrentActivityIndex();
            let storyboardPrefilled = false;
            let blueprintLink = "";
            let blueprintLinkError = "";
            if (state.kitId === "kit-minecraft-builder-kit" &&
                state.content.worksheets?.[index]?.activity === "Famous Building Challenge") {
                const blueprintIndex = state.content.activities.findIndex((activity) =>
                    activity?.documentCheck === window.ActivityBlocks.BLUEPRINT_REVIEW_POLICY);
                if (blueprintIndex >= 0) {
                    let submission = null;
                    try {
                        const review = await loadJson(`${blockPath(blueprintIndex)}/document-check`,
                            { headers: withAuthHeaders({}, true), cache: "no-store" });
                        if (session !== state.sessionRevision) return;
                        submission = review.submission;
                    } catch (error) {
                        if (session !== state.sessionRevision) return;
                        blueprintLinkError = error.message || "Could not load your submitted Blueprint Slideshow.";
                    }
                    const prefill = window.ActivityBlocks.storyboardPrefill(state.content, index, state.responses, submission);
                    blueprintLink = prefill.link;
                    storyboardPrefilled = prefill.prefilled;
                    if (blueprintLink) blueprintLinkError = "";
                }
            }
            const savedSiteAnswers = state.responses[`${index}-login-sites-readiness-v1`];
            if (!progressPayload.certificateRevoked && currentActivity?.loginSites && !state.completedActivities[index] && savedSiteAnswers &&
                window.KitWorksheetRender.visibleLoginSites(currentActivity.loginSites, state.huntProfile).some((site) => site.readinessQuestion)) {
                siteGrade = await checkLoginSiteCompletion(index, savedSiteAnswers);
            }
            renderPage();
            if (state.kitId === "kit-minecraft-builder-kit" &&
                state.content.worksheets?.[index]?.activity === "Famous Building Challenge") {
                const panel = document.querySelector("[data-blueprint-team]");
                if (panel) {
                    const note = document.createElement(blueprintLink ? "a" : "p");
                    if (blueprintLink) {
                        note.href = blueprintLink;
                        note.target = "_blank";
                        note.rel = "noopener noreferrer";
                        note.className = "worksheet-btn worksheet-btn-secondary";
                        note.textContent = "Open My Blueprint Slideshow";
                    } else note.textContent = blueprintLinkError ||
                        "Submit your Blueprint Slideshow in The Blueprint Mission to open it here.";
                    panel.append(note);
                }
                if (blueprintLinkError) showStatusMessage(blueprintLinkError, true);
                if (storyboardPrefilled) queueBlockAnswerSave(index);
            }
            updateCompleteBar(progressPayload?.kit);
            if (progressPayload.certificateRevoked) {
                showStatusMessage("Your previous certificate was revoked. Your work is still saved. Complete each activity again to earn a new certificate.");
            }
            if (state.kitId === "kit-google-search" && Object.keys(identityDraft).length) queueResponseSave();
            if (progressPayload?.certificateEmailed && state.certificate) {
                certificateStatus(`Ka pai! A copy of your certificate has been emailed to ${state.email}.`);
            }
            if (siteGrade) showLoginSiteCompletionResult(siteGrade);
            if (state.content?.activities?.[getCurrentActivityIndex()]?.assessment?.id === "apps-wordsearch-v1") {
                const email = state.email;
                try {
                    const setup = await loadJson("/api/student/login-drive-setup", { headers: withAuthHeaders() });
                    if (state.email === email) {
                        state.driveSetup = setup;
                        const status = document.querySelector("[data-login-drive-status]");
                        const link = document.querySelector("[data-login-drive-link]");
                        if (status && setup.ready) status.textContent = "Drive Ready! Your WHS-DTECH folder and Editor sharing are set up.";
                        if (link && setup.ready) { link.href = setup.folderUrl; link.hidden = false; }
                    }
                } catch (error) {
                    if (session !== state.sessionRevision) return;
                    if (state.email === email) showStatusMessage(error.message || "Could not load your WHS-DTECH setup. Use the setup button to retry.", true);
                }
            }
        } catch (error) {
            if (session !== state.sessionRevision) return;
            state.progressLoaded = false;
            const host = document.getElementById("worksheet-host");
            host.replaceChildren();
            const note = document.createElement("p");
            note.textContent = "Your saved progress could not be loaded. This is not a reset, and no completion ticks have been changed by this page.";
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "worksheet-btn worksheet-btn-primary";
            retry.textContent = "Retry loading saved progress";
            retry.addEventListener("click", () => { void init(identityDraft); });
            host.append(note, retry);
            document.getElementById("worksheet-activity-complete-bar").hidden = true;
            document.getElementById("worksheet-complete-bar").hidden = true;
            showStatusMessage(error?.message || "Could not load your saved progress.", true);
        }

        wireActionButtons();
    }

    if (document.getElementById("hub-google-verify-button") && window.addEventListener) {
        let previousAuth = getStoredAuthRaw();
        window.addEventListener("hub-auth-state-changed", () => {
            const nextAuth = getStoredAuthRaw();
            if (nextAuth === previousAuth) return;
            previousAuth = nextAuth;
            if (state.driveSetupInProgress && getSignedInEmail() === state.email) return;
            const identityDraft = {};
            if (getSignedInEmail() === state.email && isTeacherReview(state.content?.activities?.[getCurrentActivityIndex()])) {
                Object.assign(identityDraft, state.responses);
            }
            if (getSignedInEmail() === state.email && state.kitId === "kit-google-search") {
                for (const [key, value] of Object.entries(state.responses)) {
                    if (JSON.stringify(value) !== JSON.stringify(state.savedSearchResponses[key])) identityDraft[key] = value;
                }
            }
            if (getSignedInEmail() === state.email && state.content?.activities?.[getCurrentActivityIndex()]?.identityLessonVersion) {
                document.querySelectorAll("#worksheet-host .worksheet-answer-input").forEach((input) => {
                    identityDraft[input.getAttribute("data-question-id")] = input.value;
                });
            }
            window.clearTimeout(state.saveTimerId);
            window.clearTimeout(state.blockSaveTimerId);
            window.clearTimeout(state.searchAutoMarkTimerId);
            Object.values(state.searchChoiceCheckTimers).forEach((timer) => window.clearTimeout(timer));
            state.searchChoiceCheckTimers = {};
            state.searchChoiceCheckRevisions = {};
            state.blockRevision += 1;
            state.progressLoaded = false;
            state.responses = {};
            state.completedActivities = {};
            state.submissions = {};
            state.drawingFiling = {};
            state.driveSetup = null;
            state.huntProfile = null;
            state.certificate = null;
            updateCertificate();
            void init(identityDraft);
        });
    }

    init();
})();

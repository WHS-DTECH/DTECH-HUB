"use strict";

window.createActivityProgressClient = function ({ activityId, sanitize, isComplete, getState, setState, render, setStatus, label }) {
    const apiUrl = `/api/learning-pathways/activity-progress/${activityId}`;
    let loadedFor = "";
    let requestedFor = "";
    let generation = 0;
    let revision = 0;
    let savedRevision = 0;
    let completed = false;
    let ready = false;
    let timer;
    let saving = false;

    function refresh(controls = false) {
        render({ ready, completed, controls });
    }

    async function readResponse(response) {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
        if (typeof data.completed !== "boolean" || !data.responses || typeof data.responses !== "object" || Array.isArray(data.responses)) {
            throw new Error("Invalid activity progress response.");
        }
        return data;
    }

    function changed() {
        revision++;
        completed = false;
        refresh();
        if (!loadedFor) return;
        setStatus("Saving\u2026");
        clearTimeout(timer);
        timer = setTimeout(() => { timer = null; void save(); }, 700);
    }

    async function save() {
        if (saving || !loadedFor || revision === savedRevision) return;
        const account = loadedFor;
        const currentGeneration = generation;
        const currentRevision = revision;
        const snapshot = sanitize(getState());
        saving = true;
        try {
            const response = await fetch(apiUrl, {
                method: "PUT", cache: "no-store",
                headers: withHubAuthHeaders({ "Content-Type": "application/json" }),
                body: JSON.stringify({ responses: snapshot })
            });
            const data = await readResponse(response);
            if (currentGeneration !== generation || account !== loadedFor) return;
            savedRevision = currentRevision;
            if (revision === currentRevision) {
                completed = Boolean(data.completed);
                refresh();
                setStatus(completed ? "Saved \u2713 Activity complete." : "Saved \u2713 Your answers are saved as you work.", "good");
            }
        } catch (error) {
            console.error(`Could not save ${label} answers`, error);
            if (currentGeneration === generation && account === loadedFor) {
                setStatus("Could not save your answers. Trying again\u2026", "error");
                clearTimeout(timer);
                timer = setTimeout(() => { timer = null; void save(); }, 5000);
            }
        } finally {
            saving = false;
            if (loadedFor && revision !== savedRevision && !timer) {
                timer = setTimeout(() => { timer = null; void save(); }, 700);
            }
        }
    }

    async function loadProgress() {
        const email = typeof getActiveHubEmail === "function" ? getActiveHubEmail() : "";
        const signedIn = typeof hasAllowedSignedInHubAccount === "function" && hasAllowedSignedInHubAccount() && email;
        if (signedIn && (loadedFor === email || requestedFor === email)) return;
        const request = ++generation;
        clearTimeout(timer);
        timer = null;
        requestedFor = signedIn ? email : "";
        loadedFor = "";
        ready = false;
        completed = false;
        setState(sanitize({}));
        revision = savedRevision = 0;
        refresh(true);
        if (!signedIn) {
            setStatus("Sign in with your school account to save your answers.", "warn");
            return;
        }
        setStatus("Loading your saved answers\u2026");
        try {
            const response = await fetch(apiUrl, { cache: "no-store", headers: withHubAuthHeaders() });
            const data = await readResponse(response);
            if (request !== generation) return;
            setState(sanitize(data.responses));
            completed = Boolean(data.completed) && isComplete(getState());
            loadedFor = email;
            ready = true;
            refresh(true);
            setStatus(completed ? "Saved \u2713 Activity complete." : "Your answers are saved as you work.", completed ? "good" : "");
        } catch (error) {
            console.error(`Could not load ${label} answers`, error);
            if (request === generation) setStatus("Your saved answers could not be loaded. Refresh the page to try again.", "error");
        } finally {
            if (request === generation) requestedFor = "";
        }
    }

    function start() {
        refresh(true);
        window.addEventListener("hub-auth-state-changed", () => { void loadProgress(); });
        void loadProgress();
    }

    return { start, changed };
};

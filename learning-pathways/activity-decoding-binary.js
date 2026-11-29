"use strict";

(() => {
    const root = document.querySelector(".decoding-activity");
    if (!root) return;
    const { places, words, letters, valueOf, patternOf, correct, sanitize, missing } = window.DecodingBinaryAnswers;
    const API_URL = "/api/learning-pathways/activity-progress/activity-decoding-binary";
    const $ = (selector) => document.querySelector(selector);
    const status = $("#decoding-save-status");
    const completePanel = $("#decoding-complete");
    const finishFeedback = $("#decoding-finish-feedback");
    const sentence = $("#decoding-sentence");
    const controls = [];
    let state = sanitize({});
    let loadedFor = "";
    let requestedFor = "";
    let generation = 0;
    let revision = 0;
    let savedRevision = 0;
    let completed = false;
    let saveTimer;
    let saving = false;
    let ready = false;

    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    function setStatus(text, tone = "") {
        status.textContent = text;
        status.dataset.tone = tone;
    }

    function makeCard(letter, label, getAnswer) {
        const card = el("div", "encoding-row decoding-card");
        card.setAttribute("role", "group");
        card.setAttribute("aria-label", label);
        card.append(el("h3", "decoding-card-title", label));
        const bits = patternOf(letter);
        const row = el("div", "encoding-toggles decoding-bits");
        row.setAttribute("aria-label", `Binary ${bits.split("").join(" ")}, with place values`);
        places.forEach((place, index) => {
            const cell = el("span", "encoding-toggle is-static");
            cell.append(el("small", "", String(place)), el("span", "", bits[index]));
            row.append(cell);
        });
        card.append(row);
        const fields = el("div", "decoding-fields");
        const totalLabel = el("label", "", "Decimal total");
        const total = el("input");
        total.type = "text";
        total.inputMode = "numeric";
        total.maxLength = 3;
        total.autocomplete = "off";
        totalLabel.append(total);
        const letterLabel = el("label", "", "Letter");
        const letterInput = el("input");
        letterInput.type = "text";
        letterInput.maxLength = 1;
        letterInput.autocomplete = "off";
        letterInput.spellcheck = false;
        letterLabel.append(letterInput);
        fields.append(totalLabel, letterLabel);
        const check = el("button", "button button-primary", "Check Answer");
        check.type = "button";
        const feedback = el("p", "encoding-row-status");
        feedback.setAttribute("role", "status");
        card.append(fields, check, feedback);

        function render() {
            const answer = getAnswer();
            total.value = answer.total;
            letterInput.value = answer.letter;
            total.disabled = letterInput.disabled = check.disabled = !ready;
            card.dataset.state = answer.checked ? "correct" : "";
            if (answer.checked) {
                const sum = places.filter((_place, index) => bits[index] === "1").join(" + ");
                feedback.textContent = `\u2713 Correct! ${sum} = ${valueOf(letter)} \u2192 ${letter}`;
            } else {
                feedback.textContent = "";
            }
        }
        function edit() {
            const answer = getAnswer();
            total.value = total.value.replace(/\D/g, "").slice(0, 3);
            letterInput.value = letterInput.value.replace(/[^a-z]/gi, "").slice(0, 1);
            answer.total = total.value;
            answer.letter = letterInput.value;
            answer.checked = false;
            card.dataset.state = "";
            feedback.textContent = "";
            changed();
        }
        total.addEventListener("input", edit);
        letterInput.addEventListener("input", edit);
        check.addEventListener("click", () => {
            const answer = getAnswer();
            if (!/^\d{1,3}$/.test(answer.total) || Number(answer.total) !== valueOf(letter)) {
                feedback.textContent = "Check your decimal total: revisit which place values have a 1 and add them again.";
                return;
            }
            if (String(answer.letter).trim().toUpperCase() !== letter) {
                feedback.textContent = "Check your letter: revisit the classroom key for your decimal total.";
                return;
            }
            answer.letter = letter;
            answer.checked = true;
            render();
            changed();
        });
        controls.push({ render });
        return card;
    }

    $("#decoding-practice").append(makeCard("E", "Guided practice", () => state.practice));
    const wordsHost = $("#decoding-words");
    let offset = 0;
    words.forEach((word, wordIndex) => {
        const section = el("section", "decoding-word");
        section.append(el("h3", "", `Word ${wordIndex + 1}`));
        const cards = el("div", "decoding-cards");
        [...word].forEach((letter, position) => {
            const index = offset + position;
            cards.append(makeCard(letter, `Word ${wordIndex + 1}, letter ${position + 1}`, () => state.answers[index]));
        });
        offset += word.length;
        section.append(cards);
        wordsHost.append(section);
    });

    function renderSentence() {
        sentence.replaceChildren();
        let index = 0;
        words.forEach((word, wordIndex) => {
            const group = el("span", "decoding-sentence-word");
            group.setAttribute("aria-label", `Word ${wordIndex + 1}`);
            [...word].forEach((letter) => {
                const done = state.answers[index].checked && correct(state.answers[index], letter);
                const chip = el("span", `encoding-message-chip${done ? " is-done" : ""}`, done ? letter : "?");
                chip.setAttribute("aria-label", done ? letter : "Not solved");
                group.append(chip);
                index++;
            });
            sentence.append(group);
        });
    }
    function renderCompletion() {
        completePanel.hidden = !completed;
        root.dataset.completed = String(completed);
        finishFeedback.textContent = missing(state).length === 0 && !completed
            ? "All letters are correct! Your work must be saved before it is ticked off." : "";
    }
    function renderAll() {
        controls.forEach((control) => control.render());
        renderSentence();
        renderCompletion();
    }
    function changed() {
        revision++;
        completed = false;
        renderSentence();
        renderCompletion();
        if (!loadedFor) return;
        setStatus("Saving\u2026");
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveTimer = null; void save(); }, 700);
    }

    async function save() {
        if (saving || !loadedFor || revision === savedRevision) return;
        const account = loadedFor;
        const currentGeneration = generation;
        const currentRevision = revision;
        const snapshot = sanitize(state);
        saving = true;
        try {
            const response = await fetch(API_URL, {
                method: "PUT", cache: "no-store",
                headers: withHubAuthHeaders({ "Content-Type": "application/json" }),
                body: JSON.stringify({ responses: snapshot })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            if (currentGeneration !== generation || account !== loadedFor) return;
            savedRevision = currentRevision;
            if (revision === currentRevision) {
                completed = Boolean(data.completed);
                renderCompletion();
                setStatus(completed ? "Saved \u2713 Activity complete." : "Saved \u2713 Your answers are saved as you work.", "good");
            }
        } catch (error) {
            console.error("Could not save Decoding Binary answers", error);
            if (currentGeneration === generation && account === loadedFor) {
                setStatus("Could not save your answers. Trying again\u2026", "error");
                clearTimeout(saveTimer);
                saveTimer = setTimeout(() => { saveTimer = null; void save(); }, 5000);
            }
        } finally {
            saving = false;
            if (loadedFor && revision !== savedRevision && !saveTimer) {
                saveTimer = setTimeout(() => { saveTimer = null; void save(); }, 700);
            }
        }
    }

    async function loadProgress() {
        const email = typeof getActiveHubEmail === "function" ? getActiveHubEmail() : "";
        const signedIn = typeof hasAllowedSignedInHubAccount === "function" && hasAllowedSignedInHubAccount() && email;
        if (signedIn && (loadedFor === email || requestedFor === email)) return;
        const request = ++generation;
        clearTimeout(saveTimer);
        saveTimer = null;
        requestedFor = signedIn ? email : "";
        loadedFor = "";
        ready = false;
        completed = false;
        state = sanitize({});
        revision = savedRevision = 0;
        renderAll();
        if (!signedIn) {
            setStatus("Sign in with your school account to save your answers.", "warn");
            return;
        }
        setStatus("Loading your saved answers\u2026");
        try {
            const response = await fetch(API_URL, { cache: "no-store", headers: withHubAuthHeaders() });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            if (request !== generation) return;
            state = sanitize(data.responses);
            completed = Boolean(data.completed) && missing(state).length === 0;
            loadedFor = email;
            ready = true;
            renderAll();
            setStatus(completed ? "Saved \u2713 Activity complete." : "Your answers are saved as you work.", completed ? "good" : "");
        } catch (error) {
            console.error("Could not load Decoding Binary answers", error);
            if (request === generation) setStatus("Your saved answers could not be loaded. Refresh the page to try again.", "error");
        } finally {
            if (request === generation) requestedFor = "";
        }
    }

    renderAll();
    window.addEventListener("hub-auth-state-changed", () => { void loadProgress(); });
    void loadProgress();
})();

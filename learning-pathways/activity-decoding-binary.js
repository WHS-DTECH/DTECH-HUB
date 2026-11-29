"use strict";

(() => {
    const root = document.querySelector(".decoding-activity");
    if (!root) return;
    const { places, words, letters, valueOf, patternOf, correct, sanitize, missing } = window.DecodingBinaryAnswers;
    const $ = (selector) => document.querySelector(selector);
    const status = $("#decoding-save-status");
    const completePanel = $("#decoding-complete");
    const finishFeedback = $("#decoding-finish-feedback");
    const sentence = $("#decoding-sentence");
    const controls = [];
    let state = sanitize({});
    let completed = false;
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
        progress.changed();
    }

    const progress = window.createActivityProgressClient({
        activityId: "activity-decoding-binary", label: "Decoding Binary", sanitize,
        isComplete: (responses) => missing(responses).length === 0,
        getState: () => state,
        setState: (responses) => { state = responses; },
        render(next) {
            ready = next.ready;
            completed = next.completed;
            if (next.controls) renderAll();
            else { renderSentence(); renderCompletion(); }
        },
        setStatus
    });
    progress.start();
})();

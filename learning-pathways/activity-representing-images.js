"use strict";

(() => {
    const root = document.querySelector(".image-activity");
    if (!root) return;
    const { patterns, correctGrid, sanitize, missing } = window.RepresentingImagesAnswers;
    const $ = (selector) => document.querySelector(selector);
    const status = $("#image-save-status");
    const reveal = $("#image-reveal");
    const predictionPanel = $("#image-prediction");
    const predictionPixels = $("#image-prediction-pixels");
    const completePanel = $("#image-complete");
    const finishFeedback = $("#image-finish-feedback");
    const controls = [];
    let state = sanitize({});
    let ready = false;
    let completed = false;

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

    function makePixels(label, getBits, setBits, canEdit = () => ready) {
        const pixels = el("div", "image-pixels");
        pixels.setAttribute("role", "group");
        pixels.setAttribute("aria-label", label);
        const buttons = Array.from({ length: 5 }, (_, index) => {
            const button = el("button", "image-pixel");
            button.type = "button";
            button.addEventListener("click", () => {
                const bits = getBits().split("");
                bits[index] = bits[index] === "1" ? "0" : "1";
                setBits(bits.join(""));
            });
            pixels.append(button);
            return button;
        });
        return {
            node: pixels,
            render() {
                const bits = getBits();
                buttons.forEach((button, index) => {
                    const black = bits[index] === "1";
                    button.className = `image-pixel${black ? " is-black" : ""}`;
                    button.disabled = !canEdit();
                    button.setAttribute("aria-label", `${label}, square ${index + 1}, ${black ? "black" : "white"}`);
                    button.setAttribute("aria-pressed", String(black));
                });
            }
        };
    }

    const practice = $("#image-practice");
    const practiceFeedback = el("p", "encoding-row-status");
    practiceFeedback.setAttribute("role", "status");
    const practicePixels = makePixels("Warm-up", () => state.practice.bits, (bits) => {
        state.practice.bits = bits;
        state.practice.checked = false;
        practice.dataset.state = "";
        practiceFeedback.textContent = "";
        practicePixels.render();
        progress.changed();
    });
    const practiceCheck = el("button", "button button-primary", "Check row");
    practiceCheck.type = "button";
    practiceCheck.addEventListener("click", () => {
        if (state.practice.bits !== "11000") {
            practiceFeedback.textContent = "Try again: the starting 0 means no white squares before the black squares.";
            return;
        }
        state.practice.checked = true;
        practice.dataset.state = "correct";
        practiceFeedback.textContent = "\u2713 Correct! Two black squares, then three white squares.";
        progress.changed();
    });
    practice.append(practicePixels.node, practiceCheck, practiceFeedback);
    controls.push(() => {
        practicePixels.render();
        practiceCheck.disabled = !ready;
        practice.dataset.state = state.practice.checked ? "correct" : "";
        practiceFeedback.textContent = state.practice.checked ? "\u2713 Correct! Two black squares, then three white squares." : "";
    });

    patterns.forEach((pattern, gridIndex) => {
        const card = el("section", "encoding-row image-grid");
        card.setAttribute("aria-label", `Grid ${gridIndex + 1}`);
        card.append(el("h3", "", `Grid ${gridIndex + 1}`));
        const feedback = el("p", "encoding-row-status");
        feedback.setAttribute("role", "status");
        const rowsHost = el("div", "image-grid-rows");
        const pixelRows = pattern.map((bits, rowIndex) => {
            const row = el("div", "image-grid-row");
            row.append(el("code", "image-bits", bits));
            const pixels = makePixels(`Grid ${gridIndex + 1}, row ${rowIndex + 1}`,
                () => state.grids[gridIndex].rows[rowIndex],
                (next) => {
                    state.grids[gridIndex].rows[rowIndex] = next;
                    state.grids[gridIndex].checked = false;
                    card.dataset.state = "";
                    feedback.textContent = "";
                    pixels.render();
                    progress.changed();
                });
            row.append(pixels.node);
            rowsHost.append(row);
            return pixels;
        });
        card.append(rowsHost);
        const check = el("button", "button button-primary", "Check grid");
        check.type = "button";
        check.addEventListener("click", () => {
            const grid = state.grids[gridIndex];
            if (!correctGrid(grid.rows, gridIndex)) {
                const rows = pattern.map((bits, index) => bits === grid.rows[index] ? null : index + 1).filter(Boolean);
                feedback.textContent = `Revisit ${rows.length === 1 ? "row" : "rows"} ${rows.join(", ")} and try again.`;
                return;
            }
            grid.checked = true;
            card.dataset.state = "correct";
            feedback.textContent = "\u2713 Correct! This grid matches its binary rows.";
            progress.changed();
        });
        card.append(check, feedback);
        $("#image-grids").append(card);
        controls.push(() => {
            pixelRows.forEach((pixels) => pixels.render());
            check.disabled = !ready;
            card.dataset.state = state.grids[gridIndex].checked ? "correct" : "";
            feedback.textContent = state.grids[gridIndex].checked ? "\u2713 Correct! This grid matches its binary rows." : "";
        });
    });

    const predictionButtons = Array.from({ length: 5 }, (_, index) => {
        const button = el("button", "image-pixel image-prediction-pixel");
        button.type = "button";
        button.addEventListener("click", () => {
            state.prediction.square = String(index + 1);
            testFeedback.textContent = "";
            renderPrediction();
            progress.changed();
        });
        predictionPixels.append(button);
        return button;
    });
    const testHost = $("#image-test");
    const testFeedback = el("p", "encoding-row-status");
    testFeedback.setAttribute("role", "status");
    const testPixels = makePixels("Test row", () => state.prediction.test, (bits) => {
        state.prediction.test = bits;
        testFeedback.textContent = "";
        testPixels.render();
        progress.changed();
    }, () => ready && Boolean(state.prediction.square));
    const testCheck = el("button", "button button-primary", "Check test");
    testCheck.type = "button";
    testCheck.addEventListener("click", () => {
        if (state.prediction.test !== "11011") {
            testFeedback.textContent = "Compare your row with 11011 and try again.";
            return;
        }
        const predicted = state.prediction.square === "3";
        testFeedback.textContent = `${predicted ? "\u2713 Your prediction was correct." : "Compare the result with your prediction."} The centre square (3) changes from black to white, breaking the crossbar of the H.`;
    });
    testHost.append(testPixels.node, testCheck, testFeedback);
    function renderPrediction() {
        predictionButtons.forEach((button, index) => {
            const selected = state.prediction.square === String(index + 1);
            button.textContent = selected ? "\u2713" : "";
            button.disabled = !ready;
            button.setAttribute("aria-label", `Predict square ${index + 1}`);
            button.setAttribute("aria-pressed", String(selected));
        });
        testPixels.render();
        testCheck.disabled = !ready || !state.prediction.square;
    }
    controls.push(() => { renderPrediction(); testFeedback.textContent = ""; });

    function renderSummary() {
        const solved = missing(state).length === 0;
        reveal.hidden = predictionPanel.hidden = !solved;
        completePanel.hidden = !completed;
        root.dataset.completed = String(completed);
        finishFeedback.textContent = solved && !completed ? "All grids are correct! Your work must be saved before it is ticked off." : "";
    }
    const progress = window.createActivityProgressClient({
        activityId: "activity-representing-images", label: "Representing Images", sanitize,
        isComplete: (responses) => missing(responses).length === 0,
        getState: () => state,
        setState: (responses) => { state = responses; },
        render(next) {
            ready = next.ready;
            completed = next.completed;
            if (next.controls) controls.forEach((render) => render());
            renderSummary();
        },
        setStatus
    });
    progress.start();
})();

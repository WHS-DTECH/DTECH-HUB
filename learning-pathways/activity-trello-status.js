"use strict";

(() => {
    const LISTS = ["TODO", "DOING", "DONE"];
    const practiceCards = [
        {
            id: "licence-kit-test",
            text: "I\u2019ve chosen a Licence Kit activity to test. I\u2019ll start it next lesson.",
            answer: "TODO",
            correct: "Correct. The activity is planned, but the test has not started yet.",
            retry: "The test starts next lesson, so the work is planned but has not started."
        },
        {
            id: "testing-in-progress",
            text: "I\u2019m testing the activity. I\u2019ve checked two steps and still have one to go.",
            answer: "DOING",
            correct: "Correct. Testing has started and one step is still to do.",
            retry: "Some testing steps are complete, but there is still one step to do."
        },
        {
            id: "testing-evidence",
            text: "I tested every step and attached evidence that the activity worked.",
            answer: "DONE",
            correct: "Correct. Every step is tested and the evidence is attached.",
            retry: "Check whether every test step and its evidence are finished."
        }
    ];
    const challengeSteps = [
        {
            update: "You\u2019ve agreed on the route to test.",
            answer: "TODO",
            correct: "Correct. The route is agreed, but testing has not started, so keep it in TODO.",
            retry: "The route is agreed, but no walk-through has started yet."
        },
        {
            update: "A classmate has started the walk-through and got stuck at the first turn.",
            answer: "DOING",
            correct: "Correct. The walk-through has started, so move the test to DOING.",
            retry: "The walk-through has started, so the test is in progress."
        },
        {
            update: "Your classmate finished the route, but you still need to record where they got stuck.",
            answer: "DOING",
            correct: "Correct. The route was tested, but the result still needs recording, so keep it in DOING.",
            retry: "The route is finished, but its result is not recorded yet."
        },
        {
            update: "You recorded the result and added a screenshot. Adding a sign is a new task.",
            answer: "DONE",
            correct: "Correct. The test and its evidence are finished. The sign is a separate TODO task.",
            retry: "The test has its recorded result and screenshot. Treat the sign as a separate task."
        }
    ];
    const checklistStatuses = ["Pass", "Issue", "Blocked", "Not tested"];
    const kitChecklist = [
        {
            id: "find-open-kit",
            title: "Find and open the kit",
            prompt: "Was the kit easy to find in DTECH-HUB? Did its Trello link open the right page?"
        },
        {
            id: "google-sign-in",
            title: "Sign up or sign in with Google",
            prompt: "Was it clear which option and account to use? Test the route that applies to you."
        },
        {
            id: "create-board",
            title: "Create this year\u2019s board",
            prompt: "Could you find the setup steps and create this year\u2019s board? If you used an existing board, mark this check Not tested."
        },
        {
            id: "check-board-name-privacy",
            title: "Check the board name and privacy",
            prompt: "Could you reopen the board, check that its name is correct and confirm it is private? If you used an existing board, record which settings you verified."
        },
        {
            id: "three-lists",
            title: "Set up the three lists",
            prompt: "Could you add or rename the lists and put them in order: TODO \u2192 DOING \u2192 DONE?"
        },
        {
            id: "find-board-again",
            title: "Find the board again",
            prompt: "Could you reopen your board? Was it clear where to start when you return next year?"
        },
        {
            id: "follow-independently",
            title: "Follow the guide independently",
            prompt: "Did the screenshots and button names match what you saw? Where did you have to guess or ask for help?"
        }
    ];

    function checkPracticePlacement(cardId, selected) {
        const card = practiceCards.find((item) => item.id === cardId);
        if (!card || !LISTS.includes(selected)) {
            return { correct: false, feedback: "Choose TODO, DOING or DONE, then check your choice." };
        }
        return {
            correct: selected === card.answer,
            feedback: selected === card.answer ? card.correct : card.retry
        };
    }

    function buildTestSummary(results, cardList) {
        const byId = new Map(results.map((result) => [result.id, result]));
        const lines = [
            "Test the Trello Licence Kit",
            "Card: Test the Trello Licence Kit",
            `Current list: ${LISTS.includes(cardList) ? cardList : "Not selected"}`,
            ""
        ];
        kitChecklist.forEach((item) => {
            const result = byId.get(item.id) || {};
            const status = checklistStatuses.includes(result.status) ? result.status : "Not recorded";
            lines.push(`${item.title} \u2014 ${status}`);
            lines.push(`Note: ${result.note?.trim() || "Not provided"}`);
            if (status === "Issue" || status === "Blocked") {
                lines.push(`Expected: ${result.expected?.trim() || "Not provided"}`);
                lines.push(`Happened: ${result.happened?.trim() || "Not provided"}`);
                lines.push(`What would help: ${result.help?.trim() || "Not provided"}`);
            }
        });
        return lines.join("\n");
    }

    function createChallengeState() {
        return { stepIndex: 0, testList: "TODO", signList: "", finished: false };
    }

    function advanceChallenge(state, selected) {
        const step = challengeSteps[state.stepIndex];
        if (state.finished || !step || !LISTS.includes(selected)) {
            return { state, correct: false, feedback: "Choose TODO, DOING or DONE, then check your choice." };
        }
        if (selected !== step.answer) {
            return { state, correct: false, feedback: step.retry };
        }

        const nextIndex = state.stepIndex + 1;
        if (nextIndex === challengeSteps.length) {
            return {
                state: { stepIndex: nextIndex, testList: "DONE", signList: "TODO", finished: true },
                correct: true,
                feedback: step.correct
            };
        }
        return {
            state: { stepIndex: nextIndex, testList: selected, signList: "", finished: false },
            correct: true,
            feedback: step.correct
        };
    }

    if (typeof window !== "undefined") window.TrelloStatusActivity = {
        practiceCards,
        challengeSteps,
        checklistStatuses,
        kitChecklist,
        checkPracticePlacement,
        createChallengeState,
        advanceChallenge,
        buildTestSummary
    };
    const root = typeof document !== "undefined" ? document.querySelector(".trello-status-activity") : null;
    if (!root) return;

    const $ = (selector) => root.querySelector(selector);
    const practiceHost = $("#trello-status-practice-cards");
    const challengeCount = $("#trello-status-update-count");
    const challengeUpdate = $("#trello-status-update");
    const currentBoard = $("#trello-status-current-board");
    const challengeChoice = $("#trello-status-challenge-choice");
    const challengeCheck = $("#trello-status-challenge-check");
    const challengeFeedback = $("#trello-status-challenge-feedback");
    const challengeFinished = $("#trello-status-challenge-finished");
    const finalBoard = $("#trello-status-final-board");
    const kitChecksHost = $("#trello-status-kit-checks");
    const kitForm = $("#trello-status-kit-form");
    const copySummaryButton = $("#trello-status-copy-summary");
    const copySummaryFeedback = $("#trello-status-copy-feedback");
    const summaryLabel = $("#trello-status-summary-label");
    const summaryOutput = $("#trello-status-summary");
    let challengeState = createChallengeState();

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function createChoices(name, prompt, selected = "") {
        const fieldset = element("fieldset", "trello-status-choice-group");
        const legend = element("legend", "", prompt);
        const options = element("div", "trello-status-options");
        fieldset.append(legend, options);
        LISTS.forEach((list) => {
            const label = element("label", "trello-status-option");
            const input = element("input");
            input.type = "radio";
            input.name = name;
            input.value = list;
            input.checked = list === selected;
            const text = element("span", "trello-status-option-label", list);
            label.append(input, text);
            options.append(label);
        });
        return fieldset;
    }

    function createChecklistField(item, key, labelText, required) {
        const label = element("label", "trello-status-check-field");
        label.append(element("span", "", labelText));
        const input = element("textarea");
        input.name = `kit-${key}-${item.id}`;
        input.rows = 2;
        input.required = required;
        input.placeholder = labelText;
        label.append(input);
        return { label, input };
    }

    function renderKitCheck(item) {
        const article = element("article", "trello-status-kit-check");
        article.append(element("h3", "", item.title), element("p", "trello-status-kit-prompt", item.prompt));

        const resultGroup = element("fieldset", "trello-status-result-group");
        resultGroup.append(element("legend", "", "Result"));
        const options = element("div", "trello-status-result-options");
        checklistStatuses.forEach((status, index) => {
            const label = element("label", "trello-status-result-option");
            const input = element("input");
            input.type = "radio";
            input.name = `kit-status-${item.id}`;
            input.value = status;
            input.required = true;
            input.id = `kit-status-${item.id}-${index}`;
            label.htmlFor = input.id;
            label.append(input, element("span", "", status));
            options.append(label);
        });
        resultGroup.append(options);

        const note = createChecklistField(item, "note", "Short note", true);
        note.input.id = `kit-note-${item.id}`;
        note.input.placeholder = "What worked, or what was unclear or blocked?";

        const details = element("div", "trello-status-issue-details");
        details.hidden = true;
        const detailFields = [
            createChecklistField(item, "expected", "What you expected", false),
            createChecklistField(item, "happened", "What happened", false),
            createChecklistField(item, "help", "What would help", false)
        ];
        detailFields.forEach(({ label }) => details.append(label));

        resultGroup.addEventListener("change", () => {
            const selected = resultGroup.querySelector("input:checked")?.value || "";
            const needsDetails = selected === "Issue" || selected === "Blocked";
            details.hidden = !needsDetails;
            detailFields.forEach(({ input }) => {
                input.required = needsDetails;
            });
        });

        article.append(resultGroup, note.label, details);
        return article;
    }

    function collectKitResults() {
        return kitChecklist.map((item) => ({
            id: item.id,
            status: root.querySelector(`input[name="kit-status-${item.id}"]:checked`)?.value || "",
            note: $(`#kit-note-${item.id}`).value,
            expected: $(`[name="kit-expected-${item.id}"]`).value,
            happened: $(`[name="kit-happened-${item.id}"]`).value,
            help: $(`[name="kit-help-${item.id}"]`).value
        }));
    }

    function selectSummaryForManualCopy() {
        summaryOutput.focus();
        summaryOutput.select();
        copySummaryFeedback.textContent = "Automatic copying is unavailable. The summary is selected; press Ctrl+C to copy it, then paste it into your Trello card.";
    }

    function renderBoard(host, cards) {
        host.replaceChildren();
        host.className = "trello-status-current-board";
        host.setAttribute("role", "group");
        host.setAttribute("aria-label", "Practice board");
        LISTS.forEach((list) => {
            const column = element("section", "trello-status-column");
            column.setAttribute("aria-label", `${list} list`);
            column.append(element("h3", "", list));
            const items = cards.filter((card) => card.list === list);
            items.forEach((card) => {
                const task = element("div", "trello-status-board-card", card.text);
                column.append(task);
            });
            if (!items.length) column.append(element("p", "trello-status-empty", "No cards"));
            host.append(column);
        });
    }

    function renderPracticeCard(card) {
        const article = element("article", "trello-status-practice-card");
        article.append(element("p", "trello-status-card-text", card.text));
        const choice = createChoices(`placement-${card.id}`, "Choose the current list for this card.");
        const feedback = element("p", "trello-status-feedback");
        feedback.setAttribute("role", "status");
        feedback.setAttribute("aria-live", "polite");
        const check = element("button", "button button-primary trello-status-check-button", "Check placement");
        check.type = "button";
        check.addEventListener("click", () => {
            const selected = choice.querySelector("input:checked")?.value || "";
            const result = checkPracticePlacement(card.id, selected);
            feedback.textContent = result.feedback;
            feedback.dataset.tone = result.correct ? "good" : "hint";
            if (result.correct) {
                choice.disabled = true;
                check.disabled = true;
                article.dataset.completed = "true";
            }
        });
        article.append(choice, check, feedback);
        return article;
    }

    function renderChallenge() {
        if (challengeState.finished) {
            challengeCount.textContent = "All four updates complete.";
            challengeUpdate.textContent = "The test card and the new sign task now have separate statuses.";
            currentBoard.replaceChildren();
            challengeChoice.hidden = true;
            challengeCheck.hidden = true;
            challengeFinished.hidden = false;
            renderBoard(finalBoard, [
                { text: "Add a sign", list: challengeState.signList },
                { text: "Test whether a new student can find the school office", list: challengeState.testList }
            ]);
            return;
        }

        const step = challengeSteps[challengeState.stepIndex];
        challengeCount.textContent = `Update ${challengeState.stepIndex + 1} of ${challengeSteps.length}`;
        challengeUpdate.textContent = step.update;
        renderBoard(currentBoard, [
            { text: "Test whether a new student can find the school office", list: challengeState.testList }
        ]);
        challengeChoice.replaceChildren(createChoices("challenge-placement", "Choose where the test card belongs now."));
    }

    practiceCards.forEach((card) => practiceHost.append(renderPracticeCard(card)));
    kitChecklist.forEach((item) => kitChecksHost.append(renderKitCheck(item)));
    renderChallenge();
    challengeCheck.addEventListener("click", () => {
        const selected = challengeChoice.querySelector("input:checked")?.value || "";
        const result = advanceChallenge(challengeState, selected);
        challengeFeedback.textContent = result.feedback;
        challengeFeedback.dataset.tone = result.correct ? "good" : "hint";
        if (result.correct) {
            challengeState = result.state;
            renderChallenge();
        }
    });
    copySummaryButton.addEventListener("click", async () => {
        if (!kitForm.reportValidity()) return;
        const cardList = root.querySelector('input[name="trello-test-card-list"]:checked')?.value || "";
        summaryOutput.value = buildTestSummary(collectKitResults(), cardList);
        summaryLabel.hidden = false;
        summaryOutput.hidden = false;

        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            selectSummaryForManualCopy();
            return;
        }
        try {
            await navigator.clipboard.writeText(summaryOutput.value);
            copySummaryFeedback.textContent = "Summary copied. Paste it into your Trello card.";
        } catch {
            selectSummaryForManualCopy();
        }
    });
})();

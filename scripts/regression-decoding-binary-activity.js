"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const answers = require("../learning-pathways/decoding-binary-answers");
const { registerActivityProgress } = require("../learning-pathways/activity-progress-store");

const root = path.join(__dirname, "..");
const activity = "/api/learning-pathways/activity-progress/activity-decoding-binary";
const complete = () => ({
    practice: { total: "5", letter: "e", checked: true },
    answers: answers.letters.map((letter) => ({ total: String(answers.valueOf(letter)), letter: letter.toLowerCase(), checked: true }))
});

test("mystery bits and classroom key produce the specified three words", () => {
    assert.deepEqual(answers.words, ["I", "CAN", "CODE"]);
    assert.deepEqual(answers.letters.map(answers.patternOf),
        ["00001001", "00000011", "00000001", "00001110", "00000011", "00001111", "00000100", "00000101"]);
    assert.equal(answers.patternOf("T"), "00010100");
    assert.equal(answers.patternOf("E"), "00000101");
});

test("only eight independently checked, correct answers complete and persist", async (t) => {
    const app = express();
    app.use(express.json());
    registerActivityProgress(app, {
        hasDatabase: false, schoolDomain: "school.nz",
        getRequestUserEmail: (req) => req.headers["x-user-email"] || "",
        normalizeEmail: (value) => String(value || "").trim().toLowerCase()
    });
    const server = await new Promise((resolve) => {
        const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (url, options = {}) => fetch(base + url, {
        headers: { "Content-Type": "application/json", "x-user-email": "student@school.nz" }, ...options
    });
    const save = (responses) => request(activity, { method: "PUT", body: JSON.stringify({ responses }) });

    let response = await save(complete());
    let result = await response.json();
    assert.equal(result.completed, true);
    assert.equal(result.responses.answers[0].letter, "I", "Lowercase letters are accepted");
    assert.deepEqual(result.missing, []);
    const savedAt = result.completedAt;
    result = await (await request(activity)).json();
    assert.equal(result.completedAt, savedAt);
    assert.equal(result.responses.answers.length, 8);
    const other = await (await request(activity, { headers: { "x-user-email": "other@school.nz" } })).json();
    assert.deepEqual(other, { responses: {}, completed: false, completedAt: null }, "Answers are private to each student");
    const list = await (await request("/api/learning-pathways/activity-progress")).json();
    assert.equal(list.tracked.find((item) => item.id === "activity-decoding-binary").lessonLabel, "Lesson 3");
    assert.equal(list.progress["activity-decoding-binary"].completed, true);

    const edited = complete();
    edited.answers[0].total = "8";
    result = await (await save(edited)).json();
    assert.equal(result.completed, false);
    assert.equal(result.completedAt, null);
    assert.equal(result.responses.answers[0].checked, false);
    assert.deepEqual(result.missing, ["Letter 1"]);
    const unchecked = complete();
    unchecked.answers[3].checked = false;
    result = await (await save(unchecked)).json();
    assert.equal(result.completed, false, "Correct input must be checked");
    assert.deepEqual(result.missing, ["Letter 4"]);
    const wrongLetter = complete();
    wrongLetter.answers[7].letter = "z";
    result = await (await save(wrongLetter)).json();
    assert.equal(result.completed, false);
    assert.equal(result.responses.answers[7].checked, false);
    const incompletePractice = complete();
    incompletePractice.practice = {};
    assert.equal((await (await save(incompletePractice)).json()).completed, true, "Practice is not required for completion");
});

test("page exposes the requested activity, hint, resources and teacher link", () => {
    const read = (file) => fs.readFileSync(path.join(root, "learning-pathways", file), "utf8");
    const page = read("activity-decoding-binary.html");
    assert.match(page, /Back to Activities/);
    assert.match(page, /Lesson 3: Decoding Binary/);
    for (const text of ["Your Mission", "You Will Need", "How It Works", "Worked Example", "Guided Practice",
        "Decode the Mystery Sentence", "Our classroom key", "Odd or even?", "00000101", "16 + 4 = 20 &rarr; T"]) {
        assert.ok(page.includes(text), text);
    }
    assert.equal((page.match(/<li><b>[A-Z]<\/b>\d+<\/li>/g) || []).length, 26);
    assert.match(read("lesson-decoding-binary.html"), /25&ndash;50 min[\s\S]*?href="\/learning-pathways\/activity-decoding-binary\.html">Activity card: Decoding Binary/);
    assert.match(read("styles.css"), /@media \(max-width: 760px\) \{\s*\.decoding-layout[\s\S]*?\.decoding-hint[\s\S]*?grid-row: 1/);
});

test("card checks reveal letters only after both answers are correct and save the latest edits", async () => {
    function node(tag = "div") {
        return {
            tag, children: [], dataset: {}, attributes: {}, value: "", hidden: false,
            append(...items) { this.children.push(...items); },
            replaceChildren() { this.children = []; },
            setAttribute(name, value) { this.attributes[name] = value; },
            addEventListener(type, handler) { this[type] = handler; }
        };
    }
    const selectors = [".decoding-activity", "#decoding-save-status", "#decoding-complete",
        "#decoding-finish-feedback", "#decoding-sentence", "#decoding-practice", "#decoding-words"];
    const elements = Object.fromEntries(selectors.map((selector) => [selector, node()]));
    const timers = new Map();
    let timerId = 0;
    let saved = null;
    let pendingPut;
    const requests = [];
    const response = (data) => ({ ok: true, json: async () => data });
    const context = vm.createContext({
        document: { querySelector: (selector) => elements[selector], createElement: node },
        window: { DecodingBinaryAnswers: answers, addEventListener() {} },
        getActiveHubEmail: () => "student@school.nz",
        hasAllowedSignedInHubAccount: () => true,
        withHubAuthHeaders: (headers = {}) => headers,
        setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
        clearTimeout: (id) => timers.delete(id),
        console,
        fetch: async (_url, options) => {
            if (options.method !== "PUT") return response({ responses: {}, completed: false });
            const snapshot = JSON.parse(options.body).responses;
            requests.push(snapshot);
            if (requests.length === 1) await new Promise((resolve) => { pendingPut = resolve; });
            saved = snapshot;
            return response({ responses: snapshot, completed: answers.missing(snapshot).length === 0 });
        }
    });
    vm.runInContext(fs.readFileSync(path.join(root, "learning-pathways", "activity-progress-client.js"), "utf8"), context);
    vm.runInContext(fs.readFileSync(path.join(root, "learning-pathways", "activity-decoding-binary.js"), "utf8"), context);
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const runTimer = () => {
        const [id, callback] = timers.entries().next().value;
        timers.delete(id);
        callback();
    };
    await flush();
    const wordSections = elements["#decoding-words"].children;
    const cards = wordSections.flatMap((section) => section.children[1].children);
    assert.equal(cards.length, 8);
    const getInputs = (card) => card.children[2].children.map((label) => label.children[0]);
    const [total, letter] = getInputs(cards[0]);
    total.value = "8"; total.input();
    letter.value = "i"; letter.input();
    cards[0].children[3].click();
    assert.match(cards[0].children[4].textContent, /decimal total/);
    assert.equal(elements["#decoding-sentence"].children[0].children[0].textContent, "?");
    total.value = "9"; total.input();
    letter.value = "x"; letter.input();
    cards[0].children[3].click();
    assert.match(cards[0].children[4].textContent, /classroom key/);
    letter.value = "i"; letter.input();
    cards[0].children[3].click();
    assert.equal(elements["#decoding-sentence"].children[0].children[0].textContent, "I");
    assert.match(cards[0].children[4].textContent, /8 \+ 1 = 9/);
    runTimer();
    await flush();
    const second = getInputs(cards[1]);
    second[0].value = "3"; second[0].input();
    second[1].value = "c"; second[1].input();
    cards[1].children[3].click();
    runTimer();
    pendingPut();
    await flush();
    runTimer();
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(saved.answers[1].checked, true, "Edits made during an in-flight save are not lost");
    assert.equal(saved.answers[1].letter, "C");
});

"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const answers = require("../learning-pathways/representing-images-answers");
const { registerActivityProgress } = require("../learning-pathways/activity-progress-store");

const root = path.join(__dirname, "..", "learning-pathways");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const url = "/api/learning-pathways/activity-progress/activity-representing-images";
const finished = () => ({ grids: answers.patterns.map((rows) => ({ rows: [...rows], checked: true })) });

test("the three grids use the supplied five-bit rows", () => {
    assert.deepEqual(answers.patterns, [
        ["10001", "10001", "10101", "10101", "01010"],
        ["10001", "10001", "11111", "10001", "10001"],
        ["01111", "10000", "01110", "00001", "11110"]
    ]);
    assert.deepEqual(answers.sanitize({}).grids.map((grid) => grid.rows), Array.from({ length: 3 }, () => Array(5).fill("00000")));
});

test("completion requires three checked correct grids and persists per student", async (t) => {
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
    const call = (path, email, body) => fetch(base + path, {
        method: body ? "PUT" : "GET", headers: { "Content-Type": "application/json", "x-user-email": email },
        body: body && JSON.stringify({ responses: body })
    });
    let response = await (await call(url, "a@school.nz", finished())).json();
    assert.equal(response.completed, true);
    assert.deepEqual(response.missing, []);
    assert.equal(response.responses.practice.checked, false, "Warm-up is optional for completion");
    const savedAt = response.completedAt;
    assert.equal((await (await call(url, "a@school.nz")).json()).completedAt, savedAt);
    assert.deepEqual(await (await call(url, "b@school.nz")).json(), { responses: {}, completed: false, completedAt: null });
    const list = await (await call("/api/learning-pathways/activity-progress", "a@school.nz")).json();
    assert.equal(list.tracked.find((activity) => activity.id === "activity-representing-images").lessonLabel, "Lesson 4");
    assert.equal(list.progress["activity-representing-images"].completed, true);
    const wrong = finished();
    wrong.grids[1].rows[2] = "11011";
    response = await (await call(url, "a@school.nz", wrong)).json();
    assert.equal(response.completed, false);
    assert.equal(response.responses.grids[1].checked, false);
    assert.deepEqual(response.missing, ["Grid 2"]);
    const unchecked = finished();
    unchecked.grids[2].checked = false;
    assert.equal((await (await call(url, "a@school.nz", unchecked)).json()).completed, false);
    const tested = finished();
    tested.prediction = { square: "3", colour: "white", test: "11011" };
    response = await (await call(url, "a@school.nz", tested)).json();
    assert.equal(response.completed, true, "A separate test row does not change the checked H");
    assert.equal(response.responses.grids[1].rows[2], "11111");
    const restored = await (await call(url, "a@school.nz")).json();
    assert.equal(restored.responses.prediction.square, "3", "The chosen prediction is saved and restored");
});

test("warm-up, grid retry, reveal and separate prediction row", async () => {
    function node(tag = "div") {
        return {
            tag, children: [], dataset: {}, attributes: {}, value: "", hidden: false,
            append(...items) { this.children.push(...items); },
            setAttribute(name, value) { this.attributes[name] = value; },
            addEventListener(type, handler) { this[type] = handler; }
        };
    }
    const selectors = [".image-activity", "#image-save-status", "#image-reveal", "#image-prediction",
        "#image-prediction-pixels", "#image-complete", "#image-finish-feedback",
        "#image-practice", "#image-grids", "#image-test"];
    const elements = Object.fromEntries(selectors.map((selector) => [selector, node()]));
    const timers = new Map();
    let timerId = 0;
    let pendingPut;
    const requests = [];
    const response = (data) => ({ ok: true, json: async () => data });
    const context = vm.createContext({
        document: { querySelector: (selector) => elements[selector], createElement: node },
        window: { RepresentingImagesAnswers: answers, addEventListener() {} },
        getActiveHubEmail: () => "student@school.nz", hasAllowedSignedInHubAccount: () => true,
        withHubAuthHeaders: (headers = {}) => headers,
        setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
        clearTimeout: (id) => timers.delete(id), console,
        fetch: async (_url, options) => {
            if (options.method !== "PUT") return response({ responses: {}, completed: false });
            const snapshot = JSON.parse(options.body).responses;
            requests.push(snapshot);
            if (requests.length === 1) await new Promise((resolve) => { pendingPut = resolve; });
            return response({ responses: snapshot, completed: answers.missing(snapshot).length === 0 });
        }
    });
    vm.runInContext(read("activity-progress-client.js"), context);
    vm.runInContext(read("activity-representing-images.js"), context);
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const runTimer = () => {
        const [id, callback] = timers.entries().next().value;
        timers.delete(id);
        callback();
    };
    await flush();
    const practice = elements["#image-practice"].children;
    practice[1].click();
    assert.match(practice[2].textContent, /starting 0/);
    practice[0].children[0].click(); practice[0].children[1].click(); practice[1].click();
    assert.match(practice[2].textContent, /Correct/);
    const cards = elements["#image-grids"].children;
    assert.equal(cards.length, 3);
    cards[0].children[2].click();
    assert.match(cards[0].children[3].textContent, /row/);
    assert.equal(elements["#image-reveal"].hidden, true);
    for (let grid = 0; grid < 3; grid++) {
        for (let row = 0; row < 5; row++) {
            const cells = cards[grid].children[1].children[row].children[1].children;
            [...answers.patterns[grid][row]].forEach((bit, col) => { if (bit === "1") cells[col].click(); });
        }
        cards[grid].children[2].click();
        assert.match(cards[grid].children[3].textContent, /Correct/);
    }
    assert.equal(elements["#image-reveal"].hidden, false);
    assert.equal(elements["#image-prediction"].hidden, false);
    runTimer();
    await flush();
    const prediction = elements["#image-prediction-pixels"].children;
    assert.equal(prediction.length, 5);
    prediction[1].click();
    assert.equal(prediction[1].textContent, "\u2713");
    assert.equal(prediction[1].attributes["aria-pressed"], "true");
    const testRow = elements["#image-test"].children;
    testRow[0].children[2].click();
    testRow[1].click();
    assert.match(testRow[2].textContent, /Compare the result with your prediction/);
    prediction[2].click();
    assert.equal(prediction[1].textContent, "", "The tick moves rather than selecting multiple squares");
    assert.equal(prediction[1].attributes["aria-pressed"], "false");
    assert.equal(prediction[2].textContent, "\u2713");
    assert.ok(prediction.every((button) => !button.className.includes("is-black")), "Prediction squares stay white");
    testRow[1].click();
    assert.match(testRow[2].textContent, /Your prediction was correct/);
    assert.match(testRow[2].textContent, /centre square \(3\) changes from black to white/);
    runTimer();
    pendingPut();
    await flush();
    runTimer();
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(requests[1].prediction.square, "3", "The latest prediction survives an in-flight save");
    assert.equal(requests[1].prediction.test, "11011", "The latest test edits survive an in-flight save");
    assert.equal(requests[1].grids[1].rows[2], "11111", "The test does not alter the H grid");
    assert.equal(elements["#image-complete"].hidden, false);
});

test("prediction instructions replace the dropdowns", () => {
    const page = read("activity-representing-images.html");
    assert.match(page, /Which pixel will change\?[\s\S]*Click one square to mark your prediction/);
    assert.match(page, /11111 &rarr;[\s\S]*image-prediction-bits[\s\S]*image-prediction-pixels/);
    assert.match(page, /This row starts as <code>11111<\/code>[\s\S]*row matches <code>11011<\/code>[\s\S]*Check test/);
    assert.doesNotMatch(page, /<select\b/);
});

test("account changes discard stale loads and malformed saves report an error", async () => {
    let email = "first@school.nz";
    let state = null;
    let status = "";
    let resolveFirst;
    let authChanged;
    let ready = false;
    const timers = new Map();
    let timerId = 0;
    const context = vm.createContext({
        window: { addEventListener(_type, handler) { authChanged = handler; } },
        getActiveHubEmail: () => email, hasAllowedSignedInHubAccount: () => true,
        withHubAuthHeaders: (headers = {}) => ({ ...headers, email }),
        setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
        clearTimeout: (id) => timers.delete(id),
        console: { error() {} },
        fetch: async (_url, options) => {
            if (options.method === "PUT") return { ok: true, json: async () => { throw new Error("Invalid JSON"); } };
            if (options.headers.email === "first@school.nz") {
                return new Promise((resolve) => { resolveFirst = resolve; });
            }
            return { ok: true, json: async () => ({ responses: { owner: "second" }, completed: false }) };
        }
    });
    vm.runInContext(read("activity-progress-client.js"), context);
    const client = context.window.createActivityProgressClient({
        activityId: "test", label: "Test", sanitize: (value) => ({ ...value }),
        isComplete: () => false, getState: () => state, setState: (value) => { state = value; },
        render: (next) => { ready = next.ready; }, setStatus: (value) => { status = value; }
    });
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    client.start();
    email = "second@school.nz";
    authChanged();
    await flush();
    assert.equal(state.owner, "second");
    assert.equal(ready, true);
    resolveFirst({ ok: true, json: async () => ({ responses: { owner: "first" }, completed: false }) });
    await flush();
    assert.equal(state.owner, "second", "A late response cannot expose the previous account's work");
    client.changed();
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    callback();
    await flush();
    assert.match(status, /Could not save/, "Invalid save responses are not treated as success");
});

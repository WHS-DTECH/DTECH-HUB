"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const model = require("../student-work-tracker-model");

const root = path.join(__dirname, "..");
const activity = { id: 49, name: "Process Assessment", activity_category: "Assessment", tasks_list: ["Project Management"], standard_details: ["91897"] };
const topicKey = "task-topic:91897:project-management";
const row = (email, done, submittedAt, link) => ({
    project_id: 49,
    student_email: email,
    standard_1: "91897",
    evidence_steps: [
        { standard: "91897", steps: [{ text: "Project Management", done }] },
        { standard: topicKey, steps: [
            ...(submittedAt ? [{ text: `SUBMITTED_AT|${submittedAt}` }] : []),
            ...(link ? [{ text: `LINK|${link}` }] : [])
        ] }
    ]
});
const options = (interests) => ({
    activities: [activity],
    interests,
    courseByEmail: new Map([["one@example.test", "SeniorDTECH"], ["two@example.test", "MiddleDTECH"]]),
    emailToName: new Map([["one@example.test", "Private Student"]]),
    origin: "https://hub.example.test"
});
const projectRecords = (records) => records.filter((item) => item.taskTopic === "Project Management");

test("records use checklist completion separately from submissions and linked evidence", () => {
    const records = projectRecords(model.buildRecords(options([
        row("one@example.test", true, "", ""),
        row("two@example.test", false, "2026-03-01T10:00:00+13:00", "https://drive.google.com/private"),
        row("three@example.test", false, "", "")
    ])));
    assert.deepEqual(records.map(({ acknowledged, submitted, evidenceLinked }) => [acknowledged, submitted, evidenceLinked]), [
        [true, false, false], [false, true, true], [false, false, false]
    ]);
    assert.equal(records[0].standardKey, "91897");
    assert.equal(records[1].submittedAt, "2026-03-01T10:00:00+13:00");
    assert.equal(records[0].activityId, "49");
    assert.match(records[0].taskUrl, /^https:\/\/hub\.example\.test\//);
});

test("aggregation deduplicates summary identities and exposes only grouped counts and dates", () => {
    const records = projectRecords(model.buildRecords(options([
        row("one@example.test", true, "", ""),
        row("one@example.test", false, "2026-03-01T10:00:00+13:00", "https://drive.google.com/private"),
        row("two@example.test", false, "2026-04-03T08:30:00Z", "")
    ])));
    const [group] = model.aggregate(records);
    assert.deepEqual(group.counts, {
        acknowledged: { true: 1, false: 1 },
        submitted: { true: 2, false: 0 },
        evidenceLinked: { true: 1, false: 1 }
    });
    assert.deepEqual(group.submissionRange, { from: "2026-02-28T21:00:00.000Z", to: "2026-04-03T08:30:00.000Z" });
    const output = JSON.stringify(group);
    for (const secret of ["one@example.test", "two@example.test", "Private Student", "drive.google.com", "evidence_steps"]) {
        assert.equal(output.includes(secret), false);
    }
    assert.equal(model.aggregate([{ ...records[0], submittedAt: "not a date" }])[0].invalidSubmissionDates, true);
});

test("unknown course is flagged on course-dependent criteria without changing evidence flags", () => {
    const input = {
        activities: [{ id: "2", name: "Media", activity_category: "Assessment" }],
        interests: [{ project_id: "2", student_email: "one@example.test", standard_2: "91893",
            evidence_steps: [{ standard: "digimed-tools-techniques", steps: [{ text: "DIGIMED_TOOLS_TECHNIQUES_ACK|one|true" }] }] }],
        origin: "https://hub.example.test"
    };
    const unknown = model.buildRecords(input).find((record) => /Using appropriate tools and techniques/.test(record.taskTopic));
    const known = model.buildRecords({ ...input, courseByEmail: new Map([["one@example.test", "MiddleDTECH"]]) })
        .find((record) => record.taskTopic === unknown.taskTopic);
    assert.equal(unknown.courseContextRequired, true);
    assert.equal(known.courseContextRequired, false);
    assert.equal(unknown.evidenceLinked, known.evidenceLinked);
    assert.equal(model.aggregate([unknown])[0].courseContextRequired, true);
    const duplicate = { ...unknown, evidenceLinked: false };
    assert.deepEqual(model.aggregate([unknown, duplicate]), model.aggregate([duplicate, unknown]));
    assert.equal(model.aggregate([unknown, duplicate])[0].counts.evidenceLinked.true, 1);
});

test("activity and task groups are stable regardless of input order and do not mutate inputs", () => {
    const records = model.buildRecords(options([
        row("one@example.test", true, "", ""),
        row("two@example.test", false, "", "")
    ]));
    const before = JSON.stringify(records);
    const forward = model.aggregate(records);
    const reversed = model.aggregate([...records].reverse());
    assert.deepEqual(reversed, forward);
    assert.equal(JSON.stringify(records), before);
    assert.equal(forward.length, 6);
});

test("browser UI and CommonJS use the same model with flat or grouped interests", () => {
    const browser = vm.createContext({ URL, URLSearchParams, console });
    vm.runInContext(fs.readFileSync(path.join(root, "student-work-tracker-model.js"), "utf8"), browser);
    browser.window = { location: { search: "", pathname: "/teacher-student-work.html", origin: "https://hub.example.test" } };
    browser.document = { querySelector: () => null, body: { classList: { add() {} } } };
    vm.runInContext("function extractPrimaryStandardNumber() {} function normalizeTaskTopicRows() {}", browser);
    vm.runInContext(fs.readFileSync(path.join(root, "teacher-student-work.js"), "utf8").replace(/\ninit\(\);\s*$/, "\n"), browser);
    const state = vm.runInContext("workState", browser);
    const input = options([row("one@example.test", true, "", "")]);
    state.activitiesById = new Map([["49", activity]]);
    state.interestRows = [{ project_id: "49", students: [{ ...input.interests[0], email: "one@example.test" }] }];
    state.studentCourseByEmail = input.courseByEmail;
    state.studentNameByEmail = input.emailToName;
    assert.deepEqual(JSON.parse(JSON.stringify(browser.buildAllRecords())), model.buildRecords(input));
    assert.deepEqual(Array.from(browser.normalizeTaskTopicRows(["Achieved: Test"])), ["Test"]);
    for (const file of ["teacher-student-work.html", "teacher-student-work-task.html"]) {
        const html = fs.readFileSync(path.join(root, file), "utf8");
        assert.ok(html.indexOf("student-work-tracker-model.js") < html.indexOf("teacher-student-work.js"));
    }
});

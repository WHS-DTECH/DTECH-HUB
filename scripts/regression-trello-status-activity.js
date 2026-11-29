"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const activityPage = read("learning-pathways/activity-trello-status.html");
const activityScript = read("learning-pathways/activity-trello-status.js");
const guidePage = read("practical-skills/trello-licence-kit.html");
const lessonPage = read("learning-pathways/lesson-project-management-trello.html");
const taskListPage = read("task-list.html");
const library = JSON.parse(read("learning-pathways/library.json"));

const ids = [...activityPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "Activity page IDs are unique");
for (const heading of ["Your Mission", "You Will Need", "Choose a list for each card", "Move the card as work changes",
    "Record your Trello Licence Kit test", "Apply it on your real Trello board", "Finished?"]) {
    assert.ok(activityPage.includes(`>${heading}</h2>`), `Activity includes ${heading}`);
}
assert.match(activityPage, /name="trello-test-card-list" value="TODO" required/);
assert.match(activityPage, /id="trello-status-copy-summary">Copy test summary/);
assert.match(activityPage, /Test the Trello Licence Kit<\/strong>/);
assert.match(activityPage, /Can a test go in DONE if you found a problem\?/);
assert.match(activityPage, /href="\/learning-pathways\/\?type=activity#card-activity-trello-status"/);
assert.match(activityPage, /href="\/learning-pathways\/lesson-project-management-trello\.html"/);
assert.match(activityPage, /using the keyboard/);
assert.match(activityPage, /role="status" aria-live="polite"/);
assert.match(lessonPage, /href="\/practical-skills\/trello-licence-kit\.html">Open Trello Licence Kit<\/a>/);
assert.match(lessonPage, /href="\/learning-pathways\/activity-trello-status\.html">Open TODO, DOING or DONE\?<\/a>/);
const lessonSteps = [...lessonPage.matchAll(/<li class="lesson-phase">([\s\S]*?)<\/li>/g)].map((match) => match[1]);
assert.equal(lessonSteps.length, 4, "The Lesson 1 sequence includes the Trello Report practice submission");
assert.match(lessonSteps[1], /class="lesson-activity-pill" href="\/practical-skills\/trello-licence-kit\.html">Open Trello Licence Kit<\/a>/,
    "The Licence Kit button appears in the lesson's second step");
assert.match(lessonSteps[1], /<strong>Teacher note:<\/strong> Let students follow the kit independently first\.[\s\S]*?Use the class findings to revise the kit afterwards\./,
    "The Teacher note is included with the Licence Kit test");
assert.match(lessonSteps[2], /class="lesson-activity-pill" href="\/learning-pathways\/activity-trello-status\.html">Open TODO, DOING or DONE\?<\/a>/,
    "The practice activity button appears in the lesson's third step");
assert.match(lessonSteps[3], /Run a Trello Report test submission[\s\S]*?Submit the report as a <strong>practice submission<\/strong>[\s\S]*?Teacher checkpoint:/);
assert.match(lessonSteps[3], /href="\/task-list\.html#task-list-trello-report-title">Open MiddleDTECH Task List<\/a>/,
    "Part 4 links to the Task List report tool");
assert.match(taskListPage, /id="task-list-trello-report-card"/);
assert.match(taskListPage, /Create a practice report[\s\S]*?DTECH Lead Teacher[\s\S]*?not included in the SeniorDTECH Final Submission Package/);
assert.match(lessonPage, /Display the Trello section of the Project Management slideshow\.[\s\S]*?Students copy the <strong>blue text<\/strong> into their exercise books\.[\s\S]*?Demonstrate how a task card moves through <strong>TODO<\/strong> &rarr; <strong>DOING<\/strong> &rarr; <strong>DONE<\/strong>\./,
    "Part 1 exercise-book notes remain unchanged");
assert.match(lessonPage, /href="\/practical-skills\/trello-licence-kit\.html">Open Trello Licence Kit<\/a>/);
assert.match(lessonPage, /href="\/learning-pathways\/activity-trello-status\.html">Open TODO, DOING or DONE\?<\/a>/);
assert.deepEqual(library.filter((card) => card.id === "activity-trello-status").map((card) => [card.title, card.cardType, card.href]),
    [["TODO, DOING or DONE?", "activity", "/learning-pathways/activity-trello-status.html"]]);

const guideIds = [...guidePage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.ok(guideIds.includes("create-this-years-board"), "The board creation step has a jump target");
assert.match(guidePage, /href="#create-this-years-board">Returning next year\?/);
assert.match(guidePage, /Your initials &ndash; DTECH \[year\]/);
assert.match(guidePage, /TODO<\/strong>.*DOING<\/strong>.*DONE<\/strong> from left to right/);
assert.match(guidePage, /href="https:\/\/support\.atlassian\.com\/trello\/docs\/recovering-your-trello-account/);
assert.equal((guidePage.match(/<figcaption>/g) || []).length, 3, "The guide captions its screen illustrations");
for (const step of ["Sign up or sign in with Google", "Create this year's board", "Set up your three lists", "Check your setup"]) {
    assert.ok(guidePage.includes(step), `Licence Kit includes ${step}`);
}

const window = {};
vm.runInNewContext(activityScript, { window, document: { querySelector: () => null } });
const activity = window.TrelloStatusActivity;
assert.deepEqual(Array.from(activity.practiceCards, (card) => [card.id, card.answer]), [
    ["licence-kit-test", "TODO"], ["testing-in-progress", "DOING"], ["testing-evidence", "DONE"]
]);
assert.deepEqual(Array.from(activity.checklistStatuses), ["Pass", "Issue", "Blocked", "Not tested"]);
assert.deepEqual(Array.from(activity.kitChecklist, (item) => item.title), [
    "Find and open the kit",
    "Sign up or sign in with Google",
    "Create this year\u2019s board",
    "Check the board name and privacy",
    "Set up the three lists",
    "Find the board again",
    "Follow the guide independently"
]);
const summary = activity.buildTestSummary([
    { id: "find-open-kit", status: "Issue", note: "The button was hard to find.", expected: "A clear library link.", happened: "I searched several pages.", help: "Add a library label." },
    { id: "create-board", status: "Not tested", note: "I already had a board." },
    { id: "check-board-name-privacy", status: "Pass", note: "I checked the name and private setting." }
], "DOING");
assert.match(summary, /Card: Test the Trello Licence Kit\nCurrent list: DOING/);
assert.match(summary, /Find and open the kit \u2014 Issue\nNote: The button was hard to find\.\nExpected: A clear library link\.\nHappened: I searched several pages\.\nWhat would help: Add a library label\./);
assert.match(summary, /Create this year\u2019s board \u2014 Not tested\nNote: I already had a board\./);
assert.match(summary, /Check the board name and privacy \u2014 Pass\nNote: I checked the name and private setting\./);
assert.match(activityScript, /details\.hidden = !needsDetails/);
assert.match(activityScript, /kitForm\.reportValidity\(\)/);
assert.equal(activity.checkPracticePlacement("licence-kit-test", "DOING").correct, false);
assert.match(activity.checkPracticePlacement("licence-kit-test", "DOING").feedback, /has not started/);
assert.equal(activity.checkPracticePlacement("testing-in-progress", "DOING").correct, true);

let state = activity.createChallengeState();
assert.equal(state.testList, "TODO");
let result = activity.advanceChallenge(state, "DONE");
assert.equal(result.correct, false, "An incorrect challenge choice can be retried");
assert.equal(result.state.stepIndex, 0, "A wrong choice does not reveal the next update");
result = activity.advanceChallenge(state, "TODO");
assert.equal(result.correct, true);
state = result.state;
assert.equal(state.testList, "TODO");
result = activity.advanceChallenge(state, "DOING");
assert.equal(result.correct, true);
state = result.state;
assert.equal(state.testList, "DOING");
result = activity.advanceChallenge(state, "DONE");
assert.equal(result.correct, false, "A missing test record keeps the card in progress");
assert.equal(result.state.stepIndex, 2);
result = activity.advanceChallenge(state, "DOING");
assert.equal(result.correct, true);
state = result.state;
result = activity.advanceChallenge(state, "DONE");
assert.equal(result.correct, true);
assert.deepEqual(JSON.parse(JSON.stringify(result.state)), { stepIndex: 4, testList: "DONE", signList: "TODO", finished: true },
    "The completed test and new sign task remain separate cards");
assert.match(result.feedback, /test and its evidence are finished/);

console.log("Trello Licence Kit and status activity regressions passed.");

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
const library = JSON.parse(read("learning-pathways/library.json"));

const ids = [...activityPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "Activity page IDs are unique");
for (const heading of ["Your Mission", "You Will Need", "Choose a list for each card", "Move the card as work changes", "Finished?"]) {
    assert.ok(activityPage.includes(`>${heading}</h2>`), `Activity includes ${heading}`);
}
assert.match(activityPage, /href="\/learning-pathways\/\?type=activity#card-activity-trello-status"/);
assert.match(activityPage, /href="\/learning-pathways\/lesson-project-management-trello\.html"/);
assert.match(activityPage, /using the keyboard/);
assert.match(activityPage, /role="status" aria-live="polite"/);
assert.match(lessonPage, /href="\/practical-skills\/trello-licence-kit\.html">Open Trello Licence Kit<\/a>/);
assert.match(lessonPage, /href="\/learning-pathways\/activity-trello-status\.html">Open TODO, DOING or DONE\?<\/a>/);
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

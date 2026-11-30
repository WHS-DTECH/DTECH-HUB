"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const { registerLearningPathways, normalizeCards } = require("../learning-pathways/library-store");
const root = path.join(__dirname, "..");
const sample = { id: "web", title: "Web Design", summary: "Choose your next web learning steps.",
    href: "/learning-pathways/web.html", yearLevel: "Senior DTECH", area: "Web", status: "active" };

class Element {
    constructor(tagName = "") {
        this.tagName = tagName;
        this.children = []; this.value = ""; this.textContent = ""; this.dataset = {}; this.style = {};
        const classes = new Set();
        this.classList = { toggle() {}, add: (...names) => names.forEach((name) => classes.add(name)), remove() {}, contains: (name) => classes.has(name) };
    }
    append(...items) { this.children.push(...items); }
    appendChild(item) { this.children.push(item); }
    replaceChildren(...items) { this.children = items; }
    setAttribute() {}
    addEventListener(name, fn) { this[name] = fn; }
    querySelectorAll() { return this.children; }
    focus() {}
    set innerHTML(value) { this.html = value; if (!value) this.children = []; }
    get innerHTML() { return this.html || ""; }
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function testDashboard() {
    const names = ["grid", "results-meta", "search", "year-pills", "school-year-pills", "status-pills", "category-pills", "type-pills", "sort"];
    const elements = Object.fromEntries(names.map((name) => [`#practical-skills-${name}`, new Element()]));
    const dashboard = fs.readFileSync(path.join(root, "learning-pathways", "index.html"), "utf8");
    const cardLabel = dashboard.match(/data-library-card-label="([^"]+)"/)?.[1];
    assert.equal(cardLabel, "Curriculum Elements");
    const config = { dataset: { libraryPath: "/learning-pathways/library.json",
        libraryName: "Learning Pathways", libraryCardLabel: cardLabel, libraryIcon: "LP" } };
    let responseCards = [];
    let fails = false;
    const context = vm.createContext({
        URLSearchParams,
        document: { querySelector: (selector) => selector === "[data-library-path]" ? config : null,
            getElementById: (id) => elements[`#${id}`], createElement: (tag) => new Element(tag) },
        fetch: async (url, options) => {
            assert.equal(url, config.dataset.libraryPath || "/practical-skills/library.json");
            assert.equal(options.cache, "no-store");
            return { ok: !fails, json: async () => responseCards };
        },
        console: { error() {} }
    });
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    const grid = elements["#practical-skills-grid"];
    assert.match(grid.children[0].innerHTML, /Learning pathways are coming soon/);
    responseCards = [sample, { ...sample, id: "art", title: "Art", area: "Design", yearLevel: "Junior DTECH" }];
    fails = true;
    // A fresh load distinguishes an API failure from a genuinely empty library.
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(elements["#practical-skills-results-meta"].textContent, "Library could not be loaded.");
    assert.equal(grid.children[0].children[1].textContent, "Retry loading library");
    fails = false;
    await grid.children[0].children[1].click();
    assert.equal(grid.children.length, 2);
    assert.match(grid.children[0].innerHTML, /Curriculum Elements/);
    assert.equal(grid.children[0].href, sample.href, "Cards retain their configured links");
    const search = elements["#practical-skills-search"];
    search.value = "web design";
    search.input();
    assert.equal(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /Web Design/);
    search.value = "";
    search.input();
    const years = elements["#practical-skills-year-pills"];
    years.children.find((pill) => pill.textContent === "Senior DTECH").click();
    assert.equal(grid.children.length, 1);
    years.children[0].click();
    const schoolYears = elements["#practical-skills-school-year-pills"];
    assert.deepEqual(schoolYears.children.map((pill) => pill.textContent), ["All", "Year 7", "Year 8", "Year 11", "Year 12", "Year 13"],
        "Year pills map school years to the DTECH courses that have cards");
    schoolYears.children.find((pill) => pill.textContent === "Year 8").click();
    assert.equal(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /Art/);
    schoolYears.children.find((pill) => pill.textContent === "Year 12").click();
    assert.equal(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /Web Design/);
    schoolYears.children[0].click();
    assert.equal(grid.children.length, 2);
    elements["#practical-skills-sort"].value = "name-desc";
    elements["#practical-skills-sort"].change();
    assert.match(grid.children[0].innerHTML, /Web Design/);
    const categories = elements["#practical-skills-category-pills"];
    categories.children.find((pill) => pill.textContent === "Design").click();
    assert.equal(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /Art/);
    responseCards = [{ ...sample, href: "" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children[0].tagName, "article", "Display-only pathways are not links");
    assert.equal(grid.children[0].href, undefined);
    assert.match(grid.children[0].innerHTML, /Curriculum Elements/, "Display-only cards show the curriculum card type");
    const unitPalette = dashboard.match(/data-library-unit-palette="([^"]+)"/)?.[1];
    assert.match(unitPalette, /#9f1d3a/, "Units use their own crimson palette");
    Object.assign(config.dataset, { libraryUnitLabel: "Units", libraryUnitPalette: unitPalette,
        libraryPalette: "linear-gradient(135deg, #2b87b6 0%, #46a6d0 100%)" });
    responseCards = [{ ...sample, id: "unit-a", title: "Alpha Unit", cardType: "unit", strand: "web" }, { ...sample, title: "Zeta Strand" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.match(grid.children[0].innerHTML, /Zeta Strand/, "Curriculum Elements appear before Units");
    assert.match(grid.children[1].innerHTML, /Units/);
    assert.match(grid.children[1].innerHTML, /#9f1d3a/);
    assert.doesNotMatch(grid.children[0].innerHTML, /#9f1d3a/, "Strands keep the Pathways palette");
    const types = elements["#practical-skills-type-pills"];
    assert.deepEqual(types.children.map((pill) => pill.textContent), ["All", "Curriculum Elements", "Units"]);
    types.children.find((pill) => pill.textContent === "Units").click();
    assert.equal(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /Alpha Unit/);
    context.location = { search: "?type=unit", hash: "#card-unit-a" };
    Element.prototype.scrollIntoView = function scrollIntoView() { this.scrolled = true; };
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.length, 1, "?type=unit preselects the Units filter");
    assert.equal(grid.children[0].id, "card-unit-a");
    assert.equal(grid.children[0].scrolled, true, "#card-<id> scrolls to the requested Unit card");
    delete Element.prototype.scrollIntoView;
    delete context.location;
    responseCards = [{ ...sample, id: "project-management", title: "Project Management", cardType: "unit",
        yearLevel: "MiddleDTECH", area: "Project Management", href: "/learning-pathways/project-management.html" }];
    context.location = { search: "?schoolYear=9&type=unit", hash: "#card-project-management" };
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.length, 1, "The MiddleDTECH Unit Plans filter finds Project Management");
    assert.equal(grid.children[0].id, "card-project-management");
    assert.equal(grid.children[0].href, "/learning-pathways/project-management.html");
    assert.ok(schoolYears.children.some((pill) => pill.textContent === "Year 9"), "The Year 9 filter is available for MiddleDTECH units");
    delete context.location;
    const lessonPalette = dashboard.match(/data-library-lesson-palette="([^"]+)"/)?.[1];
    assert.match(lessonPalette, /#a35200/, "Lessons use their own amber palette");
    Object.assign(config.dataset, { libraryLessonLabel: "Lessons", libraryLessonPalette: lessonPalette });
    responseCards = [{ ...sample, id: "lesson-b", title: "Binary Piano", cardType: "lesson", unit: "u", sequence: 2 },
        { ...sample, id: "lesson-a", title: "Zeta Lesson", cardType: "lesson", unit: "u", sequence: 1 },
        { ...sample, id: "unit-a", title: "Alpha Unit", cardType: "unit" }, { ...sample, title: "Zeta Strand" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.deepEqual(grid.children.slice(1).map((card) => card.id), ["card-unit-a", "card-lesson-a", "card-lesson-b"],
        "Lessons follow Units and keep sequence order");
    assert.match(grid.children[0].innerHTML, /Zeta Strand/);
    assert.ok(grid.children[2].classList.contains("pathway-lesson-card"));
    assert.match(grid.children[2].innerHTML, /#a35200/);
    assert.match(grid.children[2].innerHTML, />Lessons</);
    assert.deepEqual(elements["#practical-skills-type-pills"].children.map((pill) => pill.textContent), ["All", "Curriculum Elements", "Units", "Lessons"]);
    const activityPalette = dashboard.match(/data-library-activity-palette="([^"]+)"/)?.[1];
    assert.match(activityPalette, /#1f6b3a/, "Lesson Activities use their own green palette");
    assert.match(dashboard, /data-library-activity-label="Lesson Activities"/);
    Object.assign(config.dataset, { libraryActivityLabel: "Lesson Activities", libraryActivityPalette: activityPalette });
    responseCards = [{ ...sample, id: "act-b", title: "Build", cardType: "activity", lesson: "l", sequence: 2 },
        { ...sample, id: "act-a", title: "Zeta Starter", cardType: "activity", lesson: "l", sequence: 1 },
        { ...sample, id: "lesson-a", title: "Zeta Lesson", cardType: "lesson", unit: "u", sequence: 1 }, { ...sample, title: "Zeta Strand" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.deepEqual(grid.children.slice(1).map((card) => card.id), ["card-lesson-a", "card-act-a", "card-act-b"],
        "Lesson Activities follow Lessons and keep sequence order");
    assert.ok(grid.children[2].classList.contains("pathway-activity-card"));
    assert.match(grid.children[2].innerHTML, /#1f6b3a/);
    assert.match(grid.children[2].innerHTML, />Lesson Activities</);
    assert.deepEqual(elements["#practical-skills-type-pills"].children.map((pill) => pill.textContent), ["All", "Curriculum Elements", "Lessons", "Lesson Activities"]);
    const jobPalette = dashboard.match(/data-library-job-palette="([^"]+)"/)?.[1];
    assert.match(jobPalette, /#0f5b75/, "Jobs use a distinct cyan-teal palette");
    assert.match(dashboard, /data-library-job-label="Jobs"/);
    Object.assign(config.dataset, { libraryJobLabel: "Jobs", libraryJobPalette: jobPalette });
    const jobCard = { ...sample, id: "middle-job-space-project", title: "Space Project", cardType: "job", yearLevel: "MiddleDTECH", area: "Jobs", client: { enabled: true, name: "Kim Client", email: "kim@example.org", onsite: true }, visual: { icon: "JB" } };
    responseCards = [jobCard, { ...sample, id: "other-project", title: "Other Project", yearLevel: "Senior DTECH" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    const jobElement = grid.children.find((card) => card.id === "card-middle-job-space-project");
    assert.ok(jobElement.classList.contains("pathway-job-card"));
    assert.match(jobElement.innerHTML, /#0f5b75/);
    assert.match(jobElement.innerHTML, />Jobs</);
    assert.match(jobElement.innerHTML, /Kim Client[\s\S]*kim@example\.org[\s\S]*Onsite client/,
        "Jobs cards show the chosen public client details and onsite status");
    assert.deepEqual(elements["#practical-skills-type-pills"].children.map((pill) => pill.textContent), ["All", "Curriculum Elements", "Jobs"]);
    elements["#practical-skills-type-pills"].children.find((pill) => pill.textContent === "Jobs").click();
    assert.equal(grid.children.length, 1, "Jobs type filter hides non-job cards");
    elements["#practical-skills-type-pills"].children[0].click();
    elements["#practical-skills-year-pills"].children.find((pill) => pill.textContent === "MiddleDTECH").click();
    assert.equal(grid.children.length, 1, "MiddleDTECH year filter selects Jobs projects");
    elements["#practical-skills-category-pills"].children.find((pill) => pill.textContent === "Jobs").click();
    assert.equal(grid.children.length, 1, "Jobs category filter selects job cards");
    context.location = { search: "?type=job&year=MiddleDTECH&category=Jobs", hash: "" };
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.length, 1, "Jobs upload link opens with MiddleDTECH and Jobs filters applied");
    assert.equal(grid.children[0].id, "card-middle-job-space-project");
    delete context.location;
    const sharedProgramming = { ...sample, id: "programming-and-algorithms", title: "Programming & Algorithms",
        yearLevel: "Junior DTECH, MiddleDTECH", area: "Programming & Algorithms" };
    responseCards = [sharedProgramming, { ...sample, id: "senior-only", title: "Senior only" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.filter((card) => card.id === "card-programming-and-algorithms").length, 1);
    const sharedYears = elements["#practical-skills-year-pills"];
    assert.deepEqual(sharedYears.children.map((pill) => pill.textContent), ["All", "Junior DTECH", "MiddleDTECH", "Senior DTECH"],
        "Shared courses create individual pills, not a combined course pill");
    for (const course of ["Junior DTECH", "MiddleDTECH"]) {
        sharedYears.children.find((pill) => pill.textContent === course).click();
        assert.equal(grid.children.length, 1);
        assert.equal(grid.children[0].id, "card-programming-and-algorithms");
    }
    sharedYears.children[0].click();
    const sharedSchoolYears = elements["#practical-skills-school-year-pills"];
    for (const year of [7, 8, 9, 10]) {
        sharedSchoolYears.children.find((pill) => pill.textContent === `Year ${year}`).click();
        assert.equal(grid.children.length, 1, `Shared programming appears for Year ${year}`);
        assert.equal(grid.children[0].id, "card-programming-and-algorithms");
        assert.match(grid.children[0].innerHTML, />Junior DTECH<\/span>[\s\S]*>MiddleDTECH<\/span>/);
    }
    sharedSchoolYears.children.find((pill) => pill.textContent === "Year 11").click();
    assert.equal(grid.children[0].id, "card-senior-only", "Shared programming is not incorrectly included for Senior");
    context.location = { search: "?schoolYear=9&year=MiddleDTECH&type=strand", hash: "" };
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.length, 1);
    assert.equal(grid.children[0].id, "card-programming-and-algorithms", "Combined year/course/type URL filters work together");
    delete context.location;
    config.dataset = {};
    responseCards = [{ ...sample, cardLabel: "LICENCE KIT" }, { ...sample, id: "practical-skills-checklist", title: "Licence" }];
    vm.runInContext(fs.readFileSync(path.join(root, "practical-skills/app.js"), "utf8"), context);
    await tick();
    assert.equal(grid.children.length, 1, "Licence Library still excludes the standalone checklist");
    assert.match(grid.children[0].innerHTML, /LICENCE KIT/, "Licence Library honours a card-specific footer label");
    assert.match(grid.children[0].innerHTML, /#2f8f61/, "Existing Licence Library green palette is preserved");
    const licenceCategories = elements["#practical-skills-category-pills"];
    assert.ok(licenceCategories.children.some((pill) => pill.textContent === "Licence Kit"), "Licence Kit appears as a Licence Library category filter");
    licenceCategories.children.find((pill) => pill.textContent === "Licence Kit").click();
    assert.equal(grid.children.length, 1, "Licence Kit category filter shows kit cards");
}

async function testEditor() {
    const names = ["form", "fields", "message", "cards", "search", "retry", "id", "title", "summary",
        "year", "area", "href", "image", "status", "icon", "type", "publish", "clear"];
    const elements = Object.fromEntries(names.map((name) => [`#pathways-${name}`, new Element()]));
    elements["#pathways-form"].reset = () => {
        ["id", "title", "summary", "year", "area", "href", "image", "icon"].forEach((name) => { elements[`#pathways-${name}`].value = ""; });
        elements["#pathways-status"].value = "active";
    };
    const events = {};
    let saved = [];
    let failPublish = false;
    const context = vm.createContext({
        document: { querySelector: (selector) => elements[selector], createElement: () => new Element() },
        window: { confirm: () => true, addEventListener: (name, fn) => { events[name] = fn; } },
        getActiveHubEmail: () => "admin@example.test",
        withHubAuthHeaders: (headers) => headers,
        fetch: async (url, options) => {
            assert.equal(url, "/api/admin/learning-pathways/library");
            if (options.method === "PUT") {
                if (failPublish) return { ok: false, json: async () => ({ error: "Storage unavailable" }) };
                saved = normalizeCards(JSON.parse(options.body).cards);
            }
            return { ok: true, json: async () => ({ cards: JSON.parse(JSON.stringify(saved)) }) };
        }
    });
    vm.runInContext(fs.readFileSync(path.join(root, "learning-pathways/admin.js"), "utf8"), context);
    await tick();
    assert.equal(elements["#pathways-fields"].disabled, false);
    for (const [name, value] of Object.entries({ title: sample.title, summary: sample.summary, href: sample.href, status: "active" })) {
        elements[`#pathways-${name}`].value = value;
    }
    elements["#pathways-form"].submit({ preventDefault() {} });
    assert.equal(saved.length, 0, "Draft changes do not publish themselves");
    assert.match(elements["#pathways-message"].textContent, /draft/);
    failPublish = true;
    await elements["#pathways-publish"].click();
    assert.match(elements["#pathways-message"].textContent, /Publish failed/);
    failPublish = false;
    await elements["#pathways-publish"].click();
    assert.equal(saved.length, 1, "Failed publish retains draft for retry");
    const row = elements["#pathways-cards"].children[0];
    row.children[3].click();
    elements["#pathways-title"].value = "Updated Pathway";
    elements["#pathways-form"].submit({ preventDefault() {} });
    await elements["#pathways-publish"].click();
    assert.equal(saved[0].title, "Updated Pathway");
    elements["#pathways-cards"].children[0].children[4].click();
    await elements["#pathways-publish"].click();
    assert.equal(saved.length, 0, "Deletion persists after publishing");
    context.getActiveHubEmail = () => "";
    context.fetch = async () => ({ ok: false, json: async () => ({ error: "Admin required" }) });
    events["hub-auth-state-changed"]();
    await tick();
    assert.equal(elements["#pathways-fields"].disabled, true, "Signed-out users cannot keep editing");
    assert.match(elements["#pathways-message"].textContent, /Admin required/);
    assert.equal(elements["#pathways-cards"].children[0].textContent, "No pathway cards yet. Add your first card above.");
}

async function main() {
    const seed = normalizeCards(JSON.parse(fs.readFileSync(path.join(root, "learning-pathways/library.json"), "utf8")));
    const allStrands = seed.filter((card) => card.cardType === "strand");
    const year9Strands = allStrands.filter((card) => card.id.startsWith("year-9-"));
    const strands = allStrands.filter((card) => !year9Strands.includes(card));
    const units = seed.filter((card) => card.cardType === "unit");
    const lessons = seed.filter((card) => card.cardType === "lesson" && card.unit === "binary-and-data");
    const projectLessonCards = seed.filter((card) => card.cardType === "lesson" && card.unit === "project-management");
    const activities = seed.filter((card) => card.cardType === "activity");
    const plusActivities = (cards) => normalizeCards([...cards, ...activities.filter((activity) =>
        !["activity-representing-images", "activity-trello-status", "activity-recover-google-docs-version", "activity-backup-and-recovery", "activity-test-files-folders-kit"].includes(activity.id) && !cards.some((card) => card.id === activity.id))]);
    const plusLessons = (cards) => plusActivities([...cards, ...lessons.filter((lesson) => !cards.some((card) => card.id === lesson.id))]);
    const plusUnits = (cards) => plusLessons([...cards, ...units.filter((unit) => unit.id !== "project-management"
        && !cards.some((card) => card.id === unit.id))]);
    assert.deepEqual(strands.map((card) => card.title), ["Digital systems", "Programming & Algorithms", "Data and Information",
        "Digital citizenship", "Systems and control"]);
    assert.ok(strands.every((card) => card.area === card.title && card.yearLevel ===
        (card.id === "programming-and-algorithms" ? "Junior DTECH, MiddleDTECH" : "Junior DTECH")));
    assert.deepEqual(year9Strands.map((card) => [card.title, card.yearLevel, card.area, card.status, card.href]), [
        ["Computer science", "MiddleDTECH", "Computer science", "active", "/learning-pathways/year-9-computer-science.html"],
        ["Digital media", "MiddleDTECH", "Digital media", "active", "/learning-pathways/year-9-digital-media.html"],
        ["Responsible practice", "MiddleDTECH", "Responsible practice", "active", "/learning-pathways/year-9-responsible-practice.html"]],
        "The three remaining Year 9 elements have distinct MiddleDTECH cards");
    assert.ok(!seed.some((card) => card.id === "year-9-programming"), "Programming appears only once in the seed");
    for (const card of year9Strands) {
        const page = fs.readFileSync(path.join(root, ...card.href.slice(1).split("/")), "utf8");
        for (const heading of ["Overview", "Curriculum mapping", "Design, Make, and Innovate", "Progression Matrix",
            "Learning Contexts", "Teacher Notes", "Future activities - proposed, not yet added", "Possible evidence - teacher judgement required"]) {
            assert.ok(page.includes(heading), `${card.id} includes ${heading}`);
        }
        assert.match(page, new RegExp(`<h1>${card.title}</h1>`));
        assert.match(page, /scope="col">Year 9 Knowledge and Practices<\/th><th scope="col">Year 10 Knowledge and Practices/);
        for (const pattern of [/Proposed curriculum/, /paraphrased/, /p\. 19/, /p\. 24/, /p\. 25/, /class="home-grid single-column curriculum-strand-page"/]) assert.match(page, pattern);
        assert.match(page, /<details class="curriculum-note">\s*<summary class="curriculum-note-toggle">Note<\/summary>/);
        assert.equal((page.match(/class="curriculum-table-wrap" tabindex="0"/g) || []).length, 3, "Year 9 pages use all three template tables");
        assert.match(page, /href="\/learning-pathways\/\?schoolYear=9&amp;type=strand"/, "Back link opens the Year 9 strands");
        const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
        assert.equal(new Set(ids).size, ids.length, "Page IDs are unique");
        for (const anchor of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor[1]), "Section links resolve");
        for (const link of page.matchAll(/href="(\/learning-pathways\/[^"#?]+\.html)"/g)) {
            assert.ok(fs.existsSync(path.join(root, ...link[1].slice(1).split("/"))), "Related curriculum page links resolve");
        }
    }
    assert.deepEqual(units.map((card) => [card.title, card.strand, card.area]), [
        ["Infrastructure & Networking", "digital-systems", "Digital systems"], ["Binary & Data", "digital-systems", "Digital systems"],
        ["Project Management", undefined, "Project Management"]]);
    assert.equal(units.find((card) => card.id === "infrastructure-and-networking").href, "", "Infrastructure & Networking stays display-only");
    assert.equal(units.find((card) => card.id === "binary-and-data").href, "/learning-pathways/binary-and-data.html",
        "Binary & Data opens its Unit Plan page");
    const projectManagementUnit = units.find((card) => card.id === "project-management");
    assert.deepEqual([projectManagementUnit.yearLevel, projectManagementUnit.href], [
        "MiddleDTECH", "/learning-pathways/project-management.html"]);
    assert.equal(fs.existsSync(path.join(root, "learning-pathways/project-management.html")), true,
        "The MiddleDTECH Project Management unit links to its plan");
    assert.deepEqual(projectLessonCards.map((card) => [card.id, card.sequence]), [
        ["lesson-project-management-trello", 1], ["lesson-project-management-backups", 3]]);
    const unitPlan = fs.readFileSync(path.join(root, "learning-pathways/binary-and-data.html"), "utf8");
    const unitPlanIds = [...unitPlan.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(unitPlanIds).size, unitPlanIds.length, "Unit Plan IDs are unique");
    for (const anchor of unitPlan.matchAll(/href="#([^"]+)"/g)) assert.ok(unitPlanIds.includes(anchor[1]), "Unit Plan section links resolve");
    const unitJumpLinks = [...unitPlan.match(/<nav class="panel-section curriculum-jump-links"[\s\S]*?<\/nav>/)[0].matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(unitJumpLinks, [...unitPlan.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])
        .filter((id) => !["overview", "on-this-page"].includes(id)), "Unit Plan section pills follow page order");
    for (const heading of ["Context and Rationale", "Aims of Theme", "Contexts of Learning",
        "School Values in this Theme", "Big Ideas", "Ministry of Education &bull; Knowledge and Practices", "Practical Learning Sequence"]) {
        assert.ok(unitPlan.includes(`>${heading}</h2>`), `Unit Plan includes ${heading}`);
    }
    assert.ok(unitPlan.indexOf('id="school-values"') < unitPlan.indexOf('id="big-ideas"') &&
        unitPlan.indexOf('id="big-ideas"') < unitPlan.indexOf('id="ministry-knowledge-practices"') &&
        unitPlan.indexOf('id="ministry-knowledge-practices"') < unitPlan.indexOf('id="learning-sequence"'),
        "Ministry statements follow Big Ideas and precede the learning sequence");
    const ministry = unitPlan.match(/<section class="panel-section" aria-labelledby="ministry-knowledge-practices">([\s\S]*?)<\/section>/)[1];
    for (const statement of [
        "Digital systems use inputs, processes, outputs, and data to complete tasks and solve problems for users in different contexts.",
        "Examine how the inputs, processes, outputs, and data work together in familiar digital systems.",
        "Digital systems represent and use data in different forms, including text, numbers, images, and Boolean (true-or-false) values.",
        "Analyse how data is used or represented in a program, digital system, or digital media outcome."
    ]) assert.ok(ministry.includes(statement), "The Ministry statement is quoted exactly");
    assert.match(ministry, /During Year 7[\s\S]*?How this unit contributes[\s\S]*?During Year 8[\s\S]*?How this unit contributes/);
    assert.match(ministry, /true for 5 and E, but false for 5 and A/);
    assert.match(ministry, /00010100[\s\S]*?20[\s\S]*?T[\s\S]*?41/);
    const bigIdeas = unitPlan.match(/<section class="panel-section" aria-labelledby="big-ideas">([\s\S]*?)<\/section>/)[1];
    for (const year of ["Year 7", "Year 8"]) assert.match(bigIdeas, new RegExp(`<h3>${year}</h3>`));
    for (const label of ["Understand", "Know", "Do"]) {
        assert.equal((bigIdeas.match(new RegExp(`<strong>${label}:</strong>`, "g")) || []).length, 2, `${label} is shown for both years`);
    }
    assert.match(bigIdeas, /Technology document is proposed/);
    assert.match(bigIdeas, /ASCII and Unicode activities are planned/);
    for (const removed of ["Curriculum Connections", "Evidence and Curriculum Coverage", "Resources and Equipment", "Health &amp; Safety", "Theme Evaluation"]) {
        assert.ok(!unitPlan.includes(`>${removed}</h2>`), `Unit Plan no longer includes ${removed}`);
    }
    assert.equal((unitPlan.match(/<li class="unit-step">/g) || []).length, 10, "All ten learning sequence activities are listed");
    assert.doesNotMatch(unitPlan, /unit-step-resources|Resources:/, "Sequence cards no longer list resources");
    assert.equal((unitPlan.match(/unit-status planned/g) || []).length, 2, "ASCII and Unicode remain labelled as planned");
    assert.doesNotMatch(unitPlan, /unit-status existing/, "Sequence cards do not show Existing badges");
    assert.match(unitPlan, /class="hero practical-skills-hero unit-plan-hero"/);
    assert.match(unitPlan, /href="\/learning-pathways\/digital-systems\.html"/);
    const projectManagementPage = fs.readFileSync(path.join(root, "learning-pathways/project-management.html"), "utf8");
    const projectManagementIds = [...projectManagementPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(projectManagementIds).size, projectManagementIds.length, "Project Management page IDs are unique");
    for (const anchor of projectManagementPage.matchAll(/href="#([^"]+)"/g)) {
        assert.ok(projectManagementIds.includes(anchor[1]), "Project Management section links resolve");
    }
    const projectManagementJumpLinks = [...projectManagementPage
        .match(/<nav class="panel-section curriculum-jump-links"[\s\S]*?<\/nav>/)[0]
        .matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(projectManagementJumpLinks,
        [...projectManagementPage.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])
            .filter((id) => !["on-this-page"].includes(id)),
        "Project Management On This Page links follow the unit plan sections");
    assert.match(projectManagementPage, /href="\/learning-pathways\/\?schoolYear=9&amp;type=unit#card-project-management"/,
        "The page links back to the MiddleDTECH Unit Plans card");
    for (const heading of ["Context and Rationale", "Aims of the Theme", "Contexts of Learning",
        "School Values in this Theme", "Big Ideas", "Ministry of Education &bull; Knowledge and Practices",
        "Practical Learning Sequence", "Assessment and Final Submission"]) {
        assert.ok(projectManagementPage.includes(`>${heading}</h2>`), `Project Management includes ${heading}`);
    }
    const projectMinistry = projectManagementPage.match(/<section class="panel-section" aria-labelledby="ministry-knowledge-practices">([\s\S]*?)<\/section>/)[1];
    assert.ok(projectManagementPage.indexOf('id="big-ideas"') < projectManagementPage.indexOf('id="ministry-knowledge-practices"') &&
        projectManagementPage.indexOf('id="ministry-knowledge-practices"') < projectManagementPage.indexOf('id="learning-sequence"'),
        "Project Management Ministry statements immediately precede the learning sequence");
    for (const statement of [
        "Digital media development uses tools, assets, file formats, organised workflows, versions, exports, and evidence to support quality and continuity.",
        "Create, manage, and refine digital assets and files using appropriate tools, formats, naming, versions, exports, backups, and evidence.",
        "Apply appropriate processes when creating, sourcing, modifying, using, or sharing digital content, code, and data throughout the development of digital outcomes.",
        "A manageable digital project has a brief, purpose, user or audience, context, platform, requirements, scope, constraints, timeline, and responsible practice considerations.",
        "Intellectual property rights influence how technological outcomes are created, shared, used, and protected.",
        "Design, develop, test, and refine a manageable digital outcome using a brief, requirements, scope, design representations, technical trialling, user or audience feedback, organised workflow, and evidence.",
        "Use testing, malfunction and failure analysis, stakeholder critique, and performance data to justify refinements and evaluate fitness for purpose, demonstrating increasing independence."
    ]) assert.ok(projectMinistry.includes(statement), "The Ministry statement is quoted exactly");
    assert.match(projectMinistry, /During Year 9[\s\S]*?How this unit contributes[\s\S]*?During Year 10[\s\S]*?How this unit contributes/);
    assert.match(projectManagementPage, /href="https:\/\/docs\.google\.com\/presentation\/d\/1kT7DzIvXooAsa_sDOUhdNmgkADbLbg_tH3YuAfeohec\/edit#slide=id\.h6acff61b1defeef_0_74"/);
    const projectSequence = projectManagementPage.match(/<ol class="unit-sequence unit-sequence-core project-management-sequence">([\s\S]*?)<\/ol>/)[1];
    const projectLessons = [...projectSequence.matchAll(/<li class="unit-step">([\s\S]*?)<\/li>/g)].map((match) => match[1]);
    assert.equal(projectLessons.length, 10, "Project Management lists all ten lessons");
    assert.deepEqual(projectLessons.map((lesson) => {
        const title = lesson.match(/<h3>([\s\S]*?)<\/h3>/)?.[1].replace(/<span class="unit-status planned">Planned<\/span>/, "").trim();
        return [title, lesson.includes('<span class="unit-status planned">Planned</span>')];
    }), [
        ["Trello", false], ["GitHub", true], ["Backing Up with OneDrive and Google Drive", false],
        ["Managing Assets", true], ["Exporting", true], ["Copyright and Using Templates", true],
        ["Reuse and Sustainability", true], ["Development Steps When Working with a Client", true],
        ["Time Management", true], ["Prioritisation and Future-Proofing", true]
    ], "Lessons with teacher pages are linked while lessons without pages remain planned");
    assert.match(projectLessons[0], /href="\/learning-pathways\/lesson-project-management-trello\.html">Lesson<\/a>/,
        "The Trello sequence card links to its teacher page");
    assert.match(projectLessons[2], /href="\/learning-pathways\/lesson-project-management-backups\.html">Lesson<\/a>/,
        "The backup lesson sequence card links to its teacher page");
    assert.ok(fs.existsSync(path.join(root, "learning-pathways/lesson-project-management-trello.html")));
    const trelloLessonPage = fs.readFileSync(path.join(root, "learning-pathways/lesson-project-management-trello.html"), "utf8");
    const trelloLessonIds = [...trelloLessonPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(trelloLessonIds).size, trelloLessonIds.length, "Trello lesson page IDs are unique");
    for (const anchor of trelloLessonPage.matchAll(/href="#([^"]+)"/g)) {
        assert.ok(trelloLessonIds.includes(anchor[1]), "Trello lesson On This Page links resolve");
    }
    assert.match(trelloLessonPage, /<h1>Trello<\/h1>/);
    assert.match(trelloLessonPage, /Lesson 1 &middot; Project Management &middot; MiddleDTECH/);
    assert.match(trelloLessonPage, /Use a Trello board to organise project tasks and show what is planned, in progress or finished\./);
    assert.match(trelloLessonPage, /href="\/learning-pathways\/project-management\.html#learning-sequence">Back to Lessons<\/a>/);
    assert.match(trelloLessonPage, /href="\/learning-pathways\/project-management\.html">Project Management Unit Plan<\/a>/);
    assert.match(trelloLessonPage, /data-print-page>Print \/ Save as PDF/);
    for (const resourceUrl of [
        "https://docs.google.com/presentation/d/1kT7DzIvXooAsa_sDOUhdNmgkADbLbg_tH3YuAfeohec/edit#slide=id.h6acff61b1defeef_0_74",
        "https://docs.google.com/presentation/d/1kT7DzIvXooAsa_sDOUhdNmgkADbLbg_tH3YuAfeohec/edit#slide=id.h6acff61b1defeef_0_80",
        "https://trello.com/"
    ]) assert.ok(trelloLessonPage.includes(`href="${resourceUrl}"`), "Trello lesson resource link is present");
    for (const link of trelloLessonPage.matchAll(/href="(\/learning-pathways\/[^"#?]+\.html)/g)) {
        assert.ok(fs.existsSync(path.join(root, ...link[1].slice(1).split("/"))), "Trello lesson navigation links resolve");
    }
    assert.match(trelloLessonPage, /src="print-page\.js"/, "The existing print action is wired");
    for (const part of ["Exercise-book notes", "Test the Trello Licence Kit",
        "TODO, DOING or DONE?", "Teacher checkpoint"]) {
        assert.ok(trelloLessonPage.includes(part), `Trello lesson includes ${part}`);
    }
    assert.match(trelloLessonPage, /href="\/practical-skills\/trello-licence-kit\.html">Open Trello Licence Kit<\/a>/);
    assert.match(trelloLessonPage, /href="\/learning-pathways\/activity-trello-status\.html">Open TODO, DOING or DONE\?<\/a>/);
    assert.match(trelloLessonPage, /New users test Google sign-up; returning users test Google sign-in/);
    assert.match(trelloLessonPage, /Could you follow this guide next year without the teacher talking you through it\?/);
    assert.match(trelloLessonPage, /Test the Trello Licence Kit<\/strong>/);

    const backupsLessonPath = path.join(root, "learning-pathways/lesson-project-management-backups.html");
    assert.ok(fs.existsSync(backupsLessonPath), "The Lesson 3 teacher page exists");
    const backupsLessonPage = fs.readFileSync(backupsLessonPath, "utf8");
    const backupsLessonIds = [...backupsLessonPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(backupsLessonIds).size, backupsLessonIds.length, "Lesson 3 page IDs are unique");
    for (const anchor of backupsLessonPage.matchAll(/href="#([^"]+)"/g)) {
        assert.ok(backupsLessonIds.includes(anchor[1]), "Lesson 3 On This Page links resolve");
    }
    assert.match(backupsLessonPage, /<h1>Backing Up with OneDrive and Google Drive<\/h1>/);
    assert.match(backupsLessonPage, /Lesson 3 &middot; Project Management &middot; MiddleDTECH/);
    assert.match(backupsLessonPage, /href="\/learning-pathways\/project-management\.html#learning-sequence">Back to Lessons<\/a>/);
    assert.match(backupsLessonPage, /data-print-page>Print \/ Save as PDF/);
    assert.match(backupsLessonPage, /href="https:\/\/docs\.google\.com\/document\/d\/1VLH8P50NfXvnHghoaLc1JKMEaA2bIovJosbk4nDiwqw\/edit"/);
    assert.match(backupsLessonPage, /<h2 id="part-one">Part 1/);
    assert.match(backupsLessonPage, /<h2 id="part-two">Part 2/);
    assert.match(backupsLessonPage, /href="\/learning-pathways\/activity-recover-google-docs-version\.html">Open Version History Activity<\/a>/);
    assert.match(backupsLessonPage, /Students use the Animation Unit Plan&rsquo;s revision history to find a specific teaching sequence/);
    assert.match(backupsLessonPage, /requires edit access to open Version History/);
    for (const id of ["part-one", "part-two", "part-three"]) {
        assert.ok(backupsLessonPage.includes(`href="#${id}"`), `Lesson 3 navigation links ${id}`);
    }
    assert.ok(backupsLessonPage.indexOf('id="part-one"') < backupsLessonPage.indexOf('id="part-two"')
        && backupsLessonPage.indexOf('id="part-two"') < backupsLessonPage.indexOf('id="part-three"'),
        "The lesson sequence follows the navigation order");
    const kitTest = backupsLessonPage.split('<h2 id="part-two">')[1].split('<h2 id="part-three">')[0];
    assert.match(kitTest, /Part 2 &mdash; Test the Files &amp; Folders Kit/);
    assert.match(kitTest, /Rattlesnakes[\s\S]*?The Dream Survey Makeover[\s\S]*?first four activities[\s\S]*?priority/);
    assert.match(kitTest, /href="\/learning-pathways\/activity-test-files-folders-kit\.html">Open Kit Testing Activity<\/a>/);
    assert.doesNotMatch(kitTest, /Student brief:|Choose a test|Try the step independently|Record your result in Trello/);
    assert.match(kitTest, /Class checkpoint:[\s\S]*?Which activities did we cover\?[\s\S]*?Dream Survey[\s\S]*?Rattlesnakes/);
    const kitActivity = fs.readFileSync(path.join(root, "learning-pathways/activity-test-files-folders-kit.html"), "utf8");
    assert.match(kitActivity, /<h1>Test the Files &amp; Folders Kit<\/h1>/);
    assert.match(kitActivity, /href="\/learning-pathways\/\?type=activity#card-activity-test-files-folders-kit"/);
    assert.match(kitActivity, /href="\/learning-pathways\/lesson-project-management-backups\.html"/);
    assert.match(kitActivity, /skim all five activities[\s\S]*?specific step to test[\s\S]*?classmates are covering/);
    assert.match(kitActivity, /href="\/practical-skills\/kit-worksheet\.html\?kit=kit-files-folders-kit-word-processing"/);
    assert.match(kitActivity, /Start with <strong>The Dream Survey Makeover<\/strong> or another later activity/);
    assert.match(kitActivity, /href="\/practical-skills\/kit-worksheet\.html\?kit=kit-files-folders-kit-word-processing&amp;activity=4"/);
    assert.match(kitActivity, /what you expect to happen[\s\S]*?record where you got stuck before asking for help/);
    assert.match(kitActivity, /activity and step[\s\S]*?expected result[\s\S]*?actual result[\s\S]*?Pass[\s\S]*?Issue[\s\S]*?Blocked[\s\S]*?labelled[\s\S]*?Share[\s\S]*?what would help the next learner/);
    assert.match(backupsLessonPage, /href="#part-three">Part 3 &mdash; Setup backup/);
    assert.match(backupsLessonPage, /<h2 id="part-three">Part 3 &mdash; Setup backup/);
    assert.match(backupsLessonPage, /href="\/learning-pathways\/activity-backup-and-recovery\.html">Open Setup backup activity<\/a>/);
    const backupActivityPage = fs.readFileSync(path.join(root, "learning-pathways/activity-backup-and-recovery.html"), "utf8");
    assert.match(backupActivityPage, /href="\/learning-pathways\/\?type=activity#card-activity-backup-and-recovery"/);
    assert.match(backupActivityPage, /href="\/learning-pathways\/lesson-project-management-backups\.html"/);
    assert.match(backupActivityPage, /<h1>Setup backup<\/h1>/);
    assert.match(backupActivityPage, /blue OneDrive cloud[\s\S]*?school account[\s\S]*?sync is up to date/);
    assert.match(backupActivityPage, /Dream Survey[\s\S]*?filename and the folder[\s\S]*?Upload OneDrive screenshot/);
    for (const [kit, index] of [["kit-minecraft", 5], ["kit-unity-setup-kit", 3]]) {
        assert.ok(backupActivityPage.includes(`kit=${kit}&amp;activity=${index}`));
    }
    assert.match(backupActivityPage, /confirm your backup file or folder is visible/);
    assert.match(backupActivityPage, /Lesson 3 Trello card[\s\S]*?kit route[\s\S]*?labelled[\s\S]*?Share[\s\S]*?teacher can open/);
    assert.doesNotMatch(backupActivityPage.replace(/<[^>]+>/g, ""), /recover(?:ed|y|ing)?|download it, and import/i);
    assert.match(backupActivityPage, /id="cloud-screenshot-form"[\s\S]*?id="cloud-screenshot-preview"/);
    const teacherKey = backupsLessonPage.match(/<details class="project-management-teacher-note">([\s\S]*?)<\/details>/)?.[1];
    assert.ok(teacherKey, "The Lesson 3 answer is inside a collapsed teacher-key disclosure");
    assert.match(teacherKey, /8 May 2024, 4:25 pm NZ time/);
    assert.match(teacherKey, /Make a copy/);
    assert.equal((backupsLessonPage.match(/8 May 2024, 4:25 pm NZ time/g) || []).length, 1,
        "The revision timestamp appears only in the collapsed teacher key");
    const versionActivity = fs.readFileSync(path.join(root, "learning-pathways/activity-recover-google-docs-version.html"), "utf8");
    assert.match(versionActivity, /activity-hero[\s\S]*?Your Mission/);
    assert.match(versionActivity, /href="\/learning-pathways\/\?type=activity#card-activity-recover-google-docs-version"/);
    assert.match(versionActivity, /href="\/learning-pathways\/lesson-project-management-backups\.html"/);
    assert.match(versionActivity, /href="https:\/\/docs\.google\.com\/document\/d\/1VLH8P50NfXvnHghoaLc1JKMEaA2bIovJosbk4nDiwqw\/edit"/);
    assert.deepEqual([...versionActivity.matchAll(/<h3>([^<]+)<\/h3>/g)].map((match) => match[1]),
        ["Find the revision", "Decide how to recover it", "Recover and check", "Submit your evidence in Trello"]);
    assert.match(versionActivity, /File &rarr; Version history &rarr; See version history/);
    for (const clue of ["Lesson 10 is Stick Figure Animation", "Lesson 11 is Pivot Animator", "Lesson 12 is Flipbooks"]) {
        assert.ok(versionActivity.includes(clue), `The activity includes ${clue}`);
    }
    assert.match(versionActivity, /Restore this version[\s\S]*?Make a copy[\s\S]*?before you act/);
    assert.match(versionActivity, /Lesson 3 Trello card[\s\S]*?Original Animation Unit Plan[\s\S]*?Recovered Animation Unit Plan[\s\S]*?teacher can open/);
    assert.doesNotMatch(versionActivity, /8 May 2024|4:25 pm/);
    assert.ok(activities.some((card) => card.id === "activity-recover-google-docs-version"
        && card.href === "/learning-pathways/activity-recover-google-docs-version.html"));
    assert.match(trelloLessonPage, /complete the practice board and move-the-card challenge, then use the activity checklist to record their Licence Kit test/);
    assert.match(trelloLessonPage, /Once the test is finished and its result is recorded, move the card to <strong>DONE<\/strong>, even if it uncovered a problem/);
    assert.match(trelloLessonPage, /first piece of evidence for the final <strong>Trello Report<\/strong>/);
    for (const pathway of ["Kit Testers", "Own Project"]) assert.match(projectManagementPage, new RegExp(`<h3>${pathway}</h3>`));
    assert.match(projectManagementPage, /Trello Report using the SeniorDTECH format/);
    assert.match(projectManagementPage, /href="\/task-list\.html#task-list-trello-report-title"/);
    assert.match(fs.readFileSync(path.join(root, "task-list.html"), "utf8"), /id="task-list-trello-report-title"/,
        "The existing SeniorDTECH Trello Report resource link resolves");
    assert.match(projectManagementPage, /project-management-unit-plan-hero/);
    assert.deepEqual(lessons.map((card) => [card.sequence, card.title, card.status]), [
        [1, "Binary Piano", "active"], [2, "Encoding Binary", "active"], [3, "Decoding Binary", "active"],
        [4, "Representing Images", "active"], [5, "Text Compression", "active"], [6, "Parity Game", "active"],
        [7, "ASCII", "planning"], [8, "Unicode and te reo M\u0101ori", "planning"], [9, "Design a coded message", "active"],
        [10, "Consolidation", "active"]], "The ten Binary & Data activities are Lesson cards in sequence order");
    assert.ok(lessons.every((card) => card.unit === "binary-and-data" && card.yearLevel === "Junior DTECH" && card.area === "Digital systems"));
    const lessonLinks = [...unitPlan.matchAll(/class="unit-step-lesson-link" href="([^"]+)">([^<]+)</g)];
    assert.deepEqual(lessonLinks.map((match) => match[2]), lessons.map(() => "Lesson"), "Each sequence step has one Lesson pill");
    assert.deepEqual(lessonLinks.map((match) => match[1]), lessons.map((card) => card.href || `/learning-pathways/?type=lesson#card-${card.id}`),
        "Lesson pills open the Lesson page, or the Lesson card until a page exists");
    const coreLinks = [...ministry.matchAll(/class="unit-core-link" href="([^"]+)">[1-4]\. /g)].map((match) => match[1]);
    assert.deepEqual(coreLinks, lessonLinks.slice(0, 4).map((match) => match[1]), "Curriculum links open the four core lessons");
    const coreSequence = unitPlan.match(/<ol class="unit-sequence unit-sequence-core">([\s\S]*?)<\/ol>/)[1];
    const optionalSequence = unitPlan.match(/<h3>Optional extensions<\/h3>\s*<ol class="unit-sequence unit-sequence-optional" start="5">([\s\S]*?)<\/ol>/)[1];
    for (const [sequence, priority, expectedStatuses] of [
        [coreSequence, "core", [false, false, false, false]],
        [optionalSequence, "optional", [false, false, true, true, false, false]]
    ]) {
        const cards = [...sequence.matchAll(/<li class="unit-step">([\s\S]*?)<\/li>/g)].map((match) => match[1]);
        assert.equal(cards.length, expectedStatuses.length);
        cards.forEach((card, index) => {
            assert.match(card, new RegExp(`<span class="unit-priority ${priority}">`, "i"));
            assert.equal(card.includes('<span class="unit-status planned">Planned</span>'), expectedStatuses[index]);
        });
    }
    assert.doesNotMatch(unitPlan, /Lesson card<|Lesson plan</, "Unit Plan uses 'Lesson' terminology");
    assert.deepEqual(lessons.filter((card) => card.href).map((card) => [card.id, card.href]),
        [["lesson-binary-piano", "/learning-pathways/lesson-binary-piano.html"], ["lesson-encoding-binary", "/learning-pathways/lesson-encoding-binary.html"],
            ["lesson-decoding-binary", "/learning-pathways/lesson-decoding-binary.html"],
            ["lesson-representing-images", "/learning-pathways/lesson-representing-images.html"]],
        "Lessons 1 to 4 have Lesson pages");
    assert.match(unitPlan, /href="\/learning-pathways\/lesson-binary-piano\.html">Lesson</, "Unit Plan step 1 opens the Lesson page");
    assert.match(unitPlan, /href="\/learning-pathways\/lesson-encoding-binary\.html">Lesson</, "Unit Plan step 2 opens the Lesson page");
    for (const [lessonFile, lessonNumber] of [["lesson-binary-piano", 1], ["lesson-encoding-binary", 2]]) {
    const lessonPage = fs.readFileSync(path.join(root, `learning-pathways/${lessonFile}.html`), "utf8");
    assert.match(lessonPage, new RegExp(`<p class="eyebrow">LESSON ${lessonNumber} \\| BINARY`), `${lessonFile} shows its lesson number`);
    assert.match(lessonPage, new RegExp(`href="/learning-pathways/\\?type=lesson#card-${lessonFile}">Back to Lessons`), `${lessonFile} links back to its card`);
    assert.match(lessonPage, /class="lesson-resource-pill" href="https:\/\/drive\.google\.com\/[^"]+" target="_blank" rel="noopener noreferrer"/, `${lessonFile} links its existing resource`);
    const lessonIds = [...lessonPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(lessonIds).size, lessonIds.length, "Lesson page IDs are unique");
    const lessonJump = [...lessonPage.match(/<nav class="panel-section curriculum-jump-links"[\s\S]*?<\/nav>/)[0].matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(lessonJump, [...lessonPage.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])
        .filter((id) => !["overview", "on-this-page"].includes(id)), "Lesson page section pills follow page order");
    for (const heading of ["Lesson Aim", "Learning Objectives", "Teacher Preparation &amp; Resources", "60-Minute Lesson Sequence"]) assert.ok(lessonPage.includes(`>${heading}</h2>`), `Lesson page includes ${heading}`);
    for (const removed of ["Practical Skill Check", "Teacher Guidance"]) {
        assert.ok(!lessonPage.includes(`>${removed}</h2>`), `Lesson page no longer includes ${removed}`);
    }
    assert.match(lessonPage, /<button type="button" class="button button-primary lesson-print-button" data-print-page>Print \/ Save as PDF<\/button>/);
    assert.match(lessonPage, /<script src="print-page\.js"><\/script>/);
    let printed = 0;
    const printButton = { addEventListener: (type, handler) => { assert.equal(type, "click"); printButton.click = handler; } };
    vm.runInNewContext(fs.readFileSync(path.join(root, "learning-pathways/print-page.js"), "utf8"),
        { document: { querySelectorAll: () => [printButton] }, window: { print: () => { printed += 1; } } });
    printButton.click();
    assert.equal(printed, 1, "Print button opens the browser print dialog");
    assert.match(lessonPage, /class="hero practical-skills-hero lesson-plan-hero"/);
    assert.match(lessonPage, /href="\/learning-pathways\/binary-and-data\.html#learning-sequence"/);
    }
    const lessonPage = fs.readFileSync(path.join(root, "learning-pathways/lesson-binary-piano.html"), "utf8");
    assert.match(fs.readFileSync(path.join(root, "learning-pathways/styles.css"), "utf8"), /@media print \{[\s\S]*\.hero-stats,[\s\S]*\.curriculum-jump-links,/,
        "Print layout hides page actions and section links");
    assert.deepEqual([...lessonPage.matchAll(/<span class="lesson-time">([^<]+)</g)].map((match) => match[1]),
        ["0&ndash;10 min", "10&ndash;30 min", "30&ndash;40 min", "40&ndash;50 min", "50&ndash;60 min"], "Lesson timeline covers 60 minutes");
    assert.deepEqual([...lessonPage.matchAll(/<h3>([^<]+)<\/h3>/g)].map((match) => match[1]),
        ["Starter &mdash; What is binary?", "Practical &mdash; Construct the Binary Piano",
            "Demonstration &mdash; Place values", "Guided practice &mdash; Make numbers", "Plenary &mdash; Explain and store"],
        "Students construct their Binary Piano before the place-value demonstration");
    const encodingPage = fs.readFileSync(path.join(root, "learning-pathways/lesson-encoding-binary.html"), "utf8");
    assert.deepEqual([...encodingPage.matchAll(/<span class="lesson-time">([^<]+)</g)].map((match) => match[1]),
        ["0&ndash;10 min", "10&ndash;20 min", "20&ndash;35 min", "35&ndash;50 min", "50&ndash;60 min"], "Lesson 2 timeline covers 60 minutes");
    assert.ok(encodingPage.includes(">Linked Student Activity</h2>"), "Lesson 2 lists its linked student activity");
    assert.match(encodingPage, /not ASCII/, "Lesson 2 separates the classroom code from ASCII");
    assert.match(encodingPage, /href="https:\/\/drive\.google\.com\/file\/d\/17NuMtajjN37nE-WtxJ6CkKpSyOM0XCP_\/view\?usp=drive_link"/, "Lesson 2 links the Encoding Binary resource");
    const decodingPage = fs.readFileSync(path.join(root, "learning-pathways/lesson-decoding-binary.html"), "utf8");
    assert.match(unitPlan, /href="\/learning-pathways\/lesson-decoding-binary\.html">Lesson</);
    assert.deepEqual([...decodingPage.matchAll(/<span class="lesson-time">([^<]+)</g)].map((match) => match[1]),
        ["0&ndash;5 min", "5&ndash;15 min", "15&ndash;25 min", "25&ndash;50 min", "50&ndash;60 min"]);
    for (const text of ["128, 64, 32, 16, 8, 4, 2, 1", "01011110", "64 + 16 + 8 + 4 + 2 = 94",
        "00101001", "32 + 8 + 1 = 41", "White is 1 and black is 0",
        "All 12 worksheet values are above 26", "Year 7 teaching prompt:", "Year 8 teaching prompt:"]) {
        assert.ok(decodingPage.includes(text), `Lesson 3 includes ${text}`);
    }
    assert.match(decodingPage, /href="\/learning-pathways\/\?type=lesson#card-lesson-decoding-binary">Back to Lessons/);
    assert.match(decodingPage, /data-print-page>Print \/ Save as PDF/);
    assert.match(decodingPage, /15&ndash;25 min<\/span><div><h3>Decode the worksheet<\/h3>[\s\S]*?whole Bytes Worksheet<\/strong>[\s\S]*?decimal total for each row[\s\S]*?help individual students at the board[\s\S]*?continue with the next row\./);
    const imagesPage = fs.readFileSync(path.join(root, "learning-pathways/lesson-representing-images.html"), "utf8");
    assert.match(imagesPage, /Explain how pixel data represents an image and use a code to recreate a black-and-white picture/);
    assert.match(imagesPage, /0 = white[\s\S]*1 = black[\s\S]*1, 3, 1[\s\S]*one white square, three black squares, then one white square/);
    assert.match(imagesPage, /first row of Puzzle 1[\s\S]*alternating white and black[\s\S]*zero white squares[\s\S]*left over at the end of a row stay white/);
    assert.match(imagesPage, /three pictures in order[\s\S]*next group of squares should start[\s\S]*answer key/);
    assert.match(imagesPage, /Part 3[\s\S]*Decode a binary image[\s\S]*href="\/learning-pathways\/activity-representing-images\.html">Activity card: Representing Images/);
    assert.match(imagesPage, /data-print-page>Print \/ Save as PDF/);
    for (const id of ["1SVxkSnzAJifpk7yeSGVKx2uaJIqQmQuQ", "1F9qVrAoyGE97jJ0nMJNh9cc7W4f7HUoZ",
        "1WZX_fBvMSPvpDpvOT0WnhzR9eWwOFtAH", "1VfmxIXcS0zDuIWmbeuOmo5TIUWSoGDZY"]) {
        assert.ok(imagesPage.includes(`https://drive.google.com/file/d/${id}/view?usp=drivesdk`), "Lesson 4 links the supplied resource");
    }
    for (const [id, label] of [
        ["1aK-68ZEd-Z_19HUUOYF3Q-qaB8RVs0kK", "Binary Piano template"],
        ["17NuMtajjN37nE-WtxJ6CkKpSyOM0XCP_", "Binary Code Messages (BinaryMsg.pdf)"],
        ["1YM_0Q8PlRWwZ6alrn-xn4B4_LMMXWP9V", "Bytes Worksheet (ws_c3_bytes.pdf)"]
    ]) {
        assert.ok(decodingPage.includes(`href="https://drive.google.com/file/d/${id}/view" target="_blank" rel="noopener noreferrer">${label}</a>`),
            `Lesson 3 links ${label}`);
    }
    assert.throws(() => normalizeCards([{ ...sample, cardType: "task" }]), /invalid card type/);
    assert.deepEqual(normalizeCards([{ ...sample, cardType: "lesson", unit: "u", sequence: 3, strand: "x" }])[0],
        { ...normalizeCards([sample])[0], cardType: "lesson", unit: "u", sequence: 3 }, "Lessons keep a parent unit and sequence");
    assert.equal(normalizeCards([{ ...sample, unit: "u", sequence: 3 }])[0].unit, undefined, "Only lessons keep a parent unit");
    assert.equal(normalizeCards([{ ...sample, cardType: "lesson", sequence: "x" }])[0].sequence, undefined, "Invalid sequences are dropped");
    assert.deepEqual(normalizeCards([{ ...sample, cardType: "activity", lesson: "lesson-binary-piano", sequence: 2, unit: "x" }])[0],
        { ...normalizeCards([sample])[0], cardType: "activity", lesson: "lesson-binary-piano", sequence: 2 }, "Lesson Activities keep a parent lesson and sequence");
    assert.deepEqual(activities.map((card) => [card.id, card.lesson, card.sequence, card.href]), [["activity-build-your-binary-piano",
        "lesson-binary-piano", 2, "/learning-pathways/activity-build-your-binary-piano.html"], ["activity-encoding-binary",
        "lesson-encoding-binary", 1, "/learning-pathways/activity-encoding-binary.html"], ["activity-decoding-binary",
        "lesson-decoding-binary", 1, "/learning-pathways/activity-decoding-binary.html"], ["activity-representing-images",
        "lesson-representing-images", 1, "/learning-pathways/activity-representing-images.html"], ["activity-number-system",
        "lesson-binary-piano", 1, "/learning-pathways/activity-number-system.html"], ["activity-trello-status",
        "lesson-project-management-trello", 1, "/learning-pathways/activity-trello-status.html"], ["activity-recover-google-docs-version",
        "lesson-project-management-backups", 1, "/learning-pathways/activity-recover-google-docs-version.html"], ["activity-test-files-folders-kit",
        "lesson-project-management-backups", 2, "/learning-pathways/activity-test-files-folders-kit.html"], ["activity-backup-and-recovery",
        "lesson-project-management-backups", 3, "/learning-pathways/activity-backup-and-recovery.html"]], "Lesson Activity cards");
    const theoryPage = fs.readFileSync(path.join(root, "learning-pathways/activity-number-system.html"), "utf8");
    assert.match(theoryPage, /Copy the slide &ldquo;Number System&rdquo; into your exercise books\./);
    const slideUrl = "https://docs.google.com/presentation/d/1YbZAtEsO5TbZqk-vYyTw_zDAOSt7wcaAHf3zyJxBK7k/edit?usp=sharing#slide=id.g3129e50f88d_0_25";
    const preview = theoryPage.match(/<a class="activity-slide-preview"([^>]+)>\s*(<img[^>]+>)/);
    assert.ok(preview, "Theory activity includes a linked slide picture");
    assert.ok(preview[1].includes(`href="${slideUrl}"`), "The picture opens slide 2, not the first slide");
    assert.match(preview[1], /target="_blank" rel="noopener noreferrer"/);
    assert.match(preview[2], /src="\.\.\/images\/number-system-slide\.png"/);
    assert.match(preview[2], /alt="Number System slide showing decimal/);
    assert.equal(theoryPage.split(`href="${slideUrl}"`).length - 1, 2, "Picture and text link open the same slide");
    const slideImage = fs.readFileSync(path.join(root, "images/number-system-slide.png"));
    assert.equal(slideImage.subarray(1, 4).toString(), "PNG", "Slide preview is an actual PNG file");
    assert.deepEqual([slideImage.readUInt32BE(16), slideImage.readUInt32BE(20)], [960, 540]);
    const starter = lessonPage.match(/<li class="lesson-phase">[\s\S]*?<\/li>/)[0];
    assert.match(starter, /href="\/learning-pathways\/activity-number-system\.html"/, "Starter opens the theory activity");
    assert.doesNotMatch(theoryPage, /data-action="complete"|Mark Complete/, "Theory notes remain an exercise-book activity");
    const activityPage = fs.readFileSync(path.join(root, "learning-pathways/activity-build-your-binary-piano.html"), "utf8");
    const activityIds = [...activityPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(activityIds).size, activityIds.length, "Activity page IDs are unique");
    for (const heading of ["Your Mission", "You Will Need", "Instructions", "Try It Out", "Finished?"]) {
        assert.ok(activityPage.includes(`>${heading}</h2>`), `Activity page includes ${heading}`);
    }
    assert.equal((activityPage.match(/<li[ >]/g) || []).length, 4 + 7 + 5, "Activity page lists 4 materials, 7 steps and 5 place values");
    assert.match(activityPage, /<li class="activity-need-link"><a href="https:\/\/drive\.google\.com\/file\/d\/1aK-68ZEd-Z_19HUUOYF3Q-qaB8RVs0kK\/view\?usp=drive_link" target="_blank" rel="noopener noreferrer">Binary Piano template provided by your teacher<\/a><\/li>/,
        "Construction activity links the Binary Piano template");
    assert.deepEqual([...activityPage.matchAll(/<span class="activity-step-title">([^<]+)<\/span>/g)].map((match) => match[1]),
        ["Collect", "Find", "Cut", "Fold", "Check", "Glue", "Name it"], "Instructions are student-friendly step cards");
    assert.doesNotMatch(activityPage, /activity-step-check|Tick when done|Tick each step/, "Steps have no tick-off completion requirement");
    assert.match(activityPage, /class="activity-step activity-step-warning">[\s\S]*?Do not glue the moving tabs down!/, "The glue step is highlighted as a warning");
    assert.match(activityPage, /Do not glue the moving tabs down!/);
    assert.ok(activityPage.indexOf('class="activity-key-warning"') < activityPage.indexOf('class="activity-steps"'),
        "The glue warning banner appears before the steps");
    assert.match(activityPage, /class="activity-key-warning-title">Do NOT glue the moving tabs down!</);
    assert.doesNotMatch(activityPage, /Completion check/, "Exercise-book activity has no DTECH-HUB completion requirement");
    assert.match(activityPage, /<svg class="activity-handin-art"[^>]*role="img"/, "Finished? shows a hand-in illustration");
    assert.match(activityPage, /Well done! Your Binary Piano is ready to use!/);
    assert.match(activityPage, /Don&rsquo;t forget to <strong>hand in your exercise book<\/strong>\./);
    assert.match(activityPage, /class="hero practical-skills-hero activity-hero"/);
    assert.match(activityPage, /href="\/learning-pathways\/\?type=activity#card-activity-build-your-binary-piano"/);
    assert.match(activityPage, /href="\/learning-pathways\/lesson-binary-piano\.html"/);
    assert.match(lessonPage, /<strong>Existing resource:<\/strong> <a class="lesson-resource-pill" href="https:\/\/drive\.google\.com\/file\/d\/1aK-68ZEd-Z_19HUUOYF3Q-qaB8RVs0kK\/view\?usp=drive_link" target="_blank" rel="noopener noreferrer">Binary Piano template \(Google Drive\)<\/a>/,
        'Lesson 1 should link the existing Binary Piano template as a pill');
    assert.match(lessonPage, /<\/div><a class="lesson-activity-pill" href="\/learning-pathways\/activity-build-your-binary-piano\.html">Activity card: Build Your Binary Piano<\/a><\/li>/,
        "The Practical phase shows a right-hand pill linking to its Activity card");
    assert.equal(normalizeCards([sample])[0].cardType, "strand", "Existing cards default to Curriculum Elements");
    assert.deepEqual(normalizeCards([{ ...sample, id: "middle-job-space-project", cardType: "job", yearLevel: "MiddleDTECH", area: "Jobs" }])[0],
        { ...normalizeCards([sample])[0], id: "middle-job-space-project", cardType: "job", yearLevel: "MiddleDTECH", area: "Jobs", client: { enabled: false, name: "", email: "", onsite: true } },
        "Jobs cards retain their dedicated type, course and category through normalization");
    assert.deepEqual(normalizeCards([{ ...sample, cardType: "job", client: { enabled: true, name: "Kim Client", email: "KIM@EXAMPLE.ORG", onsite: false } }])[0].client,
        { enabled: true, name: "Kim Client", email: "kim@example.org", onsite: false },
        "Jobs cards retain public client details and normalize email case");
    assert.throws(() => normalizeCards([{ ...sample, cardType: "job", client: { enabled: true, name: "Kim Client", email: "not-an-email" } }]), /valid email/);
    assert.equal(normalizeCards([{ ...sample, strand: "x" }])[0].strand, undefined, "Only units keep a parent strand");
    assert.equal(seed.find((card) => card.id === "digital-systems").href, "/learning-pathways/digital-systems.html");
    const curriculumLinks = {
        "programming-and-algorithms": "/learning-pathways/programming-and-algorithms.html",
        "data": "/learning-pathways/data-and-information.html",
        "digital-citizenship": "/learning-pathways/digital-citizenship.html",
        "systems-and-control": "/learning-pathways/systems-and-control.html"
    };
    for (const card of strands.filter((card) => !["digital-systems", "programming-and-algorithms"].includes(card.id))) {
        assert.equal(card.href, curriculumLinks[card.id]);
        const page = fs.readFileSync(path.join(root, ...card.href.slice(1).split("/")), "utf8");
        for (const heading of ["Overview", "Curriculum mapping", "Year 7 Knowledge and Practices",
            "Year 8 Knowledge and Practices", "Design, Make, and Innovate", "Progression Matrix", "Learning Contexts", "Teacher Notes"]) {
            assert.ok(page.includes(heading), `${card.id} includes ${heading}`);
        }
        assert.match(page, /scope="col">Year 7 Knowledge and Practices<\/th><th scope="col">Year 8 Knowledge and Practices/);
        assert.match(page, /Proposed curriculum/);
        assert.match(page, /paraphrased/);
        assert.match(page, /p\. 13/);
        assert.match(page, card.id === "systems-and-control" ? /p\. 16/ : /p\. 17/);
        assert.match(page, /<details class="curriculum-note">\s*<summary class="curriculum-note-toggle">Note<\/summary>\s*<aside class="curriculum-source-note"/,
            `${card.id} hides Source and status behind a Note button`);
        assert.doesNotMatch(page, /<details class="curriculum-note" open/, "The note starts collapsed");
        assert.match(page, /p\. 25/);
        if (card.id !== "digital-systems") assert.match(page, /Future activities - proposed, not yet added/);
        assert.match(page, /Possible evidence - teacher judgement required/);
        assert.match(page, /class="home-grid single-column curriculum-strand-page"/);
        assert.match(page, /href="styles\.css"/);
        assert.equal((page.match(/class="curriculum-table"/g) || []).length, 3, "Each page uses all three template tables");
        assert.equal((page.match(/class="curriculum-table-wrap" tabindex="0"/g) || []).length, 3);
        const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
        assert.equal(new Set(ids).size, ids.length, "Page IDs are unique");
        for (const anchor of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor[1]), "Section links resolve");
        for (const link of page.matchAll(/href="(\/learning-pathways\/[^"#?]+\.html)"/g)) {
            assert.ok(fs.existsSync(path.join(root, ...link[1].slice(1).split("/"))), "Related curriculum page links resolve");
        }
    }
    const programmingPage = fs.readFileSync(path.join(root, "learning-pathways/programming-and-algorithms.html"), "utf8");
    assert.ok(programmingPage.indexOf("What's common?") < programmingPage.indexOf("What's different?"));
    for (const year of [7, 8, 9, 10]) {
        const panel = programmingPage.match(new RegExp(`<article id="year-${year}"[\\s\\S]*?</article>`))?.[0];
        assert.ok(panel, `Year ${year} has a distinct panel`);
        assert.ok(panel.includes(`Year ${year} Knowledge and Practices`));
        assert.match(panel, /<h4>Knowledge<\/h4>[\s\S]*<h4>Practices<\/h4>/);
        assert.match(panel, year < 9 ? /p\. 17/ : /p\. 24: Programming/);
    }
    const year7Panel = programmingPage.match(/<article id="year-7"[\s\S]*?<\/article>/)[0];
    const year8Panel = programmingPage.match(/<article id="year-8"[\s\S]*?<\/article>/)[0];
    const year9Panel = programmingPage.match(/<article id="year-9"[\s\S]*?<\/article>/)[0];
    const year10Panel = programmingPage.match(/<article id="year-10"[\s\S]*?<\/article>/)[0];
    assert.match(year7Panel, /Recognising repeated elements/);
    assert.match(year8Panel, /Unit testing[\s\S]*functional testing/);
    assert.match(year9Panel, /flowcharts, pseudocode and trace tables/);
    assert.match(year10Panel, /functions[\s\S]*modularity[\s\S]*boundary and invalid/);
    assert.match(year10Panel, /separately placed under Year 10/);
    assert.match(programmingPage, /Proposed curriculum/);
    assert.match(programmingPage, /paraphrased/);
    assert.match(programmingPage, /does <strong>not<\/strong> fulfil the two-strand requirement/);
    const programmingIds = [...programmingPage.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(programmingIds).size, programmingIds.length);
    for (const anchor of programmingPage.matchAll(/href="#([^"]+)"/g)) assert.ok(programmingIds.includes(anchor[1]));
    const oldProgrammingPage = fs.readFileSync(path.join(root, "learning-pathways/year-9-programming.html"), "utf8");
    assert.match(oldProgrammingPage, /http-equiv="refresh" content="0;url=programming-and-algorithms\.html#year-9"/);
    assert.match(oldProgrammingPage, /<a href="programming-and-algorithms\.html#year-9">/);
    const curriculumPage = fs.readFileSync(path.join(root, "learning-pathways/digital-systems.html"), "utf8");
    for (const heading of ["Overview", "Curriculum mapping", "Year 7 Knowledge and Practices",
        "Year 8 Knowledge and Practices", "Design, Make, and Innovate", "Progression Matrix", "Learning Contexts"]) {
        assert.ok(curriculumPage.includes(heading), `Curriculum page includes ${heading}`);
    }
    assert.doesNotMatch(curriculumPage, /teacher-notes|<h2[^>]*>Teacher Notes</, "Digital Systems no longer has a Teacher Notes section");
    assert.match(curriculumPage, /scope="col">Year 7 Knowledge and Practices<\/th><th scope="col">Year 8 Knowledge and Practices/);
    assert.match(curriculumPage, /Proposed curriculum/);
    assert.match(curriculumPage, /paraphrased/);
    assert.match(curriculumPage, /p\. 17/);
    assert.match(curriculumPage, /p\. 13/);
    assert.match(curriculumPage, /href="\/practical-skills\/kit-worksheet\.html\?kit=kit-minecraft"/);
    for (const heading of ["Design, Make, and Innovate &mdash; Learning Opportunities", "Year 7 and Year 8 Curriculum Connections",
        "Responsible Design and Innovation"]) {
        assert.ok(curriculumPage.includes(heading), `Digital Systems learning contexts include ${heading}`);
    }
    assert.doesNotMatch(curriculumPage, /Future activities - proposed/, "Digital Systems uses the teacher-supplied learning contexts");
    assert.doesNotMatch(curriculumPage, /Teacher Planning Notes/, "Teacher Planning Notes were removed");
    const contexts = curriculumPage.match(/aria-labelledby="learning-contexts">[\s\S]*?<\/section>/)[0];
    assert.equal((contexts.match(/<article class="context-card/g) || []).length, 5, "Learning opportunities use readable cards");
    assert.match(contexts, /class="context-year-card"[\s\S]*class="context-year-card year-8"/);
    assert.doesNotMatch(curriculumPage, /Connection to Digital Technology/, "Connection to Digital Technology callout was removed");
    const coverage = curriculumPage.match(/aria-labelledby="curriculum-coverage">[\s\S]*?<\/section>/)[0];
    assert.doesNotMatch(coverage, /Theme Plan/, "Curriculum Coverage refers to Units");
    assert.match(coverage, /<div class="curriculum-coverage-grid">\s*<div class="curriculum-coverage-column">\s*<h3>Associated Units<\/h3>[\s\S]*?<\/div>\s*<div class="curriculum-coverage-column">\s*<h3>Associated Kits<\/h3>/,
        "Coverage shows Units on the left and Kits on the right");
    assert.match(coverage, /<ul class="curriculum-unit-links curriculum-kit-links">\s*<li><a href="\/practical-skills\/kit-worksheet\.html\?kit=kit-minecraft">[\s\S]*?Minecraft Builder Kit<\/a><\/li>/);
    assert.match(curriculumPage, /aria-labelledby="overview">[\s\S]*?<\/section>\s*<nav class="panel-section curriculum-jump-links" aria-labelledby="on-this-page">[\s\S]*?<\/nav>\s*<section class="panel-section curriculum-pathway-aim" aria-labelledby="pathway-aim">/,
        "Section links sit in their own box between the Overview and the Pathway Aim");
    const jumpLinks = [...curriculumPage.match(/<nav class="panel-section curriculum-jump-links"[\s\S]*?<\/nav>/)[0].matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    const sectionIds = [...curriculumPage.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1]).filter((id) => !["overview", "on-this-page"].includes(id));
    assert.deepEqual(jumpLinks, sectionIds, "Section link pills list every section in page order");
    assert.match(curriculumPage, /<h3>Skills Developed<\/h3>/);
    assert.match(curriculumPage, /aria-labelledby="school-values">[\s\S]*?<\/section>\s*<section class="panel-section" aria-labelledby="learning-contexts">/,
        "School Values comes directly before Learning Contexts");
    for (const value of ["Whanaungatanga", "Rangatiratanga", "Manaakitanga", "Kaitiakitanga"]) assert.ok(curriculumPage.includes(`<dt>${value} &mdash;`));
    assert.match(curriculumPage, /aria-labelledby="learning-contexts">[\s\S]*?<\/section>\s*<section class="panel-section curriculum-pathway-aim" aria-labelledby="health-safety">/,
        "Health & Safety follows Learning Contexts in the Aim colour scheme");
    assert.match(curriculumPage, /DTECH-HUB Health &amp; Safety module/);
    assert.match(curriculumPage, /aria-labelledby="health-safety">[\s\S]*?<\/section>\s*<section class="panel-section curriculum-coverage" aria-labelledby="curriculum-coverage">/,
        "Curriculum Coverage follows Health & Safety in its own shade");
    assert.match(curriculumPage, /aria-labelledby="curriculum-coverage">[\s\S]*?<\/section>\s*<section class="panel-section curriculum-pathway-aim" aria-labelledby="reporting-progression">/,
        "Reporting & Progression follows Curriculum Coverage in the Aim colour scheme");
    assert.match(curriculumPage, /aria-labelledby="reporting-progression">[\s\S]*?<\/section>\s*<section class="panel-section" aria-labelledby="progression">[\s\S]*?<\/section>\s*<\/main>/,
        "Progression Matrix sits directly under Reporting & Progression");
    const reporting = curriculumPage.match(/aria-labelledby="reporting-progression">[\s\S]*?<\/section>/)[0];
    assert.match(reporting, /<strong>Reference:<\/strong> <a href="#progression">Digital Systems Progression Matrix<\/a>/);
    assert.deepEqual([...reporting.matchAll(/<li>[\s\S]*?<strong>([^<]+)<\/strong>/g)].map((match) => match[1]),
        ["Emerging", "Developing", "Consolidating", "Proficient", "Exceeding"], "Progress Descriptors close the section");
    for (const unitId of ["binary-and-data", "infrastructure-and-networking"]) {
        assert.ok(seed.some((card) => card.id === unitId && card.cardType === "unit"), "Coverage links target existing Unit cards");
        const unitCard = seed.find((card) => card.id === unitId);
        const unitHref = unitCard.href || `/learning-pathways/?type=unit#card-${unitId}`;
        assert.ok(curriculumPage.includes(`href="${unitHref}"`), "Coverage links open the Unit page, or the Unit card until a page exists");
    }
    assert.equal((curriculumPage.match(/<ul class="curriculum-skills-list">[\s\S]*?<\/ul>/)[0].match(/<li>/g) || []).length, 9);
    assert.throws(() => normalizeCards(null), /cards array/);
    for (const href of ["javascript:alert(1)", "data:text/html,test", "//example.test", "/\\example.test"]) {
        assert.throws(() => normalizeCards([{ ...sample, href }]), /links/);
    }
    assert.throws(() => normalizeCards([sample, sample]), /Duplicate/);
    assert.throws(() => normalizeCards([{ ...sample, status: "unknown" }]), /invalid status/);
    assert.throws(() => normalizeCards([{ ...sample, title: "" }]), /requires/);
    assert.equal(normalizeCards([{ ...sample, href: "https://example.test/path" }])[0].href, "https://example.test/path");
    const existing = { ...sample, id: "digital-systems", title: "Existing edited systems", href: "/learning-pathways/custom-systems.html" };
    let stored = [existing, sample];
    let seedVersion = 0;
    let testVersion14 = false;
    let testVersion15 = false;
    let testVersion16 = false;
    let testVersion17 = false;
    let testVersion18 = false;
    let testVersion19 = false;
    let testVersion20 = false;
    let testVersion21 = false;
    let testVersion22 = false;
    let testVersion23 = false;
    let testVersion24 = false;
    let testVersion25 = false;
    let testVersion26 = false;
    let testVersion27 = false;
    let testVersion28 = false;
    const pool = { query: async (sql, params) => {
        assert.match(sql, /learning_pathways_library_store/, "Never writes the Licence Library table");
        if (sql.includes("INSERT INTO") && (stored === null || !sql.includes("DO NOTHING"))) {
            stored = JSON.parse(params[0]);
            seedVersion = 28;
        }
        if (sql.includes("seed_version < 1") && seedVersion < 1) {
            const starters = JSON.parse(params[0]);
            stored = [...stored, ...starters.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 1;
        }
        if (sql.includes("seed_version < 2") && seedVersion < 2) {
            const hasOld = stored.some((card) => ["programming", "algorithms"].includes(card.id));
            const hasCombined = stored.some((card) => card.id === "programming-and-algorithms");
            stored = stored.filter((card) => !["programming", "algorithms"].includes(card.id));
            if (hasOld && !hasCombined) stored.push(...JSON.parse(params[0]));
            seedVersion = 2;
        }
        if (sql.includes("seed_version < 3") && seedVersion < 3) {
            stored = stored.map((card) => card.id === "data"
                ? { ...card, title: "Data and Information", area: "Data and Information" } : card);
            seedVersion = 3;
        }
        if (sql.includes("seed_version < 4") && seedVersion < 4) {
            stored = stored.filter((card) => card.id !== "design-and-innovation");
            seedVersion = 4;
        }
        if (sql.includes("seed_version < 5") && seedVersion < 5) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/, "Migration only links blank cards");
            stored = stored.map((card) => card.id === "digital-systems" && !card.href
                ? { ...card, href: "/learning-pathways/digital-systems.html" } : card);
            seedVersion = 5;
        }
        if (sql.includes("seed_version < 6") && seedVersion < 6) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/);
            assert.match(sql, /ORDER BY existing\.position/);
            const links = JSON.parse(params[0]);
            assert.deepEqual(links, curriculumLinks, "Migration targets exactly the other four curriculum cards");
            stored = stored.map((card) => links[card.id] && !card.href ? { ...card, href: links[card.id] } : card);
            seedVersion = 6;
        }
        if (sql.includes("seed_version < 7") && seedVersion < 7) {
            const added = JSON.parse(params[0]);
            assert.ok(added.length && added.every((card) => card.cardType === "unit"), "Version 7 only adds unit cards");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 7;
        }
        if (sql.includes("seed_version < 8") && seedVersion < 8) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/, "Version 8 only links a blank Binary & Data card");
            stored = stored.map((card) => card.id === "binary-and-data" && !card.href
                ? { ...card, href: "/learning-pathways/binary-and-data.html" } : card);
            seedVersion = 8;
        }
        if (sql.includes("seed_version < 9") && seedVersion < 9) {
            const added = JSON.parse(params[0]);
            assert.ok(added.length === 10 && added.every((card) => card.cardType === "lesson"), "Version 9 only adds lesson cards");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 9;
        }
        if (sql.includes("seed_version < 10") && seedVersion < 10) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/, "Version 10 only links a blank Binary Piano card");
            stored = stored.map((card) => card.id === "lesson-binary-piano" && !card.href
                ? { ...card, href: "/learning-pathways/lesson-binary-piano.html" } : card);
            seedVersion = 10;
        }
        if (sql.includes("seed_version < 11") && seedVersion < 11) {
            const added = JSON.parse(params[0]);
            assert.ok(added.length && added.every((card) => card.cardType === "activity"), "Version 11 only adds Lesson Activity cards");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 11;
        }
        if (sql.includes("seed_version < 12") && seedVersion < 12) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/, "Version 12 only links a blank Encoding Binary card");
            stored = stored.map((card) => card.id === "lesson-encoding-binary" && !card.href
                ? { ...card, href: "/learning-pathways/lesson-encoding-binary.html" } : card);
            seedVersion = 12;
        }
        if (sql.includes("seed_version < 13") && seedVersion < 13) {
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-encoding-binary"], "Version 13 only adds the Encoding Binary activity");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 13;
        }
        if (sql.includes("seed_version < 14") && seedVersion < 14 && testVersion14) {
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), year9Strands.map((card) => card.id), "Version 14 only adds the Year 9 strands");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 14;
        }
        if (sql.includes("seed_version < 15") && seedVersion < 15 && testVersion15) {
            assert.match(sql, /WITH ORDINALITY/);
            assert.match(sql, /ORDER BY item\.ordinality/);
            const combined = JSON.parse(params[0]);
            const hasCombined = stored.some((card) => card.id === "programming-and-algorithms");
            stored = stored.filter((card) => card.id !== "year-9-programming" || !hasCombined).map((card) => {
                if (card.id === "programming-and-algorithms") {
                    return { ...card, yearLevel: combined.yearLevel, href: combined.href };
                }
                if (card.id === "year-9-programming") {
                    return { ...card, id: combined.id, title: combined.title, area: combined.area,
                        yearLevel: combined.yearLevel, href: combined.href };
                }
                if (card.cardType === "unit" && card.strand === "year-9-programming") {
                    return { ...card, strand: combined.id };
                }
                return card;
            });
            seedVersion = 15;
        }
        if (sql.includes("seed_version < 16") && seedVersion < 16 && testVersion16) {
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-number-system"], "Version 16 targets only theory notes");
            assert.match(sql, /ORDER BY existing\.position/);
            assert.match(sql, /AND EXISTS \([\s\S]*'lesson-binary-piano'[\s\S]*AND EXISTS \([\s\S]*'binary-and-data'/);
            stored = stored.map((card) => card.id === "activity-build-your-binary-piano" && card.sequence === 1
                ? { ...card, sequence: 2, visual: card.visual?.icon === "A1" ? { ...card.visual, icon: "A2" } : card.visual } : card);
            if (stored.some((card) => card.id === "lesson-binary-piano" && card.cardType === "lesson")
                && stored.some((card) => card.id === "binary-and-data" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 16;
        }
        if (sql.includes("seed_version < 17") && seedVersion < 17 && testVersion17) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/);
            assert.match(sql, /ORDER BY existing\.position/);
            stored = stored.map((card) => card.id === "lesson-decoding-binary" && !card.href
                ? { ...card, href: "/learning-pathways/lesson-decoding-binary.html" } : card);
            seedVersion = 17;
        }
        if (sql.includes("seed_version < 18") && seedVersion < 18 && testVersion18) {
            assert.match(sql, /'lesson-decoding-binary'[\s\S]*'binary-and-data'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-decoding-binary"]);
            if (stored.some((card) => card.id === "lesson-decoding-binary" && card.cardType === "lesson")
                && stored.some((card) => card.id === "binary-and-data" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 18;
        }
        if (sql.includes("seed_version < 19") && seedVersion < 19 && testVersion19) {
            assert.match(sql, /COALESCE\(existing\.card ->> 'href', ''\) = ''/);
            assert.match(sql, /ORDER BY existing\.position/);
            stored = stored.map((card) => card.id === "lesson-representing-images" && !card.href
                ? { ...card, href: "/learning-pathways/lesson-representing-images.html" } : card);
            seedVersion = 19;
        }
        if (sql.includes("seed_version < 20") && seedVersion < 20 && testVersion20) {
            assert.match(sql, /'lesson-representing-images'[\s\S]*'binary-and-data'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-representing-images"]);
            if (stored.some((card) => card.id === "lesson-representing-images" && card.cardType === "lesson")
                && stored.some((card) => card.id === "binary-and-data" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 20;
        }
        if (sql.includes("seed_version < 21") && seedVersion < 21 && testVersion21) {
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["project-management"],
                "Version 21 only adds the MiddleDTECH Project Management unit");
            stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            seedVersion = 21;
        }
        if (sql.includes("seed_version < 22") && seedVersion < 22 && testVersion22) {
            assert.match(sql, /'project-management'[\s\S]*'unit'/,
                "Version 22 only adds the activity when the Project Management unit exists");
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-trello-status"]);
            if (stored.some((card) => card.id === "project-management" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 22;
        }
        if (sql.includes("seed_version < 23") && seedVersion < 23 && testVersion23) {
            assert.match(sql, /'project-management'[\s\S]*'unit'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-recover-google-docs-version"]);
            if (stored.some((card) => card.id === "project-management" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 23;
        }
        if (sql.includes("seed_version < 24") && seedVersion < 24 && testVersion24) {
            assert.match(sql, /'project-management'[\s\S]*'unit'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-backup-and-recovery"]);
            if (stored.some((card) => card.id === "project-management" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 24;
        }
        if (sql.includes("seed_version < 25") && seedVersion < 25 && testVersion25) {
            stored = stored.map((card) => card.id === "activity-backup-and-recovery" ? {
                ...card,
                title: card.title === "Backup and Recovery Activity" ? "Set Up and Test Cloud Backup" : card.title,
                summary: card.summary === "Back up a working file in Google Drive and OneDrive, reopen the copies, and share evidence."
                    ? "Check OneDrive and test Google Drive backup and recovery for a Minecraft world or Unity project." : card.summary
            } : card);
            seedVersion = 25;
        }
        if (sql.includes("seed_version < 26") && seedVersion < 26 && testVersion26) {
            assert.match(sql, /'activity-backup-and-recovery'[\s\S]*'Set Up and Test Cloud Backup'[\s\S]*'Setup backup'/);
            stored = stored.map((card) => card.id === "activity-backup-and-recovery" ? {
                ...card,
                title: card.title === "Set Up and Test Cloud Backup" ? "Setup backup" : card.title,
                summary: card.summary === "Check OneDrive and test Google Drive backup and recovery for a Minecraft world or Unity project."
                    ? "Check OneDrive and set up Google Drive backup with the Minecraft Player Kit or Unity Setup Kit." : card.summary
            } : card);
            seedVersion = 26;
        }
        if (sql.includes("seed_version < 27") && seedVersion < 27 && testVersion27) {
            assert.match(sql, /'activity-backup-and-recovery'[\s\S]*'sequence' = '2'::jsonb[\s\S]*'project-management'[\s\S]*'unit'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), ["activity-test-files-folders-kit"]);
            stored = stored.map((card) => card.id === "activity-backup-and-recovery" && card.cardType === "activity"
                && card.lesson === "lesson-project-management-backups" && card.sequence === 2 ? { ...card, sequence: 3 } : card);
            if (stored.some((card) => card.id === "project-management" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 27;
        }
        if (sql.includes("seed_version < 28") && seedVersion < 28 && testVersion28) {
            assert.match(sql, /'project-management'[\s\S]*'unit'/);
            const added = JSON.parse(params[0]);
            assert.deepEqual(added.map((card) => card.id), projectLessonCards.map((card) => card.id));
            if (stored.some((card) => card.id === "project-management" && card.cardType === "unit")) {
                stored = [...stored, ...added.filter((card) => !stored.some((old) => old.id === card.id))];
            }
            seedVersion = 28;
        }
        return { rows: sql.startsWith("SELECT") && stored !== null ? [{ cards: stored }] : [] };
    } };
    const app = express();
    app.use(express.json());
    const auth = (req, res, next) => req.headers["x-test-admin"] === "yes" ? next() : res.status(403).json({ error: "Admin required" });
    const teacherAccess = (req, res, next) => req.headers["x-test-teacher"] === "yes" ? next() : res.status(403).json({ error: "Teacher required" });
    registerLearningPathways(app, { pool, hasDatabase: true, requireAdminAccess: auth, requireActivityWriteAccess: teacherAccess });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        let response = await fetch(`${base}/learning-pathways/library.json`);
        assert.match(response.headers.get("cache-control"), /no-store/);
        const migrated = await response.json();
        assert.equal(migrated.length, seed.length + 1, "One-time preload preserves existing custom cards");
        assert.equal(migrated.find((card) => card.id === "digital-systems").title, "Existing edited systems",
            "Preload does not overwrite existing cards with the same ID");
        assert.equal(migrated.filter((card) => card.id === "digital-systems").length, 1);
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json()).length, seed.length + 1,
            "Repeated reads do not duplicate starter cards");
        stored = [existing, sample, { ...sample, id: "programming" }, { ...sample, id: "algorithms" }];
        seedVersion = 1;
        const merged = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.equal(merged.length, 19);
        assert.deepEqual(merged.slice(0, 2), normalizeCards([existing, sample]), "Unrelated cards remain unchanged");
        assert.equal(merged[2].title, "Programming & Algorithms");
        assert.match(merged[2].summary, /algorithms.*debug.*test and improve/);
        assert.equal(merged[2].href, curriculumLinks["programming-and-algorithms"]);
        stored = [existing, { ...seed.find((card) => card.id === "programming-and-algorithms"), title: "Edited combined card" },
            { ...sample, id: "programming" }, { ...sample, id: "algorithms" }];
        seedVersion = 1;
        const preserved = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.equal(preserved.length, 18);
        assert.equal(preserved[1].title, "Edited combined card", "Existing combined edits are preserved");
        const oldData = { ...sample, id: "data", title: "Data", area: "Data" };
        stored = [sample, oldData];
        seedVersion = 2;
        const renamed = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(renamed, plusUnits([sample, { ...oldData, title: "Data and Information", area: "Data and Information" }]),
            "Rename changes only Data heading and category, preserving description and other cards");
        stored = [existing, { ...sample, id: "design-and-innovation", title: "Design and innovation" }, sample];
        seedVersion = 3;
        const removed = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(removed, plusUnits([existing, sample]), "Remove only Design and Innovation, preserving other cards and order");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), removed,
            "Removed card stays removed after repeated reads");
        const unlinkedSystems = { ...existing, href: "" };
        stored = [sample, unlinkedSystems];
        seedVersion = 4;
        const linked = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(linked, plusUnits([sample, { ...unlinkedSystems, href: "/learning-pathways/digital-systems.html" }]),
            "Curriculum page migration changes only blank Digital Systems link, preserving fields and order");
        stored = [existing, sample];
        seedVersion = 4;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusUnits(stored),
            "Existing custom Digital Systems link is preserved");
        stored = [];
        seedVersion = 4;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusUnits([]),
            "New page does not restore deleted curriculum cards");
        stored = [unlinkedSystems];
        seedVersion = 5;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "",
            "Later removal of the link is not undone");
        const unlinkedCurriculum = strands.filter((card) => card.id !== "digital-systems")
            .map((card) => ({ ...card, href: "", title: `Edited ${card.title}` }));
        stored = [sample, unlinkedSystems, ...unlinkedCurriculum];
        seedVersion = 5;
        const allLinked = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(allLinked, plusUnits([sample, unlinkedSystems,
            ...unlinkedCurriculum.map((card) => ({ ...card, href: curriculumLinks[card.id] }))]),
            "Version 6 links all four blank cards, preserves edits/order, and does not reapply Digital Systems migration");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), allLinked);
        stored = unlinkedCurriculum.map((card) => ({ ...card, href: "/learning-pathways/custom-systems.html" }));
        seedVersion = 5;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusUnits(stored),
            "Custom links on all four cards are preserved");
        stored = [];
        seedVersion = 5;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusUnits([]),
            "Version 6 does not restore deleted cards");
        stored = unlinkedCurriculum;
        seedVersion = 6;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusUnits(unlinkedCurriculum),
            "Later published link removals are not undone");
        stored = [sample];
        seedVersion = 7;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusLessons([sample]),
            "Version 7 does not restore deleted unit cards");
        stored = [sample, { ...lessons[0], title: "Edited lesson" }];
        seedVersion = 8;
        const lessonMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(lessonMigrated, plusLessons(stored), "Version 9 adds missing lessons, keeping edits and not duplicating");
        assert.equal(lessonMigrated.filter((card) => card.id === lessons[0].id).length, 1);
        stored = [sample];
        seedVersion = 9;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusActivities([sample]),
            "Version 9 does not restore deleted lesson cards");
        stored = [sample, { ...activities[0], title: "Edited activity" }];
        seedVersion = 10;
        const activityMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(activityMigrated, plusActivities(stored), "Version 11 keeps an edited activity and does not duplicate it");
        stored = [sample];
        seedVersion = 10;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusActivities([sample]), "Version 11 adds missing activities");
        stored = [sample];
        seedVersion = 11;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([sample, activities.find((card) => card.id === "activity-encoding-binary")]),
            "Version 13 adds only the new Encoding Binary activity, not deleted Version 11 activities");
        stored = [sample, { ...activities[1], title: "Edited encoding" }];
        seedVersion = 12;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(stored),
            "Version 13 keeps an edited Encoding Binary card without duplicating it");
        stored = [sample];
        seedVersion = 13;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]),
            "Version 13 does not restore a deleted Encoding Binary card");
        testVersion14 = true;
        const editedYear9 = [sample, { ...year9Strands[1], title: "Edited programming" }];
        stored = editedYear9;
        seedVersion = 13;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([...editedYear9, year9Strands[0], ...year9Strands.slice(2)]),
            "Version 14 adds missing Year 9 strands, keeping edits without duplicates");
        stored = [sample];
        seedVersion = 14;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]),
            "Version 14 does not restore deleted Year 9 strands");
        testVersion14 = false;
        testVersion15 = true;
        const combinedCard = seed.find((card) => card.id === "programming-and-algorithms");
        const oldProgramming = { ...sample, id: "year-9-programming", title: "Edited Middle programming", summary: "Custom Middle summary" };
        const editedCombined = { ...combinedCard, title: "Edited shared title", summary: "Custom shared summary", status: "planning",
            yearLevel: "Junior DTECH", href: "/custom-programming" };
        const middleUnit = { ...sample, id: "middle-unit", cardType: "unit", strand: "year-9-programming" };
        stored = [sample, oldProgramming, editedCombined, middleUnit];
        seedVersion = 14;
        const sharedCards = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(sharedCards, normalizeCards([sample, { ...editedCombined, yearLevel: combinedCard.yearLevel, href: combinedCard.href },
            { ...middleUnit, strand: combinedCard.id }]),
            "Version 15 removes the duplicate, preserves shared edits and order, and updates course coverage/link");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), sharedCards, "Merge is idempotent");
        stored = [sample, oldProgramming];
        seedVersion = 14;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([sample, { ...oldProgramming, id: combinedCard.id, title: combinedCard.title,
                area: combinedCard.area, yearLevel: combinedCard.yearLevel, href: combinedCard.href }]),
            "When only Middle programming exists, reuse its metadata for the combined card");
        stored = [sample];
        seedVersion = 14;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]),
            "Merge does not restore deleted programming cards");
        stored = [sample, { ...editedCombined, yearLevel: "Year 7 DTECH", href: "" }];
        seedVersion = 15;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(stored),
            "Later admin course and link changes are not undone");
        testVersion15 = false;
        testVersion16 = true;
        const theoryActivity = activities.find((card) => card.id === "activity-number-system");
        const theoryParents = [units.find((card) => card.id === "binary-and-data"), lessons[0]];
        const legacyConstruction = { ...activities[0], title: "Edited construction", sequence: 1, visual: { icon: "A1" } };
        stored = [...theoryParents, legacyConstruction];
        seedVersion = 15;
        const theoryMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(theoryMigrated, normalizeCards([...theoryParents,
            { ...legacyConstruction, sequence: 2, visual: { icon: "A2" } }, theoryActivity]),
            "Theory notes are added before construction without replacing its edited title");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), theoryMigrated,
            "Version 16 is idempotent");
        stored = [...theoryParents, { ...legacyConstruction, sequence: 7, visual: { icon: "CUSTOM" } },
            { ...theoryActivity, title: "Edited theory notes" }];
        seedVersion = 15;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(stored),
            "Version 16 preserves edited theory notes and custom construction sequences without duplicates");
        stored = [...theoryParents, { ...legacyConstruction, visual: { icon: "CUSTOM" } }];
        seedVersion = 15;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[2].visual.icon, "CUSTOM",
            "Advancing construction preserves custom icons");
        stored = theoryParents;
        seedVersion = 16;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(theoryParents),
            "Version 16 does not restore later-deleted activities");
        for (const remainingParent of theoryParents) {
            stored = [remainingParent];
            seedVersion = 15;
            assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([remainingParent]),
                "Version 16 does not add an orphan activity when its Unit or Lesson was deleted");
        }
        testVersion16 = false;
        testVersion17 = true;
        const blankDecoding = { ...lessons[2], href: "", title: "Edited decoding" };
        stored = [sample, blankDecoding];
        seedVersion = 16;
        const decodingMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(decodingMigrated, normalizeCards([sample, { ...blankDecoding, href: "/learning-pathways/lesson-decoding-binary.html" }]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), decodingMigrated);
        stored = [{ ...blankDecoding, href: "/custom-lesson.html" }];
        seedVersion = 16;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "/custom-lesson.html");
        stored = [sample];
        seedVersion = 16;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [blankDecoding];
        seedVersion = 17;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "");
        testVersion17 = false;
        testVersion18 = true;
        const decodingParents = [units.find((card) => card.id === "binary-and-data"), lessons[2]];
        const decodingActivity = activities.find((card) => card.id === "activity-decoding-binary");
        stored = [sample, ...decodingParents];
        seedVersion = 17;
        const decodingPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(decodingPublished, normalizeCards([sample, ...decodingParents, decodingActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), decodingPublished);
        stored = [...decodingParents, { ...decodingActivity, title: "Edited decoding" }];
        seedVersion = 17;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json()).at(-1).title, "Edited decoding");
        stored = decodingParents;
        seedVersion = 18;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(decodingParents));
        for (const parent of decodingParents) {
            stored = [parent];
            seedVersion = 17;
            assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([parent]));
        }
        testVersion18 = false;
        testVersion19 = true;
        const blankImages = { ...lessons[3], href: "", title: "Edited images" };
        stored = [sample, blankImages];
        seedVersion = 18;
        const imagesMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(imagesMigrated, normalizeCards([sample, { ...blankImages, href: "/learning-pathways/lesson-representing-images.html" }]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), imagesMigrated);
        stored = [{ ...blankImages, href: "/custom-images.html" }];
        seedVersion = 18;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "/custom-images.html");
        stored = [sample];
        seedVersion = 18;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [blankImages];
        seedVersion = 19;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "");
        testVersion19 = false;
        testVersion20 = true;
        const imageParents = [units.find((card) => card.id === "binary-and-data"), lessons[3]];
        const imageActivity = activities.find((card) => card.id === "activity-representing-images");
        stored = [sample, ...imageParents];
        seedVersion = 19;
        const imagesPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(imagesPublished, normalizeCards([sample, ...imageParents, imageActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), imagesPublished);
        stored = [...imageParents, { ...imageActivity, title: "Edited images" }];
        seedVersion = 19;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json()).at(-1).title, "Edited images");
        stored = imageParents;
        seedVersion = 20;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards(imageParents));
        for (const parent of imageParents) {
            stored = [parent];
            seedVersion = 19;
            assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([parent]));
        }
        stored = [sample];
        seedVersion = 10;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), plusActivities([sample]),
            "Older activity migration does not add the new image activity without its parents");
        testVersion20 = false;
        testVersion21 = true;
        const seededProjectManagement = units.find((card) => card.id === "project-management");
        stored = [sample];
        seedVersion = 20;
        const projectManagementMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(projectManagementMigrated, normalizeCards([sample, seededProjectManagement]),
            "Version 21 adds the MiddleDTECH Project Management unit once");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), projectManagementMigrated,
            "Version 21 does not duplicate Project Management");
        stored = [sample, { ...seededProjectManagement, title: "Edited Project Management" }];
        seedVersion = 20;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[1].title,
            "Edited Project Management", "Version 21 preserves an existing unit with the same ID");
        stored = [sample];
        seedVersion = 21;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]),
            "Version 21 does not restore a later-deleted Project Management unit");
        testVersion21 = false;
        testVersion22 = true;
        const trelloStatusActivity = activities.find((card) => card.id === "activity-trello-status");
        const projectManagementParent = units.find((card) => card.id === "project-management");
        stored = [sample, projectManagementParent];
        seedVersion = 21;
        const trelloActivityPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(trelloActivityPublished, normalizeCards([sample, projectManagementParent, trelloStatusActivity]),
            "Version 22 adds the Trello status activity when Project Management exists");
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), trelloActivityPublished,
            "Version 22 does not duplicate the Trello activity");
        stored = [sample, projectManagementParent, { ...trelloStatusActivity, title: "Edited status activity" }];
        seedVersion = 21;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[2].title,
            "Edited status activity", "Version 22 preserves an existing activity card");
        stored = [sample];
        seedVersion = 21;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]),
            "Version 22 does not add an orphan activity without the Project Management unit");
        stored = [sample, projectManagementParent];
        seedVersion = 22;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, projectManagementParent]),
            "Version 22 does not restore a later-deleted Trello activity");
        testVersion22 = false;
        testVersion23 = true;
        const versionHistoryActivity = activities.find((card) => card.id === "activity-recover-google-docs-version");
        stored = [sample, projectManagementParent];
        seedVersion = 22;
        const versionPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(versionPublished, normalizeCards([sample, projectManagementParent, versionHistoryActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), versionPublished);
        stored = [sample, projectManagementParent, { ...versionHistoryActivity, title: "Edited activity" }];
        seedVersion = 22;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[2].title, "Edited activity");
        stored = [sample];
        seedVersion = 22;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [sample, projectManagementParent];
        seedVersion = 23;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, projectManagementParent]));
        testVersion23 = false;
        testVersion24 = true;
        const backupActivity = activities.find((card) => card.id === "activity-backup-and-recovery");
        stored = [sample, projectManagementParent];
        seedVersion = 23;
        const backupPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(backupPublished, normalizeCards([sample, projectManagementParent, backupActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), backupPublished);
        stored = [sample, projectManagementParent, { ...backupActivity, title: "Edited backup activity" }];
        seedVersion = 23;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[2].title, "Edited backup activity");
        stored = [sample];
        seedVersion = 23;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [sample, projectManagementParent];
        seedVersion = 24;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, projectManagementParent]));
        testVersion24 = false;
        testVersion25 = true;
        const oldBackup = { ...backupActivity, title: "Backup and Recovery Activity",
            summary: "Back up a working file in Google Drive and OneDrive, reopen the copies, and share evidence." };
        stored = [sample, oldBackup];
        seedVersion = 24;
        const previousBackup = { ...backupActivity, title: "Set Up and Test Cloud Backup",
            summary: "Check OneDrive and test Google Drive backup and recovery for a Minecraft world or Unity project." };
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, previousBackup]));
        stored = [{ ...oldBackup, title: "Custom title", summary: "Custom summary" }];
        seedVersion = 24;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([{ ...oldBackup, title: "Custom title", summary: "Custom summary" }]));
        stored = [sample];
        seedVersion = 24;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        testVersion25 = false;
        testVersion26 = true;
        stored = [sample, previousBackup];
        seedVersion = 25;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, backupActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, backupActivity]));
        stored = [{ ...previousBackup, title: "Custom title", summary: "Custom summary" }];
        seedVersion = 25;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([{ ...previousBackup, title: "Custom title", summary: "Custom summary" }]));
        stored = [sample];
        seedVersion = 25;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        testVersion26 = false;
        testVersion27 = true;
        const kitTestingActivity = activities.find((card) => card.id === "activity-test-files-folders-kit");
        stored = [sample, projectManagementParent, { ...backupActivity, sequence: 2 }];
        seedVersion = 26;
        const kitPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(kitPublished, normalizeCards([sample, projectManagementParent, backupActivity, kitTestingActivity]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), kitPublished);
        stored = [projectManagementParent, { ...backupActivity, sequence: 8 }, { ...kitTestingActivity, title: "Edited test" }];
        seedVersion = 26;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([projectManagementParent, { ...backupActivity, sequence: 8 }, { ...kitTestingActivity, title: "Edited test" }]));
        stored = [sample];
        seedVersion = 26;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [sample, projectManagementParent];
        seedVersion = 27;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample, projectManagementParent]));
        testVersion27 = false;
        testVersion28 = true;
        stored = [sample, projectManagementParent];
        seedVersion = 27;
        const parentsPublished = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(parentsPublished, normalizeCards([sample, projectManagementParent, ...projectLessonCards]));
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), parentsPublished);
        stored = [projectManagementParent, { ...projectLessonCards[0], title: "Custom lesson" }];
        seedVersion = 27;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            normalizeCards([projectManagementParent, { ...projectLessonCards[0], title: "Custom lesson" }, projectLessonCards[1]]));
        stored = [sample];
        seedVersion = 27;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([sample]));
        stored = [projectManagementParent];
        seedVersion = 28;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(), normalizeCards([projectManagementParent]));
        testVersion28 = false;
        const blankPiano = { ...lessons[0], href: "", title: "Edited piano" };
        stored = [sample, blankPiano];
        seedVersion = 9;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            plusActivities([sample, { ...blankPiano, href: "/learning-pathways/lesson-binary-piano.html" }]),
            "Version 10 links the blank Binary Piano card, keeping edits and order");
        stored = [{ ...blankPiano, href: "/learning-pathways/custom.html" }];
        seedVersion = 9;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "/learning-pathways/custom.html",
            "Version 10 preserves a custom Binary Piano link");
        stored = [blankPiano];
        seedVersion = 10;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "", "Later lesson link removal is not undone");
        stored = [sample, { ...units[0], title: "Edited unit" }];
        seedVersion = 6;
        const unitMigrated = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(unitMigrated.slice(0, 3).map((card) => card.title), [sample.title, "Edited unit", "Binary & Data"],
            "Unit migration keeps edits and does not duplicate units");
        const blankBinary = { ...units.find((card) => card.id === "binary-and-data"), href: "", title: "Edited binary" };
        stored = [sample, blankBinary];
        seedVersion = 7;
        assert.deepEqual(await (await fetch(`${base}/learning-pathways/library.json`)).json(),
            plusLessons([sample, { ...blankBinary, href: "/learning-pathways/binary-and-data.html" }]),
            "Version 8 links the blank Binary & Data card, keeping edits and order");
        stored = [{ ...blankBinary, href: "/learning-pathways/custom.html" }];
        seedVersion = 7;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "/learning-pathways/custom.html",
            "Version 8 preserves a custom Binary & Data link");
        stored = [blankBinary];
        seedVersion = 8;
        assert.equal((await (await fetch(`${base}/learning-pathways/library.json`)).json())[0].href, "",
            "Later link removal is not undone");
        assert.equal((await fetch(`${base}/api/admin/learning-pathways/library`)).status, 403);
        const publish = (cards, admin = true) => fetch(`${base}/api/admin/learning-pathways/library`, {
            method: "PUT", headers: { "Content-Type": "application/json", "x-test-admin": admin ? "yes" : "no" },
            body: JSON.stringify({ cards })
        });
        assert.equal((await publish([sample], false)).status, 403);
        assert.equal((await publish([{ ...sample, href: "javascript:test" }])).status, 400);
        assert.equal((await publish([sample])).status, 200);
        const jobUpload = (overrides = {}, headers = { "Content-Type": "application/json", "x-test-teacher": "yes" }) => fetch(`${base}/api/learning-pathways/jobs`, {
            method: "POST", headers,
            body: JSON.stringify({ title: "Space Project", summary: "Build an interactive solar system model.", status: "active", ...overrides })
        });
        response = await jobUpload();
        assert.equal(response.status, 201, "Teacher can upload a MiddleDTECH Jobs card");
        const savedJob = (await response.json()).card;
        assert.deepEqual([savedJob.id, savedJob.cardType, savedJob.yearLevel, savedJob.area],
            ["middle-job-space-project", "job", "MiddleDTECH", "Jobs"]);
        assert.deepEqual(savedJob.client, { enabled: false, name: "", email: "", onsite: true },
            "Jobs cards default to no client and onsite yes");
        const libraryAfterJob = await (await fetch(`${base}/learning-pathways/library.json`)).json();
        assert.deepEqual(libraryAfterJob.map((card) => card.id), [sample.id, savedJob.id],
            "Job upload appends to the Learning Pathways library without replacing existing cards");
        assert.equal((await jobUpload()).status, 409, "Duplicate job titles are not added twice");
        response = await jobUpload({ title: "Client Job", client: { enabled: true, name: "Kim Client", email: "KIM@EXAMPLE.ORG", onsite: false } });
        assert.equal(response.status, 201);
        const clientJob = (await response.json()).card;
        assert.deepEqual(clientJob.client, { enabled: true, name: "Kim Client", email: "kim@example.org", onsite: false },
            "Client name, email and onsite selection are persisted on Jobs cards");
        assert.equal((await jobUpload({}, { "Content-Type": "application/json" })).status, 403,
            "Jobs upload requires teacher access");
        response = await fetch(`${base}/api/learning-pathways/library`);
        assert.equal((await response.json())[0].title, sample.title);
        // A newly registered app represents a restart, reading the same durable store.
        const restarted = express();
        const routes = {};
        restarted.get = (url, ...handlers) => { routes[url] = handlers.at(-1); };
        registerLearningPathways(restarted, { pool, hasDatabase: true, requireAdminAccess: auth });
        let result;
        await routes["/learning-pathways/library.json"]({}, { set() {}, json(value) { result = value; } });
        assert.equal(result[0].title, sample.title, "Published cards survive a fresh app registration");
        await publish([]);
        await routes["/learning-pathways/library.json"]({}, { set() {}, json(value) { result = value; } });
        assert.deepEqual(result, [], "Published empty library stays empty after restart");
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
    await testEditor();
    await testDashboard();
    const serverSource = fs.readFileSync(path.join(root, "server.js"), "utf8");
    const registration = serverSource.indexOf('require("./learning-pathways/library-store")');
    const staticFiles = serverSource.indexOf("app.use(express.static(__dirname,");
    assert.ok(registration >= 0 && staticFiles > registration);
    console.log("Learning Pathways library, persistence, editor and dashboard regressions passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

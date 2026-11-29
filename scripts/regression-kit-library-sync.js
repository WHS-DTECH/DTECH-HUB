"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { withTypingKitCard } = require("../practical-skills/typing-kit-store");
const { withTrelloLicenceKitCard } = require("../practical-skills/trello-licence-kit-card");

const root = path.join(__dirname, "..");
const serverSource = fs.readFileSync(path.join(root, "server.js"), "utf8");
const library = JSON.parse(fs.readFileSync(path.join(root, "practical-skills", ".library.json"), "utf8"));
const existingCards = [{
    id: "kit-google-search",
    title: "Google Search",
    summary: "Keep the teacher-authored card details",
    yearLevel: "Junior DTECH",
    area: "Search Skills",
    status: "active",
    href: "/old-link",
    imageUrl: "/images/search.png",
    visual: { icon: "🔎", palette: "custom palette" }
}];
let persistedCards = existingCards;

const libraryRouteIndex = serverSource.indexOf('app.get("/practical-skills/library.json"');
const libraryRouteEnd = serverSource.indexOf('\nrequire("./learning-pathways/library-store")', libraryRouteIndex);
assert.ok(libraryRouteIndex >= 0 && libraryRouteEnd > libraryRouteIndex, "Licence library route exists");
const libraryRoutes = {};
const libraryRouteContext = vm.createContext({
    app: { get: (url, _access, handler) => { libraryRoutes[url] = handler; } },
    ensureCustomPracticalSkillsKitsLoaded: async () => {},
    kitPublication: { catalog: async () => [{ id: "kit-login", live: true }] },
    readPracticalSkillsLibraryFile: async () => [
        { id: "kit-login", title: "Login Kit", visual: { icon: "🔐", palette: "old kit palette" } },
        { id: "teacher-card", title: "Teacher Card", visual: { icon: "T", palette: "teacher palette" } },
        { id: "trello-licence-kit", title: "Trello Licence Kit", href: "/practical-skills/trello-licence-kit.html",
            cardLabel: "LICENCE KIT", visual: { icon: "TR", palette: "guide palette" } }
    ],
    getPracticalSkillsKitDefinition: (id) => id === "kit-login",
    buildPracticalSkillsActivityLibraryCards: async (card) => card.id === "kit-login"
        ? [{ id: "activity-kit-login-0", title: "Sign In", cardLabel: "PRACTICAL SKILL", visual: { palette: "activity palette" } }]
        : [],
    Promise
});
vm.runInContext(serverSource.slice(libraryRouteIndex, libraryRouteEnd), libraryRouteContext);

const helperStart = serverSource.indexOf("async function syncPracticalSkillsKitLibraryCard(");
const helperEnd = serverSource.indexOf("\nasync function getSuggestionRecipients()", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "Kit library sync helper exists");
const libraryContext = vm.createContext({
    readPracticalSkillsLibraryFile: async () => structuredClone(persistedCards),
    writePracticalSkillsLibraryFile: async (cards) => { persistedCards = structuredClone(cards); return cards; },
    normalizePracticalSkillLibraryItem: (card) => card,
    encodeURIComponent
});
vm.runInContext(serverSource.slice(helperStart, helperEnd), libraryContext);

async function main() {
    const libraryResponse = {
        set() {},
        json(body) { this.body = body; },
        status() { return this; }
    };
    await libraryRoutes["/practical-skills/library.json"]({}, libraryResponse);
    assert.equal(libraryResponse.body[0].cardLabel, "LICENCE KIT");
    assert.match(libraryResponse.body[0].visual.palette, /#173858/, "Licence Kits use the distinct blue-teal palette");
    assert.equal(libraryResponse.body[1].cardLabel, undefined, "Independent library cards retain their existing presentation");
    assert.equal(libraryResponse.body[1].visual.palette, "teacher palette");
    const trelloCard = libraryResponse.body.find((card) => card.id === "trello-licence-kit");
    assert.equal(trelloCard.cardLabel, "LICENCE KIT", "The standalone Trello guide is shown as a Licence Kit");
    assert.equal(trelloCard.href, "/practical-skills/trello-licence-kit.html");
    const loginActivity = libraryResponse.body.find((card) => card.id === "activity-kit-login-0");
    assert.equal(loginActivity.cardLabel, "PRACTICAL SKILL", "Kit activities keep the Practical Skill label");
    assert.equal(loginActivity.visual.palette, "activity palette");

    const saved = {
        identity: { name: "Search Kit", yearLevel: "Junior DTECH", skillArea: "Search Skills", status: "active" },
        bannerTitle: "Search Kit",
        bannerSubtitle: "Search with confidence",
        theme: { icon: "🔍" }
    };

    const updated = await libraryContext.syncPracticalSkillsKitLibraryCard("kit-google-search", saved);
    assert.equal(updated.title, "Search Kit");
    assert.equal(updated.href, "/practical-skills/kit-worksheet.html?kit=kit-google-search");
    assert.equal(updated.summary, "Keep the teacher-authored card details", "Updating the kit keeps independently edited library details");
    assert.equal(updated.imageUrl, "/images/search.png");
    assert.equal(updated.visual.palette, "custom palette");
    assert.equal(persistedCards.length, 1, "Updating kit content does not duplicate its card");

    const created = await libraryContext.syncPracticalSkillsKitLibraryCard("kit-minecraft", {
        identity: { name: "Minecraft Kit", yearLevel: "Year 8 DTECH", skillArea: "Design", status: "planning" },
        bannerSubtitle: "Build and test a world.",
        theme: { icon: "🧱" }
    });
    assert.equal(created.title, "Minecraft Kit");
    assert.equal(created.summary, "Build and test a world.");
    assert.equal(created.yearLevel, "Year 8 DTECH");
    assert.equal(created.area, "Design");
    assert.equal(created.status, "planning");
    assert.equal(created.href, "/practical-skills/kit-worksheet.html?kit=kit-minecraft");
    assert.equal(persistedCards.length, 2, "A new kit gets a matching library card");
    assert.equal(await libraryContext.syncPracticalSkillsKitLibraryCard("kit-empty", {}), null, "No nameless card is created");

    const routeStart = serverSource.indexOf('app.put("/api/admin/practical-skills/kit-content/:kitId"');
    const routeEnd = serverSource.indexOf('\napp.post("/api/practicals/events"', routeStart);
    assert.ok(routeStart >= 0 && routeEnd > routeStart, "Kit content admin route exists");
    const routes = {};
    const routeContext = vm.createContext({
        app: { put: (url, auth, handler) => { routes[url] = handler; }, get() {}, post() {}, delete() {} },
        requireAdminAccess() {},
        getPracticalSkillsKitDefinition: () => true,
        customPracticalSkillsKits: new Map(),
        getRequestUserEmail: () => "teacher@school.nz",
        normalizeEmail: (value) => String(value || "").toLowerCase(),
        savePracticalSkillsKitContent: async (_id, content) => content,
        syncPracticalSkillsKitLibraryCard: async (id, content) => ({ id, title: content.identity.name })
    });
    vm.runInContext(serverSource.slice(routeStart, routeEnd), routeContext);
    const response = {
        code: 200, status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
    await routes["/api/admin/practical-skills/kit-content/:kitId"]({
        params: { kitId: "kit-google-search" },
        body: { content: saved }
    }, response);
    assert.equal(response.code, 200);
    assert.equal(response.body.libraryCard.title, "Search Kit", "Saving Kit Content returns its synced library card");

    const searchCard = library.find((card) => card.id === "kit-google-search");
    assert.ok(searchCard, "Search Kit exists in the published starter library");
    assert.equal(searchCard.title, "Search Kit");
    assert.equal(searchCard.href, "/practical-skills/kit-worksheet.html?kit=kit-google-search");
    assert.equal(searchCard.yearLevel, "Junior DTECH");
    const minecraftSeed = library.find((card) => card.id === "kit-minecraft");
    assert.ok(minecraftSeed, "Minecraft Builder Kit is in the starter library seed");
    const trelloSeed = library.find((card) => card.id === "trello-licence-kit");
    assert.equal(trelloSeed.href, "/practical-skills/trello-licence-kit.html", "Trello guide is in the Licence Library seed");
    const editedTrello = withTrelloLicenceKitCard([{ ...trelloSeed, title: "Edited", href: "/old-page", summary: "Keep this summary" }])[0];
    assert.equal(editedTrello.title, "Trello Licence Kit");
    assert.equal(editedTrello.href, "/practical-skills/trello-licence-kit.html");
    assert.equal(editedTrello.cardLabel, "LICENCE KIT");
    assert.equal(editedTrello.summary, "Keep this summary", "Guide migration keeps a customised summary");

    const storeStart = serverSource.indexOf("async function readPracticalSkillsLibrarySeedFile() {");
    const storeEnd = serverSource.indexOf("\nasync function syncPracticalSkillsKitLibraryCard(", storeStart);
    const buildStart = serverSource.indexOf("function buildPracticalSkillsKitLibraryCard(");
    const buildEnd = serverSource.indexOf("\nasync function getSuggestionRecipients()", buildStart);
    assert.ok(storeStart >= 0 && storeEnd > storeStart && buildStart >= 0 && buildEnd > buildStart, "Persistent library store exists");
    let dbCards = null;
    const queries = [];
    const seedCards = [{ id: "kit-login", title: "Login Kit" }];
    const storeContext = vm.createContext({
        withTypingKitCard,
        withTrelloLicenceKitCard,
        hasDatabase: true,
        PRACTICAL_SKILLS_LIBRARY_FILE: "library.json",
        fs: { promises: {
            readFile: async () => JSON.stringify(seedCards),
            writeFile: async () => { throw new Error("Database mode must not rely on the deploy file"); }
        } },
        normalizePracticalSkillLibraryItem: (card) => card,
        ensurePracticalSkillsKitContentSchema: async () => {},
        encodeURIComponent,
        JSON,
        pool: { query: async (sql, params) => {
            queries.push(sql);
            if (/SELECT cards FROM practical_skills_library_store/.test(sql)) return { rows: dbCards ? [{ cards: structuredClone(dbCards) }] : [] };
            if (/SELECT kit_id, content FROM practical_skills_kit_content/.test(sql)) return { rows: [
                { kit_id: "kit-login", content: { identity: { name: "Login Kit" } } },
                { kit_id: "kit-minecraft", content: { identity: { name: "Minecraft Builder Kit", skillArea: "Application Kits", yearLevel: "Junior DTECH" }, bannerSubtitle: "Build it", theme: { icon: "🧱" } } }
            ] };
            if (/INSERT INTO practical_skills_library_store/.test(sql)) { dbCards = JSON.parse(params[0]); return { rows: [] }; }
            return { rows: [] };
        } }
    });
    vm.runInContext(serverSource.slice(storeStart, storeEnd) + serverSource.slice(buildStart, buildEnd), storeContext);
    const firstRead = await storeContext.readPracticalSkillsLibraryFile();
    assert.deepEqual(firstRead.map((card) => card.id), ["kit-login", "kit-typing", "trello-licence-kit", "kit-minecraft"],
        "First read seeds fixed guide cards and restores missing saved kits");
    assert.equal(firstRead.find((card) => card.id === "kit-minecraft").area, "Application Kits");
    assert.deepEqual(dbCards.map((card) => card.id), ["kit-login", "kit-typing", "trello-licence-kit", "kit-minecraft"],
        "Seeded library is persisted in the database");
    dbCards = [{ id: "kit-login", title: "Login Kit" }];
    const laterRead = await storeContext.readPracticalSkillsLibraryFile();
    assert.deepEqual(laterRead.map((card) => card.id), ["kit-login", "kit-typing", "trello-licence-kit"],
        "Existing libraries receive the guide cards; removed ordinary cards stay removed");
    await storeContext.writePracticalSkillsLibraryFile([{ id: "kit-login", title: "Login Kit" }, { id: "kit-minecraft", title: "Minecraft Builder Kit" }]);
    assert.equal(dbCards.length, 2, "Saving the library writes to the database");

    const staticIndex = serverSource.indexOf("app.use(express.static(__dirname, { dotfiles: \"ignore\" }));");
    const libraryRouteIndex = serverSource.indexOf('app.get("/practical-skills/library.json"');
    assert.ok(libraryRouteIndex >= 0 && libraryRouteIndex < staticIndex, "library.json is served from the persistent store before static files");

    console.log("Kit-to-Licence Library synchronization regressions passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

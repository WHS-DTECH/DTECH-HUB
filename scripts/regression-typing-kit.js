"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { DEFAULT_START_DATE, WEEK_COUNT, PERIOD_COUNT, withTypingKitCard, isMonday, addDays, parseTypingResult, currentWeekStart, certificateUnlockDate, typingCertificateEligible, registerTypingKit } = require("../practical-skills/typing-kit-store");
const typingWeekLabels = require("../practical-skills/typing-week-labels");
const { registerHubAccess } = require("../hub-access");

const resultUrl = "https://www.typingtest.com/result.php?acc=97&nwpm=35&gwpm=36&ncpm=175&gcpm=180&dur=60&time=60&chksum=16988&unit=wpm&kh=998&td=null&err=1&hits=180&textfile=mediumText.txt&mobile=0&TIPS=RSHIFT#goog_game_inter";
const student = "student@school.nz";
const teacher = "teacher@school.nz";
const result = parseTypingResult(resultUrl);

function database() {
    const data = { start: DEFAULT_START_DATE, attempts: [], signatures: [], queries: [], fail: false };
    const pool = { async query(sql, params = []) {
        data.queries.push({ sql, params });
        if (data.fail) throw new Error("Database unavailable");
        if (/CREATE |INSERT INTO typing_kit_settings/.test(sql)) return { rows: [] };
        if (/SELECT start_date/.test(sql)) return { rows: [{ start_date: data.start }] };
        if (/UPDATE typing_kit_settings/.test(sql)) { data.start = params[0]; return { rows: [] }; }
        if (/UPDATE typing_kit_attempts AS attempt/.test(sql)) {
            assert.match(sql, /FROM typing_kit_settings/);
            assert.doesNotMatch(sql, /SET.*(?:result|submitted_at)/);
            const [email, id, previousWeekStart, previousPeriod, weekStart, period] = params;
            const row = data.attempts.find(attempt => attempt.student_email === email && String(attempt.id) === id
                && attempt.week_start === previousWeekStart && attempt.period === previousPeriod);
            if (!row || weekStart < data.start || weekStart > addDays(data.start, 42)) return { rows: [] };
            Object.assign(row, { week_start: weekStart, period });
            return { rows: [row] };
        }
        if (/SELECT \* FROM typing_kit_attempts/.test(sql)) {
            if (Array.isArray(params[0])) return { rows: data.attempts.filter(row => params[0].includes(row.student_email) &&
                row.week_start >= params[1] && row.week_start <= params[2]) };
            const rows = data.attempts.filter((row) => row.student_email === params[0] && (!params[1] || row.submission_id === params[1]));
            return { rows };
        }
        if (/SELECT student_email, week_start, period, signed FROM typing_kit_book_signatures/.test(sql)) {
            return { rows: data.signatures.filter(row => params[0].includes(row.student_email) && row.week_start >= params[1] && row.week_start <= params[2]) };
        }
        if (/INSERT INTO typing_kit_book_signatures/.test(sql)) {
            assert.match(sql, /FROM typing_kit_settings/, "Signature calendar is validated atomically");
            const [email, weekStart, period, signed, teacherEmail] = params;
            if (weekStart < data.start || weekStart > addDays(data.start, 42)) return { rows: [] };
            let row = data.signatures.find(entry => entry.student_email === email && entry.week_start === weekStart && entry.period === period);
            if (!row) { row = { student_email: email, week_start: weekStart, period }; data.signatures.push(row); }
            Object.assign(row, { signed, updated_by_email: teacherEmail });
            return { rows: [{ signed }] };
        }
        if (/INSERT INTO typing_kit_attempts/.test(sql)) {
            assert.match(sql, /FROM typing_kit_settings/, "Calendar membership is checked atomically when writing");
            assert.match(sql, /ON CONFLICT \(student_email, submission_id\) DO NOTHING/);
            const [email, id, weekStart, period, rawResult] = params;
            if (weekStart < data.start || weekStart > addDays(data.start, 42)
                || data.attempts.some((row) => row.student_email === email && row.submission_id === id)) return { rows: [] };
            const row = { id: data.attempts.length + 1, student_email: email, submission_id: id,
                week_start: weekStart, period, result: JSON.parse(rawResult), submitted_at: new Date().toISOString() };
            data.attempts.push(row);
            return { rows: [row] };
        }
        throw new Error(`Unexpected SQL: ${sql}`);
    } };
    return { data, pool };
}

async function fixture(t, options = {}) {
    const db = options.db || database();
    const app = express();
    app.use(express.json());
    if (options.globalAuth) {
        const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
        const start = source.indexOf("async function authenticateRequest(");
        const end = source.indexOf('\nconst { createMinecraftPrerequisite', start);
        const context = vm.createContext({
            effectiveAuthMode: "strict", console,
            extractBearerToken: (req) => String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""),
            verifyGoogleAccessTokenAndExtractIdentity: options.verifyAccessToken,
            verifyGoogleIdTokenAndExtractIdentity: async () => ({ ok: false, error: "Not an ID token" })
        });
        vm.runInContext(source.slice(start, end), context);
        registerHubAccess(app, { pool: db.pool, authenticateRequest: context.authenticateRequest });
    } else app.use((req, res, next) => {
        const verifiedEmail = req.headers["x-test-verified-email"];
        if (verifiedEmail) req.auth_identity = { verified: true, source: "google_id_token", email: verifiedEmail };
        else if (req.headers.authorization) req.auth_identity = { verified: false, source: "none", error: "token_verification_failed" };
        if (options.preview) res.locals.kitPreview = true;
        next();
    });
    registerTypingKit(app, {
        pool: db.pool, hasDatabase: options.hasDatabase !== false,
        normalizeEmail: (value) => String(value || "").toLowerCase(),
        verifyGoogleAccessTokenAndExtractIdentity: options.verifyAccessToken,
        schoolDomain: "school.nz",
        canManagePracticalSchedule: async (email) => email === teacher,
        certificates: options.certificates || null,
        attendanceProvider: options.attendanceProvider,
        requireAdminAccess: (req, res, next) => req.auth_identity?.email === teacher ? next() : res.status(403).json({ error: "Admin access required." }),
        getClassData: async () => ({ students: [{ email: student }], kits: [{ id: "kit-typing" }] }),
        now: options.now || (() => new Date("2026-10-26T01:00:00Z"))
    });
    const server = await new Promise((resolve) => {
        const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    async function call(route = "", { method = "GET", email = student, body, verified = true, claimedEmail = email, bearer = "" } = {}) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${route.startsWith("/api/admin/") ? route : `/api/practical-skills/typing-kit${route}`}`, {
            method, headers: { "Content-Type": "application/json", "x-user-email": claimedEmail,
                ...(verified ? { "x-test-verified-email": email } : {}),
                ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        return { status: response.status, body: response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text(), headers: response.headers };
    }
    return { ...db, call };
}

test("Google popup sign-in can save typing results through the site's real access gate", async (t) => {
    const f = await fixture(t, {
        globalAuth: true,
        verifyAccessToken: async (token) => token === "google-popup-token"
            ? { ok: true, email: student, expiresAt: Date.now() + 60000 }
            : { ok: false, error: "Invalid Google access token" }
    });
    const auth = { verified: false, bearer: "google-popup-token", claimedEmail: teacher };
    assert.equal((await f.call("?attendance=deferred", auth)).status, 200);
    const body = { weekStart: DEFAULT_START_DATE, period: 1, resultUrl, submissionId: randomUUID() };
    const saved = await f.call("/attempts", { ...auth, method: "POST", body });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.attempt.netWpm, 35);
    assert.equal(f.data.attempts[0].student_email, student, "The verified account owns the result, not the email header");
    const reloaded = await f.call("?attendance=deferred", auth);
    assert.equal(reloaded.body.attempts.length, 1);
    for (const [route, method, body] of [
        ["/attempts", "POST", { weekStart: DEFAULT_START_DATE, period: 1, resultUrl, submissionId: randomUUID() }],
        ["/certificate.pdf", "GET", undefined],
        ["/certificate/email", "POST", {}],
        ["/settings", "PUT", { startDate: DEFAULT_START_DATE }]
    ]) {
        assert.notEqual((await f.call(route, { ...auth, method, body })).status, 401, route);
        assert.equal((await f.call(route, { ...auth, bearer: "invalid-token", method, body })).status, 401, route);
        assert.equal((await f.call(route, { ...auth, bearer: "", method, body })).status, 401, route);
    }
    assert.equal((await f.call("/settings", { ...auth, method: "PUT", body: { startDate: DEFAULT_START_DATE } })).status, 403,
        "Student OAuth login must not grant teacher calendar permissions");
});

test("seven Monday weeks, fourteen periods, and safe result-link extraction", () => {
    assert.equal(DEFAULT_START_DATE, "2026-10-26");
    assert.equal(WEEK_COUNT * PERIOD_COUNT, 14);
    assert.equal(addDays(DEFAULT_START_DATE, 48), "2026-12-13");
    assert.equal(isMonday("2026-10-26"), true);
    for (const value of ["2026-10-27", "2026-02-30", "2026-2-02", null]) assert.equal(isMonday(value), false);
    assert.equal(isMonday(addDays("2100-12-27", 42)), true, "A permitted start date can have weeks in the following year");
    assert.equal(result.netWpm, 35);
    assert.equal(result.grossWpm, 36);
    assert.equal(result.accuracy, 97);
    assert.equal(result.durationSeconds, 60);
    assert.doesNotMatch(result.sourceUrl, /TIPS|goog_game/);
    assert.equal(parseTypingResult(resultUrl.replace("www.typingtest.com", "typingtest.com")).netWpm, 35);
    for (const bad of [
        "not a URL", "https://www.typingtest.com/", resultUrl.replace("https:", "http:"),
        resultUrl.replace("www.typingtest.com", "typingtest.com.example.org"),
        resultUrl.replace("www.typingtest.com", "user@www.typingtest.com"),
        resultUrl.replace("www.typingtest.com", "www.typingtest.com:444"),
        resultUrl.replace("acc=97", "acc=101"), resultUrl.replace("acc=97", "acc="),
        resultUrl.replace("nwpm=35", "nwpm=-35"), resultUrl.replace("nwpm=35", "nwpm=37"),
        resultUrl.replace("nwpm=35", "nwpm=NaN"), resultUrl.replace("dur=60", "dur=0"),
        resultUrl.replace("time=60", "time=0"), resultUrl.replace("unit=wpm", "unit=cpm"),
        resultUrl.replace("acc=97", "acc=97&acc=50"), resultUrl.replace("acc=97&", ""),
        resultUrl.replace("hits=180", "hits=180&hits=100")
    ]) assert.throws(() => parseTypingResult(bad), Error, bad);
    assert.equal(parseTypingResult(resultUrl.replace("acc=97", "acc=0").replace("nwpm=35", "nwpm=0")).netWpm, 0, "A zero score remains a valid result");
});

test("outside-HUB results with shorter or longer durations can be saved and reloaded", async t => {
    const f = await fixture(t);
    for (const seconds of [30, 120]) {
        const url = resultUrl.replace("dur=60", `dur=${seconds}`).replace("time=60", `time=${seconds}`);
        const saved = await f.call("/attempts", { method: "POST", body: {
            weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl: url
        } });
        assert.equal(saved.status, 201);
        assert.equal(saved.body.attempt.durationSeconds, seconds);
        assert.equal(saved.body.attempt.netWpm, 35);
        assert.equal(saved.body.attempt.accuracy, 97);
    }
    assert.deepEqual((await f.call("?attendance=deferred")).body.attempts.map(attempt => attempt.durationSeconds), [30, 120]);
});

test("term week labels follow dates, with an explicit log-week fallback outside the known calendar", () => {
    assert.equal(typingWeekLabels.label("2026-10-12", 1), "Term Week 1");
    assert.equal(typingWeekLabels.label("2026-11-23", 5), "Term Week 7");
    assert.equal(typingWeekLabels.label("2026-12-07", 7), "Term Week 9");
    assert.equal(typingWeekLabels.label("2026-12-14", 1), "Log Week 1");
    assert.equal(typingWeekLabels.label("2026-10-13", 1), "Log Week 1");
    assert.equal(typingWeekLabels.range("2026-11-23", 5, "2026-12-07", 7), "Term Weeks 7-9");
    assert.equal(typingWeekLabels.range("2026-12-07", 1, "2026-12-28", 4), "Log Weeks 1-4");
});

test("teacher weekly reads and book signatures are independent of typing and certificates", async t => {
    t.mock.method(console, "error", () => {});
    let certificateCalls = 0;
    const f = await fixture(t, { certificates: { get: () => { certificateCalls++; } },
        attendanceProvider: async () => ({ active: true, status: "available", weeks: [] }) });
    f.data.attempts.push({ id: 1, student_email: student, week_start: DEFAULT_START_DATE, period: 1,
        result, submission_id: randomUUID(), submitted_at: "2026-10-27T00:00:00Z" });
    const readRoute = `/api/admin/typing-kit-results?emails=${encodeURIComponent(student)}`;
    const saveRoute = "/api/admin/typing-kit-book-signature";
    assert.equal((await f.call(readRoute)).status, 403);
    assert.equal((await f.call(saveRoute, { method: "PUT", body: { email: student, weekStart: DEFAULT_START_DATE, period: 1, signed: true } })).status, 403);
    const review = await f.call(readRoute, { email: teacher });
    assert.equal(review.status, 200);
    assert.equal(review.body.students[0].attempts[0].netWpm, 35);
    assert.equal(review.body.students[0].weeklyProgress.weeks.length, 7);
    const deferred = await f.call(readRoute + "&attendance=deferred", { email: teacher });
    assert.equal(deferred.status, 200);
    assert.equal(deferred.body.students[0].weeklyProgress.sourceStatus, "loading");
    assert.equal(deferred.body.students[0].attempts[0].netWpm, 35);
    assert.match(review.headers.get("cache-control"), /no-store/);
    const before = JSON.stringify(f.data.attempts);
    for (const period of [1, 2]) {
        assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT",
            body: { email: student, weekStart: DEFAULT_START_DATE, period, signed: true } })).body.signed, true);
    }
    assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT",
        body: { email: student, weekStart: DEFAULT_START_DATE, period: 1, signed: false } })).body.signed, false);
    assert.deepEqual(f.data.signatures.map(row => [row.period, row.signed, row.updated_by_email]), [[1, false, teacher], [2, true, teacher]]);
    const reread = await f.call(readRoute, { email: teacher });
    assert.deepEqual(reread.body.students[0].signatures, [
        { weekStart: DEFAULT_START_DATE, period: 1, signed: false }, { weekStart: DEFAULT_START_DATE, period: 2, signed: true }
    ]);
    assert.equal(JSON.stringify(f.data.attempts), before);
    assert.equal(certificateCalls, 0, "Teacher reads and signatures never issue/email certificates");
    for (const body of [
        { email: student, weekStart: DEFAULT_START_DATE, period: 3, signed: true },
        { email: student, weekStart: "2026-10-27", period: 1, signed: true },
        { email: student, weekStart: DEFAULT_START_DATE, period: 1, signed: "true" }
    ]) assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT", body })).status, 400);
    assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT",
        body: { email: "unknown@school.nz", weekStart: DEFAULT_START_DATE, period: 1, signed: true } })).status, 404);
    assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT",
        body: { email: student, weekStart: addDays(DEFAULT_START_DATE, 49), period: 1, signed: true } })).status, 409);
    assert.equal((await f.call("/api/admin/typing-kit-results?emails=unknown@school.nz", { email: teacher })).status, 404);
    assert.equal((await f.call("/api/admin/typing-kit-results?emails=bad", { email: teacher })).status, 400);
    f.data.fail = true;
    assert.equal((await f.call(readRoute, { email: teacher })).status, 500);
    assert.equal((await f.call(saveRoute, { email: teacher, method: "PUT",
        body: { email: student, weekStart: DEFAULT_START_DATE, period: 1, signed: true } })).status, 503);
});

test("Typing Kit is discoverable in existing and seeded libraries without duplicates", () => {
    const cards = withTypingKitCard([{ id: "kit-login" }]);
    assert.equal(cards.length, 2);
    assert.equal(cards[1].title, "Typing Kit");
    assert.equal(cards[1].cardLabel, "LICENCE KIT");
    assert.match(cards[1].href, /typing-kit\.html$/);
    assert.equal(withTypingKitCard(cards).length, 2);
    assert.equal(withTypingKitCard([{ id: "kit-typing", href: "/wrong" }])[0].href, cards[1].href);
    const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    assert.match(source, /return withTypingKitCard\(parsed/);
    assert.match(source, /return withTypingKitCard\(stored/);
    assert.match(source, /candidate !== "kit-typing"/);
});

test("school identity, staff settings, input validation and explicit database failures", async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const { call, data } = await fixture(t);
    assert.equal((await call("", { email: "" })).status, 401);
    assert.equal((await call("", { email: "other@example.org" })).status, 401);
    const initial = await call();
    assert.equal(initial.body.startDate, DEFAULT_START_DATE);
    assert.equal(initial.body.weekCount, 7);
    assert.equal(initial.body.periodsPerWeek, 2);
    assert.equal(initial.body.canManage, false);
    assert.equal(initial.headers.get("cache-control"), "no-store");
    assert.equal((await call("", { email: teacher })).body.canManage, true);
    assert.equal((await call("/settings", { method: "PUT", body: { startDate: DEFAULT_START_DATE } })).status, 403);
    assert.equal((await call("/settings", { method: "PUT", email: teacher, body: { startDate: "2026-10-27" } })).status, 400);
    assert.equal((await call("/settings", { method: "PUT", email: teacher, body: { startDate: "1999-12-27" } })).status, 400);
    for (const body of [
        { weekStart: DEFAULT_START_DATE, period: 3, submissionId: randomUUID(), resultUrl },
        { weekStart: "2026-10-27", period: 1, submissionId: randomUUID(), resultUrl },
        { weekStart: DEFAULT_START_DATE, period: 1, submissionId: "bad", resultUrl },
        { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl: "https://example.org" }
    ]) assert.equal((await call("/attempts", { method: "POST", body })).status, 400);
    data.fail = true;
    assert.equal((await call()).status, 500);
    const noStorage = await fixture(t, { hasDatabase: false });
    assert.equal((await noStorage.call()).status, 503);
    const write = await noStorage.call("/attempts", { method: "POST", body: { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl } });
    assert.equal(write.status, 503);
    assert.match(write.body.error, /database storage/);
    assert.equal(noStorage.data.attempts.length, 0);
    assert.equal(errors.mock.calls.length, 3, "Database errors are logged as well as surfaced to the student");
});

test("all Typing Kit endpoints require verified Google identity and ignore spoofed email claims", async (t) => {
    const { call, data } = await fixture(t);
    const cases = [
        ["", { method: "GET" }],
        ["/attempts", { method: "POST", body: { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl } }],
        ["/settings", { method: "PUT", body: { startDate: "2026-11-02" } }]
    ];
    for (const [route, options] of cases) {
        for (const email of [student, teacher]) {
            const denied = await call(route, { ...options, email, verified: false });
            assert.equal(denied.status, 401, "An email header alone must never authenticate");
            assert.match(denied.body.error, /verified Google sign-in/);
            assert.equal(denied.headers.get("cache-control"), "no-store");
            assert.equal((await call(route, { ...options, email, verified: false, bearer: "invalid-or-expired" })).status, 401);
        }
    }
    assert.equal(data.queries.length, 0, "Reject unverified requests before any database access");
    const snapshot = await call("", { email: student, claimedEmail: teacher });
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.body.canManage, false, "A student cannot become staff via an email header");
    assert.equal((await call("/settings", { method: "PUT", email: student, claimedEmail: teacher,
        body: { startDate: "2026-11-02" } })).status, 403);
    await call("/attempts", { method: "POST", email: student, claimedEmail: teacher,
        body: { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl } });
    assert.equal(data.attempts[0].student_email, student, "Results belong only to the verified Google account");
    assert.equal((await call("", { email: teacher, claimedEmail: student })).body.attempts.length, 0);
    assert.equal((await call("/settings", { method: "PUT", email: teacher, claimedEmail: student,
        body: { startDate: "2026-11-02" } })).status, 200, "Verified staff can still manage the calendar");
});

test("Google-validated OAuth identities work without trusting header emails", async (t) => {
    const { call, data } = await fixture(t, {
        verifyAccessToken: async (token) => token === "google-validated-token"
            ? { ok: true, email: student } : { ok: false }
    });
    const options = { verified: false, bearer: "google-validated-token", claimedEmail: teacher };
    assert.equal((await call("", options)).status, 200);
    assert.equal((await call("", options)).body.canManage, false);
    assert.equal((await call("/settings", { ...options, method: "PUT", body: { startDate: DEFAULT_START_DATE } })).status, 403);
    assert.equal((await call("/attempts", { ...options, method: "POST",
        body: { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl } })).status, 201);
    assert.equal(data.attempts[0].student_email, student);
    assert.equal((await call("", { ...options, bearer: "untrusted-token" })).status, 401);
});

test("OAuth verification requires this app's audience, a live token and a Google-verified school email", async () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    const start = source.indexOf("async function verifyGoogleAccessTokenAndExtractIdentity(");
    const end = source.indexOf("\nfunction getRequestUserEmail(", start);
    let info = { aud: "our-client", expiry_date: Date.now() + 60000 };
    let profile = { email: student, email_verified: true };
    let fail = false;
    const context = vm.createContext({
        googleAuthClient: { getTokenInfo: async () => { if (fail) throw new Error("Invalid token"); return info; } },
        GOOGLE_ID_TOKEN_AUDIENCES: ["our-client"], Date, Number, String, AbortSignal,
        normalizeEmail: (value) => String(value || "").toLowerCase(),
        isSchoolEmail: (email) => email.endsWith("@school.nz"),
        fetch: async () => ({ ok: true, json: async () => profile })
    });
    vm.runInContext(source.slice(start, end), context);
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).email, student);
    info = { aud: "another-app", expiry_date: Date.now() + 60000 };
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).ok, false);
    info = { aud: "our-client", expiry_date: Date.now() - 1 };
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).ok, false);
    info = { aud: "our-client", expiry_date: Date.now() + 60000 };
    profile = { email: teacher, email_verified: false };
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).ok, false);
    profile = { email: "other@example.org", email_verified: true };
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).ok, false);
    fail = true;
    assert.equal((await context.verifyGoogleAccessTokenAndExtractIdentity("token")).ok, false);
});

test("all attempts retained, identity isolated, retries idempotent, dated history survives calendar changes and module reload", async (t) => {
    const db = database();
    let clock = new Date("2026-10-26T01:00:00Z");
    const { call } = await fixture(t, { db, now: () => clock });
    const first = { weekStart: DEFAULT_START_DATE, period: 1, submissionId: randomUUID(), resultUrl };
    const saved = await call("/attempts", { method: "POST", body: first });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.attempt.netWpm, 35);
    assert.ok(saved.body.attempt.submittedAt);
    const retry = await call("/attempts", { method: "POST", body: first });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.attempt.id, saved.body.attempt.id);
    const concurrent = { ...first, period: 2, submissionId: randomUUID() };
    const concurrentWrites = await Promise.all([
        call("/attempts", { method: "POST", body: concurrent }),
        call("/attempts", { method: "POST", body: concurrent })
    ]);
    assert.equal(concurrentWrites[0].body.attempt.id, concurrentWrites[1].body.attempt.id, "Concurrent retries save only one attempt");
    assert.equal((await call("/attempts", { method: "POST", body: { ...first, period: 2 } })).status, 409);
    assert.equal((await call("/attempts", { method: "POST", body: { ...first, resultUrl: resultUrl.replace("nwpm=35", "nwpm=34") } })).status, 409);
    assert.equal((await call("/attempts", { method: "POST", body: { ...first, submissionId: randomUUID() } })).status, 201, "An explicit new attempt is retained");
    assert.equal((await call()).body.attempts.length, 3);
    assert.equal((await call("", { email: "another@school.nz" })).body.attempts.length, 0);
    assert.equal((await call("/attempts", { method: "POST", body: { ...first, weekStart: "2026-12-14", submissionId: randomUUID() } })).status, 409);
    const last = { ...first, weekStart: "2026-12-07", period: 2, submissionId: randomUUID() };
    clock = new Date("2026-12-07T01:00:00Z");
    assert.equal((await call("/attempts", { method: "POST", body: last })).status, 201);
    assert.equal((await call("/settings", { method: "PUT", email: teacher, body: { startDate: "2027-02-01" } })).status, 200);
    assert.equal((await call("/attempts", { method: "POST", body: first })).status, 200, "Retry can recover a saved attempt after schedule changes");
    const after = (await call()).body;
    assert.equal(after.startDate, "2027-02-01");
    assert.equal(after.attempts.length, 4);
    assert.equal(after.attempts[0].weekStart, DEFAULT_START_DATE, "Changing dates never relabels existing attempts");
    const restarted = await fixture(t, { db });
    assert.equal((await restarted.call()).body.attempts.length, 4);
    assert.equal((await restarted.call()).body.startDate, "2027-02-01");
    assert.equal(db.data.queries.some(({ sql }) => /DELETE|certificate|practical_skills_progress/.test(sql)), false);
});

function frontend({ search = "", snapshot, deferred, fetchSource, failFirstPost = false } = {}) {
    const nodes = new Map();
    const events = {};
    const requests = [];
    let auth = JSON.stringify({ expiresAt: Date.now() + 60000, profile: { email: student }, idToken: "test-token" });
    function node() {
        const handlers = {};
        const button = { disabled: false };
        const input = { value: "", disabled: false };
        return { innerHTML: "", textContent: "", hidden: false, disabled: false, value: "",
            classList: { toggle() {} }, handlers, addEventListener(name, callback) { handlers[name] = callback; },
            querySelector: (selector) => selector === "button" ? button : input,
            querySelectorAll: () => [button, input], scrollIntoView() {} };
    }
    const get = (id) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
    const base = snapshot || { startDate: DEFAULT_START_DATE, canManage: false, attempts: [] };
    const context = vm.createContext({
        document: { hidden: false, getElementById: get, querySelector: () => node(),
            addEventListener(name, callback) { events[name] = callback; } },
        window: { TypingWeekLabels: typingWeekLabels, location: { search }, addEventListener(name, callback) { events[name] = callback; } },
        localStorage: { getItem: () => auth }, sessionStorage: { getItem: () => null },
        crypto: { randomUUID }, URLSearchParams, Intl, Date, AbortSignal,
        fetch: async (url, options) => {
            requests.push({ url, options });
            if (fetchSource) {
                const response = await fetchSource(url, options);
                const json = response.json;
                return { ...response, json: async () => ({ currentWeekStart: DEFAULT_START_DATE, ...await json() }) };
            }
            if (deferred) return new Promise((resolve) => { deferred.resolve = resolve; });
            if (options.method === "POST" && failFirstPost) {
                failFirstPost = false;
                throw new Error("Network connection lost");
            }
            const attempt = options.method === "POST" ? { id: String(requests.length), ...result,
                weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T01:00:00Z" } : null;
            return { ok: true, json: async () => attempt ? { attempt } : { currentWeekStart: DEFAULT_START_DATE, ...structuredClone(base) } };
        }
    });
    const source = fs.readFileSync(path.join(__dirname, "..", "practical-skills", "typing-kit.js"), "utf8");
    vm.runInContext(source, context);
    return { nodes, get, events, requests, signOut() { auth = null; events["hub-auth-state-changed"](); } };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("deferred student log responds within one second without waiting for Planner or issuing a certificate", { timeout: 3000 }, async (t) => {
    let attendanceCalls = 0;
    let release, started;
    const waiting = new Promise(resolve => { release = resolve; });
    const called = new Promise(resolve => { started = resolve; });
    t.after(() => release({ active: true, status: "available", weeks: [] }));
    const certificates = certificateMock();
    const f = await fixture(t, { certificates: certificates.api, attendanceProvider: async () => {
        attendanceCalls++;
        started();
        return waiting;
    } });
    await f.call("/attempts", { method: "POST", body: {
        weekStart: DEFAULT_START_DATE, period: 1, resultUrl, submissionId: randomUUID()
    } });
    const begin = performance.now();
    const fast = await f.call("?attendance=deferred");
    assert.ok(performance.now() - begin < 1000, "Saved log must not wait for the 45-second attendance timeout");
    assert.equal(fast.status, 200);
    assert.equal(fast.body.attempts.length, 1);
    assert.equal(fast.body.weeklyProgress.sourceStatus, "loading");
    assert.equal(fast.body.weeklyProgress.excusedWeeks, 0);
    assert.equal(fast.body.certificate, null);
    assert.equal(attendanceCalls, 0);
    assert.equal(certificates.calls.get.length, 0);
    const full = f.call();
    await called;
    release({ active: true, status: "available", weeks: [] });
    assert.equal((await full).body.weeklyProgress.sourceStatus, "available");
    assert.equal(attendanceCalls, 1);
    assert.equal(certificates.calls.get.length, 1);
    assert.equal((await f.call("?attendance=deferred", { verified: false })).status, 401);
});

function loadingSnapshot() {
    const { weeklyTypingProgress } = require("../practical-skills/typing-attendance");
    return { startDate: DEFAULT_START_DATE, attempts: [], canManage: false, certificate: null,
        certificateUnlockDate: "2026-12-11",
        weeklyProgress: weeklyTypingProgress(DEFAULT_START_DATE, [], { active: true, status: "loading", weeks: [] }, "2026-12-12") };
}

test("daily log is usable before attendance returns; background refresh preserves form, launch and newly saved results", async () => {
    let release;
    const base = loadingSnapshot();
    base.currentWeekStart = "2026-11-23";
    const ui = frontend({ search: "?week=2026-11-23&period=1", fetchSource: async (url, options) => {
        if (url.endsWith("?attendance=deferred")) return { ok: true, json: async () => structuredClone(base) };
        if (options.method === "POST") return { ok: true, json: async () => ({ attempt: {
            id: "1", ...result, weekStart: "2026-11-23", period: 1, submittedAt: "2026-11-23T01:00:00Z"
        } }) };
        return new Promise(resolve => { release = resolve; });
    } });
    await settle();
    assert.equal(ui.requests.length, 2);
    assert.match(ui.get("typing-content").innerHTML, /typing-result-form/);
    assert.match(ui.get("typing-content").innerHTML, /Checking attendance/);
    assert.equal(ui.get("typing-identity-verification").hidden, true);
    ui.get("typing-launch-easy").handlers.click();
    ui.get("typing-result-url").value = resultUrl;
    const form = ui.get("typing-result-form");
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    ui.get("typing-launch-easy").handlers.click();
    ui.get("typing-result-url").value = "another link being entered";
    const html = ui.get("typing-content").innerHTML;
    const completed = structuredClone(base);
    completed.weeklyProgress.sourceStatus = "available";
    release({ ok: true, json: async () => completed });
    await settle();
    assert.equal(ui.get("typing-content").innerHTML, html, "Background refresh must not replace the daily form or scorecard");
    assert.equal(ui.get("typing-result-url").value, "another link being entered");
    assert.match(ui.get("typing-attendance-2026-11-23").innerHTML, /Weekly typing requirement met/);
    assert.match(ui.get("typing-status").textContent, /Result saved/);
    ui.events.focus();
    assert.match(ui.get("typing-return-prompt").textContent, /Finished your test/);
});

test("background failure leaves the log usable with an explicit warning; sign-out ignores late details", async () => {
    for (const signOut of [false, true]) {
        let reject;
        const ui = frontend({ fetchSource: async (url) => {
            if (url.endsWith("?attendance=deferred")) return { ok: true, json: async () => loadingSnapshot() };
            return new Promise((resolve, fail) => { reject = fail; });
        } });
        await settle();
        const html = ui.get("typing-content").innerHTML;
        if (signOut) ui.signOut();
        reject(new Error("Planner connection lost"));
        await settle();
        if (signOut) {
            assert.equal(ui.get("typing-content").innerHTML, "");
            assert.match(ui.get("typing-status").textContent, /Sign in/);
        } else {
            assert.equal(ui.get("typing-content").innerHTML, html);
            assert.match(ui.get("typing-weekly-rules").innerHTML, /Planner connection lost/);
            assert.match(ui.get(`typing-attendance-${DEFAULT_START_DATE}`).innerHTML, /typing log is still available/);
            assert.equal(ui.get("typing-identity-verification").hidden, true);
        }
    }
});

test("background certificate updates the dashboard without replacing its calendar form", async () => {
    const base = loadingSnapshot();
    base.canManage = true;
    let release;
    const ui = frontend({ fetchSource: async (url) => {
        if (url.endsWith("?attendance=deferred")) return { ok: true, json: async () => structuredClone(base) };
        return new Promise(resolve => { release = resolve; });
    } });
    await settle();
    const html = ui.get("typing-content").innerHTML;
    ui.get("typing-start-date").value = "2027-02-01";
    const details = structuredClone(base);
    details.weeklyProgress.sourceStatus = "available";
    details.certificate = { studentName: "Synthetic Student", detailText: "Seven-week log", issuer: "School" };
    details.certificateEmailed = true;
    release({ ok: true, json: async () => details });
    await settle();
    assert.equal(ui.get("typing-content").innerHTML, html);
    assert.equal(ui.get("typing-start-date").value, "2027-02-01");
    assert.equal(ui.get("worksheet-certificate").hidden, false);
    assert.equal(ui.get("certificate-student-name").textContent, "Synthetic Student");
    assert.match(ui.get("typing-certificate-notice").innerHTML, /Certificate issued/);
    assert.match(ui.get("certificate-status").textContent, /emailed/);
});

test("log request has a bounded timeout and offers retry; only authentication errors request verification", async () => {
    for (const kind of ["timeout", "auth"]) {
        const ui = frontend({ fetchSource: async (url, options) => {
            assert.ok(options.signal instanceof AbortSignal);
            if (kind === "timeout") throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
            return { ok: false, status: 401, json: async () => ({ error: "Verify your school Google account." }) };
        } });
        await settle();
        assert.equal(ui.get("typing-retry").hidden, false);
        assert.equal(ui.get("typing-identity-verification").hidden, kind !== "auth");
        assert.match(ui.get("typing-status").textContent, kind === "timeout" ? /took too long/ : /Verify your school/);
    }
});

test("dashboard highlights only the current week and disables other weeks", async () => {
    const ui = frontend();
    await settle();
    const html = ui.get("typing-content").innerHTML;
    assert.equal((html.match(/class="typing-week /g) || []).length, 7);
    assert.equal((html.match(/class="typing-week is-current"/g) || []).length, 1);
    assert.equal((html.match(/Open daily record/g) || []).length, 2);
    assert.equal((html.match(/type="button" disabled>Week locked/g) || []).length, 12);
    assert.match(html, /Current week - save your results here/);
    assert.match(html, /26 Oct 2026/);
    assert.match(html, /13 Dec 2026/);
    assert.deepEqual([...html.matchAll(/<h3>(Term Week \d+)<\/h3>/g)].map(match => match[1]),
        ["Term Week 3", "Term Week 4", "Term Week 5", "Term Week 6", "Term Week 7", "Term Week 8", "Term Week 9"]);
    assert.match(html, /0 \/ 14 session records started/);
    assert.match(html, /<h4>Session 1<\/h4>/);
    assert.match(html, /<h4>Session 2<\/h4>/);
    assert.match(html, /aria-label="Open Term Week 3 Session 1 daily record"/);
    assert.equal(ui.get("typing-identity-verification").hidden, true);
    assert.doesNotMatch(html, /href="[^"]*week=2026-12-07/);
    assert.doesNotMatch(html, /typing-settings-form|Certificate issued|certificate unlocks|Mark Complete/);
    assert.equal(ui.requests[0].options.headers.Authorization, "Bearer test-token");
});

test("current-week saving uses the NZ Monday boundary and rejects stale daily URLs", async t => {
    let clock = new Date("2026-12-06T10:59:59Z");
    const f = await fixture(t, { now: () => clock });
    const save = (weekStart, submissionId = randomUUID()) => f.call("/attempts", {
        method: "POST", body: { weekStart, period: 2, submissionId, resultUrl }
    });
    assert.equal(currentWeekStart(clock), "2026-11-30", "Sunday in NZ");
    assert.equal((await f.call("?attendance=deferred")).body.currentWeekStart, "2026-11-30");
    const id = randomUUID();
    assert.equal((await save("2026-11-30", id)).status, 201);
    for (const week of ["2026-11-23", "2026-12-07"]) {
        const rejected = await save(week);
        assert.equal(rejected.status, 409);
        assert.match(rejected.body.error, /current New Zealand week/);
    }
    clock = new Date("2026-12-06T11:00:00Z");
    assert.equal(currentWeekStart(clock), "2026-12-07", "Monday in NZ while still Sunday UTC");
    assert.equal((await save("2026-11-30")).status, 409, "A tab left open over midnight cannot write to last week");
    assert.equal((await save("2026-11-30", id)).status, 200, "Retry recovers a result saved before midnight without duplicating it");
    assert.equal((await save("2026-12-07")).status, 201);
    clock = new Date("2026-12-14T01:00:00Z");
    assert.equal((await save("2026-12-14")).status, 409, "The current week must also belong to the configured calendar");
    clock = new Date("2026-10-19T01:00:00Z");
    assert.equal((await save("2026-10-19")).status, 409, "No writes before the configured calendar");
    assert.equal(f.data.attempts.length, 2);
});

test("past and future daily URLs show saved records but no entry form or test launch", async () => {
    for (const weekStart of ["2026-11-30", "2026-12-14"]) {
        const ui = frontend({ search: `?week=${weekStart}&period=1`, snapshot: {
            startDate: "2026-11-02", currentWeekStart: "2026-12-07", canManage: false,
            attempts: [{ ...result, weekStart, period: 1, submittedAt: "2026-12-04T01:09:22Z" }]
        } });
        await settle();
        const html = ui.get("typing-content").innerHTML;
        assert.match(html, /read-only/);
        assert.match(html, /Latest saved result/);
        assert.doesNotMatch(html, /id="typing-result-form"|id="typing-launch-easy"/);
    }
});

test("only teachers can relocate one saved result without changing evidence or signatures", async t => {
    const f = await fixture(t, { now: () => new Date("2026-12-07T01:00:00Z") });
    const attempt = { id: 12, student_email: student, submission_id: randomUUID(),
        week_start: "2026-12-07", period: 1, submitted_at: "2026-12-04T01:09:22Z", result: { ...result } };
    f.data.attempts.push(attempt, { ...attempt, id: 13, submission_id: randomUUID() });
    f.data.signatures.push({ student_email: student, week_start: "2026-12-07", period: 1, signed: true });
    const before = structuredClone(f.data);
    const body = { email: student, attemptId: "12", previousWeekStart: "2026-12-07", previousPeriod: 1,
        weekStart: "2026-11-30", period: 2 };
    const move = (overrides = {}, email = teacher) => f.call("/api/admin/typing-kit-attempt-location", {
        method: "PUT", email, body: { ...body, ...overrides }
    });
    assert.equal((await move({}, student)).status, 403);
    assert.equal((await move({ email: "other@school.nz" })).status, 404);
    assert.equal((await move({ period: 3 })).status, 400);
    assert.equal((await move({ weekStart: "2026-11-29" })).status, 400);
    assert.equal((await move({ weekStart: "2026-12-14" })).status, 409);
    const moved = await move();
    assert.equal(moved.status, 200);
    assert.equal(moved.body.attempt.weekStart, "2026-11-30");
    assert.equal(moved.body.attempt.period, 2);
    assert.deepEqual(attempt.result, before.attempts[0].result);
    assert.equal(attempt.submitted_at, before.attempts[0].submitted_at);
    assert.equal(attempt.submission_id, before.attempts[0].submission_id);
    assert.deepEqual(f.data.attempts[1], before.attempts[1]);
    assert.deepEqual(f.data.signatures, before.signatures);
    assert.equal((await move()).status, 409, "Stale correction cannot overwrite a newer location");
});

test("saved result shows a fourth date circle using the saved timestamp in New Zealand time", async () => {
    const ui = frontend({ search: "?week=2026-10-26&period=1", snapshot: {
        startDate: DEFAULT_START_DATE, canManage: false, attempts: [
            { ...result, weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T12:30:00Z" }
        ]
    } });
    await settle();
    const html = ui.get("typing-content").innerHTML;
    assert.match(html, /typing-metric-date/);
    assert.match(html, /<dt>Date saved<\/dt>/);
    assert.match(html, /datetime="2026-10-26T12:30:00Z">27 Oct 2026<\/time>/);
    assert.equal((html.match(/class="typing-metric typing-metric-/g) || []).length, 4);
    assert.match(html, /When your result was saved/);
    assert.doesNotMatch(html, /<dt>Test date<\/dt>/);
});

test("outside-HUB results need no launch button and the scorecard displays the saved duration", async () => {
    const short = { ...result, durationSeconds: 30 };
    const ui = frontend({ search: "?week=2026-10-26&period=1", fetchSource: async (_url, options) => ({
        ok: true, json: async () => options.method === "POST" ? { attempt: {
            id: "1", ...short, weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T01:00:00Z"
        } } : { startDate: DEFAULT_START_DATE, canManage: false, attempts: [] }
    }) });
    await settle();
    assert.match(ui.get("typing-content").innerHTML, /Any test duration is accepted/);
    ui.get("typing-result-url").value = resultUrl.replace("dur=60", "dur=30").replace("time=60", "time=30");
    const form = ui.get("typing-result-form");
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    assert.match(ui.get("typing-status").textContent, /Result saved/);
    assert.match(ui.get("typing-content").innerHTML, /30-second test/);
    assert.doesNotMatch(ui.get("typing-content").innerHTML, /1-minute test/);
});

test("paused teacher typing preview displays the log but disables submission and calendar controls", async () => {
    for (const search of ["", "?week=2026-10-26&period=1"]) {
        const ui = frontend({ search, snapshot: { startDate: DEFAULT_START_DATE, canManage: true, attempts: [], readOnly: true } });
        await settle();
        assert.match(ui.get("typing-status").textContent, /Teacher preview.*Not Live/);
        const controls = ui.get("typing-content").querySelectorAll();
        assert.ok(controls.every((control) => control.disabled));
        assert.equal(ui.requests.length, 1);
        assert.equal(ui.get("typing-identity-verification").hidden, true);
    }
});

test("daily page saves before asking for book copying, keeps repeated attempts, and prompts only after launch", async () => {
    const ui = frontend({ search: "?week=2026-10-26&period=1" });
    await settle();
    assert.match(ui.get("typing-content").innerHTML, /Daily record details/);
    assert.doesNotMatch(ui.get("typing-content").innerHTML, /Latest saved result/);
    ui.events.focus();
    assert.equal(ui.get("typing-return-prompt").textContent, "");
    ui.get("typing-launch-easy").handlers.click();
    ui.events.focus();
    assert.match(ui.get("typing-return-prompt").textContent, /Finished your test\?/);
    ui.get("typing-result-url").value = resultUrl;
    const form = ui.get("typing-result-form");
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    assert.match(ui.get("typing-status").textContent, /Result saved: 35 WPM, 97% accuracy/);
    assert.match(ui.get("typing-content").innerHTML, /Now copy this result into your exercise book/);
    assert.match(ui.get("typing-content").innerHTML, /35<\/td>/);
    ui.get("typing-result-url").value = resultUrl;
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    const postBodies = ui.requests.filter(({ options }) => options.method === "POST").map(({ options }) => JSON.parse(options.body));
    assert.equal(postBodies.length, 2);
    assert.notEqual(postBodies[0].submissionId, postBodies[1].submissionId);
    assert.equal((ui.get("typing-content").innerHTML.match(/Results link \(new tab\)/g) || []).length, 2);
});

test("a rejected save exposes Google verification without discarding the result link", async () => {
    const ui = frontend({ search: "?week=2026-10-26&period=1", fetchSource: async (_url, options) =>
        options.method === "POST"
            ? { ok: false, status: 401, json: async () => ({ error: "Sign in with your school account to access DTECH-HUB." }) }
            : { ok: true, json: async () => ({ startDate: DEFAULT_START_DATE, canManage: false, attempts: [] }) }
    });
    await settle();
    ui.get("typing-result-url").value = resultUrl;
    const form = ui.get("typing-result-form");
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    assert.equal(ui.get("typing-result-url").value, resultUrl);
    assert.equal(ui.get("typing-result-url").disabled, false);
    assert.equal(ui.get("typing-identity-verification").hidden, false);
    assert.match(ui.get("typing-status").textContent, /Sign in/);
});
test("latest scorecard shows saved gross speed, accuracy and net speed with an exercise-book record", async () => {
    for (const saved of [
        { grossWpm: 37, accuracy: 97, netWpm: 36 },
        { grossWpm: 0, accuracy: 0, netWpm: 0 },
        { grossWpm: 123.5, accuracy: 98.5, netWpm: 121.6 }
    ]) {
        const ui = frontend({ search: "?week=2026-10-26&period=1", snapshot: {
            startDate: DEFAULT_START_DATE, canManage: false, attempts: [
                { ...result, netWpm: 200, weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T00:00:00Z" },
                { ...result, ...saved, weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T01:00:00Z" }
            ]
        } });
        await settle();
        const html = ui.get("typing-content").innerHTML;
        assert.match(html, /<dl class="typing-scoreboard">/);
        assert.equal((html.match(/class="typing-score-value"/g) || []).length, 3);
        assert.ok(html.includes(`class="typing-score-value">${saved.grossWpm}</span>`));
        assert.ok(html.includes(`class="typing-score-value">${saved.accuracy}<span`));
        assert.ok(html.includes(`class="typing-score-value">${saved.netWpm}</span>`));
        assert.ok(html.includes(`Net speed: <b>${saved.netWpm} WPM</b>`));
        assert.ok(html.includes(`Accuracy: <b>${saved.accuracy}%</b>`));
        assert.match(html, /Term Week 3.*Session 1<\/b>.*Week of 26 Oct 2026/);
        assert.match(html, /Then show your teacher/);
        assert.match(html, /ask them to sign your exercise book/);
        assert.match(html, /200<\/td>/, "Earlier attempts remain in the history");
        assert.doesNotMatch(html, /typos|personal best|new record/i);
    }
});

test("three coloured difficulty buttons directly launch one-minute tests and retain return prompts", async () => {
    const files = { easy: "easyText.txt", medium: "mediumText.txt", hard: "difficultText.txt" };
    const css = fs.readFileSync(path.join(__dirname, "..", "practical-skills", "typing-kit.css"), "utf8");
    const colours = [];
    for (const [difficulty, file] of Object.entries(files)) {
        const ui = frontend({ search: "?week=2026-10-26&period=1" });
        await settle();
        const html = ui.get("typing-content").innerHTML;
        assert.equal((html.match(/id="typing-launch-(?:easy|medium|hard)"/g) || []).length, 3);
        const anchor = html.match(new RegExp(`<a id="typing-launch-${difficulty}"[^>]+>`))?.[0];
        assert.ok(anchor);
        const url = new URL(anchor.match(/href="([^"]+)"/)[1].replace(/&amp;/g, "&"));
        assert.equal(url.origin, "https://www.typingtest.com");
        assert.equal(url.pathname, "/test.php");
        assert.equal(url.searchParams.get("minutes"), "1");
        assert.equal(url.searchParams.get("textfile"), file);
        assert.equal(url.searchParams.get("mode"), "sent");
        assert.equal(url.searchParams.get("result_url"), "/result.php");
        assert.match(anchor, /target="_blank" rel="noopener noreferrer"/);
        assert.match(html, /Each button opens a new tab/);
        ui.get(`typing-launch-${difficulty}`).handlers.click();
        ui.events.focus();
        assert.match(ui.get("typing-return-prompt").textContent, /Finished your test\?/);
        const style = css.match(new RegExp(`\\.typing-launch-${difficulty} \\{ background: (#[0-9a-f]+); color: #fff; \\}`));
        assert.ok(style, "Each level has a distinct colour and white text");
        colours.push(style[1]);
        const channels = style[1].slice(1).match(/../g).map((hex) => parseInt(hex, 16) / 255)
            .map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
        const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
        assert.ok(1.05 / (luminance + .05) >= 4.5, "Button text meets WCAG AA contrast");
    }
    assert.equal(new Set(colours).size, 3);
});

test("archived dated records remain reachable and are read-only; invalid daily routes are rejected", async () => {
    const snapshot = { startDate: "2027-02-01", canManage: true, attempts: [
        { id: "1", ...result, weekStart: DEFAULT_START_DATE, period: 1, submittedAt: "2026-10-26T01:00:00Z" }
    ] };
    const overview = frontend({ snapshot });
    await settle();
    assert.match(overview.get("typing-content").innerHTML, /Earlier \/ other dated records/);
    assert.match(overview.get("typing-content").innerHTML, /typing-settings-form/);
    assert.match(overview.get("typing-content").innerHTML, /applies to all students/);
    const archived = frontend({ snapshot, search: "?week=2026-10-26&period=1" });
    const invalid = frontend({ search: "?week=2026-10-26&period=3" });
    await settle();
    assert.match(archived.get("typing-content").innerHTML, /Archived session 1/);
    assert.doesNotMatch(archived.get("typing-content").innerHTML, /typing-result-form|typing-launch/);
    assert.match(invalid.get("typing-status").textContent, /Choose a valid daily record/);
});

test("sign-out clears history and ignores outstanding responses", async () => {
    const deferred = {};
    const ui = frontend({ deferred });
    await settle();
    ui.signOut();
    assert.equal(ui.get("typing-identity-verification").hidden, false, "Google verification remains available after sign-out");
    deferred.resolve({ ok: true, json: async () => ({ startDate: DEFAULT_START_DATE, attempts: [], canManage: false }) });
    await settle();
    assert.equal(ui.get("typing-content").innerHTML, "");
    assert.match(ui.get("typing-status").textContent, /Sign in with your school Google account/);
});

test("a failed submission keeps its input and reuses the submission ID on retry", async () => {
    const ui = frontend({ search: "?week=2026-10-26&period=1", failFirstPost: true });
    await settle();
    ui.get("typing-result-url").value = resultUrl;
    const form = ui.get("typing-result-form");
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    assert.match(ui.get("typing-status").textContent, /Network connection lost/);
    assert.equal(ui.get("typing-result-url").value, resultUrl);
    assert.equal(ui.get("typing-result-url").disabled, false);
    assert.doesNotMatch(ui.get("typing-content").innerHTML, /Latest saved result/);
    await form.handlers.submit({ preventDefault() {}, currentTarget: form });
    const writes = ui.requests.filter(({ options }) => options.method === "POST").map(({ options }) => JSON.parse(options.body));
    assert.equal(writes.length, 2);
    assert.equal(writes[0].submissionId, writes[1].submissionId, "A retry must not add another attempt if the original reached the server");
    assert.match(ui.get("typing-status").textContent, /Result saved/);
});

function certificateMock() {
    const calls = { get: [], autoEmail: [], send: [] };
    let issued = false;
    return { calls, api: {
        async get(_req, email, info) {
            calls.get.push({ email, ...info });
            if (info.eligible) issued = true;
            return issued ? { studentName: "Student", kitTitle: "Typing Kit", detailText: `Seven-week typing practice log | ${info.issuedOn}`, issuer: "WHS" } : null;
        },
        async autoEmail(email) { calls.autoEmail.push(email); return true; },
        async send(email) { calls.send.push(email); },
        createPdf: async () => Buffer.from("%PDF-typing"),
        emailConfigured: () => true
    } };
}

test("Week 5 rules issue only for completed or excused weeks and preserve the Friday unlock", async (t) => {
    let clock = new Date("2026-12-12T00:00:00Z");
    let absent = false, unavailable = false;
    const attendanceProvider = async (email, startDate) => {
        assert.equal(email, student, "Attendance identity is verified, never taken from a client email claim");
        return { active: true, status: unavailable ? "unavailable" : "available", weeks: unavailable ? [] :
            Array.from({ length: 7 }, (_, index) => ({ weekStart: addDays(startDate, index * 7), confirmed: true, lessons: [
                { date: addDays(startDate, index * 7 + 1), period: "p1", mark: absent ? "A" : "P" },
                { date: addDays(startDate, index * 7 + 4), period: "p3", mark: absent ? "A" : "P" }
            ] })) };
    };
    const certificates = certificateMock();
    const f = await fixture(t, { attendanceProvider, certificates: certificates.api, now: () => clock });
    const save = async (week) => {
        const weekStart = addDays(DEFAULT_START_DATE, (week - 1) * 7);
        const previousClock = clock;
        clock = new Date(`${weekStart}T01:00:00Z`);
        const saved = await f.call("/attempts", { method: "POST", body: {
            weekStart, period: 2, submissionId: randomUUID(), resultUrl
        } });
        clock = previousClock;
        assert.equal(saved.status, 201);
    };
    await save(1);
    assert.equal((await f.call()).body.certificate, null, "An early result cannot satisfy Weeks 5-7");
    await save(5);
    await save(6);
    assert.equal((await f.call()).body.certificate, null, "Missing attended Week 7 prevents issue");
    unavailable = true;
    assert.equal((await f.call()).body.certificate, null, "Unavailable attendance cannot excuse a missing week");
    await save(7);
    clock = new Date("2026-12-10T10:59:59Z");
    assert.equal((await f.call()).body.certificate, null, "Still locked before NZ Friday");
    clock = new Date("2026-12-12T00:00:00Z");
    assert.ok((await f.call()).body.certificate, "Saved weekly results meet the requirement even with unknown attendance");
    absent = true; unavailable = false;
    const excusedCertificates = certificateMock();
    const excused = await fixture(t, { attendanceProvider, certificates: excusedCertificates.api, now: () => clock });
    const result = await excused.call();
    assert.equal(result.body.weeklyProgress.excusedWeeks, 3);
    assert.ok(result.body.certificate, "All three fully absent weeks are excused without making up tests");
});

test("certificate unlocks on Friday of Week 7 in NZ time, only with a result in the seven-week calendar", () => {
    assert.equal(certificateUnlockDate(DEFAULT_START_DATE), "2026-12-11");
    const attempt = [{ week_start: "2026-11-02" }];
    assert.equal(typingCertificateEligible(DEFAULT_START_DATE, attempt, new Date("2026-12-10T10:59:59Z")), false, "Thursday 11:59pm NZDT is still before the final Friday");
    assert.equal(typingCertificateEligible(DEFAULT_START_DATE, attempt, new Date("2026-12-10T11:00:00Z")), true, "Friday 12:00am NZDT unlocks the certificate");
    assert.equal(typingCertificateEligible(DEFAULT_START_DATE, [], new Date("2026-12-20T00:00:00Z")), false);
    assert.equal(typingCertificateEligible(DEFAULT_START_DATE, [{ week_start: "2026-10-19" }], new Date("2026-12-20T00:00:00Z")), false);
});

test("saving log sessions never issues a certificate; the first load from Friday of Week 7 issues and emails it once", async (t) => {
    let clock = new Date("2026-11-02T01:00:00Z");
    const certificates = certificateMock();
    const { call, data } = await fixture(t, { certificates: certificates.api, now: () => clock });
    const save = await call("/attempts", { method: "POST", body: { weekStart: "2026-11-02", period: 1, resultUrl, submissionId: randomUUID() } });
    assert.equal(save.status, 201);
    assert.equal(save.body.certificate, undefined, "Saving a session returns only the attempt");
    const early = await call();
    assert.equal(early.body.certificate, null);
    assert.equal(early.body.certificateUnlockDate, "2026-12-11");
    assert.equal(certificates.calls.get.at(-1).eligible, false);
    assert.equal(certificates.calls.autoEmail.length, 0);
    assert.equal((await call("/certificate.pdf")).status, 409);
    assert.equal((await call("/certificate/email", { method: "POST" })).status, 409);
    assert.equal(certificates.calls.send.length, 0);

    clock = new Date("2026-12-10T20:00:00Z");
    const issued = await call();
    assert.equal(issued.body.certificate.kitTitle, "Typing Kit");
    assert.equal(issued.body.certificateEmailed, true);
    assert.deepEqual(certificates.calls.get.at(-1), { email: student, eligible: true, issuedOn: "2026-12-11" });
    assert.deepEqual(certificates.calls.autoEmail, [student]);
    const pdf = await call("/certificate.pdf");
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get("content-type"), /application\/pdf/);
    assert.match(pdf.body, /%PDF-typing/);
    assert.equal((await call("/certificate/email", { method: "POST" })).body.sent, true);
    assert.equal((await call("/certificate/email", { method: "POST" })).status, 429);
    assert.equal(data.attempts.length, 1, "Certificate checks never change saved attempts");
    assert.equal(data.queries.some(({ sql }) => /DELETE|UPDATE typing_kit_attempts/.test(sql)), false);
});

test("Not Live teacher preview and certificate failures never issue a certificate or block the log", async (t) => {
    const certificates = certificateMock();
    const preview = await fixture(t, { certificates: certificates.api, preview: true, now: () => new Date("2026-12-12T00:00:00Z") });
    const body = (await preview.call("", { email: teacher })).body;
    assert.equal(body.readOnly, true);
    assert.equal(body.certificate, null);
    assert.equal(certificates.calls.get.length, 0);
    const errors = t.mock.method(console, "error", () => {});
    const broken = await fixture(t, { certificates: { ...certificates.api, get: async () => { throw new Error("progress table unavailable"); } } });
    const loaded = await broken.call();
    assert.equal(loaded.status, 200);
    assert.equal(loaded.body.certificate, null);
    assert.ok(errors.mock.callCount() >= 1);
});

test("dashboard explains the end-of-Week-7 certificate and shows an issued certificate only on the dashboard", async () => {
    const pending = frontend({ snapshot: { startDate: DEFAULT_START_DATE, canManage: false, attempts: [], certificateUnlockDate: "2026-12-11", certificate: null } });
    await settle();
    assert.match(pending.get("typing-content").innerHTML, /unlocks at the end of Term Week 9 \(Friday 11 Dec 2026\) once its requirements are met/);
    assert.equal(pending.get("worksheet-certificate").hidden, true);
    const certificate = { studentName: "Student Name", detailText: "Seven-week typing practice log | 11 December 2026", issuer: "Westland High School | DTECH-HUB" };
    const issued = frontend({ snapshot: { startDate: DEFAULT_START_DATE, canManage: false, attempts: [], certificateUnlockDate: "2026-12-11", certificate, certificateEmailed: true } });
    await settle();
    assert.match(issued.get("typing-content").innerHTML, /Certificate issued/);
    assert.equal(issued.get("worksheet-certificate").hidden, false);
    assert.equal(issued.get("certificate-student-name").textContent, "Student Name");
    assert.match(issued.get("certificate-status").textContent, /emailed/);
    const daily = frontend({ search: "?week=2026-10-26&period=1", snapshot: { startDate: DEFAULT_START_DATE, canManage: false, attempts: [], certificate } });
    await settle();
    assert.equal(daily.get("worksheet-certificate").hidden, true, "Daily log sessions never display the certificate");
});

test("server records Typing Kit completion only when eligible and reuses the email-once certificate flow", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    const wiring = source.slice(source.indexOf("registerTypingKit(app, {"), source.indexOf("require(\"./practical-skills/certificate-catchup\").registerCertificateCatchup"));
    assert.match(wiring, /if \(eligible\) \{[\s\S]*ensurePracticalSkillsProgressRow\(email, "kit-typing"\)[\s\S]*completed = FALSE/);
    assert.match(wiring, /emailKitCertificateOnce\(normalizeEmail\(studentEmail\), "kit-typing", certificate\)/);
    assert.match(wiring, /buildTypingKitCertificate\(row, await getPracticalSkillsStudentName\(req, email\)\)/);
    const { buildTypingKitCertificate } = require("../practical-skills-certificate");
    assert.equal(buildTypingKitCertificate({ completed: false, completed_at: null }, "A"), null);
    const built = buildTypingKitCertificate({ completed: true, completed_at: "2026-12-11T00:00:00Z", student_email: student }, "Student Name");
    assert.equal(built.completedDate, "11 December 2026");
    assert.equal(built.kitTitle, "Typing Kit");
    assert.match(built.detailText, /Seven-week typing practice log/);
});

(() => {
    "use strict";
    const content = document.getElementById("typing-content");
    const status = document.getElementById("typing-status");
    const retry = document.getElementById("typing-retry");
    const state = { revision: 0, email: "", snapshot: null, launched: false, submissionId: "", pendingUrl: "" };
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
    const dateLabel = (value) => new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
    const timeLabel = (value) => new Intl.DateTimeFormat("en-NZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Pacific/Auckland" }).format(new Date(value));
    function addDays(value, days) {
        const date = new Date(`${value}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
    }
    function auth() {
        const raw = localStorage.getItem("hub_google_auth_v1") || sessionStorage.getItem("hub_google_auth_v1");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Number(parsed.expiresAt) > Date.now() && parsed.profile?.email ? parsed : null;
    }
    function message(text, error = false) {
        status.textContent = text;
        status.classList.toggle("is-error", error);
    }
    async function request(path = "", options = {}) {
        if (state.snapshot?.readOnly && options.method && options.method !== "GET") {
            throw new Error("Typing Kit is Not Live. This teacher preview is read-only.");
        }
        const session = auth();
        if (!session || session.profile.email.toLowerCase() !== state.email) throw new Error("Sign in with your school Google account again.");
        const headers = { "Content-Type": "application/json", "x-user-email": state.email };
        const googleToken = typeof window.getActiveHubBearerToken === "function"
            ? window.getActiveHubBearerToken() : session.idToken || session.accessToken;
        if (googleToken) headers.Authorization = `Bearer ${googleToken}`;
        const response = await fetch(`/api/practical-skills/typing-kit${path}`, {
            ...options, headers, cache: "no-store", signal: AbortSignal.timeout(60000)
        });
        if (options.raw && response.ok) return response;
        const payload = await response.json();
        if (!response.ok) {
            const error = new Error(payload.error || `Request failed (${response.status}). Please try again.`);
            error.status = response.status;
            throw error;
        }
        return payload;
    }
    function certificateStatus(text, error = false) {
        const host = document.getElementById("certificate-status");
        if (!host) return;
        host.textContent = text;
        host.classList.toggle("is-error", error);
    }
    function updateCertificate(show) {
        const host = document.getElementById("worksheet-certificate");
        if (!host) return;
        const certificate = state.snapshot?.certificate;
        host.hidden = !show || !certificate;
        if (host.hidden) return;
        document.getElementById("certificate-student-name").textContent = certificate.studentName;
        document.getElementById("certificate-completion-details").textContent = certificate.detailText;
        document.getElementById("certificate-issuer").textContent = certificate.issuer;
        if (state.snapshot.certificateEmailed) certificateStatus("Your certificate has been emailed to your school account.");
    }
    function certificateNotice() {
        if (state.snapshot.certificate) return '<p class="typing-certificate-note"><strong>Certificate issued.</strong> Your Typing Kit certificate is below.</p>';
        const unlock = state.snapshot.certificateUnlockDate;
        return unlock ? `<p class="typing-certificate-note">Your Typing Kit certificate unlocks at the end of ${window.TypingWeekLabels.label(weeks()[6], 7)} (Friday ${dateLabel(unlock)}) once its requirements are met. It is not issued after each session.</p>` : "";
    }
    function weeklyRulesNotice() {
        const progress = state.snapshot.weeklyProgress;
        if (!progress) return "";
        const starts = weeks();
        const required = window.TypingWeekLabels.range(starts[4], 5, starts[6], 7);
        const optional = window.TypingWeekLabels.range(starts[0], 1, starts[3], 4);
        const rule = `During ${required}, save at least one typing test result each week you attend DTECH. Any test duration is accepted, including tests taken outside the HUB. Away for every scheduled DTECH class that week? The week is excused, with no catch-up required. ${optional} have no new requirement.`;
        if (progress.sourceStatus === "loading") return `<p class="typing-attendance-note">${rule}</p>
            <p role="status">Checking Teacher Planner attendance and certificate status... Your typing log is ready to use.</p>`;
        if (!progress.active) return `<p class="typing-attendance-note">${rule} The attendance connection is being set up; the new certificate rule is not active yet.</p>`;
        return `<p class="typing-attendance-note">${rule}</p>
            <p><strong>${required}: ${progress.completedWeeks} completed &middot; ${progress.excusedWeeks} excused</strong></p>
            <p class="typing-note">Teacher Planner attendance (not the official KAMAR register). ${progress.fetchedAt ? `Checked ${escapeHtml(timeLabel(progress.fetchedAt))}.` : ""} Blank attendance is not treated as absent.</p>
            ${progress.error ? `<p class="typing-attendance-warning" role="status">${escapeHtml(progress.error)}</p>` : ""}`;
    }
    function weekAttendance(weekStart) {
        const progress = state.snapshot.weeklyProgress;
        if (!progress?.active) return "";
        const week = progress.weeks.find(week => week.weekStart === weekStart);
        if (!week) return "";
        if (progress.sourceStatus === "loading") return '<p class="typing-attendance-note" role="status">Checking attendance... Saved records remain available. Only the current week accepts new results.</p>';
        if (progress.sourceStatus === "unavailable") return `<p class="typing-attendance-warning" role="status">${escapeHtml(progress.error)}</p>`;
        const starts = weeks();
        const labels = { legacy: `${window.TypingWeekLabels.range(starts[0], 1, starts[3], 4)}: no new weekly requirement`, future: "Upcoming week",
            completed: "Weekly typing requirement met", excused: "Week excused - away for all DTECH classes. No catch-up needed.",
            required: "One typing test needed this week", pending: "Attendance needs confirmation - not counted as absent" };
        return `<div class="typing-attendance-note" data-week-status="${escapeHtml(week.status)}">
            <strong>${labels[week.status]}</strong>
            ${week.absentClasses ? `<p>Away for ${week.absentClasses} of ${week.scheduledClasses} scheduled DTECH classes.</p>` : ""}
            ${week.lessons.length ? `<ul>${week.lessons.map(lesson => `<li>${dateLabel(lesson.date)} &middot; school ${lesson.period.toUpperCase()}:
                ${lesson.date > progress.today ? "Not yet held" : lesson.mark === "A" ? "Absent" : ["P", "L"].includes(lesson.mark) ? "Attended" : "Not recorded"}</li>`).join("")}</ul>` : ""}
        </div>`;
    }
    function weeks() {
        return Array.from({ length: 7 }, (_, index) => addDays(state.snapshot.startDate, index * 7));
    }
    function periodAttempts(weekStart, period) {
        return state.snapshot.attempts.filter((attempt) => attempt.weekStart === weekStart && attempt.period === period);
    }
    function dailyLink(weekStart, period) {
        return `./typing-kit.html?week=${encodeURIComponent(weekStart)}&period=${period}`;
    }
    function score(attempt) {
        return `${attempt.netWpm} WPM &middot; ${attempt.accuracy}% accuracy`;
    }
    function dailyTable(attempts) {
        if (!attempts.length) return "<p>No attempts saved for this session yet.</p>";
        return `<div class="typing-table-wrap"><table>
            <caption>Every submitted attempt (submission times are New Zealand time)</caption>
            <thead><tr><th scope="col">Attempt</th><th scope="col">Submitted</th><th scope="col">Net WPM</th><th scope="col">Gross WPM</th><th scope="col">Accuracy</th><th scope="col">Duration</th><th scope="col">Evidence</th></tr></thead>
            <tbody>${attempts.map((attempt, index) => `<tr>
                <th scope="row">${index + 1}</th><td>${escapeHtml(timeLabel(attempt.submittedAt))}</td>
                <td>${attempt.netWpm}</td><td>${attempt.grossWpm}</td><td>${attempt.accuracy}%</td><td>${attempt.durationSeconds} seconds</td>
                <td><a href="${escapeHtml(attempt.sourceUrl)}" target="_blank" rel="noopener noreferrer">Results link (new tab)</a></td>
            </tr>`).join("")}</tbody></table></div>`;
    }
    function renderOverview() {
        const starts = weeks();
        const attempts = state.snapshot.attempts;
        const recorded = starts.reduce((sum, start) => sum + [1, 2].filter((period) => periodAttempts(start, period).length).length, 0);
        const archived = attempts.filter((attempt) => !starts.includes(attempt.weekStart));
        const archivedPeriods = [...new Set(archived.map((attempt) => `${attempt.weekStart}/${attempt.period}`))].sort();
        content.innerHTML = `<section class="typing-intro">
                <h2>Typing Kit Dashboard</h2>
                <p>${dateLabel(starts[0])} &ndash; ${dateLabel(addDays(starts[6], 6))}</p>
                <p><strong>${recorded} / 14 session records started</strong> &middot; All attempts are kept.</p>
                <div id="typing-certificate-notice">${certificateNotice()}</div>
                <div id="typing-weekly-rules">${weeklyRulesNotice()}</div>
                <p>Open a session in the highlighted current week. Only the current New Zealand week accepts new results; other weeks are locked. Paste your TypingTest.com results link here and save it, then copy your saved result into your exercise book for your teacher to sign. Tests taken outside the HUB and other test durations are accepted.</p>
                ${starts.includes(state.snapshot.currentWeekStart) ? `<p class="typing-week-state"><strong>Current week: ${window.TypingWeekLabels.label(state.snapshot.currentWeekStart, starts.indexOf(state.snapshot.currentWeekStart) + 1)} &middot; ${dateLabel(state.snapshot.currentWeekStart)}</strong></p>` : '<p><strong>No current week in this log. All weeks are locked for new results.</strong></p>'}
                <p class="typing-note">This is your electronic log, not an electronic sign-off. Scores are student-submitted. Submission dates do not verify when a test was taken.</p>
            </section>
            ${state.snapshot.canManage ? `<details class="typing-settings"><summary>Teacher calendar settings</summary>
                <h2>Seven-week log start date</h2>
                <p>This shared calendar applies to all students using the Typing Kit. Changing it does not delete results: records outside the new dates remain under Earlier / other dated records.</p>
                <form id="typing-settings-form">
                    <label for="typing-start-date">Monday starting the first log week</label>
                    <input id="typing-start-date" type="date" min="2000-01-03" max="2100-12-31" step="7" value="${state.snapshot.startDate}" required>
                    <button class="worksheet-btn worksheet-btn-primary" type="submit">Save start date</button>
                </form>
            </details>` : ""}
            <section aria-labelledby="typing-weeks-heading"><h2 id="typing-weeks-heading">Your seven-week log</h2>
                ${starts.map((start, index) => `<article class="typing-week ${start === state.snapshot.currentWeekStart ? "is-current" : "is-locked"}">
                    <div class="typing-week-heading"><h3>${window.TypingWeekLabels.label(start, index + 1)}</h3><p>${dateLabel(start)} &ndash; ${dateLabel(addDays(start, 6))}</p></div>
                    <p class="typing-week-state"><strong>${start === state.snapshot.currentWeekStart ? "Current week - save your results here" : "Locked - no new results"}</strong></p>
                    <div id="typing-attendance-${start}">${weekAttendance(start)}</div>
                    <div class="typing-periods">${[1, 2].map((period) => {
                        const rows = periodAttempts(start, period);
                        const latest = rows[rows.length - 1];
                        return `<section class="typing-period ${latest ? "has-results" : ""}" aria-label="${window.TypingWeekLabels.label(start, index + 1)}, Session ${period}">
                            <h4>Session ${period}</h4><p>${latest ? `Latest: <strong>${score(latest)}</strong>` : "No result saved yet"}</p>
                            <p>${rows.length} saved attempt${rows.length === 1 ? "" : "s"}</p>
                            ${start === state.snapshot.currentWeekStart && !state.snapshot.readOnly
                                ? `<a class="worksheet-btn worksheet-btn-primary" href="${dailyLink(start, period)}" aria-label="Open ${window.TypingWeekLabels.label(start, index + 1)} Session ${period} daily record">Open daily record</a>`
                                : `<button class="worksheet-btn worksheet-btn-secondary" type="button" disabled>Week locked</button>${rows.length ? `<p><a href="${dailyLink(start, period)}">View saved results (read-only)</a></p>` : ""}`}
                        </section>`;
                    }).join("")}</div>
                </article>`).join("")}
            </section>
            ${archived.length ? `<section class="typing-archive"><h2>Earlier / other dated records</h2><p>These saved records are outside the current seven-week calendar.</p><ul>${archivedPeriods.map((key) => {
                const [start, period] = key.split("/");
                return `<li><a href="${dailyLink(start, period)}">Week starting ${dateLabel(start)}, Session ${period}</a></li>`;
            }).join("")}</ul></section>` : ""}`;
        document.getElementById("typing-settings-form")?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const revision = state.revision;
            const form = event.currentTarget;
            const startDate = document.getElementById("typing-start-date").value;
            form.querySelector("button").disabled = true;
            try {
                await request("/settings", { method: "PUT", body: JSON.stringify({ startDate }) });
                if (revision !== state.revision) return;
                await load("Calendar saved. All existing attempts have been kept.");
            } catch (error) {
                if (revision === state.revision) message(error.message, true);
            } finally {
                if (revision === state.revision) form.querySelector("button").disabled = false;
            }
        });
    }
    function renderDaily(weekStart, period) {
        const rows = periodAttempts(weekStart, period);
        const index = weeks().indexOf(weekStart);
        const title = index >= 0 ? `${window.TypingWeekLabels.label(weekStart, index + 1)} \u00b7 Session ${period}` : `Archived session ${period}`;
        const latest = rows[rows.length - 1];
        document.title = `${title} | Typing Kit`;
        content.innerHTML = `<a href="./typing-kit.html">&larr; Back to Typing Kit Dashboard</a>
            <section class="typing-daily">
                <h2>${title}</h2><p>Week of ${dateLabel(weekStart)} &ndash; ${dateLabel(addDays(weekStart, 6))}</p>
                <div id="typing-attendance-${weekStart}">${weekAttendance(weekStart)}</div>
                ${index >= 0 && weekStart === state.snapshot.currentWeekStart && !state.snapshot.readOnly ? `<ol>
                    <li>Complete a TypingTest.com test, or use a result from a test you took outside the HUB.</li>
                    <li>Copy the address of the results page and return here.</li>
                    <li>Paste the link and save your result.</li>
                    <li>Copy the saved result into your exercise book for your teacher to sign.</li>
                </ol>
                <p id="typing-launch-label"><strong>Optional: launch a one-minute test below. Each button opens a new tab.</strong></p>
                <div class="typing-launch-actions" role="group" aria-labelledby="typing-launch-label">
                    <a id="typing-launch-easy" class="worksheet-btn typing-launch-easy" href="https://www.typingtest.com/test.php?minutes=1&amp;textfile=easyText.txt&amp;mode=sent&amp;result_url=%2Fresult.php" target="_blank" rel="noopener noreferrer">Easy &mdash; 1 minute &#8599;</a>
                    <a id="typing-launch-medium" class="worksheet-btn typing-launch-medium" href="https://www.typingtest.com/test.php?minutes=1&amp;textfile=mediumText.txt&amp;mode=sent&amp;result_url=%2Fresult.php" target="_blank" rel="noopener noreferrer">Medium &mdash; 1 minute &#8599;</a>
                    <a id="typing-launch-hard" class="worksheet-btn typing-launch-hard" href="https://www.typingtest.com/test.php?minutes=1&amp;textfile=difficultText.txt&amp;mode=sent&amp;result_url=%2Fresult.php" target="_blank" rel="noopener noreferrer">Hard &mdash; 1 minute &#8599;</a>
                </div>
                <p id="typing-return-prompt" class="typing-note" role="status">No TypingTest.com account is needed. Return here after completing your test.</p>
                <form id="typing-result-form">
                    <label for="typing-result-url">Paste your TypingTest.com results page link</label>
                    <input id="typing-result-url" class="typing-result-input" type="url" maxlength="4096" required placeholder="https://www.typingtest.com/result.php?..." aria-describedby="typing-link-help">
                    <p id="typing-link-help" class="typing-note">Use the full TypingTest.com results address, not the test launch link. Any test duration is accepted, including tests taken outside the HUB. Each submission adds an attempt; earlier results stay in your log.</p>
                    <div class="typing-submit-actions"><button class="worksheet-btn worksheet-btn-primary" type="submit">Save result</button></div>
                </form>` : '<p>This session is read-only. New results can only be saved in the current New Zealand week. <a href="./typing-kit.html">Return to the dashboard and open the highlighted current week.</a> Saved attempts are kept for reference.</p>'}
            </section>
            ${latest ? `<section class="typing-copy" aria-labelledby="typing-copy-heading">
                <div class="typing-result-heading"><div>
                    <p class="typing-result-eyebrow">Your typing scorecard</p>
                    <h2 id="typing-copy-heading">Latest saved result</h2>
                </div><span class="typing-test-badge">${latest.durationSeconds}-second test</span></div>
                <dl class="typing-scoreboard">
                    <div class="typing-metric typing-metric-date">
                        <dt>Date saved</dt>
                        <dd><time class="typing-score-date" datetime="${escapeHtml(latest.submittedAt)}">${escapeHtml(new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" }).format(new Date(latest.submittedAt)))}</time><span class="typing-score-unit">NZ date</span></dd>
                        <dd class="typing-metric-note">When your result was saved</dd>
                    </div>
                    <div class="typing-metric typing-metric-speed">
                        <dt>Typing speed</dt>
                        <dd><span class="typing-score-value">${latest.grossWpm}</span><span class="typing-score-unit">WPM</span></dd>
                        <dd class="typing-metric-note">Before accuracy adjustment</dd>
                    </div>
                    <div class="typing-metric typing-metric-accuracy">
                        <dt>Accuracy</dt>
                        <dd><span class="typing-score-value">${latest.accuracy}<span class="typing-score-percent">%</span></span><span class="typing-score-unit">Accuracy</span></dd>
                        <dd class="typing-metric-note">Make every keystroke count</dd>
                    </div>
                    <div class="typing-metric typing-metric-net">
                        <dt>Net speed</dt>
                        <dd><span class="typing-score-value">${latest.netWpm}</span><span class="typing-score-unit">WPM</span></dd>
                        <dd class="typing-metric-note">Your final typing speed</dd>
                    </div>
                </dl>
                <p class="typing-result-meta">Submitted ${escapeHtml(timeLabel(latest.submittedAt))} &middot; ${title}</p>
                <aside class="typing-book-prompt" aria-labelledby="typing-book-heading">
                    <div class="typing-book-icon" aria-hidden="true">&#9998;</div>
                    <div class="typing-book-content">
                        <p class="typing-book-eyebrow">Next step &middot; Pen + exercise book</p>
                        <h3 id="typing-book-heading">Make it a page in your progress story!</h3>
                        <p>Now copy this result into your exercise book using the record below.</p>
                        <div class="typing-book-record">
                            <p><b>${title}</b> &middot; Week of ${dateLabel(weekStart)}</p>
                            <p>Net speed: <b>${latest.netWpm} WPM</b> &middot; Accuracy: <b>${latest.accuracy}%</b></p>
                            <p>Typing speed (gross): <b>${latest.grossWpm} WPM</b> &middot; Test: <b>1 minute</b></p>
                        </div>
                        <p class="typing-book-signoff"><b>Then show your teacher</b> and ask them to sign your exercise book.</p>
                    </div>
                </aside>
            </section>` : ""}
            <section class="typing-daily"><h2>Daily record details</h2>${dailyTable(rows)}
                <p class="typing-note">Student-submitted results, not independently verified. Times show when you submitted each link, not when you took the test. Your teacher signs your exercise book, not this log.</p>
            </section>`;
        state.launched = false;
        ["easy", "medium", "hard"].forEach((difficulty) => {
            document.getElementById(`typing-launch-${difficulty}`)?.addEventListener("click", () => {
                state.launched = true;
                document.getElementById("typing-return-prompt").textContent = "When you have finished, return here and paste your results page link.";
            });
        });
        document.getElementById("typing-result-form")?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const revision = state.revision;
            const form = event.currentTarget;
            const input = document.getElementById("typing-result-url");
            const resultUrl = input.value.trim();
            if (resultUrl !== state.pendingUrl || !state.submissionId) {
                state.pendingUrl = resultUrl;
                state.submissionId = crypto.randomUUID();
            }
            const submissionId = state.submissionId;
            const button = form.querySelector("button");
            button.disabled = true;
            input.disabled = true;
            message("Saving your result...");
            try {
                const saved = await request("/attempts", { method: "POST", body: JSON.stringify({ weekStart, period, resultUrl, submissionId }) });
                if (revision !== state.revision) return;
                if (!state.snapshot.attempts.some((attempt) => attempt.id === saved.attempt.id)) state.snapshot.attempts.push(saved.attempt);
                reconcileSavedWeeks();
                state.submissionId = "";
                state.pendingUrl = "";
                renderDaily(weekStart, period);
                message(`Result saved: ${saved.attempt.netWpm} WPM, ${saved.attempt.accuracy}% accuracy. Now copy it into your exercise book.`);
                document.querySelector(".typing-copy")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            } catch (error) {
                if (revision === state.revision) {
                    if (error.status === 401) document.getElementById("typing-identity-verification").hidden = false;
                    message(error.message, true);
                }
            } finally {
                if (revision === state.revision) { button.disabled = false; input.disabled = false; }
            }
        });
    }
    function render() {
        const params = new URLSearchParams(window.location.search);
        const overview = !params.has("week") && !params.has("period");
        updateCertificate(overview);
        if (overview) return renderOverview();
        const weekStart = params.get("week");
        const period = Number(params.get("period"));
        const valid = /^\d{4}-\d{2}-\d{2}$/.test(weekStart || "") && [1, 2].includes(period)
            && (weeks().includes(weekStart) || periodAttempts(weekStart, period).length > 0);
        if (!valid) {
            content.innerHTML = '<p>That daily record is unavailable. <a href="./typing-kit.html">Choose a week and session from your dashboard.</a></p>';
            message("Choose a valid daily record from your Typing Kit Dashboard.", true);
            return;
        }
        renderDaily(weekStart, period);
    }
    function reconcileSavedWeeks() {
        const progress = state.snapshot.weeklyProgress;
        if (!progress) return;
        for (const week of progress.weeks) {
            if (week.week >= progress.ruleStartWeek && week.weekStart <= progress.today &&
                state.snapshot.attempts.some(attempt => attempt.weekStart === week.weekStart)) {
                week.recorded = true;
                week.status = "completed";
            }
        }
        progress.completedWeeks = progress.weeks.filter(week => week.week >= progress.ruleStartWeek && week.status === "completed").length;
        progress.excusedWeeks = progress.weeks.filter(week => week.week >= progress.ruleStartWeek && week.status === "excused").length;
    }
    async function refreshDetails(revision) {
        const startDate = state.snapshot.startDate;
        try {
            const details = await request();
            if (revision !== state.revision || state.snapshot?.startDate !== startDate) return;
            if (details.startDate !== startDate) throw new Error("The Typing Kit calendar changed. Reload your log to see the current weeks.");
            state.snapshot.weeklyProgress = details.weeklyProgress;
            state.snapshot.certificate = details.certificate;
            state.snapshot.certificateEmailed = details.certificateEmailed;
            reconcileSavedWeeks();
        } catch (error) {
            if (revision !== state.revision || state.snapshot?.startDate !== startDate) return;
            state.snapshot.weeklyProgress = { ...state.snapshot.weeklyProgress, active: true,
                sourceStatus: "unavailable", error: error.name === "TimeoutError"
                    ? "Attendance and certificate checks took too long. Reload to retry. Your typing log is still available."
                    : `Could not finish attendance and certificate checks: ${error.message} Your typing log is still available.` };
        }
        const rules = document.getElementById("typing-weekly-rules");
        if (rules) rules.innerHTML = weeklyRulesNotice();
        for (const start of weeks()) {
            const host = document.getElementById(`typing-attendance-${start}`);
            if (host) host.innerHTML = weekAttendance(start);
        }
        const notice = document.getElementById("typing-certificate-notice");
        if (notice) notice.innerHTML = certificateNotice();
        const params = new URLSearchParams(window.location.search);
        updateCertificate(!params.has("week") && !params.has("period"));
    }
    async function load(successMessage = "") {
        const revision = ++state.revision;
        state.snapshot = null;
        state.launched = false;
        state.submissionId = "";
        state.pendingUrl = "";
        content.innerHTML = "";
        retry.hidden = true;
        updateCertificate(false);
        certificateStatus("");
        document.getElementById("typing-identity-verification").hidden = false;
        try {
            state.email = auth()?.profile.email.toLowerCase() || "";
            if (!state.email) {
                message("Sign in with your school Google account to open your Typing Kit and saved log.");
                return;
            }
            document.getElementById("typing-identity-verification").hidden = true;
            message("Loading your typing log...");
            const snapshot = await request("?attendance=deferred");
            if (revision !== state.revision) return;
            state.snapshot = snapshot;
            document.getElementById("typing-identity-verification").hidden = true;
            message(successMessage);
            render();
            if (snapshot.readOnly) {
                content.querySelectorAll("form input, form button, button[id^='typing-launch-']").forEach((field) => { field.disabled = true; });
                message("Teacher preview: Typing Kit is Not Live. Saved results are view-only; new attempts and calendar changes are paused.");
            }
            if (snapshot.weeklyProgress?.sourceStatus === "loading") void refreshDetails(revision);
        } catch (error) {
            if (revision !== state.revision) return;
            document.getElementById("typing-identity-verification").hidden = error.status !== 401;
            message(error.name === "TimeoutError" ? "Loading your typing log took too long. Please retry."
                : error.message || "Could not load your typing log.", true);
            retry.hidden = false;
        }
    }
    function promptOnReturn() {
        if (!state.launched || document.hidden) return;
        const prompt = document.getElementById("typing-return-prompt");
        if (prompt) prompt.textContent = "Finished your test? Copy the results page address, paste it below, and save your result.";
    }
    window.addEventListener("focus", promptOnReturn);
    document.addEventListener("visibilitychange", promptOnReturn);
    window.addEventListener("hub-auth-state-changed", () => { void load(); });
    retry.addEventListener("click", () => { void load(); });
    document.getElementById("certificate-print")?.addEventListener("click", () => {
        if (!state.snapshot?.certificate) return;
        document.body.classList.add("printing-certificate");
        try { window.print(); }
        finally { document.body.classList.remove("printing-certificate"); }
    });
    document.getElementById("certificate-download")?.addEventListener("click", async () => {
        const button = document.getElementById("certificate-download");
        const revision = state.revision;
        button.disabled = true;
        certificateStatus("Preparing your PDF...");
        try {
            const response = await request("/certificate.pdf", { raw: true });
            if (revision !== state.revision) return;
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = url;
            link.download = "kit-typing-certificate.pdf";
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            certificateStatus("Your landscape PDF has been downloaded.");
        } catch (error) {
            if (revision === state.revision) certificateStatus(error.message || "Could not download your certificate.", true);
        } finally { button.disabled = false; }
    });
    document.getElementById("certificate-email")?.addEventListener("click", async () => {
        const button = document.getElementById("certificate-email");
        const revision = state.revision;
        button.disabled = true;
        certificateStatus("Sending your certificate...");
        try {
            const payload = await request("/certificate/email", { method: "POST" });
            if (revision === state.revision) certificateStatus(`Certificate sent to ${payload.recipient}. You can forward the email to share it.`);
        } catch (error) {
            if (revision === state.revision) certificateStatus(error.message || "Could not email your certificate.", true);
        } finally { button.disabled = false; }
    });
    void load();
})();

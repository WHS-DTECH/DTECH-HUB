# DTECH Hub: SysAdmin Technical Rundown

Date: June 2026
Audience: Westland High School System Administration

## 1) What This Website Is
DTECH Hub is a web application used in DTECH classes for project/activity access, uploads, assessment resources, and teacher/admin workflows.

### Unity Editor folder configuration
- Licence Kit Setup and Activity 2 Details share the optional **Editor folder name** setting (`unityEditor.folderName`, up to 200 characters). It is saved with the kit content and shown read-only in Activity 2, **Step 4 - Install the Editor**, when students open or reload the worksheet.
- Existing kits need no migration. Until configured, Step 4 asks students to check the folder with their teacher. Clearing the setting restores this message; saving from an older client without the field preserves the existing folder name.

### Read-only Technology publication evidence
- `POST /integrations/mcp/technology-evidence` is a private server-to-server reader for Core's separately school-consented Technology HUB evidence MCP. It is not a public student API, does not replace the teaching catalogue, and never writes resources, marks, schemas, certificates or submissions.
- Configure the same dedicated `TECHNOLOGY_EVIDENCE_BRIDGE_KEY` in this service and WHS_APPSystem: a cryptographically random 32-byte secret encoded as 43-character base64url. Never put its value in chat, client JavaScript or Git. Core also needs `DTECH_EVIDENCE_APP_URL=https://dtech-hub2.onrender.com` and the new MCP callback. Both deployments and explicit school consent are required.
- Core signs exact JSON bytes containing the school requester email and `kind` (`reviews` or `tracker`), `year`, optional `term`, `discipline`, `class`, `offset` and `limit` (1-100). Headers are `x-whs-mcp-time` (milliseconds), `x-whs-mcp-digest` (SHA-256 base64url) and `x-whs-mcp-signature` (HMAC-SHA256 base64url over timestamp, `POST`, the fixed path and digest, separated by newlines). The reader rejects tampering or timestamps outside 60 seconds and enforces 8 KB requests, two concurrent reads and 120 requests/minute. An unchanged signed read can be retried within that window; there are no mutations to replay.
- The source checks current school staff/teacher access on every read, without stale role-cache or database-failure permission fallbacks. Reviews additionally require the same administrator and teacher-review permissions as Teacher Review. No current roster is repurposed as a historical class roster.
- Review results aggregate current teacher checks bound to the saved document, policy, progress reset and, for blueprint slideshows, current submission. A teacher-confirmed document is not a claim that the whole project or team is complete. Private feedback, names, email addresses, document identifiers and individual grades never leave this service.
- Tracker records use `student-work-tracker-model.js`, shared with both teacher tracker pages. Counts preserve Task List `acknowledged` true/false separately from `submitted` true/false. A linked file or submission does not independently complete a task. Course-dependent evidence-link subtotals are omitted from MCP output without historical course context.
- Review and submission dates filter retained source state for the requested year. Unknown activity dates and terms remain null; undated work is explicitly year-unverified. Unsupported historical class/term or discipline filters return unavailable with a warning. Only retained latest checks are available, not a complete historical archive.
- Source IDs remain stable across pages. Staff links contain only kit/task identifiers, not students or submission files. Links use the validated HTTPS `HUB_PUBLIC_URL`, defaulting to the operational Render origin, never an incoming Host header.
- Validate with `node --test scripts/regression-technology-evidence.js scripts/test-student-work-tracker-model.js scripts/regression-middle-task-list.js`, plus the existing document-verification, blueprint-team and staff-evidence regressions. Real 2026 evidence, permissions and staff link access still require authorised production verification.

### Google Drawings filing statuses
- **Saved - sync needed**: a drawing link is saved, but successful filing in `WHS-DTECH > course > KITS > Google Drawings` has not been confirmed.
- **Submitted - synced**: DTECH-HUB successfully filed the linked drawing. Moving does not grant the teacher sharing access.
- **Completed**: the teacher's review tick, independent of sync. Students can still use **Sync drawing** after a teacher tick if filing is outstanding.
- Teacher Review's **Submission status** filter finds students with at least one **Saved - sync needed** drawing or a **Submitted - synced** drawing awaiting the Completed tick.
- Students can sync using Submit/Sync drawing in the activity or the sign-in filing reminder. The activity updates immediately after reminder filing; teachers use Refresh list.
- Drawing activities show the school Google verification panel beside Submit. Same-account verification preserves pasted links; Submit requests Drive permission without clearing the current activity. Drawing submission and saved-status routes accept server-verified Google access tokens as well as ID tokens; email-only requests are still rejected.
- `practical_skills_filed_drawings.synced` records actual success separately from reminder-resolved outcomes (`missing`, `not-owner`, `not-drawing`). Those outcomes remain Saved, with student guidance to correct the link.
- Older filing markers did not distinguish success from those outcomes. They remain unconfirmed until a student-authorised filing retry checks the drawing; the filing helper leaves already-correct folders/names unchanged. Saved links, teacher ticks and email deduplication are preserved.

### MiddleDTECH tools and techniques
- The appropriate tools/techniques checklist requires **at least one** listed tool or technique for MiddleDTECH, across media types. The existing Use of Tools & Techniques template evidence requirement remains.
- The task-list automatic tick, count guidance, linked tools detail page and teacher evidence summary use the reduced MiddleDTECH threshold. Senior task-list thresholds remain unchanged (two for video, three for other media). Existing selections and saved evidence are retained.
- MiddleDTECH places **Decomposition** first under Project Development, above the Project Management section heading and row, followed by **Using efficient tools and techniques** (moved from Digital Media). Original evidence keys, ticks, links and the efficient-tools three-category requirement are unchanged. SeniorDTECH retains the original placement.
- MiddleDTECH's **Digital Outcome** card (previously Digital Media) places the **Testing & Trialling** heading and both trialling/testing rows below the appropriate-tools criterion. This is presentation-only; stored standard/index keys, links, automatic evidence checks and SeniorDTECH placement are unchanged.
- MiddleDTECH Decomposition shows and requires Trello coverage for only Development Steps, Tools & Techniques, Trialling and Testing. Success Criteria and Client Interaction are omitted from this block and its completion gate; saved evidence/counts are retained. SeniorDTECH still shows and requires all six categories.

### Attendance-aware Typing Kit
- The seven-week log retains its existing dates, 26 October to 13 December 2026, labelled **Term Weeks 3-9** (Term 4 Week 1 starts 12 October). The requirement still applies to the final three log weeks, **Term Weeks 7-9**, starting 23 November.
- One saved valid TypingTest.com result in either typing slot satisfies that week. Tests taken outside the HUB and other positive test durations (including 30 seconds) are accepted; launching the HUB's optional one-minute test is not required. The first four log weeks have no new weekly requirement. A week with confirmed absence for every scheduled DTECH lesson is excused without catch-up; blank/missing/conflicting marks are not absences. Late counts as attendance.
- Certificates retain the Friday of the final log week unlock. Once the connector is enabled, all three required weeks must be completed or excused. Already-issued certificates are retained; attempts are never removed. Unknown attendance cannot excuse a missing result, but a saved result satisfies its week without attendance.
- Both slots remain usable in the current New Zealand week, including optional practice during an excused week. The daily page shows actual lesson dates and **school** periods separately from typing slots.
- The student dashboard highlights the current Monday-to-Sunday NZ week and disables entry buttons for every other week. Saved results remain viewable read-only. New attempts are also checked server-side against the current NZ week and shared calendar, so stale/direct daily links cannot save into past/future weeks. Retries can still recover already-saved attempts after a week/calendar change.
- The student page loads saved results and daily-record controls first (`GET /api/practical-skills/typing-kit?attendance=deferred`), then checks attendance and certificates in the background. Loading/unavailable attendance is explicitly labelled, never treated as absence. Background updates preserve entered results links and newly saved attempts. Requests time out after 60 seconds with a visible retry/error rather than leaving the log loading indefinitely.
- A read-only server connection uses only the authenticated student's school email. The Planner source fixes the register owner in server configuration and matches the email to a unique current KAMAR ID, saved automatic DTECH class tabs, the owner's private KAMAR timetable and school term/closure/holiday dates. No names, reasons, other students' marks or private timetable URLs are returned.
- Configure Render in this order:
  1. In **WHS_APPSystem**, set `DTECH_TYPING_ATTENDANCE_OWNER_EMAIL` to the school email of the teacher whose registers were selected, and `DTECH_TYPING_ATTENDANCE_KEY` to a new dedicated cryptographically random key of at least 32 characters.
  2. In **DTECH-HUB**, set `TYPING_ATTENDANCE_URL=https://whs-appsystem.onrender.com/integrations/typing-attendance` and `TYPING_ATTENDANCE_KEY` to the same key. Never put the key in browser code, chat, source control or a student-facing setting.
  3. Deploy both services and open a student Typing Kit. Confirm that the dashboard shows a current Teacher Planner check time and the expected lesson marks. Confirm a partial absence, a fully absent week and an unrecorded week before relying on excuses.
- Without both DTECH-HUB settings, the connector/new certificate rule stays inactive and the dashboard explicitly says setup is pending; legacy certificate behavior remains. Partial/insecure configuration fails startup explicitly. Once configured, source outages show a warning and unconfirmed attendance rather than quietly awarding absence exemptions.
- The source is `POST /integrations/typing-attendance`, protected by the dedicated server key and rate limiting. Its only request fields are `studentEmail` and `startDate`. Responses contain seven date-keyed weeks, scheduled lesson marks and a current fetch timestamp. No Planner mutations or database credentials are shared.

### Teacher Typing Kit weekly review and exercise-book signatures
- Kit Teacher Review's Homeroom selector includes JTR and MTR alongside the existing classes. It filters the recorded timetable class, independently of Whānau and Course.
- In Class Kit Completion, selecting a kit automatically turns on **Show selected kit only**, showing Student, the selected kit and Chocolate. Teachers can turn it off to compare all kits; refresh preserves that choice. Selecting another kit turns it on again, while All kits clears it.
- In Class Kit Completion, select **Typing Kit** to show weekly results below the main table. All existing student filters apply. Each of the seven dated weeks shows saved results for both typing sessions (net WPM, accuracy and saved time), its weekly rule status, and separate **Session 1 signed** / **Session 2 signed** checkboxes.
- Each saved typing result is highlighted and labelled **Saved result**; sessions with no result are not highlighted. The highlight does not indicate that the exercise book has been signed.
- When Teacher Planner attendance is available, weekly results show each scheduled lesson's date, school period and mark, separately from typing sessions. Holidays and closures are excluded; unknown or incomplete schedules and unavailable attendance are identified rather than treated as absence.
- Weekly Results defaults to the current Typing Kit week using the server's New Zealand date. The week selector also offers each numbered week with its Monday-to-Sunday dates and All weeks; refresh retains the selection and updates dates if the calendar changes. Outside the seven-week calendar, Current week explains that no week is active rather than selecting a different week.
- Term week labels are known only for the supplied 2026 Term 4 calendar through 13 December. If a teacher changes the log to other dates, those weeks are labelled by their log position rather than guessing another term calendar.
- The signature ticks record exercise-book signing only. They never change attempts, attendance, kit completion or certificate eligibility. Saving a tick is explicit; failed saves restore its last confirmed value and display an error.
- `GET /api/admin/typing-kit-results?emails=...` accepts up to 20 current school students per request and reads their active-calendar attempts/signatures. Attendance calls run at most four at once. Teacher reads do not invoke student certificate routes or send emails.
- `PUT /api/admin/typing-kit-book-signature` stores `{email, weekStart, period, signed}` in `typing_kit_book_signatures`, keyed by student, dated Monday and period, with the saving staff account and timestamp. Calendar membership is checked atomically. Changing the shared calendar does not delete older signatures or attempts.
- Teacher Review's **Move result to the correct session** control uses `PUT /api/admin/typing-kit-attempt-location` to correct one saved attempt's week/session. It preserves the submission ID, scores, evidence URL and saved timestamp; exercise-book signatures stay in their original slots. The expected original location and target calendar membership are checked atomically to prevent stale corrections.
- These endpoints use existing admin access checks and no-store responses. Refresh list reloads saved results, attendance and signature ticks. Unknown attendance is explicitly shown, not treated as absence; unreadable logs do not display invented results or signature values.

### Level 1 external assessment study resources

The AS 92006 Student View in `assessment-standard-card.html` includes a
three-column resource area below the grade criteria: the Usability slideshow on
the left, Tutorial and Cram Cards PDFs in the middle, and four answering stages
on the right. Pastel cards appear vertically in order: Decode
(Read the question), Think (5Ws & H), Write (SEED), and Check (Answer the question?).
The blue, lavender, peach and mint cards use decorative inline icons and readable
HTML instructions without Stage labels. The layout
stacks on small screens and is not shown for other standards.
The slideshow cover and supplied PDF-link pictures are local snapshots in
`images/92006-*.png`; refresh the cover if the slideshow's front slide changes.
The slideshow and PDF pictures open their original Google Slides/Drive resources
in a new tab. Decode opens `assessment-decode.html` in the same tab, using the
same pastel blue palette. Its Action, Quantity, Context and Detail prompts
appear in four columns on desktop, two on tablets and one on small screens.
Its worked example decodes the highlighted Nielsen error-prevention question,
then checks the answer against Action/Quantity/Context/Detail. A "Your Turn"
practice activity provides four response fields. The model stays hidden until
students choose to compare; it first shows the four-part DECODE breakdown, then
the complete appointment-booking answer. The question and breakdown sit side by
side on desktop and stack on tablets and small screens; the practice fields use
two columns on larger screens and one on mobile. The reminder distinguishes
DECODE from 5Ws & H (idea development) and SEED (organisation).
Think opens `assessment-think.html` in the same tab, using the card's lavender
palette. Its introduction explains idea development with 5Ws & H; the six
prompts appear in What/Who/Where/When/Why/How order in three columns on desktop,
two on tablets and one on small screens. Below these prompts, the teaching
sequence is: Two types of thinking (facts versus explanations), THINK in action
(a six-prompt MFA example adapted from AS 91898), then a reflection asking which
ideas help answer the examination question. A closing reminder emphasises
selecting relevant facts and explanations rather than including every idea.
The MFA WHEN example applies to signing into a protected school account,
especially when a password may have been compromised, not only unfamiliar devices.
Write opens `assessment-write.html` in the same tab, using the card's peach
palette. Its four SEED parts use consistent blue (Statement), lavender (Explain
or Expand), peach (Example or Evidence), and mint (Discuss or Depth) colours.
The CrowdCare worked example is followed by a model with prominent letter badges
and full labels, then one continuous colour-coded paragraph with a matching key
and screen-reader labels. All three concept pages link back to the AS 92006
guide. Check opens `assessment-check.html` in the same tab, using the card's
mint palette. The page has a linked DECODE/THINK/WRITE/CHECK process ribbon, the
AS 92006 Part C question, the Google Maps practice scenario, and a responsive
three-column workspace with an expanded written-answer column, a seven-item
interactive self-check, and a model answer revealed on demand.

## 2) How Google Sign-In Is Set Up

**Current access policy:** The server verifies Google sign-in and creates an
HttpOnly, SameSite=Lax session, stored in the `hub_sessions`
PostgreSQL table. Sign-out deletes the current session. Only the homepage and
its assets are public; other pages, files and APIs require verified school
sign-in. Health checks remain public and the external exam webhook uses its
own secret. Teacher and admin checks still apply where required. Legacy email
and role headers alone no longer grant access, regardless of `AUTH_MODE`.
The session expires with the Google token, or after eight hours at most.

The database user must be able to create the session table, and the configured
Google client ID or audience must match the app. After deployment, test an
incognito visit to a protected page, then student and admin sign-in, navigation,
sign-out, health checks and the external exam webhook.

The rollout notes below describe the earlier hybrid-auth migration and are
historical; they do not override the access policy above.

- Frontend uses Google Identity Services OAuth token flow.
- User signs in with Google and the app fetches profile details from the Google userinfo API.
- The app stores signed-in profile context in browser local storage (`hub_google_auth_v1`).
- Browser requests include `x-user-email` for API access checks.
- Backend enforces school-domain and role-based checks for protected operations.

Current security note:
- Server-side Google ID token verification support is activated in backend middleware (staged rollout mode).
- Current backend policy is hybrid:
	- Verified bearer ID token is accepted and preferred when present.
	- Legacy `x-user-email` fallback remains temporarily available for compatibility.
	- If an invalid bearer token is presented, request is rejected (no legacy fallback for that request).
- A hardening plan is provided in `docs/Google-Identity-Hardening-Plan.md` for full strict enforcement cutover.

Current rollout mode:
- `AUTH_MODE=hybrid` is currently enabled in production.
- Google token audience configuration is active (`google_id_token_audiences_configured > 0`).
- `AUTH_MODE=strict` can be enabled once remaining protected frontend calls all send bearer ID tokens.

Migration status (June 2026):
- Bearer token headers added to high-risk frontend flows:
	- Upload flows (Activity, Assessment, Project)
	- Admin maintenance + Assessment Standards management
	- Teacher allocation flows (Project + Assessment)
- Bearer token headers now also added to lower-risk teacher/upload flows:
	- Upload Course Outline, Upload Unit Plan, Upload Lesson
	- Teacher View authenticated API calls
- Final frontend sweep completed for additional authenticated views:
	- Homepage assignment/assessment card lookups
	- Activity detail interest + Trello actions
	- User Profile Trello API helper
	- Class Management, Browse Unit Plans, Browse Practicals
	- Assessment Standard Card, Admin recipe image manager
- Header fallback (`x-user-email`) remains in place for hybrid compatibility, but bearer token support is now wired across identified protected frontend routes.

Live verification status:
- Health endpoint confirms hybrid mode and audience configuration.
- Invalid bearer token test returns `401` with token verification failure.
- Header-only compatibility path still functions in hybrid mode.

Strict cutover checklist (go/no-go):
1. Confirm env is ready:
	- `AUTH_MODE=hybrid`
	- `GOOGLE_ID_TOKEN_AUDIENCES` set to production OAuth client ID(s)
	- `/api/health` reports `ok: true`, `auth_mode: "hybrid"`, and `google_id_token_audiences_configured > 0`
2. Smoke-test key authenticated flows while signed in:
	- Upload Activity/Assessment/Project
	- Teacher allocations (project + assessment)
	- Activity detail interest actions (student + teacher)
	- Class Management / Browse Unit Plans / Browse Practicals
	- Admin pages using protected APIs
3. Validate bearer enforcement behavior in hybrid:
	- Request with invalid bearer token must fail with `401 token_verification_failed`
	- Request without bearer but with legacy header still succeeds (temporary hybrid fallback)
4. Switch to strict:
	- Set `AUTH_MODE=strict` and deploy
5. Immediate post-switch checks:
	- Re-run smoke tests in step 2
	- Watch logs for `missing_bearer_token` or `token_verification_failed` spikes
6. Rollback path (if needed):
	- Revert to `AUTH_MODE=hybrid`
	- Deploy
	- Triage affected frontend route and patch missing bearer header support

## 3) What It Was Built With
- Backend: Node.js + Express
- Frontend: Vanilla HTML, CSS, JavaScript
- File/process helpers: multer, mammoth, pdf-parse (optional), nodemailer
- Database client: pg

## 4) Tech Stack Summary
- Runtime: Node.js
- Web framework: Express
- Database: PostgreSQL
- Hosting/Deploy: Render web service (`render.yaml`)

## 5) Database Used
- PostgreSQL (configured through `DATABASE_URL`).
- `DATABASE_URL` is mandatory: startup fails explicitly if it is absent or blank. The running application cannot enter the legacy in-memory mode. Database/schema initialization must succeed before the HTTP listener starts; database errors are not retried through temporary storage.
- `/health` reports `hasDatabase`; the live service was checked on 24 October 2026 and returned `true`. This is a configuration indicator, not a backup guarantee or a continuous connectivity check.
- Kit/activity content is saved in `practical_skills_kit_content`, student answers/completions in `practical_skills_progress`, the published library in `practical_skills_library_store`, and document-copy receipts in `student_kit_documents`. Binary resource files and actual Google Docs remain in Google Drive; their URLs/receipts belong in PostgreSQL.
- Kit registry queries refresh from PostgreSQL on later requests (concurrent callers share an in-flight load). Kit APIs/library responses are not cached, and Practical Skills static assets must revalidate so older Licence renderers cannot indefinitely hide custom cards or show obsolete totals.
- This change does not move every other subsystem's filesystem assets into PostgreSQL, nor recover records previously lost from a no-database deployment.

### Read-only kit results review
- The Licence dashboard places large **Skill Kits** first: Login, Typing, Search, then the remaining skills (including Files & Folders). Application kits are separate compact cards below, grouped using saved `identity.skillArea: "Application Kits"` and `identity.application` metadata (for example **Application = Minecraft**). Publication switches, teacher previews, edit links and earned stamp states work in both sections. Typing is still a practice log, not a certificate stamp. Stats continue to count all visible certificate kits.
- Minecraft is split into **Minecraft Player Kit** (`kit-minecraft`, Live), **Minecraft Builder Kit** (`kit-minecraft-builder-kit`, Not Live), and **Minecraft Coder Kit** (`kit-minecraft-coder-kit`, empty planning kit, Not Live). Player displays four activities: Google Drive Setup, Network Heroes, The Interceptors and Cloud Champions. Its original activity indexes 5, 0, 1 and 2 are retained. Blueprint and Famous Building are hidden at their original Player indexes 3 and 4 to preserve old answer/index associations; copies are in Builder at indexes 1 and 2. Build It Better, previously replaced by Cloud Champions, is restored as its original worksheet starter at Builder index 0. Review and develop the building activities before publishing. No student responses, completion history or certificates are reset or transferred.
- Typing now uses the same database publication table and teacher Licence-card Live/Not Live pill as other kits. It remains Live by default until explicitly paused and remains a practice log, excluded from stamp totals and certificates. Not Live hides Typing from student Licence/library listings and blocks all Typing API reads and writes for students, including direct daily-record URLs. Teachers may view their own saved log read-only while paused; result submission and calendar changes are blocked even for teachers. Republishing restores access without deleting attempts or calendar settings.
- Teachers can click **Preview Not Live kit** on a Licence card to open `kit-worksheet.html?kit=KIT_ID&preview=1`. Activity links and the back-to-kit link retain preview mode. The server checks kit-management permission for explicit previews, including Live kits. Student access to Not Live content remains blocked.
- Preview is read-only: it fetches content without loading or creating progress, hides completion/certificates and disables answer checks and Drive/file creation. The shared sidebar also skips its progress-loading request. It does not publish the kit or simulate grading; use the separate **Edit kit** link to change content.
- Minecraft now has a separate database-saved **Google Drive Setup** activity using the Activity Content Block Builder. Short action headings, text and seven privacy-redacted screenshots cover school sign-in, Add folder, selecting Videos, checking the selection, Open Drive and finding Videos on the web. Screens that only say Next are omitted. The kit introduction is short; setup is not repeated there.
- The Player Kit's first **Open Google Drive** step also displays two repository-managed Windows search screenshots inside the instruction block. They are added at display time, not stored as editable content blocks, and appear only while that first-step heading is retained.
- The setup worksheet is appended at its own stable activity index and marked `startHere: true`. The overview displays start-here worksheets first without reindexing original activities or their saved answers/ticks. It now ends with File Explorer > right-click Videos > Open with Google Drive, then Share > Copy link. Students paste the Videos folder link into a required Student Add a Link block and choose Check & Save Activity. Automatic completion uses the existing HTTPS-link check only; it does not verify folder identity, sharing permissions, sync or folder contents. Do not instruct students to make their entire Videos folder public.
- The former Show your teacher, Something looks different? and At the end of each lesson blocks were removed from this setup activity. Two cropped screenshots illustrate the Explorer menu and Drive's Computers > PC > Videos location, without displaying personal files or account details.
- Videos is the local working folder for Minecraft, synced through Drive for Desktop after setup. Students use `Videos\Minecraft`, finish/close work and verify sync before Windows sign-out. Minecraft world autosave does not export a `.mcworld` backup. The web Hub cannot configure or verify Desktop sync, inspect local folders or certify that uploads finished.
- The Minecraft overview no longer shows the redundant **Keep a copy of your Minecraft evidence** panel or its Create/Open folder button. Google Drive Setup is the first activity and collects the Videos folder share link. Existing Drive folders and exports are not deleted; the legacy folder API is unchanged. Minecraft remains Not Live until explicitly published by the teacher.
- **Network Heroes - Export & Submit** replaces My First Build at activity index 0 without shifting existing activity IDs. Its database-saved content blocks use cropped launch/export screenshots and the specific Cyber Fundamentals 1 lesson link. Students play briefly, Save & Exit, choose My Worlds > their world > Manage > Export, save the `.mcworld` in `Videos\Minecraft`, wait for Drive sync and submit the exported file's Google Drive share link. Finishing the world, screenshots of gameplay and a reflection document are not required. Students share the file with their teacher, not publicly.
- Google Drive Setup collects a **folder** link; Network Heroes collects the exported **file** link. Both use required Student Add a Link blocks and automatic completion's existing HTTPS URL-presence check. A saved tick is not verification of the file, teacher access, sync, or Cyber lesson completion. Teacher review remains necessary to verify the actual submission. The remaining building activities and publication setting are unchanged.
- **The Interceptors - Download & Import** replaces The Block Challenge at stable index 1. Students use the official Cyber Fundamentals 2 lesson's **Download world** link, move the downloaded `.mcworld` from Downloads to `Videos\Minecraft`, and use Minecraft **Play > Import** to select that file. After import, they find **Cyber FUNdamentals 2** in My Worlds and choose Play. Import creates an in-app world; it does not keep that played world automatically updated in the downloaded `.mcworld` file. Students do not need to finish the lesson.
- Import activity evidence is a screenshot of The Interceptors in **My Worlds**, saved as an image in `Videos\Minecraft`. Students wait for Drive sync, share that screenshot file with their teacher and submit its file link in the required Student Add a Link block. URL validation does not inspect the screenshot or prove importing; the teacher reviews the image. Six cropped screenshots illustrate the significant actions without exposing the teacher's account or profile path.
- **Cloud Champions - Host & Share** replaces Build It Better at stable index 2, concluding the three-activity Cyber Fundamentals sequence without removing the later building activities. Students choose **Open in Minecraft** or **Download world** on the official Cyber Fundamentals 3 page. One student hosts; teammates use **Play > Join World** and the current picture code. Everyone uses their school Minecraft account and the same app version. The host must keep the world running; a join code or Minecraft Share Link is not a stored world backup.
- The group practises handing hosting to another student: finish play, let teammates leave, Save & Exit, **Manage > Export**, save/move a clearly named `.mcworld` into synced `Videos\Minecraft`, then share that file with every teammate and the teacher. Explorer's **Google Drive** sharing command (if available) or the file's **Share** dialog in Google Drive are acceptable; Windows Nearby Share and Minecraft's Share Link are not the Drive submission. Viewer permission is sufficient when downloading is allowed; keep access restricted.
- A teammate downloads/imports the latest shared export and hosts that copy with a new join code. Only one current copy is used; imports are independent snapshots and do not merge or update from Drive. The new host exports and shares again after play. Each student submits the latest exported world file's Drive link, which may be the same group link, in a required Student Add a Link block. Automatic completion checks HTTPS format only, not file identity, access, multiplayer participation or handover. No full Cloud Champions completion is required.
- Teacher delivery check: run Cloud Champions with two school accounts before teaching. The lesson page confirms launch/download options but does not document multiplayer compatibility. Confirm hosting and scripted gameplay work together on the school's network and installed version; if joining fails, involve the teacher/IT rather than making files public or changing security settings. The join-code illustration is an example only, cropped to exclude the account name and connection ID.
- Google token expiry no longer erases a remembered account during navigation, and failed Google/Drive refreshes retain the current session instead of clearing it. Remembered profile data is not a verified token: expired JWTs are never extended, and API permissions remain server-enforced. Interactive Google verification/Drive consent may still be needed.
- ID-token expiry is read independently of the OAuth Drive lifetime. Same-account ID verification preserves an unexpired Drive grant; changing OAuth accounts clears the old ID token. Kit and Activity editors use the shared expiry-aware bearer selector. Refreshing the same account does not remount the kit draft.
- The teacher Licence dashboard lists all non-deleted database kits, including planning/Not Live kits, and has a confirmed Live/Not Live pill on each certificate kit. Typing remains a separate practice log.
- Publication is stored separately in `practical_skills_kit_publication`, so saving an old builder draft cannot remove the switch setting. Newly created kits start Not Live; existing active kits retain Live until explicitly changed. Planning/archived kits default Not Live.
- Not Live hides the kit from student Licence/library listings and blocks direct content access, answers, document creation, completion and certificate endpoints. Teachers may preview content; student completion/certificate actions remain blocked even for teacher accounts. Turning Live on is an explicit publication action, not a validation of activity quality.
- Registry loading uses explicit API path prefixes and is also awaited by the builder catalog and Licence snapshot. Teacher listings derive from saved kit rows, not a browser-side three-kit list or a prior visit to the library.
- Admin-only `POST /api/admin/kit-results/:kitId/reset` accepts `emails` (1-20 school addresses). It atomically clears activity ticks, completion and certificate eligibility, retaining answers, Drive files and email history. Original progress and the resetting teacher are audited in `practical_skills_kit_resets`; certificate email locks coordinate concurrent sends. Previously delivered/downloaded PDFs cannot be recalled.
- Open **Review student kit results (read-only)** from the Kit Content Builder. Admin sign-in is required; enter a kit ID and up to 20 school email addresses identified in the email log.
- The report shows saved completion/timestamps, original answer keys/values, current activity definitions and document-copy receipts. Current definitions are not historical versions, and stored ticks or certificates do not establish that practical evidence exists or meets the tasks.
- `GET /api/admin/kit-results/:kitId?emails=...` uses parameterised SELECT queries only. It does not call student progress/completion/email handlers, initialise schemas or open/modify Drive files. Access failures are explicit and responses use `private, no-store`.
- A kit with worksheet titles but no activity definitions permits manual completion ticks; the report warns about this rather than presenting certificates as verified work.
- Admin users can also open **Licence > Teacher Review** in Teacher View. The menu uses the same admin permission as Upload Kits; the report endpoint still enforces admin access.
- SketchUp Kit lists saved student model links for Build the Cabin, Design Your Dream Home and Design a Playground in Teacher Review, using the same read-only link columns as Files & Folders. Links appear without a separate submission or teacher Completed tick and retain the Shared with teacher / Not shared yet indicator. Open a link to view the saved model through its sharing destination; no embedded SketchUp renderer is added.
- The Blueprint Mission displays its six existing reference-image blocks in a comparison table: Eiffel Tower, Notre-Dame Cathedral, and an empty building column. Keep those six blocks together in the activity editor to retain the table. The Notre-Dame floor plan appears under Details / Plans. The worksheet uses more space on widescreens to keep the table headings on one line; in narrow windows the table scrolls sideways.
- Future completion-certificate subjects include the student's certificate name, e.g. `[DTECH HUB] Minecraft Builder Kit - Certificate of Completion - Alex Student`, including teacher catch-up copies. Existing sent mail is unchanged; legacy and named subjects are both recognised when checking prior teacher deliveries.

### My Class description tracker (October 2026)
- The [Student Work Tracker](../teacher-student-work.html) has **My Students** and **My Class** tabs. Existing embedded assessment trackers keep their previous view without tabs.
- My Class uses the current DTECH class-management roster, including students with no recorded assessment activity. Years 7-8 / 9-10 / 11-13 select JuniorDTECH / MiddleDTECH / SeniorDTECH. Description checks are configured for MiddleDTECH only.
- **Refresh whole MiddleDTECH class** reads, but never edits, linked Digital Outcome Description slides. It can also find descriptions in students' recorded MDTECH Project folders when no link was recorded.
- First-slide writing means added words relative to the **current** library template, excluding formatting, prompt order and deletions. It is not proof of a login, authorship, completion or quality. Older template versions may need manual checking.
- Google Drive comments are paginated and matched to the signed-in teacher, including their replies in other people's threads and resolved threads. Deleted comments are omitted. Expand a thread to read the comments and reply context.
- Teacher-only endpoints: `GET /api/student-tracker/my-class` and `POST /api/student-tracker/my-class/check` (up to five roster IDs per request). Refresh verifies that the Google Drive token belongs to the signed-in teacher. Existing Google Drive consent is reused.
- `student_class_description_checks` is created on first use. It stores each teacher's latest per-student JSON result and checked time, including comment text, scoped by `(teacher_email, student_key)`. OAuth access tokens are not stored in these results. The database is required; save failures are reported, not replaced with a memory-only success.
- Saved results are snapshots, not a background sync. Reload shows saved checks; refresh after students edit slides or teachers add comments. API/access failures show **Unable to check**, never a negative writing/comment result. **No linked description** is not proof that no file exists.
- Implementation: [server integration](../student-class-tracker.js), [tab UI](../teacher-my-class.js), [styles](../teacher-my-class.css). Run `node scripts/regression-my-class.js` and `node scripts/regression-middle-task-list.js` for focused regression checks.

### MDTECH Task List presentation
- The MiddleDTECH Digital Outcome Topic hides the separate success-measurement and tools-identification prompts. Digital Media shows the appropriate-tools criterion and its subtasks above the existing efficient-tools criterion and subtasks.
- This is a display-only change: saved checklist rows and evidence remain intact, and rendered checkboxes retain their original storage indexes. SeniorDTECH criteria are unchanged. Covered by `node scripts/regression-middle-task-list.js`.

### Kit Content Builder sign-in readiness

- The builder loads its saved kit dropdown with caching disabled; the admin catalog response also uses `Cache-Control: no-store`. Catalog failures are shown explicitly rather than silently presenting only built-ins. **Refresh kit list** retries without clearing the current draft, and failed initial catalog loads can retry after Google auth becomes ready. A selected kit missing from the catalog is reported instead of silently switching to a blank kit.

- Uploaded kits have an admin-only Delete Kit button with confirmation. Removal archives the saved kit with a deletion timestamp and removes its library card; kit content and student progress are retained. Built-in kits cannot be deleted, and stale editors cannot republish deleted kits.
- My Licence uses a compact, clickable stamp/kit grid as its primary launch area. Stats, badges and the detailed kit collection remain available in the collapsed "My achievements, stats & kit details" section. The Typing log stays separate from earned stamps.
- My Licence first reads saved progress with `GET /api/practical-skills/my-progress?refresh=deferred`, then refreshes course check-in and automatic completion using the normal endpoint. Saved stamps remain visible during refresh; failures display a warning and Retry rather than an indefinite loading bar. Requests have a 60-second timeout. Sign-out and teacher/student actions invalidate older background responses. Progress/content schema setup is shared once per server process, with failed setup retried; completion refresh processes at most four kits concurrently.
- The current six launch cards were checked at a 1366 x 650 browser viewport (100% zoom), including space for a 96px navigation bar. Larger future collections and expanded details can scroll normally; content is never clipped to force a fixed-height screen.

- Activity Details supports an optional activity-specific challenge, key skill and evidence instructions. The old "Your tasks (one step per line)" field is removed, and its legacy instructions are no longer displayed; saving kit content deletes those old task values, including saves from older editors. Use separate Task List blocks for instructions with bold headings and numbering restarted at 1. Challenge, key skill, evidence and existing Task List blocks are retained. The brief fields do not add file upload or automatic evidence checking, and do not change completion rules.
- A read-only Live Preview below Activity Details uses the student worksheet renderer and updates after edits or question/image additions and removals. Previewing does not save content or student progress.
- `node --test scripts/regression-activity-task-brief.js` covers editor save/reload, removal of legacy task instructions, preserved activity details/blocks and escaped student output.

### Minecraft Blueprint team registration

- Minecraft Builder Kit displays shared registration after **Step 2: Decide how you will build it** in **The Blueprint Mission**. The step heading must retain that wording. **Build It Better** and **Famous Building Challenge** display the same registration read-only, without repeating entry.
- Registration uses the verified school account and the existing deduplicated student directory. The searchable selector is restricted to the student's timetabled class and DTECH course. A course instance is the current Auckland school year, DTECH course and timetabled class. Missing/ambiguous class profiles require a teacher directory correction; students cannot supply an arbitrary course or email.
- One shared UUID registration records the building and independent/team choice. Teams have at most three active members, including the registering student. PostgreSQL transactions and unique active student/email indexes prevent competing invitations or duplicate registrations within an instance. Registration and acknowledgement need the database; there is no memory-only fallback.
- Every team student, including the registering student, accepts their own membership and records a building area and intended contribution. Students cannot edit anyone else's contribution. Declining releases the active place for another registration while retaining the declined record on the original team.
- **Kit Results > Minecraft Blueprint Teams** lets verified teacher/admin staff correct the building and roster. Corrections reset team acknowledgements and contributions; stale forms are rejected using the registration version. Move students by removing them from the previous registration before adding them elsewhere. Clear all members to close a registration while retaining its history. Active independent registrations have one member.
- Blueprint Slideshow submission and teacher sign-off are independent of team details: students can submit and teachers tick **Confirmed** before membership/contributions are ready. Confirmation stays tied to the current submitted slideshow; changing the link needs a new sign-off. The Blueprint Mission auto-completes only when the slideshow is confirmed and the submitting student's own team membership, building area and contribution are ready, never depending on teammates' pending status. Saving registration/acknowledgement recalculates completion immediately. Teammates may submit the same slideshow URL. Existing independent submissions do not need retrospective registration. Kit resets do not delete team records.
- Blueprint submission uses the verified student's Google Drive permission to grant the uniquely configured DTECH Lead Teacher viewer access to the Google Slides file. Existing submissions are not shared retroactively; the student can choose **Share with teacher again**, preserving the submission and confirmation. If the student cannot share, the owner must share it. A submitted link is not a continuous access check. Missing or ambiguous Lead Teacher settings stop sharing rather than guessing a recipient.
- Blueprint team details can be synced into one managed **Our Building Team** slide per team and presentation. The student must grant Google Drive access and have Editor access to each linked presentation; failed or unavailable updates are reported with a manual alternative. The slide contains only currently confirmed members and their responsibilities, not email addresses. Team-panel reloads, contribution saves and Blueprint link saves retry the sync; following a teacher correction or a member's departure, remaining members can refresh the team panel to update it.
- **Teacher sharing for Google links (all kits):** every student link field that receives a Google Docs or Google Drive file/folder link shows **Share with teacher**, and that link counts only after Google confirms DTECH Lead Teacher viewer access. Exceptions: fields marked `teacherShare: false`, OneDrive-only fields, and the Google Drawings / Blueprint review links, which use their own submission sharing. Activities already completed keep their ticks while the saved link is unchanged; new or changed links must be shared.
- **Famous Building Challenge** uses the original Blueprint Slideshow for a screenshot storyboard. It pre-fills an empty slideshow field from the saved Activity 1 Blueprint link. Each of the three links counts only after the student selects Share with teacher and Google confirms DTECH Lead Teacher viewer access. Teacher Review lists them read-only with a Shared with teacher / Not shared yet flag, without a submit step or Completed tick. Completion requires that slideshow link, a walkthrough video link, an exported world link and a storyboard-update confirmation; teammates may submit the same links.
- Validation: `node --test scripts/regression-blueprint-teams.js scripts/regression-google-drawings-links.js scripts/regression-kit-publication.js scripts/regression-activity-blocks.js`.

### Activity Content Block Builder

- Activity Details includes an ordered block builder: Text / Instructions, Image, Task List, Question (written, choice or checklist), Website Link, Student Add a Link, Resource File, Checkbox, Table (static or student-filled), Word Search, Crossword and Create Document. Blocks can repeat, move or be removed; the read-only preview follows the same order.
- Text / Instructions offers **Number each line**: non-empty lines become ordered steps, restarting at 1 under each bold block heading. New text blocks default to numbering on; existing blocks keep plain text until the teacher selects the option. Task List blocks remain numbered as before.
- Task List and numbered Text / Instructions support one level of numbered substeps: indent a line with two spaces or a tab and prefix it with `1.`, `2.`, etc. Substeps form a list beneath the preceding main step, whose label is bold. Main numbering continues unchanged; ordinary unnumbered indentation remains a main step.
- **Website Link** is a teacher-supplied link. **Student Add a Link** provides one saved HTTPS URL per student per block and an Open Link button. Optional teacher instructions describe which link to paste. Invalid/unsafe URLs are saved as drafts with inline feedback but cannot be opened or earn a required automatic tick. Automatic marking checks URL format only, not reachability, file permissions, ownership or the work inside. Clearing a required URL removes its automatic tick. Add multiple blocks for multiple submissions.
- Files & Folders **Rattlesnakes** collects two required links: the original Google Docs sharing field accepts Google links, and **Share the OneDrive link for Rattlesnakes** follows **Using MS Word** for the completed Word copy. Existing Google-field IDs and saved answers are retained; repeated loading does not add duplicate fields. Both links are needed for automatic completion. Other activities retain their OneDrive-only/no-Google rule and unique-file checks. Validate with `node --test scripts/regression-files-folders-links.js`.
- Ordinary legacy questions/images migrate to blocks when saved. Stable legacy answer keys are retained. Existing specialised assessments retain their question controls, marking and completion rules; extra blocks do not override those rules.
- Completion is chosen per activity: **Student marks complete**, or **Automatic tick**. Automatic mode requires at least one required interactive block. Written answers are checked only for presence, choices for a selected option, checklists for all boxes, editable tables for all cells, and puzzles for correct solutions. Links, resources, images, tasks and instructions are not assessed.
- Block answers autosave. Automatic ticks are checked on the server and removed when required answers become incomplete. Students can also choose **Check & Save Activity**; the manual completion endpoint cannot bypass automatic checks.
- Resource File supports an HTTPS link or an admin upload (maximum 15 MB; PDF, Office, text/CSV and standard image extensions). Uploads use the teacher's verified Google Drive account, in **DTECH Kit Resources**, with school-domain reader sharing. Sharing failures are shown explicitly. Upload only resources the teacher is permitted to share; Save Activity Details after uploading.
- Create Document requires a Google Docs template shared with students. It creates/reopens a separate copy in the signed-in student's **WHS-DTECH > course > KITS** folder. Receipts and per-document locks reuse copies; resetting progress does not delete documents. A required document block confirms that a copy was created, **not** that the work inside it is complete.
- Word searches/crosswords use 1–15 unique answers of 2–15 letters (A–Z). Crossword lines use `ANSWER | Clue`. Words run across/down; generated crosswords share letters where possible. Puzzle answers and grid coordinates persist with other block responses.
- Validation: `node --test scripts/regression-activity-blocks.js scripts/regression-activity-task-brief.js scripts/regression-kit-certificate.js`.

- Saving an active custom kit also makes it available on My Licence in both the stamp collection and Your Kit Collection, including existing custom kits. Name, icon and subtitle come from saved kit content. Completed activities earn the kit's stamp and certificate through the existing completion flow.
- Planning/archived custom kits are excluded from these collections; their saved progress remains available. Active custom kits increase the stamp total but do not alter the original three-kit points, tiers or badge rules. Typing remains a separate practice log, not a stamp.
- Licence coverage: `node --test scripts/regression-licence-custom-kits.js scripts/regression-licence-dashboard.js scripts/regression-kit-certificate.js scripts/regression-kit-builder-new-kit.js`.

- Editor buttons and the blank draft initialise before the asynchronous Google sign-in check. Adding worksheets works while sign-in is pending; saving rechecks admin access and shows errors beside the Save button as well as at the top.
- The builder retries access checks on `hub-auth-state-changed` without resetting a new kit's draft or registering duplicate click handlers. Existing-kit content is loaded after access is confirmed.
- Run `node --test scripts/regression-kit-builder-auth.js scripts/regression-kit-builder-new-kit.js scripts/regression-kit-builder-year-level.js scripts/regression-kit-worksheet-removal.js`.

### Typing Kit difficulty launch buttons

- Daily records display the latest saved attempt in a three-circle scorecard: gross typing speed, accuracy and net speed. Values come directly from the saved attempt, not a recalculation or a personal-best comparison. A highlighted exercise-book panel provides the week/session and scores to copy, followed by a physical teacher-signature reminder. Attempt history and saving behaviour are unchanged.
- All three Typing Kit API endpoints (read log, save attempt, update calendar) require a server-verified Google identity, even while the rest of the application remains in hybrid mode. Either the middleware-verified ID token or an OAuth access token validated via Google's token-info and userinfo endpoints is accepted. OAuth validation checks this app's configured audience, token expiry and a Google-verified school email; it does not trust email headers. The frontend sends its ID token or existing access token. Missing, invalid or expired tokens return HTTP 401.
- The Typing Kit displays the existing Google Identity Services verification widget until a log loads successfully. This provides an ID-token sign-in path for older OAuth/Drive-only sessions; the normal top-bar button may grant Drive access without an ID token.
- Daily records offer three one-click, new-tab links: Easy (green), Medium (blue), Hard (purple), each fixed at one minute. The links use TypingTest.com's own `/test.php` parameters: `minutes=1`, `textfile=easyText.txt` / `mediumText.txt` / `difficultText.txt`, `mode=sent`, `result_url=/result.php`.
- Return prompts, result-link saving, attempt history and exercise-book sign-off are unchanged. Difficulty is a launch choice; this change does not add a verified difficulty field to saved scores.
- Run `node scripts/regression-typing-kit.js` to check launch parameters, all three return prompts, text contrast and existing record-saving behaviour.

## 6) HTTPS Responsibility
- HTTPS/TLS termination is currently handled by Render-managed certificates.
- The app itself runs as a standard Node web service behind Render's HTTPS edge.

## 7) Internal-Network vs Internet Requirements
Minimum external internet needed:
- Google sign-in endpoints (Google Identity Services)
- Google userinfo API
- Hosted DTECH Hub URL (if hosted on Render)

Optional external internet (feature-dependent):
- NZQA standards lookups
- Trello API integration
- External staff directory API (if configured)

Conclusion:
- DTECH Hub can be used by internal users, but it is not fully internet-isolated if Google sign-in remains enabled.
- If true internal-only operation is required, an alternate authentication model and disabled external integrations would be needed.

## 8) Intune Auto-Launch Direction (Confirmed)
- Device profile: shared multi-user Windows 11 desktops.
- Preferred assignment model: user-based groups.
- Preferred user experience: Edge app-mode launch of DTECH Hub at sign-in.
- Guardrail: use one primary launch method per target to avoid duplicate windows.

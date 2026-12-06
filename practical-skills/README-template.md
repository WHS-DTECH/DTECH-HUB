# Practical Skills Module Template

## Minecraft prerequisite

Minecraft Builder Kit requires a completed Minecraft Player Kit for students, in addition to the normal kit publication and course rules. If a student's saved Blueprint Mission work already contains a slideshow share link, the signed-in Hub directs them to My Licence and leaves Player Kit available while pausing other signed-in activities. Completing Player Kit removes both restrictions. The check uses the link saved in the Hub, not Google Drive sharing permissions. Staff are exempt from the prerequisite; keep Player Kit Live so students can finish it. Module Template

## Virtual Reality Setup Licence Kit

The Virtual Reality Setup kit starts **Not Live**, with Activity 1 covering
Meta Horizon Link sign-in and Activity 2 marked as to be confirmed. Teachers
can preview and edit it from My Licence; finish the remaining activity before
making it Live. The teacher provides the sign-in code separately. The initial
kit is seeded without overwriting later edits or restoring a deleted kit.

This folder is the reusable Practical Skills module for HUB sites.

## Folder Structure

- `index.html` - Practical Skills homepage (student-facing card library)
- `app.js` - Homepage rendering logic and API calls
- `checklist.html` - Standalone Practical Skills Checklist page
- `checklist.js` - Kit progression and scoreboard loaded from server-saved progress
- `checklist.css` - Checklist page styling
- `library.json` - Source-of-truth library card data persisted by admin save
- `admin.html` - Admin management UI for Practical Skills cards
- `admin.js` - Admin add/edit/delete/publish logic
- `typing-kit.html`, `typing-kit.js`, `typing-kit.css` - Typing Kit dashboard and daily session records
- `typing-kit-store.js` - Typing result validation, calendar and append-only attempt storage

## Typing Kit

Students open **Typing Kit** from My Licence. Its seven calendar
weeks initially start on Monday **26 October 2026** and finish on Sunday
**13 December 2026**. Each week has Session 1 and Session 2, linking to fourteen
daily records. Every submitted attempt is retained; the dashboard shows the
latest WPM/accuracy and attempt count for each session. All scores and times
remain available on the underlying daily page.

Students use their existing Hub school Google identity. They can launch a public
one-minute TypingTest.com test in a new tab or use a test taken outside the HUB
with any duration, then paste the results page
URL, save, then copy the saved result into their exercise book for a handwritten
teacher signature. Returning to the kit prompts for the link, but does not claim
to detect completion. No scraping, TypingTest.com login, electronic teacher
approval, certificate, points or 24-hour completion timer is involved.

The site-wide access gate accepts verified Google popup access tokens for
Typing Kit reads, result saves, certificate actions and calendar edits.
Calendar edits still require teaching-staff permission. A rejected sign-in
during saving exposes the verification controls and retains the unsaved link.

The server accepts HTTPS TypingTest.com results links with positive durations,
validates score fields, and extracts net/gross WPM, accuracy and duration.
These are **student-submitted**, not verified scores. Timestamps record submission,
not the time of the test, and are displayed in New Zealand time. A submission ID
prevents network retries from creating duplicate attempts. Explicitly submitting
the same results link again is a new attempt, not proof of a separate test.

Teaching staff can expand **Teacher calendar settings** on the dashboard to change
the Monday starting Week 1. This is one shared calendar for all Typing Kit users,
not a per-class schedule. Previous results remain attached to their original
calendar week and session; those outside the new calendar are accessible through
**Earlier / other dated records**. Sessions are chosen by the student; their actual
lesson day is not preset. Changing the calendar never renumbers stored results.
Only the current Monday-to-Sunday week in New Zealand accepts new results.
The student dashboard highlights that week and disables the other weeks'
entry buttons. Saved records remain viewable read-only. The server also
rejects new attempts for other weeks, including daily pages left open over
the NZ Monday rollover; retrying an already-saved submission remains safe.
Teacher Review has **Move result to the correct session** on each saved
attempt. It moves that attempt to a chosen calendar week/session without
changing the score, evidence, saved time or exercise-book signatures.

Storage requires PostgreSQL (`DATABASE_URL`). The module creates
`typing_kit_settings` and `typing_kit_attempts` on first use. Without database
storage it explicitly refuses to save, rather than using temporary in-memory
results. Student reads/writes are scoped to the authenticated school account;
calendar edits use the existing teaching-staff permission check.

The Typing Kit card is supplied for both seeded and already-published libraries
without changing the original three kits' scoring, stamps or certificates.
The ID `kit-typing` is reserved for this specialised log; creating an ordinary
kit with that name uses a different ID. Its calendar is managed on its own page,
not through the generic activity builder.

- `GET /api/practical-skills/typing-kit` - Own saved attempts, current calendar and calendar-edit permission
- `POST /api/practical-skills/typing-kit/attempts` - Append an attempt for a current calendar week and session (the API field remains `period`)
- `PUT /api/practical-skills/typing-kit/settings` - Teaching-staff-only shared start-date update

Validate with `node --test scripts/regression-typing-kit.js` and
`node scripts/regression-licence-dashboard.js`.

## Google Drawings submissions and teacher ticks

Ship, TV and Flower Pot in the Google Drawings Kit each show the supplied
reference picture and instructions to build a similar picture from separate,
filled Insert > Shape objects, then a required Share Link field.
A saved link alone does not earn the tick. The student presses **Submit**
(amber); the server validates the link (each activity needs a different
drawing), records the submission in `practical_skills_submissions`, and the
pill and button change to amber **Submitted**. The first submission of each
link emails the Lead Teachers (the certificate CC recipients) with the subject
`Google Drawing - <Activity> - <Student name>` and a link to Teacher Review
(`HUB_PUBLIC_URL` optional; SMTP must be configured). Changing to a new link
needs Submit again and emails again. An email failure does not block the
submission.

Only a teacher completes these activities (policy
`google-drawing-teacher-v1`). On Class Kit Progress, the Submissions list under
the table follows the same filters, links each student's current drawing and
has a **Completed** checkbox that saves through
`PUT /api/admin/kit-document-review/:kitId/:activityIndex` and recalculates
ticks and the certificate. When the teacher's tick completes the final
activity, the kit is marked complete and the student's certificate is emailed
automatically (once, same as a student-completed kit). Student Review offers the same tick. The emailed
link (`teacher-results.html?kit=&student=`) presets the kit and student
filters. `GET /api/admin/kit-submissions?kits=` returns the list data.
Files & Folders Kit activities, SketchUp Kit activities and the Minecraft Builder Kit Famous Building Challenge appear there as read-only `submissionType:
"links"` columns listing every saved, safe student link for each activity;
there is no student Submit step, feedback box or teacher Completed tick.
In every kit, student link fields get `teacherShare: true` when loaded
(`withTeacherShareLinks`), except fields set to `teacherShare: false`,
OneDrive-only fields and the Google Drawings / Blueprint review link, which has
its own submission flow. A pasted Google Docs/Drive file or folder link shows
**Share with teacher**. It calls
`POST /api/practical-skills/blocks/:kitId/:activityIndex/share-link/:blockId`
with the student's Drive token, gives the DTECH Lead Teacher viewer access and
stores a receipt in `practical_skills_shared_links`. Files & Folders uses the
Google Docs sharer; other kits accept any Google Drive file or folder. Teacher
Review flags listed links as Shared with teacher or Not shared yet. A Google
link earns its tick only while a receipt exists for that exact file or folder;
a failed share or a new/changed link is not accepted. An activity that was
already completed keeps its tick while its saved link is unchanged, but the
student sees Not shared yet until they share it. Non-Google HTTPS links (including
OneDrive) are not permission-checked.
Ticks are tied to the current link and progress reset. There is no automatic
shape check. Existing link IDs and response keys are retained; the upgrade
(`drawingCheckVersion: 2`) replaces the shape instructions by ID, adds images
only if they were never added before, and leaves later teacher edits alone.
The usual all-activities certificate process applies, and the kit stays Not
Live until explicitly published. Teacher preview remains read-only.
The Upload menu, Kit Content Builder and Licence Kit Setup links are hidden in
Student View, including for staff previewing that view. In Teacher View, upload
tools remain available to staff and builder/setup links require admin access.

Students find their kits on **My Licence**. The **Licence Library** is available
in Teacher View only. In **Edit kit**, use **Student access on My Licence** to
choose whether a Live kit is open to all students or only MiddleDTECH and
SeniorDTECH. Unity Setup defaults to the latter; other kits default to all
students. The same restriction applies to direct kit links and does not delete
saved student progress.
**Teacher View** on My Licence shows all non-deleted kits, including Not Live
kits for preview. **Student View** shows only Live kits for the student's
course (for staff previewing Student View, it uses their selected course).
The small **JNR/MID/SNR** or **MID/SNR** badge on each stamp shows which
students can open the kit when it is Live.

### KNOW Mode: Knowledge Web

The **Knowledge Web** link in Licence and My Licence is available to current
Years 9–13 students and teaching staff, with MiddleDTECH and SeniorDTECH on the
same shared web. In Teacher View, open
**Licence → Manage Knowledge Web**. The first visit that loads clouds creates
the initial NCEA disruptions draft in PostgreSQL; it has no verified sources
yet and does not appear on the shared web. Check the history and dated events,
add at least one source with a note about what it supports, then use
**Publish to shared web** when ready. Save Draft keeps it private.

The shared web supports title search, keyboard navigation, pan and zoom.
In Phase 2, students start from an existing published cloud. To submit a new
historical cloud proposal, they must provide historical sources and a
free-form argument with evidence explaining how the two topics relate.
Students can save unfinished drafts, and only teachers can create and publish
clouds without a proposed connection.

Teacher approval publishes the historical cloud; it does not endorse the
student's interpretation. The student's argument and evidence are retained
privately for later kite publication by the student. Approval does not publish
a kite. Phase 2 does not change DO Kit completion.

When kites are introduced, they must include evidence but will publish without
teacher approval. Ordinary discussion comments and questions will not require
individual citations. Moderation will be reactive, through reports and
hide/remove controls, not routine review of student arguments.

Run `node --test scripts/regression-knowledge-web.js` for access checks. Set
`KNOWLEDGE_WEB_TEST_DATABASE_URL` to an isolated PostgreSQL test database to also
exercise draft visibility, publishing and persistence.

Validate with `node --test scripts/regression-google-drawings-links.js`.

## Search Kit progress safeguards

Search answer autosaves send only fields edited since that tab loaded or last
saved, and PostgreSQL merges those fields atomically. An older activity tab
cannot replace the entire kit's answers with its stale snapshot. Each Search
assessment saves only its own graded question IDs, never unrelated answers
included in a client snapshot. Obsolete clients submitting replacement-style
Search saves receive an explicit reload error.

Queued saves, marking timers and in-flight reads are scoped to the current
account/session. Changing accounts cancels Search timers and rejects stale
results. A failed progress read shows an error and retry control, not a misleading
empty activity list. Reset requires a warning/confirmation on both the worksheet
and Licence page; Search reset requests also require explicit confirmation on
the server. Intentional resets still retain answers and Drive files.

For **The Blueprint Mission** in Minecraft Builder Kit, students paste a
Google Slides link, select **Submit to Teacher**, and allow Google Drive access
using their verified school account. The Hub grants the uniquely configured
DTECH Lead Teacher viewer access without moving the slideshow. If the student
cannot share it, its owner must grant the teacher access. Existing submissions
are not shared retroactively: students can select **Share with teacher again**
without changing the original submission time or teacher confirmation. Teachers
open the link under **Licence Teacher Review → Class Kit Progress → Minecraft
Builder Kit → Submissions** and confirm it after reviewing. A submission is not
a continuous access check. Older submissions without a sharing receipt show
**Reviewed - teacher confirmed** when a teacher has reviewed the current link;
otherwise they show **share again needed**. A failed subsequent sharing attempt
requires sharing again or a new teacher review. Saving a link alone does not earn credit; replacing
the slideshow requires a new submission and confirmation.

To revoke a certificate, open **Licence Teacher Review → Class Kit Progress**,
select the kit, and choose **Revoke certificate** beside the student's completed
record. The action is also available on completed records in **Student Review**.
It requires verified teacher sign-in, logs who revoked the certificate, and
clears the completion ticks without deleting saved answers or Drive files.
Opening the kit does not restore those ticks; the student must complete the
activity checks again before a new certificate is available. Copies previously
downloaded or emailed cannot be recalled. The separate weekly Typing Kit is
not supported by this action.

On the next Search progress/certificate read, a one-time additive recovery
rechecks saved answers for the four question-based activities. It restores only
missing ticks that pass the existing server graders, preserves earned ticks and
timestamps, and does not infer a research-report pass from client-editable answer
data. If that final tick is missing, the student must recheck the existing report;
they do not need to recreate it. The `search_tick_recovery_version` progress
column records recovery and prevents it from undoing a later intentional reset.
No other kits or student documents are migrated by this recovery.

Validate with `node --test scripts/regression-search-progress-preservation.js`
and `node scripts/regression-search-penguin-mission.js`.

## Rattlesnakes text-completion pilot

The Files & Folders kit's **Rattlesnakes** activity now needs both a valid saved
document link and a server-owned text-check receipt or explicit teacher approval.
Existing instructions, link block IDs, answers and files are preserved. Other
activities retain their existing rules. Old Rattlesnakes ticks without a receipt
are recalculated as incomplete on the next progress/completion check.

Students save their work and use **Check my document**. With Google Drive
permission for their own school account, the server exports Google Docs text or
reads a Word `.docx` file in Drive. It never fetches an arbitrary sharing URL.
PDFs, images and other providers (including OneDrive) need teacher review.
Automatic checks require at least 95% ordered word coverage overall and 90% in
each of the four reference paragraphs. Punctuation, spacing and minor spelling
differences are tolerated; a title, repeated paragraph or missing paragraph
cannot pass. Formatting, file location, manual typing versus pasting and teacher
sharing permissions are **not** verified.

On **Teacher Review > Student Review**, read the Files & Folders
kit's saved results, open the current submitted document, tick the review
confirmation and choose **Approve reviewed document**. Approval records the
teacher and timestamp; removing approval requires another successful check or
review. These controls require verified Google sign-in and the existing
admin-review and server-side teaching-staff permissions. Reading results alone
does not mutate progress or send certificates.

PostgreSQL table `practical_skills_document_checks` is created on first write.
Receipts store the account, kit/activity, canonical file identity, reference
version, result, method and check/reviewer timestamps, not access tokens or
document contents. They apply only to that submitted file and are snapshots,
not continuous monitoring. Changing to another file or resetting progress
requires a new check. After editing a checked file, students should check again.
If a document cannot be read, the error is shown; an earlier saved check is
not represented as a new successful check.

Every automatic completion and certificate recalculation uses the trusted
receipt. Client answer fields cannot invent approval. The distinct-document
rule and all-five-activities certificate requirement remain in force, including
after teacher approval. Teacher approval recalculates completion without
emailing a certificate as the teacher; the student's normal kit/certificate
workflow remains responsible for delivery.

- `GET/POST /api/practical-skills/blocks/:kitId/:activityIndex/document-check`
- `GET/PUT /api/admin/kit-document-review/:kitId/:activityIndex`

Validate with `node --test scripts/regression-document-verification.js scripts/regression-files-folders-links.js`.

## Teacher certificate email catch-up

On the admin **Email Log**, use **Check missing teacher copies** to cross-match
completed Login/Search Kits against successful email logs. Matching requires
the student, kit subject (including previous Login/Search names) and current
DTECH Lead Teacher recipient. A student-only email or the
`certificate_emailed_at` flag alone does not prove that a teacher received it.

**Send missing teacher copies** sends an individual PDF certificate to each
missing teacher recipient only. It never re-emails students or alters their kit
completion. A durable per-student/kit/teacher reservation prevents repeats;
uncertain or interrupted deliveries require manual review rather than automatic
retry. The sender shares a database lock with ordinary certificate email sends
to avoid racing with a student's automatic email. Later student certificate
emails omit teachers already handled by catch-up.

PostgreSQL and configured SMTP are required. The catch-up creates
`kit_teacher_certificate_deliveries`, recording reservation and sent timestamps.
Existing untracked mail outside the Hub cannot be inferred from the database.
The preview reports completed records whose certificate is no longer available
under current activity requirements, rather than assuming they can be emailed.

- `GET /api/admin/practical-skills/certificate-catchup` - Admin-only preview
- `POST /api/admin/practical-skills/certificate-catchup` - Admin-only send for one previewed student/kit

Validate with `node --test scripts/regression-certificate-catchup.js` and
`node scripts/regression-kit-certificate.js`.

## API Endpoints Used

The global sidebar shows Current Learning Kit and View My Licence above Quick
Links for all course levels, including SeniorDTECH. These use a copper/peach
palette distinct from the green/blue senior assessment summaries and gold
Quick Links. The current kit is the first unfinished kit in the Licence's
ordered `/api/practical-skills/my-progress` response; its name comes from the
kit content API. Open Kit links to its worksheet. When all kits are complete,
the panel points to Licence stamps and certificates instead. Loading failures
are visible with a Retry button; stale responses from other accounts are ignored.

- `GET /api/practical-skills/library` - Licence Library, verified staff only
- `GET /api/admin/practical-skills/library` - Admin-only read
- `PUT /api/admin/practical-skills/library` - Admin-only publish/save
- `GET /api/admin/practical-skills/preview-users` - Admin-only directory names and basic profile details for the user/course preview

## Admin User and Course Preview

Above the Card Editor, select Students or Staff, search for a named person, and
choose a temporary JuniorDTECH, MiddleDTECH or SeniorDTECH course. The preview
panel has a pale teal background and dark teal accent border to distinguish
it from the unchanged Card Editor. The preview
includes All Years cards and matching pathway/year cards. Student defaults are
inferred from their directory year level; staff default to All courses.
This is a read-only planning preview, not impersonation or a saved assignment.
It does not change directory records, Login Kit check-ins, Drive folders, the
student-facing library, or the full Card Editor and Current Cards sections.
The preview is an alphabetically sorted, searchable list of kit names rather
than full cards. Its height is limited to 240px, with keyboard-accessible
scrolling for long lists. Kit-name search only filters this preview, not the
Card Editor or Current Cards. Preview names reflect local edits; Publish
Library remains the save action.
Find a person offers native dropdown suggestions as you type. Choose a name
to select that person and their default preview course automatically. Suggestions
include email or homeroom details to distinguish similar names and follow the
Students/Staff selector. The separate person dropdown remains available.

## Shared Button Readability

Admin and navigation buttons use the shared styles in `../styles.css`:
opaque purple/white primary buttons and pale blue/navy secondary buttons.
Disabled labels remain readable, with a distinct disabled appearance and no
hover movement. Keep normal and hover text contrast at least 4.5:1; validate
with `node scripts/regression-button-contrast.js` from the repository root.

## Sidebar Course

The sidebar displays the signed-in user's actual pathway beneath their name,
not the Admin preview selection. Student pathways follow the latest directory
year level. Staff can select their own account in the Admin preview and click
"Save as my actual course" for JuniorDTECH, MiddleDTECH or SeniorDTECH.
This separate action persists their choice in Postgres and refreshes the sidebar
immediately; it does not assign other users or move/create Google Drive folders.
Future course-folder requests use the saved staff choice, reusing existing folders.
Without an explicit saved choice, staff pathways come from their completed
Login Kit course check-in; otherwise the label says "Not confirmed yet".
The preview dropdown alone still makes no saved changes.
`PUT /api/admin/practical-skills/my-course` saves only the authenticated admin's
own staff course; it rejects All courses and student accounts.
`GET /api/practical-skills/my-course` returns this read-only label.
My Assessment Tasks, My Projects, Internal Assessment Summary and External
Assessment Summary are only visible in the sidebar for SeniorDTECH. They stay
hidden for JuniorDTECH, MiddleDTECH and unconfirmed/unavailable courses, including
while the course is loading. Allocations themselves are not changed or deleted.
Sidebar navigation and Quick Links are unaffected.

## Required Server Config

In `server.js`, ensure this file path constant points to this module folder:

- `PRACTICAL_SKILLS_LIBRARY_FILE = path.join(__dirname, "practical-skills", ".library.json")`

## Required Navigation Links

- Global nav Practical Skills item should link to `/practical-skills/`
- Admin menu Practical Skills manager should link to `/practical-skills/admin.html`

## Quick Rebrand Config

Use this checklist when cloning the module to another HUB.

- `Module Route Base`: `/practical-skills/`
- `Student Page`: `practical-skills/index.html`
- `Admin Page`: `practical-skills/admin.html`
- `Data File`: `practical-skills/.library.json` (server-side fallback)
- `Server Constant`: `PRACTICAL_SKILLS_LIBRARY_FILE`
- `Teacher API`: `GET /api/practical-skills/library`
- `Admin APIs`: `GET /api/admin/practical-skills/library`, `PUT /api/admin/practical-skills/library`
- `Navbar Label`: `Practical Skills`
- `Admin Menu Label`: `Practical Skills Library`
- `Default Card Palette`: `linear-gradient(135deg, #2f8f61 0%, #3ca873 54%, #65c494 100%)`

### Rebrand Targets

Update these files for site-specific naming and visual tweaks:

- `practical-skills/index.html`
- `practical-skills/admin.html`
- `practical-skills/.library.json`
- `script.js`
- `admin-menu.html`

## Porting To Another HUB Site

1. Copy the whole `practical-skills/` folder.
2. Copy the 3 Practical Skills API endpoints in `server.js`.
3. Update nav/admin links in the destination site.
4. Keep shared auth helper flow so admin endpoints remain protected.
5. Seed `library.json` with starter cards for the new site.

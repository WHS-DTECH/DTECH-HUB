# Learning Pathways

A separate library with five pre-loaded Year 7/8 curriculum area cards and the Licence Library's card layout,
search, year-level/category/status filters and sorting. A **Year** filter (Year 7–13) maps each
school year to its DTECH course (7–8 Junior, 9–10 Middle, 11–13 Senior); All Years cards show for
every year, and `?schoolYear=9` preselects a year.
Shared cards use comma-separated `yearLevel` courses (e.g. `Junior DTECH, MiddleDTECH`).
The course and Year filters match each course separately, and cards show individual
course badges. The admin Course field accepts this format; the Junior Task List
includes shared Junior cards without showing Middle-only elements.
The footer card type is **Curriculum Elements**: these cards describe teacher
curriculum requirements, analogous to standards in the SeniorDTECH library.
This label does not change pathway names or populate the student Task List.

The yellow **Pathways** navbar button opens this dashboard for signed-in users
whose actual course is JuniorDTECH or MiddleDTECH. It updates after saving a
staff course, stays hidden while the course loads or cannot be confirmed, and
is hidden for SeniorDTECH and signed-out users. Browse also contains a library
link; the navbar visibility does not restrict direct dashboard access.

In either view, the main home entry (`/` or `/index.html`) routes JuniorDTECH
and MiddleDTECH users to Learning Pathways. SeniorDTECH users use Computer Lab;
opening the Pathways homepage returns them to Computer Lab.
The Computer Lab brand link targets the user's course homepage. This applies
to students and staff using their saved actual course in either Student or Teacher
View. Teacher View no longer pins staff to the SeniorDTECH homepage.
Only homepage URLs are redirected; teacher tools, Admin pages and links to
individual resources are not redirected.
Signed-out users and unknown courses retain the existing public homepage.
Routing waits for both course and access resolution, including after refresh.

- `index.html`: public dashboard (`/learning-pathways/`).
- `admin.html` and `admin.js`: admin-only card editor. Save Card to Draft adds or
  updates a local draft; Publish Library persists additions, edits and deletions.
- `library.json`: curriculum card seed, kept separate from the Licence Library.
- `library-store.js`: validation, persistent storage and API routes.
- `styles.css`: library-specific styles.
- `digital-systems.html`: teacher-facing curriculum reference with all eight
  requested sections, aligned Year 7/8 knowledge and practices, integrated
  Design, Make, and Innovate, a planning progression matrix, Minecraft contexts
  and coverage/evidence cautions. Summaries are paraphrased from the supplied
  September 2026 Technology Years 0-10 PDF (pp. 2, 5, 13, 16, 17 and 25).
  The supplied document is proposed; this page does not assert later approval.
  The public reference uses the shared site navigation, not a new admin editor.
  No assessment descriptors or automatic completion rules are introduced.
- `programming-and-algorithms.html`: one shared Junior/Middle Curriculum Element.
  Its redesigned detail starts with common themes, followed by four distinct
  Year 7, 8, 9 and 10 knowledge/practices panels. It maps Years 7-8 to p. 17 and
  Years 9-10 to the Programming heading on p. 24, keeping the separate Computer
  science algorithm connection explicit. The source/status notice remains visible:
  the supplied MOE document is proposed, and summaries are paraphrased.
  `year-9-programming.html` forwards old links to the shared page's Year 9 section.
  Migration v15 removes the duplicate once, retaining the established shared ID,
  order and edited metadata while updating course coverage and the detail link.
  If only the Middle card remains, it is converted instead; neither card is
  restored if both have been deleted. Subsequent admin changes are not undone.
- `data-and-information.html`,
  `digital-citizenship.html` and `systems-and-control.html`: the other four teacher
  references, using the same sections, comparison tables, source/status notice
  and styles as Digital Systems. Systems and Control maps to the official strand
  on p. 16; the other school pathways map to Digital Technology (p. 17) and
  Design, Make, and Innovate (p. 13). Shared responsibilities, year-specific
  statements and school-context extensions are distinguished. Existing kit
  outlines are context opportunities, not proof of curriculum coverage; hidden
  Search/Login worksheets are not assumed to be active.
- `year-9-computer-science.html`,
  `year-9-digital-media.html` and `year-9-responsible-practice.html`: MiddleDTECH
  teacher references for the other three Year 9–10 Digital Technology headings (p. 24),
  using the same template with Year 9 vs Year 10 tables, Design, Make, and
  Innovate (p. 19; p. 5 requires at least two strands) and a progression matrix
  (p. 25 progress is unfinished). Learning contexts are proposals. They show in
  the dashboard Year filter under Year 9 and Year 10. Migration v14 adds these
  Year 9 cards once without restoring later deletions (Programming is now shared).
- `task-list.html` and `task-list.js`: JuniorDTECH student Task List skeleton.
  The green navbar and sidebar Task List buttons use the resolved actual course:
  JuniorDTECH opens this page, SeniorDTECH retains its existing Task List, and
  MiddleDTECH has no Task List button yet. Course changes and sign-out clear the
  list immediately. The page lists published Junior DTECH pathway card names in
  alphabetical order, with tracked Lesson Activities (e.g. Encoding Binary) and
  their To do / Completed state under each strand; no assessment criteria or
  progress descriptors yet. Course/library failures have
  visible retry actions. The shared `hub-course-resolved` event carries course
  loading, success and error state; the page does not infer course from year.

Keep future pathway pages, images and resources inside this folder and link to
them from pathway cards. The dashboard reuses the existing shared card renderer
in `../practical-skills/app.js`, configured through its section's data attributes,
and the site's shared navigation, sign-in, sidebar and styles.

Published cards are stored in Postgres (`learning_pathways_library_store`) so
they survive Render restarts and deployments. `library.json` seeds the first
database read only; without `DATABASE_URL`, local development reads/writes that
file. A versioned, one-time migration adds missing curriculum area cards to
existing libraries without overwriting existing cards. Later edits and deletions
are preserved; an empty published library stays empty after the migration.
Version 2 merges the original Programming and Algorithms starter cards into
**Programming & Algorithms**, with a combined description. Other cards are
unchanged; an existing combined card is preserved, and later deletion of the
combined card is not undone on refresh or restart.
Version 3 renames Data to **Data and Information**, including its category label,
without changing its description, ID or other card fields.
Version 4 removes the Design and Innovation starter card without changing the
remaining cards.
Version 5 links an existing, unlinked Digital Systems card to its curriculum page,
preserving all other fields, custom links, card order and deleted cards. Later
published link changes are not undone. The source PDF stays in local TeacherFiles
and is not copied or published as part of this page.
Version 6 links the other four unlinked curriculum cards to their reference pages,
without replacing custom links, changing other card fields/order or restoring
deleted cards. Later published link changes are preserved. All five curriculum
cards are now linked; the Junior Task List still displays names only.
Version 7 appends the Digital Systems **Unit** cards (Infrastructure & Networking,
Binary & Data) when their IDs are missing, without changing existing cards or
restoring units deleted after the migration.
Version 8 links a still-blank Binary & Data unit to its Unit Plan page.
Version 9 appends the ten Binary & Data **Lesson** cards when their IDs are
missing, without changing existing cards or restoring deleted lessons.
Version 10 links a still-blank Binary Piano lesson to `lesson-binary-piano.html`
(Lesson 1 page, amber hero, built from the Lesson 01 PDF).
Lesson 1's sequence is Starter (0-10 min), Practical construction (10-30 min),
Demonstration (30-40 min), Guided practice (40-50 min) and Plenary (50-60 min).
Students build their Binary Piano before the place-value demonstration.
Version 12 links a still-blank Encoding Binary lesson to `lesson-encoding-binary.html`
(Lesson 2 page, built from the Lesson 02 PDF, with a Linked Student Activity section).
Version 17 links a still-blank Decoding Binary lesson to `lesson-decoding-binary.html`
without replacing custom links. Lesson 3 uses the Bytes Worksheet and exercise
books to decode eight-bit values; the A=1 to Z=26 classroom key does not assign
letters to the worksheet's values.
Version 18 adds the separate Decoding Binary digital activity when its unit and
lesson exist. Students check eight cards to reveal a three-word sentence; their
answers save automatically and completion appears in the Task List. The digital
sentence uses different bytes from the worksheet.
Version 19 links a still-blank Representing Images lesson to
`lesson-representing-images.html` without replacing custom links or restoring
deleted cards. Lesson 4 includes the pixel demonstration, Kid Fax worksheet
and Representing Images digital activity.
Version 20 adds that activity only when its unit and lesson exist. Students
check three binary pixel grids to reveal WHS; their work saves automatically
and the Task List marks the activity complete when all grids are checked.
Version 21 adds the MiddleDTECH **Project Management** Unit card once without
restoring later deletions. The Unit links to `project-management.html`.
`lesson-project-management-trello.html` and
`lesson-project-management-backups.html` are the teacher pages for Lessons 1
and 3. Their unit sequence tiles link to the pages and no longer show Planned;
other lessons stay Planned until their teacher pages exist.
Migration v28 adds the Lesson 1 and Lesson 3 library parents when the unit
exists, preserving edits and later deletions. My Lessons shows valid activities
and warns if other activity parents are missing.
Lesson 1 links separately to the repeatable setup guide
`practical-skills/trello-licence-kit.html` and the interactive
`activity-trello-status.html`. The guide is a standalone Licence Kit Library
card. The activity gives retryable placement feedback, records the Kit test
checklist, and copies a summary for the student's Trello card. Answers are not
saved or added to a Task List completion. Migration v22 adds its activity card
once when the Project Management unit exists, without restoring later
deletions.

Lesson 3 links to `activity-recover-google-docs-version.html` for the
student version-history investigation. Migration v23 adds its activity card
once when the Project Management unit exists, without restoring later deletions.
`activity-test-files-folders-kit.html` gives the student kit-testing brief;
migration v27 adds its activity card and moves the default backup activity to
sequence 3 without restoring deleted cards.
Lesson 3 also links to `activity-backup-and-recovery.html`, where students
check OneDrive and set up a Minecraft or Unity Google Drive backup. One
OneDrive screenshot per student is saved in PostgreSQL; students and verified
teachers can review it on the activity page. A new upload replaces the previous
one. Migration v24 publishes its activity card once when the Project Management
unit exists; migrations v25 and v26 update only its unchanged default title
and summary.

### Card types: Curriculum Elements, Units, Lessons and Lesson Activities

Each card has a `cardType` of `strand` (default, footer **Curriculum Elements**,
Pathways blue) or `unit` (footer **Units**, crimson/coral palette distinct from
every other library). Unit cards keep an optional `strand` ID naming their parent
strand; the Digital Systems units belong to `digital-systems`, and Project
Management is a MiddleDTECH unit. The dashboard has a
**Card Type** filter, lists strands before units, and the admin editor has a Card
Type field. Units are display-only for now and are excluded from the student
Task List, which still lists strand names only. They are the planned hook for
linking Digital Systems into the Progression Pathway report.

A third type, `lesson` (footer **Lessons**, amber/gold palette), holds the
Binary & Data learning-sequence activities. Lesson cards keep a parent `unit` ID
and a `sequence` number; with the default A-Z sort they list after units in
sequence order. ASCII and Unicode are `planning` until created. Each step on
`binary-and-data.html` has a **Lesson** pill that opens the Lesson page when
one exists, otherwise `/learning-pathways/?type=lesson#card-<id>`. Lessons are display-only for now and
are excluded from the student Task List.

The final type, `activity` (footer **Lesson Activities**, green palette), holds
the activities within a lesson. Activity cards keep a parent `lesson` ID and a
`sequence` number, list after lessons (by lesson, then sequence with the A-Z
sort) and are excluded from the student Task List. Add more from the admin
editor (Card Type: Lesson Activity); `/learning-pathways/?type=activity` opens
the filtered view. **Build Your Binary Piano** (Lesson 1, Activity 2),
opens the student page `activity-build-your-binary-piano.html` (green
`activity-hero`, materials pills, numbered steps, place-value tiles and a
a **Finished?** hand-in panel: an exercise-book illustration, "Well done! Your Binary Piano is ready to use!" and a reminder to hand in the exercise book. Reuse `.activity-handin` for exercise-book tasks with no DTECH-HUB completion requirement). The Lesson 1 Practical phase has a green **Activity card** pill
on the right that opens the activity page directly. Migration
v11 adds missing activity cards once without restoring later deletions.

**Theory Notes - Number System** is Lesson 1, Activity 1, linked from the Starter
phase and listed before construction in My Lessons. Students copy the "Number
System" slide into their exercise books. `activity-number-system.html` includes
a local snapshot of slide 2 from the shared Binary Programming slideshow
(`images/number-system-slide.png`); clicking the picture or text link opens the
slideshow at `g3129e50f88d_0_25`. Refresh the snapshot from the source if slide 2
changes. This is an exercise-book task, without digital completion tracking.
Migration v16 adds the card once when its Lesson and Unit still exist, preserves
edited cards and custom construction sequences, and moves construction from the
original sequence 1 to 2. It does not restore later deletions.

**Encoding Binary** (Lesson 2, Activity 1) is the first interactive, tracked
activity: `activity-encoding-binary.html` + `activity-encoding-binary.js`.
Students toggle five Binary Piano keys (16, 8, 4, 2, 1) per letter, see live
totals and non-punitive hints (answers are never shown), practise E = 5, encode
TECHNOLOGY (T = 10100 is the worked example), and may try an optional word.
Answers autosave for signed-in school accounts, and the activity is ticked off
automatically (no finish button) as soon as all nine Part D letters are correct
(Part C practice is not required); changing a letter to a wrong one later
reopens it. Migration v13 adds this card
once without restoring later deletions; Lesson 2's Practical phase links to it.

### My Lessons

`my-lessons.html` is the student activity dashboard, available from **Open My
Lessons** on the Pathways library and **Pathways > My Lessons** in the navigation for
JuniorDTECH and MiddleDTECH accounts. It reuses the My Licence panel and responsive
card styling without licence stamps or completion counters.
The yellow **Pathways** dropdown contains **My Lessons** and **Pathways Library**,
using the same drawer styling and open/close behaviour as **Licence**. Clicking
the Pathways heading opens the menu without navigating or reloading the page.

The page reads the published library with `cache: "no-store"` and groups active
activities by their parent Lesson's Unit. Unit headings use the current Unit
titles; activities follow Lesson sequence, then activity sequence. Only active
Units, Lessons and activities are included, and activities without a destination
are omitted. Active Units with no published activities show an empty notice.
Cards open the existing activity pages directly. Invalid library data or links
show an explicit error and Retry button rather than an empty success view.

Like the Pathways library, lesson navigation is public; school sign-in displays
the student's name and email. My Lessons does not filter the published library
by course or add progress tracking. Existing activity autosave and Task List
completion behaviour are unchanged.

`activity-progress-store.js` stores per-student answers in
`learning_pathways_activity_progress` (Postgres; in memory without
`DATABASE_URL`) and only accepts registered activities and school accounts:
`GET /api/learning-pathways/activity-progress` (tracked activities + progress),
`GET|PUT /api/learning-pathways/activity-progress/:id` (`PUT` body
`{responses}`; completion is derived from the answers and `missing` lists
unfinished letters). The JuniorDTECH Task List
shows each strand with an "N of M complete" count and a collapse toggle, then
groups tracked activities by unit with a lesson pill (registry `unitTitle` /
`lessonLabel`). Each activity card shows a tick icon, "Required activity",
a **To do** / **In progress** / **Completed** pill, a saved-answers note and a
Start / Continue / View work link. If progress cannot load, strand names still
show with a retry action. When a signed-in student opens an activity whose
saved answers are all correct but not yet ticked, it re-saves to tick it off.

## Unit Progression (Teacher View)

`unit-progression.html`, `.js` and `.css` add Student Work > Unit Progression: a
unit summary card (strand / unit kicker, year · term · year level · homeroom, students
shown and completed-activity chips) with one row per student and one column per
tracked activity in the unit. Icons show Completed (green tick), In progress (amber
clock) and Not started (dash). The Unit evidence button opens a dialog with each
activity's state, completion time, a short summary of the saved answers and a link
to the activity. Unit, Homeroom, Year and Name filters show a whole class (for
example JPI + Year 7) or one student; homeroom matches the timetable class, homeroom
or form class. Students without a linked school email are listed but flagged. Year = Staff lists staff from the staff directory (ignoring homeroom) so teacher test runs can be checked; staff never appear in the student views.

Teacher/Admin-protected `GET /api/teacher/unit-progression?unit=` is registered by
`activity-progress-store.js` using the existing write-access middleware and the same
Year 7-10 directory as Progression Pathway. `trackedUnits` lists units; activities
join a unit through `unit`, `shortTitle` and an optional `summary(responses)` in
the activity registry, so new tracked activities (for example Decoding and Images)
become columns automatically. Only directory students are reported.
Run `node scripts/regression-unit-progression.js` for endpoint, filter, evidence
and access checks.

## Progression Pathway (Teacher View)

`progression-pathway.html`, `.js`, `.css` and `progression-store.js` provide the
Student Work > Progression Pathway tracker. The layout follows the supplied
JuniorDTECH tracker concept: student/timetable class, five pathway results (calculated
coverage only; the pathway Progress column was removed) and a teacher next-learning summary. A Curriculum Progression Results section
lists the verbatim Knowledge and Practices statements for the dialog's student
year level from `TeacherFiles/Technology-0-10-15Sep26.pdf` (Digital Technology
pp. 17/24, Systems and Control pp. 16/23), grouped by the curriculum's own
sub-headings. The statements live in `progression-curriculum.js` (shared by the
browser and server). Each statement is tagged with the DTECH pathway(s) it
supports (tags are a teacher judgement and can be edited there) and has its own
Discipline (DTECH default; Textiles, Food, Wood, DVC) and Coverage, saved as
optional `statements: [{ id, discipline, coverage }]`. Coverage values are stored as
`not-taught` / `partly-taught` / `taught` and shown as No Evidence / Some Evidence /
Full Evidence. Each Knowledge / Practices table is a Statement Set with a Set Progress
indicator at the far right of its heading, saved as optional
`strandProgress: [{ strand, kind, descriptor }]`. `progressionMapping.deriveSetProgress`
sets it automatically: 1 Emerging when any statement has Some or Full Evidence, 2
Developing when at least 3 do, 3 Consolidating when every statement has Full Evidence,
otherwise Not determined. Only a Consolidating set can be raised by the teacher to 4
Proficient or 5 Exceeding; if evidence later drops, it reverts to the automatic level.
Older statement-level `descriptor` values are still accepted and kept but no longer
shown. Coverage dropdowns are colour coded (grey No Evidence, amber Some Evidence,
green Full Evidence). Each pathway row counts its linked statements with Full Evidence
for that year. Legacy pathway-level `descriptor` values are still accepted and kept
(cleared at No Evidence) but no longer shown. The PDF omits a bullet between the
Year 8 "Compare algorithms" and "Analyse how data" practices, so they are split.
Older pathway-level `discipline` values are still accepted and kept.
The Teacher Summary has a Learning narrative (optional `learningNarrative`, max
5000 characters) above Next learning. The dialog auto-saves about 1.2 seconds
after each change: saves run one at a time with the latest revision, edits made
during a save are saved next, and Year/Term lock once the first save starts.
Closing the dialog or switching student waits for pending saves; a "Retry save"
button appears only if an auto-save fails (e.g. a 409 conflict).
The five user-supplied descriptors and colours are used for Set Progress. The
progression summary bars (class list and dialog) show the four Statement Set
Progress levels (Digital Technology / Systems and Control x Knowledge / Practices);
the students roster includes `progress.strandProgress` for this. No kit-derived grades or
student-facing results are added.

Teacher/Admin-protected `/api/teacher/progression/students` and
`/api/teacher/progression/records` (GET/PUT) use the existing write-access
middleware and directory. Each student/school-year/term has its own Postgres
record in `progression_pathway_results`, including the year level/class snapshot,
teacher and update time. Save is explicit, and revision checks prevent concurrent
teachers overwriting each other's edits. Earlier results remain stored.
Students with saved history remain discoverable after moving beyond Year 10;
their historical year level/class and saved name are retained. New results
require a current Year 7-10 directory entry.
Database-unavailable development returns an explicit 503 rather than pretending
results were saved. Source PDFs remain local and are not published.
The student controls use Timetable Class and Year level filters together with name
search (for example JPI + Year 7). JVE, JPI, JMM, JSR, JSD, 7S and 8S are offered,
along with other directory timetable classes. The uploaded `timetable_class`,
`Timetable Class` or `TimetableClass` column is passed through independently of
Tutor/Homeroom and Form Class. Current student filtering uses Timetable Class
only, including when it is blank; Tutor is not a substitute for class membership.
Legacy archived records without that field retain their previous class/homeroom
filter fallback. Name search also searches timetable class and tutor fields.
Year level filter = Staff lists staff from the staff directory (timetable class is ignored) so teachers can open and save their own test record; new staff records default to Year 7 expectations. Staff never appear in student lists. No class-to-homeroom membership is guessed. Zero matches are shown explicitly.
Filtering away from a student prompts before discarding unsaved edits and clears
the previous results. Timetable Class and Homeroom are saved separately from class; old records use
their class as a display fallback. Matching students appear in a visible class
list with Open Details buttons; each opens the student's Learning Pathways
Coverage (no Details column) and Teacher Summary (Next learning) in a pop-up dialog,
headed by the same colour-coded Statement Set progression summary (it updates live while
editing and flags unsaved changes). Close/Escape prompts before discarding unsaved edits. Students without linked school emails are also
listed, with an explicit warning that email linkage is required to save results;
they are not silently dropped or combined into one blank-email student.
There is no Saved term results / New term record dropdown: Junior students attend
once per year. Selection automatically opens the latest saved attended term for
the current school year, or starts a new record if that year has none. Archived
students open their latest saved result. The attended term remains in the result
details, and the existing student/school-year/term storage keys and earlier data
are preserved without a database migration.
### Curriculum Mapping (Admin)

Admin Menu > Curriculum Mapping (`curriculum-mapping.html`, `.js`, `.css`) edits the
statement-to-pathway and activity-to-statement links in `progression-mapping.js`
(shared by browser and server). The defaults are seeded from
`TeacherFiles/JuniorDTECH_Year7_Pathway_Curriculum_Mapping_VSC.xlsx` for Year 7
(roles Primary, Supporting or Context dependent; Encoding Binary auto-sets DT-K03
and asks for review of DT-P04). Years 8-10 are seeded from the curriculum tags as
Primary and flagged as unverified until an admin ticks "Mapping verified".
Admin-only `GET`/`PUT /api/admin/progression/mapping` stores one revisioned mapping in
`progression_curriculum_mapping` (409 on a stale publish); teachers read it from
`GET /api/teacher/progression/mapping`. Until a mapping is published, the code default
is used.

In the Progression Pathway dialog, pathway Coverage is calculated and read only: No
Evidence until a linked statement is covered, Some Evidence once one is, and Full
Evidence when every Primary/Supporting statement (plus any covered Context dependent
one) has Full Evidence. The records GET includes the
student's `completedActivities` (tracked activities only). When an activity link has
Auto-set Yes, a No Evidence statement for that year becomes Some Evidence with
`autoFrom` set to the activity, and the record auto-saves. Auto-set never
downgrades, never sets Full Evidence or pathway descriptors, and is not re-applied after a teacher
changes the statement. Review links show a prompt only. Existing records have their
pathway Coverage recalculated when opened.

Run `node scripts/regression-progression-pathway.js` for validation, teacher
access, history persistence, concurrent-edit conflicts, descriptor contrast and the
curriculum mapping/auto-set rules.

### Reporting Comment Bank (Admin)

Admin Menu > Reporting Comment Bank (`comment-bank.html`, `comment-bank-admin.js`,
`comment-bank.css`) manages the comments teachers use to build the Learning narrative.
`comment-bank.js` (shared by browser and server) holds the categories, development
levels, validation, CSV import/export, sentence composition and the starter bank
(about 160 DTECH comments). Comments are organised Discipline > Category (Learning
Context, Learning Strengths, Learning Behaviours, Next Learning Steps) > Subcategory >
Development Level (All levels, Beginning, Developing, Confident, Extending) > Display
Order, and can be added, edited, reordered, duplicated, copied to another discipline,
deactivated or deleted. Comment text uses `{name}` / `{name}'s`; the first mention
becomes the student's first name and later ones the teacher's chosen pronoun.

`comment-bank-store.js` stores one revisioned bank in `reporting_comment_bank`
(seeded with the starter bank on first read; 409 on a stale publish) via admin-only
`GET`/`PUT /api/admin/progression/comment-bank`. Teachers read active comments from
`GET /api/teacher/progression/comment-bank`. In the Progression Pathway dialog the
"Build the narrative from the Comment Bank" panel lets the teacher pick one comment per
category (or skip), preview the text and copy it into the report to edit: Context,
Strengths and Behaviours go into the Learning narrative, and the Next Learning Steps
comment goes into the Next learning steps box. Picks are never automatic or saved; the narrative is saved as text, so later bank
edits do not change saved reports. Run `node scripts/regression-comment-bank.js`.

Public reads: `/learning-pathways/library.json` and
`GET /api/learning-pathways/library`. Admin reads and publishing:
`GET` / `PUT /api/admin/learning-pathways/library`, protected by existing admin
access middleware. PUT accepts `{ "cards": [...] }`. Cards require title,
summary. A blank link renders a non-clickable card; adding an internal site path
or HTTP(S) link enables it when activities are ready. Duplicate IDs and unsafe
link protocols are rejected.

Learning Pathways does not award licence stamps, change course assignments, or
alter Licence Library cards or kit progress.

Run the focused regression checks from the repository root:
`node scripts/regression-learning-pathways.js` and
`node scripts/regression-pathway-task-list.js`.

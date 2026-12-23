# Security vulnerability notices

Open **Admin Menu > Security Vulnerability Notices** to create and update the
persistent advisory register. Read, write and original-image access require a
verified school Google identity and a server-resolved Admin role; client-supplied
email and role hints do not authorize access. No database means an explicit error,
not temporary storage.

Each notice records its source, received date, severity, status, remediation and
verification evidence. Updates retain previous versions and the acting Admin.
Concurrent edits must reload rather than overwrite a newer version. Closing a
notice requires verification evidence. Evidence is an Admin assertion, not an
automated runtime certification.

## Initial Render notice

The supplied Image 1 is retained behind the authenticated evidence endpoint.
Its transcription is seeded once into PostgreSQL when the register is first used;
later deployments do not overwrite Admin updates.

- Reference: [CVE-2026-125396](https://nvd.nist.gov/vuln/detail/CVE-2026-125396).
- NVD reports HIGH severity (CVSS 4.0 8.5), affecting Ghostscript before 10.08.0.
- Render's notice requires a successful native-runtime deployment after
  **20 November 2026, 20:00 UTC**. Docker/bundled copies must be updated separately.
- The repository declares a native Node runtime, with no identified application
  use of Ghostscript, ImageMagick or Pillow. This is not a system-package audit.
- Initial status is **Verification required**, not Resolved. Check the service's
  actual Render runtime, successful deploy time and Ghostscript version/vendor
  patch evidence before closing it. Never paste credentials into this register.

Run focused checks with `node --test scripts/regression-security-notices.js`.

## Mail dependency checks

Run `node --test scripts/regression-nodemailer-smtp.js` to exercise the mail
helper against a loopback-only synthetic SMTP server. To also run the TLS and
STARTTLS checks, set `SMTP_TEST_TLS_KEY` and `SMTP_TEST_TLS_CERT` to a
temporary test key and localhost certificate. Without them, those checks are
explicitly skipped. Never use production credentials or real recipients.
These checks do not verify compatibility with the production SMTP provider.

## Security and disaster recovery

Open **Admin Menu > Security & Disaster Recovery** for the 83-control checklist,
recovery register, maintenance schedule and audit history. The vulnerability
register remains the existing Security Vulnerability Notices page. Reviews
distinguish reported evidence from independent verification, retain earlier
versions, and require a next review date for recurring controls. Unreviewed
controls are not evidence of compliance. Never enter credentials, recovery
codes or student details.

The overview counts controls as verified only when marked both satisfied and
independently verified. It separately shows unreviewed controls, open
vulnerability notices, and accepted risks from control and recovery records,
including reported decisions. Category links open the filtered checklist; recent
activity opens the corresponding record. A failed notice request is shown as
unavailable, not as zero.

The overview's Copilot review request is limited to checks possible with
existing access, without Google Workspace administrator privileges or new
privileged grants. Record inaccessible checks and their outstanding risks;
access restrictions alone do not make a control verified or not applicable.
The full checklist, counts, notices and history remain visible, including
controls that cannot currently be checked.

Controls API-04 and PRIV-06 include the owner's stated policy: their and
students' DTECH Drive folders and files are intended to allow anyone-with-link
Viewer access. Viewer access alone is not a finding; anyone-with-link Editor
access exceeds the stated policy. Record inaccessible permissions as
unverified, preserve authorised student, teacher and moderator access, and
obtain approval before changing permissions. Recording the policy does not
grant or verify Drive access. Folder access may cover current and future
contents and extend outside the school.

The reported acceptance of Licence Kit data loss is conditional: confirm the
records are not formal assessment, mandatory safety certification or otherwise
subject to retention requirements. Review other database-only records before
deciding whether further recovery measures are needed.

The initial repository findings are seeded once without overwriting subsequent
Admin updates. Their remediation, deployment and external-account status remain
unverified unless recorded evidence says otherwise.

## Student access to teacher files

Teacher files are available to verified staff. Students can open only explicitly
published files. A small set of student resources already linked in the relief
lesson page is initially published; other existing lesson links must be
reviewed and explicitly published if intended for all signed-in students.

In **Teacher View > Manage student file access**, enter the existing
`/TeacherFiles/...` path and select **Publish for students**. This does not add
a lesson link. The list also allows student access to be removed. Publication
requires the file to exist on the web service; uploading a file to a temporary
service filesystem does not guarantee it survives redeployment. If the
publication database or staff access check is unavailable, access fails closed.

Run the related checks with `node --test scripts/regression-security-recovery.js
scripts/regression-security-notices.js scripts/regression-teacher-files-access.js
scripts/regression-hub-access.js`.

## Student Drive folders

Folder setup, status checks and template copying do not grant link-wide access.
Submitted work continues to use the existing individual-file sharing workflow.
This change does not inspect or revoke previously granted Drive permissions;
review those separately before changing them.

SeniorDTECH students can deliberately enable anyone-with-the-link Viewer
access for their own final submission ZIP or a selected Drive file or folder
from the Senior Task List. Folder access includes current and future contents.
The option does not change existing link permissions and warns when an item
already has a broader link role. Google Workspace sharing restrictions still
apply. Students must send the link to the moderator and submit separately.

Run the related checks with `node --test scripts/regression-login-apps.js
scripts/regression-testing-template-preservation.js scripts/regression-blueprint-sharing.js
scripts/regression-moderation-sharing.js`.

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

The reported acceptance of Licence Kit data loss is conditional: confirm the
records are not formal assessment, mandatory safety certification or otherwise
subject to retention requirements. Review other database-only records before
deciding whether further recovery measures are needed.

The initial repository findings are seeded once without overwriting subsequent
Admin updates. Their remediation, deployment and external-account status remain
unverified unless recorded evidence says otherwise.

## Database TLS

When `DATABASE_URL` is configured, PostgreSQL connections require certificate
and hostname verification. A URL may specify `sslmode=verify-full` or
`ssl=true`; conflicting TLS modes and TLS override parameters are rejected at
startup. Render's internal PostgreSQL endpoint does not support verified
connections. Before deploying this change there, configure and test a trusted
external connection and explicitly review its network access restrictions.
Do not include database credentials in the security register.

Run the configuration checks with `node --test scripts/regression-database-tls.js`.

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

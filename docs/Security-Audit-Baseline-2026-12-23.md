# DTECH-HUB initial security audit baseline

Point-in-time reconciliation: 23 December 2026. The initial assessment is
concluded as a baseline, not a certification that the application is secure.
Outstanding remediation and verification continue under routine maintenance.
The Admin Security & Disaster Recovery and Vulnerability Registers are the
operational records; they retain detailed evidence and history.

## Checklist and evidence

Of 83 controls, one is satisfied and independently verified, 39 are in progress
and 43 are not reviewed. No control is marked deferred, accepted risk or not
applicable. Tests that could not be completed are deferred within in-progress
controls, not counted as passes. Twenty-eight in-progress records have
independently verified evidence for specific checks, and 11 contain reported
evidence; neither means the complete control is satisfied.

DR-01 is verified: the production-aligned source commit `c9ec09f` is retained
in GitHub. This is not a successful restoration test. The dashboard previously
showed zero verified because its count requires both `satisfied` status and
`independently-verified` evidence. Fixes and passing tests for parts of broad
controls do not automatically satisfy the whole control.

| Category | In progress | Not reviewed | Satisfied and verified |
| --- | --- | --- | --- |
| Authentication | AUTH-01, AUTH-04, AUTH-05, AUTH-07 | AUTH-02, AUTH-03, AUTH-06, AUTH-08, AUTH-09 | - |
| Authorisation | PERM-01, PERM-02, PERM-03, PERM-05, PERM-07, PERM-08 | PERM-04, PERM-06 | - |
| Infrastructure | INFRA-05, INFRA-09 | INFRA-01 to INFRA-04, INFRA-06 to INFRA-08, INFRA-10 | - |
| Google integrations | API-01, API-04, API-08 | API-02, API-03, API-05 to API-07, API-09, API-10 | - |
| Application vulnerabilities | VULN-01 to VULN-03, VULN-06, VULN-07, VULN-09, VULN-11, VULN-13 | VULN-04, VULN-05, VULN-08, VULN-10, VULN-12 | - |
| Privacy | PRIV-06 | PRIV-01 to PRIV-05, PRIV-07 to PRIV-10 | - |
| Disaster recovery | DR-02 to DR-11 | DR-12 to DR-15 | DR-01 |
| Maintenance | MAINT-01, MAINT-04, MAINT-06, MAINT-07, MAINT-08 | MAINT-02, MAINT-03, MAINT-05 | - |

The existing audit history preserves previous record versions. Recorded
production observations, isolated tests, owner reports and outstanding checks
must remain distinguishable; a report or isolated pass is not production
verification.

## Open notices and review schedule

Review dates are action checkpoints, not promises of closure. Priority is
operational priority and does not change the advisory severity in the register.
All seven notices remain in progress:

| Priority | Review by | Notice and next action |
| --- | --- | --- |
| P1 | 2026-12-24 | Dependency advisories: review residual production exposure and the separately tested Nodemailer upgrade. |
| P1 | 2026-12-24 | Historical link-Editor folders: confirm owners and editors and seek individual approval; no blanket change. |
| P1 | 2026-12-24 | Private teacher files: arrange authorised production student-role verification. |
| P1 | 2026-12-24 | Database TLS: assess a production-compatible verified connection and network exposure before approval. |
| P1 | 2026-12-24 | Broad Drive scope and browser-stored tokens: apply interim precautions and plan a compatible least-privilege fix. |
| P2 | 2027-01-08 | Progress-summary recipients: verify a controlled normal production email workflow. |
| P3 | 2027-01-23 | Browser security headers: verify important embeds and browser compatibility. |

The Ghostscript/ImageMagick Upload2Shell notice is resolved for the specific
recorded issue, not as a general security certification. The production-aligned
dependency audit recorded four package-level findings: one high Nodemailer
entry and three moderate entries in the Archiver/readdir-glob/minimatch chain.
An earlier two-row presentation grouped those findings and was not a reduction
to two. Upstream severity is not proof of an exploitable application path.
Inspected packaging flows used file/append operations rather than application
glob calls, but other exposure has not been ruled out.

## Isolated upgrades and rollback readiness

Neither upgrade below is approved or deployed to production. Keep production
configuration and network restrictions unchanged until a separate decision.

**Nodemailer.** Branch `security-test-nodemailer-11`, commit `836db41`, changes
Nodemailer from 8.0.11 to 11.1.0; it does not change the Archiver chain. On
Node 24.22.1, four loopback-only synthetic SMTP tests passed, including
authentication, synthetic messages and attachment, rejection handling,
certificate-verified implicit TLS and STARTTLS. No real recipient or
production credential was used. The test lockfile showed zero high and three
moderate package findings; production retained the four findings above. A
broader run had 73 passes and one pre-existing typing-kit assertion failure;
the separately documented packaging VM harness failure is also unresolved.

Readiness: **not ready for production deployment**. Verify the actual runtime
and provider authentication, TLS, normal delivery and failure handling on the
new version, resolve or explicitly account for outstanding test failures,
and obtain separate deployment approval. The production build log reported
Node 24.22.1, satisfying the new version's declared Node 20 minimum; this is
not independent proof of the current running process or provider compatibility.

Rollback reference `rollback/nodemailer-pre-upgrade` points to `c9ec09f`.
Before any approved deployment, identify the known-good deployable image,
configuration and a rollback procedure that preserves subsequent unrelated
changes. If rollback is needed, redeploy the approved known-good version and
verify health, sign-in and controlled mail delivery. Rollback restores the
advisory-affected dependency. An SMTP error or timeout does not prove a
message was not accepted; avoid automatic duplicate sends. The reference
exists, but a full production rollback has not been rehearsed.

**Database TLS.** Branch `security-verified-database-tls`, commit `031b177`,
passed 23 local checks and an isolated Render service test using an external
certificate-verified PostgreSQL connection. A database-backed session
succeeded. The test service was restored and its temporary external database
allowlist blocked again. Production still disables database certificate
verification.

Readiness: **not ready for production deployment**. Render's internal
PostgreSQL certificate arrangement and the external route's networking
trade-offs require a compatible, explicitly approved production plan. Before
any deployment, document the current service configuration, network policy,
known-good application version and exact restoration steps without recording
credentials. If a change fails, restore the approved prior application and
configuration through the existing deployment process, verify connectivity
and health, and record that the previous unverified TLS risk has returned.
No production TLS rollback has been rehearsed.

## Immediate Drive precautions and historical permissions

Until least-privilege and server-side token work is safely implemented, use
trusted managed devices and browsers, avoid untrusted browser extensions,
sign out on shared devices, do not disclose tokens, and report suspected
exposure for targeted account-owner or IT guidance. Limit link sharing to
intended recipients and approved Viewer use. These are interim risk
reductions, not a fix for broad OAuth scope or browser token storage. Do not
revoke all existing grants or interrupt educational workflows.

The policy permits anyone-with-link Viewer for designated DTECH resources and
student work, with authorised editors retained. The limited read-only
inventory found 14 link-Editor folders among 16 visible exact-name matches.
Two owner-confirmed purposeful exceptions are preserved unchanged. The other
12 have individual conditional plans retained outside this repository for
review and approval; folder identifiers are deliberately excluded here.
Confirm ownership, inheritance, legitimate editors and the proposed
before/after permissions for each folder and obtain specific approval before
any change. The inventory does not represent the whole Drive estate.

## Production verification still required

- With suitable authorised student and staff accounts, verify private
  teacher-file URLs and publication APIs deny the student while intended
  published resources and representative links work. An older isolated
  student test passed those selected checks; it is not a production test.
- Verify real student submission and final-package workflows, authorised
  teacher access and moderator Viewer access without exposing student data.
- Verify normal production email and, before any Nodemailer rollout,
  provider compatibility. Review important embeds with deployed headers.
- Verify a production-compatible database certificate trust path and network
  restrictions, without weakening access or introducing unapproved changes.
- Confirm actual recovery locations, assessment ownership and retention,
  other database-only records, and conduct an authorised restoration test.

The recovery register records reported conditional acceptance of Licence Kit
record loss. Confirm first that answers and certificates are not formal
assessment, mandatory safety certification or otherwise subject to
retention obligations. This reported decision is not independently verified
and does not accept dependency or other unrelated risks.

## Routine maintenance

Review dependencies monthly; user access, privileged accounts, Google API
permissions and essential recovery arrangements each term; significant
advisories as needed; new functionality before deployment; and overall
security and privacy annually. Record unavailable checks as unverified, retain
evidence and prior versions, and update notice review dates after each review.
Do not close a notice merely because a fix was deployed or a test was
performed in isolation.

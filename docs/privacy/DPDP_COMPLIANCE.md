# DPDP Act 2023: how the portal meets each duty

How the student & staff portal handles India's Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025.
Built from the 18-item app-builder checklist in Kalqore's guide ("DPDP Act for app builders", Oct 2026) plus the Act's children's-data rules.

> **Not legal advice.** The article this follows is a vendor guide; the Act and Rules govern. Have counsel review the notice text, retention periods and guardian-consent process before go-live. Per the guide, most duties apply from **May 2027**.

## Roles in this app

| DPDP term | Here |
| --- | --- |
| Data Principal | Each student, teacher, employee and admin. For a student under 18, **also their parent / guardian**. |
| Data Fiduciary | The institution. |
| Data Processors | The database / sign-in / file-storage host, email delivery, Google Books (search words only), Google Docs Viewer (teacher notes only). Listed in `src/lib/privacy/policy.ts → PROCESSORS`. |

## Checklist status

✅ done in the app · 🟡 done, needs the institution to act · ⏭ skipped for now (hosting provider / cloud setup)

### 01 · Notice and consent
| Item | Status | Where |
| --- | --- | --- |
| Signup links to a privacy notice before the user submits | ✅ | `/privacy`; unticked checkbox on student and admin signup |
| Notice lists each piece of data and why | ✅ | `DATA_INVENTORY` in `src/lib/privacy/policy.ts` feeds the page, consent screen and export |
| Notice explains withdrawal, rights, and complaints to the Board | ✅ | `/privacy` sections 6–7 |
| Marketing has its own unticked checkbox | ✅ n/a | The portal sends no marketing. If added, add a separate optional purpose to `consents.purpose` |
| Privacy contact published | 🟡 | Set `NEXT_PUBLIC_PRIVACY_OFFICER_*` in `.env.local` |
| Consent is provable | ✅ | `consents` table: version, time, method, IP, guardian details |
| Existing users get the notice | ✅ | Consent gate (`src/proxy.ts`): everyone accepts the current version once; bumping `PRIVACY_NOTICE_VERSION` re-asks everyone |
| Notice in the 22 scheduled languages | 🟡 | English only; translations on request via the privacy officer (stated in the notice) |

### 02 · Private data
| Item | Status | Where |
| --- | --- | --- |
| User B can't open user A's data | ✅ code, 🟡 test | Ownership checks in every action (`requireStudentAccess`, `assertClassAccess`, `isClassroomOwner`…) and RLS on all tables. **Do the two-account test before launch.** |
| Every route checks record ownership | ✅ | `src/lib/auth-guard.ts` |
| Access logs kept ≥ 1 year | ✅ | `access_log` (2 years), `login_events` (was 180 days, now ~13 months), `audit_log` (kept) |
| Backups run, restore tested | ⏭ | Hosting-provider setting |
| Classroom files not publicly reachable | ⏭ | The storage bucket is still public (provider setting). Paths are unguessable but anyone holding a link can open it. Make it private with signed URLs when the hosting is finalised. Student submissions are no longer sent to Google's viewer. |

### 03 · Delete my account
| Item | Status | Where |
| --- | --- | --- |
| Users can ask for deletion inside the app | ✅ | Settings → Privacy & your data → "Erase my data" / "Withdraw my consent" |
| Deletion reaches every table and service | ✅ | `erase_personal_data()`: contact details, address, guardian details, photo, resume, posts, memberships, notifications. Login blocked. |
| Legally required records kept in a restricted store with a delete-after date | ✅ | Marks, attendance, fees stay staff-only; `profiles.retain_until` set at erasure; `purge_expired_personal_data()` deletes them during daily maintenance |
| Complaints answered well under 90 days | ✅ | `data_requests` with a 30-day target; desk shows days left and overdue items |
| Download a summary of my data and who it went to | ✅ | Settings → "Download my data" (JSON, includes the processor list) |

### 04 · Breaches
| Item | Status | Where |
| --- | --- | --- |
| Breach notice template ready | ✅ | `docs/privacy/BREACH_RESPONSE.md` (user notice, Board intimation, 72-hour report) |
| Can email every user with the app down | ✅ | Privacy & Data → Breach readiness → contact-list CSV (export is logged) |
| One named breach owner | 🟡 | Set `NEXT_PUBLIC_BREACH_OWNER_NAME` and fill in the runbook |

### Also
| Item | Status | Where |
| --- | --- | --- |
| Under-18s blocked or parental consent in place | ✅ | Self-signup requires DOB and refuses under-18s. Admins must record verifiable guardian consent when adding one; a minor without it can't get past the consent screen. Privacy desk → Guardian consent for existing students. |
| No tracking, monitoring or targeted ads at children | ✅ | No analytics or ad scripts in the app (checked); CSP blocks third-party scripts |
| Processors have security and deletion terms | 🟡 ⏭ | Review the hosting provider's DPA when hosting is finalised |

## Retention schedule

| Data | Kept | Then |
| --- | --- | --- |
| Contact details, address, guardian details, photo, resume, classroom posts, notifications | While the account is active | Deleted at erasure |
| Marks, attendance, backlogs, results, fees, receipts, graded submissions | While enrolled / employed, then until `retain_until` (default `NEXT_PUBLIC_RECORD_RETENTION_YEARS` = 8; set by institution policy and counsel) | Deleted by daily maintenance |
| Sign-in log (`login_events`) | ~13 months (≥ 1 year by rule) | Deleted by daily maintenance |
| Access log (`access_log`) | 2 years | Deleted by daily maintenance |
| Change history (`audit_log`) | Kept | Review with counsel |
| Consent records, privacy requests | Kept as evidence | Review with counsel |

## Setting it up

1. Run `database/06_privacy.sql` after 01–05 (and re-run `02_functions.sql` for the updated daily maintenance). Until then the app still works: consent is recorded in the sign-in token, but there is no consent evidence table, request desk or access log.
2. Fill in the privacy variables in `.env.local` (see `.env.example`).
3. Fill in the names in `docs/privacy/BREACH_RESPONSE.md`.
4. Have counsel review `/privacy` and the retention periods. When the notice changes, bump `PRIVACY_NOTICE_VERSION` in `src/lib/privacy/policy.ts`.
5. Before launch: do the two-account test, and test a backup restore.

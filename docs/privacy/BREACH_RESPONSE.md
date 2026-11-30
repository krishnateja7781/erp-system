# Personal data breach response runbook

Applies to the student & staff portal under India's Digital Personal Data Protection Act, 2023 (DPDP Act) and the DPDP Rules, 2025.
Keep a printed or offline copy: you may need it when the app is down.

> Not legal advice. Have the institution's counsel review this before go-live.

## What counts as a breach

Any **unauthorised processing, accidental disclosure, acquisition, sharing, use, alteration, destruction or loss of access** to personal data. That includes:

- an admin page or API reachable without the right role,
- a file link (submission, note, photo) shared outside the people allowed to see it,
- an email, export or report sent to the wrong people,
- a lost or stolen laptop or phone holding exports (contact lists, attendance CSVs, data downloads),
- leaked keys (`SUPABASE_SERVICE_ROLE_KEY`, database passwords) or an admin account taken over,
- data deleted or encrypted by an attacker, or lost without a backup.

## Roles

| Role | Who | Set in |
| --- | --- | --- |
| **Breach owner**: decides within hours whether an incident is a breach, sends all notices, files the 72-hour report | `NEXT_PUBLIC_BREACH_OWNER_NAME` (defaults to the privacy officer) | `.env.local` |
| **Privacy officer**: public contact for users and the Board | `NEXT_PUBLIC_PRIVACY_OFFICER_*` | `.env.local` |
| **Technical lead**: contains the incident and preserves evidence | Name them here: ______________ | this file |

## Timeline

| When | Action |
| --- | --- |
| **Hour 0** | Someone notices something wrong. Tell the breach owner immediately. Note the time: the 72 hours run from when the institution **became aware**. |
| **Hours 0–4** | **Contain**: revoke leaked sessions or keys, deactivate compromised accounts (Students / Staff → Deactivate), take the faulty page offline, change passwords. **Preserve evidence**: export the Access log (Privacy & Data → Access log) and server logs; do not delete anything. |
| **Within hours** | Breach owner decides: breach or not. Record the decision and the reason either way. |
| **Without delay** | **Notify every affected user** (template A) by in-app announcement (Admin → Notifications) **and** email. If the app is down, use the offline contact list (Privacy & Data → Breach readiness → Download CSV). |
| **Without delay** | **Intimate the Data Protection Board** (template B): what happened, when, where, likely impact. |
| **Within 72 hours** | **Detailed report to the Board** (template C): facts, cause, who did it if known, measures taken, notices sent. If you need more time, request it from the Board **in writing** before the 72 hours end. |
| **After** | Fix the root cause, add a test that would have caught it, and review this runbook. |

## Where to look

- **Privacy & Data → Access log**: who viewed or changed whose personal data (profile and fee views, edits, deactivations, exports, consent and privacy-request handling). Kept 2 years.
- `audit_log` table: every change to marks, fees, fee payments and student records, with old and new values.
- `login_events` table: sign-ins with time, IP address and browser. Kept about 13 months.
- Hosting and database provider logs.

## Template A: notice to each affected user

> **Subject:** Security incident affecting your [Institution] portal account
>
> Dear [Name],
>
> **What happened.** On [date] we discovered that [plain description: e.g. "a link to some uploaded assignment files could be opened by people outside your classroom"]. It affected [which data: e.g. your name, college ID and assignment files] between [start] and [end].
>
> **What this could mean for you.** [Concrete consequences, e.g. "someone could have seen your submitted work. Your password and payment details were not affected."]
>
> **What we've done.** [Contained how, e.g. "We closed the link on [date], reviewed the access logs and reported the incident to the Data Protection Board of India."]
>
> **What you can do.** [Specific steps, e.g. "Change your portal password from Settings. Be careful with emails asking for your details: we will never ask for your password."]
>
> **Questions.** Contact [Privacy officer name] at [email] / [phone]. You may also complain to the Data Protection Board of India.
>
> [Institution]

## Template B: initial intimation to the Data Protection Board (without delay)

- Data Fiduciary: [Institution name, address]
- Contact: [Breach owner name, email, phone]
- Nature of the breach: [what happened]
- When it happened / when discovered: [dates and times]
- Where: [system, e.g. "student portal file storage"]
- Personal data and people affected: [categories; approximate number; whether any are children under 18]
- Likely impact: [on the people affected]
- Containment so far: [steps]

## Template C: detailed report to the Board (within 72 hours)

1. Updated, detailed description of the breach: nature, extent, timing and location.
2. Facts and circumstances, and the cause.
3. Who caused it, if known.
4. Measures taken or proposed to reduce risk and prevent recurrence.
5. Findings about the people who caused it, where known.
6. Remedial measures taken.
7. Copies of, and dates of, the notices sent to affected users.

## Readiness checklist (review each term)

- [ ] Breach owner and technical lead are named above and in `.env.local`.
- [ ] A fresh offline contact list was downloaded this month and stored securely.
- [ ] Templates A–C are filled with the institution's details.
- [ ] Database backups run, and a restore was tested this year.
- [ ] Everyone with admin access knows to report incidents to the breach owner immediately.

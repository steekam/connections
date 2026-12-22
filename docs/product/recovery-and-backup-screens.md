# Recovery and backup screens (decided 2026-12-06)

The shape of these screens. **Not built:** "How I sign in", the readable copy and the offline opener. **Switched off:** people I trust, so Ways back in shows two rows and a new phone offers the recovery page or another phone.

## Principles

- **At most three ways back on screen:** the recovery page, saved everywhere with a synced passkey, and people I trust.
- **One next step at a time**, never a list of tasks.
- **Fixed defaults, no settings:** any 2 of 3 trusted people, and a 24-hour wait.
- **No cloud storage connections, no backup-age reminder**, and a second phone is not presented as a way to recover.

## Sign-up

A passkey where the browser supports it, otherwise a password, with no choice screen. Then the recovery page, saved and confirmed, is required before the first family.

## Me > Ways back in

- The top line is "Your family is safe", or the one missing thing.
- Rows: **Recovery page** (show again, or save now), **Saved everywhere** (status only), **People I trust** (offered once the family has a few people).
- One button for the most useful step not yet done.
- Home prompts only when the page is not saved, or when nobody is trusted and the family is more than a handful of people. The prompt can be dismissed for a week.

## Me > People I trust

Any two together can help you get back in; one alone cannot see or recover anything. The rules are in `docs/architecture/trusted-recovery.md`.

## Me > Download a copy of my family

- **Locked copy:** opens in Tawi, sealed with the recovery words or a password.
- **Readable copy:** GEDCOM and a spreadsheet, for any other tool. The screen warns that anyone with the file can read it, and asks for the password or passkey first.
- A small page published with each release should open a locked copy offline, with no Tawi server.

## Locked phone, "I cannot get in"

The recovery page or another phone reopens the family already on the phone. "Delete this phone's copy and sign in again" appears only when the server had everything this phone held, and it asks to confirm.

## New phone, "I can't sign in"

1. Use my recovery page (type or scan the 24 words).
2. Ask my trusted people. Every remaining phone can stop it during the wait.
3. Restore a locked copy from a file.

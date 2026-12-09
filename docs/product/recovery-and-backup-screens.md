# Recovery and backup: the screens (decided 2026-12-06)

The source of truth for the shape of these screens. Where a worker brief differs, this wins.

**In the current build (2026-12-09):** trusted people is switched off, so Ways back in has two rows
and recovery offers the recovery page or another phone. "How I sign in", the readable copy and the
offline opener are not built.

## Principles

- **Three ways back, no more on screen.** Recovery page, saved everywhere with a synced passkey, people I trust. Everything else lives where it belongs or is cut.
- **One next step at a time.** Never a list of tasks.
- **Fixed defaults.** 2 of 3 trusted people, a 24-hour delay on a recovery request. No settings screen for either.
- **No cloud targets in this version.** Google Drive, Dropbox and OneDrive are not built; the paused Google Drive work is in the local tag `archive/backup-google-drive`.

## Sign-up

1. Name and how to sign in: a passkey where the browser supports it, a password otherwise. One default, no choice screen.
2. **Recovery page.** Save or print it, then confirm it was saved. Required before the first family.
3. Start the family. The header shows "Saved everywhere" once the locked copy reaches the server.

## Me (the list)

Ways back in · Add another phone · Download a copy of my family · How I sign in · Recent activity · Writing size · Privacy · Send feedback

## Me > Ways back in

- **Top line:** "Your family is safe" when the page is saved and the server copy exists; otherwise the one missing thing ("Save your recovery page").
- **Three rows:**
  1. **Recovery page**: saved and confirmed, or not. Action: show it again, or save it now.
  2. **Saved everywhere**: status only (with a synced passkey, a new phone signs in and the family returns). No task.
  3. **People I trust**: offered once the family has a few people. None, or N of 3 set up, with names and when last confirmed. Action: choose people.
- One button for the most valuable step not yet done. No "More ways" section.
- **Home prompt** only when the page is not saved, or when no one is trusted and the family has more than a handful of people. Dismissible for a week.

## Me > People I trust

Choose three people (an account holder the keeper shares with, or anyone through a link and a spoken code). Plain explanation: any two of them together can help you get back in; one alone cannot see or recover anything. Removing a person gives new shares to the rest.

**A trusted person's inbox:** "X asked for your help to get back in." Call them first, then confirm. They can never read the family.

## Me > Add another phone

Unchanged. It is how a keeper uses Tawi on a tablet or laptop too, not a recovery step.

## Me > Download a copy of my family

Two choices, in plain words:

- **Locked copy:** restores into Tawi. Sealed with your recovery words or a password.
- **Readable copy:** a standard genealogy file (GEDCOM) plus a spreadsheet, for any other tool. Unlocked: the screen warns that anyone with the file can read the family, and asks for the password or passkey first.

A small standalone page, published with every release, opens a locked copy offline with the recovery words and offers the readable copy. It works with no Tawi server.

## Me > How I sign in

Change a password, add or remove a passkey. Not part of Ways back in.

## On a locked phone, "I cannot get in"

The same recovery page or other phone reopens the family already on the phone. "Delete this phone's
copy and sign in again" is offered only when the server had everything the phone held, and asks to
confirm.

## On a new phone, "I can't sign in"

1. **Use my recovery page** (type or scan the 24 words).
2. **Ask my trusted people.** Starts a request; waits 24 hours by default; every remaining phone and the email can cancel it.
3. **Restore a locked copy** (a file).

## Not on any screen

Second phone as a recovery option, a backup-age nudge, threshold and delay controls, cloud storage connections.

# Backup to the user's own cloud: plan

Status: proposal from 2026-12-06 for the "later" part of brief 25. **Nothing here is built.** Every family is already on the server as ciphertext, and a person can save a locked copy by hand. This would keep a second copy outside Tawi automatically.

## Providers

| Provider | Works from a phone PWA? | Auth | Narrowest scope | Review | Cost | Risk |
|---|---|---|---|---|---|---|
| Google Drive | Yes | Code + PKCE, but a "Web application" client must still send `client_secret` [5], so a token Worker exchanges and refreshes. Without it: 1-hour tokens and a consent popup each run | `drive.appdata`, non-sensitive, hidden folder [1][2] | Basic and brand verification; Testing mode caps 100 users and expires refresh tokens in 7 days [4] | Free | Drive terms on backup use unclear [3] |
| Dropbox | Yes (API v2 allows browser calls) | Code + PKCE with `token_access_type=offline`: long-lived refresh token [6]. Refresh without the secret: staff say yes, a developer reports 400 [7]; **unknown** | App folder `/Apps/Tawi` | Development status allows 500 accounts; free production approval due 2 weeks after 50 users [8] | Free | Low |
| OneDrive | Yes, personal accounts only | Code + PKCE as SPA: refresh token lasts **24 h, fixed** [9]. Through the Worker as a confidential client: 90 days | `Files.ReadWrite.AppFolder` (`approot`), labelled preview [10][11] | Entra registration; publisher verification **unknown** | Free | Preview scope |
| iCloud | **No** automatic backup | No file API. CloudKit JS needs our own container, an API token and the user's Apple ID sign-in [12]; private-database use from the web is reported unreliable [12]; containers likely need the Apple Developer Program [14] | Private database of our container | Apple membership | $99/yr [13] | High |

- **The provider sees only ciphertext**: today's backup file (`packages/crypto/src/backup.ts`), with only a kit hint and timestamp in clear, named `tawi-<random>.tawi`.
- **Installed-PWA redirect is unknown**: iOS may finish OAuth in a browser sheet outside the PWA. Test on iOS and Android before choosing redirect or popup.
- **Size and rate limits do not bind**: a family without photos is kilobytes to a few MB, one request on every provider (Dropbox allows 150 MB per call).
- **iCloud stays manual**: the existing share sheet's "Save to Files → iCloud Drive". Safari lacks `showSaveFilePicker`, so the PWA cannot rewrite an iCloud file later.
- **Token Worker** (`/backup-auth/:provider/token`): exchanges and refreshes, stores nothing, holds the Google and Microsoft secrets. The phone keeps the refresh token sealed in its vault. A malicious server could use a token it saw to delete or roll back backup files; it already holds the same ciphertext, and restore shows the date first (threat model §4.6). Add this to threat model §4.1.

## Adapters

One package with one small adapter per provider: connect, disconnect, put, get, list, remove, and quota where the provider has one. Errors: `revoked`, `quota`, `offline`, `rate-limited`, `not-found`, `provider`. Adapters use plain `fetch` (no third-party scripts) and handle bytes only; encryption stays in `apps/app/src/account/backup.ts`. Keep the 3 newest files per family.

## Key and recovery words

Automatic backup uses the **recovery-kit key only**: the phone already keeps the kit (`deviceRecord().kit`), so it encrypts without asking. Password backups stay manual; the app never stores that password. After the kit is replaced, the next run re-encrypts and deletes older files, which the old kit still opens. To restore on a new phone, the person unlocks Tawi, connects the same provider, picks a dated file and opens it with the kit; crypto-design §11 rules apply.

## Scheduling, failure, copy

- A PWA gets no guaranteed background run. Back up on open when the last copy is over 24 h old and 2 minutes after the last edit, at most hourly. Me shows "Last copy in Google Drive: today, 14:05", amber after 7 days, with "Back up now".
- `revoked`: mark disconnected, "Tawi can no longer reach your Google Drive. Connect again." `quota`: "Your Google Drive is full." `offline`: retry next open, silently. Never block editing.
- Elder copy: "Keep a copy of your family in your Google Drive. It is locked: Google cannot read it. To open it you need your recovery page."

## Phases

| Phase | Work | Effort |
|---|---|---|
| 0 | Test the unknowns on real phones: PWA redirect, Dropbox secret-free refresh, Drive terms | S |
| 1 | Package, Google Drive adapter, token Worker; manual "Save to my Google Drive" and restore | M |
| 2 | Automatic runs, "last copy", revocation, telemetry | M |
| 3 | Dropbox adapter | S |
| 4 | OneDrive adapter | S–M |
| — | iCloud through CloudKit JS: only if the owner buys an Apple membership | L |

## Open questions for the owner

1. Under whose name are the Google, Microsoft and Dropbox apps registered? Brand verification needs a cleared domain.
2. Do you accept that the token Worker sees refresh tokens?
3. Is iCloud worth $99 a year? We recommend not.

## Recommendation

Build phase 0, then **manual "Save to my Google Drive" on the `BackupTarget` interface with the token Worker**. Most pilot keepers likely use Android with a Google account (unconfirmed), the scope needs no sensitive review, and it reuses the existing encrypted backup.

## Sources

1. https://developers.google.com/workspace/drive/api/guides/api-specific-auth
2. https://developers.google.com/workspace/drive/api/guides/appdata
3. https://developers.google.com/drive/api/terms ; https://discuss.google.dev/t/request-for-official-contact-google-drive-api-express-prior-written-consent-for-backup-use-case/408879
4. https://support.google.com/cloud/answer/15549945 ; https://developers.google.com/identity/protocols/oauth2/production-readiness/overview
5. https://developers.google.com/accounts/docs/OAuth2UserAgent ; https://ktaka.blog.ccmp.jp/2025/07/oogle-oauth2-and-pkce-understanding.html
6. https://dropbox.tech/developers/using-oauth-2-0-with-offline-access ; https://developers.dropbox.com/oauth-guide
7. https://www.dropboxforum.com/discussions/101000014/using-refresh-token-without-client-secret/584036
8. https://www.dropbox.com/developers/reference/developer-guide
9. https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens
10. https://learn.microsoft.com/en-us/onedrive/developer/rest-api/concepts/special-folders-appfolder
11. https://learn.microsoft.com/en-us/onedrive/developer/rest-api/concepts/permissions_reference
12. https://developer.apple.com/documentation/cloudkitjs ; https://developer.apple.com/forums/thread/795097
13. https://developer.apple.com/support/enrollment/
14. https://developer.apple.com/forums/thread/651070

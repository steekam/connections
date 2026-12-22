# Claims on the landing page

Each claim on https://tawi.steekam.me and what shows it is true. When the app changes, change the page and this table together.

| Claim | Evidence |
|---|---|
| Choose two people in your family and it shows how they are related | `apps/app/src/screens/relations/finder.tsx`; picture `answer` |
| It is free and opens in your phone’s browser | No payment code in `apps/app` or `apps/api`; PRODUCT.md "Operating Context" |
| Add what an elder tells you as a note about a person | `apps/app/src/screens/note.tsx`; picture `note` |
| Write "about 1918" when nobody is sure of a year | PRODUCT.md "approximate dates"; pictures `answer` and `tree` |
| Each wife and her children have their own house; every house is drawn the same way | `apps/app/src/chart/layout.ts` ("every household has one shape"); DESIGN.md "The Equal Houses Rule"; picture `tree` |
| A child can be marked adopted, step or foster | `apps/app/src/screens/add-relative.tsx`, "Adopted, step or foster child?" |
| The same family can be seen as a list | `apps/app/src/screens/list.tsx`; picture `houses` |
| A relative answers a link in the browser, without an account, types their name and may skip everything else | `apps/app/src/screens/sharing/their-side.tsx` ("Type your name first."), `ask-their-side.tsx` ("They need no account"); picture `relative` |
| You choose what from an answer is added | `apps/app/src/screens/sharing/review-suggestions.tsx`; picture `review` |
| An invited relative makes a free account, then talks to you so you can let them in | `apps/app/src/screens/sharing/join.tsx` ("Make your account first", "When they call, read them these safety numbers"), `share.tsx` ("Call them") |
| We keep a locked copy, so a new phone can get your family back | PRODUCT.md "Operating Context" (every family is kept on the server as ciphertext); Help guide `get-back-in.md` |
| The Tawi team cannot open your family | `apps/app/src/screens/privacy.tsx`; PRODUCT.md "Operating Context" |
| The team can see the account, how big the family is, when it changes, which accounts share it and a sign-in email address, but no name, date, place or photo in the family | `apps/app/src/screens/privacy.tsx`. That screen also lists how many families, and that a link was made and answered. A sign-in phone number is stored only as a keyed hash; an email address is also stored readable, in `account_emails` (`apps/api/src/handlers/accounts.ts`) |
| The first person you invite looks after the family with you and can change everything, including who sees it. After that you choose who can change and who can only look | `apps/app/src/screens/sharing/share.tsx`: while there are fewer than two keepers the invite is always `owner`; `roleWords`; picture `access` |
| Someone taken out gets nothing new, but keeps what is on their phone | `share.tsx`: "They keep what is already on their phone. They get nothing new" |
| A lost phone does not lose the family; password, recovery page, or fingerprint or face | `apps/app/src/screens/account/sign-in.tsx`, `ways.tsx`; Help guide `get-back-in.md`. No recovery has been completed on a real phone yet |
| With every way back in lost and no other phone signed in, you cannot get back in | `sign-in.tsx` `Recover` ("Use my recovery page", "Use my other phone"). Trusted people are off (`TRUSTED_RECOVERY`) |
| Simple mode has bigger writing (20px, not 18px) and bigger buttons (56px, not 48px) | `packages/tokens/tokens.css`, `:root[data-simple]`; pictures `usual` and `simple` |
| There are two bigger writing sizes after that | `apps/app/src/shell/text-size.tsx`: Bigger, Biggest |
| Works without internet; the locked copy goes up when connected | `apps/app/src/account/account.ts` ("Works without internet"), `shell/save-status.tsx` |
| The couple check says whether the tree connects two people, and through whom, with both of them there; not a DNA test or medical advice | `apps/app/src/screens/relations/finder.tsx` ("Check before a marriage"), `couple.tsx` ("We are both here. Show us") |
| A change to the tree can be undone until Tawi is closed | The Undo message stays ten seconds (`ui/toast.tsx`, `UNDO_MS`); then `shell/header-menu.tsx` offers "Undo the last change"; `state/undo.ts` keeps the last 50 |
| A person removed from the tree can be brought back for 30 days | `apps/app/src/screens/removed.tsx`; `data/recently-removed.ts`, `KEPT_DAYS = 30` |
| No app store; can be added to the home screen; works on a laptop | PRODUCT.md "Operating Context"; Help guide `install-on-home-screen.md` |
| You start with a name, then fingerprint, face or a password, then the recovery page, then your parents | `apps/app/src/screens/account/sign-up.tsx` (first name and sex; a password also needs a phone number or email), `choose-lock.tsx`; Help guide `add-your-family.md` |

## Left out on purpose

| Claim | Why |
|---|---|
| "Any change can be taken back" | Undo is forgotten when Tawi is closed; sharing steps cannot be undone |
| "Tawi looks across every family that has shared with you" | The finder reads one family, plus people linked across families |
| "You can take their access away at any time", said alone | They keep what is already on their phone |
| "Easy enough for grandparents", "A grandmother can use Tawi on her own" | Not tested with older people |
| "Free, on any phone" | Not tested on every phone |
| "Every feature stays" in Simple mode | Not checked |

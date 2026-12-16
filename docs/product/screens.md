# Screens

## Rules every screen follows

These come from the brief's elder-friendly requirement and from Nielsen's heuristics and Norman's design principles. A screen that breaks one is a bug.

1. **One task per screen.** One primary button, full width, at the bottom within thumb reach. At most one secondary action shown as a text link.
2. **Plain words.** "Add a child", "Share with a relative", "Your family". Never "node", "edge", "entity", "sync", "key", "decrypt" in the main UI. Crypto words appear only in Settings → Security, and even there with a plain line under each.
3. **Readable by default, bigger on request.** Body text 18 px, with Bigger (24 px) and Biggest (28 px); tap targets 48 px; contrast WCAG AA at minimum, AAA for body text. Simple mode (opt-in) is the elder profile: 20 px text, 56 px targets, words under every icon, one task per screen.
4. **Undo everywhere.** Every add, edit, delete and link shows a 10-second "Undone? Undo" bar. Deletes go to "Recently removed" for 30 days.
5. **No dead ends.** Every empty state and error says what happened and offers one next step. Back always works; the header always shows where you are ("Kamau's family › Njoroge").
6. **Offline is normal.** No screen blocks on network except sign-up, accepting an invite and joining a group. A small cloud icon in the header shows "Saved on this phone" or "Saved everywhere"; tapping it explains in one sentence.
7. **No read aloud.** A "Read this to me" option was built and then removed on 2026-12-05 (user decision); the header menu holds writing size, feedback and undo only.

## Navigation map

```
                 ┌──────────────┐
                 │  Welcome     │──► Sign in ──► Account recovery
                 └──────┬───────┘
                        ▼
                 Sign up (name, passkey/password)
                        ▼
                 Recovery kit (must finish or "remind me")
                        ▼
                 First person: "Add your name" ──► Tree, with a hint line
                        ▼
┌──────────────────── HOME (bottom bar) ────────────────────┐
│ Family        Search        Connections        Me         │
└──┬──────────────┬─────────────┬──────────────────┬────────┘
   │              │             │                  │
   ▼              ▼             ▼                  ▼
Tree view ◄──► Simple list   Search results   Settings
   │                            │             ├ Security & recovery kit
   ▼                            ▼             ├ Text size
Person page ◄───────────────────┘             ├ Devices
   ├ Edit person                              ├ Recently removed
   ├ Add relative ──► Add person / Link existing
   ├ Add relationship (partner, parent type)
   ├ Review suggestions (from relatives; voice later)
   └ Same person? ──► Same-person review ──► (other tree's editor) Approve link

Connections tab:
   ├ How are we related? (finder)
   ├ Possible matches ──► Same-person review
   ├ Waiting for you ──► Approve a same-person link
   ├ Groups ──► Group page ──► Share a tree with group
   └ Shared with me (trees others shared)

Family tab header menu:
   ├ Share this tree ──► Invite (link / person) ──► Manage access (revoke)
   ├ Print ──► Template picker ──► Preview ──► Save PDF
   └ Switch tree

Deep links (outside the app):
   /invite/<token>#<key>  ──► Accept invite (sign up inline if needed)
   /group/<token>#<key>   ──► Join group
```

The bottom bar has four tabs with icon plus label (never icon only). An elder can turn on "Simple mode" (Settings, or offered on first run if they choose "Someone is helping me"), which keeps every tab and the tree, opens Family in the simple list, and puts a search field, "How are we related?", a "Share with a relative" row and the recovery and answers notices on Home.

## Screen inventory

Format: **Purpose** · **Key elements** · **Primary action** · **Empty / error** · **Elder notes**.

### 1. Welcome / onboarding
- **Purpose:** Explain the app in three sentences and the privacy promise in one.
- **Key elements:** Illustration of a family; "Keep your family's story. Only the people you choose can see it, not even us." The family is kept safely on our servers, locked, so a lost phone does not lose it; "Install on this phone" hint (PWA install prompt, platform-specific instructions for iOS Share → Add to Home Screen).
- **Primary:** "Start my family". Secondary: "I already have an account".
- **Empty/error:** Unsupported browser → "This phone's browser is too old. Try Chrome or Safari." with a link that copies the URL.
- **Elder:** "Add your name" offers Simple mode: "Will someone older use this phone?"

### 2. Sign up
- **Purpose:** Create an account and the encryption keys.
- **Key elements:** Name; phone number or email (for invites and recovery contact only); "Use this phone's fingerprint or face" (passkey, derived with the PRF extension) as default where the platform supports it; "Use a password instead" link. Copy: "Your family is kept safely on our servers, locked so only you and the relatives you share with can open it. Not even the Tawi team can."
- **Primary:** "Create my account".
- **Empty/error:** Passkey not supported → falls back to password with a strength meter in words ("Strong enough"). Offline → "You need internet for this one step."
- **Elder:** Passkey first because it removes the password. No password rules shown until they fail.

### 3. Recovery kit
- **Purpose:** Make sure the account can be recovered without the server holding keys.
- **Key elements:** Plain explanation: "If you lose your phone, sign in on a new one and your family comes back. If you also lose your passkey, your password and this page, nobody can open it. Not even us." Three options, at least one required: Print or save PDF kit (QR + 24 words); Choose 2–3 trusted relatives (social recovery, later phase); Add another device. Checkbox "I've put it somewhere safe".
- **Primary:** "Save my recovery kit".
- **Empty/error:** "Remind me later" keeps the same words for next time; Home shows a persistent yellow card until done. Print fails → "Save as PDF" and "Show words on screen".
- **Elder:** Kit PDF prints large, with a box "Keep with your important papers (title deed, ID)". Helper can print it for the elder.

### 4. Home
- **Purpose:** Get back to the family fast and see what needs attention.
- **Key elements:** "Your family" card (tree name, people count, last change); "Continue where you left off"; up to three cards: "Recovery kit not saved", "3 suggestions from Brian to review", "Possible match in Esther's tree", "Mercy asks you to approve a link"; big buttons "Add someone" and "How are we related?".
- **Primary:** Open the family.
- **Also:** A card says "Mercy wants to join" while an invited relative waits. A member who may only look reads "You can look" and who can make changes.
- **Empty:** No tree yet → "Add your name".
- **Elder:** In Simple mode, Home is the simple list itself, with a search field, "How are we related?", a "Share with a relative" row and the recovery and answers notices above it.

### 5. Tree view (graph)
- **Purpose:** See the shape of the family.
- **Key elements:** Pan/zoom canvas centred on a focus person; person cards (photo, name, years); partnership connectors showing each partnership as its own joining bar, children hanging from the bar of their two parents, or from a single parent if there is no partnership; line style per parent type (solid biological, dashed adopted/step/foster, dotted unknown); "Centre on me" button; generation depth control (± generations); toggle to "List".
- **Primary:** Tap a person → they are selected, with labelled add buttons around the card (parent, partner, sibling, child) and a panel: "Open page", "Edit", "Focus on this branch". Wide windows keep the panel at the right, with "Add a relative" and the add form in it; a phone uses a bar and a sheet, and the chart shows where the new person will land. A button with no room around the card is in the phone’s bar instead. A person with several partners is asked "Who is the other parent?" in the form; wide windows also list "Child with <partner>" in the panel.
- **Also:** Tap a marriage diamond → "Add a child" of that couple. "Focus on this branch" shows two generations up and three down, with "Show everyone" to leave. With a person selected, cards that are not their parents, partners, children, brothers or sisters are drawn quietly. A generation name that would be cut or lie under an add button is left out. The Undo message sits at the top of the tree screen, clear of the add buttons and panel. A member who may only look sees no add or change controls here, in the list or on a person's page. Keys: Enter selects, P, C, S and R add, Escape lets go.
- **First family:** The tree opens with the person’s own card chosen and one hint line (parents, then the father’s wives, then children per mother) with "Not now".
- **Empty:** One person → ghost cards "Add mother", "Add father", "Add partner", "Add child" around them.
- **Error:** Tree too big to draw on this phone → draws 3 generations around focus with "Show more" at edges.
- **Elder:** Never the default in Simple mode. Plus/minus buttons for zoom besides pinch.

### 6. Simple list view
- **Purpose:** Browse the family with no gestures beyond scrolling.
- **Key elements:** Focus person at top; grouped sections "Parents", "Partners", "Children (with Wambui)", "Children (with Wairimu)", "Brothers and sisters", "Grandchildren"; each row 72 px with photo, name, one-line relation ("your half-brother"); tap row → that person becomes focus; breadcrumb back.
- **Primary:** Tap a person.
- **Empty:** Section absent rather than "0 children" unless it is the focus person's own empty section, which shows "Add a child".
- **Elder:** This is the elder's main view. Relation labels are always relative to the signed-in person.

### 7. Person page
- **Purpose:** Everything about one person, and the place to add relatives.
- **Key elements:** Photo, full name, other names (nickname, maiden, clan name); born/died with approximate dates ("about 1931", "1950s"); place; "How this person is related to you"; relatives grouped as in list view; notes; "Private details" section (e.g. birth parent of an adoptee), visible only to editors; "Same person as…" links; header menu: Edit, Remove, "Is this the same person as someone else?".
- **Primary:** "Add a relative" (opens chooser: parent, partner, child, brother/sister).
- **Empty:** Few details → "Add a photo", "Add when they were born" prompts, each skippable.
- **Elder:** large text and one task per screen; a helper reads entries back aloud.

### 8. Add / edit person
- **Purpose:** Create or change one person with the minimum required.
- **Key elements:** Title says the relationship: "Add a child of Kamau". Required: first name only. Optional: other names, sex/gender (with "Prefer not to say"), born (year / month / day each optional, "about" toggle), alive or died, place, photo. For a child: "Who is the other parent?" with choices from Kamau's partners, "Someone else", "Not known". Parent type chooser defaulting to "Born to" (biological) with "Adopted", "Step", "Foster", "Guardian", "Not sure".
- **Primary:** "Save".
- **Empty/error:** Possible duplicate while typing ("There is already a Mwangi, son of Njoroge, born about 1950. Is this him?") → link instead of create.
- **Elder:** Date entry by a big year picker with "about" toggle, never a calendar grid.

### 9. Add relationship
- **Purpose:** Link two existing people, or change how they are linked.
- **Key elements:** Partnership: partner, type (married, traditional marriage, living together, partners, other), started/ended (optional, approximate), order among partners (optional, "first wife" etc. if the family uses it), "still together" toggle. Parent link: parent, child, type.
- **Primary:** "Link them".
- **Error:** Impossible link (person as own ancestor) → plain explanation, link not created. Unusual but possible (parent younger than 12) → warning, allow.
- **Elder:** Reached mostly through Add person; rarely needed directly.

### 10. Review suggestions
- **Purpose:** Let an editor accept or reject changes someone else suggested. One review step for every source: relatives with "See and suggest" access now, voice later (brief decision 11).
- **Key elements:** Header "Brian suggested 2 changes"; one card per change: "Add Zawadi as Brian's daughter", "Change Otieno's birth year from 1960 to about 1958"; each card shows who suggested it and when, the current value beside the proposed one, and "Yes, add" / "Change" / "Not right"; cards that match an existing person say "This looks like Mwangi already in your family" and default to linking, not creating.
- **Primary:** "Add the ones I said yes to".
- **Empty:** "Nothing to review."
- **Elder:** Cards one at a time in Simple mode ("1 of 9").

### 11. Voice capture (later, not in MVP)
Deferred by brief decision 11. When it comes, it is one screen with one large record button, a "Who is talking?" picker and a privacy line that matches the chosen processing mode. Its output is a set of suggestions that open in screen 10, so voice adds no new review UI.

### 12. Search
- **Purpose:** Find a person across all trees the user can see.
- **Key elements:** One large box; fuzzy match on all names, tolerant of diacritics (Wanjikũ / Wanjiku), apostrophes (Ochieng' / Ochieng) and small spelling differences; results show name, years, parents' names and which tree; filter by tree.
- **Primary:** Tap result → Person page.
- **Empty:** "No one called 'Akoth' in the trees you can see. Add Akoth?"
- **Elder:** One result per row with photo.

### 13. Share / invite
- **Purpose:** Give a chosen relative access to a tree.
- **Key elements:** Who: pick an existing contact in the app, or "Send a link" (WhatsApp, SMS, copy); what they can do: "See" / "See and suggest changes" / "Edit"; for how long: "Always" / "30 days" / "7 days"; branches (later): whole tree or one branch.
- **Primary:** "Send invite".
- **Error:** Offline → invite is queued, link only works after sync; the screen says so.
- **Elder:** Elders rarely share; the helper does. Wording: "Brian will be able to see everyone in this family."

### 14. Accept invite
- **Purpose:** Let someone with no account get from link to tree in under a minute.
- **Key elements:** "Achieng invited you to see 'Ochieng family'"; inviter's name and photo; "Is this the person you expected?" safety line; Sign up inline (name + passkey) or Sign in; then recovery kit (can defer); then lands on the tree centred on "Where are you in this family?" (pick yourself or "I'm not in it yet").
- **Primary:** "Open the family".
- **Error:** Link expired or revoked → "This invite no longer works. Ask Achieng for a new one." with a button that opens WhatsApp to Achieng if known. Link missing the key part (copied badly) → explain, ask for a fresh link.

### 15. Manage access
- **Purpose:** See and change who can see a tree.
- **Key elements:** List of people and groups with role and expiry; pending invites; "Remove access" per row; "Stop all invite links".
- **Primary:** Per row "Change" or "Remove".
- **Note:** Removing access is honest about limits: "Brian can no longer see new changes. Anything he already saw may still be on his phone."

### 16. Groups
- **Purpose:** List groups; create or join one.
- **Key elements:** Group cards (name, members, trees shared); "Create a group"; "Join with a link".
- **Group page:** members, which trees each shared, "Share my tree with this group", "Leave group", admin: invite link, remove member.
- **Empty:** "Groups let a church, clan or friends find how they're related. Create one?"

### 17. "How are we related?" finder
- **Purpose:** Explain the connection between any two people the user can see.
- **Key elements:** Two person pickers ("You" prefilled); result in one sentence ("Wanjiru is your second cousin once removed"); path drawn as a short vertical chain through the common ancestor(s); half-relations stated ("half second cousins: you share one great-grandparent, Njoroge, through different wives"); multiple paths listed if more than one; "unconfirmed" badge on any step that relies on a match nobody has confirmed, and "waiting for approval" on one that only the user has confirmed; limits line ("Your tree goes back 4 generations, Kevin's 3").
- **Primary:** "Check".
- **Empty/none:** "No connection found in the trees you can see. That doesn't mean you aren't related; it means these trees don't show it." Suggest: "Ask an elder about [person]" and "Ask Kevin to share more of his family".
- **Elder:** Swahili kinship terms option (later: "binamu").

### 18. Same-person review
- **Purpose:** Decide whether two records in different trees are one person.
- **Key elements:** Side-by-side cards with names, dates, places, parents, children; matching fields highlighted, conflicting fields flagged; "Same person", "Not the same", "Not sure (ask later)".
- **Primary:** "Same person".
- **Effect statement** (brief decision 9), shown above the button: "We'll ask an editor of each family to approve. Until they do, only you see this link." If the user edits one of the trees, that side is approved on the spot and the statement says so: "Your family: approved by you. Esther's family: waiting."
- **After confirming:** the user's own view shows the link at once with a "Waiting for approval" badge; the finder may use it, marked unconfirmed.

### 18a. Approve a same-person link
- **Purpose:** Let an editor of a tree decide whether a link proposed by someone else gets written into that tree.
- **Reached from:** Home card "Mercy thinks Wanjiku in your family is the same person as her grandmother"; Connections → "Waiting for you (1)"; a badge on the person page.
- **Key elements:** Who proposed it and their relation to the editor if known; side-by-side comparison as in screen 18, with "your family" always on the left; what approving does in one line: "Wanjiku will show a link to Mercy's family. Nothing in your family is changed or merged."; what the other side sees ("Mercy's family has already approved"); an optional note from the proposer.
- **Primary:** "Yes, same person". Secondary: "Not the same" and "Ask me later".
- **After "Not the same":** optional reason ("different village", "different parents", free text) sent back to the proposer; the suggestion never returns for this pair.
- **Error:** The person was removed or edited since the proposal → "Wanjiku's details changed since Mercy asked. Check again." with the updated comparison. The proposer lost access to the tree → proposal closes with "Mercy can no longer see your family."
- **Elder:** Elders who are editors see the same card; "Ask me later" is prominent so nobody approves under pressure.
- **Status the proposer sees:** on their person page and in Connections: "Waiting for Esther's family", "Approved by both", or "Esther's family said not the same: different parents".

### 19. Print templates and preview
- **Purpose:** Make a printable family chart or flipbook on the device.
- **Key elements:** Template gallery (wall chart, descendants of one person, flipbook with one family per page, funeral programme family page, reunion name tags); options: starting person, generations, include photos, include living people's dates or not; live preview; page size (A4, A3, Letter).
- **Primary:** "Save PDF" (then the system share/print sheet).
- **Error:** Too many people for one page → suggests A3 or the flipbook.
- **Note:** Optional "Send to a print shop" is a separate, explicit export with a warning that the PDF leaves the app unencrypted.

### 20. Settings
- Sections: Profile; Text size and Simple mode; Security (recovery kit status, devices, passkeys, change password); Recently removed; Export my data (encrypted backup and GEDCOM, later); Delete account.

### 21. Account recovery
- **Purpose:** Get back in on a new phone.
- **Key elements:** Choices in order of ease: "Use my other phone" (scan QR shown there); "Use my recovery kit" (scan QR or type 24 words, with word autocomplete); "Use my password" or "Use my passkey". Every way brings back the account, then downloads and opens every family from the server, shared families included, with no backup file; "Ask my trusted relatives" (later). Clear statement: "We cannot reset this for you, because we never have your key."
- **Primary:** depends on choice.
- **Error:** Wrong words → which word looks wrong. No method available → honest dead end with a way forward: "Start a new account. Relatives who shared trees with you can share them again." This is the only accepted dead end and the copy says so kindly.

## Wireframes (8 most important screens)

Phone width, roughly 360 px. `[ ]` is a button, `( )` a choice, `▢` a photo.

### Home

```
┌──────────────────────────────────┐
│ Good morning, Achieng      ☁ ✓  │
├──────────────────────────────────┤
│ ┌──────────────────────────────┐ │
│ │ ▢  Ochieng family            │ │
│ │    86 people · changed today │ │
│ │    [ Open the family  › ]    │ │
│ └──────────────────────────────┘ │
│                                  │
│ ⚠ Your recovery kit isn't saved  │
│   [ Save it now ]                │
│                                  │
│ ✎ Brian suggested 2 changes     │
│   [ Review ]                     │
│                                  │
│ ┌─────────────┐ ┌──────────────┐ │
│ │  ＋          │ │  ⇄  How are  │ │
│ │ Add someone │ │ we related?  │ │
│ └─────────────┘ └──────────────┘ │
├──────────────────────────────────┤
│ Family  Search  Connections  Me  │
└──────────────────────────────────┘
```

### Tree view (graph)

```
┌──────────────────────────────────┐
│ ‹ Ochieng family    List | Tree  │
├──────────────────────────────────┤
│            ┌────────┐            │
│            │▢Ochieng│            │
│            │ ~1920–88│           │
│            └───┬────┘            │
│      ┌─────────┼──────────┐      │
│  ┌───┴──┐  ┌───┴──┐  ┌────┴─┐    │
│  │▢Akoth│  │▢Adhia│  │▢Anyan│    │
│  │wife 1│  │wife 2│  │wife 3│    │
│  └──┬───┘  └──┬───┘  └──┬───┘    │
│   ┌─┴─┐     ┌─┴──┐     ┌┴┐       │
│  Otieno..  Odhiambo..  Auma      │
│  (4)       (6)         (5)       │
│                                  │
│         [◎ Me]  [－] [＋]         │
├──────────────────────────────────┤
│ Family  Search  Connections  Me  │
└──────────────────────────────────┘
 Line key: ── born to  ╌╌ adopted/step  ·· not known
```

### Simple list view (elder)

```
┌──────────────────────────────────┐
│ ‹ Back            Aa  🔊 Read    │
├──────────────────────────────────┤
│  ▢  Njoroge                      │
│     your father · about 1905–1979│
├──────────────────────────────────┤
│ Wives                            │
│  ▢  Wambui      your mother    › │
│  ▢  Wairimu     your stepmother› │
├──────────────────────────────────┤
│ Children with Wambui             │
│  ▢  Kamau       you            › │
│  ▢  Nyokabi     your sister    › │
├──────────────────────────────────┤
│ Children with Wairimu            │
│  ▢  Mwangi      your half-brother│
│  ▢  Gachanja    your half-brother│
├──────────────────────────────────┤
│ [ ＋ Add a child of Njoroge ]     │
└──────────────────────────────────┘
```

### Person page

```
┌──────────────────────────────────┐
│ ‹ Ochieng family            ⋯   │
├──────────────────────────────────┤
│        ▢▢▢                       │
│     Brian Otieno                 │
│     Born 1998, Kisumu            │
│     Your cousin                  │
├──────────────────────────────────┤
│ Parents                          │
│  ▢ Otieno (father)             › │
│  ▢ Grace Adongo (mother)       › │
│ Brothers and sisters (half)      │
│  ▢ Kevin, ▢ Akinyi, +2         › │
│ Children                         │
│  ▢ Zawadi                      › │
├──────────────────────────────────┤
│ Notes                            │
│  "Moved to Nairobi in 2016"      │
├──────────────────────────────────┤
│ [ ＋ Add a relative ]             │
└──────────────────────────────────┘
```

### Add a child

```
┌──────────────────────────────────┐
│ ✕          Add a child of Kamau  │
├──────────────────────────────────┤
│ First name                       │
│ ┌──────────────────────────────┐ │
│ │ Wanjiru                      │ │
│ └──────────────────────────────┘ │
│ Other names (optional)           │
│ ┌──────────────────────────────┐ │
│ └──────────────────────────────┘ │
│ Other parent                     │
│ (•) Wanjiku (Kamau's wife)       │
│ ( ) Someone else                 │
│ ( ) Not known                    │
│ How is Wanjiru Kamau's child?    │
│ (•) Born to him  ( ) Adopted     │
│ ( ) Step  ( ) Foster  ( ) Other  │
│ Born     [ about ☐ ] [ 1962 ▾ ]  │
│ ▸ More details (photo, place)    │
├──────────────────────────────────┤
│ [          Save           ]      │
└──────────────────────────────────┘
```

### Approve a same-person link

```
┌──────────────────────────────────┐
│ ✕       Is this the same person? │
├──────────────────────────────────┤
│ Mercy Wambui (St. Peter's Guild) │
│ thinks these are one woman:      │
│ ┌──────────────┬───────────────┐ │
│ │ YOUR FAMILY  │ MERCY'S FAMILY│ │
│ │ ▢ Wanjiku    │ ▢ Wanjiku     │ │
│ │   Muthoni    │   Muthoni     │ │
│ │ b. ~1931  ✓  │ b. 1933    ✓  │ │
│ │ Gatundu   ✓  │ Gatundu    ✓  │ │
│ │ father:      │ father:       │ │
│ │  Kamau    ⚠  │  Kimani    ⚠  │ │
│ └──────────────┴───────────────┘ │
│ "My mother says she married      │
│  twice." — Mercy                 │
│                                  │
│ If you say yes, Wanjiku shows a  │
│ link to Mercy's family. Nothing  │
│ in your family changes.          │
│ Mercy's family: approved ✓       │
├──────────────────────────────────┤
│ [      Yes, same person      ]   │
│ [ Not the same ]  [ Ask later ]  │
└──────────────────────────────────┘
```

### Share with a relative

```
┌──────────────────────────────────┐
│ ✕     Share "Ochieng family"     │
├──────────────────────────────────┤
│ Who?                             │
│ [ Send a link (WhatsApp, SMS) ]  │
│ [ Pick someone already here   ]  │
│                                  │
│ What can they do?                │
│ (•) See the family               │
│ ( ) See and suggest changes      │
│ ( ) Change the family            │
│                                  │
│ For how long?                    │
│ (•) Always ( ) 30 days ( ) 7 days│
│                                  │
│ They will see all 86 people,     │
│ including photos and notes.     │
├──────────────────────────────────┤
│ [       Create invite link   ]   │
└──────────────────────────────────┘
```

### How are we related?

```
┌──────────────────────────────────┐
│ ‹      How are we related?       │
├──────────────────────────────────┤
│ [ You (Njeri)        ▾ ]         │
│ [ Kevin Mwangi       ▾ ]         │
├──────────────────────────────────┤
│ You and Kevin are                │
│ THIRD COUSINS                    │
│ if two records are the same      │
│ person (not confirmed yet).      │
│                                  │
│      Wanjiru (~1880) ⚠ check     │
│       │              │           │
│   Gathoni         Muthoni        │
│       │              │           │
│    Wairimu        Kariuki        │
│       │              │           │
│     Mama           Kevin's dad   │
│       │              │           │
│      You           Kevin         │
│                                  │
│ [ Check if Wanjiru is the same ] │
│ Your tree: 5 generations back.   │
│ Kevin's: 4. Older links unknown. │
└──────────────────────────────────┘
```

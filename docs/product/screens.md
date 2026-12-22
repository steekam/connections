# Screens

The rules every screen follows, and the choices per screen that the code does not explain. Current pictures are in `docs/design/screens/`. The recovery and backup screens have their own file, `recovery-and-backup-screens.md`. Screen numbers are fixed, because code comments cite them.

## Rules every screen follows

A screen that breaks one is a bug.

1. **One task per screen.** One primary button, full width, within thumb reach at the bottom. At most one quiet link beside it.
2. **Plain words.** "Add a child", "Share with a relative", "Your family". Never "node", "entity", "sync", "key" or "decrypt".
3. **Readable by default, bigger on request.** Sizes are in `DESIGN.md`. Simple mode is the opt-in profile for elders.
4. **Undo everywhere.** Every add, edit, delete and link shows Undo for ten seconds. Deleted people stay in "Recently removed" for 30 days.
5. **No dead ends.** Every empty state and error says what happened and offers one next step. Back always works.
6. **Offline is normal.** Only sign-up, accepting an invite and other steps that need the server may wait for the network. The header says "Saved on this phone" or "Saved everywhere".
7. **No read aloud.** It was built and removed on 2026-12-05 (user decision).

The bottom bar has four tabs in words: Family, Search, Connections, Me.

## Screens

### 1. Welcome
Primary: "Start my family". Quiet: "I already have an account". A browser that is too old gets told which one to use.

### 2. Sign up
A passkey first, because it removes the password; a password where passkeys are not supported. No password rules appear until one fails.

### 3. Recovery page
Say it plainly: lose the phone and the family comes back when you sign in; lose the passkey, the password and this page too, and nobody can open it, not even us. "Remind me later" keeps the same words, and Home shows a card until the page is saved. It prints large, with "Keep with your important papers".

### 4. Home
Gets people back to the family and shows what needs them: the recovery page not saved, someone waiting to join, answers to review. In Simple mode Home is the family list itself, with search, "How are we related?" and "Share with a relative" above it. With no family yet, it asks for a name.

### 5. Tree view
- Each partnership has its own bar, and children hang from the bar of their two parents. Line styles differ by parent type.
- Tapping a person selects them and shows add buttons around the card. When a person has several partners, the form asks "Who is the other parent?" every time, so nobody becomes a half-sibling by mistake.
- "Focus on this branch" shows two generations up and three down.
- A member who may only look sees no add or change controls, here or anywhere.
- Undo sits at the top of this screen, clear of the add buttons.
- Keys: Enter selects; P, C, S and R add; Escape lets go.

### 6. Simple list
One person at the top, then Parents, Partners, "Children with Wambui", "Children with Wairimu", and so on. Tapping a row moves the focus to that person. Relations are always relative to the signed-in person. This is the elder's main view and needs no gesture beyond scrolling.

### 7. Person page
Everything about one person, and "Add a relative". Private details show only to people with access to them.

### 8. Add or edit a person
Only a first name is required. The title says the relationship: "Add a child of Kamau". Dates allow a year alone and "about", never a calendar grid. While typing, warn about a likely duplicate and offer to link instead.

### 9. Link two people
Refuse only the impossible (someone as their own ancestor), with a plain reason. Warn about the unlikely, and allow it. The order of partners is optional and never changes how a house is drawn.

### 10. Review suggestions
One review step for every source of changes. Each change shows who suggested it and the current value beside the proposed one. A person who looks like someone already in the family defaults to linking, not creating.

### 12. Search
Each result shows parents and family, so that two people with one name can be told apart.

### 13–15. Share, accept, manage access
See `workflows.md` §4 and §10. Removing someone says what it cannot do: "Anything he already saw may still be on his phone."

### 17. How are we related?
- The sentence leads ("Wanjiru is your second cousin once removed"), then the path as a short chain. All paths are listed, not only the shortest.
- Half relations say through whom. A step that rests on an unconfirmed link is marked.
- "No connection found in the trees you can see" never reads as "not related". Say how far back each side goes, which side is thin, and that some parents are unknown.
- The couple check gives its verdict first, then the percentage, then a separate "same clan" line, because clan rules differ from genetic closeness.

### 18. Same person in two families
Side by side, with what matches and what conflicts. The proposer sees at once that both families must approve and that only they see the link until then. The approving editor always sees "your family" on the left, what the other family will see, and that nothing in their family is merged. "Ask me later" is prominent, so nobody approves under pressure. "Not the same" is remembered for that pair.

### 19. Print (not built)
Everything is drawn on the phone. Living people show by name only unless the keeper chooses otherwise. Sending a PDF to a print shop is a separate step that warns that the shop can read it. One page per house suits a flipbook.

### 21. Get back in
Offer the ways in order of ease. Never ask someone to choose between things they do not understand. If nothing works, say so kindly and give the one way forward: start a new account and ask a relative to share again.

# Use cases

Five personas, each with the job they hire the app for, concrete scenarios, and what success looks like. Scenarios name the hard family shapes on purpose: the data model and every screen must handle them without special modes.

## 1. Keeper: Achieng, 41, Nairobi

Achieng runs the family WhatsApp group and is the one cousins call when they need a phone number. She has a smartphone, a laptop at work, and patchy data at her mother's home in Kisumu.

**Job to be done:** "When relatives ask how someone fits in, I want one place that holds the whole family, so I stop answering the same questions and nothing is lost when the old people go."

**Scenarios**

- **Polygamous family.** Her grandfather Ochieng married three wives. Each wife had 4–7 children. Achieng adds Ochieng, then adds three partnerships to him, each with its own start year (one only "about 1952"). Children attach to Ochieng plus the right wife. The tree groups each wife's children under that partnership, side by side, with no wife shown as "first" unless Achieng records an order.
- **Child outside marriage.** Her uncle Otieno has a son, Brian, with a woman he never married. Achieng adds Brian with Otieno as biological father and the mother by name, with no partnership between them. Brian appears under Otieno, beside his half-siblings, not hidden in a footnote.
- **Adoption.** Her cousin Akinyi was adopted by Achieng's aunt. Achieng links Akinyi to the aunt and the aunt's husband as "adopted". She also knows the birth mother's first name and adds her as "biological" with a privacy note. The tree shows adoptive parents by default; the biological link shows on Akinyi's page only.
- **Unknown parent.** Her great-grandmother's father is unknown. Achieng adds "Unknown father" as a placeholder so the line still makes sense, and the app marks it as a gap to fill later.
- **Offline at mum's house.** She edits the tree on a weekend with no data; changes sync on Monday.

**Success:** 50+ people entered in her first week; relatives stop asking her for "the list"; at least three relatives open the shared tree.

## 2. Elder: Mzee Kamau, 78, Nyeri

Kamau remembers five generations but reads only large print and has never typed on a phone. His granddaughter Wanjiru set up the app for him.

**Job to be done:** "Before I go, I want what I know to be written down correctly, in my own words, without having to learn a machine."

**Scenarios (MVP: no voice features)**

- **Talking while a helper types.** Kamau says: "My father Njoroge had two wives. The first, Wambui, gave birth to me, Kamau, and my sister Nyokabi. The second, Wairimu, had Mwangi and Gachanja." Wanjiru enters it on the "Add a child of Njoroge" screen. Each child screen asks "Who is the other parent?", so she picks Wambui or Wairimu with one tap.
- **Checking it back.** Wanjiru turns on "Read this to me" on Njoroge's page. The phone reads out "Njoroge. Wives: Wambui, Wairimu. Children with Wambui: Kamau, Nyokabi…" and Kamau corrects her: "no, Gachanja was Wambui's". She changes Gachanja's other parent in two taps; undo is there if he changes his mind.
- **Browsing alone.** Kamau opens the app on his own and sees the simple list: his name at the top, then "Your children (6)", "Your grandchildren (21)", each a big row with a photo. He never has to pinch or pan.
- **Later (voice, deferred by the brief):** Kamau dictates directly; the app turns the recording into suggestion cards that go through the same review step as a relative's suggested changes. Nothing enters the tree without a human tap.

**Success:** 20+ people from Kamau's memory are in the tree, each read back to him and confirmed; he can browse alone in the simple list; he never sees a technical word or a dead end.

## 3. Relative / viewer: Brian, 26, Dubai

Brian is Otieno's son from outside marriage. He grew up away from his father's side and works abroad.

**Job to be done:** "I want to see where I fit in my father's family and who my relatives are, without having to ask awkward questions."

**Scenarios**

- **Accepting an invite without an account.** Achieng sends Brian a link on WhatsApp. He taps it, creates an account in two steps, and lands on the tree centred on himself.
- **Adding his branch.** Brian has a daughter. The tree is "view and suggest" for him, so he adds her as a suggestion; Achieng approves it.
- **Search.** He types "Akoth" and finds three people with that name, each shown with their parents so he can tell them apart.

**Success:** Brian finds himself in the tree within 30 seconds of opening the link; he suggests at least one person, and Achieng approves it.

## 4. Group member: St. Peter's Women's Guild, 30 families

Mama Grace leads a church women's group in Kiambu. Thirty members each keep a tree. They want to know how they are connected and to plan a joint family day.

**Job to be done:** "I want our members to discover who among us is related, without anyone seeing more of another family than they chose to share."

**Scenarios**

- **Joining a group.** Grace creates the group "St. Peter's Guild" and shares a join link in the church WhatsApp group. Each member who joins chooses which of their trees to share with the group (or none, just to receive).
- **Discovery across 30 trees.** On Mercy's phone the app decrypts the 30 trees shared with the group and finds that Mercy's grandmother and Esther's great-aunt look like the same woman (same name, same village, birth year within two years). It suggests: "Wanjiku Muthoni in Esther's tree may be your grandmother. Check?"
- **Approving the link.** Mercy confirms. The link is private to Mercy until an editor of each tree approves it. Mercy edits her own tree, so she approves her side at once; Esther gets "Mercy thinks your great-aunt Wanjiku is her grandmother" and approves after checking with her mother. Only then do both trees show the connection.
- **Leaving.** Esther leaves the group; her tree stops syncing to other members' devices and disappears from their view.
- **Old phones.** Some members have 2 GB Android phones. Matching 30 trees (maybe 6,000 people) must finish in the background without freezing the app.

**Success:** At least one real connection confirmed between two members' families; no member's tree is visible to people outside the group; matching finishes on a low-end phone in under a minute.

## 5. Couple checking relation: Njeri and Kevin, both 28

They plan to marry. Njeri's mother is from Kevin's father's home area and both families have a Wanjiru generations back.

**Job to be done:** "Before we commit, we want to know honestly whether we are related and how closely, privately, between the two of us."

**Scenarios**

- **Sharing with each other only.** Each shares their tree with the other for 30 days, view only. Neither family's keeper needs to be involved if each holds a copy or has view rights they can re-share (see Decisions needed in `mvp-scope.md` on re-sharing).
- **Running the check.** Njeri opens "How are we related?", picks herself and Kevin. The app shows either "No connection found in the trees you can see (5 generations back on your side, 4 on Kevin's)" or a path: "Your great-great-grandmother Wanjiru and Kevin's great-great-grandmother Wanjiru may be the same person. If so, you are third cousins."
- **Honest limits.** The result always says how far back each tree goes and that "no connection found" is not "not related".
- **Ending the share.** After the check they let the shares expire; the app reminds them on the day.

**Success:** The couple gets an answer they understand in plain words, with its limits stated, in one session; neither family's tree is exposed to anyone else.

## Cross-cutting needs from these scenarios

| Need | Comes from |
|---|---|
| Multiple partnerships per person, concurrent or sequential, with optional order | Polygamous family |
| Parent link without a partnership | Child outside marriage |
| Parent link types (biological, adopted, step, foster, guardian, unknown) and which one shows by default | Adoption |
| Placeholder people ("Unknown father") | Unknown parent |
| Partial and approximate dates ("about 1952", "1950s") | All elders' memories |
| One review step for any suggested change (relatives now, voice later) | Elder, relative |
| Read aloud of a person's page so an elder can check entries | Elder |
| Same-person links approved by an editor of each tree | Church group, couple |
| A list view that needs no pan/zoom | Elder |
| "Suggest" permission between view and edit | Relative |
| Groups with per-member choice of trees | Church group |
| Background on-device matching that copes with thousands of people | Church group |
| Relationship finder that states its limits | Couple |
| Time-limited shares | Couple |
| Sensitive fields visible only on the person page (birth parent of an adoptee) | Adoption |

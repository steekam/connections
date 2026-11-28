# Competitor benchmark

Research date: 28 November 2026. Sources are linked inline. Where a claim comes from a vendor's own marketing, or I could not confirm it, the text says so.

## Conclusions first

1. **No product combines our four needs.** Mainstream sites are cloud-readable and built around public trees, records and DNA. Open-source tools are private only if you host them yourself, and they are built for researchers, not elders. African apps are early and mostly marketing pages. E2EE apps (Ente, Proton, Excalidraw) solve sharing but know nothing about families.
2. **Polygamy is handled everywhere the same way: several two-person families that share one partner.** GEDCOM 7, Gramps and our domain model all agree. The difference between products is the display: most charts assume one spouse and hide or scramble the others.
3. **"How are we related?" is common but weak.** FamilySearch and Geni show one path, usually the shortest. Gramps' Deep Connections and Geni's newer feature show several. GeneWeb alone computes a consanguinity percentage. None explains half-relations through different wives in plain words.
4. **Elder-friendliness only exists in storytelling products** (Remento, StoryWorth): no app, one question at a time, answer by phone or link. No genealogy product does this.
5. **The E2EE sharing patterns we need already exist and are proven**: a key in the URL fragment (Excalidraw, Ente), per-item keys wrapped for each member (Ente, Proton), and a delayed trusted-contact handover (Bitwarden, Ente Legacy).

## Comparison table

Legend: ✅ good · ◐ partial · ❌ none · ? unconfirmed.

| Product | Privacy model | Sharing model | Polygamy / complex families | Elder-friendly | Offline | Relationship finder | Printing | Price | Platform |
|---|---|---|---|---|---|---|---|---|---|
| **Ancestry** | Server reads all; trees can be public; living people shown as "Private" to non-editors | Per-tree roles: Guest, Contributor, Editor; separate "can see living people" | ◐ several spouses; half-sibling labels need manual fixes | ❌ | ❌ | ◐ per-person relationship to home person | ◐ via MyCanvas partner | Subscription; DNA upsell | Web, iOS, Android |
| **MyHeritage** | Server reads all | Family site members | ◐ several spouses | ❌ | ✅ Family Tree Builder desktop | ◐ Theory of Family Relativity (record-based) | ✅ charts + family book PDF | Free to 250 people online, then paid | Web, apps, Windows/Mac |
| **FamilySearch** | One shared public world tree for the dead; living people visible only to whoever entered them; private Family Group Trees | Open editing of the world tree; up to 10 private family groups | ◐ several spouses; chart views hide some | ❌ | ? | ◐ "View My Relationship", one path; user-to-user needs both to opt in | ✅ free fan/pedigree charts | Free | Web, iOS, Android, "FamilySearch Africa" app |
| **Geni** (MyHeritage) | Server reads all; aims at one World Family Tree | Collaborative profiles, managers | ◐ | ❌ | ❌ | ✅ blood + in-law paths, multiple paths; diagrams are Pro | ◐ | Free + Pro | Web, apps |
| **Findmypast** | Server reads all | Tree-to-tree hints, messaging | ◐ | ❌ | ❌ | ❌ | ◐ | Free tree; records subscription | Web, apps |
| **WikiTree** | One public shared tree; living profiles cannot be Public or Open | Privacy levels + Trusted Lists | ◐ | ❌ | ❌ | ✅ relationship finder | ◐ | Free | Web |
| **Gramps (desktop)** | Local files; fully private | None built in (file sharing) | ✅ any number of families per person, user-ordered | ❌ researcher UI | ✅ | ✅ relationship calc + Deep Connections (all paths) | ✅ many reports | Free, GPL | Win/Mac/Linux |
| **Gramps Web** | Self-hosted server reads data | Multi-user with permission levels | ✅ same model as Gramps | ◐ | ❌ | ✅ | ✅ | Free; you host it | Web |
| **webtrees** | Self-hosted; strong living-person rules | Visitor/member/editor/manager roles | ✅ GEDCOM model | ❌ | ❌ | ✅ relationship charts | ◐ | Free | Web (PHP) |
| **GeneWeb** | Self-hosted or offline | Web server | ✅ | ❌ | ✅ | ✅ relationship + **consanguinity %** | ◐ | Free, GPL | Web (OCaml) |
| **Topola viewer** | Runs fully in the browser; file never leaves the computer | Share a GEDCOM URL | ◐ follows GEDCOM | ◐ read-only, simple | ✅ | ❌ | ✅ PDF/PNG/SVG | Free, open source | Web |
| **family-chart** (JS lib) | n/a (library) | n/a | ◐ `spouses` is an array; layout of many spouses unconfirmed | n/a | n/a | ❌ | ◐ SVG | Free, MIT | JS library |
| **Ente Photos** | E2EE; per-album keys | Albums shared with users or by link; family plan; Library Sharing | n/a | ◐ | ◐ | n/a | n/a | Free tier + paid | All |
| **Proton Drive** | E2EE | Email invite (recipient must join), password links with expiry | n/a | ❌ | ◐ | n/a | n/a | Free + paid | All |
| **Excalidraw** | E2EE; key in URL fragment | Link = key | n/a | n/a | ✅ | n/a | n/a | Free | Web |
| **Bitwarden** | E2EE | Emergency access with waiting period | n/a | ❌ | ✅ | n/a | n/a | Premium feature | All |
| **African apps** (Embo, AfriX, HeritageTree Africa, Oret, Roots, FamilySearch Africa) | Mostly unclear; server-side | Clan / association directories | ? claims, not tested | ? | ? | ? | ? | Mostly free | Android, web |
| **Remento / StoryWorth** | Server reads all; AI transcription | Family members receive stories | n/a | ✅ link-based voice answers, weekly prompt | ❌ | n/a | ✅ hardcover book | ~US$99/yr bundle | Web + link |
| **Storied** | Server reads all | Tree + stories | ? | ◐ | ❌ | ❌ | ✅ StoriedBooks | Paid | Web, apps |
| **Íslendingabók app** | National database, ID-gated | n/a | n/a | ✅ one action | ❌ | ✅ "bump phones" relatedness alarm | n/a | Free for residents | Android (2013) |
| **Dor Yeshorim** | Anonymous ID numbers, no names | Couple exchanges IDs | n/a | ✅ | n/a | ✅ compatible / not recommended only | n/a | Fee | Phone hotline |

## Mainstream genealogy

### Ancestry
- **Borrow:** The separate **"can see living people"** switch on each share, apart from the role ([Ancestry: Who can edit your tree](https://help-redir.ancestry.com/hc/en-us/articles/53933301506835-Who-Can-Edit-Your-Ancestry-Tree), [Living people](https://help-redir.ancestry.com/hc/en-ca/articles/53933332126227-Living-People-in-Family-Trees)). This matches our decision 13 (viewers see names, not dates). The role ladder Guest → Contributor (adds photos and stories) → Editor maps onto our See → See and suggest → Edit.
- **Borrow:** The help article's fix for false "half sibling" labels: add the second parent as an existing person ([Fixing tree relationships](https://help-redir.ancestry.com/hc/en-gb/articles/53933270111123-Fixing-Tree-Relationships-in-the-Ancestry-App)). We should prevent the problem instead: screen 8 asks "Who is the other parent?" every time.
- **Avoid:** DNA results behind a subscription and trial billing; reviewers complain on [Trustpilot](https://www.trustpilot.com/review/ancestrydna.com/kits) and [BBB](https://prod.bbb.org/us/ut/lehi/profile/genealogy/ancestrycom-1166-2003190/complaints?page=2). Ancestry also puts the burden of consent for living relatives on the tree owner ([Privacy for your family tree](https://www.ancestry.com.au/c/legal/PrivacyForYourFamilyTree)).

### MyHeritage
- **Borrow:** **Tree Consistency Checker**: flags children born before parents and inconsistent spellings ([Family Tree Magazine review](https://familytreemagazine.com/resources/software/family-tree-builder/)). Our merge checks in the domain model already list these; surface them as gentle cards, not errors.
- **Borrow:** One-click **family book PDF** with narratives, photos, diagrams and an index ([MyHeritage education](https://education.myheritage.com/article/how-to-create-a-family-tree-chart-or-book-on-myheritage/)). This is the model for WP-25 flipbook.
- **Avoid:** Free tier capped at 250 people online ([review](https://familytreemagazine.com/resources/software/family-tree-builder/)). Billing complaints after free trials: 988 BBB complaints in three years ([BBB](https://prod.bbb.org/us/ut/lehi/profile/genealogy/myheritage-usa-inc-1166-22311143/complaints)).

### FamilySearch
- **Borrow:** **Family Group Trees**, a private tree for living family beside the public one ([FamilySearch blog](https://www.familysearch.org/en/blog/family-group-trees-release)). It proves demand for private family-only spaces.
- **Borrow:** **User-to-user relationship view needs both people to opt in** ([FamilySearch blog](https://www.familysearch.org/blog/en/view-relationship-other-users)). This is the right consent model for the couple case.
- **Borrow:** The honest "Relationship Unknown" message ([help](https://www.familysearch.org/en/help/helpcenter/article/relationship-unknown)), which our screen 17 already improves on.
- **Avoid:** Showing only the shortest path. Users complain it can pick a route through a spouse's family that they don't care about ([community](https://community.familysearch.org/en/discussion/comment/631394/)). Avoid chart views that drop extra spouses or half-siblings; users report former spouses' children "disappear" when they show half-siblings ([community](https://community.familysearch.org/en/discussion/comment/548951)).
- **Note:** FamilySearch Africa targets oral histories searchable by surname, village or tribe ([Google Play](https://play.google.com/store/apps/details?id=org.familysearch.www.twa&hl=en_US)). It is the strongest incumbent in our region, but its tree is public.

### Geni
- **Borrow:** Searching for **both a blood path and an in-law path** with one button, and listing **multiple paths** ([Geni blog: multiple relationship paths](https://www.geni.com/blog/new-multiple-relationship-paths-103928.html)).
- **Avoid:** Paywalling the path diagram (Pro-only since June 2025, per the [Geni blog](https://www.geni.com/blog/new-pro-feature-enhanced-relationship-paths-4031.html)). Avoid the "one World Family Tree" stance, where privacy is the exception ([genealogytools review](https://genealogytools.com/should-you-contribute-to-geni-com-a-review)).

### Findmypast
- **Borrow:** Tree-to-tree hints that open a **private message** to the other tree's owner ([Findmypast help](https://www.findmypast.ie/help/articles/4411068120337-7-family-tree)). It is the same shape as our same-person proposal (screen 18a), done without E2EE.
- **Avoid:** Record hints behind a subscription.

### WikiTree
- **Borrow:** The rule that **living profiles can never be public** ([WikiTree Help: Living People](https://wikitree.com/wiki/Help:Living_People)), and Trusted Lists per profile ([Ownership and control](https://wikitree.com/wiki/Help:Ownership_and_Control)).
- **Avoid:** Its stated aim that no family member should "own and control" the history. Our users explicitly want a keeper to control their tree.

## Open source and self-hosted

### Gramps and Gramps Web
- **Borrow:** The family model: a person can belong to any number of families, and **the user orders their families** (by date or by choice) in the Relationship view ([Gramps forum](https://gramps.discourse.group/t/multiple-spouses-primary-wife-concubines-offspring/7804), [sort order thread](https://gramps.discourse.group/t/graph-view-sort-order-of-children-after-adding-second-marraige/6931/6)). This confirms our `rank` field.
- **Borrow:** Children whose mother is unknown go in a **family with only the father** ([same forum thread](https://gramps.discourse.group/t/multiple-spouses-primary-wife-concubines-offspring/7804)). This matches our single-parent links.
- **Borrow:** **Deep Connections** lists all relationship paths, not just the closest ([forum](https://gramps.discourse.group/t/deep-connections-gramplet/1202)). Avoid its known bug: it won't reuse a person already on a found path, so it misses double relationships ([forum](https://gramps.discourse.group/t/algorithm-for-deep-connections-gramplet/8197)). Polygamous and cousin-marriage families produce exactly these double relationships, so WP-04 must test them.
- **Borrow:** Bidirectional sync and full export of data, media and accounts ([Gramps Web README](https://github.com/gramps-project/gramps-web)) as a trust signal.
- **Avoid:** A researcher UI with dozens of views and jargon ("gramplet", "family", "event reference").

### webtrees
- **Borrow:** Its privacy defaults: **when it is unclear whether someone is alive, assume they are living** ([webtrees privacy](https://webtrees.net/user/privacy/)). Our `LifeStatus` rule already does this. Also: a living person can be visible while some facts stay private.
- **Avoid:** Privacy rules spread over tree, record-type and record levels. They are powerful but hard to explain.

### GeneWeb
- **Borrow:** **Consanguinity shown as a percentage on the person page and in relationship results** ([GeneWeb docs](https://homestead.omerzu.de/geneweb/gw/doc/en/consang.htm), [Wikipedia](https://en.wikipedia.org/wiki/GeneWeb)). It is proven at scale on Roglo (millions of people). This is the model for the couple check on screen 17.
- **Avoid:** A 1990s web UI.

### Topola viewer
- **Borrow:** "**Your files do not leave your computer.** No code runs on the server" ([Topola README](https://GitHub.com/PeWu/topola-viewer)). It is the same promise as ours and is easy to state. It also exports to PDF, PNG and SVG, and it shows that interactive charts work fully client-side.
- **Avoid:** Nothing major; it is a viewer, not an editor.

### family-chart (donatso)
- **Borrow:** The person-card data shape (`rels: {spouses[], children[], parents[]}`) and the SVG/HTML card split ([GitHub](https://github.com/donatso/family-chart), [API docs](https://donatso.github.io/family-chart)).
- **Caution:** I found no evidence that it lays out many concurrent spouses well. Decision 14 already chose dagre + custom SVG, and this research supports that choice.

## Privacy-focused and E2EE apps

### Excalidraw (encrypted links)
- **Borrow:** The key goes after `#` in the share URL, so browsers never send it to the server ([Excalidraw blog](https://plus.excalidraw.com/blog/end-to-end-encryption)). Our `/invite/<token>#<key>` deep link already uses this.
- **Avoid:** Treating the link as the only secret. Browser history and bookmarks keep the fragment ([Hemmelig docs](https://docsearch.algolia.com/mcp/docs/repo/hemmeligorg/hemmelig.app)). Pair invite links with expiry and one-time claim.

### Ente Photos
- **Borrow:** **Every album has its own key**, and "Library Sharing" shares all albums at once without weakening E2EE ([Ente blog](https://ente.com/blog/library-sharing/)). The same pattern lets one person share all their trees with a spouse.
- **Borrow:** **Legacy**: trusted contacts can recover the account ([Ente help](https://help.ente.io/photos/features/account)). It is the closest existing model for social recovery for elders.
- **Borrow:** Their write-up on building shareable links for encrypted albums ([Ente blog](https://ente.io/blog/building-shareable-links)) is a reference for WP-14.

### Proton Drive
- **Borrow:** **Password-protected links with expiry**, with advice to send the password through a different channel ([Proton blog](https://proton.me/blog/file-sharing-proton-drive)). This suits the couple case: share for 7 days and read the code aloud.
- **Avoid:** Making recipients create an account before they can see anything ([Proton support](https://proton.me/support/drive-sharing-files-via-non-proton-email)). Our inline sign-up on screen 14 should stay under a minute.

### Bitwarden emergency access
- **Borrow:** A trusted contact asks for access, **access is granted automatically after a waiting period the owner chose, unless the owner rejects it** ([Bitwarden help](https://bitwarden.com/help/emergency-access/)). This is the right shape for "an elder dies and the tree should pass to a child". It also works for social recovery: the elder gets days to say "That's not me".

### Standard Notes
- Shared vaults reportedly use X25519 invitations, so membership changes never need the server to know vault keys ([openapps summary](https://openapps.pro/apps/standard-notes), secondary source). Standard Notes is now part of Proton ([Proton news](https://proton.me/news/proton-standard-notes-join-forces)). It is a useful reference only; the [open-source repo](https://GitHub.com/standardnotes/app) is the place to read the details.

### tldraw
- I did not find evidence that tldraw offers E2EE sharing, so it is not a model here (not researched in depth).

## African and extended-family products

None has independent reviews. Everything below comes from store listings and vendor pages.

- **Embo**: clan networks and royal lineages; **lineage disputes go to verified elders** ([Google Play](https://play.google.com/store/apps/details?id=com.embo.app&hl=en_US)). Borrow the idea that elders confirm, and do it through our suggestion-review step, not a central authority.
- **AfriX**: clan and ethnic ties in any writing system, community verification, "on-chain anchoring" ([Google Play](https://play.google.com/store/apps/details?id=org.afrix.app&hl=en)). Avoid blockchain claims: they add trust worries and no family value.
- **HeritageTree Africa**: clan profiles, a clan directory, GEDCOM; mobile apps and "clan leadership voting" are still on the roadmap ([site](https://heritagetree.africa/)). Its public clan directory is the opposite of our private-by-default promise.
- **Ancestral Lineage** (Faciotech Foundation): built around **family associations**, with member directories and event planning ([site](https://ancestrallineage.com/clans)). This validates our Groups screen (16).
- **Oret** (Nairobi) and **Roots** (Nyeri): general family trees with event calendars and messaging ([Oret](https://oret.africa/family-tree/), [Roots](https://roots.co.ke/)).
- **Family Compass**: open-source community genealogy project for Western Kenya ([GitHub](https://github.com/onestoptechsolutions2-jpg/family-compass)). It is a possible pilot partner or a source of domain feedback.
- **Charting Polygamy**: a browser tool that finds polygamous male ancestors in a GEDCOM; **data stays local** ([site](https://thelinguist.github.io/charting-polygamy/chart/instructions)). It is small, but it shows the same "local only" promise used for polygamy.
- **Context:** Kalenjin families check clan names and totems early in courtship to avoid marrying within a clan ([Streamline Feed](https://streamlinefeed.co.ke/news/clan-over-love-ancient-traditions-bar-modern-kenyan-marriages)). Among Somali clans, the primary lineage is normally exogamous ([Wikipedia](https://en.wikipedia.org/wiki/Somali_clan)). The relation check we plan replaces an informal practice that already exists.

## Elder-friendly and storytelling products

### Remento
- **Borrow:** **One prompt a week by SMS or email; the elder taps a link and answers by voice, with no app** ([Storyworth's description of Remento](https://welcome.storyworth.com/blog/remento---how-it-works-pricing-reviews-top-alternatives)). It keeps the storyteller's voice on every page of the book ([Remento](https://www.remento.co/journal/remento-vs-storyworth-2026-the-6-biggest-differences)). Reviewers say it is easy for people who "don't do well with tech" ([Trustpilot](https://www.trustpilot.com/review/remento.co?page=9)).
- **Avoid:** AI transcripts that rewrite the elder's words. Reviewers criticise their accuracy, and Storyworth markets verbatim transcription as better ([Storyworth comparison](https://welcome.storyworth.com/storyworth-vs-remento/)). Avoid AI chat support that promises a human who never replies ([Trustpilot](https://www.trustpilot.com/review/remento.co?page=5)).

### StoryWorth
- **Borrow:** The **gift framing**: a younger relative sets it up for an elder. Our "I'm helping someone" path (screen 1) works the same way.
- **Note:** TNW questions how software rewrites family memory ([TNW](https://thenextweb.com/news/storyworth-voice-tools-family-memory)). This supports keeping originals and showing who wrote what.

### Storied
- **Borrow:** Tree plus stories in one place ([Google Play](https://play.google.com/store/apps/details?id=com.storied)).
- **Avoid:** Reviewers say checking each relative one by one for cousins and siblings is tedious. Show relatives grouped on the person page (we already do this). Avoid refund disputes.

## Relationship calculators and relation checks

- **FamilySearch cousin chart / calculator**: the user picks each person's relationship to the common ancestor ([FamilySearch](https://www.familysearch.org/blog/cousin-chart)). Borrow its plain explanation of "removed", one generation apart ([FamilySearch](https://familysearch.org/blog/en/cousins-removed)), as the "What does this mean?" link on finder results.
- **GeneWeb**: consanguinity as a percentage (above).
- **Gramps Deep Connections** and **Geni multiple paths**: list all paths (above).
- **Íslendingabók app (Iceland, 2013)**: two people **bump phones**, see their nearest common ancestors, and get an alarm if they share a grandparent. Slogan: "Bump the app before you bump in bed" ([Smithsonian](https://www.smithsonianmag.com/legacy_blog/some-icelanders-are-accidentally-dating-a-relative-and-now-theres-an-app-for-that/), [SBS](https://www.sbs.com.au/news/article/app-stops-icelanders-from-dating-their-relatives/7srmfxxe1)). It is the closest precedent to our couple check, but it relies on a national database. We replace that with two shared trees.
- **Dor Yeshorim**: each person gets an anonymous ID; a couple swaps IDs, and the service answers only "not recommended" when both carry the same gene. Otherwise it reveals nothing about either person ([Wikipedia](https://en.wikipedia.org/wiki/Dor_Yeshorim), [Tablet](https://www.tabletmag.com/jewish-life-and-religion/187177/tinder-for-tay-sachs)). Borrow the **minimal-disclosure answer**: the couple check can say "closely related / not closely related in what you can both see" without exposing either family.

## Printing and books

- **MyHeritage**: charts and family book PDFs; users take the PDF to any printer ([MyHeritage education](https://education.myheritage.com/article/how-to-create-a-family-tree-chart-or-book-on-myheritage/)). Also "Sun charts" ([MyHeritage blog](https://blog.myheritage.com/?p=77162)).
- **FamilySearch**: free printable 7-generation fan charts in several styles ([FamilySearch blog](https://familysearch.org/blog/en/printing-fan-chart)).
- **Ancestry**: printing through partner MyCanvas, which needs tree access ([Ancestry help](https://help-redir.ancestry.com/hc/en-gb/articles/53933288216083-Printing-a-Family-Tree), [MyCanvas](https://intercom.help/mycanvas/en/articles/7951295-sharing-your-ancestry-tree-with-mycanvas-support)). Avoid this: the printer reads your tree.
- **Family ChartMasters**: professional wall-chart printing ([OnGenealogy](https://www.ongenealogy.com/family-tree-charts/family-chartmasters-3/)). Our print-shop export (decision 7) should produce a file a shop like this accepts: a single large PDF at A1/A0.
- **Remento / StoryWorth**: a hardcover book is the product people pay for. Families value a physical object.

## Data-ownership worries (context for trust copy)

- 23andMe filed for bankruptcy in March 2025 and was sold to TTAM for US$305m. Customers were not asked for opt-in consent to the transfer ([Axios](https://www.axios.com/2025/03/24/23andme-bankruptcy-what-does-that-mean-data), [Yahoo/AP](https://www.yahoo.com/news/23andme-officially-sold-happen-customers-194104258.html)). This is the clearest recent example of why "even we can't read it" matters. The marketing site (WP-27) can name the risk without naming the company.

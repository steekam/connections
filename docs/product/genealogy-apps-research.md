# Genealogy apps: what they do and what Tawi could borrow

Research date: 2026-12-06. Web research only; no product was signed up to or tested hands-on for this note.

This note looks at the main genealogy apps through the questions Tawi has to answer: how they model families (above all polygamy, adoption and uncertain dates), how they protect living people, how they handle collaboration and duplicates, and what users complain about. It ends with a ranked list of ideas to borrow and a list of things not to copy.

It adds to, and does not repeat, the earlier benchmark in [`docs/research/competitors.md`](../research/competitors.md) and its ranked list in [`docs/research/borrow-list.md`](../research/borrow-list.md). Where an idea is already there, this note points to it rather than restating it. The client's December requests are in [`client-feedback-2026-12.md`](client-feedback-2026-12.md); several items below answer them directly (items 1, 6 and 8 there).

**How sure are the facts?** Each claim cites the page it came from. Prices change often and third-party price pages disagree; treat every price as "about, at the time of writing". A few points come from general product knowledge rather than a page read in this run; they are marked *(not verified this run)*.

---

## 1. Summary

1. **Every serious tool separates "a couple" from "a parent and child", and gives each parent-child link a type.** FamilySearch has five types (biological, adopted, step, foster, guardianship); GEDCOM 7 has four (birth, adopted, foster, sealing) plus "other with a phrase"; Gramps has seven. Tawi already does this. The thing worth copying is the rule that a child can have **more than one set of parents** at once (birth parents and adoptive parents) without either set being "wrong".
2. **Nobody models a polygamous household as a first-class thing.** They all allow many spouses (FamilySearch's limit is reported as 200), but the "house" (a wife and her children) only exists implicitly, as a couple record with children attached. Tawi's "house" is genuinely ahead here. The only products that claim polygamy as a feature are small African apps (Kins, AfriX), with no independent reviews.
3. **Uncertain dates are a solved problem: copy GEDCOM 7's vocabulary.** About, calculated, estimated, before, after, between, from–to, plus a free-text phrase for anything else ("the year of the locusts"). Using the same words makes GEDCOM export lossless.
4. **"When unsure, treat as living" is the universal privacy default.** Ancestry, webtrees and WikiTree all assume a person is living unless a date or a death says otherwise. Tawi's encryption makes living-person hiding less urgent inside a family, but the rule matters for anything that leaves the family: exports, prints, couple checks.
5. **Merging duplicates is where shared trees go wrong.** FamilySearch spent years improving its merge screen (side-by-side view, a recommended survivor, a required reason, undo). Geni needed volunteer "curators" to untangle bad merges. The pattern to copy is: show both, the user picks field by field, write down why, and allow undo.
6. **The best validation tool is MyHeritage's Tree Consistency Checker:** about 37 checks (child older than parent, child born after parent died, parent too young, alive but too old), each one switchable off. Tawi has a few of these already as review cards.
7. **Big sites earn money from records and DNA, and their complaints follow from that:** subscription traps, paywalled tree sizes, copied errors spreading between public trees, and worry about who owns the data. Tawi avoids all of these by design.

---

## 2. Comparison table

| Product | Kind | Who it serves | Tree model | Polygamy | Adoption, step, foster | Living people | Duplicates and merging | Price (approx.) |
|---|---|---|---|---|---|---|---|---|
| Ancestry | Commercial site + DNA | Hobbyists researching records, mostly US/UK | One private tree per user | Many spouses; one "preferred" *(not verified this run)* | Typed parent links *(not verified this run)* | Hidden from anyone not invited | Within your own tree only | $25–$50/month |
| FamilySearch | Free, church-run | Everyone; strongest in record indexing | One shared world tree | Many spouses (reported limit 200) | 5 types; several parent sets | Living people visible only to whoever added them | Possible-duplicate flags, merge screen, undo | Free |
| MyHeritage | Commercial site + DNA | Hobbyists, strong in Europe and Israel | Private family site trees | Many spouses | Typed links | Private by default *(not verified this run)* | Smart Matches across trees | Free to 250 people; ~$89–$299/yr |
| Geni (MyHeritage) | Shared world tree | Collaborative researchers | One shared tree | Many spouses; no special display found | Typed links | Private profiles mergeable only by close relatives | Merge Center, curators | Free; Pro ~$12.95/month |
| WikiTree | Free wiki tree | Volunteer collaborators | One shared tree | Many spouses | Typed links | Living people never public; 7 privacy levels | Merge proposals | Free |
| Gramps / Gramps Web | Open-source desktop + web | Serious researchers | Your own database | Many families per person, user-ordered | 7 child-link types | Privacy flag per record; export filters | Find duplicates tool (Soundex, 3 levels) | Free |
| webtrees | Open-source PHP site | Families self-hosting a site | GEDCOM-native | GEDCOM families | GEDCOM PEDI | Living private; unknown = living | Manual merge | Free (self-host) |
| TNG | Paid PHP site | Self-hosted family websites | MySQL from GEDCOM | GEDCOM families | GEDCOM PEDI | Living-person settings | Manual | $36.99 once |
| Family Tree Maker | Desktop | Ancestry users who want a local copy | Local file synced with Ancestry | Many spouses | Typed links | Local file | Merge in file | ~$80 *(old figure)* |
| Heredis | Desktop + mobile | French-speaking and European hobbyists | Local file | Many spouses | Typed links | Local file | Duplicate search | $85 (Win + Mac) |
| Famberry | Private family site | Families sharing photos and a tree | Hosted tree | Basic | Basic | "Privacy mode" shows first names only | — | Free tier; paid tiers |
| Kindred Britain | Research visualisation | Readers of British history | 30,000-person network | n/a | "Blood, marriage or affiliation" | Historic figures only | n/a | Free (archived) |
| Kins, AfriX, Siyazalana, Afrolineo | Small African projects | African families and diaspora | Varies | Claimed as a feature (Kins, AfriX) | Customary filiation (Kins) | Siyazalana designed around POPIA | — | Unclear |

---

## 3. Mainstream commercial sites

### Ancestry

**What it is.** The largest commercial genealogy company: historical records, user trees and AncestryDNA. A member builds a tree, and "hints" suggest records and other people's trees that may match.

**Who it serves.** Hobbyists researching records, mainly in the US, UK, Canada and Australia.

**Data model.** One tree per user, private or public. Exports GEDCOM. Family Tree Maker syncs with it (below).

**Living people.** People marked living are fully visible only to the owner, and to people the owner invites with a "can see living people" permission. Everyone else sees "Private". If Ancestry cannot estimate whether a person is alive, it assumes they are ([Ancestry help: Living People in Family Trees](https://help-redir.ancestry.com/hc/en-ca/articles/53933332126227-Living-People-in-Family-Trees), [Ancestry privacy for your tree](https://www.ancestry.com.au/cs/legal/PrivacyForYourFamilyTree)).

**Tree privacy settings.** Three levels: public; private but searchable (basic facts about dead people show in search); private and unsearchable. Ancestry suggests keeping speculative trees unsearchable so others don't copy guesses (same source).

**Collaboration.** You cannot edit another member's tree; you can only message the owner. Shared trees have viewer, contributor and editor roles *(not verified this run)*.

**Pricing.** About $24.99/month (US Discovery), $39.99 (World Explorer), $49.99 (All Access), cheaper if prepaid for six months ([Ancestry blog on price rise](https://www.ancestry.com/corporate/blog/were-increasing-our-monthly-subscription-prices-help-provide-you-more-content-and-new-product), [Family Tree Magazine plans explained](https://familytreemagazine.com/websites/ancestry-help/subscription-plans-explained/)).

**Complaints.**
- Errors copied from one public tree to hundreds via hints. Even a private tree's owner sees wrong copies of their family posted by others ([Who Do You Think You Are? magazine: family tree hints](https://whodoyouthinkyouaremagazine.com/tutorials/family-tree-hints), [Vita Brevis: error fatigue](https://wp.vitabrevis.americanancestors.org/2019/03/error-fatigue/)).
- Billing and cancellation complaints ([BBB complaints](https://prod.bbb.org/us/ut/lehi/profile/genealogy/ancestrycom-1166-2003190/complaints?page=2)).
- DNA upsell and data-ownership worries (see the anti-pattern table in [borrow-list.md](../research/borrow-list.md)).

**For Tawi.** The per-share "can see living people" switch (already in borrow-list item 3) and the warning against copying guesses.

### MyHeritage

**What it is.** Commercial genealogy site with records, DNA and photo tools. Each user has a "family site" holding trees; the free desktop program Family Tree Builder syncs with it.

**Who it serves.** Hobbyists, strongly in Europe and Israel; many languages.

**Validation.** The **Tree Consistency Checker** scans a tree for mistakes. MyHeritage says it runs 37 checks; users report issues such as "child older than parent", "child born after death of parent", "parent too young when having a child" and "alive but too old", the last fixable in one click by marking the person dead. Each check can be switched off ([MyHeritage help: Tree Consistency Checker](https://www.myheritage.com/help-center/en/article/how-do-i-use-the-tree-consistency-checker-on-my-family-site), [MyHeritage blog launch post](https://blog.myheritage.com/2017/02/new-online-family-tree-consistency-checker/), [Genea-Musings 2017 review of 3,472 issues](https://www.geneamusings.com/2017/02/checking-out-myheritage-tree.html), [Genea-Musings 2019](https://www.geneamusings.com/2019/09/using-myheritage-consistency-checker-my.html), [MyHeritage wiki: fixing inconsistencies](https://www.myheritage.com/wiki/How_to_fix_inconsistencies_in_your_family_tree)).

**Matching.** Smart Matches compare your tree with other members' trees and suggest people who may be the same; Record Matches do the same against records.

**Pricing.** Free family site holds up to 250 people and 500 MB; past 250 you can view but not add ([MyHeritage help: Basic](https://www.myheritage.com/help/en/articles/12852458-what-do-i-get-with-a-basic-myheritage-subscription)). Premium raises it to 2,500; PremiumPlus is unlimited and is the tier that includes the consistency checker ([MyHeritage help: subscription types](https://www.myheritage.com/help/en/articles/13130253-what-types-of-subscriptions-does-myheritage-offer)). Third-party figures: Premium about $89 first year then $129; Complete about $199 then $299; no monthly plans ([top10.com review](https://www.top10.com/dna-testing/genealogy-comparison/reviews/myheritage)).

**Complaints.** Free trials that turn into charges (988 BBB complaints in three years, cited in borrow-list), and the 250-person cap, which a large polygamous family hits quickly.

**For Tawi.** The consistency checker's list of checks and its per-check off switch. Note that MyHeritage puts it behind its second-highest paid tier; Tawi can make it a default.

### Family Tree Maker (Software MacKiev)

**What it is.** A long-running desktop program for Windows and Mac. Its main selling point is two-way sync with an Ancestry tree ("FamilySync"), with a change log that lists what differs between the local file and the online tree ([MacKiev: FTM](https://mackiev.com/ftm), [What's new in FTM 2024](https://mackiev.com/ftm/ftm2024_whats_new.html), [Family Tree magazine review](https://www.family-tree.co.uk/how-to-guides/family-history-software-review-family-tree-maker-2024-pc)).

**Who it serves.** Ancestry members who want a local copy and better charts and reports.

**Pricing.** One-off purchase; the only firm figures found were for FTM 2017 (download $79.95, upgrade $39.95) ([Family Tree Magazine 2017 review](https://familytreemagazine.com/resources/software/toolkit-software-review-family-tree-maker-2017/)).

**Complaints.** Older versions lost their Ancestry connection when Ancestry changed its API ([MacKiev FAQ](https://www.mackiev.com/familytreemaker/ftm/faq.html)): a reminder that sync tied to someone else's server can be taken away.

**For Tawi.** The **sync change log**: a plain list of what changed between two copies before you accept it. That fits Tawi's review inbox.

### Heredis

**What it is.** French desktop genealogy software, 30 years old, for Windows and Mac with companion Android and iOS apps. Claims over 200 features; the 2025 edition added coloured flags on people, events and media ([Heredis 2025 review](https://genealogysoftware.net/cross-platform/heredis-2025-30-years-of-genealogy/), [Heredis 2026 new features](https://home.heredis.com/en/new-features-2026/)).

**Pricing.** About $84.99 for Windows plus Mac; the free demo is limited to 50 people ([Heredis shop](https://shop.heredis.com/cat-us/1490-heredis-2026-windows-macos.html), [Genea-Musings](https://www.geneamusings.com/2024/09/heredis-2025-anniversary-version-is.html)).

**For Tawi.** Flags on people (a keeper's own "to check with Grandma" marker) are a cheap, useful idea.

---

## 4. Shared "one world tree" sites

These sites try to build a single tree of humanity that everyone edits. They are the opposite of Tawi's model, but they have the most experience of duplicates and conflicts.

### FamilySearch

**What it is.** A free site run by The Church of Jesus Christ of Latter-day Saints, with billions of indexed records and one shared Family Tree.

**Who it serves.** Everyone; it is the default free tool in much of the world, including Africa, where it has recorded village elders' oral genealogies ([FamilySearch Oral Genealogies collection](https://www.familysearch.org/en/search/genealogies/collection/9), [Find your African ancestors](https://www.familysearch.org/en/benin/)).

**Data model.** FamilySearch's tree is built on **GEDCOM X**, its own JSON/XML model. A relationship is its own record with a type, two people and its own facts and sources. Couple types include marriage, divorce, annulment and common-law marriage; parent-child types include biological, adoptive, foster, guardian and step ([FamilySearch developer docs: Relationship](https://www.familysearch.org/developers/docs/api/types/json_Relationship), [gedcomx.org Relationship](https://gedcomx.org/v1/Relationship)). Every conclusion can carry a confidence level, sources and attribution.

**Polygamy.** A person can have many spouses; a moderator gives limits of 200 spouses, 400 children and 100 parents ([FamilySearch community](https://community.familysearch.org/en/discussion/comment/528099/)). Charts are known to hide extra spouses and half-siblings (borrow-list anti-pattern table).

**Adoption, step, foster.** Five types: biological, adopted, step, foster, guardianship. New links default to biological. A child can have several sets of parents at once, for example birth and adoptive. When you change a type you must give a reason ([FamilySearch help: relationship types](https://www.familysearch.org/en/help/helpcenter/article/how-do-i-specify-biological-step-adopted-and-foster-relationships-in-family-tree), [Connecting and correcting relationships](https://familysearch.org/en/help/helpcenter/article/connecting-and-correcting-relationships-in-family-tree)).

**Living people.** A living person you add is visible only to you, not to other users, even close relatives ([FamilySearch help: who can see living people](https://familysearch.org/en/help/helpcenter/article/living-and-confidential-people-in-family-tree)). Families find this confusing: each relative ends up adding their own copy of the same living parents.

**Duplicates and merging.** The best documented workflow of any product:
- A "Possible duplicate" notice appears on a person's page; only close matches are shown.
- "Find similar people" searches for duplicates the system missed; "Merge by ID" handles known ones.
- The merge screen (improved in 2025) shows both people side by side, shows the surviving result, and recommends a survivor.
- The user is asked for a **reason statement**.
- Relationships on the deleted record are lost unless moved across; **merges can be undone**.
- Some merges are blocked (constraints decide which record may survive).

Sources: [Best practices for merging duplicates](https://www.familysearch.org/en/blog/familysearch-merge-duplicates), [Improved merge experience](https://www.familysearch.org/en/help/helpcenter/article/using-the-improved-merge-experience-in-family-tree), [Merge 2025 update](https://www.familysearch.org/en/blog/family-tree-merge-2025-update), [How to decide two records are the same person](https://www.familysearch.org/en/help/helpcenter/article/how-do-i-decide-if-two-records-in-family-tree-are-about-the-same-person), [Find similar people](https://familysearch.org/en/help/helpcenter/article/how-do-i-search-family-tree-to-find-possible-duplicates), [Developer docs: merging](https://developers.familysearch.org/main/docs/merging).

**Sourcing.** Sources attach to people and to individual facts and relationships; "reason statements" explain conclusions.

**Pricing.** Free.

**Complaints.** Strangers overwrite your work in the shared tree; only the shortest relationship path is shown; extra spouses are hidden in some views; living relatives cannot be shared between family members.

**For Tawi.** The merge workflow (side by side, field-by-field choice, reason, undo); "explain your change" on relationship type edits; several parent sets per child.

### Geni

**What it is.** A shared world tree owned by MyHeritage. Free accounts have unlimited profiles; Pro adds tree matches, better search and relationship-path tools ([Geni Pro signup](https://www.geni.com/pro/signup/), [Geni blog: enhanced relationship paths](https://www.geni.com/blog/new-pro-feature-enhanced-relationship-paths-4031.html)).

**Conflicts.** The Merge Center lists two kinds of trouble: **tree conflicts** (likely duplicates among a person's close family, such as two sets of parents) and **data conflicts** (a merged profile carrying two different values for the same fact) ([Geni blog: Merge Center](https://www.geni.com/blog/?p=841), [Merging enhancements](https://www.geni.com/blog/?p=3471)).

**Living people.** Private profiles can be merged only by close relatives; a merge request on a private profile goes to the profile's close relatives ([Geni blog: Building the Big Tree](https://www.geni.com/blog/building-the-big-tree-6751.html)).

**Curators.** About 120 volunteer curators resolve disputes, untangle wrong merges and lock problem profiles ([Geni: curators](https://www.geni.com/curators)).

**Pricing.** Free; Pro about $12.95/month, with a cheaper Geni Plus tier ([Geni blog: Geni Plus](https://www.geni.com/blog/introducing-geni-plus-370136.html)).

**Complaints.** Reviewers report vandalism, wrong merges that are hard to undo, and people making long-dead ancestors private for non-privacy reasons ([genealogytools.com review](https://genealogytools.com/should-you-contribute-to-geni-com-a-review)).

**For Tawi.** The **"data conflict" idea**: after two records are joined, a fact can hold two values until someone picks one. That is exactly the client's feedback item 1. Also: only close relatives decide about a living person.

### WikiTree

**What it is.** A free, volunteer-run wiki of one shared tree, with a strict honour code.

**Living people.** No information about a living person may be public without that person's recorded consent; living profiles cannot be set to Public or Open ([WikiTree Help: Living People](https://wikitree.com/wiki/Help:Living_People)). Profiles have several privacy levels (Family Tree Magazine counts seven) ([WikiTree tutorial](https://familytreemagazine.com/websites/wikitree-tutorial)). People born over 150 years ago or dead over 100 years must be Open ([WikiTree G2G](https://www.wikitree.com/g2g/377813/that-profiles-people-who-were-born-years-died-years-must-open)).

**Collaboration.** Each profile has "profile managers" and a trusted list ([Help: Ownership and Control](https://wikitree.com/wiki/Help:Ownership_and_Control)). Merges start as **proposals** that managers accept or reject. Protected profiles cannot be merged away; others must merge into them ([Help: Project Protection](https://WikiTree.com/wiki/PPP)).

**For Tawi.** Merges as proposals (Tawi already does this across families); a "protected" person whose record survives any merge (for the keeper's own profile and elders).

---

## 5. Open-source and self-hosted tools

### Gramps and Gramps Web

**What it is.** The leading open-source genealogy program (desktop), with Gramps Web as a self-hosted web front end.

**Data model.** The most careful model in this survey ([FHISO archive: Outline of the Gramps data model](https://archive.fhiso.org/BetterGEDCOM/Outline%20Of%20The%20GRAMPS%20Data%20Model.html), [Gramps primary objects](https://packages.python.org/Gramps/gen/gen_lib.html)):
- **Events are separate records.** A person or family points at an event with a **role** (primary, witness, godparent, informant). One burial event can list everyone who attended in their roles.
- **Families** hold a couple and their children. Family types: married, unmarried, civil union, unknown *(not verified this run)*. A person can belong to many families as a partner, and the user sets their order.
- **Child links are typed per parent**: birth, adopted, stepchild, sponsored, foster, unknown, none. The father link and mother link carry separate types, so "birth mother, step-father" fits one family *(not verified this run)*.
- **Citations** point to one source each and carry a page, a date and a confidence level (very low to very high). Users argue the default "Normal" encourages complacency and should be "Low" ([Gramps forum: research journal](https://gramps.discourse.group/t/possible-research-journal-design-and-ideas/2846?page=2)).
- **Dates** have a modifier (before, after, about, range, span) and a quality (regular, estimated, calculated), plus a text-only fallback *(not verified this run)*.
- **Privacy flag** on any record or fact; exports and reports can filter out private and living people.

**Duplicates.** "Find Possible Duplicate People" compares the whole tree against itself, with three match levels and optional Soundex name matching. It is slow on large trees (two hours for 9,700 people with Soundex on) ([Gramps forum: targeted duplicate seek](https://gramps.discourse.group/t/targeted-duplicate-seek/2229), [find duplicates too slow](https://gramps.discourse.group/t/find-duplicates-feature-is-too-slow/5510)).

**Consistency checks.** A "Verify the Data" tool with configurable limits (maximum age, minimum and maximum parent age, maximum spouse age gap) *(not verified this run)*; see also [Gramps forum: consistency checker](https://gramps.discourse.group/t/consistency-checker/5522).

**Pricing.** Free, GPL.

**Complaints.** Hard to learn; dense researcher interface full of jargon (borrow-list anti-pattern table).

**For Tawi.** Separate father and mother link types; event roles (useful later for weddings, funerals and dowry/bride-price ceremonies, where who attended matters); user-ordered partners (borrow-list item 7); configurable age limits for checks; citation confidence defaulting to low.

### webtrees

**What it is.** Free open-source PHP site that a family hosts itself; it stores GEDCOM directly.

**Living people.** Living people are private and dead people are public. If webtrees cannot tell, it assumes living. A person counts as dead if any event about them is older than a "maximum age" setting; it also looks at relatives' dates, which once caused a bug where a wrong early birth date on a parent exposed living children ([webtrees privacy](https://webtrees.net/user/privacy/), [Launchpad bug 1168445](https://bugs.launchpad.net/webtrees/+bug/1168445)). Individual facts can be private even on a public record.

**For Tawi.** The "is this person probably dead?" rule, and its bug as a test case: inferring death from relatives must never expose a living person.

### TNG (The Next Generation of Genealogy Sitebuilding)

**What it is.** Paid PHP/MySQL software for a self-hosted family website built from a GEDCOM file. Version 15.0.4 (January 2026), $36.99 one-off ([TNG order page](https://mail.tngsitebuilding.com/order.php), [TNG site](https://mail.tngsitebuilding.com/)). No Tawi-specific lesson beyond webtrees.

---

## 6. Private family-sharing apps

### Famberry

**What it is.** A private family site mixing a tree, social sharing and photo storage. Free for one tree and 2 GB, with paid tiers ([OnGenealogy listing](https://www.ongenealogy.com/listings/famberry/)). A "privacy mode" shows only first names on the tree ([Family Tree Magazine tutorial](https://www.familytreemagazine.com/premium/tutorial-put-photos-on-famberry/)).

**Complaints.** GEDCOM imports fail often; the format support is "finicky" (same tutorial).

**For Tawi.** First-names-only display is a good **"share for a funeral programme"** view. The GEDCOM complaint is a warning: an import that silently drops data damages trust.

---

## 7. Research and visualisation projects

### Kindred Britain

**What it is.** A Stanford digital-humanities project (2013) mapping about 30,000 people in British history as one network linked by "blood, marriage or affiliation". It offers a network view, a timeline and a map; you pick two people and it draws the paths between them ([Stanford Spatial History project](https://web.stanford.edu/group/spatialhistory/static/projects/project1121.html), [Scott Murray: Kindred Britain](https://scottmurray.org/work/kindred-britain), [Stanford DH](https://digitalhumanities.stanford.edu/kindred-britain-sign-our-times)). Now archived.

**For Tawi.** Two ideas: drawing the relation path between two chosen people as a short chain, not a whole tree; and "affiliation" as a link type beside blood and marriage (a godparent, a person raised in the household without adoption).

---

## 8. African and oral-history projects

None of these has independent reviews. They show the gap is recognised, not that anyone fills it.

- **Kins**: an app for African families and diaspora. The store listing claims support for polygamy, customary filiation, clans and multiple residences, voice recordings of elders, and GEDCOM import and export ([mwm.ai listing](https://mwm.ai/apps/kins/6781333051)). Not verified from the official store page.
- **AfriX – Family Tree & Legacy**: claims clan and polygamous-union support and elders' voice recordings ([Product Hunt](https://www.producthunt.com/products/afrix-family-tree-legacy/makers)). Borrow-list warns against its unexplained "blockchain verified" claims.
- **Siyazalana**: a University of Cape Town student project. Records clan names, praise names and totems; designed around South Africa's POPIA privacy law. Its makers argue existing platforms are foreign-owned and fail African household structures and oral tradition ([UCT showcase](https://showcase.sit.uct.ac.za/event/showcase-2025/siyazalana-lineage-mapping-african-heritage-43)).
- **Afrolineo**: a solo project treating recorded oral testimony as evidence, with recordings kept beside the person; data stays in the browser ([Karma HQ](https://www.karmahq.xyz/project/afrolineo/about)).
- **Kinkofa**: African-American family history platform ([Kinkofa about](https://kinkofa.com/about)).
- **FamilySearch oral genealogies**: elders' recited lineages, searchable by country, tribe, village or surname (cited above).
- Earlier ones (Embo, HeritageTree Africa) are covered in [competitors.md](../research/competitors.md).

**For Tawi.** Clan, praise name and totem as optional person fields; the elder's own account as a source with a speaker and a date (see item 4 below). Polygamy support is not unique to Tawi, but no one combines it with encryption and elder-first design.

---

## 9. Standards

### GEDCOM 5.5.1 and 7.0

GEDCOM is the plain-text exchange format every desktop and web tool reads. Version 7.0 (2021, now 7.0.x) is maintained by FamilySearch ([GEDCOM 7 spec](https://gedcom.io/specifications/FamilySearchGEDCOMv7.html), [FamilySearch: what is GEDCOM 7](https://www.familysearch.org/help/helpcenter/article/what-is-the-familysearch-gedcom-7-0-standard), [releases](https://github.com/FamilySearch/GEDCOM/releases)). Most tools still exchange 5.5.1 ([implementation progress](https://www.familysearch.org/en/GEDCOM/implementation-progress)).

What matters for Tawi:
- **Families (`FAM`) hold one couple and their children.** A man with three wives is three `FAM` records sharing him as a partner. This maps cleanly onto Tawi's houses, one `FAM` per house. Order of the `FAMS` links on the person keeps the house order.
- **Child links carry a pedigree type (`PEDI`)**: `BIRTH`, `ADOPTED`, `FOSTER`, `SEALING`, or `OTHER` with a free-text `PHRASE`. The spec itself says foster and family relationship structures have known limits and may change ([enumerations](https://github.com/FamilySearch/GEDCOM/blob/main/specification/gedcom-3-structures-4-enumerations.md)). "Step" has no code: in GEDCOM a step-child is simply a child of one partner's other family, or `OTHER` + phrase.
- **Dates**: `ABT` (about), `CAL` (calculated), `EST` (estimated), `BEF`, `AFT`, `BET … AND …`, `FROM … TO …`, plus a `PHRASE` for the words as spoken. Several calendars are supported.
- **`SEX`** is limited; GEDCOM 7 adds `X` and `U`.
- **`RESN`** marks a record as `PRIVACY` or `CONFIDENTIAL`.
- **Sources and citations** (`SOUR` with `PAGE`, `QUAY` quality 0–3).

### GEDCOM X

FamilySearch's newer JSON/XML model used by its API. Relationships are first-class records with their own facts and sources, and every conclusion can carry a confidence and an attribution (who said it, when) ([gedcomx.org](https://gedcomx.org/v1/Relationship), [conceptual model](https://github.com/eruedin/gedcomx/blob/37dfcb29e3be6840681fab84ee52334840d67902/specifications/conceptual-model-specification.md)). Few tools outside FamilySearch exchange it. Its useful idea for Tawi is **attribution on every fact**, not the file format.

**Recommendation.** Export and import GEDCOM 7 with a 5.5.1 fallback. Do not build GEDCOM X.

---

## 10. Cross-cutting findings by topic

### Polygamy

- All tools allow many spouses; none treats the household as an equal, named unit. The common failure is display: charts pick one "preferred" spouse and hide the rest.
- GEDCOM's one-couple-per-family rule happens to match Tawi's house model, so export loses nothing.
- Tawi is ahead here. Keep it that way: never introduce a "preferred spouse" field, even for GEDCOM export (use house order instead).

### Adoption, step, foster, guardianship

- Best practice: type each parent's link separately (Gramps), allow several parent sets per child (FamilySearch), and ask for a reason when a type changes (FamilySearch).
- Customary arrangements (a child raised by a grandmother, a child "given" to a childless co-wife, levirate unions) do not fit Western types. Use "other" plus a short free-text description, which GEDCOM 7 already carries as `PHRASE`.

### Uncertain dates

- Industry vocabulary: about, estimated, calculated, before, after, between, from–to, plus words as spoken.
- Tawi's checks should use the uncertain range, not a guessed point. "About 1950" for a parent and "1962" for a child is fine; only warn when even the widest reading is impossible.

### Living-person privacy

- Universal rule: unknown means living. Infer death only from the person's own dates or an explicit "died".
- Inside an encrypted family Tawi doesn't need to hide the living from invited relatives. The rule matters for anything leaving the family: GEDCOM export, prints, a couple-check share, and a "first names only" public view.

### Collaboration and conflicts

- Shared world trees (FamilySearch, Geni, WikiTree) all ended up with: a duplicate flag, a merge proposal, a side-by-side merge screen, a reason, undo, and human arbiters. Private-tree products (Ancestry, MyHeritage) avoid the problem by not letting others edit.
- Tawi sits in between: a few trusted editors per family. It needs the merge tools but not curators.

### Sourcing

- Every serious tool attaches sources to individual facts, with a confidence level. Hobby users rarely fill them in.
- For Tawi the "source" is usually a person: "Grandma Wanjiru said, 3 March 2026". That is simpler than a citation model and more honest about oral knowledge.

### Known complaints, in one list

Copied errors in public trees; billing traps; size caps behind paywalls; hidden extra spouses; only the shortest relation path; strangers overwriting work; bad merges hard to undo; living relatives not shareable between family members (FamilySearch); jargon-heavy interfaces (Gramps, webtrees); GEDCOM imports that drop data (Famberry); sync that dies when a partner changes its API (Family Tree Maker).

---

## 11. What Tawi could borrow, ranked

Ranked by value to keepers and elders divided by effort. Effort: **S** about a day, **M** a few days, **L** a week or more. "Fit" scores the idea against Tawi's constraints: end-to-end encrypted, offline-first, free Cloudflare hosting, no server reading content. Items already in [borrow-list.md](../research/borrow-list.md) are marked "(BL n)" and not argued again.

| # | Idea | From | Why | Effort | Fit |
|---|---|---|---|---|---|
| 1 | **Full consistency-check list, warned at entry, each check switchable off** | MyHeritage, Gramps | Answers client item 6. Adds checks Tawi lacks: child born after mother died (or more than ~10 months after father died), parent over a set age, alive but over 110, marriage before age 12, wife's children spread over more than ~35 years, person is their own ancestor. Gramps-style settings let a family loosen limits | M | Excellent: pure on-device logic |
| 2 | **Checks use the date range, not a point** | GEDCOM 7, Gramps | Prevents false alarms on "about" dates, which are most dates elders give. Warn only when even the widest reading is impossible; show softer "unlikely" for the rest | S | Excellent |
| 3 | **Each fact keeps its sources and one accepted value; disagreements show both** | Geni data conflicts, GEDCOM X attribution | Answers client item 1. Two relatives give two birth years: keep both with who said each, the keeper picks, the choice can be undone | M | Excellent: lives inside the encrypted record |
| 4 | **"Who told us" as the main source type** | Afrolineo, FamilySearch oral genealogies | Oral knowledge is the source for most of Tawi's data. A source is a relative (picked from the tree) plus a date, optional note. Cheaper and clearer than full citations | S | Excellent |
| 5 | **Merge screen: side by side, pick per field, keep relations, give a reason, undo** | FamilySearch 2025, Geni | Answers client item 8 for duplicates inside one family. Keep relationships of both records by default (FamilySearch's loss of them is its worst trap) | M | Excellent: merge is a local edit that syncs like any other |
| 6 | **Duplicate warning while typing, by name variant and parents** | FamilySearch, Gramps | Screens.md already specifies it. Use Tawi's existing spelling-tolerant search and compare parents and approximate birth year; avoid Gramps' whole-tree scan, which is slow | S–M | Excellent |
| 7 | **"Not the same person" memory** | FamilySearch, WikiTree | Once a keeper says two people differ, never suggest them again. Tawi has this across families; extend it to duplicates inside a family | S | Excellent |
| 8 | **Separate link type for mother and father** | Gramps | "Birth mother, step-father" in one house without a fake second house. Adds "guardian" and "raised by" (FamilySearch's guardianship) | S–M | Excellent |
| 9 | **"Other" relationship with a free-text description** | GEDCOM 7 `PHRASE`, Kindred Britain "affiliation" | Customary arrangements: child raised by grandmother, child given to a co-wife, levirate union, godparent. Exports cleanly as `PEDI OTHER` + phrase | S | Excellent |
| 10 | **Ask for a reason when a relationship type or a merge changes** | FamilySearch | Elders and relatives see why "biological" became "adopted". One optional line, shown in history | S | Excellent |
| 11 | **GEDCOM 7 export, houses as one `FAM` each, house order kept** | GEDCOM 7 | Answers "data is the family's" with a format every tool reads. Already planned (screens.md screen 20, mvp-scope Could have). Export decrypts on the phone; warn that the file is readable | M | Good: on device; the warning already exists in recovery-and-backup-screens.md |
| 12 | **GEDCOM import as proposals, with a report of anything dropped** | Famberry complaint, client item 8 | Imports fail silently elsewhere. Every imported person arrives as a proposal, matched against existing people first, with a list of what was not understood | L | Good: parsing on device; large files may be slow on mid-range phones |
| 13 | **Unknown means living; death inferred only from the person's own dates** | Ancestry, webtrees, WikiTree | Governs exports, prints and any share outside the family. Add webtrees' bug as a test: a wrong parent date must never mark a child dead | S | Excellent |
| 14 | **"First names only" view for sharing outside the family** | Famberry | Funeral programmes and reunion posters often show the tree. A print or screenshot mode with first names and no dates for the living | S (view) | Excellent |
| 15 | **Change log before accepting a sync or import** | Family Tree Maker | A plain list: "3 people added, 1 birth year changed by Kevin". Fits the review inbox | M | Good: computed on device from encrypted changes |
| 16 | **Protected people who always survive a merge** | WikiTree | The keeper's own profile and confirmed elders' profiles cannot be merged away; others merge into them | S | Excellent |
| 17 | **Keeper's flags on people** | Heredis | "Check with Grandma", "missing mother". A cheap to-do list for the keeper while sitting with an elder | S | Excellent |
| 18 | **Event roles** | Gramps | Later: a wedding or funeral with who attended and in what role (best man, the one who paid dowry). Not needed for v1 | L | Good |
| 19 | **Clan, praise name and totem fields** | Siyazalana, Kins | Optional, free text. Fits "same clan" line in the couple check. Needs native-speaker review of labels, per PRODUCT.md | S | Excellent |
| 20 | **Draw the path between two chosen people as a short chain** | Kindred Britain, Geni | The "How are we related?" result as a small picture of the chain, not only text. Already partly in BL 1 | M | Excellent |
| — | Already ranked elsewhere | | All relationship paths (BL 1), couple check (BL 2), per-share living switch (BL 3), user-ordered partners (BL 7), one-parent families (BL 8), family book (BL 10) | | |

**Suggested order** (matches the client's own order in client-feedback-2026-12.md): 2 and 1 (validation, client item 6), then 7, 6, 5, 16 (duplicates, client item 8), then 4 and 3 (sources and accepted values, client item 1), then 8, 9, 10 (relationship types), then 13, 11, 12 (export and import).

---

## 12. What not to copy

| Don't copy | Who does it | Why not |
|---|---|---|
| One shared world tree that strangers edit | FamilySearch, Geni, WikiTree | Breaks private-by-default and end-to-end encryption; needs curators and moderation Tawi cannot staff |
| Hints that suggest data from other users' trees | Ancestry, MyHeritage Smart Matches | Spreads copied errors; requires a server that reads trees. Tawi's cross-family matching stays opt-in, on device, with approval in both families |
| A "preferred spouse" or "preferred parents" field | Ancestry *(not verified this run)*, FamilySearch views | Ranks wives and lines, against principle 1. Use house order, set by the keeper, and show every house |
| Living people visible only to whoever added them | FamilySearch | Forces every relative to re-enter the same living parents, creating duplicates. In Tawi the family shares one encrypted record |
| Tree size caps or checks behind a paid tier | MyHeritage (250 people; checker in PremiumPlus), Heredis demo (50) | A polygamous family passes 250 fast; Tawi has no business model to protect |
| Whole-tree duplicate scans | Gramps | Hours on large trees; on a mid-range phone, worse. Check at entry and on import, against likely candidates only |
| Merges that drop relationships unless moved by hand | FamilySearch | Silent data loss. Keep both records' relations by default |
| Full researcher citation model (repositories, source templates, quality 0–3) | Gramps, GEDCOM | Jargon keepers won't fill in. "Who told us, and when" covers most of Tawi's data; map it to a GEDCOM `SOUR` note on export |
| GEDCOM X as a format | FamilySearch | Few tools read it; GEDCOM 7 covers export |
| Sync tied to another company's API | Family Tree Maker with Ancestry | Can be withdrawn at any time; Tawi owns its sync and export |
| DNA, records upsell, "verified" or blockchain claims | Ancestry, MyHeritage, AfriX | Covered in borrow-list's anti-pattern table; contradicts PRODUCT.md |
| Volunteer curators with power over other families' data | Geni | No one outside a family should be able to read or change it |

---

## 13. Open questions for the team

1. Should "other" relationships (item 9) offer a short fixed list of customary types, or free text only? A fixed list needs native-speaker input per community.
2. What default age limits fit the families Tawi serves (item 1)? Polygamous households can have a father whose children span 40 years or more; the "children spread over N years" check should apply per mother, not per father.
3. Does GEDCOM export include living people by default? Recommendation: yes for the keeper's own full backup, with the readable-file warning; no for any "share outside the family" export.

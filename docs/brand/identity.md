# Visual identity

The visual rules are in the root `DESIGN.md`. This file keeps the mark, the idea behind the look and why the typefaces were chosen.

## The kanga idea

A kanga is the printed cotton cloth East African women wear, gift and pass down. It has a bold border (*pindo*), a central motif (*mji*) and a printed saying (*jina*). Relatives give kangas at births, weddings and funerals. The user chose this direction with the name Tawi on 2026-11-28. **Pindo**, the current look, keeps the structure and drops the loud colour (brief 37). `brand-board.html` shows the first, louder version and is kept as a record.

## Light first

An elder sits by a bright window holding a mid-range Android at arm's length while a grandchild leans in. Glare and weak eyesight make light mode the default. Dark mode serves keepers who edit at night. Prints must survive a black-and-white photocopy.

## The Fork mark

A square frame holds one stem that splits into two branches, with a saffron diamond at the fork. The branches are two families and the diamond is the relative they share, so the mark draws the product's main moment. Ancestry and MyHeritage use leaves and whole trees. The wordmark is lowercase **tawi** in heavy semi-condensed type. The mark works at 16px.

**Construction**, on a 100-unit grid: frame 90 × 90, radius 10, stroke 8; stem from y84 to the fork at y60; branches to (28, 26) and (72, 26) with round caps; diamond 22 wide and 26 tall, centred on the fork, saffron (`.mark-diamond` in `apps/app/src/ui/components.css`) with an outline in the text colour. The diamond stays saffron on every ground.

## Typefaces

- **Archivo** at normal width, weight 640, for titles. Stretched or heavier, it looked like rounded signage.
- **IBM Plex Sans** for everything else. It keeps I, l and 1 apart, which matters for names like *Illah*, and looks adult. It lacks the Hausa letters ɓ ɗ ƙ ƴ and Yoruba ṣ, so a 4 kB Noto Sans subset ("Tawi Hooked Letters") supplies them.
- **Atkinson Hyperlegible Next** in Simple mode, the Braille Institute's face for low vision. It takes Plex's digits, because its slashed zero reads as Ø in a date, and Plex's Ũ ũ Ĩ ĩ, which it lacks.

## Still open

People from the cultures concerned should review the kanga references, the stool and the kanga tie in the illustrations.

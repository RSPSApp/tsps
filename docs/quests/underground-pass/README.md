---
quest: Underground Pass
key: underground_pass
status: passed-with-issues
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 4472586acd
cache: osrs-243
start: fresh
travel: travel_to
---

# Underground Pass

Rebuilt from the user's whole-quest capture "Underground Pass" (rev 243.1, one run, ticks 0-5993).
What the capture lacks comes from the OSRS Wiki (the quest page, its quick guide and transcript, and
the pages of its obstacles, items and NPCs); anything with neither source is marked **Ours** below.
Dialogue is the "Underground Pass" page of npc-dialogues.json, aligned with the capture by
osrsreboxed-db#192 and #194.

## State

- Varp 161 (`upass`), stages as the capture moves it: 0, 1 as "There's only one way to find out" is
  continued, with Lathas's reply (rsprox.com 8034ff95 t433, c8df92f4 t2526),
  2 Koftik outside (t182), 3 the bridge falls (t637), 4 down the well (t2410), 5 the boulder (t3278),
  6 through the doors into the lair (t3858), 7 Niloof (t4104), 8 the witch's chest (t4417), 9 the
  temple doors (t5709), 10 the doll in the pit (t5752), 11 King Lathas (t5958).
- Varp 162 (`ibanmulti`, varbits 9114-9143): the doll's four elements, the four orbs, the three badges
  and the horn, the food and reading flags, and Koftik's six transforms (1 hides that Koftik; set at
  t35, t182, t503, t637, t2410, t3278, t5752, t5830, t5958).
- Saves from the older plugin (stages 0-10, its own bit layout) move once at login: stage + 1, bits
  remapped (`underground-pass-state.test.cjs`).
- The grid's safe path is per player and saved (`quest.underground_pass.grid`). The Wiki says Regicide reuses it; no
  Regicide code reads it yet.

## Sources by section

- **Start and end (King Lathas):** capture t8-35 and t5925-5985. The completion scroll as recorded (t5958)
  and on the Wiki's reward scroll: the doll at 78,128, "Use of the Iban Blast spell" and "Iban's Staff". The
  hand-in removes the quest's items from the inventory (Wiki: "all quest items will be removed upon
  completing the quest"); Iban's staff and Klank's gauntlets stay, and so
  does the history of Iban (t5958; rsprox.com 8034ff95 t3852, c8df92f4 t5875). Not captured: "I'm just passing
  through.", "No.", and the post-quest menu's other options (Wiki). Before Biohazard he says his own
  page's "Leave me citizen. I'm far too busy to talk." (Wiki: Transcript:King Lathas).
- **Upper pass (entrance to the well):** capture t197-2410. Wiki: the swamp always fails, the rope swing
  chart (low 100, high 300) and its failure, the grid's rules and 15 damage, spear-trap disarm odds,
  the pipe's "Yes", tablets 1 and 4, the cave exit's line. The guide rope:
  the Ranged chart (low 120, high 300; Wiki: Guide rope), and crystal and Craw's bows refused (Wiki:
  Underground Pass, Underground Pass (dungeon)). The refusals the Wiki transcript marks `{{tbox}}` (the
  guide rope's, the abandoned equipment's, the blocked well's two, the pipe's grill) are message boxes.
  The plank on a flat rock (3231, shape 22) lies along the corridor whichever way it is crossed: rotation 0 on (2416,9689),
  (2418,9681) and (2418,9685), 1 on the other seven (t1902-3737 and seven more rev 243 recordings, 87 crossings; #8322).
  A rockslide can be slipped on (chart low 160, high 300; Wiki: Rockslide (Underground Pass)): 3 damage, no step taken
  (rsprox.com 8034ff95 t683-685, bc569379 t6910-6915).
  A trap walked over or badly disarmed, the log trap too, takes 15% of current Hitpoints, rounded down, + 1 (rsprox.com
  8034ff95, c8df92f4, 0854cee5 and b5ead0da).
  One arrow to wrap or light needs no menu (8034ff95 t734-743, c8df92f4 t2818-2827).
  Fire arrows (Wiki: Fire arrows): every metal to dragon and amethyst (broad arrows can't be used); lit on the tinderbox or any
  fire, in the pass or out of it. Busy (varbit 12393) stays up while the wrap or light menu is open and clears
  as it is answered, closed
  or replaced (the menu's `onClose`), before the next owner sets its own. The orbs of light can't be banked (Wiki: Orb of light); Ours: the refusal line.
  Ours: swamp damage 11 every time (one captured value), the log trap's disarm odds, the
  grid path generator, the cave exit's fade and landing, the bridge lever's timing, the guide rope miss's
  line, and refusing the bow of faerdhinen and webweaver bow with the arrowless bows.
- **Below the well:** capture t2410-3858. Wiki: the ledge chart (200-260) and its fall (the cell and the
  mud again: the ledge can't be reached from the rat pit), crate, cage and smashed-cage variants, the
  two-way pipe, the paladins' badge drops, the cell gates' Thieving chart (low 128, high 400; Wiki: Gate
  (Underground Pass, slave)). Wiki too: the stone bridges' chart (low 160, high 300; Wiki: Stone
  bridge) and their fall (5 damage; rsprox.com bc569379 t3575-3581, t3638-3644, 8085242c t1795-1801). Ours: a failed pick's line,
  the pit's "I can't reach that!", and the fall to the north off the two bridges whose pit lies there (2399,9632 and 2406,9632).
- **Iban's lair:** capture t3858-5761. Wiki: the bridge odds (39% at 1 Agility to 117% at 99), the cat, witch door and chest variants, the four elements'
  refusals, Kalrag and the cages without gauntlets (a 10 Hitpoint bite; Wiki: Iban's dove; empty once Iban
  is dead), the temple door refusals, Iban's tomb's 10 damage
  (Wiki: Tomb (Iban)), the corrupted Well of Voyage without the doll, a demon neither aggressive nor
  attackable once its amulet is held, save by a manual cast (Wiki: Underground Pass, "3. Iban's shadow"),
  the shadow, ashes and dove taken without the doll and used on it later (Wiki: Iban's shadow; the
  quest page; transcript, "Smearing the doll"), the tomb lit from Search, Iban speaking only on the first
  entry and attacking in rounds while a stage 9 player is inside (Wiki: Underground Pass, Changes, 25 July
  2019; the six "Facing Iban" shouts; 5-8 a hit and back to the entrance; the first round's shout two ticks
  and its bolts four after the speech ends, t5733-5737), the doll used on the well during the speech (Wiki:
  "You can use the doll on the well while in dialogue"; only the doll ends the speech, and the player walks
  there), Kardia's busy lines for the
  window and a second cat (transcript, "Distracted witch"; Wiki: Witch's cat), and the temple after the
  quest: shut until Regicide has begun, then open without the robes or the doll (Wiki: Iban's Temple).
  A fall from a bridge takes 20% of current Hitpoints + 5 and lands in the cavern under that end of the lair: 2333,9866 in the
  north, 2335,9821 in the south (rsprox.com 8085242c t5093, t5187, t5300; c8df92f4 t5362; bc569379 t7549; 0854cee5 t6678).
  Ours: the line between the two, y 4700, a round's length past the throw and the 10-tick gap between rounds (the one recorded round,
  t5733-5743, ends with the throw), the speech ending as the doll's walk starts (the recording never uses
  the doll during it), a refused demon attack having no line, and the post-quest entry's two
  lines.
  Iban's line is held (no continue) for its 24 ticks, the same in three recordings (this one, 1003118 t3616-3640,
  2004193 t5623-5647). Clicks on the world leave it up, from the tick it opens; an inventory option closes it and does nothing more, and the hold
  runs on (server/docs/dialogue-click-close.md, "Held boxes"; #8322).
- **Dialogue:** every captured line keeps its chathead animation (`undergroundpass/data/lines.json`).
  Ours: the Mysterious Voice's cadence (1 in 100 per tick, fitted to the capture's mean gap of ~104
  ticks) and area (the pass's own boxes, clear of the Stronghold Slayer Cave), the start requirement
  message. Kamen's 75-coin meal is the Wiki's meat pie, bread and stew (Wiki: Kamen).

- **Boxes and menus in `Common.UndergroundPass.js`:** busy (varbit 12393) goes up the tick after one opens and comes down as it closes, by Continue or by
  walking off; the box a crossing ends with (entrance, boulder, the unicorn room's tunnel, temple doors) keeps busy and the fade
  up until then (rsprox.com 8034ff95 t632-637, t1700-1706, t1731-1736, t1767-1774; c8df92f4 t2712-2715). Koftik in the lair
  speaks as the arrival box is continued, and busy and the fade stay up until he is done (8034ff95 t2107-2145; c8df92f4
  t4151-4186). The fade on Koftik's way out closes with his last box (8034ff95 t3741-3748). The exit's and the rock pile's last boxes close as the
  entrance's does (ours). The wrap and light creation menus set busy immediately.
- **What ends a talk or a box** (Ours; `undergroundpass/Chats.UndergroundPass.js`): a death, a teleport from its cast on, any
  other move, a forced movement, another feature's chatbox, or a window over it (a main interface, a make menu, an amount
  prompt). Its answer then does nothing, and what came in its place stays open. The completion scroll waits for such a window
  to close, also when a Continue was on its way as it opened.
- **Timed scenes and obstacles, including the lair and Koftik's way out** (local interruption rules, with no matching interruption found in the reviewed public windows): a
  death, a teleport's cast or anything that moves the player stops one where it is and gives back what it held; one that plays
  under a box stops for a window or another chatbox over that box too. The player's own clicks (walking, Escape, the run orb,
  emotes, items, spells) do nothing while one has them. Another
  feature's forced movement goes on to its own tile, and none of these begins during one. A logout or server stop normally finishes a crossing.
  An outside forced move already underway cancels it even on the shutdown tick. A called-off stop leaves no box, busy or fade up. The rope, an orb and
  the blood well's offerings are taken from the slot they were used from; gone from there by the step that takes them, nothing
  advances. The same applies to the cat, brew, bucket and doll. Once thrown, the doll still defeats Iban.
  During Iban's speech the player can still click. The cloth prompt and arrow menus expire on interruption.
  Tests: `underground-pass-stale-lines`, `-boxes`, `-scene-exits`, `-scene-exits-lower` and `-playthrough`.
- **Clicks that must go through:** the tested options work from two, three and five tiles away where reachable.
  Talk-to over any open chatbox, and a talk or menu opened in the middle of a walk stays up as the walk ends. Test:
  `underground-pass-clicks`.

## Not covered

- The lair's own timed scenes retain their existing interruption handling. The cloth prompt and light menu are unchanged.
  Before #11383, answering wrap after a direct `moveTo` spent a cloth and a steel arrow to make an unlit arrow.
  Now the engine closes unanswered creation menus on relocation. A normal teleport or death also closed wrap
  without spending either input in the review. Those probes cover wrap only.
- Leaving Koftik's cloth box before Continue lets him give another cloth on each retry. Escaping twice gave totals of
  one, two and three cloths. Continue sets `FOUND_BRIDGE`.
- The quest journal's in-progress lines (no capture or Wiki text; looked again on 2026-12-23 for #8322). To record: Read
  journal on an account that has finished the quest shows every step struck through; one part-way shows the current step.
- The brew refused before the history of Iban is opened is the Wiki's ("You have no reason to do that."); opening it
  is enough, no page has to be turned (t4459).
- Kamen's overhead "Hic!" cadence (t5176, no trigger source).
- Logging out in the first 2 ticks of a lair-bridge fall skips the fall's damage.
- Ours: a lost Iban's staff that Koftik replaces (the broken staff, Wiki) drops at the player's feet when the pack is full.
- Ours: the shortcut gate's 50 Thieving refusal line, and rockpile 3307 and cave 3224's landings (the old plugin's).
- The eastward rope swing 23123 (only its line is known).
- The cache's post-quest copy of the temple 128 tiles west (doors at 2015,4711-4712, well 4004) is not routed to.
- Searching the Well of Voyage with the doll does nothing (the doll is used on it).
- Bare hands at the dove's cage with a free slot find nothing (the transcript gives the dove only with the
  gauntlets on, and main refused it too); the quest and dove pages call the gauntlets protection only.
- Iban's bolts are each player's own (sent to that player); the recording shows one player's view only.

## Findings

- **open** Othainian (9217, shown as 8994) was not seen attacking in playthrough 2, though the other two demons
  attacked. The capture shows it attacking with seq 64 (t4964). The play-test checklist covers it.
- **open** Kardia and the cat are not seen at the door during the cat scene (playthrough 2). Not compared with the
  capture's NPC updates.
- **fixed** Message boxes stayed open after their last line; the quest's fighters (multinpc base ids) hit for 1 and
  never aggressed; Kamen's meal after a refused brew replayed the brew (osrsreboxed-db#192); the sip's stat changes
  were not sent; tinderbox, railing, cat and bucket uses were missing; Orb of light ground spawns; a click during
  the temple step skipped Iban's blasts; Koftik's post-quest lines; the voice after the doll; six logout timings.

## Runs

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** fresh account with skill levels set (Agility and melee 75, Ranged 60, Prayer 52), Biohazard set
  complete and starting supplies given, placed at King Lathas with `::tele` (the only teleport).
- **Route:** the whole quest by clicks, from King Lathas to completion, Quest Helper's order; travel by `travel_to`.
- **Result:** varp 161 0 to 11 on the recorded actions; 5 quest points, 3,000 Agility and 3,000 Attack XP once;
  Iban's staff at the doll's landing; relog and the offline save keep stage 11; Lathas again gives nothing more.
- **Not checked:** Iban Blast cast with runes; the paladins' names on the client; the collapsed bridge's camera.

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** fresh account at level 1 Agility.
- **Route:** King Lathas to the witch's chest (stage 8).
- **Result:** stopped by deaths from lair-bridge falls at 1 Agility (the Wiki's 39%); its findings were fixed.

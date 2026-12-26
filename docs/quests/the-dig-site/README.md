---
quest: The Dig Site
key: the_dig_site
status: passed-with-issues
tested: 2026-11-28
tester: agent
model: claude-sonnet-5-5
commit: c2202a64f
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Dig Site

A fresh account played the whole quest on the server over the agent MCP, from the examiner to the
two gold bars. The run was split into segments with server restarts for fixes, and the character
died once in the temple, which the notes below cover.

## Recordings

All on rsprox.com, normal worlds. The quest was compared scene by scene with them on 2026-12-24;
`server/tests/dig-site-recorded-scenes.test.cjs` and `dig-site-chat-heads.test.cjs` drive the same clicks and talks,
`dig-site-leaves.test.cjs` and `dig-site-stale-talks.test.cjs` what no public recording shows: each hand-out, timed step
and talk cut short.

| Recording | Date | Revision | World | The quest |
| --- | --- | --- | --- | --- |
| [f363cd11ee854661922f75cc57ffddb4](https://rsprox.com/recordings/f363cd11ee854661922f75cc57ffddb4/) | 2026-11-27 | 243 | 519 | t557-4311, start to end; read whole |
| [28086fb81ab247509a24897526741bd2](https://rsprox.com/recordings/28086fb81ab247509a24897526741bd2/) | 2026-12-11 | 243 | 333 | t10606-14982, start to end |
| [97746f92f6b6434daec8788a7846422f](https://rsprox.com/recordings/97746f92f6b6434daec8788a7846422f/) | 2026-12-12 | 243 | 619 | to t1222, the invitation to the end |
| [996209c94d314a3ab8542cbedb9c38e5](https://rsprox.com/recordings/996209c94d314a3ab8542cbedb9c38e5/) | 2026-12-13 | 243 | 407 | t2736-6075, the first exam to the end |
| [1a50dbfaafb44719aa68ab70abbcfab5](https://rsprox.com/recordings/1a50dbfaafb44719aa68ab70abbcfab5/) | 2026-12-12 | 243 | 517 | t749-2530, the start to Terry's talisman |
| [7fa7beef7011493b8ac33c8112cbc548](https://rsprox.com/recordings/7fa7beef7011493b8ac33c8112cbc548/) | 2026-12-12 | 243 | 566 | t2756-2888, the start; its talks only |
| [105a3ef2f012432689795ce221c7ac21](https://rsprox.com/recordings/105a3ef2f012432689795ce221c7ac21/) | 2026-11-17 | 242 | 358 | t2288-8971, the start to the second exam; its talks only |

## Findings

Newest first. The lines without a link to an issue are from the 2026-12-24 comparison, the others from #6215.

- **fixed** The start, the stamp, the hand-in, the students' items, the trowel, Terry's two chemicals, the last mix and
  the barrel change on the Continue or the line that live changes them on, not at the click (f363cd11 t605-909, t1366,
  t1691, t3779-3905).
- **fixed** Low skills are warned of and do not stop the start. From the Wiki; no public recording of a player below them.
- **fixed** A full pack digs nothing (f363cd11 t2668). It replaces what the 2026-12-08 follow-up below says of a find
  left on the ground; coins over the cap still fall.
- **fixed** The winch ropes' animations, lines and Agility XP, the cupboards' and the chest's extra tick after a walk up, the panning sound, the workman's
  finds, Doug's key and the gold bars in boxes, the empty vial at the bricks, the museum's talisman case, the plinth
  after the hand-in, and the scroll's model and jingle.
- **fixed** The three mixes give 2, 2.5 and 3 Herblore XP, not 2.5 each: all twelve recorded mixes, and the Wiki's
  [Mixed chemicals](https://oldschool.runescape.wiki/w/Mixed_chemicals?oldid=15221212).
- **fixed** Doug, Terry, the Researcher and the Examiners have words of their own after the quest, and the Researcher and
  Terry before it; they kept to the quest's. The Panning guide explains panning to who may pan, and Terry replaces his
  letter until the quest ends. From the Wiki's transcripts; Doug's words are also in
  [rsprox 3229](https://rsprox.net/download/3229) (revision 232, normal world 367, tick 932). When the guide's words
  change is ours (2026-12-25).
- **fixed** 179 lines carry the chat animation of the recordings, which agree on every one.
- **fixed** Every timed step lets go, at once, of a player who dies, teleports, logs out or steps away, or whose chat
  another one replaces (nor does it start behind a chat that opened on the walk up); the way down a winch, a dig and the
  blast hold the player, as live's busy bit does (f363cd11 t3564-3566, t2660-2665). A climb or dig cut short is not paid
  for twice, and a tool dropped meanwhile finds nothing. Our rules (no public recording of a step cut short).
- **ours** The workman's skull goes to no player who has been moved away, or has another chat open, when the attempt
  resolves (no public recording). The attempt itself resolves in the Thieving plugin, as everywhere.
- **fixed** Nothing is handed out twice or without its item. A full pack gets no letter, trowel, invitation or key, and
  one on the ground, in the bank or in a grave is not lost. Our rules (no public recording).
- **ours** With a full pack the three exams are still passed and the quest still ends: the trowel, the certificates and
  the second gold bar lie on the ground at the player's feet (no public recording).
- **fixed** A talk does nothing more once its player has been moved away from it. Our rule (no public recording).
- **open** When the tablet is back on its plinth is in no public recording we read. Our choice: on the next way down
  either winch, or in the next session.
- **open** Words of the generated transcript that differ from the recordings: "Great! It's opened it.", "Yes I certainly
  am.", "Okay, that covers the level 1 Earth Sciences exam.", "Let me add up the results...", the rock pick answer
  ("strike the rock cleanly") and the curator's talk about the letter. They belong in osrsreboxed-db.
- **open** Not sent here, and shared code: the busy varbit (12393) on the climbs, the panning and the workman's pocket (a
  dig sends it), scripts 1508 (box layout), 4871 (at the start and the end), 5931 and 917 (with the scroll), 4517/4518
  and the loot tracker's 7191-7196 around the digs, and on the completion tick varp 1021, and varp 456 for a player who
  is not diseased.
- **fixed** A lost stone tablet left the plinth showing bare floor, with no way to take another. #6215
- **fixed** Students outside the exams showed their after-quest line. #6215
- **fixed** The exams marked every answer wrong, students handed out the certificates, the trowel,
  specimen jar and rock pick could not be had, and Terry Balando advanced the quest on Talk-to. #6215
- **fixed** The students in the purple skirt and orange shirt were swapped (NPC 3633 and 3634). #6215
- **fixed** The blast shakes the camera with its sounds.

## Certificates and signposts follow-up · 2026-12-12

Issue #7366, items 1 and 2: Look-at on each certificate opens its cache page
(`qip_digsite_cert_lv1`..`lv3`, 440/441/444) with the holder's name, and reading a Dig Site
signpost (locs 2366-2370) gives the
[Wiki's line](https://oldschool.runescape.wiki/w/Signpost_(Digsite)) for that plot. Item 7: the
curator already takes certificates used on him, after the quest too, and swaps the level 3 one for
a chocolate cake or a fruit blast; a test now covers it. Checked in a headless client (level 1
page). Talk-to on the curator does not offer the certificates. No recording of a certificate Look-at is in
the local corpus; the signpost lines match recordings 3229 and 3230 (rev 232) and the Wiki.
- **fixed** The training, level 1 and level 2 digs could not be dug. #7366 item 4

## Training and level 1-2 digs · 2026-12-12

Issue #7366, item 4. Tables, XP and tools from the OSRS Wiki Soil page. Training needs no exam;
level 1 needs the first exam, leather gloves and boots; level 2 the second exam and a rock pick.
The player's tile picks the dig. Plot bounds are the soil placed in the cache. Level 1 timing and
lines follow the soil recordings below; training and level 2 use the same timing.

## Museum displays follow-up · 2026-12-14

Issue #7366, item 8: once the quest is complete the Varrock Museum's two cases (locs 12232 and
12233) show the talisman and the stone tablet. The server sends `vm_digsite_talisman` (3644) and
`vm_digsite_tablet` (3643) with the quest's other varbits, so characters who had already finished
get them at login. The ids and the multilocs come from the cache; no recording was checked.

## Level 3 soil loot follow-up · 2026-12-08

Issue #7366, item 3: completed level 3 digs now roll the ordinary loot table as well as the
quest talisman. The [Soil table, revision 15201241](https://oldschool.runescape.wiki/w/Soil?oldid=15201241#Level_3_digs)
has twenty equal slots: one talisman, one nothing, sixteen other items (one each), and two
slots for ten coins. The talisman slot gives ten coins instead when a talisman is not due.
The existing quest-stage, carried/banked-talisman and expert-letter checks remain; a talisman
lost before Terry's hand-in can still be found again, including the
[documented drop trick](https://oldschool.runescape.wiki/w/Ancient_talisman?oldid=15182682).

Eight Mining XP, tools and the two supported level 3 dig areas are unchanged. Rewards use the quest's existing inventory helper: what does not fit is left
on the ground for the player, including the remainder of a full coin stack. This preserves
server inventory behavior; no retail full-inventory capture or new digging timing is claimed.
Training and level 1/2 digging, plot selection, signs, certificates and the blast are separate
report items. This is a partial repair, not a resolution of the whole issue.

## Soil timing and lines · 2026-12-19

Rev 243 recordings 923406 and 923298 (level 1) and 923372, 920849, 923068 and 923152 (level 3)
show 166 digs. The click says "You dig through the earth...", plays the trowel animation and
gives the XP at once; the find arrives six ticks after the click, named by its own line ("You find
an old tooth.", "You find some bones.", "You find nothing."). At a level 3 dig a find is followed
by "You carefully clean your find with the specimen brush." Level 1 digs play `digsite_dig_trowel`
(2376); level 3 digs play no sound. Finds no recording names (charcoal, cracked sample, broken
glass, bowl, jug, pot, uncut jade and uncut opal) keep "You find something of interest.", and
training and level 2 digs, which no recording shows, play no sound.

## Chemical chest follow-up · 2026-12-08

Issue #7366, item 5: using Doug's chest key on the closed chemical chest now follows the same
unlock routine as Open. The key is retained; the existing three-minute open timer and Search's
powder/duplicate guards remain. This follows the [quest guide](https://oldschool.runescape.wiki/w/The_Dig_Site#An_explosive_compound),
using the existing cache chest IDs and item identifier.

The focused server checks dispatch the actual item-on-object packet against the mapped tent
chest, then Search it. They cover a wrong or absent key, a key removed during approach, an
unrelated chest and the existing close/reopen timer. No new full quest run or rendered-client
check was performed. This fixes only item 5; the other reported items in #7366 remain outside
this change.

## Recorded game messages · 2026-12-19

Recording 243/920849 (rev 243, a full quest run) supplies the lines main did not send, and
243/923068, 243/923198 and 243/923372 (normal worlds) show the same. Terry takes the talisman,
hands over the letter, sets the letter flag and says "The expert hands you a letter." on the
Continue of his last talisman line (920849 tick 3469, 923068 tick 13770, 923372 tick 5387); a
player who closes the chat sooner keeps the talisman and can show it again. Using the key on the
chest says "You use the key in the chest." with `locked` (2402), then `human_openchest` (536) and
`chest_open` (52) a tick later, and the chest opens with the key used up a tick after that
(920849 ticks 3741-3743; the same in the other three). This replaces the retained key of the
2026-12-08 follow-up, which had no recording; Doug hands over another key to anyone without one.
Open on the closed chest is not in any recording and is unchanged. The three
mixes say their two lines each ("You mix the nitrate powder into the liquid." / "It has produced
a foul mixture.", "You mix the charcoal into the liquid." / "It has produced an even fouler
mixture.", "You mix the root into the mixture." / "You produce a potentially explosive
compound.") with `human_herbing_vial` (363), `sizzle` (2412) for the first two and `grind`
(2608) for the last (ticks 3885, 3893, 3899).

## Journal

`server/plugins/quests/digsite/Journal.DigSite.js`. No recording opens it.

- **Words:** the OSRS Wiki's "Transcript:The Dig Site/Journal", every page but the one before the quest (which is as before). Its
  green-top section repeats the orange one by mistake once the skull is back; Quest Helper has "He has lost his Animal Skull".
- **Layout, ours:** the Wiki joins the wrapped lines up. Quest Helper (TheDigSite.java) tells the students apart by the row their
  line is on, so the line breaks, the blank lines around the first exam and before the later ones, and the first "I need to study"
  line staying struck out were chosen to fit all of its rows (green 0-19 and orange 20-35 for the first exam, 43-52 for the second,
  54-63 for the third).
- **Limit:** in the first exam Quest Helper sends the player to the purple, orange and green students in that order. Helping the
  orange student first puts their answer on a row it reads as the green student's.
- Here a student gives the answer as the lost item is handed back, so "I should talk to her to see if she can help" is only ever
  struck out.

## Runs

### 2026-11-28 · agent · claude-sonnet-5-5

- **Start:** fresh account with Thieving 25, Herblore 10 and Agility 10 set, and a cup of tea, two
  ropes, an empty vial, a pestle and mortar and a tinderbox spawned; placed at the Exam Centre.
- **Route:** the stamped letter from Varrock Museum; the three lost items (bush, workman's pocket,
  panning); exams 1 to 3 and a replacement trowel; both Exam Centre cupboards; the specimen tray
  with and without a jar; the level 3 talisman dig (12 digs); Terry, the workman, both winches, Doug,
  chest, barrel, identification and mixing; the blast, the tablet and the hand-in.
- **Result:** varp 131 reached 9. 15,300 Mining and 2,000 Herblore XP, 2 gold bars, no second
  talisman. Repeat talks with Terry, the examiner, the students and a workman, a relog, and the winches
  and ropes after the quest behaved.
- **Test setup used mid-run:** an uncut opal was spawned for the level 3 answer. After the death
  (temple skeletons at 10 Hitpoints, items to the gravestone) Hitpoints were raised to 99 and the
  character was teleported back to the Digsite, where the tablet was taken again.
- **Not checked:** the quest points total and completion scroll on screen, dropping each explosive in
  game (covered by server/tests/dig-site-quest.test.cjs for the compound), and moving an older save in
  game (covered by the same test).

The recordings listed above came after this run and show the exams, the level 3 dig, the explosive and Terry's
hand-ins.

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

## Findings

Newest first. All are on the change for issue #6215.

- **fixed** A lost stone tablet left the plinth showing bare floor, with no way to take another. #6215
- **fixed** Students outside the exams showed their after-quest line. #6215
- **fixed** The exams marked every answer wrong, students handed out the certificates, the trowel,
  specimen jar and rock pick could not be had, and Terry Balando advanced the quest on Talk-to. #6215
- **fixed** The students in the purple skirt and orange shirt were swapped (NPC 3633 and 3634). #6215
- **open** The blast has no camera shake or sound, and the trowel dig animation is a stand-in.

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

No capture shows the exams, the level 3 dig, the explosive or Terry's hand-ins; those follow the
OSRS Wiki, Quest Helper's stage keys and the dialogue transcript. Shaft landings, the specimen tray,
cupboards and sacks follow https://rsprox.net/database captures.

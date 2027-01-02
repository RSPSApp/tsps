---
quest: Holy Grail
key: holy_grail
status: passed-with-issues
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: 424c01571a
cache: osrs-241_2026-10-20
start: checkpoint
travel: travel_to
---

# Holy Grail

The whole quest was played on this server, from King Arthur's start to handing him the Grail, with a
repeat talk and a relog after. The references are an RSProx recording of a full run
(`HolyGrail+SteelRing.bin`; ticks below are from it), then the OSRS Wiki transcript where the
recording is silent. Runs are listed newest first.

Compared again on 2027-01-02 with the public recordings of the quest on rsprox.com, all normal worlds of
revision 243. They agree with each other on every line, chat head and menu that two of them have,
and on every stage they set.

| Recording | Date, world | What it shows |
| --- | --- | --- |
| [A](https://rsprox.com/recordings/da9e4dcf8a2040388b5ddd5f90ba1af8/?from=185&to=310#t185) | 2026-12-21, 452 | King Arthur's start, Merlin, the High Priest and the crone, Galahad's napkin, the two whistles: 185-734 |
| [B](https://rsprox.com/recordings/0fbd6c2925f642fab47e62900ccd9fae/?from=590&to=770#t593) | 2026-12-23, 313 | the Titan, the fisherman, the bell, the Fisher King, the feather, Percival, the restored realm, the end: 0-1337 |
| [C](https://rsprox.com/recordings/2868d44e310244c49f1501c15a083ea2/?from=7275&to=7385#t7278) | 2026-12-25, 408 | the whole quest: 5965-8282 |
| [D](https://rsprox.com/recordings/c051e554137447bc9633ee0510425c1c/?from=1295&to=1322#t1296) | 2026-12-15, 305 | Galahad's tea before the quest: 1295-1321 |
| [E](https://rsprox.com/recordings/69e77f2e35164ea5bc05ee030bded49a/?from=9&to=20#t12) | 2026-12-21, 452 | the Titan beaten without Excalibur: 10-18 |

## Findings

- **fixed** (2027-01-02) 51 recorded lines had the default chat head. The 73 recorded lines of the quest's page
  and the three of Galahad's talk before the quest (D; after it is inferred) have live's.
- **fixed** (2027-01-02) King Arthur's feather is in the pack as its box shows (B 844, C 7604), not once it is
  continued. Galahad's tea and its diary task come as the box is continued (D 1317-1321), not as it opens, and
  before the quest his kettle has its box (D 1300).
- **fixed** (2027-01-02) The fisherman's bell lay there from the question on. It comes as his last line is continued
  (B 637, C 7309: the one moment that gives both bells the same lifetime, 500 ticks). Ringing it is heard (sound 3018) and the player turns to the nearest
  Grail Maiden (B 691, C 7370).
- **inferred** (2027-01-02) The recordings show finished talks only: the tea (D 1317-1321) and the bell (B 612-637, C 7278-7309) come
  at the end. A player who breaks the talk off before that gets neither here; asking again gives it, so nothing is lost for good.
- **fixed** (2027-01-02) The two whistles in Draynor Manor lie there for 35 ticks (A 725, C 6609); they come back on
  entering the room again (Wiki). They lay for 300.
- **fixed** (2027-01-02) Sir Percival stood beside the sacks before the box said the sack was opened. He comes out as
  it is continued, and he and the player turn to each other (B 1008, C 7790).
- **fixed** (2027-01-02) The Black Knight Titan made no sound when hit, striking and dying (1972, 2566, 512).
- **fixed** (2027-01-02) Beaten without Excalibur, the Titan showed one message box. He says two lines in red with his own
  head, "Puny mortal... You cannot defeat me..." and "I... Am... INVINCIBLE!!!", after the game message, and the
  stage goes from 4 to 7 (E 12-18). The Fisher King takes it on to 8 (B 770).
- **open** With no Grail Maiden near, the bell brings nobody: in B the first ring (678), the nearest 8 tiles away, closes
  with no further line; the second (685) is answered at 691, when one has come within 5 tiles. Ours always answers by the bricks. One case does
  not give the distance.
- **open** Opened after the quest, the sacks give the game message "I have no reason to do that." (rsprox.net 3243, revision 233,
  4359-4360). Ours shows the box of Prod, which the same recording has for Prod (4309-4311).
- **open** The crone's walk differs between recordings: seven steps north to the player in A (453-468), one step north and one
  back in C (6333-6334), where she then stands still for 38 ticks. Ours walks to the player.
- **open** The feather's compass readings in the recording don't fit a simple rule around the sacks;
  the transcript's directions are kept.
- **open** When the crone leaves is not recorded: the recording loses her from view at tick 807,
  15 ticks after the talk, still wandering. Ours removes her once the player is more than 15 tiles
  from her, or logs out. Talk-to on her (her only option, Wiki) is not recorded either; ours plays her
  part of the High Priest's Grail talk.
- **fixed** The crone was a chathead only. She is added at 2851,3342 facing south as her first line
  opens (tick 740), the player turns to her, and she walks north, north, north-west, north to the
  tile south of the player (ticks 741-745). One per player: the "Wait!" talk (tick 768) adds none
  (issue #7650).
- **fixed** The Black Knight Titan followed the player off his tile. He never moves (Wiki; idle on
  2791,4722 through the recorded fight) and respawns 4 ticks after removal (the recording removes
  him at tick 2390 and adds him at 2394; it beats the Wiki's respawn 5). His tile has the cache's
  blocked map flag, so it stays impassable while he is dead, and every crossing needs a kill until
  Percival is king (Wiki) (issue #7650).
- **open** Merlin's lines at stage 9 without the Grail are not in the recording; the transcript's are
  kept.
- **open** In the recording the Grail leaves the inventory at tick 3704, with no visible cause, and is
  taken again from the table. Not modelled.
- **open** `travel_to` can't route through the Grail castles' inner doors (both realms) or to their
  upper floors; the doors and stairs work when clicked in the recorded order.
- **fixed** Stages were set on dialogue starts and on the Titan's death. They are set as the recording
  sets them, each after continuing past one line: 2 on "I'd enjoy trying that.", 3 on Merlin's holy
  island line, 4 on the crone's six heads, 8 on "I shall go and see if I can find him.", 9 on "Ok, I
  will see you there then!", 10 on "Wow! Incredible!". Killing the Titan with Excalibur sets none (tick 2388 leaves 4).
- **fixed** The High Priest asks first, "Ask about the Holy Grail Quest." / "Make polite
  conversation." (tick 725), and the crone opens with "Wait!" once she has spoken (tick 768).
  Her menus drop the option just asked, and "The point of realm crossing?" follows the six heads
  (ticks 743-787); her "initial" jumps go back to her menu, not the priest's.
- **fixed** Galahad's "I seek an item from the realm of the Fisher King." is in his first menu and
  drops once the napkin is carried (tick 1039); his Grail menu shows four of five options (ticks
  995-1021); "Why did you leave?" goes on to the loan of the napkin (ticks 1030-1032).
- **fixed** The Fisher King's menu after "How did you know..." and Percival's after "How did you end
  up in a sack?" follow ticks 2680 and 3198; "Your father wishes to speak to you." is reachable.
- **fixed** Percival's whistle left the inventory on the hand-over box, a line before stage 9, so
  closing there kept stage 8 with one whistle gone. It now goes with stage 9, as in the recording
  (tick 3214: the inventory update and varp 5 = 9 on the same tick).
- **fixed** The High Priest's Talk-to handler took Entrana's High Priest from Devious Minds (stages
  6-8). Devious Minds now speaks first, as Desert Treasure I already defers to it.
- **fixed** King Arthur's start prompt is "Start the Holy Grail quest?"; with a feather already
  carried he says "You've got one of the feathers somewhere - off you go." (tick 2961), and Merlin
  says the Grail line at stage 9 with the Grail (tick 3880).
- **fixed** The whistle moves instantly, with no animation, to 2806,4715 (withered, tick 1745) or
  2678,4715 (restored, tick 3449), and back to 2741,3235 (tick 1751).
- **fixed** The withered realm's whistle spawns (2755,4728; 2761,4689; 2762,4677; 2806,4710) and its
  castle's Grail (2777,4684, top floor, refused until Percival is king; ticks 2618-2621) were missing.
- **fixed** The fisherman leaves a private bell per ask, gone after about 500 ticks (two lay there
  at tick 2534); ringing keeps it and moves the player to 2761,4692 as the box shows (tick 2574).
- **fixed** The feather says "Nothing interesting happens." after stage 9 (ticks 3226-3429).
- **fixed** King Arthur takes the Grail on completion (tick 3930); the scroll lists 2 quest points,
  11,000 Prayer XP and 15,300 Defence XP.
- **fixed** The fairy ring BJR wasn't gated on quest progress; it now opens once the crone has been spoken to
  (stage 4, our choice: the Wiki says only "partial completion") and lands in the withered realm until Percival is king.
- **fixed** Galahad gave a magic whistle with the napkin; the two whistles are now on the Draynor
  Manor table, seen only while carrying the napkin, topped up on entering the room.
- **fixed** Merlin's workshop door (loc 24) and the Draynor whistle-room door (loc 22) never opened.
- **fixed** The whistle worked across most of north-west Karamja and always went to the withered
  realm. It now works under the tower north of the gold rocks (Quest Helper's zone) and goes to the
  restored realm once Percival is king.
- **fixed** The Black Knight Titan's bridge was opened for everyone and he could not be talked to
  (his page is not in the dialogue index). He now challenges on Talk-to, regenerates unless
  Excalibur is wielded for the killing blow, and a valid kill carries the player past him.
- **fixed** Stage 9 handed out the Grail with the whistle, and King Arthur completed the quest
  without it. The Grail is taken from the restored castle's top floor, King Arthur needs it, and
  completion no longer adds a second one.
- **fixed** The restored-castle Grail spawn never respawned after its first pickup (respawn 0).
- **fixed** The High Priest, Galahad, Merlin, the knights and King Arthur played Holy Grail lines
  outside the quest; restored-realm peasants, maidens, King Percival and the post-quest Arthur,
  Merlin and Sir Percival use their own pages.
- **fixed** Opening the sacks no longer needs only the stage: the feather must be carried. The
  feather's "somewhere nearby", "at the sacks" and dungeon messages follow the transcript.
- **fixed** The transcript's boxed lines show as boxes (Titan, bell, sacks, whistle hand-over, the
  napkin and tea), King Arthur's feather as an item box, and Galahad pours the cup of tea.

## Runs

### 2026-12-09 · agent · claude-opus-5-5 · review re-check

- **Start:** checkpoint, a new account with `::master`, Merlin's Crystal complete, `::quest` stages
  set per check, placed with `::tele`.
- **Route:** Holy Grail 4 and Devious Minds 6, High Priest at 2851,3349: "The relic! This is a
  disaster!" played and Devious Minds went to 7; Devious Minds 9: the Grail menu ("Ask about the Holy
  Grail Quest." / "Make polite conversation."). Holy Grail 8 with two whistles and the feather: sacks
  opened, "Come with me...", the whole talk (9, one whistle); again from 8, stopped on the whistle box
  and logged out: two whistles and stage 8 after the relog.
- **Result:** both review fixes hold in game. The rest of the quest is unchanged from the run below.

### 2026-12-08 · agent · claude-opus-5-5 · capture parity

- **Start:** checkpoint, the same account setup as below (Merlin's Crystal complete, `::master`,
  Excalibur, coins), placed in Camelot with `::tele`. Baseline: varp 5 = 0, Prayer and Defence
  13,034,431 XP.
- **Route:** King Arthur, "Start the Holy Grail quest?" > "Yes." (2); Merlin (3); monk of Entrana
  (`::tele` to Port Sarim first: `travel_to` stops at the charter map) to the High Priest, "Ask about
  the Holy Grail Quest.", the six heads (4), "The point of realm crossing?"; again for "Wait!" and
  "Make polite conversation."; Galahad (napkin from "I seek an item...", Grail menu without "I seek"
  once carried); Draynor Manor, two whistles; `::tele` to Brimhaven docks (the manor's front doors
  won't open from inside); whistle refused at 2741,3233, works at 2741,3235 to 2806,4715; Titan with
  Excalibur (hitpoints lowered with `set_npc_hitpoints`), "Well done!", 2790,4722, stage still 4;
  fisherman, bell at 2762,4694, ring, inside at 2761,4692 with the bell kept; withered Grail refused;
  the Fisher King, "How did you know..." menu, "You don't look too well." (8); whistle out; King
  Arthur's feather, then "You've got one of the feathers somewhere - off you go."; feather east,
  north, "at the sacks"; sacks prodded (groan), opened, Percival at 2961,3505, "How did you end up in
  a sack?", "Come with me..." (9); feather "Nothing interesting happens."; whistle from 2741,3235 to
  2678,4715; King Percival; Grail from 2649,4684; whistle out; Merlin's Grail line; King Arthur (10).
- **Result:** varp 5 = 10, Prayer +11,000 XP, Defence +15,300 XP, the Grail taken by King Arthur,
  the reward scroll open. Repeat talk gives his post-quest line; a relog keeps stage 10.
- **Not checked:** the scroll's text in game (covered by the unit test), the fairy ring route, a
  second bell from a second ask in game (covered by the unit test).

### 2026-11-02 · agent · claude-opus-5-5 · natural route

- **Start:** checkpoint, not fresh: a new account given Merlin's Crystal (`::quest merlin's crystal
  complete`), `::master` stats, Excalibur, lobsters, then coins and two law and two water runes for
  travel. Placed in Camelot with `::tele`. Baseline: varp 5 = 0, varp 101 = 6, Prayer and Defence
  13,034,431 XP.
- **Route:** King Arthur "Tell me of this quest." > "Yes." (varp 5: 2); Merlin upstairs (3); bank
  Excalibur at Seers'; monk of Entrana to the High Priest and the crone (4); Galahad (napkin, cup of
  tea); Draynor Manor top floor, two whistles from the table; Home Teleport out (the front doors
  won't open from inside); Excalibur from the Draynor bank; Port Sarim and Captain Barnaby to the
  tower north-west of Brimhaven; whistle to 2793,4724 (music Emotion); Titan with a bronze sword
  regenerated to 142, then with Excalibur "Well done!" and carried to 2790,4722 (7); fisherman,
  bell, "Somehow you are now inside the castle."; the Fisher King (8); whistle back, King Arthur's
  feather; feather pointed east from Camelot and "at the sacks" in the house; sacks prodded, then
  opened; Percival took one whistle (9); Ardougne Teleport and Barnaby back to the tower; whistle to
  the restored realm at 2665,4724 (music Miles Away); peasant, Grail from the top floor, King
  Percival; whistle out, King Arthur (10).
- **Result:** varp 5 = 10, quest points 6 → 8, Prayer +11,000 XP, Defence +15,300 XP, the Grail
  kept. Repeat talk to King Arthur gives his post-quest line; a relog keeps stage 10, 8 quest points
  and the Grail.
- **Not checked:** the Grail respawn after the fix (the run picked it up before the change), the
  "greedy" box in game (covered by the unit test), Merlin's post-quest line, the fairy ring route,
  the in-progress journal text.

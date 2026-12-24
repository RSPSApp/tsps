---
quest: Merlin's Crystal
key: merlins_crystal
status: passed-with-issues
tested: 2026-11-26
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242
start: fresh
travel: travel_to
---

# Merlin's Crystal

Rebuilt from a whole run of the quest on live, the user's RSProx capture `MerlinsCrystal.bin`
(revision 242, SHA-256 `ad1b5def…c771bbbe`), with two other players' revision 242 runs up to the
Lady of the Lake's test from the local index (1001800: bread on the first visit; 1001994: the wrong
incantation), and the public recordings listed next. Ticks below are the capture's unless a recording is given. The test is
`server/tests/merlins-crystal-capture.test.cjs`; the dialogue additions are RSPSApp/osrsreboxed-db
(capture-sources and structure annotations for "Merlin's Crystal", and a parser fix for a menu option
guarded by `{{tcond}}`).

## Public recordings

All on normal worlds. rsprox.com, but for the last two, which are rsprox.net submissions.

| Short | Recording | Revision, date | Shows |
| --- | --- | --- | --- |
| P1 | 6334ae12517943c69ffd415ba3ae8c9f | 243, 2026-12-16 | the quest from the knights to the reward |
| P2 | 80cba5f127af4c4386b941ff3c5959b6 | 243, 2026-12-15 | the same |
| P3 | d61678ec178543938e7709e258ebda14 | 243, 2026-11-25 | the crystal and the reward (11173-11212) |
| P4 | 6d4a6c71eb1e46059b4e37fb1d7676bd | 243, 2026-12-19 | the crystal and the reward (11807-11844) |
| P5 | f85aaa85afff45959d6ac159a6dc4ca5 | 242, 2026-11-08 | local 1001994: the wrong incantation, the candle maker |
| P6 | 8fd9be94da2142159ab9018bb7c331c7 | 242, 2026-11-05 | local 1001800: bread on the first visit, the candle maker |
| P7 | da9e4dcf8a2040388b5ddd5f90ba1af8 | 243, 2026-12-21 | King Arthur after the quest (185-228) |
| N1 | 3249 | 233, 2025-09-15 | the Lady after the quest (972-1689) |
| N2 | 2774 | 229, 2025-03-30 | the Lady after the quest (814-859) |

## Capture facts

- **Progress:** varp 14 (`arthur`) 0 → 7 at ticks 423 (Yes to Arthur), 649 (Gawain's "She lives in
  her stronghold..." continued), 731 (Lancelot's "two ways in" line as it shows), 1216 (Morgan's
  last ritual line continued), 1968 (Thrantax's deed line as it shows), 2053 (the crystal shatters),
  2097 (Arthur's line continued). Nothing else the quest does moves a varp or varbit.
- **Start:** "You've started a new quest" comes between the Yes and "I will see what I can do
  then." (423).
- **Knights:** the entrapment questions at stage 1 (447-624), the keep at 2-3 (Pelleas, Bedivere,
  Palomedes at stage 3, 573-604), Excalibur at 4-6 (Palomedes 1631, Gawain at stage 6, 1689); their
  own pages after the quest (2108-2242), Gawain's "after Merlin's Crystal and Holy Grail" one with
  Holy Grail not started. At stage 2 Gawain has his own menu "Any idea how to get into Morgan Le
  Faye's stronghold? / Hello again." (656-660).
- **Journal:** seven snapshots (437, 668, 781, 1495, 1674, 1981, 2067), sent as live wrote each
  line. At stage 4 the Excalibur and bat bones lines are struck while carried.
- **The crate (854-971):** Hide-in (op 2) on 63 at 2801,3442; "Yes." plays the climb (827, delay
  10) and the fade out; two ticks later a one-chunk copy of 2776,9848 (rebuild_region), the minimap
  and cutscene_status on and the tabs closed. The screen stays dark and the box has no Continue until the
  client has built the map: 3 ticks after the copy in P2 (708, 710, 713), 5 in P1 (576, 578, 583); ours takes
  P2's 3, having no word from the client. "And wait..." comes twice before the voices (P1 587, 589; P2 715, 718).
  "No." to getting out waits and asks again; "Yes." fades out over 15 cycles, the keep
  (2778,3401,0) a tick later, and five ticks after the Yes the box "You climb out of the crate." with
  the minimap, camera, tabs and fade back.
- **The keep:** stairs land on 2769,3407,1 / 2769,3401,2 up and 2769,3397,1 / 2769,3403,0 down
  (1029-1252). The large front doors (71/72) open from inside: inviswall in both doorways, the
  inactive leaves 73/74 on the tiles inside, door_open (62), shut again two ticks later (1254). From
  outside they give "The door is securely locked. You will have to find another way in." (1264).
- **Sir Mordred (1046-1229):** his last hit leaves him on 0 (headbar fill 0) and Morgan Le Faye
  appears beside him at 2770,3403,2 in a puff of smoke (86, height 124), facing the player, who
  turns to her (the player on 2769,3402 each time). She comes however he reaches 0 (Wiki, Sir Mordred: "Upon
  reaching 0 hitpoints, Morgan Le Faye will appear"), a ring of recoil or Vengeance included. "No. He deserves to die.": "You kill Mordred." (game message), his death
  (fai_varrock_guard_death 6490), Morgan gone with his body two ticks later. "Ok then." and the
  end of her information: "Morgan Le Faye vanishes." (box, a puff), Mordred whole again. Her three
  questions are one menu, the option just asked left out each time it comes back (1216-1229).
- **The candle (1338-1357):** the first talk is his terms even with wax on the player; his next
  "Have you got any wax yet?"; the candle takes the wax's slot. After the wrong incantation his
  opening line again (1001994 tick 17618). The tinderbox lights it in its slot with no
  message (1937) and sound 3226 (P1 1392, P2 1446, P5 17463).
- **The beehive:** the bees' sound (819, delay 10) as the repellent is poured (P1 849) and as the bucket fills,
  which also plays 832 (P1 866, P2 957).
- **Excalibur (1458-1642):** the Lady leaves "I seek the sword Excalibur." out while the player has
  the sword (1733). The jeweller's door: the first time the beggar (3532) appears on 3016,3247 and
  pleads, the door stays shut, and he is gone when the talk ends (1600-1603); after that the door
  opens and he waits there (1617). The bread goes as "You give the bread to the beggar." is continued
  (1635), the beggar becomes the Lady on her box (1637), the sword arrives as her last line is
  continued and she is gone (1642). 1001800 gives the bread on the first visit.
- **A lost Excalibur (N1 1352-1368, N2 814-859):** after the quest she says "Good day to you." (the Wiki: "sir"),
  and two lines the Wiki leaves out: "I would want to give it away only to one who is worthy and good." and a
  second "...And how can I do that?". The 500 coins and the sword change hands as her last line is continued;
  without the coins "Well, come back when you do." (N1 1676-1689).
- **The words (1836):** Check on the chaos altar (61) shows the inscription box; the same each time.
- **The ritual (1945-1958):** bat bones dropped on 2780,3515 are not dropped; the player walks two
  tiles west, and three ticks after the drop Thrantax (3518) appears on the symbol facing south, with
  the smoke puff (86) and its sound (1930), and the box "Suddenly a mighty spirit appears!". The
  three incantations come in a new order each time (1953; 1001994). The wrong words (1001994
  17478-17522): his roar continued, the lit candle goes and he attacks (ghost tendril 5540), gone
  about 32 ticks later. A box closed by a second drop (1001800 23238) leaves him there a while.
- **The crystal (2052-2059):** Smash with Excalibur wielded (tick 2047): the two game messages, the swing (390)
  and sound 2656, the crystal gone (loc_del) and Merlin on its tile facing the player, his three
  lines, the box, Merlin gone as it closes. The sword used on the
  crystal swings nothing (P1 1500, P2 1555, P3 11173, P4 11807). After the quest the crystal is back: "You have already
  freed Merlin from the giant crystal." (2263).
- **The end (2093-2103):** 6 quest points, 1,000 Firemaking XP and the scroll: Excalibur at zoom
  400, placed at 78,128, with jingle 153 (P1 1549, P2 1607, P3 11212, P4 11844);
  then Arthur offers Holy Grail. Merlin's workshop door: "The door won't open." with Holy Grail not
  started (2185).
- **Chat heads:** every recorded line's animation is in `plugins/quests/data/chathead-animations.json`, King
  Arthur's Holy Grail talk after the quest included (P7 185-228).

## Not capture-verified (Wiki)

- The wrong-incantation Thrantax fight's length is one sample (32 ticks); the Wiki says only that he
  despawns shortly.
- The beehive's stings (Transcript:Beehive), Mordred
  regaining his hitpoints when the plea is walked away from (Sir Mordred), the smash failures
  (the quest transcript), the ritual's two refusals (the quest transcript).
- Gawain's answer to "Any idea how to get into Morgan Le Faye's stronghold?" at stage 2 is the Wiki's
  answer to the same question one menu earlier; the capture took "Hello again.".

## Ours

- Smash swings the wielded weapon, so it needs Excalibur wielded; Excalibur used on the crystal works
  from the bag (the Wiki's walkthrough).
- While Morgan pleads nobody fights Mordred, his swings in the air are dropped and he stands still;
  she takes the next tile round him when the player stands on hers.
- On the visits after the beggar's first plea the jeweller's door stays shut from the street and he
  waits beside the player; live opens it (tick 1617), but our door would carry the player inside and away from him.

- The unstruck bat bones journal line; the completed journal; the start sentence.
- A crate ride whose chat is closed puts the player back by the crates; a logout in it does too. A teleport or
  a death on any tick of the way in or out is final: no ride, no arrival at the keep, nothing left dark or held.
- Mordred's plea only at stage 3; at other stages he dies as anyone does.
- The workshop door opens once Holy Grail has started.

## Findings

- **open** The keep's jetty crate (64, Hide-in) does nothing; no source says what it does.
- **open** Shared gaps, not this quest's: QuestRuntime sends none of the quest-list bookkeeping
  varbits and no quest rating; QuestScenes sends no fov clamp, area-sound or draw-distance overrides,
  hidelocops or minimap_toggle; there is no title system for "Honorary Knight of the Round Table".
- **fixed** In the playthrough: the front doors were locked from inside too; the Lady's "Who are
  you?" ended the talk (osrsreboxed-db shared binding); the plea could close under combat and a
  second one never came; Morgan could stand on the player; the beggar could end up behind the
  door; Smash worked with Excalibur in the bag; the wax didn't keep the bucket's slot.
- **fixed** The old plugin played the Wiki transcript with the crate as one long talk, Morgan after
  Mordred's death, the knights' Excalibur lines from stage 3 and a black candle message live doesn't
  send; this rework aligns them with the capture.

## Runs

### 2026-11-26 · agent · claude-opus-5-5

- **Start:** fresh account placed at Camelot with `::tele` (the only teleport command); declared
  combat levels 50, rune gear, food, bread, bat bones, a bucket, a tinderbox, coins and teleport
  tablets.
- **Route:** Quest Helper's route through the agent MCP: Arthur, Gawain, Lancelot upstairs, the
  repellent and the beehive, the crate ride (with a "No." first), the keep's stairs, Mordred fought
  for real then lowered with `set_npc_hitpoints`, Morgan ("Ok then." once, then the right answers),
  the candle maker, the Lady, the beggar (declined once), the altar, the ritual, the tower ladders,
  the smash, Arthur. Travel by tablets and walking; out of the keep by tablet (the front-door bug).
- **Result:** varp 14 0 → 7; 6 quest points and 1,000 Firemaking XP once; the scroll; repeat talk,
  relog and the offline save checked; post-quest Arthur, Gawain, Kay, the Lady and the crystal.
- **Found:** the seven bugs fixed above (each now in the capture test); the vision clip of the crate
  ride showed the fade, the crate view, the minimap and tabs gone and back, the camera on the player.
- **Not checked:** "No. He deserves to die." and the wrong words in game (tests only); the smash
  clip; Morgan's vanish on the right answer on film.

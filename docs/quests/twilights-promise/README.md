---
quest: Twilight's Promise
key: twilights_promise
status: passed-with-issues
tested: 2026-11-10
tester: agent
model: claude-opus-5-5
commit: fix/twilights-promise-rev242
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Twilight's Promise

A fresh account played the whole quest, 0 to 50, against a full revision 242 RSProx capture
(`20261109T221430-5ab63b4`). Its five scenes now play in instances as live's do, and both endings
were checked: the capture's (below The Heart of Darkness's requirements) natively, the Wiki's
(meeting them) from a stage 48 checkpoint.

## Recordings

Public recordings of the quest, all normal worlds. The first is on rsprox.net, the others on rsprox.com; the ticks below
name a recording by its first eight characters.

| Recording | Date | Revision | Started | Completed |
| --- | --- | --- | --- | --- |
| 1695 | 2024-10-30 | 226 | t485 | t2411 |
| 5cf2495e74c0457eb4f75c17825d697f | 2026-10-26 | 241 | before it begins | t14569 |
| 7c529e18b1744143a8164121b6fd38dc | 2026-12-10 | 243 | t247 | t2746 |
| c01f812a6820446b8548e7fba08ddf07 | 2026-12-13 | 243 | t547 | t3175 |
| f767aa458f0b47af80738e5efb4eedd6 | 2026-12-21 | 243 | t7589 | t10288 |

## What live does (RSProx capture, revision 242, 2026-11-09)

- **Stages** are `vmq2` 9649, 0 to 50 in steps of 2, on the ticks the plugin keys them to; the
  knight groups are 9829-9832 (1 asked, 2 done, 3 returning), the crest 9833, Azali 9834
  (1 at the pub, 2 following, 3 sober) and `vmq3_itzla_vis` 11123 from stage 24.
- **Starting the quest** (tick 1117) also moves `vmq2_first_travel` 9652 from 3 to 4 when the
  first trip's welcome was never heard.
- **Five instances**, each `rebuild_region` 13 x 13 zones of every plane, unturned: the fountain
  dunk from 1704,3016 (tick 1855), Mezan's spar from 1776,3048 (1984), the judgement from
  1632,3104 (2290), the Teomat battle from 1392,3128 (2539) and the aftermath from 1392,3120
  (2764). Each ends back on the real map.
- **Scene music**: each instance plays its own track as it loads and the area's music returns as it
  ends: Mezan's spar 775 (tick 1984), the judgement "A Matter of Intrigue" 810 with 774 as a
  secondary (2290, where it unlocks; not at the crypt gate), the battle and aftermath 774 with 810
  (2539, 2764); back in the palace, Civitas illa Fortis 787 (2352, after the rebuild at 2350).
- **The ending** depends on The Heart of Darkness's requirements. Below them (this account had
  44 Slayer): "I'm not sure... yet. No doubt mother will quickly learn...", "In that case, I'll
  make sure to keep checking in.", "Thank you, iknami. Timoiva for now, and may the sun light
  your way.", and the quest completes on the continue after that line (tick 2794). Meeting them,
  rev 226 recording 1695 completes as "However, let's not worry about that just now..." shows
  (tick 2411, varbit, line and scroll together), and the offer follows once the scroll closes.
- **Wording**: live has the comma after "Well" and "Hey" the Wiki drops, "Colosseum" and "the
  Fortis Spark" (RSPSApp/osrsreboxed-db#62).

## Findings

- **fixed** No Regulus Cento stood outside Varrock's east gate (Quest Helper's first step), and
  Primio had Travel before the first trip was agreed. Both now spawn as live's multi-NPCs (13370 at
  3281,3413 and 13371 at 3277,3411, on `vmq2_first_travel`); Regulus's Talk-to plays the first trip
  and "Sounds good." moves it 1 to 2 (rec 1695 tick 450), giving both Travel.
- **fixed** Regulus's "Yes please." at either end flies as Travel does, from the click past his last line (rsprox
  243/923508 ticks 163-174). In Fortis he asks about the return with no quest on too (234/3275 tick 7597), and once
  this quest is over his menu is without the Teomat question (243/923508 tick 409).
- **open** "I'd like to change Renu's appearance." does nothing: no recording picks it.
- **open** The twins' "Where can I find..." menu keeps every option after one is asked; live drops
  the one just asked (ticks 1371-1383). The Wiki writes it as `{{tact|previous}}`.
- **open** A level-up from the 3,000 Thieving XP closes the conversation, so a player meeting The
  Heart of Darkness's requirements who levels up there misses its offer (talking to Itzla again
  gives it). Not captured.
- **open** The scenes' secondary tracks (774 under 810, 810 under 774) aren't sent: the server has
  no `midi_song_withsecondary`.
- **fixed** The letter was in one of two south-eastern chests at random; both recordings and Quest
  Helper have it in Velam's chest, `vmq2_knight_4_chest` 50866 at 1648,3142, every time.
- **fixed** The ending always offered The Heart of Darkness, even below its requirements; Beneath
  Cursed Sands also answered that condition for every quest that uses its words.
- **fixed** The scenes played as private areas on the real map; they are instances.
- **fixed** The crypt gate played and unlocked "A Matter of Intrigue"; the judgement does, and
  each scene plays its captured track (QuestScenes `rules.musicTrack` through `getMusicTrack`).
- **fixed** The first talk moves the stage from 2 to 4 with the player's "Okay. Guess I should get going then.", not with
  Furia's directions before it (7c529e18 t275-277, c01f812a t577-581).
- **fixed** The completion plays jingle 154 (it was 238) and the scroll shows the crest at live's zoom (400) and place
  (78,128) (7c529e18 t2746). Open, shared code: on that tick live also runs the script 4871.
  What every quest's end has besides is in [quest-completion.md](../../quest-completion.md).
- **fixed** The errands' sounds and animations: the citizen's pocket (881 with 2581, 7c529e18 t787, c01f812a t1124), the
  crypt gate (71, 7c529e18 t423, c01f812a t730) and Velam's chest, which the player opens (536, sound 52) a tick before
  the letter is found (sound 51), shut again two ticks later (7c529e18 t1617-1620). Ours: a player no longer beside the
  chest on that tick gets nothing.
- **fixed** Velam's execution is heard: the swing (2500) with Ennius's strike, and a tick later the blow and the fall
  (1979, 512) (7c529e18 t1749-1750).
- **fixed** Mezan comes for the player a tick after the arena loads; he used to wait for the first blow. The boss health
  bar shows him from the fourth tick until the fade as he falls (7c529e18 t1329-1333, t1409). He calls on a protection
  prayer, now heard (2675 against magic, 2676 against melee, 2677 against ranged), one tick after the fourth blow in a
  style lands (7c529e18 t1355, t1382, f767aa45 t8715); before, a tick after the swing, so the prayer blocked that blow.
  A miss counts (f767aa45 t8714), a splash does not (c01f812a t1764). Beaten by the fourth blow, he still calls and
  raises no prayer (7c529e18 t1408, c01f812a t1801, f767aa45 t8736); by an earlier one, he does not (5cf2495e
  t12525-12527). His last word before the match goes with the fade (7c529e18 t1327). The win comes on the second tick
  after his fall (t1409). Ours (no public recording): a player who dies before that tick has none, and one who dies,
  teleports or is moved after it keeps it and hears his words when they next speak to him. Open: as he falls live also runs
  the script 5931, turns his options off and sets his level to 81.
- **fixed** Back in the lobby the player goes up to Mezan as he speaks, wherever he has walked: with him on 1805,9521, a tile
  from 1803,9521 to 1804,9521 on the tick of his first line (f767aa45 t8743, c01f812a t1809); with him on 1803,9520 or
  1803,9522 they are beside him and stay (7c529e18 t1415, 5cf2495e t12533). They stood still, on his own tile at times
  (#5738). Inferred: the way to his other tiles.
- **fixed** The battle at the Teomat is ordinary combat. Before, scripted pairs traded blows that always hurt, from the
  fourth tick on, and the guards never fell. Now the cultists strike as the screen comes back, two ticks after the copy
  loads, and the allies answer two ticks later (7c529e18 t2558-2562); hits can miss; guards have 28 hitpoints, Itzla 80
  and cultists 25 (cache, and the recordings' bars); a guard can fall (7c529e18 t2634, t2663, c01f812a t3016, f767aa45
  t10179, 5cf2495e t14427); a cultist the player hits turns on them (7c529e18 t2599). A fighter whose opponent fell takes
  another two ticks later, as in 34 of the 51 waits in the four rsprox.com recordings (the others take three to twelve).
  The guards keep the cache's melee defence bonuses, which are 0, so a cultist hurts one on about 40% of blows here, against
  97 of 329 (29%) in the four rsprox.com recordings; no source gives them armour. Inferred: an even choice of the next
  opponent, and that Itzla never falls (no public recording brings him near it).
- **fixed** Four Neltas of Ralos and one of Ranul (13265, 13266, 13270, 13271, 13276) walk about the Teomat during the
  attack, up to five tiles from where they start, without options (7c529e18 t2559, c01f812a t2968, f767aa45 t10107, 5cf2495e
  t14355, rsprox.net 1695 t2317); they were missing.
- **fixed** In the aftermath the player and Itzla walk up to Servius as the screen comes back: the player from 1447,3173 to
  1451,3173, then turns to him, and Itzla from 1453,3177 to 1453,3174, a tile a tick (7c529e18 t2703-2707, c01f812a
  t3123-3127, f767aa45 t10212-10216, 5cf2495e t14497-14501, 1695 t2389-2392). Both stood still. Ours:
  a player who dies, teleports or is moved during the battle or its aftermath stays where that takes them, and goes on by speaking to Itzla.
- **fixed** A player who dies, teleports, logs out or is moved during any of the scenes, or while the pocket, the chest or
  Renu's feed takes its ticks, stays where that takes them, free, with the screen back and no box left up, and speaks to the
  same person to go on. What the scene or errand had already given stays given; nothing more comes. Before, the scene could
  carry them off, speak to them there or leave its box up, and the aftermath's last lines, continued from anywhere,
  completed the quest. A step away from Renu while she eats, or the feed dropped, leaves her to feed again. No line, box or
  menu of the quest's talks goes on for a player moved away from it: Itzla's offer of The Heart of Darkness could be
  taken from anywhere. Only what is read from this quest's own page counts: its people's talks in other quests, such as
  Itzla's in Children of the Sun, go on through a scene that moves the player. Ours (no public recording).
- **fixed** While a scene holds the player, Escape, the run orb, the side tabs and the world do nothing. Each closed the open
  line, and in the judgement and the aftermath the player stayed there until a relog. A line closed with nothing in its
  place comes again. Ours (no public recording), as in the other quests' scenes (`holdSceneClicks`).
- **fixed** A scene knows its own box and lines. Another dialogue in their place ends it where the player stands, gives
  nothing more and leaves that dialogue alone; they go on by speaking to the same person. It ends the wait before the match
  and the battle too, and the pocket, the chest and Renu's feed. The way out of either fight waits for such a dialogue to be
  closed (a level gained by the last blow); Mezan's win does not. A chat that opens as the player walks up to the Prince or Metzli
  for the battle or the aftermath, to Renu, the citizen or a chest is left alone too: nothing starts until they click again.
  Before, the scene went on behind it and wrote over it.
  Ours (no public recording).
- **open** In the battle live also plays the fight's area sounds for the pairs around the player.
- **fixed** In the talks two knights share, each speaks with their own face (Arrun and Claudia at the bazaar, 7c529e18
  t742-802; Velam and Azali at the pub, t1069-1116), and Velam with his at the judgement (t1729-1743). Before, the pair
  shared the face of the one spoken to and Velam had a stranger's.
- **fixed** Servius stands beside Itzla at the Teomat, facing north, until the attack (multi-NPC 13382 at 1453,3172, shown
  at stages 24 to 44; 7c529e18 t2269); he was missing. Metzli at the temple and at the Teomat, Nel and Mezan walk about;
  they stood still. Tiles, and which way those who stand still face: `server/tests/twilights-promise-walks.test.cjs`.
- **fixed** 282 lines of the quest's page (the player, the twins, Metzli, Itzla, Servius, the knights, Regulus and the
  aftermath's guard) carry the chat animation the recordings send with them; the five recordings agree on every line but
  one (Furia's "Arrun and Claudia should be at the bazaar...", 590 in 1695 and 591 since). The player's "So you'll return
  to the palace now?" is 554 to Arrun and Claudia and 567 to Mezan. The page's other lines (repeat talks, lost items, the
  talk after the quest) keep the default head. "Yes please." and "Then we will depart at once." are recorded on Regulus's
  first trip (rsprox.com 8904ca5819b044e3a71bbc038469772a t163-166).
- **open** Wording: the newest recording has a new ending for a player who meets The Heart of Darkness's requirements ("No
  doubt mother will quickly learn about what happened here. While we wait to hear from her, I've already been thinking
  about a potential plan...", f767aa45 t10263-10288), which completes on the continue after its last line and sets
  `vmq3_itzla_start_dialogue` 16751 to 1, and "any Old Ones around" in Metzli's talk (t10066). The three older ones have
  the Wiki's words. The words are generated data (osrsreboxed-db).

## Runs

### 2026-11-10 · agent · claude-opus-5-5

- **Start:** fresh account; fixtures: Children of the Sun complete, 70 Attack/Strength/Defence/
  Hitpoints/Ranged, 50 Prayer, rune melee gear, a rune crossbow with bolts and sharks. Slayer
  stayed at 1. Placed by Primio in Varrock with `::tele` (the only teleport).
- **Route:** Primio's first trip to Fortis; the twins; Metzli; the crypt stairs and gate; Itzla;
  the twins' crest; the bazaar knights and the citizen's pocket; Nel and the crate at
  1778,3149; Azali from the pub to the fountain (she strayed once and went back to the pub, as
  live); Mezan in the Colosseum (melee, then the crossbow after each prayer call); the twins;
  the Kualti Headquarters chests and the letter; the judgement; Regulus and Renu's feed; Renu
  to the Teomat; Itzla, Metzli, the eight cultists and the aftermath.
- **Result:** every stage and side varbit as captured; each scene in its instance at the
  captured source tile, back on the real map after; the capture's ending, completing on the
  continue; 1 quest point and 3,000 Thieving XP; stage 50 and Renu kept after a relog.
- **Checkpoint (stage 44, then 48), second account with Mining 55, Thieving 48, Slayer 48 and
  Agility 46:** a logout inside the battle instance logged back in at 1441,3179 with stage 44
  kept; the battle replayed; the Wiki's ending with The Heart of Darkness's offer ("No." kept it
  unstarted).
- **Not checked:** the Wiki ending's other branches past the offer; a death in a scene instance
  (the grave goes to the scene's exit; unit test only); a server stop mid-scene (unit test only).

---
quest: Beneath Cursed Sands
key: beneath_cursed_sands
status: in-progress
tested: 2026-12-14
tester: agent
model: claude-opus-5-5
commit: feat/quest-beneath-cursed-sands
cache: osrs-243
start: checkpoint
travel: not run
---

# Beneath Cursed Sands

The quest was rebuilt from the user's revision 243 capture of one whole run, and capture tests
check every stage. A natural playthrough by a fresh agent is recorded under Runs once it has
been done. The tomb mages' scarab swarm and the Tombs of Amascut's first-entry scene are not in.

## Sources

- **Capture:** the user's RSProx recording "BeneathCursedSands": revision 243, one run from
  the start at Jamila (t120) to the first entry into the Tombs of Amascut lobby (t9600).
  SHA-256 `97ea295eb0f3c0b9b02cd2e787078bd9fba518ac0d6a3b69760ae4007312d816`. Ticks below
  are this recording's.
- **Older capture:** [RSProx 101](https://rsprox.net/download/101), revision 227.1, the
  earlier implementation's source. Where they differ, revision 243 is used.
- **Other recordings:** rsprox.net 227/00101 for the rubble after the quest (t9141-t9143).
  rec 3170 t3760 for Selim's tile.
- **Wiki:** Beneath Cursed Sands, its transcript (through osrsreboxed-db), and the pages of
  the Head Menaphite Guard, the Champion of Scabaras, the Menaphite Akh, Roger, Zahur and the
  rewards.

## State

- **Stage (varbit 13841):** varp 3421, bits 0-8. It runs 0, 2, 4 ... 108 in the recorded
  order, each on its recorded action (see the test names in
  `server/tests/beneath-cursed-sands-capture.test.cjs`).
- **Flags, varp 3421:**
  - 13842: Mehhar returned (t6171).
  - 13843: excavation. 1 from the start, 2 at the finale (t8534), 0 at completion (t9447).
  - 13844 / 13845: the entry and the citizens investigated (t530 / t505).
  - 13846: pillar found.
  - 13847: mould. 1 tablet found, 2 read, 3 chest dug, 4 mould (t1728-t1791).
  - 13848: tomb found (t1942).
  - 13849: emblem rotation; 15 confirms it (t1886).
  - 13850: lily type (t7106).
  - 13851: questcomplete type; 2 at completion.
  - 13852: met Selim (below).
  - 13853 / 13854: partisan / circlet owed.
- **Urns (varp 3423, 13859-13862):** one per urn. The burners are varp 3424 (13863-13865).
  The urn riddle is drawn per player; the wall lever checks the urns against it (t2604-t2739).
- **Other varbits:** the ToA entrance (13837) is 1 after completion. Zahur met is 13873.
- **Migration:** a save from the earlier implementation (the attributes
  `beneath-cursed-sands:*`) is folded into these flags once, at login.

## Facts the quest relies on

- **The start:**
  - Jamila shows the ring and slips the message (t125-t132).
  - Under combat 85 the warning box comes first (t106).
  - The requirements are refused with the transcript's box.
- **The necropolis:** Maisa's scene runs t384-t435. The guard scene runs t551-t583, and the
  fight follows: the Head Menaphite Guard 11529 routefinds (Wiki). The aftermath runs
  t932-t1015.
- **The entry rubble:** a two-tile crossing (seq 839) either way (t1139, t1592), and still
  after the quest.
- **The ruins:**
  - the tinderbox (t1554);
  - the furnace: inspected, then coal, then the tinderbox (t1692-t1724);
  - the well's tablet (t1730);
  - the dig, on 3411,2786,0 only (t1768);
  - chest code 1118513 (t1791);
  - the emblem (t1831), which needs an iron bar;
  - the pillar, turned to 15 (t1847-t1886).
- **The tomb:**
  - a copy at 3445,9248,2; the first entry takes the tablet and mould (t1942);
  - two scarab mages;
  - stairs down (t2168);
  - the timed levers (t2290-t2476): too slow resets them. The reset comes 101 ticks after the
    pull (t2290-t2391, 60.6 s); the Wiki's walkthrough rounds it to "within 60 seconds";
  - the lower doors: the player stands on the door tile as it shuts behind, then walks on
    (t2536-t2540);
  - the plaques (t2547-t2589) and the urns;
  - Mehhar (t3275-t3559) and his key urn; his menu after an answer leaves out only that option
    (t3458-t3535);
  - the upper door (t3623), where the key is used up (t3625);
  - the champion's scene (t3648) and fight: the swarm at t5128, the rift at t5159-t5186. The
    rift opens on 3416,9250, 3416,9246 or 3409,9246 and stays there (eight rifts, t5159-t5723);
  - the champion keeps walking in while it casts, as close as the player's side (280 steps), under
    the wide health bar 12 (cache width 70); the Akh's bar is 17 (width 60);
  - the High Priest of Scabaras (t5773-t5817).
- **Nardah:**
  - Maisa and Zahur (t6876-t7091);
  - the lily option (t7106);
  - the stepping stone with Roger, crossing both ways (t7373-t7416);
  - Zahur's burner at 12/39/45 (t7451-t7524);
  - a lost crate is given again;
  - the High Priest in Sophanem (t7761-t7800).
- **The finale:** Maisa's line at 94, the camp walks at 96, then the Akh at 98 (t8449-t8745).
  - The Akh runs (Wiki) and casts darkness: the shadow, the charging form and the fade (t8852).
  - The shadow throws (seq 7617, t8762) while the Akh is above half her hitpoints and casts
    (seq 9144, spot 2076, t8966) below (Wiki). It keeps attacking through the darkness.
  - The fire leaves the fight; Osman at the camp starts it again (Wiki).
  - Osman departs at 102 (t9105-t9172).
- **The ending:** at Sophanem (t9280-t9447), by Maisa or the High Priest. The partisan and
  circlet are shown (t9358, t9376) and given at completion with 50,000 Agility XP and 2 quest
  points.
  - With a full inventory, the partisan waits in Maisa's tent and the circlet with the High
    Priest (Wiki).
  - After completion, the necropolis entry leads into the Tombs of Amascut lobby (t9587, the
    ToA plugin's).
- **Scene timing (rev 243).** A capture `> continue` is stamped when the client sends it; the
  server answers on the tick it reads it, so offsets below count from the first response.
  - Each copy's camera moves a tick after the copy (t401, t552, t3630, t8454, t8537, t9323); the
    aftermath's two after it, its fade in on the third (t934-t937).
  - Out of a scene, the fade in comes four ticks after the move and the next line two after that
    (t431-t437, t1017-t1021, t9441-t9445). Osman's departure is the exception: its box stays up
    and the fade in is a tick after the move (t9169-t9173).
  - The player's scripted steps are walks, one tile a tick: the arrival (t402-t404), the guard
    scene (t552-t555), the champion's room (t3630-t3633), the finale (t8454-t8457), the pan
    down to the pyramid (t8489-t8495) and the camp.
  - Maisa's strike: she throws (seq 929, sound 2707) on the continue, walks up from two ticks on,
    the first guard falls on the third (836, sound 512), the camera moves on the fourth, he goes
    on the fifth, the guards turn to her on the sixth and her line comes on the seventh
    (t572-t579).
  - The head guard down: the other guard falls and stage 20 three ticks after his fall, the
    aftermath's copy five (t929-t934).
  - The finale's pan: the camera at once, a second look five ticks on, Maisa and the player walk
    from the second, the freed go in pairs from the seventh to the eleventh and Maisa's line comes
    on the thirteenth (t8487-t8500). The two citizens come back on the continue of the first
    citizen line, and the camera moves with them; the next line is four ticks later (t8511-t8515).
- **The champion's fight.**
  - Stage 60 starts Thrall of the Devourer (726), and the first cast comes four ticks later
    (t3648-t3652).
  - Back through the door at 60: the fade, the minimap off a tick later, the copy two ticks
    after the click, the fade in two after that, and the first cast five after the copy
    (t5090-t5097).
  - The priest and the champion face the player.
  - The rift closes (9431) a tick after it engulfs and goes the tick after (t5186-t5188).
  - The specials come burst, swarm, burst, rift, as the capture has them (burst t5113, swarm
    t5121, rift t5157, then swarm and rift alternate to t5723). The Wiki's order (burst, rift,
    burst, flames) loses to the recording.
  - The rift does 35-50 (Wiki: "35+", "up to 50").
- **The Akh's fight.** Her actions come every four ticks.
  - The first slash comes three ticks after stage 98 (t8745-t8748).
  - The shadow rises on her third action. It is one of her actions: 8970 on both, sounds 5595 and
    5587 (t8756). It rises again on her fifth action after it dies (t8793-t8812). Its first throw
    is six ticks after it rises (t8762).
  - Lightning (8977 and spot 2079) comes every seventh action (Wiki). Its cone is eight rows of 1,
    1, 3, 3, 5, 5, 5 and 1 tiles, three client cycles a Manhattan tile (t8868).
  - The darkness comes on the tenth action after the shadow rose or after the last darkness (4
    of the 6 casts, t8812-t9091), with sounds 198 and 5587. Her next action comes four ticks
    after it clears (t8857-t8861, t8910-t8914, t8998-t9002, t9043-t9047).
  - Her death: seq 836. Two ticks later come stage 100, the shadow's death seq 836 and the fire's
    Leave loc 44027 in place of Escape. The Sphinx (387) plays a tick after that (t9103-t9106).
- **Selim's first talk,** from [RSProx recording 3170](https://rsprox.net/download/3170) (revision
  232, normal world 367), t4452-t4457: four lines with head animations 554, 590, 575 and 555, varbit
  13852 with the last, then his menu with "Is there anything I can help you with?" first.
  - That player had not been asked for sq'irk juice (varbit 3329 was 0). The Wiki's transcript of this
    talk has three more lines about the juice and another menu, so it was probably someone who had been
    asked. No public recording shows that, so such a player keeps the usual talk (ours).
- **Spawns:** the Maisas, Roger, the necropolis citizens and guards, Osman and Selim stand on
  their captured tiles. The stale rows that reused those multinpc ids were removed.
  - The nine necropolis citizens never walk; two of them share 5289 (3337,2723 and 3351,2722).
  - The four world guards patrol about two tiles round their tiles.
  - A Wiki "Citizen" (11540) at 3340,2724, which live never sends, is gone.

## Ours (no source gives the value)

- Dart damage in the tomb, and fire damage 5 in the finale.
- The champion's special on every fourth attack (live's 1-7 normals between specials, with
  extra bursts at t5469/t5501 and t5685/t5713, give no rule), and burst damage 40-50, lightning
  0-80, darkness 50.
- The lightning cone is always axis-aligned and whole; live's other casts were clipped or skewed.
- The Akh's melee max hit: the cache-backed definition has 1 (monsters-complete has none, the Wiki
  "?"). The capture shows a 16 at t8748, so the definition is left alone here; see Findings.
- Fire's Leave (44027) after the Akh takes the player to the camp, where Osman finishes his talk.
  This covers a logout at 100 too; no recording clicks it.
- Osman's tile at the camp (3370,2801).
- The swarm's tile: two tiles or fewer from the player. Live's eight land all over the room
  (t5123-t5675).
- The tomb's north stairs landings, mirrored from the south ones (no recording uses them).
- Maisa outside the necropolis replaying the arrival (12) or the aftermath (20) after a logout.
- Escape or any click on the world while a scene plays (not in the fights, nor with Osman after
  the Akh) is refused: the line stays up and a scene walk carries on to its tile. No recording
  does either in these scenes.
- Osman's restart of the Akh fight (Wiki) puts the player and the Akh where the finale leaves them
  (3369,2803 and 3369,2805), so Osman comes up beside the player when she falls.

## Findings

- **open** The tomb Scarab Mages' scarab swarm and its poison (t1996) are not scripted.
  Contact's mage combat has no summons, and no source gives the swarm's attack values.
- **open** The Tombs of Amascut first-entry scene with Maisa (t9587-9653) and the lobby's book
  belong to the ToA plugin, which has neither.
- **open** The Wiki says an owed keris partisan can also be had from Selim, but no transcript
  gives his lines for it (his page has only the 60,000-coin sale), so only Maisa's tent hands
  it over.
- **open** The grave after an Akh death is at the camp scene's exit, 3369,2801, west of Osman;
  the Wiki says "just south of Osman".
- **open** No recording has Sophanem's plague cows and slaves on current ids, so they have no
  spawn rows.
- **fixed** `QuestRuntime.startTranscript` did not name the transcript it played, so choice
  hooks never saw the variant (the Akh fight's fire exit did nothing).
- **open** On the web client the Head Menaphite Guard can be drawn about four tiles short of
  the player while the server has him adjacent, walking one tile a tick (playthrough clips 04
  and 10). The server's path matches live's; smart pathing off changes nothing.
- **fixed** The playthrough's softlock at 20, the north stairs, the message and key left in the
  inventory, and a second camp Maisa from a stale wiki spawn row.
- **open** The Akh hits 1 at most: her definition's max hit is 1, but live hit 16 at t8748.
  The value has to come from the definition data (generated); no source gives her max.
- **fixed** The head guard fell with the ordinary death (836) and no sound. He now goes down with
  9101 (human_death_loop) and sound 512, lies there until the aftermath's copy five ticks later, and the other
  guard's fall is heard (rsprox 227/00101 t9015-t9020).
- **open** The arrival walk is four steps on our map, because 3324,2742 carries a loc's block;
  live takes three diagonals (t402-t404).
- **open** Live turns the cutscene champion into the fighter in place (XFORM, t3648); ours swaps
  in a new NPC on the same tick.
- **open** Shared runtime: our scenes don't send live's fov_clamp 4606, areasounds_override
  5588, draw_distance_max_override 18141, CAM_SHAKE resets or hidelocops.
- **fixed** The scenes' music (Spymaster, Thrall of the Devourer, Pharaoh) was recorded but never
  sent.
- **fixed** The champion, priest and Akh were never turned to the player (a misnamed call).
- **fixed** The fire's no-op, Escape and Leave locs piled up on one tile.
- **fixed** The finale showed Maisa's 'still going' line twice.
- **fixed** The rev 227 audit's `bcs_excavation_status` gap is now published as recorded.
- **fixed** The Akh's summon and darkness threw in game: they chained `sendSoundEffect`, which
  returns nothing when the session drops the packet. The shadow lost its sounds and first throw,
  and the darkness never came (seen in the vision clip; the harness stub hid it).
- **fixed** A restarted head guard fight kept the restart's blank hold box over the chat.
- **fixed** The necropolis rubble crossing sent no busy 12393; live sets it for the move (t1139-t1141,
  t1592-t1594).
- **fixed** The swarm's fire tiles outlived a logout, death or teleport out of the tomb, and their check
  ran for every online player each tick. It now runs from the tomb copy's tick.
- **fixed** A click during a scene walk took the player over, or left them short of the scene's
  tile for the rest of the scene.
- **fixed** Escape or a world click on a scene's line dropped it, and the scene never went on: the
  player was left held in the copy (arrival, guard scene, champion, finale, ending).
- **fixed** After Osman's restart, the Akh fought from her spawn tile, and Osman came up eight
  tiles from the player.

## Runs

### 2026-12-14 · agent · claude-opus-5-5

- **Start:** a checkpoint for each stage in `server/tests/beneath-cursed-sands-capture.test.cjs`
  (54 tests), through the real packet path, with a disk save and reload.
- **Result:** every stage from 0 to 108 on its recorded action. Rewards are given once; the
  owed items come back once each; the stage survives a reload.
- **Not checked:** the natural in-game playthrough and the cutscene visuals (recorded under the
  next run).

### 2026-12-14 · agent timing review · claude-opus-5-5

- **Start:** every cutscene, the champion and the Akh compared packet by packet with the rev 243
  capture (a per-tick dump of ours against its timeline), and the Wiki's fight pages.
- **Result:** the timing facts above. Each fix has a test that fails when it is reverted (79
  tests).
- **Vision clips:** the arrival, the guard scene, a restarted guard fight, the champion's scene
  and fight, the finale and camp into the Akh, and the Akh's end with Osman. The champion and
  the Akh are drawn beside the player. The head guard is drawn about two tiles off in the first
  fight (open). The camp flashes during the arrival's fade in (open).
- **Not checked:** the champion's death and the Sophanem ending in the vision client.

### 2026-12-14 · agent playthrough · claude-opus-5-5

- **Start:** fresh accounts through the agent MCP, following Quest Helper, with vision clips of
  each cutscene (10 clips) and screenshots after each teleport.
- **Result:** 0 to 108 completed; the rewards came once; relog, offline save and the ToA entry
  worked. The run used `::item` for supplies and invulnerability in the champion and Akh fights,
  so the fights' difficulty was not judged.
- **Fixed after it:** the findings marked fixed above, plus Mehhar's menu and the rift's tiles, each with a test (67 tests).
- **Not reproduced:** a lever out of reach, and Roger only staring with meat held (it works with
  raw beef and with a full inventory).


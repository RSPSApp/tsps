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
  - 13852: met Selim.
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
- **Spawns:** the Maisas, Roger, the necropolis citizens and guards, Osman and Selim stand on
  their captured tiles. The stale rows that reused those multinpc ids were removed.
  - The nine necropolis citizens never walk; two of them share 5289 (3337,2723 and 3351,2722).
  - The four world guards patrol about two tiles round their tiles.
  - A Wiki "Citizen" (11540) at 3340,2724, which live never sends, is gone.

## Ours (no source gives the value)

- Dart damage in the tomb, and fire damage 5 in the finale.
- The champion's and the Akh's special cadence and damage: swarm 40-50, rift 35-45, lightning
  0-80, darkness 50.
- The shadow's 30-tick respawn.
- Osman's tile at the camp (3370,2801).
- The swarm's tile: two tiles or fewer from the player. Live's eight land all over the room
  (t5123-t5675).
- The tomb's north stairs landings, mirrored from the south ones (no recording uses them).
- Maisa outside the necropolis replaying the arrival (12) or the aftermath (20) after a logout.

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
- **fixed** The rev 227 audit's `bcs_excavation_status` gap is now published as recorded.

## Runs

### 2026-12-14 · agent · claude-opus-5-5

- **Start:** a checkpoint for each stage in `server/tests/beneath-cursed-sands-capture.test.cjs`
  (54 tests), through the real packet path, with a disk save and reload.
- **Result:** every stage from 0 to 108 on its recorded action. Rewards are given once; the
  owed items come back once each; the stage survives a reload.
- **Not checked:** the natural in-game playthrough and the cutscene visuals (recorded under the
  next run).

### 2026-12-14 · agent playthrough · claude-opus-5-5

- **Start:** fresh accounts through the agent MCP, following Quest Helper, with vision clips of
  each cutscene (10 clips) and screenshots after each teleport.
- **Result:** 0 to 108 completed; the rewards came once; relog, offline save and the ToA entry
  worked. The run used `::item` for supplies and invulnerability in the champion and Akh fights,
  so the fights' difficulty was not judged.
- **Fixed after it:** the findings marked fixed above, plus Mehhar's menu and the rift's tiles, each with a test (67 tests).
- **Not reproduced:** a lever out of reach, and Roger only staring with meat held (it works with
  raw beef and with a full inventory).


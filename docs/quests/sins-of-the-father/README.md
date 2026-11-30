---
quest: Sins of the Father
key: sins_of_the_father
status: in-progress
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 81068e57e
cache: osrs-242_2026-11-03
start: seeded stages
travel: partial
---

# Sins of the Father

Capture/source audit of archive recording **1637** (revision 226.1, main world). The capture has
its own start and completion messages, so it is a real quest run. A full native route was not
replayed in this pass; the recorded stages, auxiliary varbits and the plugin's login mirror were
compared and one login mismatch was fixed.

## Findings

- **fixed** (2026-11-29, [tsps#6068](https://github.com/RSPSApp/tsps/issues/6068)) Ivan's escort was
  one corridor of personal objects in the real Mort Myre: no instance, a vine branch that only
  appeared in some inventory states, and no visible broken bridge. It is now the captured trek
  (`server/plugins/quests/quests/Trek.SinsOfTheFather.js`, below). Covered by
  `server/tests/sins-ivan-trek.test.cjs`.
- **fixed** (2026-11-29, tsps#6068) The barrel and crypt cutscenes moved the camera on a clock, so
  a slow reader watched it move on without the dialogue. Each shot now follows the Continue before
  it. Covered by `server/tests/sins-ivan-trek.test.cjs`.
- **open** The other cutscenes (Paterdomus meeting, graveyard meeting, laboratory, Damien, prison,
  Castle Drakan) still move their cameras on fixed ticks; they were not compared here.
- **open** The barrel cutscene has no Carl walking out to the barrel, and the crypt scene shows no
  cutscene actors; the capture plays both in a copy of the map.

- **fixed** (2026-11-05) The Tome of Experience published only its saved chapter count in quest
  attributes. Capture 1637 raises `myq5_xp_reward` (varbit 10346) 1-3 for the first three chapters
  and `myq5_bonus_xp_reward` (varbit 14611) 1-3 for the last three (ticks 7398-7424, lines
  135530-135870), with both at 0 after completion. The plugin now sends and restores both varbits.
  Covered by `server/tests/remaining-morytania-parity.test.cjs`.
- **fixed** `myq5_lab_sc_unlocked` (varbit 13719) was published as 1 from stage 58, but capture
  1637 leaves it **0 for the entire run**, including inside and after the laboratory. The send was
  removed from `syncVisuals`; login now leaves the cache default in place. Covered by
  `server/tests/sins-qh-actions.test.cjs`.

- **fixed** (2026-11-19) Damien Leucurte's magical fires were missing: the fight had no fires
  and nothing handled `myq5_damien_fire_small` (loc 37996, "Magical Fire", Stamp-out). Now
  `server/plugins/quests/quests/Fires.SinsOfTheFather.js`. Covered by
  `server/tests/sins-damien-fires.test.cjs` and `server/tests/sins-qh-actions.test.cjs`.

## Ivan's escort

rsprox captures: 102 and 1637 (rsprox.net) and the user's local 101499 (rev 227, ticks 5486-5806).
All three play the same four events in the same order from the same templates.

- **Follower:** with a pet following, Ivan answers "I'm ready." with "Hmmm, it seems that you have
  a follower. I think it may get lost on this journey..." and stays (102 ticks 1936-1971; Wiki).
- **Setting off** (also "Yes." to a path's "Are you sure you want to continue?"): message box
  "You escort Ivan through the swamp...", fade out; +3 ticks a one-chunk copy of 2048,5040 with
  interface 329 (components 3, 12-14, 18, 19, 21, 25, 29 hidden, component 32 animated); 10-12
  ticks later the event's copy, fade in and its opening line a tick after (the fade in at Burgh de
  Rott is also a tick after the move). The trek's fades run to and from colour 3487788 (script
  948). Varbit 4605 (multiway) is 1 for the trek.
- **Copies** (source tiles, unturned): bog 2080-2103 x 5000-5031; nail beasts 2320-2343 x
  5000-5023; bridge 2080-2103 x 5032-5047; juvinates 2384-2407 x 5000-5023.
- **Bog:** backpack 13872; Cut-vine on 13847 steps the tree to 13850 (seq 3747, synth 2503); two
  short vines say "You need at least three short vines..."; the long vine (seq 3740) used on 38004
  (seq 3739) leaves 38005; Swing-from moves 2093,5013 to 2093,5017 (seq 751, loc anim 497).
- **Nail beasts:** two 9612 and one 9613, attacking on arrival.
- **Bridge:** dead trees 1365 give logs (stump 1352 for 16 ticks); 13834 to 13837, each Inspect
  asking "Attempt to fix the bridge?"; needs an axe wielded or a hammer (seq 3741, synth 1800),
  and says so in the two-item box with a hammer and a bronze axe (102 tick 2187);
  Cross on 13837.
- **Juvinates:** 9614 and 9615; each ends with "The vampyre transforms into a vaporous cloud and
  escapes."
- **Arrival:** 3485,3241 in Burgh de Rott with Ivan at 3486,3241; varbit 7255 goes 36 to 38 on
  arrival and 38 to 40 after "Ivan departs towards the boathouse."
- **Ours:** leaving the trek (a path's Escape and its wording, a teleport, a logout, a death)
  abandons it and Ivan starts it again from Paterdomus; a path refuses while nail beasts or
  juvinates stand; the zombie hands over a bronze axe; no pet can be dropped on the trek; the logs-missing message and the "hammer"
  variant of the repair message. Not added: the mist (4435) the juvinates leave, Ivan taking part
  in the fights or needing food, and Temple Trekking's random events.

## Carl's cutscenes

Ticks are counted from the Continue that starts each beat (captures 102, 1637, local 100913 and
101499, and 1140).

- **Barrel:** after the player's "...He'll need to collect more from his supplier soon.": fade
  out, shot 1 at +4, fade in at +5, Carl's line at +15. After "...all out of Bloody Bracer
  again.": shot 2 at +9, shot 3 at +25, the player's line at +26. After "...see what you're
  hiding...": camera reset at +2, the chase at +3.
- **Crypt:** a church shot before "The dungeon Carl?..."; then the lab (shots at +4 and +5, Kroy
  at +19), +5 and +14 after "Fine." (Vanstrom at +24), +15 after "...require my attention."
  (Kroy at +24), and the camera back +3 after "Yes... We shall...".
- **Ours:** shutting the talk early gives the camera and movement back.

## Damien's magical fires

rsprox captures: the user's local 1000270 (rev 227, ticks 6281-6344), rsprox.net 102 (ticks
3534-3629) and 1637 (ticks 4940-5064).

- **Cast:** Damien (`myq5_damien_combat`, 9564) faces the fire's tile and plays
  `human_castenfeeble` (728); two ticks later `myq5_damien_fire_small` appears there (shape 10,
  any rotation) with `sound_area 2596`. The cast takes one of his 5-tick attack turns.
- **Cadence:** fires at +15/+45 (1000270), +30/+60 (102) and +30/+70/+110 (1637) ticks after he
  turns hostile: 30 or 40 ticks apart. Tiles used: (3717-3722, 3355-3360, 1).
- **Effect:** `Your attacks seem to have reduced effect on Damien.` once per fire, as the
  player's next attack lands; 102 has no message because the player stamped the fire before
  attacking again. Wiki: the fires reduce the damage dealt to him and he becomes "increasingly
  resistant"; he can still be killed with one burning.
- **Stamp-out:** `human_stamp` (794) on arrival, a tick later `sound_area 1446` at the fire and the
  loc is gone (`invisible_type8_nonblocking`). Recorded difference: we remove the loc instead of sending
  `invisible_type8_nonblocking` (1637 ticks 4977, 5013); the tile looks the same.
- **Death:** Damien's removal clears the fires still burning (1000270 tick 6344).
- **Ours:** a cast every 30 ticks, the first 28 ticks after the fight starts; leaving the fight
  (more than 15 tiles from Damien, or off his floor) puts the fires out and the count starts over
  on return; a free tile from the recorded area; 20% less player damage per burning fire (no source gives a figure; hits with one
  fire burning averaged about 80% of those without in 1000270). The cast does not yet replace
  Damien's attack on that turn. Not added: the big fire at (3722, 3357, 1)
  (`myq5_damien_fire_noop` 37994 before the fight, `myq5_damien_fire` 37995 from it, with
  Escape/Quick-escape options nobody recorded).

## Runs

### 2026-11-29 — Ivan's escort and Carl's cutscenes (tsps#6068)

- **Setup:** developer `::quest` for the prerequisites and the stage (34 at Paterdomus, then 6 at
  the barrel), `::tele` to each start; hammer, rune axe and Blisterwood flail given; stats maxed.
- **Played** through the web client with the agent MCP: Ivan's departure, the travel map, all four
  events with their real clicks and fights, arrival (varbit 7255 = 38) and `travel_to` from there
  to the boathouse; the barrel cutscene with 30 seconds' wait on Carl's line; the chase; the crypt
  cutscene through to Kroy (varbit 7255 = 16).
- **Seeded:** the chase was kept at a safe distance with `::tele`, not walked.
- **Not checked:** the full quest, a relog inside the trek, the zombie's axe in game, audio.

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 1637](https://rsprox.net/download/1637), revision 226.1, world 367,
  `rsprox-1637.bin` size 1,878,582, SHA-256
  `D8BB6476C210CF18A2592C74F523175B29928D373109C102D3C46EB3E5570181`.
  Start `RunClientScript` at tick 1021, line 14058; stage varbit first set at tick 1023,
  line 14072. Completion message at tick 7330, line 134897. Relied on lines ~14050-134940.
- **Wire:** varbit 7255 `myq5` in varp 2712 bits 0-8. Captured stage sequence:
  `0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46,
  48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92,
  94, 96, 98, 100, 102, 104, 106, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130,
  132, 134, 136, 138`.
  The plugin's saved stages are a subset of these milestones; the wire value it sends for each
  named stage matches the capture.
- **Auxiliary bits at completion (capture):** `myq5_xp_reward=3`, all five convinced bits `1`
  (Polmafi `2`), Kroy tables `2/2`, `myq5_trader_sven_met=1`, `myq5_puzzle_completed=1`,
  `myq5_lab_sc_unlocked=0`. Login mirrors the convinced bits, both tables, Trader Sven and the
  puzzle bit; `13719` is deliberately left at 0.
- **Not checked:** a full native playthrough, full-bag tome reclaim, the Carl follow and Ivan
  trek, the Kakurasu door, the Vanstrom fight, cutscene visuals, audio/jingle parity, and the
  secondary `myq5_veliaf_location` / hideout / `myq5_xp_reward` bits (the capture toggles them
  non-monotonically, so no login derivation was added).
- **Quest Helper:** the bridge token/bridge install were not available in this worktree, so the
  helper was not re-run headless. The pinned source (`06da90f982518a093f2fe1c9cfac5547fa7053d3`)
  was checked for the convinced/table varbits only.

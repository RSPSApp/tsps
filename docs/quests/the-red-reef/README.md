---
quest: The Red Reef
key: the_red_reef
status: passed-with-issues
tested: 2026-12-02
tester: agent
model: claude-fable-5-2
commit: 9d6286514
cache: osrs-242_2026-11-03
start: ::tele
travel: travel_to
---

# The Red Reef

Rebuilt against capture 4152 and played from the start to stage 42 through the agent MCP. Stages,
the lines they change on, message boxes, the journal, NPC ids and tiles follow the capture; what
still differs is listed under Findings.

## Findings

Newest first.

- **fixed** (2027-01-02, rsprox captures) Anyone could land at Red Rock. Its gangplank and buoy now answer
  "You need to progress through The Red Reef quest to disembark here." ("to dock here." at the buoy) in a
  message box until stage 10, where Floopa sends the player there. Recording 2010069 (rev 243, quest not
  started, Sailing level 1) shows it at t1384, t1387, t1389 and t1452; 4152 (t477) and 1002457 (t836) land
  at 10. The quest is asked before the port's level of 52, which that player lacked too. Ours: stages 2 to 8
  are refused as well (no recording lands then; the Wiki only says "partial completion"), and so is a guest's own
  Disembark from a friend's boat. The owner stepping off there, or the guest logging out once the boat has
  docked, still puts the guest ashore (not recorded). A castaway is still dropped off (the Wiki, for any port whose
  requirements the player lacks).
- **fixed** (review, after the run below; unit tests only) A player who left the seabed at 32-36
  (a death to the lobster, a teleport) could not dive again: Spencer now asks "Shall we return to
  the seabed?" and carries on into his full "Talking to Spencer again" section, which hands the
  gear over again if it was lost; "Let's go." takes them back down. The first-repair and surfacing boxes do
  nothing for a player who has left the seabed, so a teleport in them no longer sets 32 or pulls
  the player onto the Zenith at 38.
- **fixed** (review; unit tests only) Bethel's sweep hit anyone within a tile of where the player
  stood at the wind-up. It now hits the three tiles in front of her, as the Wiki's strategy says
  (stand to the side of the row she faces; stepping back does not help) and as the dust shows in
  the capture (map_anim 2953 on those tiles, delays 3/6/9, synth 519). The "You dodge out of the
  way" message, which is in neither source, is gone.
- **fixed** (review) Bethel's greeting hold is her area's attack rule, and the approach box is
  checked only for players at stage 18, with the boats' tick, instead of two global hooks.

- **fixed** Stages moved on the wrong lines. Each now changes where the capture changes it: 2 on
  "Yes", 4 on "Sounds like a plan. I'll get to it.", 8 on Elder Katt's leave (through 6), 10 on
  Floopa's "Good luck", 12 on docking at Red Rock, 14 on the receptionist's last line, 16 when the
  fourth display is inspected, 18/28 with Paxton, 30 on Spencer's gear line, 32 after the first
  repair box, 34 on the lobster's death, 36 on the dredger click, 38 on surfacing, 40 on "Thank
  you. I'd best be on my way." and 42 at the hand-over. Saves from the old scale are migrated once
  (old 4 becomes 6).
- **fixed** The journal was written by hand. It is now the 45 captured lines at stage 40 (35
  crossed out, 10 current); earlier stages cross out the same history and use the wiki's wording
  for the current step.
- **fixed** NPCs used their shown ids. They are now the recorded multinpc parents (grove Floopa
  15011 at 3194,2490, Paxton 15014, deck Spencer 15016, diving Spencer 15018 then 15019, parrot
  15045), so the cache shows and hides them by `trr`. `floopa_conch_vis` 18337 goes to 2 at Red
  Rock and `trr_parrot` 18342 to 1 at Bethel's death and 2 when the cage is opened.
- **fixed** The six Last Light pirates stand on their recorded tiles with their recorded ids and
  count "Enemies Defeated: n/6".
- **fixed** The "pirate boats circling" box only opened for a player on foot, so nobody saw it. It
  now opens on the boat as it sails into Last Light's waters (capture tick 695).
- **fixed** Black Eye Bethel attacked while her greeting was still on screen, and a player who died
  to her came back to two of her. She now waits for the box, and a death removes the player's own
  quest NPCs. Her sweep was two hits of 18-27 two ticks after the wind-up, every 9 ticks; the
  capture has one hit (27, 18, 18) three ticks after it, 19 ticks apart at the closest.
- **fixed** "You disembark at Last Light." was sent twice (by the gangplank and by the quest).
- **fixed** Boarding the Zenith fades, says "You board the Zenith." and starts Spencer's talk at 28
  and 38 as captured; the dive, the surfacing and the return to the player's boat follow the
  captured boxes and fades. The diving gear can't be removed on the seabed ("You can't remove that
  without drowning.").
- **fixed** The fourth display case closing brings up the receptionist's "Mr Paxton will see you
  now." line by itself, as captured.
- **bug** The receptionist's opening line reads differently on the generated dialogue page than in
  the capture; that is a dumper matter and the generated file was left alone.
- **bug** Completion chat order: the hand-over line comes before the collection-log line here, the
  other way round in the capture.
- **bug** Not sent: the underwater tint fades (interface 940, script 7057), Bethel's "Argh! You got
  me!" and the camphor shout. Last Light and the Zenith are not instanced, and Paxton stays in his
  office after stage 30.
- **unchecked** Stage 6 is set by the first townsperson who mentions the grove; the capture went
  straight to Elder Katt, so only her 6-then-8 is recorded.
- **unchecked** After completion Elder Raley still gives his Troubled Tortugans line; the capture
  has no post-quest talk to compare.
- **unchecked** `trr_start_ready` 18336 is only sent at login; it read 0 until a relog when the
  requirement was met mid-session.
- **unchecked** A full inventory at the schematic hand-over in game (covered by a unit test only).

- **fixed** The quest never sent the captured start message. It now sends
  `You've started a new quest: <col=0ab0ff>The Red Reef</col>` (capture 4152, tick 57).
- **fixed** Completion played the default jingle 238 and drew the reward schematic 33423
  instead of the captured scroll item. Capture 4152 plays jingle 154 and draws
  `trr_red_coral` 31405; both are now set on the quest. The scroll's reward lines now read
  "Great Conch Sacred Grove Access" and "Bosun's Workbench Schematic" as captured.
- **fixed** The completion chat line colour is now `<col=0ab0ff>`; the quest sets `completionMessageColor`.
- **unchecked** Recovery: losing the schematic, and an interrupted display-case encounter.

## Capture evidence

- Archive **4152**, revision 238.1, `rsprox-4152.bin`, 553,604 bytes,
  sha256 `dcd26b1b98766cd5ef4a0f3043600f3994316cef6f3360a1f3f2492127d68b09`.
  Packet lines 5597-54953, ticks 57-2335.
- Start: tick 57, `opnpc1_v2` on Elder Raley 15002 at 3187,2403, then
  "You've started a new quest" and varbit 18335 = 2.
- Capture route: Raley → ask around town → Elder Katt and the Sacred Grove → Floopa →
  Red Rock receptionist → four display cases → Theodore Paxton → Last Light pirate ships and
  the six island crew → Black Eye Bethel → the Zenith and Spencer → first dive and dredger →
  report to Floopa and Elder Raley.
- Stage ladder (varbit 18335, varp 4962 bits 0-5): 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22,
  24, 26, 28, 30, 32, 34, 36, 38, 40, 42. Display-case varbits 18338-18341 set as each case is
  inspected at 14.
- Completion: tick 2335, jingle 154, scroll item 31405 x400, "2 Quest Points",
  "Great Conch Sacred Grove Access", "Bosun's Workbench Schematic", "15,000 Sailing XP",
  "5,000 Smithing XP"; `update_stat_v2` Sailing 15,000 and Smithing 5,000.
- Cache contract: quest DB row 7107, endstate 42. `quest_helper` reports
  `{varbit 18335, varp 4962, bits 0-5}` and `agrees: true`.
- Alternate downloads 4155, 4153 and 4151 were decoded: 4153 is The Ides of Milk, and 4155
  and 4151 do not contain The Red Reef's start or completion messages, so they were not used.

## Runs

### 2026-12-02 — agent — Claude Fable 5.2

- **Code:** 9d6286514 on `fix/the-red-reef-capture-parity`, branched from main 49aac2b06.
- **Start:** fresh account. Declared setup: `::master`, `::quest troubled_tortugans 100`, then
  `::tele` to Elder Raley (the only teleport to a quest tile). Boat legs used declared developer
  commands because the Quest Helper tool is off on this world and the Red Rock charter needs the
  quest done: `::sloop`, `::maxboat`, `::pandemonium` to board, and `::bt tp` to place the boat
  beside each port, where it was docked and left by the buoy and gangplank. `::item`: dragon
  cannonballs, an abyssal whip and sharks.
- **Route:** Raley (2, 4), Finn (6), Elder Katt (8), Floopa in the grove as 15012 (10) and her
  "again" talk; docked at Red Rock (12, 18337 = 2); receptionist (14); four displays, the fourth
  closing into her line (16); Paxton (18); two pirate boats sunk with the deck cannon (20); landed
  at Last Light (22); six pirates, two of them behind the lighthouse door (24); Bethel's greeting,
  her three phases and the prayer line (26, 18342 = 1); parrot freed (18342 = 2); Paxton (28);
  boarded the Zenith, Spencer's talk and the gear (30); dived, his seabed talk (32); the northern
  dredger, the giant lobster (34), the dredger again (36); Spencer east (38), the surface talk
  (40) and the automatic return to the boat; Summer Shore, Raley and Floopa (42).
- **Result:** varbit 18335 0 -> 42 through every recorded value, Bosun's workbench schematic in the
  inventory and readable, quest listed FINISHED. A relog kept the stage, the items and Floopa in
  Raley's house. A second account at stage 18 got the "pirate boats circling" box on the boat at
  2820,2382 and not at 2820,2390.
- **Found and fixed during the run:** the approach box never opening on a boat, the doubled
  landing line, Bethel attacking through her greeting, the second Bethel after a death, and her
  sweep's damage (three deaths before it was matched to the capture; after each one `::tele` back
  to Last Light and `::item` for the lost supplies). The first boat was sunk at Last Light for
  want of cannonballs and replaced with `::sloop`.
- **Not checked:** anything on screen (fades, chat heads, the journal page, the scroll and its XP
  lines), the journal in game (unit-tested against the captured lines), dodging the sweep (Bethel's
  hitpoints were lowered with the testing helper to reach each phase), a full inventory at the
  hand-over.

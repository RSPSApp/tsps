---
quest: Cold War
key: cold_war
status: passed
tested: 2026-12-18
tester: agent
model: claude-opus-5-5
commit: 7240476753
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to (walks skipped)
---

# Cold War

The rebuilt quest (live's stage values from a rev 243.1 RSProx capture, the Wiki's transcripts) plays from Larry's
requirement check to completion and its rewards on branch `fix/cold-war-parity` at 7240476753. Long walks between
Lumbridge and Rellekka were skipped with `::tele`, and the bards' and Pax's scenes were replayed after a fix with
`::quest`, as listed under Runs.

## Findings

Newest first. The first group is from the reviews of PR 8307, checked by `server/tests/cold-war-play.test.cjs` (real
players, every plugin), not replayed in the client.

- **fixed** The zoo penguin's talk broken off at stage 40, or the debriefing at 95, could not be had again and the quest
  stopped. Both go on from there (ours). A zoo report that is not carried can be asked for again, as recorded (rsprox.com
  07d147fd384b410589451d29498965ee t1151, t2128-2133), and the debriefing names it (t1846). Checked by
  `server/tests/cold-war-stuck-talks.test.cjs`.
- **fixed** Play on the cowbells or the penguin bongos did nothing in the penguin suit. As recorded (ColdWar.bin, revision
  243.1, normal world: cowbells t2210-2214, bongos t3350-3355) the player becomes the penguin with that instrument (npc 836 or
  838) in its playing stance (5673 or 5674) with its jingle (241 or 240), is busy for four ticks, then is the suit's penguin again; after a step it starts a
  tick later, and a click on the tick it ends does nothing. Live sends the silence track before the jingle and the area's
  song again three ticks on; ours sends the song first, as every jingle here does, and the client resumes it. Checked in
  the client.
- **fixed** Coming out of the penguin suit with a full inventory deleted it. Taking it off or asking Larry is now refused
  ("You don't have enough inventory space."); out of Larry's reach, on a death or at a login it stays worn (ours).
- **fixed** A logout during the bards' song left the guard in the booth for good (stage 120, 3299 = 1), and one during
  Pax's scene left the player in the pen at 120 with no suit. Both scenes now commit what they end with however they end,
  and a login repairs a save already caught in either.
- **fixed** Leaving the Icelords' pen before killing one (stage 125) had no way back. The Wiki: they are sent back to the
  cage as they arrive on the iceberg.
- **fixed** The bird hide was built for free if the planks left the pack during the fade.
- **fixed** The icicle pillars answered one of their two tiles; the course, the suit and the breach were silent.
- **fixed** A weapon, shield or cape went on inside the suit; the bongos had no Crafting check; the suit's Wind and
  Release did nothing.
- **fixed** The scenes' tracks (Penguin Plots 219 at t403 and t3453, The Penguin Bards 218 at t3368) unlocked only on
  completion, as the instanced scenes have no music area. Each scene now plays and unlocks its own.
- **fixed** The penguin suit's reach check took the suit off when the bards' scene moved the player into its instance,
  stranding them there. No reach check inside a scene.
- **fixed** The bards' door (21162), the agility-wing door (21164), the zoo enclosure door (21243) and the course's fence
  gate (21172) did not open. Each is a pass-through gate in Doors from the capture's loc changes; the quest answers the
  zoo door and the gate through `door:toggle`.
- **fixed** The slide stopped at 2657,4042 behind the slope's inviswalls, a pen with no way out. Live runs on to 2657,4038
  (t3036-3038).
- **fixed** The lap state was lost on relog and a relog in the suit on the iceberg stranded a human in the outpost. Both
  are saved now.
- **fixed** The jump stones answered "I can't reach that!" from the stone the player stood on.
- **open** A human walking inside the outpost is not caught unless the suit comes off there (live's guard sight is not
  captured). The surface KGP agent (841) answers with the entrance guard's talk.

## Runs

### 2026-12-18 · agent · claude-opus-5-5

- **Start:** a fresh account with `::master` (99s), placed at Larry in the Ardougne Zoo with `::tele`. Larry at level 1
  first: "I'm looking for an experienced adventurer..." and "You do not meet all of the requirements to start the Cold
  War quest."
- **Route:** the start (stage 5), the materials and Larry's boat to the iceberg, the bird hide (plank, spade; 10),
  Larry's observation scene (15), the plan (20), the book (25), the clockwork suit (given with `::item`; the POH
  workshop build was not run; 30), the destroyed hide (35), the zoo greeting Shiver/Spin/Flap (45), the farm sheep (50),
  the phrase chain through the zoo penguin, the sheep and Fred (55-70), the iceberg KGP greeting, Noodle and the ID card
  (75-85), the avalanche guard (90), the outpost and the debrief (100), a full Penguin Agility lap (lap count 1, the
  instructor at 105), the suit off on the course (the KGP breach, as at t3062-3073), Larry (110), Ping (115), the bongos
  (leather on a mahogany plank), the cowbell from the Lumbridge dairy cow (Steal-cowbell), Ping with both (the song
  scene, 120), the booth, the blast door and the war room ("You are caught.", Pax's scene, 125, the suit taken), an
  Icelord killed (130), the pen door and the chasm ("You escape back to the surface."), Larry (135).
- **Teleports after the start:** `::tele` from Rellekka to the Lumbridge dairy cow and back (a walk), once onto the
  course start after the old slide stranded the account, and once onto the course to repeat the suit-off breach. After
  the bards' scene fix the account was set back to 115 with `::quest cold_war 115` and the scenes replayed; a second
  fresh account (`::quest cold_war 115`, the instruments and suit with `::item`) checked the music unlocks.
- **Result:** varbit 3293 = 135, "Congratulations, you've completed a quest: Cold War"; quest points +1 (varp 101);
  Agility +5,000, Crafting +2,000, Construction +1,500 XP exactly (the Wiki's table); the Agility lap gave 55, 80, 40
  per pillar, 180 and 65 XP as the capture's helper drops. Repeat talk: Larry offers "What are we going to do about the
  penguins?" and Rellekka travel; the first answers "I can't speak right now...". After a relog the stage, the menu and
  the items are unchanged; a relog in the suit at the zoo returns it to the inventory, on the iceberg keeps it worn.
- **Not checked:** the POH clockwork-suit build, the Zanaris dairy cow's cowbell talk (Wiki transcript, no capture),
  the icicle fall (random; none fell this run), the other post-quest Larry options, and an Icelord death of the player.

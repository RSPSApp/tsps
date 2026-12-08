---
quest: Lunar Diplomacy
key: lunar_diplomacy
status: passed-with-issues
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: eda0c710e9
cache: osrs-242_2026-11-03
start: checkpoint
travel: travel_to
---

# Lunar Diplomacy

The run checked the rebuilt Lunar Isle end of the quest: the town-entry cutscene, the brazier, the
instanced Dream World, the number challenge, the Ethereal Being report, the Me fight in its arena,
the lectern wake-up and the Oneiromancer's completion. The race, emote, dice, memory and tree
challenges were not played in game; their progress was set in the save before the fight.

## Findings

- **open** The race's hurdle-failure chance, the tile a false memory-floor puff returns you to,
  and the tree challenge's loss flow are not in any capture or on the Wiki. They are estimates.
- **fixed** The number challenge could deal the same sequence twice in a row (seen in this run).
- **fixed** The Dream World used real-map coordinates shared by every player, challenge progress
  was a private attribute rather than the cache varbits, and Me could be lost on relog. It is now
  an instanced scene driven by the quest's dream varbits; old saves migrate.

## Runs

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** checkpoint. A fresh account set to stage 125 with `::quest` and placed on the Lunar
  Isle docks with `::tele` (the only teleport). The Seal of Passage, the lunar equipment, soaked
  kindling, a tinderbox and an axe were spawned as setup.
- **Route:** `travel_to` into town (the entry cutscene played, stage 130). Stage set to 160, then
  `travel_to` the ceremonial brazier. Lit it with the tinderbox (varbit 2430 = 1, no message) and
  used the soaked kindling. The kindling was used up, the white fade played and the player was in
  the dream instance at stage 165. Talked to the Ethereal Being (stage 170) and took the number
  platform to the Numerator's island. Solved five sequences with the buttons; the Numerator's
  closing lines played and the player was thrown back. Reported to the Being with the Wiki's
  number-puzzle lines. Logged out inside the dream: the player was placed at 2074,3911 with the
  brazier out and number progress kept. Set the other five challenges to reported in the save,
  relit the brazier and re-entered. The Being's "6 core lessons" lines played and "Of course. I'm
  ready." gave stage 175 and the arena. Me (785) attacked; the "You've been teleported for some
  unknown reason..." swaps ran during the fight. Killing Me gave stage 180 and sent the player back
  to the dream centre. Read "My life" and said Yes: the life-story lines played and the player
  woke at 2074,3911. `travel_to` the Oneiromancer.
- **Result:** the Oneiromancer's completion dialogue gave stage 190 and opened the quest scroll
  (153). Repeat talk gave the Wiki's post-quest line. After a relog the quest was still complete
  and the dream variables were cleared.
- **Not checked:** the race, emote, dice, memory and tree challenges in game (unit tests only);
  the stages before 125; XP rewards (the account was maxed); a female player's Me (786).

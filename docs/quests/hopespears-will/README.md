---
quest: Hopespear's Will
key: hopespears_will
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: c0f8b5de6
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Hopespear's Will

The miniquest completes: Hopespear, the five unarmed fights, the burials in Yu'biusk, the
rewards, the repeat talk and a relog. It was not one unbroken run (see Runs). Behaviour and its
sources are in [docs/hopespears-will.md](../../hopespears-will.md).

## Findings

- **open** "It was everything you hope for." replays the "It was a wasteland." lines before the
  favour: the dialogue export loses that "above" jump. Fix in RSPSApp/osrsreboxed-db#163, to be imported.
- **fixed** Land of the Goblins' priests played the 6182 death before their ghost appeared, and its
  graves had no step back: they now follow capture 1694 (seq 9312, the names learned so far).
- **open** No walking route leaves the Goblin Temple crypt (`travel_to`: no-route).
- **fixed** The priests only swung in melee: no bone shard, bolt, curse or skoblins.
- **fixed** The crypt was single-combat, and the priest death and attack animations were guesses.
- **fixed** The grave opened at once, so a priest rose on the caller's tile.
- **fixed** A spell, or a weapon unequipped before the kill, still earned the bone.
- **fixed** No start requirements; bones survived death and a new kill.

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** fresh account, placed at the crypt with `::tele`; levels, supplies and the three
  prerequisite quests set by command.
- **Route:** Hopespear; each grave from the crypt; Camelot teleport tablet, `travel_to` the
  fairy ring at 2705,3576, dial BLQ to Yu'biusk; bury.
- **Result:** varbit 13619 0 -> 1 -> 2, 13620-13624 set one per burial, Prayer XP 1,250 / 2,500
  / 5,000 / 10,000 / 20,000, no scroll. Repeat talk ("I did.") and relog kept both. Seen: every
  priest attack, the curse draining 6 then 5, four skoblins dying with Strongbones, and on other
  accounts the skoblins clawing, a bone lost on death and a manual spell costing the bone.
- **Not in one piece:** the server was restarted for fixes without logging out, so four bones
  were given back by command before the burials. The return to Hopespear for the repeat talk
  used `::tele`, as no walking route exists.
- **Not checked:** how the animations, graphics and projectiles look on a client; a death or
  skoblin fight in Land of the Goblins.

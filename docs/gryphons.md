# Gryphons

The knockback of the ordinary gryphons on the Great Conch (51 Slayer), and the part of it the
Shellbane gryphon shares. Ordinary gryphons are `server/plugins/npcs/Gryphons.plugin.js`; the throw,
the stun and the shove are `server/plugins/npcs/gryphons/Knockback.Gryphons.js`, with their values
in `server/plugins/npcs/data/gryphons.json`. The Shellbane gryphon's own numbers are in
`server/plugins/bosses/data/shellbane-gryphon.json`.

## Sources

- OSRS Wiki, [Gryphon](https://oldschool.runescape.wiki/w/Gryphon): a player with under 30 kg
  equipped is knocked back; at 30 kg the gryphon is stunned instead, and clicking it within 2 ticks
  "knock[s] it back one tile and perform[s] one additional attack free of attack delay". A missed
  counter is not punished. The special's max hit is given as "20+".
- OSRS Wiki, [Shellbane gryphon/Strategies](https://oldschool.runescape.wiki/w/Shellbane_gryphon/Strategies):
  the same from 40 kg, up to 30 damage, except that a missed counter throws the player anyway.
- An rsprox recording of a normal-world session of October 2026: seven throws by ordinary gryphons
  (14858) and five by the Shellbane gryphon (14860), one of those after its stun.

## What live sends (the recording)

Tick T is the gryphon's attack.

| Tick | Thrown | Stunned (Shellbane gryphon only) |
| --- | --- | --- |
| T | red message, `busy` 1, player anim `zalcano_flyback` 8441, spotanim `tob_bloat_stunned` 1575 at height 124, sound 2544, the slide (cycles 0-25, the Shellbane gryphon's 10-25), facing the gryphon; its melee animation | spam message, the player's block animation, its melee animation, spotanim `stunned` 80 at height 124 after 15 cycles, sound 2727 |
| T+1 | `busy` 0, the hit | |
| T+3 | | "The gryphon regains its focus and strikes!" and the throw, hit a tick later |
| T+5 | its next attack | (its next attack is 5 ticks after the throw) |

- **Path.** Up to 3 tiles, straight or diagonally, ending at the first step a wall stops; it doesn't
  slide along the wall. With no room there is no slide, but the rest still happens. An ordinary
  gryphon throws away from its own (south-west) tile, the Shellbane gryphon from the tile two east and
  two north of its own. All 13 recorded landings (one from rsprox 241/900143, tick 2436) are in
  `server/tests/gryphons.test.cjs`, on our map.
- **Damage.** Ordinary: 11, 12, 16, 16, 17, 18 and 20 with Protect from Melee on, which stopped every
  ordinary hit. Shellbane: 18, 23, 23, 24 and 24.
- **Cadence.** Ordinary: 5, 6, 5, 6, 6 and 6 attacks between throws, 4 before the first.
- **After it.** The player stands still until they click again.
- **The counter is a click.** A swing the player's attack made by itself 2 ticks into the stun didn't
  stop the throw.

## Choices ("Ours")

- Cadence: 4 to 6 ordinary attacks between knockbacks, evenly.
- Damage: 10-20 for ordinary gryphons and 15-30 for the Shellbane gryphon, evenly. Only the 30 is
  the Wiki's.
- The ordinary gryphon's stun uses the Shellbane gryphon's message, sound and spotanim.

The dire gryphon (14859), the superior, has the same special from 40 kg, and throws whoever misses the counter:
[superior-slayer-monsters.md](superior-slayer-monsters.md#dire-gryphon).

Troubled Tortugans' lair Gryphon (15009) has the ordinary gryphon's knockback (Wiki: Troubled Tortugans,
"Tracking the attacker"); its recording shows none, so its numbers are the ordinary gryphon's. In its
private lair a throw or a shove stops at the lair's edge. The same Wiki section says standing next to a
wall with Protect from Melee on avoids all damage in this fight, so a throw a wall stops on its first
step does no damage (a 0 hit) while the prayer is on; in the open, or without the prayer, it hurts as
ever. No recording shows a player with a wall behind them, so this follows the Wiki. Ours: "next to a
wall" is read as a throw that cannot move the player at all; one stopped after a tile or two hurts.

## Not covered

- After a throw live's gryphon waits a tick or two before it follows; ours follows at once. Its next
  attack is on the recorded tick either way.
- A spell cast by hand on the stunned gryphon isn't a counter; clicking Attack (autocast too) is.

## The caves

The Great Conch has two caves of ordinary gryphons, either side of the Shellbane gryphon's lair
(Wiki: [Gryphon Caves](https://oldschool.runescape.wiki/w/Gryphon_Caves)). Their entrances and exits
did nothing; they are now rows of `server/plugins/world/data/loc-teleports.json`
([loc-teleports.md](loc-teleports.md)):

| Cave | Entrance | Lands on | Exit | Lands on |
| --- | --- | --- | --- | --- |
| North-western (`conch_gryphon_lair_*`) | 57908 at 3120,2489 | 3125,8880 | 57909 at 3126,8879 | 3122,2490 |
| South-eastern (`conch_gryphon_task_lair_*`) | 57915 at 3235,2417 | 3237,8882 | 57916 at 3236,8881 | 3234,2418 |

- **Recorded:** only the north-western cave's landing, where the recording starts. No recording shows
  either cave entered or left: the other landings are the walkable tiles beside the locs, and the
  crawl, sound, fade and ticks are the ones recorded at the Shellbane gryphon's lair.
- **Quest:** both are shut until Troubled Tortugans is done (Wiki: gryphons need the quest). The refusal
  line is the north-western cave's; no source has the south-eastern one's, so it uses the same.
- **Slayer task:** `server/plugins/areas/GryphonCaves.plugin.js` has Elder Kelmo stop anyone without a
  gryphon task from attacking in the south-eastern cave (Wiki, with his lines from his transcript).
  The refusal isn't recorded; when he speaks and keeps quiet follows the other Slayer guards
  (`world/GuardRefusals.js`). The north-western cave has no guard.
- **Multi-combat:** one southern room in each cave, the rest is single-way (Wiki: Gryphon, Gryphon
  Caves). They are `multi-combat` zones in `server/data/definitions/world.json`: x 3097-3124,
  y 8840-8861 in the north-western cave and x 3204-3226, y 8838-8857 in the south-eastern one. The
  edges are ours: they follow each room up to the passages out of it, and no source gives them.

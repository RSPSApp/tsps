# Hopespear's Will

Miniquest after Land of the Goblins: `server/plugins/quests/quests/HopespearsWill.Quest.js`.
The high priests' fights are `server/plugins/quests/hopespearswill/Combat.HopespearsWill.js`,
shared with Land of the Goblins.

## What live does (rsprox captures)

Recording 1702 (rev 226), ticks 4770-5673, plays the whole miniquest. Recording 1694 (rev 226),
ticks 1920-2210, plays Land of the Goblins' fights against the same priests.

- **Hopespear**: `lotg_hopespear` (11391; multinpc `lotg_hopespear_there` 11301, seen with a
  ring of visibility) at 3744,4391 in the crypt. Talk-to plays Transcript:Ghost (Hopespear).
  Varbit 13619 `hopespear` goes 0 -> 1 on his line "You must defeat high priests without using
  any weapons, armour or spells..." (tick 4826).
- **Graves** (`lotg_crypt_priest_grave1-5`, 43122-43126): the caller arrives beside the grave,
  faces it the next tick, steps back one tile the tick after, faces it again two ticks later and
  gets "Select an option" with the five names six ticks after arriving (all five graves). They
  step back to 3740,4385 / 3744,4385 / 3740,4389 / 3744,4389 / 3742,4391. The chosen name is the
  player's chat line (seq 9289 `lotg_player_invokes_high_priest`). On continue: "An undead
  goblin high priest rises from the grave...", and the priest is added between them and the
  grave (3739,4385 / 3745,4385 / 3739,4389 / 3745,4389 / 3742,4392) with seq 9311, spotanim
  2056 and sound 5333.
- **Fights**: a priest first attacks 10 ticks after rising, then every 4. It doesn't move.

  | Attack | Used by | Seen |
  | --- | --- | --- |
  | Claw, seq 9300, sound 5341 | all five | hit on the same tick |
  | Bone shard, seq 9299, sound 5337 | Snailfeet, Strongbones | projectile 2050, impact sound 5335, hit next tick |
  | Bolt, seq 9306, gfx 2054, sound 5330 | Mosschin, Redeyes, Strongbones | projectile 2055; hit two ticks later, or splash gfx 85 and sound 227 |
  | Curse, seq 9301, gfx 2051, sound 5331 | Redeyes, Strongbones | a tick later "You feel weakened.", gfx 2052, sound 5336; or a splash |
  | Raise skoblin, seq 9304, gfx 2053, sound 5342 | Strongbones | a skoblin rises 1-2 tiles from him, at most four seen |

  The curse takes 6 from Attack, Strength and Defence at levels 102-116 in all eight hits, which
  matches the Wiki's "1 + 5% of the current level". Max hits seen match the Wiki (4 / 6 / 10 / 14
  / 18). Skoblins attack 8 ticks after rising, alongside Strongbones: the crypt is multi-combat
  (varbit 4605 stays set there). They don't move, and die with him (seq 6182).
- **Bones**: a priest beaten unarmed dies (seq 6182, removed 4 ticks later) and drops its bone
  ("Untradeable drop: Snothead's bone").
- **Burial in Yu'biusk** (from 3571,4374): "You dig a hole in the ground..." (seq 827,
  sound 2738). On the next tick: "You bury the bones and feel a wave of gratitude from the
  spirit of <name>.", the bone is removed, varbit `hopespear_priest_<n>` (13620-13624) goes
  0 -> 1 and Prayer XP is paid. The fifth bone also sets `hopespear` 1 -> 2 and
  `miniquests_completed_count`. No scroll, jingle or chat line is sent.

Prayer XP per bone (OSRS Wiki, matching the capture's stat updates): Snothead 1,250,
Snailfeet 2,500, Mosschin 5,000, Redeyes 10,000, Strongbones 20,000.

## From the OSRS Wiki

- Requirements: 50 Prayer, Land of the Goblins, Desert Treasure I, Fairytale II.
- No weapons, armour or spells, at any point in the fight: every attack on a priest is checked,
  and again when it dies (recoil damage included).
- A new priest's death despawns the bones the last one left on the floor.
- Dying to a priest loses the carried bones; no grave holds them.
- A bone buried outside Yu'biusk: "You should go to Yu'biusk before you bury this bone."

## Ours

- How often each attack is picked (near the captured counts), that the curse rolls magic
  accuracy, and that the four-skoblin limit counts the living ones.
- The ritual allows a ghostspeak amulet and a ring of visibility or shadows (Wiki); any other
  worn item costs the bone. A default spell remembered with no staff is not a spell.
- The message when the requirements aren't met is the repo's usual one: no capture shows a
  refusal.
- "Dying to a priest" is a death within 15 tiles of your own raised priest.
- A summoned priest and its skoblins are removed when their owner logs out or dies.
- A name that doesn't match the clicked grave raises nothing.
- A bone buried before the miniquest is started says "Nothing interesting happens."

## Not covered

- Land of the Goblins' priests give up with seq 9312 and become their ghost (1694); ours play
  the 6182 death before the ghost appears. Its grave also still says "You say the name of the
  ancient high priest." where 1694 has the rising line and the step back.
- "It was everything you hope for." replays the other answer's lines before the favour: the
  dialogue export loses that "above" jump. Fixed in RSPSApp/osrsreboxed-db#163, not yet
  imported.

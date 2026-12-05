# The Echo of the Corrupted Gauntlet

The Leagues VI Corrupted Hunllef (Echo) is `EchoHunllef.Gauntlet.js`, a `HunllefFight` with
the Echo's own attacks, prayer, tornadoes, floor and death; `Echo.Gauntlet.js` runs the
encounter around it (entry, kit, leaving, the chest). Its header comments list the behaviour;
the recorded facts and the calibration are in `docs/echo-corrupted-hunllef.md`.

Entry: the Tirannwn echo orb at the entrance, Enter or Enter-corrupted (EchoBosses asks
"Fight the Echo of the Hunllef?"). No preparation: the player arrives in the start room, on the tile at the boss
room's door, with the perfected corrupted armour and halberd worn and the bow, staff, 14
paddlefish, two egniol potions (4) and the perfected crystal dagger carried. Song of the
Elves, Bryn, pet and pending-reward checks still apply. The fight starts through the barrier.
Tool Storage stays open; the nodes light nothing ("There is only the echo hunllef in this
Gauntlet. It awaits you.").
`::gauntletecho` (developer) skips the checks and gives the orb on a Leagues VI world.

The perfected crystal dagger's special, Crystalline Severance
(`combat/specials/CrystalDagger.SpecialAttack.js`), emits `gauntlet:crystalline-severance`;
the Echo takes its prayer down on it, and prays against the player's next attack as it starts
(`combat:attack-started`).

Normal, Corrupted and Echo runs share `Equipment.Gauntlet.js`: original inventory/equipment
slots, quantities and deep-cloned metadata go into `gauntlet:equipment-escrow`. Entry waits for
`save` **and** `flush` before replacing containers. Recovery replaces slots idempotently and
commits their save before releasing transfer guards. The old `gauntlet:echo-equipment-escrow`
record remains readable. Pre-replacement cancellations keep the actual carried containers;
active-run recovery restores the stored originals. Write failures keep the record and lock,
and malformed records require assistance. Disconnects during either fade end the run once.

A completed Echo queues its unique roll once in the persisted normal corrupted reward chest,
alongside ordinary corrupted loot (three rolls, 7-12 shards, the tertiaries with a league's
boosted seeds). It does not roll another Echo orb. The Corrupted personal best is shared; there
is no Corrupted completion count. Temporary kit is removed before originals return, and
instance hazards/NPCs disappear with the run.

Tests: `tests/gauntlet.test.cjs` (the fight, entry and every exit) and
`tests/echo-corrupted-hunllef-drops.test.cjs` (the loot through the real reward path;
`ECHO_CH_DROP_SIM=<kills>` prints long-run rates per relic tier).

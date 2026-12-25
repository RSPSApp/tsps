# Echo Corrupted Hunllef (Leagues VI)

The Demonic Pacts League's Echo of the Corrupted Gauntlet: a League character carrying the
Tirannwn echo orb answers Yes at the Gauntlet's Enter or Enter-corrupted and fights the Corrupted Hunllef
(Echo) in the Corrupted Gauntlet's boss room. Code:
`server/plugins/minigames/gauntlet/Echo.Gauntlet.js` (the run around it) and
`EchoHunllef.Gauntlet.js` (the fight), with Crystalline Severance in
`server/plugins/combat/specials/CrystalDagger.SpecialAttack.js`. The shared Echo service is
[echo-bosses.md](echo-bosses.md).

Sources: the Wiki where it states a value; where it doesn't, the Echo captures (public rsprox.net 1158, rev 237,
Leagues VI, 119 Echo entries and 111 kills; private captures 2000289, 2000290, 2000291, 2000295,
2000485, 2000498, 2000597 and 2000661, rev 227, Leagues V, 38 kills, used for the
Crystalline Severance and its triple prayer, which 1158's player used once). Wiki pages:
[Corrupted Hunllef (Echo)](https://oldschool.runescape.wiki/w/Corrupted_Hunllef_(Echo)),
[Crystal dagger (perfected)](https://oldschool.runescape.wiki/w/Crystal_dagger_(perfected)), and for
what the Echo shares, the normal Corrupted Hunllef ([Corrupted Hunllef](https://oldschool.runescape.wiki/w/Corrupted_Hunllef),
[Reward Chest (The Gauntlet)](https://oldschool.runescape.wiki/w/Reward_Chest_(The_Gauntlet))).

## What live does

**Entry.** "Fight the Echo of the Hunllef?" (Yes./No.) at the entrance while carrying the orb: on
Enter-corrupted in every Leagues VI entry, and on Enter too in Leagues V (14 times in one
recording). The screen fades on the Yes; 2 ticks later the containers empty, the next tick the player is in an instance of just the
Corrupted start and boss rooms with "You enter the Gauntlet.", and a tick after the Hunllef is
dressed as its Echo and the fade lifts. No preparation timer. The start room sits on any side of
the boss room (33/30/29/27 of 119 south/west/north/east, never turned) and the player stands on
its tile at the boss room's door: (7, 14), (14, 7), (7, 1) or (1, 7) from the start room's corner.

**The kit.** Worn: corrupted helm, body and legs (perfected) and the corrupted halberd
(perfected). Carried, in slot order: the bow (perfected), 2 paddlefish, an egniol potion (4), the
staff (perfected), 2 paddlefish, an egniol potion (4), the crystal dagger (perfected), 10
paddlefish.

**The Hunllef (Echo)** is `crystal_hunllef_*_hm` with `league_6_crystal_hunllef_melee`'s model
60373, "Corrupted Hunllef (Echo)", level 1,117, 1,100 hitpoints, and `hunllef_spawn` as the player
arrives. 5 ticks after the arrival it shows head icon 9 (all three prayers) and the first orange
tornado appears; the fight begins at the barrier (Quick-pass, two tiles through) and its first
attack is 3 ticks later (110 of 111 kills).

**Attacks.** One every 4 ticks (1,428 gaps in kills); Ranged first (108 of 111; the other 3 were
stomps), 4 to a style. 2 ticks after the 4th comes `hunllef_attack_transition_magic_lowprio` or
`_ranged_lowprio` (510 of 529) and the next attack 3 ticks after that (442 of 514). The change is
heard as the normal Hunllef's is (`docs/gauntlet.md`): a growl 3 ticks after a style's third
attack, synth 6997 before Magic and 6996 before Ranged (601 of 606 in rsprox 1158), and synth 6994
with the transition, sent once where the normal fight sends it twice (579 of 579). The summon and
the stomp sound as the normal Hunllef's do too (synths 4180, 3752 and, for the summon, 975), and the
stomp is the normal one: "You're trampled beneath the Hunllef." (23 of 23) and the damage 2 ticks on
(the hurt sound 2 ticks after 22 of the 23). Ranged and
Magic attacks are two projectiles (`leagues_6_crystal_hunleff_range_travel` / `_magic_travel`)
from its tile nearest the player, launched at cycles 19 and 29 and landing at 49 and 54 + 5 a tile
from there (1,880 of 1,880); heights 214/124 as rev 237 prints them, slope 18; two hitsplats on the
tick the first lands (end cycle / 30, rounded down).

**Hit sizes.** In perfected armour, Leagues V's
hits top out at 7 against the right prayer (Magic never above 7 in about 257 landed hits) and about
35 without (the highest of about 100 landed was 34), close to the normal Corrupted Hunllef's perfected caps of
8 and 35. Leagues V's fourth mastery tier takes 15% off damage taken; whether these players had it is not known.
If they did, 7 was an 8 and 34 a 40.
Leagues VI's are about 15% higher (8-9 and 39), which fits that player's pacts. Against the right
prayer 75-77% of hits are 0, the rest spread evenly over 1-7; without, about half. The engine's
single accuracy roll against these players lands 52-58%, so with the prayer a hit lands about as
often as two rolls both succeed (0.58² = 0.33, so 71% zeros; Leagues VI 0.44² = 0.19 against 0.19-0.20
recorded).

**Which prayer counts.** The one up as the attack's tick ends, not as the shots land, as for the
normal Hunllef (`docs/gauntlet.md`). Leagues VI (1158), by a hit of 12 or more (above the prayed
8-9): 26 of the 82 attacks whose prayer went up the tick after came through (31%), as did 26 of 78
with none up (33%); of those 82, the 38 landing two ticks on, after the prayer was up, 11 (28%).
Prayer up on the attack's own tick: 3 of 128 (2%), as with it up throughout (14 of 1,601). Two
attacks landing two ticks on whose prayer was down the tick between hit 0 and 0, and 0 and 7. An
orange tornado that turns the prayer off the tick after doesn't undo it either: seven attacks whose
prayer was up as their tick ended and lost it to a tornado the next tick hit 6 at most (ticks 10723,
25700, 29041, 30834, 33132, 33298, 35529). The server reads it at the start of the next tick, first
thing in the fight's tick, before the orange tornadoes move and before that tick's clicks
(`HunllefFight.prayerAtFire` / `readShots`), for both shots and for the prayer-disabling one; it read
it as the shots landed before.

- **The inversion** (`leagues_6_hunleff_antiprayer_travel`, landing at cycle 92, 3 ticks): the
  4th Ranged attack about two times in three (recorded: 178 of 269; the Wiki says half), always a
  Ranged run's last attack. With a protection prayer on it hits up to 35 (Wiki; at least 19,
  recorded), drains as much prayer as it hit for (recorded: 109 of 113; the Wiki says 25-30) and turns
  prayers off with "Your sacred connection is painfully severed!"; without one it does nothing.
- **Prayer-disabling magic** (`crystal_hunllef_prayer_travel_hm`): 160 of 1,003 Magic attacks, one
  hit, "Your prayers have been disabled!". It is the first Magic attack after a Ranged run that ended
  in a plain shot in 73 of 95, and never after one that ended in the inversion (0 of 196).
- **Tornado summon** (`hunllef_attack_special`): counts as an attack, never a style's 4th; the first
  6-11 attacks in (109 of 112), then every 9-15. Its tornadoes are
  `crystal_hunllef_crystals_echo_crystals`, 3 ticks after the summon (146 summons; 21 gave none),
  2 / 3 / 4 by its hitpoints' thirds, 20 ticks (387; 18 lasted 21). One reaching the player hits
  5-10 with `leagues_6_crystal_hunleff_crystals_hit` (111 hits, all on that tornado), prayer left on
  (95 of 100 contacts with prayer on).

**Orange tornadoes** are `crystal_hunllef_crystals`. The first starts at arena offset (2, 3) and
all walk one 88-tile loop a tile a tick: up the west edge, the diagonal to the south-east corner,
along the south edge, the diagonal to the north-east, down the east edge, the diagonal to the
north-west, along the north edge and the diagonal back. Each later one joins 44, then 66, then 22
steps ahead of the first (110 of 118, 96 of 116 and 84 of 114 entries; the rest a step less).
A new one starts walking the tick after it appears. One on the player's tile deals normal tornado
damage (the Corrupted table: 7-15 in perfected armour) and disables the player's prayer (Wiki),
with `crystal_hunllef_crystals_hit` (47 recorded hits, all on that tornado).

**Contact timing.** A tornado or an orange tile hurts a player who ended a tick on it, with the
hitsplat on the next tick: every one of the 158 tornado hits had the tornado on the player's tile
at the end of the tick before, and 61 of 69 single floor-sized hits had the player on an orange tile
then, including a tile that turned orange that tick. Orange tiles hit 5-19, mostly 7-14.

**Its prayer.** Against all three, Ranged and Magic hits recorded on it still land: 1158's player
had full prayer penetration. In Leagues V the dagger's special (`puncture` with
`league5_attack_puncture_spotanim` on the player, 25% energy, sound 2537) puts
`fx_khopesh_lightning_special` on it and clears its head icon (192 of 192); Leagues VI's one
recorded special plays the same graphics. The special's own
two hits land on the next two ticks and set nothing; it takes the form and prayer of the player's
next attack as that attack starts (190 of 190). At 75%, 50% and 25% it plays `hunllef_spawn`, shows
head icon 9 again (333 of 333), its next attack comes 6 ticks later (331 of 333) and the next orange
tornado appears a tick after (348 of 348). Wiki: it prays again "if this prayer has been disabled",
"at the player's next attack after the threshold is reached", and "damage from minion does not
trigger triple prayers"; an orange tornado joins at each threshold. The recording agrees on the
timing: 221 of 348 come on the crossing tick (1158's player attacked every tick), the rest 1-22 ticks
later. The Wiki's "if this prayer has been disabled" is not seen: 1158's player used the special once
(tick 35328) and otherwise never took the prayer down, and the animation and head icon still came at
every threshold (333 of 333, including the three thresholds after that one special) and the 6-tick delay
at 331 of 333, so the server does them with the prayer up too.

**The floor** starts 7 ticks into the fight (111 of 111). Each pattern starts as the last one
clears (755 of 755): crimson then orange for 8 then 14 (the first, 118 of 118), 7 then 10 above
two thirds (orange 14 in 26 of 112), 5 then 10 above a third, 3 then 6 below. Live's patterns by
third: the eight 6x6 squares; the four middle 6x6
squares, the four 4-wide edge strips and the two 3-wide pairs; and the four 4x4 corners, the four
inset 4x4 squares, the 3x3 corners with a 4x4 middle, the 2-wide ring and a middle 6x6.

**The kill.** `hunllef_death_part_a` on the killing hit, without the wait for a walking NPC to stand
still (`docs/npc-death-timing.md`); 3 ticks later `hunllef_death_part_b` and
`crystal_hunllef_death_hm` with model 60374; a tick later the Corrupted times, the Echo kill count,
the chest's varbit and the fade out; it goes 2 ticks later and the player is in the lobby a tick
after with "Your reward awaits you in the nearby chest." (111 of 111). The orange tornadoes walk on
until the player leaves.

**Deaths** (8 of 119 entries) end the run the normal way.

**The maze stays dark.** Wiki (Corrupted Hunllef (Echo), trivia): lighting a node gives "There is
only the echo hunllef in this Gauntlet. It awaits you." No recording has a node click in an Echo
run, so the message type (a game message here) is ours. Tool Storage stays open, as the Wiki says.

## Recorded differences

The server follows the Wiki where it states a value. Where the recordings differ:

**Orange tornadoes** (Wiki: normal tornado damage, prayer disabled). Leagues VI (1158): 20-30 in
steps of two (47 hits), prayer left on (39 of 47). Leagues V (no pacts): 17-26, prayer turned off
(14 of 24 contacts with prayer on), which agrees with the Wiki on prayer. 1158's player had pacts,
which may account for some of its damage, as for its attack hits.

**The inversion** (Wiki: ~50%, up to 35 damage, 25-30 prayer). Leagues VI: 178 of 269 four-attack
Ranged runs (66%), 19-38, the prayer drain equal to the damage (109 of 113). Leagues V: 168 of 238
(71%), 19-33 (80 hits). The server uses the recordings' chance (0.66) and drain (the damage), the
Wiki's cap of 35 (1158's player had pacts, which may raise what it took) and the recordings' 19
as the least it hits (the Wiki gives none).

**Its max hit** (Wiki: 85). The server uses 85 unarmoured and unprayed. In perfected armour Leagues
V's hits top out at 7 with the right prayer and about 35 without, which the server uses; the Wiki
gives no per-armour values.

## Loot

Every Echo kill's chest holds 7-12 crystal shards (mean 9.5) and exactly three rolls of the
Corrupted table (111 of 111 in Leagues VI, 38 of 38 in Leagues V), with no quantity outside the
Wiki's ranges and nothing off the table. Leagues VI's 111 kills gave crystal weapon seeds 10,
armour seeds 6, enhanced seeds 3 and elite clues 10: the boosted-drops relic at its 5x tier fits the
seeds (11.1 / 11.1 / 1.4 expected), not the clue. The Crystal blessing came once, on Echo kill 8,
and never in the 103 kills after it, nor in Leagues V's 38 (whose players had kills before).

`server/tests/echo-corrupted-hunllef-drops.test.cjs` simulates kills through the real reward path.

## Calibration

A Monte Carlo of the fight with the engine's own hit chances (99s and the Echo kit against the
dressed Echo: halberd and dagger 66%, bow 67%, staff 67-70%, max 39-42; the Echo lands 48-58% of
single rolls) and this module's timings. Against Leagues V's recorded per-hit damage, the one-roll
model with the 9/8 and 43 caps gave about 2.4 damage a second from its attacks; the two-roll model
with 7 and 35 gives about 1.5, which matches the recorded hit statistics. A pact-less player with
Piety, Rigour and Augury who keeps the right prayer 97% of the time then wins 39-98% of attempts,
depending on how much tornado and floor damage they avoid and how many inversions they dodge (the
one-roll model: at most 22%). Leagues V's players, with their relics' attack speeds, took 122-162
seconds a kill (the simulation: about 155-170).

## Graphics

The Leagues VI (`leagues_6_`) graphics where the cache has them and Leagues VI plays them: the
Ranged and Magic shots and impact, the inversion and its impact, and the homing tornado's hit. The
prayer-disabling shot (`crystal_hunllef_prayer_travel_hm`), the orange tornado's hit
(`crystal_hunllef_crystals_hit`) and the dagger special's graphics stay as Leagues VI plays them,
although `leagues_6_crystal_hunleff_prayer_travel` and `_prayer_impact` exist in the cache.

## Ours

The hits' accuracy (the engine's roll against the Echo's levels and bonuses) and the two-roll
reading of the prayed hit rate; the caps for basic and attuned armour; the homing tornado and floor damage below perfected armour (the normal
tables); the floor's orange always 10 above two thirds,
and the inversion always the 4th Ranged attack (live: a Ranged run's last, which a re-prayer can
make the 3rd); the prayer-disabling chances (77% for a Magic run's first attack after a plain Ranged
run, 12% later); where the homing tornadoes and each floor pattern appear; the dagger special's two
hits without multipliers; and an exit or escape without a fade.

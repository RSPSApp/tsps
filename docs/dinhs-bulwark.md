# Dinh's bulwark

Its special attack, Shield Bash (`server/plugins/combat/specials/DinhsBulwark.SpecialAttack.js`), and its two
styles, Pummel and Block (`server/plugins/combat/effects/DinhsBulwark.EquipmentEffects.js`). Everything here is from the
[Dinh's bulwark](https://oldschool.runescape.wiki/w/Dinh%27s_bulwark) Wiki page and the
[update of its release](https://oldschool.runescape.wiki/w/Update:Chambers_of_Xeric).

Recordings on rsprox.com show it only on players other than the recorder:

- Shield Bash with the blazing bulwark, rev 242 `fbb46ae7e08f43bb961dd32412ced7c7`@18933-18941 and rev 243
  `dec593cce7c445248aec5f70bf1ab1c1`@13001-13006 and `56b2b2383fd84be58f2860a742cec4ed`@440-450. In the first the target
  is hit twice and the other monsters once.
- The block animation (7512) with the ordinary one, rev 243 `f5f9ecb4169047f8bc110a75b5c43b8b`@10398 and
  `2d967d4a32ed44feb944073c34da8d0f`@20878-20891.
- The blazing bulwark's graphic 2623 as another player puts it on, in 24 recordings, rev 241 to 243 (rev 243
  `e2a2f8178fa24bb1b39979a5b3999e7e`@681; the three with Shield Bash are among them).

None shows what Pummel or Block do. Nor do they show who is on which style.

## Pummel and Block

- **Pummel** adds strength bonus from the wearer's stab, slash, crush and ranged defence bonuses:
  (their sum - 800) / 12 - 38, rounded down before the 38 comes off, and never less than nothing. The rounding is the
  [Wiki's damage calculator](https://github.com/weirdgloop/osrs-dps-calc)'s.
- **Block** can't attack, with the special either, and takes 20% less damage from monsters. That starts 8 ticks after
  the bulwark is put on. An ordinary attack is cut as its hit lands, as the Justiciar set's share is. A hit without an
  attack roll is cut too, if it is a monster's: Cerberus' souls, the Corporeal Beast's stomp, Akkha's detonations, a
  crystal the Great Olm brings down, a support of the Nylocas' room that falls while others stand, the Hunllef's
  tornadoes, a burn or a bleed that a boss leaves. `HitDamage.isMonsterHit` says which those are (below).
- **What a boss gets by such a hit** goes by what Block leaves of it: the heals of the Maiden, Verzik, the Great Olm and
  Vardorvis' spikes, the prayer that the Maiden and Yama's shadow spike drain, the stat that the Maggot King's sticky bile
  drains, the Colosseum's damage total and Blasphemy, what Vengeance returns of Zulrah's tail. So does a Combat Achievement
  that forbids damage: a hit that Block takes to 0 doesn't lose it. One that forbids being hit is lost all the same (The
  Walk, by Vorkath's acid), and Vorkath's spawn that reaches the player always counts.
- **A hit for more than the wearer has left** loses its fifth first, and kills if what is left still would.
- **Leaving Block**, for Pummel, another weapon or bare hands, holds the next attack back 8 ticks. The update has the wait
  for another weapon as well; the Wiki has its length. A longer wait is kept.
- **In either style** no combat spell can be cast: "Your bulwark gets in the way".
- **A dwarf multicannon** whose owner is on Block turns without firing, with the filtered "Your bulwark shuns your
  cowardliness; stopping your cannon from firing.".
- **Akkha**, choosing between players as close to him, takes the one with the highest single defence bonus, and counts it
  half as much again for a bulwark's wearer (Mod Ash, 12 August 2026, quoted on the Wiki).

**Not cut on Block,** though the update and the Wiki have all damage cut but a player's:

- poison and venom, and the pools and clouds of them that a monster leaves, the Great Olm's acid among them;
- traps and falls;
- the raids' puzzles and mazes, and the deaths that a room deals: the pit behind Ba-Ba's boulders, the last of the
  Nylocas' supports, the green ball nobody passed on in Verzik's Hard Mode, the quadrants Ocellus strikes, a contract of
  Yama's that is broken;
- the wearer's own hit thrown back at them.

Ours, as the Wiki doesn't say:

- an attack tried on Block is given up without a line;
- a poisonous attack is cut as it lands (a hydra's spit, Xarpus' retaliation), and only what comes after it isn't. The
  Abyssal Sire's miasma is all cut, as no protection from poison helps against it. So is a pool that doesn't poison, such as
  Vorkath's acid or Duke Sucellus' gas;
- a heal or a drain that is decided before its hit lands goes by the whole roll, which no armour's reduction changes. The
  heals: Zebak's blood barrage, Nex's blood sacrifice, Yama's flares, the metal dragons' life leech bolt, Vanstrom's blood
  attack, and those of ordinary attacks (the Corporeal Beast's magic, Nex's and the Moons', the Phantom Muspah's Soul
  Split). The drains: the prayer that Nex's attacks, the Maggot King's screech and Apmeken's shamans take, and the stats
  that the Maiden's blackstorm takes. A task that counts an ordinary attack as it is made goes by the roll too, such as
  Blind Spot by Tekton's swings;
- a burn or a bleed that a monster leaves is cut each time it hurts;
- the reduced damage is rounded down, and with the Justiciar set on that set's share comes off first;
- a special attack that comes at once, such as the granite maul's, doesn't wait for the 8 ticks after Block;
- leaving Pummel for another weapon holds nothing back;
- someone who logs in with the bulwark on has not just put it on, and changing style doesn't start the 8 ticks again;
- the cannon's line comes each time it faces something it would have shot.

### Which hits are a monster's

An attack of a monster's own (a `PendingHit`) names it. Damage that a fight's script deals often names nobody, and naming
the monster there would do more than let Block cut it: some Combat Achievements, the message about a hardcore player's
death and the logout timer go by a hit's source, or by `HitDamage.markAttack` ([logout.md](logout.md)). So such a hit has a
mark of its own, `HitDamage.markMonsterHit()`, which only Block reads.

- `HitDamage.isMonsterHit()` is that mark. Without one it is `countsAsAttack()`: a monster is named, or the hit is marked
  as an attack, and it isn't a poison splat.
- `markMonsterHit(false)` is for a death, or a pool of poison, that a script deals through the same helper as its attacks.
- The three raids' `Shared` files have `bossHit` beside `damage`. A boss's attack, what its fight throws or drops, and its
  minions' blasts go through `bossHit`; puzzles, mazes, traps and poison pools through `damage`.
- `bossHit` returns what the hit deals, also when that is more than its target has left. A fight that heals, drains or
  counts by its hit goes by that. Elsewhere `blockNow` (`DinhsBulwark.EquipmentEffects.js`) takes Block's share as the hit
  is dealt, instead of as it lands.
- A hit that shouldn't be larger than the hitpoints left is rolled first and then cut with `HitDamage.capTo`, so that Block
  takes its share of the roll.
- The Colosseum's `run.hurt` marks everything but the bees' poison, and the Hunllef's `damage` and the Sire's `hurtPlayer`
  mark everything.

## What Shield Bash does

- Costs 50% special attack energy, rolls +20% accuracy using the weapon's **crush** attack
  bonuses against the target's **crush** defence.
- In multicombat it strikes up to **ten targets within five tiles** of the player (an 11x11
  square centred on the player), players and monsters alike. The primary target is hit twice and
  every other target once.
- In single combat the double hit and the multi-target effect do not happen: one hit, one target.
- Each target that takes a successful hit has its highest offensive stat lowered by 5%,
  once per target; only the first hitsplat decides it, so the primary's doubled hit never drains
  on its own (a miss then a hit does not drain). Ties resolve Attack and
  Strength, then Ranged, then Magic. Monsters are drained as well as players (the Wiki mentions only monsters; players kept the old drain).
- It counts as a melee attack against every affected target.

- It shows animation 7511 and plays sound 3454 at the wearer's tile, which others hear up to five tiles away, as in the
  three recordings above.
- With the blazing bulwark, graphic 2623 plays with it in spotanim slot 1. The same graphic plays in slot 0 as that bulwark
  is put on.

## How it is built

- The area is the generic `surrounding` special-attack targeting (`SpecialAttackTargeting.ts`)
  with a `radius` (default 1, the Dragon 2h sword's Powerstab ring; Shield Bash uses 5). Targets
  are measured from the player to the edge of each target's footprint.
- The double hit is a `hitAmount: 2` on the primary target's pending hit, only when the player
  and the primary stand in multicombat. Other targets get the ordinary single hit. A fixed
  `hitCount` trait would double every target's hit, so the trait is not used.
- One pending hit holds both of the primary's splats, so the drain runs once per target, decided from the first splat.

## Not covered

- How the Wiki compares offensive stats for the "highest" choice is not stated. The existing
  rule is kept: Attack plus Strength against Ranged against Magic.
- The shield's animation when its wearer fails to block (Wiki, trivia). The recordings show 7512 with a hit of 0 and none
  shows another animation, so which one the Wiki means isn't known.

# Dinh's bulwark

Its special attack, Shield Bash (`server/plugins/combat/specials/DinhsBulwark.SpecialAttack.js`), and its two
styles, Pummel and Block (`server/plugins/combat/effects/DinhsBulwark.EquipmentEffects.js`). Everything here is from the
[Dinh's bulwark](https://oldschool.runescape.wiki/w/Dinh%27s_bulwark) Wiki page and the
[update of its release](https://oldschool.runescape.wiki/w/Update:Chambers_of_Xeric).

Recordings on rsprox.com show it only on players other than the recorder:

- Shield Bash with the blazing bulwark, rev 242 `fbb46ae7e08f43bb961dd32412ced7c7`@18933-18941 and rev 243
  `dec593cce7c445248aec5f70bf1ab1c1`@13001-13006. In the first the target is hit twice and the other monsters once.
- The block animation (7512) with the ordinary one, rev 243 `f5f9ecb4169047f8bc110a75b5c43b8b`@10398 and
  `2d967d4a32ed44feb944073c34da8d0f`@20878-20891.
- The blazing bulwark's graphic 2623 as another player puts it on, in 21 recordings, rev 241 to 243 (rev 243
  `e2a2f8178fa24bb1b39979a5b3999e7e`@681; the two with Shield Bash are among them).

None shows what Pummel or Block do. Nor do they show who is on which style.

## Pummel and Block

- **Pummel** adds strength bonus from the wearer's stab, slash, crush and ranged defence bonuses:
  (their sum - 800) / 12 - 38, rounded down before the 38 comes off, and never less than nothing. The rounding is the
  [Wiki's damage calculator](https://github.com/weirdgloop/osrs-dps-calc)'s.
- **Block** can't attack, with the special either, and takes 20% less damage from monsters' attacks. That starts 8
  ticks after the bulwark is put on. It is worked out as a hit lands, as the Justiciar set's is. An attack that deals its
  damage straight, such as Cerberus' souls or the Corporeal Beast's stomp, is cut too, if the damage names the monster or is
  marked as its attack (`HitDamage.countsAsAttack`, [logout.md](logout.md)).
- **Leaving Block**, for Pummel, another weapon or bare hands, holds the next attack back 8 ticks. The update has the wait
  for another weapon as well; the Wiki has its length. A longer wait is kept.
- **In either style** no combat spell can be cast: "Your bulwark gets in the way".
- **A dwarf multicannon** whose owner is on Block turns without firing, with the filtered "Your bulwark shuns your
  cowardliness; stopping your cannon from firing.".
- **Akkha**, choosing between players as close to him, takes the one with the highest single defence bonus, and counts it
  half as much again for a bulwark's wearer (Mod Ash, 12 August 2026, quoted on the Wiki).

**Not cut on Block,** though the update and the Wiki have all damage cut but a player's:

- poison and venom;
- damage with no monster behind it, such as a trap or a fall;
- damage the rooms of the Theatre of Blood, the Tombs of Amascut and the Chambers of Xeric deal straight, and that of a few
  arenas and bosses which neither names a monster nor is marked (the Colosseum's, the Crystalline and Corrupted Hunllef's,
  the Abyssal Sire's). The raids' helpers also serve puzzles, mazes and scripted deaths.

Ours, as the Wiki doesn't say:

- an attack tried on Block is given up without a line;
- the reduced damage is rounded down, and with the Justiciar set on that set's share comes off first;
- a special attack that comes at once, such as the granite maul's, doesn't wait for the 8 ticks after Block;
- leaving Pummel for another weapon holds nothing back;
- someone who logs in with the bulwark on has not just put it on, and changing style doesn't start the 8 ticks again;
- the cannon's line comes each time it faces something it would have shot.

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
- The shield's animation when its wearer fails to block (Wiki, trivia).
- The blazing bulwark's graphic 2623, as it is put on and with Shield Bash, and sound 3454 with the special (both
  recordings of it above).

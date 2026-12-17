# Barrows equipment set effects

The set effects of the six Barrows brothers' equipment, worn by players (and used by the
brothers themselves where the same check applies). The set effects are in
`server/plugins/items/BarrowsEquipment.plugin.js`; Dharok's Wretched Strength is in
`server/plugins/combat/effects/DharoksArmour.EquipmentEffects.js`.

Sources: the OSRS Wiki pages for each set, fetched for this page:
[Verac's armour](https://oldschool.runescape.wiki/w/Verac%27s_armour),
[Dharok's armour](https://oldschool.runescape.wiki/w/Dharok%27s_armour),
[Ahrim's robes](https://oldschool.runescape.wiki/w/Ahrim%27s_robes),
[Karil's armour](https://oldschool.runescape.wiki/w/Karil%27s_armour),
[Torag's armour](https://oldschool.runescape.wiki/w/Torag%27s_armour) and
[Guthan's armour](https://oldschool.runescape.wiki/w/Guthan%27s_armour). The rsprox captures
(https://rsprox.net/database) have no recorded attacks with Verac's flail or Dharok's greataxe,
and a capture would only show the resulting hitsplats anyway.

## Effects

| Set | Effect | Where |
| --- | --- | --- |
| Verac's | Defiler: a melee attack has a 25% chance to hit for certain and through protection prayers. Against monsters that hit does 1 extra damage, so it is never 0 and can be 1 above the normal max hit. | `onCombatHitRoll` marks the hit, `onCombatHitDamage` adds the 1 when the target is an NPC |
| Dharok's | Wretched Strength: the damage modifier `1 + (Max HP - Current HP) / 100 x Max HP / 100` "is applied to a player's hit after the damage roll". The roll uses the ordinary max hit, and the rolled hit is scaled and rounded down. | `onCombatHitDamage`, melee only |
| Guthan's | Infestation: a successful attack has a 25% chance to heal the wearer by the damage dealt, up to their base Hitpoints (10 above with the amulet of the damned). | `onCombatHitResolved` |
| Torag's | Corruption: a successful melee hit has a 25% chance to lower a player target's run energy by 20%. No effect on NPCs. | `onCombatHitResolved` |
| Karil's | Tainted Shot: a successful ranged hit has a 25% chance to lower a player target's Agility by 20%. | `onCombatHitResolved` |
| Ahrim's | Blighted Aura: a magic attack that does not splash has a 25% chance to lower the target's Strength by 5. | `onCombatHitResolved` |

With the amulet of the damned: Verac's +7 Prayer bonus, Dharok's 25% chance to recoil 15% of
the damage taken, Guthan's overheal, Torag's Defence +1% per 1% of Hitpoints missing, Karil's 25%
chance of a second hit for half the damage, Ahrim's 25% chance of 30% more spell damage.

## Not covered

- Dharok's modifier in PvP is applied after the protection prayer reduction, because
  `onCombatHitDamage` runs after it; the Wiki does not say which comes first.
- Ahrim's Strength drain only lowers a player target's Strength. The Wiki says "the enemy's
  Strength" without saying whether it works on NPCs.

## Repair

`server/plugins/items/EquipmentRepair.plugin.js` repairs Barrows equipment and
[Moon equipment](moon-equipment.md) on one menu; each family answers `equipment-repair:pieces`
with its damaged inventory pieces and their price at an NPC. Recorded in rsprox 2600 and 2601
(revision 229) and the Wiki transcripts of Bob, Aneirin, Dunstan and the Void Knights' smith
squire:

- **The menu:** "What would you like to do?" with "Repair that item: N coins.", "Repair all
  items: N coins." (only when more than one piece is damaged) and "Cancel.". Only pieces in the
  inventory are repaired; a worn piece is left out, at the stand (2600 tick 1649) and at Bob
  (2600 ticks 2697-2708). A repaired piece is its family's undamaged item; an Echo Ahrim's piece
  stays an Echo piece.
- **Bob and Aneirin (Repair option):** "that item" is the first damaged piece in the inventory
  (Ours: the transcripts do not say which). Bob says "I'll need N coins to repair that." when
  the coins do not cover it, with no menu (2600 tick 3018), "There you go, happy doing business
  with you!" after a repair and "You don't have anything I can repair." with nothing damaged.
  "Repair all" at every repairer is the Wiki's change of 13 June 2013: "Bob and the other item
  repairers can now repair all your Barrows kit in a single transaction".
- **Used on Bob, Dunstan, Tindel Marchant or the squire (NPC 1766):** a damaged piece gets the
  menu for it (2600 tick 2697; Wiki: Dunstan). Dunstan's and Tindel's Talk-to is their own
  dialogue.
- **Items they cannot repair:** Bob, Dunstan and the squire answer any other item used on them,
  and Aneirin every item, with "Sorry friend, but I can't do anything with that." (2600 tick
  3411; the Wiki transcripts), only when no other handler took the use, so a quest's item on Bob
  still reaches the quest. Tindel's transcript has no such line.
- **The armour repair stand (player-owned house):** each item's cost x (1 - Smithing / 200)
  (Wiki: Armour stand; the current level, boosts included), rounded up (Module:Moons item
  repair calculator) for each item on its own (2600 tick 224: 2,577, where rounding the sum
  would give 2,576); 25 Smithing experience per item repaired. No line.

Ours, each because no recording or transcript covers it:

- The other repairers use Bob's coins line, and Tindel Marchant his thank-you line too, as the
  Civitas blacksmith's transcript (Transcript:Blacksmith 15029102) has Bob's lines.
- With coins for that item but not for all, the menu shows and "Repair all" answers with Bob's
  line for the whole cost, so both options refuse in the recorded words.
- The stand without enough coins sends the game message "You need N coins to repair that.", as
  the stand has no one to say Bob's line.
- A menu whose price changed before the choice (a piece left the inventory) repairs nothing, so
  no one pays a price they were not shown.

The Civitas illa Fortis blacksmith keeps his own Barrows-only repair (Transcript:Blacksmith),
worn pieces included, on Talk-to and on his Repair option, which plays the same branch without
the player's question (Ours, as Bob's Repair option opens on his menu: 2600 tick 2792); an Echo
Ahrim's piece stays Echo there too.

## Combat entry degradation

A genuine outgoing swing spends the first durability point on the following task tick,
including a manually cast spell whose target is cleared when casting finishes. Merely
selecting a target and approaching it does not spend durability. An incoming-only swing
spends the defender's point on the tick its hit lands (rsprox 3926 tick 624, Moon pieces on
the same clock): the wear task runs before the tick's hits, so the clock takes it from the hit.
A bystander's swing or hit (a death spawn) is no entry, as it does not put the player in
combat. A cancelled projectile does not spend the defender's point. Continuous combat retains
the existing 90-tick wear interval, counted from the entry point.
The clock is `server/plugins/items/CombatWear.js`, which Moon equipment shares; each family
runs its own copy of it, so either plugin can be turned off alone.

The [Barrows equipment Wiki page](https://oldschool.runescape.wiki/w/Barrows_equipment)
supplies the entry point and 90-tick interval. Retail recording 229/02600 shows target
selection at tick 2669, the first melee swing at 2671, and the degradation message and worn
item update at 2672. This is general first-use timing evidence, not a manual-magic recording.

The plugin preserves the shared combat-exit definition: a player with neither target nor
attacker has left combat once their pending outgoing first use is consumed. A later isolated
manual cast therefore starts another entry. The retail fight boundary between repeated,
unretaliated manual casts has not been independently recorded here; this fix does not add a
grace period or change manual-cast target reset and safespot behavior.

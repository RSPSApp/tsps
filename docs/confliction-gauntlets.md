# Confliction gauntlets

Passive: `server/plugins/combat/effects/ConflictionGauntlets.EquipmentEffects.js`, registered by
`server/plugins/combat/EquipmentEffects.plugin.js`. Making them:
`server/plugins/skills/crafting/ConflictionGauntlets.Crafting.js`, registered by
`server/plugins/skills/Crafting.plugin.js`. Stats come from the item definitions.

Sources: [OSRS Wiki, Confliction gauntlets](https://oldschool.runescape.wiki/w/Confliction_gauntlets#Passive_effect)
(citing the 23 July 2025 news post and Mod Ash), and
[Tormented bracelet, Upgrading](https://oldschool.runescape.wiki/w/Tormented_bracelet#Upgrading).

## Making them

Mokhaiotl cloth, a tormented bracelet and 10,000 demon tears, in a bank, with 83 Crafting and 70 Smithing
(boosts count), for 500 Crafting and 100 Smithing experience. It can't be undone
([Wiki](https://oldschool.runescape.wiki/w/Confliction_gauntlets#Creation)).

The rest is [rsprox 3342](https://rsprox.net/database), revision 235, on a Grid Master world:

| Tick | What happens |
| --- | --- |
| 4617 | Cloth on the bracelet outside a bank, the tears still in the bank: a box asks for a bank. So the bank comes first. |
| 4698, 4739 | In Falador's west bank without the tears, and the tears on the bracelet without the cloth: a box lists the three items. |
| 4774 | Cloth on the bracelet with all three: a box asks, with the cloth and the bracelet beside it. |
| 4777 | After the continue, a menu: "Do you wish to make a pair of confliction gauntlets?" "Yes." "No." |
| 4779 | Yes: `human_craft_confliction` (12403), `spotanim_confliction_craft` (3369), and a box with the gauntlets and no continue: "You carefully craft a pair of confliction gauntlets." |
| 4806 | 27 ticks later the three items go, the gauntlets come in the bracelet's slot, the experience is paid, and the same box comes with its continue. |

On normal worlds, other players play the same animation and graphic on one tick (rsprox.com, revision 243,
`3a0817ac7f864494a2bfc39b89700f0c@2389`; twelve more there and rsprox 3168 and 3236), but no box can be seen for them.

Ours:

- A bank within eight tiles counts: the shared `league:near-bank` query, as for the Necklace of rupture.
- The words for too low a level, and that they come after the items are asked for.
- Tears used on the cloth answer like the other two pairs.
- During the 27 ticks the player stands still and their clicks are dropped. The recorded player made none.
- A death, a logout or a move by something else in those ticks ends it with nothing taken and nothing made.
- Preset copies (PvP presets) are refused, as in the rest of Crafting.

The ornamented bracelet doesn't work: the Wiki's recipe names the plain one only.

## Passive

- A missed magic attack on the player's combat target makes the next magic attack with the same
  spell on the same target roll accuracy twice. The second roll is a new attack roll against the
  same defence roll, and the attack lands if either roll beats it. This is the two-roll formula
  the Wiki gives, the same as Osmumten's fang outside the Tombs of Amascut.
- "The next" attack means only the very next one. Any magic attack on the player's own target
  replaces the stored miss: a landed attack, another spell, an ice spell on a player or an
  attack without the gauntlets all clear it, and a miss stores the new target and spell.
- A powered staff's built-in spell counts as its own spell. PoweredStaff.js keeps one spell
  object per staff, and spells are compared by object.
- A multi-target spell only does this for its primary target (the player's combat target).
  Secondary targets roll once, and their misses don't arm the passive.
- Never with a two-handed weapon (the cache's weapon + shield wear positions).
- Never for ice spells cast on players. Other spells on players get it.
- The hook is the core's `combat:accuracy-rolled` (the second roll). The miss is recorded on
  `onCombatHitDamage`, once the hit's accuracy is settled.

## Not covered

- No packet detail: the passive has no message, animation or sound, and captures can't show
  accuracy rolls.
- Ours: casting with no weapon or with a non-magic one-handed weapon still gets the passive. The
  Wiki says "one-handed magic weapons" but only rules out two-handed weapons.
- Ours: the stored miss lasts until the next magic attack on the combat target, with no time
  limit, and it is not saved on logout.
- The Tormented bracelet page says the passive never applies when the target is a player. The
  Confliction gauntlets page is more specific (only ice spells on players, with Mod Ash's quote
  on multi-target PvP casts), so that page is followed.

# Vampyre damage tiers

Implemented in `server/plugins/combat/effects/Vampyrebane.EquipmentEffects.js` (melee and ranged hit and accuracy modifiers, and the immunity hook `onNpcImmune`, keyed on the NPC's cache name and the Wiki `vampyre` attribute).

## Sources

Wiki pages read for this: https://oldschool.runescape.wiki/w/Vampyre, https://oldschool.runescape.wiki/w/Vampyre_(attribute), https://oldschool.runescape.wiki/w/Vampyrebane_weapons, https://oldschool.runescape.wiki/w/Silver_weaponry, https://oldschool.runescape.wiki/w/Efaritay%27s_aid, https://oldschool.runescape.wiki/w/Vyrewatch, https://oldschool.runescape.wiki/w/Vyrewatch_Sentinel, https://oldschool.runescape.wiki/w/Dark_bow.
Recorded immune hits: an elder maul special on Damien (rsprox 226/1637), Bandos godsword specials on Lowerniel Drakan (rsprox 239/4272 and 239/4288) and punches on Vanstrom Klause in Darkness of Hallowvale (rsprox 243/923740 and 243/923787), all 0. So are the recorded hits of Osmumten's fang (226/1637 and 226/1695), the Bow of Faerdhinen (231/390; juvinates 231/396 and 231/3051) and the Drygore blowpipe (227/101, a Leagues world). No recording shows an enchanted bolt's effect or a dark bow on a tier 2 or 3 vampyre.

## Rules

| Tier | NPCs | Damage taken |
| --- | --- | --- |
| 1 | Feral vampyre, vampyre juvenile | Every weapon, full damage. Silverlight and Darklight add 10%. |
| 2 | Vampyre juvinate | Silver weapons, silver bolts and the tier 3 weapons only. Anything else deals 0. |
| 3 | Vyrewatch, Vyrewatch Sentinel, venator, blood-starved venator, ancient feral vyre, Ranis Drakan, Damien (9564), Vanstrom Klause, Lowerniel Drakan, the Wyrd | Blisterwood sickle, Ivandis flail, blisterwood flail, hallowed flail, sunspear and blisterwood stake only (their existing accuracy and damage bonuses). Silver does not count. |

Efaritay's aid (ring slot): tier 1 gets +10% damage from every weapon and +15% accuracy for silver weapons; tier 2 non-silver weapons deal half damage, silver and tier 3 weapons get +15% accuracy and +10% damage; tier 3 weapons get +15% accuracy and +10% damage (regular weapons still deal 0).

## Choices and limits

- Blisterwood sickle (e) keeps its bonus but, as the Wiki lists it among the tier 2 weapons, deals 0 to tier 3.
- Poisoned silver bolts count as silver bolts (the Temple Trekking data this replaces treated them so); the Wiki lists only "Silver bolts".
- A weapon the tier shuts out deals 0 with everything its attack does: a special attack's minimum or fixed damage (dark bow, granite hammer, dragon claws, the Saradomin sword's lightning), the damage enchanted bolts add or set, and seeking arrows. Wiki, Vampyre (attribute): no weapon but the six harms tier 3; Dark bow, changes of 30 September 2020: "The dark bow can no longer damage vyrewatch." With Efaritay's aid tier 2 still takes those amounts, in full: the Wiki's half is of normal damage and names no fixed amount.
- What such an attack does besides damage is unchanged: the special attack energy, the bolt and its graphic, and the hitpoints ruby bolts (e) take from their user. A hit of 0 pays no damage experience. The Wiki says the Saradomin godsword and ancient mace still restore as if they had dealt damage; that is not done here yet.
- The rondache's Shield Slam follows the weapon in hand (ours; no source).
- Spells and powered staves, the cannon, the dragonfire shield, thralls, recoil, Vengeance, poison, burns and bleeds do not follow the tiers. The Wiki says burns from burning claws and the Arkan blade do affect tier 3.
- Area hits judge each victim by its own tier, not by the attacker's primary target: Dinh's bulwark Shield Bash, chinchompas, barrages, scythe of Vitur cleaves and Venator bow bounces.
- Temple Trekking juvinates used to take 0 from every player hit (spells included); spells now hit them for full damage, like any other vampyre.
- Hits from NPCs (the Temple Trekking follower) are not affected.
- Tier by name: NPCs not named above with the `vampyre` attribute count as tier 1. The juveniles and juvinates of Burgh de Rott, Slepe, Meiyerditch and Darkmeyer escape as mist at 25% of their hitpoints or less instead of dying (docs/vampyre-juveniles.md).
- Temple Trekking juvinates used their own silver check (any Efaritay's aid wearer dealt full damage); they now follow these tiers.

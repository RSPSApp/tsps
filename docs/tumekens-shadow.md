# Tumeken's shadow

`server/plugins/items/TumekensShadow.plugin.js`: its combat, its passive and its charges. It used to live in the Tombs of Amascut plugin, but it's a weapon used everywhere; the raid only answers whether the player is inside the tombs.

## Behaviour (Wiki)

- **Its definition**: +35 magic attack, +20 magic defence and +1 prayer (the cache's item params, docs/item-bonuses.md), two-handed, 85 Magic to wield. It uses the powered staff's styles (`POWERED_STAFF`, cache weapon category 24: Accurate, Accurate, Longrange).
- **Its built-in spell:** max hit floor(Magic / 3) + 1, every 5 ticks, from 8 tiles (10 on Longrange), one charge a cast, with the usual damage-based Magic experience. The hit lands as the projectile arrives.
- **Its passive** multiplies the worn gear's magic attack and magic damage bonuses by 3, or by 4 inside the Tombs of Amascut. Magic damage is capped at 100%.
- **Against players** it works only where the other powered staves do ([powered-staves.md](powered-staves.md#on-other-players)), and there its passive multiplies nothing: "the multiplier does not apply for balancing reasons" ([Wiki, revision 15411592](https://oldschool.runescape.wiki/w/Tumeken%27s_shadow?oldid=15411592)). The cast's accuracy and max hit use the worn bonuses as they are; the spell's own max hit is the same.
- **Charges:** two soul runes and five chaos runes a charge, up to 20,000. Using either rune on it adds as many charges as the inventory affords; Check shows them; Uncharge returns every rune. The last charge turns it into the uncharged staff.

## The cast (rsprox captures)

From the [rsprox.net capture database](https://rsprox.net/database): attacks with the shadow equipped, in the 11 recordings of it there were when this was written (28 on 24 December 2026, 20 of them on Leagues or Grid Master worlds). These are the weapon's own effects. On the tick of the attack:

| | Captured | tsps |
| --- | --- | --- |
| Animation | `toa_sot_cast_b` (9493) | 9493 |
| Caster graphic | `tumekens_shadow_casting` (2125) | 2125 |
| Sound | 6410 | 6410 (before: none) |
| Projectile | `tumekens_shadow_travel` (2126): start cycle 56, end 72 + 10 a tile | the same |
| Projectile arc | angle 32, progress 40 | the same (before: 16 and 64, the engine's defaults) |
| Projectile heights | 250 → 124 | 62 → 31, which tsps sends ×4: 248 → 124 |

The impact graphic is `tumekens_shadow_impact` (2127). The cast sound is the spell's own (`castSound` on `CombatNormalSpell`), since a built-in staff spell has no spellbook id for `MagicCombatMethod`'s sound table.

## The tombs

The passive's ×4 needs to know whether the player is in the tombs, which is the raid's knowledge. The shadow emits `toa:in-tombs` with `{ player, inside: false }`; the Tombs of Amascut plugin (`Raid.TombsOfAmascut.js`) sets `inside` when the player is in the tombs region. Without that plugin it stays ×3.

## Against players

The passive is part of the worn totals (`BonusManager`), which have no target: the equipment stats screen shows it, wherever the player stands. A bonus provider that isn't for every target says so with `differsAgainst(player, target)`. `BonusManager.against(player, target)` then works the bonuses out again for that hit, with `target` in the event, and the magic accuracy and max hit formulas ask it. So one rule covers every place the staff works on a player: Castle Wars, the TzHaar Fight Pit, Soul Wars, Clan Wars and its free-for-all, and a house's combat room. The totals themselves don't change, so the next cast on a monster has the multiplier.

The Demonic Pacts' "+1% Magic damage" nodes are "multiplied by the Tumeken's Shadow special effect" ([Wiki, revision 15210921](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Demonic_Pacts?oldid=15210921)), so against a player they aren't.

Still open: the passive is "exclusive to its built-in spell" ([Wiki, Tumeken's shadow, revision 15411592](https://oldschool.runescape.wiki/w/Tumeken%27s_shadow?oldid=15411592)), but the worn totals don't know which spell is cast. A spellbook spell clicked with the staff in hand still gets the multiplier against a monster. Against a player it no longer does, in the Wilderness too.

No source, left as it was: a twisted bow scales with its target's Magic attack bonus, and against a player wielding the shadow it reads the multiplied one.

## Simplifications

- Accurate's invisible +3 Magic isn't applied.

## Tests

- `server/tests/tumekens-shadow.test.cjs`: the staff, its passive and its charges.
- `server/tests/powered-staves-players.test.cjs`: its rolls against a player in each place, and against a monster before and after one.
- `server/tests/league-pacts-magic.test.cjs`: the pact.

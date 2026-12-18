# Purging staff: Scatter Ashes

`server/plugins/combat/specials/PurgingStaff.SpecialAttack.js`. Test:
`server/tests/purging-staff-special.test.cjs`.

Scatter Ashes is a normal demonbane spell cast: it uses the best demonbane spell the player can
cast, at the spell's range, with its runes and its cast animation and graphics. Only a kill
rewards anything beyond the hit itself.

## Live behaviour

[Purging staff](https://oldschool.runescape.wiki/w/Purging_staff) (Wiki):

- Costs 25% special energy and requires the Arceuus spellbook. Uses the best demonbane spell the
  player can cast.
- If the demon dies to the hit, the 25% spent is refunded and the player's next attack can be
  made 3 ticks earlier. The Wiki notes the reduction lands with the hit, so in practice the
  attack speed goes from 5 ticks to 3 (not 2); eating gets its own 3 ticks after the reduction
  (`T+5+3-3 = T+5`).

A live capture (revision 243, several Yama kills) has 19 Scatter Ashes casts, all at Yama's void
flares (ticks 418, 647, 717, 1207, 1215, 1402, 1465, 1468, 1531, 1534, 2176, 2184, 2387, 2767,
2775, 3108, 3111, 3180, 3183):

- At the cast tick, `sa_attack` goes 1 -> 0, `tracking_special_attacks_used` +1 and `sa_energy`
  -250 (550 -> 300, 750 -> 500, 950 -> 700, ...).
- The player plays `human_spellcast_demonbane` (8977) and `dark_demonbane_cast_spotanim` (1869),
  and the target gets `dark_demonbane_hit_spotanim` (1870) and the `dark_demonbane_hit` area
  sound at delay 60. Dark Demonbane (Magic 82, the highest spell) is chosen; its 7 fire and
  2 soul runes are paid (in the rune pouch in the capture).
- The hit lands 3 ticks after the cast (418 -> 421, 647 -> 650, 1465 -> 1468, 1468 -> 1471).
- Casts happen at the spell's range with no walking in: 3 tiles at 418, 6 tiles at 1465 (the
  target distance sent is 6). Public rsprox.net capture 235/03323 (tick 6414) casts at a
  kourend hellhound 9 tiles away (player at (1639, 10051), NPC at (1640, 10060)) without moving.
- Every cast killed its flare. At the killing hit's landing tick, `sa_energy` is +250 back
  (450 -> 700 at 1468, 500 -> 750 at 650, 50 -> 300 at 2179) with no game message: the
  special's energy is refunded, separately from Death Charge's +100/+150 lines seen at other
  ticks. The next attack comes 3 ticks after the cast: 418 -> 421, 1207 -> 1210, 1465 -> 1468
  (the recast is on the kill's landing tick), 1531 -> 1534, 3108 -> 3111, 3183 -> 3186.
  (1468 -> 1472 is a 4-tick gap because the player clicked at 1472.)
- That landing tick also shows the staff's own effect: the demon takes `vfx_ignite_staff_01_2x2`
  (2812) and the caster hears `ignited_staff_01` (9315) at delay 5. It is the kill's, not the
  cast's: a landing that does not kill shows neither (public 235/03315 ticks 3029 and 3269, and
  235/03323 tick 6417).

Refusals, public rsprox.net capture 235/03315 (revision 235, standard spellbook):

- Ticks 2832-2834, on a kourend hellhound 2 tiles away: `sa_attack` 1 -> 0, the game message
  "You lack the requirements to cast a demonbane spell!", no energy or runes spent, no cast;
  the player stays put and their facing is cleared 2 ticks later.
- Ticks 2862-2863 and 2914-2915, on a kourend skeleton: `sa_attack` 1 -> 0, "You can't use this
  special attack against non-demon enemies.", no energy spent, no cast. The skeleton is refused
  with the non-demon line on the same standard spellbook, so the non-demon check runs before
  the requirements check.

## How it is built

- `PurgingStaffCombatMethod extends MagicCombatMethod` (Magic type, player spell range 10),
  overriding `canPursue` to return true so the refusal lines are delivered by `canAttack`.
- `canAttack`: a non-demon NPC (the definition's `demon` attribute) gets the non-demon line; on
  the Arceuus spellbook the spell is the first of Dark (82, 7 fire + 2 soul), Superior (62,
  5 fire + 1 soul) and Inferior (44, 3 fire + 1 chaos) Demonbane that the world's spell locks
  leave open, whose Magic level the player has and whose runes they hold (staves, tomes and rune
  pouches included via `PluginManager.checkSpellRuneSource`). The lock is asked with
  `PluginManager.emitSpellDisabled` while the player's messages are silenced: the hooks refuse
  with a line of their own, and a locked spell the special does not pick must not speak for it.
  No usable spell gets the lack-requirements line. Both refuse
  the special, update the bar and `Combat.reset()` the click so the staff's melee attack does
  not follow. An admitted cast sets the selected spell with `combat.setCastSpell(spell)` and
  hands over to `MagicCombatMethod.canAttack`, which consumes the spell's runes; the selection
  is cleared if the superclass refuses.
- `start`: drains 25% (`CombatSpecial.drain`) and records the energy actually taken, then
  `MagicCombatMethod.start` plays the chosen spell's cast animation, graphic and sound and
  queues its hit. The demonbane spells' own `hitDelay()` of 2 ticks (plus NPC hit processing)
  puts the landing 3 ticks after the cast.
- `hits`: `MagicCombatMethod.hits`, then one `HitDamage.onApplied` observer per splat. When the
  splat that landed brought the target to 0 hitpoints and dealt damage, it shows the staff's
  effect on the demon (`performGraphic` 2812) with the caster's own `ignited_staff_01` sound,
  refunds the recorded energy (`incrementSpecialPercentage`, `CombatSpecial.updateBar`) and
  brings the attack forward: `combat.setAttackDelay(combat.getAttackDelay() - 3)`, clamped at 0
  so the attack is ready on the landing tick. Only the first killing splat rewards.

## Against the Wiki / Left out

- "Best demonbane spell the player can cast" is read as the world's spell locks, level and runes:
  a player who has Dark Demonbane's Magic level but not its runes falls back to Superior or
  Inferior. The live captures only show Dark Demonbane cast (and no-demonbane refusal on the
  standard spellbook); the rune fallback is an inference.
- A Kingdom Divided closes Dark and Superior Demonbane (`ArceuusQuestLock` leaves Ghostly Grasp
  and Inferior Demonbane open), so a player without the quest casts Inferior Demonbane. No
  capture shows the special without the quest; when the lock closes every demonbane spell the
  special's own lack-requirements line is used rather than the lock's, unrecorded either way.
- The lack-requirements line is used for every no-spell reason (wrong spellbook, Magic level
  below 44, missing runes). The public capture shows it for the wrong spellbook only; the other
  two are the same refusal path.
- Staves and tomes counting toward the rune cost is the core's existing rune-source check, not
  observed on this special (the live capture uses a rune pouch).
- The public 235 captures (2025) show the same special draining 20% of the bar (`sa_energy`
  1000 -> 800, refunded 200 on a kill) where the Wiki and the revision-243 capture give 25%; the
  25% here is the newer capture's.
- `Combat.reset()` on a refusal is how the click is dropped; the capture shows the player stays
  put, the target faced then cleared and no melee swing, not the internal call.
- No capture shows the special with Inferior or Superior Demonbane selected, or with an item
  eaten before the killing hit; those follow the Wiki and the spell definitions.

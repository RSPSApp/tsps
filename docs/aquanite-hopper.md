# Aquanite hopper

The Aquanite hopper (item 32879) is a ranged off-hand (shield slot). It is made at an anvil
(`server/plugins/skills/smithing/AquaniteHopper.Smithing.js`). Its effect is in
`server/plugins/combat/effects/AquaniteHopper.EquipmentEffects.js`, registered by
`EquipmentEffects.plugin.js`.

## Making one (Wiki: Aquanite hopper, Transcript:Aquanite tendon)

- An aquanite tendon (32876) used on an anvil, with a mithril bar and a hammer carried: 60 Smithing
  (boostable), 350 XP, 7 ticks, members only. It shows both parts with "You begin shaping the
  mithril into a hopper.", then the hopper with "You attach the tendon to the line of hooks ...".
- **Inspect** on the tendon shows "This tendon is very springy and stretchy." beside it, then the
  player says what it could be used for.
- I found no recording of either (rsprox.net by item number and words, rsprox.com by words), so these
  are ours: the hammering (`human_smithing` at once and again 4 ticks later, as the zombie axe's
  repair), the first box staying up meanwhile and walking off, an item click or fighting back stopping
  it with nothing used up (both as the godsword's; the zombie axe's repair holds the player instead), and
  the words for a missing bar, hammer or level. The dragon forge, the Chasm of Fire's anvil and
  The Tourist Trap's experimental one make none, as the Wiki's Anvil page keeps each to things of its own.

## Effect (Wiki: Aquanite hopper)

- A crossbow's shot has an **11%** chance to fire a second shot. The Wiki takes the 11% from a
  Jagex moderator's comment of 29 December 2025 ("appears to be 11% rather than 10%").
- The second shot has **33.3% reduced accuracy**: its attack roll is two thirds of the usual one
  (`AccuracyFormulasDpsCalc.withAccuracyScale(2/3)`). The 22 July 2026 update lowered this from
  66.7%.
- **66.7% reduced damage**: the second shot's roll is cut to a third (`damageMultiplier: 1/3`).
- **66.7% reduced enchanted bolt effect chance**: `combat:bolt-proc-chance` gets a third of the
  chance for the second shot. If the first shot's bolt effect went off
  (`combat:bolt-effect-procced`, from EnchantedBolts.plugin.js), the second shot's can't.

The second shot rolls its own accuracy, so it can hit when the first shot misses.

## Ours (not on the Wiki)

- The second shot is built when the first is queued (`combat:hit-queued`), within what the first
  shot leaves of the target's hitpoints (a shared `damageBudget`, so it can't overkill or pay XP
  past them). It is queued when the swing finishes (`combat:attack-finished`, same tick), behind
  the first, and lands on the first shot's tick. No second projectile is sent: no capture shows
  what live sends.
- The second shot fires a bolt the way any shot does: from the ammunition slot, or a plugin's
  ammunition such as Dizana's quiver (`PluginManager.checkRangedAmmo`), through
  `CombatFactory.decrementAmmo`. Ava's devices can save it, and it drops where
  `ranged:ammo-drop-location` puts the swing's own bolt. A third-party guide says it uses a
  second bolt, and the Wiki's 2 September 2026 change ("looked for the wrong kind of ammunition
  when its extra hit triggered") also suggests it fires one. With only the first shot's bolt
  left, there is no second shot.
- Special attacks never get a second shot, and a swing fires at most one.

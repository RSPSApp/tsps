# Attack options: the style per weapon category, and the autocast

The combat tab has four style buttons and, on a staff, the autocast buttons. Live remembers both
across a weapon switch and a logout, with two rules that decide it.

## What live does

Wiki, [Combat Options](https://oldschool.runescape.wiki/w/Combat_Options), Changes:

> 21 February 2019 - Weapons that share a category (daggers, swords, bows etc.) will now remember
> the combat style that was used.

The category is the one the tab names under "Weapon category": a scimitar and a longsword are one,
a dagger and a sword are another, a shortbow and a dark bow are another, a blowpipe is with the
darts. A category never chosen starts on its first style.

Wiki, [Autocast](https://oldschool.runescape.wiki/w/Autocast):

> The autocast setting is remembered, **unless**
> - you equip a staff that cannot autocast the chosen spell, or
> - you equip a staff within 12 seconds after attacking a player in a PVP area

The game updates behind it say more:

- [21 February 2019](https://oldschool.runescape.wiki/w/Update:6th_Birthday_and_QoL): the spell stays set through a switch to a
  sword and back. A staff that can't cast it ends the autocast for every staff: "re-equipping that Ancient staff will not put it back
  into autocast mode".
- [25 March 2026](https://oldschool.runescape.wiki/w/Update:Easter_2026_%26_PvP_QoL_Improvements): "In PvP areas, if you have not
  attacked another player in the last 20 ticks (12 seconds), swapping between weapons will retain any autocast settings that have been
  set." Before it, a PvP area never remembered the setting.

So any weapon that is not a staff leaves the setting alone, except in a PvP area just after attacking a player. Choosing one of the
staff's own melee styles is how a player stops autocasting.

## The tab in this server

- **Styles.** `FightType.ts` declares `combat:style-by-category`, a map of weapon category to style
  slot. `WeaponInterfaceManager.changeCombatStyle` writes the clicked slot;
  `WeaponInterfaceManager.assign` puts the category's own slot back whenever the sidebar is rebuilt
  (weapon change, bank deposit, login) and remembers the slot it settled on. The map is persisted by
  `PlayerSave` and applied by `Player.onLogin`. A minigame that lends its own weapons (Last Man Standing, Pete Kayer's
  Challenges) puts it aside with the player's things (`minigames/belongings/Stash.Belongings.js`).
- **Autocast.** `Combat.autoCastSpell` is the active spell, saved as `autocastSpellId`. It survives
  a bow, a blowpipe or an unequip and comes back with the staff
  (`EquipPacketListener.resetWeapon`). `Autocasting.setAutocast` drops it only when the wielded
  staff cannot cast it; `Autocasting.isActive` is "a staff is wielded and a spell is set".
- **A spell cast by hand.** `Combat.castSpellOn` keeps the clicked spell in `Combat.castSpell` until the
  attack cooldown lets it go. The player's next action drops it: an Attack click, a walk or any walk-to
  click (`MovementQueue.walkToReset`), an inventory item (`Player.clearPendingAction`) or an interface that
  stops them (`Player.stopAction`). It is for the target it was clicked on: fighting back at another, once that
  one has died, left or can't be reached, drops it as well (`Combat.attack`). A fight taken up again for the
  player (a teleported imp, a knockback) keeps it. Two recordings, both Leagues V, have a second cast waiting
  when Attack is clicked on another monster: rsprox 552, cast at tick 3743, the next clicked at 3747, Attack at
  3748, ranged experience at 3749; rsprox 553, cast at 12606, the next clicked at 12610, Attack and ranged
  experience at 12611. Two more have it on the same monster: rsprox 553, cast at 15032, the next clicked at
  15034, Attack at 15035; rsprox 2283, at normal experience rates, cast at 1599, the next clicked at 1603, Attack
  at 1604, melee experience only. None of the second casts goes off.
- **The variant.** The shield button sets the weapon's defensive style (Focus on a staff, Fend on a
  bladed staff) and the plain button its aggressive one; the style the spell was set with is kept on
  `Combat.autoCastDefensive` and saved with the spell, because that style decides the hit's skills and
  so the Defence XP (`PendingHit.getSkills`, `CombatFactory.rewardExp`). `assign` gives a staff that is
  autocasting its casting style instead of the category's melee style, so a bow in between does not turn
  defensive casting into normal casting.
- **Whose variant it is.** The button that opened the selector (`Autocasting.SELECTOR_DEFENSIVE_ATTRIBUTE`),
  not the weapon's style at the pick: an item equipped between the two rewrites that style to the
  setting's own variant, and the pick would then take the variant the player is replacing. The pick moves
  the weapon onto that casting style only when the spell lands on a staff; a pick arriving after the staff
  left keeps the spell as a default, casts nothing, sends no `com_mode`, and leaves the weapon on the style
  its tab shows.
- **The variant's lifetime.** It belongs to the setting: clearing the spell anywhere takes it along,
  including the minigame loadouts that clear it on `Combat` directly (`Combat.setAutocastSpell` does
  both), and everything that puts the spell aside carries it too (the Emir's Arena stash, a save taken
  mid-duel). A PvP preset names a spell, not a casting style, so it leaves the variant alone.
- **What a style click does.** It clears the autocast only while the wielder is autocasting, which
  is what live calls stopping autocast. A style picked with a bow in hand leaves the staff's spell
  alone.
- **com_mode.** Varp 43 carries the slot, or 4 while a spell is autocast. While the wielder
  autocasts, `assign` sends only 4, from `Autocasting.refreshIndicators`: sending the category's
  melee style first would tell the client the staff is on Pound.

## Code

- `server/src/main/typescript/elvarg/game/content/combat/FightType.ts`:
  `COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE`.
- `server/src/main/typescript/elvarg/game/content/combat/WeaponInterfaceManager.ts`:
  `changeCombatStyle`, `assign`.
- `server/src/main/typescript/elvarg/game/content/combat/magic/Autocasting.ts`: `setAutocast`,
  `isActive`, `clearForStyle`, `refreshIndicators`, `castingFightType`, `SELECTOR_DEFENSIVE_ATTRIBUTE`.
- `server/src/main/typescript/elvarg/game/content/combat/Combat.ts`: `setAutocastSpell` clears the
  variant when the spell goes, so every caller is covered; `autoCastDefensive` and its accessors.
- `server/src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerSave.ts`: the key
  belongs to `persistentAttributeKeys` and `attributeDefaults`, so a login restores it before any
  save has run in the process; `autocastDefensive` is saved beside `autocastSpellId`.
- `server/src/main/typescript/elvarg/net/packet/impl/EquipPacketListener.ts`: `resetWeapon`.
- `server/plugins/minigames/duelarena/Stash.DuelArena.js`: the arena stash puts the spell and its variant
  aside, and a save taken mid-duel writes both.
- Tests: `server/tests/attack-options-memory.test.cjs`, `server/tests/autocast-in-pvp-areas.test.cjs`,
  `server/tests/weapon-style-memory.test.cjs`,
  `server/tests/attack-click-drops-a-waiting-spell.test.cjs`.

## Ours

- **Right after attacking a player in a PvP area,** any weapon switch ends the autocast, taking the weapon off included. The Wiki names
  only equipping a staff; the update says "swapping between weapons".
- **The 20 ticks** count from the last attack, one cast by hand too: a switch 19 ticks after it ends the autocast, one 20 ticks after
  it doesn't.
- **A PvP area** is the Wilderness, or a PvP world outside its safe zones (`Wilderness.isIn`). Minigames where players fight each
  other don't count, so the autocast always stays there.
- **A remembered spell is only a setting** while another weapon is wielded. `Combat.getSelectedSpell` still returns it then, so code
  that asks what a player attacks with has to look at the attack's type or the hit's own spell (`PendingHit.getSpell`).

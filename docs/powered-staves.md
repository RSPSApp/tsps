# Powered staves

Powered staves cast a built-in spell, and nothing else, whatever is selected or autocast. Each cast
spends a charge, and an emptied staff turns into its uncharged version. A staff's special (the Eye of Ayak's) and Zorya's tome's special take that charge once the hit is rolled, so the special from the last charge is a full one.

`server/plugins/items/PoweredStaff.js` holds what they share: the built-in spell, the combat method
(attack speed, range, Longrange's 2 extra tiles, charge use, the special step-aside) and charge
storage. Each staff's plugin keeps its own charging, Check and Uncharge.

| Staff | Plugin |
| --- | --- |
| Tridents of the seas and the swamp, and their (e) versions | `server/plugins/items/Trident.plugin.js` |
| Eye of Ayak | `server/plugins/items/EyeOfAyak.plugin.js` and `server/plugins/combat/specials/EyeOfAyak.SpecialAttack.js` |
| Accursed sceptre and (a) | `server/plugins/items/AccursedSceptre.plugin.js` and `server/plugins/combat/specials/AccursedSceptre.SpecialAttack.js` |
| Sanguinesti staff | `server/plugins/items/SanguinestiStaff.plugin.js` |
| Tumeken's shadow | `server/plugins/items/TumekensShadow.plugin.js` |
| Warped sceptre | `server/plugins/items/WarpedSceptre.plugin.js` ([warped-sceptre.md](warped-sceptre.md)) |
| Bone staff | `server/plugins/items/ratboneweapons/Staff.RatBoneWeapons.js` ([scurrius.md](scurrius.md)) |
| Dawnbringer (no charges) | `server/plugins/items/Dawnbringer.plugin.js` and `server/plugins/combat/specials/Dawnbringer.SpecialAttack.js` ([theatre-of-blood.md](theatre-of-blood.md)) |

Gameplay rules come from the OSRS Wiki. Ids come from the rev 241 cache's gamevals. Visuals,
sounds, timing and messages come from rsprox captures (recording ids below).

## Timing from the captures

The captured staves (the seas trident and the Eye of Ayak) send their impact (or the splash) with
the cast. The target gets its spotanim with a delay equal to the projectile's end cycle, and an area
sound (range 10) on its tile with the same delay. A miss sends `failedspell_impact` (85, height
124) and sound 227 the same way.

The hitsplat shows on tick `ceil(end / 30)` after the cast. The fit, over casts on an NPC that did
not splash and had no other cast of the same staff on that NPC within 7 ticks:

| Staff | Projectile end (cycles) | Hitsplat tick by distance 1 / 2 / 3 / 4 / 6 | On `ceil(end / 30)` |
| --- | --- | --- | --- |
| Trident of the seas (rsprox 471-476, 4288; revisions 233, 239) | `46 + 10 × tiles` | 2 / 3 / 3 / 3 / 4 | 219 of 228 (every cast) |
| Sanguinesti staff (rsprox 553, 554, 559, 582, 1696, 1698, 1703, 1837, 1852, 2201, 2216, 3914, 3917, 3920, 4037; revisions 226-228, 236, 237) | `46 + 10 × tiles` | 2 / 3 / 3 / 3 / 4 | 383 of 388 |
| Eye of Ayak (rsprox 856, 3080 and 36 captures from 3346 to 3660; revisions 231, 235) | `51 + 5 × (tiles − 1)` | 2 / 2 / 3 / 3 / 3 | 510 of 525 |
| Lithic sceptre (rsprox 14 captures from 1133 to 1186, 4088, 4099; revision 237) | `51 + 5 × (tiles − 1)` | 2 / 2 / 3 / 3 / 3 | 91 of 104 |
| Bone staff (local captures `20261220T070125`, `20261220T072816`) | `46 + 10 × tiles` | 2 / 3 / 3 / 3 / 4 | |

At one tile the Eye of Ayak's projectile ends at 51, the cycle it starts on. The server never sends
a one-cycle flight, so it ends at 53.

The table is the tick the hitsplat shows on. The engine shows a hit on an NPC a tick after the delay
it is given (`CombatFactory.hitProcessingDelay`; against a player PID decides). So these staves give
their hit `hitDelayFor(core, target, ticksFor(end))` (`PoweredStaff.js`): the table less one against
an NPC, the table itself against a player. Giving the table value made every hit on an NPC show a
tick late. For the `46 + 10 × tiles` staves the delay against an NPC is the Wiki's magic hit delay,
`1 + floor((1 + d) / 3)`, which the older staves (the Bone staff among them) use; the Eye of Ayak's
and the Lithic sceptre's quicker projectiles land sooner from two tiles on. Tumeken's shadow's delay,
`floor(travel / 30)`, already shows its hit on `ceil(end / 30)` against an NPC.

## On other players

Asked by each staff's own method and special, before a charge, energy or stacks are spent, so a cast, an autocast, a
special and hitting back all meet it. The answer is the same on every kind of world.

| Staff | On a player |
| --- | --- |
| Thammaron's and the accursed sceptre, Condemn included | Anywhere players can fight |
| Tridents, Sanguinesti staff, Tumeken's shadow, warped sceptre, lithic sceptre, Nature's reprisal, Zorya's tome | Castle Wars, the TzHaar Fight Pit, Soul Wars, Clan Wars' free-for-all, a Clan Wars battle whose terms allow them, a house's combat room |
| Eye of Ayak, Bone staff, Dawnbringer | Nowhere |

Anywhere else: "You can't use the Sanguinesti staff against other players.", with the staff's name.

Tumeken's shadow multiplies nothing on a player, in any of these places ([tumekens-shadow.md](tumekens-shadow.md#against-players)).

From the Wiki:
- [Powered staff, revision 15414781](https://oldschool.runescape.wiki/w/Powered_staff?oldid=15414781): the built-in spells
  can't be cast on players in the Wilderness, except with the two sceptres, and "the only way" to use the others on a player is
  Castle Wars, the TzHaar Fight Pit, Soul Wars, and Clan Wars if the leaders enable it.
- [Eye of Ayak, revision 15414522](https://oldschool.runescape.wiki/w/Eye_of_Ayak?oldid=15414522): not in those four either,
  "despite all other powered staves being usable against players in those areas".
- The staves' own pages agree where they say anything: [trident of the seas, 15438277](https://oldschool.runescape.wiki/w/Trident_of_the_Seas?oldid=15438277)
  (Castle Wars and the Fight Pit), [Sanguinesti staff, 15435562](https://oldschool.runescape.wiki/w/Sanguinesti_staff?oldid=15435562)
  (only safe minigames), [Tumeken's shadow, 15411592](https://oldschool.runescape.wiki/w/Tumeken%27s_shadow?oldid=15411592)
  (not outside minigames), [Zorya's tome, 15432223](https://oldschool.runescape.wiki/w/Zorya%27s_tome?oldid=15432223)
  (only some PvP minigames), [warped sceptre, 15400310](https://oldschool.runescape.wiki/w/Warped_sceptre?oldid=15400310)
  (not in the Wilderness), [Thammaron's sceptre, 15365646](https://oldschool.runescape.wiki/w/Thammaron%27s_sceptre?oldid=15365646)
  (players outside minigames too).
- [Bone staff](https://oldschool.runescape.wiki/w/Bone_staff?oldid=15192241): only rats, which it says itself.
  [Dawnbringer](https://oldschool.runescape.wiki/w/Dawnbringer?oldid=15235020): destroyed outside Verzik's room.
- [Combat ring, revision 14913428](https://oldschool.runescape.wiki/w/Combat_ring?oldid=14913428): all weapons and spells are allowed.

TSPS's own, with no source for what live does:
- The general rule for the trident of the swamp, the lithic sceptre and Nature's reprisal (all three styles), whose pages say nothing about players.
- Deadman: neither [Deadman Mode, revision 15437964](https://oldschool.runescape.wiki/w/Deadman_Mode?oldid=15437964), nor
  [Deadman: Annihilation, revision 15275551](https://oldschool.runescape.wiki/w/Deadman:_Annihilation?oldid=15275551), mentions
  powered staves, so the same rule holds.
- The PvP Arena, Last Man Standing and Bounty Hunter, which no page names: refused, as "the only way" reads.
- The free-for-all has no leaders to enable anything; it counts as Clan Wars. A battle with Powered Staves unticked refuses the two sceptres too.
- The other rings and the ranging pedestals of the combat room, which keep their own weapon rules.
- The refusal's wording. No recording has it.

A minigame names itself when it answers `combat:safe-pvp` (`safe`, `place`); `PVP_PLACES` in `PoweredStaff.js` lists the ones that count.
## Tridents

| | Seas | Swamp |
| --- | --- | --- |
| Magic to wield | 75 | 78 |
| Max hit (Wiki) | `floor(Magic / 3) − 5`, at least 1 | `floor(Magic / 3) − 2`, at least 4 |
| Attack | 4 ticks, 7 tiles (9 on Longrange) | the same |
| Charges | 2,500; (e) 20,000 | 2,500; (e) 20,000 |
| A charge | death rune, chaos rune, 5 fire runes, 10 coins | death rune, chaos rune, 5 fire runes, Zulrah's scale |
| Uncharge returns | the runes (not the coins) | the runes and scales |
| Venom | – | 1 in 4 damaging hits (always with a serpentine helm, against NPCs) |

The seas trident's cast (rsprox, revisions 233-239):
- Animation `human_castwave_staff_walkmerge` (11430).
- `slayer_tots_casting` (1251, height 92) and synth sound 178.
- `slayer_tots_projectile` (1252): start 51, angle 16, progress 64, heights 92 → 60.
- `slayer_tots_impact` (1253, height 92) and area sound 1460.

Its messages:
- Check: "Your Trident of the seas has N charges."
- After a cast leaves a multiple of 100 (2,400 and 2,200 seen): "Your Trident of the seas has N charges left."

- Check on an empty one uses the item's name: "Your Uncharged toxic trident has no charges."
  (rsprox.com `c3e724855b63454b9477ec92b5ecc275` t6011).

The swamp trident casts the same way with `toxic_tots_casting` / `_projectile` / `_impact`
(665 / 1040 / 1042), and its messages say "Trident of the Swamp" (the same recording, t7165 and t8694-t8702).

The (o) ornament versions aren't handled yet.

## Eye of Ayak

From the Wiki:
- Max hit `floor(Magic / 3) − 6`, 83 Magic.
- 3 ticks, 6 tiles (8 on Longrange).
- 50,000 charges, one a cast. Each charge is a demon tear, or two death runes and a chaos rune.
- It holds one kind at a time. Uncharging returns all of it.
- Its spell can't be used on players anywhere ([On other players](#on-other-players)).

The whole weapon "Cannot be used in PvP"
([news post of its release, revision 14978338](https://oldschool.runescape.wiki/w/Update:Varlamore:_The_Final_Dawn_Out_Now?oldid=14978338)),
so Soul Rend is refused on players too.

TSPS's own, with no source for what live does: a spellbook spell cast by hand at a player with it still works.

The cast (rsprox 3080, revision 231):
- Animation `human_eye_of_ayak_normal` (12397).
- `vfx_ayak_player_normal_spotanim` (3366) and synth sound 178.
- `vfx_ayak_normal_projectile` (3367): start 51, angle 16, progress 64, heights 172 → 124.
- `vfx_ayak_normal_impact` (3368, height 124) and area sound 1460.
- When the hit lands: synth sound 3533.
- Charges show in varbit `charges_eye_of_ayak_quantity` (16623).

Charging (rsprox 3080):
- Demon tears on it ask "How many charges do you wish to add? (0 - N)".
- Then: "The Eye of Ayak has been charged with demon tears. It currently has N charges." With runes: "...charged with runes...".
- Refusals:
  - "The Eye of Ayak is charged with runes, and thus can only be charged with more runes. You must fully uncharge it to use demon tears." (and the demon-tear version)
  - "You need at least one chaos rune and two death runes or one demon tear in order to charge the Eye of Ayak."
  - "The Eye of Ayak cannot hold any more charges."
- Uncharge asks "Fully uncharge the Eye of Ayak?" (Yes. / No.), then says "You uncharge the Eye of Ayak."

Not captured: the Check text and the rune prompt's wording (it reuses the tear prompt).

**Soul Rend** (Wiki):
- 50% energy, 2× accuracy and 1.3× the built-in spell's max hit.
- An attack every 5 ticks.
- A damaging hit lowers the target's Magic Defence by the damage dealt, never below 0. The drain lasts while the NPC lives.

As captured:
- Animation `human_eye_of_ayak_special` (12394).
- `vfx_ayak_player_special_spotanim` (3364).
- `vfx_ayak_impact_special_spotanim` (3365) on the target at once.
- No projectile.
- Synth sounds 10313, 10322, 10319 and 10311 (delays 21, 81, 108, 122).
- The hitsplat shows 5 ticks after the cast (2 of 2 casts in rsprox 3080) with sound 3533. Against an NPC the hit is given a delay of 4 (`hitDelayFor`, above).

It spends one of the staff's charges once its hit is rolled, so the special from the last charge is a full one.

## Accursed sceptre

From the Wiki (and Thammaron's sceptre for the ether rules):
- Max hit `floor(Magic / 3) − 6`, 70 Magic.
- 4 ticks, 7 tiles (9 on Longrange).
- Revenant ether: the first 1,000 are a deposit that activates it, then up to 16,000 are charges, one a cast.
- Emptied, it keeps the deposit and stays activated.
- Uncharging returns every ether, deposit included. A sceptre whose activation ether was not paid through the weapon (a spawn or load-out) refunds only its charges, so Uncharge then Dismantle cannot mint ether. Neither sceptre is sold in a shop.
- Dying to a player in the Wilderness, on a PvP world or in Bounty Hunter's arena ([PvP deaths](items-kept-on-death.md#which-deaths-are-pvp-deaths)) drops the deposit and charges to the killer, protected or not; the sceptre comes back uncharged.
- **Swap** turns it into the (a) version, which autocasts standard spells (Flames of Zamorak too) and Ancient Magicks, with or without ether, and has no built-in spell.
- Either version, charged, gives +50% magic accuracy and damage against NPCs in the Wilderness, and each attack there spends a charge.

Messages (rsprox 1703, 3126, 3994, 4096, 4101):
- Ether on it asks "How many ether would you like to add? (0 - N)" and sets the busy varbit.
- "You use 1,000 ether to activate the weapon."
- "You add a further N revenant ether to your weapon, giving it a total of N charges." (on activation), or "You add N revenant ether…" later.
- Check: "Your sceptre has N charges left powering it."
- Empty: "There is not enough revenant ether left powering your sceptre."

No capture shows its built-in spell. It uses the powered staff cast (11430) and Thammaron's
projectile (`spells_thammaron01_travel01`, 2340), with no impact graphic.

## Thammaron's sceptre

`AccursedSceptre.plugin.js` also runs the sceptre the accursed sceptre is made from (Wiki: Thammaron's sceptre):
- Max hit `floor(Magic / 3) − 8`, 60 Magic; the built-in spell, speed, range, ether rules, Swap to the (a) version and the Wilderness passive are the accursed sceptre's.
- No special attack.
- **Dismantle** on an uncharged one (either version) gives 7,500 revenant ether. Uncharge and Dismantle ask on the destroy prompt first (see revenant-weapons.md).
- The messages and the built-in spell's look are the accursed sceptre's; no capture shows Thammaron's sceptre itself.

**Condemn** (Wiki):
- 50% energy and a charge.
- 1.5× accuracy and max hit.
- A successful hit drains Defence and Magic by 15%. Drains don't stack: a target only goes down to 85% of its base level.

It plays `human_special_accursed` (9961) with the built-in spell's projectile. Not captured.

## Sanguinesti staff

Two blood runes a charge, up to 20,000 (Wiki, since the 22 July 2026 update; before it a charge
took three). Uncharging returns every rune.

Charging (rsprox, the user's recordings local 1001250 tick 724 and local 1001295 tick 4817):
- Blood runes on the staff ask "How many charges do you want to apply? (Up to N)", N being what
  the runes in the inventory pay for, capped at the room left. Nothing is spent before the amount
  is entered.
- An amount above N applies N (local 1001295: 435,567 typed applied 17,728).
- The result is an objectbox with the charged staff: "You apply N charges to your Sanguinesti
  staff." Its text also goes to the chat.
- The Charge option (both versions) isn't recorded. Ours asks the same, as Tonalztics of Ralos'
  recorded Charge asks as its material does.

Wield on the uncharged staff is refused, nothing equipped, with the game message "Your Sanguinesti
staff (uncharged) has no charges! You can use blood runes to power the staff." (local 1001250
tick 721, op3, rev 231). The Wiki doesn't mention it. Ours: the Holy sanguinesti staff (uncharged)
refuses the same way with its own name; that isn't recorded.

Check: "Your Sanguinesti staff has N charges remaining." (rsprox 4151 tick 101, 4288 tick 26539).

## Dawnbringer

The Theatre of Blood's staff for Verzik's first phase. It has no charges (`chargeless` in `PoweredStaff.js`): it
always casts and spends nothing. The Wiki lists it among the powered staves (Powered staff), so what reads a powered
staff's spell counts it too: the crystal blessing's bonus (Demonic Pacts, `CrystalArmour.plugin.js`) applies to its casts.

| | |
| --- | --- |
| Max hit (Wiki) | `floor((floor(Magic / 3) − 2) / 2)`, at least 2 |
| Attack | 4 ticks, 7 tiles (9 on Longrange) |
| Special (Wiki) | Pulsate: 35% energy, 75–150 on Verzik's shield, always a hit |

The cast (rsprox.net, Leagues V 553, 554, 1764, 1779, 1833, 1837 and four more; Grid Master 3285, 3299, 788; Leagues VI
1162, 1163; about 880 casts):
- Animation `human_castwave_staff` (1167), synth sound 178.
- `dawnbringer_casting` (1543, height 92) on the caster.
- `dawnbringer_projectile` (1544): start 51, end `46 + 10 × tiles` (86 at 4 tiles up to 146 at 10), angle 16, progress
  64, heights 92 → 60.
- `dawnbringer_impact` (1545, height 60) and area sound 1460 (range 10) with the cast, delayed to the projectile's end.
- The hit lands `ceil(end / 30)` ticks after the cast: 3 at end 86, 4 at 96–116, 5 at 126–146.
- No splash in about 880 casts on Verzik (other players' tridents splashed up to 19 times in about 416): her room
  makes every cast of the staff's own spell on her in phase 1 hit (`Verzik.TheatreOfBlood.js`; a spellbook spell cast
  while it is wielded rolls as usual). A miss elsewhere splashes as the tridents'.
- Her phase 1 cap passes the staff's own spell by the hit, not by the weapon worn when it lands: switching weapons
  while it flies doesn't cap it (553 tick 18570, a Twisted bow on at 18572 and 11 at 18574; 554 tick 1408, 10 at 1412).
  A spellbook spell cast with it is capped as any other.

Pulsate is the same cast in the special's colours: `dawnbringer_casting_spec` (1546), `dawnbringer_projectile_spec`
(1547) on the same flight, `dawnbringer_impact_spec` (1548), the same sounds and hit tick. Its line is sent by Verzik's
room on the cast's tick. It rolls 75–150 (Wiki) from its own maximum (`maximumHitSource: "magic"`): a magic special
otherwise takes the selected spell's, and Pulsate, with none, used to hit 1.

The worlds' own effects change the speed and the cost: Leagues V casts every 4 ticks (307 gaps) and spends 35% (65
specials), as the Wiki says; Grid Master casts every 2 and spends 20%, Leagues VI every tick. Their damage is boosted
too (Leagues V's plain hits reach 33), so the Wiki's max hit is used.

## Magic specials' damage

`DamageFormulas.sourceHitBounds` applies a magic special's `damageMultiplier` (or its stages) to
the spell's max hit, as melee and ranged specials already were. Soul Rend's 1.3 and Condemn's 1.5
use it. The other magic specials declare 1, or use a `maximumHitSource` of their own.

# Runecrafting altars

Crafting runes at the runic altars (`server/plugins/skills/Runecrafting.plugin.js`). Guardians of
the Rift crafts its own guardian essence through the `runecrafting:altar-rune` event and is
described in [guardians-of-the-rift.md](guardians-of-the-rift.md).

## What an altar binds

- One click converts all the essence in the inventory
  ([Wiki: Runecraft](https://oldschool.runescape.wiki/w/Runecraft)). At the altars that take rune
  essence (air, mind, water, earth, fire, body) rune and pure essence are crafted together, at the
  same XP and runes per essence.
- The other altars take pure essence only. Without it the true Blood Altar refuses in a message
  box: "You do not have any pure essences to bind." (rsprox capture 1636). Only that altar's
  refusal is captured; the server uses the same box at every pure essence altar.
- The Wrath Altar (loc 34772, `wrath_altar`) crafts wrath runes from pure essence at 95
  Runecraft, 8 XP an essence, with no multiple runes
  ([Wiki: Wrath Altar](https://oldschool.runescape.wiki/w/Wrath_Altar),
  [Wiki: Wrath rune](https://oldschool.runescape.wiki/w/Wrath_rune)).
- The true Blood Altar (loc 43479) takes pure essence at 77 Runecraft, 10.5 XP an essence
  ([Wiki: Blood Altar](https://oldschool.runescape.wiki/w/Blood_Altar)).
- Kourend's Blood Altar (loc 27978, Bind) takes dark essence fragments, never pure essence: 77
  Runecraft, 23.8 XP and one blood rune a fragment
  ([Wiki: Blood Altar (Kourend)](https://oldschool.runescape.wiki/w/Blood_Altar_(Kourend)),
  [Wiki: Blood rune](https://oldschool.runescape.wiki/w/Blood_rune)). With nothing to bind it
  says "You have nothing suitable to bind." in a message box (rsprox capture 1673).

## The Ourania Altar

The Ourania Altar (loc 29631, `rc_zmi_dungeon_cracked_center_altar`) in the Ourania Cave
([Wiki: Ourania Altar](https://oldschool.runescape.wiki/w/Ourania_Altar)):

- It needs no Runecraft level and binds every pure and daeyalt essence, never rune essence.
  Each essence becomes one rune, rolled out of 10,000 on the Wiki's table for the player's level
  bracket (`plugins/skills/data/ourania-altar.json`); there are no level multiples.
- The XP is 1.7 times the crafted rune's base XP, and 1.5 times that for daeyalt essence. The
  base XP is the normal altars' (soul 11, blood 10.5); with it the table gives the Wiki's XP per
  essence for every bracket.
- With the medium Ardougne Diary done, each rune has a chance of an extra one (25% for air
  through astral, down to 10% for soul) and no extra XP.
- Messages (rsprox captures 819, 822): "You bind the temple's power into runes." as spam, then,
  with the diary, "Your medium level knowledge of the local area allows you to bind additional
  runes." Without essence: "You do not have any pure or daeyalt essences to bind." in a message
  box. The craft's animation, graphic and sound are the other altars'. Both recordings are Grid
  Master event worlds, so their rune amounts and un-noting are not used.
- The rift guardian rolls once per essence at the altar's own base, 1,487,213, whatever the rune
  ([Wiki: Rift guardian](https://oldschool.runescape.wiki/w/Rift_guardian)); the rune made sets a
  new one's colour. One already following turns a random colour other than wrath, once a craft and not necessarily
  that of a rune made (Wiki). Ours: that colour is unlocked, and a locked guardian learns nothing here.

## The craft

On the click (or on arrival): sequence `human_runecraft` (791), spotanim `runecrafting` (186) at
height 92, sound 2710 (rsprox capture 1693, crafting at the water and mind altars in Guardians
of the Rift).

## Blood essence

`BloodEssence.Runecrafting.js` (Wiki: [Blood essence](https://oldschool.runescape.wiki/w/Blood_essence)):
Activate makes one of a stack the active essence (1,000 charges; one at a time), Check reads the
charges, and while it is carried each essence bound into blood runes at an altar (the true Blood
Altar and the dark Blood Altar's fragments) has a 50% chance of one more blood rune, a
charge each, added to the Raiments' bonus. At 0 charges it is spent
(`runecrafting:blood-essence-depleted`, Trailblazer Reloaded's "Fully deplete a Blood Essence"). The
Ourania Altar grants no blood-essence bonus and consumes no charges (Wiki). Activation sends
"You activate the blood essence." and sound 146; Check prints an ungrouped count (local rsprox
recording 1000507, rev 227, Leagues, ticks 4537 and 4544, as reported in PR #7476's review).
The one-active limit uses inventory, equipment and real bank tabs (`Bank.owns`), excluding
placeholders and search copies. Counting a banked active essence follows the Wiki's one-active
wording; there is no recording of that attempt. The depletion message is ours; guardian essence
at the Guardians of the Rift and the Ultimate Ironman death rule are not covered.

## Runic extracts

`Extracts.Runecrafting.js`: one warped, twisted, mangled or scarred extract a bound essence adds 250 or 60 runes, for no
experience. See [scar-essence-mine.md](scar-essence-mine.md).

## Combination and aether runes

`Combination.Runecrafting.js` (Wiki: [Combination rune](https://oldschool.runescape.wiki/w/Combination_rune), [Aether
rune](https://oldschool.runescape.wiki/w/Aether_rune)): a rune, its talisman or, for aether, the catalyst used on another
element's altar. Each essence binds on a 50% chance, all of them with a Binding necklace worn (16 uses).

- The recipes, by altar, are the table at the top of the file. Aether runes are soul runes on the Cosmic Altar at 90
  Runecraft, 20 XP. There is no soul talisman, so Magic Imbue must be active.
- Every aether rune made takes an aether catalyst: the ones that bind, the Raiments', the lantern's and a scarred
  extract's 60 (61 catalysts for one essence and one extract). A rune that fails to bind keeps its catalyst.
- The Raiments and the lantern add runes to those that bind (Wiki: [Money making guide/Crafting steam
  runes](https://oldschool.runescape.wiki/w/Money_making_guide/Crafting_steam_runes) counts 60% and 10%).
- Messages: "You bind the temple's power into Lava rune." when all bind (772 of 773 on rsprox.com) and "You partially
  succeed to bind the temple's power into Lava rune." when some do (rsprox.com 6716ae588f4c4d748f0df3d763c3df09, tick
  1673). The rune is named as the item is. A last necklace use's line comes first (tick 1665).
- The Soul Altar at Kourend answers a cosmic rune and an aether catalyst with the Wiki's two lines.
- Ours: "You fail to bind the temple's power into ... rune."; the refusals; that the catalyst starts the craft too; and
  what a short stack of catalysts goes to: no more essence is bound than there are catalysts, then the bonus runes,
  then whole extracts.

## Sunfire runes

`Sunfire.Runecrafting.js` (Wiki: [Sunfire rune](https://oldschool.runescape.wiki/w/Sunfire_rune)): a fire rune, a sunfire
splinter and a pure or daeyalt essence at any of the five Shrines of Ralos (loc 52405), at 33 Runecraft, 9 XP an
essence. One rune an essence, two from 49, three from 98.

- "Any bonuses that increase sunfire rune output do not increase the input cost": more runes from the level, the
  Raiments or the lantern take no more ingredients.
- A twisted extract is spent for each of the level's runes, so with enough of them an essence gives 61, 122 or 183 runes.
  The Wiki's recipe box says level 60 for the extract; no source has a refusal below it, so none is made.
- Ours, as we found no recording of the craft on rsprox.net or rsprox.com: any of the ingredients used on the shrine
  starts it; the altars' own animation, graphic and sound; no chat line, as at the other altars; the refusals. No rift
  guardian is rolled: the Wiki's table has no row for the shrines.

Casting with them is `items/CombinationRunes.plugin.js` (the cost) and `items/SunfireRunes.plugin.js` (the effect):

- They pay for fire runes, after combination runes and before plain fire runes (that order is ours). An offensive fire
  spell spends them even when a staff or tome gives endless fire runes (Wiki); if fewer are carried than the spell takes,
  it spends those. Ours: those in the rune pouch count too (the Wiki names the inventory), and a cast paid by a blighted
  surge sack spends none.
- A cast that spent one hits at least a tenth of its maximum, taken before the tome of fire's boost and rounded down
  (Wiki: [Maximum magic hit](https://oldschool.runescape.wiki/w/Maximum_magic_hit)). "Whenever you consume one": a cast
  whose runes a weapon saved has no minimum (our reading).
- 100 of them used on a burnt page make a searing page. One page a use and the refusal are ours.

## Raiments of the Eye

Worn Hat of the Eye, Robe top of the Eye, Robe bottoms of the Eye and Boots of the Eye (in any
dye, by equipment slot and cache name) add runes to an altar craft (`Raiments.Runecrafting.js`;
Wiki: [Raiments of the Eye](https://oldschool.runescape.wiki/w/Raiments_of_the_Eye), [Ourania
Altar](https://oldschool.runescape.wiki/w/Ourania_Altar)).

- With R runes made before the bonus and M of 1, 2, 3 or 6 for one to four pieces (10% a piece and
  20% more for the full set, 60% in all), the bonus is `floor(R / 10) * M`; when 10 does not divide
  R it is one more `M` with the remainder's chance. The Wiki says only "a chance based on the
  remainder", so the chance is `(R mod 10) / 10`, which makes the average `R * M / 10`. The Wiki's
  example: 28 runes with one piece give 2 or 3 bonus runes, with the full set 12 or 18.
- Guardian essence crafted during Guardians of the Rift gets the same bonus.
- The bonus runes give no XP (Wiki). They count toward the diary tasks that craft a number of
  runes at once (the Wiki's diary tables): the event carries them as `bonusRunes`, and `runeAmount`
  is the total.
- The Ourania Altar applies the same bonus to each colour it makes (Wiki: the full set boosts the
  runes "in the same way" as at regular altars). The Wiki gives no separate rule for partial sets
  there.
- No recording shows an altar crafted in the outfit on a main-game world (the Hat of the Eye
  recordings, rev 227, are Leagues), so this rests on the Wiki.

## Ruins, portals and tiaras

- A worn tiara (or the Runecraft cape) shows Enter on the ruins; it takes the player in at once with
  sound 200 and "You feel a powerful force take hold of you..." as spam (rsprox captures 1549,
  1632, 1636).
- A talisman used on the ruins is held up first (rsprox captures 1636, 1757, 1840, 1850): a tick
  after the click `human_pickupfloor`, sound 200, varbit `busy` on and "You hold the <talisman>
  towards the mysterious ruins.<br>You feel a powerful force take hold of you..." as spam (the
  blood talisman is "Blood Talisman" there); two ticks later the teleport and `busy` off.
- Landing tiles are the captured ones: water (2725, 4832), earth (2657, 4830) and fire
  (2576, 4848) (rsprox captures 90, 91, 1549, 1757, 1858; `runecrafting-ruins.json` `destination`).
- An altar's exit portal: the teleport outside its ruins, sound 200 and "You step through the
  portal..." as spam, on the click. The Blood Altar's (loc 43478) leads to (3559, 9780) (rsprox
  capture 1636). The Wrath Altar's (loc 34759) isn't captured; it leads to (2445, 2823), the walkable
  tile south of its ruins.
- Tiaras: the talisman or a tiara used on its altar with both in the inventory makes the tiara,
  with "You bind the power of the talisman into your Tiara." as spam and no animation (rsprox
  capture 1636). XP is the Wiki's (Tiara: 25 for air up to 52.5 for blood and wrath); the one
  captured drop (+32 for a blood tiara) is not used.
- The essence-mine wizards (rsprox captures 1628, 2280): the wizard says "Senventior Disthine
  Molenko!" overhead and casts Curse (108 on them, projectile 109 from 61 to 100 cycles, 110 on the
  player, area sounds 127 and 126), and the player lands in the mine four ticks later. Live's
  mine is an instance with several landing tiles; here it is the fixed mine and its middle.

### Hat of the Eye

`HatOfTheEye.Runecrafting.js` (Wiki: [Hat of the Eye](https://oldschool.runescape.wiki/w/Hat_of_the_Eye),
[Transcript:Hat of the Eye](https://oldschool.runescape.wiki/w/Transcript:Hat_of_the_Eye)):

- Using a runecrafting tiara on any Hat of the Eye, or a hat on a tiara, attunes the player's hats
  to that tiara without consuming either. An item box shows the hat and the tiara with "You attune
  your hat to the power of the tiara.". The attunement is saved as `hat-of-the-eye:tiara`
  (0 for none), shared by all four hat colours, and replaced by a later tiara. The Wiki transcript
  supplies this line and the two-item box; its timing has not been verified against a recording.
- **Check** shows the hat and tiara in an item box naming the attunement. The exact Wiki wording is
  kept, including its transcript spellings: "The hat of the eye is currently attuned to an Air Taiara.",
  "an Earth Tiara.", "a Catlytic Tiara." and "an Elemental Tiara.". Unattuned, or with an unknown
  saved id, only the hat is shown with "The hat of the eye is not attuned to any runecraft tiaras.".
- A worn attuned hat works as the tiara for the mysterious ruins: it shows Enter, enters the
  matching altar, and `runecrafting:hat-attuned` syncs the ruins' varbits while worn. A hat attuned
  to the Elemental Tiara opens every elemental ruins; the Catalytic Tiara opens the catalytic ones.
- The [Tunnel of Chaos](https://oldschool.runescape.wiki/w/Tunnel_of_Chaos) portal accepts a hat
  attuned to a Chaos or Catalytic Tiara, carried or worn. The Wiki's hat-as-tiara rule supplies the
  substitution; carrying follows this portal's existing tiara pass rule. A banked hat, an unattuned
  hat and other attunements do not grant access. A hat-portal interaction has not been verified
  against a recording.

## Swampbark and bloodbark

`server/plugins/skills/runecrafting/BarkArmour.Runecrafting.js` (Wiki: Swampbark armour,
Bloodbark armour; rsprox captures 1632 and 1636, rev 226).

- **Read** on a Runescroll of swampbark or bloodbark asks on the destroy prompt ("Are you sure you
  wish to learn from the scroll?" / "It will destroy the scroll in the process."). Yes sets
  `shades_swamp_unlock` (11777) or `shades_blood_unlock` (11778), sends "As you close the scroll it
  starts to disintegrate in your hands.", removes the scroll, plays synth 2655 and shows the
  scroll in an item box (objectbox 193) with what it taught (capture 1632, ticks 168-175 and
  1653-1658). The flag is saved as `runecrafting:swampbark-learnt` / `runecrafting:bloodbark-learnt`
  and the varbit sent again at login. Read once it is learnt shows only the scroll's item box,
  "You've already gained the knowledge to infuse Splitbark armour with Blood runes." (or Nature
  runes), with no prompt, and keeps the scroll (Wiki: Transcript:Runescroll of bloodbark /
  swampbark, "Read after the first time"; no recording of a re-read).
- A **splitbark piece used on the altar** (the Nature Altar for swampbark; the true Blood Altar or
  Kourend's for bloodbark) costs 100 runes for gauntlets and boots, 250 for the helm and 500 for
  the body and legs, at Runecraft 42/42/46/48/48 (swampbark) or 77/77/79/81/81 (bloodbark), and
  pays 0.05 XP a rune (Wiki; the capture's drops of 5, 13 and 25 XP agree). On the use: spotanim
  186 at height 92, human_runecraft (791) and synth 2710; a tick later the infused piece in the
  splitbark's slot, the runes, the XP and the spam line "You bind the temple's power into your
  Splitbark body." (capture 1632, ticks 516-518 and 1551-1573). One piece starts every 5 ticks
  (Wiki: 5 ticks a piece); a use inside that window does nothing and sends nothing (capture 1632:
  the uses at ticks 1554 and 1561, 3 ticks after an infusion, were ignored; 1558, 1566 and 1572
  infused).
- Not learnt: a message box, "You have not gained the knowledge to infuse Splitbark with the power
  of the Blood altar." (capture 1636, tick 6625). The Nature altar's is the same line with
  "Nature altar" (Ours: not captured).
- Ours: the level and rune refusals ("You need a Runecraft level of # to infuse your ...", "You
  need # nature runes to infuse your ...") are not captured; runes come from the inventory only.

## Abyssal lantern

`plugins/skills/runecrafting/Lantern.Runecrafting.js` (Wiki: Abyssal lantern and its Transcript page).

- **Lighting:** six logs of one kind used on the unlit lantern, with a tinderbox carried. Sequence 9364
  (`gotr_light_lantern`) and synth 3226 on the click's tick; a tick later the message, the lit lantern in its slot
  and the logs gone (rsprox captures 1840 tick 7415 and 2001665 tick 13601). The refusals for the tinderbox and
  the six logs are recorded (1840 ticks 7391 and 7404). Firemaking levels are the Wiki's; a boost doesn't count.
- **Bonus runes:** willow and redwood 5%, magic 10%, blisterwood 20% of blood runes. For R runes made before any
  bonus, `floor(R * percent / 100)`, and the remainder's chance of one more. The spam line "Your lantern gets you a
  bonus rune." is for that one more alone. All 70 Rift crafts measured with the redwood lantern and the full Raiments of
  the Eye fit (rsprox local 1002415, 1002458, 1002459, 1002467; rev 241-242, Runecraft 98): the line came 27 times,
  27.8 expected. They give no experience, count toward the diary tasks (Wiki: Falador and Varrock Diary), and aren't
  taken on runic extracts or blood essence.
- **In the Rift:** the other logs raise the chance of a portal talisman or double energy
  ([guardians-of-the-rift.md](guardians-of-the-rift.md)).
- It works worn or carried, and outside the Rift too (Wiki). The Wiki disagrees with itself on carrying: the Abyssal
  lantern page says it "does not have to be equipped", the Runecraft page says "when equipped" for the magic and
  blisterwood ones. The item's own page is followed; none of the four recordings above shows a craft
  with it only carried. The redwood lantern's pouch protection still needs it worn.
- Ours: the level refusal's wording, the same rounding for the other logs, a lit lantern in the bank counting as the
  one allowed, and one line for a whole Ourania craft.

## Not done yet

- The abyssal lantern's bonus on chaos cores: no source checked.
- The Raiments of the Eye's extra runes for an altar's own rune in the Guardians of the Rift. Combination runes have them.
- The Wrath Altar's Dragon Slayer II requirement and the true Blood Altar's Sins of the Father
  requirement: no capture of the refusal.
- The level and rune essence refusals ("You need a Runecrafting level of at least # to craft
  this.", "You don't have any essence in your inventory.") have no capture.

# Crystal singing (the singing bowls)

Code: `plugins/items/CrystalSinging.plugin.js`, with `crystalsinging/Weapons.CrystalSinging.js` (corrupting and reverting) and
`crystalsinging/Singers.CrystalSinging.js` (Conwenna and Reese). Tests: `tests/crystal-singing.test.cjs`,
`tests/crystal-singing-weapons.test.cjs`.
Crystal armour is sung here too (its charges: `docs/crystal-armour.md`); the celestial signet keeps `CelestialRing.ShootingStars.js`.

The bowls are Prifddinas' two, Brimstail's in his cave and the one in the Tree Gnome Village dungeon's storeroom, which
the Wiki (Singing bowl) lists together. Brimstail's has the same menu and song (rsprox 230/310 ticks 1473-1779: the
no-materials statement, then "How many would you like to make?" with the crystal saw), with its own animation
(`eyeglo_singing_bowl_human`), its camera shot (`EyesOfGlouphrie.Quest.js`) and the song's box six ticks later instead of five.
A player who is dying by then, or no longer at the bowl, gets the camera back and no box (ours). The way to it is the crystal bridge
(`EyesOfGlouphrie.Quest.js`), there once Oaknock's machine runs; crossing it takes a tick longer than recorded. In the storeroom a crystal chime seed is
always sung first (`PathOfGlouphrie.Quest.js`).

## Flow (rsprox captures)

- Sing-crystal on the bowl (loc `prif_singing_bowl`, 36552) opens the make menu (interface 270) of the
  recipes the inventory has the materials for. Nothing to make is the statement
  "You do not have all of the required materials and requirements to make anything." (310, 819).
- Singing takes the materials and gives the products on the same tick, plays sound 8, and awards the same XP
  in Smithing and Crafting. Five ticks later an item box of the product says "With the help of the crystal bowl,
  you sing a beautiful song and shape the crystals." (312, 1134, 1159, 1162).
- The menu is titled "What would you like to make?" with several products and "How many would you like to make?"
  with one (312, 1159).
- Crystal armour is in the same menu. Choosing a piece first shows its warning beside an armour seed ("This will
  consume your armour seed as well as your crystal shards. Reverting the helmet will not give you any crystal shards
  back.", and the body's and legs' with three and two seeds), then "Are you sure you wish to proceed?" (Yes. / Yes,
  and don't ask again. / No.). The second answer is saved and skips both from then on (ours: no capture of it) (1159).
- A menu amount sings that many at once: capture 1134 sings 25 crystal bows from 25 seeds for 1,000 shards.

## Recipes

| Product | Materials | Shards | Smithing and Crafting | XP each | Source |
| --- | --- | --- | --- | --- | --- |
| Crystal helm | crystal armour seed | 50 | 70 | 2,500 | capture 1159, Wiki |
| Crystal body | 3 crystal armour seeds | 150 | 74 | 7,500 | capture 1159, Wiki |
| Crystal legs | 2 crystal armour seeds | 100 | 72 | 5,000 | capture 1159, Wiki |
| Eternal teleport crystal | enhanced crystal teleport seed | 100 | 80 | 5,000 | capture 312, Wiki |
| Blade of Saeldor | enhanced crystal weapon seed | 100 | 82 | 5,000 | capture 1159, Wiki |
| Bow of Faerdhinen | enhanced crystal weapon seed | 100 | 82 | 5,000 | capture 1159, Wiki |
| Crystal bow | crystal weapon seed | 40 | 78 | 2,000 | captures 819, 1134, Wiki |
| Crystal halberd | crystal weapon seed (and the Hard Western Provinces Diary) | 40 | 78 | 2,000 | cache recipe book, Wiki |
| Crystal shield | crystal weapon seed | 40 | 78 | 2,000 | capture 1162, Wiki |
| Crystal axe / pickaxe / harpoon | crystal tool seed + the dragon tool | 120 | 76 | 6,000 | Wiki |
| Crystal felling axe | crystal tool seed + dragon felling axe | 120 | 76 | 6,000 | Wiki |
| Crystal saw | crystal saw seed (not from Conwenna or Reese) | none | none | none | capture 310, Wiki |
| Enhanced crystal key | crystal key | 10 | 80 | 500 | capture 1149, Wiki (KeyChests data) |

The armour, weapon and tool recipes also need Song of the Elves (Wiki). A seed or the crystal key used on the bowl
opens the menu of what it goes into.

## Corrupting and reverting a weapon

- **Corrupting** a Blade of Saeldor or Bow of Faerdhinen (rsprox.net 1159, revision 237, 21 April 2026, a Leagues VI world, ticks
  105-198, the only recording on either site; the Wiki gives the same prices for the main game) is in the same menu, after
  everything else: "Blade of Saeldor (c)", "Bow of Faerdhinen (c)". Choosing one shows a box with the weapon, its
  corrupted form and the price: "Corrupting your charged Bow of Faerdhinen will cost 1,900 Crystal Shards, any crystal shards currently
  stored in your bow have been used to reduce the cost." Then "Corrupt your charged Bow of Faerdhinen?" (Yes. / No.). On Yes the
  weapon changes in its slot, the shards go and sound 8 plays. Five ticks later: "With the help of the crystal bowl, you sing a dark
  song which corrupts the crystals."
- **The price** (Wiki, and its calculator): 1,000 shards for the blade and 2,000 for the bow, less 10 and 20 for each percent of
  progress and one for each 100 charges it holds. A new one, with 10,000 charges, costs 900 and 1,900, as recorded.
- **Reverting** an inactive blade or bow gives its enhanced crystal weapon seed back for 250 shards. It asks nothing (Wiki: Enhanced
  crystal weapon seed).
- Both need 82 Smithing and Crafting, boosts included, and Song of the Elves, and give no experience (Wiki).
- With several, the first one the shards are enough for is taken, or the one used on the bowl.
- A preset copy is not listed.

## Conwenna and Reese

They stand by Prifddinas' two bowls and sing the same menu for half the base shards more, without the levels (Wiki: Crystal singing;
150 for an enhanced weapon seed, 375 for a revert). Corrupting costs 500 more for the blade and 1,000 more for the bow. The talk is
Transcript:Conwenna's, down to "Conwenna sings a beautiful song, transforming the crystals and creating a crystal helm." and "Thank
you!". rsprox.net 1104 (revision 237, 16 April 2026, a Leagues VI world, ticks 17627-17647) is that talk and an eternal teleport crystal
sung for 150 shards: she has no animation or sound, and the box comes on the tick the crystal does. Her line about the bowl puts Sing
on both of them, before the player picks an option (varbit 9295, `prif_learnt_crystal_singing`); so does asking either to sing (Wiki,
Conwenna). Being sung to gives no experience (1104), and counts for a league's crystal tasks: the eternal teleport crystal's (1104) and
the armour's (Wiki, Raging Echoes League/Tasks). They sing the celestial signet for 150 shards (Wiki: Celestial signet) when
the player has the ring, the elven signet and 1,000 stardust too; the ring's stardust stays in it.

## Ours

1. An inactive weapon's price box and question leave out "charged".
2. Reverting has the bowl's ordinary song message.
3. A singer calls the body and legs as the Wiki's helm ("A crystal body.", "... creating a crystal body.") and everything else "a crystal
   item", as the recorded eternal teleport crystal.
4. A singer corrupts without a line from the player, and her box says "Conwenna sings a dark song which corrupts the crystals."
5. If the materials or a boost went before the answer, the menu's line about them comes instead of the song.
6. With several weapons, the first one the shards are enough for is taken, or the one used on the bowl. A preset's copy of one is not listed.
7. Uncharge's two warnings, and that a charged weapon keeps its progress. The warnings are written on the pattern of the revenant weapons' recorded one (rsprox.net 4096).

## Recipes book

Loc 37344 "Crystal Singing Recipes" (Read) opens interface 181 `prif_recipes`. The cache builds the whole list
itself in its onLoad script (cs2 2924: names, material text, item icons), so the server only opens the group.

## Not covered (unverified or not built)

- The recipe book lists 1,000 shards for corrupting either weapon; the weapon pages say 1,000 and 2,000, and the recording agrees with them.
- What a player short of Song of the Elves sees. No recording shows anything but the saw sung at Brimstail's bowl, or anything
  but the crystal chime in the storeroom.
- Using an item on the bowl is modelled as Sing-crystal filtered to that item; no capture uses an item on the bowl.

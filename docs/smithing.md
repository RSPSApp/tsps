# Smithing

Smelting at furnaces and smithing at anvils (`server/plugins/skills/Smithing.plugin.js`, units in `server/plugins/skills/smithing/`). Behaviour is from the OSRS Wiki and rsprox captures (https://rsprox.net/database); recording ids are given where a fact comes from one. Facts with no capture behind them are marked **(Wiki)** or **(unverified)**.

## Where the data comes from

- **Anvil products come from the cache.** Enum 846 maps a product to its level, 845 to its bars and 844 to the amount made. Interface 312 draws its own products: client script 430 switches on varbit `smithing_bar_type` (enum 1253: 1 bronze ... 6 runite, 7 lovakite) and lays the slots out, hiding claws until Death Plateau (varp 314), greying out dart tips until The Tourist Trap, and showing bolts, limbs, javelin tips and keel parts only on members worlds (keel parts after Pandemonium, script 9022).
- **`yarn dump:smithing`** reads that layout out of script 430 into `server/plugins/skills/data/smithing-anvil-layout.json` (component, product obj, label, members, quest). `yarn dump:smithing --check` exits 1 when the cache no longer matches it. There is no enum or table with the layout.
- **`server/plugins/skills/data/smithing.json`** holds what the cache doesn't: furnace recipes and their messages, experience (per bar, Wiki), the "You hammer the ..." phrases, cannonballs, blurite products, barbarian spears and what Sailing needs from an anvil.
- Enum 1101 maps a product component to the 1-based slot index varbit `smithing_item_lasttype` holds.

## Smelting

- **Smelt** on a furnace opens the shared skillmulti menu (`CreationMenu`) titled "What would you like to smelt?", listing Bronze, Blurite, Iron, Silver, Steel, Gold, Mithril, Adamantite and Runite: every bar, whatever the player holds, as normal worlds do (recs 69, 73, 83, 91, 331, 3315, rev 227-235). Leagues VI (rev 237) lists only bars the player has ore for; that is left as Leagues behaviour.
- **Neither ore nor complete glass ingredients:** message box "You don't have any ore to smelt." (rec 4283).
- **Too low a level:** message box "You need a Smithing level of 40 to smelt a gold bar." (rec 1102).
- **The loop:** on the choosing tick, "You smelt the ... in the furnace." with `human_furnace` (899) and sound 2725; 4 ticks later the ore goes in, the bar comes out with `human_furnace` again, "You retrieve a bar of ..." and the experience; the next ore starts on the 5th tick (recs 73, 83, 1102, 1105, 1106, 4308). The smelt, retrieve and impure-ore lines are on the spam channel. A shortened cycle (Flow State's 2 ticks) finishes on its last tick, cannonballs too; no recording smelts with the relic, so which of the 2 ticks has the bar is ours.
  - Messages are the rev 237 wording where captured (bronze, iron, steel, gold, silver). Mithril, adamantite, runite, blurite and lovakite follow the same pattern **(unverified)**.
  - Iron fails half the time: "The ore is too impure and you fail to refine it." The ore is lost, no experience (recs 69, 73, 83, 1102, 3315).
  - Running out mid-loop: "You need at least one iron ore and two coal to smelt a steel bar." (rec 1102); the other bars follow that pattern **(unverified)**.
- **Ore used on a furnace** opens the Smelt menu. Sand or soda ash opens molten glass (Crafting). The empty bucket return is captured in recording 4283. 'perfect' gold ore opens its own bar; the Gold bar choice also uses it when the player has no normal gold ore.
- **Furnaces under other names** work as any furnace: the Clay forge (Neitiznot), Volcanic Furnace (Mount Karuulm), Lava forge (Mor Ul Rek), Ancient Furnace (Grimstone Dungeon) and Cam Torum's Forge smelt, take ore, sand and cannonball bars, and open the gold and silver jewellery menus, like a Furnace **(Wiki: Furnace, Clay forge "functionally identical to normal furnaces", Volcanic Furnace, Lava forge, Ancient Furnace, Forge (Cam Torum) "can be used as a regular furnace after the completion of Perilous Moons")**. In rsprox capture 1098 (Leagues, rev 237), Smelt at Cam Torum's Forge opens the same smelting menu as a Furnace. Before Perilous Moons is complete, every option on the Forge and any item used on it is refused with "You need to have completed Perilous Moons to use the Forge." (ours: the refusal before the quest is unrecorded; `quests` in furnaces.json). The names are in `server/plugins/skills/data/furnaces.json`, shared by Smithing, Crafting and the Desert Treasure II rings. The Ancient Furnace casts cannonballs at 5 ticks an action instead of 10 (Wiki: Ancient Furnace, Cannonball); see Cannonballs.
- **Blurite** needs The Knight's Sword and a members' world, by furnace or spell, and 13 Smithing at a furnace but 10 by Superheat Item (`superheatLevel`) **(Wiki, [Blurite bar](https://oldschool.runescape.wiki/w/Blurite_bar))**. **Lovakite** is smelted only at the Lovakite furnace in Lovakengj (45 Smithing, 1 ore + 2 coal, 20 XP) **(Wiki)**. It and 'perfect' gold are members' bars too **(Wiki)**.
- **Lunar bar:** one lunar ore at a furnace makes one lunar bar at level 1 for 6.2 XP **(Wiki)**; Superheat Item picks the recipe up at 43 Magic. "You smelt the magic ore in the furnace." then "You retrieve a lunar bar." (rec 227/01768, duplicated in 227/910302). The missing-ore line follows the pattern **(unverified)**.
- **Smithing catalyst:** carried while smelting a bar that uses coal, one a bar halves its coal and doubles its experience **(Wiki)**.
- **Coal bag:** a carried coal bag's coal is used after the inventory's (docs/storage-items.md).

### Molten glass

- [Molten glass](https://oldschool.runescape.wiki/w/Molten_glass) specifies members-only furnace crafting at level 1: one sand bucket and one soda ash become one glass, 20 Crafting XP, two ticks per glass. Glass has its own recipe timing rather than the metal bars' five-tick cycle.
- [Furnace](https://oldschool.runescape.wiki/w/Furnace) documents the glass choice when Smelt is clicked with sand and soda ash but no ore. Recording 4283 (revision 239) shows a single pair made directly without a quantity menu, three ticks after arrival. The exchange returns an empty bucket; `human_furnace`, sound 2725 and the spam-channel message "You heat the sand and soda ash in the furnace to make glass." occur together. No glass-specific graphic or variable update is shown in that attempt.
- The existing quantity menu remains for multiple pairs and item-on-furnace use. Recipe membership checks protect the new Smelt route and stale selections. Ordinary ore and cannonball menus retain priority. Walking or losing an ingredient stops production without spending a partial recipe.
- Verification: four added regression tests failed against the original implementation. All 57 Smithing tests pass after the fix, covering glass cadence, synchronized feedback, quantities, XP, buckets, missing ingredients, walking and F2P guards as well as the existing metal-bar cases. Live verification at Falador's furnace covered direct single-pair Smelt, soda ash used on the furnace with quantity two, the remaining single pair, and walking cancellation; each completed glass returned its bucket and awarded 20 Crafting XP.
- Evidence limits: recording 4283 contains only one completed glass, so the repeated two-tick rate and 20 XP use the Wiki. Its indexed XP delta is 5, which does not independently confirm the Wiki's XP award; no XP change is inferred from that recording. The exact multiple-pair menu presentation and visual animation playback were not compared with live OSRS.

## Anvils

- **Smith** opens interface 312 on the bar the player used, or the best carried bar they can make something from, or the lowest carried bar. It sets varbit `smithing_bar_type` and varp `makexcrafting` to the quantity the server will use: the player's remembered choice, or All if they have not chosen one (recs 1102, 1610; [Halloween 2017 & Make-All](https://secure.runescape.com/m=news/halloween-2017--make-all?oldschool=1)). The client highlights All when `makexcrafting >= min(28, bars)` (script 2928), so sending the bar count preselects All while the server smiths one (issue #830).
- **With no bar:** message box "You should select an item from your inventory and use it on the anvil." (recs 321, 1105, 1515, 3315, 4012).
- **A click** sets `smithing_bar_lasttype` and `smithing_item_lasttype`, closes the interface and plays `human_smithing` (898) on the same tick. The first item comes 3 ticks later, then one every 5, each but the last replaying `human_smithing` 15 client cycles into its tick (recs 96, 1106, 1610, 1757, 3461; no replay with the final item in 1098, 1102, 3461).
- **Closing** 312 by any route is followed by client script 6123 (recs 100, 100725). Opening it sets varc 989, which keeps typing from chat and the searches while a main modal is open, and nothing else clears it (issue #775). The clan hall piano (698) sets the same varc and is closed the same way; no recording shows that one.
- **Above the player's level:** the interface closes with a message box naming the product in title case: "You need a Smithing level of 7 to make a Bronze Full Helm." (rec 68, Leagues V).
- **Messages:** "You hammer the steel and make ten dart tips.", on the spam channel. Captured (rev 237+): a platebody, a plateskirt, fifteen arrowtips, ten crossbow bolts, a two-handed sword, ten dart tips, a dagger, an axe, a full helm, a medium helm, a kite shield, a square shield, a pair of plate legs, some keel parts, a mithril grapple tip, a bullseye lantern. The other phrases follow the same style **(unverified)**.
- **Experience** is the bar's rate times the bars used (Wiki: 12.5 bronze ... 75 runite, 60 lovakite). Keel parts take 5 bars (187.5 XP for steel); Shayzien armour (1)-(5) comes from lovakite.
- **Quest and members gates** follow script 430: claws (Death Plateau), dart tips (The Tourist Trap), keel parts (Pandemonium), members-only slots on free worlds. On a free world the window's other products that the cache marks members' (arrowtips, knives, all nails but steel's, Shayzien armour) are refused too, as the Wiki's item pages have them; Smith makes no godsword piece and no dragonfire shield or ward there either (all members', Wiki) and shows the bars instead. Blurite's own menu (below) refuses its products there too.
- **Hammers:** a hammer, or an Imcando hammer carried or wielded in either hand **(Wiki)**. Its Swap, and that of Amy's saw, turns it into the off-hand version and back, in the pack or into the other hand (update post "Slayer Partners", 14 August 2024); it moves as the bruma torch does ([Wintertodt](wintertodt.md)).
- **The Smiths' uniform:** each piece worn is a 20% chance, the full set 100%, that an item takes 4 ticks instead of 5 **(Wiki)**.
- **Calcified deposits** (Wiki): a deposit used on an anvil with a hammer is crushed one at a time, three ticks apart, for 1 Smithing XP each. Three in four give 5-15 blessed bone shards, the rest one calcified moth. The Wiki gives the time and the loot; the loop's first-crush timing and `human_smithing` follow the Barronite Crusher and the anvil loop **(unverified)**.
- **The rusted anvil** in Lumbridge only works bronze. **Doric's anvil** asks Doric's Quest through `smithing:anvil-access`.
- **Blurite** isn't on interface 312: a blurite bar used on an anvil (or Smith with only blurite) opens a menu of blurite bolts (unf) (8 Smithing, 10 a bar) and limbs (13), 17.5 XP each, after The Knight's Sword and on a members' world **(Wiki)**. Ours: on a free world Smith still opens the menu, and the choice is refused with the line of the interface's own members' products; the bar can't be used on an anvil there, as no members' item can. Not done: live's own menu and limbs, recorded at Doric's anvil ([rsprox.com](https://rsprox.com/recordings/9c422a5659624a35bbf43d55fd076527/?from=1382&to=1388), revision 243, a normal world): "How many do you wish to make?" with "10 blurite crossbow bolts" and "Blurite crossbow limbs", the limbs 2 ticks after the choice, and "You carefully hammer the metal into a pair of blurite crossbow limbs."; ours asks "What would you like to make?", takes the anvil's usual time and says "You hammer the blurite and make a pair of crossbow limbs."

## Cannonballs (Wiki, no captures)

- A bar and an ammo mould at any furnace make 4 cannonballs; a double ammo mould takes two bars a time for 8 at the same speed. Bronze 5, iron 20, steel 35, mithril 55, adamant 75, rune 90 Smithing; 8.8 / 17.2 / 25.6 / 34 / 42.4 / 50.8 XP a bar. Needs Dwarf Cannon.
- The Smelt menu offers a cannonball for each bar carried with a mould; a bar used on a furnace opens its own.
- 8 ticks, then 10 between (the Wiki's recipe). At the Ancient Furnace, 5 ticks an action (Wiki); with no figure for its first batch, TSPS pours 4 ticks in, inside the 5-tick action. The bone-burying animation (827). Messages **(unverified)**: "You heat the steel bar into a liquid state.", "You pour the molten metal into your cannonball mould.", "The molten metal cools slowly to form 4 cannonballs."

- **Granite cannonballs:** granite dust and a steel cannonball used on each other, one of each a ball, at 50 Smithing (boostable), with no tool, time, quest or experience. "A message asks how many the player would like to make" and any amount is made at once: "You apply a thick coating of granite dust to your steel cannonballs." (Granite cannonball's page; Granite dust's has "to your cannonballs."). On another metal's cannonball: "Granite dust can will only stick to steel cannonballs!" (live's wording). A killer gets steel cannonballs for the victim's granite ones (`deathComponents` in `item-gameplay.json`). Ours: the amount is typed ("How many would you like to make?"), one ball is made without asking, and the words of the level refusal.

## Sailing's anvil work (Wiki, no captures)

`Sailing.Smithing.js`, with the recipes in `smithing.json` (`sailing`). All of it needs a hammer, Pandemonium and a members world; levels can be boosted. The Chasm of Fire's anvil makes none of it: it "can only be used to process crushed infernal shale and oathplate shards". Bars still work there, which that line rules out too.

| Metal | Cannonballs | Chainshot XP | Incendiary XP | Large keel parts |
| --- | --- | --- | --- | --- |
| Bronze | 5 | 10 | 5 | 10 |
| Iron | 20 | 16 | 10 | 22 |
| Steel | 35 | 24 | 15 | 38 |
| Mithril | 55 | 30 | 20 | 56 |
| Adamant | 75 | 40 | 25 | 74 |
| Rune | 90 | 48 | 30 | 86 |

- **Chainshot cannonballs** (2 cannonballs and a chain) and **incendiary cannonballs** (2 cannonballs and 10 rubium splinters) come two at a time, every 3 ticks, "in batches of 56 (up to 28 actions per batch)". The 27 May 2026 update's news says 2 ticks; each item's page and its change log say 3, and the money making guide's 1,976 sets an hour fits 3, so 3 is used. They are made "by left-clicking "Smith" on the anvil; using either the splinters or the cannonball on the anvil will not work": splinters say "You need to purify the ore first, by smelting it in a furnace". Dragon ones can't be made.
- **Large keel parts** take 5 keel parts and give 5 XP, in the anvil's usual 5 ticks (4 with the Smiths' uniform).
- **At the dragon forge**, after Dragon Slayer II too: 15 dragon nails from a dragon metal sheet (92, 350 XP), dragon keel parts from 2 sheets (94, 700 XP), large dragon keel parts from 2 dragon keel parts (94, 500 XP), 4 ticks each. Without Pandemonium a sheet says "You probably shouldn't just go messing around with the dragon sheets without knowing what you're doing." The forge "can only be used to smith dragon equipment", so it opens no bar interface.
- The Smiths' uniform leaves the cannonballs and the dragon forge alone. The Wiki says so of incendiary cannonballs and dragon metal sheets; the rest follows from its one bonus, 5 ticks to 4.
- **Ours, unrecorded:** Smith opens the shared make-X menu ("What would you like to make?") of what the materials carried make, before the bars' interface; a bar used on the anvil still opens that one, and Smith does too while none of it can be made yet. Keel parts and dragon metal sheets can also be used on the anvil. The first item comes 3 ticks after the choice, as with bars, with the same hammering. No line is sent for each item, as none is known. The words for a missing hammer, level, material or slot are ours.

## Gear (Wiki, no captures)

- **Ring of forging:** iron never fails while it's worn. 140 charges on the player (`smithing:ring-of-forging-charges`), one per ore; at none the ring melts. Check and Break work. Messages **(unverified)**.
- **Varrock armour:** at the Edgeville furnace (loc `varrock_diary_furnace`), a 10% chance of two bars, for bars up to the tier (1: bronze to steel, 2: + mithril and gold, 3: + adamantite, 4: + runite). Both bars give experience **(unverified)**; the message is **(unverified)**.
- **Goldsmith gauntlets** or the Smithing/max cape: 56.2 XP a gold bar.
- Gear can change a furnace result through `smithing:smelt-outcome { player, recipe, furnaceId, success, bars }`.

## Repairs and special smithing

- **Godsword blade** (recs 1515, 1517): Smith with two different pieces, or a piece used on the anvil, shows "You set to work, trying to fix the ancient sword..." with `human_smithing`, again 3 ticks later, and 6 ticks in the pieces become the next one, shown in an item box "Even for an experienced smith it is not an easy task, but eventually it is done.", with 100 XP (80 Smithing). Shards make pairs, a pair and the last shard the blade. "You need at least two different Godsword blade pieces in your inventory to reforge them." / "You'll need a hammer if you wish to repair the Godsword." A hilt used on the blade makes the godsword.
- **Dragon sq shield** (rec 1514): a half used on an anvil shows "You set to work trying to fix the ancient shield. ..."; on continue the hammering starts (twice, 3 ticks apart), 6 ticks later "Even for an experienced armourer ... restored the dragon square shield to its former glory.", and the shield and 75 XP come when that is continued (60 Smithing). "You need to find the other half of this shield in order to repair it." / "You'll need a hammer if you want to attempt to repair this shield." / halves on each other: "You'll need to repair the shield at an anvil, with a hammer."
- **Dragonfire shield and ward** (rec 579, Leagues): Smith (or the visage or shield used on an anvil) with an anti-dragon shield and a draconic or skeletal visage shows the visage and the first message; the hammering starts on continue, again 4 ticks later, and 8 ticks in the uncharged shield is given and shown. 90 Smithing, 2,000 XP **(Wiki)**. The ward's messages follow the shield's **(unverified)**.
- **Dragon forge** (Ancient Cavern, loc `ds2_ac_forge_anvil`), after Dragon Slayer II **(Wiki)**: dragon sq shield + slice + shard → dragon kiteshield (75, 1,000 XP); dragon chainbody + lump + shard → dragon platebody (90, 2,000 XP). Its nails and keel parts are under Sailing's anvil work.
- **Aquanite hopper** **(Wiki)**: an aquanite tendon used on an anvil with a mithril bar: 60 Smithing, 350 XP, 7 ticks ([aquanite-hopper.md](aquanite-hopper.md)).
- **Ancient wyvern shield** (Fossil Island, loc `fossil_lab_shield_maker`) **(Wiki)**: wyvern visage + elemental shield, 66 Smithing and Magic, 2,000 XP in each, draining Magic to 0.
- **Barbarian spears and hastas** **(Wiki)**: at a barbarian anvil only, one bar and its matching log (logs, oak, willow, maple, yew, magic): 5/20/35/55/75/90 Smithing, 25-150 XP. Selection opens the barbarian hammering animation; the first output comes three ticks later, then outputs are four ticks apart (capture 224/01530: selection/animation1777, output1780/1784/1788). Smith says "You should select a suitable metal bar from your inventory and use it on the anvil."; no hammer: "You need a hammer in order to smith here." (recs 1530, 1533). Production repeats the cache's barbarian smithing animation (`brut_human_smithing`, 6712), with its Imcando variant when applicable.

### Otto's smithing lessons

[Barbarian Training](https://oldschool.runescape.wiki/w/Barbarian_Training#Smithing) requires Barbarian Fishing, Tai Bwo Wannai Trio, Tamayu's post-quest combat training and a nonboostable base Smithing level of 5. The lesson owner enforces that base level; higher-tier recipe levels continue to accept ordinary current-level boosts. This implementation interprets completed Barbarian Fishing as both existing rod and barehanded-fishing reports. Tai Bwo Wannai Trio completion alone does not substitute for claiming Tamayu's reward. No firemaking requirement is added from the conflicting comment in the local Quest Helper reference.

Otto's spear topic plays the existing Wiki transcript's appropriate quest-condition branch. After the instruction, manufacture a spear on a barbarian anvil and report to Otto ("I've created a spear!", then "I've created a hasta!"; rsprox 243/970002 ticks 5025 and 5144); he then offers the hasta instruction. Manufacture a hasta and report again. Reports do not consume the weapons. Each section saves its own 0/1/2/3 stage (untaught/instructed/manufactured/reported) in the existing `barbarian-training` object and synchronizes `brut_smith_spear` (3762) or `brut_smith_hasta` (3763) at login. A carried, bought or withdrawn weapon cannot advance manufacture progress.

`Spears.Smithing` asks `smithing:unlocked` separately for `barbarian_spear` and `barbarian_hasta`. An unanswered request denies crafting; discovery of a registered whole miniquest is not a permission. The obsolete unwritten `barbarian-training:smithing` boolean does not fabricate either lesson. Permission is checked again when selecting a product and on every production tick. The existing two-entry menu remains; choosing an untaught hasta refuses without spending materials.

The action keeps its original anvil, player tile, area and teleport serial through selection and production. Moving, teleporting away and back, losing permission/materials/hammer, or disconnecting cannot spend a later pair of inputs. It consumes unrestricted current bar/log slots, checks capacity after consumption and then grants the product, XP and compatible `smithing:success` event with `source: "barbarian-anvil"` and station provenance. Kandarin diary listeners keep their existing item event.

Evidence limits: capture 237/01149 ticks 9533-9536 shows the Tai Bwo Wannai refusal. Capture 227/910394 shows the successful instruction but is Leagues V. No normal-world capture establishes the precise fishing conjunction. Progress is recorded as the required final NPC reply starts, as in normal-world capture 243/970002 (ticks 4966, 5032, 5087 and 5157); missing or truncated instructions fail closed. This slice does not add Zamorakian conversion, equipment requirements or whole-miniquest completion aggregation.

`server/tests/barbarian-smithing-native.test.cjs` exercises actual Player, Inventory, map anvil, NPC dialogue packets, CreationMenu, Smithing task, Tamayu reward transcript and PlayerSave codec/apply/login. Controlled quest/fishing prerequisite setup is distinguished from the reward and manufacturing paths actually exercised. Existing training, rod, smithing and Kandarin diary tests cover affected consumers; the full suite is not required for these plugin-local changes.

A rendered native walkthrough verified both complete instruction/craft/report paths, separate untaught-hasta refusal, selection animation and first output at +3 ticks, actual walking before the delayed output with no material or XP cost, and completed stages/weapons/XP after native Logout, a committed SQLite read and fresh browser login. Fishing/quest/Tamayu prerequisites, base level and starting materials were controlled setup. Native early close covered the initial player question; intermediate instruction-close behavior has focused real-packet coverage. One initial cancellation helper never issued a walk and produced a valid spear; it is retained as a helper limit, with the subsequent native hasta walk supplying cancellation evidence.

### Otto's hastae service

`npcs/barbariantraining/Hastae.BarbarianTraining.js`. Carrying a Zamorakian spear (with the Fishing and Smithing parts told to Otto), a Zamorakian hasta or a broken dragon hasta, Otto's greeting leads to a top-level menu (Otto's other rows there are in `BarbarianTraining.plugin.js`, `opening`): "Let's talk about my training." (the training topics), "Can you help me with hastae?", "I'd better get going." (rsprox recording 1529, rev 224, tick 493). The hastae menu lists only the services for what the player carries, then "Actually, forget I asked." (rec 1529 tick 504). Words follow the Otto Godblessed transcript and rec 1529.

- **Spear to hasta** **(rec 1529, Wiki)**: 300,000 coins, 150,000 with the Elite Kandarin Diary (`diary:is-complete`). Too few coins: "I can't afford that. Maybe another time." and nothing happens.
- **Hasta to spear** **(rec 1533, Wiki)**: free; rec 1533 has its menus ("Can you convert Zamorakian hastae into spears?", "Do you wish to convert your hasta?" Yes./No.) and the No. reply ("Actually, forget I asked." / "As you wish."), not the conversion. **Broken dragon hasta to dragon hasta** **(Wiki)**: free. An untrained player repairing the broken hasta first hears Otto's warning and a red "~ WARNING ~ You do not have the requirements to wield a hasta!" box.
- **The anvil scene (rec 1529 ticks 522-537)**: "Yes." empties the chatbox and fades out (movement blocked, nothing else sent); 2 ticks later, with cutscene_status and the minimap off, the player is in a copy of the grotto at 2503,3486 facing the anvil, with Otto's hammer form (npc 2915) at 2501,3485, camera at 2497,3483 (350) looking at 2502,3485 (200); fade in at +4, seq 898 with synth sounds 3790/3791 at +6 and +10, fade out at +12, back on the real map at 2503,3487 at +14, and at +15 the coins and the weapon change (the new item takes the old one's slot) with the objectbox ("Otto has converted your spear into a hasta."). A logout during the scene keeps the coins and the weapon.
- Ours: the hasta-to-spear and broken-hasta repairs play the captured spear scene (the transcript says the same thing for all three); the 150,000 price line is the captured line with the amount changed; untrained players aren't offered the spear conversion at all; players with nothing for the service keep going straight to the training topics, and live's other top-level entries (My notes, the spirits) aren't added. One spear per conversation: the Wiki's Otto Godblessed changelog (20 August 2015) implies live quotes and converts several carried spears at once, but no recording shows that wording or price.

- **Gold helmet** stays with Between a Rock (3 gold bars, 50 Smithing); it now gives its 30 XP.

## Not done

- Elemental metal outside Elemental Workshop.
- The level-up "You have unlocked: ..." messages.


## Broken zombie axe repair

[Broken zombie axe](https://oldschool.runescape.wiki/w/Broken_zombie_axe) and
[Zombie axe](https://oldschool.runescape.wiki/w/Zombie_axe): use one unnoted broken axe on
an ordinary anvil with a hammer (including a carried/equipped Imcando hammer) and 70 current
Smithing; temporary boosts count. Eight ticks of work replace that exact inventory instance
with one usable zombie axe and award 500 base Smithing XP through the ordinary XP pipeline.
The full inventory case is safe because the consumed axe's slot becomes the repaired axe.
The broken axe's Inspect message uses the Wiki transcript's below-70 / qualified wording.
Recipes and text live in `server/plugins/skills/data/smithing.json`; `Repairs.Smithing.js`
uses the existing Smithing timeline rather than a separate timer.

Teleport, logout, death, loss/replacement of the input, hammer removal, Smithing
drain and denied anvil access cancel or refuse the conversion; preset/restricted copies do
not become ordinary tradeable items. Members-world access is checked both at admission and
completion. No quest-completion gate is added: the recipe needs the skill, tools and item.
The 8-tick duration, requirements, output, XP and Inspect transcript are Wiki-sourced;
recording 232/03227 also confirms the prompt, item boxes, animation spacing, sounds and
missing-hammer wording, as detailed below.
Regression coverage is in the existing `server/tests/smithing.test.cjs`.

### Zombie axe repair recording (232/03227)

Use the broken axe on an anvil, or Smith with it carried: confirm “Repair your zombie axe?” with Yes/No. Yes starts the eight-tick action; ordinary walk clicks are ignored, while logout, death, teleport or lost requirements cancel safely. Hammering is at +0/+4, sounds 2396 and 2384 (delay 25, range 1 at the anvil) at +6, and conversion plus 500 base XP and the success item box at +8. Inspect uses an item box showing the broken axe. The recorded missing-hammer line is used. Level/members refusal wording and Smith priority with both bars and a broken axe are not capture-verified; this implementation offers the axe repair first. No closes the prompt without smithing anything.

## Broken zombie helmet and Belle's folly repairs

Both are rows in the same `repairs` list and go through the same code as the zombie axe
(`Repairs.Smithing.js`): a Yes/No prompt, the item swapped in its own slot, 500 base Smithing XP
and the success item box. 70 Smithing is needed for both, and boosts count. The Inspect texts are
the Wiki transcripts' (Transcript:Broken zombie helmet, Transcript:Belle's folly (tarnished)).

- **[Broken zombie helmet](https://oldschool.runescape.wiki/w/Broken_zombie_helmet)** (Wiki): used
  on an anvil with a hammer, it takes 8 ticks and gives a zombie helmet. The prompt is "Repair your
  zombie helmet?" and the success line "You successfully repair your zombie helmet." (Transcript:Zombie
  helmet). Ours: the missing-hammer line and the sounds are the zombie axe's recorded ones with the
  helmet named. No recording has the helmet.
- **[Belle's folly (tarnished)](https://oldschool.runescape.wiki/w/Belle%27s_folly_(tarnished))**
  (Wiki): used on the Giants' Foundry polishing wheel (44621) after Sleeping Giants, with no hammer
  needed, it becomes Belle's folly at once: the Wiki recipe gives 0 ticks. The prompt is "Repair
  Belle's folly?" and the success line "You successfully repair Belle's folly." (Transcript:Belle's
  folly). A recipe's `loc` names the object it is worked at. `Smithing.plugin.js` hands item-on-object
  uses that aren't an anvil to `Repairs.useOnFacility`, which matches the recipe's `loc` to the
  clicked object. Below 70 Smithing the wheel says "You need a Smithing level of 70 to repair this
  item." (ours, as for the axe). Before the quest is done, the use is left to the foundry's own
  polishing wheel handler. Ours: no animation or sound (no capture). Anvils and the grindstone don't
  repair it.

rsprox has no recording of any of these items: OBJ searches for 30324, 30325, 31245 and 31248, and
game-message searches for "tarnished", "zombie helmet" and "repair the helmet", came back empty.
Tests: `server/tests/broken-drop-repairs.test.cjs` (real plugins and packets).

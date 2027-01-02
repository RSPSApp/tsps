# Thieving: stalls, pickpocketing and blackjacking

Pickpocketing is built from the OSRS Wiki: the [Thieving](https://oldschool.runescape.wiki/w/Thieving#Pickpocketing) page, each target's own page (its skilling success chart, Thieving info and loot), and the [Coin pouch](https://oldschool.runescape.wiki/w/Coin_pouch), [Rogue equipment](https://oldschool.runescape.wiki/w/Rogue_equipment), [Gloves of silence](https://oldschool.runescape.wiki/w/Gloves_of_silence), [Dodgy necklace](https://oldschool.runescape.wiki/w/Dodgy_necklace) and [Thieving cape](https://oldschool.runescape.wiki/w/Thieving_cape) pages. Item and NPC ids come from the cache.

## Layout

| File | What it owns |
| --- | --- |
| `server/plugins/skills/data/pickpocketing.json` | Every target: its NPCs, level, experience, success chart, stun damage, coin pouch, quest, pet rate and loot. |
| `server/plugins/skills/Thieving.plugin.js` | Module registration. |
| `server/plugins/skills/thieving/Stalls.Thieving.js` | Stall attempts, rewards, depletion and merchant memory. |
| `server/plugins/skills/thieving/PortRobertsMarket.Thieving.js`, `PortRobertsJail.Thieving.js` | [Port Roberts' market](#port-roberts-market): the guards' round, the arrest, and the cell with its door and guard. |
| `server/plugins/skills/thieving/Blackjacking.Thieving.js` | Pollnivnian bandit/thug lure, knockout and the shared pickpocket target event. |
| `server/plugins/skills/thieving/Pickpocket.Thieving.js` | The pickpocket itself: checks, timing, success, loot, failure and the equipment effects. |
| `server/plugins/skills/thieving/OgreCoffins.Thieving.js` | Jiggig's Ogre coffins: the key, the lock, the spore cloud, the guards and the loot. |
| `server/plugins/skills/thieving/CoinPouch.Thieving.js` | Opening coin pouches ("Open-all" and "Open"). |
| `server/plugins/skills/thieving/WealthyCitizens.Thieving.js` | Civitas illa Fortis's street urchin distractions of the Wealthy citizens, and the house key's dry streak. Lines, ticks and ids in `server/plugins/skills/data/wealthy-citizen-distractions.json`. |
| `server/plugins/skills/thieving/HouseRobbery.Thieving.js`, `HouseRobberyCrew.Thieving.js` | Stealing valuables in Civitas illa Fortis: the owners, the locked doors, searching, the urchins' information and Oriana's trade-in ([stealing-valuables.md](stealing-valuables.md)). |

## Stalls

`server/plugins/skills/thieving/Stalls.Thieving.js` owns stall theft, alongside the pickpocket modules.

### Sources

- [Thieving: stalls](https://oldschool.runescape.wiki/w/Thieving#Stalls): success is guaranteed outside an owner's/guard's line of sight; multiple players may steal during the same tick. Current restock times are bakery/tea/seed 4 ticks, silk/wine 8, fur 12, silver 32, spice 10 and gem 100. Keldagrim bakery is 16 ticks.
- [Wine stall](https://oldschool.runescape.wiki/w/Market_stall_(wine)): level 22, 27 XP; bottle of wine/grapes/jug/jug of water/jug of wine weights 11/17/39/20/13 out of 100.
- [Silver ore](https://oldschool.runescape.wiki/w/Silver_ore#Item_sources), [silver bar](https://oldschool.runescape.wiki/w/Silver_bar#Item_sources), [tiara](https://oldschool.runescape.wiki/w/Tiara#Item_sources): ordinary silver-stall weights 16/3/1 out of 20. Level 50 and 205 XP; spice is level 65 and 92 XP.
- [Thieving training](https://oldschool.runescape.wiki/w/Thieving_training#Levels_5%E2%80%9325:_Bakery_stalls): standing under the baker is a safe spot, so an owner sharing the thief's tile does not spot them.
- [Prifddinas marketplace](https://oldschool.runescape.wiki/w/Prifddinas#Meilyr_district), [Keldagrim](https://oldschool.runescape.wiki/w/Keldagrim#Shops): named owners supplement the generic merchant names.
- [Port Roberts](https://oldschool.runescape.wiki/w/Port_Roberts#Marketplace_thieving): its stalls never deplete, one click goes on stealing, and three guards on a round jail whoever they catch ([Port Roberts' market](#port-roberts-market)).

IDs and actions were checked in cache `osrs-241_2026-10-20` with `dump:loc`, `CacheDefinitions` and the cache's LOC gamevals. Ardougne silver/spice are 11734/11733. Draynor wine is 14011 (`Market stall`, `Steal-From`); its empty 14012 retains the same action, so it must not grant loot. Other empty models are 634 (ordinary), 6944 (Hosidius bakery), 6984 (Keldagrim), 36568 (Prifddinas) and 51932 (Fortis).

### Captured attempt and outcome

Rsprox recording **3220** shows the tea attempt message, `human_pickuptable` and sound 2581 together, followed one tick later by the success message, one cup of tea, the empty stall and `marketthief_tea = 1`. Recording **1554** shows the same one-tick separation for bread, silver ore and an uncut sapphire, setting `marketthief_cake`, `marketthief_silver` and `marketthief_gem` respectively. Caught silver and gem attempts in 1554 show the attempt message and an owner warning, without a success animation, reward or an extra caught-stealing chat message. Silver attempts repeat on consecutive ticks before succeeding; failed attempts therefore do not start the success cooldown. The gem owner also catches a thief sharing his tile; the documented bakery safe spot is not a general owner exemption. The captures' XP deltas are not used to set reward amounts; the Wiki supplies those amounts.

The attempt now faces the stall and checks its lookouts. On success it plays cache animation `human_pickuptable` (**832**, rather than pickpocket animation 881), with sound 2581. Loot, XP, the recorded success message, theft state and depletion follow on the next tick. Restocking counts from depletion. Attempts begun together can both complete; later clicks cannot steal from the empty stall. A full inventory at completion prevents both loot and XP.

### Loot tracker

rsprox captures (rev 241/242, local recordings 1001550 and 58 more, 12,498 thefts) show every theft from the Ardougne baker's stall (`cakethiefstall`, 11730) adding a loot tracker entry on the tick the item arrives: client script 7193 (the loc, the player's next loot tracker key, category 6, -1) and then 7194 (the loc, the same key, the item, 1), after the inventory update and before the XP (1001550 tick 3905). The key is the one every other entry counts with (the Loot Tracker Hub plugin, "loot-tracker:add-loc"). A missed or caught attempt adds nothing. Other stalls send no entry in revisions that send it elsewhere: the Varrock tea stall (83 thefts, 1001438, rev 241), the Draynor seed stall (1002184, rev 242, in the same session as baker's stall entries) and the Civitas silk and baker's stalls (rev 237), so only `cakethiefstall` is tracked (`LOOT_TRACKED_STALLS`). The other Ardougne market stalls have no capture since the tracker was added, and aren't tracked.

### Merchant memory

The [Thieving stalls section](https://oldschool.runescape.wiki/w/Thieving#Stalls) says successful theft prevents interaction with owners of that stall type for ten consecutive in-game minutes. [Silk merchant](https://oldschool.runescape.wiki/w/Silk_merchant) confirms the ten-minute wait restarts after logging back in. Specific NPC pages give different waits: [Baker](https://oldschool.runescape.wiki/w/Baker) says fifteen minutes, and [Spice seller](https://oldschool.runescape.wiki/w/Spice_seller) says six. The implementation follows those specific durations for bakery and spice, with ten minutes for the other supported types. No recording measured expiration; the disagreement between the general and specific Wiki pages remains an evidence limitation.

Successful theft now sets a saved, namespaced merchant-memory attribute and the corresponding cache theft varbit, including the separate Keldagrim, Fremennik and Prifddinas keys. A new theft resets that type's timer. Logout cancels its timer; login starts a full consecutive wait again. Expiry clears the memory and varbit. Idle players with no recent theft have no theft timer.

Named Talk-to/Trade hooks stop recent thieves reaching ordinary dialogue or a shop. Refusal speech is shown in [Transcript:Tea Seller](https://oldschool.runescape.wiki/w/Transcript:Tea_Seller), [Transcript:Baker](https://oldschool.runescape.wiki/w/Transcript:Baker), [Transcript:Silk merchant](https://oldschool.runescape.wiki/w/Transcript:Silk_merchant), [Transcript:Spice seller](https://oldschool.runescape.wiki/w/Transcript:Spice_seller), [Transcript:Olivia](https://oldschool.runescape.wiki/w/Transcript:Olivia) and [Transcript:Fortunato](https://oldschool.runescape.wiki/w/Transcript:Fortunato). They identify the thief and call guards; Fortunato uses a different first line. The Baker, Tea Seller, Spice seller, Olivia and Fortunato transcripts also give the owner's warning when catching an attempt. Recording **1554** also confirms both Talk-to and Trade refusal by the gem merchant and Trade refusal by the silver merchant: the guard call follows the initial overhead line by **two ticks**. A nearby idle guard responds to a remembered thief's interaction.

In combat a theft is refused with "You can't steal from the market stall during combat!": the thief turns to the stall, with no attempt line, animation or shout. rsprox recordings [46207335](https://rsprox.com/recordings/46207335612e4541830a922cd657a7d8?from=15565&to=15600#t15593), [0672f69c](https://rsprox.com/recordings/0672f69c74914d948d2ab6f21ac3a0d4?from=4715&to=4730#t4726), [c9aaaec8](https://rsprox.com/recordings/c9aaaec82ae14a35bdc026da90473702?from=865&to=880#t875), [b5ba1796](https://rsprox.com/recordings/b5ba1796990f4e22b5060b900e569288?from=5950&to=5965#t5960) and [bf2e2b97](https://rsprox.com/recordings/bf2e2b972c004660a48d69b33f596e77?from=5100&to=5115#t5110) show it at the Ardougne baker's stall; others show it at Keldagrim's baker's (227/00075 tick 6778), gem (227/01851 tick 19726), crafting (227/910449 tick 8845) and crossbow (227/910316 tick 16923) stalls and Rellekka's fish stall (227/910220 tick 25336). In 46207335 the thief is caught at t15570 and still steals at t15579 and t15586 while the guard walks over; the refusal comes at t15593, with the guard's first hit. A hit for 0 counts too (227/01851), and a theft goes through on the tick after the attacker dies (227/910481 ticks 17475-17476). Live refuses for 9 ticks after the last hit: hit at tick 8841, refused at 8850, stolen at 8851 (227/910449). So does ours: the hold everything shares, which runs out before a click on the 8th tick, and two ticks more that only the stalls count (`Stalls.Thieving.js`). Ours: the same line at stalls outside a market (Mor Ul Rek's shop counters, Ape Atoll's stalls), where no recording shows it.

The attempt line is per stall. Seed: "You attempt to steal some seeds from the seed merchant's stall." ([80acaac9 tick 9160](https://rsprox.com/recordings/80acaac968e048b783354933a3e92d69/?from=9155&to=9170#t9160)). Wine: "You attempt to steal some wine from the wine merchant's stall." ([86a230fd tick 5050](https://rsprox.com/recordings/86a230fdbb2f4499abfb537cad8c2fa3/?from=5045&to=5060#t5050)). Spice: "You attempt to steal some spice from the spice stall." ([00e42ea4 tick 499](https://rsprox.com/recordings/00e42ea4d42e4150a5588fbb7e209377/?from=494&to=509#t499)). Keldagrim's baker: "You attempt to steal some bread from the baker's stall." ([f1c93c9e tick 22736](https://rsprox.com/recordings/f1c93c9e645e41b1966c927cb6dc36c0/?from=22731&to=22746#t22736)); Ardougne's baker says nothing before the steal line ([0ced99ab tick 3922](https://rsprox.com/recordings/0ced99abe6c245cab031e622b7e68db4/?from=3917&to=3932#t3922)). Below level 65 the spice stall still sends its attempt line and then refuses in a message box, "You need to be level 65 to steal from the spice stall." ([b7fa5bfe tick 4517](https://rsprox.com/recordings/b7fa5bfe48cd4263b692c9ec65f09a9e/?from=4512&to=4527#t4517)). The other stalls' low-level refusal isn't recorded and keeps the server's own line.

### Validation and limits

Earlier validation of the previous stall implementation recorded an Ardougne knight catching silver theft without loot/XP; unseen Kourend silver gave 205 XP and restocked after 32 ticks; Fortis spice and Draynor wine dispatched their cache options and could be caught. Those are historical checks, separate from the current checks below.


The stall regressions cover attempt/outcome separation, cache animation and sound, reward/XP, captured varbits, merchant refusal and expiration, consecutive caught attempts, the non-bakery same-tile catch, repeated theft, logout/login, simultaneous thieves, stale clicks, restock, inventory changes during an attempt and private-area destruction. The original handler fails the new timing, state, refusal and caught-attempt assertions. The adjacent pickpocket tests retain their existing gameplay coverage; their registration fixture includes the new lifecycle hooks.

Live checks confirmed a level-one player cannot steal tea. With the skill requirement supplied, an unseen Varrock theft grants one cup of tea and **16 XP**, sets varbit **170**, empties/restocks the stall, and prevents trading with the Tea Seller, who calls guards. Logout/login preserved the item, theft flag and refusal on Talk-to. Timer boundary checks use deterministic regressions rather than a captured expiration measurement.

Every attempt and steal line is a spam message (rsprox captures 1554 and 3220, and the Leagues stalls in 1098, 1102, 1104 and 1105). A stolen item without its own line is named with its article: "You steal a cake.", "You steal a chocolate slice." (1098), "You steal a silver bar." (1105), "You steal an uncut emerald." (1104), "You steal a banana." (3275). Bread, silver ore, silk ("You attempt to steal some silk from the silk stall." / "You steal a piece of silk.", 1098 and 1102) and tea keep their own lines. Items not seen in a capture (fur, spice, wine stall items, seeds, tiara, the other fruit) follow the same rule, with "some" for a plural name such as jangerberries.

The Hosidius **Fruit Stall** (28823, empty 27537) follows its Wiki page: level 25, 28.5 XP, restocked after 4 ticks, cooking apple 40/100 down to papaya fruit 1/100, and the `marketthief_hosidius` varbit (capture 3275, Grid Master). Its guard dogs are among the stall guards; they attack a thief they see without the guards' "Hey! Get your hands off there!".

Five tiles remains a provisional lookout radius. The available stall captures do not establish exact guard detection range or facing. Guard sight now follows the [Line of sight](https://oldschool.runescape.wiki/w/Line_of_sight) page's rule that another character blocks the view: a character sharing the thief's tile hides them from guards, which is what makes the documented bakery safe spot (standing under the baker) work even when a guard has an unobstructed path to the tile. The owner's check stays separate, so an owner sharing the thief's tile can still catch them outside the bakery spot (recording 1554). Merchant overhead-line timing is calibrated against the gem and silver refusals in 1554. Characters standing elsewhere along the ray are not yet treated as blockers. The existing scenery visibility ray and busy-guard exclusion are retained. No generated data changes are required.

## Port Roberts' market

The nine stalls of [Port Roberts](https://oldschool.runescape.wiki/w/Port_Roberts#Marketplace_thieving) are robbed one click at a time: the player goes on stealing every five ticks until they do something else or a guard catches them. A level's pop-up holds the stealing until Continue. Units: `PortRobertsMarket.Thieving.js` (the guards), `PortRobertsJail.Thieving.js` (the cell) and `Stalls.Thieving.js` (the thefts).

### The guards' round

Three [Market Guards](https://oldschool.runescape.wiki/w/Market_Guard_(Port_Roberts)) (14881 to 14883) walk round the stalls clockwise. They can't be attacked or talked to. Seven rsprox.net recordings show the round (907, 998, 1007, 1008, 1029, 3856 and 4290), and every leg is the same in all of them:

| Stall | Steps from the stall before | Looks |
| --- | --- | --- |
| Fish | 1863,3291 · 1863,3292 | west |
| Ore | 1863,3293 · 1863,3294 | west |
| Veg | 1864,3295 · 1865,3295 | north |
| Cannonball | 1866,3295 · 1867,3295 | north |
| Silk | 1868,3295 · 1869,3295 | east |
| Fur | 1869,3294 · 1869,3293 · 1869,3292 | east |
| Gem | 1869,3291 · 1869,3290 | south |
| Silver | 1868,3290 · 1867,3290 · 1866,3290 | south |
| Spice | 1865,3290 · 1864,3290 | south |

A guard sets off every ten ticks, a tile a tick, so the round takes 90. The three keep 30 ticks apart, 14882 first, then 14881, then 14883 (907, ticks 915 to 955).

### Being caught

- A guard catches whoever steals, or is at it between two thefts, at the stall he looks at or is on his way to: from the tick he sets off for it until the tick he sets off for the next. Nobody else in the market catches a thief: not the stalls' owners, nor the ordinary guards (Wiki).
- A theft takes a tick. If the guard sets off for the stall on that tick, a thief who is still there is caught and gets nothing (Wiki: "in the middle of thieving").
- A stall is free for 20 ticks after a guard has set off from it, which is the Wiki's four thefts.
- The guard says "Hey! What do you think you're doing?! You're under arrest!" and the thief is put in the cell.

### The cell

A prisoner sees the door's "Picklock" and the [Jail Guard](https://oldschool.runescape.wiki/w/Jail_Guard_(Port_Roberts))'s "Bribe" where others see "Open" and "Talk-to" (the cache's two forms of each, varbit `port_roberts_in_jail`). The ways out:

- **Picking the lock**, with or without a lockpick.
- **Paying the guard** 500 coins. "Yes, and don't ask again." (varbit `port_roberts_jail_quick_escape`) pays the next bribes at the click.
- **Teleporting.**

### Ours

We found no recording of an arrest or the cell on rsprox.net or rsprox.com. These are our own values:

1. The arrest holds the thief for three ticks under the guard's line, with no fade, as Shantay's guards do.
2. The guards walk through players and NPCs in their way.
3. The lock is tried every seven ticks until it opens or the prisoner does something else. Another click on it repeats the line and leaves the seven ticks running (the H.A.M. trapdoor in rsprox 3199, ticks 13131 to 13138); anything else in between starts them again. There a click on the very tick a try is due costs that try (1723, ticks 8581 and 8588); here the try comes first. The chance is the first try's at the H.A.M. jail door: 10 to 252 out of 256 bare-handed, 60 to 300 with a lockpick.
4. Picking it gives no experience and drains nothing. Its lines, animation and sound are the other picked locks'.
5. Where the thief lands: the middle of the cell, and the tile outside the door after a bribe.
6. The leaf's swing, its two ticks open and its sound, and "The door is locked." to somebody outside.
7. A click before the five ticks are up waits for them instead of doing nothing.
8. A thief who walks off on the last tick before a guard sets off for the stall isn't arrested and still gets that theft, as at every other stall.

## Targets

Success is out of 256, at level 1 / level 99. A `*` marks a target whose page has no success chart (the Wiki lists its rate as unknown). These targets use the chart of the closest documented target at or below their level, named in the data file's `estimatedFrom`.

| Target | NPCs | Level | XP | Success | Stun damage | Coins per pouch | Requirement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [Man](https://oldschool.runescape.wiki/w/Man) | Man, Woman, Citizen, [Tourist](https://oldschool.runescape.wiki/w/Tourist), [Salvager](https://oldschool.runescape.wiki/w/Salvager), [Hengel](https://oldschool.runescape.wiki/w/Hengel), [Anja](https://oldschool.runescape.wiki/w/Anja), [Drunken man](https://oldschool.runescape.wiki/w/Drunken_man), [Cuffs](https://oldschool.runescape.wiki/w/Cuffs), [Narf](https://oldschool.runescape.wiki/w/Narf), [Rusty](https://oldschool.runescape.wiki/w/Rusty), [Jeff](https://oldschool.runescape.wiki/w/Jeff) | 1 | 8 | 180/240 | 1 | 3 |  |
| Builder | ['Black-eye'](https://oldschool.runescape.wiki/w/'Black-eye'), ['Gummy'](https://oldschool.runescape.wiki/w/'Gummy'), ['No fingers'](https://oldschool.runescape.wiki/w/'No_fingers'), ['The Guns'](https://oldschool.runescape.wiki/w/'The_Guns') | 1 | 8 | 180/240 | 0 | – |  |
| [Farmer](https://oldschool.runescape.wiki/w/Farmer) | Farmer | 10 | 14.5 | 150/240 | 1 | 9 |  |
| [H.A.M. member](https://oldschool.runescape.wiki/w/H.A.M._Member) | H.A.M. Member | 15 | 22.2 | 135/239 | 1–3 | 1–21 |  |
| [Guard (H.A.M. Storerooms)](https://oldschool.runescape.wiki/w/Guard_(H.A.M._Storerooms)) | Guard (4522-4526) | 20 | 22.2 | 135/239* | 1–3 | 1–21 | Caught in the storerooms in Death to the Dorgeshuun |
| [Workman](https://oldschool.runescape.wiki/w/Digsite_workman) | Digsite workman | 25 | 10.4 | 100/240* | 1 | – |  |
| [Student](https://oldschool.runescape.wiki/w/Student) | Student (the female student, 3634) | 25 | 0 | 100/240 | 1 | – | The Dig Site; one teddy owned |
| [Desert Phoenix](https://oldschool.runescape.wiki/w/Desert_Phoenix) | Desert Phoenix | 25 | 26 | 100/240* | 1 | – | one feather owned |
| [Warrior](https://oldschool.runescape.wiki/w/Warrior_(Thieving)) | Warrior, Al Kharid warrior | 25 | 26 | 100/240 | 2 | 18 |  |
| [Rogue](https://oldschool.runescape.wiki/w/Rogue) | Rogue | 32 | 36.5 | 75/240 | 2 | 25–40 |  |
| [Cave goblin](https://oldschool.runescape.wiki/w/Cave_goblin_(Dorgesh-Kaan)) | Cave goblin | 36 | 40 | 75/240* | 1 | 10–50 | Death to the Dorgeshuun |
| [Master farmer](https://oldschool.runescape.wiki/w/Master_Farmer) | Master Farmer, Martin the Master Gardener | 38 | 43 | 90/240 | 3 | – |  |
| [Guard](https://oldschool.runescape.wiki/w/Guard) | Guard | 40 | 46.8 | 50/240 | 2 | 30 |  |
| [Fremennik citizen](https://oldschool.runescape.wiki/w/Fremennik_citizen) | Agnar, Borrokar, Freidir and 6 more | 45 | 65 | 50/240* | 2 | 40 | The Fremennik Trials |
| [Wealthy citizen](https://oldschool.runescape.wiki/w/Wealthy_citizen) | Wealthy citizen | 50 | 96 | 35/200 | 3 | 85 |  |
| [Bandit](https://oldschool.runescape.wiki/w/Bandit_(Bandit_Camp)) | Bandit | 53 | 79.4 | 50/240 | 3 | 30 |  |
| [Knight](https://oldschool.runescape.wiki/w/Knight_of_Ardougne) | Knight of Ardougne | 55 | 84.3 | 50/240 | 3 | 50 |  |
| [Knight](https://oldschool.runescape.wiki/w/Knight_of_Varlamore) | Knight of Varlamore | 55 | 84.3 | 50/240* | 3 | 50 | Children of the Sun |
| [Pirate](https://oldschool.runescape.wiki/w/Pirate_(Thieving)) | Pirate | 60 | 72 | 50/240* | 3 | 20 |  |
| [Menaphite thug](https://oldschool.runescape.wiki/w/Menaphite_Thug) | Menaphite Thug | 65 | 137.5 | 50/160 | 5 | 60 |  |
| [Watchman](https://oldschool.runescape.wiki/w/Watchman) | Watchman | 65 | 137.5 | 15/160 | 3 | 60 |  |
| [Paladin](https://oldschool.runescape.wiki/w/Paladin) | Paladin | 70 | 131.8 | 40/170 | 3 | 80 |  |
| [Gnome](https://oldschool.runescape.wiki/w/Gnome) | Gnome, Gnome woman, Gnome child | 75 | 133.3 | 43/175 | 1 | 300 |  |
| [Hero](https://oldschool.runescape.wiki/w/Hero) | Hero | 80 | 163.3 | 39/160 | 3 | 200–300 |  |
| [Vyre](https://oldschool.runescape.wiki/w/Vyre_(Thieving)) | Caninelle Draynar, Carnivus Belamorta, Diphylla Bechstein and 27 more | 82 | 306.9 | 8/128 | 5 | 230–315 | Sins of the Father |
| [Elf](https://oldschool.runescape.wiki/w/Elf_(Thieving)) | Arvel, Goreu, Kelyn, Mawrth | 85 | 353.3 | 6/100 | 5 | 280–350 | Mourning's End Part I |
| [Elf](https://oldschool.runescape.wiki/w/Elf_(Thieving)) | Anaire, Aranwe, Aredhel and 46 more | 85 | 353.3 | 6/100 | 5 | 280–350 | Song of the Elves |
| [TzHaar-Hur](https://oldschool.runescape.wiki/w/TzHaar-Hur) | TzHaar-Hur | 90 | 103.4 | -200/200 | 4 | – | Fire cape |

## How a pickpocket plays out

Lines below are spam messages unless an item says otherwise (rsprox captures 335, 338, 339, 691, 2601, 3059 and the Leagues and Grid Master recordings).

1. **The click tick:** the checks run, the attempt message is sent ("You attempt to pick the man's pocket.") and the two-tick cooldown starts. The checks are the level, the requirement, the stun, combat, the coin pouch limit and inventory space. At the limit, "You need to empty your coin pouches before you can continue pickpocketing." comes with sound 2277 `pillory_wrong` ([`a79a51ca` t9356](https://rsprox.com/recordings/a79a51ca2e3140cba24fc316d0111fa0/?from=9354&to=9358#t9356), normal world 488). In combat it is refused with "You can't pickpocket during combat.", a game message ([`3bff7d1d` t2202](https://rsprox.com/recordings/3bff7d1d321e45c3ad668aed1297a52e/?from=2199&to=2206#t2202), normal world 409). For three ticks after the player's own attack, until something hits them, the click does nothing: no line and no attempt (rsprox 241/911456 ticks 2199-2202, 241/900064 ticks 246-250; what live does after that with no hit is not recorded).
2. **The outcome tick, either way:** the player stops tracking the NPC and faces the tile it stood on, so a walking NPC isn't followed round.
3. **The next tick, on success:** the pickpocket animation (881), the loot, "You pick the man's pocket.", the loot's own lines, the pickpocket sound (2581) and the experience. The loot's lines, as captured:
   - the Master Farmer counts his seeds: "You steal 3 potato seeds.", "You steal 1 redberry bush seed.", "You steal 6 Krandorian hop seeds." (335, 338; bush and hop seeds are named as their gamevals, not their item names);
   - H.A.M. members name each item: "You steal a bronze dagger.", "You steal some thread.", "You steal a piece of cow hide.", "You steal a herb.", and "You steal a coin pouch." for their coins (1723, 3275). Coal says "You steal some coal.", the H.A.M. storeroom guards' recorded line for the same item (a 2021 YouTube video, https://www.youtube.com/watch?v=HTsAXRUkAhU at 10:21);
   - any clue scroll: "You steal a clue scroll." (1102, 1104, 1105, 1723, 3273, 3275);
   - other targets' loot, a man's coin pouch included, has no line.
4. **The next ticks, on failure** (from an rsprox capture of a hero, 2026-10-05):
   - **The next tick:** "You fail to pick the man's pocket." and the NPC's line ("What do you think you're doing?"), with no pickpocket animation.
   - **A tick later:** the NPC turns and strikes (its attack animation). The player blocks under the stunned_thieving graphic (245, height 124), the stun sound (2727) plays, and the 9-tick stun starts. Pickpocketing is blocked for 8 of those ticks, and no new attempt can start before the stun lands. Food and potions can still be consumed during a pickpocket stun (non-pickpocket stuns still block both). Eating food during the stun — or while an extended pickpocket lock is still running — extends the pickpocket lock by the food's attack delay (+3 ticks for ordinary food, +2 for combo foods such as karambwan) without extending the 9-tick movement stun; potions add no delay (Wiki: [Thieving#Pickpocketing](https://oldschool.runescape.wiki/w/Thieving#Pickpocketing); public rev 243 recordings [`88f5bed6`](https://rsprox.com/recordings/88f5bed60aaa4957a9c791222d295ebc/?from=8169&to=8187#t8171) t8171–8185, [`10eb95ac`](https://rsprox.com/recordings/10eb95ac21cf4770966d462ce7ec801b/?from=27231&to=27249#t27233) t27233–27247, [`7d8eb76c`](https://rsprox.com/recordings/7d8eb76c9c534e6ba504d8aec05a8139/?from=24848&to=24864#t24849) t24849–24863 for single and double bites; local capture `20261231T172218-f20d3d7` t59–72 for food and t86–97 for potions).
   - **A tick after that:** "You've been stunned!" and the target's stun damage.
5. **Success chance:** the Wiki's interpolation, `(floor(low × (99 − level) / 98 + high × (level − 1) / 98 + 0.5) + 1) / 256`. Each bonus scales low and high first, rounded down.
6. **Loot**, from the data file:
   - every `always` item;
   - then each `first` roll in order (clue scrolls, the Prifddinas crystal shard and enhanced crystal teleport seed, the vyre blood shard), where a hit replaces the table;
   - then one weighted `table` roll.

   Coins are given as the target's coin pouch.
7. **Clue scrolls:** a clue is a scroll box once X Marks the Spot is complete (or a league's passive makes every clue one). Rolling a tier the player can hold no more of, carried and banked together, gives nothing (the shared clue cap, `treasure-trails:can-receive`).
8. **Master Farmer:** its herb seeds follow Farming level, as in the Wiki's calculator. Herb seeds are 48/1000 of its loot. Within that, ranarr, snapdragon and torstol share `(6 + min(85, Farming)) / 1000`, and guam gets 0.401 minus that.
9. **Digsite workman:** "Steal-from" rather than "Pickpocket". After The Dig Site, coins are 4/11 and the animal skull no longer drops. His lines are game messages that trail off: "You attempt to pick the workman's pocket...", "You pick the workman's pocket...", then "You find a specimen brush." (3228), "You steal some rope." or "You steal a bucket." (90), "You steal some money.", "You steal a pair of leather gloves." and "You steal a spade.". The animal skull comes in a box with its item, "You steal an animal skull.", which The Dig Site sends (`plugins/quests/digsite/Finds.DigSite.js`; [f363cd11](https://rsprox.com/recordings/f363cd11ee854661922f75cc57ffddb4/?from=1166&to=1297) ticks 1166-1297). That skull is the quest's: a player who has been moved away or is teleporting, or has another chat open, when the attempt resolves gets none (ours: no public recording shows it).
10. **Desert Phoenix:** "Grab-feather" rather than "Pickpocket"; it always gives one phoenix feather and 26 XP (Wiki: Desert Phoenix), never doubled by the rogue outfit, and no loot tracker entry (no script 7192 in rsprox recordings 3168 and local 1001607). Its lines are game messages: "You attempt to grab the phoenix's tail-feather." on arrival, then a tick later "You grab a tail-feather." with animation 881 and sound 2581 (1001607 tick 16731, 3168 ticks 212/510/514/519). While a feather is carried or banked the grab is refused at once with "You already have a phoenix tail-feather." (3168 ticks 434-439, 1001607 tick 16733; a dropped feather allows another grab, 3168 ticks 513/514). A failure (3168 tick 524, at 99 Thieving) sends "You fail to grab the feather.", sound 832 and the phoenix's "Squawk!"; a tick later the phoenix strikes (seq 6811, firebird_update_attack) and the player blocks under the stun graphic, with "You've been stunned!", sound 2727 and 1 damage on that same tick, not one tick after as on a hero. Ours: the success chart (the page has none, so the Warrior's), the level refusal line, the Rocky rate (the Warrior's), and 1 as the fixed stun damage from the one captured failure. The feather completes the Desert Diary's medium task (Desert.AchievementDiaries.js), as in 1001607 tick 16732.
11. **Names in the lines** (`messageName` and `messageNames` in the data file): "the Master Farmer", "Martin" for Martin the Master Gardener (95), "the man" and "the woman" for the two H.A.M. members (2540, 2541), "the Menaphite" for the thug and "the Bandit" in the Bandit Camp (1757, 1788, 1858). Varlamore's citizens and tourists are "the man" or "the woman", never "the citizen" (1098: varlamore_citizen_rich_m_4, varlamore_citizen_rich_f_2, varlamore_tourist_m_1; 1102: varlamore_citizen_normal_f_4, aldarin_citizen_normal_m_2). `messageNamesByGameval` picks it from the NPC's gameval (`_m_` or `_f_`); Salvagers follow the same rule (Ours: never captured). The Tourist and Salvager Wiki pages give the Man's values: level 1, 8 XP, 180/240, 3 coins. So do the pages of Hengel and Anja (Rimmington), the Drunken man (the Rising Sun Inn, Falador), and Cuffs, Narf, Rusty and Jeff (north of Falador), except the success chart: they have none, so they use the Man's (Ours). No capture shows how the lines name them: they are "the man", and Anja "the woman", as the cache files them in the Man and Woman NPC categories (266 and 492; Ours).
12. **Tower of Life builders:** 'Black-eye', 'Gummy', 'No fingers' and 'The Guns' always give a triangle sandwich and 8 XP, and the rogue outfit never doubles it (Wiki: 'Black-eye', 'Gummy', 'The Guns', 'No fingers', Triangle sandwich). Transcript:Tower of Life names a builder "the man" in the lines. While his boots are due (none owned, and during Tower of Life only once he has refused them), 'No fingers' gives those instead, one time in four whatever the level or gear (Wiki: 'No fingers', citing Mod Ash; `fixedChance`, set by `plugins/quests/quests/TowerOfLife.Quest.js`). A failure plays as in Bandit-HaxUnit's local rsprox recording 1002189 (revision 242, 'No fingers' during the quest, ticks 7423-7426): the attempt and fail lines are game messages, the builder says "Oi, mate, easy with them itchy fingers!", and a tick later the block, the stun graphic, sound 2727 and "You've been stunned!" land together, with no strike and no damage. Ours: the success line "You pick the man's pocket." (a game message, as the boots line is in 1002189 and 1002285), the other builders failing as 'No fingers' does, and the Rocky rate (the Man's; the Rocky page does not list the builders).
13. **Digsite student:** after The Dig Site the female student always gives a teddy and no XP (Wiki: Student, Teddy). As rsprox 3228 (revision 232) shows: no attempt line; a tick after the player arrives, itdigsiteteddy (varbit 2559) is set to 1, then "You pick the student's pocket..." (spam), animation 881, the teddy and sound 2581, with no loot tracker entry (tick 2865). With a teddy carried, a tick after the player arrives a message box says "You already have one of those.", with no animation or sound (tick 3024). Ours: the fail and catch lines, a banked teddy refuses the same way, the box comes before the full-inventory refusal, the rogue outfit never doubles the teddy, the quest refusal before The Dig Site, the stun damage (1) and the Rocky rate (the Warrior's).
14. **Movario:** in Dorgesh-Kaan, where he shows while wgs_movario_vis (varbit 10809) is 1 (after Temple of Ikov, until While Guthix Sleeps sends you to the Fight Arena), Movario always gives a pendant of Lucien and no XP (Wiki: Movario: level 42, 88/240). As rsprox 1843 (revision 227) shows: on arrival "You attempt to pick the dark wizard's pocket." (spam), a tick later "You pick the dark wizard's pocket.", animation 881, the pendant and sound 2581 (ticks 5110-5111). With a pendant carried, the attempt line is followed by "The dark wizard's pockets are empty." (a 2020 video of the elite Lumbridge & Draynor diary task, https://www.youtube.com/watch?v=xpN9W7UF-VY at 2:26: the two lines show 0.23 s apart, and the success's two lines, a tick apart in 1843, 0.33 s apart, so the refusal comes on the outcome tick: `owned.later`; the player crouches as in the success at 2:23.6, the pickpocket animation; a 2019 guide, https://www.youtube.com/watch?v=_j2RE0lnb04 at about 7:00, shows the same lines). A pendant in the bank or inventory (Wiki: Lumbridge & Draynor Diary, oldid 314213, 2015) or worn ("in your possession", Wiki: Movario, oldid 1365943) counts. The refusal replaces a success, and a failure still fails (Wiki: Movario, oldid 1365943: "you can still successfully check the contents of his pockets"). On a failure his bodyguard Darve strikes for 1 damage (Wiki: Darve; RS Wiki: Darve, oldid 396078, 2008, the sentence the OSRS page was copied from: "hits you for 1 damage"; `catcher`). Ours: the refusal is spam, as its attempt line is, with no sound, as the Digsite student's captured refusal has none; a full inventory still refuses, as nothing is added to the inventory; the rogue outfit never doubles the pendant, as a second one isn't meant to be had (Movario refuses while one is owned) and the Wiki notes that some items are unaffected (Rogue equipment, oldid 15361540); no loot tracker entry, as the closest captured case, the Digsite student's pickpocket (one quest item, no XP, refused when owned), sends none (rsprox 3228); nobody says anything on a failure (`catchLine` false), as no source gives Darve or Movario a line; Darve's strike animation is the server's default, 422, as the cache gives him none; and Darve catches the player as a stall guard catches a thief, as the Wiki says only that he hits the player: when he is within 5 tiles of the player and can see them (rsprox 1554 tick 1128 and 1098 tick 14190; line of sight, Wiki: Thieving, stalls, which Movario doesn't block, osrs-docs: Entity collision), he walks over a tile a tick from the tick after the failure, stepping as the engine's NPC pursuit does, and strikes on the tick he arrives; a blocked step waits, and a guard that never arrives never strikes (rsprox 1104 tick 10620, 1102 tick 17789); he gives up once the player is out of his reach or sight, the same reach and sight a catch starts from, and once the player is moved or begins a teleport (17); he walks up to one thief at a time, and a new failure takes him over when every step towards the last is blocked, so a thief he can't reach doesn't shield the others; with no Darve in reach, nobody strikes, as no guard does when none sees the thief. No Rocky chance: Rocky's page doesn't list him.

15. **H.A.M. storeroom guards:** the five guards below the H.A.M. Hideout (4522-4526, claimed by id from the generic Guard) after the player is caught there in Death to the Dorgeshuun. Wiki (Guard (H.A.M. Storerooms), H.A.M. Storerooms and its older revision 14830065): level 20, 22.2 XP, 1–3 damage on a failure, no ejection from the hideout on a failure and a table of each H.A.M. key 1/10, the rest the guard page's table of the H.A.M. member's items, with the member's coin pouch at 45/500 and an easy clue at 6/500 (rolled first as a `first` roll, the rest out of what it leaves: x/494). Three YouTube videos record the lines (2021 https://www.youtube.com/watch?v=HTsAXRUkAhU, 2023 https://www.youtube.com/watch?v=m8FpSbzquxo and 2026 https://www.youtube.com/watch?v=DV69LjVXl60): they name "the HAM guard" (`messageName`: "You attempt to pick the HAM guard's pocket.", "You pick the HAM guard's pocket.", "You fail to pick the HAM guard's pocket.") and the keys have their own, ending in "!" and sent as game messages (`channel` on the loot entry; the 2023 video's chat with its Game filter on "Filtered" at 1:44): "You steal a bronze key!", "You steal an iron key!", "You steal a silver key!" and "You steal a steel key!"; the rest of the loot keeps its lines ("You steal a bronze pickaxe.", "You steal some thread." and "You steal some coal." at 10:21 in the 2021 video), as spam. A guard a player fails to pickpocket finishes its round to its spawn tile, stands there and attacks nobody, until it respawns or a Talk-to's dialogue ends (`thieving:failure` carries the NPC; `plugins/quests/deathtothedorgeshuun/Storeroom.DeathToTheDorgeshuun.js`). Ours: the H.A.M. member's chart, as the guard's page has none and its table holds the member's items, with keys added; and the Rocky rate (the member's). Not covered: "The HAM guard is busy being robbed at the moment." (2021 video at 4:37), as pickpocketing has no such refusal for a target someone else is robbing.
16. **Attempts that repeat themselves** (the league relics, a Deadman Nimbleness charm, a distracted Wealthy citizen): one every two ticks, until another click. A second Pickpocket click on the same NPC doesn't end them: in rsprox 1104 (Larcenist) a click on the tick an attempt succeeds (13967, 34163) is followed by the next attempt a tick later. The click never adds an attempt or shortens the wait.
17. **A player taken away:** nothing comes of an attempt whose player has been moved or teleported, or has begun a teleport, before it ends: no roll, line, loot, experience, event or stun. A failure's blow misses such a player too, and Darve (14), who has to walk up to strike, lets them go from the failure on; once the blow has landed, its message and damage follow. The lost attempt adds no wait to the click cooldown of two ticks. A death ends both. Walking off changes nothing, nor does the NPC wandering off: the attempt resolves, and the stun lands. So it does on live, which also holds the player on the spot from the attempt to the blow: a walk clicked with the attempt ([`3bff7d1d` t1831-1834](https://rsprox.com/recordings/3bff7d1d321e45c3ad668aed1297a52e/?from=1831&to=1834#t1831)) or on the outcome's tick (t1608-1611) moves nobody and stops nothing. Not covered: that hold; here the player walks while the attempt resolves. Ours: no public recording found shows a teleport, a death or a forced move in between.

## Equipment and effects

- **Gloves of silence:** ×1.05 success. They wear out after 62 failed pickpockets, which are counted on the player.
- **Thieving cape** (or a max cape): ×1.1 success, multiplied with the gloves.
- **Rogue equipment:** 15% double loot per piece; the full set of 5 always doubles. Doubled loot sends "Your rogue clothing allows you to steal twice as much loot!" ([recorded](https://rsprox.com/recordings/669231df71e54e08b040dac9666a414d/?from=7030&to=7032#t7031)). A doubled coin pouch gives one pouch plus that pouch's coins (the lowest of a range). Clue scrolls are never doubled.
- **Shadow Veil:** a 15% chance to avoid the stun, rolled first.
- **Dodgy necklace:** a 25% chance to avoid the stun and damage. It has 10 charges, stored on the player; the last one crumbles it.
- **Coin pouches:** Open-all says "You open all of the pouches and receive a total of N coins." as a spam message with synth 2115, even for a single pouch (2601, 3059 and others). Open (one pouch) isn't captured and keeps "You open the pouch and find N coins.". A stack of 28 of one kind blocks pickpocketing until the pouches are opened; the Ardougne Diary raises that to 56 (Medium), 84 (Hard) and 140 (Elite), see [diary-rewards.md](diary-rewards.md#ardougne-pickpocketing). With a full inventory, a coins-only target can still be pickpocketed while its pouch stack has room.

## Digsite workman success timing

Rsprox recording **3228**, decoded against revision **232**, shows the workman attempt at tick **1988** and its successful outcome at **1991**, three tick intervals later. Success animation 881 and the specimen-brush line accompany the outcome. The decoder emitted ByteBuf leak diagnostics. This observation covers a successful attempt; it does not establish failure timing, the minimum repeat cadence or relic-specific repeats.

Successful workman rewards now resolve on the third task tick. Other targets retain their ordinary outcome delay. A delayed completion only clears or repeats the interaction it owns, so an older workman task cannot clear a newer accepted interaction. The existing click cooldown and failure timing are unchanged.

At revision `679a09dac94fc863c620be90657e479e0424c730` with cache `osrs-242_2026-11-03`, the native build/cache run passed **35/35** `thieving-pickpocket.test.cjs` tests and **1/1** `thieving-workman-timing-native.test.cjs` test. From a built server with that cache installed, run `node --test --test-concurrency=1 tests/thieving-pickpocket.test.cjs` and `node --test --test-concurrency=1 tests/thieving-workman-timing-native.test.cjs`. The native fixture uses registered NPC handlers, seeded adjacent actors, deterministic randomness and manual task ticks. It checks no reward on ticks one/two, one reward and 10.4 XP on tick three, no duplicate reward, level refusal and the next ordinary Man pickpocket. It does not test natural walking, a rendered client, workman message-versus-inventory order, failure timing or relic repeat cadence. Overlapping-interaction and unavailable-actor controls are mocked unit tests.

The earlier cache-241 comparison used the same native fixture: baseline `42bdbf131bb5f5321cfed8a5414cfbd2e1c3ba17` failed at the first-tick no-XP assertion; later assertions were unreached. Fixed `22f0c8a3e67ed5a6b21255948fea4f13cae684d5` passed the then-current 30 unit tests and one native test. That comparison is causal timing evidence on cache 241; the later 679a run establishes the scoped cache-242 integration result.

## Requirements

Quest requirements are checked with the `quest:is-complete` event, falling back to the quest's stage attribute. A quest that isn't in the game yet counts as not completed, so its targets stay locked until it's added:
- Death to the Dorgeshuun (cave goblins)
- Children of the Sun (Knights of Varlamore)
- Sins of the Father (vyres)
- Mourning's End Part I (Lletya elves)
- Song of the Elves (Prifddinas elves)

The H.A.M. storeroom guards need Death to the Dorgeshuun's capture in the storerooms done, which the quest checks through `thieving:pickpocket-target`; before it the click is left unanswered. Ours: the quest's internal stage 6, the stage of the capture, as the Wiki's "progressed at least halfway" (H.A.M. Hideout) names no step and the transcript puts the storeroom guards' dialogue after the capture.

TzHaar-Hur need a fire or infernal cape (including their max-cape versions), worn or carried. That's the Wiki's requirement for entering Mor Ul Rek, which has no entrance check here.

## Blackjacking

Sources: [Blackjack](https://oldschool.runescape.wiki/w/Blackjack?action=raw), [Thieving training](https://oldschool.runescape.wiki/w/Thieving_training?action=raw), [Pollnivnian bandits](https://oldschool.runescape.wiki/w/Bandit_(Pollnivneach)?action=raw), [Menaphite Thug](https://oldschool.runescape.wiki/w/Menaphite_Thug?action=raw), and [Coin pouch](https://oldschool.runescape.wiki/w/Coin_pouch?action=raw). The Blackjacking page redirects to Thieving training.

- Lure and Knock-Out require learning the technique during The Feud (stage 9), an equipped blackjack, and 45/55/65 Thieving for bearded bandits/unbearded bandits/thugs. Lure makes the target follow, allowing the player to take it behind a closed door.
- The cache's bearded bandits are 736/737 (65 XP); unbearded bandits are 734/735 (84.3 XP). The Feud keeps the unlocked NPC transforms after completion, so the client still offers Lure and Knock-Out after relogging.
- Knock-Out is refused during combat or when another blackjacking target can see the player. The Wiki does not require standing behind the target.
- All blackjacks and target types use the Blackjack page's chart: low 80, high 240, interpolated by Thieving level. Its cited Jagex explanation explicitly says the rate is independent of target type. The Menaphite Thug subpage instead lists low 78; the main Blackjack page wins here.
- Success gives 10 Thieving XP and holds the NPC unconscious for six ticks, with two guaranteed pickpockets. Those reuse the normal pickpocket cooldown, loot, rogue equipment, XP and pet path, using the bending animation and direct coins. A full inventory permits them if coins already have a stack; the coin-pouch cap does not stop them.
- Captured knock-out (1788, 1858, Leagues V): the swing is `human_blunt_pound` with synth 1842; a tick later "You smack the bandit over the head and render them unconscious." (spam), the target says "Zzzzzz" and plays `human_unconscious`. It wakes with "Arghh my head." and `human_ready`. A failed swing says "Your blow only glances off the bandit's head." (spam) and the target "I'll kill you for that!", and strikes a tick later. An unconscious target answers a second knock-out with "I can't do that. They're unconscious."
- Failure makes the NPC aggressive a tick later. A quick retry or pickpocket cancels that pending aggression, including a pickpocket with a full inventory. An attempt with a different weapon stops the target attacking, matching the documented reset method.
- Awake bandits give coin pouches (40/50 coins); thugs give 60. The Wiki has no awake Pollnivnian success chart, so those two targets follow this module's established estimated-chart policy using the awake thug's 50/160 chart. Their stun damage is also estimated from the thug. These awake-only values need an OSRS capture before claiming exact parity.
- The Wiki guarantees two pickpockets but gives no exact knockout/failure/lure tick counts. The six-tick unconscious window and ten-tick lure window are implementation timings needing a capture; no other RSPS was used. The capture shows the failed swing's strike landing as a stun (`stunned_thieving`) with 4 damage; its length isn't captured, so the target attacks normally instead.

## Dorgesh-Kaan rich chests

`plugins/skills/thieving/DorgeshKaanChests.Thieving.js`; tests in `server/tests/thieving-dorgesh-rich-chest.test.cjs`.

From the Wiki ([Chest (Dorgesh-Kaan Rich)](https://oldschool.runescape.wiki/w/Chest_(Dorgesh-Kaan_Rich))): 78 Thieving and a
lockpick (or a hair clip), 650 experience a loot, the loot back after 300 seconds, one roll of 15 equal rows (uncut sapphire,
emerald, ruby, diamond, opal, jade and red topaz, bullseye lantern, mining helmet, frog-leather chaps and body, iron bar, cave
goblin wire, light orb, empty light orb), two cave goblin wire with the elite Lumbridge & Draynor Diary. A loot completes the
elite task "Steal from a Dorgesh-Kaan rich chest."

From the rsprox.net captures, ticks from the player's arrival beside the chest (recording 1843, rev 227, Leagues V, ticks
4870-4877; recording 3197, rev 232, two other players' loots):

| Tick | Response |
| ---: | --- |
| 0 | face the chest, sound 2419, "You attempt to pick the lock." and "You manage to pick the lock." (spam) |
| 1 | varbit `busy` 1 |
| 2 | "You open the chest." (spam), sound 52 |
| 4 | `human_lockedchest`, "You find treasure inside!" (spam), the chest open (`dorgesh_rich_chest_open`) for everyone, the loot, the XP (10,400 at Leagues' 16x), the diary task |
| 7 | the chest closed and empty (`dorgesh_rich_chest_closed_empty`), `busy` 0 |
| 506 | the chest full again (499 ticks after it emptied, both chests in 3197) |

Ours: the level, lockpick and full-inventory refusals; an attempt cut short (moving, dying, the chest emptied by someone else
before tick 4) gives nothing; with one free slot, the second of the elite pair of wire lands under the player. Open, and Pick-lock on an empty chest, aren't captured and aren't answered.

## Dorgesh-Kaan average chests

The same module; tests in `server/tests/thieving-dorgesh-average-chest.test.cjs`.

From the Wiki ([Chest (Dorgesh-Kaan Average)](https://oldschool.runescape.wiki/w/Chest_(Dorgesh-Kaan_Average))): 52 Thieving and a
lockpick, 200 experience a loot, the loot back after 90 seconds, 17 chests over the three floors. Three tables:

- normal chests: coins 1-250 (3/7), oil lantern, bullseye lantern, mining helmet, cave goblin wire (1/7 each);
- Zanik's two chests (cache tiles 2743,5350,2 and 2746,5350,2): 23 rows of 1/23 (easy clue scroll, rope, mining helmet, frog-leather
  body and chaps, oil and bullseye lanterns, newcomer map, bone bolts 1-89, Dorgeshuun crossbow, bone dagger, hammer, big bones,
  the seven H.A.M. pieces, spade, bucket, cave goblin wire); the clue row is coins 1-250 when the player can't take another easy clue;
- Oldak's chest (2706,5364,2): 20 rows of 1/20 (air, mind, water, earth, fire and body runes 10-19, cosmic, chaos and law 5-9, nature and
  death 2-4, Dorgesh-kaan sphere, unpowered orb, cave goblin wire, empty light orb, light orb, air, water, earth and fire talismans).

Cave goblin wire is two with the elite Lumbridge & Draynor Diary in every table. The Wiki's map draws the second floor 128 tiles
north-east of the cache placements.

From the user's local rsprox recordings (rev 227, Leagues V): 1000195-1000215, 29 loots of the ground-floor chests, show the rich
chest's timeline with `dorgesh_average_chest_open` at tick 4 and `dorgesh_average_chest_closed_empty` 3 ticks later, 2,400 XP at
Leagues' 12x, and the chest full again 149 ticks after it emptied (1000195 ticks 17138 -> 17287). Pick-lock on an emptied chest is
"It looks like this chest has already been looted." (1000195 tick 17141); Open on a full chest is sound 2402 and "This chest is
locked." (1000210 tick 38; answered in 1 of 7 Open clicks, the other six look cut short by the next click); too low a level (1000416 tick 11095, 41 Thieving) is "You attempt to pick the lock." (spam) and a message
box "You are not a high enough level to pick this lock.", with no sound.

Ours: the lockpick and full-inventory refusals (the rich chest's, a hair clip included), the level being the unboosted one, amounts in a range being
uniform, and Open on an emptied chest not being answered.

## Dorgesh-Kaan's wire machine

`plugins/skills/thieving/WireMachine.Thieving.js`: Grab on the wire (loc `dorgesh_wire_machine_spool` 22730, 2716,5274).

From the Wiki (Wire machine, revision 15410406): 44 Thieving, one cave goblin wire, or two with the elite Lumbridge & Draynor
Diary, and 22 experience; the success chart 50 at level 1 and 250 at 99 (54% at 44, 98% at 99); the wire back after 8 ticks,
"a total of 10 ticks per wire stolen", so a grab takes one tick; a failure costs 5 hitpoints and can kill. The stun is the 4
seconds of Cave goblin wire, revision 15430162. The wire is gone for everybody while it is away (`dorgesh_wire_machine_spool_empty`
22731).

Ours, as I found no grab on rsprox.net or rsprox.com (searched by object number, item and words): animation 832, the stalls' line for the
level, "You haven't got room to hold that.", "You catch your hand in the mechanism." with pickpocketing's stun sound and graphic,
4 seconds as 7 ticks, and no line for a success. The machine's other parts don't move.

## Isle of Souls Dungeon chest

`plugins/skills/thieving/SoulChest.Thieving.js`; tests in `server/tests/thieving-soul-chest.test.cjs`.

From the Wiki ([Chest (Isle of Souls Dungeon)](https://oldschool.runescape.wiki/w/Chest_(Isle_of_Souls_Dungeon))): 28 Thieving,
150 experience per loot, the unlock roll -23/153 out of 256 (+26 to both with a lockpick, Mod Ash), a 1 in 6 trap on a
failed roll, and the 20-row loot table (out of 200, the dark key 1/200, a medium clue 2/200).

From the rsprox.net captures (recordings 91, 92, 95 and 1842, rev 227, Leagues V: 476 attempts: 173 unlocks, 303 fails, 55 traps), ticks from
the click on an adjacent chest:

| Tick | Unlocked | Failed | Trapped |
| ---: | --- | --- | --- |
| 0 | `human_lockedchest`, sound 1243, "You attempt to picklock the chest." | same | same |
| 1 | varbit `busy` 1 | same | same |
| 2 | `human_openchest` and sound 52 (delay 10), "You manage to unlock the chest." | sound 2402, "You fail to picklock the chest.", `busy` 0 | as failed (no `busy` 0), plus `human_castteleport`, `teleport_casting` (height 92), area sound 200 |
| 3 | "You steal some loot from the chest.", the loot, the XP, the chest open | | |
| 4 | sound 51 (delay 15) | | "You have activated a trap on the chest." |
| 5 | the chest closed, `busy` 0 | | `busy` 0, teleport to a random walkable tile of 2321-2327, 2930-2936 (the 55 landings, on 33 tiles, all fall in it; 2321,2930 and 2321,2931 are blocked) |

The Thieving XP on the loot tick is 2,400, which is 150 at Leagues' 16x. Another player's loot can open the chest during
an attempt without stopping it (91, 95). Every line is spam.

Ours: a loot that does not fit is not given, though the XP is (the Wiki only says nothing comes with one free slot and
two unstackable items); a medium clue the player cannot hold gives nothing; the level refusal is the stalls' line.

## Dark Chest

`plugins/skills/thieving/DarkChest.Thieving.js`; tests in `server/tests/thieving-dark-chest.test.cjs`.

The four Dark Chests (loc `sw_dungeon_key_chest_closed`, open `sw_dungeon_key_chest_open`) are in the Crumbling Tower
basement, 1928-1930, 9446-9449. From the Wiki ([Dark Chest](https://oldschool.runescape.wiki/w/Dark_Chest)): Open needs
a dark key and 28 Thieving ("You need a Thieving level of 28 to be able to open this chest."), uses the key, gives 1,500
Thieving experience and one loot (three 1/600 pre-rolls, then the 26-row table out of 600; herbs, leathers and bones
noted), and the chest slams shut for up to 10 damage.

From the rsprox.net captures (recording 1842 and local 1000195, rev 227, Leagues V: 4 opens), ticks from the click on an
adjacent chest:

| Tick | Response |
| ---: | --- |
| 0 | `human_openchest` and sound 52 (both delay 10), "You use a key to unlock the chest.", varbit `busy` 1 |
| 1 | "You steal some loot from the chest.", the key gone, the loot, the XP (24,000: 1,500 at Leagues' 16x), the chest open |
| 2 | sound 51 (delay 15) |
| 3 | "The chest slams shut on your hands.", a hit (6, 8, 9, 9) in the player's own hurt voice (518, 520; delay 20), the chest closed, `busy` 0 |

Every line is spam.

Ours: without a key the click gets the server's "Nothing interesting happens."; with no free slot the dungeon chest's
"You don't have enough inventory space to take anything from the chest." (local 1000195) comes before the key is used;
a pre-roll that hits replaces the main roll; the slam is 1 to 10, even. The chest's Check option is not handled: no
capture or Wiki line shows it.

## Lock-picking doors and chests (#5744)

Reported: Lock-pick did nothing at the Wilderness pirates' hideout and magic axe hut doors, and Picklock did nothing at Aldarin's chests. All were cache locs with the option and no handler. Doors: `plugins/skills/thieving/LockedDoors.Thieving.js`, tests `server/tests/thieving-locked-doors.test.cjs`. Chests: `plugins/skills/thieving/PicklockChests.Thieving.js`, tests `server/tests/thieving-picklock-chests.test.cjs`.

### Doors

| Door | Loc | Thieving | XP | Lockpick |
| --- | --- | --- | --- | --- |
| [Magic axe hut](https://oldschool.runescape.wiki/w/Door_(Magic_axe_hut)) (3190,3957 and 3191,3963) | 11726 | 32 | 22.5 | yes |
| [Pirates' Hideout](https://oldschool.runescape.wiki/w/Door_(Pirates%27_Hideout)) (3038,3956, 3041,3959, 3044,3956) | 11727 | 39 | 35 | yes |
| [East Ardougne house](https://oldschool.runescape.wiki/w/Door_(East_Ardougne)), north wall (2674,3305) | 11719 | 1 | 3.8 | no |
| East Ardougne house, south wall (2674,3304) | 11720 | 16 | 15 | no |
| [Chaos Druid Tower](https://oldschool.runescape.wiki/w/Door_(Chaos_Druid_Tower)) (2565,3356) | 11723 | 46 | 37.5 | no |
| [Ardougne Sewers gate](https://oldschool.runescape.wiki/w/Gate_(Ardougne_Sewers)) (2655,9714 and 2655,9715), from the west | 11722, 11721 | 31 | 25 | no |
| [H.A.M. Storerooms](https://oldschool.runescape.wiki/w/Door_(H.A.M._Storerooms)) (2567,5192, 2567,5198, 2576,5192 and 2576,5198), from the corridors | 15759 | 23 | 3.8 | no (raises the chance) |

- **Wiki:** a failed pick is retried by clicking again; a door needs no picking from the inside (East Ardougne: it "will just open if attempted, displaying the message The door is already unlocked.", used for every door here but the H.A.M. Storerooms', below). The Chaos Druid Tower door rolls a trap first (6% of maximum Hitpoints when it goes off, certain to be disarmed from level 58), then the lock.
- **Charts** are the pages' own, as a roll out of 256 at two levels and linear between: hut 25 at level 1 and 176 at 99, hideout 13 and 88, East Ardougne south 33 and 251 (the page gives no chart for the north door, which uses the same one), Chaos Druid lock 9 and 76. They reproduce the pages' percentages (about 28.5% at 32 for the hut, 16.4% at 39 for the hideout, 15.6% at 46 for the tower).
- **Doors.plugin:** 11726, 11727 and 11723 have no open loc in the cache, so they swing in place (`SELF_OPENING_DOOR_IDS`); the East Ardougne pair opens by the existing same-model rule.
- **Ours, for the doors no recording touches:** every message but the inside one, the pick animation (`human_pickuptable`, as Pyramid Plunder and the Forthos door), the unlock resolving on the click, the current (boostable) level, and Open from outside saying "The door is locked.".
- **Ardougne Sewers gate** (rsprox capture 1625, rev 226): locked going east, towards the Rat Pits (Wiki), chart 16 at level 1 and 100 at 99. Open from the west plays synth 2402 and "The door is locked." (tick 1999). Pick-lock plays 2402, "You attempt to pick the lock." (spam) and, on the same tick, "You manage to pick the lock." with 25 XP and no animation (tick 2003). Open from the east says "You go through the door." (spam, tick 2512). Either way the clicked leaf alone swaps for inviswall 38848 and its open leaf (inacmetalgateopenr, 1574) the tile east with sound 71, the player walks across, and the leaf is back two ticks later: a pass-through gate in `Doors.plugin.js`. Ours: the north leaf (11721, never captured) opens as inacmetalgateopenl (1573) turned the other way, like the Observatory kitchen gate's pair; the failure line and the inside Pick-lock reply are the doors' ones, and a failed pick plays the same 2402 as a successful one (only a success is captured).
- **H.A.M. Storerooms** (Death to the Dorgeshuun): the Wiki's chart is 10 at level 1 and 254 at 99, or 60 and 300 with a lockpick, and a failure pays 0.5 XP. Three YouTube videos (2021 https://www.youtube.com/watch?v=HTsAXRUkAhU, 2023 https://www.youtube.com/watch?v=m8FpSbzquxo and 2026 https://www.youtube.com/watch?v=DV69LjVXl60) give the rest: from the room Open walks out with "The door opens easily from this side." (2026 at 27:29); from outside Open says "The door is locked." (2021 at 10:30); a pick resolves about five ticks after the player arrives, with "You attempt to pick the lock on the door." and "You pick the lock on the door." together, both game messages (the chat's Game filter on "Filtered" at 2:42), the door swings open, the player walks through and the door shuts about two ticks later (2023 at 2:41-2:47); in combat a pick is refused with "You can't pick the lock during combat." (2021 at 1:54). The cache has no open loc for these doors, so `Doors.plugin.js` swings each one as a pass-through gate; while it stands open, its leaf on the corridor tile answers Open and Pick-lock as the door, so the lock holds for everyone but the opener. Ours: the swing puts inviswall in the doorway and the door's own loc a quarter turned on the corridor tile with `door_open` (62), as the captured zombie-pirate door, since the video does not show the tiles; Pick-lock from the room walks out with the same line as Open, as the videos show only Open there; a pick on the swung leaf, made from beside the corridor tile, steps the player onto that tile and through the doorway a tick later (a tick after the step lands, if the door swinging open again holds it up), as a door is crossed straight through its doorway; a click or a step during the five ticks drops the pick; a fight begun during the five ticks ends the pick, as a pick refused in a fight at the click should not go through in one begun later: with auto-retaliate off it comes due in combat and is refused with the combat line, and with it on the player's attack back drops it first, with no line; and the failure line and the pick animation are the other doors'. A try from outside (Open or Pick-lock) is told to content as `thieving:locked-door`: a patrolling storeroom guard who sees it warns ("Hey! Get away from that door!") and attacks the player (Wiki: H.A.M. Storerooms; 2021 at 1:54; `plugins/quests/deathtothedorgeshuun/Storeroom.DeathToTheDorgeshuun.js`). A pick refused in combat is no try, and no guard answers it.
- **Not done:** Ross' House (40178, 13 Thieving, 15 XP, a Hitpoints loss, a Mahogany Homes bypass) and the Monkey Madness II door (28783, no Wiki page). Their pages give charts but not which side is "inside". The H.A.M. Hideout jail door has its own section below.

### Chests

The Aldarin villas' six chests (54773, open 54774), the Sailing pirate chests and the Lizardman Temple's three stone chests (34429, open 34430), all `Picklock`, none needing a lockpick:

| Chest | Thieving | XP | Unlock at the two charted levels (no lockpick) |
| --- | --- | --- | --- |
| [Aldarin Villas](https://oldschool.runescape.wiki/w/Chest_(Aldarin_Villas)) | 36 | 200 | 21.5% at 36, 59% at 99 |
| [Rusty](https://oldschool.runescape.wiki/w/Rusty_chest) (Dognose, Vatrachos) | 33 | 90 | 18.75% at 33, 60.9% at 99 |
| [Tarnished](https://oldschool.runescape.wiki/w/Tarnished_chest) (Crown Jewel, Shimmering Atoll) | 54 | 122.5 | 32.4% at 54, 60.9% at 99 |
| [Reinforced](https://oldschool.runescape.wiki/w/Reinforced_chest) (Ynysdail, Brittle Isle) | 76 | 182.5 | 46.1% at 76, 60.9% at 99 |
| [Stone chest](https://oldschool.runescape.wiki/w/Stone_chest) (Lizardman Temple) | 64 | 280 | 31.25% at 64, 60.55% at 99 |

A carried lockpick adds 25/256 to every chart (each page's with-lockpick chart sits that far above) and is never used up.

- **Capture:** rsprox recording 1105 (rev 237, Leagues) holds 108 Aldarin loots at 1350,2947, all successes. The timeline is the Isle of Souls chest's: tick 0 `human_lockedchest` (537), sound 1243, "You attempt to picklock the chest."; 2 `human_openchest` (536), sound 52, "You manage to unlock the chest."; 3 "You steal some loot from the chest.", the loot, 200 XP (2,400 at Leagues' 12x) and the open chest (54774); 4 sound 51; 5 the chest closed. Every chest here uses it. A further 24 XP (2 at 12x) a tick after the loot is unexplained.
- **Loot** is the Wiki's (Drop Rate Project): Aldarin a medium clue 1 in 90 then 60 rolls (coins 100-200/250-500/600-1,200, silver and gold bars, gems, spinach roll, blessed bone shards, eclipse red, the seed table); the pirate chests a Medallion fragment on Dognose (1 in 4, while the [medallion](medallion-of-the-deep.md) still needs it) and a clue, then 60 rolls; the temple 300 rolls (bolt tips, seeds, coins 20-260, Xerician fabric, lizardman fang, gems, a medium clue, Xeric's talisman (inert)). The pirate pages' rows add to 59, not 60; the weights are used as given.
- **Failure:** "You fail to picklock the chest." with sound 2402 (the Isle of Souls chest's; Ours). The Aldarin chest teleports a share of failures (21.1% at 36 down to 7.03% at 99) to a tile beside the nearest of the villas' three wells (cache loc 46805); the Wiki shows the well on a map only, so the destination and the cast animation (the Isle of Souls trap's) are Ours. The pirate chests' and the temple's failure teleports are not implemented: the Wiki gives their share but no destination.
- **Not done:** the Stranglewood stone chest (48766: no level, XP or loot on its page; a one-use trap teleport) and Legends' Quest's Ancient Gate (3266/3268).

### Ogre coffins

`server/plugins/skills/thieving/OgreCoffins.Thieving.js`; tests in `server/tests/thieving-ogre-coffins.test.cjs`. The closed
[Ogre coffins](https://oldschool.runescape.wiki/w/Ogre_Coffin) outside Jiggig (six, three of them behind the barricade) and in its dungeon: 6848, 6850, 6853 and 6883. The
quest's own coffin (6843) is [Zogre Flesh Eaters'](quests/zogre-flesh-eaters/README.md).

- Both need Zogre Flesh Eaters begun. Before that an Ogre guard sends the player to Grish, and a key stays in the pack.
- **Open** uses up an [Ogre coffin key](https://oldschool.runescape.wiki/w/Ogre_coffin_key) and gives no experience. Without one it shows the recorded locked-lid box.
- **Pick-lock** needs 20 Thieving as it stands, a free slot and nobody attacking. The first time it shows the sign and asks. Opening it gives 27 XP; the charts are the page's, 0 to 127 out of 256 bare-handed and 0 to 191 with a lockpick.
- **A failure** gives 0.5 XP, and drains 1 to 4 Thieving, which adds up, snaps the lockpick, or both. **Any try** may let out a spore cloud: disease from 10, less often with more Agility.
- **The guards** (865) outside come after a thief who fails. One who reaches them drops them down a chute, onto one of the page's six tiles in the dungeon. The gap between the northern and the middle coffin (2448,3038) is safe, as the page says.
- **Before the barricade is crushed** (the quest's stage 3) the dungeon's stairs lead to its inner side, which has no Climb-over yet, so a thief dropped down there needs a teleport. We found no source for what live does.
- **Loot** is two separate rolls, the bones out of 128 and everything else out of 100. What doesn't fit is lost, with the transcript's line.
- **Sources:** the page, its transcript and its clip (the lock's pose, the lid off, then the cloud). No recording of a coffin being opened, by key or by lock, was found on rsprox.net or rsprox.com.
- **Ours:**
  1. A try takes 7 ticks, as at the H.A.M. trapdoor, whose failure line this shares. That trapdoor goes on trying; here each click is one try. Another click repeats the line and leaves those 7 ticks running (that trapdoor in rsprox 3199, ticks 13131 to 13138); anything else in between, or another coffin, starts them again. There a click on the very tick a try is due costs that try (1723, ticks 8581 and 8588); here the try comes first.
  2. The spore cloud's chance: 64 in 256 at 1 Agility down to 16 in 256 at 99.
  3. The lockpick snaps on 1 failure in 5, as Ali Morrisane's caskets have it here, and half of those leave the fingers alone. The transcript has "either or both", without odds.
  4. The coffin stays open 3 ticks, and its sound is the quest coffin's.
  5. A guard notices from 10 tiles, follows for 10 ticks, and strikes with `ogre_attack`. The fall, the fade and the waking are the H.A.M. Hideout's recorded ones.
  6. The level's refusal, and the guard's words before the quest: the Wiki says only that he sends the player to Grish.
  7. Zogre bones are the "standard" ones of the transcript's line and the other three "ancestral".
  8. A key needs no level. Before the quest the guard's words are the lock's: the page says getting at the coffins "requires partial completion", but gives a refusal only for the lock.
  9. The guards walk straight at the thief. From most tiles they wander to, the coffins stop them short of the gap; from three they would get there, so none strikes a thief standing in it.
- **Not done:** the page's trick of opening an adjacent coffin at once by clicking it on the very tick the loot's box appears.

### Trapped chests

`plugins/skills/thieving/TrappedChests.Thieving.js`; tests in `server/tests/thieving-trapped-chests.test.cjs` and
`server/tests/thieving-chaos-druid-tower-chests.test.cjs`. The cache's `trapchest1` to `trapchest4`, each with Open and Search for traps:

| Chest | Loc | Thieving | XP | Loot | Locked again after | Placements |
| --- | --- | --- | --- | --- | --- | --- |
| [10 coins](https://oldschool.runescape.wiki/w/Chest_(10_coins)) | 11735 | 13 | 7.8 | 10 coins | 7 s | East Ardougne (2), the Rogues' Den, Rellekka, the magic axe hut (3), the Pirates' Hideout (2) |
| [Nature rune](https://oldschool.runescape.wiki/w/Chest_(nature_rune)) | 11736 | 28 | 25 | a nature rune and 3 coins | 15 s | East Ardougne (2), Rellekka, the Pirates' Hideout |
| [50 coins](https://oldschool.runescape.wiki/w/Chest_(50_coins)) | 11737 | 43 | 125 | 50 coins | 50 s | East Ardougne, the Mourner Tunnels, the Pirates' Hideout |
| [Blood runes](https://oldschool.runescape.wiki/w/Chest_(blood_runes)) | 11738 | 59 | 250 | 2 blood runes and 500 coins | 135 s | the Chaos Druid Tower dungeon (2) |

- **Search for traps** disarms the trap and gives the loot, with no failure and no lockpick. The blood rune chests' second trap then teleports the player to the house west of Elena in East Ardougne. **Open** sets the trap off and gives nothing.
- **Damage** by current Hitpoints: the nature rune page's floor(Hitpoints x 12 / 100) + 3 and the blood rune page's (9 x Hitpoints + 225) / 50. The two coin chests' pages only call it "substantial"; they use the nature rune chest's (Ours).
- **Times** are each chest's own page's. The Thieving page's list has shorter ones (3.5, 8, 45 and 120 seconds).
- **Capture:** none clicks these chests. The lines, ticks, animations and sounds are the Rogues' Castle chest's (rsprox recording 462, rev 233), listed in the module.
- **Ours:** the loot lines' wording, the looted chest shown as `emptytrapchest`, and the level, full-pack and empty-chest lines.

## Wealthy citizens and the street urchins

`plugins/skills/thieving/WealthyCitizens.Thieving.js`; tests in `server/tests/thieving-wealthy-citizens.test.cjs`.

From the Wiki ([Wealthy citizen](https://oldschool.runescape.wiki/w/Wealthy_citizen)): Leo (in the Bazaar), Julia (east of
it) and Aurelia (south of it) each distract a citizen at the same time, every 84 to 99 seconds. A player who saw the
distraction start pickpockets that citizen automatically and always succeeds, until the citizen is no longer distracted.
One who wasn't there (after a world hop, say) gets "Your hands are sweaty and keep dropping the items in the Citizen's
pockets." The notice is "You notice an urchin distract a wealthy citizen nearby."

From the rsprox captures (61 scenes in 18 recordings, among them 1695 and 2332 on normal worlds, 3273 on Grid Master, 1098-1108 on
Leagues VI, and local 1001312, 1001568, 1001592 and 1001794 on rev 237-242 normal worlds), ticks from the urchins' opening line:

| Tick | What happens |
| --- | --- |
| 0 | All three urchins say their opening line on the same tick. Players within 6 tiles of one get the notice (a `<col=a53fff>` game message) and synth sound 2119 with delay 30, once each. |
| 2 | The nearest Wealthy citizen faces its urchin and walks up beside it. About half of them ask "What's all the commotion about?" |
| 4, 8, 12, 16, 24, 28, 32, 36 | The urchin emotes (`emote_cry`, or the dancer's `emote_dance`/`emote_dance_spin`) and the citizen emotes (`emote_think`, or `emote_clap` for the dancer) with delay 30. |
| 20 | The urchin's second line. |
| 23 | The citizen's reply. |
| 39 | The urchin's last line. The citizen does `emote_think` without a delay. |
| 40 | The citizen stops facing the urchin, and the distraction is over. |
| 41 | "That was strange." |

The five scenes, as opening / second line / last line:

- **Injured:** "My leg! Someone please!" / "It burns like an inferno!", "Gah! It hurts!" or "I think I've broken something!" / "Woah! My leg has healed!"
- **Robbed:** "I've been robbed!" / "\*Sobbing\*" or "My parents are gonna be so mad!" / "Silly me! I had it in my pocket all along!"
- **Crying:** "\*Sobbing\*" / "I can't stop crying!", "Wahhhh!" or "\*Sobbing\*" / "Oh you really brightened up my day!"
- **Lost:** "Im so lost! Someone help!" / "I can't find my friends.", "I've lost my parents." or "I'm all alone!" / "I think I see my friends!"
- **Dancing:** "Check out these moves!" / "I could do this all day!" or "Any tips?" / "I'm all danced out!"

The citizen's reply on tick 23 comes from the same pool for every sad scene: "I hope you're okay.", "Oh gosh!",
"That's awful!", "I'll keep you company for a moment." or "What can I do?". The dancer's admirers say "Who taught
you to move like that?" or "I wish I had moves like that!". Scenes start 143 to 163 ticks apart (3273: 5759, 5902,
6047, 6190, 6353, 6510, 6656, 6805), so the clock picks 140 to 165 (the Wiki's 84-99 s). A caught Wealthy citizen
shouts "Get out of my pockets!" (8 of 8 failures).

On Leagues VI and Grid Master the relic keeps pickpocketing every 2 ticks anyway, so the captures show the automatic
cadence but not when it stops. The repeat here uses the same "thieving:done" `again` hook, and asks for the next attempt
only while the distraction lasts past it.

**The house key's dry streak.** Varbit `varlamore_thieving_house_key_drystreak` (9942) counts the successful pickpockets
since the last house key. It never goes above 40, and in the captures 6 of its resets are at 40. A success at 40
always gives the key, alone (the loot tracker lists only the key; 1104, 3273), and any key resets it to 0. It is
saved per player and sent on login. Both recordings are on Leagues VI and Grid Master worlds: the cap may differ on
normal worlds, but nothing in them points that way.

Ours: each urchin's scene has its own witnesses (watching Leo doesn't count for Aurelia's citizen); no capture
shows whether live keeps them per urchin or per world. The sweaty line is a red game message (the Wiki marks it red)
and is sent only when the click becomes an attempt. The citizen's stand tile is the free side of the urchin nearest to it. Citizens farther than 10 tiles from an
urchin aren't called. The notice radius is 6 tiles: one capture got it at 7 and two didn't. Every scene runs the full
40 ticks; 3 of the 61 captured ones ended on tick 19, and nothing shows why. A player who missed the start gets the
sweaty line and an ordinary attempt: the Wiki's "much slower" automatic pickpocketing for 15 seconds has no rate. A
clue rolled at the cap keeps the clue, and the key waits for the next success.

## The H.A.M. Hideout's concussions and jail

`skills/thieving/HamHideout.Thieving.js`, from the [H.A.M. Member](https://oldschool.runescape.wiki/w/H.A.M._Member#Getting_thrown_out) and [Door (H.A.M. Hideout Jail)](https://oldschool.runescape.wiki/w/Door_(H.A.M._Hideout_Jail)) pages and rsprox 1723 (rev 227, Leagues V; four bundle-outs, three into the jail).

- **The blow:** caught pickpocketing a H.A.M. Member in the hideout, the NPC's blow (Pickpocket's `thieving:struck`) either concusses ("You feel slightly concussed from the blow.") or the player's Agility partly avoids it ("Your agility helps you partially avoid the blow.", chart 0/254). It comes with the strike, a tick after the failure line. Each concussion counts up varbit 235 `ham_thief`, which the trapdoor's multiloc also reads. Climbing down the trapdoor, climbing the ladder out and waking up put it back to 0. A bundle-out ends early if something else moves the player first, or they die; the screen then fades back in, the overlay closes and `ham_thief` goes back to 0.
- **Bundled out:** the third concussion sends "You're beaten unconscious and bundled out of the HAM Camp." after the stun's line. Two ticks later come the backwards fall (`human_death_backwards`) and a fade out, four after that the move, and a tick later `ham_thief` 0, the fall's animation reset (all four wake-ups), the fade back in and the message box "You slowly wake up in an unknown place." The player wakes in the jail cell (3185, 9609) or outside (3186, 3211). Ours: three in four go to the jail (the recorded share; the Wiki gives no odds). The fade overlay closes two ticks after the fade in, where live closes it with the message box. The step out is a forced walk across the door's wall, where live sends a plain walk step. Not played: the area's "You leave the HAM Fanatics' Camp." on waking outside (live sends it on any way out of the hideout).
- **The jail door** (5501 at 3183, 9611, on that tile's west edge): Open says "This door seems very secure." and never opens. Pick-lock works only from inside the cell (from outside it answers as Open does, ours). The first try resolves six ticks after its line ("You attempt to pick the lock on the door." with `human_lockedchest` and sound 2402, twice), each later one seven. A failure resets the animation, plays sound 2581, numbs the fingers as the trapdoor does (−1 Thieving, 0.5 XP) and moves to the next of the Wiki's four charts (10/252, 30/273, 50/294, 70/315; 60/300 to 120/360 with a lockpick or hair clip), kept in `ham_thief`. Stepping off the lock and picking it again before the try is up carries on: its line and one 2402, no animation, the same chart, and the outcome seven ticks after the last (local 1000359, rev 227, ticks 25929-25936). Ours: a Pick-lock after the try is up starts a new try from the chart reached. Success says "You pick the lock on the prison door.", holds the player, and a tick later they step west through the door with sounds 52 and 71 and 3.8 XP, with no door swing.
- **Recorded difference:** the recording drains Thieving on 2 of its 12 failed tries; the Wiki's page says every time (in the trapdoor page's words), which is followed. Its seven-tick tries are from a Leagues world.
- **Not done:** H.A.M. robes making the boot less likely (the Wiki's "about 4%" a piece doesn't say of what).

## Not modelled

- **The Ardougne diary and the gloves of silence:** their bonuses add up here. On live they don't: once the diary's bonus applies (medium: in Ardougne) the gloves do nothing and don't wear ([Wiki](https://oldschool.runescape.wiki/w/Gloves_of_silence)). The diary's +10% success and pouch limits are in `server/plugins/items/diaryrewards/Pickpocketing.DiaryRewards.js`.
- **Location- or quest-only loot:** the Pirate's very rare medium clue (no rate given), and the H.A.M. robe table during Death to the Dorgeshuun.
- **The in-game loot tracker beyond the baker's stall:** the Ardougne silk, fur, spice, gem and silver stalls aren't tracked: no capture since the tracker was added shows whether they are.

## Cache NPCs with a Pickpocket option that this doesn't cover

- **Quest plugins:** Twig and Berry (Troll Stronghold), Curator Haig Halen (The Golem), Dr Fenkenstrain (Creature of Fenkenstrain) and Sandy (The Hand in the Sand) handle their own.
- **Villagers:** The Feud owns them, during the quest and after it (`plugins/quests/thefeud/Villagers.TheFeud.js`; [Wiki](https://oldschool.runescape.wiki/w/Villager)): after it a pocket works only on a villager knocked out with a blackjack, 8 XP for the knock-out, 5 coins and no XP for the pocket, and Rocky at a base of 257,211. Tested in `server/tests/the-feud-villagers.test.cjs`.
- **Others:** Head Guard, Priest, Zealot, Adala, Constantinius, Cozyac, Istoria, Patzi, Pavo, Xocotla and Emissary Ascended.

## Unverified details

These aren't on the Wiki and are worth checking against a capture:
- **Messages:** the requirement messages, the single coin pouch's line, the dodgy necklace's charge and crumble messages, and "Your gloves of silence have worn out."
- **NPC names in messages:** NPC names are lowercased, except those above and TzHaar-Hur. Named NPCs (Fremennik citizens, vyres and elves) keep their own names without "the".
- **The Master Farmer's line** "Cor blimey mate, what are ye doing in me pockets?" is captured (335, 339); the other targets use "What do you think you're doing?".
- **Stun length:** each target's Thieving info lists a stun timer of 4–6 s. The stun here is the 9 ticks of no movement and 8 of no pickpocketing that the Thieving page gives for all targets. The capture confirms 9 ticks of no movement for a hero, whose page says 6 s; the 8-tick pickpocket lock wasn't captured.
- **Pet rates:** the Digsite workman and the Knight of Varlamore have no Rocky rate on the Wiki. They use the Warrior's and the Knight of Ardougne's.

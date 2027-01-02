# Key chests

`server/plugins/objects/KeyChests.plugin.js` (units in `keychests/`, data in
`objects/data/key-chests.json`): the chests opened with a key, the crystal and moon key halves, and the
enhanced crystal key. Members only.

| Chest | Where | Key | Opened by |
| --- | --- | --- | --- |
| Crystal chest ("Closed chest", loc 172) | Taverley, 2914,3452 | Crystal key | Open, or the key used on it |
| Sinister chest ("Closed chest", loc 377, open 378) | Yanille Agility Dungeon, 2561,9507 | Sinister key | Open, or the key used on it |
| Brimstone chest (multiloc 34662) | Mount Karuulm, beside Konar | Brimstone key | Unlock, or the key |
| Larran's small chest (multiloc 34831) | North-east of the Chaos Temple | Larran's key | Unlock, or the key |
| Larran's big chest (multiloc 34832) | Ship west of the Pirates' Hideout | Larran's key | Unlock, or the key |
| Elven Crystal Chest (multiloc 37342) | Tower of Voices, Prifddinas | Enhanced crystal key | Open, or the key |
| Zombie Pirate's Locker (loc 53222, open 53223) | Shipwreck east of the Chaos Temple, level 14 Wilderness | Zombie pirate key | Open, or the key |
| Moon key chest ("Chest", loc 55235, open 55236) | Ruins of Tapoyauik, northern section | Moon key | Open, or the key |
| Small chests (locs 15722, 15723, 15724 and 15726, open 15725) | H.A.M. Storerooms, below the H.A.M. Hideout | Steel, bronze, silver and iron key (H.A.M.) | Open, or the key |
| Ancient Vault chest (multiloc 49557, open 49560) | The Ancient Vault's lower level, 3289,6404 | Blood, ice, shadow or smoke quartz | Unlock, or the quartz |
| Guildmaster's chest (loc 51616, open 51617) | Hunter Guild, upstairs, 1556,3032,1 | Apatura's key | Open, or the key |

The brimstone and Larran's keys come from Konar's and Krystilia's Slayer tasks
(`plugins/skills/slayer/Keys.Slayer.js`, [slayer.md](slayer.md)). The Elven chest is open to
everyone; Song of the Elves isn't required.

## Units

| Unit | Does |
| --- | --- |
| `Data.KeyChests.js` | Reads `key-chests.json`, resolving its cache gamevals to ids |
| `Loot.KeyChests.js` | Rolls a chest's loot (pre-rolls, always items, one main roll, the fish table) and gives it |
| `Chests.KeyChests.js` | Open/Unlock, the key used on a chest, Check, and the opened counts |
| `CrystalKey.KeyChests.js` | Joining the key halves; the enhanced crystal key at the Prifddinas singing bowls |

## Opening (rsprox captures)

Ticks count from the tick the chest is opened. A player already beside it opens it on the click; one who walked up
opens it two ticks after their last step (the arrive delay, `ArriveDelay.js`): recording 2963 steps to the crystal
chest at tick S, faces it at S+1 and plays the animation at S+2. Every key chest waits so. A chest with an open loc
that another player opened during the delay is left alone.

A logout while a chest opens leaves the player with the key and no loot: the key and the loot change hands together,
and once the player has left neither does. The locker takes the key two ticks before its loot, so a logout or a server
shutdown in between gives the key back, or drops it under the player when it no longer fits; a shutdown loses a key on
the floor. Ours: no recording shows a logout during an opening, and the player would otherwise leave with neither. The
chest still closes for everyone else.

A player at 0 Hitpoints gets no loot either, from any chest. They have the key, as after a logout, and the death treats it
like everything else they carry. Ours too: I found no recording of a death during an opening on rsprox.net or rsprox.com.

**Crystal, brimstone and Elven chests** (crystal chest: recording 2963, rev 230; brimstone chest:
2962, rev 230, and Leagues/event worlds 819-821; Elven chest: Leagues 1149, rev 237):

| Tick | What |
| --- | --- |
| 0 | Animation `human_openchest`, sound 2402, "You unlock the chest with your key." (spam) |
| 1 | "You find some treasure in the chest!", then the key goes and the loot comes (the line before the inventory changes, as in rsprox 2963, 2962 and 1149); the chest shows open: the Taverley chest becomes loc 173 for everyone, the others set their varbit (`brimstone_opening_konar_chest`, `prif_crystal_chest_open`) to 1. The Elven chest says its count here, the brimstone chest announces its loot (below). |
| 2 | The chest closes. The brimstone chest says its count. |

**Sinister chest** (no capture opens it; OSRS Wiki: Sinister chest, Money making guide/Opening sinister chests; RuneScape
Classic Wiki: Transcript:Sinister chest):

| Tick | What |
| --- | --- |
| 0 | As the crystal chest: animation `human_openchest`, sound 2402, "You unlock the chest with your key." (spam) |
| 1 | "A foul gas seeps from the chest." and poison from 6 damage, then "You find a lot of herbs in the chest.", the key goes and the herbs come; the chest becomes loc 378 for everyone |
| 9 | The chest is loc 377 again, so a click on it opens it on tick 10 |

- **Poison:** it starts at 6 (the Classic Wiki; the RS3 Wiki's 62 life points). Antipoison stops it and stronger poison stays.
  Each open also starts the 30 ticks to the next poison hit again, so opening chest after chest holds the damage off
  (OSRS Wiki: repeated keys stall the poison effect). The Wiki gives no mechanism, so the restart is ours. It leaves
  venom and a running antipoison alone.
- **The wait:** the money making guide gives 10 ticks between opens. Ours: the chest shows open until a click can make the tenth.
- **Lines:** the Classic transcript's, with capitals and full stops. Ours: without a key, the crystal chest's line and
  sound (the transcript lacks one); the animation and sound are the crystal chest's too.
- **Loot:** always 3 ranarr, 2 harralander, 1 irit, 1 avantoe, 1 kwuarm and 1 torstol, grimy and noted. What doesn't fit
  goes under the player, as with every key chest.

**Ancient Vault chest** (Wiki: Chest (Ancient Vault), rev 15433152; recording 1827, rev 227, ticks 564-567, an opening
with a smoke quartz; 3168, tick 11202, a click without one). The cache shows the Unlock option at `dt2` (14862) 118, a
finished Desert Treasure II.

| Tick | What |
| --- | --- |
| 0 | The quartz goes; animation `human_openchest` (delay 10), sound 52 (delay 10) |
| 1 | "You open the chest and find 400 gold ores inside!" as spam, the loot, sounds 51 (delay 15) and 2582, and a box of the item with the same line; the chest becomes loc 49560 for everyone |
| 2 | The chest is loc 49557 again |

- **Loot:** each quartz has its own five rewards, one in five each. Recorded lines: "400 gold ores", "100 dragon bolts
  (unf)", "100 raw manta rays" and "500 smoke runes"; the other rewards are worded alike. Ours: "some dragon platelegs"
  and "a dragon plateskirt", as no recording shows either.
- **Without a quartz:** "The chest is securely locked. Rather than a key, it looks like gem could fit inside the lock..."
  as spam and in a box, with sound 2402.
- **More than one kind carried:** Unlock takes blood, then ice, shadow and smoke (ours: live's choice isn't recorded);
  a quartz used on the chest is the one it takes.
- **A logout, a death or a shutdown** between the quartz and the loot gives the quartz back, as the locker's key.

**H.A.M. small chests** (Wiki: Small chest, the four H.A.M. keys; three YouTube videos, 2021
https://www.youtube.com/watch?v=HTsAXRUkAhU, 2023 https://www.youtube.com/watch?v=m8FpSbzquxo and 2026
https://www.youtube.com/watch?v=DV69LjVXl60): opened as the crystal chest is, without its two lines. Tick 0: animation
`human_openchest` and sound 2402. Tick 1: "Your bronze key breaks in the lock." (iron, silver, steel: the keys'
pages), then the key goes and the loot comes, then a line for each item: "You find 54 coins!", "You find a ruby!",
"You find an emerald necklace!" (the item's name in lower case with its article); the chest becomes loc 15725 for
everyone (before the quest's capture the player is in their own copy of the storerooms). Tick 5: the chest closes, four
ticks after it opened (2023 at 2:51-2:58: the lid opens with the lines about a tick after the click). No unlock or
treasure line goes out. Ours: the animation and sound are the crystal chest's (rsprox 2963), as no player animation
shows at the video's resolution; "N coins" for a single coin too, as the recorded line has no other form.

- **Keys:** the bronze key opens the south-west room's chest (15723), the iron key the north-east one (15726), the
  silver key the north-west one (15724) and the steel key the south-east one and the large northern room's two (15722).
  The cache numbers them alike (`dttd_key_N`, `dttd_ham_chest_N`).
- **Without the key:** "You don't have the right key for that chest.", with no animation or sound (2023 at 2:59, Open
  with no matching key), whether the player holds no key or another of the four, or uses another one on the chest
  (even while carrying its own). Ours: the same line with no H.A.M. key at all and for a key used on the chest, since
  only Open with another key is recorded.
- **Loot (Wiki: Small chest):** one of 20 rewards out of 150, each giving all its items: coins 0-99 on 75 (a 0 gives
  nothing; the key still breaks and the chest still opens), else sapphire, emerald, ruby, diamond and gold jewellery
  with up to three pieces and a cut gem together. The four chests share the table (a `loot` that names another
  chest). What does not fit goes under the player, as with every key chest. The page prices one reward as a gold
  amulet in its expected value but lists a gold necklace; the list is followed.
- **Not built:** the Loot Tracker's "H.A.M. chest (metal)" record, which RuneLite makes from the break line in the
  storerooms' region: the client's tracker takes only the loot-tracker scripts, and live's loot-tracker source list
  (enum 4976) has no H.A.M. chest.

**Guildmaster's chest** (Wiki: Guildmaster's chest, oldid=15202470, and its transcript, oldid=14851744; none found on
rsprox.net or rsprox.com, searched for what it says, the papers and the key):
Guildmaster Apatura gives the key after 150 Hunters' rumours, and the chest holds Apatura's note.

- **With the key:** the note, in a box that says "You take a note from the chest." The key stays: the pages of the key and of the
  note (oldid=15192332 and 15192333) send a player who destroyed the note back to the chest, and one who destroyed the key to
  Apatura's bookshelf.
- **Without it:** "You'll need a key to open this chest." in a box.
- **The bookshelf beside it** (loc 51618, 1553,3035,1; `searchLoreShelf` in `server/plugins/skills/hunter/Rumours.Hunter.js`): Apatura
  sends a player who turns down one of her papers there ("You can grab it from my bookshelf upstairs whenever you want to read
  it.", transcript oldid=15255841), and the pages of the tattered request note, the guild history excerpt and the key
  (oldid=15192448, 15192384 and 15192332) say that a destroyed one can be had there again. It gives what the player has done the
  rumours for (50, 100 and 150) and does not own.
- **Ours:** the animation and sound are the crystal chest's; a player who owns the note finds nothing in the chest; the bookshelf gives
  one thing a search, the oldest first, and its lines; and with a full inventory neither gives anything.

**Larran's chests** (big chest, 820 and 821, rev 234, Grid Master worlds; the small chest has no captures and
is opened the same way, under the same varbit):

| Tick | What |
| --- | --- |
| 0 | Animation `human_pickuptable`, sound 1227 (delay 5) |
| 1 | Sound 52, the key goes, `brimstone_opening_konar_chest` 0 -> 1 |
| 2 | Sound 51, the loot, the big chest's announcement, "You have opened Larran's big chest # times.", "Valuable drop" if the loot is one, the collection log's line for a new piece, the varbit back to 0 |

**The announcements:** "<col=005f00>{name} received a drop: {183 x }{Gold ore}</col>", with every opening of Larran's big chest
and the Brimstone chest and for any loot, down to coal.

- **Larran's big chest:** just before the count, in all 15 openings in 820 and all 98 in 821 (both show the opener's own chat
  only). The [Wiki](https://oldschool.runescape.wiki/w/Larran%27s_big_chest) says who hears it: it "will announce the name of the
  player that opened it as well as the loot obtained to a large area around the ship on which it is found". Ours: the area is 64
  tiles from the chest, on any floor (`announceWithin` in `key-chests.json`), as no source gives a distance.
- **Brimstone chest:** right after "You find some treasure in the chest!". The opener reads "Valuable drop" in its place when their
  loot notifications have one for it (`valuableInstead`): 49 of the 120 openings in 819, 820 and 821 (rev 234, Grid Master
  worlds), the drop line in the other 71. Those around it read the drop line: "Loot obtained from the chest is now broadcasted in
  the chatbox to players within the vicinity"
  ([Wiki](https://oldschool.runescape.wiki/w/Brimstone_chest), change of 21 February 2019), twelve times in 2962 (rev 230, normal
  world) from beside the chest, and from 12 to 15 tiles away in rsprox.com
  [405e745e](https://rsprox.com/recordings/405e745e2a6c492fba6f587a09b55965/?from=3590&to=3620#t3593) t3593-3617,
  [e4097f31](https://rsprox.com/recordings/e4097f31bef3486c90fefed1b76982c8/?from=6270&to=6285#t6275) t6275-6282 and
  [50b236e0](https://rsprox.com/recordings/50b236e001134a2daf7e5cadbc70021c/?from=315&to=325#t321) t321 (rev 243, normal worlds). Ours: it reaches
  15 tiles, the furthest any of them stood. That the others read the drop line for loot the opener sees as valuable is ours too.
- **Loot tracker:** the Brimstone chest's loot goes to the client's loot tracker as Konar's (script 7192 with npc 8623 and the
  item as it was given, a note as a note), after the line: all 120 openings in 819, 820 and 821, and 2962 t131. None of the 113
  openings of Larran's big chest has it. No recording of the small chest is public, so it has none (ours).
- **"Valuable drop"** of Larran's chests: after the count (50 of the 113 openings of the big chest). The small chest has it as the
  big one does (ours).
- **Larran's small chest** announces nothing: its Wiki page has no such line, and no recording of it is public.

- **Counts:** "You have opened the Brimstone chest # times." ("once." for one), "You have opened
  Larran's big chest # times.", "You have opened the crystal chest # times." (the Elven chest).
  Check says the same line. The counts are saved attributes (`key-chests:*-opened`); the cache
  has no varps for them. The Taverley chest keeps no count.
- **Without a key:** the brimstone chest says "You need a special key that'll fit that keyhole
  to unlock the chest." (captured); Larran's chests use the same line (not captured). The crystal
  chest says "This chest is securely locked shut." with sound 2402 (Wiki); the Elven chest does
  the same (Wiki: the sound plays with or without a key; the line is the crystal chest's).
- **The Falador diary:** opening the Taverley chest completes "Unlock the Crystal chest in Taverley".
- **Collection log:** every item goes through `collection-log:obtain` (the dusk mystic robes,
  the hasta, the Dagon'hai robes, the dragonstone armour, the onyx and the shield left half).

**Moon key chest** (recording local 1001308, rev 237, a Leagues world; the league task lines and
points it sent aren't ours):

| Tick | What |
| --- | --- |
| 0 | Animation `human_openchest` and sound 77, both with delay 10, "You unlock the chest with your key." (spam) |
| 1 | "You find some treasure in the chest!", then the key goes, the loot comes and sound 76 (delay 45) plays; the chest becomes loc 55236 for everyone. The unlock line's channel and this line's place follow the crystal and brimstone recordings (2963, 2962); this recording is not checked for them. |
| 3 | The chest is loc 55235 again |

- **Without a key:** "The chest is securely locked." (Wiki); no sound or animation is given, so
  none plays.
- **Loot (Wiki: Chest (moon key)):** 250 sunfire splinters every time ("Always"), with a
  pre-roll hit too (ours: the Wiki lists them as always and doesn't say otherwise); a 1/5,000
  uncut onyx pre-roll, then a 1/500 helmet of the moon (1/500.1 overall); otherwise one of 16
  rewards out of 107, among them a crystal key and another moon key.
- **Collection log:** the onyx, the helmet and the main table count; the sunfire splinters and
  huasca seeds don't (Wiki trivia: from this chest they "will not contribute towards the
  collection log"), set by the chest's `noLog` list.

**Zombie Pirate's Locker** (recordings 441 and 442, rev 233; 1440, rev 224):

| Tick | What |
| --- | --- |
| 0 | Animation `human_openchest`, sound 58 |
| 1 | The key goes; the locker becomes loc 53223 for everyone |
| 2 | Animation `human_openchest` again |
| 3 | Sound 51, the loot, "You loot the locker and receive <col=ef1020>4 x Blighted super restore(4)</col>.", "You've opened the Zombie Pirate's locker <col=ef1020>once</col>." (or "<col=ef1020>3</col> times."), any "Valuable drop" line; the locker is loc 53222 again |

- **Locker refusals:** without a key, "You don't have the key for this locker."; with under two
  free inventory slots, "You'll need two free inventory slots to loot the locker." and the key
  stays (both captured, no animation or sound). The count is a saved attribute
  (`key-chests:zombie-pirate-locker-opened`); no variable changes in the captures.
- **Loot notifications:** the locker sends its loot on `drops:received` { player, source, drops },
  which the loot drop notification setting (`ValueWarnings.plugin.js`) answers like an NPC drop.

## Loot (OSRS Wiki)

From each chest's Wiki page. A pre-roll that hits is the whole reward (captured: a dusk mystic
robe or a Dagon'hai piece came alone); otherwise the always items and one main roll.

- **Crystal chest:** an uncut dragonstone, and one of 11 rewards out of 128 (17/128 nothing more).
- **Brimstone chest:** 1/100 pre-roll for the broken dragon hasta (half of it) or a dusk mystic
  piece; otherwise one of 60.
- **Larran's big chest:** 3/256 pre-roll for a Dagon'hai piece; otherwise one of 60.
- **Larran's small chest:** one of 60, with the Wiki's small-chest amounts.
- **Zombie Pirate's Locker:** the zombie pirate table with every amount doubled and no "nothing",
  one item out of 173; the teleport anchoring scroll (1/275, never doubled) as a pre-roll. Ours:
  the scroll replaces the main roll, which fits the two free slots the locker asks for (two
  unnoted weapons). Worn, the amulet of avarice notes everything but the scroll. The scroll's
  league boost (`drops:chance` with the chest's name, `league-boosted-drops.json`) raises the
  pre-rolls' chances, the brimstone chest's hasta and dusk mystic and Larran's big chest's
  Dagon'hai pre-rolls included.
- **Elven Crystal Chest:** 1/10,000 uncut onyx and 1/500 dragonstone armour pre-rolls;
  otherwise an uncut dragonstone and one of 13 rewards out of 256.
- **Fish (the three Slayer chests, 3/60):** the Wiki's fish table (Module:Slayer chest fish
  chart). Rolls at the player's Fishing level for manta ray, sea turtle, shark, monkfish,
  swordfish and tuna, in that order, each a skilling-success chance; raw lobsters when none hits.
  A manta ray, turtle or shark roll gives that fish 2/8 of the time, raw sharks 3/8 and shark
  lures (twice a shark amount) 3/8. The big chest gives 1.5 times the brimstone chest's amounts.
  The Wiki's small-chest fish table is marked incomplete since the June 2025 change, so the small
  chest uses the brimstone chest's amounts.

## Key halves

- **Moon key** (Wiki: Moon key): the moon key's loop and tooth halves (the same names as the
  crystal key's) used on each other make a moon key, with "You join the two halves of the key
  together." No sound: the join isn't captured. Halves from different keys don't join.
- **Finding the loop half** (Wiki: Loop half of key (moon key), Mod Ash): mining, crashed stars included, chopping trees and
  fishing in Varlamore, above ground and below, 1 in floor(base / 150), where base is what the same rock, tree or fish has
  for its skill's pet: 1/1,928 from a willow, 1/482 from a magic tree, 1/3,477 from a star. "You find a key half!" comes in
  the same tick as the ore or fish, in the chat's game filter (rsprox 1102 t6172, 1161 t35025), and with a full inventory the
  half falls at the player's feet (Wiki). Civitas illa Fortis's park pond and
  the Stranglewood's dock have it on their own tables ([fishing](fishing.md)). Hunter, the Vale Totems and Neypotzli's bream
  give none (Wiki). `keychests/LoopHalf.KeyChests.js`. Varlamore (`skills/Varlamore.js`, which the ent seeds use too) ends in the
  north at the Border Guard's bridge, and leaves out Vatrachos Island. Ours: a big net's catch rolls for each kind of fish it
  lands, as the heron does.
- **The tooth half** drops from the Hueycoatl, Amoxliatl, Doom of Mokhaiotl and the creatures of the Ruins of Tapoyauik
  (`npc-drops.json`).

## Crystal keys

- **Key halves** (captured, recording 2963): the loop and tooth halves used on each other make a
  crystal key, with sound 2127 and "You join the two halves of the key together." Noted halves don't.
- **Enhanced crystal key** (Wiki): Sing-crystal at either Prifddinas singing bowl (loc 36552)
  with a crystal key and 10 crystal shards, at 80 Smithing and Crafting (boostable), for 500
  Smithing and 500 Crafting XP each. The bowl opens the make-X menu ("How many would you like to
  make?") and makes them all at once, with animation `prif_crystal_singing` and sound 8
  (captured: recording 312, the bowl making an eternal teleport crystal). Its captured refusals:
  "You do not have all of the required materials and requirements to make anything." and "You
  need to be at least level 80 Crafting and Smithing to create anything through crystal
  singing." The bowl's other recipes (crystal tools, armour, teleport seeds) aren't built.

## Not built

- The Wiki's The Heart of Darkness requirement for the moon key chest (the chest page itself lists none).

- The locker on free-to-play worlds (the Wiki: it no longer opens there; the plugin is members
  only, so nothing answers Open), and the zombie pirates' "How many times have I opened your
  lockers?" and teleport anchoring scroll dialogue, which would read the locker's count.

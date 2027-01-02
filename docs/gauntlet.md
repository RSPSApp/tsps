# The Gauntlet

The Gauntlet and the Corrupted Gauntlet, ported from Near-Reality's implementation and checked against the OSRS Wiki and the cache. It is one plugin, `server/plugins/minigames/Gauntlet.plugin.js`, which delegates to one unit per area in `server/plugins/minigames/gauntlet/`.

Status: done so far are the maze, the lobby, the run (entry, timer, exits, death) and preparing (resources, stations, the singing bowl, potions, cooking). monsters (with their drops), the Gauntlet weapons, the Hunllef, the reward chest, the scoreboard and stats.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Gauntlet.js` | Ids, varbits, tiles and helpers such as fades (50 cycles; entering a run and finishing one move the player 3 ticks after the fade-out and fade back in the tick after the move, rsprox 3276 and 3285) and dialogues. |
| `Map.Gauntlet.js` | The maze: its layout, the room templates and turns, and lighting rooms. |
| `Equipment.Gauntlet.js` | Durable storage and exact-slot recovery of original inventory/equipment; transfer guards while saves are pending; a save made during a run holds the player's own things, standing in the lobby. |
| `RunState.Gauntlet.js` | One player's run: the starting kit, the preparation timer, the boss phase, ending a run, and stats. |
| `Lobby.*` | The Gauntlet Portal in Prifddinas, the lobby's teleport platform, Bryn and the entrance. |
| `Run.*` | Nodes, the exit platform, the teleport crystal, the barrier, death, teleports and login recovery. |
| `Items.Gauntlet.js` | Item ids per mode and the singing bowl's recipes. |
| `Resources.Gauntlet.js` | Stocking lit rooms with resources, and gathering. |
| `Prep.*` | The start room's stations, gathering hooks and Egniol potions. |
| `Monsters.Gauntlet.js` | Monsters in lit rooms, demi-bosses, and the run's drop rules. |
| `Hunllef.Gauntlet.js` | The Hunllef fight. |
| `Weapons.*` | The halberds, bows and staffs in combat. |
| `Rewards.Gauntlet.js` | Run points, the reward chest and its loot tables. |
| `Scoreboard.Gauntlet.js` | The lobby scoreboard and the world's totals. |
| `Commands.*` | Developer commands. |

## The maze

The maze is a 7x7 grid of rooms, each 2x2 chunks:
- The Hunllef's room is in the centre.
- The start room sits on a random side of it (Wiki).
- Six rim rooms hold demi-bosses: the bear, the dragon and the dark beast, twice each, in a random order (Near-Reality's count).
  - Since 22 July 2026 the four rim rooms straight north, east, south and west of the centre always hold one, and demi-bosses can be in any edge or corner room (Wiki, The Gauntlet changes). The other two go to random rim rooms, corners included. The update doesn't give a new total, so six stays.
  - A demi-boss in a corner room stands on the free square nearest the room's middle: only the edge templates' pads are recorded.
- The dragon's and the dark beast's attacks reach 10 tiles (22 July 2026: "Demi-bosses have had their attack range reduced from 16 to 10"). Before this, the dark beast used the core ranged default of 6.

It is built with the core `TemplatedInstanceArea` (`server/src/main/typescript/elvarg/game/model/areas/impl/`), which:
- copies cache template chunks, turned, into an allocated grid at tile 8192+;
- builds server collision and locs from those templates;
- streams a REBUILD_REGION palette to the players inside, from `PlayerSession`.

Tiles no chunk has been copied to are blocked.

Templates (Near-Reality's, checked against the cache):

| Room | Source chunk |
| --- | --- |
| Four exits (middle) | x 232, y 704 / 706 / 708 / 710 |
| Three exits (rim) | x 234, same four variants |
| Two exits (corner) | x 236, same four variants |
| Start room | (238, 708) |
| Hunllef room | (238, 710) |

The Corrupted Gauntlet uses the same layout 8 chunks east. Rim and corner rooms are turned so their closed sides face out; middle rooms turn at random. A test walks every doorway of a fully lit maze to check this.

**Revealing rooms:**
- The whole layout is decided when the maze is made.
- A room is only drawn once lit, from a Node on the edge of a lit room (Wiki: nodes are lit "to visit new rooms"). The node's side of its room gives the direction.
- Lighting copies the room's chunks and sends the new scene to the player.

## A run

**Entry.** Completing Song of the Elves is required to start either Gauntlet. The entrance (37340) is a multiloc on varp 2353: it shows "Enter", plus "Enter-corrupted" after any completion. Bryn turns players away if they:
- haven't spoken to him (his first talk sets this);
- have a pet out;
- have a reward waiting (varbit 9179).

His lines come from the Wiki transcript. Carried inventory and equipment are automatically stored for the run and returned in their original slots, with quantities and metadata intact, including for Ultimate Ironmen ([Wiki: minigames](https://oldschool.runescape.wiki/w/Ultimate_Ironman_Guide/Minigames)). Entry waits for the storage save to finish before replacing either container. Exit, death, logout and interrupted-server recovery restore the originals; temporary Gauntlet items never leave with them. Recovery also waits for its save before allowing item transfers. Failed writes retain the recovery record and keep transfers blocked until a reconnect can retry; malformed records require assistance rather than discarding items.

A player who dies, is taken elsewhere or logs out before they are let in stays out, as on the way into the Chambers of Xeric, and the death is one like any other outside (ours). The Echo's entry is the same.

Shops (`::shops` and any other) stay shut from the entry until the player's own things are back, as the Grand Exchange does.

A Demonic Pacts character who selected Flask of Fervour and carries its flask retains a temporary copy in the run. Entry resets its cooldown and cancels the old ready notification; activation does not consume it. The original returns with the rest of the stored equipment. This uses the [Wiki's Gauntlet flask rules](https://oldschool.runescape.wiki/w/Flask_of_fervour_(item)); automatic supply when no flask was carried is not asserted.

**Starting kit** (Wiki): a crystal sceptre (wielded), then an axe, pickaxe, harpoon, pestle and mortar, and a teleport crystal. The Corrupted kit uses the corrupted versions. Near-Reality also gave a weapon frame and 50 shards; that isn't on the Wiki, so it's left out.

**Timer.** You get 10 minutes to prepare, or 7:30 in the Corrupted Gauntlet:
- interface 637 sits on the HUD overlay (161:8);
- script 2914(ticks) runs the countdown;
- script 2916 shows "Final Encounter".

When time runs out, you are taken into the boss room.

**Maze varbits:**

| Varbit | Meaning |
| --- | --- |
| 9178 | Maze map |
| 9292 | Corrupted |
| 9291 | Start room |
| 9289 / 9290 | Current room |
| 9240 + y * 7 + x | A lit room |
| 9177 | Boss phase |

**Barrier** (37339, corrupted 37337, a multiloc on varbit 9177):
- During preparation it offers Pass (asks first) and Quick-pass, which take you two tiles in and start the fight.
- During the fight it offers Escape.

**Leaving:**
- The start room's platform (36062 / 35965): Exit asks first, Quick-exit doesn't.
- Escape at the barrier, death, or logging out.

Every exit takes everything you carry and returns you to the lobby at (3032, 6127, 1). Dying drops nothing, counts a death, ends Hardcore Ironman status ([ironman.md](ironman.md)) and loses what every [item retrieval service](gravestones.md#which-deaths-make-a-grave) holds (Wiki: "a dangerous minigame", in which Ultimate Ironmen "will lose items in instanced banks"); leaving and logging out don't. Teleports are blocked inside. A player saved inside a maze (after a server stop) is returned to the lobby on login. Only the run's own items (`allItemIds`) are taken there: other items the player carries stay theirs, beside the things given back, and what doesn't fit lies at their feet. A player who logs in somewhere else stays there.

**Lobby:**
- The Gauntlet Portal (36081) at (3229, 6114) in Prifddinas leads down, and the lobby's teleport platform (36082) channels back up to (3228, 6116). Neither fades the screen: the Prifddinas overlay (641) opens with `prif_overlay_portal` (2921), the player moves the next tick, `prif_remove_portal` (2922) runs the tick after that and the overlay closes the tick after it (rsprox 3276, 3285, 911325 down; 227/910289, 910497, 910661 up).
- `::teleports` has a Minigames entry for the lobby.

## Preparing

**Resources.** Gauntlet resources aren't in the room templates: they are spawned into a room when it is lit. Yields are from the Wiki; no level is needed.

| Node (corrupted) | Gives | Yields | Tool |
| --- | --- | --- | --- |
| Crystal Deposit 36064 (35967) | crystal ore | 3 | pickaxe |
| Phren Roots 36066 (35969) | phren bark | 3 | axe |
| Fishing Spot 36068 (35971), 2x2 | raw paddlefish | 4 | harpoon |
| Linum Tirinum 36072 (35975) | linum tirinum | 3 | none |
| Grym Root 36070 (35973) | grym leaf | 1 | none |

A spent node turns into its depleted version (the next id).

**What a room holds** follows live (#9126): every lit room of 13 mazes in rsprox 3276, 3285 and 1158, 4 normal and 9 Corrupted, 214 rooms besides the start room and the Hunllef's. A room without a demi-boss was always one of four kinds:

| Kind | Nodes | Monsters | Beside the Hunllef's room | Second ring | Rim |
| --- | --- | --- | --- | --- | --- |
| Resource | 3 of one resource (not grym), and 0 / 1 / 2 more in 65 / 25 / 7 rooms | none | 19 | 38 | 40 |
| Weak monsters | 0-2 | 3 weak | 18 | 9 | 0 |
| Strong monsters | 0-2 | 2 strong | 0 | 12 | 21 |
| Mixed | 5 | 0-2 rats | 8 | 16 | 3 |

- A demi-boss's room also holds 0-2 nodes. Over the weak, strong and demi-boss rooms it was 0 / 1 / 2 in 34 / 39 / 17.
- Half of those further nodes were grym roots (56 of 112), and a third of a mixed room's (41 of 135). The other four kinds are drawn evenly.
- The recorded counts are used as the odds, each room on its own; live's own odds aren't known. Seven of the resource rooms had five nodes and would also pass as mixed rooms without rats.
- Nodes stand on five 2x2 pads that belong to the room's template and turn with it (`NODE_PADS`): all 538 recorded nodes did, never two on one pad. A fishing spot fills its pad; the others stand on any of its four tiles. Only 10 corner rooms are recorded, so six of the corner templates' twenty pads are ours.
- The inner 3x3 around the boss room (Wiki, Resource nodes; 2 July 2020) has four guaranteed rooms among its seven, picked when the maze is made: a resource room each of crystal deposits, linum tirinum and phren roots, and a room of weak monsters. A Corrupted run has none of these and one resource room of fishing spots instead. The inner odds above leave these rooms out.
- The recordings are from October 2025 and April 2026. The Wiki's list for the 22 July 2026 update changes where demi-bosses are, and nothing else about what a room holds.

**Gathering** follows rsprox captures (local recordings 1001295, 1000628, 1000629; index recordings 1158, 3276, 3285; revisions 227-237, both modes):
- the start line ("You swing your pick at the rock.", "You swing your axe at the roots.", "You start harpooning fish."; none for linum and grym) and the animation come on arrival;
- the first yield comes a tick later, then one every 3 ticks. Each yield but the last plays the animation again; the last one stops it, and the node turns depleted on the same tick;
- the line for the last yield: "You mine the last of the salvageable ore from the rock.", "You chop the last of the salvageable bark from the roots.", "You catch the last of the fish."; none for linum or grym;
- sounds: synth 3600 for each ore, 2581 for each linum or grym leaf, area sound 2735 (range 1, on the chopper's own tile) for each bark plus synth 2734 for the last one, none for fish;
- the 3-tick cycle carries over a re-click, a switch to another node or a stop. A restart never yields before the running cycle would have; live never yields within 3 ticks of a click (local 1000629 t490);
- with no tool, a chat message ("You need a pickaxe to mine this rock." and so on), not a message box;
- if the inventory fills, gathering stops on the next tick with synth 2277. For fish that's a message box ("You can't carry any more fish.", recordings 3276 and 3285); for bark it was a chat line (1000628), from before bark stacked;
- crystal ore, phren bark and linum stack since the 22 July 2026 update ("Resources in the Gauntlet and Corrupted Gauntlet are now stackable", Wiki changelogs of Crystal ore and Phren bark; the rev 242 cache agrees). A full inventory that already holds them keeps gathering. Recordings 1158, 3276 and 3285 (revisions 234-237) are older and still show one per slot.

XP and shards are the Wiki's, from each node's page, and match the captures. XP is 10 Mining, Woodcutting or Fishing per yield and 1 Farming per linum or grym leaf (the stat deltas in 1001295, and 16 times that on Leagues worlds in 1000629). Each yield has a 1/3 chance of 10-30 shards; the captures found shards on 212 of 571 yields, all between 10 and 30.

Each ore, bark and fish bumps `tracking_ore_mined`, `tracking_logs_chopped` or `tracking_fish_caught` by one (local 1000628), through the skills' `mining:count-ore`, `woodcutting:count-log` and `fishing:count-fish` events; linum and grym leaves count towards none.

Not covered: the response to clicking with a full inventory isn't captured, so it uses the same channel as the mid-gathering stop.

**Nodes.** When a room is lit, the nodes on both sides of each passage to a lit neighbour turn to their lit, unclickable versions (id + 2). The symbols (36097, "Inactive Symbol") are left as they are: Near-Reality swaps them to 36096, but the cache's named "Illuminated Symbol" is 36095, and which one the game uses isn't confirmed.

**Stations in the start room:**
- Tool Storage gives back missing tools (Wiki: sceptre, axe, pickaxe, harpoon, pestle and mortar).
- Water Pump, or a vial used on a fishing spot, fills vials: `synth_sound 2609` and "You fill a crystal vial with water." on the spam channel with each (rsprox 3276).
- Range cooks raw paddlefish for 15 XP. Paddlefish heals 20; Near-Reality's burn chance is used.
- The range as rsprox captures show it (recordings 1158, 3276, 3285): the first fish two ticks after reaching it, `synth_sound 2577` and "You successfully cook a paddlefish." on the spam channel, `cooking_success_count` moved like any other cook, and "You haven't got anything to cook." in a message box with no raw fish.
- Singing Bowl opens the make-X menu of what you can make next, as recorded (rsprox 3276, 3285):
  - live's order: teleport crystal, vial, helm, body, legs, halberd, staff, bow, crystal paddlefish, escape crystal;
  - the quantity is on 1 each time the menu opens. The largest quantity is the free inventory slots or the paddlefish held, whichever is more, and no more than the shards pay for at 10 each (27 of 27 menus in rsprox 3285);
  - making something plays `synth_sound 8`, sends its line on the spam channel and brings the menu straight back in the same tick (43 of 43 recorded crafts), for as long as something can still be made (Wiki, 8 August 2019);
  - a choice the player can't pay for shows "You do not have the materials required to make that." in a message box, and the menu comes back as the box is continued;
  - the bowl is the start room's: when the timer takes the player to the Hunllef the menu or box closes, and a choice made after that does nothing.
- Crystal Singing Recipes opens interface 640; Egniol Potions explains the recipe.

**Singing bowl** (Wiki recipes, Crafting and Smithing XP each):

| Product | Needs | Shards |
| --- | --- | --- |
| Vial | none | 10 |
| Teleport crystal | none | 50 |
| Escape crystal | none | 200 |
| Crystal paddlefish | paddlefish | 10 |
| Helm / legs | ore, bark, linum: 1 / 1 / 2 by tier | 50 / 50 / 100 |
| Body | ore, bark, linum: 1 / 2 / 2 by tier | 50 / 100 / 100 |
| Weapons (basic) | weapon frame | 0 |
| Weapons (attuned) | the basic weapon | 50 |
| Weapons (perfected) | attuned + spike / orb / bowstring | 0 |

Armour totals come to 150 / 350 / 650 shards and 3 / 7 / 13 of each resource for a full set, as the Wiki's Gauntlet page states. A worn piece is upgraded where it is worn.

Crystal and corrupted paddlefish heal 16 and combo-eat like karambwan (Wiki).

**Egniol potion** (Wiki):
1. Fill a vial with water.
2. Add a grym leaf to make a grym potion (unf).
3. Grind 10 shards into 10 dust with the pestle and mortar.
4. Add the 10 dust to make an Egniol potion (3), for 10 Herblore XP.

It restores prayer like a prayer potion, gives 40% run energy, and works as a stamina potion. The last dose leaves the run's empty vial, which automatic vial smashing breaks (Wiki, changes of 2 July 2020).

A spare spike, orb or bowstring can be ground with the pestle and mortar into 80 shards, after a confirmation (Wiki). Live's wording, animation and sound for it aren't recorded.

**Floor items.** Whatever lies on the maze's floor, a kill's drops and what the player drops alike, lasts 18,000 ticks, so it outlasts the run: live sends each with 18,000 ticks left (rsprox 3276, 3285). The usual 200 or 300 ticks apply everywhere else.

**Teleport crystal** (Wiki): it doesn't work in the start room. Once the fight has begun it says: "That won't help you now. At this point in the Gauntlet, you win or you die."

## Monsters

| Tier | Crystalline (corrupted) |
| --- | --- |
| Weak | Rat 9026 (9040), Spider 9027 (9041), Bat 9028 (9042) |
| Strong | Unicorn 9029 (9043), Scorpion 9030 (9044), Wolf 9031 (9045) |
| Demi-boss | Bear 9032 (9046), Dragon 9033 (9047), Dark Beast 9034 (9048) |

**Data sources:**
- Stats, attack styles, aggression and sizes: `monsters-complete.json` (Wiki). Near-Reality's own numbers differ in places (the rat has 14 HP there, 12 on the Wiki), so they aren't used.
- Animations and projectiles: `npc-combat-defs.json`, from live where recorded (rsprox 3276, 3285 and 1158, 30-60 attacks each), the earlier ids otherwise.
  - The dragon's projectile is 1701 (corrupted 1702); the dark beast's is 1705 (corrupted 1706), at 76 -> 94 on the wire, angle 8, progress 128 (64 live shots; it was 1610 / 1606).
  - No creature plays a hit reaction: in all three recordings not one of them sends its block animation, so every block is -1.
  - Live's attacks and deaths where they differ from the cache families: the dragon attacks with 81 (51 of 51, not 84), the rat dies with 8334 (29 of 29, not 4935), the wolf attacks with 6559 and dies with 8335 (24 and 4, not the skeleton hellhound's 6579 and 6576).
  - Left out, as `npc-combat-defs.json` can't say them for an NPC's spell: the dragon's shot flies at 58 -> 104, angle 12, progress 128, landing on 71 + 3 a tile (51 live shots; ours is the engine's magic shape), and its impact graphic 1703 / 1704 at height 104, sent with the cast and delayed to the landing (19 of the 51). The dark beast's shot leaves on cycle 36 and lands on 56 + 3 a tile (ours: 41 and 46 + 5, the engine's NPC arrow).

**Rooms**: the kind settled when the room was stocked (see "What a room holds") gives three weak monsters, two strong ones, up to two rats in a mixed room, or none; each is drawn on its own, so two can be the same. They stand on random free floor. On live they first appear on fixed spots of the template, as nodes do, but too few are recorded to list them.

Each demi-boss is the only monster in its room, on the room's pad. Each of the four edge-room templates has a 4x4 square clear of the vines, which turns with the room, and every demi-boss appears on that square's south-western tile: the 4x4 dragon fills it, the 3x3 bear and dark beast stand in its corner (27 of 27 spawns in rsprox 3276, 3285 and 1158, over the four templates and 12 of their 16 turns). The pad's south-western tile in the unturned room is (6, 4), (6, 6), (7, 6) and (6, 7) for template chunk Y 704, 706, 708 and 710. Standing clear of the vines, a demi-boss can't be attacked through them. Until it has a target it walks about its room (rsprox 3276 and 3285: 2 to 16 steps in view before it first faces the player; an exact area is not on record), on the box round the room's free floor away from the doorways (`setWanderBounds`), so it never stands in a doorway strip. Monsters don't respawn, and they're removed with the maze. Nothing attacks a player in the start room.

**Drops.** The plugin replaces the general tables for a run's monsters (the `npc-drops:roll` event). Monster shards go straight to the inventory in both modes ([22 July 2026 update](https://oldschool.runescape.wiki/w/The_Gauntlet#Changes)). Other loot stays on the floor. Any shards that do not fit also fall to the floor to avoid loss. That fallback is unconfirmed on live. The weights are the Corrupted Gauntlet Wiki pages', which are exact; the crystalline pages only say common/uncommon.

| Tier | Always | Then one of (weight) | Weapon frame |
| --- | --- | --- | --- |
| Weak | 20–30 shards | nothing 9, 3–7 shards 9, 1–3 raw paddlefish 3, grym leaf 2, teleport crystal 1 | 1/4; always from the first weak kill of a run |
| Strong | 80–100 shards | 7–14 shards 9, nothing 6, 2–4 paddlefish 3, grym leaf 2, teleport crystal 1 | 2/7; always by the second strong kill |
| Demi-boss | 50–60 shards and a weapon frame | nothing 3, 10–21 shards 9, 3–5 paddlefish 3, grym leaf 2, teleport crystal 1 | always |

A demi-boss also drops its own component (bear: spike, dragon: orb, dark beast: bowstring) if the player doesn't own it. Otherwise it drops any component they don't own, at an equal chance; once all three are owned, none.

## Weapons (Wiki)

| Weapon | Speed | Range | Notes |
| --- | --- | --- | --- |
| Halberd | 4 (not 7) | 2 | |
| Bow | 5 | 10 | No arrows; the strength is on the bow. Core `RangedWeapon.GAUNTLET_BOW` plus a plugin ammo handler that uses none. |
| Staff | 4 | 10 | Powered staff with a built-in spell. Max hit 23 / 31 / 39 by tier, regardless of level. The cast is live's (rsprox 3276, 3285 and 1158, about 10,900 casts): animation 1167, cast graphic 1719 (corrupted 1722) at height 92 and synth 178; projectile 1720 (1723) from cycle 51 to 46 + 10 a tile to the target's nearest tile (at least one), heights 92 -> 60, angle 16, progress 64; the impact 1721 (1724) at height 60 with area sound 1460, or the splash 85 at height 124 with area sound 227, sent with the cast and delayed to the landing. The splat shows as the projectile lands, ceil(landing / 30) ticks after the cast (17 of 19 casts with no other attack near), which the engine's usual magic delay gives at every distance from 1 to 10: the Wiki's 1 + floor((1 + distance) / 3), and a tick more for a hit on an NPC, which waits for the NPC's turn. |

## The Hunllef

The Hunllef waits in the boss room from the start of a run, walking about its arena until the fight (rsprox 3276: 212 steps in one preparation, 390 in another, over every tile its 5x5 body can stand on; 3285: 253 Crystalline, 309 Corrupted; the Echo's fight has no preparation and it stands). It fights once the boss phase begins: through the barrier, or when the timer runs out. Killing it completes the run.

**Mechanics from the Wiki** (both versions share them):

| | |
| --- | --- |
| Hitpoints | 600 / 1000 |
| Attack speed | every 5 ticks |
| Attack style | Ranged first; switches every 4 attacks (tornado and prayer-disabling attacks count, the stomp doesn't) |
| Protection prayer | Protects against one style (forms 9021 / 9022 / 9023: melee / ranged / magic; corrupted 9035–9037). Every 6th off-prayer hit, zeros included, switches it to that hit's style. The protection prayer that counts is the one up as the attack's tick ends, not as the shot lands: in rsprox 3276 and 3285, 7 shots whose right prayer went up the tick after the attack hit 29–38 five times (the prayed cap is 13) and 0 and 1 once each, and 7 of 7 whose prayer went up on the attack's own tick hit 0–9. The Echo's fights in 1158 agree (`docs/echo-corrupted-hunllef.md`). Ours reads it at the start of the next tick, before that tick's clicks, as core reads an NPC's attack in the victim's turn. Hits it protects against do nothing, unless the hit bypasses protection prayers (any hit marked to), and a league's prayer penetration lets its share of each prayed hit through, paid for as that share (rsprox 237/1158, with 90%: a 32 is a 28 through the prayer, cast 4957, lands 4960); ours: such a hit still counts as a wrong-style hit and doesn't switch its prayer. |
| Stomp | If you stand under it when it attacks |
| Tornadoes | Crystalline 1 / 2 / 3, Corrupted 2 / 3 / 4, above 66% / 33–66% / below 33% HP. They chase you for 20 ticks; damage by armour tier is in the table below. The summon is never a style's last attack. |
| Floor | Three pattern sets by those thirds. Tiles turn blue (crimson) then orange, faster each phase; orange tiles deal 10–20 a tick. Floor loc 36149 (36046), +1 blue, +2 orange. |

**Max hits** by armour tier, the sum of the tiers worn over three, rounded down (none / basic / attuned / perfected):

| | Correct prayer | No prayer | Tornado |
| --- | --- | --- | --- |
| Crystalline | 12 / 10 / 8 / 6 | 51 / 42 / 36 / 26 | 10–20 / 10–16 / 7–13 / 5–10 |
| Corrupted | 16 / 13 / 10 / 8 | 68 / 55 / 45 / 35 | 15–30 / 15–25 / 10–20 / 7–15 |

The Crystalline no-prayer maxes aren't on the Wiki: they're the Corrupted ratio per tier. The stomp hits up to the unprayed, unarmoured max.

**From recordings** (the Wiki gives none of these). The fights are rsprox 3276 and 3285 (two Crystalline and one Corrupted, October 2025) and the nine 5-tick fights of 1158 (April 2026), 12 in all. All three are seasonal worlds, and the Hunllef in these fights is the main game's. Ids are the same for both versions unless given as a pair.
- Timing: the first attack 3 ticks after the barrier, the first floor pattern 7 ticks after it.
- Tornadoes (9025 / 9039) move a tile a tick by in-view teleports, never a walk (566 of 566 moves; the Echo's chasing ones too, 7,963 of 7,963). One that ended a tick on the player's tile hurts them the next (15 of 16) and holds its tile that tick (15 of 15). They are gone 20 or 21 ticks after they appear (24 of 30 at 21).
- Shots leave its tile nearest the player (start 19, landing 49 client cycles on and 5 more a tile, angle 18), and the hit lands as the shot does:
  - Ranged: animation 8419, projectile 1711 / 1712, synths 4161 and 1965;
  - Magic: projectile 1707 / 1708, synths 4154 and 222, and as it lands graphic 1709 / 1710 on the player with synth 223;
  - prayer-disabling: projectile 1713 / 1714, synths 4154 and 134, and as it lands graphic 1715 / 1716 with synth 135, the prayers off and "Your prayers have been disabled!" in red.
- A Magic run has at most one prayer-disabling attack: 24 of the 31 full Magic runs had exactly one and none had two, at any of the four attacks. Ours: four runs in five get one, at a random attack of the four.
- The style change is heard: a growl 3 ticks after a style's third attack (synth 6997 before Magic, 6996 before Ranged; 70 of 70), then 2 ticks after the fourth the transition animation (8754 to Magic, 8755 to Ranged) with synth 6994 sent twice (66 of 66).
- The tornado summon (animation 8418, synths 4180, 3752 and 975) is one of the four attacks: the first at its 6th to 11th attack, each later one 9 to 14 attacks after the last, and one due on a style's last attack waits for the next. The tornadoes (9025 / 9039) appear 3 ticks later. A tornado's hit shows graphic 1717 / 1718 on the player with area sound 4114.
- The floor tiles' three looks (plain, blue, orange) are one object swap each (`replaceInPlace`, LOC_ADD_CHANGE). The WebGPU client bakes all three when the instance loads (`client/rs/scene/LocLooks.ts`) and shows a change the same frame. Rebuilding the maze's objects instead took 2.5 to 4.5 s, longer than the last blue warning, so players were hurt before seeing it (#12078). The WebGL fallback still rebuilds.
- The stomp: animation 8420, "You're trampled beneath the Hunllef.", synths 4180 and 3752, and the damage 2 ticks on.
- The floor: a pattern is blue (crimson) for 8 / 6 / 4 ticks by its hitpoints' third (Corrupted 7 / 5 / 3), then orange for twice that, and the next starts as it clears. The time is read as each tick comes, so a pattern speeds up when the Hunllef loses a third part-way, and the fight's first pattern stays blue a tick longer. Area sound 1315 plays as a pattern starts and as it turns orange. The patterns are live's sets, shared with the Echo: eight 6x6 squares; then squares and bands; then corners, a ring and the centre.
- Its hit sound (4166) and death sound (4167) come from its definition (`npc-combat-sounds.json`, `npc-combat-defs.json`).
- Its death (rsprox 3285, ticks 2348-2355 and 3413-3420): the death animation (8421, `hunllef_death_part_a`) with the death sound; 3 ticks later its death form (`crystal_hunllef_death`, 9024, Corrupted 9038) with no prayer overhead and animation 8422 (`hunllef_death_part_b`); a tick later the times and the completion count, then what the kill completes, as the screen fades; the Hunllef gone 3 ticks after its death form; and the lobby with "Your reward awaits you in the nearby chest." the tick after. The animation and its sound start on the killing hit's own tick (`animateNow`, `docs/npc-death-timing.md`), the death form 3 ticks on, the times a tick after that, the Hunllef gone 3 ticks after the form and the lobby the tick after, as live does (rsprox 3285 ticks 2348-2355: hit, animation and sounds 4166 and 4167 on 2348, form 2351, times 2352, gone 2354, lobby 2355). It does not wait for a walking Hunllef to stand still, as another NPC's death would.

**Not checked against these fights:** how close it walks (it closes in until the player is within 5 tiles), and when an orange tile hurts. An orange tile hurts a player who ended the last tick on it, as recorded for the Echo's floor (`docs/echo-corrupted-hunllef.md`); the fights above hold only two floor hits.

The Hunllef and its tornadoes are scripted: no default combat, and no drops (the reward is the chest).

## Rewards (Wiki, Reward Chest (The Gauntlet))

When a run ends, a reward waits in the lobby's Reward Chest (37341, a multiloc on varbit 9179). It's kept in the save, and Bryn won't let you back in until you've collected it.

| How the run ended | Reward |
| --- | --- |
| Hunllef killed | 5–9 crystal shards and two rolls on the regular table |
| Corrupted Hunllef killed | 7–12 crystal shards, the Gauntlet cape if you don't own one, and three rolls on the corrupted table |
| Anything else, 50+ points | One item from the incomplete table (27 items, 1/27 each) |
| Anything else, 1–49 points | One item from the junk table (Iwan's flyer, potion, rotten tomato) |
| Anything else, 0 points | Nothing |
| Left by the teleport platform | Nothing |

Death, escaping at the barrier and logging out are all "anything else". The main tables are the Wiki's x/24 weights. Each tertiary item is rolled on its own: elite clue, crystal weapon and armour seeds, the enhanced seed, Youngllef. The elite clue is 1/25 on a regular completion and 1/20 on a Corrupted one, each 5% likelier (1/23, 1/19) once the Elite Combat Achievements tier is reached (Wiki, Reward Chest (The Gauntlet), Tertiary).

**Points** (Wiki):
- 10: a demi-boss, or an attuned-to-perfected upgrade;
- 5: a strong monster, or a basic-to-attuned upgrade;
- 2: a weak monster, or a basic item;
- 1: cooking a paddlefish, or adding crystals to one. The Wiki lists that last one at 2 in one place, but its worked example counts 1.

The chest needs one free slot; anything that doesn't fit goes on the ground. Opening it says "You open the chest." with `human_openchest` (536) and sound 2402 on the click's tick; the loot, its drop and collection log lines and "You find some treasure in the chest!" come one tick later, as in all 126 recorded opens (e.g. rsprox 237/01158 t6313-t6314, 235/03285 t1451-t1452). The reward stays saved until that tick takes it, so a player who logs out in between still finds it waiting next time (`server/tests/gauntlet-chest-logout.test.cjs`).

## Stats and the scoreboard

A completion prints:
- the challenge duration (with your personal best),
- the preparation and Hunllef kill times,
- your completion count.

Your stats are saved in `gauntlet:stats`: completions, deaths and best times per mode.

The lobby Scoreboard (36060) opens interface 639, which has your numbers next to the world's for both modes (the Wiki). The world's totals are kept in `server/data/saves/gauntlet-scoreboard.json`, which is gitignored; plugins have no world store.

## Developer commands

| Command | Does |
| --- | --- |
| `::gauntlet` | Teleports to the lobby. |
| `::gauntletmap [corrupted] [all]` | A maze without a run, to inspect; `all` lights every room. |
| `::gauntletstart [corrupted]` | Starts a run without Bryn's checks; carried items are stored normally. |
| `::gauntletboss` | Ends preparation and takes you to the Hunllef. |
| `::gauntlettime <seconds>` | Sets the preparation time left. |
| `::gauntletgear [basic\|attuned\|perfected]` | During a run: a Hunllef loadout of that tier (default perfected): the armour worn, the bow wielded, the staff, the halberd, 4 Egniol potions, 4 crystal paddlefish and paddlefish in the rest. |
| `::gauntletreward [corrupted] [incomplete\|junk]` | Puts a reward in the lobby chest as if a run just ended: a Gauntlet kill by default. |

## Tests

`server/tests/templated-instance.test.cjs`: turned copies collide like the cache map turned with them, and locs are found where the client draws them.

`server/tests/gauntlet.test.cjs`:
- the layout;
- doorways and the closed rim;
- lighting rooms;
- entry checks and the starting kit;
- the timer, the barrier and Escape;
- death, teleports and logout;
- nodes on their pads, and lit nodes;
- gathering;
- the singing bowl's costs and in-place upgrades, its menu (order, quantity, largest amount, coming back after an item or a message box) and its sound;
- the water pump's sound, and how long floor items last;
- the Egniol chain;
- the teleport crystal's rules;
- monster animations, rooms and demi-bosses (each on its pad, clear of the vines, with no shot through them), the drop rules, and the safe start room;
- the Hunllef: its opening, style cycle and the sounds of a style change, its shots and the prayer-disabling attack, the summon's schedule, the stomp, max hits by armour and prayer, the protection switch, tornado counts and timing, the floor's cycle and patterns, its death sound and death form, and completion;
- the weapons and `::gauntletgear`;
- the reward rule and loot tables, points, the chest, completion messages and stats, and the scoreboard.

`server/tests/gauntlet-rooms.test.cjs`, with a real Player lighting whole mazes: every room is one of the recorded kinds, the pads hold the nodes of 37 recorded rooms, and five filled pads leave every way through a room open.

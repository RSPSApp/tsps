# Edgeville Dungeon

The Edgeville Dungeon's monsters, spawns, kill drops and agility shortcuts come from the general data. This page covers what two plugins add:
- `EdgevilleDungeon` (`server/plugins/areas/EdgevilleDungeon.plugin.js`, units in `edgevilledungeon/`): the brass key door and the area's diary tasks (data: `edgeville-dungeon.json`);
- `GiantLairs` (`server/plugins/bosses/GiantLairs.plugin.js`, units in `giantlairs/`): Obor's and Bryophyta's lairs, with their bosses and chests, and giant bones (data: `giant-boss-lairs.json`).

## Sources

- **rsprox captures:**
  - entering the shed with and without the brass key;
  - Obor's gate, his fight and his chest;
  - Bryophyta's gate, her fight (with growthlings and the logs' axe) and three chest opens;
  - the Bryophyta gate's Check-Count (rsprox.net rec 3275);
  - the odd looking wall pushed both ways (rsprox.net rec 321).
- **The Wiki:** both bosses' stats and max hits; the chest tables (Chest (Obor's lair), Chest (Bryophyta's lair)); the growthling rules; giant bones' 150 Prayer XP.
- **The cache's map:** the gates, rocks, chests, exits and logs.

## The brass key door

From the rats' room (west, ticks 1187-1190):

| Tick | What happens |
| --- | --- |
| The Push, beside the wall | Nothing yet |
| +1 | Invisible walls (38848) replace both leaves, the open leaves (openoddwall_l 1737, openoddwall_r 1735) appear on the tiles west, and scrape (2410) plays |
| +2 | The player is across (live: on +1, the swap tick) |
| +3 | The wall is shut again |

From the dungeon (east, ticks 172-177) the player first stands on the clicked leaf's own tile (3094,9895 or 3094,9896).
Live the player walks from 3094,9894 onto 3094,9895 at t173. A player who stops beside the wall's end, on the tile
north or south of it, steps onto the leaf's tile on the tick after the Push, so they never cross diagonally.
Clicks that would walk them elsewhere are ignored from the Push until the hold (inventory clicks such as Eat still
run), so that step is always taken:

| Tick | What happens |
| --- | --- |
| On the leaf's tile | Scrape (2410) plays |
| +2 | The swap, and the player steps west on the same tick (t175) |
| +4 | The wall is shut again (t177) |

Recorded differences: from the west, the player crosses one tick after the swap, not on it. Every walk-over gate
here does this, because its step is queued after that tick's movement. From the east, a player who stops on 3094,9894
reaches 3094,9895 two ticks after arriving there; live they walk straight on (t172-173), because the client's route
ends on the leaf's tile.

## The lairs

Each player gets their own lair: a private area over the lair's real tiles, with its own boss. Obor's lair shares the dungeon's map region, so on arrival it sends its own song (26, as captured), and the region's song comes back when the lair ends. Bryophyta's lair has a region of its own (554). Leaving, teleporting, dying or logging out ends it. A player who logs back in inside a lair is put outside its gate.

**The gate:**
- **Without a key, before the first unlock:** "The gate is locked shut." (Obor) or "It's locked!" (Bryophyta).
- **With a key:** the key is kept, and from then on the gate opens without one (Wiki).
- **Obor:** "Enter Obor's Lair?" (Yes./No.).
  1. On Yes: the fade and `busy`.
  2. 2 ticks later: in the lair at 3091,9815, with Obor already there.
  3. A tick later: the fade back and "Your key fits the gate, causing it to swing open."
- **Bryophyta:**
  1. The instanced-area warning, then "Are you sure you wish to open it?".
  2. Then straight in, at 3214,9937, with her attacking at once.
- **Check-Count (Bryophyta's gate only):** "You have opened Bryophyta's chest a total of N times.", as a chat line and a mesbox, whether or not the gate was ever unlocked (rsprox capture rec 3275, rev 234, tick 21841). Obor's gates have no such option.

**The chest:**

| Situation | Response |
| --- | --- |
| The boss is alive | "You can't loot the chest whilst Bryophyta is still attacking you!" (Obor's uses his name) |
| The first click after a kill | "You hear the ground rumble..." (Obor) or "You hear the leaves stir..." (Bryophyta); the boss returns 15 ticks later, key or not |
| No key | "You need a Mossy key to open this chest." (Obor's names the Giant key) |
| A key, once per kill | See below |

Opening it:
1. The key is used up, with animation 536 and sound 52.
2. A tick later: "The loot spills out as you open the chest." and "Your Bryophyta chests opened count is: N." (varp 1529 for Obor, 1733 for Bryophyta). The loot lands beside the chest, and the chest shows open.
3. 19 ticks later it closes.

Chest loot goes to the collection log, whose Obor and Bryophyta pages count chests opened.

The chest tables follow the Wiki, rolled by the NPC drop roller (`npc-drops:roll-table`):
- **Both:** a beginner clue every time.
- **Obor:** an ensouled giant head every time, a 1/16 giant key, and the hill giant club at 1/118.
- **Bryophyta:** Bryophyta's essence at 1/118.
- **Gems:** uncut rubies and diamonds always drop together.

**Leaving:**
- **The exit gate (Obor) or the Rock Pile (Bryophyta)** asks first: "Are you sure you want to leave Obor's Lair?" ("Exit the lair." / "Stay."). Obor's has the fade.
- **Quick-exit** leaves straight away.

## Obor

From the capture; stats from the Wiki: 120 HP, max hits 22 (melee) and 26 (ranged), attack speed 6.

| Attack | What happens |
| --- | --- |
| Punch (in reach) | Animation 4666, the hit a tick later. Sometimes a knockback: a 5-tile slide away from him (12212, under `busy`), stopping at walls, with the hit 2 ticks later |
| Boulder (out of reach) | The same swing. A tick later the earthstrike splash (98) and the player knocked down (7210) |
| Stamp | Animation 7183 and a splash (140) on his tile nearest the player. A tick later, rocks fall on every tile to the player's, a tile every 6 client cycles, the player's rockfall animation (7212) timed to the last, and the camera shakes. The hit lands 2 ticks after the stamp |

His ranged attacks do half damage through Protect from Missiles (Wiki). The stamp, the boulder and the knockback give the player their own animation, not a block. Combat methods can now say so: `playsBlockAnimation()`.

He attacks as the player slides into the pit: his first attack came the next tick, as captured.

How often he stamps, knocks back or stays at range isn't documented. The odds in the data are estimates from the capture.

**The pit:** the rocks (29491) slide the player in or out (1148): "You climb into the pit." / "You climb out of the pit."

## Bryophyta

From the capture; stats and rules from the Wiki: 115 HP, max hits 16 (melee) and 10 (magic), attack speed 6, poison 8. Her lair is multi-combat.

- **Attacks:**
  - **Melee:** animation 4658, sometimes poisoning.
  - **Magic:** animation 7173, an earth blast (139) that lands at 46 + 10 client cycles a tile. Its heights are the capture's 172 and 124, stored as 43 and 31 because the server sends projectile heights times 4.
- **Growthlings:**
  - After she has lost 25% of her hitpoints, each attack (and each hit on her) has a 1/5 chance to
    summon three. Only one batch is alive at a time, at least 20 ticks apart. A hit that summons
    nullifies the rest of that hit's splats (Wiki: use multihit specials above 75%).
  - While any lives, she takes no damage. They come up only on tiles that can be walked to from where she
    stands: the void behind the lair's walls is not blocked, and one there could never be pruned.
  - A hit with a woodcutting axe or magic secateurs equipped kills one at once: "You prune the
    Growthling." Battleaxes, the zombie axe and the blessed axe don't count, and the pruning hit
    costs no attack delay.
  - Any other attack gets "Cut the growthling down with an axe or secateurs." It can hurt the growthling but never kill it: the last hit point stays.
- **The logs:**
  - With no axe: "You take a bronze axe from the logs." The axe grows back about 49 ticks later.
  - With an axe: "You already have an axe."

## The members' gate to the Wilderness

The gate between the zombies and the chaos druids (`membergatel` 1727 and `membergater` 1728 at
3131-3132,9917) is a pass-through gate (`PASS_THROUGH_GATES` in `Doors.plugin.js`), from an rsprox capture
(rev 243, ticks 132-146 going north and 398-401 coming back):

1. On arrival both leaves become invisible walls (38848) and the actionless open leaves (1573, 1574) stand one
   tile north, with `iron_door_open` (71).
2. The player walks across on that tick, either way.
3. Two ticks later the gate is shut.

Going north, the Wilderness warning comes first (`WildernessGate.EdgevilleDungeon.js`, rsprox local 1002252 ticks
2395-2404 and 1002220): warning 7's own screen, `wilderness_warningscreen` (475), with the gate shut.
- **No** (pause button 475:1, sub 0) closes it and the gate stays shut; the next Open asks again.
- **Yes** (sub 1) opens the gate the tick after.
- Either answer counts a showing (`cws_warning_7`; 3 to 4 recorded on Yes). The Wiki (Doomsayer) says the toggle
  comes after seven showings and that answering No is a quick way to get it. **Recorded difference:** the one
  recorded No (local 1002252 tick 2401) left the count unchanged.
- Once shown 6 times the screen offers its toggle (475:13); toggled off, or going south, the gate opens at once.

North of it, from y 9920, is the Wilderness (single-way). The chaos druids there are in
[chaos-druids.md](chaos-druids.md).

## Giant bones

- **Take:** "I don't think those will fit in my backpack..."
- **Bury** (their own ground option):
  1. "Bury the bones? (This grants Prayer XP)" ("Yes." / "Yes, and don't ask again." / "No.").
  2. On yes, they're buried where they lie: animation 827, sound 2738 and 150 Prayer XP, with no message.

**Changes this needs:**
- **Client:** a ground item's options other than Take used to just close the menu. They are now sent with their name and number.
- **Server:**
  - a named option other than Take goes to the item's own handler, even in a private area;
  - the pickup hook fires in private areas, as it did before.

## Diary tasks

| Diary | Task | Trigger |
| --- | --- | --- |
| Varrock hard | Squeeze through an obstacle pipe in Edgeville dungeon | The pipe shortcut (Agility emits `agility:obstacle`) |
| Varrock medium | Get a Slayer task from Vannaka | Any assignment from him (Slayer emits `slayer:task-assigned`) |
| Wilderness easy | Kill an Earth Warrior in the Wilderness beneath Edgeville | A kill in the dungeon's Wilderness part |

## Not modelled

- Combat Achievements, and the music unlock lines.
- The "sneaking suspicion" scroll-box message (no clue system).
- The singular wording of the gate's Check-Count at 1 chest (only 0 was recorded; the template is kept).
- Free-to-play drop tables (the members tables are used).
- The giantsoul amulet's teleport, and changing worlds inside a lair.
- The steel key ring.

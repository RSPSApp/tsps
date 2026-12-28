# Picking crops and plants

Wheat, potatoes, onions, cabbages, sweetcorn, flax and nettles are picked through `server/plugins/objects/Pickable.plugin.js`. What each gives and how it depletes is in `server/plugins/objects/data/pickables.json`.

## From rsprox captures

Picking potatoes (Lumbridge) and wheat (Varrock):

| Tick | What the server sends |
| --- | --- |
| The tick the player is beside the plant | animation 827 (`human_pickupfloor`) |
| One tick later | the message ("You pick a potato.", "You pick some grain."), the item, sound 2581, and `loc_del` of the plant for everyone |
| Potato: 50 ticks after the pick started; wheat: 20 | `loc_add_change`, the plant is back |

- **Every pick removed the plant:** both potatoes and wheat.
- **The messages are spam-type:** they can be filtered out. Here they are ordinary game messages.

Picking nettles (Edgeville, rsprox recs 1001702 at tick 15597 and 1000376 at tick 1810):

| Tick | What the server sends |
| --- | --- |
| The tick the player is beside the nettles | animation 827 and sound 2581 |
| Two ticks later | "You pick a handful of nettles.", the nettles (4241), sound 2581 again, and `loc_del` of the nettles |
| 15 ticks after the pick started (rec 1001702) | `loc_add_change`, the nettles are back |

- **Every pick removed the nettles:** both recordings, with gloves worn.

## From the Wiki

| Plant | Item | Seed (members worlds) | Depletes | Respawn |
| --- | --- | --- | --- | --- |
| Wheat | Grain | — | always (capture) | 20 ticks (capture) |
| Potato | Potato | Potato seed, 3/103 in place of the potato | always | 50 ticks |
| Onion | Onion | Onion seed, 3/103 in place of the onion | always | 50 ticks |
| Cabbage | Cabbage | Cabbage seed, 3/103 in place of the cabbage | always | 40 to 80 ticks, depending on world population |
| Sweetcorn | Sweetcorn | Sweetcorn seed, 3/103 in place of the sweetcorn | always, turning into its empty version (51829 → 51831, 51830 → 51832) | estimated at 20 ticks (the Wiki says "a short amount of time") |
| Flax | Flax | — | 3 in 16 picks | 10 ticks (Mod Ash) |
| Nettles | Nettles | — | always (capture) | 15 ticks (capture, one respawn seen) |

The four crop seed drops are the Wiki drop tables' estimated 3/103 (Drop Rate Project), awarded instead of the crop on members worlds. A seed pick sends the seed's own spam line: "You pick a cabbage seed." is recorded in rsprox local 1003006 (rev 243, members world 508, tick 982), and "You pick a potato seed.", "You pick an onion seed." and "You pick a sweetcorn seed." follow that pattern. Draynor Manor's special Cabbage (11494) never gives a seed.

**Nettles need gloves.** Any gloves work except beekeeper's gloves; the Wiki lists the gloves that work, and any worn gloves is an approximation of that list. Without gloves, the player gets no nettles and takes up to 2 damage.

## Redberry and cadava bushes

`server/plugins/objects/BerryBushes.plugin.js`: two berries a bush, and the bush is full again 200 ticks after its last pick starts, in one step. The berry comes a tick after the start, so that is 199 ticks after the last berry: on rsprox.com `e5a183a5aba34df6ae6c1ceb6ee0b4d3` (revision 242, normal world 309) three cadava bushes were emptied at ticks 2838, 2848 and 2864 and went straight from empty to two berries at 3037, 3047 and 3063. Ours: a redberry bush does the same, as no recording I found shows one coming back; and a click whose pick would land on the tick the bush fills up takes nothing, as the one-berry bush is gone by then.

## Caerula bushes

The six caerula bushes north of the Twilight Temple (loc `caerula_bush` 56449, Pick-from) are in `server/plugins/objects/BerryBushes.plugin.js` with the redberry and cadava bushes. The Wiki (Caerula bush, revision 15173185): "picking from it yields unlimited caerula berries per bush". So the bush never changes, and players don't wait for each other. Ours, as I found no recording of one on rsprox.net or rsprox.com (searched by object number, item and words; 56449 in 673 is a dock in the Sailing alpha): the pick is a redberry bush's, animation 2282, the berry and sound 2581 a tick later, no line, and its line for a full inventory.

## Unverified

These are worth checking against captures:
- **Messages:** "You pick an onion.", "You pick a cabbage.", "You pick some sweetcorn.", "You pick some flax." and "You have been stung by the nettles!".
- **Bare-handed nettles:** no capture picks them without gloves, so the sting's timing, and whether the first sound plays, are ours.
- **Crop seeds:** the drop rates are the Wiki's Drop Rate Project estimate; only the cabbage seed pick line is recorded (rsprox local 1003006), so the potato, onion and sweetcorn seed lines are inferred from it.
- **Sweetcorn:** its respawn time.

## Not covered

Other scenery with a Pick option is mostly quest or area content: grapevines, kelp, glowing fungus, rare flowers, black mushrooms, a Farming pineapple plant, and berry bushes ("Pick-from"). These belong to their quests or areas. Banana trees have their own plugin, and "Pick-lock" belongs to Thieving.

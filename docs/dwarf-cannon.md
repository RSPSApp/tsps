# Dwarf multicannon

`server/plugins/items/DwarfCannon.plugin.js`, with its parts in `server/plugins/items/dwarfcannon/`:

| Unit | Contents |
|---|---|
| `Setup` | setting the cannon up |
| `Ammo` | Fire, Empty, Load X |
| `Firing` | turning and shooting |
| `Decay` | breaking, Repair, loss, Pick-up, logout and login |
| `Nulodion` | the 750,000-coin set purchase and getting a lost cannon back |
| `Ornament` | the shattered cannon ornament kit |
| `Restrictions` + `plugins/items/data/cannon-restrictions.json` | where a cannon can't be set up |
| `Data`, `Common` | shared numbers and state |

**Sources:**
- **OSRS captures** (rsprox):
  - a cannon's whole life at the Woodcutting Guild's ents: setup, auto-load, Fire, two shots, Empty, Load X, Pick-up;
  - normal-world rev 241 captures on World 338 (`2026-10-25`) at Greater Demons ([`84ffdbe8` t3029–t3044](https://rsprox.com/recordings/84ffdbe8d95b435bae2eb27d6a739ae5/?from=3029&to=3044) break/repair/firing resume, [`t568–t660`](https://rsprox.com/recordings/84ffdbe8d95b435bae2eb27d6a739ae5/?from=568&to=660) 15 shots), Hellhounds ([`835c79e4` t6412–t6460](https://rsprox.com/recordings/835c79e45b2b4b4780a9079678645039/?from=6412&to=6460) 3 shots) and Suqahs / Kalphites ([`f0d893de` t1535–t1595](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=1535&to=1595) & [`t9590–t9665`](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=9590&to=9665): 70 additional resolved shots spanning distances 1–13 tiles);
- **the OSRS Wiki:** "Dwarf multicannon" (its prohibited-areas list too), "Shattered cannon ornament kit", and Nulodion's transcript;
- **this cache:** ids;
- **Near-Reality's code**, historically, for the firing polygons and most older area outlines. Their central 49 firing tiles are now independently checked against the Wiki diagram; the outer polygons and older outlines remain flagged where unverified.

## Setting up (captured)
"Set-up" on the base marks the player busy (varbit 12393).
- **The base:** two ticks after the click: "You place the cannon base on the ground.". The base (loc 7) appears with the player on its centre tile, and they run off to the tile south of its south-west corner.
- **The other parts:** the stand 2 ticks later, then the barrels and the furnace 3 ticks apart: "You add the stand.", "You add the barrels.", "You add the furnace.", all spam lines, like the base's. The furnace turns it into the cannon (loc 6).
- **Each part:** animation 827, area sound 2876, the part leaves the inventory, and the player faces the cannon.
- **Auto-load:** the tick after the furnace, it loads up to 30 balls: "You load the cannon with 30 cannonballs.".

**Vars:**

| Var | Meaning |
|---|---|
| varp 2 | parts added (1–4) |
| varp 3 | balls loaded |
| varp 4, varp 3551 | the cannon's packed south-west tile `(z << 28) \| (x << 14) \| y` |
| varbit 2180 | the tick of the last part added or last repair (`mcannon_setuptime`) |
| varbit 13672 | broken state (`mcannon_decayed`, bit 21 of varp 2903: `1` while broken, `0` when repaired or cleared) |
| varbit 1968 | the world, modulo 128. **Ours:** 45, world 301 (what the client reports), so the buff bar's cannon ammo, which checks it against the client's world, shows. |

Only changed vars are sent, as in the capture; all of them are sent again on login.

**Refused (our wording, not captured):**
- a second cannon: "You cannot construct more than one cannon at a time.";
- missing or mixed parts: "You need the base, stand, barrels and furnace to set up a cannon.";
- no clear 3×3: "There isn't enough space to set up a cannon here.";
- a restricted area: that area's Wiki message.

**Buff bar timer:** each part also runs `buff_bar_start` (script 5931) with struct 341 ("Cannon decay.") and that tick, as a
repair does; a break runs it with struct 342 ("Cannon broken."). Nothing is sent at a pick-up (rsprox 241/911556 ticks 533-541,
3031 and 3038; 241/911550, 241/911554, 243/975859, 243/975872 and 243/975880 send the same at every part). Not sent: a start at a
login to a standing cannon, which no recording shows.

**Ours:** the setup stops (keeping what's built) if the player walks more than 5 tiles away, logs out, or no longer has the next part.

**Finishing an unfinished cannon (captured, local 1001565 ticks 8747-8756):** using a part on the
owner's unfinished base, stand or barrels carries the setup on. The next part comes 2 ticks after the
use for the stand (each step's usual gap), then the others 3 ticks apart and the balls the tick
after the furnace, as in a whole setup, with the same messages, animation, sound and vars. Any part
of that cannon works: the capture used the stand on the base twice, the second time after the stand
was already on, and got the barrels. A use while a part is already on its way changes nothing.
Someone else's unfinished cannon gives "This isn't your cannon.". **Ours:** a part of the other kind
(plain on ornament) gets "Nothing interesting happens.", and nothing is added if the next part is
missing. The Wiki doesn't cover finishing a cannon.

**No quest requirement:** the Wiki requires the Dwarf Cannon quest. This server leaves it out by choice.

## Firing (captured)
- **Starting:** "Fire" tops the cannon up from the inventory. The next tick varp 1 (`mcannonmulti`) is set to `1 << 20`, and from the tick after, the barrel turns one step a tick, N → NE → … → NW.
- **Each turn:** area sound 2877 (range 10, at the cannon's south-west tile; 261/261 turns across the four audited windows) and `mcannon_<dir>_turn` (514 N … 521 NW).
- **A shot:** on a tick when something is in the direction it faces, it plays `mcannon_<dir>_fire` (506 N … 513 NW) and area sound 1667 (range 10, at the cannon's south-west tile; 89/89 shots across the four audited windows), then turns in the same tick.
- **The ball:** projectile 53 from the cannon's centre, heights 145 → 140 (36 → 35 here), angle 2, progress 11. Flight duration is `25 + 5 * Chebyshev distance(cannon centre, target south-west tile)` client cycles (88/88 shots with resolved target south-west coordinates across [`84ffdbe8` t568–t660](https://rsprox.com/recordings/84ffdbe8d95b435bae2eb27d6a739ae5/?from=568&to=660), [`835c79e4` t6412–t6460](https://rsprox.com/recordings/835c79e45b2b4b4780a9079678645039/?from=6412&to=6460), [`f0d893de` t1535–t1595](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=1535&to=1595) and [`f0d893de` t9590–t9665](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=9590&to=9665), from `d = 1` / `30` cycles to `d = 13` / `90` cycles — plus one off-screen Suqah shot at `f0d893de` t1551 with `endtime = 115` — also matching the Woodcutting Guild capture's `d = 2` / `35` and `d = 3` / `40`).
- **The hit** lands the next tick, as the owner's (kill credit, retaliation), even on long-range shots with flight times over 30 cycles.

**From the Wiki:**
- **Damage:** up to 30, or 35 with granite.
- **Accuracy:** the owner's Ranged roll with a ranged weapon, otherwise melee (any magic staff included), against the target's heavy Ranged defence. A powered staff takes whichever of its Ranged and melee rolls is higher (Wiki, Dwarf multicannon, "Accuracy with powered staves").
- **XP:** 2 Ranged XP per damage, no Hitpoints XP. Core's `PendingHitConfig.experience: false` skips the usual combat XP for these hits.
- **Targets:**
  - in singles, only what fights the owner or nothing at all, and only while the owner isn't fighting something else; in multi, anything attackable;
  - a monster that has risen from a disguise by what it is now: Rock Crabs, Giant Rock Crabs, Swamp Crabs, King Sand Crabs and zygomites are fair targets once awake ([dormant-npcs.md](dormant-npcs.md)). So is one that shows by a quest's stage (the Soulless and the Disciples of Iban, until Underground Pass is done), for an owner who sees it;
  - never sand crabs, ammonite crabs, frost crabs, demonic gorillas, kurasks, the Mage Arena's battle mages or Kolodion (Wiki: "The cannon no longer works on the Mage Arena mages and Kolodion");
  - nor any other the Wiki's infoboxes call immune on every page of its name (`plugins/items/data/cannon-immune-npcs.json`, 174 names as of 31 December 2026), such as Aquanites, Frost dragons, Lava Strykewyrms, Tar Monsters, the Moons of Peril, Vyrewatch and spiritual creatures. Where only some of the monsters of a name are, or a page doesn't say (Jelly, Venator, Callisto), the cannon fires at all of them;
  - nor Sand Snakes and the Watchtower's Ogre shamans, whose pages say so in their text only;
  - never a sea creature (the Sailing creatures in `sea-combat.json`; Wiki, 18 March 2026: "The dwarf multicannon no longer fires at sea creatures.");
  - in line of sight from the cannon's footprint.
  - **Ours:** a target fighting the owner first, otherwise the nearest.
- **Granite:** granite balls load first, and steel only once the granite is used up. Granite fires first (projectile 1443).

**Ours or unverified:**
- **Firing zones:** all 49 tiles in the Wiki's [Cannon Double Shot.png diagram](https://oldschool.runescape.wiki/images/Cannon_Double_Shot.png) match the implemented 0/1/2 shots per revolution, covered by a regression test. The original polygons came from Near-Reality; their direction assignment and shapes outside the diagram remain unverified. Both captured shots fall inside the expected directional zones.
- **Running dry:** "<col=ef1020>Your cannon is out of ammo.</col>" (captured once, rsprox 1510) and the cannon stops.
- **Fire with nothing to load:** "You need to load the cannon with cannonballs first.".
- **Logging out:** the cannon stops firing.
- **Dinh's bulwark on Block** (Wiki): the owner's cannon turns without firing ([dinhs-bulwark.md](dinhs-bulwark.md)). `dwarf-cannon:before-shot` { player, target, allow } asks before each shot.

## Cannonballs (captured)

The existing Combat Achievements tier event raises capacity to 35 (Medium), 45 (Hard) or 60 (Elite), with 30 by default. Setup auto-load, Fire, Load X and its input maximum all use the same capacity.

- **Empty:** "You unload your cannon and receive Steel cannonball x 28." (granite: "Granite cannonball"). Varp 3 goes to 0, and firing stops the next tick. **Ours:** the no-space message.
- **Load X:** the first time, a count prompt "Set load-x cannonballs (1 - 30):", then varbit 17870 and "You will now load 10 cannonballs when using Load-x.". After that it loads that many: "You load the cannon with 10 cannonballs.". Saved per player.

## Pick-up (captured)
"You pick up the cannon. It's really heavy." (spam), synth sound 2581.
- **Vars:** they clear, except that varp 4 keeps the player's tile, as captured.
- **Items:** the parts added so far and every ball come back in the same tick.

Also works on a broken cannon or a part-built one. **Ours:** the no-space message.

## Decay (captured & Wiki)
- **Breaking (captured, [`84ffdbe8`](https://rsprox.com/recordings/84ffdbe8d95b435bae2eb27d6a739ae5/?from=3029&to=3044) t541→t3031; cache struct 341):** 2,490 ticks after the furnace (or last repair) it breaks on the same tick after its final turn, resets its barrel to north (`loc_anim` 514), swaps to the broken multicannon (14916; ornament 43028) with "Repair" and "Pick-up", sets varbit 13672 (`mcannon_decayed`, `varp 2903` bit 21) to `1`, and sends `"<col=ef1020>Your cannon has broken!"` (gamemessage). `varp 1` (`mcannonmulti`) stays set if the cannon was firing. The OSRS Wiki ("Dwarf multicannon", Breaking/Decay/Death) states `"continually set up for 25 minutes"` (2,500 ticks), which is overridden here by rev 241 normal-world capture `84ffdbe8` (World 338, `setuptime` 703381 → break 705871 at t3031, `+2,490`) and cache struct 341 param 1541 (`2490`).
- **Repair (captured, [`84ffdbe8`](https://rsprox.com/recordings/84ffdbe8d95b435bae2eb27d6a739ae5/?from=3029&to=3044) t3037–t3039):** sets varbit 12393 (`busy`) to `1` and plays animation 6845 (`PROFESSOR_FIXING_SCOPE_SCREW_DRIVER`) and synth sound 1770, then one tick later clears varbit 12393 to `0`, restores loc 6 (ornament 43027), updates varbit 2180 (`mcannon_setuptime`) to the current tick, clears varbit 13672 to `0`, resets the 2,490-tick break timer, and sends `"You repair your cannon, restoring it to working order."` (spam). If the cannon was firing when it broke, it resumes turning from north (`515` NE) on the next tick.
- **Loss:** 1,000 more ticks unrepaired (`3,490` ticks total, cache struct 342) and it's gone. Its parts and loaded balls wait at Nulodion, beside those of any cannon lost before; reclaimed ammunition loads into the next cannon that player sets up, up to what it holds.
- **Logout:** the cannon stays up while the owner is logged out. If the server restarts, a cannon saved on a player but missing from the world counts as lost.
- **Private areas:** a cannon belongs to the private area it was set up in: it is seen, heard and used only there, shoots only
  what is in there, and only while its owner is. When the area closes (its owner left, died or logged out) the cannon is lost,
  as after a decay (ours). Only the Ironmen's Kalphite Queen rooms take one ([kalphite-queen.md](kalphite-queen.md)).
- **Lost:** "<col=ef1020>Your cannon has decayed. Speak to Nulodion to get a new one!", on the tick it goes or at the next login (rsprox 1511, 1512).
- **Testing:** `::cannondecay` (developer) breaks your cannon, and on a broken one makes it disappear, each on the next tick.

## Nulodion (Wiki transcript)

The existing generated Nulodion transcript and `Multicannon parts for sale` shop already contain the sale branches. The plugin answers the six-free-slots and 750,000-coin conditions, then consumes payment and grants the four parts, ammo mould and instruction manual on the transcript's existing message. It rechecks funds and space at payment. The generated shop and dialogue JSON are unchanged.

Lost-cannon replacement likewise rechecks inventory space and refuses while another owned cannon is deployed. Decayed/restart-lost cannons retain their loaded steel/granite ammunition, which is restored already loaded at the next setup (matching the Wiki's replacement-ammunition rule). The recovered ammunition is persisted on the player until setup.

He recovers "multiple cannons at once if the player has lost multiple cannons before talking with him" (Wiki: Nulodion, oldid 15422173): the last lost first, each with room for all its parts. **Ours:** the ones there is no room for wait, with the line "Nulodion keeps the rest until you have room for it."; the balls of all that he gave are put together, a setup loads what one cannon holds, steel before granite, and the rest waits for the next setup. The player's `dwarf-cannon:lost` keeps the last lost cannon, with the earlier ones in its `others`.

"I've lost my cannon." follows his transcript, with its conditions answered from the cannon's state:
- still set up somewhere;
- fewer than 4 free slots;
- lost by despawning or world-hopping (a restart here);
- not lost.

"The dwarf gives you a new cannon." hands back the lost cannons' parts, ornament if it was one.

## Ornament kit (Wiki)
- **Applying:** one shattered cannon ornament kit used on each part makes its (or) version.
- **Dismantle:** gives the part and the kit back.
- **No mixing:** ornament and plain parts can't be set up together.
- **Objects:** the ornament cannon uses 43029 base, 43030 stand, 43031 barrels, 43027 cannon and 43028 broken.
- **Animations (not captured):** the cache's matching runs of eight, fire 9230–9237 and turn 9239–9246, taken in the same N-first order as the plain ones.

## Restricted areas
`cannon-restrictions.json` tracks 74 Wiki entries, including the historical Realm of Memories. **62 now have explicit coordinate outlines.** Any private area but the Ironmen's Kalphite Queen rooms is refused, covering Chambers of Xeric, Clan Hall, Nightmare Zone dreams, Theatre of Blood, Tombs of Amascut and player-owned houses during their actual instances. Sailing boats use `BoatManager.getBoatAboard(player)` instead of fixed coordinates. The Realm of Memories page is marked removed since the Cow Boss update; it remains a historical entry, not an exposed live location here.

The 13 initially added outlines use canonical content bounds or the Wiki's own polygon: Ancient Guthixian Temple, Ancient Prison, Bryophyta's lair, Callisto's Den, Hair of the Dog, Kraken Cove, Scurrius' Lair, Silk Chasm, Sorceress's Garden, Ungael, Vet'ion's Rest, Water mill cellar and Zemouregal's Base. Sources are recorded on each entry. Hair of the Dog uses the Wiki's exact polygon; Sorceress's Garden uses the isolated map square enclosing its four cache-flood-filled mazes and central garden.

A further **18 previously missing outlines** are now supported:

- **Feldip Hunter area:** the [Wiki's highlighted-area polygon](https://oldschool.runescape.wiki/w/Feldip_Hunter_area?action=raw), not the broader Feldip Hills location pin.
- **Abyssal Area, Barbarian Assault game/lobby and Jiggig Dungeon:** exact, unpadded source `regionList` definitions from the [Wiki's map generator](https://github.com/osrs-wiki/osrs-wiki-maps/blob/f6fe9b2f5483625aad1de98d45e15fa08b124440/scripts/user_world_defs.json), independently corroborated by RuneLite's GPU region definitions. The Wiki's `basemaps.json` display bounds include padding and were deliberately not used as gameplay boundaries.
- **Forthos Dungeon and Lizardman Caves:** explicit source sections in the active cache's world-map index 19, details archive 0 (Kourend Underground area 32 and Kebos Underground area 33), corroborated by their Wiki locations, captured entrances and cache NPC spawns. Forthos includes the southern Sarachnis chamber, which the older Slayer-area box omits.
- **Ruins of Tapoyauik:** the [Wiki](https://oldschool.runescape.wiki/w/Ruins_of_Tapoyauik) prohibits the whole dungeon. The outline is the three map squares its floors lie in, on every floor: all its monsters, and every tile that can be walked to from them in the active cache, are inside. The Doom of Mokhaiotl's arena, which the Wiki's list names with the ruins, and Amoxliatl's chamber are private areas.
- **Brutus, Mogre Camp, Tonali Cavern, Vanstrom Klause, Tower of Magic and both Uzer Mastaba levels:** their existing canonical quest/Slayer/Area bounds. Tower of Magic checks `quest:get-stage` and is prohibited only during The Ascent of Arceuus (stages 1–13), matching the Wiki's quest-only qualification.
- **Fight Arena interior, both Karuulm wyrm rooms, Alchemical Hydra, all six Scabaras Dungeon room components and Shellbane Gryphon Cave:** naturally closed collision components in active cache `osrs-241_2026-10-20`. Seeds come from the quests, Wiki pins or actual NPC spawns. Regression tests re-flood-fill each component, check its exact extent and verify the enclosing bounds contain no disconnected valid 3×3 cannon location. Normal hydras, drakes and other Karuulm floors remain permitted.
- **Fossil Island offshore bank chest island:** its closed 23-tile land/shore component in terrain region 14908, bounded by full-water tiles and corroborated by the Wiki's [Bank Chest-wreck](https://oldschool.runescape.wiki/w/Bank_Chest-wreck?action=raw) position. This is the offshore island, not the Museum Camp bank polygon.

**Four active outlines remain genuinely unsupported:**

| Area | Missing evidence |
| --- | --- |
| Near Gilbert | The Wiki confirms cannons are disabled around the Pride event, but provides no radius or boundary. Gilbert's `r=3` map square is an NPC marker, not an established prohibition area. The rsprox archive has no recording of its distinctive refusal message. |
| Jormungand's Prison basilisk rooms | The Wiki prohibits the basilisk rooms while explicitly allowing the dagannoth rooms. They form one connected cache component; neither the location page nor the server's multi-combat zone data supplies the dividing boundary. Banning the whole dungeon would block allowed cannoning. |
| Mort'ton and Shades of Mort'ton | Wiki town/minigame pages provide location pins, without a prohibition polygon. The Shade Catacombs explicitly permit cannons, so a broad surrounding dungeon rectangle would be incorrect. |
| Smoke Dungeon task-only room | The Wiki confirms only the western task room is prohibited. Its corridor connects to the permitted public dungeon, preventing a naturally closed component; neither Dusty Aliv's page nor the Wiki's map source definitions establish the exact task boundary. |

These four remain listed without guessed rectangles. Older imported Near-Reality outlines also retain their explicit unverified provenance.

## Follow-ups
- not yet done, from the Wiki: a Forestry event spawning where the cannon stands decays it; the Kalphite Queen, King Black Dragon, thermonuclear smoke devil, God Wars Dungeon inhabitants and the Giant Roc destroy cannons; a very low accuracy bonus can deal 1 instead of 0;
- the four unsupported active outlines listed above, and independent verification of older imported outlines;
- the real messages for the parts marked "ours".

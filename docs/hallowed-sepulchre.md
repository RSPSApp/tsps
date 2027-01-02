# Hallowed Sepulchre

The five-floor Agility minigame under Darkmeyer. Behaviour comes from two live rsprox runs in the osrs-captures index: 1862 (Leagues V, rev 227, floors 1-4, five runs) and 3299 (Grid Master, rev 234, floors 1-5). Both worlds multiply XP (1862 x16, 3299 x15), so the plugin divides it back out. Two more runs, 101743 (rev 227, three runs to floors 4-5) and 104062 (rev 234, floors 1-3), add the floor 2 south and north layouts, the floor 4 north layout, more respawn areas, and the sounds, facings and animation ends the first two were checked against. The OSRS Wiki fills in what the recordings don't show: the coffin loot, the level requirements, the token and the skill obstacles' items.

It covers the lobby, the entry, the five floors with their obstacles and traps, the timer, the coffins and leaving.

## Layout

| File | What it owns |
| --- | --- |
| `HallowedSepulchre.plugin.js` | Registers the parts and the saved attributes. |
| `hallowedsepulchre/Common.HallowedSepulchre.js` | The data, the recorded fades (174 with scripts 948/951), the timer HUD (668), chat helpers, spam lines and weighted rolls. |
| `hallowedsepulchre/Run.HallowedSepulchre.js` | The run: one `TemplatedInstanceArea` per floor and its layout, the timer, crediting a floor, leaving, logout and login recovery, and the floor 5 barriers. |
| `hallowedsepulchre/Lobby.HallowedSepulchre.js` | The Mausoleum Door in and the lobby's stairs out, the lobby stairs, the warning box and "don't ask again", the Mysterious Stranger's tutorial and shards, the crystal shard, the Hallowed token, and the obelisks and return stairs. |
| `hallowedsepulchre/Obstacles.HallowedSepulchre.js` | Drops, middle stairs, platforms, the F4 gate, the F5 stepping stones, the F2 stones and the floor stairs. Also the route hook that walks to each obstacle's start tile. |
| `hallowedsepulchre/Skills.HallowedSepulchre.js` | The grapple pillars, the bridge, the portal, the brazier and its Holy barrier. |
| `hallowedsepulchre/Coffins.HallowedSepulchre.js` | The coffins and the Grand Hallowed Coffin, with the Wiki loot. |
| `hallowedsepulchre/Tools.HallowedSepulchre.js` | The Mysterious Stranger's tool storage (Exchange). |
| `hallowedsepulchre/Traps.HallowedSepulchre.js` | The traps: fire, crossbow, sword and lightning statues, the strange tiles, hits and respawns. |
| `data/hallowed-sepulchre.json` | Floors and layouts, tiles, varbits, messages, XP and loot. Each value is noted as recorded, derived or Wiki. |

The shop ("Mysterious Hallowed Goods", 1455) is generated data, and `Shopkeepers.plugin.js` already opens it from the Stranger's Trade.

## Getting there (recorded)

- **The Mausoleum Door (38574) in Darkmeyer, Enter** (rsprox.net 3050, rev 231): +2 the fade out, +4 the player is in the lobby at (2400, 5969) facing north, +5 the fade in with the lobby music, +7 the fade closes.
- **The lobby's stairs up (38601), Climb-up** (rsprox.net 3050): +2 the fade out, +4 the player is back by the door at (3654, 3384) facing south, +6 the fade in with the Darkmeyer music, +8 the fade closes.
- Neither checks Sins of the Father; the lobby stairs down do. Darkmeyer can be reached during the quest, so a player there hasn't necessarily finished it. No recording shows the door refusing anyone.
- One task keyed to the player owns each passage, so logging out cancels it. Movement is held until the move. Ours: dying or being moved away before the move abandons it, and the lock is left to whatever moved or killed the player. A fade or overlay opened over the passage's own fade is neither overwritten nor closed.

## How a run goes (recorded)

- **The lobby stairs (38452).**
  - Before the Stranger's tutorial (varbit 10408), he stops you.
  - The first talk ends with five crystal shards (varbit 10445). Ours: with no room for them he keeps them, "You don't have enough inventory space.", and the next talk hands them over (`minigame-full-pack.test.cjs`). No recording shows this case.
  - After it, the warning box shows, then "Are you sure you wish to enter?" with "Yes." / "Yes, and don't ask again." / "No.". The second option saves varbit 10409.
  - 52 Agility is needed. `pluginConfig` `"HallowedSepulchre:agilityRequirements": false` drops this check and the floor stairs' (default `true`).
- **Each floor.**
  - The fade. +1: the minimap goes off. +2: the player is in a new instance of the floor's 96x96 source area (12x12 chunks, planes 0-3), on its centre tile. +3: the layout's start tile, facing the layout's way. A layout is a start tile, a facing, and the `*_state` varbits that show which skill obstacles are out. Floor 1 has four, floor 2 four (east, west, south, north), floor 3 two, floor 4 two (south and north) and floor 5 one.
  - +4: "You venture (further) down into the Hallowed Sepulchre.", music 674, and the fade in. The Sepulchre's songs are Area mode's, as recorded; on Single and Shuffle the player's own song goes on.
  - +6: the HUD. +7: the timer's first tick.
- **The timer, in game ticks.**
  - It starts at 202 on floor 1, and each floor adds 200.
  - It runs every tick, with warnings at 2:30, 1:00, 0:30 and 0:10.
  - The floor's last obstacle (a platform, the gate or the stones) stops it: varbit 10413 and script 3443.
  - At 1 the HUD closes and the floor is sealed. The next tick sends "…the door to the next floor closes." (F1-F4) or "…a magical barrier activating." (F5).
- **The floor stairs.**
  - +2: "You have completed Floor N … Total completions: N.", then the time line. A personal best is saved in varbits 10406/10407/10410/10411, with the time as whole seconds (rev 234).
  - Then the Agility XP, and down to the next floor. There is no jingle and no silence: the recordings have jingle 283 and song 147 only where a league task or a grid tile pops up as well (5 of 15 finished floors).
- **Leaving.**
  - An obelisk's Exit asks "Are you sure you wish to leave?". Quick-exit doesn't ask and goes a tick later.
  - A finished floor is credited as the fade goes out.
  - +1: the minimap goes off. +2: "The obelisk teleports you back to the lobby of the Hallowed Sepulchre.", at (2400, 5982). +3: the minimap and the fade in, with the lobby music. +5: the fade closes. The screen stays black until the fade in. The ticks are inferred for a normal world: only 1862 (Leagues V, T20047-T20052) and 3299 (Grid Master, T28447-T28453) have them.
  - An item of Saradomin's restores the run energy on the way out as well (Wiki, [Strategies](https://oldschool.runescape.wiki/w/Hallowed_Sepulchre/Strategies)). A rival's item takes the energy there that it takes on Activate, with sound 1659 but no hit, line or graphic (recorded in local 1000598, a maintainer's own Leagues V recording that isn't public, at T21897, T23225 and T24703). Only Guthix's items are recorded; the same for the other gods, and all of it for Zamorak's, is inferred. What is worn on the tick of the arrival decides, as the energy changes on that tick; ours: no recording changes items on the way out.
  - With the arrival by Exit or Quick-exit come two sounds, both at delay 0: 2655 and then 200 with an item of Saradomin's (1862, T20049, T20952 and T22382) and with no god's item (3299, T28450), and 1659 and then 200 with a rival's (local 1000598, at the three ticks above). An item of Zaros' counts as no god's item. The player faces north there (1862 and 3299, the same four ticks). All three recordings are of special worlds (Leagues V and Grid Master), and the Wiki mentions neither the sounds nor the facing.
  - Ours: Activate clicked after Exit's Yes or Quick-exit is not answered, as the arrival answers what is worn. A walk clicked on the arrival tick clears the turn north. No recording has either click.
  - The stairs back up at a floor's start leave the same way, without the energy, the credit, the sounds or the turn north. Ours: no recording uses them.
  - A crystal shard lands at (2399, 5981) after 3 ticks. Ours: clicked again in those ticks, it costs no second shard.
  - Logging out puts the player in the lobby, and so does a server stop, at the next login.
  - The shard's teleport is the server's own (`TeleportHandler`), outside the Sepulchre and on a floor alike. Recorded (rsprox.net 3299, a Grid Master world, T25323 to T25326): on the click the shard is used up, with animation 714, graphic 111 at height 92 and sound 200 heard 5 tiles round; 3 ticks later the player is in the lobby, the animation ends and its music starts. Ours, as no recording has them: a walk, another item or a death before the landing go as with every other teleport, so a player who dies first stays where they fell; and at sea the boat's warning comes first, if it is on.
  - Ours: a teleport's landing ends the run at once (`teleport:landed`), and a run that ends also ends the hop under way. So a shard or a tablet used while crossing an obstacle takes the player to where it leads.

## The Magical Obelisk's Activate

The prayer is at +1 and the answer at +3. What the player wears decides it ([Wiki](https://oldschool.runescape.wiki/w/Magical_Obelisk)):

| Worn | The obelisk |
| --- | --- |
| An item of Saradomin's | Full run energy, graphic 1237, sound 2655 and "The obelisk senses your loyalty to Saradomin…" (recorded in 1862) |
| No god's item, or one of Zaros' | Only "The obelisk doesn't respond to your lack of faith." (recorded in 3299, T28397-T28409, without a god's item) |
| An item of Armadyl's, Bandos' or Guthix's, whatever else is worn | "The obelisk senses your loyalty to another god…", graphic 76 at height 128, sound 1659, the player's own hurt sound, and 25% run energy and 1 hitpoint are lost (the answer and the hit recorded in local 1000598, T20705-T20708, with Guthix's) |
| An item of Zamorak's, whatever else is worn | The same answer, and all run energy and 3 hitpoints are lost |

- The gods' items are the God Wars Dungeon's own lists (`godwars:god-items`), and by id (`obeliskItems` in the data file) what the Wiki's "Affiliated items" of Saradomin and Zamorak have beyond them: the unblessed symbol, and the painted banners and steel and adamant helms and kiteshields. Guthix has no list there; his are the ones the [Wiki](https://oldschool.runescape.wiki/w/Guthix) says Juna recognises.
- Only Guthix's items are recorded, on a league world. That the other gods' get the same line, graphic and sound is inferred.
- The hurt sound: in local 1000598 each of the ten answers has one of 518 to 521, at delay 20, on the tick of the hit. It is the voice the player's Hit sounds setting chooses, as with any other hit (`playOwnHurtSound`), so 509 or 510 for Type B, which isn't recorded here.
- The amount: in local 1000598 the obelisk halves the energy that is left, on Activate (10000 to 5000) and on leaving. The Wiki says 25%, which is used here as 25 points, never below none; the recording also suggests a share of what is left rather than points.
- Ours: Zamorak's penalty goes before the others', the hit can kill, Activate and then leaving are two answers that each take their own, a player who has left before the answer loses nothing and gets no line, and an item that counts for Saradomin and a rival (the Staff of Light) is Saradomin's.

## Obstacles

Timing counts from the player's last step (A). An object handler runs at A+1.

- **Drops and middle stairs.** All seven recorded drops land by their face: f0 at +1,-3; f1 at -3,+1; f2 at +1,+3; f3 at +3,+1. The floor 4 north drop (recorded in 101743) uses the same rule. A drop jumps at A+3 with sound 2462, lands at A+4 and ends its animation at A+5. The middle stairs fade at A+3, land at A+5 facing the way on, fade back at A+7 and bring the HUD back at A+9. Floor 1's east stairs mirror the west ones about x 2272. Floor 2's south stairs (38468) land at (2511, 5969, 1) and its north stairs (38466) on their own tile a plane down, (2548, 6008, 1).
- **Platforms.** Two hops of two tiles, 2 ticks apart from A+1, each with `human_jump_stones`, 12/27 cycles and sound 2461; the animation ends a tick after the last. Coming from the far side: "You don't see any reason to go back that way.".
- **Stepping stones.** Floor 2's stones (38470, the north layout): one click crosses the whole row, five two-tile hops a tick apart from A+2. Floor 5's three hops also start at A+2. Neither sends an animation end.
- **Gate.** The squeeze at A+2, the animation's end at A+4.
- **Pillars.** Pairs two tiles apart. The swing crosses them from five tiles out on one side to five on the other, starting from the end the player can walk to (a breadth-first search over the instance's collision). This reproduces the recorded F3 swing, 2413 → 2408 → 2403. A click walks the player to the tile in line with the clicked pillar beside the swing tile (1862: (2413,5869) for (2408,5869); 101743: (2283,5834) for (2288,5834)); the player steps onto the swing tile at A+1, faces the pillar at A+2 and fires at A+3 (1862's first attempt and 101743's second). Clicked while already standing on that tile, everything is a tick later: the step at click+1 and the line at click+3 (1862's second, T19458-T19461). Arriving on the swing tile itself, the line is at A+1 (101743's first, a run that ended there). "You fire your grapple…" faces the way across; the swing animation with sounds 2928 and 3503 a tick later, on `hallowed_ranged_grapple` (39523) beside the pair (`dorgesh_grapple_swing` towards it, the reverse away); the moves 4 and 5 ticks after the line; the landing line with sound 2455 at +6.
- **Bridge.** Repair it (Construction 56; two planks with five of their own nails: planks with steel, oak with mithril, teak with adamant, mahogany with rune; a saw and a hammer: any saw or hammer the shared `items/Saws.js` and `items/Hammers.js` accept, carried or wielded, or the Hallowed hammer carried or wielded, which counts only here; Wiki, Hallowed Sepulchre/Strategies: "Having a Hallowed hammer equipped or in the inventory"), then cross from a tile past one end to a tile past the other. Recorded: 5981 → 5975. The repair animation is at A+1, the crossing at A+2. Without the materials, a message box lists them (101743). Floor 5's bridge over the pool is its own loc, `hallowed_construction_pool_multi` (39528), on the same `hallowed_construction_state` (rsprox captures, local 1000598: refused with "The magic of the Hallowed Sepulchre prevents you from building this bridge." once the floor was sealed). Its crossing isn't recorded; ours: the same end-to-end rule, 5864 → 5858 at x 2244.
- **Portal.** Power it with the best Enchant spell the player can cast (the lowest one with the Hallowed focus worn in the shield slot; Wiki, Hallowed Sepulchre/Strategies: "causes you to cast the lowest enchantment spell you have the runes and level for"; the cast at A+1, the power two ticks later), then pass through the middle tile of the five-wide frame, two tiles either side (three on floor 5). Recorded: x 2386, 5839 → 5843; floor 5 2261 ↔ 2255 at y 5835 (101743). The animation ends at A+4. Once the floor is sealed: "The magic of the Hallowed Sepulchre prevents you from using this portal."
- **Brazier.** The Saradomin Brazier on floors 2-4 has two halves, `hallowed_prayer_multi` (39525) and `hallowed_prayer_multi_mirror` (39526). Both are multilocs on `hallowed_prayer_state`, with Sacrifice at 1, and a click on either half does the same thing. Lighting it takes the Wiki's 2 vampyre dust (1 with the Hallowed symbol worn; carried in the pack it saves nothing) and gives 200 Prayer XP. Recorded (rsprox captures, local 1000598): `hallowed_prayer_ashes_offered` 1, the state 2, "You see the flame change as your offerings are accepted." as spam, `human_bone_sacrifice` and sound 958. Without the dust it shows the "You need to bring a suitable offering…" box.
- **Holy barrier.** `hallowed_treasure_prayer_barrier_multi` (39534) is the tile between the brazier's halves, with Pass-through once the state is 2. Recorded (local 1000598: 2519 → 2521 and 2529 → 2527 at y 5960 on floor 2, 2413 → 2415 at y 5828 on floor 3):
  - the player arrives on the tile beside the barrier, faces it the next tick, and the tick after that walks to the far side, two tiles in one tick;
  - on that tick `hallowed_prayer_xp_earned` goes up and the busy varbit is set, and busy clears two ticks later;
  - there is no message.
  Agility XP is the Wiki's 50 on floor 2 and 75 on floors 3 and 4, for the first crossing and the return only (recorded 800/16 and 1,200/16).
  The recording is without the Hallowed symbol: 5 ticks from arrival. The [Wiki](https://oldschool.runescape.wiki/w/Hallowed_symbol) gives 4 with the symbol worn; ours: the busy hold is the tick it saves (busy clears one tick after the walk), as no recording has the symbol worn.
- **Floor varbits.** Each floor start clears the four `*_xp_earned` varbits and `hallowed_prayer_ashes_offered` along with the state varbits, as recorded.
- **Coffins.**
  - +2 the picklock; +5 "You successfully disarm the trap on the coffin!" and 200 Thieving XP; +6 "You push the coffin lid aside."; +8 the loot, with one "received a drop" line per item.
  - The loot is the Wiki's: marks by floor, a low/mid/high tier, and the strange old lockpick.
  - Each coffin is a multiloc on its own looted varbit. Floor 5 has two more, past its grapple pillars and past its portal: `hallowed_f5_grapple_coffin` (39536, `hallowed_floor5_grapple_looted`) and `hallowed_f5_portal_coffin` (39537, `hallowed_floor5_portal_looted`). Recorded (rsprox captures, local 1000598 ticks 24086-24095 and 24296-24304): they open with the same picklock, disarm, lid and loot ticks, the loot sets their varbit and `hallowed_normal_chest_count`, and both varbits go back to 0 when the run ends.
  - The [Jagex update](https://secure.runescape.com/m=news/summer-sweep-up---agility--chambers-of-xeric-changes?oldschool=1) gives the Grand Hallowed Coffin requirements as 84 Thieving or 92 Agility, boostable. Its loot is 8-10 marks, the high table, and Ring of endurance at 1/200.
- **The floor 5 barriers.** `hallowed_final_chest_barrier` (39540) is a multiloc on the timer varbit. Both its variants are solid in the cache, so the floor lifts their collision until the timer runs out.

## Traps (recorded)

Each floor finds its traps among the cache map's locs in its own instance. Every cycle counts from the floor's start, so a floor plays the same on every run.

- **Fire (Wizard statues).**
  - Floors 1-2: 38409-38412 fire every 8 ticks; 38413-38415 never fire.
  - Floors 3-5: each statue tile is in group A, B or both (a table from the recordings).
  - Floor 4's north corridor (blasts x 2518-2537, y 5877-5879) has a cycle of its own, 40 ticks: neighbours take turns, so each tile rests through one burn in three and a player runs from rest to rest. Recorded in rsprox 227/910631: all three visits, every burn on the floor explained.
  - Each statue burns the blast tile in front of it (38427), two ticks after its ready.
  - Standing on the blast as it starts is a hit; stepping onto it while it burns is a hit the tick after.
  - The statue's and blast's animations are sent every tick, idle between attacks.
- **Crossbows.**
  - Three lanes per statue: floors 1-2 shoot one random lane, floors 3-5 two.
  - Each tick of the attack every lane is sent its animation: the fired lanes their frame, the rest idle.
  - The bolt starts 4 tiles out (5 for tier 3) and sweeps 3 or 4 tiles a tick to its lane's recorded end, then goes.
- **Swords.** The 3x3 sword goes out at the tier's step to the far point, holds, comes back, and is caught 2 ticks later. Meanwhile the statue shows its `_thrown` loc. Each statue has its own row in the data.
- **Lightning (floors 4-5).** A checkerboard in front of the statue: a 3x3 X, or 5x3 on floor 5. It stuns ("You are stunned!") for 2 ticks and never damages; the stun's spotanim is cleared after 2 ticks.
- **Strange tiles.** A forward tile pushes the player on along their corridor, a backward one back, 3-10 tiles as far as walkable (1862 and 3299 pushed 3-7, 101743 up to 10). A tile fires the tick after the player arrives, unless it is resting; then it waits for its next telegraph.
- **Hits.**
  - Damage is 1-3, 2-4 or 3-5 by the trap's tier.
  - Without the ring, a hit stepped into plays the death animation and fade at +2, moves the player to the checkpoint at +4 (clearing any spotanim), fades in at +5 and brings the HUD back at +7. A hit taken standing still does each a tick sooner (+1/+3/+4/+6), in all four recordings. The HUD alone does not establish the exact movement-unlock tick.
  - The timer doesn't stop.
  - The checkpoints are the recordings' 29 corridor zones; elsewhere the floor's last landing is used.
  - On floor 3's layout B, the level-1 corridor uses the west drop's landing, as live (varbit 10395).
  - An equipped Hallowed ring prevents environmental-trap damage and skips the ordinary death/fade recovery, returning to the existing modeled checkpoint. This faster return is a TSPS interpretation of the [ring's effect](https://oldschool.runescape.wiki/w/Hallowed_ring); exact ring timing and every ring-specific return tile have not been captured. A separate lightning stun still holds movement.

## Tool storage

Exchange on the Mysterious Stranger opens Hallowed Sepulchre Equipment Storage. Rev 227 recording 1862 opens `hallowed_tools` (666) as the main modal and `hallowed_tool_side` (632) as the side modal, after script 917 [-1, -1], with OP1 on the four quantity buttons. The client draws both screens from the `hallowed_storage_*` varbits and the inventory. Store, Remove, Store-all and Withdraw-all follow the ops that `[proc,hallowed_tools_main_update]` and `_side_update` set for the selected quantity (`farming_tools_selectedquantity`, shared with the leprechaun through enum 342). The caps come from enum 342, as the Wiki gives them: 1 of each tool and 1000 Hallowed tokens, which don't stack. The stored amounts are saved in `hallowed:stored-tools`. No message is recorded, so moving tools sends none.

## Not yet

- Death handling beyond the run ending (no recording has a death inside).
- The ambient NPCs.
- The clue and Mysterious page tertiaries.
- Failing a portal frame or bending the bridge's nails: the Wiki gives no rates (its Portal frame table says "Unknown"), so neither fails here, and the Hallowed focus's guaranteed success and the Hallowed hammer's unbent nails change nothing yet. The focus's speed-up is not stated as a number either.
- Casting a chosen Enchant spell on a portal frame by hand (Wiki, Portal frame).
- The `hallowed_pb_reset_1`-`7` varbits live sets to 1 as the Mausoleum Door fades (rsprox.net 3050); what they gate isn't known.

## Tests

`server/tests/hallowed-sepulchre.test.cjs` builds real floor instances from the cache. It covers:
- the Mausoleum Door in and the lobby stairs out, tick by tick, and the passage given up on a death, a teleport, a newer fade or a logout;
- the entry and its menu; the layouts and the timer;
- every obstacle kind;
- the recorded pillar, bridge, portal and Holy barrier crossings, the brazier from either half, and the drop face rule;
- the bridge's tools (any shared saw or hammer, wielded too, and the Hallowed hammer) and the Hallowed focus's lowest Enchant;
- the pillar start found by walking;
- the coffins and loot tables;
- the shard, the token and logout;
- double clicks; leaving mid-fade; teleporting away during the entry;
- the floor 5 barriers;
- the traps: the recorded fire pair, bolt lane (2260 → 2246) and owl sword, a lightning patch, pads, checkpoints, stepping in a tick late, and holds not carrying over.

`server/tests/hallowed-sepulchre-obelisk.test.cjs` loads every plugin and clicks with the client's own messages. It covers:
- what the obelisk does for each god's item, tick by tick for a rival's, and two clicks during one prayer or one shard's teleport;
- the hurt sound with a rival's hit, once and for each voice;
- Exit and Quick-exit tick by tick, and on arrival what each god's item does, the two sounds and the turn north;
- at each tick of the prayer or the way out: an item taken off or put on, a second click, a death, a logout and a server stop, completed and called off;
- the stairs back up, which answer nothing and are silent;
- a fade another scene opens, and being moved away on arrival;
- the floor stairs without the jingle and the silence.

`server/tests/hallowed-shard-hold.test.cjs` clicks a crystal shard with every plugin loaded. It covers:
- the recorded cast, sound and landing;
- another shard, a teleport tablet and a walk clicked on each tick before the landing, and a death on each;
- a death on a floor, a shard clicked while floor 2's stepping stones are being crossed, and a tablet clicked with floor 5's.

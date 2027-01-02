# Scurrius

Scurrius, the Rat King, in the Varrock Sewers, built from the OSRS Wiki ([Scurrius](https://oldschool.runescape.wiki/w/Scurrius), [Scurrius/Strategies](https://oldschool.runescape.wiki/w/Scurrius/Strategies), [Food Pile](https://oldschool.runescape.wiki/w/Food_Pile), [Historian Aldo](https://oldschool.runescape.wiki/w/Historian_Aldo)) and checked against live rsprox captures (<https://rsprox.net/database>; recordings 75, 83-86, 96, 1839, 1845, 2149-2176, 2183-2188 on revs 227-228 and 3275, 3279 on rev 234). Those are all Leagues or event worlds, so their damage numbers and kill times are no guide; animations, tiles, timings and messages are. A later live capture on a main-game world (rev 241, 2026-10-26: six solo kills, first kill on the account) settles the fight's phases, the projectiles and Aldo; facts from it are marked "live". The plugin is `server/plugins/bosses/Scurrius.plugin.js`, with its units in `server/plugins/bosses/scurrius/`.

| File | What it owns |
| --- | --- |
| `Common.Scurrius.js` | Ids, tiles, animations, graphics, sounds, small helpers. |
| `Lair.Scurrius.js` | The broken bars and sewage water, the public lair and private instances, spawns and respawns, the boss HUD. |
| `Fight.Scurrius.js` | The combat method: phases, feeding, the walk to the middle, rubble, rats. |
| `FoodPile.Scurrius.js` | Eating from a food pile. |
| `Kills.Scurrius.js` | Kill count and loot (MVP and non-MVP). |
| `Aldo.Scurrius.js` | Historian Aldo's spine trade and the antique lamp. |
| `Patrol.Scurrius.js` | The sewer patrol outside the boss room. |

Ticks count from the action named; captured gamevals are in brackets.

## The lair

- **NPCs:** 7221 (`rat_boss_normal`, public, 1500 hitpoints) and 7222 (`rat_boss_instance`, private, 500). Both are 3x3. The rats are 7223 (`rat_boss_giant_rat`, 2x2, 15 hitpoints).
- **Broken bars** (14203, `rat_boss_entrance`) at (3282, 9867): Climb-through (normal), Climb-through (private), Peek (normal). Until the player picks "Yes, and don't ask again." (varbit 9589 `rat_boss_enter_warning` = 1), each climb asks "Are you sure you want to climb through the broken bars? (normal)" (or "(private)") with "Yes.", "Yes, and don't ask again." and "No.".
- **Climbing through:** +0 `human_reachforladder` (828), sound 7655, busy, fade out (174 with script 948 `[0, 255, 0, 0, 50]`); +1 minimap off (6719 = 2); +3 the move to (3290, 9868); +4 minimap back on, fade in, Oh Rats! (777); +6 the overlay closes. A private climb builds the instance and spawns its Scurrius on the move tick.
- **Peek:** "There are no adventurers through the broken bars." (captured). With players inside, "There is 1 adventurer..." and "There are N adventurers..." follow the wording of the other bosses' Peek lines (Nex, the Nightmare, Zalcano); the lair's own were not captured.
- **Sewage water** (14204, `rat_boss_exit`) at (3288, 9867): Cross plays `emote_think` (857) and sound 7655, then the fade, the move to (3279, 9869) on +2 and the fade in with Scape Cave (144) on +4; Quick-escape is the same without the emote.
- **The boss HUD** (interface 303, through the BossHud plugin) shows the room's Scurrius while the player is inside: 1683 = 7221 and 6100 = 1500 in the public lair, 7222 and 500 in an instance.
- **Re-entry:** after the move out over the water, the bars refuse the player for 26 ticks (recordings 83, 86, 2155; Wiki: about 15 seconds) with "You are exhausted after climbing over the broken bars. Please wait for another N seconds." (whole seconds left, rounded down; "another second." for the last).
- **No fires:** "It's far too damp for you to light a fire here." (Wiki), through Firemaking's `firemaking:can-light` event.
- **Graves:** a death in the lair leaves the grave beside Historian Aldo (Wiki), at (3276, 9871) (the tile is an estimate; no capture shows one), through Gravestones' `gravestones:grave-location`.
- **Instances** are a PrivateArea over the lair's tiles. Leaving one (the water, a teleport, death, logging out) ends it with its Scurrius and rats; logging back in after a logout there puts the player outside the water.
- **Respawn:** Scurrius appears at (3301, 9867) facing south with `npc_rat_boss_spawn_01` (10686), and attacks 4 ticks later. He is removed 5 ticks into his death animation (`npc_rat_boss_death_01`, 10705), and the next one comes 29 ticks after that (live: 5 of 5; Wiki: 30).
- **Aggression:** the public lair is a scripted arena, not open-world hunting. Its Scurrius is spawned with `combat:no-retreat`, the same exemption a private instance already gets from being a `PrivateArea`, so a player anywhere in the room stays his target even when a phase gives him melee reach (between feeding rounds). Target validity still ends the fight when the player leaves, and the death/respawn cycle is unchanged.
- **The boss HUD** appears as he attacks, 4 ticks after the spawn, and starts fading 4 ticks after he is removed (clearing 4 ticks later), as live.
- **Historian Aldo** stands at (3275, 9871), facing south, as `rat_boss_biologist` (12606), which the cache shows by varbit 9586 (`rat_boss_biologist_npc`): 7226 (Talk-to) at 0, 7615 (Talk-to, Trade) at 1. Live, a new account sees 7226; the varbit is set as the player continues past his lamp line ("If you don't want a bone weapon, I can also trade you a lamp...") in "Can you tell me about Scurrius' spine?" (recording 83). It is kept as a saved attribute and sent again at login.

## The fight

| Phase | When | Attacks (captured share) | Speed |
| --- | --- | --- | --- |
| One | Start | Beside his target: tail swipe 10693 (`attack_melee_02`) 70%, stomp 10698 30% (live 24:10). Out of reach: stomp | 4 |
| Eating | 80%, then again after each spell of swipes | Magic 10697 with 2639 on him, ranged 10695, stomp 10699, rats 10703 (4:4:2:1; live 18:18:7:2) | 6 or 7 |
| Between rounds | After each round of eating | Tail swipes only (live 26 of 26), three to five, then back to a pile; stomps only when stuck out of reach | 4 |
| Enraged | 30% | Magic 10696 with 2638, ranged 10694, stomp 10698, rats 10706 (2:2:3:1; live 8:8:13:4) | 4 |

- **Phase one and two by distance:** the captured shares split by where the player stood when he attacked. Within a tile of him, solo instances show 95 tail swipes to 21 stomps; further away, 46 stomps to 11 swipes. So he stomps from range while walking in (the generic `combat:close-in` flag), and steps round to an edge for the swipe as before. Stomps can follow stomps (a third of the time in phase one, up to five in a row), so nothing stops that. Overall that is still the 7:3 the table used to give.
- **To the food:** at 80% he runs (two tiles a tick) to one of the three piles and stands on (3297, 9873), (3304, 9866) or (3298, 9860), facing (3298, 9876), (3307, 9867) or (3299, 9859). His eating idle 10689 is his base animation (`bas`) from his arrival until he gets up. His first turn comes two ticks after he arrives.
- **Eating in rounds (live):** each turn at the pile is a heal of 5 or 10 per player in the room (heal hitsplat 6; live, 42 solo heals: 10 in 26 of the 38 taken with none of his rats alive, so 10 at 2:1, and 5 in all 4 taken while some were, a small sample that fits the Wiki's rats getting in the way of his healing) with an attack on the same tick or the next, 6 or 7 ticks apart. After three to five heals (live: 3, 3, 3, 4, 4, 4, 5, 5, 5, 5 over 10 full rounds) he gets up, in 3 rounds of 10 with a last stomp. He then walks two tiles in a straight line, any way but towards the pile, a tick after he gets up (5 ticks after a last stomp), whatever the player does (11 of 11). Then he swipes three to five times (live: 3, 3, 3, 4, 4, 5) and, about two ticks after the last swipe, runs back to a pile (the same one in 5 of 6 kills) for another round. The rounds go on until 30% (two in every live kill, which ended there; the Wiki's "eats ten times, heals five" fits that). Damage doesn't stop a round, and his damage taken while eating is not reduced (live: the player's hits averaged 18.6 eating, against about 20 otherwise, max 45 both).
- **Stuck between rounds:** he walks in to swipe whenever he can (captured: step-offs ending 2-4 tiles from the player, then a walk in and a swipe, recordings 2160 and 2183). Only after an attack cycle (4 ticks) out of reach without a step, with something walling him off, does he stomp from range while trying to close in, and each stomp counts as one of his three to five turns, so he always goes back to eat. No capture shows him walled off; it used to leave him waiting for a swipe he could never make (#4061).
- **Over his rats:** he steps onto NPCs, so his giant rats never wall him off (rsprox local 20261210T011657, rev 243, solo: walking in after a step-off he stepped onto a rat standing in his way at ticks 115 and 176, the second time covering its whole 2x2 body, and swiped the player from over it on tick 177). In recordings 84, 1839 and 1845 he steps onto a standing rat 249 times, nearly all on his runs to the middle or a pile, which already passed them. He still holds his own tiles against them: in recording 1845, rat 62974 stood on (3303, 9864) from tick 6486 to 6501 while he ate at the east pile, its only step towards the player (north) onto his tile (3304, 9866), and stepped north on tick 6502, as his walk off cleared that column. So he passes NPCs but is not outside entity collision (`movement:walk-through-npcs`, docs/entity-collision.md). Ours: players still stop him; no recording has a player in his way. Before, a rat in his way held him until the stuck stomp.
- **To the middle:** at 30% he runs to (3298, 9867) and stays there; his first attack comes two ticks after he arrives. He never turns to his target there (live, every enraged spell: no facing with magic, ranged or rats); he faces the way his last step went until a stomp, which turns him to his target's tile on the stomp's tick. If he heals above 30% he goes back to eating (Wiki).
- **His runs and walks** pause his attacks. Players in his way don't block him and hits don't stop him (the generic `combat:no-retaliate` flag), and he faces where he walks. While he eats he keeps facing the pile, attacks included (captured: his facing is re-sent with each heal), through a new generic `combat:keep-facing` flag in Combat.
- **Magic and ranged:** every player in the room, not just his target (rsprox captures, recording 84 in the public lair: each cast sent one projectile per player there, two to six at once, all from the same tile, and a player still on the entrance tile got one; the watcher outside got neither a projectile nor the cast sound; #4192). Each player gets their own projectile, cast sound and hit (a solo target hears the cast sound; the other players' sounds and hits aren't in a capture, since the recorder stood outside). Projectiles 2640 and 2642, cycles 30 to 120, heights 50 to 25 (rsprox prints `map_projanim_v2` heights four times over: 200 to 100), angle 40, progress 0, with no source actor. The hit and impact land 4 ticks after the cast, whatever the distance, as the flight ends (live: 47 of 52 casts; the other 5 never landed, as he died first). They used to land a tick early. Live, the flight starts from a back corner of his 3x3 body, on his left for ranged and his right for magic, relative to where he faces (every cast at all three piles: at the east pile ranged from his north-west tile, magic from his south-west). In the middle the corner follows the way he faces (his last step in, then his last stomp's tile), which matches every enraged cast checked (recording ticks 5370, 5374, 5540, 5544, 6069, 6077, 6081). Cast sounds 7700 (magic) and 7722 (ranged). On the player, at height 100: the fur ball's impact 2643 with sound 7696; the bolt's 2641 with sound 7670, or a splash (85, sound 227) when it misses. Melee lands on the swing's tick. The hit is rolled as it lands, in the player's turn after their clicks that tick, with whatever protection prayer is up then, so switching prayer during the flight, or on the landing tick, blocks it (Wiki: "can be blocked with late reactions"). It used to be rolled at the cast, so a late switch let it through in full (#1514).
- **Max hits (Wiki):** solo 13 melee, 8 magic, 7 ranged, 15-22 rubble; public 13, 14, 13 and 15-24.
- **Rubble:** twelve tiles (12 in 641 of 989 captured stomps, fewer where they overlapped), always one under each player and the rest anywhere on the floor (x 3290-3306, y 9860-9875). Each tile gets 2644 (`vfx_rat_boss_falling_debris_01`) with delay 60 and the area sound 4175 (delay 240, range 5); the stomp itself plays area sounds 7699 and 7667 at the middle of the room. Rubble hits land 9 ticks after the stomp, on players who stood on a rubble tile at the end of the tick before. Across the 29 recordings with stomps, 68 of 93 such players were hit on that tick, against 1 of 437 at 5 ticks. The falling sound's 240-cycle delay (8 ticks) agrees. It used to be 5 ticks, so the hit came about four ticks before the rock.
- **Rats:** six at once, two ticks into the call, on random floor tiles, each on a tile of its own with room for its 2x2 body (captured: no two rats of a wave on one tile in 203 waves, though 10 waves had overlapping bodies); at most twelve waves (Wiki), calls at least 41 ticks apart (the shortest of 27 captured gaps), and never while any of his rats live (live: all 6 calls came with none left, and none in 27 attacks while some were). Every call plays area sound 7717 (delay 90), eating or in the middle. Any player's hit kills a rat, and rat bone weapons hit them without an attack delay (Wiki). Their bites (up to 4) hit 0-1 through Protect from Melee (Wiki; rsprox captures with the prayer on: 1 on 73 ticks, 0 on 15, both on 3), read as the bite lands in the player's turn. They stay after Scurrius dies.

## Loot and kill count

- "Your Scurrius kill count is: <col=ff0000>N</col>." for everyone who damaged him, on the tick the loot drops (varp 4079 `total_rat_boss_kills`, through Combat Achievements).
- The loot lands on his middle tile. In an instance, and for the top damager in the public lair, it is the MVP table (`scurrius` in `npc-drops.json`); everyone else who helped in the public lair rolls the non-MVP table (`scurrius_2`), each seeing only their own.
- Only one player gets a spine per kill (Wiki): the top damager's roll first.
- Ironmen in a group kill get only medium clue scrolls (Wiki): the Ironman plugin's shared-kill rule asks `ironman:shared-kill-keeps`, and Scurrius keeps the clue. Each helper's share goes through `npc-drops:roll` like the killer's, so the rule and the collection log see it.

## Food piles

- 14205 and 14206 ("Food Pile", Eat), 2x2 each: north (3298, 9876), east (3307, 9867), south (3298, 9858).
- Out of combat, once every ten minutes: +0 `human_pickupfloor` (827); +1 `human_eat` (829), sound 2393, "You take food from the food pile and eat it, restoring your hitpoints.", hitpoints to full, varbit 9581 (`rat_boss_food_pile_player_eat_delay`) = 10, counting down a minute at a time.
- Refusals: "You cannot eat from the food pile while in combat." (while attacking, and through 7 ticks after the last hit taken, even when the monster that hit is dead: rsprox 1839 t802-809, 2155 t2894-2902), "You ate from the food pile recently. The foul stench prevents you eating from it for another # minutes." and "You already have full Hitpoints.".

## Historian Aldo

- Talk-to plays his Wiki transcript (`npc-dialogues.json`).
- Trade asks “Trade your Scurrius spines for a bone weapon or combat lamp?” with “Weapon.” and “Combat lamp.” when the player has a spine and can pay for a weapon he can make. The lamp option opens the same confirmation as a lamp-only trade. The two-option menu is captured at tick 20909. [RSProx 227/83](https://rsprox.net/download/83)
- The lamp trade, or a spine used on him (after "Ah, a Scurrius spine! A captivating subject indeed..."): with no spine, "Ah, I'll need one of Scurrius' spines to do that. Perhaps you could fetch me one?"; with one, "Trade Scurrius' spine for a combat lamp?"; with several, "Trade ALL your Scurrius spines for combat lamps?". Yes swaps every spine for an Antique lamp (28800) with "Aldo gives you an Antique lamp for Scurrius' spine." (or "some Antique lamps for Scurrius' spines.") in an item box.
- The weapon option uses the crafting branch of his Talk-to transcript. Both routes skip the weapon menu when exactly one weapon is makeable. In ticks 20921–20930 Aldo explains the fee, says “Okay, I'll make you the Bone shortbow.” (chat type 114, head 12606, expression 567) and takes the fee and materials when the item box appears (interface 193, chat type 115, item 28794). Using a spine and accepting a lamp is captured at ticks 21882–21890. [RSProx 227/83](https://rsprox.net/download/83) · [Historian Aldo dialogue, rev 15255757](https://oldschool.runescape.wiki/w/Special:PermanentLink/15255757)
- The lamp (Rub): "Choose the skill you wish to gain XP in." with "Attack.", "Strength.", "Defence.", "Prayer.", "More options...", then "Ranged.", "Magic.", "Hitpoints.", "Previous options...". 5,000 experience, or 3,500 in Prayer, with sound 2655 and "<col=0000ff>Your wish has been granted!</col><br>You have been awarded 5,000 Defence XP!".

## Rat bone weapons

`server/plugins/items/RatBoneWeapons.plugin.js`, with units in `server/plugins/items/ratboneweapons/` (Wiki: Bone mace, Bone shortbow, Bone staff, Rat bone weapons; captured in recordings 86, 2152-2156).

- **Rats:** the Wiki's rat attribute list, by name, in `server/plugins/items/data/rat-bone-weapons.json` (Blessed giant rat, Brine rat, Crypt rat, Dungeon rat, Giant crypt rat, Giant rat, Rat, Scurrius, Zombie rat), since the monster dump has no rat attribute; a future dump's `rat` attribute counts too.
- **In a fight:** anything else is refused with "You can only use this weapon against rats." (captured), and melee and ranged get +10 maximum hit against rats (Wiki). Against Scurrius' rats there is no attack delay (the Scurrius plugin).
- **Making them yourself:** 300 experience each.

| Weapon | How | Level | Animation | Message when a tool is missing |
| --- | --- | --- | --- | --- |
| Bone mace (28792, `rat_bone_mace`) | Spine on an anvil, with a rune mace and a hammer | 35 Smithing | 898 `human_smithing` | "You'll need a hammer to do that." |
| Bone shortbow (28794, `rat_bone_bow`) | Yew shortbow with the spine, and a knife | 35 Fletching | 6682 `stringing_yew_shortbow` | "You'll need a Knife to do that." |
| Bone staff (28796, `rat_bone_staff`) | Battlestaff with the spine, 1,000 chaos runes and a chisel | 35 Crafting | 7531 `human_battlestaff_crafting`, graphic 2637, sound 2585 | "You'll need a Chisel to do that." |

  Success shows "You attach the Scurrius' spine to the Yew shortbow to create the Bone shortbow." (and so on) in an item box. The spine used on a rune mace says "I should probably smith this at an anvil..."; a staff without the runes "You need 1,000 chaos runes and a Scurrius' spine to create the Bone staff.". The low-level message ("You need a Crafting level of 35 to do that.") was not captured.
- **Historian Aldo** makes any of them for 50,000 coins, with no level or tool, through his Talk-to transcript: its materials conditions are answered, and "Aldo handed the Bone mace to you." takes the fee and materials and shows the weapon. Without them for the chosen weapon he says "Come back when you have all the necessary materials.".
- **The bone staff** holds the 1,000 chaos runes it was made with as charges, up to 20,000, one a cast.
  - Chaos runes on it ask "How many chaos runes do you wish to add? (0 - N)"; when full, "Your Bone staff is already fully charged.".
  - Check: "Your Bone staff has N charges remaining.". Uncharge: "You uncharge your Bone staff." in an item box, returning the runes, or "Your Bone staff has no charges to remove.".
  - Its spell (Wiki): max hit floor(Magic / 3) + 5, plus the +10; attack speed 4; 8 tiles, 10 on Longrange ([Attack range](https://oldschool.runescape.wiki/w/Attack_range)); 35 base Magic experience on a successful hit. That experience is added by the plugin, since the engine doesn't add combat spells' base experience.
  - Captured cast (local rsprox capture `20261220T070125`, revision 243, a normal world: 20 casts at Scurrius, 5 hits and 15 splashes, in all three styles; and `20261220T072816`, the same, 16 casts): animation 393, graphic 2645, synth sound 178 (`shadow_cast`), and projectile 2647 (cycles 46 to 46 + 10 a tile, measured to his nearest tile, height 45 to 23, angle 10, progress 64).
  - The impact is sent with the cast, delayed to the projectile's end: 2646 at height 124 with area sound 7617 (`rat_boss_bone_staff_defend_1`) on a hit, or 85 at height 124 with area sound 227 on a splash. The hit lands `ceil(end / 30)` ticks after the cast, 2, 3, 3, 3, 4 and 4 ticks at 1 to 6 tiles. The engine's usual magic hit delay shows it then, so the staff sets none of its own.
  - A cast spends one charge and says nothing: Check read 3,980 and then 3,975 after five casts (`20261220T072816`, ticks 33-326), and none of the 36 casts in the two recordings sent a message. "Your weapon has N charges remaining." on every cast was captured only on a Leagues world that never used up charges (always 20,000).
  - With no off-hand it blocks with `human_stafforb_block` (420), all 14 blocks in `20261220T072816`; a defender or shield shows its own block.
- **The bone shortbow** (`20261220T072816`, 59 shots with rune arrows, in all three styles): `human_bow` (426), `rune_arrow_launch` (24, height 96), synth sound `arrowlaunch2` (2693) and projectile 15 (cycles 41 to 46 + 5 a tile). Hits land 2 ticks after a shot from 1 tile, 3 from 4 and 7, 4 from 9. It blocks with `human_unarmedblock` (424). All of it is the shortbow type's.
  - "Your Bone staff has no charges left." for an empty staff was not captured.

## Sewer rat patrol

The stationary controller (7224) faces south at (3267, 9869, 0). Its model is 6318.
The moving rat (7225, model 50153) is size 1 and has zero combat level and no actions.
It walks the 49-tile route from (3234, 9864, 0) to (3281, 9868, 0), one step per
tick. All 48 edges are walkable in the rev 242 cache. The rat stays at the last
tile until the removal three ticks after arrival. A new rat starts every 50 ticks,
so the rats overlap for one tick at opposite ends.

The first tile and north-facing spawn are visible at tick 14874 in Leagues V and
25800 in Grid Master. The route is covered at ticks 14874–14875 and 20885–20922
in the first recording and 21602–21612 and 25800–25833 in the second. Ten clear
removals are three ticks after arrival across ticks 15472–15625, 20922–21125 and
21922–21925. These are scenery actors outside the lair.
[RSProx 227/83](https://rsprox.net/download/83) · [RSProx 234/3275](https://rsprox.net/download/3275)

## Verification

In the agent MCP, Talk-to unlocked Trade. The weapon option produced a Bone shortbow
and consumed the spine, bow and fee. The lamp option kept the yew shortbow and
50,000 coins, and spine-only Trade showed the lamp confirmation. At the east end
the rats arrived on server ticks 99 and 149 and disappeared on 102 and 152. A
new rat appeared at the first tile on tick 201. The focused tests check each
patrol tile and the dialogue and inventory controls.

## Estimates

- Trade's weapon eligibility uses Aldo's existing fee and material checks. The
  recording shows the player had a shortbow, spine and enough coins without
  isolating which items the menu checked.
- “Weapon.” begins at the transcript's weapon selection or direct confirmation.
  The Wiki says “Same as above” and the recording closes that menu without choosing.
- With several makeable weapons, the menu offers only those weapons in transcript
  order. The recording shows a single eligible shortbow. The mace and staff
  confirmation lines use the transcript's default head expression.
- The patrol starts from the first observed tile facing north and repeats relative
  to server startup. The recordings show that tile and angle but do not establish
  a phase for a fresh server or a location farther west.

## Not built

- His options hidden on death are now built: live sends `enabled_ops` 0 on his death animation's tick, so "Attack" leaves his menu. `Lair.Scurrius` registers `onNpcDeathAnimation` and calls `setEnabledOps(0)` that tick; respawn spawns a fresh NPC via `spawnBoss`, so no mask restore is needed.

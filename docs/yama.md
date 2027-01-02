# Yama

Yama (https://oldschool.runescape.wiki/w/Yama), solo, built from rsprox captures (https://rsprox.net/database), the OSRS Wiki and the cache. It is one plugin, `server/plugins/bosses/Yama.plugin.js`, with one unit per part in `server/plugins/bosses/yama/` and its data in `plugins/bosses/data/yama.json`.

Access requires completion of A Kingdom Divided. The Voice turns away players who have not completed it. This implementation is solo-only; the Wiki also allows a duo, which remains unsupported here. His contracts are in (see Contracts).

## Layout

| File | What it owns |
| --- | --- |
| `Common.Yama.js` | The data, a fight's rules (the plain fight's, or with a contract's laid over them), the saved attributes, the captured fade, music. |
| `Domain.Yama.js` | Yama's Domain: the instance, the way in and out, logging out inside, dying there. |
| `Voice.Yama.js` | The Voice of Yama: its talks, Travel, the grave beside it, and what older saves left with it. |
| `Throne.Yama.js` | Yama on his throne: his greetings, the contract, Challenge. |
| `Fight.Yama.js` | A fight: the summon, the phases, his stance, the HUD, the kill and its loot. |
| `Attacks.Yama.js` | His rotation, standard attacks and the specials of phases 1 and 2. |
| `Glyphs.Yama.js` | The glyphs: lighting, absorbing, immunity. |
| `Hazards.Yama.js` | Shadow waves, fire streaks and phase 3's Shadow Crash. |
| `Flares.Yama.js` | The void flares. |
| `Judge.Yama.js` | The phase change, the stepping stones, the Judge of Yama and the way back. |
| `PhaseThree.Yama.js` | Phase 3's turns. |
| `Contracts.Yama.js` | His contracts: Read, signing, the overlay, what a contract does to the challenger, the reward, the Purifying sigil. |
| `Sigils.Yama.js` | His sigils over the Chasm of Fire's demons: which one, the kill styles, the contracts' chances and the second set of ashes. |
| `CombatAchievements.Yama.js` | His Combat Achievements: the record of a fight, which the other units report to, and what a kill earns. |
| `Hits.Yama.js` | The damage helpers: styled hits through prayer, burn, poison, roots, map animations. |
| `Commands.Yama.js` | Developer commands for testing. |

## The way in

| Step | What happens | Source |
| --- | --- | --- |
| Chasm (30236), Enter | The pick-up animation (827) a tick after arriving, the move to the Chasm's top floor (1435, 10077, 2) a tick later. A row in `plugins/world/data/loc-teleports.json`, with the Chasm's lifts. | capture |
| Chain shortcut (56242) | Already in `agility-shortcuts.json` (83 Agility). | capture |
| Voice of Yama, first talk | The Wiki's first-time transcript. As its menu comes up, varbit `chasm_voice_progress` (16284) goes to 2, which turns the Voice into the variant with Travel and Join. "Enter Yama's domain." / "Stay." | capture |
| Later talks | "Proceed or begone, human..." and the same menu. | capture |
| Travel | Straight into the domain. | capture |
| Join | Duo fights aren't in yet: "Yama does not yet accept challengers in pairs. Return alone, mortal." | ours |
| Entering | "You enter Yama's Domain." in a box with the fade out (`fade_overlay`), the minimap off a tick later, the move two ticks in (to (1503, 10050) in the copy, facing north), music 280 ("Sign Here", unlocked), then the fade in with the box again; the fade and the busy flag go when the player continues. The multiway indicator comes on. | capture |
| The instance | 11x7 chunks from chunk (181, 1256): every chunk of plane 0 and 36 of plane 1, unturned, as the capture's `rebuild_region` lists them. The Judge's arena is inside it. | capture |
| Glowing portal (56249), Leave | Back to the Voice behind the same fade, "You leave Yama's Domain." | Wiki (the portal); ours (the message and timing) |

Logging out in the domain, or a server stop, puts the player back by the Voice.

## A death

- **Where:** the player wakes by the Voice, at (1439, 10076), and their [grave](gravestones.md) stands there with everything lost (Wiki: Yama, Death mechanics; Instance). Four recorded deaths have the grave at (1439, 10076), (1439, 10077) and twice (1439, 10078) (rsprox 940003, 3386, 799, 900090). Live's player and grave tiles vary by a step or two; ours don't.
- **The fee:** the usual grave fee, half for Ironmen, with 75% off until 10 successes (Wiki: Yama, Death). Two recorded deaths with more successes than that cost 50,500 and 250,000, which fit the Ironman half of 101,000 and of the 500,000 cap (rsprox 799 and 3386, both Grid Master).
- **An Ultimate Ironman, or graves off:** the items lie on the same tile.
- **On the way in or out:** a player who dies before the fade has moved them in has died in the Chasm, with a usual grave there and their usual respawn point (as rsprox 960002's death in the Chasm). One who dies while leaving by the portal has died in the domain.
- **PvP** can't happen inside: the domain holds one player. A death inside is Yama's, even when a player from the Chasm still has a hit in the air, a burn, a vengeance or a thrall's hit that lands inside: the damage players dealt is dropped as the death starts. A death in the Chasm on the way in keeps its credit.
- **The Voice holds nothing** on live: no recording or transcript has it offer items, and the Wiki's Item Retrieval Service list doesn't have it. Until December 2026 ours kept tradeables for a fee. What an older save left there is given back by Talk-to, free and as much as fits at a time, until it is gone; no death takes it and none is added (ours).

The Voice of Yama stands still (`wanderRadius` 0). The Chasm's NPC spawns (`npc-spawns.json`) were one plane too high: the Voice, the black demons and the lesser demons stood a floor above where the captures show them. All 45 now stand on the captured planes (black demons and the Voice on 0, greater demons on 1, lesser demons on 2).

## Yama on his throne

Inside the domain the challenger sees NPCs 64 tiles away, not the world's 15 (live adds the throne on arrival, 39 tiles off, and the Judge from 21 away); the distance is put back when the domain ends.

The throne NPC (123) shows Yama (124: Talk-to, Challenge) while varbit `yama_throne_state` (16286) is 0, and an empty throne (14157) during a fight.

| Talk-to | Variant (Wiki transcript) |
| --- | --- |
| Never offered the contract | First time: his questions, then the contract. |
| Offered, not signed | After backing out. |
| Signed, after a fight | After battle: victorious, defeated or escaped, once. |
| Signed | "Welcome, [name]. Have you come to challenge me?" |

The contract is offered once Yama says "Sign right here.", signed when he answers the second "Yes." ("Excellent... Challenge me when you are ready"). Challenge before signing plays the "right-click Challenge" variant. Challenge after a fight: now and then (6 of 9 captured clicks) the throne says a line of the Wiki's after-battle list for how it ended, as an overhead and a chat head with no continue button, and the fight starts the tick after (captured; the lists are the Wiki's, but a death draws from the escaped list, as live did after a death in a rev 243 recording and in a private sample: "Back for more? Well, you can always escape again I suppose."). "Do you keep any record of our fights?" opens his hiscores (`yama_scoreboard`, 913: personal killcount, deaths and best time, and the world's, kept in `data/saves/yama-scoreboard.json`; Wiki transcript, cache interface).

## The fight

| Tick | What happens | Source |
| --- | --- | --- |
| 0 | Yama on his throne snaps his fingers (12154, spot 3278); flames (56264) close the arena's mouth at (1502-1504, 10067). | capture |
| 2 | Yama (14176) appears at (1501, 10076), facing north (12156, spot 3279). | capture |
| 4 | The throne empties (`yama_throne_state` 1). | capture |
| 5 | He can be attacked and the boss HUD shows his 2,500 hitpoints (health bar 20, 120 wide). | capture |
| 7 | The glyphs light up. | capture |
| 10 | His first attack. | capture |

### Leaving mid-fight

The flames (56264) on the arena's mouth: Pass asks "Flee the fight? Yama will count it as an escape." (Yes, flee. / No.), Quick Pass doesn't. Either walks the player through to the south side and ends the fight as an escape: Yama back on his throne, the glyphs out, the flames gone. Teleporting or logging out does the same. No source has what OSRS does here; it's ours.

### Phases 1 and 2

| What | How | Source |
| --- | --- | --- |
| Speed | An attack every 8 ticks. | capture, Wiki |
| Rotation | One standard attack in the opening element (fire or shadow, rolled once a fight: both phases open alike and light the same glyphs, 4 of 4 kills), then a special of the other element, after which his standard attacks take that element; then three standard attacks and a special, each special the other element from the last. | capture (79 kills), Wiki |
| Void flares | An extra special, before the 2nd or 3rd shadow special if the phase opened with a shadow special, the 1st or 2nd if with fire: they take a turn, and a hazard's, but not an element's, so the specials after go on as if they weren't there. Which of the two is one roll a fight (the same in both phases, 4 kills), and they come again every 3rd shadow turn, theirs counting as one (after a shadow opening: before the 2nd or 3rd shadow special, then 2 shadow specials after, the 3rd and 8th specials of a phase for the 2nd; after fire: the 2nd and 7th). | Wiki, capture (flares at the 2nd/3rd special after a shadow opening, the 5th once; the 2nd after fire, in both phases); the repeat is a player's report (it put the second ones on the 8th special of a local test's phase 1), no recorded phase is long enough to show it |
| Standard attacks | A swing at an adjacent player (12146, landing a tick later), else magic for fire (12144, spot 3246, 3247 on the player) or ranged for shadow (12144, spot 3243, 3244), landing 3 ticks later. 46 at most; Protect from Melee lets 6 through, the other prayers block it all (a prayer lets a share of the roll through, rounded down: 14% of a swing; captured: 70 prayed casts all hit 0). Each that beats the player's defence poisons (from 20), one that a prayer blocked to 0 too: a cast a tick after it lands, a swing on the tick it starts, a tick before it lands. A miss doesn't, nor a cast a glyph took. The shared monster poison (a first hit of 6) isn't his. | capture (players who weren't immune: all 10 casts and all 9 swings that did damage poisoned, 11 of 25 casts and none of 7 swings that showed a 0, no cast that a glyph took; swings for example 241/900090 ticks 273, 305, 383 and 415), Wiki; that defence decides it is read from those counts |
| Stance | After a melee hit he chases the player (magic defence -30); after magic or ranged he stands his ground (+60). | Wiki |
| Phase 1 specials | Fire: a flaming rock from above (12145, spot 3253, projectile 3254), landing 6 ticks later and setting the player alight (burn 10: 1 damage at once and every 4 ticks, 11 hits in all, hitsplat type 74, the varbit counting down from the second hit; Yama's slam to the Judge puts it out). Shadow: a shadow spike (12145, spot 3256, projectile 3257), 6 ticks, draining prayer. Unprotected the rock hits for 35-53 and the spike for 33-50 (and drains a third of that in prayer). One that hurts the player poisons (from 20) the tick after; one that a glyph takes doesn't. | capture (poison: 14 of 14 on players who weren't immune, both elements, for example 241/900090 ticks 223 and 255); the ranges are fitted to 12 unprotected hits each (rock 36-52, spike 34-49), uniform is a guess |
| Phase 2 specials | Meteor Strike (12148, spot 3270, the meteor marker 14182 two ticks in, the blast at six; the run setting, varp 173, goes to 0 as the marker appears and back to the player's setting as it lands, so the steps between are all walks, 8 of 8, with no stun: nothing on the challenger but the walking): death within a tile of its centre, 80 two tiles out, 40 three out, nothing further; burn 8; the camera shakes as it lands and resets 2 ticks on (8 of 8, none with the Stomp; the unblocked case has no sample here). Shadow Stomp (12148, spot 3259, projectile 3260 two ticks in, the hit at five): up to 80, rooted 2 ticks, prayer drained. | capture; Wiki infobox and contract table (the strategy page still says 60) |
| Overheads | One of his lines with every Meteor Strike and Shadow Stomp, none with phase 1's specials (16 of 16 and 0 of 19 in the recordings); the lines are the transcript's. | capture, Wiki |
| Movement | He chases the player when out of reach, but never walks the 3 ticks from a standard attack (or the flares) or the 4 from a special: he is held still from the attack and goes after the player again from the tick after. What sets whether he chases is the challenger's last hit on Yama himself (Wiki): magic leaves him standing (0 of 591 free ticks out of reach walked), melee brings him after them, and magic on the void flares changes nothing (82 of 135 walked after melee on him and magic on the flares). A splash or a missed swing is no hit. | capture (0 of 50 ticks out of reach inside the hold, 36 of 36 after) |
| Layout | Arena floor, glyphs, flare tiles: `plugins/bosses/data/yama.json`. Projectile heights there are the captured packet's over 4 (the packet sender multiplies them): 500 for the specials' 2000, 86.25 for the Judge's fireball's 345. | capture |

#### Glyphs

Five 3x3 floor glyphs light up two ticks after a phase starts (capture): the three by the throne and to the south in the element of the phase's first special, the two at the sides in the other (`floorkit_summoning03_full01` shadow, `full02` fire). A player on a glyph's centre absorbs it the tick after stepping on it (passing over it is enough; the server's tick sees where the player ended the last one): "You absorb a Glyph of Fire.", the immunity spot animation (3280 / 3281), the glyph going out, and 10 ticks of immunity to its element ("The Glyph of Fire fades away.", filterable (type 105 in 136 of 157), with sound 5062 at the end, 157 of 157 in nine recordings, all Grid Master worlds). The absorb comes before anything landing on that tick, so a special landing as the player steps on is blocked. An absorbed glyph lights again 96 ticks later (17 of 17 in the recordings). While immune, everything of that element does nothing: his casts and specials, the flares, and the arena's own waves (shadow) and streaks (fire), each with "The Glyph of Fire absorbs the damage from the attack." and a 0 with a hitsplat of its own (type 44, not the plain 0 of type 12; 39 of 41 in the recordings, the other two were a prayer switched on that same tick). A cast is read as it lands, not as it is cast: a glyph that fades on the landing tick no longer soaks it (2 of 2), and a protection prayer switched on that tick counts (the hit queue reads it after that tick's clicks). A wave or streak under its glyph does none of its other effects either (captured: no "injured" message for the waves, no "seared" message, shock animation or standstill for the streak). A glyph of fire burns for 12, 9, 6 or 2 by how close Yama stands to it; a glyph of shadow drains as much prayer (Wiki). The glyphs go out at the phase change and stay dark in phase 3, so an absorbed one never lights again there (4 of 4 kills, with 2 to 3 relights still due after the second Judge and none sent).

#### Hazards

Before every special but the phase's first, in turn (capture):

- **Shadow wave**, 10 ticks before: a diagonal wall sweeping the whole arena from the south-east or south-west, 2 tiles a tick (each tile's spot sent at once with its delay, 15 cycles a step: `vfx_shadow_wall_03` from the south-east, `_02` from the south-west, a step behind its mirror). On a tile as it passes: 16-20 (6 captured: 16 to 20) and the protection prayers go off and stay off for 2 ticks (3 of 3: a click on the next tick is refused, "You've been injured and can't use that prayer!", the one after works; no prayer points lost). A glyph of shadow that fades on that tick still soaks it (1 of 1, the spike of the same tick was not). Phase 2 sends the other corner 4 ticks after the first.
- **Fire streaks**, 9 ticks before: a set of 5 to 10 streaks on distinct rows (phase 2 a second set 6 ticks after the first), each lit on a start tile outside the floor at its row's east or west end for 3 ticks, then crossing 2 tiles a tick (the first tile a tick on alone at 30 cycles, then two at 15 and 30) to the tile before the far start. The rows and their start tiles are the 21 lanes in the data. Walking through is safe; standing in one hurts and binds for 3 ticks: "You've been seared to the ground!", the shock animation (3170) and 16-20 (3 captured: 20, 18, 17); the player's first step comes 3 ticks after the hit (3 of 3 live, as here). A wave that lands says "You've been injured and can't use protection prayers!" as it takes the prayers off (3 of 3). That injury is also a hit cooldown: a wave that reaches the challenger while the prayers are still locked (this tick and the next) does nothing (1 sample: the second wave of a pair, a tick after the first one's hit, left no hit and no soak; an earlier tsps hit twice there, on both of a pair crossing the same tile). The cooldown's length is the lock's, 2 ticks, a guess within the 2-3 a player remembered; a glyph soak starts none (2 soaks in a row on consecutive ticks, 2928/2929), so a wave is no longer limited to one hit either.

**Their sounds** (captured, 4 kills): a wave plays `yama_shadow_wave_04` (10238) once a tick, for each wave, while its front (the tiles it reaches that tick) is within 5 tiles of the challenger (Chebyshev; 452 of 460 ticks with the sound had one, 26 near ticks without); a set of streaks plays `yama_fire_wave_02` (10215, delayed 3) once a tick while a lit tile is within 7 (248 of 261, 18 near without). The sound follows the challenger, so it is a handful of ticks as the hazard passes, not one sound at the start.

Only one of the two comes before a special, never both, alternating from the first (captured, all 4 kills, both phases): after a fire first special a wave comes before the 2nd special, streaks before the 3rd, and so on; after a shadow first special streaks before the 2nd, a wave before the 3rd. So before a fire special come streaks and before a shadow one a wave, until void flares come: they take a turn of the alternation without an element's, which puts it out of step with the specials for the rest of the phase.

#### Void flares

Captured (rsprox 3285, 3340 and the phase 3 recordings below):

- Flares take four tiles in turn, (1510,10081), (1498,10073), (1495,10081), (1507,10073), from a random one; the turn carries on through the phases and is shared by pairs and single flares.
- A flare spawns with 12135 and can't be attacked until its charge bar (headbar 75) shows 3 ticks later (the earliest hit on one in the recordings is 4 ticks in). Two ticks after the bar is full it explodes (12136, a red or blue spot): the bar runs 630 cycles in phases 1 and 2 (26 ticks from spawn), 600 for phase 3's pair (25) and 360 for the flare a swing summons (17).
- The explosion heals Yama on that tick and hits the player a tick later. Wiki: 42-45 at full health (23-25 in phase 3), less as the flare is hurt. Captured: 1 less for every 4 hitpoints it has lost (11 from a flare on 16 of 71, 16 from one on 28 of 140), and the heal is the hit x 8 / 3, rounded down (9 explosions). Recorded difference: three full-health phase 3 explosions were 23, 25 and 27; the Wiki's 23-25 is used.

In phases 1 and 2 a pair is one fire and one shadow. Live tells them apart before they go off: a shadow flare is added with a `body_customisation` of three models (17003, 17006, 17009; every one of the 8 that exploded blue, none of the 4 that exploded red; 35 of the 50 recorded adds), the fire flare is the plain NPC. tsps used to send none, so every flare looked like a fire one (a player soaked a pair with one fire glyph and only the fire flare was). A glyph of the flare's element blocks it, and the heal with it: the flare reads the glyph on its explosion tick, as it stood before that tick's absorb (1 of 1: absorbed on the explosion tick, it still hurt and healed), and a soaked one shows its 44/0 on the player at once and heals Yama nothing, with no splat (5 of 5; in a pair the heal is the unsoaked flare's alone, 8/3 of its hit: 40, 32 and 42 for hits of 15, 12 and 16). 140 hitpoints (Wiki). The heal (36 at full) is an estimate from the captured heal splats; it shows as a heal hitsplat (type 6) on Yama on the explosion tick, and a flare has a health bar (headbar 2, 40 wide) from the tick it can be attacked until it explodes. Magic and standard ranged weapons always land their max hit on a flare (Wiki), the spell's own max: two Dark Demonbanes from a purging staff under Mark of Darkness, not one Undead Grasp. Flares take 200% of demonbane's effect and Yama 120% (Wiki), for demonbane weapons and spells alike: the plugin sets `combat:demonbane-vulnerability` on them, which `Demonbane.EquipmentEffects.js` and `CombatSpells` read.

### The Judge of Yama

At his next attack after 66.6% (1,666) and then 33.3% (833). Between crossing a threshold and that teleport he takes half damage (Wiki, Yama#Fight overview: 50% resistance to any attacks). In local 1003258 (rev 243, normal world) the hits in the three windows are 24 and 13 (ticks 510, 514), 27 (tick 1260) and 18 (tick 2987), against up to 64 before the threshold in the same recording. The halving covers thrall hits and a missed Hammer Blow's guaranteed damage too.

| Tick | What happens | Source |
| --- | --- | --- |
| 0 | Yama says one of his lines and slams the ground (12147, spot 3276). Flares and hazards go. The floor opens under the player (spot 3274, slot 5) and the client is busy (`busy` 1). | capture |
| 2 | The player starts to fall (12149); the glyphs go out. | capture |
| 4 | The HUD goes, the screen fades out. | capture |
| 6 | The player lands face down by the stepping stones, (1479, 10077) (12152, spot 3275); varbit `yama_transition_phase` 1; the Judge (14180) at the corridor's far end, praying Melee and Missiles (head icon 7). | capture |
| 8 | `busy` clears and every prayer on is cancelled. | capture (8 of 8) |
| 9 | The first action is possible: the first jump is 3 ticks after the landing, however early it is clicked (the click is dropped while busy). | capture (8 of 8) |

- **Stepping stones** (56246, Jump): to any stone within 3 tiles of where the player stands (the next row, sideways, across and back; further is "I can't reach that!"), one jump a tick even when clicked every tick (12196, exact move over 27 cycles, sound 2461). (capture) The jump and the player's move are in the tick of the click, and nothing holds the player after it. The first one can't come before the third tick after the landing.
- **Fire surges**: while the player crosses, the Judge casts (69) every 4 ticks (one clock with the fireballs: the next cast is 4 ticks after a surge cast and 5 after a fireball, whichever the player's tile then calls for, so going back onto the stones from the platform brings surges again; captured, 84 of 84 casts) and two fire surges (13507) start at its end of the corridor, walking a tile a tick (up to 30, spot 1466), hurting only a player who ends a tick on the same tile: jumping past one in the opposite direction, as a tick-perfect crossing does, is safe (captured: none of 8 crossings was hit). (capture; the Wiki says 5 ticks) They show no options (live sends enabled ops 0: here a type customisation with no options, so the client's menu has only Examine) and have 100 hitpoints; only a water spell can be used on one (Wiki: "attack it with water spells, which deal the player's max hit"): it always lands its max and puts the surge out, and anything else is refused ("Only a water spell can put out a fire spell."). No recording shows a cast on one, so whether live offers it is open. The first cast is a tick after the landing; it sends one surge in 44% of fights, otherwise two.
- **On the platform** (from y 10094): a fireball every 5 ticks, the first on the Judge's first cast that finds the player on the platform (in every recorded crossing its 3rd cast, 9 ticks after the landing, the tick after the player reaches y 10094), at the tile they stood on the tick before (1446 marking it, projectile 2855, 2856 as it lands 4 ticks later): 18-22 there, 13-18 to the Judge if it lands under it; the cavern shakes on the Judge's 5th cast, a fire spell's or a fireball's (19 ticks after the landing), and again on its 10th: the camera on three axes (5-8), the rumbling sound looping 5 times, the camera reset a tick on, and a hit of 5-7 two ticks after the shake (captured 6 or 7, 9 of 9; the second shake is on the 10th cast in 8 of 8 public recordings and never the 13th the Wiki gives). (capture, Wiki)
- **Its prayers**: Missiles always, Melee until attacked with magic, then Magic until attacked with melee (head icon 6). Every other hit lands at its max. (Wiki) The prayer turns on the attack's own tick, before it lands: that attack lands in full and the next one meets the new prayer, even with the first still in the air (capture: 940001 casts with icon 6 at 322 and lands 54 at 325, slashes with icon 7 at 327 and lands 59 at 328; in Grid Master 3389 casts at 131 and 132 and is paid for 152 and 68). A hit that comes with an attack in another style, as Frostweaver's spear with a cast, turns nothing (ours). A hit in a style it prays against is a 0 from the roll and pays no damage XP (`onNpcImmune`); the combat masteries' 60% prayer penetration lets 60% of it through, with XP for that (3347, 3386 and 3389), and Demonic Pacts' prayer penetration pacts let the share they add up to through the same way (ours: no recording has one).
- **Its death** (9042, sound 5023): the animation starts the tick after the killing hit; Yama is back in the centre 5 ticks on (the client is busy from then), the player falls (the fade out with it, the minimap off two ticks later) 6 on and lands in front of the throne, on a random tile within 1 of (1503, 10086) (10 of 10 returns, 7 different tiles), 9 on, busy until the next tick and unable to act until the one after (8 of 8); the HUD and the glyphs come 3 ticks after the landing and his first attack 6 (8 of 8 phase starts). The Judge's health bar is headbar 12, 70 wide. (capture)

### Phase 3

Yama stays in the centre and attacks every 7 ticks, alternating ranged and magic from the element of the glyphs that were more abundant in phase 2, or swinging at an adjacent player, which summons a void flare (Wiki). The special attack of the Blue Moon spear frees him from the centre: from then on he chases the player (Wiki: Yama/Strategies), and his turns go on as before. Protection prayers let 22 of a swing and 3 of a cast through (Wiki): 48% and 8% of the roll, rounded down (captured: 22 prayed casts hit 0, 1 or 2; two prayed swings both 19). His defence bonuses rise (Wiki infobox).

**Shadow Crash** (captured): three rocks in a line through the player (`vfx_player_yama_falling_rock_impact01`, the sides 3 tiles away; diagonal 2), cardinal, diagonal, cardinal, 3 ticks apart from 2 ticks after his turn; 3 ticks after each, their shadows close in on the middle in a bowtie (cardinal: 7 wide 3 tiles out, then 5, 3, the centre; diagonal: the two quadrants the rocks lie in, out to 5 steps (|dx| + |dy|), 30 - 6 x steps cycles; 45 of 45 diagonal and 90 of 90 cardinal crashes in the rev 243 recordings), up to 20 on it (Wiki): 14 to 20 here. The tile the player ends the tick the shadows appear on decides it, and the hit lands the tick after (captured: 7 of 7 who stood on a bowtie tile as it appeared were hit, for 14, 14, 14, 18, 19, 19 and 19; 0 of 4 who stepped onto one a tick later were; in the earlier four-kill recording the challenger was never on one as it appeared, 0 of 96). A step off the centre before the shadows appear is safe, and one onto them after is too.

His turns (captured: 73 phase 3s in rsprox 3285, 3340, 788, 799, 3284, 3347, 3386 and 3389; the first is 10 ticks after `yama_transition_phase` returns to 0), 10 a cycle:

| Turn | What |
| --- | --- |
| 0, 7 | A Shadow Crash in place of the cast: his cast animation (12144) with no spell. |
| 3 | The same in the first cycle; from the second the crash comes beside a cast. |
| 8 | Two flares (71 hitpoints, Wiki). |
| 1, 3, 4 | A shadow wave from both corners at once; the first cycle has only turn 3's. In the plain fight the pair always crosses at the same column (28 sets in 4 kills); under a contract the 2nd and 3rd of a set cross a column east, west or not at all (Wiki: Yama/Strategies; no contract recording shows it, and the Wiki's 1-tile-south hitbox of the mage contract's waves is not in). |
| any | A swing at an adjacent player cancels that turn's crash and summons one flare. |

The element changes with each real cast only.

**The kill** (captured): Yama's death animation, then the success messages, Yama back on his throne and his line, then the loot in front of the throne. There is no jingle (none in 4 kills). The special-loot sound plays only when the loot holds a unique (2 of these 4 kills; the two kills of certificates were silent): 10224 with a piece of Oathplate armour or the Soulflame horn (rsprox 3285 tick 7495, a Grid Master world, 3340 tick 1999, 3347 ticks 450 and 1368, 3386 tick 500), 6765 with the dossier (799 tick 5178; all five recordings are from Grid Master worlds), the shards or the forgotten lockbox, as the Wiki splits them too (`lootSounds` in `yama.json`; both kinds together play 10224 only, ours). The other bosses' sound: [unique-drop-sounds.md](unique-drop-sounds.md). His loot follows the Wiki's order, which osrsreboxed-db exports as the `yama` table's `reward_chain` (the same `ordered_exclusive` format the Forgotten Four use, read from the page's own statement of the order, with every published rate checked against it) and `OrderedRewards.NpcDrops.js` rolls: the unique table (1/120: horn 2, each oathplate piece 1), else the dossier (1/12), else the forgotten lockbox (1/30), else 12 oathplate shards (1/15), else the standard table; the first success ends it, and the tertiaries (Yami, the elite clue) are rolled apart. The dump used to export the uniques as separate rolls at the overall rates (1/12.1, 1/33, 1/17), which gave a dossier with 150 law runes (a local kill). A reward contract keeps the chain and skips only the standard table (`Contracts.noStandardLoot` keeps the chain's items and the tertiaries; rsprox 799: a dossier beside the reward). Not scaled by contribution (solo); NpcDrops' boosts apply to each stage as for any ordered table: the world's boss rare multiplier (`NpcDrops:bossRareMultiplier`; Yama's table is a boss's through the override's id 124, which shares it) and the `npc-drops:chance` rules by item name (a rule's multiplier). The chain keeps nothing between kills, so it asks for no saved state.

**The standard table's supplies** (Wiki: "a 15/95.11 chance of getting a supply drop. It will include" a pizza or a pie, a prayer potion(3) or a super restore mix(2), a super combat potion(1) or a Zamorak mix(2)): together. The dump listed the six items as separate rows of 8/111 (the Wiki's 7.5 rounded up), so a standard roll gave one of them and 43% of them did (the Wiki's is 15.8%). osrsreboxed-db now exports the 8 drops they can make (each a main item with the other two as `bonus_drops`), 15 of the table's weight in all, the other rows keeping theirs (63), in eighths so each bundle is whole (a pool of 624). The pool is the rows' 78, as the dump's was; the Wiki's 95.11 is that 78 divided by the chance that no chain item came first (0.8202), so a supply drop is 15/78 (19%) of the standard rolls, and 15/95.11 (15.8%) of all kills, as the Wiki has it. The pairs are even (7.5 each). A chain hit takes the bonus items away with its standard row. One local kill gave 2 Super restore mix(2) and nothing else, which is the flattened table.

## Contracts

Sources: Wiki (Yama#Contracts, the contracts' pages, Purifying sigil); rsprox 799 (the five sigil contracts and Shard), 3347 (Oathplate), 3386 (Catalyst, Familiar), 3389 (Familiar, ten times), 3431 and 800 (Read). The recordings are from an event world; where they and the Wiki disagree the Wiki is followed and the difference is listed below. Numbers are in `yama.json` under `rules` (the plain fight) and `contracts` (the baseline every contract shares, then each contract's own).

**Read** (captured): `yama_contract` (915) with the terms on components 10-15 and the reward on 17. Shard, Worm and Harmony have no recording; their lines are the Wiki's.

**Signing** (captured): a contract used on Yama on his throne plays the transcript's "Using items on Yama: any contract" talk. At "Yes." the contract leaves the inventory with "The <contract> burns up and Yama breathes a contented sigh...", the throne says "Good luck." and the fight starts as a Challenge does (same ticks). Oathplate Acquisition asks for the piece first: the skillmulti menu (mode 33), then "You picked Oathplate Legs, are you sure?" as an item box. The contract is spent there: a death or an escape loses it (Wiki, captured).

**Overlay** (captured): `yama_contract_fight` (914) on the atmosphere overlay with script 7879 (the contract, a model: 56228, 56230 or 56227), from the signing tick; sent again 8 ticks after each fade of the Judge's trips, whose fade uses the same slot. On the kill it closes with "<contract>, fulfilled." before the success count; on a death or an escape it closes with the fight.

**Every contract** (Wiki unless said): 7-tick attacks, 53 at most, his contract levels (attack 400, strength 402, defence 247, ranged 241, magic 275), the phase changes at 75% and 50% (captured), the Judge's fireballs two at a time every 3 ticks. Captured: phase 3's turn-3 crash comes beside a cast from the first cycle, and all three waves come in the first cycle (7, 22 or 23, 29 or 30 ticks in).

| Contract | Rules | Reward |
| --- | --- | --- |
| Divine severance | A protection prayer goes off once it has been on for 2 ticks; prayers block his standard attacks outright; phase 3's flares have 81 hitpoints, and one more of 81 comes every 20 ticks beside the usual ones (captured: rsprox 799); an explosion kills. | Purifying sigil (right), the contract again |
| Bloodied blows | 3,000 hitpoints; four flares, two of them hurt; a hit on a flare still always lands, but not always at its max; 5% of a cast through prayer in phase 3; Wretched Strength: the challenger's hit on Yama or a flare is at least their max x the percent of health they miss, his roll grows by the percent of his own; a second pair of flares on turn 3. | Purifying sigil (middle), the contract again |
| Glyphic attenuation | 2,875 hitpoints; +80 crush defence (+108 in phase 3) and +666 otherwise; a glyph protects for 3 ticks and burns or drains three times as much; the prayer bonus adds 1.55% damage a point and speeds the prayer drain up (a point per 60 - 2 x bonus of drain effect, 40 at least). | Purifying sigil (bottom), the contract again |
| Forfeit breath | 1% run energy every 4 ticks (25 units a tick, and none comes back by itself) and 1% per point of his damage; at 0% the challenger dies; phase 1 has phase 2's waves and streaks. | Purifying sigil (top), the contract again |
| Sensory clouding | 17% of a cast through prayer in every phase; he chases in every phase; an explosion kills (food eaten as it lands doesn't save the challenger); weapon ranges are halved. | Purifying sigil (left), the contract again |
| Oathplate, Shard, Catalyst, Worm, Harmony acquisition | Healing and prayer restoration halved; four flares in place of two, two of them on half their hitpoints in phases 1 and 2, and four in phase 3 too (captured: rsprox 799, Shard); Shadow Crash has five crashes. Shard: his standard attacks take a random element. Worm: phase 3's flares have 140 hitpoints. | The chosen oathplate piece; 45 shards; 2,000 aether catalyst; 250 diabolic worms; the soulflame horn |
| Familiar acquisition | 17% of a cast through prayer in phase 3; phase 3's flares have 81 hitpoints and one more of 81 comes every 20 ticks through the whole fight; phase 1 has phase 2's waves and streaks; food and potions heal and restore prayer by nothing (other healing is left alone: Wiki, "via consumables"); special attack energy returns twice as fast and special attacks always hit. | His loot as usual, Yami at 1/100, the contract again |

The sigil contracts also have two standard attacks before a special in place of three, and phase 1's specials land a tick sooner (Wiki, the contracts' pages; Yama/Strategies puts both on every contract, which is not followed). A reward contract leaves its reward in place of his standard loot; the unique and tertiary rolls stay (Wiki: uniques can drop from any contracted fight; rsprox 799: a dossier beside the reward on its six contract kills). The five sigil pieces, used on one another with all five carried, make the Purifying sigil (Wiki). Captured (rsprox 799, tick 4877): the item box "The sigil stitches together as the pieces touch, ...", the player's sequence 4462 with spot 759 and sound 140, and the sigil in the used piece's slot.

Recorded differences (the Wiki's value is used):

- Glyphic's glyph protection: the fade message came 2 ticks after the absorb in rsprox 799; Wiki 3.
- Forfeit's run energy fell 26 units a tick in rsprox 799 (183 packets), with no natural restoration; the Wiki's 1% every 4 ticks is 25 a tick, which is used, a tick at a time.
- Bloodied's phase 3 casts through prayer fit 6% in the scim.gg captures; Wiki 5%.

## Combat Achievements

Yama Adept and Veteran are kill counts, and finish by themselves ([combat-achievements.md](combat-achievements.md)). The other nine are judged in `CombatAchievements.Yama.js`, from the cache's descriptions and the Wiki's page of each task. The fight reports what happens as it happens; the record closes as he falls, and the tasks are given after the kill's success count and duration, by their id (captured, rsprox 3285).

| Task | What it takes | What loses it |
| --- | --- | --- |
| Yama Speed-Trialist, Speed-Chaser, Speed-Runner | The last four kills average under 3:38, 3:00 and 2:34. The four are saved with the player, so they can be trips or logins apart. | Nothing: an escape or a death is no kill and leaves the four as they are. |
| Back so soon? | | An attack on the Judge that its prayers stop (a scythe's swing is one attack), not one that prayer penetration lets through; a second instance of damage in one exile. The cavern's shake, a fire spell, a fireball and a poison splat are one each. |
| Shadow dancer | | A shadow hit: a cast not prayed against, the spike, the stomp, a wave, a Shadow Crash. Standing more than a tile from a crash's centre as its shadows appear. |
| Fire fighter | A void flare killed by a special attack, at least one. | A fire hit: a cast not prayed against, the rockfall, Meteor Strike, a streak, the Judge's fire spells and fireballs. A void flare killed by anything but a special attack; hurting one first is fine, and so is its explosion, or a hit on one that has just gone off. |
| Contract Choreographer | The three above. | Any other hit that could have been kept off: his swing without Protect from Melee, a void flare's explosion. |
| No toppings, no drinks, thanks | | From the Challenge until he falls: Hitpoints gained from anything but plain pizza (special attacks, spells and jewellery too), and any potion, a hunter's mix too. Hitpoints that come back by themselves and a Hitpoints level gained are fine. |
| Contractually Unbound | A kill under one of the five sigil contracts or Familiar acquisition. | The five other acquisition contracts don't count. |

Captured in rsprox 3285, eight kills with the hiscore times 3:55, 3:31, 2:47, 2:43, 2:52, 2:47, 2:37 and 2:34: Speed-Trialist came on the 4th and Speed-Chaser on the 5th, as the average of the last four gives, and Speed-Runner never. `yama_transition_damage_taken` (varbit 16549) goes to 1 with the first damage of an exile: a poison splat in four of the recorded ones, so poison counts. Two of its kills set rules of their own:

- **Back so soon?** came with the 3rd, whose only attacks on either Judge were a bow's, under Melee and Missiles from first to last: Grid Master's prayer penetration let 37 to 43 of each through. So what counts is an attack the prayers stop.
- **Fire fighter** did not come with the 8th, though it was not done yet and no fire hit was let in: only a glyph's own 2, and the 2 and 1 that two fire casts did through Protect from Magic. It was also a kill without a single void flare, so the task takes one killed by a special attack ("having only killed void flares with special attacks"). The share through prayer is unlikely to be what lost it: in phase 3 it hurt in 9 of 13 prayed fire casts there, yet by the Wiki's completion rates 18.1% have Fire fighter and 13.8% Contract Choreographer, of the 22.2% who have killed him at all (22 December 2026), and the Wiki's page says "off-prayer".

Ours, where neither source says:

- A hit the right prayer let a share of through isn't a hit taken, of fire (above) or of shadow (Contracts let up to 17% of a cast through), nor is one of 0.
- That the 8th kill of rsprox 3285 went without Fire fighter for want of a void flare is a reading: no recording shows the task earned.
- What Contract Choreographer calls avoidable is only what the table names: poison, a glyph's burn and drain, the shake and the share of a prayed hit don't lose it.
- The distance from a crash's centre is read on the tick its shadows appear.
- A flare is killed by a special attack when a hit of the special itself takes its last hitpoint. What comes after it doesn't count (the Saradomin sword's lightning, burning claws' burn), nor do the two specials that go off at a press without a swing (the rondache's Shield Slam, the lithic sceptre's Explosive Shatter).
- Damage the challenger does to themselves (a divine potion, a locator orb) is no instance of damage in an exile.
- Food eaten before the Challenge is fine (Wiki), but the second heal of a hunter's meat that lands in the fight counts as one there.

Not in, as there are no duo fights: one player's food or potion losing No toppings, no drinks, thanks for both. No message says that a task has been lost: live has one for Contract Choreographer (a player's note on its Wiki talk page, which adds that a flare's explosion gives none), but no recording has its wording, for this or any other of Yama's tasks.

## Estimates

- The way out through the portal: its message and the fade's timing are ours.
- The phase 1 specials' ranges (rock 35-53, spike 33-50; 12 samples each, the shape of the roll is a guess); the burn's hitsplat id for other players (75).
- That a standard attack poisons whenever it beats the player's defence: a 0 behind a prayer looks the same whether it missed or was blocked.
- That phase 2's specials don't poison: no recording has one that hurt a player who wasn't immune.
- The fire streaks' range below 17 and the waves' below 16 (a guess, 16-20 for both); whether the wave's lock needs a prayer on (all 3 captured had one); a click on the wave's own tick (none seen).
- The Shadow Crash's roll within 14-20: 7 live hits fall in 14-19 (the Wiki's top is 20, not yet seen); uniform is a guess. Whether a hit still lands on a player who leaves the tile the tick the shadows appear on (all 7 stayed).
- The loot chain's lockbox and shard rates (1/30, 1/15, the Wiki's; the 4 live kills held a dossier, shards and certificates) and the lack of contribution scaling (solo only).
- The flares coming again (a player's report; no recorded phase is long enough to show it): every 3rd shadow turn, theirs counting, which is also what the recordings allow (a fire opening's phase 1 never reaches the 2nd repeat).
- The Judge's third shake and later ones: a shake every 5th cast is an extrapolation from the 5th and 10th.
- The shares a prayer lets through (14%, 48%, 8%) are fitted to the Wiki's maxima and the captured hits.
- Contracts, from the scim.gg Yama simulator's captures where the Wiki gives no number: waves 28-35; 12% of a phase 3 cast through prayer; an explosion of 8-17 plus 7/16 of the flare's hitpoints; Sensory's 17%; Glyphic's 1.55% a prayer point and its drain resistance; Wretched Strength's arithmetic; Bloodied's second pair of flares; Divine's flare every 20 ticks.
- Contracts, ours: Familiar's share through prayer (Sensory's 17%) and its flare every 20 ticks (Divine's captured interval); the hurt half of Bloodied's flares start on half their hitpoints; a lethal explosion is still blocked by a glyph of its element; the second Judge fireball follows the first by a tick; the prayer bonus's damage applies to hits on Yama and his flares; under the acquisition contracts the halved healing also stops natural hitpoint regeneration; the burn and fulfilled lines print the contract's current name (title case since the 19 August 2026 rename; the recordings, rev 234-235, have the older lower-case names); a set of four flares alternates fire and shadow, hurt ones included; the acquisition contracts cut all healing and prayer restoration, not only a consumable's; the line when a sigil piece is used without all five; a contract held out before Yama's own is signed gets his offer of that one, as Challenge does.
- The Judge's fire spells' 100 hitpoints and the message when attacked without a water spell (the Wiki gives neither); whether live's client offers Cast on a fire spell with no options.
- Freed by the Blue Moon spear in phase 3, he chases until the fight ends and does not stand still after his attacks, as under Sensory clouding. No recording shows it: whether live holds him again, or pauses him after an attack, is not known.
- The phase change doesn't show the camera shake. Meteor Strike's run ban doesn't send the client's `runinvert_mode` (varbit 13132: 3 -> 0 with the ban, back 5 or 10 ticks after the run returns); a click on the run orb during the ban isn't sampled.
- Fleeing through the flames (Pass, Quick Pass) and the Voice's Join line.

## Not in yet

- Duo fights, with Yama's changing-aggro lines ("Your strike lacks bite." / "A change of pace.", in the data) and the one for picking up another player's stashed item under a solo contract.
- Contract rules the Wiki lists that are not in: under the acquisition contracts, Shadow Crash through the whole fight (here in phase 3 only) and more frequent waves and streaks; Oathplate's and Harmony's shadow pool left by the centre fireball; Shard's stronger incantations; Glyphic's disabled ruby and diamond bolt effects; Divine's continuous flares counting as specials for the next glyph attack; the sigil contracts' faster glyphs; Familiar's doubled energy for Death Charge and surge potions, and its phase 2 hazards a phase ahead; Forfeit's doubled phase 2 hazards; more frequent phase 3 flares under the acquisition contracts; the custom contract started with 100 noted pineapple pizzas. Each needs a recording of its timing first.
- Chat heads' expressions (the dialogue plays with the calm head).

## The sigils in the Chasm

Sources: Wiki (Chasm of Fire, "Sigils"; the five contracts' pages); rsprox 243/960002 and 243/960003 (the icon). Everything here starts with his first contract signed; before that the Chasm's demons drop none of the five contracts.

| Sigil | Killing blow | Contract | Under its sigil |
| --- | --- | --- | --- |
| Red | A two-handed melee weapon | Bloodied blows | 2x |
| Yellow | A special attack, or an enchanted bolt's effect | Glyphic attenuation | 5x |
| Green | Heavy ranged: crossbows, ballistae, chinchompas, the dwarf multicannon | Divine severance | 2x |
| Purple | On a bound demon, or with a binding spell (ice, grasps, Bind, Snare, Entangle) | Forfeit breath | 2x |
| Blue | Any other combat spell; not a powered staff | Sensory clouding | 2x |

- The icon (`icon_yama_34x34`, frames 0 red, 1 yellow, 2 green, 3 purple, 4 blue) goes to the attacker alone, on every attack (captured).
- A contract drops only from a kill of its own style (Wiki). Any of the five styles leaves a second set of ashes, whichever sigil is up.
- Every 32 kills of the player's own pick one of the five at random, the same one included. Poison, a burn or a thrall taking the last hitpoint counts for nothing.
- The Disciple of Yama by the entrance names the sigil. His line for the purple one is missing from the Wiki, so he goes on without it.
- Ours: a killing blow of more than one style (a two-handed special attack) counts for each. The Wiki says this is unknown.

## Bots

`boss_fighter` plays him alone: his facts are `Facts.Yama.js` (`sdk.data.server.bossFight("Yama")`), its turns `Pact.BotScripts.js`. It fights from a distance with Tumeken's shadow,
soaks every special on a glyph of its element, stands where it can hit both void flares, and takes the Judge blow by blow with whichever of the staff and Emberlight it does not pray
against. The expert kit won all ten seeded fights, each in seven to eight minutes with food left; the average kit won four of six, and a learner, who soaks too late, none. The bot's setup
has met the Voice and signed the contract, so it goes straight in. It plays no contracts and no pairs.

## Testing

`node --test tests/yama.test.cjs tests/yama-contracts.test.cjs tests/yama-lockbox-overflow.test.cjs tests/yama-parity.test.cjs tests/yama-combat-achievements.test.cjs tests/yama-sigils.test.cjs tests/yama-hiscores.test.cjs`

Developer commands: `::yamahp <hitpoints>` (1666 or 833 reach a phase change at his next attack), `::yamakill` (a hit of his remaining hitpoints from the player, in phase 3), `::yamajudgehp <hitpoints>`, `::yamajudgekill`, `::yamacontract <divine|bloodied|glyphic|forfeit|sensory|oathplate|shard|catalyst|worm|harmony|familiar>` (hands the contract over; use it on Yama).

Developers take no damage and keep everything on death. `::mortal` turns both off for the session (and back on), to test deaths.

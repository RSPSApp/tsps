# Fortis Colosseum

The Fortis Colosseum, built from the OSRS Wiki, the cache and live captures (see Evidence below). Offline_Scape's unfinished port served as a reference, mainly for wave composition and spawn points (which it credits to the LlemonDuck *fortis-colosseum* RuneLite plugin and Supalosa's line-of-sight tool) and, later, Sol Heredit. It is one plugin, `server/plugins/minigames/Colosseum.plugin.js`, which delegates to one unit per area in `server/plugins/minigames/colosseum/`.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Lobby, Minimus, entry, the arena, intermission and modifier choice, waves and reinforcements, leaving and death | Done |
| 2 | The nine enemy types' own attacks | Done |
| 3 | Modifier effects | Done |
| 4 | Sol Heredit | Done (what no recording settles is under Estimates) |
| 5 | Rewards, the chest, Glory and the pet | Done |
| 6 | The scoreboard, the Colosseum's items (Dizana's quiver, echo boots, Tonalztics of Ralos, the quiver exchange with Minimus) and the combat achievements | Done |

## Evidence

Rules marked "capture" were measured from RSProx recordings, by tick. Two sets:

- **Public rsprox.net captures**, cited by id and tick. Twelve of them (Leagues VI, revisions 237-238: 1150, 1156, 1234, 1235, 1239, 1245, 1247, 4119, 4127, 4129, 4131, 4143) were read in full.
- **Ten of our own normal-world recordings** (revision 243), cited as R1-R10 with a tick or wave. The review has access to them; the local ids the review bot uses are shown where known.

| Run | What it holds | Local id |
| --- | --- | --- |
| R1 | A full clean run, waves 1-12, Sol Heredit killed, the chest looted (Blasphemy III, Doom I, Mantimayhem III, Relentless III, Solarflare I, Dynamic Duo) | not known |
| R2 | Waves 1-5, died in wave 5 (Bees! II, Volatility II, Relentless I) | 1002656 |
| R3 | Waves 1-8, died (Blasphemy I, Doom II, Myopia I, Reentry I, Relentless II, Totemic) | not known |
| R4 | Waves 1-5, Doom I-III, doomed at 5/5 | not indexed |
| R5 | Waves 1-6, died in wave 6 (Reentry I-III, Myopia I, Mantimayhem I, three Manticores) | 1002664 |
| R6 | Waves 1-7 (Bees! I-III, Volatility I-II, Solarflare I) | 1002662 |
| R7 | Waves 1-6 with one Manticore each in waves 4-6, the player kiting round a pillar | not indexed |
| R8 | Solarflare I, killed by the orb in wave 7 | 1002665 |
| R9 | Waves 5-8 with all three Solarflare tiers and deliberate dodge tests | 1002663 |
| R10 | Wave 1 three times, each ended with the intermission's Claim: from beside the chest, from its far corner and from its near corner | not indexed |

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Colosseum.js` | Ids, tiles, Glory titles and helpers such as the fade. |
| `Waves.Colosseum.js` | What each wave sends in and where it spawns. |
| `Modifiers.Colosseum.js` | The modifiers from the cache, their tiers, and what Minimus offers. |
| `Run.Colosseum.js` | One player's run: the arena, Minimus, the intermission, waves, leaving. |
| `Enemies.*` | The nine enemy types' attacks, their spawn delays, the warband's movement and the Minotaur's healing. |
| `ModifierEffects.*` | Modifiers that change blows or the player: Blasphemy, Doom, Frailty, Myopia, Relentless, Mantimayhem's venom. |
| `Hazards.Colosseum.js` | Modifiers that put something in the arena: Bees!, Solarflare, Totemic, Volatility, Reentry's molten sand. |
| `Lobby.*` | The way down and back up, Minimus's introduction, the bank chest and the tunnel. |
| `Arena.*` | Minimus's Start-wave and Leave, the intermission buttons, death and login. |
| `SolHeredit.*` | Wave 12: the first visit's cutscene, Sol Heredit's greeting, landing, attacks, phases, sand and light crystals. |
| `Hud.*` | Sol Heredit's boss health bar and its timing. |
| `SolPatterns.Colosseum.js` | The tiles Sol's attacks cover, the barricade, and where his sand falls. |
| `Loot.Colosseum.js` | The rewards chest's tables (from the Wiki) and the rolls. |
| `Rewards.*` | The run's loot and Glory, and the rewards chest. |
| `Scoreboard.Colosseum.js` | The lobby scoreboard, the waves/deaths/kills counters and the best run. |
| `CombatAchievements.Colosseum.js` | The Colosseum's combat achievement checks. See [Combat Achievements](#combat-achievements). |
| `QuiverExchange.Colosseum.js` | Minimus's quiver exchange. |
| `Commands.*` | Developer commands. |

## The lobby

| What | Where | Notes (capture unless marked) |
| --- | --- | --- |
| Colosseum entrance (50749, Enter) | (1796, 3106), in Civitas illa Fortis | Fade out, then two ticks later the lobby at (1799, 9506). Every fade closes two ticks after it came back in, the arena's six (rsprox.net 1227, t258-260, t333-339 and t1029-1031, and 1242, t113-115 and t376-382, both on normal world 367). The first visit's two ticks are inferred. |
| Stairs (50750, Exit) | (1796, 9506) | Back up to the city. |
| Minimus (12807) | (1805, 9508) | His transcript is in `npc-dialogues.json`. His first talk is his introduction and sets varbit 9807. |
| Gloria (12809) | Beside Minimus | Talk-to only (her transcript). |
| Bank chest (50748) | (1805, 9501) | Below 2,000 Glory (Brawler, Wiki): "Oi, get yer hands off that! It's reserved for survivors of the Colosseum." then "You do not have enough Glory to use that.". |
| Entrance (50751, the tunnel) | (1810, 9506) | Before the introduction: "Oi! Where d'you think you're going? …". |

The lobby's NPCs are in `npc-spawns.json` at their captured places: Minimus, Gloria, three wandering gladiators and two doing push-ups. The sparring gladiators that come and go in the capture are left out.

**Entering through the tunnel:**
1. A warning box: "You are about to enter the Fortis Colosseum. Within, you will face multiple waves of deadly foes. Dying at any point is not considered a safe death. Apart from between waves, there is no exit within the Colosseum, but teleporting out is allowed."
2. "Are you sure you wish to enter the Fortis Colosseum?" with "Yes, I understand the risks." / "Yes, and don't ask again." / "No.". "Don't ask again" skips both from then on.

Minimus's "[rank]" is the Glory title (Wiki):

| Glory | Title |
| --- | --- |
| 0 | Rookie |
| 2,000 | Brawler |
| 5,000 | Challenger |
| 8,000 | Gladiator |
| 12,000 | Hero |
| 16,000 | Champion |
| 20,000 | Grand Champion |

## The arena

Live OSRS draws the arena's map square as an instanced region. Here the arena is a private area over the real tiles, (1806-1842, 3088-3128) on plane 0, as the Inferno does: the arena floor is walled in and no city tile reaches it. The client is still told it is an instance (see below).

**On arrival** (capture):
- The entrance click sets busy (12393); you land at (1824, 3094) facing (1824, 3104), then from the next tick **walk** north - one tile a tick at walk speed, clicks locked out by the busy modal - to (1824, 3101), five tiles short of Minimus (t15-t22).
- The seated Sol Heredit (12827) is at (1823, 3123) on a blocking loc (50703).
- Minimus (12808, "Start-wave" and "Leave") appears at (1824, 3106) **four ticks into the walk** (mid-walk, t19) with anim 10862. He says "A Rookie approaches!" as he appears, then "Let me know when you want to begin." three ticks later - on the walk's last tick, where the busy lock clears (t22).
- The arena is multi-way.
- A spawned enemy's `add` packet carries its spawn tile: a new enemy holds its movement for its first tick, and the chase starts the next (live: 14/14 reinforcement adds on the gate tile, the first walk the tick after).

**The arena is an instanced region to the client:** live sends it as a `REBUILD_REGION` scene whose 192 chunks (region 7216, planes 0-2) map to themselves (t15), so `client.isInInstancedRegion()` is true there. The Fortis Colosseum RuneLite plugin decides `inColosseum` as `isInInstancedRegion() && region == 7216` (the lobby is region 7316 with no instance check); a plain cache-map scene reads as outside, and a RuneLite user inside the arena would lose the plugin's HUD. The arena area declares the identity region (`identityInstanceRegions()`), and the core sends it as a region scene with the same coordinates (`PlayerSession.sceneRebuildFor`, `TemplatedInstanceArea.encodeIdentityScene`).

**NPC view distance:** the seated Sol Heredit is 27 tiles from the player at the far end of the arena and never leaves the client (one NPC segment in the whole clean capture), so a run raises the player's NPC view distance to 32 while it lasts. Without it he is dropped and re-added at the 15-tile boundary 34 times in a run.

**The normal health overlay is off inside a run:** live opens the boss health bar for Sol Heredit only (`hpbar_hud_npc` -1 -> 12821), and no enemy gets the standard overlay's bar. Live's desktop client doesn't offer that overlay at all (no capture writes varbit 12390, `hpbar_hud_standard_disabled`), so ours - which does - is turned off for the run and the player's own value is put back when it ends.

**Every Colosseum line is said twice:** over the NPC's head (`say`) and in the chatbox as an `npc_say` message under its name (Minimus and Sol, 9 in the clean capture). On the wire the `npc_say` carries **no name field** - the speaker is the message's own `Name|Text` (9 of 9 live samples); a gateway that sends the name separately makes the client read the whole text as the speaker, and the line renders with a trailing ":". Sol's cape-grapple calls are the exception: those go out as ordinary game messages prefixed `Sol Heredit: `, and the chat copy repeats the overhead line verbatim, ` OFF!` included where the call has it (t5284).

**Music:** the arena's region music is silenced for the run (`getMusicTrack()` returns silence on the arena area): live plays nothing from the entry click until wave 1 (capture: silence at t12, the track first at t45's wave start), and the generated `music-areas.json` would otherwise start the track at the entry - anchored ~193 ticks before the plugin's wave-1 send, so the client runs it out mid-run and two minutes of silence follow. `fortis_colosseum` (782) is then re-sent with fades (out 60, in delay 60) at the start of **every** wave, wave 1 without fades. On top of those, the run re-sends the track on a fixed 552-tick cycle of its own (capture: refreshes at t595, 1147, 1699, 2251... through the Sol fight): silence (147) fading out over 20 cycles, then the track again without fades two ticks later. Without it the track runs out mid-run and the wave-start re-sends of the same id do not restart it. The cycle stops once the run is won or the chest is out: live sends nothing after the victory jingle until the exit. Leaving the arena sends `civitas_illa_fortis_2` (811) three times - plain, then with 60/60 fades twice (t5407) - and nothing else: the run track is not re-sent, and the lobby area's own pick (787) never plays (the area's music refresh must not run after the instance is left). All of this is Area mode, the mode of every recorded run. On Single and Shuffle none of it is sent: the player's own song goes on, and the victory jingle plays over it (ours; not recorded).

**The intermission screen** is interface 865 on the main modal:
- Script 4931 is run with the waves cleared, the three modifier keys offered, three reward values and a final int.
  - The three offered keys are also written to varps `if4`/`if5`/`if6` (264, 265, 266) on the tick the screen opens, which is how the client's own button scripts read the offer (25 writes in the clean capture, and no call to script 4932 or 4934).
  - The reward values (`0, 30560, 0` before wave 1) are the value of the loot so far, of the next wave's, and of the last wave's. rsprox labels them longs and live sends them as longs; this cache's script 4931 takes eight ints (its footer has no long arguments), so they are sent as ints.
  - Before the script, the three reward inventories are sent in full: 843 (so far), 844 (the next wave's), 845 (the last wave's).
- Components 8, 39, 34 and 37 get op1 (`if_setevents`).
- Buttons 15-17 pick a modifier (varbit 9788 = 1-3), and 41 confirms.
- Confirming sets varp 4135 to the modifier's Glory per wave, sets its tier varbit, and closes the screen. The wave starts five ticks later.

**A wave:**
- **Start** (capture):
  - Highest wave (varbit 11410), the start time (varp 4133), and "Wave: 1" in red.
  - The trio and the shaman play anim 10861 as they appear; the jaguar 10862, the Minotaur 10845 and the Manticore 10871.
  - Damage taken in the wave goes to varp 4134.
  - Live sends "Wave: N" for waves 1-11 only: wave 12 is announced by "Sol Heredit jumps down from his seat..." instead.
- **Composition** (LlemonDuck's plugin, matching the Wiki):
  - The Fremennik trio every wave; the serpent shaman on waves 1-6.
  - Javelin Colossi: 1 on wave 2, 2 on wave 3, then alternating 2/1 from wave 5.
  - Manticores: 1 on waves 4-8, 2 from wave 9.
  - The Shockwave Colossus on waves 7, 8 and 11.
  - Quartet adds an archer; Dynamic Duo doubles the Shockwave Colossus.
- **Spawn points:**
  - The trio forms around a random tile in (1821-1827, 3105-3111): berserker north, archer west, seer east, always on three different tiles. Quartet's extra warbander takes the fourth (south) tile, whichever of the three ids it rolls.
  - The rest take distinct points among 13 fixed ones, none within 4 tiles of the player. The 13th, (1825, 3111), is wave 11's second Shockwave Colossus in the clean capture.
- **Reinforcements:** a wave not cleared inside 40 seconds (66 ticks in all 14 reinforcements of the clean capture) gets them through the gate nearer the player (the north one from y 3106 up), on one of the three tiles inside it: x 1823-1825, y 3120 north or 3092 south (rsprox.net recordings, 61 of 61; the normal-world captures, 73 north and 9 south). Two reinforcements share the gate's y but never its x - the gate's tiles are drawn without replacement (clean capture w10: shaman 1823, minotaur 1824; w11: shaman 1825, minotaur 1824):
  - the Jaguar warrior on waves 1-6;
  - a shaman on waves 4-6 and 10-11;
  - the Minotaur on waves 7-11 (its route-finding version with Red Flag), which also walks through other NPCs' tiles - the wiki's Strategies line is bidirectional: "other NPCs, such as the reinforcement serpent shamans in waves 10 and 11, will also be able to move into the minotaur's occupied tiles";
  - none on wave 12, Sol Heredit's.

  A wave cleared before then ends without them (Wiki).
- **Clearing waves 1–11:** the wave-completed message, the duration varps (4136/4137) and the last enemy's `del` all land on the **same tick** in all 11 captured waves - three to four ticks after its death animation, never on the death tick itself. Wave 12 is different: Sol Heredit's kill closes it on the killing hit (see his section). Minimus and the modifier screen (865) return three ticks after that message, and Minimus appears on the tile **directly north of the player** (11 of 11 intermissions). Active prayers and quick prayers turn off on the return tick, and busy (12393) is set on the same tick. Before wave 1, Start-wave opens the screen without switching off prayers. See [RSProx 237/1150](https://rsprox.net/download/1150), ticks 12186–12189 and 27297–27299, and [234/3285](https://rsprox.net/download/3285), ticks 10555–10558.
- **Modifier offer:** Closing and using Start-wave again reopens the same offer. The last argument to script 4931 is the bitmask of chosen modifier keys, including one bit for a modifier with multiple tiers. On revision 237, busy (12393) is set on an automatic open and one tick after a Start-wave open. **The open window is dead input** (all three captures: not one move inside an intermission window - a route in flight stops on the open tick), and the walk click neither closes the screen nor routes. The **X closes the screen as on any modal** - the web client closes its own copy whatever the server answers, and refusing the close would leave the server believing the 865 screen was still open, so the Start-wave click on Minimus would do nothing and the player would be stuck. A Start-wave click always sends the screen again, even when the server thinks it is open. (Live has no bare X-close in 29 windows - every window-closing click is Confirm or an inventory interaction; the potion-closes of the clean capture's t1066/t3208/t3513 and of another capture's t585 are the one brief unlock, busy cleared, the click on Minimus re-opens with the warning line.) The inventory click itself is NOT dead - the four live drinks go through the screen and close it, so `inventory_action`/`inventory_use_on` are let through to the ordinary world-interaction close, and so is a click on Minimus (live closes the screen with the choice warning and the click re-opens it - see the choice-warning entry); every other world packet through the window is refused. **Before wave 1 none of this applies**: the pre-wave-1 screen is an ordinary interruptible modal - no busy lock, no route cancel, and a click away from it walks (live's own recording never clicks through the first window, but its busy set there is the only difference, and a live player walking away from the pre-wave-1 screen settles that half). Confirming or closing clears busy, and **it does not come back** - the player can run during the five-tick gap before the wave (237/01150 t12158-t12167: seven tiles between the click and the wave), and the spawn points - the exclusion around the player included - are drawn **on the wave's own tick**, from where the player stands at the end of the tick before (a confirm from 1815,3108 followed by a walk puts the first step on the wave tick, and the spawns avoid 1815,3108; every non-trio spawn of the 28 live waves with a spawn is 5 or more tiles from that tile, while read at the click one capture's wave 7 breaks the rule at 3). Between waves the refusal above is the lock; the entrance walk, Sol's landing, the Doom scene and the claim are locked the same way by the Arena's own `player:world-input` hook, which drops a walk click (`move`, `pathfind`) while busy is up with no main screen open, for a player in a run or on the entrance. It stays out of the core's busy modals (equipment stats, the diary journal, the CA screens): on live a world click closes those and walks on the same tick (rsprox.net 1089 t19). See [RSProx 237/1150](https://rsprox.net/download/1150), ticks 12202–12208 and 12400–12663. Revision 234 recording 3285 has no busy writes in this flow.
- **A click through the open screen** is answered the same way when it lands on Minimus: live closes the screen with the warning and the click then re-opens it (rsprox.net 1156 t16666, t17860, t18186 - each the tick after the automatic open, a click already in flight - and rsprox.net 1234 t116, a modifier-button press; those four are the only closes of 865's 733 that carry the warning, and the interaction retries two ticks later with it again). A click on Minimus is therefore the one world click the open screen does not swallow: a walk, an object and every other NPC stay dead input, and the inventory action still falls through to the ordinary close.
- **Choice warning:** a Start-wave click on Minimus while the between-wave offer is still unchosen is answered, on the click's own tick and before the screen comes back, with the plain game message "You must make a choice before continuing!" - 7 of 7 such clicks in our runs (R1 t1068, t3332, t3528; R2 t602; R6 t1131, t1591; R7 t1270), six of them right after an inventory drink had closed the screen. The same click before wave 1 re-opens the screen **silently** (R1 t32, R7 t111), so the warning is between waves only. The wave return's own open never says it. See also [RSProx 237/1150](https://rsprox.net/download/1150), ticks 12400–12402 and 12660–12663, [237/1156](https://rsprox.net/download/1156), ticks 16666–16669, and [234/3285](https://rsprox.net/download/3285), ticks 10559–10562.

- **Facing at the wave start:** the player faces Minimus from the Start-wave click, and Confirm removes him five ticks before the wave. The gateway's facing carries no fallback angle (south, 0), where live's carries the player's own angle (1024 and 1608 for Minimus), so the client turned the player south the moment Minimus left. The facing is let go in the tick Minimus is removed (`Run.removeMinimus`); the gateway's fallback angle itself is outside this patch.

**Leaving and dying:**
- Minimus's Leave before wave 1: "Are you sure you wish to leave?" (Yes./No.).
- Leave after wave 1: his forfeit warning and "Are you sure you wish to leave early?" (both from the transcript). Yes brings out the rewards chest (see Rewards).
- Leaving through Minimus restores every stat to its level (Wiki).
- Teleporting or logging out ends the run and loses its loot and Glory.
- Dying (capture) shows "Oh dear, you are dead!" and puts you in the lobby at (1804, 9508). The loot is lost; the run's Glory is kept (Wiki). The Wiki's grave is in the lobby; this server has no graves, so what would drop lands there.

## Enemies

**Numbers (Wiki):**

| Enemy | Max hit | Range | Attack speed | Notes |
| --- | --- | --- | --- | --- |
| Berserker | 29 | 1 | 6 | Melee |
| Seer | 12 | 1 | 6 | Magic, only from melee range |
| Archer | 14 | 1 | 6 | Ranged, only from melee range |
| Serpent shaman | 27 | 10 | 5 | Magic |
| Jaguar warrior | 47 | 1 | 5 | Three hits, each rolled on its own and landing on the swing tick (live: 41/41 splats at offset 0) |
| Javelin Colossus | 48 | 15 | 5 | Ranged, plus the artillery javelin |
| Manticore | 31 / 36 / 31 | 15 | 10 | Magic / ranged / melee orbs |
| Shockwave Colossus | 56 | 15 | 5 | Magic |
| Minotaur | 74 | 1 | 5 | Melee; heals |

**Spawn delay:** every enemy waits 3 ticks after appearing. The trio then take their first swings a tick apart: berserker, seer, archer (Wiki; Offline_Scape's captures).

**The Fremennik warband** (Wiki; Offline_Scape's captures) doesn't chase the way other NPCs do:
- Each heads for its own tile beside the player (berserker north, seer east, archer west, Quartet's extra one south) and routes around the pillars.
- If a pillar takes that tile, one heads for the nearest open side tile no other warbander claims, or holds still. Routing to the blocked tile would fall back to the nearest reachable one, which can be the player's own tile, where it can't attack (Offline_Scape describes the same).
- They run, and walk through other NPCs.
- A swing that comes while one is still moving is skipped, and the next waits a full cycle **from its own due tick** - the trio's spawn-staggered phases never collapse onto one tick (the clean capture's wave 8 keeps the mage and archer one apart, t1458 / t1459; a skip costs a full cycle, gaps of 12 between swings).
- The style each is weak to (magic on the berserker, ranged on the seer, melee on the archer) always hits it for the player's maximum.

**Minimus** answers Start-wave and Leave from anywhere in the arena: the player doesn't walk up to him (live behaviour).

**Javelin Colossus artillery** (capture): every fifth attack is the javelin thrown into the air - anim 10893 and graphic 2676 with a 60-cycle delay on the throw tick. The javelin is **homing**, but only for a tick: the tile is the player's at the **end of the tick after the cast** (cast+1) - 114 of 114 casts across five live recordings, 96 of them with the player moving (cast tick 103, cast+2 104, cast+3 66) - so it catches anyone who stands still and misses anyone who keeps moving. The shadow shows it two ticks later. Then:
- +3: the shadow (1446) and the falling javelin (2674) on that tile, both with a 30-cycle delay, and the falling whoosh, sound **8356** with no delay (46 of 46 artillery casts).
- The ordinary ranged throw's hit sound is 8348 (with its 90-cycle delay on the player hit); it is not the artillery's whoosh.
- +6: the impact - the blast graphic 2265 and the floor sound 8352 (area, 15 tiles) on the tile whether it catches anyone or not, up to 40 typeless damage on whoever stands on the tile **at the impact** (the capture's five samples all check the tile at +6, never at the throw), and Reentry's molten sand with it.
- The artillery does not depend on the colossus staying alive: the shadow, the whoosh and the impact (and its damage, and Reentry's sand) all happen as scheduled even when the colossus dies before it lands. They are run tasks, cancelled only when the wave ends.
- The clean capture has 47 of them against 212 ordinary javelin throws. The Wiki gives the 40.

**Projectile tuples (capture).** `start`/`end` are the packet's client-cycle offsets, so `end - start` is the flight; every sample matches:

| Graphic | Rule | Start | End | Heights | Angle | Progress |
| --- | --- | --- | --- | --- | --- | --- |
| `2673` javelin | fixed 32 cycles at every distance | 58 | 90 | 200 / 138 | 16 | 0 |
| `2520` shockwave | 8 cycles a tile + 26 | 50 | 50 + 8d + 26 | 158 / 100 | 0 | 40 |
| `1459` watersurge | max(13, 4 cycles a tile) | 67 | 67 + max(13, 4d) | 172 / 146 | 14 | 32 |
| `9` iron arrow | fixed 20 | 10 | 30 | 163 / 146 | 15 | 64 |
| `130` fire blast | fixed 20 | 10 | 30 | 172 / 124 | 16 | 64 |
| `2681`/`2683`/`2685` orbs | see below | 0 (the Mantimayhem twin: 5, captured under tier III) | 30 | 300/400/500 → 50 | 127 | 50 for the first, 0 for the rest |

**Manticore** (capture): it walks to the player - not a chase in the warband's sense, but every one of the 16 in the captures moves (6-38 steps, directed legs up to 17 tiles): directed legs at walk speed, small shuffles while the player stands, stopping where it sees the player (the engine's ordinary rule: walk until in range with line of sight, stop, follow again if sight is lost - 167 of its steps were taken without sight or beyond its range of 15, against 30 with sight, and every live "adjacent" stop was the player standing beside the tile where sight came back). It **keeps walking after it has thrown**: the captures show a volleying Manticore chasing whenever sight or range is lost - one walks twelve tiles after its first throw, another moves on its throw tick and paces two ticks later, and two others move eight ticks after a first throw; the step-aside when the player walks through its footprint is another sample. The ordinary rule is the whole rule - nothing pins it once charged. Its chase is a **naive one-checkpoint pursuit, not routefinding**: one tile a tick while the player is out of range or out of sight (16- and 17-tile legs, resuming a tick or two after the player breaks away, and moving on throw ticks), but behind a pillar it takes a one- or two-step burst and stalls for ten to sixty ticks instead of walking round. It carries no smart-pathing flag, so the engine's non-smart chase gives the same. Its cycle runs through the **engine's own combat step**, like any NPC's attack: each tick, after the Manticore's step and before any player moves, the engine checks the standard combat line and the attack delay, then asks `ManticoreMethod.canAttack` and calls `start`. Every attack is either the first **spot** or a volley, and the attack speed of 10 is the volley cycle. Because the check runs after the step, a volley can leave on the tick the Manticore steps into range or sight. Live does this on 14 of 252 volleys, and a check made before movement fired those a tick late:
1. Its first attack is the **spot**, automatic and never a retaliation: one Manticore spawned, walked in and charged at spawn+9 without ever being hit, and another charged two ticks *before* the player's first click on it. The spot throws nothing and makes no sound. The charge (anim 10868) follows **exactly four ticks later**, whatever the line does in between, and the engine's attack delay brings the first volley at the spot +10. That is the reload cycle (volley, charge at +4, volley at +10), with the spot standing in for a volley without orbs. The spot is the first tick from the spawn +3 on (the 3-tick attack delay every enemy waits on spawning) on which the engine's ordinary combat reach check (`CombatRange.canReach`) passes: in range over the footprints, not standing on the player, and the standard projectile line from the player's tile to the Manticore's footprint bounds. The Manticore's tile is taken after its step and the player's before theirs. That is the same sight line every other NPC attack uses; the Manticore has no rule of its own. All 33 first charges of the eight live recordings come exactly four ticks after such a tick (33 of 33). In 20 of them the line is open on the spawn tick and the two after it, and none charges from those. In all 33 it is shut on the spawn +3 itself. Three charges follow a line that closed again before the charge (open for one tick, or shut for one tick in between), which the committed four ticks explain. The older readings were all fitted to the same samples: "walked in and stopped" with a five-tick walking memory, "1-3 ticks after the player's first hit in nine", "five ticks after the click in eight". **Every volley uses the very same line** on the tick its first orb leaves: 252 of 252 volleys across the eight captures have it true, and of 1,823 ticks of held volleys it is true only on the three belonging to the second Manticore of a pair waiting out its five-tick stagger (below). The earlier hand-rolled rays (to the centre tile for the charge, to any of the 3x3 tiles for the volley) were wrong in opposite directions. Any-of-9 saw straight through the pillar trap, because it found far tiles the single line cannot use. The centre rule would hold the 13 live volleys whose line reaches the Manticore's near edge but not its centre.
   - **The pillar trap**: the Manticore east of a pillar, the player one tile diagonally south of that pillar (Manticore SW 1819,3113, player 1818,3112, the SW pillar at x1816-1818, y3113-3115 between them). The standard line to the footprint's nearest tile runs through the pillar's corner tile (1818,3113) and is blocked; any-of-9 is open through the far tiles. No spot, no volley. Stepping one tile east to (1819,3112) opens the line and the volley leaves that same tick - two live waves held 82 and 271 ticks, both releasing on exactly that step.
2. Every volley needs the line at the charge +6 or later, re-checked by the engine every tick until it passes, **on the tick its first orb leaves** (capture first-volley gaps 11/18/32/52/71/86/92/96/162). A held volley does not move the attack delay, so it leaves on the first tick the line is open again. The orbs then leave a tick apart (anim 10869 on the first). The throw sound (8382) plays with the first orb only, played by the engine as the attack's sound.
3. After a volley the cycle runs by itself: the reload charge at volley+4 - which redraws the three orbs exactly as the first charge did, sight or none - and the next volley at the charge +6, so volley+10 (capture: charge +722, throws +728/738/748...). The volley still needs sight: of ~130 reloads two were held, both until the player was back in view, and every other one was thrown on the tick with sight.
4. Each orb rolls its damage with the player's protection prayer as the hit **lands**, not as it is thrown (the Wiki's "unprotected hit"; a flick that blocks the damage blocks the venom too). Under Mantimayhem II an unprayed orb envenoms; without it the Manticore never venoms (the venom message is in 7 of 7 rsprox.net captures that took Mantimayhem II or III and in none of the 5 that did not) - and the engine's own auto-venom (the Manticore is `venomous` in the monster data, a 55% roll on every hit) is refused for Colosseum attackers, so Mantimayhem's land-tick check is the only source.
5. The orb order is rolled **once a wave** and shared by every Manticore in it (w9's and w11's doubles throw identical orders). The usual orders are magic and ranged in either order, then melee; Mantimayhem III allows any order.
6. With two Manticores (wave 9+) the **charging is not staggered** - both charge on the same tick; only the launching is: a manticore launches on the first tick its volley keeps **five clear of the other's** (mod the ten-tick cycle) of that one's last volley. Live w9's pair holds +2370/2380/2390 against +2375/2385/2395 for the whole fight; in w10 and w11 the two never volley at the same time (one dies or never launches first), so the phase never applies there.

Projectile heights everywhere are the capture's wire values divided by four - the core's `createProjectile` takes tile heights and sends them x4 on the wire (capture: javelin 200/138, totem heal 220/138, orbs 300/400/500 with end height 50).

Projectiles and impacts:

| Orb | Projectile | Impact |
| --- | --- | --- |
| Magic | 2681 | 2682 |
| Ranged | 2683 | 2684 |
| Melee | 2685 | 2686 |

While it charges, the orbs show on its body in throwing order in spotanim slots 1-3 (the orb projectile graphics above), the first a tick after the charge anim and each next one a tick later, and each slot is cleared as its orb is thrown. They float at 300, 400 and 500 - the **slot's** height, whatever style is in it, which is why Mantimayhem's shuffling does not move them (the capture's heights are 300/400/500 in every one of 77 volleys). An orb's spin (seqs 10327-10329) plays for 60 client cycles, so a held orb is sent again every tick until it is thrown (every 2 ticks left a gap where it flashed off). The RuneLite Fortis Colosseum plugin reads the order the same way, from the Manticore's spotanims.

Each orb is **one** projectile, starting now and ending at cycle 30, with the first orb starting a third of the way across the Manticore's tile (progress 50) and the other two at its centre. (The wire has one projectile per orb - two was a misreading of the earliest captures.) Mantimayhem's twin is its own projectile with its own damage roll, starting five cycles in - live-recorded under Mantimayhem III; Mantimayhem I itself has no recording. The impact lands with the hit.

**Minotaur:**
- Its damage lands a tick after its swing (Wiki; the two live samples with the Minotaur alone agree, `hitDelay` is 1).
- While the player is outside its footprint's melee reach, the Minotaur heals non-Minotaur enemies below 75% health when their centre tiles are within 7 tiles and have line of sight, including around pillars ([Mod Arcane](https://www.reddit.com/r/2007scape/comments/1e90fkb/comment/lecvxj9/)). It heals with the "magic attack" animation 10844 (`npc_minotaur_boss_attack_magic`, a misleading name) and puts a heal splat (type 6, with the amount healed) and the tzhaar heal graphic (444) on the healed enemy - three heals in the clean capture, and its ordinary melee animation never appears there. TSPS uses its standard centre tile for even-sized NPCs; that choice is not separately captured. The 5-tick healing check remains an estimate.

**Animations and graphics:**
- The trio and the shaman are from the capture. Shaman: anim 10859, cast 1458, projectile 1459, impact 1460. Seer: 10853 with fire blast 130/131. Archer: 10850 with arrow 9. Berserker: 10856.
- The colossi, from the captures: Javelin 10892 with projectile 2673, Shockwave 10903 with projectile 2520 (both in every capture that has the enemy).
- The Minotaur's attack, 10843, is in the captures too.
- The jaguar's attack, 10847, is RuneLite's `NPC_JAGUAR_RANGER_CLAWS_ATTACK`.
- Every enemy's block and death animations (and Sol's) are in `npc-combat-defs.json`, from RuneLite's gameval names. Sol, the shaman, both colossi and the Manticore have no block animation (`-1`); without an entry they fell back to the humanoid one.

**Not done yet:**
- Other encounter line-of-sight rules.

## Modifiers

Enum 5312 lists the 14 modifiers by the key the intermission script takes. Each is a struct:

| Param | What |
| --- | --- |
| 1896 | Name |
| 1897-1899 | Tier texts |
| 1901 | Has tiers |
| 1903 | Glory per wave |
| 1914 | Icon |

Script 4980 reads each tiered modifier's tier from its own varbit:

| Modifier | Tier varbit |
| --- | --- |
| Blasphemy | 9790 |
| Bees! | 9791 |
| Reentry | 9792 |
| Myopia | 9795 |
| Frailty | 9796 |
| Solarflare | 9797 |
| Relentless | 9798 |
| Volatility | 9799 |
| Doom | 10681 |
| Mantimayhem | 4588 |

The capture's first offer was keys 4, 5 and 12 (Blasphemy, Relentless, Frailty). That matches the Wiki's fixed wave-1 offer, and picking Blasphemy set 9790 to 1.

**Offer rules (Wiki):**
- Red Flag and Dynamic Duo are offered from wave 7.
- Dynamic Duo, Mantimayhem (every tier), Reentry (every tier) and Red Flag are each "Will not be given as an option after wave 11" - the wave-12 screen offers none of them.
- A maxed or untiered-and-taken modifier isn't offered again.
- Upgrades of picked modifiers are favoured. The Wiki gives no figure; here an upgrade is twice as likely as a new modifier.

## Sol Heredit (wave 12)

Sources:
- The Wiki's Sol Heredit page and the Strategies page give the mechanics, timings and damage.
- His lines come from his transcript in `npc-dialogues.json`.
- RuneLite's gameval tables give the animations and graphics.
- Offline_Scape gave what the Wiki doesn't (marked **RSPS** below).

**Start** (the clean capture's ticks, from the confirm+5 tick; a first visit shifts steps 3-7 six ticks later):
1. Confirming the twelfth intermission plays his greeting for the attempt: first, second, third, or later (persisted per player). The greeting is skipped once he has been beaten. The page and the jump start on the same tick - live does not wait for the box (rsprox.net 1150: one page with "Click here to continue", no continue clicked, the jump line the next tick) - and the box is replaced by the landing's HUD five ticks after it opened. The chain stays live in between, so a player who clicks reads the Wiki's later lines.
2. **The account's first visit only** (`colosseum_boss_cutscene_seen`, 9809, set with it and never cleared): six ticks of establishing shot before the greeting. +0: the screen fades out. +2: `cutscene_status` (542) comes on, the camera swings to his seat (`cam_moveto (1824, 3104)`, height 1390, rates 232/100; `cam_lookat (1824, 3122)`, height 990, rates 232/232) and the minimap hides. +3: the screen clears and the camera settles (`cam_moveto (1824, 3112)`, height 1390, rates 7/0). +6: the greeting page and the seated arena jump (10876). Where the shot ends the camera is handed back (`cam_reset`, then `cutscene_status` off) before the forced angle.
3. +0: the seated Sol plays the arena jump (10876), busy (12393) comes on, the wave-start varp is set and the track is re-sent. +1: the screen fades to black, "Sol Heredit jumps down from his seat..." is said (red), and the minimap goes (`minimap_state` 6719 = 2; his health bar's container is cleared).
4. +4: the player is put on (1825, 3103).
5. +5: the camera is forced (`cam_forceangle(181, 0)`, client script 143) and his seat becomes the visible throne (`throne_civitas_colosseum01_big01`, 52514, at (1823, 3123)); the invisible seat blocker (50703) stays underneath for the rest of the run - live never dels it either.
6. +6: the seated Sol goes, the gladiators' barricade goes up (locs 50753-50758 along the edges between the four pillars, (1817, 3099)-(1832, 3114), **RSPS**), and Sol (12821, 1,500 HP, size 5) lands at (1823, 3108) facing (1825, 3106) (**RSPS**) with anim 10877 and graphic 2666 (its own delay 15). The screen fades back in and the minimap comes back (6719 = 0).
7. +7: `cam_shake` on all three axes (random amplitude 5). +8: his boss bar opens. +10: `cam_reset`, four ticks after the landing.
8. +3 from the landing (not on it): "Let's start by testing your footwork.", overhead and in the chatbox.

**Attacks** (Wiki unless marked):

| Attack | What | Speed |
| --- | --- | --- |
| Spear 1 / Spear 2 | 5x5 under him, the row in front (cardinal), and two / three **8-tile** lines towards the player (capture: the lines run from the block to the barricade; the Wiki's 4 is wrong). Off a corner (diagonal) it is the 5x5 and three-tile diagonal lines: Spear 1 flanks the corner's diagonal, Spear 2 takes it and both lines three tiles out. With the player under him it is the 5x5 alone. (These two shapes are from Leagues VI and Grid Master captures only, no normal-world fight has either; the Wiki gives neither. See Movement and swings.) No arena corner tile is ever covered. | 7 (6 from 75%) |
| Shield 1 / Shield 2 | Everything within Chebyshev distance 10 of his centre except the ring at distance 4 (a 32-tile ring, the Wiki's 9x9) / 5 (40 tiles, 11x11), and the arena's four corners. Capture: 152-169 tiles per slam; the same tile set as the smoke on 394 of 394 shields. | 6 (5 from 75%) |
| Triple (below 90%) | Hits at 3, 6, 9 ticks (9 becomes 10 from 50%) for 15/25/35 (15/30/45 from 50%), blocked by Protect from Melee on as it lands. Every read is the prayer at the **end** of its tick, after that tick's clicks (what live's varbit shows: Protect from Melee clicked on the hit tick H blocks the blow on H, and is clicked off at H+1 - 11 of 11 live triples). At H-1 any protection prayer standing is "praying early": it is switched off with one "Sol Heredit doesn't take kindly to your eager prayer." (the live sample's message lands at first-hit - 1, 237/01150 t23563) and the blow lands in full - so a click on H-1 is one tick too early, and a click on H is the correct one. The one live sample had protect-from-**magic** on - a style the melee triple cannot even block - so the rule covers every protection prayer (piety beside it stayed on). A click on H must be read after the tick's input, or the blow lands in full. A successfully blocked blow shows a **zero BLUE hitsplat on the player** (id 12): capture t5001 → 5004/5007/5010, and the same +3/+6/+9 (+10 from 50%) on the four other triples (the last triple has none - he dies during it). | 12 (11 from 75%, **RSPS**) |
| Grapple (below 75%) | He calls body, back, hands, legs or feet. Clicking the worn item in that slot defends it on the click (+1 to +3), with the player's parry animation (4177); the item stays on. A click on the 4th tick, as the grab lands, is a perfect parry: the player's next attack within 5 ticks is a max hit (rsprox.net recordings: 25 grapples; the normal-world capture's three agree, and its enraged grapple keeps the same window). A wrong slot: "You defended the wrong body part!", and the player can still click the right one. The telegraph animation (10884) is sent with **delay=30** (every live grapple): it starts a tick after the call. Undefended: 20-45 damage (**RSPS** minimum, Wiki maximum) on the 4th tick. The Wiki has the item torn off into the inventory; every recorded failed grapple leaves it worn (18 in rsprox.net 1150, 1156 and 1247, with 1-16 free inventory slots, and the normal-world capture's one, with 16), so it stays on. The lines are live's, in its colours. | 7 (**RSPS**) |

More on the attacks:
- AOE damage is up to 44 typeless, from his tile at the swing, landing **3 ticks** later (capture: the hit at telegraph+3; **RSPS** against the engine's own 2). He can't move for 4 ticks from a Shield and 6 from a Spear (see Movement and swings below).
- His spear, shield, triple blows and grapple are his own hits on the player, through the hit queue (typeless: no accuracy roll, no protection prayer), so what answers an NPC's hit answers them: live, Demonic Pacts' Thorns and shield reflect do (rsprox.net recordings: 35 reflects in his fights, after all four; tests/colosseum-sol-pacts.test.cjs). His beams and sand are the arena's damage.
- His first telegraph comes at **landing+5** (capture t4927) and his first step at **landing+6**: the landing freezes his movement for 7 ticks (one more than the 6 a Spear alone gives), not his swing - see Movement and swings below.
- He follows the player like any melee fighter, **running** (two tiles a tick when two or more steps are needed, see below), routed around what stands between, with the smart-pathing flag - and he faces the player on every tick (126 `facing player=` blocks in the capture), which needs the `interaction:keep` pattern to survive the facing dedup.
- The telegraph ripples: each affected tile's impact graphic - one of **three** variants (2669, 2670, 2671), drawn at random per tile; the cache's fourth (`..._04_melee`, 2672) never appears, 0 of about 13,000 live impact sends - carries its own delay, 2, 4, 6 ... 20 client cycles, growing with the distance from Sol (capture).
- A second Spear or Shield in a row uses pattern 2. A different attack resets the pattern, and so does a special. He opens every phase with a Spear.
- The pool is two Spears and two Shields, plus the unlocked specials. The special is **forced** once its gap is up, not drawn from a pool: after one, the next comes after 2-8 plain attacks (capture: gaps 2, 3, 5, 5, 6, 7, 7, 8 between them, the first special 10 attacks into the fight). The range rests on that single recorded fight.
- The grapple call is colour-tagged `@mes_hl_red@I'LL CRUSH YOUR <col=ffffff>BODY<col=ff0000>!` - overhead he says it with the tags, and the chatbox copy under his name repeats it verbatim, `@mes_hl_red@` in place of the opening red tag. The feet call (capture t5284) carries " OFF!" (`I'LL CUT YOUR <col=ffffff>FEET<col=ff0000> OFF!`), while the body (t5167), back and legs (t5338) calls have none; the hands call has no capture and is built like the feet one. A defended grapple is a green line with the part word capitalised: `@mes_hl_gre@You successfully defend your Legs from Sol Heredit's grapple!</col>` (t5341). The cape grapple has its own crack (8095).

**Phases** at 1350, 1125, 750, 375 and 150 HP (90/75/50/25/10%), each with its transcript line. Each transition:
- is one of his attacks, not an interruption: when the next attack falls due with his health under the next phase's, the transition takes its place (capture: 5 of 5 transitions). The line is said on that tick D, the beams go out at D+1, the crystal appears at D+2, the molten sand at D+6 and the next attack is D+7. One phase per transition;
- puts 6 beams of light (graphic 2698) in the 9x9 around the player (where he stands at the beam), one on the player's tile, each leaving molten sand five ticks after its beam (6-8 damage a tick, for the fight), and every beam plays the crystal's two charge sounds (8053 at delay 30, 10046 at delay 90 - 13 of 13 beams);
- adds a light crystal (NPC 12824), four at most;
- freezes him for the transition, a 7-tick attack.

Enraged (150 HP): 5 pools at once, then one more every 3 ticks, and the crystals fire every 12 ticks with a 3-tick charge (4 when not enraged). His phase burst's beam graphic (2698) is sent per tile with a 30-cycle delay.

**His death** (capture, t5357-5367): the killing hit's tick plays the four crystals' despawn animation (10800) and the molten sand's (10814) on every sand tile; one tick later come his death animation (10888) with the death graphic (2680), the crystals' and orbs' `del`s, and the sand reverting to its base locs (the despawn animation plays on both ticks). His wave closes on the kill tick's next - the completion line and the two kill counters land at kill+1, "A worthy... opponent..." at kill+2, and his body leaves the world only at kill+10. The Solarflare orbs leave with the wave (with Volatility they stay until the chest, as the 237/1150 recording keeps them). The victory jingle is played as silence, the jingle (305, with its 4671ms length on the wire) and silence fading out (no track re-send), and the session's resumed-track bookkeeping follows the silence, so a later popup jingle resumes silence, not the run track.

**Light crystals** (patrols **RSPS**; rsprox.net 1150, 1156, 1239, 1247, 4119, 4143: 132 crystals, 119 beams):
- Each patrols one edge of the barricaded arena, a tile every 2 ticks: north, then east, south, west. Each appears on one of the first three tiles of its edge (north x 1819-1821, east y 3101-3103, south x 1819-1821, west y 3101-3103).
- They charge together; the next charge comes 25-35 ticks after the fire (live: 29-39 between charges, most of 95; the normal-world capture's nine run 28-47), about 12 apart once he is enraged.
- Firing: three ticks before the charge the totem pair plays **once per volley**, not per crystal (8253 at delay 75, 8213 at delay 210; capture 12+12 for the fight); then the charge (anim 10801, graphics 2689-2692 along the beam), then **4 ticks later** the beam (anim 10802, graphics 2693-2696, area sound 8230 within 20 tiles; capture 12 of 12 volleys at charge+4). Both the charge and the beam run **three client cycles a tile** (3, 6 ... 39 across the thirteen tiles), and the end graphic 2697 plays at height 128 on the tile **one step past** the last beam tile at the last tile's own delay (12 of 12 beams). The 8053/10046 pair belongs to a transition beam's molten sand, not to the crystal's fire. A crystal stops patrolling four ticks before its charge and moves again seven after it (a 10-12 tick pause around the volley).
- A player in the beam takes 60-75 damage: the Wiki's "up to 75" / "70+", with Offline_Scape's minimum. No recording shows a beam hitting the player, so neither this nor whether Demonic Pacts' Thorns or shield reflect answer a beam is confirmed; here a beam is the arena's damage (no attacker), so they don't.

**Modifiers in wave 12** (Wiki):
- A totem heals him 75 every 4.2 seconds, 7 ticks (Wiki). Recorded difference: Leagues VI recording 4143 (rsprox.net, rev 238) shows every 6 ticks; a league recording ranks below the Wiki for main-game content (server/docs/agents/sources.md).
- Volatility makes him explode too, and his is the full treatment (237/01150 t15000): the gib (12832) plays the colossi gib anim 10836, the explosion graphic 2724 on his middle tile, the floor sound 7970 and the fireblast wave over his whole blast rectangle - the size-5 body at tier I covers `anchor + [-1..5]` squared - each tile twice its Chebyshev distance from the middle, plus the damage, all on the del tick (kill+9).

**Boss health bar** (normal world: 243/930008 and 231/911282; Leagues VI and Grid Master corroboration: [RSProx 237/1150](https://rsprox.net/download/1150), ticks 14765–15008, [237/1156](https://rsprox.net/download/1156) and [234/3285](https://rsprox.net/download/3285)):
- Two ticks after Sol lands, interface 303 shows his NPC ID (12821) and 1,500 HP in boss mode. It uses colours 25600, 576 and 800 and open script 2376 (R1150 ticks 14765–14767).
- The bar tracks his HP, including successive HP changes on the same tick, and reaches zero immediately on defeat. The recordings show zero HP on the tick of the retail kill-count message in 20 of 27 kills, and one tick earlier in seven.
- From the open until the killing hit, the colours and open script 2376 are sent again on every fight tick, often twice. The only ticks without them are refresh (2887) ticks: 409 of 434 fight ticks in the normal-world recording 243/930008 (ticks 4924–5357) and 410 of 427 in 231/911282 (ticks 10961–11387). Most refresh ticks send nothing else (25 of 28 and 17 of 28).
- Each phase change refreshes the bar with script 2887. In both normal-world kills HP reaches zero on the killing hit and the kill-count message comes one tick later. The refresh runs from the message tick (+0) through +8, nine sends (243/930008: zero HP at tick 5357, refresh 5358–5366; 231/911282: zero HP at 11387, refresh 11388–11396). The usual +1 to +8 pattern comes from the Leagues and Grid Master kills only. In 25 of 27 kills, the bar fades at +13 (script 2889) and clears at +17, including the children of its container (script 2249; 243/930008 ticks 5371 and 5375).
- Every recorded way out of the arena hides the bar's hp and empties its container (2249) on the exit tick, whether or not a bar is showing: two deaths on the teleport tick (231/911282 ticks 3791 and 7285) and a leave on the confirm tick, the teleport tick and two ticks later (243/930008 ticks 5403, 5405 and 5407).

### Movement and swings

Replayed against the captures: every tick of 46 Sol fights was run through the real server code (a real player, the arena's cache collision, this plugin and the combat code), Sol put on the tile he stood on
at the start of the tick and the player on the tile he ended the tick before on, and his move and swings compared with the recording's.
That is 940 live moves and 1,381 swings (1,169 attack animations and 212 phase lines); with this change every one agrees, whether his swings are forced to the recorded ticks or timed by the engine (only each swing's kind taken from the recording).

The fights come from three kinds of world, and only the first is a normal one:

- **Normal world, revision 243: 243/930008**, the first live run (1 fight; 9 of its moves and 67 of its swings).
- **Grid Master world, revision 234: [234/3285](https://rsprox.net/download/3285)** (1 fight).
- **Leagues VI, revisions 237 and 238** (44 fights in 15 captures): 237/1150, 1156, 1195, 1196, 1197, 4119 and 238/1229, 1239, 1247, 4132, 4134, 4135, 4140, 4141, 4143.

A recording from another mode ranks below the Wiki, so each row says what the normal-world fight shows, and says "Leagues VI / Grid Master only" where it shows nothing. The normal-world fight on its own agrees on 9 of 9 moves and 67 of 67 swings. A second normal-world fight, 231/911282, is cited elsewhere on this page; it is not one of the 46.

| Rule | Evidence | Where |
| --- | --- | --- |
| **He runs**: a move is two tiles when two or more steps are needed to stand beside the player, one when a single step is. A walk-out from under the player is always one step. | 940 of 940 moves (the player's tile read a tick stale). Two runs, [237/1150](https://rsprox.net/download/1150) t14776 (1823,3108) -> (1823,3106), t14788 (1823,3106) -> (1823,3104). Normal world: 243/930008, 9 of 9 moves; two runs, t5172 (1823,3106) -> (1825,3105) and t5283 (1823,3103) -> (1821,3103), and the walk-out at t5173 one step. | `RUN_STEPS` |
| **A Spear holds him 6 ticks, a Shield 4** (the plugin held both 4). | After a Shield he moves from the 4th tick on 172 of the 173 ticks the chase would have moved him; after a Spear 0 of 535 at the 4th and 5th and 213 of 245 at the 6th. 237/1150 t14777 Spear: next move t14788, t14784 Shield: the same tick. Normal world (the Wiki says 4 ticks for any AOE): 243/930008 has no move earlier than +6 after any of its 30 Spears or +4 after any of its 23 Shields, and moves at exactly +6 (t4940 -> t4946, t5179 -> t5185, t5277 -> t5283, t5319 -> t5325) and +4 (t5174 -> t5178, t5220 -> t5224). | `AOE.frozen` |
| **Landing**: the first swing is at +5 even with the player already beside him, the first step at +6 (the freeze 7, not 6). | First swing at +5 in 38 of 46 fights, the other 8 waited for the player; first step at +6 in 6 of 6 that stepped before a late first swing. 237/1150 landing t14765, first Spear t14770. Normal world: the first swing at +5, 243/930008 landing t4922, first Spear t4927; its first step came at +24, so the +6 step is Leagues VI / Grid Master only (the Wiki is silent). | `FIRST_ATTACK_TICKS`, `LANDING_FREEZE` |
| **He swings from under the player and from a corner**, on the tick the attack is due, without a step; between swings he steps off like any NPC. | 65 of 1,169 swings with the player under him (55 Spears and Shields, 6 grapples, 4 triples) and 31 off a corner (27, 2, 2). 237/1150 t14784 (Shield from under), t14897 and t14903 (Spear off a corner); [237/1196](https://rsprox.net/download/1196) t2029 (Shield off a corner). The engine asked an open edge, so it had stepped him off or in first. Normal world: three swings from under him with no step, 243/930008 t5174 (Shield), t5179 and t5225 (Spears); none from a corner, which is Leagues VI / Grid Master only (the Wiki is silent). | `canAttackInPlace` |
| **A phase change comes due whatever the distance.** | 15 of 212 phase lines were said with the player two or three tiles off, where none of his swings was. 237/1150 t14844 (Phase 2, player 2 off). Leagues VI / Grid Master only: all 6 phase lines of 243/930008 were said with the player beside him (the Wiki is silent). | `canAttackInPlace` |
| **He arrives on one tick and swings on a later one.** | Only 5 of 1,169 swings share a tick with a step of his; the chase's step-and-swing would have made 30. 237/1150 t30145 (triple, step) and t30146 (the swing). Normal world: 0 of the 62 swings in 243/930008 share a tick with a step of his. | `canAttackAfterStepping` |
| **The exception is the triple**: from under the player or off a corner he steps off or in and swings on the same tick. A Spear, Shield or grapple from there never moves (90 of 90). | Those 5 swings are all triples: 3 of the 4 triples swung from under the player and both of the 2 off a corner moved. [237/1196](https://rsprox.net/download/1196) t2359, [237/1197](https://rsprox.net/download/1197) t7941, [238/1239](https://rsprox.net/download/1239) t7718 (from under), [238/4140](https://rsprox.net/download/4140) t1043 and [238/4141](https://rsprox.net/download/4141) t2489 (off a corner). Leagues VI / Grid Master only: the 6 triples of 243/930008 all stood beside a face (the Wiki is silent). | `canMoveWhileAttackingInPlace` |
| **A special resets the Spear / Shield alternation.** | With the reset the variant a Spear or Shield draws is the recorded one on 639 of 639 Spears and 394 of 394 Shields; without it 552 and 371. Normal world: 243/930008 30 of 30 Spears and 23 of 23 Shields with the reset; 26 and 23 without. | `fight.last` in `attack()` |
| **Spear and Shield shapes** (above). | The smoke live draws at the landing tick (3 ticks after the swing) is the same tile set as the plugin's on 639 of 641 Spears (545 with the player beside a face: 543; off a corner 65: 65; under him 31: 31) and 394 of 394 Shields. The 2 Spears that differ are [237/1197](https://rsprox.net/download/1197) t8209 and [238/4132](https://rsprox.net/download/4132) t1022 (44 tiles, player beside a face). Normal world (the Wiki says 4x1 lines and a 15x15 Shield): 243/930008 matches the smoke on 30 of 30 Spears (all with the player beside a face, the eight-tile lines) and 23 of 23 Shields (reach 10, the safe ring, no arena corner). The three-tile diagonal lines (the 65 corner Spears) and the 5x5 alone with the player under him (the 31 Spears) are Leagues VI / Grid Master only; the Wiki gives no diagonal or under-him shape, and its 4x1 lines are not what the normal world draws either (eight tiles). | `SolPatterns` |

What the replay did not settle (all left as they were):

- **Walk-outs.** From under the player he steps off one tile in a random direction, as every NPC does, so the replay forces the
  direction live took. Live stood still on 10 of the 113 such ticks (the player's tile inside his footprint, he free to move): one
  against a wall, and each of the other 9 follows an interaction click of the player's (an Attack on him the same tick, 4 of 5; a
  Take under him, 4 of 8). That is the Red X hold, an NPC not stepping away from a player who is attempting an interaction with
  it. The engine now has it for every NPC, Sol included (`docs/red-x.md`); the replay gives it no player clicks, so there it
  always steps.
- **The end of a fight.** The replay does not kill him or the player, so the last ticks of a fight (after the player's death taunt,
  or the two ticks before his death animation) are not counted: 4 ticks with the swings forced to the recorded ticks, 3 when the
  engine times them.
- Which of the two Spear or Shield variants the next one is, is not in a recording, so the shapes were compared as either variant; the
  alternation rule is the one under "A special resets the Spear / Shield alternation".

### Estimates

- Phase changes refresh the bar for all five ticks after the phase line. Captures sometimes skip a tick in that interval.
- TSPS sends the colours and open script once per fight tick, never twice, and skips them on every tick of its own phase refresh. The extra single refreshes live sends at other times (for example after a grapple parry, 243/930008 tick 5172) are not reproduced.
- The bar's values clear as soon as the player starts dying during the fight. No recording has a death during the Sol fight itself; the container is emptied on the exit tick by the arena-exit rule above. TSPS sends the leave's clear on the confirm and teleport ticks, not the third one.
- TSPS refreshes the bar on ticks +0 through +8 of the kill-count message, fades at +13 and clears at +17. R1156 (Leagues VI) has two longer sequences, with refresh through +10 and fade/clear at +15/+19 after tick 18567, and refresh through +9 and fade/clear at +14/+18 after tick 20183.

- TSPS keeps Minimus and the offer on a silent intermission close. Four recorded closes sent the choice warning on the close tick, then sent it again on the Start-wave reopen tick. The conditions for the close-tick warning are unknown. See [RSProx 237/1156](https://rsprox.net/download/1156), ticks 16666–16668, 17860–17862 and 18186–18188, and [234/3285](https://rsprox.net/download/3285), ticks 10559–10562.
- Kill-tick jingle 283 is omitted. It played on four of the 27 recorded kills, and its trigger is unknown ([237/1150](https://rsprox.net/download/1150), ticks 14991, 26217 and 30956, and [234/3285](https://rsprox.net/download/3285), tick 13169).

**His end:**
- He says one of his death lines and the kill is counted on that tick for his next greeting and the lobby scoreboard. The retail kill-count line is the timing reference in the recordings.
- With Volatility, Sol's gib (12832) appears at his south-west tile nine ticks after the kill and graphic 2724 appears at the centre of his footprint. The gib disappears three ticks later ([RSProx 237/1150](https://rsprox.net/download/1150), ticks 14991–15003).
- If the player dies, he says one of his lines for that.

**Not done yet:**
- The enraged crystals aiming at the player.

## Sounds

The clean capture's own sounds, by id (all sent through `Shared.sound`/`Shared.areaSound`):

| Id | Name | When |
| --- | --- | --- |
| 8348 | `varlamore_colossi_javelin_range_attack_hit_player_01` (delay 90) | an ordinary ranged javelin throw hitting the player |
| 8352 | `varlamore_colossi_javelin_range_attack_hit_floor` (area, 15 tiles) | a javelin impact, on the tile whether it catches anyone or not |
| 8356 | `varlamore_colossi_javelin_artillery_attack_falling_whoosh_01` | the artillery coming down: fire+3, no delay, with the shadow (46 of 46 casts) |
| 8339 | `varl_serpent_shaman_water_impact_01` (a plain sound, not area) | the shaman's water surge landing |
| 5774 | `toa_akka_projectle_impact_01` (a plain sound, its own delay, the flight: 108 in R1) | every Shockwave Colossus cast, 66 of 66 |
| 600 | `magmaquiris_hit` (area, 10 tiles, at its own tile) | a hit that takes health from a Manticore, 112 of 112; a zero splat or the heal splat is silent |
| 8230 | `varl_colossi_totem_beam_explosion_01` (area, 20 tiles) | a light crystal's beam |
| 8053 / 10046 | `varl_colossi_crystal_beam_yellow_circle_spawn` (delay 30) / `l5_sol_crystal_beam_yellow_top_proj_post_launch` (delay 90) | a transition beam's molten sand (13 of 13 beams) |
| 8253 / 8213 | `varl_colossi_totem_first_beam_10` (delay 75) / `varl_colossi_totem_line_fuse_hiss_explosion_07` (delay 210) | a crystal volley, three ticks before the charge, once per volley |
| 8025 | `doom_player_impact03` | each Doom stack |
| 8016 / 7974 / 7983 | the bee jar's falling (8016) and its two breaks (7974, 7983; delays 123 and 143), all area on 15 tiles from (1824, 3104) | the wave-start tick of every wave with Bees (in wave 12, three ticks after Sol lands) |
| 8010 | `varl_audio_modifier_continue_12` | confirming the intermission |
| 8014 | `varl_audio_modifier_glory_04` | leaving the arena |
| 7998 / 7971 | `varl_audio_modifier_claim_11` (delay 45) / `varl_audio_modifier_claim_chest_drop_04` (delay 10), both area on 15 tiles | the chest appearing (win or claim), not its opening |
| 8095 | `varl_colossi_back_break_02` | the cape grapple |
| 7970 / 7992 | `varl_audio_modifier_volatility_02` / `_large_02` (area, 8 tiles) | a Volatility explosion - 7970 at tier I, 7992 from tier II, whatever the enemy's size |

## Rewards and Glory

**Loot** (Wiki, "Rewards Chest (Fortis Colosseum)"):
- Each wave's loot is one roll on its table in `Loot.Colosseum.js`; wave 1 is always 80 sunfire splinters.
- The roll happens before the wave, so the intermission screen shows it (capture).
- Sunfire fanatic pieces have duplicate protection: a piece the player has had fewest of comes first, counted once the wave is cleared (attribute `colosseum:fanatic-pieces`).
- Wave 12 adds Dizana's quiver (uncharged) and rolls Smol Heredit at 1/200. The pet goes through the Pets plugin's `npc-drops:roll`, which now knows Smol Heredit (follower 12857).
- Wave 3 adds a Varlamore token for a player wearing a partyhat when its loot is rolled ([varlamore-tokens.md](varlamore-tokens.md)).
- Values are the items' GE prices (`item-prices.json`). The capture's 80 splinters at 30,560 is 382 each.

**The chest** (Wiki and RSProx):
- Forfeiting between waves brings out the Rewards Chest and Minimus together.
- **The intermission's Claim** (our claims and rsprox.net 1235, 1239 and 1245): on the confirm click's tick Minimus is replaced by the one beside the chest (1830, 3103, facing west, Leave only), the track fades to silence (fade-out speed 50) and "Search the chest nearby..." is sent; the chest follows on the next tick with its two sounds (7971 and 7998 at the chest, range 15). One of our three claims answered a tick after the click instead. Not on opening, which plays no sound.
- **Standing on the chest:** a player on one of its 3x3 tiles when it appears is on (1826, 3107) from the chest's tick, flung there by an exact move drawn from where they stood (60 client cycles, facing east, animation 1157, busy for two ticks; our claims from (1831, 3107) and (1829, 3105); a player at (1826, 3108) stayed). Two samples, both corners; the public captures have no player tiles.
- After Sol's defeat, Minimus appears at (1830, 3103) facing west with jingle 305 at +8, offering only **Leave** (capture t5366: enabled ops 0b00100; the intermission Minimus offers everything). The early-forfeit Minimus gets the same Leave-only mask - no live capture covers it, and only Leave makes sense there (sent as silence, the jingle with its 4671ms length, then silence fading out - the track is not re-sent). The Rewards Chest (50741, shape 10, rotation 1, appear animation 10825) appears at (1829, 3105) at +9. With Volatility those ticks are +10 and +11. The chest announcement `<col=00ff00>Search the chest nearby to retrieve your earned rewards!</col>` goes out on the Minimus tick. Three lines go out on the kill tick itself, as the public captures have them (rsprox.net 4143 t785, 1239 t884; our own capture redacts all three): "Your Sol Heredit kill count is: <col=ff0000>N</col>.", then the wave-12 completion line with the run's **total** duration, then "Colosseum duration: <m:ss.hh>" against the player's personal best - and no completion-count line at all. Nine ticks after the chest appears, the win's loot goes through ValueWarnings as if it had just dropped: six "Valuable drop: ..." lines and "Untradeable drop: Dizana's quiver (uncharged)" (capture t5367 -> t5376). The earlier waves' loot stays quiet.
- The Wiki describes the ground hazards subsiding and the chest appearing after the kill. Solarflare was removed on the kill tick without Volatility and on the chest tick with it; with Volatility the orbs keep crawling until then (the normal-world recording 231/911282 has all four move at kill +4, +6, +8 and +10, ticks 11392-11398, and go with the chest at +11, tick 11399; ours keeps them harmless after the kill, which no recording shows either way). See [Wiki revision 15404131](https://oldschool.runescape.wiki/w/Special:PermanentLink/15404131) and [237/1150](https://rsprox.net/download/1150), ticks 25440–25449 and 14991–15003, [237/1156](https://rsprox.net/download/1156), ticks 9802–9814 and 11395–11404 (both Leagues VI), and [234/3285](https://rsprox.net/download/3285), ticks 13169–13181 (Grid Master).
- Search opens interface 864 and sends inventory 843. Its reward list is component 17, and its Discard-all, Take-all and Bank-all buttons are components 13, 14 and 15. Capture 4117 shows taking one item, entering two with Take-X, both answers to the discard confirmation, and the empty-chest message. Capture 1193 shows Take-All on one item; capture 1227 shows Bank-all clearing the 80 splinters after wave 1.
- Refusals (captures 1193 and 1194, Leagues VI worlds; no normal-world capture has them): Bank-all with no room gives one "Your bank cannot hold your items.", Take-all with no room "You don't have enough space to take anything.", a single Take with no room "You don't have enough inventory space to take any.", and Bank-all on an emptied chest "You have nothing to deposit.". The chest keeps its rewards and resends its value line. Every recorded refusal had nothing fit; when only part fits we take what fits without a line (ours).
- The chest value uses script 4929, whose current cache definition takes a long. Its init script 4923 takes the **wave number and the run's modifier mask** (capture after a win: [12, 1841]). The older interface's value text and item setup are also sent as shown in the captures. Varbit 9802 marks loot opened and clears on leaving the arena.
- Loot left in the chest is lost on leaving. Dying, teleporting or logging out loses all of it (the capture's death sent an empty preview and "Total Value: 0").
- **The collection log counts the chest when it is opened**, one tick after the interface comes up and before any item is taken: every public Colosseum capture with a new log entry has the open as the moment - [237/1150](https://rsprox.net/download/1150) opens on t15012 and logs Dizana's quiver and Echo crystal on t15013 (the player takes them on t15014-15), opens on t24640 and logs the fanatic helm and cuirass on t24641, opens on t25457 and logs the chausses on t25458; [237/1156](https://rsprox.net/download/1156) opens on t10632 and logs Uncut onyx on t10633, and opens on t11408 and logs Tonalztics of Ralos on t11409. It is never at Sol's death (4 to 21 ticks earlier in those fights), never at a wave's completion, and never on a take. Reopening a chest counts nothing; a chest the player never opens counts nothing at all (the loot is lost with it).

**Glory** per cleared wave (Wiki, "Glory", checked against **482 wave completions in the twelve public captures**):

| Part | Points |
| --- | --- |
| Completion | 100 x wave, and **1,000 more on wave 12** |
| No damage | 100 x wave, while `colosseum_wave_damage_taken` (4134) is still 0 (an enemy's damage sets it; the Arena's own - Solarflare, sand, the sky javelin, explosions, swarms - does not) |
| Modifiers | Every active modifier's Glory (param 1903) x its tier |
| Time | wave x (500 - the wave's ticks), never below 0, **not rounded**. The Wiki says "it is impossible to receive an odd-numbered time bonus ... rounded down to the next even number", but the recordings keep the odd figure: four normal-world rev 243 completions (wave 1 in 63 ticks twice, 837 and 737 Glory; wave 1 in 109 ticks, 791; wave 3 in 253 ticks, 1941 with a 741 bonus) and 125 of the twelve Leagues VI captures' 482 completions (rsprox.net 1150, 1156 and 1239, revisions 237-238). A normal-world recording outranks the Wiki |

- The run's total is in varp 4132, the wave's own duration in **4136** and the run's in **4137**; both are set on the completion tick, before the Glory, and zeroed when the run ends (rsprox.net 1239 t93 and t189).
- The intermission screen's **Summary** tab is the client's own arithmetic (cache script 4943): "Wave complete" reads 100 x wave (+1,000 at 12), "Speed bonus" (500 - 4136) x wave, "Modifier choice" the modifiers from the mask the init script (4931) was given and their tier varbits, "Damage taken" 100 x wave while 4134 is 0, "Total Glory" 4132 and "Total time" 4137. Nothing else has to be sent for it: without 4136 and 4137 every line of the tab read 0.
- The completion line is `Wave N completed! Wave duration: <m:ss.hh>` ("Wave duration", not "Duration"), in the game's red. Wave 12's line carries the run's **total**, and a second line follows it: `Colosseum duration: <m:ss.hh>. Personal best: <m:ss.hh>`, or `... (new personal best)` when the run beat the player's own best (`colosseum:best-ticks`).
- **The account's lifetime numbers** go out on the arena's own tick and are never reset with a run: `total_colosseum_waves_completed` (4131, +1 on every completion, wave 12's included - read by cache script 1797's `>= 100`), `total_sol_kills` (4187, +1 on the kill tick), varbit `colosseum_killtime_latest` (9812, the last kill's run time) and varbit `colosseum_killtime_best` (9811, only when it beats the previous one - it is `colosseum:best-ticks`). Live carries them in the login dump, so the first change of a session reads the account's running total (1150 t14991 `old=0`, 1239 t93 `old=527`); we send them at the entry instead. The kill tick's order is the durations, then 4187, 9812, 4131 and 9811, then the lines (1150 t14991), and a normal completion's is 4131, 4136, 4137, then the Glory (1239 t93).
- The best run is the player's Glory (`colosseum:glory`, which sets the title and the bank chest). It is sent when the run ends and the run's total beat it (1150 t12277, t13184, t15084 - never on a completion tick), which is what `keepGlory` does.
- A run counts when the player leaves through Minimus or dies; a teleport or logout doesn't.
- Not settled by the captures: whether environmental damage also moves varp 4134 in live. Here it does not, because live's own summary (4943) pays the no-damage part on `4134 == 0` and the Wiki says environmental damage does not cost it; a recording of a wave with only Solarflare or sand damage and no enemy hits would settle it.

## Modifier effects

The Wiki's modifier table gives the effects. RuneLite's gameval tables name the NPCs, animations and graphics. The Wiki gives no damage figures for the Volatility explosions, the Solarflare or the bees; those are measured from the recordings (table below).

| Modifier | What it does here |
| --- | --- |
| Blasphemy | Prayer drained by 20/40/60% of each hit taken. |
| Doom | A stack per hit taken, shown in the Doom hitsplat (type 73, RuneLite) with the count, plus the capture's line "You now have N/limit points of doom!" (the tier's killing count: 5/5 in the Doom III capture, 1/15 under Doom I) and its sound (`doom_player_impact03`, 8025). At the limit the threshold is a death scene, not a hit, one tick after the killing stack's own line (capture t1024-t1034): "You have been doomed!" in red, busy (12393), the player's anim 10873 and spotanim 2711 in slot 1, **no hitsplat**, and the death goes out four ticks after the scene, which the death task spends five ticks landing - nine after the scene, as on live - the counter stops at the limit and no line comes after "doomed". A developer taking no damage (`::mortal` off) is never killed: the stacks and their lines keep accruing past the limit, so Doom stays testable. The stacks clear when a wave is completed, and "Your Doom points have reset to 0." lands on the **next wave's start tick** (capture), before that tick's "Wave: N" line, not on the completion tick. |
| Frailty | Hitpoints level lowered by 10/20/40% for the run, and healing above it is lost. The level comes back when the run ends (it is never saved). |
| Myopia | Attack range 2/4/6 tiles shorter, never below 1. Manual casts are unaffected. A halberd lowered to 1 tile keeps its diagonal reach: it still strikes a large enemy from a tile that only touches its corner, where a one-tile weapon cannot. |
| Relentless | Max hits +1/+3/+6. Accuracy is rolled as if 33/66% of the Defence level were gone; at III every blow hits. |
| Mantimayhem | I: two of each orb, each its own projectile (the twin five cycles in - captured under tier III) and its own damage roll. II: an orb not prayed against envenoms - decided as the hit lands, not as it is thrown - and the venom is cured when a wave ends; without tier II the Manticore never venoms (the 7 rsprox.net captures with tier II or III all show the venom message, the 5 without it none; no venom tick of ours was captured). III: the orbs come in any order. The venom damage tick draws the dark green **venom** hitsplat (RuneLite `HitsplatID.VENOM` = 5), not the green mask's poison splat (65) - engine-wide, every venom source. |
| Bees! | The jar is thrown at the wave-start tick (in wave 12, three ticks after Sol lands): area sounds 8016 (falling) at delay 0 and 7974/7983 (the two breaks) at delays 123/143, all from (1824,3104) at radius 15, and one jar per swarm - map projectile 2708 launched **five tiles north of the tile it breaks on** and flying 120 cycles (four ticks) to it, heights 400 -> 0, angle 20, progress 1, with the break graphic 2707 there at delay 120. The jar lands on a **free tile** of the arena's middle block (x 1818-1832, y 3100-3114; 20 targets over two captures, and 110 swarms in the rsprox.net Leagues VI recordings, each added five ticks after its jar), at least **five tiles** from the player's start-of-tick tile and never at the enemy spawn points. The block's nine pillar tiles are never used, but the anchor tile alone is checked: a swarm's 2x2 body may hang over a pillar (three league anchors did), and two jars of one wave may land on the same tile (one league wave did). A swarm's own tile is drawn independently of the others - there is no taken list. 1-3 swarms (NPC 12823, 2x2, 1 HP) appear five ticks into the wave with their spawn animation (10821) and crawl one tile every **2** ticks (the capture's `crawl` moves, not the Wiki's 12-tick walk; the rsprox.net Leagues VI recordings agree, 241 of 270 gaps). They neither drift nor walk a path to you: the gap decides each crawl (3,007 crawls over 130 swarms) - closer/level/farther is 25/44/31 at one tile, 39/45/16 at two, 54/42/2 at three to four, 76/22/2 at five, 89/11/0 at seven, 99/1/0 at eight and 100/0/0 from eleven, where a uniform step would close 32% - so a swarm beelines in from range and **mills** round a player it is on top of. One tile per crawl in one of the **eight** compass directions, keeping its heading 74% of the time (chance 12.5%), a change being one 45 degree notch in 81% of cases and turning toward the player in 75%. It **skips** due crawls too (16% of them at one tile, a third at three to four, almost none past nine), so it moves in bursts of about seven crawls with pauses of one to five, and a pause forgets the heading. A swarm is **not** leashed to its spawn tile: it roams the whole arena (the two normal-world captures have it 13 to 20 tiles from its jar tile, 12 of 20 swarms over 13) and not one of the 130 recorded swarms ever teleports while it is up - every teleport follows a despawn animation, which is the death-and-respawn cycle above. The captures also hold 17 longer pauses between bursts (14 to 120 ticks) that this model does not reproduce; they are open (nothing ties them to the distance from home). Under one (its 2x2 covering the player's tile after his move for that tick: 203 of 203 stings): **5-10** damage a tick under Bees! I and II, doubled to 10-20 (even: 10, 12, 14, 16, 18, 20) under Bees! III, halved by antipoison, with the attack animation 10823 every stinging tick and poison starting at severity 10 (capture: varp 102 decays 10, 9, 8...; the Wiki's "starting at 1" loses to the recording). A killed swarm does not vanish: it plays its despawn animation (10824) on the death animation's own tick - the later of the tick after the killing hit and three ticks after its last step - teleports back to its **home** tile three ticks later with its sequence reset, and is up again there 50 ticks after that, its first crawl 55 after, with no new spawn animation and no new tile (41 deaths in one capture). At the teleport the same update takes every option off it (enabled_ops 0b00000, so it cannot be attacked while down), swaps its model for 32709 (it is **invisible** at home, though a right-click on the tile still offers "Examine Bee swarm" - examine is the client's own entry) and removes its health bar; at the come-back the Attack option (0b00010, the type's own mask) and its model return. In wave 12 the jar lands inside the barricaded square's interior (x 1818-1831, y 3100-3113) only - a jar thrown outside the barricades would threaten no one. |
| Solarflare | **Four** orbs (NPC 12826), one per pillar, each patrolling the 5x5 ring around its own pillar (the pillar's 3x3 fills the ring's middle). All four appear on the wave's first tick (in wave 12, three ticks after Sol lands), on the ring corner nearest the arena's middle, and go clockwise: a tile every 2 ticks with 7 held on each corner (I), every 2 ticks without stopping (II), or every tick with 2 on each corner (III). Wave 12's four rings are the same size, anchored on the barricaded square's four inner corners. An orb hurts the player **every tick it rests on their tile** (hitsplat two ticks later) and **when it steps off** a tile they stood on at the start of the tick (hitsplat one tick later) - the tick it steps *onto* them does nothing, and the two coincide when it passes over a standing player, so a pass is one hit while a 7-tick corner rest under them is six (capture: 11, 20, 14, 13, 19 then the step-off's 9 - the death). Stepping away before the orb's move dodges the step-off; leaving during the same tick does not. A tile swap does nothing (16 clean crossings). The damage is the same 10-20 at every tier (29 live landings; I 11-20, II 10-19, III 12-20 - the Wiki's "more damage" is not visible), so a Solarflare I is no less dangerous than a III. At III the step-off also turns the active protection prayer (melee/missiles/magic) off, silently, with its own line "@mes_hl_red@The Solar Flare disables your protection prayer!</col>", on the step-off tick itself - one tick before the hit - and only when one was on (all four line samples; the other eight tier III step-offs had none). After Sol's kill with Volatility the orbs crawl on, harmlessly in ours, until the chest: 231/911282 (normal world) moves all four at kill +4, +6, +8 and +10 and removes them with the chest at +11. |
| Totemic | An enemy at half health or below gets a healing totem (NPC 12825) to its south-west, which turns to face its enemy every tick. The first heal comes 7 ticks after the totem appears, then every 6; the projectile (2687) flies cycles 90 to 180 at angle 0 from progress 0 (heights 220/138) and the heal lands 6 ticks after the throw, with a heal splat and impact 2688 on the healed enemy. A heal whose totem dies before it lands is lost (capture, 12 of 12). A destroyed totem returns 200 ticks later, and a totem goes with its enemy. |
| Volatility | The explosion is on the tick the enemy's body leaves the world (the del tick), not the kill: the gib NPC for its kind (human 12828, anim 10834; Manticore 12829/10835; colossi 12831/10836; Minotaur 12830/10837 - the Minotaur's ids inferred), removed 3 ticks later; the explosion graphic at the **middle** of its blast rectangle (2713 human, 2721 Manticore, 2722 colossi, 2723 Minotaur; Sol keeps his own 2724); a fireblast-impact wave (131) covering exactly the blast/damage area - the rectangle from the south-west anchor, reach (one at I, two at II/III) tiles out on every side: `anchor + [-reach .. size-1+reach]` squared, so a 1x1 at I is 3x3, a 1x1 at II or a 3x3 at I is 5x5, the size-3 Manticore at II is 7x7 and the size-2 Jaguar at I is 4x4 - each tile delayed twice its Chebyshev distance from the **middle** (`anchor + floor((size-1)/2)`, where the explosion graphic also lands), the tiles the pillars take skipped; the floor sound `varl_audio_modifier_volatility_02` (7970) at tier I, `_large_02` (7992) from tier II - the tier picks the sound, not the enemy's size (the size-3 colossi get 7970 at I, 1x1 humans get 7992 from II), area radius 8; and the damage, all on that tick. The del tick arrives through the area's `postLeave`, the same hook the wave completion uses - an unregistered-NPC fallback in the run's tick never sees it. III leaves molten sand on the centre tile. Live manticores die with the normal death anim 10866 even under Volatility - 10867 is only a wave-start preload. |
| Reentry | Where a sky javelin lands: molten sand for the wave (I); from II the sand is permanent and the tile south-west is added, and III adds the tile west of the **targeted** tile (not west of the south-west one). The targeted pool appears on the impact tick (loc `molten_pool_1`, 50743, shape 10, sound 7973 at I and 7991 from II); each side tile one tick later (`molten_pool_2/3`, 50744/50745, shape 22), the sand flying to it from the targeted tile as map projectile 2709 (30 cycles, angle 20, progress 10, flat). A side tile that is sand already (or blocked) goes to a random free tile beside the **target** (capture: its two taken tiles sent the pools to the north-west/north, and to the south-east). |
| Quartet | A random warbander joins the trio, taking the formation's own (south) tile (Wiki). In wave 12 there is no trio, but it still joins: one warbander three ticks after Sol lands, on that same south tile inside the trio's zone (rsprox.net 1239 in three runs and 1247 in one, 4 of 4). |
| Dynamic Duo, Red Flag | Wave composition (see above). |

**Molten sand**: Reentry's and Volatility's pools are locs 50743-50745 and Sol's is 50746 (`colosseum_holy_fire`); none of them blocks. A player who was standing on one as the tick began is hurt **every tick**, 5-14 (36 of 36 ticks in one capture, mean 9.5 - uniform over 5-14 fits, chi-squared p about 0.2; none on the tick a pool appears, one on the tick the player leaves it), and not between waves. Sol's own sand is 6-8 a tick. Under Reentry II the whole of a single artillery strike's sand survives into the next wave: one capture's wave 5 keeps all six tiles of its three strikes through wave 6 (3 of 3), so the south-west tile is as permanent as the targeted one. A *temporary* pool's tile is put back at the wave's end by a plain loc change to `invisible_type8_nonblocking` (29733, with the pool's own shape and rotation), on the wave-completion tick three ticks before the intermission screen opens - no despawn animation and no removal packet.

All the damage above goes through the run, so it adds to the wave's damage taken (varp 4134), Blasphemy and Doom. Swarms, the orbs and totems never count towards clearing a wave, and they go when it ends.

**Measured values** (the Wiki gives no figure):

| What | Value here |
| --- | --- |
| Solarflare damage | 10-20 per hit, at every tier (29 live landings, none above 20). The one sample reading 9 is the killing blow with 9 hitpoints left, so it is a roll of 9 or a splat capped at the remaining hitpoints; uniform over 10-20 fits the rest. |
| Volatility explosion damage | Uniform 15-25, one roll per explosion that covers the player's start-of-tick tile, whatever the tier, the enemy's size or the distance (141 live rolls, none outside the range, mean 20.3). |
| Which pillar the orb circles | All four, one ring each (captured); wave 12 patrols four rings at the barricade's inner corners (captured). |
| Bees! damage per tier | 5-10 under I and II (10 live stings, none below 6); 10-20, even, under III (12 live stings). |

The Wiki's two pages disagree with the recordings on the bees, in both directions: the Modifiers page says "up to 10" a tick (right for I and II, wrong for III) and the Bee Swarm page says 15-20 (wrong for every tier: III starts at 10 and III is the hardest). The recordings win. The 12-tick movement on the Wiki is the swarm's re-path (both captures show a `crawl` step every 2 ticks).

**Core additions** (generic, used by these modifiers):
- `api.onCombatAttackDistance`: plugins can adjust an attacker's reach (Myopia). The reach check reads the range before this hook as well, so a weapon that reaches 2 tiles keeps the extended (line-of-sight) melee check when a modifier lowers it to 1 (`CombatRange.reaches`).
- `SkillManager.setMaxLevelCap`: a temporary, unsaved cap on a base level (Frailty).
- `api.core.AccuracyFormulasDpsCalc` (Relentless).
- `Mobile.showHitsplat` and per-hit splat types (the Doom hitsplat). These are the same change as the Wintertodt branch's.
- `forceMaxHit` on the hit-roll event (the warband's weakness, Sol's perfect parry).
- `NPC.WALK_THROUGH_ENTITIES_FLAG` (the warband, the orbs, swarms).
- `Mobile.performGraphicInSlot(slot, graphic)`: several spotanims on one actor at once, each in its own slot (the Manticore's orbs). The update block already carried a slot list; the server now sends every slot. The client already decoded and drew them.
- Per-NPC **enabled ops**: `NPC.setEnabledOps(mask)` and an `enabledOps` field on the NPC update view (an update-mask block of the server's own, 0x2, one byte after the mask). The gateway re-encodes it into the real 242 protocol's OPS block (mask 0x8000, one `g1Alt1` byte = raw-128), which RuneLite's menu honours (the post-win Minimus's Leave-only menu, a downed bee swarm's missing Attack), as the web client's does.

## Combat Achievements

The tasks with a rule of their own (`CombatAchievements.Colosseum.js`); none of them in an Echo run:

- **Furball:** wave 4 cleared with no damage from the Manticore. A prayed orb does none, so any damage is
  avoidable. It finishes just before the wave's line (1150 t12656, 3285 t10891). No recording has it fail.
- **Denied:** wave 7 cleared without a heal from the Minotaur. The first heal sends "You have failed Denied: An enemy was
  healed by the Minotaur." (1150 t13045, t13864, t22831, t23987). That a wave cleared before he comes counts is ours.
- **I was here first!:** a claw's special attack takes a Jaguar Warrior's last hitpoints.
- **Showboating:** a Fortis Salute facing north, east, south and west while Sol is below 10%, then his defeat. Each
  one that counts says "The crowd to the north goes wild." in green, a diagonal nothing (Wiki, Showboating,
  revision 14874258). The salute is allowed in combat then; other emotes stay refused. No recording has
  one, so two things are ours: the player faces the nearest of the eight compass points, and a salute
  above 10% is refused in combat like any emote.

## Developer commands

| Command | What it does |
| --- | --- |
| `::colosseum` | To the lobby. |
| `::colokill` | Kills the wave under way. |
| `::cologlory <glory>` | Sets your best Glory (title, bank chest). |
| `::colowave <1-12>` | Between waves: makes the next wave the given one (12 is Sol Heredit), with its loot rolled. |
| `::colomod <modifier> <0-3>` | Between waves: sets a modifier's tier (`blasphemy`, `doom`, `solarflare`, `red-flag`, ...). |

The Fortis Colosseum is also in `::teleports` under Minigames.

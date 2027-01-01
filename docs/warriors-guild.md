# Warriors' Guild

The guild in Burthorpe (`server/plugins/areas/WarriorsGuild.plugin.js`, with one file per room in `server/plugins/areas/warriors-guild/`). Behaviour is from the OSRS Wiki. The animator's summoning follows live from the normal-world black armour captures below, and the cyclops rooms' doors, ladder, varbits and token clock follow live rev 242/243 captures (below). Elsewhere, where the Wiki is silent (timings, animations, some messages), it follows Near-Reality's port, with ids checked against Void's data and this server's cache. Dialogue is the NPCs' Wiki transcripts from `npc-dialogues.json`; the plugin only answers their conditions and actions.

The plugin lives under `areas/` so that its door and ladder handlers run before `objects/Doors` and `objects/Ladders`.

## How it works

- **Entry:** Ghommal's door (24318) lets in a combined base Attack and Strength of 130, or 99 in either. Boosts don't count.
- **Tokens:** the dummy, catapult and shot put rooms write tokens into the guild ledger (`warriors-guild:tokens`). Staff pay them out through "May I claim my tokens please?" or their Claim-Tokens option: Gamfred, Ajjat, Kamfreena, Shanomi, both Refs, Lorelai, and Sloane or his stand-in Yadech Strongarm. With no room for all of them, in slots or on the stack, the ledger keeps them and the staff say so, Ajjat in his Talk-to as well. Animated armour drops its tokens on the ground instead.
  - Claimed Easy rewards double tokens and claimed Easy plus Medium rewards triple them. TSPS also requires each tier to meet its current point threshold, following its existing Combat Achievement passive policy. Room awards apply the multiplier after the existing minigame-points event; TSPS applies it to kegs when Jimmy transfers their balance to the guild ledger. Owned animated armour applies it to its token drop.
- **Animation room:** a plain full helm, platebody and platelegs of one metal on a magical animator becomes animated armour.
  - [World 513, revision 243](https://rsprox.com/recordings/e9407be0d5cf4051ac289d5030f59d70/?from=1892&to=1933) (ticks 1893-1897, 1932) and [world 440, revision 242](https://rsprox.com/recordings/6b0bfc114d304e1593fe446315500363/?from=575&to=636) (576-580, 635) show black armour. Recording 3276 is Grid Master and only supplementary. Counting from placement:
    - Tick 0: the player bends down (seq 827) and the set goes. A message box reads "You place your armour on the platform where it disappears..." over an empty second line, with no "Click here to continue". Sound 2234 plays 10 cycles in. Busy (12393) turns on here after a walk to the animator, but on tick 1 when the click is answered at once (placed the same tick or the next): 445 and 194 of the 639 summons read in the review of RSPSApp/tsps#11965, for example 6b0bfc11 t576 and t659-660.
    - Tick 1: the box adds "The animator hums; something appears to be working..." and sound 1909 plays. The player moves 1, 2 or 3 tiles back (north) at random, drawn as a 60-cycle backwards walk (seq 820) to the landing tile, still facing the animator.
    - Tick 2: sound 1904, and the animator itself animates (seq 4161), seen by everyone nearby.
    - Tick 3: the armour rises on the animator (seq 4166), with a hint arrow on it. Varbit 2251 holds the metal until the drop (black = 4 in both captures, other values inferred from the bronze-to-rune order).
    - Tick 4: it steps one tile off the animator saying "I'm ALIVE!", the box closes and busy clears.
    - Tick 5: it attacks.
    - The player is held until tick 5: in the fourth summon, food clicked from tick 2 was eaten on tick 5. Here that is a full animation stall (`Combat.setAnimationStall`), which holds clicks for its end.
    - The step back's distance and the animator's animation were checked in the review of RSPSApp/tsps#8120 against 247 summons in rev 242/243 recordings: they landed 1, 2 and 3 tiles back 82, 84 and 81 times, and the animator animated in all of them. Recording 3276's four landed 2, 2, 1 and 1 tiles back.
  - Local interruption rule: during the five-tick summon, dying, teleporting, being moved by something else or leaving returns the set to Shanomi. A window, prompt, spell, level-up or lost connection does not end it. Only the summon's own slide, box, busy write and arrow are released. A newer action keeps its own state.
  - The armour fights to the end and never retreats. Live stopped it retreating on 24 August 2017: "Animated suits of armour within the Warriors' Guild will no longer retreat" (Update:Remember username, tooltips, and Wilderness Wars!, Wiki rev 11842814; the Animated … Armour pages list the change, e.g. Animated Bronze Armour rev 15421124). In each of the recording's four fights the armour never moved away, and fought on until it died, its health bar down to 4 of 30 or below at the end.
  - It drops tokens and the armour from `npc-drops.json`. Bronze pieces each come back 9 times in 10 (a correction in `NpcDrops`), iron loses its legs 1 time in 10, and steel its helm 1 time in 10.
  - Armour left alive for five minutes, or whose owner dies or logs out, goes to Shanomi. Her "armour disappeared" transcript gives it back.
- **Dummy room:** one of seven dummies is up at a time, for 4-15 ticks. The right style or attack type gives 15 Attack XP and 2 tokens. The wrong one stuns for 3 ticks.
- **Catapult room:** Gamfred hands out the defensive shield. It can only be wielded on the target (2842, 3545, 1).
  - While it's on, the equipment tab becomes the defence styles (interface 411), and the quest, prayer, magic, options, emote and music tabs are hidden.
  - The catapult fires every 8 ticks. A block gives 10 Defence XP and 1 token.
  - Stepping off the target puts the shield back in the inventory.
- **Shot put:** the heavy doors need 50 base Strength. A door stands turned open while the player goes through and shuts two ticks later (rsprox 226/1698 ticks 3660-3662). The north door gives 0-11 XP and the south door 0-1.
  - A shot's power is X = Strength + run energy + style (30/20/10) + 5 for dusted hands - weight (18 or 22).
  - It lands with probability X/250. Otherwise it fails: it "either drop[s] on their toe, taking one point of damage in the process, or hit[s] the referee outside the cage" (Warriors' Guild, Wiki rev 15435047). A Ref hit by the shot calls out overhead "Oi! Watch where you're throwing that [player name]!" (Transcript:Ref, rev 15242058). Either way the energy is spent and no XP or tokens are given (Calculator:Shot put, rev 15211456).
  - It flies 1-14 yards by the Wiki's X thresholds, gives X * 0.7 Strength XP, and costs X * 0.1 run energy.
  - Tokens are the distance + 1 (18lb) or + 3 (22lb).
  - Ashes ground with a pestle and mortar dust the hands for the next throw.
- **Kegs (Jimmy):** with the head and hands empty, up to five kegs are stacked (multilocs 15669-15673 on varbits 2252-2256, head items 8860-8864). The player stands and walks with animations 4179 and 4178 while balancing.
  - The stack falls more often at low run energy and hurts for 2-4.
  - Leaving the room drops the kegs with no reward.
  - Jimmy writes the keg tokens into the ledger.
- **Cyclopes:** Kamfreena's room (top floor) and Lorelai's (basement, down the ladder behind the guild) need 100 tokens. They take 10 on entry and 10 every 100 ticks thereafter (`ChatType.SPAM`: `"10 of your tokens crumble away."`). On the next 100-tick boundary when fewer than 10 tokens remain, live sends both a `gamemessage` and the host's dialogue (`"Your time is up, please make your way to the exit."`) and allows one minute's grace before moving the player out. An Attack or max cape gets in free, and must stay on.
  - Checked against live rev 242/243 normal-world `rsprox.com` captures (`6b0bfc11` rev 242 world 440, `23aa1883` rev 242 world 602, `d2db050d` rev 242 world 442, `4bdb1923` rev 242 world 516, `fe1eb0e6` rev 243 world 509, `6f2d0236` rev 243 world 489):
    - **Kamfreena's double door (`24306`/`24309` at `2847, 3540..3541, 2`):** the first click from the lobby keeps the player outside while Kamfreena releases the next defender tier and sets varbit `2248` (`varp 788` bits 3..6: `1` = bronze .. `7` = rune; `6b0bfc11` t2470, t7083; `23aa1883` t3792; `d2db050d` t12042; `6f2d0236` t798). The second click (or showing her a defender first, then clicking) takes 10 tokens with the spam line and steps 1 tile through as a pass-through gate (`Doors.plugin.js`: `38848` inviswalls on `2847, 3540..3541, 2`, open leaves `24308` rot 3 and `24311` rot 1 on `2846`, private synth `44`, closing 2 ticks later; both entering and leaving, `6b0bfc11` t2483-2485, t5796-5798, t7078-7080, t7098-7100; `6f2d0236` t814-816, t5041-5043).
    - **Lorelai's basement (`10043` at `2911, 9968, 0`) and ladder (`10042` at `2833, 3542, 0`):** climbing down `10042` plays seq `828` and teleports 1 tick later (`4bdb1923` t752-753, t1964-1965). Showing Lorelai a rune defender unlocks the door (`warriors-guild:basement-unlocked`) and sets varbit `994` (`varp 788` bit 12; `4bdb1923` t795, `fe1eb0e6` t7591). Opening `10043` steps through as a pass-through gate (`38848` rot 2 on `2911, 9968, 0`, open leaf `10044` rot 3 on `2912, 9968, 0`, private synth `79`, closing 2 ticks later; `4bdb1923` t808-810, `fe1eb0e6` t7604-7606).
    - **Token clock:** entry crumble and minute crumbles fire every 100 ticks (`6b0bfc11` t2483->2583->2683, `4bdb1923` t807->907); `"Your time is up, please make your way to the exit."` fires 100 ticks after the final 10-token crumble (`23aa1883` t6109->6209, `d2db050d` t15655->15755, `6f2d0236` t5044->5144).
  - Top-floor cyclopes drop, at 1/50, the defender after the best one the player owned when they walked in, up to rune. Owned means carried, worn or banked.
  - Basement cyclopes drop the dragon defender at 1/100.
  - `NpcDrops` emits `npc-drops:roll`, and the plugin removes the dump's flat defender entries and adds the right one.
  - Ranged and magic do no damage to the guild's cyclopes or animated armour, and pay no damage experience (`onNpcImmune`).
- **Skillcapes:** Ajjat (Attack) and Sloane (Strength) sell their cape and hood for 99,000 coins at 99, through the Skillcapes plugin (docs/skillcapes.md). Kamfreena lets an Attack or max cape in without tokens. Remove is refused inside; whoever changes it there for a cape that isn't free is shown out once out of combat (Wiki, Attack cape).
- **Overheads:** Shanomi speaks in order every 15 ticks, Kamfreena at random every 50, and Jimmy while kegs are balanced.

## Data fixes

- Ghommal, Harrallak and Sloane spawned as their While Guthix Sleeps multi-NPCs (2457, 2458, 2473), which are invisible at varbit 0. They now spawn as 13613, 13615 and 13616, at the Wiki's tiles.

## Not from the Wiki

These need checking against live OSRS:

- **Keg balancing rewards.** The Wiki has no numbers, so these are Near-Reality's: Strength XP 10 × kegs and tokens 10 × kegs + ticks / 2 when a stack of two or more falls; 9 energy every 10 ticks; and the fall chance. No rsprox recording has keg balancing: nothing on varbits 2252-2256, the keg locs 15669-15673, the head items 8860-8864, seqs 4178-4180 or Jimmy (6072). Where the Wiki's description differs, for whoever records it:
  - Strength XP and tokens come in while the kegs are balanced (Keg (Warriors' Guild), rev 15090626; Warriors' Guild, rev 15435047); here they are paid when a stack of two or more falls.
  - Picking up kegs costs run energy (Warriors' Guild); here balancing drains 9 every 10 ticks, and picking up costs nothing.
  - A fall deals "up to 4" damage (both pages); here 2-4.
  - Here running drops the stack; neither page says so.
- **The shot put's fumbles:** neither Wiki page says how often a failed throw hits the Ref rather than the toe, so it is even here. The shot's flight to the Ref, timed as a throw's, has no source.
- **Messages with no Wiki source:**
  - Ghommal's refusal at the door, and Lorelai's at her locked door (Near-Reality's lines).
  - The heavy door's Strength message.
  - Shot put at under 5% run energy.
  - Dusting hands.
  - Wielding the defensive shield off the target, or with a weapon.
  - "You've already summoned an animated armour."
  - "You can only use melee weapons in this minigame."
- **Damage when a catapult block fails:** 1-5.

## Not done

- Keg balancing against live: its rewards, energy and fall chance wait for a recording (above). The fall is rolled every tick from the first keg, about 7.5% a tick at full energy and 11% at 70%. In an agent check on 2026-12-16, a player walking between the kegs at full energy dropped the stack five times in about 70 ticks and never held more than two.

## The bot

The `warriors_guild` script (plan `warriors_guild_solo`) brings its rune set to life for tokens, goes in to the cyclopes with 200 of them, puts each new defender on and goes for the next, then shows Lorelai the rune defender and hunts the dragon defender in the basement (`until` stops it at either). It eats from the guild's bank and leaves outgrown defenders there. The rooms, doors and prices are `sdk.data.server.bossFight("Warriors' Guild")` (`Facts.WarriorsGuild.js`), exported from the content. The dummies, catapult, shot put and kegs are not played.

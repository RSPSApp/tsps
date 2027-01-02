# Wintertodt

The Wintertodt, built from the OSRS Wiki (the October 2024 rework, with its warmth meter and reward cart), live rsprox captures, and the cache. Near-Reality's port served as a reference for structure and for details nothing else records; those are marked below. It is one plugin, `server/plugins/minigames/Wintertodt.plugin.js`, which delegates to one unit per area in `server/plugins/minigames/wintertodt/`.

Status:
- **Done:**
  - the Doors of Dinh, the round controller, points and the HUD;
  - roots, kindling, braziers, pyromancers, herbs, potions and the crates;
  - warmth and the Wintertodt's five attacks;
  - the reward cart and its loot;
  - Ignisia's exchange: uniques for burnt pages or an extra supply crate;
  - the `::teleports` entry and developer commands.
- **Not done:**
  - the discontinued supply crate item;
  - the tome of fire's pages;
  - combat achievements and the diary;
  - the fletching knife's faster kindling.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Wintertodt.js` | Ids, varbits, tiles, zones, the safe area, and helpers such as the fade and the one-per-player skilling action. |
| `Round.Wintertodt.js` | The world's one round: energy, the break, points, the HUD, the end of a round. |
| `Corners.Wintertodt.js` | Each corner's brazier state and pyromancer health, chatter and green bolts. |
| `Warmth.Wintertodt.js` | The warmth meter, warm clothing, damage formulas, regeneration and the cold's kill. |
| `Attacks.Wintertodt.js` | The Wintertodt's five attacks and their timing. |
| `Effects.Wintertodt.js` | Temporary locs, projectiles and graphics for everyone in the prison. |
| `Rewards.Wintertodt.js` | One search of the reward cart. |
| `Ignisia.*` | The camp's Exchange: uniques for burnt pages or an extra supply crate. |
| `Crates.*` | Opening an extra supply crate. |
| `Doors.*` | The Doors of Dinh, the HUD zones, leaving the prison, login and logout. |
| `Braziers.*` | Lighting, fixing and feeding braziers. |
| `Supplies.*` | Roots, kindling, herbs, the crates, rejuvenation potions, Brew'ma, and supplies shattering when dropped. |
| `Pyromancers.*` | Healing the pyromancers. |
| `Cart.*` | The reward cart's Search, Check and Big-search. |
| `Facts.*` | What a player knows of the fight beforehand, exported to `sdk.data.server.bossFight("Wintertodt")` for the `wintertodt` bot script. |
| `Commands.*` | Developer commands. |

**Changes outside the plugin:**
- **Core: `Mobile.showHitsplat(damage, { mine, others }, health)`.** It shows a hitsplat that changes no hitpoints, with its own cache hitsplat ids and health bar. The cold on the warmth meter uses it, as do the pyromancers' own 14 health. `HitDamage` carries the ids and `PlayerSession` writes them.
- **Core: item-on-object runs the object route hook** (`onObjectRoute`), as clicking a loc does, so a plugin's approach tile also holds when an item is used on the loc.
- **`Food.plugin.js`** emits `food:eaten` (`{ player, itemId, heal }`) for any plugin that reacts to eating.
- **`Pets.plugin.js`** lists the phoenix (item 20693, follower 7370 as in the captures).
- **`npc-spawns.json`:** the pyromancers face their braziers and stand still.

## The round

There is one Wintertodt per world, running from server start whether anyone is there or not.
- **Break:** 100 ticks between rounds, counted down on varbit 7980 (capture).
- **Start:** energy 3500 and the storm loc becomes 29308 "Howling Snow Storm" at (1627, 4004) (capture).
- **Drain:** each pyromancer whose brazier is lit drains 1% (35) every 14 ticks (Wiki). That is 2.5 a tick, or the capture's 20 every 2 ticks with all four lit.
- **Recovery:** with every brazier out, the energy recovers 1% every 35 ticks (Wiki). One lit brazier stops the recovery, even if its pyromancer is down.
- **End:** at 0 energy the round ends:
  - The storm becomes 29309 "Quiescent Snow Storm".
  - The braziers reset to unlit (29312).
  - The pyromancers say "We can rest for a time."
  - The break starts again.

The corners, in the HUD's order: south-west, north-west, north-east, south-east.

| Corner | Brazier | Pyromancer |
| --- | --- | --- |
| South-west | (1620, 3997) | (1619, 3996) |
| North-west | (1620, 4015) | (1619, 4018) |
| North-east | (1638, 4015) | (1641, 4018) |
| South-east | (1638, 3997) | (1641, 3996) |

Plugins can follow the round with the custom events `wintertodt:round-start` and `wintertodt:round-end`.

## Points and the end of a round

| Activity | Points (Wiki) |
| --- | --- |
| Lighting a brazier | 25 |
| Feeding a bruma root | 10 |
| Feeding bruma kindling | 25 |
| Repairing a brazier | 25 |
| Healing a pyromancer | 75 |

**Pyromancer outfit.** Lighting a brazier and feeding it raise the Firemaking XP by the outfit's bonus (hood 0.4%, garb 0.8%, robe 0.6%, boots 0.2%, 2.5% for the full set), asked of the Firemaking plugin through `firemaking:xp-multiplier`. The Wiki's Pyromancer outfit page lists no Wintertodt exclusion, only shade remains and Dorgesh-Kaan lamps. The reward XP at the end of a round is left unboosted: nothing fetched shows it boosted, and no capture has the outfit worn.

Reaching 500 points mid-round: "You have helped enough to earn a supply crate." The wording predates the reward cart but is still live (capture).

At the end of a round, each player inside the prison gets the following.

**Under 500 points:** "You did not earn enough points to be worthy of a gift from the citizens of Kourend this time."

**500 points or more**, in this order (capture):
1. Firemaking XP of level x 100, and "You have gained 9900 Firemaking XP."
2. "Your subdued Wintertodt count is: <col=ff0000>598</col>." Varp 1528 counts the kills.
3. The rewards owed, on varbit 11435, and "You're owed an additional 2 rewards from the reward cart. You're now owed 2 rewards."

**Rewards owed (Wiki):**
- 500 points owes two.
- Every further 500 guarantees one more.
- The points past the last 500 give that share of a chance at another. For example, 1200 points gives 3, with a 40% chance of a 4th.
- The cart holds at most 8,000.

The capture's 580 points gave 2.

The kill count and rewards owed are persisted attributes (`wintertodt:kills`, `wintertodt:rewards-owed`), sent to their varp and varbit on login. A round's points are not saved.

## The Doors of Dinh

The Doors of Dinh are loc 29322 at (1627, 3964).

**Enter:**
- Needs 50 Firemaking (Wiki).
- From the capture:
  1. The screen fades out with interface 174 on the atmosphere overlay and script 948 (50 cycles).
  2. Two ticks later you move inside and the screen fades back in; the fade closes two ticks after that (rsprox 732).
- You land within (1627-1633, 3977-3983).

**Leaving:**
- Leaving lands you within (1628-1631, 3955-3956) (capture).
- Between rounds the doors ask nothing (capture).
- Mid-round they ask "Are you sure you want to leave?" with "Leave and lose all progress." / "Stay." (captured in [rev 242 `35d05c80...@39`](https://rsprox.com/recordings/35d05c80ddba4a4f8e02cdf598c383ba/?from=37&to=44#t39)).
- Leaving or logging out loses the round's points (Wiki), and the prison's supplies vanish: bruma roots, kindling, herbs and rejuvenation potions. Any still carried at login go too.
- At the end of a round, bruma roots and kindling are taken from everyone in the prison.

**Peek:** "The Wintertodt has X% energy left. There are N players within the prison." The Wiki describes it but gives no wording, so this text is Near-Reality's.

**Under 50 Firemaking:** "You require at least 50 Firemaking to take on the Wintertodt." (captured as `if_opensub 229` mesbox in [rev 242 `1782b288...@26943`](https://rsprox.com/recordings/1782b288b9004348bfb07c657de11ee6/?from=26942&to=26945#t26943)).

Logging in inside the prison puts you outside the doors.

## The HUD

The HUD is interface 396 on the HUD overlay. It stays up inside the prison (1600-1663, 3968-4031) and in the camp south of it (1600-1663, 3904-3967).

**Scripts:**
- Script 1433 shows the points and warmth groups inside the prison.
- Script 1432 hides them in the camp.
- Script 1421 runs every other tick with ten ints:

  | Arg | What it holds |
  | --- | --- |
  | 1 | Points |
  | 2 | Energy (0-3500) |
  | 3-6 | Each corner's pyromancer: 1 healthy |
  | 7-10 | Each corner's brazier: 0 broken, 1 unlit, 2 lit |

  Between rounds it sends `0, 0, 1, 1, 1, 1, 1, 1, 1, 1`.

**Varbits:**
- Varbit 7980 counts the break down. Script 2755 times it at 30 client cycles a unit.
- Varbit 11434 is warmth, from 0 to 1000. It is full on entering.

## The braziers

The brazier locs are 29312 (unlit, Light), 29313 (broken, Fix) and 29314 (burning, Feed).

Lighting, fixing and feeding all take 3 ticks. A player who stands there starts on the click. One who walks up starts the motion the tick after the last step and is done 3 ticks after that step: [lighting, rev 243 `f74b0af3...@2384-2387`](https://rsprox.com/recordings/f74b0af3e9ff4407b88770173f076858/?from=2380&to=2390#t2384), [fixing, `e6ecb2e2...@4777-4780`](https://rsprox.com/recordings/e6ecb2e29cd54bb1942a1bde9f09edb7/?from=4774&to=4783#t4777), [feeding, `f74b0af3...@200-203`](https://rsprox.com/recordings/f74b0af3e9ff4407b88770173f076858/?from=196&to=206#t200).

**Approach:** the cache puts walls (loc 24720) on each brazier's outer sides. Yet the captures show players lighting and feeding the south-east brazier from (1638, 3996) and (1639, 3996), on the far side of those walls, so live's collision there differs. A click or item use therefore walks to the nearest open tile beside the 3x3, on any side, and acts from there.

**Light:**
- Needs a tinderbox or bruma torch, carried or worn (Wiki).
- The brazier can't be lit while its pyromancer is down: "Heal the Pyromancer before lighting the brazier." (captured in [rev 243 `f809169e...@1152`](https://rsprox.com/recordings/f809169ef2494cb1b889c5b33f3a1692/?from=1145&to=1163#t1152)).
- Anim 7174 with a bruma torch on the click (capture), 733 with a tinderbox (Near-Reality). It lights on tick 3, with the animation reset and synth 2596 (rsprox captures, recordings 3254 and 3262).
- Reward: "You light the brazier.", 25 points and 6x Firemaking level XP.
- Clicking Light again while lighting answers "You're already lighting the brazier." and changes nothing: it still lights 3 ticks after the first click ([rev 243 `f74b0af3...@878`](https://rsprox.com/recordings/f74b0af3e9ff4407b88770173f076858/?from=872&to=886#t878)).
- Everyone who starts lighting before the brazier changes gets the reward (Wiki).

**Fix:**
- Needs a hammer: "You need a hammer to fix this brazier.".
- Anim 3676 and synth 930 on the click, then 3 ticks later "You fix the brazier." and 25 points ([rev 243 `e6ecb2e2...@5041-5044`](https://rsprox.com/recordings/e6ecb2e29cd54bb1942a1bde9f09edb7/?from=5036&to=5048#t5041)).
- 4x Construction level XP only for players who own a house (Wiki), read from the house location varbit 2187.

**Feed:**
- Anim 832 and synth 2596 (delay 15) on the click; nothing burns yet (rsprox captures, recordings 3254 and 3262).
- Every 3 ticks one item burns, kindling first, with synth 2596; the animation and its delayed synth start again while fuel is left.
- A root gives 10 points and 3x Firemaking XP; kindling gives 25 points and 3.8x.
- "You have run out of bruma roots." comes on the tick the last one burns.

**Pyromancer:**
- 14 health (Wiki). She waits 2-8 ticks after her brazier is lit or she is healed before she drains again (Wiki: "roughly 1-5 seconds").
- While draining, she sends a green bolt (NPC 7373) from the brazier toward the storm every other tick.
- Damage & fall (captured in rev 241-243 normal-world recordings, e.g. [rev 243 `f809169e...@1144-1163`](https://rsprox.com/recordings/f809169ef2494cb1b889c5b33f3a1692/?from=1144&to=1163#t1145), [rev 242 `3aaf4a87...@3147-3151`](https://rsprox.com/recordings/3aaf4a8761f44e8cb1a2208f646b903c/?from=3147&to=3151#t3148), and 49/49 large brazier shatters across 45+ recordings):
  - Taking damage shows hitsplat 16/17 (clamped to remaining health) with headbar 0 and area sound 513 (`range=10`) on her tile.
  - At 0 health, 1 tick later she says `"Arg, it got me!"`, plays anim `7627`, and emits area sound 512 (`range=3`). Unless healed on tick 0 (when only the fall presentation plays, without incapacitating her or flipping the HUD), she also flips her HUD flag to `0` on tick `+1` and transforms to Incapacitated Pyromancer (`7372`) 2 ticks later (`+3` from the lethal hit), unless healed mid-fall first (as in [rev 242 `54bac834...@2731-2734`](https://rsprox.com/recordings/54bac834afa1475abfee28c77352ef62/?from=2730&to=2735#t2733)).
- Healing (captured across 10/10 heals in 7 normal-world rev 241-243 recordings, e.g. [`f809169e...@1162`](https://rsprox.com/recordings/f809169ef2494cb1b889c5b33f3a1692/?from=1158&to=1164#t1162) and [`8b9f6551...@1935`](https://rsprox.com/recordings/8b9f655157b747699f45faec5b173a2e/?from=1934&to=1938#t1935)): restores to 14 health, transforms back to `7371` with anim `-1` when down, and shows purple heal hitsplat `6` for the exact health restored plus full headbar `0` (`fill=30`).
- Lines (Wiki transcript), about every 10-14 ticks:
  - "Light this brazier!", "Fix this brazier!", or the chant "Yemalo shi cardito!" with anim 4432;
  - while she is down, one of five lines at random (e.g. `"Ugh, help me!"` in [`f809169e...@1158`](https://rsprox.com/recordings/f809169ef2494cb1b889c5b33f3a1692/?from=1155&to=1163#t1158)).

## Healing pyromancers

- "Help", or a rejuvenation potion used on her, heals her fully for one dose, taken from the potion with the fewest doses (Wiki). It earns 75 points.
- Other items: "That's no use!". At full health: the game message "You don't need to do that." and "No need! I'm fine, thanks." (capture). Between rounds: "Looks like it's quiet for now. I don't need help, but thank you." (transcript).
- Help without a potion opens Near-Reality's statement.

## Roots, kindling, herbs and the crates

**Bruma roots** (loc 29311, Chop):
- The swing and "You swing your axe at the roots." on tick 2, then "You get a bruma root." every 3 ticks from tick 3, both on the spam channel (rsprox captures, recordings 3254 and 3262), with 0.3x Woodcutting level XP.
- Better levels and axes succeed more often, reaching every try at 99 with a dragon axe.
- Uses the Woodcutting plugin's best usable axe; without one: "You do not have an axe which you have the woodcutting level to use.".
- When the inventory is full: "Your inventory is too full to hold any more roots.".
- Between rounds: "There's no use for bruma roots at this time." (capture).

**Kindling** (knife on a root):
- One every 4 ticks with anim 1248, 0.6x Fletching level XP, and "You carefully fletch the root into a bundle of kindling." on the spam channel (capture).
- Refused in the safe area: "Your hands are too cold to fletch here - move closer to the braziers.".
- Raging Echoes' Echo axe, set to fletch, makes the kindling as each root is chopped, without a knife ([leagues.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/leagues.md), Lumberjack).

**Sprouting Roots** (29315, Pick):
- A bruma herb every 3 ticks with anim 2282, synth 2581 and "You pick a bruma herb." on the spam channel (rsprox captures, recordings 3254 and 3262).
- No Farming XP since the rework (Wiki).

**Crates:**

| Option | Gives | Loc |
| --- | --- | --- |
| Take-hammer | Hammer | 29316 |
| Take-knife | Knife | 29317 |
| Take-axe | Bronze axe | 29318 |
| Take-tinderbox | Tinderbox | 29319 |
| Take-concoction / Take-5 / Take-10 | Unfinished potions | 29320 |

- The tool crates give one only while you have none (Wiki).
- "You take a knife from the crate." is captured; the other messages are Near-Reality's.

**Rejuvenation potions:**
- A herb on an unfinished potion makes a (4), with 0.1x Herblore level XP. Outside the prison: "You can only do that within the influence of the Bruma tree." (Wiki).
- The first is made on the click, the second 2 ticks later, then one every 3 ticks, each with "You combine the bruma herb into the unfinished potion." on the spam channel (capture).
- Brew'ma mixes every pair at once when you use either ingredient on them. Live then opens a two-item box ("Brew'ma quickly mixes two Rejuvenation potions."), seen once (rsprox_transcripts/233/03262.txt:35549-35569); tsps does the same, with the box and the mesbox line and no per-potion flavour lines (`Supplies.Wintertodt.js`, `brewma`).
- Drink restores 30% warmth: anim 829, synth 2401, "You drink some of your potion." and "You have 3 doses of potion left." on the spam channel (capture). The last dose says "You have finished your potion.", as other potions do; it isn't captured.

**Bruma torch:** "Swap" in the pack turns it into the off-hand torch and back, in the same slot (rsprox 233/00727 tick 4439). On a worn torch it moves the torch to the other hand (update post "Slayer Partners", 14 August 2024, and its clip "Slayer Partners (4).gif"). What that hand held goes to the first free slot of the pack, with its own equip sound (rsprox 233/03263 tick 106: a dragon axe, synth 2229). Ours, as no source shows it: a pack without room for it refuses the swap as it does an equip ("You don't have enough free inventory space to do that.", rsprox 227/00075 tick 12292), and a move into an empty hand plays no sound. Also ours: Swap does nothing at 0 Hitpoints, and a worn torch stays in its hand while a trade is open.

**Dropping:** roots, kindling, herbs and potions shatter instead of landing (Near-Reality).

## Warmth

Warmth is varbit 11434, from 0 to 1000. It is full on entering, and entering with fewer than four warm items gives "You feel the cold wind strike you as you enter; perhaps you should find some warmer clothes." (Wiki).

**Damage**, computed directly on the 0-1000 warmth scale (verified across 54/54 decoded hits in normal-world rev 241-243 captures on `rsprox.com`, e.g. [rev 241 `cbd8e505...@455,779-781`](https://rsprox.com/recordings/cbd8e50579134b01ad1314a95bbb5da9/?from=778&to=783#t779), [rev 241 `4feea069...@238-251,327`](https://rsprox.com/recordings/4feea069a84e4ae087b6185d80f4b8bc/?from=237&to=253#t239), [rev 241 `123fb873...@495-496,539`](https://rsprox.com/recordings/123fb87398a34d7c9452a111f63eda3b/?from=494&to=498#t496), [rev 243 `f809169e...@1144,1165-1166`](https://rsprox.com/recordings/f809169ef2494cb1b889c5b33f3a1692/?from=1143&to=1167#t1166)). FM is the base Firemaking level, W the warm items worn (at most 4) and B the braziers lit (at most 3):

| Attack | Warmth loss (`varbit 11434`, 0-1000) |
| --- | --- |
| Standard | `max(10, floor((16 - W - min(2B, 6)) * 1000 / FM))` |
| Brazier | `2 * max(10, floor((10 - W) * 1000 / FM))` |
| Area | `3 * max(10, floor((10 - W) * 1000 / FM))` |

The hitsplat (75 to yourself, 76 to others) displays `max(1, floor((warmthLoss + 4) / 10))` (rounding `.0-.5` down and `.6-.9` up: e.g. `75 -> 7`, `95 -> 9`, `105 -> 10`, `315 -> 31`, `206 -> 21`, `226 -> 23`, `117 -> 12`, `109 -> 11`; and `60/120/180 -> 6/12/18` at 99 Firemaking with four warm items). The health bar is 79, 30 wide.

**Warm clothing** is matched by cache name against the Wiki's list, including its (t), (r), (i) and (or) variants (plus the 18 Nov 2026 additions `Beer belly sweater` and `Jad jumper`). The Fremennik graceful outfit (all six pieces on the Wiki's list) shares the cache name "Graceful ..." with colours that are not warm, so its pieces and their worn copies (35039-35056) are matched by id.

**Restoring:**
- Food that heals 4 or more restores 35% (`+350` on `varbit 11434`, verified on cake in [rev 241 `8b9f6551...@836,2882`](https://rsprox.com/recordings/8b9f655157b747699f45faec5b173a2e/?from=833&to=838#t836)), except triangle sandwiches and wine. This uses `food:eaten`.
- A potion dose restores 30%.
- Regeneration is 8% plus 1% per warm item, every 100 ticks (Wiki: per minute; the capture's +120 came on a 100-tick beat).

**Below 10%:** a worn ring of life activates, as it does at 10% Hitpoints (Wiki,
[Wintertodt](https://oldschool.runescape.wiki/w/Wintertodt): "A ring of life will activate if warmth drops
below 10%."). `Warmth.hurt` asks the RingOfLife plugin through `ring-of-life:activate`; it teleports the wearer to
their respawn point (leaving the prison, so the round's points are lost), and as they land destroys the ring and sends
"Your ring of life saves you and is destroyed in the process." Tele Block still stops it. Exactly 10% does not
activate it, and a hit that takes warmth to 0 is the death below. The Wiki does not say whether warmth is
restored on activation; the meter resets on leaving the prison. The message and teleport are the
ring's ordinary ones, seen at the Wintertodt in rsprox.com
[3eaa47f8](https://rsprox.com/recordings/3eaa47f8a8124226a4ab7f289dc070b0/?from=976&to=982#t978) t978-981 (revision 243, a normal
world) and on a locator orb's damage (`rsprox_transcripts/224/01503.txt:11757`, a normal world). A worn Defence cape takes the
same path as in combat (Jagex, [9 October 2024](https://oldschool.runescape.wiki/w/Update:Wintertodt_Updates_%26_Varlamore_Drop_Rates)).

**At 20% or less:** a worn phoenix necklace is used up and gives warmth back, before a ring of life is asked (Wiki,
[Warmth](https://oldschool.runescape.wiki/w/Warmth): "a Phoenix Necklace will also activate at 20% or less and restore the
warmth meter"; [Phoenix necklace](https://oldschool.runescape.wiki/w/Phoenix_necklace): it activates before the ring).
Jagex's [post of 9 October 2024](https://oldschool.runescape.wiki/w/Update:Wintertodt_Updates_%26_Varlamore_Drop_Rates) has
it below 20%; we take the Wiki's limit, which is also the necklace's own for Hitpoints. `Warmth.hurt` asks the PhoenixNecklace
plugin through `phoenix-necklace:activate`. The post says it is the necklace's own effect that goes off, and neither it nor the
Wiki says how much warmth comes back, so 30% of the meter is ours: the share of Hitpoints it heals. For the same reason
the other blows of that tick are dropped (an area attack often lands with the ordinary cold), as the necklace clears the attacks
still on their way in a fight, and somebody who is dying of something else keeps it. The message is the necklace's
ordinary one. No capture of it at the Wintertodt was found on rsprox.net or rsprox.com. A hit that takes warmth to 0 is still the
death below.

**Inactivity:** an escape crystal with Auto-afk on takes the player out before a blow lands, once they have been idle for its
delay (Wiki, [Wintertodt](https://oldschool.runescape.wiki/w/Wintertodt): "The inactivity auto-tele feature of an Escape
crystal will also activate if enabled."). `Warmth.hurt` asks the EscapeCrystal plugin through `escape-crystal:struck`. As on
a hit elsewhere it doesn't answer a blow that would kill, and nothing lands when it does. Ours: it takes them to their
respawn point, as the ring does, because the page doesn't say where. In a league it takes them to where a respawn lands
(`league:respawn-tile`); the ring still asks for the point itself, so in the Demonic Pacts League, which never opens
Lumbridge, it refuses. The crystal's other uses (Teleport, acting as a ring of life) don't work at the Wintertodt, because
the page names only this one. An open window is closed, as the ring of life closes it. On the permanent Deadman world the
crystal does nothing, as everywhere there (Wiki, [Escape crystal](https://oldschool.runescape.wiki/w/Escape_crystal#Changes),
13 November 2024). A known gap bites harder here than elsewhere: the timer doesn't see the mouse or the camera, which count
as activity on live ([hardcore-worlds.md](hardcore-worlds.md)). A full pack of bruma roots takes about 47 seconds of chopping
without a click and the timer is 30 seconds unless it is set longer, so somebody who is watching can be taken out in the
middle of it, at the cost of the round's points and roots. No capture of it there was found.

**At 0:** "<col=ef1020>The cold of the Wintertodt has overcome you!" and a hit for all your hitpoints (capture). It is an ordinary, unsafe death.

## The Wintertodt's attacks

None reach the safe area by the doors. Its outline is Near-Reality's polygon.

**Rolls (Wiki):**
- Standard and area attacks go ahead when a roll up to 3500 is under the energy left, so they fade as the round goes on.
- Brazier and pyromancer attacks go ahead when the roll is over the energy left, so they grow.

**Beats (captures):** area attacks start on a 20-tick beat and the others on a 5-tick beat.

**Standard attack rate (captures):** the cold hits came 10-15 ticks apart at high energy but 25-65 apart below 60%. A linear roll would hit every 10-17 ticks down to 40%, which the captures don't show. Using the energy's share cubed as the chance on each 5-tick beat fits them far better: about every 10 ticks at full energy, 28 at 60%, 80 at 40%, and rarely below that. This matches the Wiki's "very rarely near the end".

| Attack | What happens |
| --- | --- |
| Standard | "The cold of the Wintertodt seeps into your bones." (spam) and interrupts fletching/feeding on tick 0, then deals the warmth hit and hitsplat 1 tick later (10-tick cooldown; captured across 5 normal-world rev 241-243 recordings, e.g. [`8b9f6551...@833-834`](https://rsprox.com/recordings/8b9f655157b747699f45faec5b173a2e/?from=831&to=836#t833)). Does not interrupt chopping (Wiki). |
| Small brazier | Snowfall (26690) on the brazier's centre, with bolt 501 and graphic 502. 4 ticks later the brazier goes out, with area sound 2300 (range 2) on its south-west tile, and anyone feeding it gets "The brazier has gone out.". |
| Large brazier | Snowfall on the centre and its four sides. 4 ticks later the brazier breaks, with area sound 2299 (range 2) on its south-west tile, and everyone within 2 tiles of its centre takes brazier damage: "The brazier is broken and shrapnel damages you.". 1 tick after breaking (+5), that corner's pyromancer also takes damage (49/49 shatters across 45+ rev 241-243 captures). |
| Pyromancer | Snowfall on her. 3 ticks later she takes 7-13. |
| Area | Varbit 5354 pulses for the target. Snowfall goes on their tile and the four diagonals, with bolt 501. 3 ticks later spot projectiles 1310 and graphics 1311/502 land. 3 ticks after that, icicle 29324 and snow 29325 stay 7 ticks, and anyone in the 3x3 takes area damage ("The freezing cold attack of the Wintertodt's magic hits you."), as does a pyromancer in it. The target's 3x3 must have no collision at all and not overlap another area attack (Wiki: not next to an obstacle). |

A random corner is picked for a brazier or pyromancer attack; it only lands on a lit brazier or a healthy pyromancer. Large attacks are a quarter of brazier attacks, roughly the captures' share. Bolts come from (1630, 4007).

## The reward cart

The cart is loc 55423 in the camp, a multiloc on varbit 11435:

| Rewards owed | Loc |
| --- | --- |
| 0 | 55411 |
| 1-9 | 55412 |
| 10-24 | 55413 |
| 25-49 | 55414 |
| 50-99 | 55415 |
| 100 | 55416 |

- **Search:** anim 11758, then a reward every 3 ticks until nothing is owed, each with the animation, synth 2581 and "You found some loot: 11 x Raw shark" on the spam channel (rsprox captures, recording 3264; Wiki: "1 reward for every 3 ticks").
- **Big-search:** the same, five rewards at a time (capture; Wiki: "batches of 5").
- **Nothing owed:** the message box "There are no rewards here for you. Maybe you could help subdue the Wintertodt....".
- **Full inventory:** the message box "You need at least one free inventory space to take from the reward cart.".
- **Check:** "You are owed 2 more rewards from the cart.", "You are owed one more reward from the cart." or "You aren't owed any rewards from the cart.".
- **Taking the last one:** the message box "You think you've taken as much as you're owed from the reward cart.".

**Loot (Wiki, "Reward Cart" and the Module:Wintertodt supply crate behind its calculator).** Uniques are tried in order, stopping at the first hit:

| Unique | Chance | Notes |
| --- | --- | --- |
| Phoenix | 1/5000 | Through the Pets plugin's `npc-drops:roll`. |
| Dragon axe | 1/10000 | |
| Tome of fire (empty) | 1/1000 | |
| Warm gloves | 1/150 | A magic seed once you own three. |
| Bruma torch | 1/150 | 2-3 torstol seeds once you own three: carried, worn, banked or in the POH magic wardrobe (Wiki "Bruma torch"). Off-hand torches count too (Ours: the Wiki calls it the same torch). |
| Pyromancer piece | 1/150 | The piece owned least; ties go garb, hood, robe, boots. |
| Burnt pages | 1/45 | 7-29. |

Otherwise the main table:
- 3/25 each for gems, herbs, seeds, logs, ores and fish;
- 5/25 for 2000-4999 coins;
- 1/25 each for 3-5 saltpetre and 3-5 dynamite.

A skill table tries its items best first, each at `interpolate(level, low, high) / 256` with the module's values. The level is Crafting, Herblore, Farming, Woodcutting, Mining or Fishing. Materials come noted; seeds don't need to be.

## Ignisia's exchange

Ignisia (7374, in the camp) has an Exchange option. It trades spare Wintertodt uniques for burnt pages or an extra supply crate. The menu and the item-by-item confirmations are the captured ones (chisel 16367, 2553, 9760, 22407); the values are the Wiki's.

**Burnt pages:**

| Traded in | Pages |
| --- | --- |
| Each pyromancer piece (hood, garb, robe, boots) | 50 |
| Warm gloves | 50 |
| Bruma torch or bruma torch (off-hand) | 50 |
| Tome of fire (empty) | 250 |
| The whole outfit at once | 250 (not 4 x 50) |

**Extra supply crate:** each of those items buys one crate. The whole outfit buys one crate holding five rolls instead of one. Its rolls use the reward cart's main table and the dragon axe (1/10,000); they never give the phoenix, burnt pages, the tome, warm gloves, the bruma torch or pyromancer pieces (Wiki). Opening the crate that many times drops overflow if the inventory is full ("Items may fall to the ground and be lost.").

**Dialogue:**
1. "Do you have something for me?" with "Yes, I do." / "Err... nope. Sorry.".
2. With a whole outfit: "Would you like to trade in a entire set?" Yes trades the outfit; No goes to the pieces.
3. "What would you like to trade [your Pyromancer pieces] for?" with "Extra Crate." / "Burnt Pages.".
4. One title confirmation per item type held: "Trade in 2x Warm gloves for supply crates?" or "Trade in 1x Pyromancer garb for 50x burnt pages?".

Confirmations are rechecked when accepted: equipping, banking or dropping the item while the confirmation is open cancels that payout, and a whole outfit is rechecked before any piece is removed.

A charged tome of fire is refused: "I think you may want to remove the pages before handing that over to me." Empty it first.

## Not captured yet

These follow the Wiki and Near-Reality until a capture says otherwise:
- **Pyromancer:** exact direct-attack damage roll distribution (non-lethal large-brazier shrapnel hits observed in rev 241-243 were 10-13, e.g. `13` in [`cbd8e505...@4255`](https://rsprox.com/recordings/cbd8e50579134b01ad1314a95bbb5da9/?from=4254&to=4260#t4255), [`76224f49...@19627`](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=19626&to=19632#t19627), and [`4d146800...@262`](https://rsprox.com/recordings/4d14680072dd43a799b379630030617f/?from=260&to=265#t262); `7-13` is retained so two hits still take her 14 health as the Wiki says).
- **Warmth restore:** exact potion restore value in `varbit 11434` (cake's `+350` is captured).
- **Text:** the crate messages other than the knife's, Peek wording, and dropping-shatter messages.

## Developer commands

| Command | What it does |
| --- | --- |
| `::wintertodt` | To the camp, outside the doors. |
| `::wtstart` | Ends the break and starts a round. |
| `::wtenergy <0-3500>` | Sets the energy during a round; 0 ends it. |
| `::wtpoints <points>` | Adds points to your round, inside the prison. |
| `::wtwarmth <0-1000>` | Sets your warmth. |
| `::wtrewards <count>` | Sets the rewards the cart owes you. |
| `::wtinfo` | Your warm items, warmth, the damage each attack would do now, and the cold's chance. |
| `::wtlight` | Lights every brazier and heals every pyromancer. |
| `::wtattack <area\|small\|large\|pyro>` | Makes the Wintertodt attack you, or the corner nearest you. |

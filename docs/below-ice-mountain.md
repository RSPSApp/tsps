# Below Ice Mountain

Quest behavior comes from the [OSRS Wiki quest guide](https://oldschool.runescape.wiki/w/Below_Ice_Mountain), its [transcript](https://oldschool.runescape.wiki/w/Transcript:Below_Ice_Mountain), the [structural pillar page](https://oldschool.runescape.wiki/w/Structural_pillar), and RSProx recordings **1636** (linked by issue #600) and **local 1001343** (revision 240, a second whole run that mines the pillars). IDs were checked against this repository's revision 241 cache. Raw recordings and account details are not included.

## Captured state

The existing save's story stages 0–5 stay compatible. The client receives OSRS's main varbit 12063 and separate recruitment varbits, preserving cache NPC and entrance morphs.

| Main varbit | Recorded milestone |
| --- | --- |
| 5 | Accept Willow's offer, cycle 222 |
| 7 | Ask about the falling out, 227 |
| 10 | Finish the crew instructions, 238 |
| 15 | Recruit the first crew member, 606 |
| 20 | Recruit all three, 961 |
| 25 | Willow asks whether the player is ready, 1391 |
| 30 | Marley clears the entrance, 2051 |
| 35 | Guardian awakens, 2160 |
| 40 | Guardian defeated, 2197 |
| 120 | Completion after Ramarno's first line, 2253 |

Recruitment uses 12064 (Marley), 12065 (Checkal), and 12066 (Burntof). Checkal progresses 0→5 referral→10 Atlas offer→15 workout→20 Flex prompt→40 recruited. Marley uses 5 sandwich errand→10 recipe learned→35 sandwich handed over→40 recruited. Burntof uses 5 drink request→10 drink received→15 rock-paper-scissors→40 recruited. All three become 45 inside and 50 after the Guardian awakens. Reward claimed is varbit12067; Flex is 12062; repeat workouts use 12131; Ramarno's workshop move is 12068.

The nameless NPC IDs 10638–10649 are valid cache morph bases, not missing NPCs. World spawns already supply both the original and entrance crew. The plugin no longer creates permanent duplicate NPCs or a second entrance.

## Interactions and scenes

The quest requires 16 Quest points. Checkal recruits the player only after an actual nearby Flex emote; recording 1636 clicks emote slot40 at cycle597 and resumes Checkal's conversation three cycles later.

The workout runs in a private template scene, using the recorded 206-tick span from the initial teleport at 345 to the unlock at 551, one tick later after the room opens since revision 243 shows the room a tick later. Its sanitized timeline includes every captured camera cue, black/white fade, NPC appearance/removal and walk, Atlas's counts and boxing, the barbarian crowd, the dog, and the tomato throw at 393 (projectile 29, actor graphic 30 and delayed impact 31). Player movement uses key running segments, pushups and block animations. The free workout is excluded from the paid-session counter. Repeat sessions cost 25,000 coins and replay the workout. Completion is saved at the unlock, so logging out before continuing its message preserves it.

Burntof accepts regular beer, Asgarnian ale, dwarven stout and wizard's mind bomb. Using a drink directly on him works, as does the dialogue hand-in. His upstairs scene plays the hand animations, five-cycle round reveals, third-round cheat and Tina's arrival. The cheat beats the sign actually displayed in the third round. Each of the player's three choices leads to recruitment.

The sandwich recipe unlocks when the cook explains the bread/meat combination. Knife on bread or on cooked meat makes the sandwich at once (local 1001343, tick 1435). Bread on cooked meat does too, with the knife in the pack ([Steak sandwich](https://oldschool.runescape.wiki/w/Steak_sandwich?oldid=15190178)). The bread and meat that were clicked are the ones spent. The creation menu with breadcrumbs and steak sandwich appears only while Freeing Pirate Pete's breadcrumbs are available (rsprox 1636, whose account had Recipe for Disaster started). The menu spends the selected loaf first. It makes one every four ticks: breadcrumbs as recorded, each with animation 1248 and "You slice the bread into breadcrumbs." ([5663 to 5679](https://rsprox.com/recordings/bf9d00f9e2d04cdf96599c4b9d752fef/?from=5657&to=5680#t5663), [2351 to 2367](https://rsprox.com/recordings/bc569379cf424414a50ea90176dae961/?from=2345&to=2368#t2351)), the sandwich by the Wiki's recipe. No recording read shows what ends such a batch. Here it ends without ingredients, with a logout or a death, and a newer order takes its place. A walk, a window or a teleport leaves it going. A sandwich consumes one bread and one cooked meat, retains the knife, plays sequence8938 and works after completion. Using a sandwich on Marley starts the hand-in dialogue.

The entrance scene creates a private crew, explosion and rubble replacements, the Marley disguise/tripwires, indoor crew, earthquake and awakening. The combat Guardian and its four mineable pillars occupy a separate private instance. Pillars need a usable pickaxe and Mining 10 (boostable) and give 10 Mining XP each (Wiki). A broken pillar can't be mined again. The Guardian attacks after the cutscene and on re-entry. Its death, by combat or by the fourth pillar, starts the finishing dialogue.

The Guardian's hit reaction no longer falls back to human block 424. Cache NPC 10654 uses model
42128 and guardian animation base 1955; human block 424 uses base 0 and deforms that model's
renderable geometry. Unknown NPC blocks default to no reaction, while human
idle families retain their existing fallback and the combat loader still applies resolved roles.
Both melee launch and projectile impact already skip an unknown block without resetting the
actor's correct attack pose. No replacement Guardian flinch sequence is inferred.

The finishing sequence shows Willow's bag and coins before opening the doors and meeting Ramarno. The ending fades out three ticks after the resumed "Bless my beard..." line, leaves the room and resets the camera at five, and completes with the fade in at eight ([rev 243](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=2285&to=2293#t2285)). Completion follows that recorded transition, grants 2,000 coins and one Quest point once, uses a steak sandwich on the scroll and jingle 152, and automatically starts the Ramarno introduction when the scroll closes. Ramarno's departure updates the cache morph variable.

The workout retains all 54 captured camera packets (including its reset), with exact source tiles, heights, both movement-rate fields and cycle offsets. Rock-paper-scissors, the exterior escape/explosion, Marley's two trap pans, the entrance rise, Willow's room sweep, the earthquake/awakening, and the final bag/door shots also retain their captured targets and rates. Transition cameras change at the recorded fade boundaries; dialogue-driven shots start with the matching line or Continue, without replaying the recording player's reading delays.

Recorded transition spans are also applied to RPS exit (976 departure, 979 out, 984 in/dialogue) and Guardian defeat (2197 death, 2198 out, 2204 in, 2206 dialogue).

The way into a scene starts with a fade out where the player stands. They wait there behind an empty box, Talk-to goes unanswered (47c392ab 671 and 673, 6e92e721 650 and 652), and the room opens under the black. That they cannot walk is inferred: no recording read has a walk click there. Ticks from the fade out:

| Scene | Room | Shown | First line | Revision 243 |
| --- | --- | --- | --- | --- |
| Workout | 3 | 5 | 7 | [649](https://rsprox.com/recordings/6e92e721e4d94dbfbf3c3577674db9a4/?from=648&to=660#t649) |
| Rock-paper-scissors | 3 | 5 | 6 | [1571](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=1570&to=1580#t1571), [1424](https://rsprox.com/recordings/6e92e721e4d94dbfbf3c3577674db9a4/?from=1423&to=1433#t1424) |
| Entrance | 3 | 5 | 7 | [1829](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=1828&to=1840#t1829), [1653](https://rsprox.com/recordings/6e92e721e4d94dbfbf3c3577674db9a4/?from=1652&to=1664#t1653) |
| Marley goes in | 2 | 4 | 6 | [1973](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=1972&to=1982#t1973), [1789](https://rsprox.com/recordings/6e92e721e4d94dbfbf3c3577674db9a4/?from=1788&to=1798#t1789) |
| The hall | 2 | 5 | 7 | [1829](https://rsprox.com/recordings/6e92e721e4d94dbfbf3c3577674db9a4/?from=1828&to=1840#t1829) |

The room's tick is the same in all four recordings. How long the room then stays black probably depends on how fast the client loads the map (it shows at or one tick after `map_build_complete`, in the hall two after): 47c392ab takes a tick more for the workout and the hall (670, 673, 676, 678 and 2013, 2015, 2017, 2019, 2021), and [0a5a5e4d](https://rsprox.com/recordings/0a5a5e4d9cec43a49fb253eb2fd4ef22/?from=16832&to=16842#t16833) and 1636 (revision 226) a tick less for rock-paper-scissors, the entrance and Marley, 1636 for the workout too (16833, 16836, 16837, 16838; 17090, 17093, 17094, 17096; 17239, 17241, 17242, 17244). For the workout (15841, 15844, 15846, 15848) and the hall (17283, 17285, 17288, 17290) 0a5a5e4d has the ticks above. Rock-paper-scissors starts without a sound in all three of revision 243; the 3424 in 1636 at 901 is that player's stamina potion running out. The Guardian lies in the hall as rubble, NPC 10666 at (2952, 5778), from the crew's arrival until it wakes (47c392ab 2017 to 2138, 6e92e721 1832 to 1944, 0a5a5e4d from 17286). A player who dies, teleports, is moved or leaves in the black is let go where they are, and the scene can be started again. A paid session takes its coins as the room opens, so a start cut short costs nothing; no recording shows a cut.

The fuse uses the 1959/1967 fade pair, explosion aftermath 1988/1993, rubble clearing 2016/2023, and Ramarno's workshop departure 2283/2286. The crew's escape fades out at 2167 and shows the player's line at 2169. Continuing that line removes the crew immediately, resets the camera two cycles later and reveals the combat Guardian five cycles later (2171/2173/2176 in the recording).

Each of the workout, rock-paper-scissors, the entrance and the finish also sets and takes back the client's field of view (varbit 4606), draw distance (18141, script 6021) and area-sound volume (varps 5589 and 5588) ([673](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=672&to=674#t673) and [912](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=909&to=918#t912), 1574 and 1685, 1832 and 2167, 2231 and 2290). A death, teleport or move out in the middle of a scene takes them back too, with the black, the camera and the hold. The workout plays only "Barbarian Workout" (689); the hall's song starts with the fade in (915). The mountain's song goes on until the crew is inside.

Still different from revision 243: inside the workout the later rooms follow revision 226: they open up to 3 ticks and show 1 to 4 ticks sooner than in revision 243 (6e92e721 707 to 863); varbit 12063 goes to 30 as the hall's fade out starts, live with the line before it (0a5a5e4d [17279](https://rsprox.com/recordings/0a5a5e4d9cec43a49fb253eb2fd4ef22/?from=17277&to=17284#t17279), fade 17283). The Wiki's question before eating a steak sandwich that Marley has not had yet ([Steak sandwich](https://oldschool.runescape.wiki/w/Steak_sandwich?oldid=15190178)) is not built.

## Verification and remaining fidelity limits

`node --test tests/below-ice-mountain-parity.test.cjs` (from `server/`) covers the captured states, legacy saves, interrupted conversations, actual Flex requirement, recipe/menu/postquest use, every RPS choice, workout timing and cleanup, all 54 workout camera packets and scene camera transitions, private crew/Guardian transition, distinct pillar mining and single reward.

The hit-reaction regression also uses the registered entrance, real quest-owned and ordinary
same-type NPCs, queued ranged damage, ordinary melee launch, World processing and PlayerSession
NPC sync. It preserves existing human fallbacks, authored/captured/cache-family blocks and explicit
no-block roles across hydration. A separate offline replay through the actual client decoder,
NPC movement/animation controller and cache geometry reproduces the bad human rig before the fix.
That original rig regression is offline. The current reported-scene repairs additionally have
live server and WebGPU verification described below; this does not claim packet-for-packet parity.

An earlier live agent MCP check (port 49802 at the time) verified the16-point refusal, main35/sides50, cache entrance interaction, a private Guardian arena with one40HP Guardian, all four pillars and the mapped exit.

Recording 1636 takes the combat route; local 1001343 (revision 240) mines the pillars, and both open the journal only in 1001343. Player running uses key segments rather than every captured step; actor facing microsteps and lighting/environment scripts are not fully reproduced. These limits prevent claiming full visual or packet-for-packet parity.

Known small differences kept on purpose: the main 35 and Ramarno move varbits change 2 and 1 ticks before the recording (2160, 2285). A recruit is saved as the line is continued, and the client hears of it under the black, as recorded. The workout ends under a fade and returns the player to the tile they talked to Atlas from: (3075, 3440) in 1636 (345, 565), (3075, 3438) in revision 243 ([673](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=672&to=674#t673) and [912](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=909&to=918#t912)). The player's lines in 2059–2103 show "Click here to continue" at once, since only NPC boxes have a held form.

## Audit against recording 1636 (2026-11-01)

The quake drops rocks in three waves: at once, 4 ticks later, and as "Whats happening?!" is continued, 4 ticks before the next line ([2119 to 2134](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=2119&to=2134#t2119), 1636 2142 to 2155). The four pillars are the loc without a Mine option (41460) before and after the fight, and whole again after it (2015, 2170, 2232; 1636 2054, 2176, 2204). Ramarno comes out as "What was that noise?" is continued, not with the doors (2274; 1636 2235).

The scroll lists only 1 Quest Point, 2,000 Coins and "Access to the Ruins of / Camdozaal" (2253); the Wiki's Flex and steak sandwich rewards are not on it. The drink box shows the drink given (886) and the bag's box shows coin-pile obj 1003 (2228). Recruits leave behind a fade (Checkal 604/608/609, Marley 838/841/843) and count under the black, two ticks (Checkal) or three (Marley) after it starts. Marley eats three bites before speaking (826–832, seq 829, sound 2393). The flex plays six ticks before its statement (555/561). Rock-paper-scissors rounds carry both overhead calls (910, 927, 947) and the third-round cheat plays nothing (956).

At the entrance, Burntof plants the charge (1953–1955, seq 7205), the others move to cover and the fuse appears (1961), it hisses every three ticks from 1964, and the crew return for 1993. Checkal makes three rubble trips (2002–2016). The sounds at 1961, 1964, 1965, 1966, 1976 and 2230 follow their lines, and the player shouts "Aaah!" at 1977. Marley's trap uses seq 881, a one-tile tripwire step (seq 1236, 2043), three disarm beats with their sounds (2046–2050) and removes the tripwires at 2050. The main varbit reaches 30 as "That got it!" is continued (2051), and the music changes at 2055. The rocks blow in three blasts, 6, 8 and 10 ticks into the run, with area sounds 4984 and 4995, and the fuse goes at 11 ([1897 to 1909](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=1887&to=1909#t1903), 1636 1977 to 1989). Burntof's four asides speak as a box opens (2067, 2077, 2086, 2101) rather than pausing the conversation. At the bag, the player walks over, says "Hmm..." with seq 6840 (2224), and picks up with seq 827 before the coin box (2226/2228). Varbit 12068 reaches 2 when Ramarno explains the barronite errand (3169).

## Scene backgrounds and actor poses (issue #2134)

The workout, Burntof's upstairs room, the entrance and the Guardian room use their exact
captured chunk palettes, including rotations, planes and intentionally empty chunks.
Workouts replay all seven region rebuilds at their recorded offsets; shifted views share
a fixed logical origin so walking actors keep their positions. The original three-by-three
chunk Guardian room remains the gameplay boundary; surrounding unmapped tiles stay blocked.

The original authored timeline used RSProx 1.0.5's text coordinates. Its
`World.getInstancedCoordOrSelf` rotates instance coordinates toward the source in the
opposite direction to RuneLite `WorldPoint.fromLocalInstance`. On odd rotations that placed
actors and camera targets at the wrong tile inside their source chunk; an ordinary NPC
step could become a fifteen-tile jump. The exporter corrects this normalization before
runtime uses the standard source-to-instance rotation. Raw recording 1636 player teleports
(345: 13574,717; 401: 13668,655; 504: 13575,756) and the Man's three adjacent positions
(374–376: 13593,722 → 13592,722 → 13591,722) are independent regression references.

The frozen, sanitized authored input is `below-ice-mountain-scenes.source.json`.
It retains the original transcript coordinates and authored cue timings. The domain
extractor reads that input and the official binary recording, verifies both SHA-256
hashes, exports only map palettes (no account data), and regenerates the canonical
`below-ice-mountain-scenes.json` and `below-ice-mountain-templates.json`. Both outputs
record their provenance. With Java 17+ and RSProx 1.0.5 launcher jars installed:

```sh
java -Djava.awt.headless=true -cp "$HOME/.rsprox/launcher/repository/*" \
  server/scripts/ExtractBelowIceMountainScenes.java /path/to/decompressed-1636.bin \
  server/plugins/quests/data/below-ice-mountain-templates.json \
  server/plugins/quests/data/below-ice-mountain-scenes.source.json \
  server/plugins/quests/data/below-ice-mountain-scenes.json
```

The canonical timeline also retains captured player animation resets at workout ticks 0,
77 and 159, and delay 2 on cheer 862 at tick 197. Actor-facing packets establish the
entrance crew targets (1944), cover/return targets (1961/1993), interior crew (2055),
Tina and Burntof turning to each other (974), the player facing west at the bag (2223),
and Ramarno facing the player (2236). The upstairs player faces north toward Burntof (903).

Regressions check every workout tick's exact palette, the complete 54-packet camera track
against raw instance coordinates, source-to-instance position goldens and the formerly
discontinuous NPC step, actor directions, the Guardian boundary, animation resets/delay,
and the existing quest, reward, collision, death and interrupted-scene checks.

Live verification of these repairs used the worktree's client 3105 and MCP 49805:
the full first Atlas workout was recorded through a real WebGPU client, and one subsequent
Checkal conversation followed by one nearby native Flex recruited him (12065=40,
main12063=15). The browser logout/relogin also verified the saved workout checkpoint.
Matched RPS captures show the restored lower-floor/exterior background and player facing.
A separate account used explicit stage 3, level 99 and Rune scimitar setup, then fought the
real Guardian and completed the finishing dialogue through the bag and Ramarno. The final
varbits were 12063=120 and 12067=1, with 2,000 coins. The scene framing, bag-facing and
completion scroll were inspected in the WebGPU recording.

The 23 related tests and server build pass. Two extractor runs produced identical canonical
timeline and template files. This validation uses declared quest/combat setup; it is not
a fresh account's complete quest from its 16 Quest point requirement quest playthrough or a pixel-for-pixel comparison.

## Second whole-quest recording: local 1001343 (revision 240, 2026-11-24)

A private recording of the whole quest by a female account at Strength 1, mining the pillars rather than
fighting. The quest starts at tick 639 and completes at 2942. Its dialogue, variable sequences and scene
packets were compared with 1636's.

**Unchanged from 1636.** The main varbit runs 0, 5, 7, 10, 15, 20, 25, 30, 35, 40, 120, and the three recruit
varbits take the same values in the same order. The workout's camera track has the same packets on the same
ticks; the other scenes send the same packets in the same order, with gaps that follow the player's reading
speed. Apart from the lines below, the dialogue is word for word the same, including Willow's "No." at the
start prompt ("Seems like you're in a bit of a pickle. Have fun with that."), which only this recording picks.
The completion scroll and jingle 152 are the same.

**Structural pillars** (ticks 2785-2877, four pillars and five swings walked away from or clicked again):

| After the click | What live sends |
| --- | --- |
| 0 | "You swing your pick at the pillar." (spam), the pickaxe animation |
| 1-3 | the pillar falls: the swing stops, the pillar becomes `bim_boss_rock_mined` (41459) facing as before, Mining XP, rockfall 60 (delay 20, height 10) on the Guardian, area sound 1384 (delay 35, range 10) at the Guardian, a camera shake on axes 0-2 (random 5-8) |
| fall + 1 | the Guardian says "Grrr!" |
| fall + 2 | the rocks hit it as another's damage (splat 17), area sound 4971 at the Guardian |
| fall + 6 | camera reset |

The pillars dealt 12, 12 and 10, and the fourth the Guardian's last 6. The Wiki only says the pillars damage the
Guardian and that the fourth defeats it, so ours deals 10-12 per pillar and the rest on the fourth. The pillars
came down 1, 2, 3 and 2 ticks after the swing, and one swing went three ticks without; ours rolls even odds each
tick. Both are "Ours" in the code.

The fourth pillar kills the Guardian through its ordinary death, as combat does in 1636: death animation 8943 and
sound 4985 on the next tick, the body gone 5 ticks later (main varbit 40 on that tick), the fade a tick after.
Its attack is 8942 with no block animation. These are in `npc-combat-defs.json` (10654); the miner is credited
with the rocks' damage so the death reaches the quest. Its attack sound (4989) and hit sound (4971, from
1636's combat) are not in the mined `npc-combat-sounds.json` and are not sent in combat.

**Journal.** Opened at main varbit 10, three times at 15 (Checkal recruited with Marley waiting for his
sandwich; Checkal and Marley recruited; Burntof waiting for his drink), at 20 and after completion. The quest
sends those lines exactly as captured, including which wrapped lines open on the navy tag. No recording opens
it with Checkal mid-errand, Burntof after his drink, Marley before the cook, or inside the ruins; those keep
the nearest recorded paragraph, or the struck story so far inside the ruins.

**Cutscenes.** Live puts the client in a cutscene for the workout (837-1068), rock-paper-scissors (2038-2174),
the entrance through the crew fleeing (2335-2782) and the finish (2876-2939): cutscene_status, the minimap off,
the gravestone marker, NPC and item menus hidden and the side tabs closed, all back as each one ends. The quest
now does this with the shared quest-scene helper. Live also sets `fov_clamp`, the area-sound and draw-distance
overrides and hides loc menus, which the shared helper doesn't send for any quest.

**Steak sandwich.** Knife on bread made the sandwich on the same tick with no menu (1435: message, sequence 8938). 1636's make menu with breadcrumbs came from its account being part-way through Pirate Pete, so the menu is now offered only while Recipe for Disaster says breadcrumbs can be made.

**Recorded differences kept from the Wiki.** The female account hears "madam" where the Wiki writes
"[sir/miss]" (Checkal twice, Marley once), and "strongman" where it writes "[strongman/strongwoman]"
(Willow once, Atlas five times). The Cook opens with the menu directly in revision 240, without the Wiki's
"What do you want? I'm busy!" that 1636 still has. Revision 243 does the same ([1197](https://rsprox.com/recordings/47c392abf2b04b3282b51bbc63abc81e/?from=1196&to=1197#t1197)), and
so does TSPS.


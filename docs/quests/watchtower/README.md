---
quest: Watchtower
key: watchtower
status: in-progress
tested: 2026-11-22
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Watchtower

Aligned with a whole run of the quest on live: the user's RSProx capture `Watchtower.bin` (revision
242.1, SHA-256 `88b9e066...45bbe8c`; the start at tick 182, the lever at 6050, the scroll read at 6093,
then the enclave, the gap and the teleport after the quest). Ticks below are the capture's.

The plugin is `server/plugins/quests/quests/Watchtower.Quest.js` with its units in
`server/plugins/quests/watchtower/` (State, Journal, Scenes, ChatHeads); the two Gu'Tanoth gates are pass-through
gates in `server/plugins/objects/Doors.plugin.js`. The words are the Wiki's: the "Watchtower" and "Ogre
guard" transcripts, with the lines they lack added from this capture in osrsreboxed-db's
`capture-sources.json`. Where the capture words a line differently the Wiki's wording is kept (see
"Recorded differences").

Checked by `server/tests/watchtower-capture.test.cjs` (real Player, packets, plugins, cache and map),
`watchtower-chat-heads.test.cjs`, `watchtower-ground-spawns.test.cjs`, the Watchtower cases in `quest-scene-return-state.test.cjs`, the
teleport and diary tests, and in game over the agent MCP.

## Stages (varp 212, itwatchtower)

| Value | Set by (capture tick) |
| --- | --- |
| 1 | the wizard's "Try searching the surrounding area..." after "Yes." on "Start the Watchtower quest?" (215) |
| 2 | "You could start by checking out the ogre settlements..." at the end of "So what do I do?"; the fingernails go with it (791). "I won't bother then." leaves stage 1 and the nails (756) |
| 3 | the relic, three ticks after the wizard's assembly (2040) |
| 4 | the north-west guard's "It's got the statue of Dalgroth...", the relic taken (2314) |
| 5 | the city guard's "I want you to bring me an item..." (2646) |
| 6 | the death rune for the map (2665) |
| 7 | the mad skavid's "The others are with the shamans in the enclave..." with the crystal (3315) |
| 8 | the first cave nightshade on an enclave guard (3451) |
| 9 | the wizard's "Collect a guam leaf, add jangerberries..." (5065) |
| 10 | the wizard's "Here it is - a dangerous substance..." with the magic ogre potion (5450) |
| 11 | the wizard's "Put the crystals on the pillars there..." (6004) |
| 13 | the lever (6050); live never sends 12 |
| 14 | the spell scroll read (6093) |

Older saves completed at 12 are moved to 13 once at login, with the varbits below.

## Varbits (varp 936)

| Varbit | Set (capture tick) |
| --- | --- |
| 3117 watchtower_guard | the tower guard's first "let 'em up" (256) |
| 3118 watchtower_gate_chat_1 | the east guards ask for gold (2217) |
| 3119 watchtower_gate_chat_2 | the north-west guards first stop the player (2308) |
| 3120 watchtower_gate_chat_3 | the battlement guards ask for a gift (2450) |
| 3121 watchtower_puzzle_chat | the city guard's riddle (2646) |
| 3124 watchtower_rock_mined | the Rock of Dalgroth's crystal (5885) |
| 3125 watchtower_nightshade_used | the first run past the enclave guards (3635) |
| 3127-3130 watchtower_pillar_1-4 | the pillar multilocs: 1 with the crystal (6014-6038), 2 lit (6050). The yellow crystal is 3128, magenta 3129, cyan 3127, grey 3130 |
| 3131-3136 watchtower_shaman_1-6 | the shaman multinpcs 6208-6213: 1 once destroyed (5719-5852), for that player only |
| 3137 watchtower_enclave_scene | the enclave scene seen (3668) |
| 3138 watchtower_tooth_got | Gorad's tooth (1496) |

Not sent: 3126 watchtower_crystal_variable (1 at 5481, as the journal opened at stage 10); nothing in
the cache reads it and its meaning isn't known. Who gave which task, the relic parts the wizard holds,
the skavid words and the paid gate are server-side, as live keeps them (no varbit changes at 1162,
2030-2034, 3051 or 2222).

## Facts the plugin relies on

- **The start** (182-216): "Start the Watchtower quest?" with "Yes.|No."; the skills are not needed to
  start (Wiki). "You've started a new quest" with stage 1.
- **The tower ladder** (255-259): before the quest the guard's "You can't go up there..." (Wiki); after
  it, once, "It is the wizards' helping hand - let 'em up." with 3117, then the climb (seq 828) to
  (2545,3111,1); later climbs say nothing (2012-2018). Once the quest is complete the first floor's ladder
  up goes to the completed tower's copy of the top floor, (2933,4712,2).
- **The ladders down** (#8554): both reach for the ladder (seq 828) the tick after the click and land a tick
  later, with no line: the copy's ladder (2797) on the first floor at (2549,3112,1) (a captured loc
  teleport, `watchladderdown`), the first floor's ladder (17122) on the ground at (2544,3112,0). rsprox
  2991 (17-19, 24-27), 295 (70-72, 74-77) and 1150 (10836-10844) agree; Ladders' generic descent played the
  pick-up sequence (827) there.
- **The bushes**: seq 5216 and the Wiki's line on arrival, the item at once (284-588).
- **The trellis** (325-332): "You climb up the wall...", "...and squeeze in through the window.", seq 828,
  then (2548,3117,1) two ticks later.
- **The evidence**: "I have this robe..." (the first decoy carried, robe, dagger, armour, eye patch) and
  "Let me see..." / "No, sorry, this is not evidence..."; used on the wizard, the answer alone (634-666).
- **Og**: the key with "Here is a key to the chest it's in..." (1162), no message; his gold for relic part 1
  with "Well, well, the little t'ing has got it!..." and the item box "The ogre gives you part of a
  horrible statue." (1802-1803); a lost part with "Grrr, why do I bother?..." (1815). "Guards!" and
  Grew's "guards!": an ogre attacks (1053, 1226).
- **Grew**: the tooth for part 2 and the yellow crystal in a double box (1716); a lost crystal with "I
  suppose you want another?..." (1755), a lost part with "Stupid morsel, I have another..." (1773).
- **Toban**: the dragon bones for part 3 in a box (1405); his tunnel says "You enter the cave." with the
  island and the player's "Wow! That tunnel went a long way." (1359); his ladder "You climb down the
  ladder." on the same tick (1525); his chest: seq 832 (delay 5), sound 2419, the gold in a box a tick
  later with sounds 52 and 51 (1509-1515).
- **Gorad**: "I've come to knock your teeth out!" and his answer, then he attacks; three ticks after his
  death 3138 and the tooth in a box (1493-1496).
- **The relic** (2026-2040): one talk; each part with the player's line and the wizard's ("Ah, it's part
  of..." for the first, "Ah, it's more of..." for the others), the part taken as the wizard's line shows;
  after "Well, if you ever want to make friends..." the wizard's seq 5352, spotanim 969 (height 50) and
  sound 3267, and three ticks later stage 3 and the relic box. No cutscene.
- **The east gate** (2207-2230): "Halt!..." / "I am a friend to ogres." / "You will be my friend only with
  gold..." (3118); then "Creature, did you bring me the gold?" / "Here it is!", the bar taken, "It's
  brought it! On your way."; the player walks to (2549,3028) and the gate opens (inviswalls 38848 in the
  doorway, 37393/37394 the leaves swung south, sound 46) and is back two ticks later. After paying, "I know
  you, creature; you may pass." (3271) and the gate opens again. The bar is needed even after the relic got
  the player in (Wiki). Clicking a gate the guards keep shut: "A nearby guard calls you over."
  (Transcript:Watchtower) and their talk.
- **The north-west gate** (2308-2321): the guard stops the player first even with the relic ("Stop,
  creature!..." / "Until then..."), then "I've got a proof of friendship right here!", the Wiki's carrying
  branch and stage 4; the walk west through the gate (leaves 37393/37394 swung west). After, "It's the
  small creature; you may pass." (3410).
- **The market**: "You cautiously grab a cake from the stall." (2356, 2372).
- **The battlement guards** (2440-2458): their first talk sets 3120; next time the gift talk, "You offer
  the guard a rock cake." in a box and the cake taken with "Well, well, look at this...". After the cake
  their first talk again (6252).
- **The battlement** (2465-2467): two ticks after arriving, the move over (30/90 cycles) with seq 839 and
  sound 2453; back the same way for free (6241-6248).
- **The gap** (2507-2543): the bridge guard's (4372) talk; paid, "You daringly jump across the chasm.", 20
  coins, 5 Agility XP, seq 5355 and sound 2461 with a 45-cycle move to (2530,3029), then "Phew! I just
  made it."; back to (2531,3026) free with "I'm glad that was easier on the way back!". After the quest the
  toll and the 5 XP stay (Wiki, Gap (Gu'Tanoth)); once paid, the toll holds until the player jumps back
  south (teleporting out keeps it, Mod Ash via the Wiki); Agility 25 (Wiki).
- **The city guard** (2636-2710): with the death rune the riddle talk is "I worked it out!" at once; the
  rune and map in a box. The riddles and a lost map as the Wiki.
- **The skavid caves**: with the map "You enter the cave..." and the inside on arrival (2903, 2947);
  exits on arrival, no message. Insides: cave1 (2498,9418), cave2 (2530,9467), cave3 (2518,9454), cave4
  (2498,9451), cave5 (2504,9440), cave6 (2522,9411); exits (2563,3024), (2523,3070), (2540,3054),
  (2553,3054), (2552,3034), (2529,3012). Without the map: skavid_cave6 fades out, (2523,3070) three ticks
  later and the fade back (2255-2260).
- **The skavids** (2912-3211): before the scared skavid has taught any words, the skavid's line, the
  player's "???", "The skavid is trying to communicate..." and "You don't know any skavid words yet!".
  After: its line, "...trying to communicate...", the menu; right, "It seems the skavid understood you."
  with its reply; wrong, "???" and "It seems that was the wrong reply." and round again; again, "You have
  already talked to this skavid." Words: 4376 "Cur bidith" Ig, 4377 "Gor cur" Ar, 4378 "Bidith tanath"
  Cur, 4379 "Tanath gor" Nod.
- **The scared skavid** (2990-3001): "Thank you, kind one." (as the Wiki); after "You will have to learn skavid..." the chat closes, an ogre
  shaman is beside it (Wiki; live sends ogre 4363) in a puff of smoke; two ticks later it strikes (seq 359) and shouts while the skavid is hit (seq 5356)
  and cries "Tanath cur, tanath cur!"; four ticks later it is gone and the talk goes on.
- **The mad skavid** (3310-3320): the crystal and stage 7 with his second line, then its box.
- **The enclave** (3421-3670): the guards' talk ends in an attack; the entrance alone, "No you don't!"
  and an attack; cave nightshade on a guard, his line (stage 8 the first time), then the cws_warning_12
  screen (interface 573); Yes: "You run past the guard while he's busy." and three ticks later the
  entrance (2588,9410), the first time with the scene (Scenes.Watchtower.js has its timeline). After the
  quest the entrance gives the warning and lets the player in (6301-6311). Its gate, "The gate is locked
  tight.<br>You'll have to find another way out." (6316).
- **The potion** (5084-5280): the bat bones ground with seq 364 and sound 2608; jangerberries into the
  guam potion and the ground bones into that, 10 Herblore XP each with sound 2611; ground bones into the
  guam potion explodes: both messages, seq 365, spotanim 176, 5 damage, an empty vial.
- **The infusion** (5443-5450): after "That's great news; let me infuse it with magic..." the chat
  closes with "The wizard mutters strange words over the liquid..."; four ticks later stage 10 and the
  magic potion with the next line.
- **The shamans** (5709-5852): the potion poured (seq 5361), eight ticks later "There is a bright flash!",
  "The ogre dissolves into spirit form.", the shaman's varbit and the player's line; the sixth adds "You
  hear a scream...<br>The shaman dissolves before your eyes.", the crystal in a box, the empty vial, seq
  827 and sounds 3268 and 2581. The shaman robe lies at (2617,9437).
- **The Rock of Dalgroth**: Prospect, "You examine the rock for ores..." and four ticks later "The rock
  contains a crystal!" (3714-3718); Mine, "You swing your pick at the rock..." and four ticks later 3124
  and the crystal in a box (5881-5885).
- **The pillars and the lever** (6004-6062): each crystal with seq 832, in a tick later with sound 975;
  a wrong one "That is not the right crystal for this pillar; try another."; the lever seq 835, a tick
  later stage 13, "The magic force field activates.", the pillars lit, the player moved into the completed
  tower at (2928,4715,2), sound 2400 and jingle 234; four ticks on the coins, the scroll and the Magic XP
  with the wizard's two lines, the completion message and scroll after them.
- **The scroll** (6093-6096): stage 14, seq 5354 and "You memorise what is written on the scroll." in a
  box; two ticks later "You can now cast..." in a box (the scroll goes with the stage here; live: with this
  box); a tick later "The scroll
  crumbles to dust."
- **Watchtower Teleport** (and its tablet) lands on the completed tower's top floor, a separate map area
  (Wiki, Watchtower (building)): the tablet page's "Watchtower centre" (2549,3112,2) in that copy,
  (2933,4712,2). Live landed one tile off, (2934,4713,2) (6337). The Ardougne hard diary task counts it there.
- **The chiefs' ogres** (`Ogres.Watchtower.js`): the ogre2 (2096) spawns are Og's four, Grew's four, the
  four on Toban's and Gorad's island and three in Gu'Tanoth. None hunts the player in the whole run; they
  attack only on Og's and Grew's "Guards!" (1053, 1226). The plain ogres (2095) beside them do hunt (west of
  Yanille 1266 and 1693, Gu'Tanoth 2487 and 2524). The Wiki's Ogre infobox covers 136, 2095 and 2096 with
  "Aggressive: Yes (depends on location)", so the monster dump marks all three aggressive; an Area over the
  camps and Gu'Tanoth stops 2096 hunting there.
- **The Gu'Tanoth shortcut** (crumbling wall 40355 at (2546,3031), rocks 40356 at (2548,3031); Agility 71):
  before the quest the guard on that side says "Hey, you can't go climbing all over the city! Use the
  path!" (City guard 4373 at the wall, 2715; Ogre guard 4369 at the rocks, 3282; chathead seq 615), and on
  its continue "You will need to complete the Watchtower quest before you can use this shortcut." (2718,
  3283). After it (6209-6217), from the east: busy a tick after the op, then the walk west to (2546,3031)
  over three ticks with climbing_loop (2454) x4 and the movement animations swapped and back, then an exact
  move onto (2545,3031) (cycles 30-100, west) with human_walk_crumbledwall (840, delay 30) and climb_wall
  (2453, delay 40); free three ticks later, no message or XP.
- **The Yanille climbing rocks** (23543, (2561,3108)): live moves the player three tiles north to
  (2561,3111) on the tick after the op as a walk-speed move with no animation, with "You climb over the
  wall.", sound 2453 and 25 XP (53; rsprox captures 347, 358 agree). The player walking through the wall is
  live's own look; no animation is added.

## Chat heads

Every line the public recordings show has its recorded head, by speaker and words, in every talk of the quest that has it
(`server/plugins/quests/data/watchtower-chatheads.json`, looked up in `ChatHeads.Watchtower.js`). Six normal-world
recordings on rsprox.com, all revision 243, show talks of this quest and agree on every line they share: the whole quest in
c526cb2390354bd5854b3d1e4a3718ce (t5115-8625) and 950ecc9a156649e2a304a68641c635e9 (t15980-18956), parts of it in
34f6e1d09bac451abee0e0fa56a32c06, ff8c0d43d434436d80cd6e16bd4dec33, 4949afde480443119f8ff0991f42f31e and
6b87f4f9a07440109b34a2a519bc0eb6. The talks and their ticks are in `watchtower-chat-heads.test.cjs`.

91 more lines (the refusals, the menus' other answers, the evidence bushes, Gorad, the talks after the quest) have the head
the reviewer read from a private capture, local 1002306 (revision 242, normal world 337); no public recording shows them. A line
neither shows keeps the default. So does the other wizards' "You'll have to speak with the Watchtower Wizard about that.": it is
611 at that capture's t111 and 589 at its t235.

One greeting depends on the talk. "Bidith tanath..." is 567 once the player knows the skavid words, and 562 before, in the talk
that ends with "You don't know any skavid words yet!" (local 1002306: skavid 4378, t2912 before and t3047 after). The other
three skavids' greetings before the words are inferred from it.

## Recorded differences

The words are Transcript:Watchtower revision 15399934 (2026-11-11), which already has most of this capture's
lines. Where it and the capture disagree, the Wiki is kept:

- The battlement guards after the cake: the Wiki's "It's that creature again. This time we will let it go.";
  live played their first talk again (t6252).
- A skavid cave without the map: the Wiki's "There's no way I can find my way through without a map of some
  kind." and another cave; live's cave6 faded with no message (t2255-2260), and cave2 only gave the message
  (t2263).
- The scared skavid's attacker is the Wiki's ogre shaman (the scene's shaman, 4384); live sends
  ogre_chieftan_caves (4363, t2995).
- The mad skavid greets with one of the Wiki's four phrases; the capture's was "Bidith ig..." / Cur
  (t3310-3313), one of them.
- Watchtower Teleport and the tablet land on the Wiki tablet page's tower centre (2549,3112,2), in the
  completed copy: (2933,4712,2); live's spell landed at (2934,4713,2) (t6337). The spell page's location
  line (2546,3114, no plane) points at the building on the world map.
- The north-west guard with the relic: only the Wiki's "carrying the relic" branch; live also played the
  "Stop, creature!" lines first (t2308-2314).

Timing choices:

- The lever's rewards go with stage 13 (live: four ticks later, t6054), and the spell scroll with stage 14
  (live: two ticks later, t6095), so a logout between cannot save one half without the other.
- The cws_warning_12 screen opens a tick after the guard's line closes (live: the same tick, 3633), so the
  chat's close does not take it with it.
- The Gu'Tanoth shortcut's busy varbit goes on with the op (live: a tick later, 6210); the steps and the
  finish are on live's ticks.
- Live let the first nightshade (3451) and one Yes on the warning (3462) go by while the guards were
  attacking the player; here the warning always follows and Yes always runs past.

## Not covered

- The Gu'Tanoth shortcut eastward (from the wall's side) is the recorded westward crossing reversed, and
  the climbing walk's movement animations are ours (human_climbing, as the agility `crawlUp` builder):
  the capture's appearance updates carry no ids. Which guard speaks follows the loc clicked; both
  recordings clicked the loc on their own side.
- The shaman melting locs (qip_watchtower_ogre_shaman_melting_0n, t5714-5717, t5847-5850) and the east
  gate's mirrored leaves when opened from the other leaf (t3270-3274).
- The Wiki's "Looking at the broken bridge" line on Toban's island (no loc named for it).
- Ours: the trellis's Agility 18 refusal words, a cave with a tinderbox but no light, the Magic 14 /
  Herblore 14 / Mining 40 / Thieving 15 / gap Agility 25 refusal words, the potion steps before the recipe,
  the vial of water + jangerberries order (the Wiki's 10 XP; guam leaf into it explodes, Wiki), nightshade before stage 7, a second scroll read,
  the vial of water and ground bones both used up: no capture or Wiki line.
- Ours: after the quest the rock's Mine gives the "already have this crystal" line and the robe the "already
  have the shamans' crystal" message (the Wiki says only that no crystal is given).
- Ours: Toban gives a lost relic part back with no line; the other skavids' "already talked" lines (only
  Skavid 1's "Cur tanath!" is known; the others give the message alone); Og, Grew, Toban and the mad skavid
  say nothing where the Wiki has no talk for the stage.
- The guards' push "back down the hill": the Wiki's message and 3 damage, no push or stun (no capture
  says where).
- Ours: using a potion on the wizard after the quest does nothing (the Wiki says he takes it, with no words).
- The other skavids' "already talked" lines: the Wiki gives only "[Cur tanath!/Gor nod!/...]".
- The battlement guards' "Okay, okay, I'm going." lava push (the Wiki's prose) is not played.
- The journal's uncaptured lines (see Journal.Watchtower.js). Toban's entry before he has the bones, the rock cake, 'Cur bidith' and
  'Gor nod' are Quest Helper's texts, which it compares with the live journal. The fourth skavid itself says "Tanath gor"; the second
  half of its line ('Tanath') is ours, the word the mad skavid takes for "Gor nod". From the shamans' death on the lines are RuneScape
  3's (RuneScape Wiki, "Transcript:Watchtower/Journal"), so they count as ours until a recording shows them.
- The city guards' "Hey, you can't go climbing all over the city! Use the path!" before the shortcut's
  refusal (2715, 3282); the shortcut's own message is the capture's.

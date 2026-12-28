---
quest: Animal Magnetism
key: animal_magnetism
status: passed
tested: 2026-12-05
tester: agent
model: claude-fable-5-2
commit: f6d4ec11d4
cache: osrs-242_2026-11-03
start: fresh account, three prerequisite quests completed and levels set before the first talk
travel: travel_to with walk legs skipped, glory, games necklace, charter ship
---

# Animal Magnetism

Aligned with the user's whole-quest capture (RSProx capture AnimalMagnetism, revision 243: the start at tick
121, the chicken chase at 1674-1842, completion at 3582, Ava's Devices and shop after it). The plugin is
`server/plugins/quests/quests/AnimalMagnetism.Quest.js` with its units in
`server/plugins/quests/animalmagnetism/`; the words are the "Animal Magnetism", "Alice", "Malcolm", "Old
crone", "Witch", "Turael" and "Aya" transcript pages, the first and the Witch's corrected from the same capture
in osrsreboxed-db's `capture-sources.json`.

## Stages (varbit 3185 anma_main, varp 939)

| Value | Set by (capture tick) |
| --- | --- |
| 10 | the continue of Ava's last line after "Yes." to the quest prompt, with the start message (t121) |
| 20 | the end of Malcolm's first talk, ghostspeak amulet worn (t1060) |
| 30, 50, 70 | the last continue of Alice's talks about the message, the savings and the bank pass (t1121, t1195, t1292) |
| 40, 60 | the last continue of Malcolm's talks about the savings and the pass (t1160, t1239) |
| 73 | the end of the crone's first talk, after the hair's message box (t1422) |
| 76 | the end of her second talk, with the crone-made amulet (t1429) |
| 80 | the end of Malcolm's talk when he is given the amulet (t1631) |
| 90 | the continue of "Stand back while I catches 'em...": the chase starts (t1674) |
| 100 | inside the chase, as Malcolm bags the fowl (t1821) |
| 110 | one chicken handed to Ava (not recorded; the cache's NPC tables and the Wiki transcript have it) |
| 120 | the end of Ava's talk that takes both chickens (t2350) |
| 130, 140 | the end of the Witch's two talks; the second takes 5 iron bars for the selected iron (t2422, t2429) |
| 150 | the end of Ava's talk that takes the magnet, with the Crafting message (t2803) |
| 160 | the axe bouncing off an undead tree (t2894) |
| 170 | as Turael's offer line is shown (t3162) |
| 180 | as Turael's "Here's a new axe" line is shown, with the axe (t3180) |
| 190, 200 | the end of Ava's talks that take a twig and hand out the research notes (t3500, t3514) |
| 210 | the sixth right switch of the notes (t3555) |
| 220 | the end of Ava's talk that swaps the translated notes for the pattern (t3569) |
| 230 | the container made (t3577) |
| 240 | the continue of Ava's last line, with the reward (t3582) |

## Facts the plugin relies on

- **Start.** Ava (spawn 4408, 4407 after Ernest the Chicken) greets, then the quest prompt "Start the Animal
  Magnetism quest?" Yes./No. (t98). Her Trade and Devices are her "busy with my research" line until the quest
  is done (t158, t162, t2335), then her shop (Ava's Odds and Ends) and Ava's Devices (interface 67).
- **Heads.** Every line carries the spawn's id as its chathead: 4408 Ava, 4410 the Witch, 4415 Malcolm, 13651
  the Slayer Master; the chat animations per line are in `data/lines.json`, read from the capture; the six
  lines it has not got (Alice's first talk about the chickens, the player's Necrovarus line to the crone) are from
  rsprox.com bddf481588aa420ea6249abd7f2f843b (t6848-6867) and 6a2e12566b9e46298af1fce846130f3c (t1051).
- **Malcolm** is understood with a ghostspeak amulet worn or Morytania legs 2 or better (Wiki, Ghostspeak
  amulet); without either every talk at every stage is "Woo woo!" and items used on him get no
  remark (the Wiki's general rule; not recorded); the crone wants the amulet itself, which she makes hers from.
- **Alice** greets and offers her shop menu before every quest line; "I'm here about a quest." is its fourth
  option until stage 80, after which she thanks the player and the menu has three (t1085-t1299, t1649).
- **The crone.** The hair is a message box (t1418). A lost amulet is given again. From stage 80 she is thanked
  with no menu when Ghosts Ahoy is not in play (t2120). After Ghosts Ahoy she asks first, "I'm here about
  Necrovarus." or "I'm here about the farmers east of here.", at stages 70 and 73 (rsprox.com, revision 243, normal
  worlds: 6a2e12566b9e46298af1fce846130f3c t1033 and t1081, c8aad1271f484ae8b7d09803c79f8a0d t5745 and t5798); at
  stage 76 the same menu is inferred. From stage 80 her two-quest menu stays Ghosts Ahoy's.
- **The chase** (t1674-t1842) plays in a private copy of the farm (source chunk 451,437, 6x7 chunks): the
  player on the copy of 3630,3533, camera 3632,3536 height 500 looking at 3631,3532 height 300, cutscene
  varbits, jingles 235 and 236. Malcolm 4414, the fowl 4419, the cow 4421, Cow31337Killer 4420 and Alice 4422
  walk the recorded tiles; each part starts when the line before it is continued. The cow takes splat 17 for 8,
  plays seq 5851 a tick later and is gone four ticks after that; the fowl takes splat 13 for 0. It ends behind a
  fade on the tile the player started it from (the recordings below). A logout inside leaves stage 90, saves the
  player on that tile, and Malcolm starts the chase again; a chase that reached stage 100 is not replayed.
- **Chickens.** 10 ecto-tokens each as Malcolm thanks the player (t1906); an undead chicken wielded swings
  seq 5439 with the unarmed punch (t1950).
- **The magnet.** Hammer on the selected iron: seq 5365 and sound 3280 each time, then the message for the
  wrong place, the wrong way or the magnet (t2542, t2563, t2571); the mine is Quest Helper's zone
  2971..2987, 3234..3248 with the two rows north of it, where the capture's hammer answered (2978,3249 and
  2978,3250); 2991,3250 was refused.
- **Undead trees** (4418, Chop from stage 150). A mithril axe or better (every axe of that tier or above,
  felling, gilded, 3rd age, infernal and crystal included): seq 1254, sound 3274, the message a
  tick later (t2894). A blessed axe: seq 5383 and a twig, or seq 5384 and the miss line, both filtered
  messages (t3426-t3435); a held twig does not stop the next. 5 Woodcutting XP a twig (Wiki, Undead twigs).
- **The Slayer Master** keeps his own menu; the quest's option is its fourth (t3154, t3172, t3190). Aya stands
  in for Turael during While Guthix Sleeps (cache multinpc on varbit 10782).
- **The notes** (interface 480, t3520-t3555). Translate sends "You fiddle with the notes." Each switch plays
  sound 3279 and hides or shows its on layer, its off layer and one scribble layer; with the first, third,
  fourth, sixth, seventh and eighth off the notes translate at once (sound 3283) and the interface stays open.
- **The container** (t3577): sound 3278, 50 Crafting XP, no animation or message.
- **Destroy notes** of the crone-made amulet, the blessed axe and the twigs are recorded (t1451, t3184,
  t3443); the other items' are their Wiki pages'.
- **The scroll** shows the accumulator (10499) at zoom 400, placed at 78,128, whichever device is handed out. On
  rsprox.com (revision 243, normal worlds) 6a2e12566b9e46298af1fce846130f3c gives the attractor under it (t2449);
  c8aad1271f484ae8b7d09803c79f8a0d (t7183), bddf481588aa420ea6249abd7f2f843b (t9076) and
  31a9052e37cf465e86c9ec9226ab5ea1 (t19596) give the accumulator.
- **Journal.** The capture opened it at stages 10, 100 and 190; those pages are sent as recorded.

## Public recordings of the chase

rsprox.com, revision 243, normal worlds. The player leaves for the copy from the same tile they come back to:

| Recording | Tile | Leaves, comes back | Cow hit, seq 5851, gone |
| --- | --- | --- | --- |
| 6a2e12566b9e46298af1fce846130f3c | 3621,3530 | t1196, t1313 | t1275, t1276, t1280 |
| c8aad1271f484ae8b7d09803c79f8a0d | 3613,3528 | t5937, t6058 | t6019, t6020, t6024 |
| bddf481588aa420ea6249abd7f2f843b | 3622,3524 | t7598, t7718 | t7678, t7679, t7683 |
| 31a9052e37cf465e86c9ec9226ab5ea1 | 3620,3529 | t10234, t10363 | t10316, t10317, t10321 |
| 1ae59776f43d47c69a7cdb2f70bb93c7 | 3618,3529 | t2767, t2894 | t2852, t2853, t2857 |
| 76753355245c48b2a3c9eab7bdce9c8e | 3619,3523 | t2143, t2269 | t2226, t2227, t2231 |

## Recorded differences (Wiki values kept)

None: where the Wiki states a value the capture agrees with it.

## Ours

- The chance of a twig per chop (one in two): the capture has two cuts and one miss, the Wiki no rate.
- The journal's pages for stages 200-240 (never opened in the capture) and the wording of the requirement
  refusal at Ava.
- Hand-overs into a full pack drop the item at the player's feet, a bought chicken included.
- Every tile a bird nest can land on is equally likely. Live leans west: Mod Ash says "biased west" on the Wiki's
  [Bird nest](https://oldschool.runescape.wiki/w/Bird_nest) page, but gives no number. The rest of an ordinary nest applies to it: the
  same kinds and odds, the Woodcutting cape's 10%, the sound and the red message.
- One Chop a tick: a second click in the same tick is the same swing.
- The research notes can be translated again at stage 210 when the translated notes are lost.

## Bird nests from undead trees

Wiki ([Undead tree](https://oldschool.runescape.wiki/w/Undead_tree)): "There is approximately a 1/268 to receive
a bird nest when chopping undead trees", an egg, seed or ring nest, landing "on a tile adjacent to the player,
including ones not accessible, as well on the same tile as the tree". Each cut twig rolls it, and the twig comes
as well. The axe needs 35 Woodcutting and 18 Slayer, by current level; the two refusals are the page's. The quest asks Woodcutting for the roll (`woodcutting:roll-nest`). No recording of an undead tree has a
nest: five on rsprox.com cut 2 twigs at most each.

## Not covered

- Ava's "Can I have more locator orbs, please?" is Dragon Slayer II's and is not offered from her page; the
  cannonball question is offered after Pandemonium only (Wiki, Transcript:Ava).
- Read on the translated notes: the Wiki lists Destroy only and no recording uses it.

- **Commune** on Ava's attractor and accumulator: the device's own mechanic, not recorded on a device.
- Whether the crone offers the farmers' option while Ghosts Ahoy is in progress and this quest is past stage
  80 (not recorded; Ghosts Ahoy keeps her then).

## Runs

### 2026-12-05, agent (claude-fable-5-2), commit f6d4ec11d4

Fresh account through the agent MCP, no quest, varbit or teleport command after the start. Completed 0 to 240
with every stage on the action in the table above (110 not taken: both chickens were handed over at once).
Rewards paid once (2,500 Woodcutting, 1,000 Crafting, Fletching and Slayer, 1 quest point, the accumulator);
stage, XP and pack unchanged after a relog. The chase was logged out of twice and restarted by Malcolm both
times. Seen on video: the start prompt, the first 15 seconds of the chase, the notes puzzle and the reward
scroll; the rest of the chase (cow, Cow31337Killer, Alice, the end fade) is packet evidence only.

Found and fixed after the run: the scroll's reward lines and their order, the assembler row without Dragon
Slayer II, Ava's quiver sub-menu and two options that led nowhere, items used on Malcolm, a chicken bought
with no room. The plugin changed after this run (playthrough and review fixes), so the index lists the quest as needing a
recheck. Open: at the chase's start the fade leaves a strip of the world visible at each side of a wide
client for about two seconds.

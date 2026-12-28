---
quest: Tai Bwo Wannai Trio
key: tai_bwo_wannai_trio
status: in-progress
tested: 2026-11-17
tester: agent
model: claude-opus-5-5
commit: 5effdecea
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Tai Bwo Wannai Trio

Aligned with two whole runs of the quest on live: RSProx captures local 1001562 (revision 241: the start at
tick 5547, completion at 8101) and 75 (revision 227, Leagues V: start 3103, completion 5054, the brothers'
post-quest rewards at 5098-5137), with JunglePotion (revision 242.1) for Timfraku before and after Jungle
Potion (ticks 534-575, 1429-1469). Local 1001562 is on rsprox.com as fbeb42e0; the public recordings there that show the
quest are listed under "Public recordings" and cited by their first eight characters. The plugin is `server/plugins/quests/quests/TaiBwoWannaiTrio.Quest.js`
with its units in `server/plugins/quests/taibwowannaitrio/`; the words are the "Tai Bwo Wannai Trio"
transcript page, corrected from the same captures in osrsreboxed-db's `capture-sources.json` and with a
bullet-depth fix for Lubufu's menu in its `runtime-bindings.json`.

## Stages (varp 320, tbwt_main)

| Value | Set by (capture tick) |
| --- | --- |
| 1 | the continue past "Well then <title>, you would do better to ..." (local 1001562 t5486; JunglePotion t544, before Jungle Potion too) |
| 2 | the start prompt opening (t5544; JunglePotion t1458) |
| 3 | "Yes." on the prompt, with "You've started a new quest" before "Ok, I'll do it." (t5547) |
| 4 | the continue of the last son's "I will meet you in the village once you have helped my brothers and spoken to my father." (t7942) |
| 5 | Timfraku's "hands you a big stack of gold coins." box, with the 2,000 coins (t8097) |
| 6 | that box continued: completion and the scroll (t8101) |

The brothers' field NPCs (6235/6237/6239) are multinpcs on varp 320 at 0-5 and their house NPCs
(6236/6238/6240) at 6.

## Tiadeche (varp 321, tbwt_tiadeche)

| Value | Set by (capture tick) |
| --- | --- |
| 1 | the first talk, on the click (t6182) |
| 2 | "I will return only when I have caught a Karambwan." showing (t6195) |
| 3 | the baited vessel's hand-over box (t6216) |
| 4 | "Take a Karambwan vessel to my brother Tinsay..." showing (t6719) |
| 5 | Tinsay's crafting manual box (t7761) |
| 6 | the manual's hand-over box to Tiadeche (t7917) |
| 7 | his Fishing XP after the quest, with the box (ec55f06b t3030, f4b5faa8 t3225) |

## Facts the plugin relies on

- **Timfraku.** Until Jungle Potion is complete, the menu after "Well then ..." is only "Why should I leave?"
  and "Right, I'm going then.", and a second talk is "You again! Only a fool would
  ignore my instructions." with three answers, each "I said: begone!" (JunglePotion t534-575). Complete (the transcript's
  "If the player has completed Jungle Potion:"; the captures show varp 175 at 13, none at 12), the menu adds "Trufitus sent me." and "Ask about Village." (local 1001562 t5486), and a met player opens
  with "Trufitus sent me." (JunglePotion t1429). "Timfraku appears to concentrate very deeply." comes as "Then
  it must be true." is continued; the chatbox closes and "I cannot thank you enough..." follows 4 ticks later
  (t5511-5515). A refused start: "Are you ready to help me?", "What do I have to do?", the request and the
  prompt again (JunglePotion t1462-1469). During the quest "Ask about Village." opens the village menu, whose answers come
  back to it, and each answer about a son comes back to the menu of the three, as the transcript says (the village menu also
  in 1102, a Leagues recording, t15002-15024).
- **The reward.** The coins box shows coins_1000 (1003); once its scroll is closed Timfraku says "You should go
  and see my sons in the village. I think they have something for you." and the village menu follows (t8103).
  The scroll's model is the raw Karambwan at zoom 400, position 78,128, with jingle 153 (fbeb42e0 t8101, ec55f06b t2986,
  f4b5faa8 t3179, 8c29c761 t19111), and its lines "2 Quest Points", "5,000 Fishing XP", "5,000 Cooking
  XP", "2,500 Attack XP", "2,500 Strength XP": no coins (t8101; 75 t5054).
- **Lubufu.** The player says "Who are you?" before his answer. "What do you do?" leads to a menu of "What do
  you do with your Karambwan?", "How old are you?" and "What do you use for bait?", with "I could help collect
  the bait." once he has said what he does with his Karambwan (locals 1001562, 1000187 and 1000406 and 75 all
  ask "What do you do?" twice for it). "Talk about Karambwan..." is on his menu only for a player to whom he
  has named the Karambwan (fbeb42e0 t5658); one who only said "I wasn't going anywhere..." has the menu without it (8c29c761
  t16976, a21ec6db t3450, 2d599546 t1537). Both count once his own line shows ("I am Lubufu - the only fisherman who knows
  the secret of the Karambwan!", what he does, or the secret that dies with him), not once it is asked for. After the 20 Karambwanji each question ends with its answer, and he adds "Before
  you ask, the Shrimp and Parrot is just north of here, in Brimhaven." to what he does with his Karambwan (8c29c761 t17150,
  a21ec6db t3618, 2d599546 t1713). "What do you use to catch Karambwan?" goes on once two answers have been heard to the
  end, whatever was asked (8c29c761 t17120-17172, a21ec6db t3588-3642, 2d599546 t1680-1739); an answer walked away from does
  not count (ec55f06b t1014-1017, offered on the fourth). Then, "My, you're keen aren't you?", then as it is continued "Lubufu appears to
  think for a moment." with his think emote (857), and 3 ticks later his apprentice offer (t5801-5867; 75
  t3310-3352). "Lubufu teaches you a new fishing technique." is an item box of raw Karambwanji; "Lubufu hands
  you a Karambwan vessel." an item box of the vessel, with the vessel and 1,500 Fishing XP as it shows
  (t5939). The lost-vessel replacement comes with its box too (t5982). On no public recording, so from the
  Wiki: "Yes!" after turning the apprenticeship down is his first offer's (Transcript:Tai Bwo Wannai Trio), and
  the answers at his own fishing spot (4714; [fishing.md](../../fishing.md), "Karambwanji and karambwan").
- **Tiadeche.** "As you say, Bwana." continued: "Tiadeche attempts to use the Karambwan vessel.", the chatbox
  closes, he plays human_octopus_pot (1193) 2 ticks later and "Bwana! I cannot believe my eyes!" comes 12
  ticks after the continue (t6234-6246). Accepting his catch: "Tiadeche hands you his first catch!" box with the
  raw Karambwan, then his request (75 t3758-3769). Left before it, the next talk is "Can we return to the
  village now?" and the request (t6699-6730). The manual handed over: jingle 189 as its box is continued
  (t7920).
- **Tinsay.** "Tinsay pauses and then mutters to himself." as "Right ... what do you need?" is continued, his
  request 4 ticks later (t7467-7471). The rum box: he drinks it (human_drink_rum, 1194) as it is continued and
  speaks 4 ticks later (t7509-7513); "I'm thinking..." holds 4 ticks (t7536-7540); the sandwich box: he eats it
  (human_eat) the tick after and speaks 5 ticks after the continue (t7578-7583); the marinated bones box: he eats
  them with jingle 188 as it is continued, retches (human_wretch, 1196) 2 ticks later and speaks 9 ticks after
  the continue (t7681-7690; 75 t4918-4928). The vessel for Tiadeche: "Tinsay studies it..." as its box is
  continued, the manual's box 4 ticks later (t7756-7761). What he asked for goes from "Yes, I have it
  right here." straight into its box (t7502-7505, t7572-7575, t7674-7678; ec55f06b, f4b5faa8 and 8c29c761 alike); the
  Wiki's "Well, hand it here then." is kept for a player who has something else, or nothing.
- **Tamayu.** The watched hunt: the player at 2520,4568, Tamayu (4705) at 2523,4567 facing the Shaikahan (4709)
  at 2524,4567, the camera on 2523,4567 (height 160) from (2518,4571), (2524,4575), (2525,4563), (2529,4567),
  (2530,4571), (2528,4564) at height 350, rates 232; back 25 ticks later with his three lines (t7097-7130), the first of them "Shaikhan
  is at present far too agile for me!" (fbeb42e0, ec55f06b, f4b5faa8) or "I simply cannot match the Shaikahan's agility!"
  (8c29c761 t17868, ad3d17b3 t21206). A blow falls every 3 ticks: his (428, the beast's 1200) with sounds 2556 and 1264, or
  the beast's (1199, his 430) with 1262 and one of 513-516. The side tabs, the minimap and the cutscene state stay as they
  were. The player is put down by the mine, not where they set off: 2845,3040, 2842,3042, 2846,3041, 2841,3040 or 2843,3048.
  The win: 14 ticks in the player is at 2537,4568 and Tamayu (4706) at 2541,4565, the camera at (2552,4566)
  height 700 on (2541,4565) height 320; "The end approaches, Shaikahan!" 2 ticks later, "Gods! Witness this
  triumph!" and jingle 190 6 after that; every blow of this pair is his, the fourth with the beast's death, 1263, for
  1264, while the first pair fights on; back at 30, always at 2848,3040 (t7223-7253; ec55f06b t2002-2033, f4b5faa8
  t2010-2045, 8c29c761 t17952-17980, ad3d17b3 t21290-21328). About the arena: two pelicans, a cormorant and seaweed at
  2529,4583, 2542,4582, 2512,4591, 2555,4545 and 2556,4574 (the last two fbeb42e0 t7237). The potion and the spear are item boxes;
  after the potion's "Thank you Bwana. Now I must prepare for my next hunt." he drinks it (human_eat) and speaks
  4 ticks later (t7168-7172); with his first potion, before the spear or after it (8c29c761 t17905-17911), the player says only "I've noticed you
  commenting on the Shaikahan's agility. Try drinking this potion." (t7155; 75 t4569). The monkey corpse box:
  he skins it (human_cooking, 896) as it is continued and "Tamayu hands you some monkey skin and bones." comes 4
  ticks later with them (t7316-7324). After the quest: "Tamayu trains you in fighting technique." is a message
  box; the XP and the spear come as it is continued (75 t5102-5103).
- **Chat heads.** 258 lines carry their recorded animation (`data/tai-bwo-wannai-trio-chatheads.json`), by whom the
  player talks to, who speaks and the words. All the public recordings agree on every line, except the titles in Timfraku's greetings (see "Recorded differences"). "..." is 562 to Tiadeche and 588
  to Tinsay. Timfraku's thanks to an adventurer and to a wayfarer have their recorded 588 (fbeb42e0
  t8077, ad3d17b3 t22285). A line no recording has keeps the default, and so do the NPCs' own pages.
- **At home.** Tiadeche's and Tinsay's XP comes with their item box (ec55f06b t3030, t3087), Tamayu's with his spear's
  box (ec55f06b t3148).
- **Items.** Raw Karambwanji on a vessel loads every empty vessel, the tick after the click then every 2 ticks,
  with no message (t6004-6007). A tinderbox on jogre bones is lit as logs are: the bones on the ground, "You
  attempt to light the Jogre bones." and human_createfire, the roll 3 ticks later, a step aside, and the tick
  after "The fire catches and the bones begin to burn." with the Burning bones loc (3862, rotation 1), sound
  2596 and 90 Firemaking XP; the fire burns 35, 37 or 47 ticks (fbeb42e0 t6824-6859, f4b5faa8 t1614-1651, ec55f06b t1592-1639)
  and the tick after it the burnt bones lie there, the player's alone and gone in 75 ticks (t6860, t1652, t1640). Raw-paste burnt bones on a fire: "You marinate the burnt bones perfectly.", human_firecooking, sound 2577
  and 100 Cooking XP (t6980; 75 t4297). Grinding: "You grind the raw Karambwanji to form a sticky paste." and
  "You grind the cooked Karambwan to form a sticky paste." (poorly cooked Karambwan) on Herblore's grinding loop,
  human_herbing_grind and sound 2608 (t6871-6876, t6998-7000); "You grind the raw Karambwan to form a sticky paste." (rsprox.net 1653, revision 226, a normal
  world, t558-563; the poorly cooked one t1251-1256). The raw paste on a dragon dagger and the poisonous one on a dagger or on
  bolts: "Nothing interesting happens." (1653 t569, t1277, t1282). "You smear the poisonous Karambwan paste over the
  spear." (t7004). "You sandwich the seaweed in the monkey skin." (t7331).
- **Wiki.** Firemaking 30 for the tinderbox; jogre bones on a fire only heat ("You heat the bones over the fire,
  but they don't look any different."); a furnace burns them for 25 Cooking XP; only the poisonous paste
  poisons spears (Karambwan paste); cooked-paste bones explode for 2 damage (Pasty jogre bones); a tinderbox's
  failed light retries (Burnt jogre bones), on Firemaking's lighting chance.

## One manual, one vessel

Ours: no public recording tries for a second one.

- Tinsay writes a manual for a vessel only between Tiadeche's request and the manual's hand-over, and only for a player who has
  none: pack, bank, grave and their own on the ground all count. Otherwise the vessel stays with the player, and a lost manual
  can be written again.
- "Actually, I've lost my Karambwan vessel." is on Lubufu's menu only for a player with no vessel in the pack, noted or not, the
  bank or a grave. One on the ground doesn't count: each recorded replacement is asked for just after dropping the old one
  (fbeb42e0 t5949-5982, ec55f06b t1144-1152, 8c29c761 t17270-17279).

## Left half-way

Ours, as no recording leaves a scene: every hand-in, hand-out and pause can be walked away from, closed with Escape, left by
a teleport, a death or a logout at any step.

- A box takes its item only if the player still has it; otherwise the talk ends there with nothing changed.
- What a hand-in is exchanged for comes with its own box only: Tinsay's manual for the vessel, the skin and bones for the
  monkey. The talk over before that, however it ends, the vessel or the monkey comes back; a logout or a server stop still
  gives the manual or the skin, as before. The empty vessel Tiadeche gives back never leaves the pack.
- Each pause and each hunt belongs to the talk it came from. With that talk closed, or another chatbox in its place (a
  dialogue, a message or item box on its own, a menu), nothing more of it plays: no line, message, animation or sound, and the other chatbox is left alone. A hunt is then off, still to
  be watched, and the player is back where they set off.
- A line, box, menu or pause still open when the player has been moved away (`moveTo`, a teleport), has died or is on the way
  out with a teleport is over: continued, chosen or waited out it moves no stage, takes and gives nothing, trains nothing,
  opens nothing and starts no hunt. One guard, `Talk.TaiBwoWannaiTrio.js`, holds every talk of the five: the quest's units hear
  a dialogue event only through it. A player moved away, teleporting (spell or tablet) or killed while Tinsay studies the vessel
  or Tamayu skins the monkey gets what they handed in back (a stuffed monkey as the corpse and its seaweed).
- "I'm thinking...", the sandwich, and Timfraku's words after the scroll do not start again behind a player who has left,
  nor during a teleport's wind-up (a broken tablet closes the scroll at once and lands three ticks later).
- Tiadeche with the manual already his takes the talk up at "Will you return to the village now?", so the last brother's
  goodbye is always reached and he asks for no second manual.
- A player who is dead, or on the way out with a teleport, lights no bones and baits no vessels.
- What a full pack has no room for lies at the player's feet (the transcript).

## Hut doors and the tribal statue

Bamboo Door (loc 779) at 2782,3057 (Tiadeche), 2792,3054 (Tinsay) and 2802,3058 (Tamayu) is a wall on the east
edge of its tile; the hut is west of it. Once the quest is complete, Open walks the player through it, in or out
(`Village.TaiBwoWannaiTrio.js`). Nothing is swapped for good.

- **Recorded.** Synth sound 40 and one step across the doorway. In from the east: sound and step on the same tick,
  one tick after the player is beside the door (03030 t1225-1227, t1465; 559 t14504-14505; 1779 t106-109; 75
  t5095-5096). Out from a tile inside: the sound plays when the player reaches the door's tile, the step follows
  two ticks later with busy (varbit 12393) on for the tick between (75 t5112-5115; 559 t17172-17175; 03030
  t1419-1423); from the door's own tile, sound and step on the click's tick (03030 t1453). On the regular world
  (03030, revision 231) the doorway holds an inviswall (38848) on the door's tile and the open leaf (loc 780,
  rotation 3) on the outside tile, both for two ticks. The Leagues recordings (75, 559, 1779; revision 227) send
  no loc change; the doorway there is silent, and the regular world's is what is built here. 790 and 792 (Grid
  Master) click the door from far away and never reach it.
- **Ours.** Each player sees their own open doorway (as the Hardwood Grove's doors, Cleanup), so two players
  never hold each other's. A second click while crossing does nothing. The step is a force movement, as the
  Cooks' Guild door's, run by a task of its own: a `cancelTasks(player)` from elsewhere cannot strand the hold,
  the flag or the open doorway, which are all given back once the crossing ends however it ends. A teleport (or
  any move) between the sound and the step cancels the step, or lands after it: the player ends where it put them.
- **Statue.** After the quest and Tinsay's repair: the player kneels (human_pray), "You recharge your Prayer
  Points." (a filterable line, written as the altars write it since revision 240) and sound 2674 play as the Prayer points are restored (03030 t2110-2115). Then it
  follows the prayer altars: full Prayer only says "You already have full Prayer Points.", the Prayer drain is
  reset, a dying player gets nothing and the altar events go out (the Desert and Falador diaries and the Lumbridge
  diary only credit their own altars by place; Leagues' prayer-restore counts it).

## Public recordings

rsprox.com, normal worlds: fbeb42e0 (revision 241), ec55f06b, f4b5faa8 and 8c29c761 (243) play the whole quest; ad3d17b3
(243) is read from Tamayu to the end, 2d599546 and a21ec6db (243) from the start to Tiadeche's request. a916d5c9 and
9d2729d2 (243) show Tamayu's stall. rsprox.net 1653 (226, normal world) has the pastes and the poisoned spear, after the quest. A search by speaker finds no other recording of Timfraku, Lubufu or the brothers.

## Journal

`server/plugins/quests/taibwowannaitrio/Journal.TaiBwoWannaiTrio.js` marks the source of each line.

- **Recorded:** the started page (rev 227) and the page once Tiadeche has asked for Tinsay's instructions, with all of Lubufu's
  section (rev 243). Tiadeche's name is struck out there already.
- **Quest Helper's own texts** (TaiBwoWannaiTrio.java), letter for letter, "I have give him" included: Tiadeche before his catch and
  after Tinsay's instructions, Tamayu's hunt, potion, spear and win, and Tinsay's rum, sandwich and bones.
- **The RuneScape Wiki's** "Transcript:Tai Bwo Wannai Trio/Journal": the finished page. That is RuneScape 3's journal, so OSRS may
  word it differently: it counts as ours until a recording shows it.
- **Ours:** what is still to do for each son between those lines, the order of the sons' sections, and that the finished page names
  a son's gift only once he has given it.

## Recorded differences (Wiki values kept)

- Changed to the recordings' words: Timfraku's thanks are "Adventurer, please accept my eternal gratitude!" for a
  roving adventurer (RSProx 911547 t8077, 923991 t3158) and "Wayfarer, ..." for a wandering wayfarer
  (971032 t22285, 970559 t19091); the Wiki has "Roving adventurer, ..." and "Wandering wayfarer, ...". "Explorer, ..." for a
  travelling explorer is ours, by the same pattern: no recording has it.
- Changed to the recordings' words: while the quest runs Timfraku's greeting is "Welcome back, adventurer." (RSProx 910220, Leagues V;
  1102, Leagues VI), not the Wiki's "Welcome back, roving adventurer."; "wandering wayfarer" and "travelling explorer" drop their first
  word the same way (ours, by the same pattern); "Welcome back, Nobody." has none.
- Live words these lines differently from the Wiki transcript, whose wording is kept: "You ask too many
  questions! Now begone!" (the Wiki has a full stop; JunglePotion t553); and
  Lubufu's menu ends "Leave..." when it has "Talk about Karambwan..." (fbeb42e0 t5658), "Leave" when it hasn't.

## Not covered

- Ours: the timings of the other titles' welcome-backs and rewards, the Wiki's failure branches (wrong bones,
  wrong rum, the partial potions, the plain and poisoned spear hunts' outcome lines are the Wiki's, played
  after the same 25-tick hunt).
- Ours, in the hunt: his blows and the beast's come equally often, as do his two first lines; which of the recorded tiles
  the player comes back to; and that the hunt is the player's own, where live's arena is shared. Live starts the camera one
  to seven ticks after the move, once the client has the map; here it is always one (two for the win), as fbeb42e0.
- Ours: clicks are held in the arena, a teleport out of it is refused, and a death there (poison) leaves the grave where
  the player set off and the hunt unwatched. Once the player is dead or moved away nothing more of the hunt is seen or
  heard, and the talk it was in is over.
- Ours: that Lubufu still says "Keep off my fishing spot, whippersnapper!" during the quest, up to his lesson
  (the Wiki has it before the quest), and the message at his spot once the quest is complete.
- Inferred: that Lubufu's offer needs "What do you use to catch Karambwan?" as the question after two answers. In all six
  recordings the offer follows that question, so none shows another one asked then; here another only ends with its answer.
- Ours: whether Lubufu's counted answers and his bait offer survive a logout (saved here), that "What does Karambwan taste
  like?" counts and ends like the other three, and that "What do you do?" and "Do you have
  any children?" name the Karambwan to the player too.
- Ours: a player saved on one of the two tiles a hunt puts them on (2520,4568 and 2537,4568) starts beside Tamayu at login; one
  anywhere else in the arena was put there by something else and stays. So does one moved about the arena in the middle of a hunt,
  which is off there and then.
- Ours: that the jogre bones burn for any time between the shortest and the longest recorded, equally often.
- Ours: the message for raw-paste bones that weren't burnt (the burnt bones' line is used), and for grinding a
  properly cooked Karambwan.
- The way to Tinsay is not this quest's: the Rock slide is an Agility shortcut (`agility-shortcuts.json`, 1 XP,
  as t7386) and Cairn Isle's bridge is Shilo Village's ("You manage to keep your balance on the bridge.", 10
  XP, as t7397); neither was re-checked against this capture.
- The huts' bamboo doors: the refusal before the quest is the Wiki's, with the recording of it (930028 t506-510,
  stage 0). No recording has a door used at stages 1-5, so the refusal is kept until the quest is complete
  (ours).
- The statue's refusal ("You do not have permission to pray here.", 930036 t5801-5805) is recorded; that it needs
  Tinsay's repair to be done is ours, since the recorded players had either finished the quest or not met the
  brothers.

## Runs

### 2026-11-17 · agent · claude-opus-5-5

- Capture alignment against local 1001562 and 75 (and JunglePotion for Timfraku), from a checkpoint per
  conversation: `server/tests/tai-bwo-wannai-trio-capture.test.cjs`.

### 2026-12-24 · agent · claude-opus-5-6

- The scroll, the brothers' XP, Tinsay's hand-ins, Lubufu's questions, the burning bones, the hunts and the chat heads
  against the public recordings, with real packets: `server/tests/tai-bwo-wannai-trio-rsprox-parity.test.cjs` and
  `server/tests/tai-bwo-wannai-trio-chat-heads.test.cjs`. Not played in a client.
- Every hand-in, hand-out and pause left at each step by a step, a far walk, a teleport spell, Escape, the run orb, a death
  and a logout, and with the item gone or a full pack: `server/tests/tai-bwo-wannai-trio-interrupted.test.cjs`.
- Every line and option of every talk, continued or chosen after the player was moved away:
  `server/tests/tai-bwo-wannai-trio-stale-lines.test.cjs`.

### 2026-12-21 · agent · claude-sonnet-5-5

- Hut doors and the statue after the quest: `server/tests/tai-bwo-wannai-trio-doors.test.cjs` (real object clicks
  at all three doors, before and after the quest, from outside, from the door's tile and from a tile inside, the
  ticks, sound 40, a second click, a teleport mid-walk, the statue).

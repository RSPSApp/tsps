# Stronghold of Security

The Stronghold of Security lives in `server/plugins/areas/strongholdofsecurity/`. Its data is `server/plugins/areas/data/stronghold-of-security.json`: the floors, their objects, rewards and destinations, the first door's greeting, the 35 security questions, and the boots.

## Sources

- **An rsprox capture of a full run:**
  - the entrance;
  - floor 1's portal and chest;
  - floor 2's doors and questions (one answered wrongly) and its ladder warning;
  - floor 3's chest;
  - floor 4's doors, Solztun and the Cradle of Life;
  - the bone chain back up.
- **The Wiki:** the doors' transcripts, the reward coins, the portals' combat levels, and the pages cited below.
- **16 rsprox.com recordings** (revisions 241 to 243) of the first door and the ones after it: 0da9d509c88d40948ac629dc13dc8a11, 0ea7b406752546fab4f0c2f99642d5c5, 1eb8dbe037c64e95a68d1482e0f8b481, 3191da8428044e688cba2c652e1a1eee, 31b5201745d344518e43a4da6f986b56, 3c9ff5b0379d4e4cb0a5fa1a25f7e11a, 462a42babb7345ccb7c42a952aa8348f, 572f7d5dead94899a8981174009ee807, 5cf2495e74c0457eb4f75c17825d697f, 6b4ba7da5cbf4984b3fd6b3672eae4cd, 74938f9aaa0948ed964b0af3a92708aa, b5de517606464f2cb1a19334be0d92d6, c05ffc94f3a34b7ca9eaeff042f5feac, cc7613ae157e49439c48f565a249da63, ec7dc2f30f5041d5b16e03df7ede884e and ff298b272aa3422bacb43862f3a02bec.
- **The cache's map:** the positions the run didn't visit.
- **Others:** cited where used below.

The questions, their options in the order shown, and the responses are the Wiki's Transcript:Gate of War, Rickety door, Oozing barrier and Portal of Death (revisions 15407387, 15407390, 15407394 and 15407396), which all have the same 35. The 39 door speeches in the rsprox.com recordings have exactly those words, page breaks included (`server/tests/fixtures/stronghold-gate-of-war-boxes.json`). One full stop is ours: the transcripts leave it off "Incorrect! Well done for declining to offer but make sure to report players asking for your account details.", and the Wiki's Doors table has it.

## The doors

The doors are Gate of War, Rickety door, Oozing barrier and Portal of Death. They come in pairs with a gap between them; a pair's two doors lie along the passage, on the same axis, and may be mirrored.

| Moving | Question? |
| --- | --- |
| Into the gap | No, but the first door greets (below) |
| Out of the gap | On each click, about 7 times in 10; otherwise you pass freely |
| Anywhere, in a league, Grid Master or on a Deadman world | No |
| Anywhere, once all four rewards are claimed (Wiki) | No |

**The free pass is an estimate.** The Wiki's Stronghold of Security page (revision 15431281) says in its Trivia: "These doors also have a chance to not prompt such questions." It gives no number. In recordings of ordinary worlds, by players who had not finished the Stronghold, 38 of 123 clicks on the way out passed without a question: 31%, with a 95% range of 23-40%. Here it is 30%. Each click rolls again, also at a door that has just asked. None of the 78 recorded ways into a gap asked, and neither did any of the 88 ways out in leagues and Grid Master. On a Deadman world the doors never ask either (the Wiki's Changes, 27 November 2024, for special worlds); no recording of them there was looked for. Count Check's offer is unchanged.

**The tips.** The Wiki's door transcripts have a door say one of two things before its question, at random: "Why not upgrade to a Jagex Account for the latest two-factor authentication options?" or "Don't forget to set up two-factor authentication options for your account!". How often is not known: none of the 86 questions in the rsprox index on 28 December 2026 had one (19 recordings, revisions 240 to 243), which puts it under 3.5% (95%). Here it is 2%, either tip as likely, for every player who is asked. Whether live leaves out accounts that already have two-factor authentication is not known.

**Any answer passes.** The door gives that answer's response, and on its continue, opens. Two recorded wrong answers passed (rsprox 900071, tick 2580; 911348, tick 990); one was followed by a new question (911348, tick 982). The Wiki's transcripts have every wrong answer lead on to another question, the two recorded ones included, so when that happens is not known. No rsprox.com recording has a wrong answer: each of the 51 wrong responses was searched for there on 24 December 2026.

**The dialogue:** the door speaks as its floor's door NPC: the head (Gate of War 2494, Ricketty door 2495, Oozing barrier 2496, Portal of Death 2497) playing `door_chathead` (4281), under the name "Gate of War", "Rickety Door", "Oozing Barrier" or "Portal of Death", as captured (the Gate of War in rsprox 1723, the Oozing Barrier in rsprox 911377). The lines are "To pass you must answer me this: …", then the options, then the response. A speech of more than four lines takes a second box, broken as live breaks it: "… internet provider etc. How should you", then "react?" (rsprox.com, 5cf2495e74c0457eb4f75c17825d697f, ticks 745-746).

**Passing a door:**

| Tick | What happens |
| --- | --- |
| The click, or two ticks after the last step of the walk there | `busy` = 1, animation 4282 and sound 2858 |
| +1 | The player moves through the wall to the next tile |
| +2 | `busy` = 0 and animation 4283 |

A question opens on that same first tick. After it, the table starts again from the response's continue: the animation then, the move a tick later (rsprox 911377, ticks 2722-2732).

**The first door's greeting:** the first Gate of War (19206 and 19207, at 1858,5238 and 1859,5238) greets everyone who goes in through it, each time: "Greetings Adventurer. This place is kept safe by the spirits within the doors. …" and "Please pass through and begin your adventure, beware of the various monsters that dwell within." The first time ever, the player then says "Oh my! I just got sucked through that door... what a weird feeling! …". A click on the door or the floor in the tick before that line does not close it (rsprox 3275: the next door clicked for tick 377, on which the line opens and stays; the click for tick 378 closes it).

- All 18 ways in through it on rsprox.com start with the greeting, in 16 recordings: on later visits (0da9d509c88d40948ac629dc13dc8a11, ticks 316 and 1710) and with the first two floors' rewards claimed (b5de517606464f2cb1a19334be0d92d6, tick 3054, `sos_emote` varbits 2309 and 2310 on at login) too. So do the three on rsprox.net, in leagues and Grid Master (1723, tick 9506; 1844, tick 6978; 3275, tick 373).
- The player's own line follows in six of them, never twice in one recording (5cf2495e74c0457eb4f75c17825d697f, tick 722; 6b4ba7da5cbf4984b3fd6b3672eae4cd, tick 16305, but not on the same player's return at tick 19023; rsprox 1723, tick 9512).
- The pull is one tick shorter than at the other doors:

| Tick | What happens |
| --- | --- |
| The greeting's last continue | `busy` = 1, animation 4282 and sound 2858 |
| +1 | The player is through, with animation 4283; `busy` = 0, unless it is the first time |
| +2, the first time | The player's line (chathead animation 574) |

- Ours: a player who has finished the Stronghold is greeted like everyone else, since no recording has one at the first door. On a Deadman world the door greets as it does in leagues, which got the same change (the Wiki's Changes, 27 November 2024). A character who had claimed a reward before this was recorded counts as having been through. Live sets `busy` as soon as a door speaks and, the first time, clears it when the player's line is continued; here it is on only while the door pulls the player through.

**Double doors:** where a door is two leaves side by side, a leaf can also be opened from in front of the other one. The player lands behind the leaf they clicked: from 2137,5263 to 2138,5262 (rsprox 339, ticks 1150-1151), and the same on floors 2 and 4 (rsprox 1844, ticks 7767-7768; rsprox 1768, ticks 726-727).

## Getting around

- **The entrance** (20790, Barbarian Village): a move to 1859,5243, then "You squeeze through the hole and find a ladder a few feet down leading into the Stronghold of Security."
- **Count Check's teleport** (`CountCheck.StrongholdOfSecurity.js`): in a league or Grid Master he offers one trip to the entrance (3081,3421) to a player who has never been inside: the standard teleport on the click, the arrival three ticks later with `sos_teleported_by_count` (varbit 5371) set (rsprox 234/03275 ticks 361-364, 227/910391 ticks 4737-4740). On a main game world he answers "No!" (Wiki, since 3 November 2026). A character who went inside before this was recorded, and claimed no reward, can still take the trip once.
- **Down** (Ladder 20785, Ladder 19004, Dripping vine 23706):
  1. the warning (579, "Are you sure you want to climb down?"); `cws_warning_4` (varbit 3854) counts up each time it's shown;
  2. on "Yes": animation 828;
  3. a tick later: the spam line "You climb down the ladder to the next level." and the next floor (2042,5245; 2123,5252; 2358,5215).

  "Don't ask me this again" skips the warning from then on. Going down to floor 2 completes the Varrock easy diary task "Enter the second level of the Stronghold of Security".
- **Ropes and chains:** floor 1's Spikey chain, floor 2's four Ropes and floor 3's Goo covered vine climb back to the start of their own floor (its arrival tile), as the Stronghold notes say: "All ropes and chains will take you to the start of the level that you are on." (Wiki, Transcript:Stronghold notes, revision 14330815; the Goo covered vine's page, revision 15334176, agrees). They climb as floor 4's Bone Chain does (below), its two spam lines included: animation 828 two ticks after the arrival, the first line a tick later, and the second with the move a tick after that. Bandit-HaxUnit's local rsprox recording 1000342 (revision 227, a Leagues V world, ticks 9879-9883) shows this for floor 2's rope at 2040,5208, with the move to 2042,5245. Ours: the Spikey chain and the Goo covered vine climb as the rope does.
- **Up:** the ladders and vine climb as any ladder does (`ladders:climbUp`). Floor 1's go to the surface; the others, floor 4's Boney ladder (23921) included, land at the start of the floor above (its arrival tile). The Wiki's Dripping vine page (revision 15334175) has the vine climb "back to the start of the Catacomb of Famine"; the Boney ladder's (revision 15334173) only "back up to the third floor", and floor 2's ladder has no page; Shortest Path's transports (`server/plugins/agent/data/transports.json`) land both on the floor above's start. No rsprox.net capture shows an up-ladder. Floor 4's Bone Chain (rsprox 1723 ticks 10235-10239 and 3275 ticks 887-891): a tick after the arrival the player faces it, a tick later the climb animation (828), a tick later the spam line "You shin up the rope, squeeze through a passage then climb a ladder." and a tick after that "You climb up the ladder which seems to twist and wind in all directions." with the move to 3081,3421. The player is held in place until then. Clicked from beside, it starts on the click's tick: the arrive delay only follows a step (osrs-docs, Delays; rsprox 1044, the Slayer Tower chain).
- **The portals** (the spam line "You enter the portal to be whisked through to the treasure room.") work once the floor's reward is claimed. On floors 1–3 they also work from combat level 26, 51 and 76 (Wiki). Otherwise floors 1-3 answer "You are not of sufficient experience to take the shortcut through this level." (a player's report on the Wiki, Talk:Portal (Stronghold of Security), revision 14995018), and floor 4 "You must have completed this level to take this shortcut." The floor 1 portal therefore opens at combat 26+ before its reward is claimed; that is the Wiki's shortcut, not a bug, and a lower combat level is refused.

## The dead explorer

The dead explorer (`sos_skelly_bag`, 1860,5240) just inside the entrance gives the Stronghold notes. The texts are the Wiki's Transcript:Dead Explorer (revision 15402476), the order, animation and sound Bandit-HaxUnit's local rsprox recording 1001332 (revision 240, ticks 767-773):

- **Not owning the notes:** on the search, `human_pickpocket` (881), sound 2581, the notes and the message box "You rummage around in the dead explorer's bag....."; then "You find a book of hand written notes.", and the next continue closes the chatbox. Owning counts the unnoted notes in the inventory, worn items and the bank (`Bank.owns`), as for other "only if unowned" items.
- **Owning them:** the game message "You don't find anything."
- **Full inventory:** the message box "I'd better make room in my inventory first!"
- **Timing:** clicked from beside, the search acts on the click's tick, as recorded; walked up to, it waits out the arrive delay (osrs-docs, Delays), and a Search click during it is ignored. Ours: the refusals come at once, before the delay, as the spade's full-inventory line does (rsprox 233/00468 tick 496).
- **Ours:** a player who owns the notes gets "You don't find anything." whatever their free space (they would get nothing anyway, so asking them to make room would mislead).

## The Stronghold notes

Read on the notes (`sos_stronghold_book`, 9004) opens the indexed book (680) "Stronghold of Security - Notes": a contents page ("Chapters") with seven entries, and 16 pages in all, each chapter starting on a new page with its heading in `#000080`. The title, pages, line breaks and colour follow the Wiki's eight interface images of the item (Stronghold notes (interface, 1-8).png), and the text matches the Wiki's Transcript:Stronghold notes (revision 14330815). The book is `server/plugins/areas/data/stronghold-notes.json`. Bandit-HaxUnit's local rsprox recording 1001332 (revision 240, ticks 777-801) shows a read of the notes: the same 16 pages, the read animation (`human_readbook`) on Read, the page-turn animations, and the stop on close. No recording clicks a contents entry of the notes; rsprox 331 shows another book in the same interface (The Little Book of Embalming) opening the spread its chapter's heading is on.

On a free-to-play world with the `Quests` plugin turned off, the book opens but its buttons do nothing: there only `Quests` registers the indexed book's buttons (`registerQuestWidgets`). Registering them from this plugin would come first, as plugins load in path order, and would drop the skip for bots that `Quests` adds to the quest list's player hooks.

## Rewards

| Floor | Object | Coins (Wiki) | Emote (varbit) | Jingle |
| --- | --- | --- | --- | --- |
| 1 Vault of War | Gift of Peace | 2,000 | Flap (2309) | 157 |
| 2 Catacomb of Famine | Grain of Plenty | 3,000 | Slap Head (2310) | 179 |
| 3 Pit of Pestilence | Box of Health | 5,000, plus every stat restored ("You feel refreshed and renewed.") | Idea (2311) | 177 |
| 4 Sepulchre of Death | Cradle of Life | — | Stamp Foot (2312) | 158 |

**A chest:**
1. sound 1247 and its opening line ("The box hinges creak…" / "The grain shifts in the sack…");
2. on continue: the emote varbit, the coins and the jingle;
3. "...congratulations adventurer, you have been deemed worthy of this reward. You have also unlocked the X emote!".

Opened again: "You have already claimed your reward from this level." A claimed reward is also what counts as the floor being done. The emote tab's cache scripts read the varbits, which are restored on login.

**The Cradle of Life:**
1. sound 1246 and two message boxes;
2. two double item boxes (interface 11) showing the boots;
3. the skill-multi choice "Select the boots you want.": Fancy boots (9005), Fighting boots (9006) or Fancier boots (28672);
4. then the item box "You claim your prize: …<br>You have unlocked the 'Stamp Foot' emote.".

It can be searched again for more boots. OSRS gates the boots on 2FA and a Jagex Account; neither exists here, so all three are offered.

**The Notice** (`sos_thankplayers`, 7054, at 2349,5211 beside the Cradle): Read walks up to it and opens the twelve-line scroll (`messagescroll2`, 221) that thanks the players whose questions the 2018 rework took ("Thanks to the following who made an offering:"). The lines are those of rsprox 3211 (rev 232, normal world, clicked at tick 643, open at 646), the same as the Wiki's Transcript:Notice. They are in `server/plugins/objects/data/message-scrolls.json`, which `MessageScrolls.plugin.js` reads.

## The skull sceptre

`Sceptre.StrongholdOfSecurity.js`, with its data under `sceptre` in the JSON.

**Sources:**
- rsprox captures (recordings 1768, 1844, 3121, 3211): the three combines and Invoke, with an unimbued and an imbued sceptre.
- The Wiki (Skull sceptre, Bone fragments): charges, recharging and the Wilderness limit.
- Solztun's Wiki transcript: the imbue.

**Combining** removes both items and shows the result in an item box (interface 193):

| Used together | Makes | Box text (captured) |
| --- | --- | --- |
| Right + Left skull half | Strange skull | "The two halves of the skull fit perfectly, they appear to have a fixing point, perhaps they are to be mounted on something?" |
| Top + Bottom of sceptre | Runed sceptre | "The two halves of the sceptre fit perfectly. It appears to be designed to have something on top." |
| Strange skull + Runed sceptre | Skull sceptre | "The skull fits perfectly atop the sceptre. You feel there is great magical power at work here, and that the sceptre has N charges." |

A new sceptre starts with the most charges the player can hold (Wiki).

**Invoke**, from the inventory or worn, teleports to 3081,3421. The capture shows the standard spellbook teleport (`human_castteleport`, `teleport_casting`, sound 200, landing on tick 3), so it uses the shared `TeleportType.NORMAL`. It works up to level 20 Wilderness (Wiki). On landing it spends a charge and says "<col=7f00ff>Your Skull Sceptre has N charges left.</col>" (captured). It also completes the Varrock hard diary task "Teleport to Barbarian Village with a skull sceptre" (one capture, on a Leagues world). **Divine** gives the same message.

**Charges (Wiki):**
- The maximum is 10, plus 4 for each Varrock diary tier done (up to 26).
- Every unimbued sceptre shares one pool. The one that spends the last charge crumbles, and the pool is full again.
- The server keeps the charges spent, not the charges left, so a sceptre never used is full and a new diary tier adds its charges straight away.

**Solztun** imbues "any Skull sceptres the player has": the ones carried, worn and banked all become Skull sceptre (i). He also sets `sos_sceptre_imbued` (varbit 5638), which is restored on login, and every sceptre made afterwards is imbued.
- His transcript runs as usual. The plugin answers its conditions: he needs a sceptre plus Fancy, Fighting or Fancier boots in the inventory.
- The server has no Authenticator, so the account always counts as safe, as it does for the Cradle's boots.
- Using a sceptre on him plays his "using a skull sceptre on him" variant.

**An imbued sceptre** never crumbles and can be recharged, up to its maximum (Wiki):
- a piece: Right skull half, Top of sceptre and Bottom of sceptre give 3 charges each and the Left skull half 5, all +1 per diary tier;
- bone fragments: one charge each, and only the fragments needed are used.

**A chisel** breaks an unimbued piece, combined piece or whole sceptre into the bone fragments its pieces are worth (Wiki: 14 for a sceptre without diary tiers).

**Not captured:**
- "Your Skull Sceptre crumbles to dust."
- "Your Skull Sceptre has no charges left." (an empty imbued sceptre)
- "Your Skull Sceptre is already fully charged."
- "You chisel the … into N bone fragments."
- The charges message with 1 charge left. It is sent as "1 charges", as written in the captured template.

## Combat

Floor 1 (the Vault of War) is multi-combat, and floors 2-4 are single-combat: a `multi-combat` zone in `server/data/definitions/world.json` covers floor 1's map square (Wiki: Stronghold of Security, revision 15402845, and Multicombat area, revision 15307059; in rsprox 1723 `multiway_indicator` stays on throughout floor 1 and goes off on arrival at floor 2).

## Not modelled

- **Solztun's `sos_brother_found` varbit (5639).** His transcript dialogue plays as for any NPC.
- **The ladder warning's exact varbit meaning:** the capture shows it counting up. The "don't ask" choice is kept server-side.
- **Messages not captured:** the Cradle when you have no inventory space, the line when reclaiming boots (written without the emote part), and floor 4's portal refusal.
- **A wrong answer leading on to another question:** the Wiki's door transcripts have it; see The doors.
- **The rumble and the shaking screen of the doors' tips:** the Wiki's transcripts have both with each tip. No recording shows a tip, so the sound and the strength of the shake are not known, and neither is played.
- **Arrival timing:** counted from the arrival, the portals, the entrance and the ladders down act a tick earlier than in rsprox 1723 and 3211, which show the arrive delay the ropes and the Bone Chain follow (above).
- **Floor 4's skeletons** (2520-2526) hit at most 1: the NPC data has no max hit for them, and the Wiki only gives "max hit = 10?" (Skeleton (Stronghold of Security), revision 15215935).

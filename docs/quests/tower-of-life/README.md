---
quest: Tower of Life
key: tower_of_life
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Tower of Life

The plugin (`server/plugins/quests/quests/TowerOfLife.Quest.js`, with `toweroflife/Puzzles.TowerOfLife.js` and
`toweroflife/Scenes.TowerOfLife.js`) follows one whole run of the quest on live OSRS: the user's RSProx capture
`TowerOfLife.bin` (revision 242.1, SHA-256 `05d16331089ad679508d79b71a80eb17db86e4c1e62849f84fc340dd8249c51a`).
Ticks below are that capture's unless a public recording is named. The "Tower of Life" transcript page (OSRS Wiki) gives
the talks' order and menus; the words, the lines one chatbox holds and the chat heads are the public recordings'.

## Public recordings

Both are whole quests on rsprox.com, revision 243:

- f82409b7009a44c5a18eb9b3e21e8fa2, ticks 202-2791, read from start to end;
- 0aa6caa37b274465b89edc1f63b2a2e1, ticks 5470-7830, the second reading of each talk and scene.

Two things are in one of them only: the plant's line with the trousers had (the first, tick 662) and the first three boxes
of Effigy's start (the second, ticks 5470-5477; the first begins at the fourth).

Every talk they show is in `server/tests/fixtures/tower-of-life-recorded-talks.json`, and
`server/tests/tower-of-life-recordings.test.cjs` plays each of them with real packets.

## Stages (tol_prog, varbit 3337)

The stage is tol_prog itself; each value is set where the capture sets it.

| tol_prog | Set by | Tick |
| --- | --- | --- |
| 2 | "Sure, why not." to Effigy's "Start the Tower of Life quest?" | 378 |
| 4 | Bonafido's "Okay. Come to me kitted out like a builder..." | 460 |
| 6 | Bonafido's "Cosmic! ..." after the builder's quiz | 1130 |
| 8 | first time through the tower door, wearing the outfit | 1289 |
| 10 | two ticks after "Wait! What about-" to Effigy, all machines working | 2659 |
| 11 | the end of the creation cutscene | 2872 |
| 12 | Effigy's "Good on you! I knew you would help us!" | 2955 |
| 14 | the Homunculus mind puzzle's message box | 3094 |
| 16 | the Homunculus's "Easy. You run down and I watching from here..." | 3291 |
| 17 | the end of the scare | 3388 |
| 18 | complete, after the Homunculus's last line in the dungeon | 3442 |

Saves from before this scale (stages 2-16 with flags) are moved onto it once at login.

## Getting in

- Tower door before tol_prog 6: message box "You're going to need permission to enter this building." (294).
  At 6 and later it opens as a pass-through gate (tol_inviswall 21929 on the doorway, the open leaf 21815, sound
  3419, shut two ticks on).
- The builders' own pages before tol_prog 4 and after their piece is had; their quest talks while it is not
  (The Guns' standard talk at 722, right after the shirt; Black-eye's and Gummy's at 1141, 1145).
- Every costume piece comes with "Try the beckon emote while wearing an item of builders' clothing!".
- No fingers: tol_nofingers_asked (3376) with "But there's no way I'm giving any to you." (679). Pickpocket:
  "You attempt to pick the man's pocket.", a tick later "You pick the man's pocket...and find some boots!",
  seq 881, sound 2581 and 8 Thieving xp (691-692). Boots used on him: "Nothing interesting happens." (706).
- The boots are the Thieving plugin's builder pickpocket with the boots as its loot (`thieving:pickpocket-target`),
  while they are due: in the quest, once 'No fingers' has refused them (Wiki: RuneScape:Varbit/3376), and after it
  with no refusal needed (Wiki: Builder's boots, "If you have destroyed or lost your builder's boots, pickpocket 'No
  fingers' for another pair."; no post-quest talk has the refusal); either way only while none are owned
  ('No fingers': "Only if not already owned."). The Wiki ('No fingers') gives a flat 1 in 4, citing Mod Ash
  ("regardless of skill or other buffs"); a failure plays as the
  builders' (Bandit-HaxUnit's local rsprox recording 1002189, revision 242, ticks 7423-7426). A success gives the
  boots alone (Transcript:Tower of Life), with a loot tracker
  entry (script 7192: Bandit-HaxUnit's local rsprox recordings 1002285, tick 692, and 1002189). A login past the
  outfit stage sets the refusal, as reaching the tower needs the boots and so the refusal.
- Plants (tol_plant4, 21924): "You search the plant..." with seq 5216; five ticks later "Nope, nothing here."
  with seq 2113, or the message box "Aha! You find some trousers!" (731-815; found on the seventh search).
- Bonafido's whistles: a held message box with the emote and an area sound (radius 10), moving on by itself:
  dance 866/3437 (5 ticks), tune 862/3438 (5), attention 5845/3426 (3) (925-1020).

## Crates

Search: seq 5819 and map_anim 1025 (delay 20, height 20) on the crate; eight ticks later "You found something!",
seq 855 and the item (1297-2397; 35 searches, none empty). tol_crate01 and tol_crate10 give metal bars, 02 pipes,
03 pipe rings, 04 rivets, 05 valve wheels, 06 metal sheets, 07 coloured balls, 08 binding fluid, 09 a triangle
sandwich. Once the machines work: "You have no need to search the crates." (3047).

## After the quest

The Wiki (Builder's costume) has every costume piece come again after the quest, by "doing the tasks necessary for
each piece again". No capture shows it.

- Hard hat: Black-eye's own page after the quest (Transcript:'Black-eye'). With no hard hat in the bank or
  inventory, his quiz and then the hat ("If you have destroyed or lost your hard hat, talk to 'Black-eye' and answer
  his questions", Wiki: Hard hat); with one banked, "Thank you - just as nice as the one in your bank!"; with one
  carried, "Yes - just as nice as the one you're carrying I'd say.". A worn hat counts as carried (Ours).
- Shirt: The Guns' quest talk again while no shirt is owned, and a regular beer used on him starts it ("If you have
  destroyed or lost your builder's shirt, talk to 'The Guns'. He will tell you he wants you to go to Yanille and buy
  him a cheap beer", Wiki: Builder's shirt).
- Trousers: the plants again while none are owned ("search the plants to the south-east of the tower", Wiki:
  Builder's trousers), with the quest's lines and its one-in-four rate (Ours: the quest's own rate, as the Wiki gives
  none).
- Boots: 'No fingers' (see "Getting in").
- Crates: "After the quest, players may re-obtain the costume pieces by searching any crates on the ground floor of
  the Tower of Life" (Wiki: Builder's costume; Tower of Life (building)). A search plays as during the quest and
  gives one missing piece, in the cache's costume enum order: hat, shirt, trousers, boots (Ours). With none missing:
  "You have no need to search the crates." (Ours here; the quest's line once the machines work).

## Machines

- Fix: tol_examined_*_mach (3373-3375) the first time; the page's two message boxes, then "Construct it?"
  Yes/No. Short of materials: "You need 5 metal bars to fix the machine." (2215; the first material short, with
  its full count). Building: seq 5846 (and sound 3421 for the two machines), four ticks later tol_*_prog 1, the
  materials gone and "You built the machine! It still needs calibrating, though." / "You built the cage!".
- Pressure (510): balls start at 3, 4, 1, 1 with tol_pres_initpuzzle (7982). Lever 1 frees wheel 2 when pulled
  and wheel 1 when not; lever 2 does the same for 4 and 3 ("Pipe N: The wheel won't budge. A lever will release
  it."). An unplugged ball stops at 3, 4, 3, 4 ("...There isn't enough pressure because of the hole!") and plugs
  its hole when lowered onto 1, 2, 2, 3 ("...The leak is blocked!"); 1 is the floor ("...You can't lower the
  pressure any further."). All four plugged at 5: three ticks later "The machine is working!" (game message and
  box) and the interface closes (1590-1669).
- Pipes (511): pieces 01-05 (components 10, 13, 9, 11, 12) start at (356,58), (327,171), (402,153), (323,229),
  (449,64); piece 3 starts turned twice. A press moves the piece in hand 8 pixels; none goes above y 58 (presses
  ignored, nothing resent, 2114-2115). Each piece has four rotations (green models base..base+3; tol_pipe5_rot,
  7981, for the fifth only). In its first rotation a piece locks onto its target from up to 9 pixels away on both
  axes: (83,80), (126,64), (159,69), (256,60), (237,155). "Please select a piece of pipe first.", "You've already
  solved that piece!". The machine works four ticks after the last lock (2003-2189).
- Cage (509): opens on its second side. A bar of the right direction and size fills the first open slot that
  takes it on the side shown ("You fix the part of the cage!", the slot's model, sound 3420); otherwise "That's
  not going to work."; "You can't make bars smaller than that."; pressing the shown bar's button again takes it
  away. The last bar: "It's complete!", the cage turns once round a side a tick, and five ticks on tol_cage_state
  and tol_cage_prog 2, "The cage is complete!" (2437-2579). After the last machine: "The tower should be in
  working order now! Best go and tell Effigy!" (2582).

## Scenes

- Effigy at tol_prog 8 with the machines working: on "Wait! What about-" the chat closes as the screen fades
  (15 cycles); two ticks later tol_prog 10, the fade in and "Why does nobody listen? ..." (2645-2659).
- The ladder up at tol_prog 10: seq 828 and a fade out; five ticks later a copy of the tower (rebuild_region zone
  1602,1282) with the player on (2648,3221,3), the tabs closed, and Effigy 3586 (2652,3217), Transmute 3593
  (2647,3215) and Currency 3595 (2650,3215), the player and all three facing the cage at (2649,3218) (2721-2722); camera at +1, fade in and pans at +6/+11/+16, the talk at +21. After
  "It begins!": seq 4411 on the three, map_anim 736 at eight tiles with sound 3422 three ticks on, and the
  Homunculus 3589 at (2648,3217) with seq 5833 seven ticks on. "Arghhh!"/"Oh no...": spotanim 1026, seq 5834,
  sounds 3428 and 3418, waves of map_anim 736; tol_cage_state 0 on "Run away!"; the fade on "Flee for your
  lives!", out of the copy to (2648,3221,2) three ticks on, tol_prog 11 two after (2712-2872; the timing below).
- The ladder up at tol_prog 11: "I should go and talk to Effigy outside first." (2892).
- Effigy at tol_prog 16: a cutscene on the ground floor (tabs closed, camera at (2641,3213) looking at
  (2639,3220)); tol_homonc_pres (3359) and sound 3423 with "Boo."; after "Me look dungeon, ..." the fade, and
  three ticks on tol_prog 17 (the timing below) with the Homunculus gone and the tabs back (3361-3388).

Each scene's timers start when its line is continued, not when the line event comes: the event comes as the
dialogue chain is built, often before the line is shown, so a player who read slowly got the fade in before the
fade out and a black screen, and the scare ended (tabs and camera back, tol_prog 17) while its talk still played
(issue #6485). What a line shows with (camera, sounds, tol_homonc_pres) plays as that line is shown. While a scene
plays, a close (Esc) or a world click keeps the chat, since the scene ends only from its last line's continue. A death,
from the tick after the blow, or any move out of the scene (a teleport, once it lands) lets the scene go with its timers and
its line, tol_prog as it was, and the scene plays again (ours: none captured). So does the scene's own chat closing under
it or another taking its place, which stays (a dialogue, a menu, a lone message box or an item box): a player in the
creation's copy comes out on (2648,3221,2). The mind puzzle's overlay and camera go the same way. A chat opened while the
player still walks to the top ladder, Effigy or the Homunculus stays too, and no scene starts until the next click.

The server moves the player only up into the creation and out of it: both public recordings have no other step of the
player's in a scene that is not a click of their own (f82409b7009a44c5a18eb9b3e21e8fa2 ticks 2080-2107, 2159-2360 and
2670-2712; 0aa6caa37b274465b89edc1f63b2a2e1 ticks 7185-7219, 7261-7443 and 7717-7770).

Every scene fades on the tick its last line is continued: the hand-off (tol_prog 10 and the fade in two ticks on), Flee
(out of the copy three on, tol_prog 11 two after that; live waits for the client's map there, 2355-2360) and the scare
(tol_prog 17 three on), as rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 sends them (2102-2104, 2352-2360, 2709-2712). Two older recordings each show
a tick more before a fade: Bandit-HaxUnit's local rsprox recording 1002189 (revision 242) before the hand-off's and
Flee's (9032-9035, 9290-9296), the user's TowerOfLife.bin before the scare's (3384 -> 3385).

The Homunculus's first cry comes over its head two ticks after "Beautiful." is continued, and the talk goes on four
after it (2251-2257); on "Oh no..." it takes its form out of the cage, 3590 (2339).

## Music

The tower's floors above the ground play Magic Magic Magic (235) from the first way in, Creature Cruelty (234), which
the climb to the creation unlocks, from that climb on, and the yard's Work Work Work (237) once the mind is in order and
the player is down on the first floor: floors 3 and 2 keep Creature Cruelty on that way down
(rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 979-2148, 2159-2612 and 2620; 0aa6caa37b274465b89edc1f63b2a2e1 ticks 6086-7249, 7261-7675 and
7682). The ground floor has the yard's own throughout. Neither recording goes back up between that descent and the end of
the quest: ours is Creature Cruelty on floors 2 and 3 until the scare, Work Work Work after it. After the quest Work Work Work plays on
upstairs until it ends; then, or after a login upstairs, the music area around the yard plays, Upcoming or Ballad of
Enchantment (Wiki: Work Work Work; `keepsPlayingSong`, [music](https://github.com/RSPSApp/tsps/blob/main/server/docs/music.md)).

## The Homunculus

- Caged, it is heard (sound 3424) with "Leeet mwwe free...", "Lieees..." and "No so sure it is easy to do..."
  (rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 2502, 2507, 2545).
- Mind puzzle (tol_prog 12): the message box sets tol_prog 14 and tol_homon_align (3358) to 7, opens overlay 508
  and moves the camera, which changes sides after the first, third, fourth and seventh questions
  (rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 2550-2581, 0aa6caa37b274465b89edc1f63b2a2e1 ticks 7616-7647; both end at the seventh, so nothing
  shows it for the other seven). The fourteen questions run round in a loop, each answer moving the bar +1 (logic), -1
  (magic) or not at all, with the overlay's fifteen arrows hidden and the one at the bar shown, until it reaches 0
  or 14. Walking off closes the overlay with a cam_reset (3143), as the bar reaching an end does (3284); talking again ("It's me again, Homunculus.") starts over at 7
  (3149). At the end, "I decided to root for logic." when logic won (3286).
- Trapdoor before tol_prog 17: "It seems to be locked." (2628, 3043, 3331). Open: seq 827 and sound 91 (delay
  40), tol_trapdoor_open (3372) a tick later; Climb-down: seq 827, a tick later (3038,4376,0) (3414-3422).
- The dungeon Homunculus's "Thrank you..." completes the quest and clears the pressure varbits and
  tol_homon_align (3442). The scroll shows the builder's shirt (zoom 400, at (78,128)) and "Creature Creation
  Access", with jingle 152 (rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 tick 2791). The dungeon ladder goes back to
  (2649,3212,0) (3493).

## Recorded differences

`server/plugins/quests/data/tower-of-life-talks.json` lists each recorded chatbox with the page's lines it stands for,
where the two differ: words ("...and me!" for the page's "...and I!", "E's tellin' porkies!" for "E's got it all wrong,
mate."), lines the page splits that live shows in one box ("Exactly. They've gone on strike..."), and two boxes the page
leaves out ("Fair enough." to 'Black-eye', "How do I look?" to Bonafido). A line no recording shows keeps the
page's words and the server's default chat head: the wrong answers, the declined start, the talks again and the talks
after the quest.

Bandit-HaxUnit's local rsprox recordings 1002189 and 1002285 (revision 242) have the boots on three of four
attempts; the Wiki's flat 1 in 4 is kept.

## Not in the transcript data

The capture has these talks, which the dialogue data does not; the plugin plays the nearest transcript variant:
Effigy at tol_prog 2 ("Hi, Effigy." / "My favorite builder! Any luck?") and 4 ("Hey, Effigy. I've spoken with
Bonafido!"); Transmute at 2 ("Do you know where I can find Bonafido?") and 4 ("Why do they call you
'Transmute'?"); Currency at 2 ("I've agreed to help you with this tower; what's it for?") and 4 ("Hi, I've just
spoken with Bonafido. Interesting chap."); No fingers after the boots ("Still looking for boots?"). They
belong in osrsreboxed-db's dialogue corrections.

## Ours

- The boots go only to a player who is still by 'No fingers' as his pocket is picked (no public recording). The attempt
  itself is the shared Thieving code's: it gives nothing to a player who has died, teleported or been moved by then
  (`docs/thieving.md`). One who has walked off still gets a success's line and 8 xp, or a failure's stun. With a bonus on the
  chance (the Ardougne Diary's) the line can still name the boots, though none are given.
- What comes some ticks after a click (a plant's or a crate's search, a machine's build, a puzzle's last move, the trapdoor;
  no public recording)
  comes only to a player who is alive and within two tiles of where they clicked: otherwise nothing is given, spent or moved
  on. A puzzle solved that way works at the next Fix.
- With no room: "You don't have enough inventory space."; a crate finds nothing (a full pack that holds rivets takes more, as
  they stack in the cache), 'Black-eye' ends the talk there, and 'The
  Guns' takes the beer first, so a pack full with it has room for the shirt. With the beer gone by then, no shirt. A noted beer (1918) is no beer to him: talking to him with
  one plays his talk without a beer.
- A talk ends for a player who has died, teleported or been moved from where it is had (no public recording): the next
  continue or menu answer closes it, and moves no stage, hands out nothing, opens no puzzle and completes nothing. It plays
  again from its start.
- A machine's puzzle closes when its player is moved or dies (no public recording): a press from elsewhere counts for nothing,
  and the finished cage stops turning. The puzzle is as it was at the next Fix.
- The mind puzzle's overlay and camera go when the player is moved away with its question still up.
- The trousers turn up on one search in four (the capture's seventh; no Wiki rate).
- After the quest, 'Black-eye' takes a worn hard hat as carried: his page names only the bank and the inventory,
  and the Wiki (Hard hat) hands out another only once it is destroyed or lost.
- A costume piece counts as owned while carried, worn or banked, during the quest too. The Wiki's "not already
  owned" and "destroyed or lost" leave owned undefined, Black-eye's page after the quest checks the bank, and the
  server's other "not already owned" checks use core `Bank.owns` (which leaves out the POH costume room).
- After the quest, a crate gives one missing costume piece, hat first, and says it has no need once none is missing.
  A search gives one item, as during the quest; the order is the cache's costume enum's, and the line is the quest's
  own for crates with nothing left to give.
- Crates never come up empty (the Wiki says they can; none of the capture's 35 did, nor of the public recordings' 70).
- Pipe rotations 1 and 3 show the grey of rotations 0 and 2 when not in hand.
- A cage bar stops at size 4; a full pressure pipe ignores another raise.
- A worn-off outfit at the door gets Bonafido's reminder as a chat message.
- The journal after tol_prog 11.

## Runs

The in-game check for this alignment (agent MCP, every stage from 0 to 18 on one account) is in the PR.
Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) (q116).

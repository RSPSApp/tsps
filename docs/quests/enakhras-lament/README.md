---
quest: Enakhra's Lament
key: enakhras_lament
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Enakhra's Lament

No native playthrough recorded; natural completion pending.

## Findings

The four limb-door scenes follow rsprox 243/923317 (main game, rev 243), ticks 1773-1792, 1833-1874, 1917-1955
and 1994-2021: a copy of the temple's top floor by each door, its cast, camera, spells, sounds and timed lines.
The limb goes and the lock is set at the scene's last tick (1792, 1874, 1955 and 2021); any other way out leaves
both as they were, and fitting the limb again plays the scene. The door stays shut until it is clicked again (1796,
1878, 1959), with sound 86 for the arm doors and 1555 for the leg doors. The sigil doors open the same way, with 1555
(2062, 2106, 2306); the sigil goes and its lock is set as its box is continued (923317, 2049-2053; 241/911550,
3287-3362). 241/911550, 243/970588, 243/971060 and 243/971230 agree on the limb doors.

The click on an unlocked limb or sigil door walks the player one tile through it, from either side and at walk speed
whatever the run setting, and the door is shut again two ticks later (rsprox.com 545344de, 3627, 3707, 3785 and 3884;
7471478c, 4501, 4592, 4688 and 4739).

The rest is from two whole playthroughs on normal worlds, rev 243, with three more that agree where they were read
(rsprox.com 83712eb7ebc848708a2dd6e982931bbd, 835c79e45b2b4b4780a9079678645039 and
83b96692b86049ed8052092dd0697aa1): rsprox.com 545344dee44043a1aa9cb3153306871d (ticks
2736-4368) and 7471478c65284343bc2a59e9b52ddf2f (3746-5467), named by their first eight digits below.

The pedestal, braziers, fountain and rubble are the map's own multilocs, so each player sees their own progress:
varbit 1575 is 16 with the head (545344de, 3949), then 17, 19, 23 and 31 with the blood, ice, smoke and shadow globes
(3971-4057).

Once Lazim approves the head he fits it himself, the ground opens and the player falls (545344de, 3424-3447; 7471478c,
4206-4229). The pedestal's scene plays before the head is kept (3920-3949; 4836-4866), and the last one, with the wall
coming down and both Mahjarrat leaving, before the quest completes two ticks later (4304-4366; 5403-5465). The two
recordings differ a little: the pedestal's scene spans 30 ticks in the first (3920-3949) and 31 in the second
(4836-4866), whose four lines come one tick later relative to the jingle. Ours follows the first. A logout during the fall wakes the player in the temple, if they still stand where they
fell from; leaving either other scene
early leaves the quest where it was, and the scene plays again. No public recording shows one left: in ours a death or a move on
any tick ends the scene at once, takes, gives and finishes nothing, and sends varbit 1560 as the stage has it again; one
who dies is held until the respawn.

The completion scroll's lines, the Camulet's zoom of 400 and its place (77,128) are those of 545344de, 4366, and
7471478c, 5465. Its jingle is 152 (the same ticks; 83712eb7, 2765; 835c79e4, 3910; 83b96692, 12117).

Varbit 1604 says where Lazim is: by the statue (0), beside its wreck from the fall on (545344de, 3435; 7471478c, 4217),
at the pedestal once its head is fitted (3949; 4866), and on the top floor from the second boneguard's third blow on
(4147; 5181). Everyone in the temple is one of the world's multi NPCs; the top floor's Lazim stands at 3108,9320
(rsprox.net 3021, 3693).

What a spell does to the furnace, the ice and the first boneguard comes with the cast; its graphic and sound wait for the
projectile, a splash (545344de, 4096) included. The first boneguard dies the tick after (4102; 7471478c, 5088), its spirit
speaks five ticks later (4107; 5093), and leaves five big bones that are the player's own for 100 ticks and gone after
200. Its bones are climbed over in six ticks (4124-4130; 5104-5110): the player is on the tile beyond them (3104,9306 or
9308) from the click on, and the client shows the glide. The second one's
three blocked blows come with its lines and the third moves the quest on (4141-4147; 5173-5181). It turns into Akthanakos
three ticks after its last words (4275-4278; 5369-5372) and he is talked to separately. Its blow at a player without the
prayer is on no public recording read.

**The wall** rises when a stone is laid (1602 = 1, 2, 3, with 1620 = 1 until it is trimmed), and the rubble shrinks as stones are taken (8067 = 1, 2, 3). Enakhra's "No! What have you done?" follows the last trim by a tick (545344de 4198-4255, 7471478c 5260-5347).

**The Camulet** is in the inventory as Akthanakos's talk ends and the last scene starts, with 1560 = 65 (545344de 4304, 7471478c 5403). One who leaves the scene keeps it and gets no second one.

**Handing Lazim the stone.** After each block he asks for more, and offers only the blocks that still fit; 1617 is the weight he carries. As he hands the finished block over Lazim, not the player, does animation 713 and spotanim 113, with sound 97, and it is in the inventory as the talk closes (545344de 2782-2995 and 3284-3324, 7471478c 3838-4077). A chisel asks "Do you want to split this block into smaller pieces?" first (545344de 2908-2928). No public recording read shows a split with a full inventory or one who walks off, or has no room, before the block comes: ours keeps the block whole, and hands it over at the end of the next talk (no public recording). A block lost later comes back the same way, unless it, or what was carved from it, is still the player's (below).

**The dark room** (varbit 278 with overlays 97, 98 and 96) deepens a level a tick from the doorway to level 3, 2, 2, 2, 1, 1 or 0 by how many braziers burn, one level less with a lit candle carried, two or three with a brighter light (Wiki, Light sources; no public recording: none of the five carries one here). At level 3 the minimap is hidden (7471478c 4963-4972). The room is 3110-3121,9305-9310 (545344de 4015-4057, 7471478c 4961-5011, 83712eb7 2424-2465). The insects without a light or a burning brazier are the Wiki's; their timing is that of the server's other dark areas. The recordings also send the overlay again with each brazier that changes nothing; ours does not.

**Lazim.** The offer is "Start the Enakhra's Lament quest?" with "Yes." and "No." (545344de 2733, 7471478c 3793); after "No." ours keeps the Wiki's words, which no public recording shows. Asked where the statue's head is he says "Ah, it fell off when the statue dropped through the ceiling..." and gives it as the talk closes, with 1567 = 1 (7471478c 4411-4422). By way of the pedestal he says only the first line, and the head comes with that. A lost head comes back the same way, with the last of the Wiki's lines for it (no public recording shows it). A player without the four levels is told so after "Yes." and the talk ends (no public recording). 1566 rises as the player asks for the way on (3492, 4282) and 1618 on the way to the middle floor (3890, 4796).

**Chat heads** are the recordings' for the 164 lines they show, in plugins/quests/data/enakhras-lament-chatheads.json: 129 from the five rsprox.com recordings, and 35 of Lazim's and the player's after the quest from rsprox.net 3021, where Pentyn's are the same as before it. No line has two different heads. Lines no public recording shows keep the default: the other heads for the statue, Pentyn's talk before he is fed and what he says to other food, his hints, the first boneguard, "Sure, sign me up!" and a lost Camulet with a full inventory.

**Every talk, box, menu and question** of the quest ends when a teleport, a death or any other move takes the player out of it: the line or menu still on screen then gives, takes and starts nothing. One who chisels while walking may still answer where they stop. The chisel (or a pickaxe, for the statue's limbs) must still be there as the menu is answered (no public recording).

**Another chat** that takes the place of a scene's own line, or opens during one, ends the scene as a move does, and stays as it is; one that opens on the way to a click's place leaves that click undone. The completion waits until no chat is up. What is said to someone who has since left (Lazim, who moves, or the boneguards) can still be read to its end (no public recording).

**The rubble** holds five stones, the wall's three among them, and can be taken from after the quest too: 8067 goes to 5, the last with "You take the last block from the rubble." (rsprox.net 3021, rev 231, 3330-3406). The cache's sixth form has no option. A stone comes the tick after the click, to one who is still there; the finished wall takes no more.

**What is lost** comes back only when it is nowhere: not in the pack or the bank, not on the ground as the player's own, not in their gravestone or at Death's Office. So for the statue's limbs and head, the sandstone blocks and what is carved from them, and the Camulet (no public recording). Asked for a Camulet on the ground or in a grave, Lazim answers as for one in the bank.

**A limb lost** before its lock is opened comes back with Lazim's last word on it, if there is room. The words are the Wiki's (no public recording).

**The Camulet's charges** go to varbit 1574: 4 as Akthanakos gives it (545344de 4304, 7471478c 5403) and 7 once they are unlimited (3021, 5709).

**After the quest** (rsprox.net 3021, rev 231): Lazim's first talk repeats until he says "Then you won't be learning any of my spells." (1573 = 1; 3857 and 4117). A lost Camulet comes back with an item box (4633). He examines the Camulet in a box (4807), and one million coins go as he augments it, with 1574 = 7 and sounds 327 and 3271 (5709). "Sure, sign me up!" is on no public recording read; it is taken to end the first talk at the same place. Pentyn asks for nothing more once the quest is complete, and offers no menu (7972-7978).

**Leaving the second boneguard's talk** before "Enakhra keeps me trapped in this form with magic." (1572 = 1 as it shows): the next talk goes on from "I am impressed..." with no blow and no prayer needed, even with the wall built, and only the one after it is about the wall (83b96692, 11812-12006).

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q032); PRs: [#1118](https://github.com/RSPSApp/tsps/pull/1118).

## Returning to the starting room

In main-game rsprox 243/923317 and 243/970588 the quest reaches 20 at ticks 1622 and 3442.
The east boulder (1599, varp 642 bit 25) stays shut until the first right-arm lock at 1792
and 3625. In 243/971060 and 243/971230 the first lock is the right leg instead, and east
opens with it at 4493 and 11126. The limb locks use a separate varp (643).

None of these runs shows a teleport before the first lock. The
[quest guide](https://oldschool.runescape.wiki/w/Enakhra%27s_Lament) points south-west after
an early teleport. Of the [four entrances](https://oldschool.runescape.wiki/w/Secret_entrance),
the one south-west of the statue leads behind locked doors. The statue's own hole has no
climb action. We infer a temporary return via the east boulder (3194,2925), whose tunnel
leads to the starting chamber. It is offered on approach if no exit is unlocked and does
not itself save an unlock.

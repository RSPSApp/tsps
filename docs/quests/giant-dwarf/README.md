---
quest: The Giant Dwarf
key: giant_dwarf
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Giant Dwarf

No native playthrough recorded; natural completion pending.

## Findings

- **fixed** The spinning machine only accepted fuel in one order and gave no feedback. Coal or logs may now go in first, missing or repeated fuel gets a message, and a tinderbox on an empty machine says so. [Quick guide](https://oldschool.runescape.wiki/w/The_Giant_Dwarf/Quick_guide). Fixed in #3796.
- **fixed** Varp 482's helper bits did not match retail. Capture 105545 (a full run) sets 572 at Veldaban's task, 573 at Blasidar's commission, 575 from the start until the model is finished, and on completion clears 576/2781/2782 and sets 581/582. All are now sent.
- **fixed** Lighting the spinning machine opened message boxes and always worked at 16 Firemaking. Nine recorded attempts show seq 2143 and synth 2594 every 2 ticks with the busy varbit set, a roll on each try, and both failure lines after the sixth failed roll (+12), even at 40 and 47 Firemaking. The per-roll chance, (32 + level)/256, is inferred.
- **fixed** Hugi the librarian never offered "Do you know anything about King Alvis' clothes?" once Between a Rock... had been started or completed, so the clothes could not be found. His menu now has both quests' questions. No capture shows both quests at once: putting this quest's question last is ours. [#785](https://github.com/RSPSApp/tsps/issues/785).
- **fixed** The company secretaries and directors talk at every stage. Outside the company part the secretaries have their own page's talk without "Is there anything I can help you with?", which leads into the quest's tasks. A director brushes off anyone who has not done enough for them, greets their own member with one of the four "joined the company" lines and a supporter who promised to speak up without joining with one of the seven "completed enough tasks" lines, and after the quest has the "But..." talk for anyone else. The Red Axe's two have their one line. Sources: [the quest's transcript](https://oldschool.runescape.wiki/w/Transcript:The_Giant_Dwarf) and the [secretaries'](https://oldschool.runescape.wiki/w/Transcript:Blue_Opal_Secretary) and [directors'](https://oldschool.runescape.wiki/w/Transcript:Blue_Opal_Director) own pages. Ours: before the quest and in its earlier parts the directors use the "not completed enough tasks" lines, as no page names that time.
- **fixed** The secretaries answer "Who are you?", "Where am I?" and "I have to go!" in the quest's menu too, from their own pages. The quest's transcript leaves the three without lines. "Where am I?" has one of three answers, drawn at random.
- **fixed** The journal had one line per item for the whole of the gathering stage, and none of the words Quest Helper looks for, so its guide stayed at "Talk to Vermundi ... open the Quest Journal to re-sync" until the item itself was carried. It now has the whole journal, with a line for each part-step. See [Journal](#journal).
- **fixed** The opening's cameras were made up, the boat stood still until its dialogue was over, and the map with the boat sat in a small window with the city behind it. The whole scene now follows the recordings: see [Opening](#opening). [#8323](https://github.com/RSPSApp/tsps/issues/8323).
- **fixed** A line, box or menu of the quest still open when the player is moved, dies or opens another window did what it says anyway. The talk now ends there and what was opened stays (a local safeguard against stale replies). Reldo keeps the shared quest selector. Only the selected Imcando conversation gets this quest's owner, so a replacement dialogue keeps its Continue.
- **fixed** What someone gives, takes or notes now comes with the recorded line's Continue and in the recorded box, and is looked for again there. See [From the commission to the scroll](#from-the-commission-to-the-scroll).
- **fixed** A book, axe or clothes left in the bank, on the floor or in a grave counted as lost, and a second was handed out. Only what the player has nowhere is lost now (no public recording).
- **Local safeguards.** A delayed exchange needs the offered item in its original slot. The fuel and the axe repair find it in whatever slot it has been dragged to. Setting three sapphires includes the selected gem even with a spare. After an interrupted pairing the player can use one loose boot on the other.
- **fixed** Riki showed the clothes when he was handed the boots, and the boots when he was handed the clothes: form 1 of his varbit is the boots and form 2 the clothes (8017ab22 t1891-t1903, and the cache's models). What is saved is unchanged.
- **fixed** Riki took nothing from a player who brought two of the three items, or the boots alone. He takes what is brought, then the player says how many are still to come. Ours: all nine recorded players bring all three.
- **fixed** The climb, machine, axe repair and statue now take time. Dromund patrols the tables, companies pay for deliveries and the completion scroll shows the dwarf.
- **fixed** Some options of the quest's menus had no answer or the wrong one. "On second thoughts, I don't want to miss out." attends the meeting, as "I want to see the meeting." does, where it gave the minutes. A director answers "It's an honour to meet you!" after a delivery of bars too, and a member who asks for more tasks gets one (the line had its blanks unfilled). Thurgo tells about his cape before the pie as well. Santiri, asked about the axe again, has his words for one with sapphires, sharpened or restored. The boatman in the city has one of his two lines on the statue, for during or after the quest. Sources: [the quest's transcript](https://oldschool.runescape.wiki/w/Transcript:The_Giant_Dwarf) and the boatman's and Thurgo's own pages. All seven secretaries hear "I have to go!", which three of their pages leave out. Ours: the player also says "No thanks." to a secretary, as the recordings have it for "I'll take it." in the same menu and the transcript for a director.
- **fixed** Two Continues clicked in the same tick both count when the next box is the same kind in the same talk, as live counts them (rsprox.net 4283 t1414-t1415, 806 t57-t59). The second does nothing on another kind of box, a menu or another talk.
- **open** The Consortium's meeting plays as dialogue only, without the room, the directors, the cat, the titles or the statue at the end. The Wiki's transcript has the order of events, but no source has the cameras, where anyone stands or walks, or the timing: all nine recordings take the minutes instead. A recording that picks "I want to see the meeting." would settle it.
- **open** The bar tasks a member's director gives for coins after the quest. The Wiki has the talk but not the pay; the recordings show the pay during the quest only.
- **open** After The Knight's Sword live's menu at Thurgo also has "Can you make me another of Sir Vyvin's swords?" and "I've met another Imcando dwarf." while the axe is open (8017ab22 t1774). Ours has this quest's options only.

## Opening

Nine recordings on normal worlds play it from start to finish: rsprox local 1001573, 1001613 (revision 241), 1001788, 1002149, 1002180, 1002207, 1002693 (242), 1003123 and 1003143 (243). Seven agree on every tick; 1001573 runs a tick late in places and 1003143 up to three off. Ticks count from the quest's start (1003123 tick 383); `server/plugins/quests/giantdwarf/Opening.GiantDwarf.js` has every camera, line and layer.

| Tick | What happens |
| --- | --- |
| 0 | The chat closes, the music stops, the screen fades out |
| 4 | The palace (2866,10198, plane 1), the side tabs closed, the wider view (4606, 18141) and area sounds at 25% (varps 5588, 5589), Crest of a Wave |
| 6 | The camera and the fade in |
| 9-20 | "Keldagrim, Grand Capital of the Dwarven realm" (152 on the HUD overlay) |
| 23-77 | The nine story lines (151 as the main modal), each shown and hidden on its own tick |
| 80-107 | The camera pans over Keldagrim-West and round to the statue |
| 110-123 | "Rise of the Red Axe, Part 1" |
| 126-147 | The camera moves in front of the statue; "The Giant Dwarf" from 132 |
| 147 | The map with the boat (172) on the full-screen overlay. It plays its own animation (2138): no recording sends one |
| 148-179 | Five lines (148, 155, 162, 166, 171) that advance by themselves; steamship (1153) at 155, the crash (1154) with "Aaargh!" at 171, which both shout in one box (interface 60) |
| 183-184 | The dock (2888,10225): the statue is gone, two guards on 2890,10226 and 2890,10224, the player looking between them, the fade in. From 181 either of Keldagrim's songs: Tale of Keldagrim in six recordings, Land of the Dwarves in three |
| 185-186 | Each guard shouts "Halt!" |
| 187-211 | Three more lines (187, 195, 202), then the fade out |
| 214 | The Black Guard's headquarters (2827,10216) |
| 216 | The cutscene comes off, the fade in |
| 219 | Commander Veldaban speaks |

The story's eighth line is the recording's, "with only the statue of King Alvis to remind the people of the" (1003123 tick 440); the Wiki transcript has "with the only statue" and "remind people".

Ours: live plays the scene on the real map, with Keldagrim's traders in the picture; here it is a private copy without them. Which of the two songs plays on the dock is a coin toss. A click or Escape does nothing while it plays. A logout, a death or another interface over it or in a gap between its panels (which stays open) ends it at the headquarters without Veldaban's offer, which he makes again when spoken to.

## From the commission to the scroll

Nine recordings on normal worlds play it, all on rsprox.com, and all were read from Blasidar to the end: 8017ab2242fd47ef8478bff7deebbb86 and 458c9b602c4a40a78af79014de361bfd (revision 243), 17c53fd92ff8439d89be07ff03723de3, 427c83f211a04194b3cae35d09f47d63, 34775a8adc6b410e81677eeb1086bce5, 8a54f86615a24bcf81fb50b5c166d7af and 7328ec504b94480ca2a57879f7893d18 (242), 598f5cc8f41148bda65c723b8fa1995b and 46c438244f5e4101a402e0849d6d4e1b (241). Ticks are 8017ab22's unless another is named.

| Step | What happens |
| --- | --- |
| The book | Up the bookcase's ladder (t1032, animation 819), a search (2146) two ticks on, down with the book at six (820), its box at eight. 598f5cc8 t6728-t6736 is the same |
| Handing it over | It goes on the Continue (varbit 584), and Vermundi speaks three ticks later (t1116-t1119; 598f5cc8 t6843-t6846). If the talk is broken off there she is told "Yes, I gave you that book, remember?" the next time (598f5cc8 t6856-t6887, and in six others) |
| The fuel | Animation 2142 and sound 1142; two ticks later the coal and logs are gone and the message comes (t1145-t1147; 598f5cc8 t6901-t6903) |
| The clothes | One tick after "Wonderful, let me get started then!" the camera is on the machine, which runs (1870, sound 1139); thirteen later she speaks, and the coins and clothes change hands as that line is continued (t1250-t1267; 598f5cc8 t6967-t6984). A player who clicked on something else at that line got nothing and paid nothing (t1218-t1219) |
| Dromund | He walks round his tables, 2840,10225 - 2840,10221 - 2835,10221 - 2835,10225, a tick's rest at each corner, twenty-two ticks a round, also while spoken to; a player on his way stops him (t1405-t1493) |
| The boots | Both together become the pair a tick after the second one, in an item box (t1493; the other eight the same) |
| Santiri's axe | It comes as his last line is continued (t1635; 598f5cc8 t7485) |
| The sapphires | Animation 2144 and sound 2586 (t1638; 598f5cc8 t7493) |
| Thurgo's pie | Three item boxes, the first two going on by themselves after three and six ticks, sound 2393 with the second (t1787-t1796; 598f5cc8 t7599-t7608) |
| The repair | Five ticks behind a dark screen (t1857-t1862; 598f5cc8 t7683-t7688) |
| The way back | Two ticks into the fade the player is at 2906,10202; the fade in at four, over at six (t1877-t1883) |
| Riki | The boots, the clothes, the axe, each as his "Thank... you." is continued (t1885-t1903) |
| The statue | Stage 30 with the fade out; the camera on it at four, dark again at fourteen, back at eighteen, over at twenty-two (t1948-t1970) |
| The company | Four ores and two bars every time, 20 and 12 points. A delivery pays the value of what is brought and a tenth more, or 15% more for bars, rounded down: 495 coins for three gold ore, 16 for five tin, 4 for four clay, 93 for five iron, 690 for two gold bars, 27 for three bronze (t2314, t2630, t2884, t3234, t3479, t3772). All 54 deliveries of the nine recordings pay just that |
| The end | The minutes four ticks after Veldaban's last line, and a tick later the quest is complete, with The Consortium unlocked (t3992-t3997; 598f5cc8 t9071-t9076) |
| The scroll | The dwarf (5054) at zoom 400 on 74,128, seven lines, jingle 152 for 6,325 ms (598f5cc8 t9076, and the same in 17c53fd9, 46c43824, 427c83f2 and 34775a8a) |

What Dromund sees is an inference from nineteen recorded attempts, not something a recording shows: what lies ahead of him as he walks, no further to the side than twice as far ahead. The Wiki says only "when Dromund is not looking". Only two attempts bear on the edge: a grab with the boot three tiles ahead of him and five aside is spotted, as he turns west (7328ec50 t12757), and a left boot two ahead and five aside is taken (598f5cc8 t7240). In the other seventeen the boot is level with him or behind, and taken: the right one nine times, once in each recording, while he walks south past it (t1492), and the left one eight times on his way north past it (t1457, 458c9b60 t7815, 17c53fd9 t4584, 34775a8a t3197, 427c83f2 t2963, 46c43824 t4052, 7328ec50 t12723, 8a54f866 t19113). Another rule could fit them as well.

Santiri's talk: "He actually made a sword for me a while ago." is left out for one player who has met Thurgo (34775a8a t3407-t3412; the eight others hear it). What decides it is not known, so ours has it for everyone who has finished The Knight's Sword, as the transcript does.

A secretary's words for someone who "has completed some tasks" come with the third ore delivery in all nine recordings, at 60 points, and not with the second, at 40 (8017ab22 t2634 and t2887; 598f5cc8 t8219 and t8360; 17c53fd9 t5424 and t5541; 46c43824 t5264 and t5407; 427c83f2 t4070 and t4212; 34775a8a t4399 and t4538; 458c9b60 t8878 and t9155; 7328ec50 t13936 and t14096; 8a54f866 t20019 and t20152). No recording has a score between, which only a refused task or the H.A.M. bonus gives: there the words stay those for some tasks, as they were.

Chat heads are the recordings' for the lines they show (`server/plugins/quests/data/giant-dwarf-chatheads.json`), by who says them: only the Blue Opal's and the Yellow Fortune's people are on any recording, so the other five companies' keep the default. The lookup contains 358 speaker and line pairs. Not in any recording, so with the default head: the refusals, the lost items, Hugi and Reldo on the Imcando dwarves, Santiri on a Smithing level of 75 or more, and the random greetings and answers nobody drew.

Ours, as no public recording shows it: a scene left by a death, a teleport, a forced move or a logout, or with a chat, a window or a prompt opened over it (not a box that was in the chat before it, nor a window that was open before it and lets the player act, such as All Settings), ends there, with nothing more given or taken, and what was opened stays; what was on the full-screen overlay before, as the fade boarding a boat leaves or the God Wars overlay after a teleport out of Nex's chamber, gives way to a scene's own fades; a level gained during a scene is announced once it is over; but whoever logs out, or is saved as the server stops, on the way back from Thurgo is saved at its end; a grab of the right boot in flight as the player begins to teleport still lands, by the same rules and without Dromund's words; Escape, a walk, the run orb, an emote and a side tab do nothing in one; what someone is handed is looked for again on the Continue; a full pack gets no axe and no book until there is room, and the minutes fall to the floor. A stage or note is set by its own line: whatever is broken off after it, scenes included, the quest goes on from there. Not sent: the busy varbit through ordinary talks, the empty box behind Thurgo's repair, and scripts 5931 and 4871 with the scroll.

## Journal

No recording opens this journal and the OSRS Wiki has no transcript of it. `server/plugins/quests/giantdwarf/Journal.GiantDwarf.js` takes its lines from:

- **QH**: the texts Quest Helper compares with the live journal (its `TheGiantDwarf.java`), letter for letter, "one boots" included.
- **RS Wiki**: the RuneScape Wiki's [Transcript:The Giant Dwarf/Journal](https://runescape.wiki/w/Transcript:The_Giant_Dwarf/Journal), RuneScape 3's journal of the same quest. OSRS may word these lines differently: they count as ours until a recording shows them.
- **Ours**: every line break that is not QH's, no blank lines between paragraphs, and the words named below.

| Part | Lines | Source |
| --- | --- | --- |
| Not started | "I can start this quest by talking to the Dwarven Boatman ..." | Ours, as before (the RS Wiki names Commander Veldaban) |
| Stages 5 and 10 | The boat, "I must speak to Commander Veldaban", the promise, "I must speak to Blasidar" | RS Wiki |
| Stage 20 | "Blasidar the sculptor asked me ...", "I must find some items for Blasidar ...", "Now that the model has all his props ..." | RS Wiki |
| Boots: not asked | "I must find an exquisite pair of boots ..." | RS Wiki |
| Boots: Saro | "I should seek out the eccentric old dwarf in Keldagrim-" | QH; "West, and ask him about the pair of boots he bought recently." RS Wiki |
| Boots: Dromund | "I must find some way to get the pair of boots from the" | QH; "eccentric old dwarf." ours |
| Boots: one stolen | "I have sneakily stolen one boots from the old dwarf." | QH; "I have stolen one boot. Now I must ..." RS Wiki |
| Boots: both | "I have the exquisite pair of boots that the sculptor needs." | QH; "I should bring this pair of boots to Riki ..." RS Wiki |
| Clothes: not asked | "I must find some clothes that exactly match ..." | RS Wiki |
| Clothes: Vermundi | "I should speak to the librarian in Keldagrim-West. He" | QH; "should be able to help me with the designs ..." RS Wiki |
| Clothes: librarian | "library of Keldagrim-West. I should " | QH; the words around it RS Wiki |
| Clothes: book held | "with the book on dwarven costumes that I got from the" | QH; the words around it RS Wiki |
| Clothes: book given | "I must get coal and logs." | QH; "I need to fuel the dwarven spinning machine next to Vermundi." RS Wiki |
| Clothes: machine loaded | "I have to start up the dwarven spinning machine in the" | QH; "palace market by lighting the logs." RS Wiki |
| Clothes: machine lit | "I should ask Vermundi, the owner of the clothes stall in the" | QH; the rest RS Wiki |
| Clothes: made | "I have the exquisite clothes that the sculptor needs. Now I" | QH; the rest RS Wiki |
| Axe: up to the repair | Santiri, Hugi, Reldo, Thurgo, the sapphires, the sharpened blade | RS Wiki; "I must find an Imcando dwarf to sharpen the blade." once the sapphires are on is ours, its line shortened |
| Axe: restored | "I must give the restored battleaxe to Riki, the sculptor's" | QH; "model." RS Wiki |
| Struck lines of all three, stages 30, 40 and complete | | RS Wiki |

The iron bar line shows once Thurgo has had his pie, the only step of his the server keeps. Finished lines stay, struck out, as in the recorded journal of Between a Rock....

## Runs

No run yet.

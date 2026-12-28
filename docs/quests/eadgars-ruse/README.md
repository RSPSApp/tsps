---
quest: Eadgar's Ruse
key: eadgars_ruse
status: passed-with-issues
tested: 2026-12-06
tester: agent
model: claude-opus-5-5
commit: 1aafa37d8b
cache: osrs-241_2026-10-20
start: checkpoint
travel: travel_to
---

# Eadgar's Ruse

The whole quest was compared with four live runs, below; they agree with each other on every line, menu, chat head and stage. The stages before 87 were not played in game (Runs).

## Recordings

Public recordings on rsprox.com, all normal worlds:

| Recording | Date | Revision, world | The quest |
| --- | --- | --- | --- |
| ecddac52ebfe4430917c02d771fcb34f | 2026-12-11 | 243, 407 | t411-3769 |
| bf3b46f2ea5a4bee9c8b8d35a2f84f63 | 2026-11-28 | 243, 395 | t7336-10812 |
| 0938ca90e1c54e09abfbf0d21f3526e2 | 2026-11-02 | 241, 513 | t3238-6508; the run earlier notes call 105679 |
| d1791ab639074e9097ad5c8c5e7ed878, a1475de85bcb4b23befb314fd5aed33f | 2026-12-14 | 243, 507 | the start (t494), then the rest (t2152-5608) |

rsprox.net 738 and 739 (revision 233, 20 September 2025, normal world 367) are one player's after the quest: 738 picks the troll thistle (t258-259) and drops it (t1457); 739 has Eadgar's own talk with his stew (t50-852), the kitchen drawers (t3122-3151, t3650) and 1,169 ticks in the storeroom (t3751-4920).

## Findings

- **fixed** The storeroom's guards. A patrolling guard threw with the sleeping one's animation (284) and its knockout came a tick late. Now, as recorded: "!" with animation 1259, the knockout 1 tick on, the wake-up by the door 2 ticks after that, the fade closed 1 after that (ecddac52 t3548-3552, t3593-3597, t3609-3613; bf3b46f2 t10554-10558 and seven more, a1475de8 t5201-5205 and five more). The rock takes 5 cycles longer for each tile it flies. The sleeping guard says "Hm?" with 284 on the tick the item box closes, by a click (ecddac52 t3448) or as the player drinks a stamina potion (bf3b46f2 t10679), and his knockout comes 2 ticks on. A walk or Escape closes the box and wakes him too, and another dialogue, box or menu in the box's place is left alone and lets him sleep (ours, no public recording). The throw's sound is 1499 alone: the 2663 it also had was the recording player's prayer going off. The knockout sounds like the player's own hurt, or their block for a 0 (511, ecddac52 t3450), not always 519.
- **fixed** A teleport or a death during a guard's rock could be followed by the wake-up by the door. Now either ends it, as a move out of the storeroom does, the corridor outside its door included, and the fade goes. Recorded: a teleport begun as the knockout lands takes the player away (ecddac52 t3665-3670, a1475de8 t5505-5510).
- **fixed** The sleeping guard snores: spot animation 277 and area sound 869, 8 to 16 ticks apart (ecddac52 t3366-3375, t3410-3434, and 100 of them in rsprox.net 739 t3751-4920).
- **fixed** The reward: jingle 152, the goutweed at zoom 400 on 78,128, and "1 Quest Point", "11,000 Herblore XP", "The Trollheim Teleport Spell" (ecddac52 t3769, bf3b46f2 t10812, 0938ca90 t6508, a1475de8 t5608).
- **fixed** A dropped drunk parrot lay on the ground: its "Release" option does not exist, the cache has Drop. Now it flies away, and a troll thistle or a dried thistle withers (Wiki: Drunk parrot, Dried thistle, Troll thistle). The troll thistle's line is a game message on the Drop's own tick, with the drop's sound 2739 (rsprox.net 738 t1457); no public recording shows the other two.
- **fixed** The troll potion gave no experience and could be made at any level. Now 77.5 Herblore experience at level 31, boosts allowed (Wiki: Troll potion; 77 in ecddac52 t2661, bf3b46f2 t9939, 0938ca90 t5800, a1475de8 t4244). The refusal's words are ours.
- **fixed** A player boosted to 31 Herblore was offered the quest and then refused. The Wiki allows the boost. If it has run out by "Yes.", the talk ends there (ours).
- **fixed** The hatch's catch and the rack's parrot are message boxes (ecddac52 t1286, t2961), the catch with sound 1498; the hatch with plain pineapple, the empty rack, the laundry basket and Sanfew's requirements are boxes on the Wiki. "Hmmm...perhaps I shouldn't try and mix these together. ..." is said by the player (Wiki dialogue data). Drying and grinding are spam lines (ecddac52 t2651, t2656).
- **fixed** The key comes the tick after "You search the drawers..." (ecddac52 t3350-3351, bf3b46f2 t10500-10501, 0938ca90 t6317-6318).
- **fixed** "I'd better not mess around with Eadgar's stew!" belonged to the troll kitchen's Troll Stew (3824), so Eadgar's own fire (3775) dried thistles and cooked food. Now the line is his fire's, with the player's words first, and it leaves the item alone (Wiki: "Using any item on Eadgar's fire"; no public recording).
- **fixed** Sanfew's menus. Only a player who has started Zogre Flesh Eaters is asked "Ask about Sanfew Serum." or "Ask general questions." first; for everyone else he goes straight on (ecddac52 t3752-3755, bf3b46f2 t10785-10789). His offer of work and "Actually, I don't need to speak to you." are one menu (ecddac52 t415, bf3b46f2 t7339, 0938ca90 t3242).
- **fixed** A parrot, robe or storeroom key in the bank, on the ground, in a grave or at Death's Office counts as owned: no second one. With a full pack the parrot, the robe and the goutweed land under the player (Wiki), where they were lost and the quest went on. Ours: with a full pack the thistle stays where it grows.
- **fixed** A player who lost the parrot after Eadgar had seen it could go no further: the hatch gives no second one and he had none. Now he gives it back, as the Wiki says, or asks for space first and leaves it at that. A parrot fetched from the rack and then banked, dropped by a full pack or in a grave is not lost: he waits for it with "Did you get that parrot back?" and makes no fake man (ours, no public recording).
- **fixed** Eadgar repeated his first talk to a player who had not yet seen the cook ("Not yet." "Well, you should do that then."), and had a passer-by's greeting for one who had not yet fetched the parrot ("Did you get that parrot back?" "Not yet." "Hurry up then."). These two talks and the lost parrot's are missing from the transcript dump; the words are the Wiki's own [dialogue data](https://chisel.weirdgloop.org/dialogue/npcs/Eadgar).
- **fixed** Everything handed in at the first asking goes on to the potion in the same talk (ecddac52 t2533-2570, bf3b46f2 t9735-9784, 0938ca90 t5541-5582, a1475de8 t4120-4155), where a second talk was needed. He counts in words ("five chickens, ten bundles of grain"), and "I don't have anything." is said for nothing.
- **fixed** "Anything else I can do for you?" leads to his usual three options (ecddac52 t1168-1172, t2573-2577), not to the scarecrow's questions, no menu or even Sanfew's. The scarecrow's questions stay with the talk about hiding the parrot (Wiki dialogue data).
- **fixed** His greeting is one of four (Wiki: Transcript:Eadgar; three are recorded: ecddac52 t815, 0938ca90 t3725, a1475de8 t2164).
- **fixed** The stages and items came as a talk opened or an option was picked. Now each comes with its recorded line: 15 with "Goutweed is used ...", 25 with "Right. I'll just...", 30 with "Yes! It's bound to work. ...", 50 with "That's the plan. ...", 70 with "Good work. ...", 85 and the potion with "Excellent, thank you. ..."; the robe, the hatch's parrot, and the rack's parrot with stage 86, as the last line closes; the goutweed as the player says "I have some goutweed!" (ecddac52 t835, t1002, t1157, t1680, t2529, t2697, t2218, t1319, t2975, t3755).
- **fixed** Every talk went on wherever the player had been moved to. Now a line, box or option answered after a move, a teleport or a death ends the talk and gives nothing. Ours (no public recording). So is this: a talk broken off after Sanfew has taken the goutweed costs that goutweed; the storeroom has more.
- **fixed** Eadgar's stew cost nothing and healed nothing from the quest's own menus. Now, as in rsprox.net 739 t848-852: one set of logs goes as "Here you go! Enjoy!" opens; as that closes, "You get a bowl of mountain goat stew." with animation 829 and sound 2393; two ticks on, the spam line "You eat the mountain goat stew.". Yew logs in slot 4 went before ordinary logs in slot 8, so yew logs are taken and ordinary ones do not go first; whether the slot or the kind decides cannot be told from it, and we take the first slot with any logs. It heals 20 (Wiki: Eadgar). At full Hitpoints "It heals some health." is not sent (the same recording); for a hurt player it comes as a spam line on the eating's tick, as other food's does. No public recording shows that, the amount, or other kinds of logs.
- **fixed** The recorded lines have live's chat heads, in `server/plugins/quests/data/eadgars-ruse-chatheads.json`; all four recordings agree. The same words on Eadgar's, Burntmeat's and Tegid's own pages get the same heads (inferred), and so does "You'll never want to leave!", the one greeting no recording shows. Eadgar's reasons for living there, his stew and "We don't serve trolls!" have theirs from rsprox.net 739 (t50-849).
- **open** Lines no public recording read here shows keep the default head, 589 (or the shared table's): Sanfew's refusals, reminder, robe advice, serum and later talks; Tegid's second way; Eadgar on the zoo, "I told you, put it somewhere ...", the supplies still needed, the potion's recipe again, the lost parrot and fake man, and the storeroom; Burntmeat asked again; Parroty Pete's "Isn't it just?"; the parrot found too soon.
- **fixed** The storeroom door (3810) could never be unlocked: Doors.plugin answered its Open before the quest's handler ran. The quest now guards it through `door:toggle`: "You need to find the right key to open this door." until stage 90 with the key, then "You unlock the door." (sound 1631), stage 100, and the player walks through: the door opens onto 3811 with an inviswall on the doorway, carries the opener across and shuts two ticks later (ecddac52 t3381-3383, 0938ca90 t6351). From inside it always lets the player out.
- **fixed** The eight patrols (4148-4155) walk their LostCity loops, and each one spots a player on its own tile or one or two tiles ahead. In ecddac52 and bf3b46f2 all 11 catches are on its own tile or one or two ahead, and no guard misses a player it should see by that rule.
- **fixed** Goutweed from the crate was a chat line. It is now an item box (193), as recorded.
- **fixed** The kitchen drawers' Open searched for the key. Open now opens them (3816 to 3817, animation 536, sound 58, as recorded), Close shuts them (animation 535, sound 57, rsprox.net 739), and only Search on the open drawers finds the key, at stage 90.
- **fixed** The troll thistle never moved. Each pick now moves it to another of its five grass patches (LostCity; the recordings show all five, 2902,3674 in rsprox.net 738 t259 and 739 t766), with sound 2581.
- **fixed** Drying plays the cooking animation 897 with sound 2577 (ecddac52 t2651), grinding 364 with 2608 and mixing 363 with 2608, as recorded.
- **fixed** Alco-chunks were used up on the hatch after Eadgar had already seen the parrot. They are kept now, and the hatch only says the parrot flew off.
- **fixed** The completion's Herblore XP ignored `experience: false` (quest packs).
- **open** Not sent, from shared code: busy (varbit 12393) with each talk, client script 4871 at the start and the reward, 5931 and varp 456 on the reward tick; script 2249 with the storeroom's fade; the cooking success count (varbit 10648) with the dried thistle.
- **open** No public recording shows the quest journal, a refused hand-in, a dropped parrot or fake man, the second way to ask Tegid, or anything interrupted.

## Runs

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** existing account set to stage 87 with the fake man, placed beside Burntmeat with `::tele`. The server was restarted once for a fix, and the account was put back at the storeroom door at stage 90.
- **Route:** Burntmeat ("Yes! Look!"), then Open and Search on the kitchen drawers. `travel_to` down the stone staircase to the storeroom door, which unlocked. `travel_to` the crate: patrols caught the player several times and each time sent them back by the door. Searched the crate, closed the item box, and the sleeping guard knocked the player out to 2865,10088. Falador Teleport, then `travel_to` Sanfew ("Ask general questions.").
- **Result:** varp 335 went 87, 90, 100, 110. +11,000 Herblore XP, 1 quest point, burnt meat, and one goutweed taken. After a relog the stage was still 110, and Trollheim Teleport landed at 2890,3681.
- **Not checked:** stages 0 to 87 in game (the parrot, the supplies, the potion; these are covered by unit tests and earlier PRs), and how it looks in a client. `travel_to` from the storeroom to Taverley stopped at 2831,10076,2 ("blocked"), so the run teleported out as the recording did.

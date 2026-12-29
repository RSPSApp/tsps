---
quest: Swan Song
key: swan_song
status: in-progress
tested:
tester: agent
model: claude-opus-5-6
commit:
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to
---

# Swan Song

Herman's tales of the Wise Old Man and the final battle play as cutscenes, tick for tick as recorded with RSProx, and the Sea Troll Queen is
fought as recorded in the battle's copy of the colony. The sea trolls outside the gate, the netting for Arnold and the progress values are as recorded too.
What is known to differ is under "Findings". None of it has been watched in a client.

## Sources

- **Recording:** RSProx local capture `20261226T164607-dc3eca5`, revision 243, a normal members' world, 2026-12-26: the whole quest, once. "t2715" below
  is its tick. rsprox 243/976020, a members' world, has the queen's prayer drain, a third tile the later sea trolls rise on, and a sixth and seventh fish,
  which ours does not; its values are as quoted in the reviews of PR #10926 and #10981.
- **Wiki:** [Swan Song](https://oldschool.runescape.wiki/w/Swan_Song) and its transcript, for the words;
  [Sea Troll Queen](https://oldschool.runescape.wiki/w/Sea_Troll_Queen) for her maximum hits and her prayer drain.

## The cutscenes (`Scenes.SwanSong.js`)

- **Herman's tales** (t2715-2828): the ogre shaman, the drunken dwarf, the Shaikahan, the Kalphite Queen and the troll champion, each in a copy of the
  map of its own. In the last one the player is the Wise Old Man; in the two before it they are there unseen (NPC 716). The talk goes on 113 ticks after
  the first fade.
- **The final battle** (t4603-4798): seven skeletons rise and beat seven sea trolls, the Wise Old Man (the player in his form) beats their general,
  and the queen's wave floors him. Varbit 2098 is 160 meanwhile and 170 from his last line on.
- **The colony's people** (t4562-4948): Herman (2354,3683), Franklin (last seen at 2344,3667, t4606) and Arnold are in the battle's copy, which on live is
  the private copy of the colony the player has been in since the gate. Arnold comes into view and leaves it three times (t4655-4700, t4747-4772,
  t4788-4798) and walks as he did then. Ramara and the fishing spots are not in the copy, and the Wise Old Man of Herman's office leaves it as the battle
  starts.
- **Data:** `data/swan-song-scenes.json` has every event of both. The fight in it is the one that was recorded, so it goes the same way every time.
- **Ours:** a player who leaves early, by a logout or by being moved, has their own form, their legs and the screen back. The tales then start over with
  Herman, the quest started, and the battle can be seen again from him. Out of view Arnold waits on the tile his next recorded step comes from, and Franklin where he was
  last seen.

## The sea trolls outside the gate (`Trolls.SwanSong.js`, `SwanSong.Quest.js`)

- **The way there** (t2925-2933): past the Wise Old Man's last line the player crawls through the hole after him and walks on to 2344,3657.
- **The first three** (t2945-2961): the Wise Old Man is at 2343,3657, and three ticks later hears something coming, in the chatbox and over his head. The first
  troll (4308) rises from the sea five ticks after that, at 2349,3659, then 2349,3657 and 2349,3655, two ticks apart, with the camera on them. They leap
  ashore ("Grrr!") on ticks 11, 12 and 13, and the player is free from the first leap on.
- **The rest:** seven in all, in both recordings. On the tick each of the first four dies the next one rises at 2349,3656 or 2349,3657, or at 2349,3658
  (rsprox 243/976020, tick 1649), and it is one tile ashore three ticks later. Varbit 2111 counts the dead. As the seventh dies the player says
  "Got them all!" overhead (t3253).
- **Their sounds:** 853 with each attack, 856 with each hit they take, his too, and 854 as they die, the three that come for the fish as well.
- **Wiki:** eight trolls of level 79; both recordings have seven.
- **The Wise Old Man:** his first cast is 8 ticks after his line, then one every 5. A strike, a splash or a stone lands two ticks later, with the recorded
  graphics, sounds and flight. He stays until the player goes in through the gate.
- **Ours:** which of the three tiles a later troll rises on. A player who comes back after a logout, or was moved away while the battle opened, has the opening
  again with the trolls still to be beaten; one who walks off after the talk takes the hole by themselves, and the battle begins once they are through.
  Once it has opened, the trolls and the Wise Old Man wait in the yard for a player who leaves by a teleport or a death, until they log out.

## Netting for Arnold (`Netting.SwanSong.js`)

- **The casts** (t3552-4043, level 84 Fishing): "You cast out your net..." on the click, then every five ticks what the last cast brought and the next one. Another
  click starts the five ticks over.
- **The trolls:** after the first, third and fourth fish the next thing to come up is a sea troll (4309, 4310, 4311). It knocks the player a tile back, which
  ends the netting, and is on them a tick later. Varbit 2106 counts the first five fish and 2107 these trolls;
  2106 stays at 5 for a sixth and seventh fish (rsprox 243/976020, ticks 3041 and 3181).
- **Ours:** a flat 8 in 54 a cast, at any level, which is what the recording's casts brought. Nothing bites while a troll is alive, and one left behind by a logout comes
  again before the next fish.

## The Sea Troll Queen (`Combat.SwanSong.js`, `Scenes.SwanSong.js`)

- **Where** (t4798): in the battle's copy, which goes on with the player free in it and the Wise Old Man on the ground (NPC 4307). The whole colony is in
  it.
- **The colony's people** stay in it. Arnold walks about (t4809-4947), always on the tiles he was recorded on before, so he and Franklin wander there by
  themselves: Arnold three tiles round 2329,3689 and Franklin two round 2342,3667. Herman never leaves his tile.
- **Her attacks** (t4799-4942): one every 4 ticks, the first a tick after the player is free, and never a step while the
  player was within nine tiles. Beside her 18 blows (animation 3991) and 17
  waves (3992) in no order, whatever the player prays against; out of her reach a wave, or the prayer drain. The wave (projectile 162) flies 46 + 10 cycles a tile from cycle 25,
  and its impact (163) or splash (85) is sent with the cast. Protect from Magic stopped every wave.
- **Her prayer drain** (rsprox 243/976020, ticks 4950 and 4954, Protect from Magic on, nine and three tiles away): in place of the wave, with no animation
  and no hitsplat. Projectile 171 flies from the player to her (cycle 48 to 46 + 10 a tile), with graphic 172 on the player, area sound 149 (6 loops, then 3)
  and "Your prayer got drained!". The points go on the same tick: 65 to 42, then 41 to 23.
- **Her death** (t4944-4949): the animation (3993) and varbit 2098 at 180 on the tick of the last hit, the real map on the same tile 4 ticks later, and the
  player's line the tick after.
- **Wiki:** at most 16 with a blow and 37 with a wave, and the drain for a player out of her reach with an overhead prayer on.
- **Ours:** the even choice between blow and wave, a reach of 10 tiles (9 recorded), and for the drain the points, 10 and a fifth of those left, and the loops of its
  sound, 2 and one for every two tiles; both give the two recorded values.
  Nobody was spoken to in the recorded fight: Herman doesn't answer in ours, and Franklin and Arnold say what they do on the real map at that step.
  Leaving the copy, by the gate, a teleport, a logout or a death, ends the fight. Herman's "No, I'm ready to move on with the quest." starts it again, in a
  new copy, with her at full health.

## The progress values (`nativeStage`, `RECORDED_LINES` and `colonyValue` in `SwanSong.Quest.js`)

- **Varbit 2098:** 5 as Herman takes the player on (t2695), 10 after his tales (t2828), 15 as the Wise Old Man agrees (t2886), 20 as he asks for runes
  (t2894), 30 as he leaves with them (t2901), 40 once he has asked if the player is ready (t2920), 55 with the last troll dead (t3253), 60 at the gate
  (t3271), 65 as he joins Herman (t3294), 70 with the jobs (t3297), 80 with both done (t4113), 90 as he names Frumscone (t4149), 95 as Frumscone tells of
  a necromancer (t4315), 100 as the player agrees (t4327), 110 as Malignius asks for bones (t4421), 120 as he names the Crafting Guild (t4427), 130 with
  the crafter's pot (t4462), 140 with the seeds (t4541), 150 as Herman hears of the army (t4595), 160 to 180 as above, 190 as the Wise Old Man leaves
  (t4986) and 200 with the reward (t5001).
- **Varbit 2112** (`swansong_colony`): 1 past the tunnel (t2928, t4562), 0 after a teleport out (t4179), 2 from the Wise Old Man's last line in the battle
  (t4789) and 0 once the player is back from the dead queen (t4948). Nothing in the cache's NPCs and objects changes with it.
- **Wiki:** "By the way, where's the Wise Old Man gone?", to Herman before Malignius is met: the cache has him out of the office at 95 and 100.
- **Ours:** 15, 40, 65, 150 and 190 are not kept: after a login that talk starts over at the value before it. 2112 is 0 in the colony before the battle,
  and 1 for a login inside or after leaving the queen alive.

## Findings

- **open** The Wiki says running far away from the queen can make her move, and has a safespot built on it. Both recordings stay within nine tiles, so they
  don't show it. Ours follows a player who is past her reach, out of the water and down the beach, until she can cast again; that distance is our choice.
- **open** The Wiki says she destroys a dwarf multicannon at once; ours can't be set up there, as in any copy.
- **open** After the crawl live shows a short shot of the hole (t2933-2945), the map off and a figure in another form crawling out of it and yawning, most likely the
  Wise Old Man; the recording doesn't say who it is. Ours leaves it out.
- **open** The Wise Old Man landed 14 strikes and splashed 3 before he ran out of runes (t2956-3036). The Wiki says ten casts and rsprox 243/976020 has ten; ours has
  ten.
- **recorded** Varbit 2098 goes on to 205 (t15402) and 210 (t18015) in Making Friends with My Arm, as the Wise Old Man is put in his coffin and as he leaves
  Weiss. In the cache 205 hides him from his house in Draynor (2109) and 210 shows him there again. Ours sends 210 as the wedding talk with his goodbye begins, not as he leaves.

## Runs

None yet.

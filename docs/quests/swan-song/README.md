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
fought as recorded in the battle's copy of the colony. The rest of the quest has not been
held against the recording yet; what is known to differ is under "Findings". Neither the cutscenes nor the queen's fight has been watched in a client.

## Sources

- **Recording:** RSProx local capture `20261226T164607-dc3eca5`, revision 243, a normal members' world, 2026-12-26: the whole quest, once. "t2715" below
  is its tick.
- **Wiki:** [Swan Song](https://oldschool.runescape.wiki/w/Swan_Song) and its transcript, for the words;
  [Sea Troll Queen](https://oldschool.runescape.wiki/w/Sea_Troll_Queen) for her maximum hits and her prayer drain.

## The cutscenes (`Scenes.SwanSong.js`)

- **Herman's tales** (t2715-2828): the ogre shaman, the drunken dwarf, the Shaikahan, the Kalphite Queen and the troll champion, each in a copy of the
  map of its own. In the last one the player is the Wise Old Man; in the two before it they are there unseen (NPC 716). The talk goes on 113 ticks after
  the first fade.
- **The final battle** (t4603-4798): seven skeletons rise and beat seven sea trolls, the Wise Old Man (the player in his form) beats their general,
  and the queen's wave floors him. Varbit 2098 is 160 meanwhile and 170 from his last line on.
- **Data:** `data/swan-song-scenes.json` has every event of both. The fight in it is the one that was recorded, so it goes the same way every time.
- **Ours:** a player who leaves early, by a logout or by being moved, has their own form, their legs and the screen back. The tales then start over with
  Herman, and the battle can be seen again from him.

## The Sea Troll Queen (`Combat.SwanSong.js`, `Scenes.SwanSong.js`)

- **Where** (t4798): in the battle's copy, which goes on with the player free in it and the Wise Old Man on the ground (NPC 4307). The whole colony is in
  it.
- **Her attacks** (t4799-4942): one every 4 ticks, the first a tick after the player is free, and never a step. Beside her 18 blows (animation 3991) and 17
  waves (3992) in no order, whatever the player prays against; out of her reach a wave. The wave (projectile 162) flies 46 + 10 cycles a tile from cycle 25,
  and its impact (163) or splash (85) is sent with the cast. Protect from Magic stopped every wave.
- **Her death** (t4944-4949): the animation (3993) and varbit 2098 at 180 on the tick of the last hit, the real map on the same tile 4 ticks later, and the
  player's line the tick after.
- **Wiki:** at most 16 with a blow and 37 with a wave, and over 20 prayer points at once from a player out of her reach with an overhead prayer on.
- **Ours:** the even choice between blow and wave, a reach of 10 tiles (9 recorded), and that the drain is the same wave and takes 21 points when it hits.
  Leaving the copy, by the gate, a teleport, a logout or a death, ends the fight. Herman's "No, I'm ready to move on with the quest." starts it again, in a
  new copy, with her at full health.

## Findings

- **open** How the queen's prayer drain looks and how much it takes is not recorded: the player stood beside her all along.
- **open** The Wiki says she destroys a dwarf multicannon at once; ours can't be set up there, as in any copy.
- **open** `swansong_colony` (varbit 2112) is 1 in the colony, 2 in the queen's fight and 0 outside on live. Ours never sends it; no NPC or object in the
  cache changes with it.
- **open** The people of the colony stood in the distance of the recorded battle; the copy is without them.
- **open** The trolls outside the colony rise one after another (from t2953); ours are all there at once.
- **open** Fishing for the fresh monkfish took 65 to 140 ticks a catch; ours is one a click.
- **open** Varbit 2098 also stops at 15, 20, 40, 60, 65, 95, 100 and 190 on live, which ours never sends.

## Runs

None yet.

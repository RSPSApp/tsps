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

Herman's tales of the Wise Old Man and the final battle play as cutscenes, tick for tick as recorded with RSProx. The rest of the quest has not been
held against the recording yet; what is known to differ is under "Findings". Neither cutscene has been watched in a client.

## Sources

- **Recording:** RSProx local capture `20261226T164607-dc3eca5`, revision 243, a normal members' world, 2026-12-26: the whole quest, once. "t2715" below
  is its tick.
- **Wiki:** [Swan Song](https://oldschool.runescape.wiki/w/Swan_Song) and its transcript, for the words.

## The cutscenes (`Scenes.SwanSong.js`)

- **Herman's tales** (t2715-2828): the ogre shaman, the drunken dwarf, the Shaikahan, the Kalphite Queen and the troll champion, each in a copy of the
  map of its own. In the last one the player is the Wise Old Man; in the two before it they are there unseen (NPC 716). The talk goes on 113 ticks after
  the first fade.
- **The final battle** (t4603-4798): seven skeletons rise and beat seven sea trolls, the Wise Old Man (the player in his form) beats their general,
  and the queen's wave floors him. Varbit 2098 is 160 meanwhile and 170 after it.
- **Data:** `data/swan-song-scenes.json` has every event of both. The fight in it is the one that was recorded, so it goes the same way every time.
- **Ours:** a player who leaves early, by a logout or by being moved, has their own form, their legs and the screen back. The tales then start over with
  Herman, and the battle can be seen again from him.

## Findings

- **open** Live fights the queen in the battle's copy, with the Wise Old Man on the ground beside her (NPC 4307), and is back on the real map once she is
  dead (t4948). Ours has her on the real map, without him.
- **open** The people of the colony stood in the distance of the recorded battle; the copy is without them.
- **open** The trolls outside the colony rise one after another (from t2953); ours are all there at once.
- **open** Fishing for the fresh monkfish took 65 to 140 ticks a catch; ours is one a click.
- **open** Varbit 2098 also stops at 15, 20, 40, 60, 65, 95, 100 and 190 on live, which ours never sends.

## Runs

None yet.

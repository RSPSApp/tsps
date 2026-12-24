---
quest: Mountain Daughter
key: mountain_daughter
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Mountain Daughter

Compared with seven public recordings, scene by scene and line by line; the tests drive the same talks and clicks. No full run in a client has been written down yet.

## Recordings

All on rsprox.com, normal worlds. "To a Fremennik": the player had finished The Fremennik Trials.

| Recording | Date | Revision | World | The quest | To a Fremennik |
| --- | --- | --- | --- | --- | --- |
| [53fafec2fb674c3eb73e5a90199f92af](https://rsprox.com/recordings/53fafec2fb674c3eb73e5a90199f92af/) | 2026-11-06 | 242 | 306 | t20396-24421, start to end | no |
| [560883a3b66c4da5a89b4eb8d5e39e1b](https://rsprox.com/recordings/560883a3b66c4da5a89b4eb8d5e39e1b/) | 2026-11-18 | 242 | 478 | t1167-2295, the start and the pool | no |
| [3ac3fac39b014acebf189be44eec969e](https://rsprox.com/recordings/3ac3fac39b014acebf189be44eec969e/) | 2026-12-11 | 243 | 495 | t12353-15562, start to end | yes |
| [a35486c48f65468fb04055209e28f1aa](https://rsprox.com/recordings/a35486c48f65468fb04055209e28f1aa/) | 2026-12-12 | 243 | 523 | t316-1456, the start to the half rock | no |
| [a9ef97797f5b42799d7db87cf93980b7](https://rsprox.com/recordings/a9ef97797f5b42799d7db87cf93980b7/) | 2026-12-12 | 243 | 302 | t14-1184, the fruit to the end | no |
| [1989c111de5d4aea8fcdb52a06e1c23d](https://rsprox.com/recordings/1989c111de5d4aea8fcdb52a06e1c23d/) | 2026-12-19 | 243 | 567 | t425-1737, the start to Svidi | yes |
| [ef167fcf0e574c6e8a2779b2f3f738b0](https://rsprox.com/recordings/ef167fcf0e574c6e8a2779b2f3f738b0/) | 2026-12-20 | 243 | 524 | to t1209, the fruit to the end | yes |

## Findings

- **fixed** The rope, the rockslide, the tree, the clump of rocks, the plank and the fall off the flat stones play with their exact moves, animations, sounds and locs (a35486c4 t322-331, t539-574, t900; a9ef9779 t475-483).
- **fixed** Before the quest the guard at the rockslide refuses the way in, with other words for a Fremennik, and lets a player who came in by the rope climb out. From the transcript; no public recording found.
- **fixed** One Kendal stands in his cave, for everyone. His talk sets varbits 274, 267, 268 and stage 40 with its lines; the player's own Attack opens the fight, he appears in the shared one's place (varbit 269) and swings three ticks later (a9ef9779 t554-713). The stage, the bearhead and the message come with his death animation, however he dies.
- **fixed** The start is asked with "Start the Mountain Daughter quest?" (a35486c4 t434), and stages 10, 20, 30 and 60 and varbits 262, 263, 264, 266 and 270 come with the line or the end of the talk that sets them. Hamal keeps one menu while the two tasks are open, without the topics already told (3ac3fac3 t13895-13957, a9ef9779 t293-348).
- **fixed** The Ancient Rock takes six ticks and stands split for nine (a35486c4 t1265-1283); the fruit is eaten where it lies in the pack (a9ef9779 t89-96); the burial, the cairn and the scroll follow a9ef9779 t1157-1175.
- **fixed** 227 lines carry the chat animation of the recordings, which agree on every one.
- **open** Not sent here, and shared code: the busy varbit (12393) outside the crossings and scenes, the recent-quests varps (6230 to 6239) with each stage, scripts 1508 (box layout), 4871 (at the start and the end), 5931 (with the Kendal's death and the scroll) and 4517/4518, the arrow tracker (varp 2691) in the cave, scripts 7191 and 7192 (the loot tracker) as the Kendal's bones fall (a9ef9779 t713), varps 4514 and 4521 on the kill (a9ef9779 t711), the chat box with the quest's name that opens with the scroll (interface 983, script 917; a9ef9779 t1175), and on the completion tick the area music's silence (song 147), the full run energy and the disease reset (varp 456). Live leaves the arrow after a fight; here it is cleared.
- **fixed** Asleif's corpse is one spawn for everyone, back 7 ticks after it is taken (the recordings have 6, 7 and 8). A player who has buried her cannot take another; what live says to that click is not recorded, so nothing is said.
- **open** The words of the pool's reminder about the peace are missing from the Wiki, and no public recording found has them; the reminder goes without.
- **open** Our reading, with no recording: what "No." answers at the start, "What is it, outerlander?" as Hamal's greeting before Brundt names the rock, the bushes' talk under his food topic, the step to the grave's side, and "Nothing interesting happens." for a burial off the island.

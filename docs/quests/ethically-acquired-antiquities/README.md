---
quest: Ethically Acquired Antiquities
key: ethically_acquired_antiquities
status: in-progress
tested:
tester: agent
model: claude-opus-5-6
commit:
cache: osrs-243_2026-12-09
start: fresh
travel:
---

# Ethically Acquired Antiquities

Compared with three whole runs of the quest on live, packet by packet; not played in game. Tests:
`server/tests/ethically-acquired-antiquities-{capture,talks,items,scene}.test.cjs`, with real packets, map and plugins.

## Public recordings

| Recording | Revision, date, world | The quest |
| --- | --- | --- |
| rsprox.com 8904ca5819b044e3a71bbc038469772a | 243, 2026-12-14, 661 | t200-1441 |
| rsprox.com caac6192b53a40d294328f77b8ba6343 | 243, 2026-11-27, 551 | t25571-26803 |
| [rsprox.net 1695](https://rsprox.net/download/1695) | 226, 2024-10-30, 367 | t7114-7934 |

They agree on every stage, line, chat head, box, sound and movement they share. Where they differ, the difference is the player's:
One Small Favour done (caac6192, 1695) or not (8904ca58), Bone Voyage done (caac6192, 1695) or not, Renu unlocked or not.
Revision 226 lacks two commas of today's lines and the "Yes, let's see what you're trading." of the crews' first menu.

No public recording found has a refused start, a full pack, a lost item, an interrupted talk or scene, a failed interrogation, the
journal, or the book and the label from the storeroom's two crates. Those follow the Wiki where it has them.

## Capture facts

- **Completion** shows the diadem at zoom 400 and position (79, 127) and sends jingle 154 for 5,869 ms
  (8904ca58 t1436, caac6192 t26766, 1695 t7870).
- **Stages** (varbit 11193) come with the line or box that carries them. A visitor who saw nothing counts as asked with the
  player's "That's a shame. Well, thanks for your help." (8904ca58 t323), and stage 24 comes with "Okay, if you say so..." (t945).
- **The display's notice** (interface 873) stays until the player closes it; their thought comes that same tick (caac6192 t25571-25574).
- **The two crates:** the wooden shield sets varbit 11208 to 2 (caac6192 t26413).
- **The diadem** (varbit 11207) is back on display once the player leaves the museum's map square: the tick after a step over the
  edge (1695 t7933-7934), or with a teleport's landing (caac6192 t26803). A player who stays does not see it (8904ca58 t1436-1441).
- **The interrogation**, from the continue of "Ah..." (caac6192 t26440): the screen darkens; +2 a copy of the museum, the cutscene's
  curator, the side tabs away, song 537; +3 the camera; +4 light; +6 the first line with the meter at 50.
- **The story**, from the continue of "Well..." (t26550): +2 a copy of the Grand Museum and song 787; +3 the camera; +4 light; +6 the
  first line. The noise is sound 1243 (t26565). The blows are 2566, then 513 with 2565, then 2566, then 512 (t26586-26589), and the
  diadem is picked up over 2582 (t26600). +4 from the last continue stage 34 and dark; +6 back at 3258,3450 (t26605), +8 light; +10 the
  curator's "Now I don't know what to do..." (t26599-26609).

  We use 3258,3447, as in 8904ca58 t1294 and 1695 t7812.
- **Shame** rises by 4 to 14 across the recordings. The glory argument raises it from 79 to 93 at caac6192 t26521.
  The uniform roll is inferred. Whether the argument affects the amount is unknown. The 4 to 9 fall is our choice.
- **Betty** sets stage 20 when she mentions the notes (8904ca58 t856, caac6192 t26292, 1695 t7518).
  The later item box sets 11206 (t867, t26301, t7522).
- Shared code sends scripts 600, 2868, 58, 5006 and 2524 for dialogue, items, choices, notice and scroll.
  We omit busy 12393 during talks and scripts 2379, 5931, 917 and 4871. Scene gaps include overlays 122, 532 and 90,
  the remount of 160, varbit 4606 set to 3, hidelocops, cam_shake reset and cam_unlock.

## Choices of ours

- A talk ends when its player is moved, dies, or has another chatbox or window opened over it. Nothing more of it follows.
- An interruption inside the copy returns the player beside the curator unless already moved elsewhere.
  A death leaves a grave beside him and uses the normal respawn. No public recording shows these exits.
- A failed interrogation fades back to the museum the way a won one does.
- An item is given again only when the player has none anywhere: pack, bank, gravestone, Death's Office or the ground.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q034); PRs: [#1119](https://github.com/RSPSApp/tsps/pull/1119).

---
quest: Sheep Herder
key: sheep_herder
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Sheep Herder

Built from rsprox captures: local recording 1003243 (revision 243, the whole quest, "t" is a tick of
it) and the herding in 1001597, 1001677, 1002073, 1003051, 1003173, 1003174 and 1003185. No native
playthrough recorded yet.

## Findings

What live does, and where it comes from:

- **State.** Varp 60 goes 0, 1 (the feed line, t199), 2 (the suit, t246), 3 (t1301). Each sheep has a
  varbit (2231 red, 2232 green, 2233 blue, 2234 yellow): 0 loose, 1 penned, 2 dead, 6 incinerated, all
  back to 0 at t1301.
- **Sheep.** The loose ones are the shared world NPCs 6179-6182. The penned ones, 3990-3993, stand in
  the pen for everyone and show only on the player's own varbit at 1.
- **Prod.** Animation 799, sound 756 at the sheep (range 5) and "BAAAAA!" on the prod; from the next
  tick the sheep walks 4 tiles straight away, one a tick, or until blocked. If the first tile is blocked
  it is nudged 1 tile to the first open side of east, south, north, west (35 of 35 cases).
- **Into the pen.** A sheep prodded within 2 tiles of (2594,3362) jumps: inside the gate at once, at its
  place 2 ticks on, varbit and message box 4 ticks on, the player held meanwhile (t768 to t772).
- **Feeding and burning.** The feed is kept. The sheep falls when the first box is continued and is dead
  3 ticks on; its bones are the player's alone. Bones burn in 3 ticks (t1128 to t1134, t1203 to t1206).
- **Lost bones.** The journal goes back to "I must find the first sheep" while the bones are not carried
  (t1158), and the Wiki refuses another sheep of a colour only "while carrying that sheep's bones".
- **Plague doubt.** "Are you sure it's the plague?" is said by the two accounts with Plague City and
  Biohazard done (1002073, 1003173) and not by the two without (1001677, 1003243).
- **Reward.** Continuing the 100 coins line pays everything and opens the scroll in the same tick.

Ours, because nothing records it:

- A left-alone sheep starts home on 1 tick in 25 (recorded: 2-6% of ticks).
- A penned sheep is back at its start after 50 ticks. The recordings only show that it takes no longer.
- Without suit and cattleprod, the suit is asked for first (the order of the RuneScape 3 transcript).
- An incinerated colour, or a prod outside the quest, moves the sheep but never pens it.
- The journal line of an incinerated sheep while others remain, and the completed journal.

- **open** The quest rating box live opens under the scroll. No quest here has it.
- **open** Hunting diseased goats on Wyrmscraig, which the Wiki says the quest unlocks, isn't in the game yet.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) (q103); first port
[#1165](https://github.com/RSPSApp/tsps/pull/1165).

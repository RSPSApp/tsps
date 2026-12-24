---
quest: Sheep Herder
key: sheep_herder
status: passed
tested: 2026-12-22
tester: agent
model: claude-opus-5-6
commit: 75aa01e6c8be
cache: osrs-243_2026-12-09
start: fresh
travel: walk_to
---

# Sheep Herder

Built from rsprox captures: local recording 1003243 (revision 243, the whole quest, "t" is a tick of
it) and the herding in 1001597, 1001677, 1002073, 1003051, 1003173, 1003174 and 1003185. A fresh
account finished it on 2026-12-22; the differences
that run found are fixed, and it finished again on the fixed code.

## Findings

What live does, and where it comes from:

- **State.** Varp 60 goes 0, 1 (the feed, t199), 2 (the suit, t246), 3 (t1301). Each sheep has a
  varbit (2231 red, 2232 green, 2233 blue, 2234 yellow): 0 loose, 1 penned, 2 dead, 6 incinerated, all
  back to 0 at t1301.
- **Sheep.** The loose ones are the shared world NPCs 6179-6182. The penned ones, 3990-3993, stand in
  the pen for everyone and show only on the player's own varbit at 1.
- **Prod.** Animation 799, sound 756 at the sheep (range 5) and "BAAAAA!" on the prod; from the next
  tick the sheep walks 4 tiles straight away, one a tick, or until the map blocks it. If the map blocks the first
  tile it is nudged 1 tile to the first open side of east, south, north, west (35 of 35 cases).
- **Prodding a walking sheep.** Live moves the sheep first: the prod's sound comes from the tile it steps onto
  that tick (410 of 410), so it never loses a tick to a prod, and direction and distance count from there.
- **Somebody in the way.** The sheep waits, and finishes its 4 tiles once they have left: ten runs with the player on
  the fourth tile (157fad2b t65 to t71, 7cbe4841 t48, t283, t345,
  [93ca230a](https://rsprox.com/recordings/93ca230a5cb74b7a9a70a1184af3e23b/?from=455&to=461) t455 to t461, t477, t556,
  t602, t667, t702) and one with an NPC there
  ([0b46380e](https://rsprox.com/recordings/0b46380eac754c74868b950458232244/?from=250&to=256) t250 to t256). It is not
  nudged aside for somebody on its first tile (0b46380e t237 to t248;
  [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/?from=28633&to=28641) t28635 to t28638), and
  a nudge waits for the first open side even when another is free (2ffabf3c t28652 to t28655).
- **Into the pen.** A sheep prodded within 2 tiles of (2594,3362), counted that way, jumps (all 21): inside the gate at once, at its
  place 2 ticks on, varbit and message box 4 ticks on, the player held meanwhile (t768 to t772).
- **Feeding and burning.** The feed is kept. The sheep falls when the first box is continued and is dead
  3 ticks on; its bones are the player's alone. Bones burn in 3 ticks (t1128 to t1134, t1203 to t1206).
  A player who walked up to the incinerator puts them in 2 ticks after the last step, one already there on the
  click's tick (six rsprox.com recordings, e.g.
  [157fad2b](https://rsprox.com/recordings/157fad2b7c7049c39bd04be6af5c4207/?from=203&to=234) t205 to t207, t215).
- **Busy** (varbit 12393). On a tick after the prod that makes a sheep jump, the feed's box and the bones going in, or
  with the bones after a walk; off with the dust, or as the box that ends the jump or the feeding closes, by its
  continue or by another click (157fad2b t81 to t89, t103 to t116, t207 to t218;
  [31ae2e18](https://rsprox.com/recordings/31ae2e183e8f41c5b7bbb6367b949c67/?from=1441&to=1457) t1455).
- **Lost bones.** The journal goes back to "I must find the first sheep" while the bones are not carried
  (t1158), and the Wiki refuses another sheep of a colour only "while carrying that sheep's bones".
- **Plague doubt.** "Are you sure it's the plague?" is said by the two accounts with Plague City and
  Biohazard done (1002073, 1003173) and not by the two without (1001677, 1003243).
- **Reward.** After the 100 coins line Halgrive's 3,000 coins line is shown and waits. Continuing that one pays
  everything and opens the scroll in the same tick (rsprox.com, six recordings, e.g.
  [157fad2b](https://rsprox.com/recordings/157fad2b7c7049c39bd04be6af5c4207/?from=287&to=297) t287 to t297).
- **Start.** The feed line waits the same way. Continuing it starts the quest and opens the item box with the feed
  ([93ca230a](https://rsprox.com/recordings/93ca230a5cb74b7a9a70a1184af3e23b/?from=258&to=263) t258 to t263, and five
  more).

Ours, because nothing records it:

- A left-alone sheep starts home on 1 tick in 25 (recorded: 2-6% of ticks).
- A penned sheep is back at its start after 50 ticks. The recordings only show that it takes no longer.
- Without suit and cattleprod, the suit is asked for first (the order of the RuneScape 3 transcript).
- An incinerated colour, or a prod outside the quest, moves the sheep but never pens it.
- The journal line of an incinerated sheep while others remain, and the completed journal.

- **open** The penned sheep shows about 125 ms after the loose one goes; live swaps them in one tick. The
  client builds the first pose of any newly shown NPC in the background, so this isn't the quest's own.
- **open** Live's sheep turn for home after saying "Baa", also before their 4 tiles are done: all ten that turned on
  the run had said it 0 to 2 ticks before (e.g. 7cbe4841 t57 and t58), and the Wiki says a sheep that goes "Baa"
  returns to its first location. Ours roll 1 in 25 on each tick they take no step.
- **fixed** The quest rating box opens under the scroll ([quest completion](../../quest-completion.md)).
- **open** Hunting diseased goats on Wyrmscraig, which the Wiki says the quest unlocks, isn't in the game yet.

## Runs

### 2026-12-22 · agent · claude-opus-5-6 (plague jacket)

- **Why:** the jacket took gloves off before it was sure to go on. Nothing else changed since the recheck
  below, so only the jacket was played again.
- **Result:** worn over gloves, the jacket goes on and the gloves go to the pack; they don't go back on over it.
- **Not checked:** the refusal in a real duel. A test covers it with a hook that refuses the same way.

### 2026-12-22 · agent · claude-opus-5-6 (recheck)

- **Start:** fresh accounts, same route. The first jump (green) ran on the commit before; the other three
  colours, the finish and everything below on the commit above.
- **Result:** finished again, paid once. "BAAAAA!" and the sheep show through each jump. 14 prods on 14 ticks
  in a row moved a sheep 14 tiles; prodded from the side it takes the step it was on, then turns. A penned
  sheep survives logout, the save file and login.
- **Not checked:** a logout during the jump on this commit, two players prodding one sheep, sounds by ear.

### 2026-12-22 · agent · claude-opus-5-6

- **Start:** fresh account at varp 60 = 0 beside Councillor Halgrive, with 1,000 coins and energy potions.
- **Route:** suit from Doctor Orbon, cattleprod from (2604,3357), red, green, yellow and blue herded from
  their own spawns with ordinary prods, fed, burnt, back to Halgrive.
- **Result:** varp 60 0, 1, 2, 3; 4 quest points, 1,000 Hunter XP and 3,100 coins, once. Repeat talks,
  relog and the offline save hold. Logouts during the jump, the feeding and the burn lose nothing.
- **Found and fixed:** no "BAAAAA!" on the prod that makes a sheep jump, the sheep vanishing for a tick at
  each teleport of the jump, Doctor Orbon's second suit accepted twice, and Halgrive's 3,000 coins line
  missing from the chat.
- **Not checked:** sounds and the jingle, the lines that need other quests or the mourner outfit, poison
  on a penned sheep, banked bones, and the jacket with gloves. Tests cover these.

First port: [#1165](https://github.com/RSPSApp/tsps/pull/1165), issue [#728](https://github.com/RSPSApp/tsps/issues/728) (q103).

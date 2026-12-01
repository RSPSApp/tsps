---
quest: Sheep Shearer
key: sheep_shearer
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: d9269ba27
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Sheep Shearer

RSProx 105335 (rev 240) is a whole fresh run: start, journal, 20 shears, spinning, all 20 balls in
one hand-in, completion. The 2026-11-30 playthrough matched its pages, stage changes, rewards and
journal. Other evidence: 1718 (rev 227, starting with 20 balls), 105407 (rev 241, the unstarted
overview), 105410 and 105335 (shearing, The Thing), 3176 (rev 232, post-quest Fred), and a user
capture from 2026-11-06 (rev 242, file `20261106T224400-5ab63b4.bin`, kept outside Git) for The
Thing, the wool-only talk and a 19-ball hand-in.

## Findings

Newest first.

- **fixed** The journal in progress showed our own two sentences. Live (105335, ticks 528 and 2566)
  shows six lines, and its "I need to collect N more balls of wool." takes off the balls carried.
- **fixed** The unstarted overview built its start sentence from our wording. Live (105407, tick
  1013): "talking to Fred at his farm in northern Lumbridge."
- **fixed** All 20 balls handed in after the start showed a "You give Fred 20 balls of wool." box.
  Live (105335, ticks 2877-2879) shows none: 19 balls go before "That's the last of them." with
  varp 179 raised one at a time to 20, and the last ball goes with the reward.
- **fixed** Partial hand-ins set varp 179 once; it is now raised once per ball.
- **fixed** A shorn sheep said nothing. Live it says "Baa!" the tick after it changes (105335,
  105410).
- **fixed** Chat-head animations for the has-shears start, the spinning questions, the in-progress
  hand-in (105335) and post-quest Fred (3176).
- **fixed** The completion scroll's shears had no position; live sends 78, 128.
- **open** No capture shows the journal once enough balls are carried, or the completed journal.
  Both are our own wording.
- **open** `travel_to` from the sheep pen back to Fred once came back `blocked` at 3189, 3276,
  beside door 13001. Repeating the call opened the door and arrived.
- **fixed** Talk-to on The Thing (NPC 731) played Cold War's "I can't speak to the penguins when I'm
  not in my disguise." for every player. Live, with Cold War not started, the player says "That's a
  sheep...I think. I can't talk to sheep." (2026-11-06 capture, tick 333). Cold War now leaves the
  sheep to its own page until Cold War is started. Found in a hand check on a live client.
- **fixed** After meeting The Thing, Fred's "I need to talk to you about shearing these sheep!"
  always ran the hand-in, so a player with no balls said "I have some." and handed nothing over.
  Live (2026-11-06 capture, tick 499) plays the conversation for what the player carries; with
  wool only: "How many more do I need to give you?" … "Well go find a spinning wheel then…".
- **fixed** The final hand-in after earlier deliveries showed a "You give Fred N balls of wool."
  box. Live (2026-11-06, ticks 932–934) goes "Give 'em here then." → "That's the last of them." →
  "I guess I'd better pay you then." with no box; varp 179 goes 20 → 21 with the coins on the last
  page. The start-with-20 branch keeps its box (1718). (rsprox.net search hit 1686 for "That's the
  last of them", but that is Marika's Halloween line, not Fred.)
- **fixed** When Fred handed out shears, the has-shears lines ("Well, you're half way there
  already!…") played straight after, because that branch was checked once the new shears were
  held. The hand-out now continues to "Do you know how to spin wool?" as the Wiki's jump says. No
  capture covers the no-shears start; the has-shears start matches the 2026-11-06 capture.
- **fixed** "This icon denotes a Spinning Wheel on the world map." was a chat message; live shows it
  in an object box with obj 7670 `crafting_icon_dummy` (2026-11-06, tick 250). The same box in
  "Remind me how to spin wool." uses it too.
- **fixed** The "Fred! Fred! I've seen The Thing!" option showed in `finishing-up` and after the
  quest even if the player never met The Thing. Transcript:Sheep Shearer gives `finishing-up` the
  after-The-Thing menu ("Same as above"), the hand-in without The Thing has no menu, and
  Transcript:Fred the Farmer guards the option "If the player has interacted with the Thing". Without
  it, `finishing-up` now goes straight into the shearing talk and the post-quest menu drops the option.
  No capture covers the never-met case.
- **fixed** "You've started a new quest: Sheep Shearer" was never sent; it now follows
  "Yes, okay. I can do that." as in 1718.
- **fixed** The 20 balls of wool left at the "You give Fred 20 balls of wool." box; 1718 takes
  them with the coins on the last page, in the same inventory update.
- **fixed** Completion played jingle 238; 1718 plays 154.
- **fixed** The player says "a little **woolly**" (1718); the wiki has "wooly". Corrected in
  the dumper ([RSPSApp/osrsreboxed-db#35](https://github.com/RSPSApp/osrsreboxed-db/pull/35)) and regenerated.
- **fixed** Added the captured Fred and player chat-head animations from 1718.
- **open** (all quests) The scroll's item is sent at zoom 1 (live: 400), and the scroll opens a
  tick after completion. Shared quest runtime.
- **fixed** (all quests) The level-up message arrived before the completion message, and dialogue
  pages were not echoed to chat history. Neither happened in the 2026-11-30 run.
- **open** `travel_to` Climb-up on the Lumbridge castle staircase at 3204, 3207 used object
  56230, found by name. The live transport id is 16671. The hop still arrived. Climb-down
  on 16672 at the same tile had no note.

## Runs

### 2026-11-30 — agent — Claude Sonnet 5.5

- **Start:** fresh accounts (varp 179 = 0, empty inventory), each placed at Fred with `::tele` (the
  only teleport). Declared setup with `::item`: shears (1735) for The Thing run, then 7 and 13 balls
  of wool (1759) on it; 20 balls for the start-with-20 run. The first full run had none.
- **Route, full run:** picked up the shears at 3192, 3272, opened the unstarted overview, started
  with Fred, read the journal, `travel_to` into the pen, 20 Shear clicks (20 wool), `travel_to` to
  the spinning wheel (14889, 3209, 3212, plane 1), spun 20, read the journal, `travel_to` back to
  Fred. Pages matched 105335 in text and order. At "Give 'em here then." varp 179 went to 20 and one
  ball was left; the last page set 21.
- **Result:** varp 179 0 -> 21, quest points 0 -> 1, Crafting 0 -> 50 (spinning) -> 200 XP, level 3,
  as in 105335; 60 coins; scroll "1 Quest Point", "150 Crafting XP", "60 Coins". Post-quest Fred
  offered no Thing option; a relog kept stage, point, XP and items.
- **The Thing and partial hand-in:** sheared The Thing; the Thing menu, then the empty-handed talk; 7
  balls (box "You give Fred 7 balls of wool.", varp 8, journal "13 more"); 13 balls with no box;
  post-quest "I've seen The Thing!" played as 3176. An earlier account for this run was dropped
  after the `blocked` leg above.
- **Start with 20:** the box "You give Fred 20 balls of wool.", varp 1 -> 21, 60 coins, 150 XP.
- **Not checked:** anything on screen (chat heads, the scroll model's place, the overhead "Baa!",
  which was read from the NPC's state), a full inventory, wool regrowth in game, Zanaris sheep.

### 2026-11-07 — agent — Claude Opus 5.5

- **Start:** fresh account (varp 179 = 0, empty inventory, Crafting 1), placed at Fred with
  `::tele` (the only teleport). A second fresh account was given shears (1735) with `::item` to
  check the has-shears start. The worktree's own agent MCP was used, on port 39826 for this session
  because Windows holds the slot's 49826.
- **Route:** "I'm looking for a quest.", "Yes.": Fred handed out shears, then "Do you know how to
  spin wool?" once, and the icon as an item box. `travel_to` into the field: The Thing got away
  ("The... whatever it is..."), a sheep gave wool. At Fred: the Thing menu, then the wool-only talk
  as captured. Then 19 balls of wool (1759) were supplied with `::item` as declared setup (the
  shear/spin loop was played on 2026-10-29), and the 19-ball hand-in matched the capture page for
  page. One more ball: the final hand-in with no box.
- **Result:** varp 179 = 21, quest points 1, 60 coins, Crafting 0 → 150 XP. A relog kept stage,
  quest point, coins and XP. The has-shears start matched the capture (no hand-out, one spinning
  question).
- **Not checked:** spinning on the wheel and walking to Lumbridge (2026-10-29 run), the chat-head
  animations and box zoom on a real client, post-quest Fred.

### 2026-11-03 — agent — Claude Opus 5.5

- **Start:** fresh account (varp 179 = 0, 0 quest points, Crafting 1), placed at Fred with
  `::tele` (the only teleport); 20 balls of wool (1759) supplied as declared setup, as in 1718.
- **Route:** Fred, "I'm looking for a quest.", the Thing lines, "Yes.", the 20-ball branch.
  Text, options and order matched 1718 page for page, including "woolly".
- **Result:** "You've started a new quest" and varp 179 = 1 after "Yes, okay. I can do that.";
  the statement box "You give Fred 20 balls of wool." with the wool still carried; on the last
  page varp 179 = 21, 1 quest point, the wool replaced by 60 coins, 150 Crafting XP. Repeat
  talk opened Fred's post-quest menu; a relog kept stage, quest point, coins and XP.
- **Not checked:** the shear/spin route and the partial hand-in branches (no capture; played
  2026-10-29), chat-head animations on screen, the jingle on a client.

### 2026-10-29 · agent · grok-4.7

- **Start:** quest unstarted (varp 179 = 0, quest points varp 101 = 0, empty inventory and
  equipment). The account was already level 99 in every skill (13,034,431 XP). Placed at
  3190, 3274 with `::tele` (the only teleport). The user watched in their own client.
- **Route:** Fred the Farmer, "I'm looking for a quest.", then "Yes." Varp 179 became 1 and
  Fred gave shears (1735). `travel_to` into the pen opened door 13001, gate 12987 and stile
  12982. Shearing The Thing (NPC 731) played animation 3570 a tick later and, on the third
  tick, "The... whatever it is... manages to get away from you!" Twenty Shear clicks each
  gave "You get some wool." `travel_to` to the castle spinning wheel (14889 at 3209, 3212,
  plane 1) opened gate 12986, climbed the staircase and opened door 1543. Spinning all
  twenty took Crafting from 13,034,431 to 13,034,481. `travel_to` back used staircase 16672.
  "I need to talk to you about shearing these sheep!" handed over "You give Fred 20 balls of
  wool."
- **Result:** varp 179: 1 → 21. Quest points: 0 → 1. Crafting: 13,034,481 → 13,034,631
  (+150). Inventory: twenty balls of wool removed, 60 coins added, shears kept. Scroll:
  "You have completed Sheep Shearer!", "Quest points: 1", "1 Quest Point", "150 Crafting XP",
  "60 Coins". Repeat talk offered the post-quest options, including The Thing; "I'm lost."
  gave Fred's directions and no further reward. After relog, varp 179 stayed 21, quest
  points stayed 1, Crafting stayed 13,034,631, and the shears and 60 coins were still there.
- **Not checked:** handing wool in over several visits, starting while already holding 20
  balls, a full inventory when Fred offers shears, wool regrowth, Zanaris sheep, the quest
  journal, the other pre-start options, and the post-quest Thing conversation. Not checked
  visually.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved
  here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later
  plugin change is not flagged automatically. That report said the sheep escape animation
  was missing; the 2026-10-29 run did not reproduce it.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer,
  dialogue, event or cutscene parity claim.

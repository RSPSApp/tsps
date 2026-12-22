---
quest: Cook's Assistant
key: cooks_assistant
status: passed
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: 754d792d68
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Cook's Assistant

A fresh account completed the quest by the normal route, travelling only with `travel_to`
after being placed in the kitchen, and the conversation matches rsprox captures 1718, 100656,
105335 and 105381. Repeat talk and relog hold. Only the "Actually, I know where to find this stuff."
answer of the "Where do I find..." menu has a capture (105335); the other answers weren't played.

## Findings

- **fixed** One click on the dairy cow filled one bucket. It now goes on by itself until no empty bucket is left: the first
  2 ticks after the op, each one after it 8 ticks later (rsprox 3179, rev 232, world 367: ticks 11611 and 11619; 90, a
  Leagues V world: ticks 8593 and 8601). No recording shows a bucket used on the cow, so it shares these ticks.
  No recording shows a worn cowbell amulet with empty buckets, so they stay at 8 ticks: its 6 ticks instead of 7 are the
  bottomless milk bucket's. A teleport, or a dialogue or other blocking interface opening, ends the milking; no recording
  shows either with empty buckets.
- **fixed** A return visit carrying all three ingredients opened on the Cook's "How are you getting on with
  finding the ingredients?". Live skips it and opens on the first "Here's a ..." line (rsprox 100656
  tick 2495, 105335 tick 2452, 105381 tick 1506). The Wiki transcript puts the question before both
  conditions; the captures are followed here. Every capture carries all three ingredients, so the
  skip applies only to that case; a return with one or two (or with the rest after an earlier
  hand-in) has no capture and keeps the Wiki's question.
- **fixed** On a return visit each ingredient left the inventory when the player continued past its
  "Here's a ..." line. Live removes it on the tick the line opens (105335 ticks 2452/2454/2455,
  100656 ticks 2495-2497).
- **fixed** The in-progress journal's wording and order. Live (105381 tick 1492) opens "It's the Duke
  of Lumbridge's birthday and I have to help his Cook make him a birthday cake. ..." and lists
  carried ingredients as "I have found a bucket of milk to give to the cook." in milk, flour, egg
  order.
- **open** No capture or Wiki page shows the journal line for an ingredient that is neither carried
  nor handed in, or one already handed in. Those keep a plain label and a struck-through label.

- **fixed** Chat line breaks. Live breaks each chat line with `<br>`; this server sends the paragraph whole and
  the client wraps it the way `ChatTextLayout.wrap` does. Against rsprox 1718 that gives live's lines for all 15 chat
  boxes of the conversation (`tests/cooks-assistant-capture.test.cjs` compares the drawn lines).
- **open** The completion scroll opens a tick after the quest completes; live closes the chatbox and opens it on
  the completion tick (1718 tick 7095). `showCompletedScroll` waits a tick for every quest (#8279).
- **fixed** The chat quest link follows the player's chatbox background, as live does (varbit
  chatbox_transparency 4608): `<col=081190>` opaque (a default player), `<col=0ab0ff>` transparent. Confirmed by the
  transcripts: `rsprox_transcripts/227/01718.txt:192` prints `[varbit] id=chatbox_transparency (4608), old=0, new=1` at
  login and that recording's Cook's Assistant links are `0ab0ff` (`:148452` start, `:148980` completion);
  `226/01694.txt` never sets 4608 and carries `081190`. Over all 84 transcripts with a quest link: 133 links `081190`
  with 4608 unset, 85 links `0ab0ff` with 4608 = 1, 4 links `0ab0ff` in a file with no 4608 packet
  (`235/03333.txt`, state unknown). `tests/quest-chat-link-colour.test.cjs`.
- **fixed** Against rsprox 1718 (rev 227) and 4156 (rev 238): the completed journal's wording, the
  missing "You've started a new quest" line, chat-head animations, completion jingle 152, and the
  ingredients leaving the inventory on continuing past the hand-over box.
- **fixed** Against the Wiki transcript only (no capture): the "You still need to get" message box.
- **open** Gathering the ingredients against rsprox 1718 (rev 227, Leagues V; ticks 1986-2005 and 2132-2216,
  `tests/cooks-assistant-gathering-capture.test.cjs`), each checked on a normal world: rsprox 3181 and 3179 (rev 232,
  world 367). Routes, ladders and the flour bin's timing match live tick for tick; these do not:
  - Wheat: live walks onto the wheat's own tile, and the grain comes the tick after that step; this server picks
    from beside it, a tick sooner (3181 ticks 1623-1627: beside it at 1624, onto it at 1626, grain at 1627).
  - Hopper: live takes the grain on the op tick and sends the message with sound 2576 two ticks later, holding
    the player until then (3181: arrival 1797, message 1800). This server sends the message at once, with no sound.
  - Hopper controls: live plays sounds 2400, 2579 and 2400 and sends the message as a spam line (type 105) (3181
    ticks 1961, 2225, 5342). After a walk to the controls it sets the bin's full bit (varbit 5325) on the op tick
    and the rest a tick later; clicked from beside them, all of it comes on the click tick (3181 1961, 5342). This
    server sends it all on the op tick, without the sounds, as an ordinary game message.
  - Flour bin: live plays sound 2584 with each pot and sends both messages as spam lines (3181 ticks 3351, 3419).
    Live sends no loc for the bin (the client resolves it from varbit 5325); this server re-sends the resolved bin
    each time.
  - Not a difference: wheat depletion. On a normal world each pick removes the wheat (3181 tick 1627 and the
    next four picks), as `pickables.json` does. 1718 (one wheat picked twice) and rsprox 75 (one wheat picked
    eight times) never removed it; both are Leagues V worlds, so the test lists that as the recording's Leagues
    behaviour.

## Capture audit

Rsprox 100656, 105335 and 105381 (local imports, all live OSRS) carry the start
again, the empty-handed "Actually, I know where to find this stuff." exit (105335) and three return
hand-ins with all ingredients. On every return the first packet after the Talk-to is the player's
"Here's a bucket of milk." line, and each "Here's a ..." line removes its item in the same tick.
105381 also carries the in-progress journal with all three ingredients carried.

Rsprox 1718, ticks 7072-7095, carries the start and the all-ingredients hand-in in one conversation.
The live run on this server matches it box for box: speakers, text, options, item box objects 1933
and 1927, varp 29 going 0 → 1 on continuing past "Yes, I'll help you.", 1 → 2 on continuing past the
last line, scroll item 1891, 1 quest point, 300 Cooking XP.

`tests/cooks-assistant-capture.test.cjs` checks this automatically: it replays 1718's clicks on the
recorded ticks and compares every chat box (chathead, animation, name, text, drawn lines), menu, item
box, game message, script 600, jingle, quest varps and varbits, inventory and XP change, the scroll, and
the scroll's opening and closing with what live sent (48 events, besides script 600). Live keeps the
scroll open until the player closes it (1718 tick 7098), so a scroll wiped on the tick it opens fails. Two tick differences are allow-listed: the scroll above, and a held
space bar at tick 7085, after which live, reading only so many client packets a tick, continued a tick
later than this server. The walk to the Cook is not compared.

`tests/cooks-assistant-gathering-capture.test.cjs` does the same for the gathering in 1718: two wheat
picks (ticks 1986-2005), then the windmill's ladders, hopper and controls twice each, two pots from the
flour bin and the dairy cow (ticks 2132-2216). It starts the player on the recorded tile with the
recorded inventory, opens the gates other players had left open, plays the recorded clicks and compares
the player's tile every tick, messages, inventory, the flour varbits, sounds and changes to the clicked
locs (78 events). The differences are the open gathering finding above. The haystack search between the
two windows and the Leagues task messages are left out; animations are not compared.

No capture has the in-progress journal, the not-started journal, or the "Talking to the Cook again"
and "Where do I find..." branches, so those rest on the Wiki transcript alone.

## Runs

### 2026-12-09 · agent · claude-opus-5-5 · return hand-ins and journal

- **Start:** fresh account placed in the kitchen with `::tele` before the baseline (varp 29 = 0,
  varp 101 = 0, Cooking 1 with 0 XP, empty inventory).
- **Route:** Cook > "What's wrong?" > "Yes." > "Actually, I know where to find this stuff." (varp 29:
  0 → 1). Talked again empty-handed: the Cook's question, "I haven't got any of them yet", the "You
  still need to get" box listing all three, "I'll get right on it.". Egg from the coop at 3185,3297
  by `travel_to` (one gate leg, no blocked leg or note), back to the kitchen. Talked: opened on
  "Here's a fresh egg." with the egg already gone, then "Thanks for the ingredients you have got so
  far...". Milk and flour supplied with `::item` (their route was played on 2026-11-01 and is
  unchanged). Journal: the capture's opening, "I have found a bucket of milk/pot of flour to give to
  the cook.", the egg struck through. Talked: milk line (milk gone), flour line (flour gone), then
  the completion lines.
- **Result:** varp 29: 1 → 2, varp 101: 0 → 1, Cooking 300 XP (level 4), completed-quest message.
- **Repeat:** "How is the adventuring going, my friend?" with no second reward. **Relog:** stage,
  quest points and XP persisted.
- **Second account:** started the same way, then returned with all three (`::item`): milk, flour,
  egg lines, each item leaving on its own line, then completion, as 105335 ticks 2452-2462.
- **Not checked:** the start-conversation hand-in box (code unchanged since the 2026-11-01 run), the
  flour/milk/egg directions answers.

### 2026-11-01 · agent · claude-opus-5-5 · natural route

- **Start:** fresh account placed in the kitchen with `::tele` before the baseline (varp 29 = 0,
  varp 101 = 0, Cooking 1 with 0 XP, empty inventory). No items supplied; `travel_to` only after that.
- **Route:** Cook > "What's wrong?" > "Yes." > "Actually, I know where to find this stuff" (varp 29:
  0 → 1, with the started-quest message). Pot from the kitchen, bucket from the cellar, milk from the
  Dairy cow, grain from the field by the mill, hopper and controls on the mill's top floor, flour
  from the bin. Handed in milk and flour, fetched an egg from the coop at 3185,3297, handed that in.
- **Result:** varp 29: 1 → 2, varp 101: 0 → 1, Cooking level 4 and the completed-quest message. No
  `travel_to` leg came back blocked or with a note.
- **Repeat:** the Cook plays his post-quest dialogue with no second reward. **Relog:** stage, quest
  points and XP persisted.
- **Not checked:** the "Where do I find..." branches, head animation packets on the wire (covered at
  the event level by `server/tests/chathead-animations.test.cjs`).

### 2026-11-01 · agent · claude-opus-5-5 · capture comparison

- **Start:** fresh accounts placed with `::tele`, ingredients supplied with `::item`. This run
  compares the conversation with rsprox 1718; it isn't a play of the route.
- **Route:** all three ingredients in one conversation; separately, empty-handed start, then a
  return with nothing and a return with milk.
- **Result:** as in "Capture audit". Inventory held 3 items through the hand-over box and 0 at the
  next line. After milk, the box lists "A pot of flour", "An egg".

### 2026-10-29 · agent · claude-opus-5-5

- **Start:** fresh account (quest varp 29 = 0, no quest points, Cooking 1) placed in
  Lumbridge Castle's kitchen with `::tele` (the only teleport). Run on
  [#1511](https://github.com/RSPSApp/tsps/pull/1511)'s `travel_to`, over the quest code
  of `15e0e9b82`; the user watched it in a client.
- **Route:** Cook > "What's wrong?" > "Yes." started the quest (varp 29: 0 → 1). Pot from the
  kitchen floor; bucket from the castle cellar (kitchen trapdoor down, ladder up); egg from
  the chicken pen north of the castle (gate); milk from the Dairy cow in the cow field east
  of the farm (gate, "You milk the cow."); grain from the wheat field by Mill Lane Mill
  (gate, "You pick some grain."); mill large door, ladders to the top floor, grain in the
  hopper, Operate on the controls, ladders down, Empty on the flour bin ("You fill a pot
  with the last of the flour in the bin.").
- **Result:** the hand-in dialogue took all three ingredients; varp 29: 1 → 2, quest points
  (varp 101): 0 → 1, Cooking XP: 0 → 300 (level 1 → 4). All match the OSRS Wiki.
- **Not checked:** repeat Cook dialogue after completion, relog, handing in ingredients
  over several visits, the "Where do I find..." help branches.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved
  here from its ledger on 2026-10-29. No issue reported.
- **Not checked:** single account/run report; no full Quest Helper, recovery, multiplayer,
  dialogue, event or cutscene parity claim.

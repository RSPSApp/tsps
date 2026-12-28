---
quest: Making History
key: making_history
status: passed-with-issues
tested: 2026-11-11
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: fresh
travel: ::tele between legs
---

# Making History

Aligned with live recordings on normal worlds. Issue
[#4170](https://github.com/RSPSApp/tsps/issues/4170) used a complete run of revision 242,
`20261111T015053-5ab63b4`; the ticks under "Capture facts" are that recording's unless another is named. The public ones
since then agree with each other on every line, chat head and step they share:

| Recording (rsprox.com) | Revision, date, world | What it shows |
|---|---|---|
| [`577cff7c`](https://rsprox.com/recordings/577cff7c3c554709a8a85bb1017992dc/?from=270&to=1648) | 243, 2026-12-12, 521 | the whole quest, ticks 270-1647 |
| [`98a0c03b`](https://rsprox.com/recordings/98a0c03b270e49ae9ebe7c38440a82ff/?from=265&to=1664) | 243, 2026-12-15, 310 | the whole quest, to tick 1663 |
| [`d189294a`](https://rsprox.com/recordings/d189294a39d94941a9b860579e1b0b0b/?from=26829&to=28678) | 243, 2026-12-09, 407 | the whole quest, the ghosts before Dron, ticks 26829-28678 |
| [`d36f2685`](https://rsprox.com/recordings/d36f26853cc8493ba5f2ff09ea587d3b/?from=507&to=1040) | 241, 2026-10-30, 470 | the start, the key, the chest and the journal |
| [`093cf5f9`](https://rsprox.com/recordings/093cf5f97be84acbac9b41bbde709826/?from=524&to=945) | 242, 2026-11-18, 478 | the same |
| [`08cdf3ea`](https://rsprox.com/recordings/08cdf3ea34bd4992a1429b85f1418cd6/?from=4078&to=4440) | 242, 2026-11-18, 478 | the same |

[rsprox.net 1702](https://rsprox.net/download/1702) (revision 226.1, normal world 367, 2024-11-01) starts with Making History complete.
Erin recognises the banked keyring (t1705-1717, heads 588, 588, 588 and 590 at t1713-1716).
On the next visit (t1722-1728), "Yes please." opens shop 300/301 directly at t1725 without a 217 player box.
The same choice during the quest follows this by inference. No public recording shows it.
The 48 Feels and eleven treasure digs agree with [The Enchanted Key](../the-enchanted-key/README.md).
Rellekka narrows to 36 tiles (t1918), the Lumbridge Swamp pin fails at t2215, and the key dissolves in box 193
(t3379-3383, 6754 at zoom 400, no scroll or jingle).

## What the public recordings changed (2026-12-25)

- Accepting announces the quest as varp 604 changes (in table order, ticks 389, 382, 26951, 657, 700 and 4222).
- **Chat heads:** 162 lines have their own animation (`makinghistory/data/chatheads.json`). `if_setnpchead` sends the
  multinpcs: 6128 for Droalak, 6127 for Melina, 9228 for King Lathas. "That's what I like to hear." is on a row of its own.
- **The dig** finds the chest from 2438,3142 (`d36f2685` 1017), 2438,3144 (`093cf5f9` 920), 2439,3139 (`d189294a` 27180),
  2440,3140 (`08cdf3ea` 4419) and 2442,3140 (`577cff7c` 532, `98a0c03b` 528). tsps takes the 9x9 square round 2442,3140;
  its far edges are ours.
- **The chest:** the journal is added to the first free slot before the chest goes (`577cff7c` 547, slots 17 and 16).
- **The tour:** the song comes back as jingle 141 ends (37,100 ms; rsprox 242/900278 ticks 32-93 and 117-178, with the sound
  on). The players without it get none until the next region (`577cff7c` 381-413 and four more).
  `option_areasounds_override` is 25 on all six accounts.
- **The fade overlay** stays, clear, until the talk ends (1374, `d36f2685` 684) or the scroll closes (1647).
- **The scroll:** the key at zoom 400, position 78,128, jingle 152 (1645, 1661, 28657).
- **The quests in progress:** Making History goes first again as each letter changes hands (1374, 1473), and The Enchanted
  Key as it completes (1645).

## Ours, with no public recording

- A talk, box or menu ends for a player who is moved, teleports, is in a forced move, dies or logs out, and gives way to
  another box, window or prompt (`makinghistory/Talk.MakingHistory.js`). The tour and the two black screens hold the clicks
  that would close the talk and let the player go however they end.
- An item is lost only when it is nowhere: not carried, banked, in a grave, at Death's Office or on the ground. A lost chest
  or journal is dug up again with the key; a lost key comes back past Erin's "Keep trying.".
- Jorral's lost letter has the Wiki's short talk ("Don't suppose you could give me the letter again?"). With a full pack his
  refusal takes the place of "Ok. Just don't lose it again!".
- "North West side of town" gets one of Dron's insults: the Wiki leaves its answer out.
- Between handing the scroll to Jorral and the end of the quest Droalak says nothing: no source has words for it.

## Capture facts the plugin relies on

**Start (Jorral).** "Tell me more." is followed by Jorral's "That's what I like to hear.<br>Let me
tell you about the outpost..." (29). Its continue holds an empty message box and fades the screen
out (script 948 `[0, 255, 0, 0, 50]`, 30). At 32 the cutscene starts: cutscene_status, hidden ops,
minimap_state 2, fov_clamp, draw_distance_max_override and the area-sound overrides; the combat,
stats, journal, inventory, worn, prayer, magic, settings and emote tabs close; the song goes silent
and jingle 141 ("outpost cutscene") plays; the camera moves to 2432,3380 (height 1000) looking at
2436,3346 (500), rates 100. The five Narration captions show in the fade overlay (174:4) at 34, 44,
54, 64 and 78, each cleared 8 ticks later (42, 52, 62, 72) and the last at 84. The first fades the
screen in (`[0, 0, 0, 255, 30]`), the others show at once (`[0, 255, 0, 255, 0]`). The camera moves
to 2432,3361 (34), 2445,3361 (44), 2445,3330 (54), 2432,3330 (64), all height 1000 and rates 5, then
looks at 2438,3350 (525) from 2435,3347 (800) at 74. At 84 the screen fades out, and at 87 the
cutscene ends, the camera resets, the tabs return, the screen fades in and Jorral asks "If all goes
well...". Accepting sets `makinghistory_prog` 1383 to 1 (176). Each "three people" answer returns
to the "What's the story so far?" menu (190, 193).

**Erin.** The key comes on the continue past "Why not. I can't use it anyway." with
`makinghistory_trader_prog` 1384 = 1 (239), not on the menu pick.

**The dig.** Digging at 2441,3140, 2442,3140, 2442,3141, 2443,3140 and 2442,3139 all found it (294-313;
Quest Helper's dig step is 2442,3140), and the public recordings from further off (above). Each dig plays human_dig with synth 1470 and shows the message
box "You use the spade and find a chest. Wonder what's inside?"; the chest and 1384 = 2 come on its
continue (315). Feeling the key with the chest held: game message "You already have the chest"
(326). The key on the chest shows the message box "You look in the chest and find a journal, and
then you throw away the chest."; its continue adds the journal, then removes the chest (340). 1384
stays 2: live never sends 3.

**Blanin and Dron.** `makinghistory_warr_prog` 1385 = 2 on the continue past Blanin's "I know this
sounds strange..." (611). A wrong quiz answer gets one of Dron's insults straight after the pick, with
no player line, and the talk ends (738-740 "Wrong, wrong, wrong!", 791 "You know nothing!"); the
player talks to him again. 1385 = 3 on the continue past "You would." (864).

**The ghosts.** `makinghistory_ghost_prog` 1386 = 2 on the continue past Droalak's amulet request
(1305). Melina takes the amulet after "Goodbye.": 1386 = 4 and `makinghistory_melina_pres` 1387 = 1
(1345). The scroll and 1386 = 5 come on the continue past "Of course. Let me know if it was of any
use..." (1362).

**Jorral's hand-ins: one talk.** "Hi there." / "How's it going?" once, then the journal ("Jorral reads
through the journal." is a message box, 1388; the journal goes and 1384 = 4 past "Interesting.", 1393),
then Dron's story (the chat closes and the screen fades out on the continue past "Well...", 1395, fades
in at 1398, and "And then I asked him..." shows at 1401; 1385 = 4 past "It seems you're lucky...",
1405), then the scroll ("Jorral skims over the contents of the scroll" is a message box, 1406; the
scroll goes and 1386 = 6 past "Very interesting...", 1408), then the whole story. Jorral's letter and
1383 = 2 come on the continue past "You've got that right!" (1415).

**King Lathas** (9228 transformed to 9005 at 2579,3292,1). "The King reads the letter." is a message
box (1485); the reply letter takes the first letter's slot with 1383 = 3 past "Very well, I will
comply..." (1489).

**Finale.** "Jorral reads the letter." is a message box (1517). On the continue past "I can now continue
with my plans for this place. Thank you." the chat closes and the screen fades out (1521); at 1524
`makinghistory_objloc` 1390 = 1 and the screen fades in; "Take a look at the artefacts in the new
museum room..." shows at 1527, and its continue completes the quest (1529): 1383 = 4, `enchantedkey`
13717 = 1, the letter goes, 750 coins, jingle 152. The scroll shows the enchanted key (6754, zoom 400)
and "3 Quest Points", "1,000 Prayer XP", "1,000 Crafting XP", "750 Coins", "The Enchanted Key". The
key stays in the inventory (it was never handed back).

## Reading the journal and the museum

Issue [#6776](https://github.com/RSPSApp/tsps/issues/6776). No rsprox capture reads the journal or
studies a display: the rsprox.net index has no recorded action on `makinghistory_journal`,
`makinghistory_shield_display`, `makinghistory_large_display1`/`2` or `makinghistory_bookcase`, and
the quest capture above never opens them. Everything here is the Wiki's
(`server/plugins/quests/makinghistory/data/museum.json`, unit `Museum.MakingHistory.js`).

- **Drozal's Journal** (obj 6755, Read) opens the two-page book (392) titled "Drozal's Journal": four
  spreads, line for line as the Wiki's interface pictures 1-4 show them (Journal (Making History)).
  Other items named "Journal" (Filliman's) fall through.
- The displays exist once `makinghistory_objloc` 1390 = 1 (the multilocs 10266/10268/10270/10272 turn
  into 10267/10269/10271/10273), so Study needs nothing else.
- **Shield Display** (10267): one message box, the Wiki's Shield Display line.
- **Large Display** (10269 ground floor, 10271 first floor): three message boxes each
  (Transcript:Large Display).
- **Bookcase** (10273): "There's a great variety of books. Which shall you choose?", then a menu of
  "The History of the Outpost.", "The Times of Lathas.", "The Mysterious Adventurer." (the RuneScape
  Wiki's Transcript:Bookcase (Outpost); the OSRS Wiki has none). The History of the Outpost (4 spreads)
  and The Mysterious Adventurer (2 spreads) open in the book with the reader's name (and He has /
  She has / They have) in the lines the Wiki's pictures show; The Times of Lathas is one message box,
  its Song of the Elves wording once that quest is complete.

## Not covered

- Reading the journal and the museum (above) have no capture; the Shield Display's line as a message
  box and the bookcase's prompt as a message box before the menu are ours.
- The book lines with the player's name keep the Wiki pictures' breaks; a long name can run past the
  page edge, where live may wrap it differently.
- No recording feels the key before the chest, so the hot/cold messages and their distances (50, 100, 150 and 200 squares)
  follow the transcript, without a synth. After the quest the same key has six readings with other cuts
  ([The Enchanted Key](../the-enchanted-key/README.md)). Steaming reaches as far as the dig, as the Wiki says ("As soon as
  you feel that the enchanted key is steaming, take out your spade").
- Not sent: `busy` (12393), which live sets while a talk is open, varp 5991 as the tour starts, and `if_sethide` 303:5 with
  script 2249 beside each fade.
- A hobgoblin's attack during the tour cancels the talk after it (Wiki); here the player can't be attacked in it.
- "Talk about something else." to King Lathas ends the talk: the Wiki has nothing after it.
- The scroll's "You are awarded:" line and the reward-scroll layout are the shared quest runtime's.

## Runs

### 2026-11-11 · agent · claude-opus-5-5

- **Source:** issue [#4170](https://github.com/RSPSApp/tsps/issues/4170); capture `20261111T015053-5ab63b4`.
- **Checked:** a fresh account (Priest in Peril and The Restless Ghost set with `::quest`) from Jorral's
  start to the reward over the worktree's agent MCP, `::tele` between legs; the cutscene in the
  headless client.
- **Not checked:** walking the legs (teleported); Quest Helper's overlay.

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q071); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Checked:** payment, cancel, full-bag, banked-key and relog (bounded).
- **PRs:** [#1139](https://github.com/RSPSApp/tsps/pull/1139), [#1239](https://github.com/RSPSApp/tsps/pull/1239).

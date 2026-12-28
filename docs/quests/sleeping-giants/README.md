---
quest: Sleeping Giants
key: sleeping_giants
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: 7de402332
cache: osrs-242_2026-11-03
start: fresh
travel: walk_to
---

# Sleeping Giants

The first run of 2026-11-30 played the whole quest on a fresh account from the strike to the completion scroll, then the post-quest talk, exit, relog and journal. A second account replayed it with the new dialogue export. Behaviour was compared with RSProx captures 105403, 105410, 105407, 106220, 106222 (local recordings, revisions 241-242) and 96.

## Missing tutorial commission recovery

For [#7582](https://github.com/RSPSApp/tsps/issues/7582), the crate can be searched after the repairs briefing but before the separate commission conversation. Taking its contents and filling the crucible advances the quest past that conversation, leaving the commission words unset. Selecting free moulds then ends with "You need a commission before you can set up the mould." The normal route, which hears Kovac's commission first, already works.

Kovac's existing Flat/Broad reminder lines now recover that missing commission during the unfinished sword's mould setup. The recovery uses the existing commission event, keeps the metal, mould choices and tutorial progress, and grants neither Foundry Reputation nor paid mould unlocks. Later sword stages and completed quests are excluded.

The original failure and the ordinary successful route were checked through actual NPC dialogue, the map's crate and crucible, and interface 718 on cache revision 242. Those checks started from a supplied tools-repaired checkpoint with supplied levels and placement; they do not verify the whole quest or the reporter's unavailable image/video. The focused regression plays the canonical dialogue and registered crate/crucible/widget handlers; its guard controls include cancellation, repeated instructions, paid moulds and later quest stages.

## Findings

- **fixed** (2026-11-30, capture pass) Start refusal, surface Kovac (multi 11494, walks, waits until followed), start message, intro and cave fades, cutscene and workshop locs, hidden interface, cutscene replay after a relog.
- **fixed** (2026-11-30) Repairs: offer marks the tool, second click goes to the offer, missing-chisel box, animations and sound, repaired tools' "Inspect", "What's left to fix" lists only unrepaired tools, drop warning.
- **fixed** (2026-11-30) Sword: resumed talks, preform icon boxes, crucible check/refusal lines, bucket fill and throw, preform stance, no-preform and finished-sword lines, hand-in resume, journal, completion scroll and jingle.
- **open** The talks live plays that the Wiki transcript lacks need the dumper's "Sleeping Giants" correction imported into `npc-dialogues.json`; until then the fuller variants play.
- **open** Live Kovac sometimes walks after the player in the workshop; only the scripted walk to the trip hammer is played.
- **fixed** (2026-12-23) Lines OSRS appends to one chatbox ("Wait... / Do not attack!") build up in one, with their recorded chat heads.
- **fixed** (2026-12-23) A teleport or death during a fade, the cutscene or a repair pulled the player back, repaired the tool anyway or left the screen black; cancelled tasks left it black too, and Escape in the introduction's talk held the player there.
- **fixed** (2026-12-23) A login played the introduction again wherever the player had logged out, once it had been cut short. Now it does so only after a logout inside it; a player who was taken out stays where they are and enters the cave to see it.
- **fixed** (2026-12-23) The completion scroll's preform has its recorded size.
- **fixed** (2026-12-23) With the sword out of the mould jig the player leaves the jig alone; it opened for a second setting up.
- **fixed** (2026-12-27) Kovac's "No, not yet..." and "Look at mould jig..." (missing from the Wiki transcript) now come from the quest's recorded chats (`sleeping-giants-chats.json`), and three of his two-bit lines build up in one chatbox.

- **fixed** The cutscene slid the player (force movement) instead of walking; recording 96 shows one walking step per tick. Reported in [#3674](https://github.com/RSPSApp/tsps/issues/3674).
- **fixed** Hover on the mould jig (a 3x3 multiloc with 1x1 forms) was click-tested a tile away: the client's raycaster sized it by its form while the scene places it by the map's id. [#3674](https://github.com/RSPSApp/tsps/issues/3674).
- **fixed** The worn preform used the one-handed default stance; it now uses the cache's human_weapon_giant01 ready/walk/run poses. [#3674](https://github.com/RSPSApp/tsps/issues/3674).
- **fixed** Using a bucket of water on the poured mould did nothing, so the sword could not be cooled without ice gloves. It now empties the bucket and cools the jig, and Pick-up takes the preform. [#4249](https://github.com/RSPSApp/tsps/issues/4249).

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5 (recheck after review)

- **Start:** the finished account from the run below, placed by `::tele`; bars and ore by command.
- **Route:** only what the review of [#7090](https://github.com/RSPSApp/tsps/pull/7090) changed: the cave exit and entry, and the crucible filled to 28.
- **Result:** both passages fade two ticks after the last step, move on the fourth and fade back on the fifth. On the full crucible iron ore gets "You cannot add this item to the crucible." and a bronze bar "The crucible is full...".
- **Not checked:** the rest of the quest was not replayed.

### 2026-11-30 · agent · claude-sonnet-5-5

- **Start:** fresh account placed beside the Hill Giant with `::tele`. Declared setup: Attack, Strength, Defence and Hitpoints 80 and `::infhp` (the plateau's Hill Giants attack a new account), Smithing 30, and the repair materials, bucket, chisel and a sword for the hand check by command.
- **Route:** refused strike at Smithing 1; start; relog before following (Kovac still outside); cutscene; each repair, with one declined, one without a chisel and repaired tools inspected; briefing; crate with too little room; crucible, mould, Kovac's check, pour, molten and full-hands refusals, bucket filled and thrown; preform talk with icon boxes; a wrong-tool mistake; trip hammer, grindstone and polishing wheel to completion; hand-in closed part way and resumed; completion; exit, cave entry, relog, journal.
- **Result:** varbit 13902 = 0, 5, 10, 15, 20, 25, 30; 13903 up to 65; repair varbits 0, 1, 2; 1 quest point; Smithing +6,000 XP; scroll lines as captured.
- **Seen on screen:** the cutscene with its interface hidden, the surface Hill Giant's "Strike", the preform stance and HUD, the trip hammer icon box, the journal.
- **Not checked:** the completion jingle and sounds by ear, animation timing against a live client side by side, death or teleport inside the workshop, the Obor kill-count branch.

### 2026-11-08 · agent · claude-sonnet-5-5

- **Start:** fresh account placed beside the Hill Giant with `::tele` (the only teleport), Smithing 60 set by command.
- **Route:** Strike the giant, cutscene (walk now tile by tile, as recording 96), repaired polishing wheel, grindstone and trip hammer, Kovac's commission talk, crate (20 slots), crucible fill, mould jig setup, Kovac's check, pour, bucket from the pile, cooled at the waterfall, preform pickup, Kovac's tool talk, wrong-tool damage dialogue.
- **Result:** varbit 13902 = 15, then 25; tutorial varbit 13903 = 10, 15, 20, 25, 30, 35, 40, 45, 50; repair varbits 13904-13906 = 2.
- **Not checked:** completing the three tool stages, the hand-in and rewards in this run; hover and the stance were checked by a raycaster unit test and a headless screenshot, not by hand in the browser.

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q105); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varbit 13902 = 30; varbit 13903 = 65; QP 0->1, Smithing +6,000 XP.
- **Checked:** relog, logout/offline.
- **Not checked:** Branches, recovery, overlay, full-bag and combat balance unchecked.
- **PRs:** [#1167](https://github.com/RSPSApp/tsps/pull/1167).

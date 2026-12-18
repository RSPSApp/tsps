---
quest: Misthalin Mystery
key: misthalin_mystery
status: passed-with-issues
tested: 2026-12-14
tester: agent
model: claude-opus-5-5
commit: ace0e9735d
cache: osrs-243
start: fresh
travel: walk_to
---

# Misthalin Mystery

A fresh account ran the quest from Abigale in Lumbridge Swamp through the manor puzzles, the mirror fight and Mandy's reward. Rewards, the repeat talk and a relog all held, including after the server restart that loaded the two dialogue fixes. The coloured-door unlock line now names the key used, and talking to Hewey or Abigale after the reveal no longer replays the unmasking.

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed** A click on a side tab, an orb or a prayer during a cutscene line closed the dialogue and left the scene waiting until a relog. Only the open chatbox answers a dialogue now.
- **fixed** The fireplace's gem panel closed on the tick it opened, so the puzzle could not be used. The 2026-12-14 run found it; the panel now stays open and only the message box closes (rsprox 1001334, 5091).
- **fixed** Starting the quest sent no "You've started a new quest" message (live 4140).
- **open** The level-up message after the reward shows while the quest scroll is open; live shows it after the scroll closes (5628-5631). This is the shared reward runtime, not this quest.
- **open** One run saw the fuse explosion fire only later, on the way to the rowboat. It did not reproduce in two attempts after a relog and with an early exit.

- **fixed** Coloured doors (30116 ruby, 30117 emerald, 30119 sapphire) said "You use the [ruby/emerald/sapphire] key to unlock the door." The message now names the key that was consumed.
- **fixed** Talk-to on Hewey or Abigale after the reveal (stage 120) replayed the unmasking. That variant is no longer selected, and the click is consumed so the quest-start default does not play either. This is the defeated-villain half of [#1257](https://github.com/RSPSApp/tsps/issues/1257).
- **open** [#1257](https://github.com/RSPSApp/tsps/issues/1257) also reported scene and table-prop problems. This run did not see them: the knife table, notes, painting and fireplace all worked.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-12-14 · agent · claude-opus-5-5

- **Start:** fresh account, placed at 3235,3153 with `::tele` (the only teleport). Stage 0, quest points 0, empty inventory and equipment.
- **Route:** stage 0 to 135 by normal play. There was a relog at stage 30 and at stage 65 and a mid-quest rowboat round trip. Lacey was answered "Count Check", and the piano and gem panel were tried in the wrong order first. Inventory and ground clicks were made during every cutscene line, and the dialogue stayed each time.
- **Workaround:** the gem panel (stage 100) closed as it opened, so its switches were sent as packets. That bug is fixed since, and the fix was rechecked in game: the panel stays open with only the box closed.
- **Result:** 1 QP, 600 Crafting XP and the three uncut gems, given once. A relog and the saved player file kept stage 135, the candles mask and the gems. Mandy's repeat talk gave no second reward.
- **Not checked:** Lacey's other three answers in game (they are covered by tests), a full inventory at the reward in game, Quest Helper (not enabled on this world), and logging out during a cutscene in game (covered by tests).

### 2026-10-29 · agent · grok-4.7

- **Start:** fresh account, placed at 3235,3153,0 with `::tele` (the only teleport). Baseline: varbit 3468 = 0, quest points 0, Crafting experience 13,034,431, candle varbits 4039–4042 = 0, empty inventory and equipment.
- **Route:** Abigale, "Yes." (stage 10) → rowboat to the manor island → bucket (15) → Sid's scene (20) → fill the barrel and take the manor key (25) → front door (30) → knife → Tayten (35) → note 1 (40) → slash the library-side painting and take the ruby key (45) → ruby door (50) → tinderbox, four candles (55) → fuse (60) → leave and explode the wall (65) → climb out → Lacey, "Say nothing" (70) → note 2 (75) → piano D-E-A-D (80) → emerald door (85) → Mandy (90) → note 3 (95) → fireplace panel (100) → gem order sapphire, diamond, zenyte, emerald, onyx, ruby (105) → sapphire door (110) → three real mirror reflections (115) → reveal (120) → pick up and wield the killer's knife, Fight Abigale (125) → leave for Mandy's rescue (130) → Mandy outside completes (135). The island is a private area, so movement inside it was `walk_to` and object clicks, not `travel_to`.
- **Result:** varbit 3468 = 135, quest points 0 → 1, Crafting experience 13,034,431 → 13,035,031 (+600), uncut ruby, emerald and sapphire. Mandy's repeat talk gave no second reward. A relog, and a later login after the dialogue fix restarted the server, kept stage 135, the quest point, the experience, the gems, the notes and candle varbits 4039–4042.
- **Not checked:** Lacey's other answers, a full inventory at the reward, wrong keys and the wrong piano or gem order, the Quest Helper overlay, and clicking Fight on Abigale after the rescue.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.

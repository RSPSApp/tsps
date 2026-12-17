---
quest: Demon Slayer
key: demon_slayer
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: b5c5b72239
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Demon Slayer

A fresh account played the whole quest in one run, Aris to the banishment, with `travel_to` after placement, against the full live runs in local captures 105346, 105628, 105683 and 105929 (rev 240-242). Every menu and line on the captured route matched (box chat mirrors aside, below), as did the drain, the sewer key, the case, the summoning and the ending's timing.

Remaining gaps are listed under Findings.

## Findings

- **fixed** Aris's reading menus showed every option every time and the post-vision one was "Select an option"; live (105929 and six more captures) opens with three, drops only the option just picked, and titles both "What would you like to say?". Her after-quest menus carry that title too (3219).
- **fixed** Captain Rovin's first menu had five options and his last read "Aris said..."; live: three, "Erm I forgot." and the ale delivery a step later, and "Fortune-teller Aris said...".
- **fixed** Sir Prysin's key lay as a ground item at (3227,9898); live takes it from the mud, loc 17431 at (3225,9897), with an item box and sound 2582 (six captures).
- **fixed** Side tabs stayed open during the vision and the summoning; live closes them and reopens them as each ends.
- **fixed** The ending lacked "You scurry away from the enraged dark wizards having defeated the demon." and its quick fade, and left the player in the circle at (3226,3368); live moves them to (3212,3373) and sets the quest varbit on the Continue tick (105929 23264-23267, and the other rev 240-242 runs). The quest points come with the stage, three ticks before live's.
- **fixed** A logout during the vortex or the last box lost the fight, and closing the last box without Continue left the player held at stage 29 until a relog. Both now finish the quest.
- **fixed** `travel_to` reaches Traiborn in the Wizards' Tower without help now (planner change on main).
- **open** Boxes don't send the chat mirror the captures show: combat warning, key and sword hand-overs, "The wizards cast...", "Delrith is sucked...", "...back into the dark dimension...". Shared dialogue code.
- **fixed** The start and completion quest links follow the player's chatbox background (varbit 4608):
  `<col=081190>` opaque (a default player), `<col=0ab0ff>` transparent. Confirmed by the transcripts:
  `rsprox_transcripts/227/01723.txt:224` prints `[varbit] id=chatbox_transparency (4608), old=0, new=1` and the start link
  is `0ab0ff` at `:227782`; `227/01843.txt:954` with the completion link at `:184949`; `226/01694.txt` (4608 never set)
  carries `081190`. `tests/quest-chat-link-colour.test.cjs`.
- **open** Since the Wiki's 3 November 2026 change Aris gives two antique lamps after the quest; nothing gives them yet (`quest-lamps:give` is never sent for Demon Slayer).
- **open** The vision and the fight run in private areas on the real map, where live builds an instance.
- **open** Possibly the Doorways music unlock overrides Delrith's song at the vision's start, from reading the code. Songs and jingles can't be read over MCP, so jingle 152, song return and the scroll's text weren't verified.
- **open** Unproven: the 100-tick weakened timeout (41 ticks passed in the capture), "There is no reason to pour water there." (no source, kept for an existing test), Silverlight doubling damage on Delrith. Table 17454 at tick 10225 isn't played.
- **open** Scenes may be missing, shortened or glitchy. [#1257](https://github.com/RSPSApp/tsps/pull/1257)
- **fixed** Weakened Delrith could be killed by the player's next hit, leaving nothing to banish and the quest stuck until leaving and re-entering. Happened on an earlier build as well as this one.
- **fixed** Against rsprox 1723 and 1843: combat warning box, coin leaving after "Okay, here you go.", vision fades and timing, stage 2 after the Traiborn line, item boxes for keys and sword, Traiborn's wardrobe ritual, Prysin's walk and case scene, table order and sounds, "Arise" overheads, Denath's exit, wizard kill varbit 2572, spoken words held 3 ticks, 16-tick vortex with Continue on the second box, jingle 152, chat-head animations.

## Runs

### 2026-12-08 · agent · claude-opus-5-5 · ending recheck

- **Fixture, not a play:** `::master`, Silverlight, `::quest demon_slayer 29`, then `travel_to` into the circle; a first wrong incantation set the order and a relog sent it.
- **Continue on the last box:** on that tick (3212,3373), varbit 2561 3, out of the scene, movement held; the scurry message 2 ticks later, the completion line a tick after, then the scroll. Matches 105929.
- **Closing the last box instead:** the same ending a tick later. **Logging out on the last box:** back at stage 30 on login.
- **Not checked in game:** the sewer key's new named registration (unit test only).

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** fresh account placed at Aris with `::tele`; declared setup of 1 coin, then a bucket of water and 25 bones when the route reached them. Baseline: varp 222 = 0, no quest points, Hitpoints 1184 XP, other skills 0.
- **Route:** Aris (Okay, where is he? → So how did Wally kill Delrith? → Where can I find Silverlight? → Okay, thanks), Prysin, Rovin, the drain, the sewer mud, Traiborn (talked twice, as 105929), Prysin's case, then the fight, all by `travel_to` with no blocked legs.
- **Result:** varbit 2561 0 → 1 as the vision ended, 2 on Prysin's Traiborn line, 3 after the banishment; drain 2568 0 → 1 → 2, case 2567 1, wizards killed 2572 counted 1 and 2. Quest points 0 → 3, Silverlight kept, no XP. The vortex box came 16 ticks after the last word; Continue faded out, the scurry message came 2 ticks later and the completion a tick after that.
- **Interruptions, declared:** `::infhp` once the fight started; the two wizards that attacked the level-3 account were brought to low Hitpoints with `set_npc_hitpoints` so Delrith could be reached in single-way combat.
- **Repeat and relog:** Aris's after-quest lines with no second reward; stage, points and Silverlight persist. Second and third accounts checked every pre- and post-vision pick order and the side tabs.
- **Not checked:** key and sword recovery, a wrong incantation in game (unit test only), songs and jingles, client visuals.

### 2026-11-01 · agent · claude-opus-5-5

- **Start:** fresh account placed with `::tele`; declared setup of 1 coin, 25 bones, 2 buckets of water. Baseline: varp 222 = 0, no quest points, Hitpoints 1184 XP, other skills 0.
- **Route:** Aris and the vision, Prysin, Rovin, the drain and sewer, Traiborn, Prysin's case, then the fight, by `travel_to`, opening the tower doors by hand.
- **Interruptions, declared:** two deaths (sewer zombies, leaving the tower) lost bones, so bones and lobsters were supplied again after the baseline. Prysin and Traiborn then failed to hand over their items on Talk-to, a bug from this audit's own changes. It was fixed and the account resumed from saved stage 2. `::infhp` and `set_npc_hitpoints` were used only once the fight had started.
- **Result:** varbit 2561 reached 1 on "Delrith will come forth", 2 after Prysin's Traiborn line, then stage 29 on the sword box and 30 on continuing past the second banishment box. Quest points 0 → 3, Silverlight kept, no quest XP.
- **Repeat and relog:** Aris plays her after-quest lines with no second reward; stage, points and sword persist.
- **Fight checks:** all three wizards attack a low-level account and block Delrith until they're dead, which the Wiki says is live behaviour (aggressive below combat 15 and 41, single-way combat). The wrong incantation gives a box and Delrith returns at full health.
- **Recheck after the weakened-Delrith fix, with a bounded fixture** (`master`, Silverlight, stage set to 29, `::tele`, `::infhp`, so not a play): the weakened form survives attack attempts, offers only Banish, comes back after a wrong answer and re-kill, and a correct answer completes the quest with 3 quest points.
- **Not checked:** key and sword recovery, client visuals, songs and jingles, journal text (no capture).

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.

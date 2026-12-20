---
quest: Druidic Ritual
key: druidic_ritual
status: passed
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 39d000e7e0
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Druidic Ritual

A fresh account played the whole quest from Kaqemeex to completion, with every dialogue line, menu label, message, varp 80 step and reward matching six whole-quest rsprox captures. The prison door's suits of armour were woken, not killed.

## Findings

- **fixed** The quest sent no "You've started a new quest" message, and it started when "Yes." was picked rather than on Kaqemeex's "Excellent..." line as live does.
- **fixed** Varp 80 = 2 waited for "Ok, I'll do that then."; live sends it with Sanfew's cauldron menu, so "Where can I find this cauldron?" also keeps the gathering stage.
- **fixed** Sanfew's second option read "Ok, I'll go do that then." (the exported transcript's wording); live reads "Ok, I'll do that then.". Fixed in osrsreboxed-db#217 and imported.
- **fixed** Sanfew took the enchanted meats as his branch opened; live takes them, with varp 80 = 3, on his "Now go and talk to Kaqemeex..." line.
- **fixed** Dips said "You dip the raw meat into the Cauldron of Thunder."; live says "You dip the raw beef in the cauldron." (and so on for each meat). Outside the step the cauldron now gives the engine's "Nothing interesting happens." rather than invented text; no capture or Wiki page shows that case.
- **fixed** The completion scroll showed no item and listed the Herblore line after the XP; live shows a marrentill and lists "Access to the Herblore Skill" before "250 Herblore XP".
- **fixed** Both prison-door leaves (2143/2144) failed to open, so the accepted run used Door 1549 as an alternate entrance. https://github.com/RSPSApp/tsps/issues/1080

## Runs

### 2026-12-07 · agent · claude-opus-5-5

- **Captures:** local rsprox captures 105680, 105683, 105968, 105974, 106093 and 106163 (revisions 241-242), all whole-quest runs; they agree on every step above.
- **Start:** fresh account, placed by Kaqemeex with `::tele` (the only teleport); the four raw meats were given as ordinary setup. Baseline: varp 80 = 0, Herblore 0 XP.
- **Route:** Kaqemeex ("I'm in search of a quest.", "Yes."), `travel_to` Sanfew ("Where can I find this cauldron?" branch), `travel_to` the Cauldron of Thunder through Taverley Dungeon, Sanfew, Kaqemeex. The first `travel_to` stopped at the prison door while the two suits of armour woke (a live mechanic: each Open wakes a suit); the next opened it.
- **Result:** varp 80 went 1, 2 (with the cauldron menu), 2 after the four dips, 3 on Sanfew's last line, 4 on Kaqemeex's; Herblore 250 XP (level 3), quest points +4. Repeat talk to Kaqemeex gave the post-quest "Hello again. How is the Herblore going?" menu; varp 80 = 4 and the XP survived a relog.
- **Not checked:** the "Who are you?" start route and the no-meats Sanfew branch in game (covered by `server/tests/druidic-ritual-capture.test.cjs`); killing the suits; death in the dungeon.

### 2026-10-22 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q026); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 baseline, continued from saved stage 2.
- **Result:** varp 80 = 4; QP +1 (to 4), Herblore +250 XP.
- **Checked:** repeat dialogue (Kaqemeex), relog, logout/offline, death and grave recovery.
- **Not checked:** Prison-gate step verified only in a later bounded checkpoint, not a full route; Overlay and blanket recovery unchecked.
- **PRs:** [#1113](https://github.com/RSPSApp/tsps/pull/1113).

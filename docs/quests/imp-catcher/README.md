---
quest: Imp Catcher
key: imp_catcher
status: passed
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: 91ed3873e
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to (walks skipped)
---

# Imp Catcher

A fresh account started, finished and relogged with the quest complete. Dialogue matched
recording 105338 and the Wiki transcript. The run supplied the beads with `::item` and did not
farm them from imps.

## Findings

- **fixed** The post-quest spare amulet trade sent "Mizgog removes the beads from your backpack
  and gives you another Amulet of accuracy." as a chat message. Live shows it in objectbox 193
  holding amulet 1478 (recording 3202). Fixed in the PR that adds this page.

## Runs

### 2026-12-05 · agent · claude-opus-5-5

- **Start:** fresh account, placed beside Wizard Mizgog on the top floor of the Wizards' Tower
  with `::tele` (the only teleport). Baseline: varp 160 = 0, Magic 1 (0 XP), empty inventory.
- **Route:** "Give me a quest or else!" and "Just stop messing around..." each close the chat,
  as live does; "Give me a quest please." leads to the start prompt, and "Yes." sets varp 160 = 1.
  The no-beads reply, Grayzag's taunt (through the door at 3107,3162) and the some-beads reply
  matched the Wiki. With all four beads the check conversation and timed ritual played.
- **Result:** varp 160 = 2, four beads taken, amulet of accuracy, 875 Magic XP, completion
  message. Repeat talk gives the post-quest menu; the spare amulet trade gives another amulet with
  no further XP. After a relog the quest stayed complete.
- **Not checked:** bead drops and imp teleports in the field (beads were supplied), the quest
  journal in game (covered by `tests/f2p-varrock-parity.test.cjs`).

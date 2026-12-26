---
quest: Prying Times
key: prying_times
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Prying Times

Listed in the PR index only; no native playthrough recorded.

## Findings

- [#7518](https://github.com/RSPSApp/tsps/issues/7518): the grog crate could not be pried open
  from the boat (a quest-placed 58405 "Open" crate; the deck answered "I can't do that from
  here!"). Fixed in [#7670](https://github.com/RSPSApp/tsps/pull/7670): it is sea charting's drink crate (59283
  "Pry-open", rsprox 3455).
- **fixed** The journal was our own text (one invented page per state). It now uses the pages
  rsprox 3455 sends at stages 5, 10, 15, 20, 25 and 30; no page was recorded before stage 5 or
  after completion, so those keep our wording (the completed page leaves out the last part).

## Runs

No full run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1153](https://github.com/RSPSApp/tsps/pull/1153).

### 2026-12-10, grog crate only (#7518, agent MCP)

- Start: `::quest prying_times 25`, a crowbar, `::raft`, boarded at The Pandemonium,
  `::chart go drink_crate_prying_times`.
- Checked: Pry-open from the deck gives the stout with the pry line in an item box, then
  "This doesn't look like grog..."; drinking on deck brings the drink troll and the charting;
  a second pry gives the "already sampled" item box; at stage 20 the crate answers with sea
  charting's refusal; after completion it is an ordinary drink crate.
- Not checked: stages 0-20 and 30-35 by natural play, rewards, relog.

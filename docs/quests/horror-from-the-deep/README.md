---
quest: Horror from the Deep
key: horror_from_the_deep
status: in-progress
tested:
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start:
travel:
---

# Horror from the Deep

Bounded checkpoint of the gates, bridge and lighthouse entry only; the account is preserved at stage 1.

## Findings

- **fixed** Lighthouse entry fix merged after a bounded native checkpoint. [#1242](https://github.com/RSPSApp/tsps/pull/1242)

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q059); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Result:** stage 1.
- **Checked:** key/bridge gates, lighthouse entry/exit and repeat access after relog (bounded).
- **Not checked:** Full natural completion pending.
- **PRs:** [#1132](https://github.com/RSPSApp/tsps/pull/1132), [#1242](https://github.com/RSPSApp/tsps/pull/1242).

## Jossik prayerbooks — issue #7140, item 3

The post-quest prayerbook dialogue and Rewards option open the cache's `horror_prayerbooks` interface (302). Its own scripts draw the six books using generic `if1`–`if6` values: not owned, missing, incomplete and complete. Public RSProx recording 4255 (revision 239), tick 66, sends those values and opens 302 after Jossik's Rewards option. Active revision 242 widget/script dumps confirm the same interface and book order.

[Jossik's Wiki page](https://oldschool.runescape.wiki/w/Jossik#Salvaged_prayer_books) documents a one-off 5,000-coin unlock for other gods, one copy of an incomplete book, and free multiple copies of a completed book. The service checks inventory, equipment and all bank tabs and remembers unlocks and completed books. The quest's initial free book records its identity for later recovery. Refusal messages are server-authored; paid unlock/reclaim timing was not established from a live capture.

The focused native-input regression covers the actual transcript choice and continuation, widget purchases, full inventory, the last coin stack freeing its slot, bank-held duplicates, missing books, first-reward persistence, and stale/logout hand-offs. It does not play the full quest.

Scope remains partial: issue #7140's injured Jossik movement and duplicate Guthix option are not repaired here. The latter is in generated dialogue and needs a source/dumper change. An old save whose first book was already lost records only that a reward was claimed, not which god; this service infers ownership only from books actually present and does not invent the missing identity. God-book page assembly is outside this repair.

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

The duplicate empty Guthix entry in the initial casket menu is removed by the canonical whole-export import from [osrsreboxed-db #197](https://github.com/RSPSApp/osrsreboxed-db/pull/197), merged as `1bb8de43790db1513a5e92b02d36bc79ca2f5336`. The source parser removes only an original final bare empty repeated choice whose earlier matching choice has content; it preserves nontrailing, conditional, shared and effect-only alternatives. Two complete canonical offline generations match byte for byte; only Jossik changes, with the NPC index and all three book-grant IDs unchanged. The native-input regression opens the initial three-choice menu and follows each god through confirmation to its actual quest book grant.

Injured dungeon Jossik (4424) now has idle wander disabled on his existing authored world spawn. The active cache gives his idle and all four walk directions sequence 1147 (`wounded_sitting`), and [the original quest transcript](https://oldschool.runescape.wiki/w/Transcript:Horror_from_the_Deep) says he thinks his leg is broken. This is a stationary injured-state inference from cache and dialogue, not a captured retail numeric wander radius; recordings 4254/4255 show only upstairs Jossik (4423). The production-spawn loader/coordinator regression checks that the injured form never queues idle wandering, a scripted queue can still move him on the real map, and upstairs Jossik retains normal wandering. No shared NPC AI, cache definition or quest movement script changes.

The three reported behaviors in issue #7140 are addressed: prayerbook UI, duplicate Guthix option and injured idle sliding. Broader quest parity remains outside this bounded repair. An old save whose first book was already lost records only that a reward was claimed, not which god; this service infers ownership only from books actually present and does not invent the missing identity. God-book page assembly is outside this repair.

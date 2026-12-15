---
quest: Heroes' Quest
key: heroes_quest
status: in-progress
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Heroes' Quest

No native playthrough recorded. A checkpoint run checked the fire feather and ice gloves drops, taking
the feather, and the Port Sarim boat to Entrana; the rest of the quest is unplayed.

## Deviations

- **Solo gang route (decision approved 2026-11-15).** Live OSRS needs a second player from the
  other gang (OSRS Wiki, Heroes' Quest: "This quest requires another player to complete"). The
  Black Arm member gets the miscellaneous key from Grip as Hartigen and trades it to the Phoenix
  member, who kills Grip through the arrowslit; the Black Arm member opens the treasure room with
  Grip's keyring and hands one of the two candlesticks to the Phoenix member. Here one player
  finishes their own Shield of Arrav gang's route alone: Grip's kill gives that player his keyring,
  the chest gives them a candlestick, and there is no misc. key or candlestick hand-over. Reason: a
  partner from the other gang is often not online on a low-population server, so requiring one
  would block the quest. See the header of `server/plugins/quests/quests/HeroesQuest.Quest.js`.

## Findings

- **fixed, partial #7029** (2026-12-08) After accepting the I.D. papers, Grip's ordinary
  Talk-to uses his canonical repeat duty menu instead of the drinks-cabinet scene. The initial
  and repeat miscellaneous-key receive actions give one carried key, refuse a full bag without
  losing the retry, and give no second key while one is carried. The transcript's inventory-only
  condition is retained: this is not a permanent entitlement or a restriction on banked keys.
  Alfonse's Talk-to returns to his normal restaurant menu after the gherkin password; Charlie's
  existing next step remains separate. `server/tests/heroes-quest-gang-stages.test.cjs` covers
  these flows and negative gates with registered NPCs. The canonical Grip laugh was repaired at
  its parser source in [osrsreboxed-db #201](https://github.com/RSPSApp/osrsreboxed-db/pull/201)
  and the five complete merged exports were imported without output patches. That whole import
  also includes the already-merged Koftik, Regicide, Romeo, Sir Amik Varze and Veronica source
  updates; the Aris lamp claim remains intact.
  This does not implement the cabinet lure or a two-player handover, change the approved solo
  route, or establish a full quest playthrough. A checkpoint Alfonse run played the password,
  directions and wink, then repeated Talk-to normally. Charlie's dialogue advanced from a
  separately supplied kitchen position; a click from the restaurant side was unreachable even
  after a door attempt, so kitchen passage is not claimed fixed.

- **fixed** (2026-12-07) The Entrana firebird and the Ice Queen put the fire feather and the ice
  gloves into the inventory as well as dropping them, and the feather was taken without gloves,
  before the quest, and by Telekinetic Grab. Now both only drop to the ground; the feather needs
  ice gloves or smiths gloves (i) worn and burns otherwise (Wiki: Fire feather; Transcript:Heroes'
  Quest), and after the quest the firebird no longer drops it (Wiki: "cannot be re-obtained").
  Take-boat at Port Sarim turned back worn ice gloves; it now uses the Entrana item rule.
- **partial** (2026-12-08) An unauthorised outside click on Scarface Pete's front door (2627 at
  2774,3187) now stops on the approach tile, and Garv interrupts with "Oi! Where do you think
  you're going pal?" before the door swings or sounds. A Black Arm member who passes Garv's
  stage-9 disguise and papers checks, or has already completed the quest, is walked through on
  their own client: the open leaf and inviswall are sent only to them, and the shared door stays
  closed, so nobody can follow. Anyone inside may leave the same way. Cancelling Garv's door
  conversation no longer leaves a pending door for a later Talk-to. The combat permission check
  allows a Phoenix member from Charlie's side-entrance step (stage 4) onward, answers only a
  chosen attack rather than a passive target scan, and keeps the Black Arm stage-11 exception for
  the solo route. The refusals use the Wiki's
  [Heroes' Quest transcript](https://oldschool.runescape.wiki/w/Transcript:Heroes%27_Quest).
  See `server/tests/heroes-mansion-grip.test.cjs` for door packet and combat policy coverage.
- **open** The solo route above is a documented deviation from live, not a defect to fix. #4305

## Runs

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** four fresh accounts, set up with `::master`, `::mortal` (developers take no damage)
  and `::quest` (stage 1, started; also 0, not started, and 15, complete); every location reached
  with `::tele`. Driven through the agent MCP.
- **Route:** killed the Ice Queen and the Entrana firebird; took the feather with no gloves, with
  ice gloves only carried, with ice gloves worn, and with smiths gloves (i) worn; cast Telekinetic
  Grab on it (and, as a control, on a plank); took a second feather with one in the inventory and
  with one in the bank, and one before the quest; killed the firebird after the quest and took a
  feather left from an earlier kill; took the boat at Port Sarim (Take-boat) with ice gloves worn
  and carried, a rune dart, a bronze sword, two plain supply crates (24884, 20703), and a holy
  symbol (4682); talked to the Port Sarim monks after a Take-boat trip and again after a relog.
- **Result:** both items dropped to the ground only; the ice gloves were taken normally. With no
  gloves at 99 Hitpoints, taking the feather took 12 Hitpoints and gave "It is too hot to take. You
  need something cold to pick it up with.", and the feather stayed; with gloves only carried, the
  same. With ice gloves or smiths gloves (i) worn it was taken with no message or damage.
  Telekinetic Grab gave "I can't use Telekinetic Grab on this object." with ice gloves worn, while
  the plank landed. A second feather (inventory or bank) and the quest not started each gave "It
  looks dangerously hot, and you have no reason to take it.". With the quest complete, the
  firebird's kill dropped bones and no feather, and a feather left from a kill before completion
  gave the same line with ice gloves worn and stayed. Take-boat boarded with ice gloves worn or
  carried and with the holy symbol, and gave the dart, the sword, and both supply crates the "NO
  WEAPONS OR ARMOUR" refusal. After a Take-boat trip the monks' Talk-to went straight to "All is
  satisfactory."; after a relog it said "Very well. One moment please." first.
- **Not checked:** the "Ouch!" overhead and the hitsplat colour (the agent MCP does not report a
  player's own; a manual run in a client showed both), the burn at low Hitpoints, the rest of the
  quest.

---
quest: Vampyre Slayer
key: vampyre_slayer
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: 73c58e84f
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Vampyre Slayer

A fresh account completed the quest from Morgan to the Count's death and the scroll, with the
journal matching the live lines at every stage and the killing blow matching the live ticks.
The words and mechanics follow the current captures of the local RSProx archive (105381,
105341, 105579, 105337; recorded after the 30 June 2026 rewrite), with 3275 and 1710 for what
only they show. Facts: [docs/f2p-lumbridge-vampyre.md](../../f2p-lumbridge-vampyre.md).

## Findings

Newest first.

- **fixed** Dr Harlow's single-time talk about Count Draynor after the quest was missing
  (Transcript:Dr Harlow 15432423). It plays once, also for players who finished before the fix.
- **fixed** After The Blood Moon Rises Dr Harlow was nowhere: the cache hides him in the Blue Moon
  Inn then, and he was not spawned in Myreque's Rest in Burgh de Rott. He is there now, with the
  talk the Wiki has for him (Transcript:Dr Harlow 15432423).
- **fixed** Found in review: a cupboard search wrote its line twice (a game message beside the
  box's own), and "The coffin is sealed shut." was a game message where live shows a message
  box.
- **fixed** The second quest varp `vampire_secondary` (5662) was never sent; Morgan did not
  change to his post-quest form.
- **fixed** Dr Harlow lacked the held-beer menu, using a beer on him, and the "So, about Count
  Draynor..." re-entry (leaving after the handover cost a second beer). After a topic he
  replayed the wrong menu. The beer handover played an animation live no longer plays.
- **fixed** The journal had no "I should see what he can tell me about killing vampyres."
  state and wrapped its lines differently.
- **fixed** The coffin said "The coffin is empty." where live says "The coffin is sealed shut.",
  and said nothing while the Count was up. The coffin loc was removed and reopened where live
  shows the invisible 26209 and then the closed coffin.
- **fixed** Garlic used the old message, applied only on a hit and restored all at once.
- **fixed** The death animation, removal and completion were a tick early against the captures,
  and the Count kept his living form.
- **fixed** The crypt stairs landed on a candle tile; live lands one tile south.
- **fixed** The candles did nothing (open on 2026-11-03).
- **fixed** The cupboard's Open had no message, animation or sound, and a second clove had no
  wording of its own.
- **open** The Count's long timeout back to the coffin is not implemented; no capture shows it.
- **open** Garlic's drain and restore rates follow the Wiki (Mod Ash); no fight recorded is long
  enough to check them.
- **open** No capture picks the held-beer menu's options, loses the stake or talks to Dr Harlow
  after the quest.
- **fixed** "You've started a new quest: Vampyre Slayer" was never sent; below combat 20
  the recommendation is now a blocking box before the start menu (1718), not a chat line.
- **fixed** The coffin rise: the lid now opens 2 ticks after the player reaches the coffin
  and the Count first swings the tick after he rises (both captures), which was reported as
  the rise animation being missing. Measured live: click to risen Count in 7 ticks, as 3275.
- **fixed** Garlic drained 10 Hitpoints as a visible hitsplat and capped the Count's max hit
  at 2; both captures show no such splat and 3s while weakened. Now a silent drain.
- **fixed** Without both tools the Count healed to full silently; now the red "You're unable
  to push the stake far enough in!" / "The vampyre seems to regenerate!" and a heal hitsplat
  of 20 (1710; one sample).
- **fixed** The stake message and animation 806 came with completion; now they come the tick
  after the last hit with the death animation, and completion two ticks later (both captures).
- **fixed** Completion played jingle 238; the captures play 154.
- **fixed** The journal follows the wiki's rewritten journal at each stage.
- **fixed** The candles' exclamations were not implemented (done 2026-11-30, above).
- **fixed** Garlic restored at once after 50 ticks (done 2026-11-30, above).
- **fixed** There was no capture of the current dialogue or chat-head animations (105381,
  105341 and 105579 have them).
- **fixed** The coffin-rise animation appeared missing; the fight was available
  ([#1257](https://github.com/RSPSApp/tsps/pull/1257)). See the coffin rise above.

## Runs

Newest first.

### 2026-11-30 — agent — Claude Sonnet 5.5 (review recheck)

- **Start:** fresh account, placed upstairs in Morgan's house and in the crypt with `::tele`.
- **Result:** Open and two searches of the cupboard: "You open the cupboard.", then each
  clove line once, in its item box. Opening the coffin off the quest: "The coffin is sealed
  shut." once, in a message box.
- **Not repeated:** the playthrough below; nothing else in the quest changed.

### 2026-11-30 — agent — Claude Sonnet 5.5

- **Start:** fresh account (varp 178 = 0, 0 quest points), placed at Morgan with `::tele` (the
  only teleport). Declared setup: 20 coins, a hammer; for the fight `::master`, a rune scimitar
  and `::infhp`.
- **Route:** Morgan (warning box, legends branch); `travel_to` the Blue Moon Inn; Dr Harlow, a
  beer from the bartender, the stake; Morgan; his cupboard upstairs; `travel_to` Draynor Manor
  and the basement stairs; the coffin.
- **Result:** varp 178 1, 2, 3 and varbits 15608-15611 set as captured; journal lines equal to
  105381 at five states. A kill without the hammer healed the Count to 20. With it, from the
  last hit: stake message and 16278 after 1 tick, animation 836 after 2, gone after 4, complete
  after 5, with 3 quest points, the stake gone and the hammer kept. Both coffin messages, both
  post-quest talks and Morgan's 16275 form; a relog kept all of it.
- **Second account** (stage set with `::quest`): the held-beer menu, a beer used on Dr Harlow
  through to the stake, and candle burns eight ticks apart while standing.
- **Seen in the web client:** the coffin rise (lid, rising Count, closed coffin once he stands,
  no doubled coffin).
- **Not checked:** the Count's death, the candles, the cupboard and the scroll on a client.

### 2026-11-03 — agent — Claude Opus 5.5

- **Start:** fresh level-3 account (varp 178 = 0), placed at Morgan with `::tele` (the only
  teleport). Declared setup after the start: `::master` for the fight, a beer, a hammer and a
  rune scimitar.
- **Route:** Morgan (warning box, start); Morgan's cupboard for garlic; `travel_to` the Blue
  Moon Inn (the first leg returned `no-route` at (3193, 3344), the retry arrived); Dr Harlow,
  beer, stake; `travel_to` Draynor Manor and the basement stairs; the coffin.
- **Result:** varp 178: 1 on "Yes.", 2 on Harlow's "buy ush a beer", 3 at completion; the
  regenerate path healed the Count to 20 with both red messages; with stake and hammer the
  Count hit 0, the red stake message and death animation came the next tick and completion two
  ticks after, with 3 quest points, the stake removed and the hammer kept. Morgan's post-quest
  lines played; a relog kept the stage and points.
- **Not checked:** candles, garlic re-application over a long fight, the Count's timeout
  return to the coffin, the jingle on a client.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.

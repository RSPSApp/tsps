# Rat Pits

The Rat Pits minigame is implemented in `server/plugins/minigames/RatPits.plugin.js` with
units under `server/plugins/minigames/ratpits/`.

## Evidence used

- OSRS Wiki [Rat Pits](https://oldschool.runescape.wiki/w/Rat_Pits): four pits, cat types
  and owners, Rats-to-win counts (5/7/9/11), 100–20,000 coin wager range, Ironman bar,
  growth (about 15 minutes on a win at Ardougne/Varrock, half on a loss), draw rules, and
  the Rat Goes Splat / Rat Beats Cat jingles (cache ids 84 win / 83 loss).
- OSRS Wiki [Rat (Rat Pits)](https://oldschool.runescape.wiki/w/Rat_(Rat_Pits)), [Cat](https://oldschool.runescape.wiki/w/Cat),
  and the [Gamer](https://oldschool.runescape.wiki/w/Transcript:Gamer),
  [Kitten](https://oldschool.runescape.wiki/w/Transcript:Kitten) and cat transcripts:
  pit rat stat blocks, cat stages/stats, tactic dialogue, victory/loss lines and the cat
  death message (`Your cat has passed away.`).
- Archived 2007 Knowledge Base "Rat Pits": two-minute timer (200 ticks), matching wagers,
  draw returns both wagers, cautious cats flee and survive, offensive/no-amulet cats can
  die and are permanently lost.
- Cache interfaces: 279 `ratcatcher_cat_betting`, 280 `ratcatcher_cat_betting_confirm`,
  281 `ratcatcher_cat_scores` (component names/text and the right-anchored HUD script).
- Cache NPC/object definitions and the existing Ratcatchers quest: pit rooms, entrance
  guards, and the Ardougne ladder / Keldagrim stairs / Varrock and Port Sarim manholes.

No live RSProx capture of a Rat Pits interface, match, jingle, NPC placement or scoreboard
exists in the archive, so retail parity cannot be claimed for the unrecorded details below.

## Implemented

### Entry, lobby and team rules

- Four pits (Ardougne kitten, Varrock cat, Keldagrim overgrown cat, Port Sarim wily cat),
  their owners, cat stage requirements, kill targets and Ratcatchers unlock stages.
- Ardougne ladder, Varrock manhole and Keldagrim stairs entrance refusals matching the
  existing Port Sarim manhole gate; the four pit areas give and clear player option 4
  `Challenge`. Declared climb links in `plugins/objects/data/climb-links.json` pair the
  Ardougne ladder (2661,9641), Varrock ladder (2895,5097) and Keldagrim stairs
  (2914,10188 -> 1943,4705 plane 1 landing) with their pit rooms. The Keldagrim pit
  room itself is plane 0 behind the internal stairs 6086.
- Challenge validation: same pit, no self-challenge, both players idle/not in a session,
  non-Ironman, Ratcatchers stage unlocked, correct non-lazy cat type, and at least 100
  coins. Invitation prompt, timed expiry (closes the target prompt and tells both players)
  and cancel/decline cleanup; a challenge with no match listener tells both players.
- Catspeak tactic dialogue via amulet or Dragon Slayer II; the dialogue chain carries an
  owner token so closing/replacing it never leaves a player marked busy. Without catspeak
  the cat fights with no tactic. Lazy cats are refused everywhere.
- `Pets` answers `pets:rat-pits-cat` with the following cat's stage and NPC, permanently
  removes a cat killed in combat (`pets:rat-pits-cat-died`), and advances growth
  (`pets:rat-pits-advance-growth`).

### Wager and match state

- Interface 279 wager screen with both cat names and wagers, ±100 steps clamped to
  100–min(20,000, coins carried), matching-bet check, decline/cancel on close, and
  interface 280 confirmation (`Do you really want to bet N!`).
- Escrow takes both matching wagers once on both confirmations; repeat/confirm spam is
  rejected. Cancel/decline refunds exactly once. Payouts and refunds use the inventory's
  addable amount and drop any overflow as an owner ground item under the player, so a
  full inventory cannot destroy the pot or refund.
- Combat simulation uses the cached cat/rat base stats, OSRS accuracy formula, documented
  tactic directions, kill targets, death/flee outcomes and the two-minute 200-tick timer.
  A follower NPC swapped in place by the same pet's growth/laziness keeps fighting for its
  owner (matched by owner and colour, with the session cat refreshed).
- Win pays the whole pot (both stakes); draw refunds each wager; death permanently removes
  the cat (and sends its death message only when Pets actually removed it); fleeing
  survives; Ardougne/Varrock grow the cats 15 minutes on a win and 7.5 minutes on a loss.
- Leaving the pit, logging out, disconnecting or dying after escrow forfeits the match to
  the opponent through the same abandonment path as a fleeing cat. A
  server stop does not end a match by itself: every stake is its owner's in the save. A death that
  is under way is finished before that save, though, and forfeits the match as any death does.
  Either way what does not fit the inventory waits for the next login. If the stop is called off,
  a match still under way goes on, and a payout that did not fit comes back at once.

### Objectives, scoring and rewards

- Interface 281 scoreboard HUD mounted on the gameframe's `overlay_hud` with both cat names and live
  kill scores; per-kill `Your cat scores a kill.` / `Opponent's cat scores a kill.` lines.
- Winner/loser credits overlay (`Your cat has been` + `Victorious.` / `Defeated.`),
  dedicated win/loss jingles 84/83, the victory overhead `Come here kitty.` and the
  transcript victory/loss line plus the cat's `Meow!` played as player/cat chathead
  dialogue (`PlayerDialogue` then `NpcDialogue` only when that cat is still alive).
- Draw message with no win/loss jingle or credits; HUD closes cleanly after the result
  window (50 ticks) or immediately on cancellation. If no feedback listener handles the
  match events, Match itself sends the kill, victory/loss/draw lines and jingles.

### Arena cleanup

- Logout, disconnect, player death, leaving the pit, closing the wager/confirm screen
  and new matches cancel/refund or settle once. Mid-bet exits cancel and
  refund; mid-fight exits forfeit the leaver's stake and pay the opponent once. Refunds and
  payouts are deposited even after `MobileList` has cleared `isRegistered` during logout,
  overflow coins are grounded, and coin changes request a persistence save.
- A follower that disappears while the wager is open cancels the session without taking
  coins; one that disappears mid-fight abandons the match for its owner (opponent wins).
  A same-pet NPC swap from growth or laziness is not treated as leaving.
- Equal kills when the two-minute timer expires (or both reach the target together) are a
  draw: both wagers and both cats are returned. Settled matches cannot be refunded or
  settled again.

## Tuning assumptions and evidence gaps

These are isolated in code and marked in comments; none has an authoritative recorded value:

- Match simulation pacing and numbers: cat attack every 3 ticks, rat attack every 8 ticks,
  rat damage 1, numeric tactic multipliers and flee thresholds, initial wager 100,
  challenge invite timeout 100 ticks, result HUD time 50 ticks. The exact retail combat
  formulas, hit chances, attack cadence, strategy magnitudes, flee thresholds, invite
  timeout and result-overlay duration are not in the Wiki, cache or any RSProx capture.
- In-world arena choreography: cats and rats are not spawned as arena NPCs with retail
  pathing/animations; the match is a deterministic state machine reflected on interface
  281. No capture establishes those positions or animations.
- Unrecorded wording/flow: invitation/prompt/refusal/expiry lines, scoreboard opening and
  result timing, and the exact victory coin amount wording (implemented against the pot
  paid to the winner). Transcript:Kitten marks only the victory overhead as overhead and
  writes the victory/loss line and cat meow as chathead dialogue, which is how they are
  implemented.
- Player exit outcomes: leaving the pit, logging out, disconnecting or dying mid-fight
  forfeits the leaver's stake to the opponent, while a server stop leaves every stake with
  its owner, unless a death under way at the stop forfeits the match first.
  The Wiki only states that a cat running away or dying loses the bet; treating an
  unrecorded player exit as a forfeit and returning stakes after a stop are implementation choices.
- Tactic option text discrepancy: `Transcript:Kitten` says `Just take care of yourself
  cat.` while the Rat Pits rules table paraphrases it as `Just be careful in there cat.`;
  the transcript wording is implemented. Rat Pits entrance landing tiles come from the
  cache map/ClimbLinks walkability (Keldagrim from agent transports rows 5188/5189); no
  public capture replays the four Rat Pits descents.
- Interface "required cat type and player's cat state": refusal messages name the needed
  cat type, while the cache interface has no free text fields for cat type/stage beyond the
  name and wager components.

## Verification

- `server/tests/rat-pits-entry-lobby.test.cjs`
- `server/tests/rat-pits-match-betting.test.cjs`
- `server/tests/rat-pits-scoring-rewards.test.cjs`
- `server/tests/rat-pits-arena-cleanup.test.cjs`
- `server/tests/rat-pits-shutdown.test.cjs`
- Existing `server/tests/ratcatchers-rat-pit-manholes.test.cjs` passes alongside them.

## The bot

`rat_pits` (`server/plugins/bots/bot-scripts/minigames/RatPits.BotScripts.js`) takes an overgrown cat down to the pit under Keldagrim, whose cats neither grow out of it nor turn lazy, puts it down, takes any challenge and challenges whoever else is there. It tells its cat "Stay in for as long as you can.", which fights but flees before it dies. It offers `bet` coins (100) and follows the other's bet up to `highestBet` (1,000); when nobody follows its own it comes down again.

- `rat_pits_solo`: one owner, who waits there for you or anyone else.
- `rat-pits`: two or more who play each other, and you when you challenge one.

Where the pit and its screens are, and which cats may fight there, is `sdk.data.server.bossFight("Rat Pits")` (`Facts.RatPits.js`). Test: `server/tests/rat-pits-bot.test.cjs`, two bots with the default kit over five seeds, and two bets.

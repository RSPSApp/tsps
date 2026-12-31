# Mage Arena II

Verification record for [Mage Arena II](https://oldschool.runescape.wiki/w/Mage_Arena_II). Tested 2026-11-29 on main `4bfff9c638de` plus the #3701 changes, cache `osrs-242_2026-11-03`, by an agent (claude-sonnet-5-5). Result: passed, with the open items below.

The miniquest was played from Kolodion's start to the first imbue with the changes for #3701: symbol,
all three followers, their remains, the hand-ins and the imbue, then a repeat talk and a relog. The
followers' hitpoints were lowered after a first real hit, so damage balance is not proven.

## Evidence

[rsprox capture 3344](https://rsprox.net/database) (rev 235) is the only recording found with a
follower or an enchanted symbol reading. The facts the code relies on are in the headers of
`server/plugins/minigames/magearena/*.js`.

## Findings

- **open** The specials (Ice Barrage, Tele Block, shock wave, energy ball, melee) have no recorded
  rate, landing delay or bind length; those are TSPS choices. #3701
- **open** Porazdir's arrival is not recorded: his spawning form (7515) and animation (7842) come from
  the cache's names.
- **fixed** The symbol was silent, kept "last time" per follower, used an old 17-point map, rotated
  every 45 minutes and survived death. #3701
- **fixed** Followers had no animations or sounds of their own, no death puff, and remains that could
  be dropped or graved on death. #3701
- **fixed** "Untradeable drop: <remains>" was sent twice with loot drop notifications on. #3701
- **fixed** Kolodion showed "Demon's heart" for "Demon's remains", moved to stage 3 a click early,
  and refused an account whose miniquest was marked under way without the statue-cape flag. #3701

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** a new account given max stats, the three god staves, runes, food and a knife; Mage Arena
  I set to "duel won" with `::quest`, then the Saradomin statue prayed at for the cape. Each god spell
  cast 100 times on the arena's battle mages. Placed at Kolodion with `::tele`.
- **Aids:** `::infhp` throughout; follower hitpoints lowered after a real hit; player bots disabled
  (`DISABLE_PLAYER_BOTS=1`) after they attacked the account. One `::tele` back to the bank mid-run to
  log out of a bot fight, before that restart.
- **Route:** Mage Arena bank lever, slashed webs, `travel_to` between Wiki map points as the symbol's
  readings narrowed them.
- **Result:** `ma2_progress` 2 after the symbol, 3 after all three hand-ins in one conversation
  (components 7), 4 after imbuing the Saradomin cape (21791, components 0). Each follower arrived by
  its point and dropped its remains on its middle tile; the symbol read nothing with all three
  remains carried. Repeat talk and relog kept stage 4.
- **Seen in the real client:** the Justiciar's fight, with his lightning and an Ice Barrage on the
  player. Porazdir was only at the edge of the frame; the Derwen recording failed at login.
- **Not checked:** damage balance, sounds by ear, Derwen and Porazdir on screen, the shock wave's
  drag and Porazdir's energy ball, the
  rotation message after 25 minutes, dying with the symbol or remains, and a second imbue (covered by
  `server/tests/mage-arena-kolodion.test.cjs`).

## Bots

The `mage_arena` script (plan `mage_arena_solo`) plays Mage Arena I: it walks to the bank by the Wilderness levers and webs (it carries a knife), asks Kolodion
for the duel, beats his five forms with an autocast fire spell behind Protect from Magic, then takes the cape and staff of the god it was asked for. What it
knows is `Facts.MageArena.js`, read as `sdk.data.server.bossFight("Mage Arena")`.

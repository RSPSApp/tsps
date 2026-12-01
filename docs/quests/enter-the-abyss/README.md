---
quest: Enter the Abyss
key: enter_the_abyss
status: passed
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: b1de11d0872d
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to (walks skipped)
---

# Enter the Abyss

The miniquest was played from stage 0 to completion, followed by the post-quest conversation, a
relog and the Mage of Zamorak's teleport into the Abyss. Chathead animations, graphics and sounds
were not looked at in a client.

The reference is six full playthroughs recorded with RSProx (revisions 241-242, October and November
2026; not on rsprox.net), the OSRS Wiki's Transcript:Enter the Abyss for the branches they did not
take, and [capture 1636](https://rsprox.net/database) for the teleport.

## Findings

The fixed items are https://github.com/RSPSApp/tsps/pull/7015.

- **fixed** The Mage's conversations differed from live: the Chaos Temple opening, the menus on
  the way to the deal, the hand-in lines and the Wilderness mage's missing "Let's see what you're
  selling." / "Alright, I'll go." menu.
- **fixed** The third reading set varp 492 to 3 and sent no message. Live keeps 2, says "Your
  scrying orb has absorbed enough teleportation information." and sets 3 when the orb is handed over.
- **fixed** Completion played a jingle, a quest scroll and a "Congratulations" line. Live shows the
  book-and-pouch box and a menu of the mage's two topics, and sets rcu_abyssal_warning.
- **fixed** "About that incantation your initiate gave me..." was offered without Temple of the Eye.
- **fixed** The teleport into the Abyss played an ordinary spell teleport. Live has the mage cast
  (animation 1818, graphic 343) with "Veniens! Sallakar! Rinnesset!", graphic 342 with animation 1816
  on the player two ticks later, and the landing (prayer drained) five ticks after the cast.
- **open** The generated Mage of Zamorak page lacks a line a Temple of the Eye finisher hears at the
  end of "Can you tell me more about the Abyss?"; the Wiki does not have it.
  https://github.com/RSPSApp/osrsreboxed-db/pull/164 adds it from the recording. Importing it also
  needs its new condition answered in `TempleOfTheEye.Quest.js`.
- **open** "Can you tell me more about your group?" starts "I suppose you have proven yourself
  trustworthy.", which the one recording of it (a Temple of the Eye finisher) does not have. The
  sentence is on the Wiki, so it is left as it is.

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** fresh account, Rune Mysteries completed by command, placed beside the Wilderness mage
  with `::tele` (the only teleport command). Server started with player bots off.
- **Route:** Wilderness mage and his rune shop; Chaos Temple ("I need to think about it.", then
  "Deal."); essence teleports from Aubury, Sedridor and Cromperty, leaving by the mine's portals;
  back to the Chaos Temple. Travel by `travel_to` with walks skipped, plus `walk_to`; the Wizards'
  Tower basement and the temple doorway were crossed by hand.
- **Result:** varp 492 went 1, 2, 3, 4; varp 491 went 16384, 24576, 57344 and 1073799168, the values
  live sends. 1,000 Runecraft experience, abyssal book, small pouch, no quest points, miniquest
  count 1. Post-quest menus and a relog kept the state. The Wilderness mage then offered Teleport,
  which skulled the player and landed at 3063,4824 with prayer 0. The server was restarted once,
  after the incantation fix, before rechecking that menu and teleporting (with `::master` for a
  prayer level to drain).
- **Not checked:** in game, the lost and banked orb, a full inventory at the reward, the other
  dialogue branches and god-item refusals (covered by `server/tests/enter-the-abyss.test.cjs`);
  Quest Helper (bridge not built); anything visual.

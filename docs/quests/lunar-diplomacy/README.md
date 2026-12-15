---
quest: Lunar Diplomacy
key: lunar_diplomacy
status: passed-with-issues
tested: 2026-12-12
tester: agent
model: claude-opus-5-5
commit: 4e53e38109
cache: osrs-242_2026-11-03
start: checkpoint
travel: travel_to
---

# Lunar Diplomacy

The first run checked the rebuilt Lunar Isle end of the quest: the town-entry cutscene, the brazier,
the instanced Dream World, the number challenge, the Ethereal Being report, the Me fight in its
arena, the lectern wake-up and the Oneiromancer's completion. The second run, after review, played
the race, the dice, the memory path, the emotes and the woodcutting trial with their objects, and
the way back in after leaving the dream.

## Findings

- **open** The race's hurdle-failure chance, a false memory-floor puff's fall timing and the tile
  it returns you to, how often Me speaks, and the tree challenge's loss flow are not in any capture
  or on the Wiki. They are estimates.
- **fixed** tsps#7786: ship and dock stairs prompted, landed wrongly or worked from any distance; the
  mine's ladder up did nothing; the parrot had no chathead; the wallchart's sigil was faced backwards;
  a worn Seal of Passage was not recognised; the town scene played from the wrong tile; an emerald
  lantern could not take another lens; Jack's bank booth served before Dream Mentor.
- **fixed** tsps#7786, the dream: a false puff moved the player while the client still drew the jump,
  which left them drawn on the puff with every click refused; the Fluke's line was closed by a die
  already clicked; a failed hurdle turned the player round; the Perceptive never faced or felled his
  trees; the Expert slid sideways; Me said nothing.
- **open** tsps#7786 also asks for a sigil to stay until it is rubbed out. The recording hides it
  again as "Ah-ha! I've found one!" opens, as the quest does, so it was left.
- **fixed** The number challenge could deal the same sequence twice in a row (seen in the first run).
- **fixed** The race, dice, memory and tree challenges and the island platforms read the player's
  tile instead of the clicked loc's, so none of them could be played (review of tsps#7521).
- **fixed** After leaving the dream, the Oneiromancer never replaced the kindling, so the dream
  could not be entered again (review of tsps#7521; the Wiki gives a new vial and kindling).
- **fixed** A login inside Dream Mentor's arena was moved to Lunar Isle; any weapon could be
  wielded in the dream; the dream trees never fell (review of tsps#7521).
- **fixed** The Dream World used real-map coordinates shared by every player, challenge progress
  was a private attribute rather than the cache varbits, and Me could be lost on relog. It is now
  an instanced scene driven by the quest's dream varbits; old saves migrate.

## Runs

### 2026-12-12 · agent · claude-opus-5-5

- **Start:** checkpoints set with `::quest` (110 on the galleon, 130 on the island, 170 and 175 for the
  dream) on a fresh maxed account, for tsps#7786. Not a playthrough.
- **Route:** climbed the galleon's stairs at both docks, each landing on its pair without a prompt, and the
  forecastle's from across the deck. Climbed out of the mine. Jack's booth answered "There doesn't
  seem to be anyone working at this booth.".
  - Memory: a false puff held the player 6 ticks, then returned them to 1736,5112, from where the
    whole path was jumped to "Well done!". Reported: "Bingo!".
  - Trees: the Perceptive chopped 1767,5114, which became a stump, deposited at 1761,5113 and the
    tree grew back. With the player in his lane he stopped short; fixed and covered by a test.
  - Race: the Expert stepped a tile every 4 ticks; stopping after one hurdle lost with "You beat me.".
  - Me: "Are you me? Am I you?" over his head within the first 20 ticks of the fight.
- **Not checked:** the chathead, facings, animations and town camera on a client's screen.
- **After the run:** review changed the dice (the player is held from a kick until the sum is read) and the
  town scene (one facing, as recorded). Covered by tests, not replayed in game.

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** checkpoint. The completed test account set to stage 170 with `::quest`, wearing the
  Lunar set, with no kindling or vial, and the dream variables empty.
- **Route:** `travel_to` the Oneiromancer: her "I'm making progress in the dreamland!" talk went on
  into "Can I have more kindling?" and "I misplaced my potion of waking sleep." and gave both; the
  worn staff was not replaced. Soaked the kindling, `travel_to` the brazier, lit it and used the
  kindling: in the dream at 1763,5087.
  - Race: the platform threw the player to 1785,5078. Talked to the Expert and said "Ok.". After
    "Go !!!" each hurdle's Jump-over moved the player two tiles north; all four cleared, then the
    finish gave "I won!" and the throw back. Reported: "Very, very good!". An earlier try lost the
    race ("You beat me.") when the script didn't retry a failed first hurdle.
  - Dice: the Fluke gave 22; rolling the dice by their tiles hit 22, 17, 29, 14 and 18, then "You've
    done it!" and the throw back. Reported: "Spot on.".
  - Memory: path 14/218/115/0 was dealt; 13 jumps from the north edge at 1734,5108 to 1737,5085 and
    the south edge gave "Well done!" and the throw back. Reported: "Bingo!".
  - Emotes: "Suppose I may as well have a go.", then Talk-to at each of the Mimic's five tiles
    showed Cry, Bow, Dance, Wave and Think; copying each gave its line and the last "Ok, back you
    go!". Reported: "That seems about right to me.".
  - Trees: logged out inside the dream (woke at 2074,3911, brazier out), got a new kindling and vial
    from the Oneiromancer, re-entered. "Ok, let's go!": with no logs deposited the Perceptive
    reached 20 first ("Har har, I did beet ya."); the logs in the pack were gone. Again "Ok, let's
    go!": 20 logs from the four own trees, a clicked stump gave nothing, two deposits of 10, then
    "Wew done." and the throw back. Reported: "I am very impressed.".
  - Wielding the bronze axe in the dream left the Lunar staff worn.
- **Result:** all five challenges won and reported in game; the number challenge and the fight
  were played in the first run.
- **Not checked:** the fight and the lectern again after these fixes; a failed jump onto a false
  puff; the stages before 125; a female player's Me (786).

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** checkpoint. A fresh account set to stage 125 with `::quest` and placed on the Lunar
  Isle docks with `::tele` (the only teleport). The Seal of Passage, the lunar equipment, soaked
  kindling, a tinderbox and an axe were spawned as setup.
- **Route:** `travel_to` into town (the entry cutscene played, stage 130). Stage set to 160, then
  `travel_to` the ceremonial brazier. Lit it with the tinderbox (varbit 2430 = 1, no message) and
  used the soaked kindling. The kindling was used up, the white fade played and the player was in
  the dream instance at stage 165. Talked to the Ethereal Being (stage 170) and took the number
  platform to the Numerator's island. Solved five sequences with the buttons; the Numerator's
  closing lines played and the player was thrown back. Reported to the Being with the Wiki's
  number-puzzle lines. Logged out inside the dream: the player was placed at 2074,3911 with the
  brazier out and number progress kept. Set the other five challenges to reported in the save,
  relit the brazier and re-entered. The Being's "6 core lessons" lines played and "Of course. I'm
  ready." gave stage 175 and the arena. Me (785) attacked; the "You've been teleported for some
  unknown reason..." swaps ran during the fight. Killing Me gave stage 180 and sent the player back
  to the dream centre. Read "My life" and said Yes: the life-story lines played and the player
  woke at 2074,3911. `travel_to` the Oneiromancer.
- **Result:** the Oneiromancer's completion dialogue gave stage 190 and opened the quest scroll
  (153). Repeat talk gave the Wiki's post-quest line. After a relog the quest was still complete
  and the dream variables were cleared.
- **Not checked:** the race, emote, dice, memory and tree challenges in game (unit tests only);
  the stages before 125; XP rewards (the account was maxed); a female player's Me (786).

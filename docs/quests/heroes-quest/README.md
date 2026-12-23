---
quest: Heroes' Quest
key: heroes_quest
status: passed-with-issues
tested: 2026-12-18
tester: agent
model: claude-opus-5-5
commit: ef806810e7
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Heroes' Quest

The Phoenix Gang route was played from the start to the guild door (2026-12-18), with the stages,
dialogue boxes, journal and reward scroll matched to two RSProx recordings of a Phoenix run. The
Black Arm route has no recording; it follows the Wiki and was played up to Trobert, with the rest
covered by tests. The feather and lava eel were given by setup for the final hand-in; their own
steps have tests and the 2026-12-07 run below.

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
  Since 2026-12-18 the keyring falls on the tile where Grip dies, as in the recording (where the
  Black Arm partner picks it up), instead of going into the killer's bag. A Phoenix killer who
  owns no candlestick is handed one with "A rival gang member collects a candlestick from the
  Treasure Room for you." (our line; live has the partner's hand-over), and Pete's side door
  opens for a Phoenix member at stages 4 and 5 without the misc. key (live: the key from the
  Black Arm partner).

## Findings

- **fixed** (2026-12-18) Closing the chat on "You hand Straven the candlestick." lost the candlestick
  without the armband. The armband now replaces the candlestick, in its slot and with stage 6, on the
  armband box (HeroesQuest-PhoenixGangPt2 tick 469); Katrine's hand-in works the same way. #8297
- **fixed** (2026-12-18) Phoenix route against the recordings HeroesQuest-PhoenixGangPt1 and
  HeroesQuest-PhoenixGangPt2: the stage now moves on the recorded line each time (Achietties'
  item list 1, Straven's "gherkin" line 2, Alfonse's wink 3, Charlie's side-entrance line 4,
  Grip's death 5, Straven's armband 6, the reward 15), not on menu choices. The candlestick,
  armband and misc. key hand-ins are the recorded statement and item boxes; Straven gives a spare
  armband to a player who lost theirs; Blamish snail slime gives a sample bottle with the Herblore
  message; oil on the rod returns the vial. The journal is rebuilt from the recorded pages, and
  the reward scroll shows the recorded rewards text and the dragon battleaxe, with no item given.
  Achietties answers the guild door for a player who has not finished.
- **fixed** (2026-12-18) Scarface Pete's mansion: the kitchen door (Alfonse refuses before the
  password), the kitchen wall panel (Push), Pete's side door (locked; the misc. key opens it), the
  treasure room door (needs Grip's keyring) and the candlestick chest (opens and closes; Search
  gives two candlesticks with two free slots) now work. Grip spawned at 2774,3192 and wandered out
  of sight of the side room, so the Phoenix player could not attack him; he now spawns on
  2775,3197 and paces 2774-2775, as recorded.
- **fixed** (2026-12-18) Black Arm route (no recording; Wiki order): Grubor's hideout door
  (2626) opens after his password, the papers go to Grip, his keyring is taken off the floor
  where he dies, the chest gives the candlesticks, and Katrine hands over the armband.
- **fixed, Refs #7029** (2026-12-20) Grip's drinks cabinet (2635/2636 at 2775,3196) opens and
  shuts, and its Search plays the transcript's scene: with Grip alive and a pirate guard in the
  mansion, the guard's warning and the choice; "He won't notice me having a quick look." has Grip
  shout "Stay out of my drinks cabinet!" and walk to the searcher (Wiki: "Grip will then come into
  the room"; rsprox 930071 ticks 276-282, from 2773,3191 to the tile beside the Black Arm player).
  With nobody to stop them the searcher gets the whiskey box and a whisky. Ours (no source): what
  "nearby" means (any living pirate guard in the mansion), Open/Shut animations and sounds (the
  generic cupboard rows), and a whisky on every unguarded search. Grip still spawns on his recorded
  row (2775,3197) for the solo route; live respawned him at 2774,3192 (930071 tick 238).
  `server/tests/heroes-mansion-grip.test.cjs` covers both halves with the real object packets.
- **fixed** (2026-12-22) Black Arm route, lost items. Katrine gives another armband to a member who has
  earned one and no longer owns it, during the quest and after it (Wiki, Thieves' armband: "If you speak to your
  gang leader after the quest, they'll provide you with another armband"); before, only Straven did, and the quest
  could not be finished. Her words for it have no source, so only the quest's own item box shows. Grip can also be
  fought at stage 12, so a player who loses the keyring and both candlesticks can fetch them again (part of the
  solo route above).
- **open** (2026-12-18) The transcript has Achietties say "the relevant contacts" where the
  recording has "relevant contacts"; to correct at the dumper source.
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

### 2026-12-18 · agent · claude-opus-5-5

- **Start:** fresh accounts set up through the agent MCP (prerequisite quests complete, skills
  set, Shield of Arrav gang attribute, Heroes' Quest at 0), placed at the Heroes' Guild; a
  Black Arm account placed outside Grubor's door at stage 7.
- **Route:** Achietties (start), `travel_to` the Phoenix hideout under Varrock (Straven), ship
  from Ardougne to Brimhaven, Alfonse (gherkin), kitchen door, Charlie, kitchen panel, garden,
  side door with the misc. key not carried, killed Grip with Fire Strike from the side room,
  Port Sarim boat and `travel_to` back to Straven, then Achietties with the feather and cooked
  lava eel given by setup; the guild door. Black Arm: Grubor's door, password, Trobert.
- **Result:** varp 188 went 0, 1 (after the item list line), 2, 3 (with the wink), 4 (on
  Charlie's line), 5 (Grip's death, candlestick handed over), 6 (armband item box), 15. The
  reward took the feather, eel and armband, gave 3,075 Attack XP once and the other skills'
  XP, and the guild door let the player in. Grubor's door refused at stage 7 and, after "Four
  leaved clover.", stage 8 opened it; Trobert's briefing played.
- **Not checked:** the feather and eel steps in this run (tests and the 2026-12-07 run), the
  Black Arm route past Trobert in game (tests cover Garv, Grip, the treasure room and Katrine),
  a two-player hand-over, the drinks cabinet.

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

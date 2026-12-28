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
dialogue boxes, journal and reward scroll matched to two RSProx recordings of a Phoenix run (Pt1 and
Pt2 below, not public). The Black Arm route has no public recording of its own; it follows the Wiki
and was played up to Trobert, with the rest covered by tests and with what a Phoenix member's
recording shows of the partner. The feather and lava eel were given by setup for the final hand-in; their own
steps have tests and the 2026-12-07 run below.

Compared again on 2026-12-26 with the public recordings on rsprox.com, all from normal
worlds, of revision 243 but for 49e and e97 (242), cited by their first three characters. The rsprox.net searches from earlier rounds have not been independently verified.
No rsprox.net recording was decoded here.

| Recording | Date, world | What it shows |
| --- | --- | --- |
| [2f8](https://rsprox.com/recordings/2f8369d7d3394c2cbb5e382fb2dc115c/?from=150&to=186) | 2026-12-16, 358 | the start, ticks 152-185; the rest of it is not the quest |
| [138](https://rsprox.com/recordings/138051431dec44398b88a3d836df84a0/?from=195&to=789) | 2026-12-16, 531 | the Phoenix route with a Black Arm partner, 221-768: Straven, Alfonse, Charlie, the hand-overs, Grip, the armband. Read: 195-789 |
| [41b](https://rsprox.com/recordings/41b45f22d0cc4629a80c3d544dcaea0c/?from=566&to=1930) | 2026-12-17, 531 | Gerrant, the oil and the rod, 566-614; the lava eel, 959-1002; the Ice Queen, 1333-1407; the firebird, 1816-1849; the hand-in, 1899-1930 |
| [49e](https://rsprox.com/recordings/49e3bb5272224a03b87b7dd563a9b04e/?from=15900&to=15942), [e97](https://rsprox.com/recordings/e973754166094a3199028c2fd5a8958e/?from=19790&to=19822) | 2026-11-08, 347; 2026-11-08, 320 | the Ice Queen's gloves |

## Deviations

- **Solo gang route (decision approved 2026-11-15).** Live OSRS needs a second player from the
  other gang (OSRS Wiki, Heroes' Quest: "This quest requires another player to complete"). The
  Black Arm member gets the miscellaneous key from Grip as Hartigen and trades it to the Phoenix
  member, who kills Grip through the arrowslit; the Black Arm member opens the treasure room with
  Grip's keyring and hands one of the two candlesticks to the Phoenix member. The approved solo route lets a Black Arm
  member kill Grip, reach his keyring and take two candlesticks from the chest. A Phoenix killer
  cannot reach the keyring from the side room. At stages 4 and 5 only, the kill supplies a
  stand-in candlestick if the killer owns none. A copy carried, worn or banked already counted.
  The check now also includes personal ground items, a grave, Death's Office and item retrieval.
  When the killer has no keyring in their pack, equipment or bank, a Phoenix kill at any stage from
  4 to completion now leaves an ownerless keyring on Grip's tile for 199 ticks. Anyone can take it. Recording 138
  shows the death at 587, the drop and stage change at 589 and removal at 593, without identifying
  the picker. We apply the same drop at stage 5, at stage 6 (the armband is already in hand, and the
  partner may still need the keyring) and to a finished Phoenix helper (Wiki Trivia). No public
  recording shows those three. From stage 6 on the kill gives no candlestick and moves no stage.
  A Black Arm kill still leaves a private keyring. Grip's death sound 512 and loot tracker script
  7191 remain missing.

  **Still open for a later part.** The item-on-player hand-over itself, including the recipient's
  timed drop, message and sound for the miscellaneous key and candlestick (138 ticks 407-409 and
  663-666), is missing. Players can use ordinary trade where allowed. There is no partner count.
  A pair can have the Phoenix stand-in and the chest's two candlesticks, just as on the solo routes.
  The solo route exists because a partner may be unavailable on a low-population server,
  and Pete's side door
  opens for a Phoenix member at stages 4 and 5 without the misc. key (live: the key from the
  Black Arm partner).

## Findings

- **fixed** (2026-12-26) A talk, box or menu of the quest went on for a player who had been moved
  away, up to a new stage or the reward, and wiped a box or closed a window opened over it. Now it
  ends with its player: moved, teleporting, in a forced move, dead or logged out, and when another
  box or a window takes its place, which stays, whichever packet answers it. What a talk takes (a
  candlestick, the papers, the three proofs) is what was in the pack as it began: gone from its slot,
  even if replaced by another copy, nothing is taken or given. A box opened on a walk (the oily rod's)
  stays up while the steps already queued are walked; a new walk click ends it (2026-12-27). These
  interruption rules are local, with no public recording.
  At completion the three proofs leave together in one full inventory snapshot. Recording 41b
  has one partial update at tick 1928. `Talk.HeroesQuest.js`.
- **fixed** (2026-12-27) Grip finishes the lost-papers conversation and tells the deputy to
  come back with the papers. Papers acquired during the refusal need a fresh talk. The first
  key box appears only once the key is in the pack. Both duty menus allow a retry after
  making room. Refusing a full pack is our choice (no public recording).
- **fixed** (2026-12-26) Garv's door and the treasure room's door: `inactiveposhdoor` a tile on for
  two ticks for everyone, with the wall left in the doorway (138 ticks 368-370, 521-523, 651-653;
  617-619, 639-641), as the kitchen's and the side door already had it.
- **fixed** (2026-12-26) The fire feather lies 100 ticks and the ice gloves 200, never public (41b
  ticks 1842 and 1399; the gloves also 49e and e97). The firebird takes five ticks to die (41b
  1837-1842). The firebird's hits (834) and attacks (832), the Ice Queen's punches (2566) and Grip's
  hits (22) are heard.
- **fixed** (2026-12-26) The blamish oil, sample bottle, oily rod and vial come in the slots of what
  they are made of (41b ticks 603 and 607), with the mixing sound. Lava eels have their own lines,
  sound and cast (41b ticks 961-962 and 965), and clicks before a catch add no cast line or sound
  (962, 963); one after it casts again (965-968).
- **fixed** (2026-12-26) 43 lines have the recorded chat heads, by whom the player is talking to and
  who speaks. No other line has one, nor any talk after the quest.
- **fixed** (2026-12-26) An armband on the floor, in a grave or at Death's Office does not count as
  lost. With a full pack Gerrant's slime was lost in silence and Trobert's papers fell to the floor
  while he said there was no room; now nothing is handed over. Ours, no public recording.
- **open** (2026-12-26) In the recordings and not built. `busy` (varbit 12393) while a talk or an
  item box is open (138 ticks 224 and 248, 41b tick 607). Scripts 5931, 917 and 4871 at the end, and
  varp 456 going to -50 and back (41b tick 1928). The death cries of Grip (512, 138 tick 587) and the
  firebird (833, 41b tick 1837), heard once each where `npc-recorded-sounds.json` asks for two. The
  song at the kitchen's panel, silence and then Landlubber (138 ticks 500 and 502; one crossing, and
  none on the way back). Grip's own place and paces (138: first seen at 2773,3192, back at 2774,3192,
  walks 2773-2775,3191-3193 until he is lured), kept on his row for the solo route.
- **open** (2026-12-26) The Wiki, not built, and in no public recording. Grip's keyring opens the treasure room only for a player who
  has once had a miscellaneous key. A Black Arm member who has finished can get another key from Grip
  to help a partner.
- **fixed** (2026-12-28) Achietties refused a player whose own levels were below 53 Cooking, 53 Fishing,
  50 Mining or 25 Herblore. The Wiki has them boostable and not needed to start: she now warns such a
  player in a message box, and the quest starts.
- **open** (2026-12-26) Charlie, before and after he has a talk of his own, answers with Achietties's
  greeting: he has no page of his own, and falls back on the first of the quest's.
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
- **fixed** (2026-12-18) Black Arm route (no public recording; Wiki order): Grubor's hideout door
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
  stage-9 disguise and papers checks, or has already completed the quest, walks over it, and nobody
  can follow (since 2026-12-26 as recorded, above). Anyone inside may leave the same way. Cancelling Garv's door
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

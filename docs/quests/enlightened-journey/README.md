---
quest: Enlightened Journey
key: enlightened_journey
status: passed-with-issues
tested: 2026-11-23
tester: agent
model: claude-opus-5-5
commit: 4cb30fdc6
cache: osrs-242
start: fresh
travel: manual
---

# Enlightened Journey

The plugin (`server/plugins/quests/quests/EnlightenedJourney.Quest.js`, with
`enlightenedjourney/Scenes.EnlightenedJourney.js`) and the balloon transport plugin
(`server/plugins/world/BalloonTransport.plugin.js` and `balloontransport/`) follow one whole run of the quest on live
OSRS, followed by every balloon route opened and flown: the user's RSProx capture "Enlightened Journey & all paths"
(revision 242, SHA-256 `e425e9e3843b0a25fc116bc0d3b97978756bc93ed7cf06d9bf66ecae047fcd2c`). Ticks below are that
capture's. The words are the "Enlightened Journey" and "Auguste" transcript pages (OSRS Wiki), with the one branch
the Wiki lacks added from the capture in osrsreboxed-db (see "Dialogue").

## Stages (zep_quest, varbit 2866)

The stage is zep_quest itself (client script 4024 case 42; Quest Helper keys on the same values); each value is set
where the capture sets it.

| zep_quest | Set by | Tick |
| --- | --- | --- |
| 5 | "Yes." to "Start the Enlightened Journey quest?" (with "You've started a new quest") | 255 |
| 6 | "Let me show you!" continued: the balloon diagram (zep_if_balloon_blueprint 472) opens, the chat closes | 262 |
| 10 | his explanation's last line, "You're the adventurer, you should know! ...", continued | 306 |
| 20 | "Good, you have everything! Now, I need you to create an origami balloon." | 349 |
| 40 | the end of the first experiment's scene (the origami balloon taken then) | 528 |
| 60 | "Well, that went down like a lead balloon." shows (the two papyrus and potatoes taken then) | 592 |
| 70 | "Here you go. Now be very careful not to lose it!" continued (the sapling and apples given then) | 639 |
| 80 | the last material handed in, as its thank-you is continued | 850 |
| 90 | two ticks after "Great! Let me just put it all together..." is continued (the 12 branches taken) | 1463 |
| 100 | the controls closing on Taverley's target, a tick after (zep_multi_piccard 1 with it); the player is set down three ticks later (2102) | 2099 |
| 200 | Auguste's "For all your hard work..." | 2122 |

Saves from before this scale (compact stages 1-8) are moved onto it once at login.

## Hand-ins (zep_* varbits)

Each material is taken, and its bit set, as Auguste's thank-you is continued: zep_ydye 2874 (755), zep_rdye 2873 with
zep_alldye 2879 (757), zep_silk 2876 (769), zep_bowl 2878 (774), zep_sandbags 2875 with zep_quest 80 (850). All six
go back to 0 at completion (2122). After each hand-in or refusal the hand-in menu comes back with only what is still
owed ("Sandbags.|Silk.|Bowl.|Never mind." at 757 and 765, "Sandbags.|Bowl.|Never mind." at 769).

## Items

- Papyrus on a ball of wool: "You create the origami balloon structure.", zep_making_balloon 5140 and zep_construct
  3248 (446). An unlit candle on the structure: the balloon, the message, animation and sound
  together, with 35 Crafting XP (484, 2538). Both work from zep_quest 20, when Auguste asks for one (Wiki: Origami
  balloon, "players who have reached the point in the quest"); what live says before that is not recorded.
- A dye on the origami balloon: "You dye the origami balloon blue." and 10 Crafting XP (2541). The Wiki's other
  seven dyes make their own colour (not capture-verified).
- A tinderbox on a balloon: "You light the origami balloon.", zep_set_off_balloon 5142, the colour's set-off spotanim
  (886 for blue) and zep_balloon_float 3245, five cycles late, and 20 Firemaking XP; three ticks later its on-fire
  projectile from two tiles south to eight (2583-2586). It needs level 20 Firemaking, boostable (Wiki: Origami balloon),
  and so does the first flight (Wiki: quest page, "a further skill check"); the refusals' words are ours.
- An empty sack on any sand pit (the cache's "Sand pit" and "Sandpit" locs, Sailing's charting landmark apart): one sandbag
  a use, "You fill the bag with sand." (spam), zep_fill_sandbag 5155 and
  sand_bucket 2584 (799-825). Neither this nor a bucket of sand on an empty sack needs the quest, and a bucket on a
  sandbag takes the sand back (Wiki: Sandbag). Ours: the emptied bucket or sack is kept and nothing is said. A sand pile
  ("Sand") fills a sack too ([sand piles](../../sand-piles.md)).
- The capture bought its 12 willow branches and destroyed the sapling; planting and cutting follow the Wiki. Auguste's
  sapling goes in any tree patch and the Farming plugin grows it as a willow tree (Wiki: Auguste's sapling): the
  willow's level, payment, growth and XP, its pot left over, the transcript's "You have now planted Auguste's sapling.
  He will not give you any more." and "You plant the special willow sapling in the tree patch." in place of Farming's
  own line. Its branches are any willow's (docs/farming.md, "Willow branches"). Before issue 6636 it went into a
  private record and nothing grew on the patch; such a record gives the sapling back at login while the basket still
  needs branches (ours).

## Scenes

- **First experiment** (zep_quest 20, holding the plain origami balloon; 492-540): "Wonderful! I'll take that..."
  continued fades out; three ticks later a copy of Entrana (chunks from 345,416) with the player on (2808,3355), the
  cutscene Auguste (zep_piccard_cutscene 4716) beside them facing south-west, the side tabs closed; a tick later the
  throw and spotanim 880 with the player facing south (2808,3354), the way the balloon floats (the copy's teleport
  resets the facing; issue 6636), the camera (2810,3358,400) looking at (2809,3355,300), the fade in and jingle 116; three
  ticks after that the burning projectile 882 and a slow pan. The talk carries on fourteen ticks after the continue,
  with the cutscene Auguste's head, the player turned east to him (509). "We're doomed." continued fades out; three ticks later the copy is gone, the
  player back where they stood, zep_quest 40 and the balloon taken; the fade in six ticks after that.
- **Second experiment** (zep_quest 40; 566-606): "Commendable..." continued fades out; three ticks later the copy,
  with zep_peasant_1-4 (4724-4727) south-east facing south. They walk west under the balloon tile by tile as
  recorded; the set-off with the player facing south (575); peasant 1 shouts "Burn, stab, burn!", "Destroy the floating thing!" and "We are peasants against science!"
  overhead (578, 586, 590); the projectile 878, the on-fire spotanim 879 on (2808,3349). At 592 zep_quest 60, the
  materials taken, the player shrugs (2113) and says "Well, that went down like a lead balloon."; its continue ends
  the scene as the first, the fade in seven ticks later.
- **The basket** (zep_quest 80, twelve branches on the frame; 1458-1482): on the real map. "Great! Let me just put it
  all together..." continued; two ticks later zep_quest 90, the branches taken and a fade out; five ticks later
  zep_multi_basket 2 (the balloon on the platform, never 1), a cutscene with the player on (2808,3354) and the camera
  from above; three ticks on the jingle and a climb away; the fade out six ticks after that and the cutscene's end
  three ticks later.
- **Broken off** by a teleport, a death or any other move away, a scene ends without its outcome: from that tick on it sends
  no animation, sound, camera or fade, Auguste's paused talk ends with it, and its closing fade-in and held music do not
  follow the player or touch a second experiment begun at once. Ours: no public recording shows one.
- **Music.** The test jingle (116) plays over silence: song 147 with no fades on the same tick (public recording
  bcc1c3e9 ticks 1337, 1398, 2192). After an experiment Entrana's music comes back as the fade in's overlay closes
  (1374, 1427; ours with the usual fades, live without); after the basket nothing brings it back until the next area.
  Taverley's starts as the landing's overlay closes, not on the arrival (bcc1c3e9 ticks 2690 and 2695, 55eb9510 ticks 2194
  and 2198, 0dd7e0e5 ticks 1642 and 1647, 077a870d ticks 12079 and 12086, ff1f4e0f ticks 7361 and 7366). The routes flown
  after the quest land the same way here; their music is not compared.

## Completion

The scroll (bcc1c3e9 tick 2712) shows the bomber cap at size 400 on (76,128), with jingle 152 (quest_complete_1) on the
same tick, the cap in the inventory before the jacket, and the six reward lines.

## The flight (balloon controls)

Every route's screens are the capture's (plugins/world/data/balloon-routes.json): Taverley (the quest's, maps 1-3,
ticks 1640, 2032, 2069), the Grand Tree (7-9), Castle Wars (10-12) and Varrock (13-15). Their occupied cells match
the earlier transcription from the Wiki's images, so every solution and start height stands; some scenery models and
the Grand Tree's waterfalls (zep_waterfall 5157) were wrong.

- One move a tick at most (111 moves a tick apart over the six flights); two clicks in one tick move on two ticks.
- Over Entrana a bail, or a crash (the red rope at take-off, 1653; a cloud on the seventh move, 3025): the controls
  close on black, a tick later the player is on (2809,3355) with the tabs back, the fade in and the message box "You
  bail, but land safely on Entrana.", whose continue clears the overlay.
- Log storage's Preferences offers the three choices less the one set (all three while none is; 1577-1612). The
  quest's first flight asks it itself (the transcript's box and menu) only while none is set, and saves the answer;
  with one set, "Okay." flies by it, asking "Use logs from inventory | Use logs from storage" a tick later only when
  "ask" is set and both can pay (1638-1640, 1996-1997). The storage count is told even when the inventory paid (2001).
- Take-off and landing toggle cutscene_status, gravestone_tli_hide and cutscene_force_sidepanel with the minimap.
- Landing: the tabs, the minimap and the quest's stage (or the route and its XP) a tick after the controls close, but the
  player is held until the overlay closes (`busy`, varbit 12393: bcc1c3e9 ticks 2687-2695, 55eb9510 ticks 2191-2198).
- A death, a teleport or any other move away calls the flight off on that tick, at the controls and on the way down: the
  black screen, the held music and the hold go, the tabs come back, and the player ends where the death or the move takes
  them. What the landing gave a tick after the controls closed (zep_quest 100, or the route and its 2,000 Firemaking XP)
  is kept and never given twice; before that tick nothing is given. A logout on the way down saves the player where the
  flight was taking them with all it gives, unless a death or a teleport has them. Escape, world clicks, the run orb, the
  quick prayers and the side tabs do nothing from take-off until the overlay closes. Ours: no public recording shows an
  interrupted flight.
- Every take-off runs toplevel_mainmodal_background (917) with (0, 0) just before zep_interface opens (1640, 2001,
  2995, 3045, 3355, 3519, 3696): the backdrop behind the controls is solid black, so the world doesn't show round
  them (issue 6636).
- Arrivals: "You arrive safely in Taverley." (2102), "at the Gnome Stronghold." (3149), "at the Crafting Guild."
  (3453), "at Castle Wars." (3640), "in Varrock." (3799).

## After the quest

- Taverley's Auguste: "Yes." opens the balloon map (2218); a station not yet opened, picked away from Entrana, is the
  message box "You can only open new locations from Entrana." (2223). The first Entrana trip is Auguste's "Weapons are
  not allowed on Entrana. I must search you first." and the box "You are quickly searched.", zep_already_searched 1833
  set as it is continued (2241-2246); later trips only send the chat line (2967). Three ticks after that first trip
  lands, zep_multi_piccard is 2: Assistant Stan keeps Taverley's balloon (2253). A player who teleports away from Taverley
  instead has him on the tick they land (rsprox bcc1c3e9 tick 2750, 55eb9510 tick 2243, and the same step of varp 912 in
  0dd7e0e5 tick 1713 and 077a870d tick 12138). Leaving on foot is not recorded.
- Entrana's Auguste explains the enterprise the first time (Auguste page, "Initial dialogue"), zep_return_check 2886
  set as "I have also hired assistants..." is continued (2983); after that his short menu.
- Asked to combine the cap and goggles while either is worn, he says "I can't combine them if you are wearing them." and
  nothing is taken (Wiki transcript).
- His menus have "What motivates you?" (2146-2174), which the Wiki lacks.
- "Do you want to use the balloon?" on Entrana: "Yes." opens the balloon map and "No." is said and ends the talk
  (rsprox.net submission 3225 ticks 17768 and 17779). The page writes both "same as above", so the plugin gives them.
- Fly on Auguste before the quest is done: "You should speak to Auguste first." (277, 2112).

## Dialogue

Imported from osrsreboxed-db (RSPSApp/osrsreboxed-db#138), which adds to both pages from the capture: the "What
motivates you?" option with its five lines, and the hand-in menu's way back in place of the Wiki's "previous": after a
hand-in `without`, the item menu without it (757, 769, 774); after a refusal `same`, the item menu again with the item
just refused included (765).

Auguste's list of materials has one on each line of its box (bcc1c3e9 tick 1463).

A talk ends when a teleport, a death or any other move takes the player out of it: a continue or an option clicked after
that gives nothing, moves nothing on and opens nothing (`enlightenedjourney/Talk.EnlightenedJourney.js`). Ours: no public
recording continues such a line.

The chat heads of 104 lines are the recorded ones (server/plugins/quests/data/enlightened-journey-chatheads.json): the
opening from f25e2442 ticks 21844-21916, the rest of the quest from bcc1c3e9 ticks 1180-2708, Auguste's talks after it
from rsprox.net submission 3225 ticks 17775-17868, looked up by the line's words on its page. The other lines keep the default head.

## Public recordings

All on normal worlds. bcc1c3e9 plays the whole quest and 55eb9510 most of it; the others show parts.

| Recording | Revision | Shows |
| --- | --- | --- |
| [bcc1c3e98acf4e3ebfe2ab5190bfe919](https://rsprox.com/recordings/bcc1c3e98acf4e3ebfe2ab5190bfe919/) | 243 | the whole quest, 1180-2780 |
| [55eb951085de40f1bdfe8a34ded7649e](https://rsprox.com/recordings/55eb951085de40f1bdfe8a34ded7649e/) | 242 | from the materials to the end, 1110-2260 |
| [0dd7e0e5fbf24f18a22b3bb0311fafce](https://rsprox.com/recordings/0dd7e0e5fbf24f18a22b3bb0311fafce/) | 243 | the landing and the completion, 1640-1730 |
| [077a870d54774c10ab03f6426de8bc2b](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/) | 243 | the landing and the completion, 12060-12150 |
| [ff1f4e0fce944221ab9598fbc6456fa5](https://rsprox.com/recordings/ff1f4e0fce944221ab9598fbc6456fa5/) | 242 | the basket, the flight and the completion, 7160-7385 |
| [f25e24421fd04274975bcbc9cc9dfa95](https://rsprox.com/recordings/f25e24421fd04274975bcbc9cc9dfa95/) | 241 | the start, 21840-21925 |
| [881cd386948d45808997ad331d843b1b](https://rsprox.com/recordings/881cd386948d45808997ad331d843b1b/) | 243 | the start, 670-750 |
| [3c2b27edff574d7d80fbd9f9d85d1f32](https://rsprox.com/recordings/3c2b27edff574d7d80fbd9f9d85d1f32/) | 243 | the start, 4000-4080 |
| [36c98a27a4b94de0876a59342c1129e2](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/) | 243 | the start, 6910-6990 |
| [e9dd5383904d442da6cd8707833f5ef2](https://rsprox.com/recordings/e9dd5383904d442da6cd8707833f5ef2/) | 242 | the start, 13885-13965 |
| [rsprox.net 3225](https://rsprox.net/download/3225) | 232 | Auguste's talks after the quest, 16500-17900 |

## Not capture-verified

- The seven other dye colours' message words; the plain balloon's release.
- The sapling's planting, growth and cutting (the capture bought its branches); the 30,000-coin replacement was
  refused for lack of coins and "already have one".
- The cap-and-goggles combination (Auguste page; Wiki: Bomber cap).
- Crashes past Entrana (the sea and the woods sites are calibrated tiles).
- Filling a sack at a sand pit without the quest, and moving sand between a bucket and a sack: the Wiki alone (Sand pit's
  recipe names no quest, Sandbag has the bucket); no public recording read shows either.
- A flight, a scene or a talk broken off by a death, a teleport, another move or a logout: ours, no public recording read
  shows one.

## Recorded differences

- The third completion line, "For all your hard work...", is sent with zep_piccard's head (4715) where the two before
  it use zep_multi_piccard (4728); ours uses the NPC talked to.

## Findings

- **fixed** The balloon diagram closed with the conversation that opened it (playthrough on 4cb30fdc6).
- **fixed** After the last hand-in the talk fell into "Here's the silk."; the hand-in menu went back to the top
  menu; the bomber replacement branch played nothing (dialogue fixes in RSPSApp/osrsreboxed-db#138).
- **fixed** Escape during an experiment dropped the talk whose last line ends the scene, leaving the player held in
  the copy; the chat now stays while a scene plays (self-review).
- **fixed** Old saves at compact stage 1 moved to zep_quest 10, below what they had sent (20) (self-review).
- **fixed** The bail message box left an empty chat open; the quest flight asked the log question every time.
- **fixed** (issue 6636) In both experiments the player kept the way they faced before the copy, so the set-off balloon
  floated away from where it burns; the sapling planted into nothing; willow branches were all six at once from
  Check-health; the flight showed the world round its controls.

## Runs

### 2026-11-23 · agent · claude-opus-5-5

- **Start:** fresh account; 20 QP from five unrelated quests, Firemaking 20, Farming 30, Crafting 36 set, ordinary
  items supplied (papyrus, wool, potatoes, candle, dyes, silk, bowl, sacks, 12 willow branches, logs, tinderbox),
  one `::tele` to Auguste.
- **Route:** every stage by its real interactions: 5, 6, 10, 20, 40, 60, 70, 80 (sandbags one per use), 90 (the
  basket), two bails over Entrana, the recorded 57-move flight to Taverley (100), the reward (200).
- **Result:** 1 QP, 2,000 Crafting, 3,000 Farming, 1,500 Woodcutting and 4,000 Firemaking XP, the bomber cap and
  jacket, once; repeat talk gave nothing; relog and the offline save kept stage 200 and 21 QP. Post-quest: Taverley's
  four options, the balloon map, the trip to Entrana with the search; Entrana's first and second talk.
- **Clips:** second experiment, basket, take-off and bail, Entrana trip: no black screen, camera back on the player.
  The first experiment ran headless (the vision login closed the talk); its end screenshot was clean.
- **Not checked:** the sapling's planting and growth, the replacement purchase, the Quest Helper overlay (the
  planting and the branches are checked by tests since issue 6636).

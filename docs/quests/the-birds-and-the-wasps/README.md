---
quest: The Birds and the Wasps
key: the_birds_and_the_wasps
status: passed-with-issues
tested: 2026-12-15
tester: agent
model: claude-opus-5-5
commit: 54a744e409
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Birds and the Wasps

Checked against the public recording rsprox.com 40b873ba36644ef7809271e7f50db530 (revision 243, 2026-12-08, world 520:
the start at tick 2428, completion at 3665; "pub t" below), one whole run by a player at Hunter 1. Built from the
user's whole-quest capture, which is not public (RSProx capture TheBirdsAndTheWasps, revision 243, local 1002658: the
start at tick 135, completion at 1684, Bea's post-quest menus, shop and dart trades after it). The plugin is
`server/plugins/quests/quests/TheBirdsAndTheWasps.Quest.js`, with its units in
`server/plugins/quests/birdsandthewasps/`. The words are the "The Birds and the Wasps" and "Farmer Bea" transcript
pages, corrected from the same capture in osrsreboxed-db's `capture-sources.json`.

## Stages (varbit 10992 baw, varp 6248)

| Value | Set by (capture tick) |
| --- | --- |
| 5 | Yes. to "Start The Birds and the Wasps quest?", with the start message (t135) |
| 10 | the continue of "I'm sure I can help with that!" (t141) |
| 15 | the bee dealer's "The dealer shoves the box into your hands." (t305) |
| 20 | Bea's "You hand over the box of disgruntled insects." (t701) |
| 25 | inside the wasps cutscene, with the three swarm varbits set to 1 (t772) |
| 30 | the continue of "Reckon the wasps ain't gonna be 'appy 'bout that." (t1116) |
| 35 | inside the birds cutscene (t1175) |
| 40 | the continue of "I've culled some birds and collected 50 of their feathers." (t1508) |
| 45 | inside the killer wasps cutscene, with the three killer swarm varbits set to 1 (t1589) |
| 50 | the continue of "It's certainly a unique farm we've created here." (t1673) |
| 55 | the continue of "Happy to be a part of it!": the scroll, jingle 154 (t1684) |

The quest's other varbits: baw_had_cider 16848 (t158), the talk flags baw_spoken_about_wasps 16849 (t811),
_birds 16851 (t1204) and _darts 16853 (t1610), baw_wasps_caught_notification 16850 (t989), baw_birds_caught
16847 (one a Reset, t1281-t1463) and its notification 16852 (t1463), and the swarms' states 16841-16846 (0
hidden, 1 Catch, 2 furious). They are kept in the persisted `baw:vars` attribute and sent at login.

## Facts the plugin relies on

- **Ids.** Rev 243 reuses old ids: Farmer Bea is 3216 (3217 for stages 0-50, 3218 with Trade and Swap-darts
  at 55), the bee dealer 3219 (3220 for stages 10-15), the crate 26249 (Equipment crate 33152 from baw 21), and
  the killer swarms 5523/8665. The Lumbridge tutors, Hatius Cosaintus and Arthur the Clue Hunter had these ids
  before; the Wiki marks them `hist<id>`, and osrsreboxed-db's refreshed NPC pages index Bea's transcripts at
  3218. In Search of the Myreque no longer claims 26249 as its bridge tree.
- **Spawns.** Bea at 3313,3376 facing east, the bee dealer at 3188,3494 (Grand Exchange east entrance) facing
  west, three wasp swarms (16475-16477), three killer swarms (16478, 16876, 16877) and ten of each buzzard
  multinpc (16878, 16880) where the capture first shows them; their wander radii are ours, from the spread
  each one covered.
- **Heads and animations.** Bea's lines carry her spawn's head (3216), the dealer's his (3219), and each line
  the chat animation live sent with it (`data/lines.json`). "Sounds good to me." is chathap1 (567) on the
  quest's page (t1666) and chatneu1 (588) on Bea's own (t1834).
- **Cider** (t143-158): a message box with the cider, sound 2401, baw_had_cider; the Wiki says it fully
  restores run energy. Without it Bea offers it again on the next talk.
- **The bee box** (34775). Every 35 ticks from the hand-over (t336-t476) it may grow agitated (red line, sound
  12855, the box moved to another slot, Wiki) and stings an owner who leaves it agitated a cycle (red line,
  12856 and 519 20 cycles late, 1 damage). A quiet cycle can move it too, with no line and no sound (pub t2628). The 1 in 3 quiet move rate is a guess. Shake calms an agitated box (green line, 12858, item box) and
  stings otherwise. Destroy asks "Are you sure you want to destroy the Bee box?" with its own note and plays
  12857 (t330-t332); the dealer hands out another, but not while one lies in the bank, a grave or at Death's Office (ours). Ours: a box banked or dropped at stage 15 keeps its clock and
  agitates again once it is back (no recording banks it).
- **The farm gate** (33155/33156 at 3304,3369-3370): Open puts the gap 33157 on both tiles and swings the
  leaves onto 3303,3370 and 3302,3370 a quarter turn, gate_open 67 and gate_close 66 60 cycles late, the
  player steps across, and it shuts two ticks later (t674-t678).
- **Cutscenes** play in a 10x10-chunk copy of the farm (source chunk 408,416): wasps t733-t781, birds
  t1122-t1184, killer wasps t1512-t1597. Each segment starts when the line before it is continued; camera,
  actors, walks, runs, animations and sounds are at the recorded ticks (`data/scenes.json`). They end with the
  player at 3314,3376 facing Bea, the camera reset and the scene varbits off; the rest of the talk plays
  outside. The farm fades in two ticks after the way back and Bea goes on two ticks later (pub t2738-t2742,
  t3093-t3097, t3590-t3594; five, five and four ticks to the fade in the capture). A scene holds the area sounds at the
  player's own volume (varp 5589 as 872: 25 at pub t2702). A click while a scene line is up ends the scene as the capture's first try did (t714-t723): the line
  goes behind a fade and an empty chatbox, two ticks later the player is back at 3314,3376 with the cutscene
  state off, the fade lifts four ticks after that, and Bea offers the scene again. A logout inside a copy saves
  the player at the same tile with the stage unchanged. Each exit also runs cam_forceangle(240, 0), the camera
  facing north (t717, t774, t1177, t1591). The side tabs close when each scene opens and come back when it
  ends (t710, t736, t1124, t1514; t717, t774, t1177, t1591). A scene line lost any other way (the run orb, a
  widget click) ends the scene the same way, as live's dialog abort (t715). A death inside a scene leaves the
  player at their respawn point, not the farm. Before the copy opens, between the lines and on the way back clicks
  do nothing (pub t3592 for a sting on a feather), and a player killed or moved then is not taken along (ours).
- **Talks, menus and boxes** end with their player (`Guard.BirdsAndTheWasps.js`): dead, moved, teleporting or in a
  forced move, or with another chat or window opened over them, nothing goes on from what is still open (ours).
- **The crate** (t848-t865): Take-from asks "What would you like to take?"; each pick hands its item with
  pick2 (2582) and an item box, Take everything all three. A full inventory gets the transcript's line.
- **Wasps** (t909-t989): Catch follows the swarm; every tick next to it they throw the net (seq 6606). The low
  endpoint (CATCH_LOW = 127) fits one Hunter 1 sample of 50 catches in 100 throws (pub t2845-t2987).
  Levels 2-99 (certain at 99) and all killer wasp rates are guesses. A throw that catches gives a sting,
  two on the second throw after the swarm stops (once a stop, t934-t2065; not for a swarm still from the start,
  t2086); 1.5 Hunter XP a sting (shown as 1, 2, 1, 2; killer wasps 2.5, Wiki). The swarm sounds (818 or
  819) with a Catch's first sting and then with the first at least 11 throws after its last sound (pub t2866-t2941). It
  becomes
  enraged after a while (varbit 2, sound 12856, a message box); the enraging throw still catches one sting, and
  can be a Catch's first throw (t1021, t1035, t1045, t1059, t2075). One throw a tick, however often Catch is
  clicked (114 throws, never two in a tick). Spray or the repellent calms it (sound 1277),
  and the repellent is kept (t1021-t1067). The 50th sting while Bea waits sets the notification and the
  player's line (t989).
- **The insect net** needs no Hunter level to wield (Wiki, Insect net: no requirement; the quest has none).
  `item-gameplay.json` had 15 Hunter on it, an old parse of "requires 17 Hunter to obtain" style prose; the
  magic insect net's 17 looks like the same mistake and is left for its own change.
- **Examines** come from osrsreboxed-db's regenerated NPC examine dump: the bee dealer's is live's (t261), Bea's,
  the swarms' and the buzzards' the Wiki's.
- **The stings and feathers are shown, not taken** (t1093, t1484): they make the darts later.
- **Snares.** Bea hands two to a player with none, one to a player with one (Wiki).
- **Honey buzzards** are bird-snare creatures (Hunter level 1, 34 XP, bones and 8-15 brown feathers); black
  ones need 17 (87.4 XP, 10-24 black feathers, Wiki). A snare catches the form its owner sees. Each catch at
  stage 35 adds to baw_birds_caught; the fifth with 50 brown feathers sets the notification and the line.
- **Darts.** A sting on any feather makes up to ten (t1644-t1647): seq 15176 (15177 killer), 0.5 Fletching XP
  a wasp dart and 2.5 a killer one, "You finish making N darts.". Before Bea asks, the Wiki's refusal in a box showing the brown feather and the wasp sting; Inspect is an
  item box with the dart (Wiki). A feather
  on a made dart gets live's "Nothing interesting happens." (t2106).
- **Completion** (t1684): jingle 154, 1 Quest Point, 1,000 Hunter and 250 Fletching XP, "Ability to hunt wasps and honey
  buzzards", "Ability to fletch wasp darts", the insect net on the scroll at zoom 400 on 78,128 (pub t3665). The darts are not taken.
- **After the quest.** Bea's main menu (t1699); her looped menus leave out the option just played and ask
  "Can I trade in my darts?" (t1705, t1735, t1810, t1836); the hunting tips loop leaves out the tip heard
  (t1792, t1803). 35 wasp darts or 20 killer darts buy one supply bag. Trade opens Bea's Hunting Gear
  (shop 1500, t1691). Bea's supplies opens into one roll of the Wiki's table in the sack's slot (t1916).
  Swap-darts plays her darts answer; with no main menu behind it, the talk ends after the trade or No.

## Not capture-verified

From the Wiki and the cache: the refusals without a net, a hat or room, and without repellent to spray, each a
message box as the transcript marks it; the level gates (12 Hunter for killer
wasps, 15 Fletching for killer darts, with our wording); the enrage chance (ours, 1 in 16 a catch); the bee
box's agitation chance (ours, 1 in 2 a cycle); the bird snares' catch rates; Swap-darts (goes straight to the
darts answer); the journal at stages 20, 30, 40, 50 and after completion; a full inventory at every hand-out;
a full inventory when Bea hands over a supply bag (ours: the bag goes to the floor, as every quest hand-out
does). Scape Hunter's unlock line (t710) belonged to the recording's account: the cache marks the
track as unlocked automatically.

### Remaining packet differences

- The scenes set busy (varbit 12393) from the first fade through the return. Live also holds it across
  conversations and the reward scroll. Script 4871 at start and completion (pub t2428, t3665) is absent.
- Scenes omit hidelocops and script 5931 [989, 0] (pub t2702, t2738, t2740). The shared fade closes
  overlay 174 three ticks after fade-in instead of two (pub t2742, t3097, t3594). Song 207 uses the
  default fade-out speed and fade-in delay of 60 each even for killer wasps (both zero at pub t3525).
- At completion (pub t3665), live sends varp 456 to -50 then 0. Disease sends only 0 if diseased.
  Bleed sends no such varp. Script 5931 [4499, 0] is absent and script 2524 replaces 917 [-1, -1].

## Findings

- **fixed** Bea's Talk-to played the Ranged combat tutor: the dialogue index still listed the tutors under the
  ids rev 243 gave Bea. Fixed in osrsreboxed-db by refreshing their NPC pages.
- **fixed** Bea's crate went to In Search of the Myreque's bridge tree (its old id 26249).

## Runs

### 2026-12-15 · agent · claude-opus-5-5

- **Start:** fresh account, every skill 1, placed beside Bea with `::tele` (the only teleport); Quest Helper was
  not available on the worktree (bridge not built), so the Wiki quick guide.
- **Route:** Bea, the farm gate both ways, the bee dealer at the Grand Exchange on foot, the bee box (Shake,
  agitation, Destroy and a new box), three cutscenes, the crate, wasps (Catch, enrage, Spray, repellent), bird
  snares on honey buzzards, darts, the hand-in, then Talk-to/Trade/Swap-darts, killer wasps and a black buzzard.
- **Result:** stages 0, 5, 10 ... 55 in order; 1 QP, +1,000 Hunter and +250 Fletching once; stage, varbits and
  inventory survived five server restarts and a relog.
- **Found and fixed:** the insect net asked for 15 Hunter (the run used `::setlevel hunter 15` to go on), so the
  run is not a natural pass; Swap-darts looped its Yes/No; generic examines; no line for a feather on a dart; no
  cam_forceangle at the scene exits.
- **Not checked:** the cutscenes' look. The headless WebGL vision client showed only flat grass inside the copy,
  though the camera packets match live's (tested); fades and the exits looked right.

<!--
No local paths, raw logs or account passwords: cite issues, PRs and recording ids instead.
-->

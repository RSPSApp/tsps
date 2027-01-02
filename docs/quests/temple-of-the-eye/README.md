---
quest: Temple of the Eye
key: temple_of_the_eye
status: passed-with-issues
tested: 2026-12-01
tester: agent
model: claude-sonnet-5-5
commit: dc84bb636
cache: osrs-242_2026-11-03
start: fresh account, Rune Mysteries and Enter the Abyss completed by command, master skills
travel: travel_to
---

# Temple of the Eye

Played start to finish on 30 November 2026 against RSProx 105707, 105815, 106125, 106181 (rev 242,
five full playthroughs with 1693; the first four had not been audited before). Scene timing and
looks were checked against the recordings, not against a live client side by side. 105707, 105815,
106125 and 106181 are local recordings, not on rsprox.net.

## Findings

Newest first.

- **fixed** 488 of the 527 recorded lines of the quest's talks had another chat head than live, most of them the plain 589. They now have the
  recorded one: [chat heads](chat-heads.md) has the recordings, the three lines they disagree on and what is not recorded.
- **fixed** With a full inventory the Rift tutorial lost items ([#10361](https://github.com/RSPSApp/tsps/issues/10361)).
  The workbench used up a fragment without room for its essence; it now stops with the minigame bench's box, "Your
  inventory is too full to hold any more essence.", and sound 2277 (rsprox.net 566, t761 and t1006, and 1840, t455 and
  t546; both rev 227, Leagues V). The last fragment needs no free slot (566, t1259-1261). An altar gave the runes and lost
  the stone; ours, as no recording was found: without room for all it gives it now refuses, with nothing spent. With
  Rune-picking on, its runes go into a rune pouch that holds them (Wiki: Rune pouch). A death ends the work at the bench
  and at the rock (ours).
- **fixed** Escape or a world click during the vision left the player in its copy, locked, tinted
  and with the side tabs closed; every cutscene now keeps them while its chat is up
  ([#7107](https://github.com/RSPSApp/tsps/pull/7107) review).

Fixed from the rev 242 recordings (30 November 2026):

- **fixed** Closing Persten's copy conversation at tote 50 or 55 left no way to reach 60.
- **fixed** The riddle card opened as the talk started, setting tote 70/75/80 and the seen bits early.
  It now opens when the apprentice shows it.
- **fixed** The one-time teleports had no cast, animation, sound or delay, and landed on one tile
  (the tower one inside the door). Both now play as captured and land in the captured areas.
- **fixed** No object or statement boxes, quest sounds, fireworks, empty bucket, start menu title,
  or automatic Dark Mage conversation after the energy puzzle; "reading" the incantation used
  made-up text.
- **fixed** Stages 15, 25, 35, 60, 90 and 105/110 now move on the captured lines (tote stays 105
  through the vision).
- **fixed** No screen fades, side tabs left open, and wrong music through the temple scenes. The
  incantation now plays in its own copy of the basement, and "Jas!" returns the player to the
  markings.
- **fixed** The abyssal rift never appeared. Persten walked into it instead of being dragged, the
  rumble had no debris, creatures did not come out or die, and the closing beam and rift closing
  were missing.
- **fixed** Rift tutorial: live's tutorial varbit 13759 and its guardian/workbench/barrier bits,
  portals opening and closing on the captured lines, hint arrows, rift guardians rising on the
  pile and walking out, the barrier's health bar with captured damage and heals, the creature
  cast rebuilt after each altar trip, 1-3 fragments per mine, and six missing item boxes.
- **fixed** Completion jingle, scroll model and reward lines; basement portal sound.

Open:

- **open** Quest-time Runecraft XP stays at the Wiki's 4,210. The four rev 242 recordings give only
  3,880 (nothing for placing or assembling cells); 1693 (rev 226) gave the full 4,210. rsprox.com bf3f07c4 (rev 242,
  t6874-7341) and 11abcd97 (rev 243, t6778-7329) give 3,880 too.
- **open** Sedridor's last words to a player who already owns an essence pouch (1693, t8883) are not in the transcript, and the Dark
  Mage's menu had no "I need your help with something." in bf3f07c4 (t4668) where 1693 (t4009) had it; why is unknown.
- **open** The tutorial fight's damage rolls use the ranges seen, not a known formula; the altars
  keep their own music; two locs live adds (the arrival's southern portal, one along y=5680
  while exploring) are not placed.
- **open** `npc-dialogues.json`: Persten's "Yes." teleport menu has an empty branch, and one line
  reads "accidently" where live says "accidentally" (dumper fixes).

### Earlier findings

Fixed for #1814:

- A second Mage of Zamorak (the quest spawned 2580 beside the world's 3229).
- Using the amulet or incantation on an NPC opened its menu instead of the amulet talk.
- Persten stood on a basement bed from stage 60. She's at the oasis until 85, then 3105,9570 (11458).
- Traiborn's answer is typed (capture 4376, a count dialog); wrong numbers keep the riddle.
- The vision, the rift and the closing scenes pointed the camera at template coordinates while the
  player stood in the minigame's temple: a blue void with Persten's chathead. Speakers now use the
  captured heads (11451, 11452, 11455).
- Two Great Guardians and the minigame's Tamara and Cordelia in the tutorial.
- Barrier, tile, opened Guardians, rift guardians and their fight, hint arrows, ground chisel and
  pickaxe. Mining repeats, the workbench takes a tick an essence, altars craft all essence at once.
- 4,210 Runecraft XP in the captured parts, not per click. The talisman is used up, and the quest's
  items stay behind at the end.
- The chant's op-less portal (43767) outlived its scene and covered the basement's Enter portal
  (43765, tote above 90), which nothing handled either.

For #1858, queued Continues could reach the incantation's overhead chant before its newly spawned
cast entered native NPC sync, closing the dialogue while leaving stage 90 and cutscene controls
active. The scene now holds for one sync tick before starting its unchanged transcript.

Holding Space through the chant still froze the scene: "Alright, with me!" stays in the chatbox
while the chant waits on its timer, and a Continue on it ended the chain under that timer. Native
Continues no longer advance a step that moves itself on (an overhead line, a held line, `Scenes.hold`),
which covers every transcript cutscene, not just this one.

For #1906, the temple scenes are real private instances instead of the shared cache template squares.
The untouched temple, the Stone of Jas vision and the tutorial's arena each get their own
`TemplatedInstanceArea`, so the vision is the stone in a void and no copy can see another. Nothing
stands on the template map any more, so the quest, the vision, the tutorial and the minigame cannot
see one another, and random events (which skip private areas) cannot interrupt the scenes. The camera
and every owner-only NPC/loc are mapped through the active copy. Switching to the vision, to the
tutorial and back for the closing scene, relog recovery, and the altar trips now enter the correct
copy; `::tele`/logout during them recovers at the matching start tile.

- Persten calling the player back ends the vision on that line: the player returns to the temple
  markings and the camera resets instead of staying in the vision.
- The tutorial's first Felix explanation is tracked separately from its short repeat, so a save
  parked on his step hears the weak-cell explanation once rather than "take one to Tamara".
- The exploration apprentices' repeat keys map to their real transcript variants; Felix's
  `<name>-again` shortcut does not exist, which used to fall through to the generic shop page.
- Tutorial arrows sit over the middle of multi-tile locs (the large guardian remains, the piles,
  the workbench, the cell tables); after Felix explains the workbench the arrow moves there.
- At the Mind-altar step, Tamara replaces a weak cell the player never made as well as a lost
  catalytic stone, so skipping the uncharged cell no longer softlocks the barrier.
- Persten is pulled into the rift on the "dragged into the rift" action, and the creatures appear
  when the transcript says they do.

For #1978, the vision plays its opening like capture 1693 (ticks 4609-4633). The chatbox is held
on arrival; 11 ticks later the player walks seven tiles south to the Mysterious Stone (2400,5731)
while the camera slowly pans to it (2403,5728), and the voices start 24 ticks after arrival. Before,
the voices started at once, the player never moved, and the pan ran on "And with you, Zachariah",
which carried the camera away from the player. Live returns the player to the temple on "Jas!"
(level 1 of the vision's build area); here it is still on Persten's "[player name]?".

For [#2405](https://github.com/RSPSApp/tsps/issues/2405), altar returns rebuild the full
owned tutorial cast, rather than only the barrier and fighting guardians. Mind, Water and the
Water-talisman return keep one Cordelia, Felix, Tamara and Great Guardian each.

The arrival and tutorial copies now use the sparse raw palettes from recording 1693, including
the southern portal scenery, water borders, upper planes and intentional empty chunks. All nine
recorded rebuild windows match (6,084 packed entries). The extra scenery does not enlarge the
original playable boundary. Arrival follows raw ticks 4468–4544: four portal effects and walks,
first speech at +33, the held +24 camera pan, and Tamara's animation 725 / graphic 2068 at height92.
The invisible camera actor716 and a temporary21-tile NPC view allow all four actors to appear at
their recorded positions. Normal completion, Escape, replacement dialogue/bank/private scene and
logout restore the prior appearance/view and release this scene's movement/camera controls.
The closing Guardian faces source2399,5680 (north toward the rift), and Felix takes his recorded
three west steps. Internal stages, rewards and the untouched vision sequence are unchanged.

### Reproducing the sparse palettes

The exporter consumes the decompressed public recording, pins its SHA256 to
`4c73333dd216fc72d43b682c487d2c0e14d61902fd7f13bd4e13606640d58d19`, and exports only
chunk templates, view centers/offsets and hashes. It does not export account or player data.
With the RSProx1.0.5 launcher jars installed, run from the repository root using the JDK required
by those jars (verified with JDK17.0.21):

```sh
curl -L https://rsprox.net/download/1693 -o /tmp/temple1693.gz
gzip -dc /tmp/temple1693.gz > /tmp/temple1693.bin
java -cp "$HOME/.rsprox/launcher/repository/*" server/scripts/ExtractTempleOfTheEyeScenes.java /tmp/temple1693.bin server/plugins/quests/data/temple-of-the-eye-templates.json
```

Two independent exports are byte-identical to the checked-in asset. The regression reconstructs
each raw13×13×4 window from the actual instance and checks its packed-entry hash, including holes.
All captured rotations are zero; coordinates come from the raw models, avoiding the rotated-point
normalization defect found in RSProx1.0.5 during the Below Ice Mountain audit.

Known gaps recorded then (the tutorial fight, the beam's map anims, stage 25 timing) are covered by
the 30 November findings above. Still open from that list: no recording loses tutorial items, so
the recovery lines for lost altar items are ours.

## Runs

- **2026-12-01, agent MCP, Escape check (#7107 review):** a new account set to tote 90 by command
  plays the incantation, arrival, vision and rift, sending the client's close during each. The
  line, the scene and its movement lock stay; control returns in the tutorial. The closing scene's
  Escape is covered by the same guard and was not pressed live.

- **2026-11-30, agent MCP, fresh account:** placed outside Persten with `::tele` (the only
  teleport command); `travel_to`, a Lumbridge Teleport out of the Abyss and the Al Kharid toll
  gate for travel. Every stage 0 to 130 by real clicks: the amulet, tea, teleport, energy puzzle,
  Persten's conversation closed twice and resumed, both teleports, the three riddles and answer
  11, the incantation, temple arrival, apprentices, vision, rift scene, the whole tutorial
  (relogged mid-tutorial before the Mind altar), the closing scene and completion. Rewards: 1
  quest point, 9,210 Runecraft XP, a medium pouch. Relog, Sedridor's repeat dialogue and the
  basement portal to the minigame lobby checked. Three faults found in this run were fixed and
  covered by the focused tests: the Mind portal not opening after Tamara's line, the first
  guardian-made bit set a step early, and Persten asking after the amulet she had just taken.
  Quest Helper was not run (bridge not built).


- **2026-11-04, #2405, own slot5 native MCP and GPU browser:** declared saved checkpoints
  for stage90 arrival, stage115/progress30 before Mind, and progress70 before the third power-up;
  master skills, prerequisites and supplied tutorial materials are setup, not a fresh quest run.
  Real NPC/object packets and Continues play arrival through stage100, the locator effect and
  restored normal player appearance. Before, the arrival camera faced a black missing scene;
  after, the portal, sea-floor props, all four walking actors and locator animation are visible.
  The same tutorial account places its returned weak cell, performs the first and second power-ups,
  assembles the medium guardian, and enters/crafts/returns through Mind and both Water routes.
  Each return has exactly one of the four tutorial actors. Closing before/after GPU clips show the
  Guardian turned toward the rift and Felix's corrected position. Evidence is preserved outside
  the worktree in the dated bug-loop2405 run directory.
  `tests/temple-of-the-eye-named-dispatch.test.cjs`:33 passes, including actual Player,
  AreaManager/NPC processing, native local sync, all nine palettes and interruption ownership.
  Connected dialogue suites:201 passes. This verifies the three follow-up reports; it does not
  claim packet-for-packet parity for the entire quest or repair the older known gaps below.

- **2026-11-03, #1978 vision walk, real web client + MCP:** stage 100 by command, the three
  apprentices and Persten by real clicks, chatbox Continues clicked in the browser client. Before
  the fix the player stood at 2400,5738 while the camera panned to the stone on the second voice
  line. After it, the player waits 10 ticks, walks 2400,5738 to 2400,5731 one tile a tick and is
  beside the stone in frame when "Saradomin be with you." opens on tick 24; every voice line, the
  return to the temple and the rift transcript continued. The reported freeze did not reproduce
  on main before the fix: Continue clicks on the real link advanced the vision (missed clicks just
  above the link look like a freeze). The rest of the quest was not replayed.
- **2026-11-02, #1906 instances and tutorial fixes:** offline native checkpoints take the quest
  from stage 90 through the temple instance, the vision return, the tutorial instance, the third
  power-up back in the temple and the tower exit; the Felix repeat, weak-cell replacement and
  workbench-arrow regressions are covered by
  `tests/temple-of-the-eye-named-dispatch.test.cjs`. Web-client screenshots of stage 100 and
  stage 115 show the private temple and tutorial copies with no other copy in view. The vision,
  rift, closing-scene camera tracks and the in-client arrow positions were not re-captured.
- **2026-11-02, offline native checkpoint (stage 85), held Space:** the same harness sends a
  Continue on the open chatbox every tick the chant waits. Stage 100, four chants, one portal and
  restored controls; with the guard removed it stays at stage 90. In the web client (browser pane),
  key-repeated Space didn't freeze it even without the guard: the client sends one Continue per
  chatbox until that widget is rebuilt, so the window the report hit wasn't reached live.
- **2026-11-02, offline native checkpoints (stages 85 and 90):** real Player, ClientConnection,
  quest/dialogue dispatch, NPC spawning and local sync. Paced and same-tick queued Continues reach
  stage 100; the four actors chant, the portal opens, and controls return. Bank/dialogue replacement
  releases the old controls and leaves stage 90 retryable; a new private scene keeps its controls.
  Logout cancels the deferred start. This is not a fresh quest or live browser playthrough.

- **2026-11-01, MCP (partial natural run):** stage 0 to 130 by real clicks, travel by `::tele`. The
  amulet talk, the wrong and right riddle answers, the declined incantation, the vision and rift
  scenes (actors and tiles), every tutorial step, 4,210 + 5,000 Runecraft XP once, and the basement
  portal into the lobby. Not checked: relog mid-scene.
- **2026-11-01, real web client:** vision (Stone of Jas, silhouette heads, Persten's return), rift
  scene with creatures and Persten falling, the Great Guardian rising, tutorial barrier, walking
  rift guardians, HUD, closing scene, completion scroll, and "Enter Portal" on the basement portal.
  Screenshots only, so timing and sound weren't judged.

Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1175](https://github.com/RSPSApp/tsps/pull/1175).

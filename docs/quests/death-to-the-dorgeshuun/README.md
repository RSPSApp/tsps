---
quest: Death to the Dorgeshuun
key: death_to_the_dorgeshuun
status: passed
tested: 2026-12-13
tester: agent
model: claude-opus-5-5
commit: f715198d78
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Death to the Dorgeshuun

The quest follows two local recordings of one whole playthrough (revision 243, supplied by the contributor
in two parts), with the Wiki's quest page, Quick guide and transcript for the branches that player did not take. It is
played out in full: Zanik follows as a real follower, the five storeroom guards are got past, Juna's twenty tears are
collected, and the mill has its dwarf, crate, fight, machine and tunnel.

## Findings

- **fixed** The whole quest replayed against the recordings. What each part now does, and what is ours:
  - **Stages:** varbit 2258 runs as recorded, 0 to 13. The server's own stages 0-14 stand, so older saves load where they
    were; a save made in the storerooms at stage 5 comes back beside the trapdoor.
  - **Zanik** is a follower (varps 447 and 448) who walks, climbs and can be called from the worn tab, takes the pet's
    place (a pet cannot be dropped while she is with the player) and waits in the castle cellar when asked to.
  - **The storerooms before the capture** are the player's own copy. Guard 1 turns his back when spoken to from the far
    side, guard 2 is spoken to through his door, guard 3 is shot on "Now!" only while he walks away, guard 4 is led
    past Zanik, guard 5 is approached from the other side with Zanik told to wait. Being seen ends in the cell, with
    every guard back (Wiki). Ours: how far guards 2 and 4 see; a moment's grace on guard 2's tile, as the door lands
    the player on it; and Zanik following as far as the west corridor when the player comes back down with two dead.
    For guard 4 the Wiki page says not to tell Zanik to wait and its Quick guide says to; both work.
  - **Tears:** the collecting is Juna's own cave with twenty tears to fill, hands empty, and then the revival scene.
  - **The mill:** Zanik goes in the crate, which is put down nine tiles from the trapdoor, on arming oneself or on death.
    The trapdoor is shut until then. Ours: its line "The trapdoor is locked.", as no source shows it tried early.
  - **The fight:** one guard takes on Zanik. Sigmund swings twice, then leaves the player to the other two until all
    three are dead, and three ticks later prays against Zanik's bolts. His prayers change his icon and words only
    (Wiki: they "do not work"). At 1 Hitpoint his ring of life takes him. Ours: he answers a player who attacks him
    first, and any guards left go with him.
  - **Back in the cellar after a death** follows two public recordings of the whole quest (revision 243, normal worlds:
    rsprox.com `1b129b1ce3e843878fbbef7a854ec8f8` ticks 7673-7805 and `3501e226db054b27b1dcbb7a6652c65d` ticks
    4787-4968). All three guards are back and varbit 2283 starts again at 0. Zanik greets the player; Sigmund does not
    speak and stays where he is until he is hit. A guard goes for the player within ten tiles. Zanik follows the player
    and shoots, every four ticks, the guard who has come within two tiles of them, from five tiles or nearer (the
    farthest recorded: world 473 at 6106, 7698 and 7702, world 512 at 2482). A tick later he turns to her, going no
    further than the player's side, and then back to the player: 3 and 2 ticks after the shot for the two guards who were
    still two tiles from the player, 11, 13, 13 and 14 for those already beside them (ours: 3 and 13; what decides the tick
    on live is not known). With the guards dead she walks up to Sigmund by herself and shoots him from three tiles, and he
    prays on that tick, with area sound 2677. Ours: she walks after a player who
    has outrun her (the engine ends a follow past 15 tiles), the others walk through her (the corridor is one tile wide, and
    she would keep them from a player who ran back past her), a death with all three guards dead brings them back too (the
    recorded ones follow one and two), and the guards stand still until they see the player, where live's wander. After the ladder
    or a logout the dead guards stay dead and Sigmund confronts the player again: main's fight, kept because no source
    settles that return. Searched on rsprox.com and rsprox.net: NPCs 990, 991, 994, 995 and 4511, varbit 2283. Of the three
    recordings found (the two above and world 512's `a3ea7b13567246248821e3962dc67445`), none goes back that way. Wiki pages
    read: the transcript (oldid 15399471), which has only Zanik's line for going back in and so hints that he is silent then
    too, and the quest page (oldid 15445042) with its Changes, which say nothing of it; there is no Strategies page.
    The quest page also notes that who leaves at once cannot go back down until a new login; ours lets them.
  - **The Lost Tribe's** varbit 532 goes from 11 to 12 on completion, which opens the mill route from Kazgar and Mistag.
  - **Pace:** one stretch of black screen in the mark's scene is shorter than recorded. The mill workers' loop and the
    distances that no source gives are ours.
  Test: `qh728-q018`, `ham-storeroom`, `dorgeshuun-optional-tour`, `death-to-the-dorgeshuun-fight-recorded`,
  `death-to-the-dorgeshuun-fight-after-return`.
- **fixed (source and test level; played with a real player and native clicks in a probe)** The quest runs on the
  re-imported transcript (osrsreboxed-db, Wiki revision 15399471): `npc-dialogues.json` and `npc-dialogue-index.json`
  differ from the previous import only in this page's record and its 29 index entries. The nine lines the units once
  wrote themselves are the page's own now: Zanik after the trapdoor is found
  (`ham-infiltrators-talking-to-zanik-after-finding-the-trapdoor`), Johanhus's "We've got to get them before they get
  us!", Captain Harlan's lines (`a-tour-of-lumbridge-captain-harlan`), the shop keeper again
  (`a-tour-of-lumbridge-shop-keeper-assistant-talking-to-the-shop-keeper-or-assistant-again`), Zanik on her mark
  (condition `0-vhLZ` and its action `SVg6XS`, which start the story) and the arrival in the mill cellar
  (`showdown-with-sigmund-arriving-in-the-water-mill-cellar`). New on the page and wired:
  - Zanik in the base after talking to one of the guard and Johanhus
    (`ham-infiltrators-talking-to-zanik-after-talking-to-some-of-the-hams`). Ours: either one counts as "some", as the
    page does not say which.
  - Going back down to the mill cellar after Sigmund is beaten and before the machine is smashed
    (`showdown-with-sigmund-leaving-and-returning-to-the-water-mill-cellar-before-smashing-the-machine`).
  - Father Aereck's "How did the godwars end?" (`8bBkLB`), in place of "What happened in the wars?" right after the
    wars, and his menu again without the option just picked, as recording 930057 draws it.
  - Mistag's two openings, before and after Zanik has been outside (`py1QOp`, `gheykV`; she has been once she has seen
    the sun), and the border guard's two, by Prince Ali Rescue (`krNkz6`, `e_g1tj`).
  - The H.A.M. guard or member after the capture: the page's "H.A.M. Guard/Member" speaks as the NPC talked to, and its
    robes condition is now `BcYbI0`.
  - Old saves: the quest saves only its stage and bits, never a conversation, so a save made at any stage talks on.
  Test: `qh728-q018` (every variant, line and option the units name is on the page), `dorgeshuun-optional-tour`.
- **fixed (source and test level, not played in game)** Optional Lumbridge tour stops. Fred the Farmer, the
  candle seller and the Al Kharid border guards (npcs 4287, 4288) now play their Wiki transcript pages once
  Zanik follows the player, like Millie, Father Urhney and Gee/Donie; they give no tour progress. Source: the
  Wiki "Death to the Dorgeshuun" transcript. Recording 930057 (revision 243) has the tour, with the tutors, the Cook,
  Hans, the Lumbridge Guide, Father Aereck, Bob, Gee and Donie and the shops, but not Fred, the candle seller, Millie,
  Father Urhney or the border guards. Test:
  `server/tests/dorgeshuun-optional-tour.test.cjs`. The border guard stop is reached by Talk-to on the guard only: its page opens on the player's line ("Can we come through this gate?"), so the live trigger is probably the toll gate, whose click still plays the ordinary toll dialogue here (AlKharidGate.plugin.js); that trigger is inference.
- **fixed (source and test level; played with a real player and native clicks in a probe)** Lumbridge's tutors on the
  tour. The page names today's tutors, and all six answer Zanik: Cadmus, Wilfred, Captain Harlan, Feoras, Monlum and
  Finlay (`a-tour-of-lumbridge-<name>`, or `-woodsman-tutor` for Wilfred). The Cook and the Lumbridge Guide are taken the
  same way. Zanik's part is the page's, up to the NPC's menu; then the NPC's own talk carries on from their menu, as in
  recording 930057 (Captain Harlan's menu there is his own: "If you lead the Lumbridge Guard, where are the other
  guards?", "Could you give me some combat advice?", and so on). The page gives most of these menus' options no answer,
  and the NPC's own page has them.
- **fixed** The NPCs' own pages were older than the recording. osrsreboxed-db now reads Transcript:Cadmus,
  Transcript:Wilfred, Transcript:Captain Harlan, Transcript:Cook (Lumbridge) and Transcript:Lumbridge Guide, so after
  Zanik's lines Cadmus, Wilfred, the Cook and the Guide go on with their live menus. Captain Harlan's menu comes from
  Mudfoot's Big Adventure, which owns his talk (`captain-harlan:menu`), not from his transcript.
- **open** Feoras's own page is still the Smithing apprentice's (no menu, plays whole), and Monlum's and Finlay's are
  the Mining and Fishing tutors'. These go once osrsreboxed-db reads those pages again.
- **fixed** The cellar trapdoor landed in the wall beside the ladder; it now lands on the walkable store-room tile (2568, 5185). A second Zanik stood in the cellar once the follower took over (NPC 4507 resolves through varbit 2264, now cleared after the start stage). Both wall cracks (15731 at 2569, 5190/5194) and the four lock-pick doors (15759, 23 Thieving; Open says "The door is locked.") cross to the far side of their wall edge. [Quick guide](https://oldschool.runescape.wiki/w/Death_to_the_Dorgeshuun/Quick_guide). Fixed in #3796.
- **fixed (source and test level, not played in game in this pass)** The goblin tour stop now fires by walking into the
  goblin field east of Lumbridge, as the Quick guide says ("Walk near a goblin. Zanik will talk to one"); the
  owner-only talkable goblin (11338) placed beside the player is gone. Source: Wiki Quick guide and the
  `a-tour-of-lumbridge-walking-near-the-goblins-in-the-forest` transcript. Test: `qh728-q018`.
- **fixed (source and test level, not played in game in this pass)** Zanik is brought back when the engine drops her
  follow on a plane change or a long teleport; the per-tick leash leaves another follower in varp 447 alone and does
  not drag her into an instance. Test: `qh728-q018`.
- **fixed (trapdoor, cracks and patrols played in game)** The H.A.M. storerooms after the capture. From the quest's
  internal stage 6 (Ours: the stage of the capture, as the Wiki's "progressed at least halfway" names no step and the
  transcript puts the storeroom guards' dialogue after the capture) Pick-lock on the hidden trapdoor opens it for a
  player with 23 Thieving every time, with only "You pick the lock on the trapdoor." and a crouch, and a separate
  Climb-down takes them down, as a 2023 video shows (https://www.youtube.com/watch?v=m8FpSbzquxo at 1:20-1:23).
  Bandit-HaxUnit's local rsprox recording 1000109 (revision 225) times it: the crouch (`human_openchest`) on the
  click, then a tick later the line as a game message, sound 2402 and the open trapdoor, with no XP (ticks 81-82);
  Climb-down moves the player with no line (tick 86). Ours: the sure pick, as the one recorded pick succeeds and no
  source gives this trapdoor's chance. Open sends one game message, "You try to open the trap door.<br>This trapdoor
  seems totally locked.", with sound 2402, on the tick after the player arrives (1000109, tick 76). The trapdoor is
  the cache multiloc shown per player through varbit 2270: 1 once found (captured at 1 for completed players), 2 open
  for the player who picked it until they climb down (Ours: a login shows it shut).
  The ladder (15747) climbs back up beside it with the hideout
  ladder's captured line, and the cracks work after the capture too: "You squeeze through." on the click and across a
  tick later with the cache's `dttd_player_through_crack` (2023 video at 2:46). The five guards (4522-4526) are
  pickpocketed at 20 Thieving for the Wiki's table with its four keys, with the videos' lines ("You pick the HAM
  guard's pocket.", "You steal a bronze key!"). Each patrols its own corridor from its spawn tile, a tile a tick and
  five ticks on each end tile (2021 video at 1:48-10:36). A patrolling guard warns ("Hey! Get away from that door!")
  and attacks a player who tries a door in its line of sight (2021 video at 1:54); the engine's leash holds (a guard
  lets go of a player more than eight tiles from its spawn), so a guard that sees a try that far from its spawn warns,
  targets the player a tick, then walks home and the pick goes through, and no guard can hold the south-east room's
  door (the 2021 video's warnings without an attack at 3:39.7 and 5:35.0 may be this: a frame reading puts them at
  that door); a guard attacks a player who talks
  to it without the full H.A.M. robes (with them it sends the player away with the transcript's lines and attacks on
  "Make me!", as older Wiki revisions say; a calm guard, or one already fighting someone else, plays those lines and
  does not attack the talker, one already fighting the talker says nothing and one in its death answers no Talk-to:
  Ours). A guard a player failed to pickpocket finishes its round to its spawn tile and stands there calm, as the Wiki
  says and a 2026 video shows (https://www.youtube.com/watch?v=DV69LjVXl60 at 27:45-27:51), until it respawns or a
  Talk-to's dialogue ends (RuneNation, 2016:
  https://runenation.org/runescapeguides/osrs/osrs-merchanting/683-ironman-deadman-mode-osrs-old-school-money-making-guide-death-to-dorgeshuun). A guard that fights stops patrolling and walks back onto its round afterwards (Ours: no source
  shows it). The doors are picked with the Wiki's level, XP and chart and the videos' lines and five-tick pick
  (`LockedDoors.Thieving.js`) and the keys open the small chests (`docs/key-chests.md`). Until the capture each
  player has their own copy of the storerooms (above), so the shared guards are no longer shot or counted. Sources: as cited above. Test:
  `server/tests/ham-storeroom.test.cjs`, `qh728-q018`.
- **fixed** A logout during the capture no longer leaves the quest at internal stage 6: the player wakes in the cell on
  their return. Test: `qh728-q018`.
- **fixed (source and test level, not played in game)** The storeroom guards' patrols: the guards wandered about their
  spawn tiles. A guard turns one tile short of an end tile another guard or a player stands on (Ours: two corners are
  end tiles of two rounds), and turns back at once from a tile mid-round another NPC holds (Ours: a fight there would
  otherwise hold it); a guard walking back onto its round or home walks through other guards (Ours: in the one-tile
  corridors no route leads around another guard), and a guard that steps off a tile another guard still stands on
  raises that guard's NPC flag again (Ours: a guard keeps its tile shut while it stands there, so a stack with another
  guard does not leave it open to others; a player crossing that guard lowers its flag as the engine does everywhere),
  but not for a guard fighting beside its target, which stays open as the engine's captured rule leaves any NPC idle
  beside its target (`docs/entity-collision.md`, "Stacking"). Bandit-HaxUnit's local rsprox recording 1000109
  (revision 225, ticks 86-132) shows 4522 and 4524 standing on their spawn tiles for 46 ticks beside a player; any
  player's failed pickpocket stops a guard and sends it back to its start position (Wiki: H.A.M. Storerooms, revision
  15302533), as the 2026 video's commentary also says (at 26:58), so the recording fits stopped guards, and no source
  names another condition for a patrol. Not covered: the 2026 video's shorter stands
  (three or four ticks) and a guard that waits outside a crack after the player escapes through it (2021 video at 2:05). Test: `server/tests/ham-storeroom.test.cjs`.
- **verified** Mistag's "Can you show me the way out of the mines?" already lands at the recorded tunnel tile
  3235,9610, with no object on it. The pre-guide-routing handler sent the same dialogue to the Lumbridge Castle
  surface at 3209,3214, the old wrong jump; the guide routing (`DorgeshuunGuides.plugin.js`) replaced it.

- **fixed** The fifteen reports of issue [#8247](https://github.com/RSPSApp/tsps/issues/8247), checked against
  recordings 1002637 and 1002638 (ticks below):
  - **Robes:** one set worn and one carried are two sets; the carried one is handed over.
  - **Following:** she is put beside the player when held behind something (`movement:follow-blocked`) or more than
    eight tiles behind (live put her back from three to eight tiles behind, fourteen times in 1002637). The worn tab's
    Call follower reaches her through `follower:call`, which Pets raises when no pet answers (1002637 ticks 3130, 3354:
    "Your follower is already close enough.").
  - **Chatheads:** Zanik's head is her follower form wherever she speaks: 4508 following, 4509 in her robes (also to
    H.A.M. members), 4511 for the showdown (1002637 ticks 367-2992, 1002638 ticks 182-654). The revival shows 4324, the
    meeting flashback her robed head and its own Sigmund (4328).
  - **The sun (tick 597):** the follower herself, put on a walkable tile beside the player (live: south of them),
    on the real map with nothing hidden; she raises her spear (6008) at "the giant light".
  - **The mark (ticks 1221-1305):** the player is young Zanik (4322, then with the bowl 4323, then marked 4324), walks
    up to Juna, past her tail to the tears and back, laughs (5991), drinks (5996, sound 1085) and is marked (spotanim
    692, 4205, sound 1089). The lines from "I collected the tears" to "What -- what's happening?" are on the server's
    clock with no continue, as live.
  - **The storerooms:** Zanik gets to each shooting tile as she does live. For the third and fifth guards she walks and
    shoots with her last step (ticks 2245-2246, 2339). For the first she walks her step and shoots the tick after
    (2176-2177). For the second and fourth she is put there from a tile away and shoots the tick after (2094, 2204,
    2297-2298); further off she walks all the way. "Uh!" and "Unk!" come three ticks after the shot, the next line seven
    (ticks 2175-2346). Ours: the third guard's shot is a tick after live's, as a dialogue choice is handled after NPCs
    move on its tick, so her walk starts a tick later. Test: `server/tests/ham-storeroom.test.cjs`. Listening (tick 2353): the
    player steps to the right-hand door (2572,5203), Zanik is put at the left one, and both bend to listen (4195, 4201)
    at "You listen at the door...". The meeting flashback bends the player too (tick 2869).
  - **Out of the camp (tick 2472):** the camera and "Zanik?" wait six ticks after the climb, as live.
  - **The mine tunnel south of Kazgar (ticks 2614-2629):** "The tunnel is blocked with rocks." until a pickaxe digs it
    (the pickaxe's own swing, three ticks, varbit 538, an item box); then "You squeeze through the hole.", 746, and out
    with 748 a tick later. The Agility shortcut entry checks varbit 538; The Lost Tribe's handler digs.
  - **Juna (ticks 1251-1266):** the walk in and out goes by her tail, (3251,9516) to (3253,9516), not over her body.
  - **Home (1002638 ticks 640-730):** the player walks two tiles in on arrival and two more at "And not all
    surface-dwellers are bad"; Zanik is added at (3312,9613) and removed a tick later (ticks 641-642), as live; the player
    (2127) and Ur-tag (6000) bow at the welcome.
  - **Not changed:** hitting Sigmund through Protect from Melee. The Wiki says his protection prayer "does not
    completely protect him" and, in its notes, that his prayers "do not work"; the recordings never hit him in melee
    while he prayed melee.
  Tests: `server/tests/qh728-q018.test.cjs`, `call-follower.test.cjs`, `tears-of-guthix.test.cjs`,
  `dorgesh-kaan-mine-tunnel.test.cjs`.

## Runs

### 2026-12-13 · agent · claude-opus-5-5

- **Start:** fresh account at stage 0, every skill set to 99 and The Lost Tribe completed by command. The robes and
  the weapons for the fight were spawned.
- **Route:** `travel_to` and the quest's own doors and ladders, by MCP: the tour, the H.A.M. base, all five guards, the
  cell, Juna's tears, the crate, the fight, the machine, the tunnel and the ending.
- **Result:** completed. Varbit 2258 went 0 to 13 in the recorded order; 1 quest point, 2,000 Thieving XP and 2,000
  Ranged XP. After a relog the quest stayed complete and the mill route was open from Mistag and Kazgar.
- **Second and third accounts,** put at later stages by command: being caught by guards 2, 3 and 4 and starting over,
  going back down with guards already dead, the ladder in the middle of the fight, dying in it, and Zanik waiting in
  the cellar.
- **After joining the storeroom work on main and a review:** the five guards and the capture, the shared storerooms, the
  mill trapdoor before and after the quest, and the fight were played again; the rest was not.
- **Not checked:** the real client's picture of the scenes, where a gravestone lands after dying in the fight, and
  Zanik's talk after the quest.

Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q018); PRs: [#1108](https://github.com/RSPSApp/tsps/pull/1108).

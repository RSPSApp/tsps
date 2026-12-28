---
quest: Desert Treasure II - The Fallen Empire
key: desert_treasure_ii
status: in-progress
tested: 2026-12-10
tester: agent
model: claude-opus-5-5
commit: 32bd675608
cache: osrs-241_2026-10-20
start: checkpoint
travel: travel_to
---

# Desert Treasure II - The Fallen Empire

On 2026-12-07 each part of the quest was played on its own account from a checkpoint (the
opening, Stranglewood, Ghorrock, Scar, Lassar and the finale) against rsprox capture 1703, and
what differed was fixed. The opening, Stranglewood, Ghorrock and the finale reached their
medallion or completion. The Scar stopped at the Leviathan's brain holds and the Lassar run at
the Whisperer fight, so those two bosses' kills and medallions weren't played on this server.

Live evidence: rsprox capture [1703](https://rsprox.net/database) (rev 226) is a full playthrough;
[3229](https://rsprox.net/database) (rev 232) covers the Digsite steps; 3276, 3285 and 3344 are
logins after completion. rsprox.net has no other DT2 progress, and the user's 154 rev-241
recordings only log in finished accounts.

## Live contract

From 1703 and Quest Helper (`DesertTreasureII.java:518-521`). Ids are rev 241's.

- `dt2` 14862: 0-40 opening, 42 when the Frostenhorn record opens the chapters, then +2 for each
  milestone in any chapter, 86 with the fourth medallion found, 88-96 the cell and Mysterious
  Figure, 100 when Smith takes the last medallion, 102-110 the wights, 112 and 114 on the
  aftermath's leave scenes, 118 complete.
- Chapter varbits, all 0 -> 2 on the Frostenhorn tick (`dt2_catalytic_guardian` 15130 0 -> 1):

  | Chapter | Varbit | entered | boss | killed | found | done |
  | --- | --- | --- | --- | --- | --- | --- |
  | Vardorvis | `dt2_stranglewood` 15125 | 12 | 40 | 42 | 54 | 56 |
  | Leviathan | `dt2_scar` 15128 | 6 | 40 | 42 | 48 | 50 |
  | Sucellus | `dt2_ghorrock` 15127 | 6 | 62 | 64 | 68 | 70 |
  | Whisperer | `dt2_lassar` 15126 | 8 | 42 | 44 | 46 | 48 |

  Each of these columns raises `dt2` by 2. So does a pursuer meeting, one each for the first
  three medallions: the vault-door scene, then `dt2_pursuer_overworld_combat` (12300) saying
  "&lt;name&gt;! Hand over the medallion!". 1703's third meeting was the POH ambush (15176).
- `dt2_first..fourth_medallion` 15132-15135 hold chapter codes in placement order (1 Vardorvis,
  2 Whisperer, 3 Sucellus, 4 Leviathan); placing the third fills the fourth with the remaining
  chapter. The last medallion is never placed: Smith's smoke bomb takes it and sets its
  chapter's done value.
- After completion: 118/56/48/70/50, `dt2_ring_reward_given` 15138 = 1, `dt2_scoreboards` 15175
  (owned by DesertTreasureScoreboards), `dt2_reward_lamp` 15123 = 1 after the first lamp.
- Only one order (Vardorvis, Leviathan, Sucellus, Whisperer) is captured; every finished account
  in the captures shows it. The Wiki says the chapters "can be done in any order or progressed
  through concurrently", so the rules above are applied to every order: that part is inferred.

## Findings

Newest first.

- **fixed** (2026-12-28) The Mysterious Figure's last fight: her prayer goes by the style of the hit itself, as recorded (1703
  [16447]-[17195]); it went by the fight type of the weapon in hand. Every third hit she isn't praying against turns her prayer to
  that hit's style, a miss too; a splash and a hit her prayer meets don't count. She prays against nothing when the player comes
  back. The Voidwaker's special is judged as magic. Ours: hits of different styles count together, and damage no weapon made (a
  dragonfire shield's) meets the prayer but isn't counted.
- **fixed** (2026-12-23) The Stranglewood temple: a teleport tablet broken as Kasonde's cutscene starts
  ends the cutscene. Its argument, camera and interface used to follow the player to where they landed,
  and its doors were placed in the copy of the temple that was gone. A death just before the argument
  ends it too; the argument used to stay open after the respawn. The next visit plays the cutscene and the fight. Not recorded.
- **fixed** (2026-12-24) The Catalytic Guardian's ride back into the Scar takes the player 3 ticks after the screen fades, without the
  title (1703 ticks 8235-8238, by the talk; Travel does the same). It took 16 ticks, like the first ride (4856-4872).
  A player who leaves during the first ride was never in the Scar: the Guardian's next talk is the first one again, with the title.
- **fixed** (2026-12-22) Seven faults in the four chapters.
  - Graves: a death in a private room of the quest leaves its grave where that room lets out (Wiki, Grave,
    rev 15352580: "either at the spot the player died or outside the instance"). It went to Lumbridge. The
    bosses' own graves are unchanged.
  - The Stranglewood ruins: the scene can't be clicked away, no Strangled reaches the player in it (live plays
    it in a copy, 1703 [2043]-[2094]), it starts over when something else closed its chat, and a login in the
    closed building beside the ruins starts it again. A death ends it until the player is back. Kasonde up
    there is 12400, which the cache shows while `dt2_stranglewood` is 16-18 and 22-24 ([2074]), so he no
    longer stands there while he waits below.
  - The Scar's flooded rooms: leaving a passage by any way, a teleport too, ends the breath count. It ran on,
    and the next visit was drowned on dry land.
  - The Scar's smoke: every 50 ticks from the landing, 10 from a bare face in the second and the final passage
    and 2 through a mask in the final one, none in the puzzle rooms (Wiki; 1703 lands on 7205, line on 7606,
    7656, 7806, 7856 and 7906).
  - The Catalytic Guardian lets a player who teleported out of the Scar back in; he said nothing until a relog.
  - Lassar: at no sanity the Shadow Realm says so and then takes 5, 10, 20, 40 and on, every second tick
    (Wiki, Sanity). It took 2 a tick, without a word.
- **fixed** (2026-12-22) Points where the quest could not go on, and saves already there go on too.
  - The Stranglewood temple: the player, both guards and Kasonde stand on the capture's tiles
    (1703 [3027], [3028], [3959], [3999]; its map starts at 1176,9808). One guard stood inside a
    wall, so the 13 step could not be reached on foot. Kasonde walks in through the Large doors,
    which open and shut around him ([3974]-[3981]); until his fight is won they are shut to the
    player, and on a return to the fight they are its pair without an option ([3999]).
  - Kasonde's hideout: leaving it, or logging out in it, sets 9 only from below 9. A later visit
    took the chapter back to 9.
  - A Strangler serum lost before it was drunk: Kasonde gives another unfinished one, by his
    reclaim talk ("You'll need to make another.", its Destroy text).
  - Lassar: a key or schematic clicked with a full pack stays where it lies, and each player sees
    their own. Ketla gives back whatever the quest still needs and the player has nowhere: the ten
    items lying in the city, the third schematic, the icon segments and the strange icon (Wiki, quest
    page rev 15401542, change of 27 March 2024: "Players in Lassar during the quest can now reclaim
    lost quest items from Ketla."). No transcript or capture has that talk; its line and box follow
    her blackstone fragment's, and the fragment keeps its slot.
  - Ghorrock: until the Assassin's talk outside the cell is heard to its end he stays there to be
    talked to, after a relog too; he used to be gone, and the lockpick and the prison's 22 with him.
    With a full pack he keeps the lockpick and the talk ends there.
    The cell's letter, knife, chisel and lockpick, and the lockpick he gives, are found again where
    they came from ("You might be able to reobtain it nearby.", their Destroy text).
- **fixed** (2026-12-22) The vault after the quest. A finished player's Vault Door (46743) led to the
  quest's private copy, which has no steps down, and the horn room's south door had no option, so the
  Mysterious Bandit, and the ring and lamps he keeps for a full pack, could not be reached on foot.
  - The door leads to the opened vault at 3161,6431,1 (3168 t10446, 1827 t477) and its steps 48797 to
    3296,6416 beside him (3168 t11097, 1827 t524).
  - `dt2_hornroom` (15158) is 1 for as long as the player is in the horn room, by the ring (2337 t56), by
    door 49507 (3168 t12571) or after the aftermath (1703 to t18142). It shows Exit on door 49508, which
    leads to 3296,6425 (2337 t66, 3168 t12667).
  - A finished player who logs out in these rooms stays there; before that they still return to 3510,2971.
- **fixed** (2026-12-23) Six smaller faults, five of them in the vault and with the Duke.
  - Asgarnia Smith answers in the vault from the first look round to the last medallion. He was silent from Terry
    Balando's talk on. The four talks of the chapters go by the medallions placed (Wiki transcript, rev 15410007). Ours:
    with none placed and none in the pack he gives the talk before them, as the next has the player say they have one.
  - A medallion on another's statue: "That's the wrong medallion for this statue." (transcript). Nothing happened.
  - The vault's plaque can be read at any time, after the quest too (3168 [10977]-[10982]).
  - The Mysterious Figure's six shouts come in turn and are worded by her hitpoints, above 120 or not (transcript; 1703
    [16891]-[17161]). Eight of the twelve were said, two of them out of turn.
  - The sleeping Duke's Feed option works, and he takes the two powders too, 5 of his 200 each (Wiki: Duke Sucellus, rev
    15432780; the quest's page, rev 15401542). Only a poison used on him did anything.
  - The lower vault's chest opens with a quartz ([key-chests.md](../../key-chests.md)).
- **fixed** (2026-12-22) Ghorrock, the asylum: the Duke's room follows the boss's on what the
  quest's capture shows (1703 ticks 10463-11235): the supplies two ticks after the arrival and the
  room's clocks from the arrival's tick; a feeding faces the Duke for a tick and he roars the tick
  after with no delay (was a 30-cycle delay); the player's hits play his hit sound (7181, range 9,
  his centre tile) once a tick; the extremities wake with him (10186), turn to their awake locs and
  idle (10185) every tick to the lethal hit, close (10190) on his death animation and the next tick
  and turn to their dead locs two ticks after it; he plays his death animation (10181), which the
  quest's form lacked, turns into his dead form (12196) on its tick, and the kill count and odd key
  come four ticks after it (were six); he is seen from the entrance (NPC view distance 32 in the asylum).
- **fixed** (2026-12-11, review of #7681) Reward lamps could be banked, and banked ones counted
  as owed, so the Mysterious Bandit handed out more lamps with each talk. The lamp is now refused
  by the bank (Wiki, Ancient lamp: "Bankable: No"). The bandit's lamps are now a saved count, not
  inferred from where lamps are (a grave or Death's Office made them owed again): the lamps with no
  room at completion, plus each destroyed lamp, less each handout. Older completions seed it once
  from the lamps neither used nor held (pack and bank).
- **fixed** (2026-12-10) Opening: the war room opens again after the opening and the quest
  (3229 [1796-2213]) with the crate's and altar's post-quest lines; Smith 10, Terry 12 and
  Banikan 16/18 move on the lines live sends them with, not as the talk starts; a golem name
  counts as asked on Banikan's last reaction line; Smith, Banikan and Terry play their repeat
  talks; transcript lines replace invented golem, crate and altar lines; the excavation crate
  gives a pickaxe only while one is needed (3229 [1750]); the Wiki's other golem terms and denied
  terms (matching stays exact: the Wiki records a misspelt term finding nothing); Elissa's two
  regular options continue into her own talk.
- **fixed** (2026-12-10) Stranglewood: the boat takes Kasonde's note on the first landing
  ([1938]); the climb out takes the detonator ([2519]); the hideout hammer (2347) spawns; the
  stink bomb chest (49550, 1196,3404) and Set-off (Wiki; 5 bombs a search is ours); DT2 fades at
  255, Ghorrock Prison's at live's 200; the infection retreat fades in at +7; herb and berry
  picks take three ticks and a held herb still gives a second; the medallion chest's sound 2582;
  Kasonde turns into 12264 where he falls (anim 10394, sound 512); the Figure's exit delays.
- **fixed** (2026-12-23) Scar: the Leviathan's attacks can be seen and prayed against. The quest runs the
  boss plugin's fight with the recorded quest numbers (1703 [8366-8607]; `docs/leviathan-normal-evidence.md`,
  "The quest's fight") in place of a stand-in that dealt damage with no projectile, rock or warning.
- **fixed** (2026-12-10) Scar: the enrage spawns 12220 north-west (2074,6377) and walks
  clockwise, its aura the safe spot (1703 [8572-8599]); the Leviathan rests on 2078,6369 from the
  lair's load; the brain holds turn to 49224 and work once; the debris medallion objectbox and
  sound; Persten rows out on the second hop (fade, 12416) and talks on click; varp 3968 on the
  kill; the vault-door meeting's 715/504/201, A Worthy Foe and type-116 line; the lair rowboat is
  49215 (Escape/Quick-escape) until the kill, then 49216.
- **fixed** (2026-12-10) Ghorrock: the house ambush returns on every entry outside Build mode
  until the medallion is placed, 2 ticks after the house loads, with the Wiki's return lines and A
  Worthy Foe; the unblocked crevice goes on to "Squeeze through the crevice?"; chests show 49117
  while their box is up; gates leave inviswall 38848; the Assassin's departure box holds through
  the fade; the clue items open their interfaces (826, 827, 840, 841) and the letters the long
  scroll with the Wiki's texts; the prison's fades at 200 and the knockout's white-to-black.
- **fixed** (2026-12-10) Lassar: the idol gives back 50 sanity ([14423] 35 -> 85); only the
  first descent asks and shows the title, re-entry is a 3-tick fade ([15634-15641]); "Leave the
  items."; the cathedral lands on 2656,6382 with 42 at +25; the kill fades out of the Shadow Realm
  (script 1833) in both fights; HUD 834 on 161:1 everywhere; Ketla's "came to" talk runs on into
  the ring talk.
- **fixed** (2026-12-10) Finale and after: the Mysterious Bandit (12412, shown as 12347 with
  15151) in the vault after completion, with owed lamps and the ring for 75,000 coins (Wiki; his
  shop isn't in the generated shops, so the plugin registers it); lamps that don't fit are owed,
  not dropped; a banked ring of visibility counts for Azzanadra ([18005]); the ring of shadows
  strikes locked destinations, sends no extra chat line and reopens its menu; the aftermath's
  blank boxes and holds.
- **open** (2026-12-10) Not fixed: the Whisperer fight's realm switches have no 1833 fade; the
  Ghorrock clue pick-up lines and the lantern's ground markers have no source; the Ghorrock
  crevice fade-in (+2, live +3), firecrackers (2 ticks, live 11) and defence end (one fade, live
  two); Scar passage 49410 and the notebook's Read (interface 392); the Figure's vault-door trigger
  (click or nearness, one run can't say); Smith restarting the wights after a death (uncaptured).
- **fixed** (2026-12-10, in-game check) Four faults found by playing the fixes: the beaten
  Kasonde kept attacking once turned (12264), closing his talk; the Whisperer's kill fade came on
  the lethal hit, not with the kill count (1703 [16244] -> [16251]); the Sucellus cell door was
  looked up among runtime locs only, so the escape never opened it and the Assassin's chat left
  the player in the cell ([9101]-[9104]); and a full pack at completion lost the ring of shadows.
  It is now owed: the Mysterious Bandit keeps his first talk ("Azzanadra offered me a ring...")
  until he hands it over, his lamps leave it a slot, and a full pack ends the chat.
- **open** (2026-12-22) Four of Lassar's ground items lie on solid scenery and can't be taken from every
  side ("I can't reach that!"): the blocker schematic from the east, the green key and the idol
  schematic from the north, the red key from the east. Each can be taken from another side.
- **open** (2026-12-10, in-game check) Not fixed: the cell escape crosses the door at run speed
  (live walks, two ticks); aftermath lines show speaker "null" after the scene changes.
- **open** (2026-12-10) Transcript data, for osrsreboxed-db: Elissa's "Sorry I need to go." (live
  "Sorry, I need to go."); Azzanadra's ring line (live "Allow me to grant you an upgraded
  version..."); a Smith line in the finale reads differently in 1703; the Mysterious Bandit's
  shop (816) is missing from the shops export.
- **fixed** (2026-12-07, review of #7496) A death before the Figure's fight is undone by the
  quarry portal (Wiki): the cell until its chest is searched, then the altar (the cell is
  inferred). The chest returns the stored gear around anything brought back through the portal,
  as Ghorrock's chest does, with the excess banked unnoted and within the stack limit (an
  Ultimate Ironman must make room instead), and never a two-hander with a shield. A death closes the altar chat, and a teleport
  or death after the vault door's fade stops the vault scene with the interface back.
- **fixed** (2026-12-07, review of #7496) A Temple key lost or not picked up comes back from the
  rocks (Wiki) instead of a second Vardorvis, and the hand-over to Kasonde is saved; the Ghorrock
  chest keys come with their step and need a free slot, and a lost one is in its chest until the
  gear chest; a schematic's hand-in is saved with its deletion; Escape or a world click can't end a
  scene's chat; the infection retreat doesn't pull back a player who teleported out; the quest
  Vardorvis uses the Wiki's Defence 180-130 and max hit 30-37.
- **fixed** (2026-12-07) Ghorrock: the key gates open without keys once the gear chest takes
  them (sound 71, 1703 9779-10222); the arena gate turns into Leave (49139) at the Duke's kill and
  leads to 3039,6432; the west gate opens again in a new instance; the west-room Assassin (12414,
  shown as 12349) gives the asylum-office talk (66) instead of the cell line; the diamond-gate
  talk plays one Hazeel Cult branch, and Persten one While Guthix Sleeps branch.
- **fixed** (2026-12-07) Scar: the brain holds walk to 2069,6368 (the loc's west side) instead of
  the solid loc tile, which never arrived; Repair (op1) on a damaged growth and the lure's live
  line; one Hit carries an axon to its next bend; a full bag stops searches with "You don't have
  enough inventory space.".
- **fixed** (2026-12-07) Stranglewood: `dt2_stranglewood_spawn` 15160 as a sticky checkpoint
  (temple 1, ruins 2, landing 3); idle Strangled attack a moving player (the tendril line, sound
  1183); ambushes reuse a nearby Strangled; Kasonde's orange pools send live's prayer line; death
  clears the infection and Kasonde's fight.
- **fixed** (2026-12-07) Lassar: sanity pauses during dialogue; the workbench gives a lost
  blackstone fragment; Ketla keeps the fragment on a full bag; attaching the rope asks "Climb
  down the rope?"; barrier 2349,6343 is tier 1; "an Anima Portal".
- **fixed** (2026-12-07) Finale: only the pink smoke hurts; "You have been poisoned!" only when
  newly poisoned; a new Ketla clone batch removes the old one; the vault door opens after
  completion; the finished journal lists the three placed medallions; dying leaves the horn room.
- **fixed** (2026-12-07) Opening: a new war room gets a new Guardian; the opening step persists
  over a relog; golem 30/34/36/38 at live's lines; the totems no longer need the altar inspected;
  the golem search keeps leading spaces; "Yes." asks for another search term.
- **open** (2026-12-07) Scar: the Catalyst picks a hidden order where live names the rune it
  wants (6 ritualists 12358); passage 49410 has no handler; the notebook has no Read; brain
  pillar room and varbit timings. (The lair rowboat is 49215/49216, fixed 2026-12-10; the smoke
  warning exists.)
- **open** (2026-12-07) Lassar: the pillar vision is boxes instead of overhead lines; a
  fake-schematic line is missing. (Ketla is 12399 already; the "came to" talk and 161:1 were
  fixed 2026-12-10.)
- **open** (2026-12-07) Ghorrock: Duke message colours come from the boss data; the Jhallan
  pursuer hits much harder than live; the defence copies do no damage.
- **open** (2026-12-07) Finale: the Assassin wight doesn't move (code exists, needs an in-game
  check); Smith restarts the wights after a death. Stranglewood: Vardorvis colours come from the
  boss data. (Aftermath boxes fixed 2026-12-10; the Kasonde ids are live's.)
- **open** (2026-12-07) Transcript data, not fixed here: "beleve" in Ketla's line and a few
  Stranglewood dialogue lines.
- **fixed** (2026-11-01) The chapters can be done in any order, together: one open-chapters
  stage, each chapter's own varbit, `dt2` derived from the milestones above, the medallion slots,
  pursuer meetings by medallion count, and the last-medallion trial for whichever chapter is
  fourth. Saves at the old stages 8-10 move over at login.
- **fixed** (2026-11-01) The last medallion: Smith's betrayal plays at the vault door and its
  smoke bomb (lnBBaf) takes the medallion (96 -> 100). The Figure is 12301 at 3095,9260 and drops
  the medallion (94, picked up 96); the cell wakes at 3105,9247; 15159 stays 1 from 88 to 100;
  the desert entry lands at 3087,9260.
- **fixed** (2026-11-01) Completion gives `ring_of_shadows_uncharged` (28329), sets 15138, and
  the first lamp sets 15123. `dt2` reads 110 with the wights dead, 112 (THImb4), 114 (aP86Oy).
- **fixed** (2026-11-01) `dt2_lassar` 16-24 and 34, `dt2_scar` 36/38/40/44, and `dt2_ghorrock`
  60/64/66 now follow 1703.
- **fixed** (2026-11-01) Stranglewood: Kasonde's desk (objectbox_double, sound 2582), the note
  (`note` 291, its twelve lines), the potion ("You drink the potion. It tastes horrible.", 829,
  2401), the herb and berries (10094, 2581, 15136 = 2 / 15137 = 1, +2 each), the serum ("You mix
  the herb/berries into the potion.", 363, 2608), drunk straight after mixing; the first arrival
  at 1194,3452 under the "The Stranglewood" title (837); the barricade by exact move
  1193,3400 <-> 3402.
- **fixed** (2026-11-01) Opening: the start prompt and the door's message box; the rocks'
  messages, sound 3600 and "That's the rocks cleared."; the war room lands at 2784,6427 and the
  Guardian starts shielded (12337) at 2782,6432, 12336 unshielded, without invented messages.
- **not a bug** The quest Vardorvis' prayer "bypass": the Wiki says his melee "is reduced by
  roughly ~75% when Protect from Melee is active", which his combat method applies itself.
- **not a bug** The quest Vardorvis' drop: 1703's kill rolls the boss table too (150 dragon dart
  tips, kill count 1) besides the Temple key.
- **not a bug** Varbit 15100 is `dt2_stranglewood_survival_time_remaining` (the hideout defence
  timer), not the herb; the ingredients are 15136/15137 (fixed). 15110 is only set during
  Banikan's arrival scene in the war room (24 -> 26), not a follower state.
- **open** The Scar shipwreck route: the cache collision (an offline BFS over the copied
  instance) connects the growth-room door, the x=2237 corridor, the 49413 teleporter and 49418
  as live walks them, and no quest loc sits on that strip. The block happens at runtime and needs
  a live check of the instance's clipping around 2227-2237, 6417-6442.
- **partly fixed** (2026-12-10 recheck: ship burning, the 748 tablets, the "disturb" messages
  and passage 3 are in `Scar.DesertTreasureII.js`; the rest needs a play-check) (from 1703) Scar: burning a ship (op1 on 49423, then ejected to camp with 15258-15261
  reset), the tablets (`stoneplaque` 748, `dt2_scar` 18/26/34), the "disturb this level" puzzle
  messages, nerve endings and rifts, the shipwreck mesboxes, the electric room's safespots and
  knock-out, Persten's 10 -> 12, the entry's 2 -> 4 and landing, the passage-3 smoke overlay
  (839), and `15261` on entering 49418.
- **partly fixed** (2026-12-10 recheck: the chests open without the clue steps, the three lock
  interfaces, 15177/15178, the cell note and the POH meeting are done; vats, the Duke's
  messages, the Odd key and Malleta 2 -> 4 not rechecked) (from 1703) Ghorrock: the key chests open without the clue steps in live; the lock
  interfaces (`lockpicking` 811, `combination_lock` 809, `directional_lock` 810) and their
  messages; Malleta's 2 -> 4 and the entry on the second 49513 click; the cell hole by op1; the
  Jhallan defence (12354, five copies, timing); 15177-15179 and 15161; the vats' op1/op3/op4 and
  fermentation; the Duke's wake/kill messages, kill count and the Odd key at 3039,6451; the
  medallion objectbox; the cell note (`longscroll` 625); the third meeting in the POH.
- **fixed** (2026-12-10 recheck: all in the code) (from 1703) The last-medallion cell lock is `lockpicking` (811) with 15124; the Figure
  fight starts when the altar dialogue ends (92), with the barriers 48781/48782 placed at
  3099,9260 and the exit 3104,9266 swapped to its noop; escape lands at 3175,2888. The wights
  start from the vault staircase 48797 (15158, 15174) and spawn together. The lamp's ring-charge
  message box.
- **fixed** (2026-12-10 recheck: `Infection` and `Hideout` units, 15102-15104 packed as 1703's
  varp 3951) The Stranglewood infection (HUD 836, `dt2_infection` 15099), the Strangled in the ruins
  and the hideout defence (15100-15104: timer, chests, barriers, traps).

- **open** The Scar north-west passage: from the damaged growth room only a dead-end pocket south of
  passage 49412 (2225,6421) is reachable; the shipwreck chamber entrance 49418 (2220,6402) and the blue
  teleporter (2237,6443) can't be reached, so the run stopped there.
- **open** Item Destroy prints "Drop item: &lt;id&gt;." and does nothing (Scar nerves 28446, X Marks the
  Spot treasure scroll 23067); spare Scar nerves can't be discarded. Not quest code.
- **open** The Wizards' Tower basement portal to the Temple of the Eye (43841, 3104,9574) has no handler
  ("You can't reach that!"); the run used the Minigame Teleport to Guardians of the Rift. Not quest code.
- **superseded** (2026-11-01, see above) Quest Vardorvis "bypassing" protection prayers and
  dropping a Bronze javelin: both match live.
- **partly fixed** The Stranglewood barricade 49492 (1193,3401) now crosses by live's exact move;
  it still doesn't block walking (collision, open).
- **fixed** (2026-11-01) Strangler serum drunk straight after mixing; the herb, serum and potion
  messages are live's.
- **partly fixed** The Stranglewood arrival: title overlay and landing tile as live; the infection
  HUD, Strangled and hideout defence are open (above).
- **superseded** Korbal herb "15100": that varbit is the hideout timer; the ingredients are
  15136/15137 (fixed).
- **fixed** (2026-11-01) Kasonde's desk, note and potion as live.
- **fixed** (2026-11-01) Chapters are no longer a fixed order, and the Frostenhorn record opens all
  four chapter varbits and 15130.
- **partly fixed** Opening chapter: the start prompt, door message box, rocks messages/sound and
  the Guardian's ids, tiles and messages are live's (2026-11-01). Open: the "I don't
  understand... How?" cutscene, the winch animation, the Guardian's exit/barrier locs
  (48925/48926, exit 48924 after the kill) and its block animation.
- **open** Transcript (data, not fixed here): Asgarnia Smith's last line reads "sigh*"; live is "\*sigh\*".
- **fixed** Kasonde wouldn't give the unfinished serum with a free slot: the transcript's inventory-space
  condition (szffOl) was unanswered, so its "no room" branch always played.
- **fixed** Climbing out of Kasonde's hideout landed outside his building (1187,3411), where he can't be
  reached; live lands inside at 1191,3410.
- **fixed** The Digsite rope (48919) had no Climb-up: the excavation could only be left by teleport. Now
  as live: anim 828, then 3383,3418 on the third tick.
- **fixed** The Frostenhorn record (transcript step -HvgV3) did nothing, leaving the quest stuck at wire 40.
  It now opens the record and sets 40 to 42, as live.
- **fixed** The golem search prompt was closed by its own transcript; it now opens the tick after.
- **fixed** War room, from capture 1703: altar Imbue charges all 8 cells (anim, gfx, sound, item box);
  inspecting the golem with charged cells inserts them and opens the puzzle from squares 0-7; puzzle drags
  from `cells` (35) work like a real client and any order of the identical cells powers it; the golem
  search shows "Checking..." / "Data found. Outputting now.", the stone-plaque record and varbits
  15111-15114; crate and altar use item boxes. Wrong-spell messages on the totems come from the transcript.
- **fixed** Totems attacked and chased the player, turned to face them, and the staff's follow-up attack
  spammed "That totem requires a blood burst spell or higher". They now never fight or turn, and live's
  "You empower the totem." and last-totem message box play.
- **fixed** A server restart left players logged in on a vanished instance (client stuck on "Loading -
  please wait."); DT2 now keeps the instance's exit and sends them there on login.
- **fixed** The vault plaque and statues used invented chat lines and sent no varbits: the plaque opens
  `woodplaque` (749) and the statues show live's message box; varbits 15105-15109 are sent.
- **fixed** The quest could start without His Faithful Servants (a Wiki requirement).
- **fixed** The Ancient Vault rendered as void in the middle (only plane 1 of its map was copied). Fixed in #1666.

## Runs

### 2026-12-22 · agent · the seven faults above

- **Start:** fresh accounts at stage 7 (dt2 42), each set up at its chapter by attributes: the ruins (dt2_stranglewood
  16), the Scar's final passage, and Lassar's Shadow Realm with 6 sanity. Aid: `::tele`.
- **Result:** at the ruins, walking away, closing the chat and two relogs left the scene on, and it ended with
  Kasonde's talk and the way down. A death in his hideout left the grave at 1193,3405. In the final passage the
  smoke took 10 from a bare face; a Varrock tablet broken under water, the guardian's talk and 60 ticks in the
  passage again cost no breath. No sanity took 5, 10, 20 and 40 and then the player.
- **Checks:** `dt2-chapters.test.cjs` (new), `quest-plugins`, `dt2-*`, `gravestones`, `instance-death-outside`, `whisperer`.

### 2026-12-22 · agent · the Stranglewood, Lassar and Ghorrock chapters on foot

- **Start:** fresh accounts at stage 7 (dt2 42), set up with the quest and skill requirements.
  Vardorvis took two: one from Elissa until Kasonde asks for his ingredients, one from there to the
  medallion. Lassar began at Prescott, Ghorrock at the prison door once Malleta has agreed. Aids:
  `::tele` between the overland places outside the chapters, and hitpoints and prayer kept up in the
  fights. No `::noclip`, and no stage set after the start.
- **Result:** each chapter finished with its medallion. On the way each kind of quest item in the
  fix above was destroyed and had again, pick-ups were tried with a full pack, and the accounts
  relogged in the hideout, in the temple before, during and after Kasonde's fight, in Lassar, in the
  cell, in the Assassin's talk and in the asylum. Two players in Lassar at once each had their own keys.
- **Checks:** `dt2-dead-ends.test.cjs` (new), `quest-plugins`, `dt2-*`, `quest-items-no-room-handlers`
  and `whisperer` pass.
- **Seen, not fixed:** the ruins cutscene ends when the player clicks away in it, until they walk out
  and in again; a prison gate clicked from a tile diagonal to it answers and doesn't open.

### 2026-12-10 · agent · claude-opus-5-5 · in-game check of the parity fixes

- **Start:** one set of accounts per part, each after `::master`, the prerequisite quests by
  `::quest ... complete` and `::quest desert treasure ii 7` (finale accounts from 11, post-quest
  accounts from `complete`). No save edits. Aids: `::tele` for long trips, `::infhp`,
  `set_npc_hitpoints`, `::item` for medallions, keys and the fragment, `::noclip` once at the
  temple guard.
- **Result:** opening, Stranglewood, Scar, Ghorrock, Lassar, Whisperer and finale fixes play as
  described, after the four faults above were fixed and replayed. House ambush played for real:
  two medallions placed (dt2 54, 66), the second vault-door meeting, a bought house; Build mode
  entry shows nothing, home entry gives "Welcome home, ..." 2 ticks in (dt2 66 -> 68, 15176 2),
  re-entry "I'm still here, ...". Owed ring: full pack refused and chat ends, one free slot with
  lamps owed gives 28329 and keeps the slot.
- **Checks:** `quest-plugins.test.cjs` DT2 tests 71/71; `dt2-*`, `whisperer` (111) and
  `ring-of-shadows` (14) pass.
- **Not checked:** the safe-spot accuracy effect at the Scar, letter text, music and animation
  effects by eye (no client).

### 2026-12-23 · agent · the six smaller faults above

- **Start:** fresh accounts set up at stage 7 (dt2 42), one with the quest finished. Aid: `::tele` to the vault's door and rooms.
- **Result:** Smith talked with a medallion in the pack and with one placed; a medallion on another's statue stayed in the
  pack; the plaque opened during the quest and after it; the sleeping Duke took a powder and two poisons, by Feed and used on
  him, and woke with a full bar; the lower vault's chest opened by Unlock with a blood quartz and with a smoke quartz used on
  it, and stayed shut without one. The Figure's shouts were tested, not played.
- **Checks:** `dt2-vault-talks.test.cjs` (new), `key-chests`, `quest-plugins`, `dt2-*`, `duke-sucellus*`.

### 2026-12-10 · agent · claude-opus-5-5 · source review, no run

- **Method:** each chapter's code on main (4236233891) compared with 1703 packet by packet and
  with the Wiki; 3229 for the war room after completion, 2337/1698/3168 for the vault and the
  ring of shadows. rsprox.net and the local imports still hold no other DT2 playthrough.
- **Checks:** `quest-plugins.test.cjs` DT2 tests 71/71; `dt2-*`, `ring-of-shadows`,
  `whisperer`, `vardorvis-scoreboard-dispatch` and `house-advertisement-ironman` all pass. New
  tests: `dt2-stranglewood`, `dt2-leviathan-lair`, `dt2-finale-bandit`.
- **Not checked in game:** everything in the 2026-12-10 entries above. Most wanted: the
  Leviathan's pathfinder lap and the lair boat, the house ambush on portal entry, Ghorrock's gate
  inviswall and chest swap, Lassar re-entry and the kill fade, the Mysterious Bandit's shop, the
  war room on a finished account, and the stink bomb drawing a Strangled.

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** checkpoints, one account per part, each after `::master`, the prerequisite quests by
  `::quest ... complete` (also Making Friends with My Arm for Weiss) and
  `::quest desert treasure ii 7` (dt2 42, chapter varbits 2). The finale account had its four
  medallions set in its save. Baseline per account: dt2 42, chapter varbits 2.
- **Route:** travel_to and objects inside each chapter. Declared aids: `::tele` for the long
  overland trips and after deaths, `::noclip` once past the Stranglewood temple doors,
  `set_npc_hitpoints` and `::infhp` in boss fights, `::item` keys past the Ghorrock gate bug
  (since fixed), and a save edit past the finale's lockpick.
- **Result:** Stranglewood 15125 2 -> 54 with the medallion; Ghorrock 15127 to 66 on the
  Assassin talk and the medallion from chest 49116 (rechecked after the fixes); Scar 15128 to 40,
  stopped at the brain holds (fixed after, covered by a test, not replayed); Lassar 15126 to 42,
  Whisperer not beaten; finale dt2 86 -> 118, ring of shadows and lamps, quest points +5.
- **Repeat and relog:** after completion the relog keeps 56/48/70/50 and the vault door opens.
- **Not checked:** the Leviathan and Whisperer kills and their medallions, the POH ambush.

### 2026-10-31 · agent · claude-opus-5-5

- **Start:** the user's account Tester after `::master` and `::maxgear mage`; declared setup:
  `::quest ... complete` for Desert Treasure I, Secrets of the North, Enakhra's Lament, Temple of the Eye,
  The Garden of Death and Below Ice Mountain (His Faithful Servants left open to test the requirement),
  runes, ring of visibility, tinderbox, pestle and mortar, dragon pickaxe, facemask, Nardah and Digsite
  teleports, potions and a shark; Ancients through the Magic cape; `::tele` to the vault door. Baseline:
  QP 10, stage 0.
- **Route:** vault (Smith, plaque, statues), Digsite teleport to Terry Balando, winch, rocks, Ancient
  Guardian, totems, cells, golem puzzle and searches, Frostenhorn; Elissa; X Marks the Spot completed
  with `::quest` (declared aid: Veos only sails to Kourend after it) and Veos to Port Piscarilius; Barus,
  Kasonde's desk, note, potion, rowboat, ruins, hideout defence, herb, berries, temple, serum, Vardorvis,
  Temple key, Kasonde fight, medallion chest; Nardah teleport to the vault (Mysterious Figure), medallion
  placed. Minigame Teleport to Guardians of the Rift, Catalytic Guardian, Scar demons, Persten,
  pathfinder maze, tether, catalyst, growths and energies.
- **Aids:** a restart left Tester outside Kasonde's building (fixed bug), recovered with one
  `::tele 1191 3410`; `::infhp` for the fights (no food left); `set_npc_hitpoints` on Vardorvis (185 to 20)
  after real hits, because of the prayer-bypass stalemate.
- **Result:** stage 8 (wire 54), Vardorvis' medallion placed, Scar varbit 15128 = 16. Run stopped at the
  Scar shipwreck route.
- **Not checked:** Leviathan, Sucellus, Whisperer and the finale; rewards, repeat talk and relog at
  completion; the opening cutscene and Guardian against live (open findings).

### 2026-11-01 · agent · claude-opus-5-5 · source review, no run

- **Method:** each chapter's code compared with rsprox 1703, packet by packet (messages,
  varbits, interfaces, locs, NPC ids, tiles), ids checked against the rev-241 cache; behaviour
  only Quest Helper or the Wiki describe is marked as such. No in-game run.
- **Checks:** `node --test tests/quest-plugins.test.cjs` 414/415 (the Blood Moon Castle failure
  is on main too), `dt2-scoreboards`, `dt2-sucellus-prison`, `vardorvis-scoreboard-dispatch`
  all pass. New tests: free-order placement and slots, Smith taking the last medallion, the
  second pursuer meeting, old-stage migration, `dt2` per milestone, the Stranglewood desk to
  ingredients.


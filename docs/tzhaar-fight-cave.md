# TzHaar Fight Cave

`server/plugins/minigames/TzhaarFightCaves.plugin.js` runs the cave; its Elite Karamja Diary
resurrection is `tzhaar/Resurrection.TzhaarFightCaves.js`. Rules come from the OSRS Wiki
(<https://oldschool.runescape.wiki/w/TzHaar_Fight_Cave>, <https://oldschool.runescape.wiki/w/Karamja_Diary>,
<https://oldschool.runescape.wiki/w/TzTok-Jad>). The recordings predate the sections on entering and the
diary (rev 235), which are Wiki only.

## Monsters

- **Waves** are the Wiki's list. Wave 31 is one Ket-Zek and wave 32 one Ket-Zek and a Tz-Kih, as all 5 runs in
  recording 551 show.
- **They keep the player.** A monster that can't get to the player stands still and walks on when it can, in
  recording 551: a Tz-Kih stood 20 ticks at 2384,5095 with the player at 2384,5075, unclicked. It's the
  `combat:keep-target` flag. The Wiki has no rule for this.
- **A healer fighting the player heals Jad visibly, every third action.** Its heal replaces an actual attack on
  the player, so it comes only on a turn the healer could have attacked them — not while it is still walking to
  them, out of reach — and so falls every third action (two attacks between, 12 ticks at its speed-4 attack —
  slower than the silent turn of one left alone, below). It is shown in full: 5 hitpoints, the healer's animation
  2639, graphic 444 at height 256 on Jad, a heal hitsplat and the selfheal sound (167). Every one of the 76 heals
  of Jad that came with a hitsplat in the rev 243 runs (75 in the ninth, wave 63 alone; 1 in the first) came from a
  healer in combat with the player, each with the player beside it on its turn (their tile at the end of the tick
  before; the same holds for its heals of itself or another healer, below). Jad is then healed only
  under half health, and only with the healer's own tile within 6 tiles of his south-west tile: every recorded heal
  came from 6 or fewer, 14 at exactly 6, in all four directions, none from 7 (the one that measured 7 was the
  healer's tile mid-step, counted from where it stepped to). The Wiki (TzHaar Fight Cave, monsters) has "within
  melee range of it, or ... in combat with the player and within 4 tiles of Jad", the Yt-HurKot page "unable to
  restore Jad's health if they are more than 5 tiles away": the ranges are beaten by the 6-tile heals. The older
  claims that no healer fighting the player ever healed Jad — recordings 83 and 551 (rev 227): all 21 heals from
  healers beside him, none from one fighting — predate the rework that made the healers lizard clerics, as #2664
  had it.
- **A healer lets go** of a player 10 or more tiles off, 9 or more ticks after it was last hit, and goes back to Jad.
  An attack counts as it goes out and as it lands, since a splash draws the healer as it is cast (docs/single-combat.md).
  Wiki: "If the player is too far from the Yt-HurKot after attacking them, they will quickly lose aggression and
  re-target Jad". Both numbers are ours, from two recorded cases at 10 and 12 tiles, 9 and 10 ticks after the hit.
- **A healer fighting the player heals itself or another healer first, then Jad.** Wiki (TzHaar Fight Cave,
  monsters): "Will sometimes heal themselves or adjacent Yt-HurKot that are below half hp if they cannot reach Jad."
  In the first live run below (rev 243, tick 3143), a healer the player had just hit stepped beside them and took
  its attack turn to heal the healer beside it, then under half health (13 of 30 on its bar): 5, its heal
  animation 2639, graphic 444 at height 64 on the other and the selfheal sound (167); Jad was as near. Recordings 83
  (t8787) and 3276 (t18883) show a healer beside the player heal itself by 5 the same way, and in a public run all
  four fighting healers attacked at least twice between heals. The ninth live run shows the order: its poisoned
  healer healed itself 8 times over its heal turns (ticks 93 to 208) with Jad under half health as near, and healed
  him again from tick 148 on, once back above its own half. Every one of these visible heals came with the player
  beside the healer on its turn: the ninth run's 83, the first run's two (ticks 3133 and 3143) and both captures'; the
  healers' heals from farther off were all the silent heals of Jad below. Ours: on its attack turn, in reach of the
  player, it heals itself or a healer within 3 tiles under half health by 5 in place of the attack, one at random if
  two can be healed, then Jad (under half health, within 6 tiles of his south-west tile), then attacks twice before
  it can heal again (the Yt-MejKot's rule, with the same lizard-cleric animations). The 3 tiles beat the Wiki's
  "adjacent": of 21 heals of another healer in recordings 83, 3276 and 911524, 15 came from 1 tile, 5 from 2 with both
  standing still (911524, ticks 5931, 5943, 5955, 5972 and 5984) and 1 from 3 (83, tick 8817), counted from where the
  healer stepped to on its turn (it was 4 off the tick before). On no turn it could heal was a living healer under half
  health 2 or 3 tiles off passed over. No such turn shows one farther off, so the end at 3 is ours.
- **A healer not fighting the player heals Jad silently.** It makes for Jad and, its own tile within the 6 tiles
  of his south-west tile, heals him on its attack turn every 4 ticks: 5 hitpoints, with the heal animation and
  graphic 444 at height 256 on him — but no hitsplat and no sound, so only his health bar shows the heal. The bar
  is the witness: through both runs it runs 5 above what his hitsplats
  account for per attempt (the ninth run 30 above by tick 108, its 6 attempts, over the engine's 1-hitpoint regen;
  the first 40 after 8), and the first run's attempts came with him at 139 to 146 hitpoints, so this heal has no
  under-half gate. A fresh healer still walking in and one that had let the player go both do it (16 attempts over
  the two runs; the ninth: ticks 54, 58, 101, 102, 105 and 106 — a healer beside him heals nothing more once it
  fights, its heal then the visible one above).

## Live run (RSProx, rev 243)

Nine live runs recorded with RSProx in December 2026 set the timings below: the first, wave 1 to the fire cape; the
second, to a death on wave 31 after the elite diary's resurrection; the third, Yt-MejKot heals; the fourth, a logout
requested mid-wave; the fifth, logging back in after it; the sixth, entering and a logout requested on wave 1; the
seventh, logging back in and a double logout click on wave 2; the eighth, logging back in and leaving by the exit;
the ninth, wave 63 alone, around the healers. Where the older notes above disagree, these recordings win, except the
rule for a healer letting go, which they do not contradict often enough to change.

- **Entering.** The player is put on 2411,5114 with TzHaar-Mej-Jal's "You're on your own now JalYt, prepare to fight
  for your life!" (broken after "for", as live) and, from the next tick, run to 2399,5089. Wave 1 comes on the tick
  that line is closed, by its continue or by a click that closes it, but no sooner than 6 ticks after the player is
  put in: closed 9, 11 and 24 ticks in (walk clicks short of the tile, and a continue), the wave came on the close;
  closed 3 and 5 ticks in by a walk click, it came 6 ticks in. Until then the run is between waves: a logout goes
  straight through.
- **Logging out** (the fourth to eighth runs). The first click mid-wave sets varbit 1548 and sends the
  red request line, in combat or not (the seventh run's came 11 ticks after a hit). The wave ends as usual: jingle 76 on
  the tick the next wave would have come, then "The Fight Cave has been paused. You may now log out." the tick after
  (the fourth and sixth runs). No wave comes; the player logs out when they choose (9 and 3 ticks later; in the fifth
  run they left by the exit instead, which cleared the varbit). Ours logged out on its own as the wave ended. A second
  click in the same wave is refused like any logout in combat, "You can't log out until 10 seconds after the end of
  combat." (seventh run: clicked 1 tick after the request, 9 ticks after a hit), and goes through once that has passed
  (16 ticks after the hit); the run then restarts that wave. Ours asks the cave first and the combat timer after, as
  live. Back in, with no welcome screen, the player is on 2400,5088 with "You're on your own now JalYt, prepare to fight
  for your life!" up again, and the saved wave (the same rotation) comes as the line closes, but no sooner than 11 ticks
  after the login: closed 5 ticks in by a walk click twice, it came 11 ticks in; closed by its continue 15 ticks in,
  on the close. Ours started it 6 ticks after login. The welcome screen's plugin now asks `welcome-screen:skip`, which
  the cave answers for a saved run, and the line goes up once the login's game frame is sent
  (`player:bootstrap-complete`), which would otherwise close it on the client.
- **Waves.** The next wave spawns on the tick the last monster's body is removed (its death animation over), not a
  fixed time after the killing hit. From wave 2 on, each wave plays jingle 76 ("arena wave complete"), and wave 63
  adds "Final Challenge!" after its wave line. The same jingle plays as the player leaves with the cape.
- **Spawn points** are 2378,5106 (north-west), 2398,5086 (middle), 2418,5081 (south-east), 2378,5071 (south-west) and
  2403,5071 (south). The rotation's order was already right; four of the five tiles were not.
- **Rotation** goes by the real-life clock, not a random pick: the Wiki's rotations page (and its rotation gadget)
  changes it on each UTC minute over a 16-minute cycle, rotation 4 lasting two minutes. Four live runs fit: entered
  at 13:59 UTC they got rotation 15, at 01:52 and 02:24 rotation 4, at 03:14 rotation 9, their first waves on the
  points the cycle gives. A run resumed after a logout keeps its rotation.
- **Tz-Kek split.** The two level-22 halves come when the level-45's body is removed, not on the killing hit, each on
  a random free tile on its footprint or the ring round it, with area sound 2214 (`pop1`) from its tile.
- **Twins.** The second monster of a kind in a wave is its cache twin (3117, 3119, 3122, 3124, 3126), on every wave
  with two of a kind in the full run (2, 6, 9, 14, 30, 62): never two of one id.
- **View.** Every monster in the cave is sent to the client (the farthest recorded was 45 tiles off); the cave sets
  the player's NPC view distance to 64 and gives it back on leaving. The world's 15 is measured from a monster's
  south-west tile, so a Ket-Zek (5 tiles across) casting from its 15-tile range could stand 19 tiles off, unseen with
  its projectile: #5538's wave 62 marker, which stops at 2381,5103 with the player on 2400,5088 and casts from there,
  as live Ket-Zeks do (every first cast in the full run came from 14 to 16 tiles).
- **Ket-Zek and Tok-Xil missiles** start at 28 and 32 client cycles, travel 8 cycles a tile from the shooter's centre,
  from height 128 (Ket-Zek) or 64 (Tok-Xil) to 31, progress 32, and hit after floor(end / 30) ticks. The Ket-Zek's
  impact graphic 446 is sent with the shot, delayed to its end; the Tok-Xil's landing plays sound 1184.
- **Yt-MejKot** heals itself 10, or another monster under half health, in place of an attack, then attacks at least
  twice before healing again. The reach is measured from the patient's own tile (its south-west corner) to the MejKot's
  edge: 6 or less heals, 7 attacks, with no exception over three live runs (9 heals of others where both kinds of turn
  were seen, 30 attacks with a monster under half in sight). Edge to edge it does not fit: in the third run a Tok-Xil
  was healed with 6 tiles between them, and a Tok-Xil 5 tiles off was attacked three times before the MejKot
  stepped closer and healed it (ticks 1090 to 1102). The heal takes the place of a melee attack, so it needs the
  player in its reach, as the Wiki's "on a tile adjacent the player" has it: all 60 heals and 187 attacks over the
  three runs came with the player beside it on its turn (their tile at the end of the tick before; read at the end of
  the heal's own tick, seven heals of the first run and one of the third look 2 or 3 tiles off, the player having
  stepped away as it followed), and on 395 ticks with a monster to heal and the player out of its reach, some
  stretches 7 to 15 ticks long, it healed on none. With itself and another monster both under half and in reach it
  healed either (the other at ticks 507 and 649 of the third run, itself at 592 and 1026), not always the lower: ours
  picks one at random. Twice in the second run a MejKot under half attacked on a turn where it could have healed
  (ticks 818 and 1098); not explained. A heal is animation 2639, graphic 444 at
  height 256, a heal hitsplat and sound 167. The Wiki says "any adjacent monster". Until now ours never found another
  monster at all: the cave attaches its monsters with `PrivateArea.add`, which `getNpcs()` leaves out.
- **TzTok-Jad.** His first attack comes 4 ticks after he spawns (the player was already in his reach). Melee plays
  sound 408. Ranged: his animation, then at 3 ticks graphic 451 on the player's tile, the
  impact 157 on the player and sound 163; the hit lands 5 ticks after the animation. Magic: sound 159 with the
  animation, then at 3 ticks graphic 447 on him and his three fireballs (448, 449, 450) with sound 162; the hit lands
  4 ticks after the animation. The hit is queued with the tell, so the protection prayer that counts is the one up
  as the rock or fireballs show (a switch clicked that tick still counts), not the one at impact. Wiki (TzHaar Fight
  Cave, wave 63): "If you switch while the projectile has already been unleashed, it will be too late, even if the
  projectile has not hit you yet." The recorded player prayed right at both points in every attack, so the
  recordings don't show it.
- **Healers** come with the first hit on Jad, whatever it deals, once he is under 150 hitpoints, on the tick it lands:
  a 25 took him from 167 to 142 and called nobody, the next hit, a 0, brought all four. They stand on 2417,5080,
  2379,5105, 2379,5071 and 2403,5071. Each heal on
  Jad shows the healer's animation 2639 and graphic 444 at height 256 on him — with a hitsplat only while the
  healer fights the player, every third action, with him under half health and the healer within 6 tiles of his
  south-west tile; one left alone heals him silently every 4 ticks ("Monsters" above).
- **Jad's kill line.** With his death animation, a tick after the killing hit when he stood still (later when he had
  just stepped; the same tick in 13 recorded kills, including ours): "Your TzTok-Jad kill count is: N." then
  "Duration: <col=ff0000>31:39</col>. Personal best: 28:10" (3,166 ticks from entering to that tick, 1,899.6 s, shown
  rounded down; m:ss.cc with precise timing on;
  from an hour up h:mm:ss, as a public rev 241 recording's "Duration: 1:06:50.40").
  The best is kept per player (`tzhaar:fight-cave-best-ticks`) and shown on the Combat Achievements boss page; a new
  best reads "(new personal best)", the other bosses' wording, as the recording had none. A run resumed after a logout
  has no time.
- **Jad's death.** In the stationary recording, graphic 453 at his centre comes 4 ticks after the killing hit,
  3 ticks into his death animation. The graphic follows the general NPC movement wait, preserving that animation
  offset when Jad was walking; this relative timing is covered by a native regression, not a moving-Jad live
  recording. The player cheers (animation 862) when his body goes, and leaves 3 ticks later. The healers still
  alive go with the win, not later: their removal is the same tick as the player's, 3 ticks after his body (both
  rev 243 runs — his removal at ticks 1083 and 3193, theirs at 1086 and 3196, with the teleport out and
  TzHaar-Mej-Jal's cape line). His Slayer credit comes with his kill count line, as his death animation starts (recorded, rev 243, tick
  3187: the task's count, "You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad." and the
  experience, before the kill count line), through `slayer:credit-kill`, so his death event gives no second one. His
  drops and pet roll come from his death event, as his death animation ends, so the win waits for it. The win is
  saved from the killing hit (`tzhaar:fight-cave-won`: `falling`, `credited` once the kill is counted and credited with
  his death animation, then `dead` after his death event; `tzhaar:fight-cave-jad-on-task` keeps the pet's on-task
  chance, the task being done by then; `dying`, from saves made before this credit moved, has the kill counted
  but not credited, so the credit comes when he falls again): a save before the exit (a server restart, a dropped connection) comes back at
  the next login, behind no welcome screen, instead of wave 63 again, and the kill is counted and credited once.
  Saved after his death event, the win is paid at login; saved before it, the player is back in the cave and Jad
  falls again, killed by them, for the death event (the pet roll) that never came, and the kill line and credit if
  his first death animation never started. The exit clicked from the killing hit (its own tick included) to his death
  event does nothing, and the usual pay-out follows; clicked after it, it pays the win at once. A death to a healer
  in that window pays the win; before his death animation, the kill is counted and credited with the pay-out.
- **Fire cape on TzHaar-Mej-Jal.** Using the cape on him: "I have a fire cape here.", then straight to the menu "Sell
  your fire cape?" (Yes, sell it for 8,000 TokKul. / No, keep it. / Bargain for TzRek-Jad.); the bargain asks once,
  "Sacrifice your firecape for a chance at TzRek-Jad?" (Yes, I know I won't get my cape back. / No, I like my cape!),
  and his answer comes with the cape gone. The transcript's "Indeed, JalYt..." and its apprentice talk ("Don't I get
  the cape back?") are not played. The "Exchange fire cape" option plays the same; it was not recorded.
- **Dying** (second run, wave 31). 0 hitpoints, the death animation 3 ticks on, and 7 ticks on the player is outside
  with "Oh dear, you are dead!" and jingle 90, then "Well done in the cave, here take TokKul as reward.". It paid
  1,984 TokKul with the elite diary, 2 x 31 x 32: a death pays for the wave died in, not those cleared (the Jad win's
  63 x 64 + 4,000 already matched). The Wiki says otherwise, N x (N + 1) for N "the number of waves completed"; public
  recordings agree with ours (1862 died on wave 2 and was paid 6, 551 left on wave 3 and was paid 12). Older captures
  (rsprox 227/00075, 234/03276) had "You have been defeated!"; the current game has the usual line, so the cave no
  longer changes it. Ours starts the animation 1 tick after 0 hitpoints and moves the player out at 5; that is the
  general death task, not changed here.
- **Leaving by the exit** pays the same way: paused before wave 3 (fifth run), the exit paid 24 TokKul with the elite
  diary, 2 x 3 x 4, where ours paid for the 2 waves cleared; left during wave 2 (eighth run), 12, 2 x 2 x 3, with
  "Well done in the cave, here take TokKul as reward." on the tick the player is moved out. Before any wave is cleared
  it pays nothing (ours; not recorded).

## Entering and leaving

- There is no wait before going back in. The Wiki's 12 August 2026 entry (Update: Summer Sweep Up -
  Agility & Chambers of Xeric Changes): "You can now re-enter the Fight Caves immediately after
  leaving, with no cooldown." Recording 3889 (rev 235) shows the wait this replaces ("you were in
  cave only a moment ago. You wait a minute or so before going in again.").
- Two revision 243 recordings show a glory teleport to Karamja during wave one. We allow ordinary teleports
  until Jad falls. Holding the player for the payout after that is a safeguard. Leaving by teleport ends the run
  without a reward: an inference from wave 2 on, as both recordings leave in wave 1, where the exit pays nothing
  either. If Jad falls while a teleport is already under way, the win is paid where the player lands.
  A logout preserves the wave for the next login.
- What saves a player by itself does not work in the cave. The ring of life, and the Defence and max capes' version of it,
  only fire for a Hardcore Group Ironman (Wiki, Ring of life: 29 May 2007 and 2 March 2022). The cave answers
  `ring-of-life:can-escape` with `hardcoreGroupOnly`. The escape crystal's Auto-afk and ring of life triggers stay silent
  too, as the cave is not on the Wiki's list of places for it; this only matters on a Hardcore World, where the crystal
  otherwise works wherever teleports do. Its Teleport option is the player's own teleport there. A PvP preset can't be
  loaded during a run (the area's `canLoadPreset`).
- In area music mode the wave and victory jingles start over silence. The Karamja diary task can complete on
  wave one. The cave does not play a separate first-wave jingle.
- If a reward won't fit, the excess goes on the exit tile for its owner for the usual floor lifetime. This is our
  fallback, including when only part of the TokKul fits. We do not send the excess to the bank.
- Leaving a run without the win (the exit, a death, or a teleport, including `::tele`) clears a TzTok-Jad
  Slayer task, with the message "You no longer have a slayer task as you left the
  fight cave." and without resetting the streak (Wiki: TzTok-Jad, Slayer; TzHaar Fight Cave, 13 August 2015). The cave
  sends `slayer:leave-task-area`, which `Tasks.Slayer.js` answers. A win keeps the task: Jad's death event credits his
  kill, and a task of 2 or 3 Jads (Wiki: with the Master and Grandmaster Combat Achievements) keeps the rest for the
  next runs. Hot Stuff's offer gives the task ([slayer.md](slayer.md)).
- On a TzTok-Jad task every monster of the run, Jad's healers too, counts as on task: the cave answers
  `slayer:on-task-match` for the NPCs it spawned (`__fightCaveRun`). That gives the Slayer helmet's bonus for the whole
  run, and each kill its hitpoints in Slayer XP without taking a kill off the task (Wiki, Slayer task/TzHaar: 11,760
  from the waves and healers; rsprox 83, a Leagues V run, gives every one of them its hitpoints x12). A Tzkal slayer
  helmet boosts without the task once shown to TzHaar-Ket-Keh ([inferno.md](inferno.md)).
- A Jad kill on task gives 25,250 Slayer experience (Wiki: TzTok-Jad), not his 250 hitpoints, with the recorded
  "You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad.": the cave answers `slayer:task-kill`.
  The task's end ("You have completed your task!" and the streak line) is told a tick after the credit, as recorded
  (tick 3188; the Abyssal Sire's recording has the same gap). That is Slayer's own rule, for every task.
- The TzRek-Jad pet is 1/100 from a Jad killed on a Slayer task, 1/200 otherwise (Wiki: TzTok-Jad,
  drops). The cave answers `npc-drops:tertiary-chance` from whether the kill was on task when it was credited (the
  last Jad of a task has ended it by the pet roll), else by asking `slayer:on-task`.

## Elite Karamja Diary

- **Double TokKul** from the Fight Cave, the Inferno and TzHaar-Ket-Rak's Challenges. Each pays
  through `diary:tokkul { player, amount }`, which `AchievementDiaries.plugin.js` doubles once the
  Karamja elite tier is complete. The amount is doubled wherever it is paid: a finished run, a run
  ended early or lost, and a challenge's partial reward. The text of the Ket-Rak and Inferno lines
  shows the amount actually paid; the Wiki does not say whether live shows the base or the doubled
  figure there.
- **Resurrection.** Once a day (UTC), on reaching 0 hitpoints in the cave, a player who has the
  elite tier carries on instead of dying. The Wiki's 5 March 2015 changelog entry adds "if you already own a fire
  cape"; the current Death and Karamja Diary text name only the diary, so no fire cape is required here. Recorded
  (second live run): it plays like a death up to the respawn, the death animation 3 ticks after 0 hitpoints, then 7
  ticks after, where a death would move the player out, the animation stops, every stat is back to its level (boosts
  gone, hitpoints and prayer full), and "<col=0b610b>The blessing bestowed upon you for completing the Karamja elite
  diary empowers you to continue. Carry on the fight!" comes; varbit `karamja_fightcave_ressurection` goes to 1. The
  monsters let go meanwhile and come on again after. Ours holds the player still and untargetable for those 7 ticks
  rather than running the death, whose hooks would count a death elsewhere; pending hits and poison are dropped. The
  day is saved per player (`tzhaar:fight-cave-resurrected-on`), and the varbit is sent again at login that day.
  The use and the stats coming back are saved together (`tzhaar:fight-cave-resurrecting`): a logout in those 7 ticks
  restores the stats before its save, and any other save (a restart, the periodic one) restores them at the next login.

## Bots

- `boss_fighter` with `boss: "tztok-jad"` plays all 63 waves with a bow from the middle of the cave
  (`bot-scripts/boss-fighter/Waves.BotScripts.js`), and packs again at Mor Ul Rek's outer bank. What the monsters use, the
  order to kill them in and the animations of their blows are `tzhaar/Facts.TzhaarFightCaves.js`, read through
  `sdk.data.server.bossFight("TzTok-Jad")`.
- An expert prays by their turns: each monster strikes every 4 ticks from the last blow it was seen to strike, so the prayer
  up is the one against whoever is next. The average and learner kits keep the hardest hitter's up and die about waves 45 and 31.
- TzHaar-Ket-Rak's Challenges are `boss: "jaltok-jad"`: he is asked for the hardest challenge the player may enter, and a win
  is the game's own "Challenge duration" line. An expert puts the prayer against a Jad up for the one tick it counts and
  protects from the healers' melee in between. Facts: `tzhaarketrak/Facts.TzHaarKetRak.js`.

## Not covered

- Nothing else here: TzHaar-Mej-Jal's fire cape exchange (8,000 TokKul, or the cape for a 1/200 TzRek-Jad roll) is in
  `tzhaar/FireCapeExchange.TzhaarFightCaves.js`, from the Wiki's TzHaar-Mej-Jal page and transcript.
- Whether the diary journal reads `karamja_fightcave_ressurection` was not checked in game.
- Hardcore Group Ironman life loss on a death that the resurrection avoids.
- One-sample timing from the first live run, not applied: the wait between reaching the cave entrance and being put
  inside is about 2 ticks (here 1).
- A monster killed while walking: on live its death animation waited until it had stood still 2 ticks (up to 3 ticks
  after the killing hit instead of 1, over 119 recorded deaths), which also holds back a Tz-Kek's split and the next
  wave. That is the general NPC death, not changed here.
- The 1-tick gap between the player moving out after a death and TzHaar-Mej-Jal's line (ours says it on the move).
- How a Yt-HurKot lets go of the player (issue #6492, point 3): the rule above comes from two cases. In the first live
  run, healers that had fought the player went back to healing Jad, but when exactly they let go is not shown. The
  ninth run and the first each show two of the four healers let go together, on the same tick, with the other two
  fighting on — what picks the two is not explained (time, distance and damage taken all fail over the 8 healers).
- How long a healer left alone keeps healing Jad silently: the recordings show it in bursts of two heals (ticks 54 and 58,
  101 and 105, and so on), each ended by the player hitting the healer again. Ours keeps it up as long as Jad is
  under full health, as healers left alone are played to do; no recording has one left alone that long.
- Whether Jad above half health is healed by a healer in combat with him: every heal of that kind came with him
  under half (the silent one is recorded above half, at 139 to 146), so the in-combat gate is the Yt-MejKot's,
  untested above it.

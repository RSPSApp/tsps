---
quest: Death Plateau
key: death_plateau
status: passed
tested: 2026-10-23
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# Death Plateau

Harold's IOU, stone balls, Saba's cave, Tenzing/Dunstan chain and the secret trail were played naturally to Denulth. Rewards paid once and persisted.

## Findings

- **fixed** Shared dialogue runner now continues explicitly true linear sibling conditions.
- **fixed** The quest starts, and moves on at Eohric and Harold, with the line live moves it on; leaving the talk before that line, or giving another answer, changes nothing. Tenzing's boots come with "OK, I'll get those for you."

## Public recordings

All on rsprox.com, normal worlds, each playing the whole quest. The first two have the ticks the section below
gives for local 1001683 and local 1001800, so they are the same recordings.

| Recording | Date | Revision | World | Ticks |
| --- | --- | --- | --- | --- |
| [3fcb0403](https://rsprox.com/recordings/3fcb0403010546d3b54fd899e04a13cc/?from=2230&to=2267#t2267) | 2026-11-02 | 241 | 406 | 2230-3867 |
| [8fd9be94](https://rsprox.com/recordings/8fd9be94da2142159ab9018bb7c331c7/?from=23900&to=23925#t23925) | 2026-11-05 | 242 | 306 | 23900-25431 |
| [105a3ef2](https://rsprox.com/recordings/105a3ef2f012432689795ce221c7ac21/?from=9680&to=9713#t9713) | 2026-11-17 | 242 | 358 | 9680-11425 |
| [dd560675](https://rsprox.com/recordings/dd5606754e6e443e95fc6a6ff5bd0e10/?from=4860&to=4886#t4886) | 2026-12-11 | 243 | 516 | 4860-6414 |
| [617bcca1](https://rsprox.com/recordings/617bcca175814499a883d0959ff2959c/?from=2200&to=2233#t2233) | 2026-12-14 | 243 | 622 | 2200-3595 |

## Journal

`server/plugins/quests/deathplateau/Journal.DeathPlateau.js` has a page for every part-step.

- No recording we have opens this journal and the OSRS Wiki has no transcript of it. RuneScape 3's quest was rewritten, so its
  journal tells another story and is not used.
- **Quest Helper's texts** (DeathPlateau.java), letter for letter, as it compares them with the live journal: "Saba says that there is
  a sherpa living", "I found the sherpa's house", "Dunstan will help me if I get his son signed up for the Imperial", "I have given
  Dunstan the certificate to prove that his son has" and "I should go and tell Denulth I've completed my mission.".
- **Ours:** all the other words, after what the quest's own dialogue says, and which lines are struck out. OSRS may word them
  differently until a recording shows them.

## Runs

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q017); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage 0, linked across three server runs.
- **Result:** varp 314 = 80; QP 0->1, Attack +3,000 XP, steel claws x1.
- **Checked:** repeat dialogue (Denulth), relog, logout/offline, full-bag certificate recovery.
- **Not checked:** Other recovery, alternate dialogue and overlay unchecked; Invulnerability used during optional troll encounters.
- **PRs:** [#1107](https://github.com/RSPSApp/tsps/pull/1107).

### 2026-11-03 · offline Harold gambling regression

- Replaced the automatic 60-coin IOU with a wager prompt, the cache's native `death_dice` interface 99, Harold/player dice animations, Roll and Continue, real wins/losses and the existing outcome transcript. The ale and Blurberry routes remain available.
- [Wiki quest guide](https://oldschool.runescape.wiki/w/Death_Plateau): Blurberry guarantees a win, and an IOU requires a 60–1000-coin bet. The [quick guide](https://oldschool.runescape.wiki/w/Death_Plateau/Quick_guide) explicitly recommends 101 to bankrupt him immediately. Initial 100 coins and an IOU when a qualifying win exceeds his remaining money follow from that guidance; an exact 100-coin win exhausts the cash without leaving a debt.
- The [canonical transcript](https://oldschool.runescape.wiki/w/Transcript:Death_Plateau) warns that backing out after Harold rolls forfeits the stake. The imported transcript supplies amount validation, pre-roll lines and winning/losing/IOU dialogue; generated JSON is unchanged.
- Cache `osrs-241_2026-10-20`: `death_dice` group 99, Roll child 28, Continue child 30, `dice_idle` 1149 and `dice_roll_1`–`dice_roll_6` 1150–1155. The [pinned cache dump](https://github.com/Joshua-F/osrs-dumps/blob/6e5033af6215963581a51b348f452320ff18f0f6/interface/death_dice.if) confirms the two dice per side and native components.
- Native `ClientConnection` regression covers NPC dialogue, numeric input, the two different widget packet routes, repeat clicks, wins/losses, drunk wins, limits, forfeit/cancel, changed position/coins, IOU recovery after closing/disconnect, full inventory and coin-stack overflow. Existing progression checks remain in the same suite: `cd server && node --test tests/qh728-q017.test.cjs` after building.
- **Limit:** no usable live dice capture or independent tie rule was found. Equal sober totals return the stake; that is a disclosed inference. Native animation sequences are used, but exact timing and jingles are not claimed as captured. No interactive client/server test was run.
- **Scope:** the seated soldier and boots/certificate reports are tracked separately in [#1979](https://github.com/RSPSApp/tsps/issues/1979).

## Live capture parity (issue #4032)

From rsprox captures **local 1001800** (rev 242) and **local 1001683** (rev 241), both the whole quest. The
ticks below are 1001800's. Where these differ from the Wiki transcript, the Wiki's wording is kept.

- **Varp 314** only ever takes 0, 10, 20, 30, 40, 50, 55, 60, 70 and 80. The balls placed set 70 (tick 24537), and
  Saba, Tenzing, Dunstan, the map and the scouting change nothing until 80. The plugin keeps its finer saved
  stages (65-78) and sends all of them as 70 (`varpValue`). Quest Helper keys its last section on 70.
- **Stage lines** (all five public recordings agree; ticks of 617bcca1): 10 with Denulth's "Well citizen, the
  Prince is fond of puzzles..." and the "You've started a new quest" message (2233), 20 with Eohric's "Harold is
  staying at the Toad and Chicken." (2291), 30 with Harold's "I don't want to talk about it!" (2380), 40 with
  Eohric's "Hmm. Harold has got in trouble..." (2438). The climbing boots are in the pack with the player's "OK, I'll
  get those for you." (2945); Tenzing's box about them comes two lines later (2952).
  With a full pack they drop to the floor: the Wiki's transcript says of the replacement pair "Drops to floor with no
  inventory space."; the first pair does the same here (inferred). No public recording shows a full pack.
- **Hand-over boxes.** Each hand-over is an item box: objectbox 193 with the item, or objectbox_double 11 for the iron
  bar with the climbing boots and for the trout with the bread. The knocks and "Harold is so drunk..." use
  messagebox 229. Live sends the line to chat together with the box (gamemessage plus mesbox). "Harold has given
  you some of your winnings!" is the box alone (tick 24394). The Wiki's {{mes}} twin after each {{tbox}} is
  therefore not sent a second time.
- **Chat heads.** 151 lines carry the animation live sends with them (`plugins/quests/data/death-plateau-chatheads.json`).
  135 are in five rsprox.com recordings, revisions 241 to 243, which agree on every one. The other sixteen rest on the
  maintainers' reading of two rsprox.net recordings, 3252 and 3250 (revision 233, a normal world, made after the
  quest). A recorded line repeated in a talk none of the seven shows has its recorded head there too (inferred); other
  lines are not in these recordings and are as before, nearly all with the default. Live also holds varbit `busy` (12393)
  during the talks of the five, which is not sent. The talks' ticks:
  - rsprox.net 3252: 4483-4486, 4582-4584, 4625-4629 (Eohric's castle menu once the equipment room is open), 5393
    (Saba outside his first talk).
  - rsprox.net 3250: 11772-11776 (Denulth on the White Knights).
  - 3fcb0403010546d3b54fd899e04a13cc: 2175-2270, 2309-2336, 2387-2414, 2477-2498, 2549-2617, 2645-2687, 2709-2752,
    2931-2999, 3070-3171, 3244-3305, 3345-3412, 3465-3504, 3591-3594, 3617-3655, 3741, 3788-3860.
  - 8fd9be94da2142159ab9018bb7c331c7: 23765-23778, 23831, 23861-23931, 23993-24021, 24072-24101, 24160-24180,
    24239-24300, 24321-24354, 24377-24418, 24588-24656, 24725-24806, 24873-24931, 24981-25032, 25082-25111,
    25199-25249, 25337, 25372-25423.
  - 105a3ef2f012432689795ce221c7ac21: 9616-9717, 9765-9791, 9853-9886, 9949-9964, 10021-10128, 10153-10192,
    10478-10494, 10519-10557, 10621-10705, 10777-10815, 10838-10842, 10879-10942, 10989-11022, 11116-11165, 11251,
    11294-11301, 11362-11401.
  - dd5606754e6e443e95fc6a6ff5bd0e10: 4808-4890, 4931-4955, 5010-5038, 5075-5088, 5136-5236, 5262-5294, 5421-5475,
    5534-5606, 5694-5737, 5774-5817, 5876-5903, 6248-6280, 6340, 6370-6408.
  - 617bcca175814499a883d0959ff2959c: 2165-2236, 2273-2295, 2354-2380, 2430-2441, 2496-2596, 2622-2650, 2776-2824,
    2882-2949, 3013-3048, 3086-3123, 3180-3202, 3434-3463, 3522, 3553-3589.
- **Ale** (ticks 24262-24271): after the box's continue, Harold plays human_eat (829) at +2 and says "Arrh. That
  hit the spot!" at +5.
- **Blurberry special** (ticks 24311-24321): human_eat at +1, an overhead "Wow!" at +4, the stunned spotanim (80)
  at height 124 at +7, then "Now THAT hit the spot!" at +10.
- **Dice** (ticks 24357-24376, the same in 1001683): on opening, varps if1/if2 (261/262) select the coin-pile
  model (7 for 101 coins, following coins' stack thresholds 2/3/4/5/25/100/250/1000/10000). Opening also sends
  "Harold rolls...", sets the four dice to dice_idle, hides Roll and Continue, fills in the name and both stakes,
  and runs toplevel_mainmodal_open. Harold's dice land at +3 and +6, each with dice_shake (1475). Roll appears at
  +9 with "Your roll...". The player's first die lands on the Roll click and the second 3 ticks later. Continue
  appears 3 ticks after that, with the result of the dice and its jingle: 93 "Bad Roll" (captured), or 94 "Lucky
  Win" (Wiki cacheid). Both recordings show "You lose!" while a drunk Harold still pays out.
- **A tie on the dice** says "No winner!" with no jingle: rsprox.com 105a3ef2f012432689795ce221c7ac21 tick 10151
  (Harold drunk, 1 and 2 against 2 and 1). A drunk Harold pays out after it as after any roll. A sober tie has no
  public recording; that it says the same and returns the stake is ours.
- **Doors.** Tenzing's front door (3745) and back door (3746) are pass-through doors. The doorway gets inviswall
  38848, the open door 14975 goes on the tile east or north, and door_open (62) plays. The player steps through
  and the door is back two ticks later (ticks 24737, 25196, 25264). Before Tenzing has given his boots, opening
  the front door from outside plays the knock box with knock_knock (1735). After Saba, Tenzing lets the player
  in on the continue of "Oh...OK. You'd better come in then." Before Saba, the Wiki's "No milk today!" ends it.
- **Stone mechanism:** "The equipment room door has unlocked.", varp 314 60->70 and unlock_and_move (1473), all on
  the fifth ball's tick.
- **Scouting** (tick 25337): "You can see that there are no trolls on the secret path." and "You should go and speak to
  Denulth." go to chat together with the player's own line. It triggers at 2864,3609 (2865 in 1001683).
- **Completion scroll:** "1 Quest Point", "3,000 Attack XP", "Some Steel Claws" and "Ability to make Claws", with the
  steel claws at zoom 400 placed at 78,128, and jingle 152. The same in five rsprox.com recordings:
  3fcb0403010546d3b54fd899e04a13cc tick 3867, 8fd9be94da2142159ab9018bb7c331c7 tick 25427,
  105a3ef2f012432689795ce221c7ac21 tick 11406, dd5606754e6e443e95fc6a6ff5bd0e10 tick 6412 and
  617bcca175814499a883d0959ff2959c tick 3592.
  Open differences on those ticks: live also fills the run energy (3487 to 10000 in the last one), runs script 5931
  (buff_bar_start) with struct 4499 and, in the two revision 243 recordings, sets varp 6239 to 23. None of these is
  sent; they belong with the shared completion code.
- **Death Plateau notice** (warning 24, cws_warning_24 581, varbit 3872): it opens on the first step into the
  zone 2832-2839 x 3592-3599. It is captured from the west at tick 25305, from the south in local 1001997, and
  on later visits in local 1001676.
- **Scouting's tick:** the messages and the player's line come on the tick after the step to x 2864 or 2865, and the
  player runs on under the line: rsprox.com 3fcb0403010546d3b54fd899e04a13cc ticks 3740 and 3741,
  8fd9be94da2142159ab9018bb7c331c7 25336 and 25337, 105a3ef2f012432689795ce221c7ac21 11250 and 11251,
  dd5606754e6e443e95fc6a6ff5bd0e10 6339 and 6340, 617bcca175814499a883d0959ff2959c 3521 and 3522. A player who dies
  before that tick is told nothing; that is ours, no public recording shows it.
- **Stile** (3730): it crosses from 2817,3562 to 2817,3563 with human_walk_style (839) and exact_move at cycles
  30-94, with no message (5 crossings in 1001676, 1001683 and 1001800).
- **Stone balls:** they lie as live has them (x 2893: red 3565, blue 3564, purple 3563, green 3562, yellow 3561).
  They respawn after the Wiki's 10 ticks (Stone ball infobox).
- **Drunk Harold's jingle:** a drunk Harold pays out after "You lose!" with Bad Roll (93), as both recordings show.
- **Recorded differences, not followed:** the stone balls come back 8 ticks after a pickup in both recordings (1001800 ticks 24484-24539),
  where the Wiki says 10. Every live dialogue line in 1001800 is in the transcript data.

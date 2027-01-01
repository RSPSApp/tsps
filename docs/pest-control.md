# Pest Control

The Void Knights' Outpost minigame (`server/plugins/minigames/PestControl.plugin.js`, with its
parts in `server/plugins/minigames/pestcontrol/`). Behaviour is from the OSRS Wiki and rsprox
captures; this page holds the capture facts the plugin relies on.

## Leaving the lander and the island

Each boat has its own jetty tile, the one beside its gangplank where the player stood before
boarding. Every way off a lander or the island ends there, not at one shared outpost tile
(rsprox.net recordings 4004, 4020, 4021, 4023, 4029, 4030, 4031, 4040, 4041, rev 237):

| Boat | Gangplank | Jetty tile (`returnLocation`) | Lander tile |
| --- | --- | --- | --- |
| Novice | `pest_lander_gangplank` (2658, 2639) | (2657, 2639) | (2661, 2639) |
| Intermediate | `pest_lander_gangplank_2` (2643, 2644) | (2644, 2644) | (2640, 2644) |
| Veteran | `pest_lander_gangplank_3` (2637, 2653) | (2638, 2653) | (2634, 2653) |

- **Lander ladder** (`pest_lander_ladder`, `_2`, `_3`, "Climb"): the filterable (spam) line
  "You leave the lander.", the lander overlay closes and the player is on the jetty tile.
- **The in-game Squire's Leave** (`pest_squire_instance`, op 3): no message. The player
  arrives beside him, and two ticks after that they are on their boat's jetty tile
  (recordings 4031 tick 611-613, 4040 tick 563-565).
- **The in-game Squire's Talk-to** plays the generated "minigame dialogue / standard dialogue"
  (`Squire (Void Knights)` in npc-dialogues.json): "Be quick, we're under attack!", then the
  menu What's going on? / How do I repair things? / I want to leave. / I'd better get back to
  it then. (recording 4030). "I want to leave." ends with "Away you go then, the lander will
  take you back."; the box closes and the next tick the player is on the jetty tile, again
  with no message (recording 4030 ticks 65-70).
- **The end of a game** returns everyone to their boat's jetty tile (recordings 4029, 4031,
  4040, 4041).
- A player who logs out in a game is saved on their boat's jetty tile. One who logs in inside
  the game bounds with no game to return to (a server restart) is put on the novice tile.
  Ours: the novice tile there, as the boat isn't known.

## Repairing barricades and gates

Barricades (`pest_barricade_*`) and gates (`pest_wall_gate_*`) are repaired with op 3, Repair,
one stage a click (rsprox.net recordings 4014, 4020, 4023, 4025, rev 237):

- With a hammer and logs: `pest_repair` (seq 3931) and synth 1728 the tick the player reaches
  it, one log gone, and the loc one stage up (`_destroyed` -> `_damaged_2` -> `_damaged_1` ->
  `_fixed` for a gate, `_destroyed` -> `_damaged` -> `_fixed` for a barricade), 5 Crafting XP
  and `pest_activity_counter` up 8 (clicks at recordings 4020 tick 105, 4023 tick 58, 4025
  ticks 259-791). No chat line. With an Imcando hammer, main or off-hand, worn or in the pack:
  `pest_repair_imcando_hammer` (8918; rsprox.com 09750be93252494da2f9a660229b5d61 tick 209, revision 241, normal world 344).
- No hammer: "You'll need a hammer to make any repairs!" (click at recording 4020 tick 99). No logs:
  "You'll need some logs to make any repairs!" (click at recording 4014 tick 570). Nothing changes.
- Open or Close on a destroyed gate: "It's been totally destroyed!", and the gate stays as
  it is (clicks at recording 4025 ticks 251 and 257). At damage 2 (`_damaged_2`) the gate
  cannot be moved either: "It's too damaged to be moved!" (4025 tick 264); only damage 0
  and 1 gates open and close, and clicking the healthier leaf moves only that leaf: a
  partner at `_damaged_2` or destroyed stays as it is (4025 ticks 752-754). A partner at
  `_damaged_1` moves with it.
- Ours: the refusals answer on arrival, as the repair does; the captures show them a tick
  after it.

## Exchanging commendations

[World 344, revision 241, 24 October 2026](https://rsprox.com/recordings/da2b210f62b1473581aec5269a7b42b2/?from=37&to=63#t51)
shows Exchange at tick 37. The server sends the balance in varp 261, runs script 2524 with
the ordinary window size and opens 243 with Confirm enabled on slots 0 through 31 of 243:6.

At tick 51 the player confirms slot 31. One Void seal(8) costs 10 points, leaving 18 of 28.
The shop closes, sound 1374 plays and a message box names the reward, with the remaining balance in dark red below it.
At tick 57 the player clicks the Knight's Exchange again with that box still up.
The recording includes a collection log unlock. The existing collection log plugin handles that
separately, and opens its pop-up before the message box; live opens it after, on the same tick.

Every other recorded purchase does the same
(rsprox.net [4004](https://rsprox.net/download/4004), [4011](https://rsprox.net/download/4011) and
[4013](https://rsprox.net/download/4013), revision 237, April 2026, normal members world 367):

| First line of the box | Recording |
| --- | --- |
| The Void Knight has granted you 560 Attack XP. | 4011 tick 17 (1 point) |
| The Void Knight has granted you 288 Prayer XP. | 4004 tick 3541 (1 point) |
| The Void Knight has given you a seed pack. | 4011 tick 759 |
| The Void Knight has given you Void Knight Gloves. | 4013 tick 1108 |
| The Void Knight has given you a Void Knight Mage Helm. | 1002469 tick 6875, as read by the reviewer of pull request 11944 |
| The Void Knight has given you a Void Knight Seal. | da2b210f tick 51, 4011 tick 1746 |

- **Continue reopens the shop:** script 2524, 243 and its Confirm events again, then the box closes. All seven
  recorded Continues do it: 4011 ticks 19, 526, 763, 1634 and 1749 and 4013 tick 1110 on the input's tick,
  4004 one tick later (3545, 3546). Ours: a window opened over the box meanwhile stays, and the shop stays shut.
- **No space:** a box in the shop's place, no sound, no points taken, and Continue reopens the shop. A seed pack
  says "You need at least 3 empty inventory slots to take a seed pack." (4011 tick 523, none free; tick 759 sells
  one with exactly three free). A seal says "You didn't have enough free space to carry it." (4011 tick 1632).
  The seeds are rolled only after the three slots are found. The player at tick 523 held no seeds, so whether held
  seeds lower the number is not recorded; here they do not.
- **Inferred, no recording found:** the words for the other skills, the 10 and 100 point rows (whole XP, with the
  thousands comma live uses in a lamp's box), the herb and mineral packs, the mace, top, robes and the Ranger and
  Melee helms; the second refusal for everything but the seal; and the chat lines for a level or a balance that is too low.
- **Level-ups:** a level gained from an XP reward is announced once the shop is closed. Also inferred: live keeps a
  quest reward's level-up back while the completion scroll is open in the same place.

The [reward table](https://oldschool.runescape.wiki/w/Void_Knights%27_Reward_Options)
and cache enum 2286 give prices.
Confirm works as long as Exchange is the open window; another window in its place refuses it.
A skill at 200 million XP is refused before any points are spent. A pack must fit in full,
including multiple rolls of the same seed near the stack limit.

## Void seal

Rub, in the inventory or worn, is `pestcontrol/VoidSeal.PestControl.js`. From rsprox captures
(rsprox.net recordings 4015 and 4017, rev 237) and the Wiki's Void seal page:

- **In a game, with a pest on or next to the player's tile:** "You unleash the power of the
  Void Knights!". The player plays `pest_magic_attack` with spotanim
  `pest_spiral_attack_on_player`, and each of those pests gets `pest_spiral_attack_on_enemy`
  and a hit, and plays its own defend seq if it survives (`defiler_defend`, `torcher_defend`,
  `shifter_defend`). A pest swinging that tick keeps its attack. The seal loses a charge in
  the same slot (seal(7) becomes seal(6)). Pests two tiles away aren't hit (recording 4017,
  ticks 228-300).
- **Damage:** 8-12 (Wiki). The three pests one rub hit all took 11 (recording 4017, tick 237),
  so it is rolled once per rub. The hitsplats are the "others" type even for the player who
  rubbed it, so the hit has no source. The Wiki says the seal adds nothing to the activity bar,
  and with no source it doesn't. The health the hit really takes is still put on the pest's
  damage list under the player, so a pest the seal alone kills dies as the match's (a splatter
  still explodes); that list isn't the activity bar.
- **The lock:** each unleash sets busy (varbit 12393) to 1 and back to 0 three ticks later
  (recording 4017: 228-231, 237-240, 282-285, 292-295, 300-303, 340-343, 349-352). A rub inside
  it, up to and including the tick busy clears, gets no answer and keeps its charge (the click at
  tick 343, three ticks after the unleash at 340), so a double click is one rub.
- **No pest that close:** "There are no monsters near you!", and the charge is kept (recording
  4017, ticks 58, 113, 221, 303).
- **The last charge** (seal(1), worn, recording 4017 tick 349): both messages, then "The seal
  dissolves as the last of its power is unleashed!", and the neck slot empties.
- **Off the island:** "You can only use this whilst in Pest Control.", and the charge is kept
  (recording 4015).

Ours: portals, the Void Knight and the Squire are never hit. The Wiki says "nearby Pests", and
no capture shows a portal next to the player taking the seal's spotanim.

## Dodgy Squire

`plugins/minigames/pestcontrol/DodgySquire.PestControl.js`. The Dodgy Squire, just north of the
outpost bank, buys Void Knight equipment back for Commendation points.

- **Rates** (Wiki, Dodgy Squire): 80% of the reward shop price. Mace, top and robe 200, gloves 120,
  each helm 160, elite top and robe 360. (l) pieces pay the same; the trouver parchment is not
  refunded. Void seals, (broken) pieces and anything else get "That's not really the sort of stuff
  I want." (chatcon1; rsprox.net recording 4013 tick 43 with a seal(7), local 1001545 with a
  seal(8). The Wiki transcript's line has no full stop; both recordings send one.)
- **Use a piece on him** (rec 4013 t856-901): the objectbox "<item>:<br>The squire offers you N
  Commendation points.", then the menu "<item>: Exchange for N points?" with Accept and Decline.
  Accept removes the piece from its slot, adds the points and he says "Deal!" (chathap1). Decline
  closes the chat. Live doesn't send the points varp (261) here; the reward shop sends it when it opens.
- **Talk-to** (rec 4013 t135-167): "Psst! Got any Void kit you don't want? ..." (chatshifty2), then
  "What if I do?" / "No, I don't.". After "What if I do?" (the player's chatquiz1) and his answer
  (chatshifty3), the chat ends with no Void kit. With Void kit, the objectbox "You show the squire
  some of your Void kit." shows the eligible piece nearest the bottom-right of the inventory (Wiki
  transcript), then the same offer and menu follow.
- **Points limit** (Wiki transcript): when the piece would take the player past 4,000 points he
  first says "Just so you know, you've got a lot of Commendation points already, so I can't pay you
  my usual rate.", and the offer is only what still fits. Ours: that line's chathead and the
  player's "No, I don't." keep the default chathead (neither is recorded).

Free PvP preset copies are excluded from both Talk-to selection and item-use offers.
Accept checks the actual inventory slot again, including its preset metadata, so replacing
an offered earned piece with a same-ID free copy cannot pay permanent points. Ordinary
earned untradeable Void remains refundable at the existing rates; only the existing preset
marker is barred. See [issue #7742](https://github.com/RSPSApp/tsps/issues/7742).

## Score board

The outpost's Score board (`pest_scores`, loc 27780, "View") shows how many games the player
has won on each lander (Wiki, Score board (Pest Control)). rsprox.net recordings 4006 (ticks
3050, 3084) and 4009 (tick 15408), rev 237:

- View sets the busy varbit (12393) to 1, runs `toplevel_mainmodal_open` [-1, -1], opens
  `pest_scores` (628) as the main modal and writes the counts as bare numbers to
  `pest_scores:novice` (628:8), `:intermediate` (628:9) and `:veteran` (628:10), in that
  order (4006 tick 3061, 4009 tick 15412).
- Closing it sets busy back to 0 (recording 4006 tick 3071).

The counts are saved with the player (`pest-control:wins`,
`server/plugins/minigames/pestcontrol/Scores.PestControl.js`). Ours: a game counts when it is
won and rewarded; whether live also counts a win refused for inactivity isn't captured.

## Lander overlay, match HUD, shield drops, and end dialogues

From rev 241–243 normal-world (World 344) RSProx captures on `rsprox.com`
([`4f31d74ab669468ca4f8c49ec938373b`](https://rsprox.com/recordings/4f31d74ab669468ca4f8c49ec938373b/?from=87&to=116#t87) rev 241 `2026-10-24`,
[`09750be93252494da2f9a660229b5d61`](https://rsprox.com/recordings/09750be93252494da2f9a660229b5d61/?from=121&to=176#t122) rev 241 `2026-10-24`,
[`4cd67af4969548c5832724c25f7b1696`](https://rsprox.com/recordings/4cd67af4969548c5832724c25f7b1696/?from=114&to=143#t115) rev 241 `2026-10-24`,
[`da2b210f62b1473581aec5269a7b42b2`](https://rsprox.com/recordings/da2b210f62b1473581aec5269a7b42b2/?from=96&to=98#t97) rev 241 `2026-10-24`,
[`0ced99abe6c245cab031e622b7e68db4`](https://rsprox.com/recordings/0ced99abe6c245cab031e622b7e68db4/?from=3337&to=3370#t3338) rev 241 `2026-10-24`,
[`ef2210140f2648d58487a02e039f52bc`](https://rsprox.com/recordings/ef2210140f2648d58487a02e039f52bc/?from=20&to=32#t21) rev 241 `2026-10-24`,
[`de2c5eaef05c4ebeb9223d68d0d2ef73`](https://rsprox.com/recordings/de2c5eaef05c4ebeb9223d68d0d2ef73/?from=185&to=188#t185) rev 243 `2026-12-13`,
[`9855a47e0d104603b2ce735022a14b10`](https://rsprox.com/recordings/9855a47e0d104603b2ce735022a14b10/?from=21&to=26#t24) rev 243 `2026-12-16`)
and the pinned rev 243 cache:

- **Lander combat-level refusal** (`09750be9` t122, `da2b210f` t97): opens a message box
  (`229`) with `"You need a combat level of <level> to use this lander."`.
- **Lander refusal at 4,000 points** (Wiki, Pest Control: "the squire will not let you board a boat while
  in possession of 4,000 points"): opens the same message box. No recording or transcript has the words, so
  `"You can't board the lander while you have 4,000 commendation points."` is ours.
- **Boarding the lander (`407`, `pest_lander_overlay`)** (`09750be9` t141, `4f31d74a` t303,
  `ef221014` t21, `de2c5eae` t21, `9855a47e` t24): no chat line is sent. Opening `407` sets
  `407:20` (`pest_lander_over_level`) to the boat tier name (`"Novice"`, `"Intermediate"`,
  `"Veteran"`), `407:4` to `"Players Ready: <n>"`, `407:5` to `"Pest Points: <n>"`, and sends
  `if_setanim` with `pest_skill_banner_billowing` (seq `6874`) to `407:7`
  (`pest_lander_overlay:banner`). Note: live also sends `if_setmodel_v2` (`27182` Novice in
  `de2c5eae` t21 / `9855a47e` t24; `27187` Intermediate in `09750be9` t141 / `4f31d74a` t303 /
  `ef221014` t21; Veteran uncaptured) to `407:7`, which in the rev 243 cache is a `type=0`
  layer above `407:8` (`banner_model`, `type=6`), so sending `if_setanim` to `407:7` matches
  live wire traffic rather than animating `407:8` in the renderer; `if_setmodel_v2` is omitted
  here because Veteran's banner model ID is not captured and `407:7` is a layer. Ours: `407:3`
  keeps the `MM:SS` / `--` countdown text (live captures show `"Next Departure: ~60 secs"` at
  `4f31d74a` t303, `"~40 secs"` at `ef221014` t21, `"~30 secs"` at `9855a47e` t24,
  `"Shortly..."` at `09750be9` t141, and `"When available"` at `de2c5eae` t21, while
  `< 5 players` and full 5-minute waits were not captured).
- **Game start** (`4f31d74a` t87, t507; `09750be9` t148; `4cd67af4` t115; `de2c5eae` t23): no
  chat line is sent; opens a Squire NPC dialogue (`231`, NPC `2949` `SQUIRE_12`, speaker
  `"Squire"`, seq `617` `chatang4`):
  `"You must defend the Void Knight while the portals are unsummoned. The ritual takes twenty minutes though, so you can help out by destroying them yourselves! Now GO GO GO!"`
- **Match overlay (`408`, `pest_status_overlay`)** (`4f31d74a` t87–285, `09750be9` t148–442,
  `de2c5eae` t185–188):
  - `408:5` (`pest_status_over_time`): whole minutes remaining (`"20 min"` for ticks 0–99,
    `"19 min"` from tick 100, etc.; `4f31d74a` t186->t189, `09750be9` t247->t250, t346->t349).
  - `408:6` (`pest_status_over_health`) and `408:7` (`pest_status_over_dam`): bare numbers
    (`"200"`, `"0"`, `"86"`) beside the cache's Void Knight and crossed-swords icons (`408:3`,
    `408:4`).
  - `408:6` and `408:21`–`24` (`pest_status_porttxt1`–`4`) colour green (`992`) at `65` and
    above and red (`31744`) at `64` and below (`0ced99ab` t3338/t3368: Knight `65` green, `67`
    green; `de2c5eae` t185/t188: Knight `66` green / `64` red; `4cd67af4` t2341: Knight `64`
    red; `09750be9` t397/t403: portal `68` green / `64` red, t406/t409: Knight `70` green /
    `62` red, t1080/t2276: Knight `69` green; `4f31d74a` t279: portal `69` green).
  - Portal shields (`408:26, 28, 30, 32`) start visible in the cache and receive
    `if_sethide(..., true)` once dropped. Destroyed portals set `408:21`–`24` to `"0"` and
    send `if_sethide` `false` on `pest_status_port1`–`4` (`408:13`–`16`); `408:17`–`20`
    (`model=-1`) are never written.
- **Shield drops** (115/115 first shields at +27 ticks and 326/326 intervals at +50 ticks
  across all 8 match recordings — 6 rev 241 and 2 rev 243 — of the 10 World 344 `rsprox.com`
  Pest Control captures; the other 2 are rev 241 outpost/lander visits `da2b210f` and
  `ef221014` — e.g.
  `4f31d74a` t87->114->164->214->264, t507->534, t902->929, t1412->1439; `09750be9` t148->175;
  `4cd67af4` t115->142): first shield drops 27 ticks after arrival, then every 50 ticks. Chat
  line is plain `gamemessage` with colour before direction
  (`"The <colour>, <direction> portal shield has dropped!"`: `purple, western`,
  `blue, eastern`, `yellow, south-eastern`, `red, south-western`). Two ticks later the Void
  Knight shouts `"The <colour>, <direction> portal shield is down!"` overhead (`4f31d74a`
  t114->116, t534->536; `4cd67af4` t142->144).
- **Match end jingles and dialogues**:
  - **Rewarded win** ([`4f31d74a` t286–295](https://rsprox.com/recordings/4f31d74ab669468ca4f8c49ec938373b/?from=286&to=305#t286),
    `09750be9` t1631, `de2c5eae` t291–298, `9855a47e` t396–398): plays jingle `145` and opens a
    two-step dialogue — the boat's Squire (`boat.squireId`, speaker `"Squire"`, seq `569`
    `chathap3`) with
    `"Congratulations! You managed to destroy all the portals! We've awarded you <n> Void Knight Commendation points. Please also accept these coins as a reward."`,
    followed by a message box (`229`):
    `"<col=000080>You now have <col=800000><total><col=000080> Void Knight Commendation points! You can speak to a Void Knight to exchange your points for rewards."`
    (reading the post-clamp total capped at 4,000). Ours: 20-minute survival wins were not
    captured and reuse this reward dialogue. Ours too: coins the inventory has no room for fall
    at the player's feet on the jetty (every recorded win had room).
  - **Inactivity win** ([`4f31d74a` t711–712](https://rsprox.com/recordings/4f31d74ab669468ca4f8c49ec938373b/?from=710&to=714#t711)):
    plays jingle `145` and opens a message box (`229`):
    `"The knights noticed your lack of zeal in that battle and have not presented you with any points."`.
  - **Defeat** ([`4f31d74a` t1602–1605](https://rsprox.com/recordings/4f31d74ab669468ca4f8c49ec938373b/?from=1601&to=1606#t1602),
    [`09750be9` t464–467](https://rsprox.com/recordings/09750be93252494da2f9a660229b5d61/?from=391&to=468#t391)):
    plays jingle `144` and opens a Squire NPC dialogue (`231`, NPC `2949` `SQUIRE_12`, speaker
    `"Squire"`, seq `611` `chatsad2` / `VERY_SAD`):
    `"The Void Knight was killed, another of our Order has fallen and that Island is lost."`.

## The bot

`pest_control` (`plugins/bots/bot-scripts/minigames/PestControl.BotScripts.js`) boards its lander and plays the game with what a player
sees: the outpost, the portals and the pests' habits come from `sdk.data.server.bossFight("Pest Control")`
(`pestcontrol/Facts.PestControl.js`, read from the plugin's own tables), a portal's shield from the chat and its health from overlay 408.

- One in three guards the Void Knight and takes whatever attacks him within a Torcher's reach (10 tiles), spread over the nearest few. The
  others take each portal as its shield drops, some of them its Spinners first; with no portal open, everyone guards.
- An attack click opens no gate, so it goes through the gates first. A Brawler that blocks the way is killed.
- After a game it logs the outcome from the Squire's words, or from the coins paid out when a late click closed them.

In headless games (2026-12-26) a full lander won 29 of 30, ten to each lander. Ten players win on the novice lander and mostly lose on the
veteran one; five, the fewest a lander leaves with, lose on both.

The lander's countdown counts game ticks, not the looks its waiting players get: bots nobody watches are not processed every tick, and five
of them had not left after 3,000 ticks of a 500-tick countdown.

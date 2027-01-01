# Tears of Guthix

The weekly activity lives in `server/plugins/minigames/tearsofguthix/`; the quest
remains in `server/plugins/quests/quests/TearsOfGuthix.Quest.js`.

Behaviour follows the [OSRS Wiki activity guide](https://oldschool.runescape.wiki/w/Tears_of_Guthix_%28minigame%29),
[quest walkthrough](https://oldschool.runescape.wiki/w/Tears_of_Guthix#The_Light_Creatures)
and [Chasm of Tears](https://oldschool.runescape.wiki/w/Chasm_of_Tears).

- Juna checks the completed quest, two free hands, UTC seven-day cooldown and
  one new QP or 100,000 XP again when the admission dialogue ends. The first visit
  needs no new adventures. The completed quest journal reports both remaining
  days and XP/QP requirements. Reminders are on until Juna is told to stop
  (`133b499a` t18 and `303ae327` t21 offer "I don't want any messages ..." on a first
  visit under a minute after the quest): a red line on the first eligible login of a
  UTC day ([`609f0313`](https://rsprox.com/recordings/609f031316c9470aba33ec729ec9fa26/?from=0&to=19) t0,
  [`d6035f9f`](https://rsprox.com/recordings/d6035f9f10c947cfad52bed5c6c4ba6f/?from=0&to=15) t0).
  **Recorded difference from the Wiki:** the Changes of 23 June 2016 say "Players can now speak to Juna
  to enable a notification message that appears, once a day, on login, if they are eligible to drink the
  tears" ([minigame](https://oldschool.runescape.wiki/w/Tears_of_Guthix_%28minigame%29#Changes); the
  [Juna](https://oldschool.runescape.wiki/w/Juna#Changes) page says the same), so off until asked for. The
  recordings have it on with nobody having asked, and win: `609f0313` t0 (World 582, 2026-12-14) and
  `d6035f9f` t0 (World 535, 2026-12-16) show the message on the login between the quest and the first
  visit, and `133b499a` t18 (World 573) and `303ae327` t21 (World 424) then offer to turn it off. All
  four are revision 243, normal worlds.
- The cave is one shared, registered `Area`: players inside see each other, and so does
  anyone standing outside Juna (`303ae327` t60–t154;
  [`8d970671`](https://rsprox.com/recordings/8d9706716df346d59a2fd57bc9c27b09/?from=0&to=80) t1–t67, World 490,
  2026-12-21). Each visit has its own bowl and countdown. Everyone uses the world's one
  stream sequence, and each stream that lands on a wall also sends its 16-tick overlay
  timer (`add_overlaytimer_loc`, `5474`) to everyone with the wall in their scene
  (`8d970671` t11–t16). The rhythm is verified against
  four normal-world rev 243 captures ([`133b499a`](https://rsprox.com/recordings/133b499ae8044347901765b0006857f2/?from=22&to=45)
  World 573, [`303ae327`](https://rsprox.com/recordings/303ae32728ca472ebd5fcc4aed6c9c02/?from=6&to=28)
  World 424, [`1b129b1c`](https://rsprox.com/recordings/1b129b1ce3e843878fbbef7a854ec8f8/?from=5500&to=5590)
  World 473, and [`3501e226`](https://rsprox.com/recordings/3501e226db054b27b1dcbb7a6652c65d/?from=2310&to=2400)
  World 620), all six streams move on six consecutive ticks every 16 ticks.
  Scripted entry and exit walks past Juna lock player movement (`setBlockMovement`
  + `stepWhileHeld`) so wall or ground clicks cannot abort the walk (`133b499a`
  t53, t208; `303ae327` t54, t61). From the tick she opens, a player is by her tail
  after 2 ticks, inside after 5 and at the centre after 9; one standing beside her tail
  steps to it first and she opens the tick after (`133b499a` t52–t62, `303ae327` t53–t62,
  `8d970671` t54–t63). When time is up the walk out starts 2 ticks later, pauses a tick
  inside, passes her tail 2 ticks after that and is outside 2 ticks later (`133b499a`
  t200–t212, `303ae327` t225–t235, `8d970671` t279–t290). Time is one tick per QP: walk-in arrives at
  cave centre (`3257,9517,2`) and unlocks on the arrival tick (`t62`), followed
  by one free control tick (`t63`, no decrement) and QP countdown ticks
  (`133b499a` 137 QP t64–t200; `303ae327` 162 QP t64–t225). While collecting,
  only the 8 gameplay tabs are closed (Logout, Music, Chat-channel, Account,
  and Friends remain open) and Equipment swaps to the Tears panel (`276`).
  Reaching a weeping wall sends `cs2 915 [4]` (`p_arrivedelay`) on arrival+1,
  sets `tog_minigame_collecting` (`453`) to `1` and plays
  `tog_lean_forward_bowl` (`2043`, `frameStep` 5) with 0 tears on arrival+2,
  and begins collecting on arrival+3 (`133b499a` t66–t69, t80–t85, t96–t99;
  `303ae327` t77–t80, t220–t223; `1b129b1c` t5540–t5543; `3501e226`
  t2349–t2352). Clicking the same wall again plays the lean-forward again without
  stopping the tears (`3501e226` t2354, t2359; `1b129b1c` t5545, t5549). A green stream at 0 tears emits neither `varbit 455` nor synth
  `1793` (`303ae327` t72–t74). Moving off a wall while collecting still applies
  that tick's tear/green change before playing `tog_lean_back_bowl` (`2044`)
  and clearing varbit `453` to `0` (`303ae327` t90, t122, t139, t154, t170,
  t187, t203; `133b499a` t154). Timing out also plays `2044`, clears `453` to
  `0`, and sends `"Your time in the cave is up."` (gamemessage), and Juna plays
  `tog_snake_openclose` (`2055`) + synth `1797` as the exiting player reaches
  her tail (`3253,9516,2`; `133b499a` t210, `303ae327` t233, `1b129b1c` t5574,
  `3501e226` t2383). Outside the cave, `IGNORE_CLIPPING_FLAG` is cleared
  immediately while movement stays locked through `+5t` (with equipment
  changes, banking, and presets blocked until cleanup removes the stone bowl at
  `+5t`); on `+3t`, tabs reopen on the Skills tab, the 100-tear diary task completes
  (`8d970671` t293) and drinking starts (`"You drink the liquid..."`
  spam, `tog_drink_bowl` `2045`, synth `1796`), then two ticks later (`+5t`)
  the lowest eligible skill is awarded once — red
  `Tears collected: N (new personal best)` gamemessage when beating PB, hard
  Lumbridge diary bonus gamemessage when complete (recordings `960` t2062 and
  `910655` t2795), then `ChatType.SPAM` skill line (`133b499a`
  t212→t215→t217, `303ae327` t235→t238→t240). Logout, disconnect,
  death before the reward, shutdown, a teleport that has landed and a lost bowl discard
  the visit and remove its temporary state; the week stays available. A teleport still being
  cast or broken off, a window and an item that holds the player for a few ticks do not.
  When the XP gain is refused (`::lockxp`, a skill a league character has not unlocked), the
  drink, its league and diary tasks and the personal best happen all the same; the player is
  told, and only the XP and the week wait. These rules are ours: no recording shows one. `tog_countdown` (`5099`) is sent on the first tick and every fourth
  after it, then 0. Death cleanup happens before item protection/drop
  calculations, so the temporary bowl cannot become a kept item.
- Juna wakes (`2057`) when a player talks to her and sleeps (`2056`) once nobody is near
  her or in her cave ([Wiki](https://oldschool.runescape.wiki/w/Juna#Trivia)). In five
  recordings the player walks from 3 tiles away to 5 and she sleeps the tick after, so
  the 4 tiles used here are ours.
- A lit sapphire lantern attracts the light creatures over the chasm; both
  Attract and item-on-NPC work. The recorded attract line plays, the creature
  approaches for six or seven ticks, the player floats up (2046) and lands with
  the float-down animation (2047) after max(|dx|, |dy|) + 5 ticks (28 from
  y 9527, 30 from y 9529): 3224,9504 from the north ledge, 3224,9530 back from
  the south. The lantern used on a creature more than 8 tiles away is refused ("too far away to
  see you clearly"); from more than 10 the player walks to within 10 first. Attract walks to
  within 8 and is not refused ([evidence](quests/tears-of-guthix/README.md#the-crossing-s-reach)).
  A second click is ignored while a crossing is pending. The chasm
  rocks (6672 on the south shelf, 6673 by the north ledge) move the player to
  the tile beyond the rock (rock x ± 1), not a teleport to Juna's path. The
  static spawns now use the cache's `tog_light_creature_op` (5435), replacing
  the `tog_light_creature_carrying` (5784) form that has no Attract option.
  `npc-spawns.json` is maintained world data, as documented in [npc-spawns.md](npc-spawns.md).
  The same creatures carry the player down into the chasm in While Guthix Sleeps; see
  [its notes](quests/while-guthix-sleeps/README.md#into-the-chasm).

Cache identifiers were checked with `lookup-gameval.ts`: `tog_light_creature_op`
5435, `tog_player_float_up` 2046, `tog_player_float_down` 2047,
`tog_climb_slope_down` 2050, lit sapphire lantern 4702, south rocks 6672 and
north rocks 6673. No generated Wiki JSON was
changed.

Verification:

```sh
cd server
yarn build
node --test tests/tears-of-guthix.test.cjs tests/tears-of-guthix-chasm.test.cjs tests/loc-teleports.test.cjs tests/quest-plugins.test.cjs
```

The focused tests cover final admission checks, weekly eligibility, journal
status, daily reminders, lantern requirements, the chasm crossing and rock
steps, concurrent visits in one cave, shared stream colours, exact QP countdown,
diary XP once, logout, disconnect, death and shutdown cleanup.
The 459 quest-plugin, 12 minigame and 4 crossing tests passed.

Live MCP checks: the crossing was rechecked on slot 31 (`3131` client, `43731`
game, `49831` agent MCP). With a supplied lantern, ordinary Attract and
Climb/walking: a missing lantern was refused with the recorded line, the
crossing landed at 3224,9504,2 after the float-up/down, the south climb moved
to the tile beyond the rock (3238,9499,2 to 3240,9499,2), and walking returned
to Juna. The activity account checks used slot 18 and started from an
explicitly prepared quest-complete checkpoint with 44 QP. Story admitted it to
the cave (then a private copy per visit; this check predates the shared cave) with the equipped bowl, 44-tick countdown and drifting streams.
A wall click collected tears, teleporting was refused, and timeout returned it
outside with 18 tears, 180 Strength XP and PB 18. The next Story attempt was
refused for seven days.
The same refusal survived a server restart and relog. A second prepared account
disconnected during collection, rejoined outside with no bowl or countdown, and
was immediately eligible to retry.

Limits: the recordings pin the animations, message, landings, the six/seven-tick
approach and the max(|dx|, |dy|) + 5 float; the glide is a straight-line
ForceMovement, so its path has not been compared frame by frame with the
recorded per-tile walk. Non-PB drink chat wording and 0-tear exit drink behaviour were not present
in either rev 243 capture (both runs set a new personal best), so only new-PB
runs emit the `"Tears collected: N (new personal best)"` line. Live crosses Juna's
tail as one two-tile step; here it is two single steps that land on the same tick.
No browser animation/overlay capture
was made. The separate quest-helper branch also touches Tears travel and will
need normal merge review.

## Bots

The `tears_of_guthix` script (plan `tears_of_guthix_solo`) tells Juna a story, stays at a blue stream until it moves on, goes to the one that will run
longest and drinks: about 240 tears in 338 ticks. It stops after its visit, or when she wants it back another day. What it knows is
`Facts.TearsOfGuthix.js`, read as `sdk.data.server.bossFight("Tears of Guthix")`.

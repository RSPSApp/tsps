# Guardians of the Rift

The Runecraft minigame in the Temple of the Eye, built from the OSRS Wiki, live rsprox captures and
the cache. It is one plugin, `server/plugins/minigames/GuardiansOfTheRift.plugin.js`, with one
unit per part of the game in `server/plugins/minigames/guardiansoftherift/` (the Wintertodt layout).

Status: all six phases are built: the lobby, barrier, game loop, HUD and Power-up; mining, the
workbench, portals, rubble, Deposit Pool and essence pouches; the Portal Guardians and altars;
cells, barriers and rift guardians; the abyssal creatures and the fight; the rewards. The phases
are at the end.

## Sources

- **rsprox captures, rev 241 (normal worlds):** a recording on world 409 with three full games
  (October 2026) is the main source for timings, numbers and messages. A second one covers the
  temple entrance, the Bank Chest and the tarnished locket. The world was busy: Peek and the
  end of game say "lots of adventurers", and the power maximum was 91,800 to 108,000.
- **rsprox captures, rev 227 (Leagues V):** recordings 566, 1840 and 1848, used for structure
  only where rev 241 has nothing (their amounts can be relic-boosted). Recording 1693 (rev 226)
  is the Temple of the Eye tutorial.
- **OSRS Wiki:** Guardians of the Rift (and /Strategies), Rewards Guardian, the cell, stone,
  pouch and reward item pages. The Wiki sets the numbers no capture shows.
- **Cache (rev 241):** ids by gameval name, the HUD interface and its scripts, loc placements
  (`yarn dump:widget 746`, `dump:cs2 5980`, `dump:loc`). The plugin looks every id up by its
  gameval name.

## Ids

### Varbits and varps

| Name | Id | Notes |
| --- | --- | --- |
| `gotr_is_playing` | varbit 13691 | 1 while the player is in the current game. |
| `gotr_game_id_on_player` | varp 3400 | A random game id on joining, 0 on leaving or at the end. |
| `gotr_elemental_earned_this_game` | varbit 13686 | Elemental energy this game (0-1000). |
| `gotr_catalytic_earned_this_game` | varbit 13685 | Catalytic energy this game (0-1000). |
| `gotr_mining_count` | varbit 5667 | Fragments mined this game; Mining XP stops at 250. |
| `gotr_player_has_finished_game` | varbit 13688 | Set at the end of a game, cleared on joining the next. |
| `gotr_portal_bottom_visible` | varbit 13687 | 1 while the player is in the huge-remains area, so its exit portal shows. |
| `gotr_talisman_toggle_<rune>` | varbits 13693-13704 | "Toggle-talisman" per Portal Guardian (air ... blood). |
| `gotr_unlocked_needle` | varbit 13690 | |
| `gotr_colourful_fade_disabled` | varbit 13814 | Barrier "Visual-effects". |
| `gotr_cordelia_repair_pouch` | varbit 14672 | |
| `gotr_*` varps | 3395 (perm), 3399 (temp), 3402 (rewards perm) | The varbits above pack into these. |

`total_gotr_kills` (varp 3397) is the rifts closed. Points ("Total elemental energy"), searches
and the `gotr_perm_0` settings aren't in a var the server saves, so they are attributes
(`guardians-of-the-rift:*`, `Records.GuardiansOfTheRift.js`) re-sent at login.

### Interfaces and scripts

- **`gotr_hud` (746)**, opened in `toplevel:overlay_hud` while playing. Its onLoad is script 5979.
- **`gotr_overlay` (745)**, opened in `overlay_atmosphere` for a portal's colour fade. The fade is
  run by script 5984 (`gotr_overlay_portal [model, colour]`) and ended by 5985 (`gotr_remove_portal`).
  The pairs in the captures are:
  - `[44090, 15855475]` for the huge-remains portals;
  - `[44091, 527582]` for water, body and law;
  - `[44092, 16293385]` for fire and chaos.
- **All Settings' "Disable colourful fade effects"** (row 460, varbit 18132
  `settings_colourful_fade_disabled`) swaps every portal's colour fade for a black one: `fade_overlay`
  (174) with script 948 `[0, 255, 0, 0, 15]` on stepping in, `[0, 0, 0, 255, 15]` instead of 5985 on
  arrival, closed with the overlay. Barracuda Trials' portals, which use the same `gotr_overlay`,
  do the same with the row on (rsprox 936). The barrier's Visual-effects off still shows no fade at all.
- **Script 5980 `gotr_hud_update`**, sent every 2 ticks while playing, takes 11 ints:

| Arg | Meaning |
| --- | --- |
| 0, 1 | Elemental, catalytic energy this game. |
| 2, 3 | Great Guardian power and its maximum, in guardian stones. The bar and "Guardian's Power: N%" are 2/3. A game starts at 10% (9180/91800, 9420/94200 at rev 241). The maximum moves by 200 as players join or leave mid-game, which fits the Wiki's 250 stones a player and 200 past the 20th. After the close, arg 2 is 0. |
| 4 | Huge-remains portal direction (enum 4254: 1 E, 2 SE, 3 SW, 4 S), 0 for none. |
| 5 | Active elemental altar (enum 4270: 1 air, 2 water, 3 earth, 4 fire), 0 before the rift opens. |
| 6 | Active catalytic altar (enum 4271: 1 mind, 2 body, 3 cosmic, 4 chaos, 5 nature, 6 law, 7 death, 8 blood). |
| 7, 8 | Rift guardians alive / the limit, drawn as "7/10". The limit is 2 solo and 10 on a busy world (captured); the plugin sends one more than the players, up to 10 (ours between the two). |
| 9 | In the lobby, ticks to the rift opening; then ticks to the creatures' attack (200 from the open); then ticks to the altars' next change (33). Negative hides the timer. |
| 10 | Ticks the huge-remains portal stays open (44 from its opening). Negative hides it: live sends minus the ticks since it closed. |

### Locs (rev 241, the temple's own map; the copies around 2440,5720 are the tutorial's)

| Loc | Id | Where |
| --- | --- | --- |
| Barrier: open, closed, finishing up | 43700, 43849, 53263 | 3613,9483 (5x1) |
| Rewards Guardian | 43695 | 3610,9479 |
| Bank Chest | 43697 | 3619,9473 |
| Deposit Pool | 43696 | 3609,9487 |
| Workbench | 43754 | 3611,9486 |
| Weak cells / Uncharged cells | 43733 / 43732 | 3618,9486 / 3618,9488 |
| Essence pile (elemental / catalytic) | 43722 / 43723 | 3618,9490 / 3611,9490 |
| Guardians of Air, Water, Earth, Fire | 43701-43704 | 3617,9494; 3623,9500; 3623,9505; 3617,9511 |
| Guardians of Mind, Chaos, Death, Blood | 43705-43708 | 3612,9494; 3606,9500; 3606,9505; 3612,9511 |
| Guardians of Body, Cosmic, Nature, Law | 43709-43712 | 3608,9496; 3621,9496; 3621,9509; 3608,9509 |
| Inactive cell tiles | 43739, tiers 1-4 43740-43743 | 3608,9503 ... 3622,9503 (7 tiles) |
| Barriers on the tiles | `gotr_barrier_tier1..4` (+ `_3x3`) | |
| Abyssal Rift | 43713 | 3612,9526 |
| Guardian parts / remains | 43715-43718 | the temple's edges |
| Large guardian remains | 43719 | 3639,9497 and 3639,9508 (past the rubble) |
| Rubble shortcut (56 Agility) | 43724 / 43726 | 3634,9503 / 3636,9503 |
| Huge guardian remains | 43720 | 3589,9497 and 3589,9508 |
| Huge-remains exit portal | 38044 | 3593,9503 |
| Huge-remains entry portal | 43729 | spawned at the directions above |

### NPCs

The Great Guardian is 11403, Apprentice Felix (reward trader) is 11404, Apprentice Cordelia is
6717 and Tamara is 11426.

The rift guardians are 11408-11417: mind, body, cosmic, chaos, nature, law, death, blood, air,
water, earth and fire, in the order the captures name them.

The abyssal creatures are 11405 (pyramid/guardian), 11406 (walker) and 11407 (leech). The barrier
NPCs are 11418-11425 (tiers 1-4, each with a `_large` variant).

## The game (rev 241 captures)

Ticks from the rift opening:

| Event | Tick | Message |
| --- | --- | --- |
| Lobby countdown | -50, -16, -8, -3, -2, -1 | "The rift will become active in 30 seconds." / "...10 seconds." / "...5 seconds." / "3..." / "2..." / "1..." |
| Rift opens | 0 | Everyone north of the barrier joins: a new `gotr_game_id_on_player`, `gotr_is_playing` 1, `gotr_player_has_finished_game` 0, the HUD; `<col=ef1020>The rift becomes active!` (no closing tag) |
| | +1 | "Creatures from the Abyss will attack in 120 seconds." |
| Creatures attack | +200 | `<col=ef1020>Creatures from the Abyss begin their attack!</col>`; the first altar pair opens |
| First huge-remains portal | +256 to +266 | `<col=ef1020>A portal to the huge guardian fragment mine has opened to the <dir>!</col>` |
| Later portals | every 230-240 ticks | the same; each is open 44 ticks |
| 60% power | | `<col=ef1020>The rift burns intensely... More creatures from the Abyss are emerging!</col>` |
| 100% power (C) | | `@mes_hl_gre@The Great Guardian is fully charged.</col>`; the creatures die on C+1 |
| | C+2, C+18, C+27 | The Great Guardian says "Humans, I now have the power to close the rift. Thank you, brave ones.", "Now, for the final blow. Let the Scar be no more!", "Brace yourselves!" |
| | C+29 | The Great Guardian plays `portal_guardian_surge` (9371), `sound_area` 5406 (`gotr_guardian_close_rift_power_beam_04`, range 15) plays at `(3615, 9506, 0)`, 19 `fx_beam_attack01` (2064, delay 109) tile graphics run north from `(3615, 9507, 0)` to `(3615, 9525, 0)` (heights 122, 182, then 242), and `firewave_impact` (157, delay 109, height 242) hits `(3615, 9526, 0)` (rev 242 normal-world captures [`05fd6b26`](https://rsprox.com/recordings/05fd6b2600734df79cdd5d99ecaa21a1/) t795, [`62d9bedf`](https://rsprox.com/recordings/62d9bedf8bd54fbbaffaacedea00ed70/) t175, [`2e9b54c6`](https://rsprox.com/recordings/2e9b54c6476148c78177f238fd5f990b/) t444, [`97cd0690`](https://rsprox.com/recordings/97cd0690d8014510a2853568cc7e2be7/) t396). |
| Rift closed | C+32 | `@mes_hl_gre@The Great Guardian successfully closed the rift!</col>`, the four reward lines (see Rewards), `gotr_player_has_finished_game` 1, jingle 292, "The Portal Guardians will keep their rifts open for another 30 seconds." Players stay in until they leave or the next game opens. |
| Altars close | close +51 | "The Portal Guardians close their rifts."; the HUD's altars go to 0 |
| Lobby | close +54 | "The rift will become active in 30 seconds."; the guardian stones go and `gotr_mining_count` goes to 0 (65 catalytic stones in the capture). Cells stay. |
| Next game | close +104 | |

- A game lasted about 860 ticks on the captured world.
- **The open takes no items in the capture:** ten uncharged cells taken between games were all
  still held after "The rift becomes active!" (twice). The Wiki: fragments, essence and portal
  talismans go at the start of a new game; the plugin takes those and any stones, never cells.
- `@mes_hl_gre@` is coloured by the chatbox's transparency: 229628 on a transparent chatbox
  (Leagues capture), 06600c on the opaque one (the same green Mastering Mixology captured).
- **Loss** (two solo losses, 2026-11-03): at 0% power, on the same tick, "<col=ef1020>The Great
  Guardian was defeated!</col>" and "The Portal Guardians will keep their rifts open for another
  30 seconds.". The barriers go and every tile turns inactive; there are no rewards. The Great
  Guardian has no death animation: it plays `portal_guardian_sleep` a tick later.
- **Altars:** one elemental and one catalytic Portal Guardian are active at a time, from the
  creatures' attack until 51 ticks after the close. The pair changes every 33 ticks, and each
  new altar differs from the one before (rev 241 captures). Active
  guardians play `statue_runestone01_active`, inactive ones `statue_runestone01_inactive` (loc anims).
- **Power:** each guardian stone fed adds one to the power (the HUD's units). The maximum is
  250 per player in the game and 200 for each past the 20th (Wiki). A solo game needs 250 stones.
  When a player leaves, the power is clamped to the lower maximum. Only stones fed complete the
  charge.
- **An empty temple** holds its lobby at the 30-second line (ours). Nobody hears the countdown and
  no game opens until someone is inside the barrier. No creatures come through a game everyone
  has left.
- **NPC chatter** (Tamara, Cordelia, Felix): "We need to power up the Great Guardian!", "We need
  more rift guardians!", "Take uncharged cells with you to charge them at altars!", "The cells here
  can be used to power up barriers and rift guardians!", "Remember to combine guardian fragments
  with pure essence!", "Imbued essence can only be made at altars. Keep an eye out for the right
  altars to open!", "We need to protect the Great Guardian!", "We need shield barriers up before
  anything comes through that rift!", "Don't forget that different cells produce different rift
  guardians!", "We need to assemble rift guardian before those creatures arrive!", "The essence
  piles here contain lots of rift guardian parts.", "Smashing!"

## Interactions (captures)

### The barrier

- **Quick-pass from the lobby:** the player steps two tiles through (3616,9482 -> 3616,9484 in one
  tick), `gotr_is_playing` 1 and the HUD opens. During a game the game id is set too: rev 241
  worlds let players join mid-game. In the lobby the id comes when the rift opens.
- **Pass:** in, as Quick-pass. Out, it first asks "Are you sure you want to leave?" ("Yes." /
  "No.") and the player steps through after the Yes (rsprox 242/911803, 243/922926). The Yes does
  nothing if they have since moved, died or crossed.
- **After a walk up:** both options act two ticks after the player arrives (the arrive delay).
- **Requirements (Wiki):** Temple of the Eye and 27 Runecraft. The refusal wording isn't captured:
  "You need to complete Temple of the Eye to help guard the rift." and "You need a Runecraft
  level of at least 27 to help guard the rift." are ours.
- **Closed barrier (`gotr_barrier_closed`, Leagues: worlds that lock the game):** mesbox "It looks
  like the rift is already being guarded. You must wait until they are done to join." Not used:
  only themed worlds can lock it.
- **The barrier loc** swaps to `gotr_barrier_noentry` (53263) when the game ends and back to
  `gotr_barrier` when the Portal Guardians close their rifts (capture 1840).
- **From the full charge until the Portal Guardians close their rifts, from outside:** mesbox "It looks like the adventurers
  within are just finishing up. You must wait until they are done to join."
- **Leaving through the barrier:** `gotr_is_playing` 0, game id 0, both energies 0,
  `gotr_mining_count` 0 (the server keeps the count for the game, so coming back in doesn't
  restart the 250 that pays XP), the colossal pouch's guardian essence (`colossal_essence_pouch` 0) and
  the game's items go, and the HUD closes. The Wiki lists fragments, essence and portal talismans;
  the plugin also takes stones and cells.
- **Logging in** inside the game side puts the player in the lobby (3615,9480).
- **Peek** gives one of these mesboxes ("lots of adventurers" on a busy world; the plugin says
  it from 50):
  - "The rift is wide open. Creatures are flooding through from the Abyss! There were N adventurers inside when it opened. Great Guardian power: N%"
  - "Creatures from the Abyss are coming through the rift. There were N adventurers inside when it opened. Great Guardian power: N%"
  - "The rift was successfully closed. There were N adventurers inside when it opened."
  - "The adventurers within are recovering from guarding the rift. There were N adventurers inside when the rift opened."
- **Visual-effects:** a chat menu: "Your current preference is to not see colourful full screen
  effects." with "Enable them." and "Disable them.".

### Fragments, essence and the workbench (rev 241)

- **Mining** guardian parts, guardian remains, large remains (past the rubble) and huge remains:
  - "You swing your pick at the rock." (spam) and the pickaxe animation. The first success comes
    two ticks later, then one every pickaxe interval (3 ticks with a dragon pickaxe; every attempt
    succeeds). The interval comes from the Mining plugin (`mining:roll-interval`), so dragon,
    infernal and crystal pickaxes sometimes take 2 (42 of 252 gaps in recordings 566 and 1840).
  - Each success: "You manage to mine some guardian fragments." / "You manage to mine some
    guardian essence." (spam), sound 3600, 5 Mining XP, and `gotr_mining_count` up by the amount.
  - Per success: parts and remains 1-3 fragments, large remains 2-4, huge remains 4-6 essence
    (captured; the Wiki agrees). Mining enhancers (Varrock armour, celestial ring) double these on
    live; the plugin doesn't apply them yet.
  - At 250: "You have reached the limit of 250 resources mined for this game and will not be
    receiving further XP." Mining goes on without XP.
  - Before the rift opens: "There's no need to do that right now."
  - No pickaxe: mesbox "You need a pickaxe to mine this rock. You do not have a pickaxe which you
    have the Mining level to use."
  - Huge remains with a full inventory: mesbox "Your inventory is too full to hold any more
    guardian essence." and sound 2277.
- **Workbench, Work-at:** each tick the `gotr_chisel_essence` animation, sound 2586, one fragment
  out and one essence in, and Crafting XP of level/10 (1 to 5, Wiki). It stops with "You have no
  more guardian fragments to combine." or a full inventory (mesbox "Your inventory is too full to
  hold any more essence.", sound 2277). The last fragment leaves its own slot to the essence, so it
  needs no free one ([566](https://rsprox.net/download/566), rev 227, Leagues V, t1259-1261). With no
  fragments: objectbox with the fragments, "You'll need at least one guardian fragment to craft guardian
  essence."
- **Rubble, Climb:** `death_human_climbing_down` (delay 10); a tick later a 4-tile exactmove
  over 90 cycles (3633 <-> 3637, y 9503, facing west) with sound 2454 x6 (delay 19), and sound
  2455 on landing. Wiki: 56 Agility, unboostable. The refusal ("You need an Agility level of 56
  to climb this rubble.") is ours.
- **Huge-remains portals:** `gotr_agility_portal_top` opens at east 3627,9503, south east
  3627,9493, south west 3603,9493 or south 3615,9487.
  - Enter: on arrival `gotr_portal_bottom_visible` 1, the HUD closes, `gotr_overlay` opens in the
    atmosphere slot with script 5984 `[44090, 15855475]`, and sound 1098.
  - Two ticks later "You step through the portal and find yourself in another part of the
    temple." (spam), the move to 3592,9503, and script 5985. A tick later the overlay closes and
    the HUD comes back.
  - The way back (`gotr_agility_portal_bottom_parent`, a multiloc shown by that varbit) is the
    same with the varbit 0, to 3608,9500.
  - With Visual-effects off, the plugin skips the overlay; with "Disable colourful fade effects"
    on, a black fade replaces it (see "Interfaces and scripts").
- **Deposit Pool:**
  - Deposit-runes: `human_leverdown_walkmerge`, every rune to the bank, "You deposit all of your
    runes into the pool." With none: "You have no runes to deposit into the pool."
  - Deposit-items opens the deposit box.
  - The game's items can't be banked: "A magical force prevents you from banking this item!"
- **Essence pouches** (`plugins/skills/runecrafting/Pouches.Runecrafting.js`):
  - A pouch holds one kind of essence. Its count and kind are varbits (`<size>_essence_pouch`,
    `<size>_essence_pouch_type`: 1 rune, 2 pure, 3 daeyalt, 4 guardian; 0 when empty).
  - Fill on a full pouch, or with nothing to fill it with, empties it (the left-click swap).
  - Messages: "You do not have any essence to fill your pouch with.", "The pouch contains guardian
    essence, so you can fill it only with more guardian essence.", "There is no essence in this
    pouch.", "There are forty guardian essences in this pouch.", "You do not have any free space in
    your inventory.", "Your pouch has decayed through use."
  - The colossal pouch holds 8/16/27/40 at 25/50/75/85 Runecraft (Wiki).
  - Decay follows the Wiki's table (Essence pouch, Degrading): each pouch keeps a count, holds less at
    each step of it and is gone at the last, unless it is repaired. Nothing wears while a Runecraft or
    max cape or a redwood abyssal lantern is worn.
    - Medium: 3 from 400, gone at 800. Large: 7, 5 and 3 from 400, 600 and 800, gone at 1,000. Giant: 9, 8,
      7, 6, 5 and 3 from 200, 300, 400, 600, 800 and 1,000, gone at 1,200. Colossal: 35, 30, 25, 20, 15, 10
      and 5 from 320, 565, 745, 870, 950, 995 and 1,015, gone at 1,020; below 85 Runecraft its steps scale
      with what it holds intact.
    - Essence goes in one at a time. An intact medium, large or giant pouch's count rises by 0 to 3 at
      random for each; a decayed one's by the essence already in it, 0 for the first and 1 for the second
      (rsprox 243/975766 ticks 3115, 3484 and 4461, 243/975910, 243/921788 ticks 5007 and 7463). Filled to
      the top each time, a medium pouch lasts about 667 essence, a large or giant one about 633. The
      colossal pouch counts one an essence (ours: no recording shows its count move).
    - **Recorded difference:** essence a pouch can't hold any more at a step goes to the inventory, and
      what doesn't fit there falls to the ground, for the player alone and never public, for 200 ticks:
      rsprox 243/920861 tick 5490 (revision 243, a normal world, large pouch) and 227/1840 tick 11152
      (revision 227, a Leagues world, colossal pouch; the mode doesn't change this). The Wiki says "all
      excess essence will be lost" when it doesn't fit.
    - A pouch that decays or is repaired keeps its inventory slot. A new pouch starts unworn, whatever
      became of an earlier one. Ours: the last step, its line ("Your pouch has decayed completely and falls
      apart.") and its essence coming back as at the other steps.
  - Leaving the game empties guardian essence from every pouch (`colossal_essence_pouch` went to
    0 on leaving in the capture).

### Portal Guardians and altars (rev 241)

- **Enter an active Guardian:**
  - On arrival the HUD closes, `gotr_overlay` opens with the altar's colours (script 5984) and
    sound 1098.
  - Two ticks later: "You step through the rift and find yourself at the <Rune> Altar." (spam),
    the move and script 5985. A tick later the HUD is back.
  - The altar's own portal (Use) comes back the same way to 3615,9491 with "You step through the
    portal and find yourself back in the temple."
  - The player stays in the game while at that altar. Teleporting anywhere else ends it.
- **Arrival tiles (captured):** air 2841,4829; water 2726,4832; fire 2574,4849; body 2521,4834;
  nature 2400,4835; law 2464,4818; blood 3239,4832 (the true Blood Altar, `blood_altar` 43479,
  exit `bloodtemple_exit_portal` 43478). Mind 2793,4828 is from the Leagues capture. Earth
  2655,4830, cosmic 2162,4833, chaos 2281,4837 and death 2208,4830 are the Runecrafting
  plugin's talisman tiles.
- **Overlay colours (script 5984 [model, colour]):**
  - air `[38742, 15724013]`
  - water, body and law `[44091, 527582]`
  - fire and chaos `[44092, 16293385]`
  - nature `[44089, 2809369]`
  - blood `[35737, 12262933]`
  - huge-remains portals `[44090, 15855475]`
  - Earth, mind, cosmic and death aren't captured; the plugin borrows the closest.
- **Guardian animations:** active Guardians loop `statue_runestone01_active`, the rest
  `statue_runestone01_inactive` (loc anims).
- **Refusals:**
  - A dormant Guardian: mesbox "The Guardian is dormant. Its energy might return soon."
  - Holding guardian stones: the Great Guardian's transcript "Human, I need the power of the
    guardian stones." then "You should feed the guardian stones to the Great Guardian before
    making more of them."
  - A missing quest: mesbox "You must complete Mourning's End Part II before you can enter this
    rift." The Wiki's quests are Lost City (cosmic), Troll Stronghold (law), Mourning's End
    Part II (death) and Sins of the Father (blood).
- **Crafting guardian essence** (Craft-rune; plain Runecraft outside a game):
  - human_runecraft with the runecrafting spotanim (height 92) and sound 2710.
  - Runes as normal crafting, one guardian stone an essence (elemental at air, water, earth and
    fire, catalytic elsewhere), and the altar's XP. The capture's 22 law essence gave 209
    (9.5 each). The Runecrafting plugin's XP table is corrected to the Wiki's
    (5/5.5/6/6.5/7/7.5/8/8.5/8.7/9/9.5/10, 10.5 at the true Blood Altar).
  - One uncharged cell is charged to the altar's tier: "Your cell absorbs a
    small/moderate/high/immense amount of excess energy." A weaker charged cell held is replaced
    (Wiki, 30 March 2022: cells can be upgraded at an altar); one as strong or stronger stops it.
  - With no guardian essence, Craft-rune still charges an uncharged cell (Wiki/Strategies: players
    imbue a cell between games). With nothing to charge and no essence at all: "You do not have
    any guardian essence to bind here." (solo capture, a strong cell held at the Nature Altar).
    Rune, pure or daeyalt essence crafts as plain Runecraft.
  - Cell tiers (Wiki): weak at air, mind and body; medium at water, cosmic and chaos; strong at
    earth, nature and law; overcharged at fire, death and blood.
  - Portal talismans (Wiki): 1/250 an essence (more with a lantern, below) unless Toggle-talisman
    turned them off, and they stack past one (capture 566); "You discover a strange talisman during
    the runecrafting process!" (Leagues capture).
  - Ours: a pack without room for the charged cell or the talisman gets neither, and keeps its
    uncharged cell. Without room for both the runes (the lantern's with them) and the stones nothing is
    crafted or spent ("Not enough space in your inventory."), as at the ordinary altars. One essence frees
    one slot, and they need two when neither is held.
  - With "Rune-picking behaviour" on, a rune pouch that holds the rune and has room for all of them takes
    the runes (Wiki: Rune pouch), combination runes too, so in a full pack only the stones need a slot.
- **Combination and aether runes (Wiki: Guardians of the Rift, Combination runes):** a rune, talisman or
  catalyst used on the altar crafts as it does outside ([runecrafting.md](runecrafting.md#combination-and-aether-runes)),
  with guardian essence before any other.
  - Each essence that binds gives a polyelemental stone, at the Cosmic Altar a polycatalytic one,
    besides its rune ("Only if successfully crafted a rune", in the Wiki's recipes). The Raiments of the Eye and the lantern add runes, not stones.
  - The altar decides the cell and the portal talisman, as for its own rune.
  - Ours: nothing charged when none
    binds, and the talisman's chance for each essence used. No recording on rsprox.net or rsprox.com
    was found that shows one crafted.
- **Portal talisman on its Guardian (Wiki):** enters even while the Guardian is dormant. It's
  used up unless the Guardian is active: "The portal talisman shatters and you find yourself at
  the altar it originated from." (captured). Enter on a dormant Guardian does the same when its
  talisman is held.
- **The step through takes two ticks.** A plain Enter checks the Guardian again then: one that
  went dormant meanwhile turns the player back with the dormant mesbox (issue 1986: the HUD's
  timer reads 0 for the altar's last tick, so a click then got through after it closed). The HUD
  is also sent the moment the altars change, not on its next two-tick update.
- **Toggle-talisman:** flips `gotr_talisman_toggle_<rune>`. The chat line ("You will no longer
  find portal talismans at the Air Altar.") is ours.
- **Abyssal lantern bonus runes:** a guardian essence craft asks Runecrafting for them
  (`runecrafting:lantern-bonus`); "Your lantern gets you a bonus rune." comes before the cell's line
  (rsprox local 1002458 tick 561). The numbers are in [runecrafting.md](runecrafting.md#abyssal-lantern).
- **Abyssal lantern, the other logs** (`runecrafting:lantern-rift`; Wiki: Abyssal lantern), worn or carried:
  - Normal and coloured logs 10% and maple 20% more portal talismans: 1/225 and 1/200 an essence.
    Mod Ash: "That's buffed to 1/200 for the 20% boost"; 1/225 is worked out the same way. A talisman
    found with one shows its spotanim (2097 to 2102 normal and coloured, 2105 maple) in place of the
    altar's: "every time your Abyssal Lantern gives you a benefit" (Wiki, 8 June 2022), and rsprox.com
    4333fc9a697a44e9a5c4ddbadd30ab61 tick 2704 for the craft. Ours: any talisman found counts, not
    only the lantern's share.
  - Oak and redwood a 5% and yew a 10% chance to double a gain of energy, and as much
    more energy a game: 1,260 and 1,320 instead of 1,200 in all. The 1,000 a kind stays. Recorded for
    stones and cells; that repairs double too is ours, from the Wiki's "for an action".
  - The two kinds double apart: in 26 normal-world recordings on rsprox.com, cells that pay 9 and 9
    paid 18 and 9 seven times and 9 and 18 four times. The lantern's spotanim (2103 oak, 2106 yew,
    2109 redwood) plays on the player on that tick, without a line or sound
    (1190ec109c664e2ba5345c9832584a08 tick 2795, 29cc2cad91574fd5bd67d21fd0ad7532 tick 3105).
- **Power-up on the Great Guardian (rev 241):**
  - Two ticks after the click: anim `human_runecraft_walkmerge`, spotanim `runecrafting` (height 92),
    sound 5369 and a `pyramid_waterstrike_travel` projectile to the Guardian (start 25, end 60,
    heights 100 to 146).
  - A tick later every stone leaves the inventory, the energy varbit rises and the XP lands:
    5 Runecraft XP a stone (64 stones: 320).
  - Energy is 2 a stone for air, water, fire, nature and body stones (64 -> 128, 61 -> 122,
    13 -> 26), and 3 for polyelemental and polycatalytic ones (Wiki). Twice in the recording, 62-64
    law stones gave 4 a stone (256 and 248): what a lantern's doubled gain pays (above).
  - Wiki: 1% run energy a stone, plus 1-11% from the special attack bar.
  - Without stones or while it rests, the Guardian's transcript (npc-dialogues.json): "The Great
    Guardian seems to be resting. You should probably not disturb it." (captured), "My power level
    is too low. Bring me guardian stones." or "Thanks, adventurer. I am now fully powered up."
- **Deposit Pool, Deposit-runes:** anim `human_leverdown_walkmerge`, every rune banked, and "You
  deposit all of your runes into the pool."

### Cells, barriers and rift guardians (rev 241)

- **Cell tables:**
  - Both tables: `human_pickuptable_walkmerge`, sound 2581.
  - Uncharged cells: Take-10 tops the stack up to ten, Take-1 adds one. At ten: mesbox "You can
    only carry ten of these at a time."
  - Weak cells: Take gives one weak cell. Take-chisel gives a chisel (`human_pickuptable`, sound
    2582).
  - Guardian essence, cells and talismans (the game items with Drop in the cache) are destroyed
    when dropped: "The Uncharged cell is destroyed as you drop it." (spam), sound 2739. A stack
    goes whole; guardian essence one at a time. Fragments and stones have Destroy instead.
- **The seven cell tiles** (`gotr_cell_tile_*`, shape 22) and their barriers (captured):

  | Tile | Barrier |
  | --- | --- |
  | 3608,9503 | 3605,9502, 3x3 |
  | 3609,9507 | 3607,9507 |
  | 3611,9509 | 3610,9510 |
  | 3615,9510 | 3614,9511, 3x3 |
  | 3619,9509 | 3619,9510 |
  | 3621,9507 | 3622,9507 |
  | 3622,9503 | 3623,9502, 3x3 |

  Each barrier has an invisible NPC on its tile (`gotr_barrier_npc_tier<n>[_large]`; the cache
  gives 50/100/200/400 hitpoints).
- **Place-cell** (`human_pickupfloor`; the best charged cell held; before the open, an uncharged
  cell on an inactive tile when no charged cell is held):
  - **Inactive tile:** the tile and barrier take the cell's tier, sound 5455 (tutorial capture).
    Wiki energy 17/20/24/30 of both kinds.
  - **A stronger cell:** "The strong cell is consumed as it <col=ff0000>strengthens</col> the
    barrier.", sound 5441. The barrier and its NPC go up a tier. Energy +7/+13/+22 (medium,
    strong, overcharged), XP +10 over recharging (190, 260 captured).
  - **Otherwise:** "The weak cell is consumed as it <col=ff0000>recharges</col> the barrier.",
    sound 5428. Energy +2/+5/+9/+15, Runecraft XP 30/100/180/250 (captured), and 10/25/50/100
    health back (Wiki), shown as a heal splat so the barrier's health bar appears; placing and
    strengthening show one too.
  - Recharging a full barrier stops paying at 2,500 XP and 450 energy a game (Wiki).
  - With no charged cell, the plugin shows an objectbox: "You need a charged cell to place on the
    tile." (our wording).
- **A barrier destroyed:** "<col=ef1020>A barrier has been destroyed!</col>" (Leagues capture).
  - The tile becomes `gotr_cell_tile_broken_repairable`. Repair takes 12 guardian fragments and
    gives 25 of each energy, with `human_pickupfloor` (Wiki; solo capture).
  - Without the fragments, a mesbox: "It looks like you'll need 12 guardian fragments to repair
    this." With them: "The magical power of the guardian essence restores the cell tile. It can now
    fit a charged cell again." (solo capture).
- **At 60% power** every barrier takes 50 damage (Wiki). **At the close** every tile goes back to
  inactive and the barriers go (captured).
- **Assemble at an essence pile** (captured, from arrival):
  - 0: "You scrape together what usable components you can find." (spam), `human_pickupfloor`,
    sound 942 x2.
  - +2: "You carve out a place for the cell and carefully place it inside the guardian." (spam),
    `gotr_chisel_guardian`, sound 2586 x2.
  - +4: the guardian rises (`rift_guardian_spawn`). The pile is removed for 6 ticks. 4 ticks after
    it rises, the guardian takes its first step, which carries sequence -1 (delay 95). That ends
    the spawn sequence, which loops at forced priority 10: while it plays, the client holds the
    guardian's steps and drops its attack and block sequences (issue 3837).
  - +5: the cell is used up, "The powers of the weak cell extend into the essence. A Guardian
    comes to life.", sound 956, 80 Crafting XP and the cell's Runecraft XP. The pile's energy is
    6/15/27/45 (Wiki: 2x+1 of the strengthening value), of the pile's kind only.
  - Already at the limit: "There are already enough rift guardians in the room." at the pile,
    and nothing is taken (solo capture, limit 2).
  - The limit reached while assembling: "The powers of the cell extend into the essence, but no
    guardian forms." The cell goes and the energy still comes.
  - The assembly holds the player (movement blocked) until it's done: clicking away can't cancel
    it, as on live.
  - No charged cell: objectbox (weak cell) "You will need a charged cell to power any rift
    guardians you create from this essence pile."
  - No chisel (Wiki: needed): "You need a chisel to carve the essence into a guardian." (ours). It is
    asked for at the click only: dropping it during the assembly changes nothing.
  - Guardians: weak air or mind, medium water or chaos, strong earth or death, overcharged fire or
    blood.
  - Live raises a guardian on the pile itself. Here it stands up on the pile's north edge, so the
    2x2 and 3x3 guardians can walk out to their posts between the barriers and the rift.
  - All guardians die at full power (Wiki). The HUD's "n/limit" counts them.
- **Players may place cells and assemble guardians in the lobby** (captured between games). Both
  the barriers and the guardians carry into the game.
  - The capture: the tiles reset at the close, then players built weak barriers over the next 26
    ticks and strengthened two of them to tiers 2 and 3, all before the next open.
  - Wiki (13 November 2024): before the game begins an uncharged cell builds a weak barrier, and
    this gives no experience. The plugin pays neither XP nor energy for cells placed before the
    open (energy would be wiped by it anyway).
- **One charged cell at a time** (Wiki): Take on the weak cells refuses while one is held; the
  refusal's wording ("You can only carry one charged cell at a time.") is ours.
- Once the quest is done, Temple of the Eye no longer spawns its owner-only Cordelia, Felix, Tamara
  and Great Guardian. The minigame's world spawns stand there.

### Abyssal creatures and the fight (rev 241)

- **Batches** (captured):
  - From the creatures' attack, they come out of the rift in batches 76 ticks apart, with
    `abyssal_demon_teleport` map anims (height 90) where they appear (3613-3617, 9522-9525).
  - Batches grow through the game. Solo: 1, 2, 2, 2, 3, 4, 4, 4, with abyssal guardians from the
    fifth. A world of hundreds: 15, 16, 19, 20, 18, 20, 22, 24, 26, with guardians from the third.
    Mostly leeches, about one in seven walkers, up to one in seven guardians. An older busy capture
    had 13-22.
  - The plugin fits those (ours between them): a first batch of 1 + (players - 1)/25, at most 15,
    growing by 0.45 + players/400 (at most 1.3) a wave, up to 30. Walkers are 15% (from the third
    wave solo), abyssal guardians 12% from the fifth wave (third with 20 or more players).
  - After the 60% surge both shares grow by a quarter (Wiki: more walkers and abyssal guardians).
- **Stats:** the cache gives the leech 5, the walker 30 and the abyssal guardian 50 hitpoints.
  Rift guardians have 10-50 and barriers 50/100/200/400.
- **Hits** (captured hitsplats):
  - Creatures on barriers and rift guardians, and rift guardians on creatures, hit 0-6. About
    four in ten are zeros.
  - The plugin uses a 60% hit chance and max hits of leech 2, walker 4, abyssal guardian 6, and
    rift guardians 3-6 by cell tier. Everyone attacks every 4 ticks. These are ours.
- **Animations** (`npc-combat-defs.json`):
  - The creatures use their `gotr_abyssal_*` attack, defend and death sequences.
  - Elemental guardians (11414-11417) only fight beside a creature, with
    `rift_guardian_attack_melee` and `_defend_melee`; catalytic ones (11408, 11411-11413) only at
    range (within 7), with `_attack_ranged` and `_defend_ranged` (capture 1840). Both die with
    `rift_guardian_death`.
  - A hit that doesn't kill plays the target's defend sequence (9388/9391/9395 for the creatures).
  - Barrier NPCs have none. Every one has respawn 0.
  - The rift guardians' captured projectile has no graphic (spotanim -1), so none is drawn.
- **Targets** (Wiki):
  - Creatures go for the nearest standing barrier, else the Great Guardian.
  - They fight back only against a rift guardian that struck them, while it's beside them.
  - Rift guardians go for the nearest creature anywhere in the temple. In capture
    20261020T162558 they walk at creatures 11-26 tiles away, so there is no sight limit (a
    10-tile one left guardians idle at the far end of their post; issue 2698).
- **The Great Guardian** plays `9372` every 50 ticks of a game while uncharged (capture 1840;
  paused once charged, `05fd6b26`). Three ticks before the close (`C+29`), it plays
  `portal_guardian_surge` (`9371`) and fires the power beam north to the rift (`sound_area` `5406`
  at `(3615, 9506, 0)` range 15, 19 `fx_beam_attack01` `2064` tile graphics at `y=9507..9525` delay
  `109` heights `122`/`182`/`242`, and `firewave_impact` `157` at `(3615, 9526, 0)` delay `109`
  height `242`; rev 242 `05fd6b26`, `62d9bedf`, `2e9b54c6`, `97cd0690`), filtered by each temple
  viewer's loaded scene (`isTileInScene`) and OSRS ±3-zone (7×7) update window (`y <= 9519` when
  standing at `y = 9488..9495`, as in `2e9b54c6` and `97cd0690`).
- **Creature hits on the Great Guardian** (two solo losses): hitsplat 17 with no health bar, and
  half the splat, rounded up, off its power. Leeches show 1-2 (1 power), walkers 5-6 (3 power).
  Abyssal guardians attack from range and couldn't be told apart; the plugin gives them 3. On busy
  worlds the barriers never let a creature through, so the plugin's scaling with the maximum power
  (250 stones a player: the same share of a bigger game's power) is ours. At 0% the game is lost.
- **Between games the Great Guardian sleeps** (captured): `portal_guardian_sleep` 3 ticks after
  "The Great Guardian successfully closed the rift!" and 1 tick after a loss, then
  `portal_guardian_sleep_loop` every tick through the lobby, and `portal_guardian_wakeup` on the
  tick "The rift becomes active!".
- **At full power** every creature and rift guardian dies (Wiki).
- **Damage to these NPCs** lands directly, with their splat. Core NPCs heal 10% a tick when the
  combat system hasn't hit them for 20 seconds, so every GotR NPC is flagged `combat:no-regen`.
  Walkers and guardians are flagged to walk through other entities.

### The Amulet of the Eye teleport

Wiki ([Amulet of the Eye](https://oldschool.runescape.wiki/w/Amulet_of_the_Eye)): the amulet gives
unlimited teleports to the Temple of the Eye, from the inventory or the worn tab, and its red,
green and blue dyed forms are the same item. In the rev 241 cache the plain amulet has the inventory
options Wear, Teleport and Destroy, and the plain and the three dyed amulets (26914, 26990, 26992,
26994) carry a worn `Teleport` as cache param 451. `Amulet.GuardiansOfTheRift.js` teleports to the lobby tile with a normal teleport, so
Tele Block and the level 20 Wilderness limit apply. No rsprox recording touches the amulet, so the
landing tile (the lobby tile, as for the Minigame Teleport) and the teleport graphic of the dyed
amulets are not confirmed by a capture.

### The tarnished locket's Inspect

Wiki ([Transcript:Tarnished locket](https://oldschool.runescape.wiki/w/Transcript:Tarnished_locket))
and the second rev 241 recording (rsprox captures, 20261020T153228, ticks 4968-4970 and 5040-5044)
agree: Inspect shows the locket in an item box (objectbox 193, zoom 400) with "The locket opens,
revealing a note inside.", then "Would you like to read it?" with Read it. / Leave it alone.
Read it. sets `gotr_locket_opened` (13811) and opens `note` (291) with the letter on line1-line12
(lines 3, 5-8 and 10 carry text). That varbit is what the Lumbridge Guide checks before taking the
locket for the amulet, so only Read it. counts as inspecting it. Leave it alone. isn't in the
recording (the first menu there was closed by opening the bank); the Wiki ends the dialogue.

### Lost bag, Tarnished locket and Amulet of the Eye

Wiki ([Lost bag](https://oldschool.runescape.wiki/w/Lost_bag),
[Transcript:Lost bag](https://oldschool.runescape.wiki/w/Transcript:Lost_bag),
[Tarnished locket](https://oldschool.runescape.wiki/w/Tarnished_locket),
[Amulet of the Eye](https://oldschool.runescape.wiki/w/Amulet_of_the_Eye)). `LostItems.GuardiansOfTheRift.js`
answers Felix's lost-item branch and the bag's Inspect; `Amulet.GuardiansOfTheRift.js` keeps the
amulet's colour:

- **Felix's lost-item topic** ("If the player lost an item:") is offered while a tarnished locket
  or lost bag is missing. The locket counts as lost after `gotr_locket_obtained` until
  `gotr_amulet_of_the_eye_obtained` is set (the Lumbridge Guide then replaces the amulet instead)
  and while the player has no copy of it anywhere: carried, worn or banked, in their grave or at Death's Office, or kept by an item retrieval service (a bank placeholder is not a locket; a copy dropped on the ground is not counted, so Felix replaces it). The bag counts as lost after `gotr_bag_obtained` while
  the player has none of the four bags anywhere the same way (a bank placeholder is not a bag). The no-space
  branches are `sqmccR` (locket) and `ANdVdw` (bag); the hand-outs are the message steps `aojaYk`
  and `UCw88t`, which show the item in a box and change nothing when the player is ineligible or
  full.
- **Lost bag Inspect:** a statement box with the letter inside, paragraph for paragraph
  (`Transcript:Lost bag`).
- **Colours:** the bag's colour is saved as `guardians-of-the-rift:bag-colour` and the amulet's as
  `guardians-of-the-rift:amulet-colour` (0 plain, 1 red, 2 green, 3 blue). Dyeing, reverting,
  destroying and holding the item update the saved colour, so Felix's bag and the Guide's amulet
  come back in the colour they were last held or lost in (Wiki: "If the amulet was recoloured
  before it was destroyed, then it will still be recoloured when it is reclaimed.").
- **Reverting a dye:** the red, green and blue bags and amulets ask first, in two screens: the
  dyed item in a box with "Are you sure you wish to revert your Lost bag? The dye used will not be
  returned." (or "your Amulet of the Eye"), then Yes. / No. titled "Revert your Lost bag?" (or
  "Revert your Amulet of the Eye?"). Yes reverts the item and shows the colour it was in a box
  ("Your Lost bag has been reverted." / "Your Amulet of the Eye has been reverted.").
- **Destroy on a free-to-play world:** Destroy on a lost bag or Amulet of the Eye drops it on the
  floor at the player's feet without destroying it (Wiki: both item pages); on a members world the
  ordinary Destroy confirmation asks first. The destroy notes for the locket and bags point to
  Apprentice Felix, and those for the amulets to the Lumbridge Guide in Lumbridge.

### Rewards

- **End of game:** see the Power-up section above for the captured lines. The points and the XP
  both need 300 energy in the game (Wiki). Below that, live says only "The Great Guardian
  successfully closed the rift!" and "You did not contribute enough to attune any elemental or
  catalytic energy.", and doesn't count the rift (capture). The collection log's Guardians of
  the Rift category shows these records (issue 5995): cache script 2735 prints "Rifts closed"
  from varp 2048 and "Rifts searches" from varp 2941, and `Records.collectionLogCount` answers
  `collection-log:category-count` with the rifts closed and the Rewards Guardian searches. As
  captured (rsprox rec 566, rev 227, tick 287): opening the category sent varp 2941 = 168 and
  varp 2048 = 7, and the next rift closed in that recording said "Amount of rifts you have
  closed: 8".
- **Atlax's diary:** Read plays `human_readbook` and opens `indexed_book` (680), the 24 pages
  captured from live in `server/plugins/minigames/data/atlax-diary.js`. The first page lists the
  entries (Bennath 15th-23rd) in the index components, and a click opens that entry's spread; the
  index-jump button (680:9) returns to it.
- **Pearls:** [Abyssal pearls](https://oldschool.runescape.wiki/w/Abyssal_pearls) are the
  minigame's reward currency and, as on live, the `abyssal_pearl` item. They come from the
  Rewards Guardian's searches only; a closed game pays none. Felix's shop, Felix's lantern and
  Cordelia take them from the inventory, and 25 pearls used on the Rewards Guardian buy one roll
  (Wiki). For a while
  (PR 1643) they were a saved balance; a balance left from then (`shop-currency:Abyssal pearls`)
  is given back as pearls once, on login, to the inventory or the bank if it's full.
- **Rewards Guardian** (captured):
  - The client loot tracker gets a key per roll (7197, source 6, category 3), then 7198 per
    item. In [rev 243](https://rsprox.com/recordings/471ab0c38c754d3faef2b619736262c9/)
    t1925-1929 a Big-search gives mind runes, then Atlax's diary and pearls together.
    The diary has no quantity prefix. [Rev 242](https://rsprox.com/recordings/05fd6b2600734df79cdd5d99ecaa21a1/)
    t6551-6555 gives three keys, one each for earth runes, pearls and law runes. Earlier
    at t6506 the huge remains use the rock's own key (7193/7194, category 8) for four essence.
  - Check: mesbox "You have 3 catalytic energy and 2 elemental energy. You can use them to search
    the rift 2 times. You have searched the rift 4,003 times."
  - Search: `picking_low_shorter` a tick after the click. Then a reward every 3 ticks (the
    animation again): "You found some loot: 125 x Chaos rune" (spam), sound 2581.
    The line goes before the inventory update: RuneLite's loot tracker snapshots the inventory
    on it and records what the update adds.
  - When the searches run out: mesbox "There doesn't seem to be anything else in the rift for
    you." With none at all: "There doesn't seem to be anything in the rift for you."
  - Big-search repeats up to five rolls every three ticks until interrupted, refused or out of points.
    [Normal world 409, revision 243](https://rsprox.com/recordings/6358fd9ecf394b8d9339fe19af6e3a97/)
    shows one click at t8681, then five rolls at t8686, five at t8689 and three at t8692.
    Each batch plays sound 2581, and each but the last the animation again (also
    [rev 242](https://rsprox.com/recordings/5f2ac53c4b5e4fc2baa92c997495f693/) t17826-17831).
    Only the last opens the exhaustion box. The first batch comes two ticks after the animation
    (t8684 and t8686; in
    [rev 243](https://rsprox.com/recordings/e8076e3455774d7484892ae1f71b23d0/?from=7974&to=7993)
    t7976 and t7978). In rsprox.net 1840 that is so after a walk to the rift. A player already
    standing there starts the animation a tick sooner and has the loot at the same time, three
    between them (t4183, t10504); here it is two for both. A single Search keeps three:
    the few recordings of it show both (1840 t3199-3201 two, after a walk).
  - Each time the searches left reach or pass a multiple of five turns' worth, 25 for Big-search and
    5 for Search, "You can find 22 more rewards in the rift." follows the loot lines. Normal worlds
    show it for Big-search at 21 to 25 left (e8076e34 t7990: 22, after nothing at 42, 37, 32 and 27).
    The repeats and the single Search are from rsprox.net 1840, a Leagues V world (revision 227): a
    Big-search from 64 says 49 and 24 (t9529, t9544), a Search from 16 says 15 and 10 (t3201, t3216).
    The Wiki doesn't mention the line.
  - A window, a box, a prompt or another animation stops
    none of the temple's repeated actions; walking, a teleport, death and leaving do. The batches
    contradict the [Wiki's five-per-click wording](https://oldschool.runescape.wiki/w/Rewards_Guardian?oldid=15431270).
    Locally, a capped stack sends excess loot to the ground. Only inventory additions count
    toward the displayed quantity and collection log, with pets handled separately.
  - A search costs an elemental and a catalytic point (Wiki). Search and Big-search spend only
    points. Before issue 2698 they went on to spend 25 pearls a search once the points ran out,
    eating the pearls they had just found.
  - Abyssal pearls used on the Rewards Guardian: 25 buy one roll (Wiki: "use 25 pearls on the
    Rewards Guardian for an additional loot roll"), searched like a single Search. With fewer,
    "You need 25 abyssal pearls to search the rift with them." (ours: no capture or Wiki text).
  - Every search needs two free slots, asked before it is rolled: "You'll need two free inventory spaces
    to keep searching the rift." as a mesbox. rsprox 1840 t9559: a Big-search stops there after its third
    reward. The rare and main tables fill one each; the Pets plugin places a pet itself.
- **Loot** (Wiki; `server/plugins/minigames/data/guardians-of-the-rift-rewards.json`):
  - The main table out of 140: pouches, runes, talismans, pearls, the intricate pouch, ashes and
    the needle. Its 14-16 pearls go to the inventory like any other roll.
  - The rare table rolls apart: Atlax's diary (once), the catalytic talisman, the abyssal needle
    (once), the lantern and the dyes. The Abyssal protector is 1/4,000, through the pets plugin.
  - The pouch is the next one the player lacks, else the table rolls again. A decayed pouch counts as had, and so does
    one banked, in a grave or on the ground; with a colossal pouch none is missing (Wiki). The abyssal creatures ask the
    same (`runecrafting:missing-pouch`).
  - The law and death talismans need their quests.
  - Runes past the player's level come at a third (ours; the Wiki doesn't give the reduction).
  - New pouches don't come prefilled with pure essence yet.
- **Intricate pouch** (Wiki): Open needs two free slots ("You need at least two free inventory
  spaces to open this pouch."). Pre-roll, main and hard-clue tertiary tables. Objectbox "You open
  the intricate pouch and find something inside!" (Leagues capture), showing the first item found.
  A clue adds "You find a clue scroll at the bottom of the pouch." (spam, for a scroll box too)
  and stands beside that item in the box (rsprox 243/921873 t12463, 243/923088 t4581).
- **Atlax's diary** (Wiki): Read opens the book interface from
  `server/plugins/minigames/data/atlax-diary.js`. The text isn't in the cache and isn't
  transcribed yet; until it is, Read says so in the chat.
- **A needle on the Rewards Guardian** replaces a lost abyssal needle or colossal pouch after
  a drop or purchase ([Wiki, including the 9 December 2026 fix](https://oldschool.runescape.wiki/w/Abyssal_needle)).
  The abyssal needle on a
  pouch stitches the four into a colossal pouch (see Essence pouches).
- **Apprentice Felix:**
  - Trade, and his transcript's shop, open the Omnishop at `gotr_reward_shop_all` (row 7142,
    captured for an account with every quest). The other rows (`_none`, `_law`, `_death`,
    `_blood`, `_law_death`, `_law_blood`, `_death_blood`) follow Troll Stronghold, Mourning's End
    Part II and Sins of the Father.
  - Felix's binding to the old Temple Supplies shop in shops.json is removed. The Temple of the
    Eye quest copies keep it.
  - A dye on Felix plays his transcript ("You show the abyssal red dye to Felix.", Leagues
    capture) and swaps it.
  - His transcript's sales (Wiki: Abyssal pearls): a dye for 50 pearls and an abyssal lantern (any
    of its lit or dyed versions) for 100. The options show only for what the player holds, and an
    item gone by the time of the sale sells nothing.
  - His transcript's lantern: 1,500 pearls in the inventory buy an abyssal lantern (Wiki).
- **Apprentice Cordelia** (her transcript; the opening line is captured):
  - 25 pearls unlock the repairs (`gotr_cordelia_repair_pouch`, which gives her the Repair
    option). Each repair then costs 1 pearl and repairs every decayed pouch, those in the bank too
    (Wiki: Essence pouch). Both take pearls from the inventory: a refused purchase leaves them untouched.
  - The Repair option's chat lines are ours.
- **Chatter:** Tamara and Cordelia say the captured lines during a game, every 25-50 ticks (ours).
- **Not built:** Tamara's barrier lock (themed worlds only), and the spotanim of the lantern's logs that give
  bonus runes, in place of the altar's. When it shows is unknown: with magic logs on 6 of 6 crafts
  (rsprox.com 62d9bedf8bd54fbbaffaacedea00ed70 ticks 515 to 749), with redwood on 1 of 17.

## Existing code it touches

- **Temple of the Eye (`plugins/quests/quests/TempleOfTheEye.Quest.js`)** runs its scenes on the
  temple's two template squares, not here: the untouched temple at 2368-2431,5632-5695 and the
  tutorial's at 2432-2495,5696-5759 (Quest Helper's tiles and capture 1693's cameras). Its
  handlers step aside for anyone who has finished the quest, so they can run before the
  minigame's: GotR loads after Shopkeepers (`dependsOn`), so after the
  quests and skills too. A relog during the tutorial keeps its items (`Temple.login` only strips finished
  players).
- **Runecrafting (`plugins/skills/Runecrafting.plugin.js`):**
  - The essence pouches move to `runecrafting/Pouches.Runecrafting.js`.
  - It answers "runecrafting:altar-rune" so GotR crafts with its rune data.
  - Its XP table follows the Wiki.
  - GotR's altar, exit-portal and pouch handlers only claim players in a game. The altar and
    exit portal are Runecrafting's own locs, so GotR claims them in `onBeforeObjectInteraction`
    for a player on an altar trip; without guardian essence the click falls through to plain
    Runecraft.
  - A logout ends the game, so a login at the altar of a trip (saved as
    `guardians-of-the-rift:altar-trip`) goes to the temple's lobby, as a login on the game's side
    of the barrier does. Before issue 2698 the altar's portal then sent the player out to its
    ruins.
- **Data:** the Great Guardian and the apprentices in `npc-spawns.json`, the fighters in
  `npc-combat-defs.json`, and Felix's old shop binding dropped from `shops.json`.
- **`plugins/interface/data/minigame-teleports.json`** already lists Guardians of the Rift
  (3615,9477).

## Phases (all built, one commit each)

1. Lobby, barrier and the game loop: the temple Area, one world-wide game, power and the HUD,
   Power-up, the end-of-game points and XP.
2. Essence: mining and the 250 cap, the workbench, the huge-remains portals and the rubble, the
   Deposit Pool, essence pouches (with guardian essence and the colossal pouch).
3. Portal Guardians: altar rotation, Enter with the overlay, crafting guardian essence into
   runes, stones and charged cells, portal talismans.
4. Cells, barriers and rift guardians.
5. Abyssal creatures and the fight.
6. Rewards: the Rewards Guardian and its tables, the intricate pouch, Felix, Cordelia, the abyssal
   needle.

## The bot

`guardians_of_the_rift` (`plugins/bots/bot-scripts/minigames/GuardiansOfTheRift.BotScripts.js`) plays it with client reads and
clicks only; the temple and the numbers of the game's screen are `sdk.data.server.bossFight("Guardians of the Rift")`
(`Facts.GuardiansOfTheRift.js`). `rift-guards` is a team, `guardians_of_the_rift_solo` one player.

- **Lobby:** weak barriers from uncharged cells on up to four tiles; the others stay whole for later, since the surge breaks weak ones.
- **Opening:** fragments from the large remains, back at the bench with 95 ticks to go, so that a full load is ready as the altars open.
- **Then:** the altar with the stronger cell, the stones to the Great Guardian, the portal to the great remains whenever it is open.
- **Cells:** rift guardians up to the limit; a barrier first when none stands, or none is strong after the surge.
- Teams of four won all 6 trial games, at 655-726 ticks. Alone it won 4 of 9: from about tick 600 the creatures come faster than two rift
  guardians kill them, so a player alone has to have all 250 stones in by then. More mining at the start (tried: 15 to 75 ticks more) lost nearly
  every game.

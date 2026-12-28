# Random events

[Pinball](https://oldschool.runescape.wiki/w/Pinball) gives five noted sapphires,
emeralds or rubies at 3/10 each, or two noted diamonds at 1/10.
[Flippa's transcript](https://oldschool.runescape.wiki/w/Transcript:Flippa) supplies
the yes/no invitation. In cache revision 241 the invitation is NPC 6744 (`FLIPPA_2`),
with `Talk-to` and `Dismiss`; NPC 5427 (`FLIPPA`) is the two-tile room variant
with only `Talk-To`, whose spelling does not match the invitation action hook.

RSProx recordings **1844** (revision 227, Leagues V) and **1098** (revision 237,
Leagues VI) show the accepted event end to end:

- The player arrives on **1972,5046**. Room NPCs 5427 Flippa and 5428 Tilt spawn at
  **1973,5041** and **1971,5041** (Flippa facing west, Tilt east); 6744 follows the
  player in, then disappears after Tilt speaks.
- Tilt, not a game message, gives the instructions as an NPC dialogue:
  "You poke 10 flashing pillars, right? You NOT poke other pillars, right? Okay,
  you go play now." Talking to either room NPC repeats the Wiki transcript's
  alternating player/NPC lines before and after ten points. No per-poke score
  messages are sent.
- The room places only the inactive post ids 8982/8984/9079/9081/9258. The glow is
  `loc_anim` **4005** (`pinball_post`) on that object; **4006**
  (`pinball_post_inactive`) stops it. The object id itself never changes, so the
  plugin animates the map object instead of swapping it for 8983/8994/8995/9080/9259.
- The tenth correct tag sends "Congratulations, you have won!" and "You may now
  leave the game area."; leaving pays the noted gem through the shared reward path,
  preceded by "You were awarded five sapphires/rubies!" (or the matching
  emeralds/diamonds line).

This plugin adapts existing implementations rather than inventing event control flow.
Full upstream notices are retained in [LICENSES.txt](LICENSES.txt).

* [Void RandomEvents.kt](https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/activity/event/random/RandomEvents.kt): initial cooldown, eligibility and re-arm before spawn attempt.
* [Void InPlaceRandomEvent.kt](https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/activity/event/random/InPlaceRandomEvent.kt): owned follower, reminder/lifetime and orphan cleanup.
* [Void SandwichLady.kt](https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/activity/event/random/sandwich_lady/SandwichLady.kt): ownership, requested food, tray selection and clearing state before serving.
* [Void RandomEventGift.kt](https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/activity/event/random/RandomEventGift.kt): lamp skill selection, ten times base level XP and consuming its slot. Local chatbox prompts provide selection/confirmation; XP uses existing world/account restrictions.
* [Void Certer.kt](https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/activity/event/random/certer/Certer.kt): three distinct shuffled choices, owner checks, correct reward and ending a wrong answer without reward. OSRS interface 184 replaces RS3's interface/enums, and OSRS gifts replace RS3 reward bags.
* [LostCity Genie](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/scripts/general/macro_event_genie.rs2) and [Drunken Dwarf](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/scripts/general/macro_event_drunken_dwarf.rs2): owner/non-owner reward flow, lamp and kebab/beer reward data.
* [LostCity macro_events.rs2](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/scripts/macro_events.rs2): adjacent traversable spawn square.
* [LostCity Mysterious Old Man](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/scripts/general/macro_event_mysterious_old_man.rs2): direct-gift follower/ownership flow. Current OSRS gift data uses the shared Rick/Certer table; historical forced teleports are omitted.
* [LostCity triffid](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/scripts/general/macro_event_triffid.rs2) and [NPC config](https://github.com/LostCityRS/Content/blob/d188d6a6921c6cdc2309962c1bc2bac94fd2d6d3/scripts/macro%20events/configs/antimacro.npc): stationary growth animation, owner-only picking, immature refusal and 45-tick maturity. Current OSRS has dismissal and no hostile stage.

These clean local checkouts were inspected alongside the listed OpenRune and Project
Gielinor repository trees, which contained no reusable implementations of these events.
Void is RS3 and LostCity is historical RuneScape: current OSRS behaviour wins.
[Sandwich lady](https://oldschool.runescape.wiki/w/Sandwich_lady) supplies the seven
OSRS choices, 1/64 stale baguette chance when baguette is offered, and harmless
wrong choices; RS3 gift bags/doughnuts and historical attacks/teleports are omitted.
[Genie](https://oldschool.runescape.wiki/w/Genie) supplies the lamp and dismissal;
[Drunken Dwarf transcript](https://oldschool.runescape.wiki/w/Transcript:Drunken_Dwarf)
supports other players seeing/talking to the NPC with owner-only rewards.
[Scaled XP](https://oldschool.runescape.wiki/w/Module:ScaledExperience/doc) confirms
ten times skill level. Sandwich foods follow the Wiki food pages, including
[baguette](https://oldschool.runescape.wiki/w/Baguette) and
[meat pie](https://oldschool.runescape.wiki/w/Meat_pie).

Cache 237 verified NPCs 326/5510/322 and their Talk-to/Dismiss actions, lamp 2528 Rub,
and reward Eat actions. `yarn dump:widget 297` and `yarn dump:cs2 1358`/`2267`
confirm sandwich tray root/title2/selectors6–12 and model angle initialization.

The [Random events Wiki page](https://oldschool.runescape.wiki/w/Random_events) records
Mod Ash's timing details: pick a real-time due timestamp 60–120 minutes after the last
event, check every five minutes of in-game time, and if it became due offline, move it
forward by 10–70 minutes. The next timestamp is persisted as `random-events:next-at`;
the due check stays armed while busy and is re-armed before a spawn attempt. Event
definitions are selected uniformly after filtering; teleporting events are excluded in
PvP Wilderness, and transformed players are ineligible. Ignored events expire after
one minute; an event's dismissal or completion does not reset its timer. A due event
stalled by a busy action remains pending and is attempted when that action clears. The

Combat is not a blanket scheduler veto. This interprets the Wiki's
[Trivia](https://oldschool.runescape.wiki/w/Random_events#Trivia), which describes the
post-2014 events as independent of the player's activity, alongside Spawn mechanics'
location/transformation exclusions and interface/Make-X stalls. The Wiki does not state
a separate combat eligibility rule; no packet capture verifies that edge case. Spawning
an invitation never teleports the player: `Teleports.begin` runs only after accepting
the event's dialogue. A regression covers a Mime invitation with combat target, attacker
and combat-following set, including ignoring and declining it without movement.

Normal-world rsprox captures 3147/rev232 and 2483 show an emote-unlock interface and
initial Count Check placement only; they provide no spawn-timing evidence.

### Location eligibility

[Locations without random events](https://oldschool.runescape.wiki/w/Random_events#Locations_without_random_events),
[reduced pools](https://oldschool.runescape.wiki/w/Random_events#Locations_with_fewer_random_events),
and [bank exceptions](https://oldschool.runescape.wiki/w/Random_events#Bank_locations_with_random_events)
drive `Locations.RandomEvents.js` and its local `data/locations.json`. Ordinary banks
block new invitations, including Genie/Count Check/Jekyll. Those three can **follow**
into a bank; other invitations end immediately on entering a forbidden location,
including when an interaction arrives before the next player process. The
[1 November 2023 update](https://oldschool.runescape.wiki/w/Update:Forestry_Tweaks,_Security_%26_More)
is recorded by the Wiki as allowing these three followers into banks, not as
allowing fresh bank spawns. Owner testing commands retain the same location rules.

Bank roof boxes enclose the connected roof tiles around `Bank booth` placements
from cache revision 241 (`yarn dump:loc --json "Bank booth" "Closed bank booth"`).
The live roof bit is also required: a street or roof gap inside the enclosing
rectangle remains eligible. Roofless booths and bank chests exclude adjacent
standing tiles, with the Wiki's named exceptions for Giants' Foundry, Myths' Guild,
Rogues' Den, Trouble Brewing's bank and the Hosidius charcoal furnaces. Ferox answers
the `random-events:eligibility` custom event using its existing captured town
polygon, so the full roster can appear inside its barriers; the Wilderness buffer
keeps the teleport-event restriction.

The four original Hunter biomes (Feldip, Piscatoris, Rellekka and Uzer) exclude
teleporting events. Their map footprints follow the Wiki's named habitats and the
cache/Wiki-sourced creature placements. Later hunting grounds, other planes, and
the surrounding towns do not inherit this rule. Underwater and the Kalphite Lair
use the Wiki's explicit reduced pools, including the Drill Demon exception in
the latter. Managed Giants' Foundry, the public dark caves, Slayer Tower basement
and Creature Creation no longer suppress events simply because they are Areas.
These permissions identify the Area itself: other arenas owned by the shared
Quests plugin remain excluded, and public-area permission does not bypass banks.
Other unclassified managed areas remain excluded.

The Grand Exchange plaza is excluded using the active terrain's circular underlay-55
component and its overlay-173 paving rim (three tiles wide). The stored spans follow
those painted tiles, retaining grass corners; the exact server cutoff on the outward
footpaths is uncaptured. The older cannon polygon names an unverified private-server
source and was not used. Actual-cache tests check the plaza, rim and grass samples.

[Forestry: Part Two](https://oldschool.runescape.wiki/w/Update:Forestry:_Part_Two)
disabled random events around crashed stars. Shooting Stars answers the same custom
eligibility event from its current star state, after the crash and until removal,
on that star's plane. Its existing 15-tile vicinity is used; the live-OSRS radius is
unverified. The permission is queried live, so no copied landing rectangles or stale
star zones remain after removal. The [12 July 2023 Forestry update](https://oldschool.runescape.wiki/w/Update:Forestry:_Part_One_-_Further_Changes)
stopped random events "in range of Forestry events"; `Spawns.Forestry.js` answers the
same eligibility event while an event (or one about to appear) stands within its own
30-tile range on the player's plane. The Wiki gives no distance, so that range is ours.

Limits: cache landscape and creature habitats are **not** captured live-OSRS
server-zone boundaries. Roofless/chest zone edges and the original Hunter edges
remain approximations; this is not evidence for exact tile-for-tile parity.
The star radius, GE footpath cutoff and combat eligibility edge case above are not
captured. No generated osrsreboxed data is changed.
No events spawn while the `random-events:enabled` world config is false; active events
still expire.

Agent MCP's existing `advance_time` now advances the persisted scheduling clock and
invitation lifetime. It does not advance teleport-session puzzles or their tick tasks.
Live checks on worktree MCP 49819 covered Draynor street spawning, Dwarf removal
on bank entry, retaining Genie on entry while refusing a fresh bank invitation,
Feldip's Mime refusal/Genie acceptance, and Mime invitations inside Ferox and the
managed Giants' Foundry. Advancing the natural scheduler at Lumbridge produced a
Beekeeper invitation without moving the player. Further live checks covered GE
plaza refusal versus adjacent grass permission, removing a
following Genie on entry to the paving, refusing invitations by a crashed star,
allowing them beyond its vicinity, and releasing the old exclusion on replacement.
The targeted Random Events,
Ferox, Shooting Stars and food suites pass 120 tests, including actual-cache
bank/street/floor and GE terrain checks, the live-star exclusion lifecycle,
and the registered Slayer Tower and Creature Creation Areas.

Rewards require inventory capacity and retain the event on failure. Stackable gifts
can join an existing stack; Jekyll's exchange frees its exact herb slot. State clears
before adding items, callbacks check server ownership and the lamp's exact slot/item,
and logout/disconnect/death invalidate pending rewards. Expiry/distance/instance
changes remove followers. All 24 cache skills are selectable via existing prompts;
blocked/maxed XP retains the lamp. No native reward interface 240 reconstruction,
dependencies or core feature hooks are needed.

Owners can test with `::randevt [id]`, bypassing the natural cooldown and scheduler
enable flag. Omit the index for a random event. The zero-based indices are:
0 Genie, 1 Sandwich Lady, 2 Drunken Dwarf, 3 Rick Turpentine, 4 Certers,
5 Mysterious Old Man, 6 Dr Jekyll, 7 Strange Plant. F2P only exposes indices 0–5.
The command replaces your previous event using its normal cleanup, and retains
location eligibility, traversable spawning, ownership, expiry and reward checks. Its
description is registered for command search.

Verify after build: `node --test tests/random-events.test.cjs tests/ferox-enclave.test.cjs tests/food-effects.test.cjs tests/shooting-stars.test.cjs`.
These tests exercise real plugin registration with controlled lifecycle/collision/
inventory adapters, plus the real Inventory reward path. From `client/`, run
`yarn tsx tests/widget-loader.test.ts` to check the plugin's actual selection flags
against the current cache decoder/menu builder. These do not replace a live-client
visual check of tray rendering.

## Rick Turpentine, Dr Jekyll and Certers

[Rick Turpentine](https://oldschool.runescape.wiki/w/Rick_Turpentine),
[Certer](https://oldschool.runescape.wiki/w/Certer) and
[Dr Jekyll](https://oldschool.runescape.wiki/w/Dr_Jekyll) supply current OSRS behaviour.
Direct Wiki reads were blocked; the current Wiki text was inspected through
[Rick's mirror](https://osrsindex.com/wiki/rick-turpentine?site=osrs_wiki),
[Certer's mirror](https://osrsindex.com/wiki/certer?site=osrs_wiki) and
[Jekyll's mirror](https://osrsindex.com/wiki/dr-jekyll?site=osrs_wiki).
The local NPC dialogue dataset independently confirms Jekyll's herb/potion pairs.
No reusable Rick/Jekyll implementation was found in the listed local reference
sources, so their handlers adapt the established owner/gift lifecycle.

Rick and Certers share the Wiki's estimated 150-entry weighted reward table:
coins, kebab, spinach roll, four uncut gems, cosmic talisman and key halves.
Key halves become 640 coins in F2P. Rewards are rolled once, retained across
inventory failures, and cannot be rerolled by reopening dialogue/interface.
[Spinach roll](https://oldschool.runescape.wiki/w/Spinach_roll) heals two;
RuneLite's local `ItemStatChanges.java` confirms this food value.

Jekyll is a separate `members: true` plugin. It contributes its spawn definition
through the generic `random-events:definitions` custom event during startup;
F2P excludes Jekyll; the final event counts are listed below. The fourteen clean,
unnoted herb exchanges follow the Wiki, including torstol → stamina(4), and
the no-herb/refusal reward is strength(2). Huasca is not accepted. Each talk
rechecks inventory so banking can change the requested herb, while callbacks
validate the active event, current prompt and exact captured herb slot/item.
There is no obsolete Mr Hyde punishment.

Cache 237 verifies NPCs 375/307/5436–5438 with Talk-to/Dismiss and rewards with
their normal Eat/Drink actions. `yarn dump:widget 184` verifies Certer model7,
texts1–3 and selectors8–10 (option1). Cache quiz-presentation items 6189/6191–6198
have the expected model/angles/zoom. RuneLite's generated `ItemID.java` gives
their food/weapon/armour/tool/jewellery categories, and the historical
[presentation-item list](https://runescape.wiki/w/Hex_edit_detected) identifies
fish, sword, battleaxe, helmet, shield, shears, spade, ring and necklace.
Both fish models have the same answer; one is used to keep nine distinct choices.
A second click on the NPC re-rolls the question (rsprox 552 ticks 20007-20008). Incorrect
answers end the event without reward. The selectors use option1 through their cache flags;
live sends no IF_SETEVENTS for 184 or the tray, so neither does the plugin.
The Certer brothers share one event weight.

Tests cover all fourteen herb exchanges, F2P exclusion/key replacement, correct
and incorrect answers, packet option/owner/interface checks, full inventory,
stacked coins, stale prompts, banking changes and duplicate reward prevention.
Native Certer/tray appearance still needs a live-client visual check.

## Rewards with a full inventory

Every event reward goes through `Rewards.RandomEvents.js`. The
[Random events Wiki page](https://oldschool.runescape.wiki/w/Random_events) says a reward
received with a full inventory is dropped to the floor and stays there for up to three
hours. The rsprox captures show how:

- Each item is handled on its own. What fits joins the inventory with
  `Your reward is: <col=ff0000>N</col> x <col=ff0000>Name</col>.`; the rest is placed
  under the player with
  `Your reward is: <col=ff0000>N</col> x <col=ff0000>Name</col> - it has been placed <col=ff0000>on the ground</col>.`
  A live Drunken Dwarf capture (not published on rsprox.net) with one free
  slot gave the beer, then placed the kebab on the ground, then the dwarf's line
  "I 'new it were you matey! I remember your kebab stories! 'Ere, have some ob the good
  stuff!".
- The dropped stack is owner-only with `despawn=18000` ticks (three hours). Tradeable
  items (between players: a mystery box's flyer too, which the Grand Exchange doesn't sell)
  turn public after the usual 100 ticks (`reveal=100`: a sandwich lady's meat pie in
  recording 96, Maze runes, feathers and arrows in 1764); untradeable ones never do
  (`neverturnpublic=true`: Drill Demon camo top in 1852, Freaky Forester lederhosen in
  554 and 1757). These are Leagues V recordings; the Wiki statement above is the
  main-game source. The Strange plant's fruit stays private although it is tradeable,
  as its own Wiki page says.
- The reward message comes first, then the NPC's line in a chat dialogue: the Genie's
  "Ah, so you are there, Master <name>. I'm so glad you summoned me. Please take this lamp
  and make your wish." (1434, 2605, 3056), the Mysterious Old Man's "Ah, so you are there.
  I hoped you would talk to me, I get so lonely. Here, have a present! I must be going now
  though." (1545; also 3276 and 3285 on Grid Master worlds), the Sandwich lady's "Hope that fills you up!" (1695, 3057,
  4222) and the Strange plant's "You pick the fruit from the plant." message (1625). Live
  sends no "gives you a lamp" style message of its own.
- The Sandwich lady offers the food in a dialogue first, "You look hungry to me. I tell
  you what - have a <food> on me." (a bread roll, a pie, a kebab ...), and opens the tray
  when it is continued (3057).

Teleporting events give their rewards at the return tile through the same path.
`ItemOnGround` carries the per-stack lifetime (`registerLocation(..., { goesGlobal,
despawnDelay })`), which the client is also sent as the stack's despawn tick; a stack
with its own lifetime never merges into an ordinary one.

## Mysterious Old Man and Strange Plant

The direct-gift [Mysterious Old Man](https://oldschool.runescape.wiki/w/Mysterious_Old_Man)
event now shares the owned gift/retry/dismissal flow. The current
[random-events Wiki mirror](https://osrsindex.com/wiki/random-events?site=osrs_wiki)
confirms direct gifts remain available on members worlds since November 2023;
Rick's Wiki reward references also confirm the shared table/key substitutions.
This does not implement his separate Maze or Mime invitations.
RuneLite's generated `NpcID.java` distinguishes `MACRO_MYSTERIOUS_OLD_MAN` 6750
from underwater 6751, maze 6752, mime 6753 and the unrelated static 6742 NPC.
Cache 237 confirms 6750 has Talk-to/Dismiss.

[Strange Plant](https://oldschool.runescape.wiki/w/Strange_plant), read through its
[Wiki mirror](https://osrsindex.com/wiki/strange-plant?site=osrs_wiki), supplies
members-only spawning, growth before picking, one fruit, optional dismissal and
the private three-hour ground reward when inventory is full. The plant stays
at its spawn square and never follows, speaks or attacks. LostCity's 45-tick
growth timer is the timing reference (27 seconds); the current Wiki does not
specify exact maturity timing. Cache 237 confirms NPC323 Pick/Dismiss and
idle349; `yarn dump:seq 348` confirms the growth animation, whose frame lengths
sum to 25.6 seconds. The shared lifecycle removes the plant on reward, dismissal,
expiry, distance or player cleanup; the historical post-pick animation delay is
not reproduced.

[Strange Fruit](https://oldschool.runescape.wiki/w/Strange_fruit), read through its
[Wiki mirror](https://osrsindex.com/wiki/strange-fruit?site=osrs_wiki), supplies
item464 Eat, +30 run energy, poison/venom cure, about 18 seconds of protection
against standard poison/venom reapplication, and no Hitpoints restoration.
It uses canonical Food data and the same run-energy/cure helpers as Potions;
the standard immunity timer covers reapplication but does not stop custom
poison-like damage. Existing longer protection is retained. Zero-heal food
preserves already-overhealed HP. The dropped fruit goes through the shared reward
path below with its own 18,000-tick floor lifetime, and never becomes public; tests
exercise its real `ItemOnGround.process()` lifecycle.

The scheduler now selects among eight events on members worlds and six on F2P.
Tests cover growth boundaries, owner checks, exactly-once gifts/fruit, full
inventory ground visibility/lifetime, dismissal and lifecycle cleanup, F2P
exclusion, and actual fruit consumption with cooldown, slot and effect checks.
Live-client appearance remains unverified.

## The remaining events

The second batch implements all of the wiki's remaining random events: Beekeeper,
Capt' Arnav's Chest, Count Check, Drill Demon, Evil Bob (island), Prison Pete,
Evil twin, Freaky Forester, Gravedigger, Kiss the frog, Maze, Mime, Pillory,
Pinball, Quiz Master and Surprise Exam. Behaviour comes from the current OSRS
Wiki pages and transcripts (old-school.runescape.wiki `Random events` and each
event page), read directly; where a transcript sentence is reproduced, the wiki
is the source. No new upstream code was copied, so LICENSES.txt is unchanged.

Event control flow reuses the first batch's owner/follower/expiry lifecycle. An
accepting dialogue starts a **session** (`Teleports.RandomEvents.js`): the return tile is
remembered, the player is moved to the event area, the invitation NPC is removed
without a reward, and a `RandomEventArea` per destination ends the session when
the player leaves by any route (teleport, death, command). Teleports inside a
session are refused; the return tile is persisted before moving, logout restores it
before save, and crash recovery restores the exact tile (Lumbridge is only the fallback
when no return tile was saved). Event areas, scenery and the
static NPCs (Mime, Sergeant Damien, the forester and pheasants, Evil Bob, the
servant, Prison Pete, the graves, maze and pinball props, the beehive field, the
quiz room, the exam classroom and the pillory cages) already ship in the world
and cache data; each module spawns only its dynamic pieces (signs are the map's
own posts, swapped between the four exercise ids; balloons, Leo, Molly, Flippa,
the beekeeper and the event NPCs are owner-scoped).

Interfaces are the cache's and are driven the way the captures drive them; each one's
evidence is in the audit section at the end of this page. Quiz Master is chatbox 191 filled
by script 3799 (its components are created by that script, so a dump shows none); Capt'
Arnav is 26 on varp 531; Beekeeper is 420 with real `IF_BUTTOND` drags and varbits
10601-10608; the Evil twin claw is a per-player LocDel/LocAdd of 20811/20812 with the camera
following; Surprise Exam is 103/559 through scripts 51/52. The Maze HUD is overlay 209
reading varp 531.

Rewards follow each wiki page and capture: Coins use the genuine item and bulk rewards use
noted ids. Lamps and the Book of Knowledge share the xpreward interface (10 x and 15 x
level). This server has no Jagex Account upgrade, so Count Check checks the real
Bank PIN state (waived for Ultimate Ironmen) and his pass line does not claim a
Jagex Account the player may not have. The Wiki transcript also has separate
"no Jagex Account" fail lines; those are unreachable here by design.

Outfit pieces count as owned in the inventory, equipment, bank or the house's costume room
(`Teleports.owns`, through `construction:costume-retrieve` in inspect mode), so a piece kept in
the fancy dress box (cache enum 3291) is not paid again. [Camouflage
outfit](https://oldschool.runescape.wiki/w/Camouflage_outfit): the camo top comes first "If
players do not have any pieces stored in a bank, in their player-owned house, or inventory";
[Drill Demon](https://oldschool.runescape.wiki/w/Drill_Demon): an Ultimate Ironman carries the
pieces or stores them "inside their fancy dress box" before the emotes unlock.

[Gravedigger](https://oldschool.runescape.wiki/w/Gravedigger) pays the wearable
[zombie outfit](https://oldschool.runescape.wiki/w/Zombie_outfit), not the 2015 Halloween
Gravedigger outfit. The Wiki item pages and cache give the ids: zombie shirt 7592, trousers
7593, mask 7594, gloves 7595, boots 7596. The Gravedigger mask/top/leggings/boots/gloves
13283-13287 (placeholders 18115-18119) are a different outfit and are never rewarded here.

`::randevt [id]` now lists all 24 events on members worlds and 22 on F2P (Dr
Jekyll and the Strange Plant are members-only). The zero-based order is: 0 Genie, 1 Sandwich Lady,
2 Drunken Dwarf, 3 Rick Turpentine, 4 Certers, 5 Mysterious Old Man, 6 Dr
Jekyll, 7 Count Check, 8 Kiss the frog, 9 Capt' Arnav, 10 Beekeeper, 11 Quiz
Master, 12 Drill Demon, 13 Freaky Forester, 14 Gravedigger, 15 Pinball, 16 Evil
Bob, 17 Prison Pete, 18 Evil twin, 19 Maze, 20 Mime, 21 Pillory, 22 Surprise
Exam, 23 Strange Plant. F2P omits Jekyll, so its indices shift down by one after
index 5. The command still bypasses the cooldown and enabled flag but requires the
player to be outside restricted actions and areas, including private instances and
Tutorial Island.

Verify after build: `node --test tests/random-events.test.cjs`.


Drill Demon placement: [RSProx archive submission
1846](https://rsprox.net/download/1846) (revision 227, 8 December 2024) is the
only submission containing exercise mat loc 20810. Decoded with the revision-227
protocol tables, its drill rebuild is zone 395/602 (base 3128,4768). NPC 337
(Sergeant Damien) is at 3163,4822 and NPC 6743 at 3163,4820. The NPC update
origin, which is the player's tile, is 3163,4820 on arrival and
3160/3162/3164,4820 while exercising: the player stands on the north tile of a
1x2 mat (its sign is at 4821) and faces the sign, so a mat click must walk the
player onto that tile rather than play the emote from the gap between mats.
The map's two halves of each mat are 1x1 type-22 locs at 4819 and 4820.


## Audit against RSProx and the Wiki (November 2026)

Every event was compared with captures (revisions 224-238, ids checked against the 241 cache)
and its Wiki page and transcript. Captures outrank the Wiki where they differ: Drill Demon
takes five exercises in both recordings (1846, 1852), though the Wiki says four.

| Event | Recordings |
| --- | --- |
| Shared follower timeline (greeting +1, a line every 10 ticks, goodbye +100, gone +103) | 127, 555, 1102, 3275, 1105 |
| Certers, Sandwich lady | 552, 1858, 1704, 1105; 3057, 4222, 1695, 549 |
| Genie, Dwarf, Rick, Old Man, Jekyll, Count Check | 1102, 127; 1104, 1885; 1102; 1862, 3276; 560, 4056, 3273; 3275 |
| Quiz Master, Mystery box | 4156, 558, 1158, 579, 1858, 86, 941 |
| Capt' Arnav, Pillory | 1108, 91; 1108, 1840, 559 |
| Drill Demon, Freaky Forester, Gravedigger, Pinball | 1846, 1852; 3998, 554, 1757; 550; 1844, 1098 |
| Evil Bob, Prison Pete, Evil twin, Maze | 73, 1718; 4067, 555; 1104, 1105, 75; 1764 |
| Mime, Surprise Exam, Beekeeper, Kiss the frog | 1855, 1104, 1885, 1098, 127, 75; 4051, 571, 1104, 1843, 553, 91; 1875; 1702, 1723 |

### Prison Pete balloon pops

In rsprox 4067 (cycles 5096/5097, 5142/5143, 5166/5167) and 555 (6068/6069, 6107/6108,
6148/6149) clicking Pop sends the burst graphic 524 and sound 2384 on the clicked tile, then the
key message and a telejump of that same balloon to another tile of the cage on the next tick. It
is not deleted and respawned; it keeps wandering from the new tile. The six landings there are
7-14 Chebyshev tiles from the popped balloon, and three further local recordings (1000410,
1000454, 1002489) show the same pattern (15 landings, all 7-14). Those recordings also land at
(2078, 4459) and (2087, 4472), so the plugin uses the room's walkable floor x 2078-2093,
y 4459-4472 and keeps at least 7 tiles from the balloon.

Not settled by any recording, so Wiki text or nothing is used:

- Wrong answers and failures: Capt' Arnav, Pillory keys, Drill exercises, Pinball posts,
  Certers, Surprise Exam, Beekeeper builds. Their sounds are unknown and not played.
- Mime: whether a mistake resets the count, and the odds between outfit pieces and emotes.
- Kiss the frog: what the touch, polite and Frogland routes do next, and the Thessalia
  exchange. The user's capture gotr/20261020T153228 picks a touch twice (ticks 1520, 1524), but
  combat hits close the chat, so the turn-back is never shown.
- Surprise Exam's pool holds only the 16 questions seen; live has more on the server.
- Gravedigger coffin 7587's contents are by elimination, on 7588's layout.
- Varrock and Seers' pillory cage tiles are inferred; all three recordings are Yanille.
- Maze chests: rsprox local 1000149 (rev 227) opens three. Each sends the objectbox (193) with
  the item and "You've found some bolts!" (tick 1524), "...water runes!" (1573) and "...earth
  runes!" (1595) in the tick the item is added and the chest turns 14988; no animation or sound.
  The other seven lines are LostCity's (macro_event_maze.rs2), whose three captured ones match.
  Wiki Maze/Chest (Maze): a full inventory banks the item (an Ultimate Ironman's, or one with
  no bank room, drops under the player), and the potential drain doesn't count down while a
  dialogue is held open (a walk click closes it, as live); a chest that takes the last 1% waits
  for its box to close before the player goes home (Ours). A chest's 60-second re-close keeps
  running, so holding the box lets it be looted again (Wiki Maze). No message is sent for a
  banked item (Ours). In 1000149 the drain runs every 5 ticks (1516, 1521, 1526 ...): the box
  held 1524-1526 doesn't move it, and the 1596 drop held by the 1595-1597 box lands at 1597
  then 1602, so live fires a drop that falls due under a box when it closes; ours shifts the
  schedule by the held ticks (at most a few ticks per box). The same three opens drop no 1%
  outside the drain; the Wiki's 1% chest cost is kept. Not done: LostCity's "Awww, it's empty!" for Search on an
  open chest and for a chest at 0% potential.

Known differences from live, needing engine work:

- Gravedigger, Pinball, Evil twin, Beekeeper and Maze are instanced live (RebuildRegion, and
  the Maze rotates). Here they use the shared map with owner-scoped NPCs and per-player
  glows; Gravedigger's graves are shared world objects, so two players at once interfere.
- Forester's Kill is scripted, not a real attack; pheasants have no combat data.
- Modal 566 ("Do you need to collect any dropped items?") is not sent; its conditions are unknown.
- Chat wraps at 53 characters, live by font width, so a few pages break differently.
- Wiki no-event zones and bank exceptions without coordinates are not enforced.

Checked on a live server through the agent MCP: all 24 events spawn and talk, every teleporting
event reaches its captured arrival tile, relogging returns the player, Freaky Forester start to
finish, decline and dismiss. Not checked in a real client: rendering of any interface.

### Quiz Master wrong answer

A user rsprox capture of a whole quiz (one right, one wrong, then four right) shows the wrong
reply on the click tick: sound 2277 (a right one sends 2309), the host's head on `chatsad3` (612)
where right answers use `chathap3` (569), and "WRONG!<br>That's just WRONG!<br>Okay, next
question!" on three lines with align height 20. The next question opens three ticks later, as
after a right answer, and the streak starts over: the win came on the fourth right answer after
the wrong one. The other wrong lines come from the Wiki transcript with our line breaks.

### Dismiss

RSProx Dismiss clicks on 21 event NPC families (revisions 223-237: the Genie, Sandwich lady,
Drunken Dwarf, certers, Count Check, Mysterious Old Man, Evil Bob, the Frog crier, Strange plant
and every invitation NPC) all make the owner play one of No (856), Wave (863), Yawn (2111),
Angry (859) or Ya boo sucks (2110), with delay 10, on the click tick; each emote is about as
common as the others. The Wiki pages don't mention the emote. In Kiss the Frog the crier (5429)
and the other frogs (5430) carry Dismiss and the crowned frog (5431) does not; live's Dismiss
on the crier ends the whole event. Dismiss on 5430 has no capture and is ours by the same rule.

### Kiss the frog chatheads and wordings

From rsprox 1702 (ticks 2008-2035) and the user's capture gotr/20261020T153228 (ticks
1501-1602, five menus over three pleas): the crowned frog's plea is chatsad3 (612) every time;
the player's touch line is chatquiz1 (554) and the kiss chathap1 (567); the frog's "Yes!" is
chathap1 and the royal's thanks chathap4 (570, four lines); the crier's and the other frogs'
lines are chatneu1 (588). The menu is shuffled (1702 opens with the frog wording, the user's
capture with touch or refusal) and adds "This really isn't a good time for me, sorry." and
"It looks better to be a frog. Make me one!" to the Wiki's wordings. Ignored, the crier's last
line is at +100 ticks, it goes at +101 and the frogs at +102.

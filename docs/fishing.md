# Fishing

Fishing spots are `server/plugins/skills/Fishing.plugin.js`: one loop for every spot, with a tool
per spot option (`TOOLS`) and its fish, levels, XP and catch charts (`FISH`). Units with their own
rules sit in `server/plugins/skills/fishing/` (harpoons, the angler's outfit, the Fishing Guild,
minnows, karambwan vessels). Tests: `server/tests/fishing.test.cjs`.

## Sources

- **The OSRS Wiki:** levels, XP and the skilling success charts from each fish's page, the ticks
  between catch rolls from
  [Game tick/Action lengths](https://oldschool.runescape.wiki/w/Game_tick/Action_lengths), and the
  karambwan rules from [Raw karambwan](https://oldschool.runescape.wiki/w/Raw_karambwan),
  [Raw karambwanji](https://oldschool.runescape.wiki/w/Raw_karambwanji),
  [Karambwan vessel](https://oldschool.runescape.wiki/w/Karambwan_vessel),
  [Fishing spot (karambwanji)](https://oldschool.runescape.wiki/w/Fishing_spot_(karambwanji)) and
  [Fishing spot (karambwan)](https://oldschool.runescape.wiki/w/Fishing_spot_(karambwan)), and
  [Fishing](https://oldschool.runescape.wiki/w/Fishing) for the karambwan spots never moving. Heron
  base chances from [Heron](https://oldschool.runescape.wiki/w/Heron).
- **rsprox recordings** ([rsprox.net database](https://rsprox.net/database)): the karambwan and
  karambwanji messages (recordings 75, 83, 96, 792, 1102 and 1779). These are Leagues and Grid Master
  worlds, whose boosts change the speed, so only their messages and item changes are used.

## Spot types

A spot's tools come from its full cache option list (`SPOT_TOOLS_BY_OPTIONS`), or from its id when
the same options mean different fish (`SPOT_TOOLS_BY_NPC`, which wins). "Net/Bait" is a small
net/bait spot: [Fishing spot (small net, bait)](https://oldschool.runescape.wiki/w/Fishing_spot_(small_net,_bait))
gives its options as "Small net/Net, Bait" and lists Lumbridge Swamp (1530) and the Isle of Souls
(10513) among its locations. The cave "Net/Bait" spots (1499, 1500: frog spawn and cave eels) keep
their own rows by id.

## Catch rolls

- **Ticks per roll (Wiki):** small net (shrimps, anchovies), cage, harpoon and big net spots, and
  the Holy Lake karambwanji, roll every 6 ticks. Rods roll every 5 (fly fishing, bait fishing,
  barbarian fishing, anglerfish); pike takes 6 one time in 5. Karambwan vessels roll every 4,
  minnows every 2. Spots the Wiki's table doesn't list (eels, frog spawn, monkfish, dark crabs)
  keep 5.
- **Chance:** the Wiki's skilling chart, low at level 1 to high at 99, out of 256. A tool's catch
  bonus scales both ends. Several fish on one spot roll highest first, and the first success is
  the catch (a big net rolls each on its own).

## Rainbow fish

Stripy feathers on a river "Lure/Bait" spot fish rainbow fish, for members
([Raw rainbow fish (15183823)](https://oldschool.runescape.wiki/w/Raw_rainbow_fish?oldid=15183823): 38
Fishing, 80 XP, a fly fishing rod and stripy feathers, chart 8/64;
[Fishing (15416710)](https://oldschool.runescape.wiki/w/Fishing?oldid=15416710): stripy feathers "work
the same as normal feathers, but players will only be able to fish rainbow fish, rather than the usual
trout and salmon"). A click on Lure with stripy feathers in the inventory or a tackle box fishes with
`TOOLS.RAINBOW_FLY_ROD`: rainbow fish only, one stripy feather a catch, and the fly rod's start line,
animations, and 5-tick rolls. Without them, Lure fishes trout and salmon with plain feathers. Every
Lure/Bait spot offers it
([Rod Fishing spot (lure, bait) (15413605)](https://oldschool.runescape.wiki/w/Rod_Fishing_spot_(lure,_bait)?oldid=15413605)
excludes none). The heron and clue bottle base is 137,739
([Heron (15388226)](https://oldschool.runescape.wiki/w/Heron?oldid=15388226),
[Clue bottle (15207082)](https://oldschool.runescape.wiki/w/Clue_bottle?oldid=15207082)).

- **Both kinds of feather carried:** from 38 Fishing the stripy feathers are used; below 38 the plain
  ones are. No OSRS source covers it; only RSPS code does: OpenRune-Server tries rainbow fish first,
  and only from 38
  ([FishingCatchLogic.kt](https://github.com/OpenRune/OpenRune-Server/blob/7114a55cb92a480581706ff04ede2d8497482bd5/content/skills/fishing/src/main/kotlin/org/rsmod/content/skills/fishing/FishingCatchLogic.kt#L12),
  [Fishing.kt](https://github.com/OpenRune/OpenRune-Server/blob/7114a55cb92a480581706ff04ede2d8497482bd5/content/skills/fishing/src/main/kotlin/org/rsmod/content/skills/fishing/scripts/Fishing.kt#L215)).
  With stripy feathers alone below 38, Lure says the module's "You need a Fishing level of at least
  38 to do this.", unless the plain rod needs no bait (a league relic's bare hands), which keeps
  fishing trout and salmon.
- **Catch line:** "You catch a rainbow fish." No recording or Wiki page quotes it; only RSPS code
  sends it (OpenRune-Server,
  [Fishing.kt](https://github.com/OpenRune/OpenRune-Server/blob/7114a55cb92a480581706ff04ede2d8497482bd5/content/skills/fishing/src/main/kotlin/org/rsmod/content/skills/fishing/scripts/Fishing.kt#L304)).
- **Running out:** the session keeps its rod, so the last stripy feather ends it with "You don't have
  any suitable feathers left."; so does a boost wearing off below 38, with the level line. The next click
  fishes the plain feathers, if any.
- **Free worlds:** stripy feathers are a members item, unusable there
  ([Members (15415708)](https://oldschool.runescape.wiki/w/Members?oldid=15415708)), so Lure fishes with
  plain feathers or says "You don't have any suitable feathers left."

## Barbarian rod instruction

The [Barbarian Training](https://oldschool.runescape.wiki/w/Barbarian_Training) rod instruction
unlocks leaping-fish catches before the fishing task or the whole miniquest is complete.
`TOOLS.BARBARIAN_ROD` declares `unlock: "barbarian_rod"`; the shared requirements check asks
`fishing:unlocked`, and BarbarianTraining answers from its existing saved `fishingRod` stage.
No answer means locked. Other tools' quest requirements and the independent barehand lesson
remain separate.

Recording **237/01149, tick 8766** sets `brut_fishing_r` to 1 as Otto starts his final instruction
reply. Selecting the topic or closing an earlier line grants nothing. The final reply requires
an actual transcript and Otto still nearby. The first leaping catch advances 1 to 2; telling
Otto advances it to 3. Each stage retains rod permission through the existing save and login
varbit synchronization. The untaught refusal wording is implementation text, not captured text.

`server/tests/barbarian-rod-native.test.cjs` exercises real players, containers, spots, native
NPC/dialogue packets and the fishing task: interrupted instruction, the exact final-reply
boundary, catch resources and XP, movement cancellation, queued-catch permission recheck,
missing transcript/distance refusal and real save-codec/apply/login round trips. A separate
disk regression uses native lesson/catch progression, real player logout cleanup, SQLite
save/worker flush, closed and reopened stores, and loaded players' login hooks for stages
0/1/2/3. It seeds gear and levels and controls catch RNG; these checks do not claim a rendered
client or a full network login handshake.

A separate slot26 live walkthrough on the shipped cache verified the rendered refusal,
Otto's actual menu and Continue controls, early Escape interruption, stage1 while the final
instruction reply was displayed, real rod animation/catches and stage2 retained after native
logout and a real client login. Levels, rod, bait and starting location were seeded; NPC
operations used the agent's decoded native packets while dialogue and logout/login controls
used actual canvas pointer/keyboard input. This does not claim complete miniquest or
free-world visual coverage.

## Karambwanji and karambwan

- **Karambwanji (Holy Lake, small net, 5 Fishing):** chart 100/250, then shrimps 48/256 when the
  karambwanji roll fails. A catch lands floor(level / 5) + 1 karambwanji, for 5 XP and one heron
  roll per catch. A full inventory keeps stacking karambwanji, but the shrimps need a free slot.
  Messages (rsprox): "You cast out your net...", "You catch # Karambwanji."
- **Karambwan (vessel, 65 Fishing):** chart 5/160, 50 XP. A baited vessel holds one raw
  karambwanji, and every attempt uses it, caught or not; the vessel then reloads from the
  inventory, and an empty vessel loads itself on the click. The [27 October 2016 update](https://oldschool.runescape.wiki/w/Update:Deadman_Changes_%26_QOL)
  says an emptied vessel automatically refills while bait remains; the loop applies this even
  if another vessel is already baited. The exact retail slot order has not been captured.
  Fishing stops when no karambwanji are left. The spots never move, so a session runs until
  the inventory is full.
- **Lubufu's lesson:** the vessel works once Lubufu has made the player his apprentice and handed over
  the vessel, partway through Tai Bwo Wannai Trio, whoever's vessel is used (Wiki,
  [Karambwan vessel (15361867)](https://oldschool.runescape.wiki/w/Karambwan_vessel?oldid=15361867),
  [Raw karambwan (15416610)](https://oldschool.runescape.wiki/w/Raw_karambwan?oldid=15416610) and
  [the quest page (15385720)](https://oldschool.runescape.wiki/w/Tai_Bwo_Wannai_Trio?oldid=15385720)).
  A completed quest counts as taught. The quest answers "fishing:unlocked" for `karambwan_vessel`. **Our own:**
  the refusal, "You need to learn from Lubufu how to fish for Karambwan first." It is on none of the
  recordings searched on rsprox.net and rsprox.com, and on no Wiki page.
- **Lubufu's own spot (4714, by Brimhaven):** before the quest he answers a click with "Keep off my fishing
  spot, whippersnapper!" ([Transcript:Lubufu](https://oldschool.runescape.wiki/w/Transcript:Lubufu?oldid=15137146)).
  His apprentice may practise there until the quest is complete: then the spot "becomes inaccessible"
  ([Karambwan vessel](https://oldschool.runescape.wiki/w/Karambwan_vessel?oldid=15361867)). **Our own:** that he
  still says his line during the quest, up to his lesson, and the later message, "Lubufu won't let you fish
  here any more."
- **Messages (rsprox):** "You lower the Karambwan vessel." on the click, "You catch a Karambwan!",
  "A Karambwan deftly snatches the Karambwanji from your vessel!" on a miss, and the message box
  "You need a Karambwan vessel to fish here." without a vessel.

## Messages, animations and timing (rsprox)

From rsprox captures 75, 86, 543, 552, 1098, 1102, 1106, 1149, 1710, 1718, 1757, 1858, 3275, 3276
and 3285 (all Leagues, Grid Master or event worlds). Rev 237 recordings 1098, 1102, 1106 and 1149
roll at the Wiki's tick lengths, so their timing is used; the others are used for text only.

- **Channel:** every start, catch and miss line is on the spam channel.
- **Start lines:** nets "You cast out your net...", harpoons "You start harpooning fish.",
  lobster pots "You attempt to catch a lobster.", fly rods, pike and barbarian rods one line
  "You cast out your line...<br>You attempt to catch a fish.", sea bait "You cast out your
  line..." and "You attempt to catch a fish." a tick later (casting again), infernal eels
  "You cast out your line...". Spots of the same kind without captures (frog spawn, monkfish,
  minnows, the other eels, anglerfish) use the same line as their kind; dark crabs keep
  "You begin to fish..".
- **First roll:** with the skilling timer clear, 3 ticks after the start line for nets and cages, 4
  for harpoons and rods, then every roll interval.
- **The timer carries over:** every roll sets the player's skilling timer to the next roll's tick. A
  click on this spot or another while it runs rolls when it runs out, so clicking again never rolls
  sooner (rsprox 105518 t9367: a fly rod clicked again 4 ticks after a catch caught the tick after,
  not 4 after the click). Never on the click's own tick: a spot must be interacted with for two
  consecutive ticks to roll (Wiki Tick manipulation, 2-tick fishing), so a timer that runs out on the
  click rolls the tick after. Once it has run out the first roll is the tool's own, above.
- **Tick manipulation** (Wiki [Tick manipulation](https://oldschool.runescape.wiki/w/Tick_manipulation),
  3-tick fishing): an action that delays the skilling timer (`skills:delay`, `SkillActions.delaySkilling`;
  a knife on teak or mahogany logs, 3 ticks) on the tick of a catch replaces the interval that catch
  left with its own, so the spot clicked again rolls 3 ticks later whatever the tool. While the timer
  is still running a delay does nothing (Wiki: it is set "if the timer is not positive"), so a delay
  used partway through the tool's interval doesn't push the roll back and one already running is not
  extended. The tool's animation restarts on every roll, caught or not (minnows'
  2-tick rolls keep a 5-tick animation timer). Rods cast once (`human_fishing_casting`), then
  play `human_fish_onspot` on each roll; barbarian rods use `human_fishing_casting_brut` and
  `human_fishing_onspot_brut`. The infernal eel recording only repeats the cast animation.
- **Catch lines:** "You catch a raw trout" and "You catch a raw salmon" have no full stop;
  "You catch a pike.", "You catch a lobster.", "You catch a shark!", "You catch an infernal eel.
  It hardens as you handle it with your ice gloves."
- **Big net junk:** boots, seaweed, gloves, oyster and casket roll on their own with the Wiki's
  charts ([Fishing spot (big net, harpoon)](https://oldschool.runescape.wiki/w/Fishing_spot_(big_net,_harpoon))):
  10/10, 10/10, 5/5, 3/7, 1/2. The Wiki gives no XP for them; the recordings' XP drops give 1 for
  boots, gloves and seaweed and 10 for oysters and caskets. Lines: "You catch some boots.",
  "You catch some seaweed.", "You catch some gloves.", "You catch an oyster shell.",
  "You catch a casket." They don't roll the heron.
- **Message boxes:** "You can't carry any more fish." on the tick after the catch that fills the
  inventory (or on the click), with the animation reset and sound 2277; "You don't have any
  fishing bait.", "You don't have any suitable feathers left." and "You don't have any suitable bait
  left." (barbarian rod) without bait; "You need to be at least level # Fishing to harpoon these
  fish." and "You need at least level # Fishing to bait these fish." below the level.
  Tempoross uses the same full-inventory box.

## Spot movement

`server/plugins/skills/fishing/Relocation.Fishing.js` moves spots, and
`server/plugins/skills/data/fishing-spot-sites.json` lists where they can go.

- **Timers (Wiki: [Fishing spots](https://oldschool.runescape.wiki/w/Fishing_spots)):** "Most spots
  take a minimum of 250 ticks (2.5 minutes) and a maximum of 530 ticks (5.3 minutes) to move".
  Sacred and infernal eel spots take 100-300 ticks and anglerfish spots 8-830 (`moveTicks` on their
  tools). Rum Deal's squid spots take 250-1,100 (`moveTicks` on their site, ours: see below). Each spot has its own timer, and the first move after boot comes anywhere in its range.
  Spots whose tool is `stationary` (karambwan, Civitas illa Fortis) never move. Neither do the
  minnow platform's spots: their own unit moves them.
- **Where to (recordings):** a spot jumps to a tile of its site, which is the set of tiles live
  spots of that type were seen on. A spawn joins the site that holds its tile for its own spot id,
  else the best-recorded site on that tile, since several spot kinds share tiles.
  The first 80 sites came from `rsprox_fishing_spots.py` in osrs-captures, which left out every site
  with no recorded jump. `server/scripts/mine-fishing-spot-sites.mjs` adds to them from transcripts
  of [rsprox.net](https://rsprox.net/database) and [rsprox.com](https://rsprox.com). Its last run read
  572 recordings (491 from rsprox.com), added 43 sites, gave tiles to six and joined three pairs
  whose spots go between them. Both leave out instances, boats and Leagues, event and beta worlds.
  Wyrmscraig's two are from a contributor's recording of revision 243, described in
  [#10202](https://github.com/RSPSApp/tsps/issues/10202) and not public: one move in view, at tick 4795
  (16336), and the others while the player was away. The report doesn't say what kind of world it was.
- **What makes a site:** NPC indexes last for a whole recording, and each recording is one login. So a
  place moves if one of these is on film:
  1. a jump (`jumps`);
  2. a spot that left view and was next seen on another tile (`moved`);
  3. more tiles than there ever were spots at once, over several recordings.

  A place where every tile always held a spot, one of them watched for longer than 530 ticks, is a
  `still` site: its spots stand, and a session there has no random stop either. Anything less stays
  out of the file. Only recorded tiles count: the Wiki's further pins are not used.
- **Still sites:** the fly fishing spots east of Iorwerth Camp (1,289 ticks), the dark crabs in the
  Wilderness Resource Area (607), both frog spawn spots of Dorgesh-Kaan South Dungeon (1,306 and 903),
  Port Piscarilius's net spots (1,183), the Isle of Souls' net spots (1,276) and the Big Net spots by
  the Farming Guild (2,057). The Wiki names the first two and the dungeon's north-eastern spot as never
  moving. The Isle of Souls' four Cage/Harpoon spots stood for 1,095 ticks in view and were only found
  on each other's tiles after leaving it; our four fill that site, so they stand as well.
- **The jump:** a teleport (`telejump` in the captures, never a walk) to a random tile of the site
  that is neither its own nor held by any fishing spot, except the shared tiles below. At Lumbridge
  Swamp, 5 spots share 8 tiles, and in 268 of 268 jumps no spot landed on a held tile or its own
  (recordings 1434, 3173, local 1001517, 1001439, 1001502 and others). The spot moves by `NPC.telejump`, so it snaps
  there in view. Sound 2601 (range 5) plays at the tile left. Live sends that sound twice on the
  tick (e.g. local 1001517 tick 9131), and it is played once here as a recorded difference. If
  every tile is held, the spot waits for its next timer.
  Occupancy comes from currently registered fishing spots in the same public world when the
  destination is chosen, independently of the slower discovery scan that enrolls movement timers.
  Late public registrations reserve their tiles immediately; private-area copies do not reserve
  public tiles, and a tracked spot that becomes private or unregisters stops relocating here.
- **Rum Deal's squid spots (635):** three spots on seven tiles, seen moving 21 times in recordings 1440 (rev
  224) and 3034 (rev 231): seven jumps in view (1440 ticks 16865 and 17810; 3034 ticks 5886, 5904, 6654,
  8076 and 9312) and 14 out of it. They wait longer than other spots: one stood on (2150, 5059) for at least
  1,085 ticks (3034 ticks 6991-8076) and one on (2134, 5061) for 1,037, while another had left its tile within
  334. The range 250-1,100 is ours: the Wiki's usual shortest wait, and just past the longest stay on film. The
  quest fishes them itself (`Brewery.RumDeal.js`): one that moves before the catch brings nothing.
- **Shared tiles:** at four places spots of two or three types jump onto each other's tiles, and
  `SHARED_TILES` allows it there. Land's End has three 7459, one 7460 and one 7461 on five tiles
  (recording 1434, ticks 22849, 23131 and 23457). The others are in recording 1437: Jatizso (7 of 46
  jumps, e.g. tick 8131), Prifddinas's coast at (2165, 3373) (7 of 13, tick 17610) and Gwenith (8 of
  27, tick 16236). Where other types share a shore they keep off each other's tiles, in 1,349 of 1,352
  jumps. Prifddinas's coast at (2165, 3267) has six spots of one type sharing seven tiles (9 of 16
  jumps landed on a held one, e.g. recording 1440 tick 460). Own tiles stay excluded everywhere.
- **The fisher:** a session on a spot that moves ends with no message and no animation reset. On
  the same tick the player lets go of the spot and faces the tile it left: one face-angle update
  toward that tile (`angle=0` for a spot to the south, `1536` to the east), never toward the new one.
  Every move beside the player in rsprox captures does it, 20 of 20 (local 1001517 ticks 9180,
  9658, 12014, 15037 and 13 more; local 1001502 ticks 16665, 16732, 16987). Before this the spot
  stayed the player's face target and the client turned them to its new tile. Endless Harvest
  follows the spot as before. The minnow platform's own rotation isn't captured, so its sessions
  keep the animation reset.
- **Diaries:** the tasks for the Fishing Platform (Ardougne) and Burgh de Rott's barehanded shark
  (Morytania) go by place. Their areas hold every tile of those sites, so a tile added to a site has
  to be in its task's area too.
- **How many:** of our 482 spots 350 move, 28 stand on a still site and the Isle of Souls' four
  Cage/Harpoon spots fill theirs. Before the spawns were corrected ([npc-spawns.md](npc-spawns.md),
  "Fishing spots") it was 203 of 524, with 28 stuck on full sites. The other 100:
  - **Never move by their tool (9):** the karambwan spots, Civitas illa Fortis and the Stranglewood.
    The six boat spots don't move either: one was watched for 740 ticks.
  - **Handled elsewhere (41):** the minnow platform, Lake Molch's aerial fishing, Tempoross, both
    Tutorial Islands, the Fishing Contest spots and Fairytale II's fake one.
  - **Too little on film (15):** the lantern spots of Laguna Aurorae, Wintumber Island and Buccaneers'
    Haven, Vatrachos Island, Mistrock, Shipwreck Cove's Big Net spot and the river at (1447, 3331).
    They were in view for 80 ticks at a time at most, with no move and no recorded tile left empty.
  - **On no recording (29):** Tal Teklan, the Stalker Den, the Wyrmscraig Cavern, the Charred
    Dungeon, and the copies of live shores in other map squares: Prifddinas's coast and rivers around
    (3240, 5995), (3298, 6000), (3189, 6020) and (2722, 6192), and the Isle of Souls around
    (1972, 5853), (2092, 5914) and (2090, 6047).

  A spot on no site doesn't move, and keeps the old 1-in-91 chance per catch of ending the session.
- **Differences from live (recorded):** wherever a whole place was in view, its moves split into one
  timer of 250-530 ticks a spot, as here. But at 24 sites (Land's End, Hosidius, Gwenith, Jatizso,
  Miscellania, Rellekka and the Morytania slimy eels among them; `gap` in the file shows it) one spot's
  own waits run from 4 to 1,328 ticks: a spot's timer there sometimes moves a neighbour. Here every
  spot moves on its own timer, so moves come as often but not always from the same spot. Ape Atoll's two
  single spots jumped once each in about 1,200 ticks, and the three karambwanji spots 3 times in 5,030
  ticks of watching one: fewer than our timers give.
- **Camdozaal:** its spots move too. The Wiki doesn't list them among the spots that never move,
  and recording 1444 shows one moving 7 times, 350-499 ticks apart.

## Civitas illa Fortis park pond

- **Spot:** `civitas_park_fishingspot_hmm` (NPC 13329, "Fishing spot", option Cast), stationary.
  [Fishing spot (Civitas illa Fortis)](https://oldschool.runescape.wiki/w/Fishing_spot_(Civitas_illa_Fortis)):
  a big fishing net, level 1, 7.5 XP a catch whatever it lands.
- **Table (Wiki):** jade 1/100 and red topaz 1/505 first, else broken glass 3, old boot 2, big
  fishing net 2, casket 2, house keys 1 (out of 10); a moon key loop half 1/1014 on top.
- **rsprox (237/01098, 7 casts):** `human_largenet` every tick, "You cast out your net...",
  catches 4-10 ticks apart ("You find some broken glass.", "You find a casket.", "You find a big
  fishing net.", "You find some house keys."), and "This is the wrong size net for fishing here."
  in the chat without the net. The other items' lines follow that pattern (ours); the catch rate
  (21/256 a tick) is the recording's, the Wiki gives none.
- The park has its own clue-bottle base (152,120). Rada's blessing and spirit flakes do
  not double its table items (they are not fish).

## Clue bottles (supported methods)

Fishing rolls each eligible tier independently after a supported ordinary catch, using the
[Wiki formula](https://oldschool.runescape.wiki/w/Clue_bottle), the visible Fishing level and
the applicable Combat Achievement points threshold. The ordinary catch batch supplies one
roll set, even when a big net lands several supported fish; this is the implementation's
interpretation of a successful action, not a captured multi-fish observation. Rada's extra
fish do not add a roll set. Fortis park has its own documented base. Inventory, bank and
scroll-case capacity, X Marks the Spot boxes, full-inventory ground placement and league
vessel modifiers use the shared clue services. A worn imbued ring of wealth doubles the
non-beginner bottle rate in the Wilderness; [beginner bottles](https://oldschool.runescape.wiki/w/Clue_bottle_%28beginner%29) are excluded.
"You catch a clue bottle!" (227/00075), or "You catch a scroll box!" for a box (234/00788), follows the catch's own
lines as spam.

Arthur's vessel opt-out suppresses new bottles, geodes and clue nests from their supported
skilling sources without blocking an already held vessel from being opened. TSPS defaults
existing accounts to receiving vessels until they opt out; that compatibility default is
not a captured retail fresh-account observation.

The initial source scope covers the ordinary catches whose existing heron bases are
explicitly listed in Fishing, plus Fortis park. Tutorial Island's separate pond, frog
spawn, slimy eels, lava eels and an ordinary big-net batch containing only non-fish items
retain their prior behavior: their bottle rules are unverified here, not asserted to be
ineligible. Exact drop feedback has not been captured. Spirit-flake extra fish are covered
separately below; their interaction with clue bottle rolls has not been captured.

## Fish caught tracker

`tracking_fish_caught` (varp 4527) counts every item a catch lands, by its amount, and is sent
at login like the logs and ore trackers (rsprox captures, revisions 227-243):

- one per fish: shrimps, trout, sharks, sacred and infernal eels, anglerfish, the Gauntlet's
  paddlefish (local 1000628);
- karambwanji by the stack a catch lands: +12 to +18 (227/00075, 227/1000407);
- big net junk too: boots and a mackerel in one catch are two updates, +1 each (227/01718
  t4253); "You catch some seaweed." is +1;
- a harpoonfish +1, and the jumping extra another +1 right after its chat line (241/1001563, 242/1001799);
- a catch a Leagues relic cooks on landing still counts (227/01710 t849);
- clue bottles and scroll boxes never move it (227/00101, 234/00789).

Fishing is the only writer: Tempoross and the Gauntlet add theirs through `fishing:count-fish`
`{ player, amount }`, and `fishing:fish-caught` answers the running total. Ours: a catch the
infernal harpoon cooks away counts as well, and the Rada's blessing / spirit flake extra
counts as the harpoonfish extra does, and minnows count by the stack landed as karambwanji
do; none is captured with the varp (the minnow recordings predate it). Aerial fishing and the
Fishing Trawler's reward net don't count yet: no capture shows them with it.

## Extra fish: Rada's blessing and spirit flakes

Wiki ([Spirit flakes](https://oldschool.runescape.wiki/w/Spirit_flakes),
[Fishing enhancers](https://oldschool.runescape.wiki/w/Fishing_enhancers)): carried spirit flakes
give a 50% chance of an extra fish for no extra experience, a flake is lost for every fish caught
whether the catch is single or double, they stack with Rada's blessing (2-8%), and they cannot
activate with only one empty inventory slot left. Tempoross, Fishing Trawler, drift nets, Chambers
of Xeric and Leechfin are excluded; those do not run through this loop.

- One roll per landed fish: the first 50% of the roll is the flakes, the blessing's chance sits on
  top of it, so a flaked fish with Rada's blessing 4 has a 58% chance of one extra fish (the Wiki
  says the effects stack; adding them is our reading). The extra is never a third fish.
- A flake is used for each landed fish, also when the roll fails or there is no room for the
  extra. Big net junk (seaweed, boots, gloves, oysters, caskets) also uses a flake and can double (Wiki: non-fish catches are eligible); Rada's blessing stays fish-only. Park finds are left out.
- Only flakes in the inventory count. The Wiki does not say a tackle box feeds them, so those are
  not used.
- The bonus line names the source of the extra catch. On [normal world 661, revision 243](https://rsprox.com/recordings/3c43869978184a5ba675e87baf9eec13/?from=9926&to=9938#t9932),
  the shark line is followed by “The spirit flakes enabled you to catch an extra fish.” at tick
  9932. Both are filterable. At tick 9938 a single shark costs a flake without the bonus line.
  A blessing bonus keeps “Rada's blessing enabled you to catch an extra fish.”

## Fish handed over on Miscellania

- Tuna, lobsters and swordfish caught on Miscellania go to Fisherman Frodi: "You catch a raw tuna and give it to Fisherman Frodi.",
  no fish, experience as usual (rsprox 243/970869 tick 2445, 227/910508 ticks 1909-2575). A full inventory doesn't stop it (Wiki:
  Fisherman Frodi). He says "Thanks!" when the fish raises approval, half the time.
- Such a fish isn't counted, cooked by an infernal harpoon or doubled, and spends no spirit flake. Managing Miscellania answers
  `fishing:hand-over`; a big swordfish stays the player's (ours).

## Not covered

- What live OSRS says when the karambwanji run out mid-session is not recorded; the loop stops
  with the generic "You do not have the required bait." So do sandworms and dark fishing bait.
- The missing-tool line ("You don't have the right tool to fish there.") is not recorded.
- No recording shows rainbow fish being caught. Bots do not fish rainbow fish: their fly fishing
  activity carries only plain feathers.
- When the feathers run out during a session, rsprox 1710 (revision 227) and five main-game
  recordings at revisions 241 and 242 (1001527, 1001787, 1001814, 1001941, and 1002090, as
  reported) show "You don't have any suitable feathers left." after the last catch. A click with no
  feathers at all is recorded only in the Leagues V recordings 1710, 1718 and 1757, which say "You
  don't have any feathers left."; no main-game recording shows it, so it uses the same line as the
  run-out.
- Only one main-game recording shows a re-click with the timer running (105518, a fly rod; 1108
  t16426 agrees but is a Leagues VI world); nets, cages and harpoons follow it unrecorded, and
  Woodcutting's captures (docs/woodcutting.md). No recording shows 3-tick fishing.
  The timer is shared with Mining and Woodcutting (`plugins/skills/SkillingTimer.js`; the delays that
  set it are in [mining.md](mining.md)), and a rod at a deep sea shoal goes by it too
  ([deep-sea-trawling.md](deep-sea-trawling.md)).

## Crystal harpoon signets

The [celestial signet](https://oldschool.runescape.wiki/w/Celestial_signet#Passive_effect)
retains the [elven signet](https://oldschool.runescape.wiki/w/Elven_signet#Passive_effect)'s
10% chance to save a crystal equipment charge. Both the charged and uncharged celestial
signet work while worn; carrying a signet does not activate it. Its stardust charges belong
to the Mining effect, rather than this passive saving effect.

Ordinary harpoon fishing previously recognised only the elven signet, so upgrading it to
a celestial signet lost the saving effect. Both celestial signet states now participate in
the existing saving roll. Saving the final charge keeps the harpoon active and still awards
the catch and Fishing XP; a roll of 0.1 or greater spends the charge and the final charge
turns it inactive. The [crystal harpoon](https://oldschool.runescape.wiki/w/Crystal_harpoon#Gaining_and_Consuming_Charges)
then continues to fish with the dragon harpoon's catch bonus.

Regression coverage exercises catch delivery with both celestial signet states and both
carried and wielded harpoons, the final charge, the 10% boundary and carrying the ring
without wearing it. The capture index has no crystal harpoon or signet actions; this
correction relies on the Wiki, rather than a recording or an exact packet/timing comparison.

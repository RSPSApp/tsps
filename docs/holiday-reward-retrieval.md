# Holiday reward retrieval

Diango's native Holiday-items option, and "I'd like to check holiday items please!" in his talk, open the existing
rareitems_diango interface.
The active cache's enum708 identifies each dynamic child index, and script450 takes
the title plus eight signed unlock masks. It renders and updates real reward icons.
No custom replacement interface or new item IDs are added. A fresh account starts with the two rewards
live unlocks for everyone ([below](#rewards-that-need-no-event)). [holiday-events.md](holiday-events.md) lists how
each event's rewards are reached.

## Evidence

- RSProx NPC gameval aprilfoolshorsesalesman (Diango8693): Holiday-items op4 in
  revisions229/230/232/237, recordings259,260,2592,2850,2923,3200,3988. Native
  interface78, component78:3 operation flags OP1/OP10 and script450 match this cache.
- Recording232/3200: native slot20 win05_hat1 refuses full inventory on tick+1,
  then successful retrieval adds one on tick0. No fixed artificial action delay is added;
  observed responses span the current/next server tick.
- [OSRS Wiki: Diango](https://oldschool.runescape.wiki/w/Diango): prior unlock needed;
  held, worn and banked rewards are unavailable; house-stored rewards transfer out of
  storage when reclaimed. These ownership rules come from the Wiki, not a rate inference.
- Pinned revision241 dump commit6e5033af6215963581a51b348f452320ff18f0f6:
  rareitems_diango interface78, clientscripts450/474, enum708, NPC8693 options.
  Client catalogue ends at slot227. Alternate forms use cache item_transmog and
  costume-room alternate tables, rather than matching item names.

## Completion contract

Event plugins emit `holiday-rewards:unlock` with `{player,items:[cacheSymbol,...]}`
only after their authoritative completion gate. `accepted` reports validation, and `added`
names the items that were still locked, for the event's own unlock lines: `EventEnding.unlocked` sends
`You've unlocked a holiday item: <col=ef1020>Scythe</col> - collect it from Diango.` for each, the newest event first
(rsprox 241/900136 tick 219: 61 lines, then the emotes). An item handed over at the same moment gets its "received" line
instead. Ours: no lines when a login, a closed window or a rolled-back save unlocks the list again.
The whole symbol list is checked against the native catalogue before persisting
`holiday-rewards:unlocked`; repeat notifications are idempotent. Player login alone,
owning an item, an active date or opening Diango does not grant completion.
This contract does not itself implement an annual activity or tradeable rares.

The four holiday events (Christmas Din-Dins, Easter 2026, Halloween 2025 and the 25th
Anniversary) reach this service through EventScheduler's `events:grant-reward`
([event-scheduler.md](event-scheduler.md)). The helper validates the unlock list as part of
the same all-or-nothing grant that adds the items and records the once-per-account completion
in `events:completions`. The 25th Anniversary is the exception: it keeps emitting
`holiday-rewards:unlock` itself after the grant, as before, so a refused unlock is only logged
and its items still arrive. It also does so in its post-window Diango settlement, which grants
no items. Older saves' claims are imported into `events:completions` on login, so the helper
never grants an event its own progress already shows as claimed.

## Production path and state owners

Native NPC action -> NPC packet/PluginManager name/action dispatcher -> HolidayRewards
open -> PacketSender main modal/flags/script450 -> native child op1 -> interface dispatcher
-> persisted catalogue entitlement plus current Inventory/Equipment/all real Bank tabs
-> ItemContainer capacity/add -> native refresh. The transient chooser is cleared on
Close, another modal or logout; neither stale clicks nor Examine can mint items.

`construction:costume-retrieve` is handled in Retrieval.Construction.js, using the
same construction:house state key as Data.Construction.js. The shared key is extracted
without changing its spelling/defaults. This stateless owner works even when F2P disables
house entry. The handler transfers from actual costume-furniture storage, checks capacity
and decrements the source before refresh; no foreign holiday handler edits house state.
If a stored item exists, the existing Bank PIN guard protects the transfer. Unlocking the
PIN reopens the chooser; it does not perform a saved stale selection automatically.

The official client only self-hides an exact item already in inventory. Server masks also
exclude banked/worn/cache alternate forms, and every take rechecks ownership after opening.
Metadata-bearing existing items count as owned. Reclaim creates the canonical catalogue
item; it does not duplicate a stored alternate style.

## Verification scope

Tests use actual Player, NPC/cache dispatcher, PacketSender, ItemContainer, Bank,
PlayerHouseInstance/depositHouseItem and PlayerSave/JSON codec. Only network delivery is
captured. Controlled unlock requests and fixture furniture/items are explicitly setup,
not proof that annual events award these items yet. Native rendered integration, independent
review and broader test results must be recorded before publishing this unit.

Independent review found two shared-system defects before publication: the members-only
Construction registration otherwise loses house state on F2P save/load, and the bank search
tab is a stale projection rather than physical ownership. The common house state/default
factory is now registered without enabling house entry; its exact original default shape
and independent room identities are preserved. Ownership scans exclude only the synthetic
search tab. Reviewer reproductions perform actual saved-player hydration and real bank
search/normal-withdrawal/loss; both fail before their fixes and pass afterwards.

First native rendering verified the title, only three fixture-entitled icons, native Take and
Examine, icon removal and empty state after all three takes, Close and reopen with
no duplicates. The NPC route was exercised through MCP npc_option; moving-NPC canvas
right-click attempts did not select him, so browser NPC picking is not claimed here.
Actual inventory contained one Bobble hat6856, Present box hat30479 and Skeleton boots9921.
The existing client showed the Present hat examine text locally without changing inventory.
Temporary Owner-only fixture source was removed; no acquisition/debug command ships.
Own browser closed, game gracefully shut down, static helper stopped, own ports verified
closed and own slot cleared. Independent feature/bank/PIN/bank-space run:124/124 pass.

Comparing that first rendering run with script474 exposed an additional protocol defect:
re-running450 after each take wrongly packed icons, while native474 hides them in place.
The final handler relies on the real inventory-transmit update instead. Exact canonical
inventory items retain their entitlement bit so474 can unhide a lost item; bank/worn and
alternate-form ownership still affect server masks and every take rechecks all owners.
Two encoded-network regressions fail before this correction and pass afterwards. A fresh
reviewer cache VM confirms identity/coordinates survive hide/unhide and reproduces the old
reflow bug. Final native recheck used two fixture hats: Bobble at the first position and
Jester at the next. Taking Bobble hid it while Jester stayed at the same coordinates.
The native Owner clearinv command then simulated loss of that fixture item; Bobble
reappeared in its original position while the modal remained open. No script450 rebuild
was sent. Native Close also worked. This controlled loss is not claimed as a death test.
Final feature/bank/PIN/bank-space tests:126/126 pass. Final-source full server suite:
10,003 pass,6 fail of10,009,0 cancelled,446.37seconds. All six reproduce on untouched
base b6edd9b4a: Belladonna protective harvest, three Farming/Leagues cases, Barronite
task count and bone-burying messages. The full suite is not claimed green.

## Unlocking a held item by using it

Rev 232 recording 3200 shows a player at Diango wearing or playing with holiday items
they held but had never unlocked. Each first Wear or Play-with sent
`You've unlocked a holiday item: <col=ef1020>Tiger toy</col>` (the cache name) and the
item then counted for retrieval; "Check rank" on the Druidic wreath sent no unlock until
it was worn. HolidayRewards follows that: a real equip (`equipment:changed` with
`equipped: true`) unlocks the catalogue entry. `holiday-rewards:used { player, itemId }` is
the same unlock for item handlers whose use counts (such as Play-with); no handler emits it
yet. A catalogue item always unlocks its own entry. An alternate style unlocks its cache
family's entry only when that family holds exactly one entry (the 25th anniversary tabards
share a family but are separate entries). The recording only shows base items, so the
alternate rule is an inference from the shared family.

## Rewards that need no event

Recordings 240/911348 and 240/911378 are the maintainers' own; what is cited from them here is what the
[review of the pull request](https://github.com/RSPSApp/tsps/pull/10004) quotes. Neither rsprox.net nor rsprox.com has a hand-over of
Gilbert's or of the banana hat.

- **Everyone has them** (`UNLOCKED_BY_DEFAULT`, read when Diango's list opens and never saved): the Runefest shield and the
  Oculus orb. The Wiki has the shield as "now unlocked by default" and the orb as free from Diango's Holiday Item Retrieval. All seven recorded lists
  (229/259, 260 and 2592, 230/2850 and 2923, 232/3200, 237/3988) hold the shield, and all but 260 the orb; that list also lacks
  three items the others have, which fits an account that owns them. An eighth, 240/911348 (ticks 128-132), is of an
  account that had only just taken the banana hat, and holds exactly these two.
  The Premier Shield emote is the same (`"granted": true` in `emotes.json`): its varbit is sent at login.
- **Gilbert** (`Gilbert.HolidayRewards.js`), in the meadow south-east of Barbarian Village, hands over the five rainbow items, one at a
  time or all that the player lacks. Nobody here has done the 2022 or 2024 Pride event, so he and Sir Kit
  Breaker speak as to such a player: rev 232 recording 3219 shows that menu.
  - **"Do you have any rainbow items I can claim?"** unlocks all five, the love crossbow and the poet's jacket at Diango, each with
    `You've unlocked a holiday item: <col=ef1020>Rainbow cape</col> - collect it from Diango.` It happens as "Absolutely! ..." is
    continued and the item menu opens (240/911378, ticks 1776-1778: crown shirt, cape, love crossbow, poet's jacket, jumper). That
    player already had the crown and scarf, so their place after those is our choice.
  - **"Can I have a flower crown?"** gives the scarf and the crown, in that order, with `You've received a holiday item: ` and the name for
    each, and a box showing both (240/911378, ticks 1762-1767). The player says the question aloud first. Ours: a player who has
    the scarf gets the crown alone; and one who lost the crown can ask again.
  - **Ours, as no recording found shows them:** without room he gives what fits, the rest waits at Diango and the usual full-inventory
    message shows; and an item picked from his menu comes with its box alone, since the menu has just announced it.
- **Diango offers the banana hat** (`BananaHat.HolidayRewards.js`) before his usual talk until the player takes it, as in his
  Wiki transcript, with the options and the `You've received a holiday item: ` line of 240/911348 (ticks 104-108). A player who
  walks away from it is offered it again (rsprox.com, rev 242, `86a230fdbb2f4499abfb537cad8c2fa3`, ticks 2212 and 3211). With a
  full inventory he keeps it in his list.
- **His list from his talk** opens straight after "I'd like to check holiday items please!", without the Wiki's "Sure thing, let me
  just see what you're missing.", in the same recording. With nothing to give back he says "It looks as if you already have
  everything!" instead of opening it (tick 138). An item kept in the costume room is still his to give, so it opens the list.
- **The 25th Anniversary event** unlocks the 35 items of the birthdays from 2014 to 2025 and of the 20th Anniversary. The Wiki's
  page of the event: "All other birthday rewards from previous years can be (re)obtained from Diango." A save that finished it earlier gets them at its next login, without a
  message.

## Native style chooser (ItemStyles)

`plugins/items/ItemStyles.plugin.js` replaces the Present box hat's single-item chooser.
Any item in the cache `item_transmog` table (bar the Fractured Archive capes below) whose inventory or worn option is Change,
Change-style, Colour, Carve or Paint opens interface `item_transmog` for its group, with
`%item_transmog_active_obj` set and script 6857. An item in two groups (the 2024
Halloween pumpkins) opens its first group from its first style option and its second from
the second: rev 226 recording 1686 shows Colour opening group 9 and Carve group 23.
Selecting a row replaces the item in its own slot, keeps amount and metadata, and sends
`You change the style of your <name before the change>.` (same recording).

The server repeats the client's availability proc (`[proc,script6854]`). Spider hat rows
need their 2023 reward varbits, which the Halloween event unlocks (`item-styles:unlock-spider-hats`). Treat cauldron rows need the 2022 community-goal stage, a
client varc that only clientscript 2430 sets; nothing sends it, so the client draws them
locked and the server keeps them locked. A style option clicked while another modal (or
this chooser) is open closes it and opens the chooser, as other item actions do.
The Fractured Archive cape group depends on Archive unlocks this plugin does not own, so it is not
opened here. The Greenman mask's styles are unlocked with leaves ([vale-totems.md](vale-totems.md#greenman-mask-styles)).

Tests: `node --test tests/item-styles.test.cjs tests/present-box-hat.test.cjs
tests/holiday-rewards.test.cjs` from `server/` after a build.

## Toy and cosmetic options (HolidayToys)

`server/plugins/items/data/holiday-toys.json` lists each holiday item option with its
cache sequence/spotanim names, sound, overhead text and source; `HolidayToys` plays them
from the inventory or the worn tab (cache worn options, params 451+).

- Recorded (rev 232 recordings 3200 and 3215): the four WWF toys' Play-with (own sequence,
  "Grrrr!"), the Zombie head's Talk-At (`hamlet_head_all`, "Alas!"), and Check rank on the
  Druidic wreath and Mask of balance ("Your tree hugging title is: <col=6f0000>..." from
  `summer_trees_hugged` and the Wiki's 0/15/30/55/75 hug titles). Tree hugging itself
  belonged to the 2014 and 2015 Midsummer events and is not implemented, so nothing writes
  or saves that varbit: Check rank always shows "What's a tree?", as OSRS does for a player
  with no hugs.
- Cache names plus the Wiki: yo-yo Play/Loop/Walk/Crazy with the Wiki's yoyo1-4 sounds,
  marionettes in their colour, Rubber chicken Dance, Haunted wine bottle Wake-ghost, the
  Zombie head's Display overhead (no sequence is known), the Giant easter egg's Easter dance
  (refused in the Wilderness with the Wiki's line), the Book of Egg's Preach, the gingerbread shield's
  green/red/blue Transform cycle and the ugly jumper's Reverse.
- Cache names, the Wiki and the costume room's sets (enums 3303 and 3304): Change-style on the Nutcracker outfit and staff,
  Bob the cat and Jad slippers, the plushies, the Oldschool jumpers and the Nest hat, Change on the Cobweb cape and Web cloak, the
  worn prop sword's Slash, and the treat cauldron's Emote. A style that goes round in a fixed order has no entry in the
  cache's `item_transmog` table, so it has no chooser. No recording shows the click, so no message or sound is sent.
- The treat cauldron's Check and Accept trick-or-treat answer with the Wiki's lines for an empty cauldron and for no
  request: treats and requests belong to the 2022 and 2023 events, which this server does not have. The Wiki's item page says
  Check shows how many treats everyone and the player deposited, but gives no wording, so the transcript's line is used.
- Only the WWF toys' Play-with reports `holiday-rewards:used`, the recorded first-use
  unlock; other toys unlock through Diango's normal routes until a recording shows theirs.
- Overheads have a 6-tick per-player cooldown: recording 3200 replays the tiger's sequence
  on every click but says "Grrrr!" about every 6 ticks. Check rank logs the recorded mesbox
  chat line and shows the message box with its line break. Inventory clicks are accepted
  from both the native `inventory:items` component and the legacy inventory id.

## Dialogue options (HolidayToys, Dialogue.HolidayToys.js)

Their words are Wiki transcripts in `data/definitions/npc-dialogues.json`, imported from
osrsreboxed-db. Zombie head, Eek and Archibald were already there (NPC dialogue pages); the
Haunted wine bottle, Magic egg ball and Secret santa present item transcripts were added to
the dumper's explicit item-transcript list. Every item transcript now exports with
`activation: explicit`, so it plays only from its item and never answers an NPC's Talk-to.
`holiday-toys.json` (`dialogues`) names the page and section for each option;
`npc-dialogue:start` plays a page with no NPC when no `npcId` is given.

- Zombie head Question, Eek Talk-to and Archibald Interact play their sections with the cache
  NPC's chathead (`break_zomb_head`, `hw18_spider_eek`, and the Archibald NPC of the same paint).
- Haunted wine bottle Talk-to: without a worn ghostspeak amulet the spirit only wails; with one
  the first, second, third and later conversations follow the transcript. A saved count fills
  its "[number of times spoken to]" line. The bottle's lines show it in an item box.
- Magic egg ball Shake: the question menu, "You shake the egg violently." as a message box and
  the answers in chat. The Wiki writes the answers in red; the dump keeps no colour.
- Secret santa present Read-tag gives the tag for the next colour to unlock. Talk-to on Bob,
  Aggie, Benny and then Malignius Mortifer while holding a present offers "I have a present for
  you!"; each delivery plays the ring-enchant sequence and spotanim on the NPC (Wiki trivia)
  and unlocks the next colour, saved per account. "Talk about other things." returns to the
  NPC's ordinary conversation. Change-colour lists the unlocked colours and recolours the
  present in its slot. Needing to hold a present to deliver is an inference.
- Santa's list Check has no transcript. The Wiki item page gives its chat lines: the first
  Check puts the player on the nice or naughty list at random and later checks repeat it. The
  2022 event's Pass the Coal and dog-petting changes to the list are not implemented.

Tests: `node --test tests/holiday-toy-dialogues.test.cjs` from `server/` after a build.

Not yet covered, and why:
- Sounds and timing for everything not recorded; the rubber chicken's Wiki jingle id could
  not be matched to the cache.
- The Halloween scarecrow's plant, dig-up, no-space and Change lines, and its crows' idle
  animation (see below).
- Items from the years the annual event plugins implement (Christmas 2025, Halloween 2025
  and the chosen birthday event) are left to those plugins. The Easter 2026 plugin grants
  Archibald; his Interact and the Magic egg ball's Shake are covered above, and the
  Eastfloor spade's Dig belongs with the Treasure Trails spade handling.

Seasonal rares get no in-game source here. In OSRS, the discontinued rares (partyhats,
Halloween masks, Santa hat and the rest) are not obtainable in game. This server's only
source is the custom `::shops` panel, which a world can switch off with
`"CustomShops": false` in world.json.

## Placed items and proximity options

Placed decorations belong to Construction (`Decorations.Construction.js`, data in
`plugins/skills/construction/data/holiday-decorations.json`), since house state lives there.

- **Wintumber tree** (rev 230 recording 2923: 17 Plant and 5 Dig-up clicks in a house). Plant
  plays `farming_trowel_dig`, turns to the faced tile and sends the spam line "You plant the
  wintumber tree."; 3 ticks later the sequence resets, `gub_wintumber_tree_standard` (shape 10)
  appears on that tile and the item goes. Dig-up plays `human_pickupfloor` with "You dig up the
  wintumber tree."; 2 ticks later the tree goes and the item comes back. Outside the house or
  indoors: "You can only plant the wintumber tree in the garden of your player-owned house.";
  a faced tile that is blocked, a hotspot space, furnished or not outdoors: "There is no space
  to place your tree here. Try a different location." (both recorded). The Wiki gives the rule
  (any free non-hotspot space of an outdoor room), the non-owner line "You can't dig up the
  owner's wintumber tree! How unfestive!" and that the tree blocks walking (cache blockwalk).
- **Halloween scarecrow**: Plant, Dig-up and Rotate-clockwise/anticlockwise (cache options).
  The Halloween 2024 update places it "just like the Wintumber Tree", so it uses the same flow,
  sequences and ticks. Only its garden refusal is recorded (rev 226 recording 1686); its other
  lines have no source and are left out, so its no-space and dig-up are silent.
  Change: the Wiki says it is customised like the carved pumpkin head and crows can be invited
  and shooed. Change offers Colour, Carve and Invite crows (Shoo crows while they perch); Colour
  and Carve open the pumpkin head's native chooser on the scarecrow's head, and the pick redraws
  it. The 63 looks and their crows variants are the cache's `hw24_scarecrow_<colour>_<face>[_crows]_poh`
  in the order of `hw24_poh_scarecrow_small`'s multiloc (rev 226 recording 1686 gives the same
  order for the event head). No recording shows this menu, so its wording is an inference (the
  pumpkin head's own option names and the Wiki's crow caption) and no message is sent. The look
  is drawn as that variant loc, not through the multiloc and `poh_hw24_scarecrow_active`, so the
  crows have no idle animation (the multiloc carries `hw24_crow_group_idle`).
- The recording sets `gublinch_tree_x/z/planted` (the scarecrow has `hw24_scarecrow_x/z/planted/rot`),
  so a planted decoration stays in the house. It is saved in `construction:holiday-decorations`
  as a tile of the house grid and drawn on every rebuild as an extra object with its clipping;
  removing it removes the clipping exactly. The varbit values are not sent: their coordinate
  encoding does not match a fixed house origin in the recording.
- A decoration whose tile stops being a free outdoor space (its room removed, moved or replaced)
  is forgotten on the next rebuild. While planted it counts as owned (the `construction:planted`
  event), so Diango does not hand out another; once forgotten, Diango replaces it as a lost item.
  Planting reports `holiday-rewards:used`, as Wear and Play-with do, so that replacement is
  always unlocked (an inference: no recording shows a first plant).
- Walking away (or any action that resets the walk queue) within the delay cancels Plant or
  Dig-up; the item and the decoration stay as they were.
- Inferences: the tree goes on the tile in the player's facing direction (recording: the planted
  tile is the one the player walked towards; the Wiki says the faced tile must be empty for the
  scarecrow); the recorded rotations vary (0, 2, 3) without a visible rule, so it is random; the
  scarecrow's default look is the cache's first variant (`hw24_scarecrow_beige_ew_poh`); a full
  inventory refuses Dig-up with the server's usual inventory-full message.
- **Snow globe**: Shake plays the cache's `xmas16_snowglobe_shake` (it holds the globe). Snow
  (rev 223 recording 1375, 4 of 4 clicks) sends `druidicspirit_bloom_spotanim` on the player's
  tile at height 150, delay 30 on the click tick and delay 15 on the next, to everyone nearby,
  with no sequence or message. No Shake sound is known.
- **Cat ears**: Chase, held or worn, turns them into Hell cat ears while near a Hell-Rat
  (Wiki); Hell-Rats only live in Evil Dave's members basement, which matches the Wiki's note
  that F2P has no way to do it. Nothing gives the distance, a message or an animation: a Hell-Rat
  within 15 tiles (the NPC view distance) counts as near, and with none the option does nothing.
  Hell cat ears' Revert turns them back into Cat ears (the option's name; not described).

Tests: `node --test tests/holiday-placed-items.test.cjs` from `server/` after a build.

## Redeem-code

Diango's op5 Redeem-code runs meslayer_mode9 (script 110) with "Please enter your code." and
-1, as rsprox captures show (recording 3200 tick 318-319, rev 232; local 1001332 tick 143,
rev 240). The typed code comes back as resume_p_stringdialog; an unknown code gets the game
message "That code was not recognised." on the next tick in both recordings (3200 tick 328,
1001332 tick 154).

The [OSRS Wiki: Diango](https://oldschool.runescape.wiki/w/Diango) lists four codes. Three
are struck out (now unlocked by default) and are not recognised here. `v1r354cqu1r173und0`
gives the Mystic cards ([Wiki](https://oldschool.runescape.wiki/w/Mystic_cards); cache
`league_3_cardthrow`, enum 708 slot 174) and plays the Diango transcript's
"Obtaining mystic cards" conversation (npc-dialogues.json variant
`standard-dialogue-obtaining-mystic-cards`). The code also records the cards as unlocked, so a
lost set comes back through Holiday-items.

No recording redeems a valid code. These parts are ours:

- Ours: the code is matched ignoring case and surrounding spaces.
- Ours: the cards are added as the conversation starts.
- Ours: redeeming again while a set is held, worn or banked gives nothing more. The
  conversation still plays.
- Ours: with a full inventory, only the unlock is recorded. The player gets the existing
  "You've unlocked a holiday item: Mystic cards" line and can take the cards from Holiday-items.

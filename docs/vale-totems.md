# Vale Totems

The Fletching minigame in the Auburn Valley, built from the OSRS Wiki ("Vale Totems", "Totem site", "Vale offerings", the Vale Totem creation template), rsprox captures (recordings 1098, 1100, 1105, 1108, 3127 and 3276 on https://rsprox.net/database, and the regular-world rev 242 recording 20261109T224258-5ab63b4 of the whole miniquest) and the cache. It is one plugin, `server/plugins/minigames/ValeTotems.plugin.js`, with its units in `server/plugins/minigames/valetotems/` and its data in `server/plugins/minigames/data/vale-totems.json`. The accompanying miniquest is the Quests plugin's `server/plugins/quests/quests/ValeTotems.Quest.js`.

The captures include Leagues VI, Grid Master and ordinary members worlds. Recording 232/3127 has only the members world flag. The Leagues pile varbit held 10 for a decorated oak totem and "You collect 40 offerings." followed. The plugin uses the pile value before that League collection multiplier.

Status:
- **Done:**
  - building, carving and decorating at all eight sites, with the Fletching level per wood, run energy and Construction xp;
  - roaming ents and visits every 80 ticks: offerings, durability, collapse and new spirits;
  - paired ent trails, four boosted build or carve XP grants, and one-use double offerings;
  - the spirit NPCs at each site, with per-viewer spawn/despawn sequences and slot-2 spot effects;
  - the durability leaves above a carved totem, sent to each viewer's invisible site NPC;
  - claiming and inspecting offerings;
  - Rummage, Hasty-rummage and Inspect on Vale offerings, with the loot table, research points and collection log;
  - the Vale Totems miniquest (Ranulph and Isadora), as recorded: its three cutscenes in instances, every line with its chathead animation, the lessons, the scripted 100-offering visit and the Sacraments of Ent Folk reward. The minigame's other sites stay closed until it is complete;
  - the carve menu coming back two ticks after each carving;
  - Ranulph's Vale Research Exchange (Trade, the cache omnishop, paid in research points);
  - the Sacraments of Ent Folk (Read: the captured book with the reader's own notes);
  - Bale of flax (Unpack: 25 flax) and Dirty arrowtips (Clean: arrowheads by Fletching level);
  - `::entvisit` for testing;
  - exchanging an ent seed with an ent for a ring, seed, egg or clue nest. Ours: equal odds over the six (the Wiki gives none) and a beginner clue nest (the Ent seed page's icon; no text names a tier); an owner of that clue gets another nest; the clue nest is Woodcutting's own award (`woodcutting:give-clue-nest`). The Leagues VI exchange (237/01108 tick 12103) also shows a message box and sounds 4471 and 2075 that are not sent.
- **Not done:**
  - admiring the same beautiful scenery as an ent for run energy. The Wiki documents the reward and the captures show pauses. The object selected during each phase and the timing of the selection remain unresolved;
  - the fletching knife's faster actions, the Carpenter's outfit bonus.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.ValeTotems.js` | The data, ids by cache gameval, captured animations and sounds, dialogue helpers and the one repeated action per player. |
| `State.ValeTotems.js` | The ent_totems varps and varbits: reading, writing, saving, restoring at login, and which players the visits apply to. |
| `Totems.ValeTotems.js` | Build, Carve and Decorate. |
| `Offerings.ValeTotems.js` | The offerings pile (Claim, Inspect) and the Vale offerings item (Rummage, Hasty-rummage, Inspect). |
| `Loot.ValeTotems.js` | One roll of the rummage loot table. |
| `Ents.ValeTotems.js` | Roaming NPCs, the 80-tick visit cycle and spirit NPC spawns. |
| `Trails.ValeTotems.js` | Trail objects, tile steps, per-player ent boosts and the four XP charges. |
| `Spirits.ValeTotems.js` | References to the actual shared spirit NPCs and effects sent to one viewer. |
| `Icons.ValeTotems.js` | Invisible site NPCs and viewer-specific durability leaves derived from saved site state. |
| `Commands.ValeTotems.js` | `::entvisit`. |
| `Items.ValeTotems.js` | Bale of flax (Unpack) and Dirty arrowtips (Clean). |
| `Book.ValeTotems.js` | The Sacraments of Ent Folk (Read, its Destroy warning) and the counts its notes give. |
| `Shop.ValeTotems.js` | Ranulph's Trade: the `ent_totems_shop` omnishop and its research-point currency. |

The miniquest lives with the other quests in `server/plugins/quests/quests/ValeTotems.Quest.js`; it owns Ranulph's and Isadora's conversations, the three chat varbits and the site-1 gate. Its cutscenes are `server/plugins/quests/valetotems/Scenes.ValeTotems.js`, their timelines `valetotems/data/scenes.json`.

## State

A player's state is the client's own varps, which the cache's multilocs and multi-NPCs read: `ent_totems_site_N_a` and `_b` for each site, and `ent_totems_research_points`. They are saved as one attribute (`vale-totems:varps`) and sent again at login.

| Varbit | Values |
| --- | --- |
| `site_N_base` | The totem's wood: 0 none, 1 oak, 2 willow, 3 maple, 4 yew, 5 magic, 6 redwood. |
| `site_N_base_carved` | 1 once all three animals are carved. |
| `site_N_base_multiloc` | Spans both: 0 shows the Totem site (Build), 1-6 the uncarved totem (Carve), 9-14 the carved one (Decorate). |
| `site_N_low`, `_mid`, `_top` | 1-6 uncarved (the wood), 10-14 carved: 9 + the animal (1 buffalo, 2 jaguar, 3 eagle, 4 snake, 5 scorpion). |
| `site_N_decorations` | 0-4. |
| `site_N_decay` | The durability left: oak 2, willow 3, maple 4, yew 5, magic 6, redwood 7. |
| `site_N_points` | The offerings pile; above 0 it shows the Offerings loc (Claim, Inspect). |
| `site_N_animal_1..3` | The three spirits at the site. |
| `site_N_multianimal_a..e_1` | 1 shows that spirit's NPC (`ent_totems_site_N_animal_X_1`). |

The sites' base locs are `ent_totems_site_N_base` (57016 + 6 × (N − 1)), with the offerings loc beside it. Sites 2 and 6 were never clicked in the captures; their tiles are the Wiki's two remaining Totem site locations.

Durability leaves use `npc_headicon_specific` on slot 0 of `ent_totems_site_icon`, with sprite archive `headicons_et` and frame `site_N_decay - 1`. In recording **234/03276**, site 7 finishes carving at tick 5968 with durability 6; tick 5969 sets frame 5. Visits at ticks 6041 through 6361 count down through frames 4 to 0, and collapse at tick 6441 clears the slot with 65535/65535. The [Wiki](https://oldschool.runescape.wiki/w/Vale_totems#Ents_visits) establishes the durability mechanic; the recording establishes frame selection and timing: a visit's decay varbit and leaf frame arrive in the same tick, and the collapse clear likewise, while a carve's frame follows its varbit by one tick. These are Leagues captures; regular-world leaf rendering has not been independently captured here.

The generic viewer-only packet changes one of eight icon slots after NPC info. It leaves other slots and shared NPC prayer icons alone. Native clients ignore unknown NPC indices and discard customization when the actor leaves local view; later global head-icon updates replace it. The content unit listens to `network:npc-sync`, containing the actual objects encoded for that viewer, and queues changed leaves for the next sync. On re-entry or fresh login it derives the current leaves from saved varps. It stores no persistent icon override and does not replay the old frame.

## Miniquest

The route and stage values come from Quest Helper (`helpers/miniquests/valetotems/ValeTotems.java`); the words are the Wiki's "Vale Totems (miniquest)" transcript. Progress is `ent_totems_intro` (varbit 17227), the same varbit the cache's own script reads:

| Value | Meaning |
| --- | --- |
| 0 | Not started. Ranulph offers the miniquest after Children of the Sun and level 20 Fletching. Site 1 shows the old totem (oak; buffalo, jaguar, eagle; durability 2), which can't be carved or decorated ("You're not really sure what to do with that, but maybe there's someone in the valley who does."). |
| 10 | Accepted (no chat line). The ent's scene plays. |
| 20 | The ent worshipped the totem (scene 1, tick 480). Talking replays from "Interesting... It's like some sort of ritual." |
| 30 | Ranulph broke the totem (scene 2, tick 527): every site 1 varbit back to 0. Rebuild, carve and decorate site 1. |
| 40 | Set as the next conversation opens after the fourth decoration (tick 693); the offering scene plays. |
| 50 | The scene's visit left 100 offerings (tick 710); claim them. |
| 60 | Offering claimed; talk to Ranulph or Isadora. |
| 70 | Complete (the client's `ent_totems_intro` reads 100, tick 758): no chat line, jingle or scroll; the Sacraments of Ent Folk (item 31016) in an objectbox, "Ranulph gives you a notebook.". |

Ranulph and Isadora spawn as the cache's multi-NPC parents (`ent_totems_intro_ranulph` 14576, `ent_totems_intro_child` 14579), so the client picks their form from `ent_totems_intro`: Isadora shows from 30, Ranulph gets Trade at 100.

### Cutscenes

Each one fades out on the continue that starts it, rebuilds the player into an instance two ticks later (13x13 zones copied from 1312, 3320, unturned), plays there, fades out, rebuilds the real map and fades in before the talk goes on. Inside: `fov_clamp` 3, `cutscene_status` 1, `minimap_state` 2, the area-sound, draw-distance and roof overrides, hidden NPC/ground-item ops and closed side tabs, all cleared on the exit tick. The camera moves at 232/100, then glides 120 cycles (ease-in-out sine) to 1366, 3361.

| Scene | Recording ticks | What happens |
| --- | --- | --- |
| Worship | 469-495 | The ent (`ent_totems_ent_cs`) walks to 1370, 3372, worships (seq 12511; stage 20) and leaves; the animal spirits wander. |
| Break | 506-538 | The player and Ranulph walk up to the totem; "It's a beautiful totem." / "Indeed! Look at this bit!" wait for their continues; Ranulph pickpockets it (seq 881) and a tick later it breaks (varbits, map effect 2369, sounds 1739 and 7018; stage 30). Isadora's talk follows; its last line is the player's. |
| Offering | 696-722 | As the worship, with Isadora; on tick 710 the pile reads 100, the totem loses a point of durability and stage 50 is set (map effect 3359). |

A logout mid-scene puts the player on the scene's exit tile; the stage stays at its last checkpoint, and talking replays from there. While a scene plays, `holdSceneClicks(api, active)` (the shared `plugins/quests/QuestScenes.js` guard, as on the other quest scenes) makes Escape, a click on an object, the run orb and the other chat-closing clicks do nothing (the scene closes the inventory, magic, quest list and most other side tabs itself); the break scene's "It's a beautiful totem." and "Indeed! Look at this bit!" stay up until continued. Ours: no recording shows a player trying those clicks. Not sent: `hidelocops` and `minimap_toggle` (no encoder yet). The web client does not redraw the broken totem inside the instance (its rebuilt scene reads stale vars); the official client does.

Ents leave site 1 alone until the miniquest is complete: its durability and pile stay as they are from the carving (tick 621) to the scripted visit (tick 710).

Three chat varbits mirror the lessons: `ent_totems_broken_chat` (17228), `ent_totems_carve_chat` (17229) and `ent_totems_decorate_chat` (17230). Until Isadora teaches carving the Carve option says "You're not quite sure how to carve the totem. Ranulph and Isadora might be able to help."; until Ranulph teaches decorating, Decorate says the same about decorating. Building the quest totem also prints "... It's now ready to be carved. Ranulph and Isadora might be able to tell you how." and does not open the carve menu.

The minigame asks the quest plugin through the custom event `vale-totems:access` which sites are open. During the miniquest only site 1 is; after stage 70 every site is. The quest asks the minigame to show Isadora's and Ranulph's wrong-animal warning through `vale-totems:wrong-carve`, and `vale-totems:offerings-claimed` moves 50 to 60. The fourth decoration stays at stage 30: stage 40 is only set by the next conversation with Ranulph or Isadora, and that conversation's scene always resets site 1's pile to 100 offerings. This also covers an ent visit that dropped its own offerings between the decoration and the conversation.

The gate only covers Build. A player who already built a totem at sites 2-8 before starting the miniquest keeps that totem's Carve, Decorate and Claim options until the quest is complete.

The minigame's `vale-totems:varps` snapshot does not include the shared `ent_totems` varp (4758), so the quest stage and chat bits are left to the Quests plugin rather than restored from a stale snapshot.

Not captured: the wrong-animal warning, the "still working on it" reminders and the knife hand-out use the Wiki transcript's words; the replays after a logout are ours.

## Captured behaviour

- **Message types:** rsprox captures 237/1098, 237/1100 (Leagues VI) and 234/3276 (Grid Master) agree on every line's channel. Filterable (spam): "You carve a buffalo into the totem.", "You decorate the totem.", "You find some loot: ..." and "You clean a batch of arrowtips.". Game messages: "You erect an oak totem.", "You finish carving the totem.", "You collect 40 offerings." and, outside the miniquest, "You add the final decoration to the totem.". Mesboxes: the no-logs, Fletching level and nothing-to-decorate refusals below, and the miniquest's own lines. No regular-world recording in the index covers these lines.
- **Build:** a tick after arriving, the log is used, with `human_pickupfloor` and sound 1739 and the message "You erect an oak totem.". The carve menu opens on the same tick. With no logs, the mesbox "You don't have any logs to build a totem with." (237/1098 tick 22674); below the wood's level, the mesbox "You need a Fletching level of 50 to build a maple totem." (237/1098 tick 22724).
- **Carve:** skillmulti mode 34, one at a time: "What animal would you like to carve?" with Buffalo, Jaguar, Eagle, Snake and Scorpion and their `ent_totems_animal_icon_X` items. Carved ones show the `_disabled` icon. The menu comes back by itself two ticks after each carving that leaves the totem unfinished (20261109T224258-5ab63b4 ticks 613-619, 1094-1101); walking off stops it. The third carving's only message is "You finish carving the totem." (ticks 1103, 1317); during the miniquest it names the animal and the finish mesbox follows a tick later.
  - Choosing one plays `human_pickuptable_walkmerge` with sound 10384 (delay 15) and says "You carve a buffalo into the totem.".
  - The third carving sets `base_carved`, the carved `base_multiloc` and the durability.
- **Decorate:** `human_pickuptable_walkmerge` with sound 2739 (delay 20). A tick later the item goes and "You decorate the totem." shows. The next decoration starts the tick after that.
  - The fourth is a game message, "You add the final decoration to the totem." (237/1098, 237/1100, 234/3276). During the miniquest it is a mesbox instead, followed by the player line "There we go! I's say that's the totem finished!".
  - A fifth gets the mesbox "You have already added as many decorations as possible to the totem.".
  - With nothing to use, the mesbox "You don't have anything to decorate the totem with." (237/1098 tick 23138).
- **Ent visits:** every 80 ticks every site is visited at once.
  - A fully carved totem gets its offerings and loses a point of durability. At 0 it collapses, with every site varbit back to 0, on the same visit.
  - A site with no totem gets three new spirits. A built totem, carved or not, keeps its spirits.
- **Spirit transitions:** RSProx 232/03127 ticks 253/255, 237/01108 ticks 6608/6610 and 237/04054 ticks 5099/5101 show removed species' despawn sequence followed by a slot-2 spot effect, then introduced species' spawn pair two ticks later. Retained species receive neither effect. The detailed 234/03285 ticks 8114/8116 update `animal_1..3` before despawn, keep the old visibility mask for two ticks, then update `multianimal_*_1` before spawn. The cache names the buffalo's sequence family `bison`. These recordings span ordinary and special worlds. The visual contract preserves the visit rates and rewards.
  - Effects belong to one viewer and never change the shared NPC animation/graphic flags. They are queued after NPC sync and discarded when the NPC is absent from that viewer's local list; they are not replayed on later entry or login.
  - The live visibility mask is transient during those two ticks. Saved snapshots always contain the final selected species and mask. Logout settles that mask and stops its timer. A superseding developer-triggered reroll stops the previous timer and restores a reselected despawning actor; that recovery is a defensive lifecycle choice, not a recorded gameplay sequence.
- **Offerings per visit:** the Wiki's table, the wood's base plus an amount per decoration: oak, willow and maple 2 + 2, yew 3 + 2.5 (rounded down), magic and redwood 3 + 3. Recorded visits matched it for oak, maple, yew and magic.
- **Claim:** a tick after arriving, `human_pickupfloor` with sound 2582 and "You collect 40 offerings." (an objectbox during the miniquest: rsprox.com 9f390a1f7f494f97b66280cec3d9b3f5, normal world 496, ticks 531-532). It pays the pile as it stands at the pickup (237/1100, Leagues VI, ticks 263-265). Ours: an award that does not fit whole in the stack is refused with "You don't have enough inventory space." and the pile stays. **Inspect:** an objectbox with the offerings, "There are ten offerings here." / "There are 20 offerings here." (words up to ten).
- **Exchange:** Trade opens the omnishop (`omnishop_main_init` [5458]); the info panel shows the items' examines; "You don't have enough Vale Research Points.".
- **Sacraments of Ent Folk:** Read opens `indexed_book` (680), ten pages: contents, the reader's notes (totems built, rummages, research points) and Ranulph's notes. Destroy warns "Ranulph in Auburnvale can give you another.".
- **Dirty arrowtips:** Clean turns one dirty arrowtip into one arrowhead at a time, on the click's tick, with no animation or xp, and stops silently at the first arrowhead with no room (RSProx cleaning-arrowtips, rev 242, Fletching 59: 27 to 26 for a steel arrowhead with one free slot; 26 to 20 for 4 steel, an adamant and a mithril with two). A clean that gets through says "You clean a batch of arrowtips." with sound 3922 (the last 20). With no free slot: "You need at least one free inventory space to clean those.". The arrowheads' weights per Fletching band (boostable) and the 50 a click are the Wiki's. Ours: when a stack of one of the band's arrowheads cannot take the whole click's, "You don't have enough inventory space." and nothing is used.
- **Bale of flax:** Unpack takes one bale for 25 flax, "You unpack a bale of flax."; with fewer than 25 empty slots, "You need at least 25 empty spaces to unpack the flax.".
- **Rummage:**
  - Uses 100 offerings every 2 ticks while there are enough. Each plays sound 1412 with "You rummage through the offerings..." and "You find some loot: 26 x Dirty arrowtips" ("You find some loot: Bird nest" for one), and gives a research point.
  - The first point ever also says "You now have 1 Vale Research Point!" (green) and "Ranulph offers rewards to those who help with his research.".
  - With fewer than 100, an objectbox: "You don't have enough offerings to rummage through.<br>You need at least 100.".
  - Ours: it needs room for the largest loot of every kind (four roots take four slots), asked before the roll, so nothing is lost and a refusal gives no second roll: "You don't have enough inventory space.".
- **Hasty-rummage:** up to 500 at once: "You rummage through the offerings four times..." then a loot line per rummage. Each rummage asks for room as above.
- **Inspect (item):** an objectbox, "You have enough offerings to rummage through them<br>once. You've earned 0 Vale Research Points." (green numbers, "4<br>times" for more).

### Ent trails

- Every viewer sees each flower play `nature_ent01_trail01_inactive_spawn_to_idle` (12345) with its loc_add, and
  both flowers of a pair play `nature_ent01_trail01_inactive_despawn` (12347) one tick before their common
  removal (243/923340, normal world 510: 16 flower lifecycles, e.g. ticks 291/293 added, 363 despawn, 364 removed).
  On that same tick a player who opened a flower of the pair also gets `nature_ent01_trail01_active_despawn` (12348)
  on the flower they opened last (242/900262 ticks 866–867, 243/923644 ticks 790–791; for a completed pair only the
  last-opened flower, 243/923074 tick 4209 and 242/900262 tick 1182). Ours, inferred (no recording shows it): a flower
  closed by starting another pair gets no active_despawn, since that step already reset it to inactive_idle.
  `tests/vale-totems-trail-loc-anims.test.cjs` checks each of these.
- Each flower plays `nature_ent01_trail01_active_idle` (12346) for the first step onto it.
  The step that completes the pair also plays `druidicspirit_bloom_spotanim` (263) on the completing
  flower's tile. Each new step also plays sound 10393 (`fletch_act_ent_step_on_plant_buff_01`) on the tick of its animation, before it; the completing step plays 10385 (`fletch_act_ent_step_on_plant_ent_buffed_01`) before the bloom ([232/3127](https://rsprox.net/download/3127) ticks 437, 1224 and 1227; 242/900262 shows the same order). [237/1100](https://rsprox.net/download/1100) shows the first animation at ticks 529
  and 689, and the completing animation and bloom at ticks 532 and 692.
  [237/1098](https://rsprox.net/download/1098) also shows the completing effect at tick 22657.
  Starting another pair closes the prior half-open flower for that player on the same step, as in
  237/1100 tick 529 and 237/1098 tick 22655. The captures establish the visual reset. The server
  clears that pair's unfinished progress so the closed flower must be stepped on again.
  Completed pairs and their earned perks persist under the usual rules. The native movement
  regression checks the visual reset, the restarted pair and one bloom at completion.

- The [Vale Totems Wiki revision 15369725](https://oldschool.runescape.wiki/w/Special:PermanentLink/15369725) specifies +15% Fletching XP for the next four successful build or carve actions and resetting the count on another pair. The server applies the percentage before its normal tenths-of-XP handling. Decoration leaves the count alone. In [237/1100](https://rsprox.net/download/1100) ticks 514–557, the player reaches both flowers, gets four charges, builds and carves three times. Ticks 683–756 show another pair, another activation, and common removal 73 ticks after the first flower and 71 after the second.
- Boosted builds and carves send the filterable line “Your connection to the ents inspires your carving.” before the action feedback. The last charge also sends “Your connection to the ents fades.” between those lines. [237/1100](https://rsprox.net/download/1100) ticks 544, 547, 552 and 557 and [237/1098](https://rsprox.net/download/1098) ticks 22798, 22807, 22813 and 22820 show the same order.
- The [Ent trail Wiki revision 15203074](https://oldschool.runescape.wiki/w/Special:PermanentLink/15203074) specifies distinct flowers of the same pair, entitlement tied to one ent, doubling once for a built and decorated totem, and expiry after three empty sites. [237/1098](https://rsprox.net/download/1098) ticks 22657–22940 show the entitlement move toward sites 8, 1, 2 and 3. The same decorated oak gains 10 from an ordinary visit and 20 from the buffed one, which clears the entitlement. The Leagues sample appears to carry the buff past three sites without an eligible totem, including sites whose empty state is inferred from the client packets. The implementation follows the Wiki's expiry rule. A built totem with no decorations can receive ordinary offerings without consuming the entitlement.
- [Ent (Vale Totems), Wiki revision 15373656](https://oldschool.runescape.wiki/w/Special:PermanentLink/15373656) describes an anticlockwise route. The seven connected legs in `vale-totems-ent-routes.json` were assembled from decoded walk/run steps and terminal positions: [237/1098](https://rsprox.net/download/1098) ticks 16952–17246, 17117–32763, 18075–22845, 18163–22925, 16835–22967, 16821–23166 and 16802–23200, with additional edges from [237/1108](https://rsprox.net/download/1108) ticks 7386–8960, [237/1106](https://rsprox.net/download/1106) ticks 3252–3255, [237/1107](https://rsprox.net/download/1107) ticks 3433–3439, and [237/1149](https://rsprox.net/download/1149) tick 3657. The path's site 6 anchors are 237/1098 ticks 16870–16887 and 237/1107 ticks 3802–3805. [234/3276](https://rsprox.net/download/3276) ticks 6027–6050 show arrival, the offering 14 ticks later, and eight intervening ticks before departure.
- [232/3127](https://rsprox.net/download/3127) ticks 261–278 and 344 show flowers appearing two ticks apart on tiles the roaming ent steps through, then disappearing together. [237/1108](https://rsprox.net/download/1108) ticks 9320–10440 show eight different ent identities at site 2 on 80-tick boundaries, with identities repeating after 640 ticks. The region's existing synchronized site credit remains one visit per site every 80 ticks.

## Greenman mask styles

`plugins/items/GreenmanMask.plugin.js`. 300 leaves used on a mask unlock the style of their tree for good, change that mask and give
20 Fletching experience ([Greenman mask](https://oldschool.runescape.wiki/w/Greenman_mask)). The dialogue is the Wiki's
[transcript](https://oldschool.runescape.wiki/w/Transcript:Greenman_mask). The leaves, the 300 and each style's bit in varp `greenman_mask`
are the cache's `greenman_mask_*` rows; the client draws the style chooser's locked rows from that varp (script 7936) and says what
unlocks one itself. No recording shows it. Ours: exactly 300 leaves are enough, where the transcript has "more than 300".

## Estimates

These are not in the captures or the Wiki:

- **Site 6 route:** use the cache's shortest collision-valid connector from (1455,3312) to (1479,3328) between observed steps. That part of the retail route was outside the capture view.
- **Movement pacing:** distribute the captured tile steps over 58 travel ticks, with the captured 14- and eight-tick site waits. The individual walk/run and mid-route stop schedule is incomplete; the final two-tile placements are represented as regular steps.
- **Trail placement:** place each leg's pair on the ent's scheduled tiles at phases 33 and 35 of the 80-tick cycle, with fixed flower rotations. This follows the movement-tied spawn and two-tick gap in 232/3127. The general trigger, placement choices and rotations were not observed.
- **Trail lifetime:** apply the shared removal at 73 ticks after the first flower to every pair. The recorded lifetimes in 232/3127 and 237/1100 agree. Other circumstances were not established.
- **Population and spacing:** use eight rotating ents, one per leg at the same phase. This fits the eight recurring identities in 237/1108 and the synchronized site visits. The regular-world population was not established.
- **Relog:** clear the ent and XP buffs on a new session while preserving saved totems and unrelated bits. Retail persistence was not established.

- **Wrong animals:** one maple totem with one wrong animal got 6 offerings instead of 10, the only sample. Each wrong animal takes 40% off here. The Wiki only says "significantly fewer".
- **Messages:** "You need a knife to carve the totem.", "Hasty-rummage twice/three times/five times", and the pile's Inspect above twenty, which shows digits.
- **Book plurals:** the notes' "Vale Totems", "N times" and "Research Points" are the Wiki transcript's, in the captured line breaks.
- **Exchange for ironmen:** the `ent_totems_shop_ironman` row for every ironman mode.
- **Log choice:** with several logs, the best one the player has the level for is used.
- **Quest refusals:** Ranulph's requirement refusal is recorded (rsprox 1098, a Leagues VI world, ticks 21869-21873, Fletching below 20): "Hello.", "Oh, sorry! I was lost in thought. You gave me quite the start! You see, I'm rather busy at the moment. Can you come back later?" and the message box "You do not meet all of the requirements to start the Vale Totems miniquest." Using it for a player without Children of the Sun is ours. The not-started refusal at sites 2-8 (the captured site 1 mesbox, "You're not really sure what to do with that, but maybe there's someone in the valley who does.") is ours. During the quest the captured mesbox "You should probably talk to Ranulph and Isadora before doing that." is used. The knife hand-out uses Isadora's transcript lines.

## Checking it

- `node --test server/tests/vale-totems.test.cjs` (after `yarn build`) covers building, carving, decorating, visits, claiming and rummaging, including paired activation, the one-use and expiry rules, and the four boosted actions with reset.
- The local agent MCP gameplay check at `7edd61cb0215cc6c678fecadea44dcf4a0e65bf7` built, carved and decorated a maple totem at site 3. It earned 10 offerings at world tick 400, the player claimed the pile, and the same totem earned 20 at tick 480 after both trail tiles were walked. Walking one flower left the XP count unchanged. A second pair reset three unused charges to four. The next four successful actions consumed all four and the fifth granted the ordinary maple XP. The observed whole XP totals after reset were 167701, 167760, 167818, 167876, 167935 and 167986, consistent with four 58.4 gains and a final 50.8 gain from the server’s tenths handling. The saved final XP matched.
- `node --test server/tests/vale-totems-quest.test.cjs` covers the quest registration, the site gate, the old totem, the intro, the two lessons, the scripted 100 offerings and completion.
- `node --test server/tests/vale-totems-scenes.test.cjs` plays the three cutscenes' timelines against the recording's ticks, and a logout mid-scene.
- `node --test server/tests/quest-scene-clicks.test.cjs` covers the break scene's lines: Escape, a click on an object and the other clicks that close a chat leave the line up (packets from the closed tabs, eating among them, are checked server side only), and the scene goes on to the broken totem and releases the player.
- `node --test server/tests/vale-totems-specific-effects.test.cjs` uses real Player, PlayerSession, PacketSender, cache varbits, TaskManager and the startup hook's actual NPC spawns. Only transport output and RNG are controlled. It checks the two-tick visibility boundary, packet order/slot/species, a second viewer, saved-state restoration on a fresh player during the transition, logout cancellation and a superseding reroll. The older Vale tests use lightweight player fixtures and supplement this coverage.
- `server/tests/npc-specific-headicons.test.cjs` and `server/tests/vale-totems-headicons.test.cjs` cover real sessions and startup NPCs, viewer isolation, stale queued actors, slot boundaries, durability/visits/collapse, view removal/re-entry and saved-state login. Browser tests cover cache slots, global replacement, map removal and same-frame NPC continuation; gateway tests round-trip actual native bytes through the revision-241 decoder.
- With the agent MCP: teleport to site 3 (`tele 1386 3276 0`), give oak logs, a knife and four oak shortbows (u), then `object_option` Build, Carve and Decorate on loc 57028 at 1385, 3274. `::entvisit` runs a visit at once. The minigame now requires the miniquest, so complete it first or set stage 70.
- Miniquest by hand: talk to Ranulph at 1366, 3367, build at 1370, 3375, carve the three nearby spirits, decorate with four oak items, talk again, claim the 100 offerings and talk once more. The `::entvisit` command is not needed for the scripted offering.

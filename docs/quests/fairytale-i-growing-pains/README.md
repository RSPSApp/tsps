---
quest: Fairytale I - Growing Pains
key: fairytale_i_growing_pains
status: passed-with-issues
tested: 2026-11-16
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Fairytale I - Growing Pains

Aligned with the user's whole-quest rsprox capture `FairyTale1` (revision 242.1, one account,
start to finish, SHA-256 `a9d52c2ca369a298f03d241d649dfa57f3e375235ee80a7d91a3479db26b1735`) and
their earlier revision 241 run (rsprox index recording 1001455, public as
[b85fec742e26406f99241ade6214c86a](https://rsprox.com/recordings/b85fec742e26406f99241ade6214c86a/) with the same ticks). Ticks are FairyTale1's unless a
recording is named; rsprox.net recording 424 (revision 232) shows the grove after the quest. The
plugin is `server/plugins/quests/quests/FairytaleIGrowingPains.Quest.js` with its journal and scenes
in `server/plugins/quests/fairytalei/`; the words come from the Wiki transcripts as
`osrsreboxed-db`'s capture sources correct them (entries "Fairytale I - Growing Pains", "Fairy Nuff",
"Martin the Master Gardener" and "Fairytale II - Cure a Queen").

## Stages (varbit 1803, varp 671)

| Stage | When (tick) |
| --- | --- |
| 10 | as Martin's "If I were you I would start by speaking to some of the other gardeners." shows, with "You've started a new quest" (171) |
| 20 | as Martin's "Hello again, [name]. How are you getting on..." shows, after five gardeners (1065) |
| 30 | the player's "?" after the Godfather's advice continued, with "The Godfather is no longer paying attention to you." (1370) |
| 40 | Nuff's "Here, I've written down a list of her symptoms." continued, with the list (1525) |
| 50 | "So I guess I need to go and kill this Tanglefoot..." continued; the list goes (1748) |
| 60 | "Yes, I have it right here." (or, holding the skull at the first ask, "Excellent, hand it over then.", 1001455 tick 1940) continued; the skull goes and the items are rolled (2404) |
| 70 | six ticks into the blessing; the magic pair takes the secateurs' slot (3271) |
| 80 | the Queen's secateurs taken (3997), not the kill; Telekinetic Grab can't take them (Wiki) |
| 90 | the Godfather's "Grazie infinite!" continued (4181) |

Siblings in varp 671: 1804-1806 are the three nature items as 0-based rows of the Wiki's ordered list
(17-19 = a raw cave eel, edible seaweed, an oyster, 2404; 10-12 = a potato cactus, crushed gem,
snapdragon, 1001455 tick 1940), cleared to 0 at 90; 1807/1808 (Queen in Nuff's room, the Godfather
and henchmen) are 0 through stage 10; live sets them on reaching Zanaris at 20 (1255), and as they only show there the plugin sets them with stage 20; 1809 is Nuff's first
meeting, set after her "What do you do around here?" talk (1602).

## Capture facts

- **Gardeners (stage 10):** numbered by the order asked: rain, insects, adventurers, seasons, then the
  fairies (Dreven, 782-795). A gardener asked again shows the same five-option menu and answers
  "I've already told you everything I suspect." (277-281); any after the five: "I don't think the crops
  ARE failing..." (856, 957). Journal for 0-5 answers: 1001455 ticks 637-1178, 811.
  The menu's other four options are the gardener's ordinary talk ([farming.md](../../farming.md#gardeners)): the
  Wiki lists them without an answer, and I found no recording that picks one during the quest.
- **Martin:** the quest menu (skillcape / quest) first; his "have you noticed" menu before the start
  prompt (126-133); the returning conversation repeats at 20 (1084).
- **Said aloud:** "Anything I can help with?" and "Where's the Fairy Queen?" are the player's lines before the
  answers (1001455 ticks 605, 1470); the Wiki's transcript leaves them out.
- **Warning:** a box right before Martin's offer: "...one or more of your skill levels are lower than recommended."
  under the recommended 30 Farming
  ([e0026b10](https://rsprox.com/recordings/e0026b105b1d48278e5baae56c8e26da/?from=425&to=445#t433) tick 433; 6b502198734e43458c1b37e78a9d117d tick 2520), the
  Wiki's words when the combat level is under 50 too, and its first sentence for that alone (Ours).
- **Godfather:** Slim Louie answers for him from 30 (1374); after the quest a chat message
  "The Godfather is ignoring you." (4201).
- **Zandar:** his own page outside stage 40; "the hard way" moves the player to 3217,3176 with synth
  tele_other_cast (199), no animation, the next line a tick later (1771-1772).
- **Malignius:** his menu title is "What would you like to say?"; the necromancy submenu leaves out the
  question just asked (2031, 2038, 2052). The mushroom (1951-1966): human_casting and synth 229 on the
  continue; two ticks later spotanim 78 on the player's tile, loc mushroom_inactive (9572, shape 10,
  rotation 1) there, the player as desert_treasure_invisible_npc (716), synth 907, a held "MMMmmph!";
  twelve ticks later spotanim 78 again, the loc goes, synth 908, the chat closes. After the quest: his
  three-option menu with no greeting (4455), until Swan Song reaches him (its stage 110). The blessing and
  the mushroom keep their own time, so a click during either cannot leave the player blocked; a player moved
  away or killed during them, or during the squeeze into the grove, is let go on the next tick with nothing done (Ours).
- **Blessing (3265-3271):** on the continue past "Then let us begin...": human_fairy_kneel_and_offer
  (3256), the spirit's human_fairy_take_and_hold_up (3257) and spotanim fairy_flower_enchant (568) at
  height 100, cam_moveto 6 east/4 south of the spirit and cam_lookat the spirit (height 375, rates
  100/100), synth ft_enchant_flower (1097), chat closed; six ticks later stage 70, items, cam_reset,
  "It is done!". Back again: "Why have you returned..." with a two-option menu (1001455 ticks 2520-2525).
- **Grove (3707-3716):** at 70 the Gate Keeper's line, the box "You squeeze past the thorny vines into
  a small tunnel.", then human_into_sidestep (752) with synth ft_squeeze_past (1107), and a tick later a
  private copy (rebuild_region of zones 2368-2407 x 4352-4407) at 2396,4379 with its own Tanglefoot and
  seven babies. Leaving: the box on reaching the gap, then on its continue the sidestep, the sound and
  2400,4379 (4039-4042). After the quest the line moves the player straight into the real grove
  (424 ticks 18514-18518).
- **Tanglefoot:** only magic secateurs deal damage; a melee swing with anything else sends "I can't
  deal any damage..." and lands a 0 (1001455 ticks 3033, 3037; a baby: 424 tick 18688); a Wind Blast
  lands a 0 with no message (1001455 tick 3064). Its drop is announced "Untradeable drop: Queen's
  secateurs" (3994). The secateurs stab with human_sword_stab (386), slash with human_sword_slash (390), and
  swing with synth ft_secateurs (1106) in both (1001455 ticks 2876-2940).
- **The babies as the Tanglefoot goes:** on the tick it is removed, two after its death animation starts, all of
  them stop and turn to the tile the player stands on. One loses its menu and dies 0 to 2 ticks later (sound area
  826, radius 10), and the nearest other one attacks:
  [b85fec74](https://rsprox.com/recordings/b85fec742e26406f99241ade6214c86a/?from=3095&to=3120#t3102) tick 3102,
  [e0026b10](https://rsprox.com/recordings/e0026b105b1d48278e5baae56c8e26da/?from=3490&to=3515#t3498) tick 3498,
  [39e3bdf7](https://rsprox.com/recordings/39e3bdf7192f4aca8656d74c4aab3351/?from=225&to=250#t232) tick 232,
  [cb8f268e](https://rsprox.com/recordings/cb8f268e2ce7447ab66be3701d09505d/?from=10870&to=10895#t10879) tick 10879. The
  one that dies was 2, 13, 1 and 2 tiles away and died 0, 1, 2 and 0 ticks later; ours is drawn at random. In the
  last a second baby comes up to the player; ours does one time in four (Ours).
- **Completion (4181):** the scroll shows the Queen's secateurs (zoom 400, at 78,128) and "Some Magic
  Secateurs", with jingle 154, quest complete 3
  ([39e3bdf7](https://rsprox.com/recordings/39e3bdf7192f4aca8656d74c4aab3351/?from=400&to=411#t408) tick 408).
- **Chat heads:** every line a public recording shows has its head (`data/fairytale-i-chatheads.json`, 276 lines, and MMMmmph! in the scene). The
  five read, which agree: 1001455 (b85fec74), cb8f268e2ce7447ab66be3701d09505d,
  e0026b105b1d48278e5baae56c8e26da, 6b502198734e43458c1b37e78a9d117d and 39e3bdf7192f4aca8656d74c4aab3351,
  and rsprox.net 424, 466, 469 and 3131 for the NPCs outside the quest.
  The head follows the rows the line fills, so lines with a name or an item in them are worked out as they show;
  Martin's line about the swamps fills two boxes, 613 and 610.
- **Dig (2216):** the player says "I can't believe I'm about to do this!" as the dig starts.
- **Nuff's healing:** as long as her own page plays, a cut gem in the inventory buys hitpoints: 4 for an opal, 5 for a
  sapphire or jade, 7 for an emerald or red topaz, 9 for a ruby, 11 for a diamond
  ([Fairy Nuff](https://oldschool.runescape.wiki/w/Fairy_Nuff), "Healing service"). The OSRS transcript only has the
  refusals. The [RuneScape Wiki's](https://runescape.wiki/w/Transcript:Fairy_Nuff), which is the same talk, shows the gem
  going and the healing after "All right.", with no line. I found no recording of it on rsprox.net or rsprox.com. She still
  offers it during the quest: rsprox.com b85fec742e26406f99241ade6214c86a (rev 241, normal world 662) has the option at t1581,
  after stage 40 at t1573, although the Wiki's page says "Prior to starting Fairytale I".

## Recorded differences and not covered

- **Ours:** with both gems of a price Nuff takes the one she names first, and she takes one from a player who isn't hurt.
- **Ours:** Martin at stages 30-80 replays the stage-20 conversation (no source); Nuff at stage 20
  (before the Godfather) is her own page.
- **Ours:** the 15 nature-item names no source shows; 13 are live's (rows 3-5: e0026b10 tick 2024;
  11-13: 1001455; 14-16: 6b502198734e43458c1b37e78a9d117d tick 4069; 17: cb8f268e2ce7447ab66be3701d09505d tick
  9602; 18-20) and 27-29 are from a note in the Wiki's transcript. The recipe
  sentence wraps at 435 pixels of the chat font, a width fitted to the two captured recipes.
- **Ours:** the Tanglefoot and babies' spawn tiles are where each first shows in the copy, wandering 3.
- Not covered: the gardener pages the dump leaves empty (Elstan, Frizzy Skernip, Heskel, Dreven,
  Vasquen) answer their quest=No options with nothing;
  "No reason, really." to the Nature Spirit has no captured answer; the Wiki's Tanglefoot damage
  formula (Farming and Strength) is still the normal melee roll.

## Runs

### 2026-11-16 · agent · claude-opus-5-5

- **Start:** checkpoint at stage 70 (`::quest`), magic secateurs given, placed at 2400,4379.
- **Route:** the grove wall, the Gate Keeper, the box, into the copy; walked to the Tanglefoot and
  killed it with wielded magic secateurs (its hitpoints lowered with `set_npc_hitpoints`), took the
  Queen's secateurs, left through the gap. A second account logged out inside the copy.
- **Result:** one mesbox line, the sidestep, the copy (area "tanglefoot scene") with the Tanglefoot and
  babies; "Untradeable drop: Queen's secateurs"; 1803 = 80 on taking it; out at 2400,4379 with the
  cutscene varbits cleared; the logged-out account came back at 2400,4379. Every other conversation and
  scene is checked by `server/tests/fairytale-i-capture.test.cjs` against the capture.
- **Not checked:** the copy on screen (a vision client's login ends the copy); the Godfather hand-in in game.

# Firemaking: Forester's Campfires and lighting logs

## Confirmed behaviour

The [Forester's Campfire Wiki page](https://oldschool.runescape.wiki/w/Forester%27s_Campfire)
and [Fire Wiki page](https://oldschool.runescape.wiki/w/Fire) establish the gameplay rules:

- The first log added to a normal fire sets the campfire duration. The original fire's
  remaining lifetime does not contribute. Regular logs give 102 ticks; oak gives 109.
  The duration is measured from the campfire appearing to disappearing.
- Later logs extend the timer by the log's published increment, capped at 300 ticks.
- Ordinary permanent fires can be converted. When the campfire expires, the permanent
  fire returns and ashes appear. Fires with a Cook option are excluded.
- Coloured fires retain their colour when converted.
- Tending consumes one log every nine ticks and grants the full normal Firemaking XP.
  A single carried log type starts directly; multiple types offer a type and quantity
  choice. Completing the selected quantity or exhausting logs ends the animation.

Rsprox recording **1723** (revision 227, Leagues V) supplies presentation evidence:

- The selection title is “What would you like to burn?” and its skillmulti mode is 27.
- Willow tending uses `forestry_campfire_burning_willow_logs`; each consumed log plays
  `forestry_campfire_burning_spotanim` at the fire. No tending-attempt or log-added chat
  messages accompany that recorded loop.
- Check displays the remaining-time description in a message box with Continue.

Rest (op3) comes from rsprox recording **911352** (revision 240, transcript
`rsprox_transcripts/240/911352.txt`; Rest clicks at ticks 365 and 458):

- Two ticks after the click the server sends the game message "You rest by the welcoming
  fire." and plays `forestry_sitting_tea` (10083); thirteen ticks later it switches to
  `forestry_sitting_tea_loop` (10084).
- The loop runs until the next click, which resets the sequence (-1). Run energy kept its
  normal regeneration, as the Wiki's "strictly visual effect" says.
- The Wiki says resting is not possible where PvP is enabled. Ours: no refusal message is
  captured, so the click does nothing there.

That recording predates the normal-game timing change: its four-tick interval is **not**
used. The Wiki records the May 2025 change to nine ticks and full XP. Cache revision 241
confirms the fire/campfire colour pairs, log-specific sequences and graphic. Sequence
selection for other log types follows the corresponding cache names; only willow's
sequence was observed in the recording.

Lighting logs above the player's level is refused with "You need a Firemaking level of 15 to burn Oak logs."
([d197c6b7 tick 2109](https://rsprox.com/recordings/d197c6b7bed8405f839e1481e466a95e/?from=2104&to=2119#t2109)), the logs by their item name. Adding such logs to a fire and
lighting them with a bow use the same line; those refusals aren't recorded.

## Changes and verification

Previously, the handler accepted `roving_fire` rather than ordinary `fire`, preventing
conversion of permanent fires such as Prifddinas and Edgeville Dungeon. A converted
player-made fire also inherited the larger of its old lifetime and the added log's
lifetime. Permanent-fire expiry restored the object without ashes. Mixed inventories
silently selected a log, and tending used a cooking animation and extra chat messages.

The plugin now selects valid fire variants, preserves colour, sets the first-log timer,
restores permanent fires with ashes, offers the carried-log selection and respects its
quantity. Check uses the existing message-box dialogue. The plugin delegates to a named unit, with core access through the plugin API and named hooks.

Automated regressions cover the first-log lifetime, all six fire/campfire
pairs, restored objects and ashes, selection/quantity, nine-tick reward boundary, XP,
willow animation/graphic, message box, exhausted logs and rejection of Cook fires and
insufficient levels. The regressions fail against the previous implementation.

Live action checks confirmed conversion of the Prifddinas permanent fire, log consumption,
XP, the mixed-log menu, its selected reward, expiry, permanent-fire restoration and ashes.

## Evidence limits

The indexed tending recording is an older special-world recording. Current gameplay rules
come from the Wiki; there is no current main-game tending recording in the inspected index.
The exact ambient smoke cadence and current looping versus non-looping sequence choice
need newer capture evidence. No visual equivalence is claimed.

The existing interpolated campfire durations for jatoba, camphor, ironwood and rosewood
remain unchanged: the inspected Wiki does not publish their durations. These values need
additional evidence before changing them.

## Lighting logs

From rsprox captures: recording **1035** (main game, rev 235) for the lines and the log on
the ground, and leagues recordings 1098, 1108, 1718, 1788, 1843 and 1846 for the timing only
(their relics change the success chance, not the order of events).

- **The click:** anim 733 (`human_createfire`), "You attempt to light the logs." on the
  spam channel, and the log leaves the inventory and lands underfoot on the same tick.
  Lighting a log already on the ground ("Light", or a tinderbox on it) goes the same way.
- **Rolls:** the first is 3 ticks after the click, then every 4 ticks. A miss restarts
  the animation. On a hit, the animation stops and the player steps one tile off the log
  (west first, at walk speed) on that same tick. The fire replaces the ground log on the
  next tick (tick 4, 8, 12 ...), behind the player.
- **The fire:** synth 2596, "The fire catches and the logs begin to burn." on the spam
  channel, the XP, and the player turns back to face the fire, all on the fire's tick. All
  nine lightings in recordings 1035, 1098 and 1108 have this order. Issue 2010: the step
  used to come with the fire, so the player stood idle on the log for a tick first.
- **Blocked tile:** "You can't light a fire here." (game message), seen in recording 1035
  and once on each of the yew, willow, maple and magic log sheets.
- **Another player's logs:** an Ironman gets "You're an Ironman, so you can't take items that
  other players have dropped." for "Light" and for a tinderbox on them, as for "Take" (recording
  1613, rev 225, normal members' world, ticks 265 to 283). Ours: a Group Ironman may light a group
  mate's, whose drops they may take; "Light" burns the logs clicked and a log from the inventory
  burns itself, also when other players' logs lie there; a tinderbox on a tile with several players'
  logs lights the player's own first; and the Ironman line comes before the Firemaking level.

## Dynamite

`firemaking/Dynamite.Firemaking.js`: a pot, saltpetre, juniper charcoal and volcanic sulphur make a
[dynamite pot](https://oldschool.runescape.wiki/w/Dynamite_pot?oldid=15187324), and a ball of wool makes it
[dynamite](https://oldschool.runescape.wiki/w/Dynamite?oldid=15256675), 3 ticks each. The pages list no level or XP, so there is
none. No recording shows it. Ours: any two of the pot's four ingredients start it, the first is made after 3 ticks, the menu for more
than one, and no message, animation or sound. The charcoal comes from the furnaces in [farming.md](farming.md#charcoal-furnaces).

The dynamite pot, dynamite and dynamite(p) each have an Empty option (cache and Wiki), but nothing found says what it does. Ours: it
works as a pot of flour's does and leaves a pot ([container-options.md](container-options.md#empty-on-vessels)).

## Poisoned dynamite

`firemaking/PoisonDynamite.Firemaking.js`: a cave nightshade or a nightshade on a pot of dynamite makes
[dynamite(p)](https://oldschool.runescape.wiki/w/Dynamite(p)?oldid=15354637) at 50 Firemaking (boosts count), for no XP, one
every 2 ticks. It took three nightshade until 23 September 2026. No recording shows it: the menu for more than
one and the refusal "You need a Firemaking level of 50 to make that." are ours.

`firemaking/LitDynamite.Firemaking.js` lights it and uses it on monsters, at 50 Firemaking. From the same Wiki page:

- A tinderbox lights it in the inventory or on the ground. 5 ticks later it hits one attackable monster in the 3x3 around it. One can
  be lit at a time.
- Used on a monster, with a tinderbox held, it goes off on the monster itself. Several can be on their way; those after the first to
  hurt it do nothing.
- The monster must be at full health both ways. It takes at most 2, 3 from 70 Firemaking or 4 from 90, for no combat XP and 10
  Firemaking XP. An accurate one does at least 1 ("Fixed a bug where players would hit a 0 with a successful accuracy roll").
- [Flat armour](https://oldschool.runescape.wiki/w/Flat_armour?oldid=15428520) does not change it.
- The worn weapon gives the accuracy roll and the damage type, so what a monster is immune to counts: a kurask needs a
  leaf-bladed weapon. A serpentine helm adds no venom. The level and gear count at the blast ("swap to an accurate weapon before the
  dynamite explodes", [Skill pure](https://oldschool.runescape.wiki/w/Skill_pure)).
- One hit in four that does damage poisons it, from 6, unless it is immune. A kill by the poison is the player's.
- [Lizardman shamans](https://oldschool.runescape.wiki/w/Lizardman_shaman) can't be hurt with it.
- The Fight Caves refuse it from the inventory and on a monster, but not lit on the ground (event `firemaking:dynamite`). The Basement
  of Doom and one-tile spaces refuse it every way. On a free world the player kneels and it never lights.

The Wiki's animation (Poison dynamite.gif) shows the player kneel with it standing on the tile, step off it, and the blast 3 seconds
later. Its blast looks the same as graphic 40. The standing pot is the cache's own object 2614.

The use on a monster is recorded: rsprox.com face14dfa3d440b9bcc2c6d26e89c002 (revision 242, normal world 389, a bystander's
view), a player beside Gorad. The player plays 733, kneeling with a tinderbox (t26673); the monster says "Fizzz..." (t26674); 5 ticks
later graphic 40 shows on it at height 40, with its block animation and sound 1021, range 8 (t26679). That blast hurt nothing: no
hitsplat. A second one follows (t26683, t26688). The official post,
[The Garden of Death & More](https://oldschool.runescape.wiki/w/Update:The_Garden_of_Death_%26_More), pictures the same on a guard, who
fights back once hurt. It says the dynamite explodes "After 5 ticks (3 seconds)", that both ways give Firemaking experience, and that
only one can be active on a square.

No recording shows the pot. Ours: the 3-tick kneel, with the item lying on the ground, and the tile rules, all as for logs; the light
and fuse sounds, which are blast mining's (`areas/BlastMine.plugin.js`), and the recorded blast's for the pot; 1 to the most being
equally likely; no hitsplat for any blast that does no damage, a miss and an immune monster alike, and no fight back for it; the
nearest monster being the one hit; the poison's kill being the player's even when the monster is back at full health before the
first poison hit, where the Wiki says credit may be lost; the XP coming as it is lit or used, with the pyromancer outfit's bonus; and no poison from the
weapon and no special attack. The Wiki quotes only the Fight Caves' message, so the other refusals are ours: "You need a Firemaking
level of 50 to light that.", "You need a tinderbox to light that.", "You already have some dynamite lit.", "You can't light that
here.", "You can't use that on them now." and "That only works on something at full health."

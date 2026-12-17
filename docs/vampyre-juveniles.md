# Vampyre juveniles and juvinates

The Retainer special attack and the hold it puts on a vampyre juvenile or juvinate. Implemented in
`server/plugins/combat/specials/Retainer.SpecialAttack.js` (the special) and
`server/plugins/npcs/VampyreJuveniles.plugin.js` with its units in `server/plugins/npcs/vampyrejuveniles/`
(the hold). The families and their held forms are in `server/plugins/npcs/data/vampyre-juveniles.json`.
Tests: `server/tests/retainer-special.test.cjs`, `server/tests/vampyre-juvenile-respawn.test.cjs`.

## Sources

- OSRS Wiki: [Rod of Ivandis](https://oldschool.runescape.wiki/w/Rod_of_Ivandis) (revision 15397984; "Retainer"
  redirects there), [Ivandis flail](https://oldschool.runescape.wiki/w/Ivandis_flail) (15403675),
  [Blisterwood flail](https://oldschool.runescape.wiki/w/Blisterwood_flail) (15403674),
  [Hallowed flail](https://oldschool.runescape.wiki/w/Hallowed_flail) (15387551),
  [Special attacks](https://oldschool.runescape.wiki/w/Special_attacks) (15421099),
  [Vampyre Juvenile](https://oldschool.runescape.wiki/w/Vampyre_Juvenile) (15305880) and
  [Vampyre Juvinate](https://oldschool.runescape.wiki/w/Vampyre_Juvinate) (15392016).
- rsprox recordings, all on normal worlds: 391 (revision 231, Slepe juveniles, blisterwood flail), 399 (revision 231,
  Meiyerditch), 2503 (revision 229, a Burgh juvinate), 1637 (revision 226) and 4288 (revision 239, hallowed flail).
- The cache: enum 906 (cost 100 for every Retainer weapon, which is 10%) and enum 1739 ("Retainer: Traps a vampyre
  juvenile or juvinate provided they have 50% or less hitpoints remaining.").

## Retainer

- Weapons: the Rod of Ivandis (10) to (1), the Ivandis flail, the blisterwood flail and the hallowed flail. It costs
  10% special energy.
- The cast comes on the attack tick after the orb click (391 t6995-t6996, 399 t47-t50, 2503 t221): the energy drains,
  the player plays `burgh_human_holding_cast` (3547) and synth 1711 plays.
- A tick later (391 t6997, 399 t51, 2503 t222) the player shows `burgh_holding_cast_player_spot` (604, slot 1,
  height 64) and projectile `burgh_hold_travel` (605: cycles 51 to 56, angle 16, progress 64, heights 43 and 31)
  flies at the vampyre. On the same tick the vampyre turns into its held form, plays its hold animation and shows
  `burgh_hold_hit` (606, delay 256, height 124), facing the player.
- A tick after that (391 t6998, 399 t52, 2503 t223) the player stops attacking and both let go of their facing: the next
  attack takes a new click.
- The player cannot walk on the tick after the cast: a walk click then is ignored (2503 t222).
- Threshold: half its hitpoints or less (30 of 60 holds, 31 does not). Enum 1739 and the Special attacks page say
  "50% or less"; the item pages say "less than 50%" and the refusal message "less than half". The recordings agree
  with 50% or less:
  on 60-hitpoint juveniles a health bar of 15 of 30 sometimes holds (391 t6996, t9915, t10564) and is sometimes refused
  (391 t6956, t9730, t10133), which fits 30 holding and 31 being refused if the bar rounds down.
- A refusal comes on the attack tick, turns the special off and sends one message, with no drain, animation or sound;
  the swing is used up (the item pages: "it will still incur the normal attack delay"; 391 t6946 to t6951):
  - above half its hitpoints (391 t6946): "This spell only works against vampyres with less than half of their health
    remaining.";
  - anything else (1637 t7058; 4288 t25346, hallowed flail): "This spell can only be used on vampyre juveniles or
    vampyre juvinates.".

## The hold

| Family | Base forms | Held form | Hold animation |
| --- | --- | --- | --- |
| Burgh and Slepe juveniles | 4436, 4437, 4438 | 4439 | `burgh_human_holding_capture_start` 3550 |
| Burgh juvinates | 4427, 4428, 4429, 4430 | 4432 | 3550 |
| Meiyerditch | 3692, 3693, 3694, 3695 | 3696, 3697, 3698, 3699 | `myq3_juvinate_juvenile_holding_capture_start` 4767 |
| Darkmeyer | 9727, 9728, 9731, 9732 | 9729, 9730, 9733, 9734 | 4767 |
| Temple Trekking | 5634, 5635, 5636 | 5637, 5638, 5639 | 3550 |
| Sins of the Father trek | 9614, 9615 | 9616, 9617 | 3550 |

- Recorded: 4436-4438 to 4439 (391), 4427 to 4432 (2503), 3694 to 3698 (399). The other held forms are the cache's
  `*_held` NPCs, and each takes the hold animation of the family its held form's ready animation belongs to.
- A held vampyre keeps its hitpoints, does not attack (391 t6127-t6142, three hits; 2503 t253-t259, two hits) and does
  not move (its held form has no walk animation in the cache). It can still be attacked.
- The hold lasts 50 ticks, the Wiki's "30 seconds".
- Temple Trekking leaves a held juvinate out of its fight until the hold ends.
- In Aid of the Myreque's own juvinates (4442, 4443, 4486, 4487) have no held form, so Retainer refuses them.

## Respawn

`respawn` in `server/data/definitions/npc-combat-defs.json`, the ticks from removal to the re-add at the spawn tile:

| Family | Ticks | Recorded |
| --- | --- | --- |
| Burgh and Slepe juveniles (4436-4438) | 50 | 391: +50 after each of 9 mists and 18 cures |
| Burgh juvinates (4427-4430) | 50 | none |
| Darkmeyer juvinates (9727, 9728) | 50 | 3051: +50 after each of 3 mists |
| Darkmeyer juveniles (9731, 9732) | 50 | none |
| Meiyerditch (3692-3695) | 25 | 396 and 399: +25 after each of 4 mists and 3 cures |

The Wiki's Vampyre Juvenile and Vampyre Juvinate infoboxes give 51 and, for Meiyerditch, 26. Those are a potion
death's gap from "The vampyre dies instantly." to the re-add (391 t8823 to t8874; 399 t190 to t216 and t220 to t246).
A mist or a cure, which leaves on its message's tick, comes back 50 and 25 ticks later.

## Choices ("Ours")

- The hold ends with no animation and no message, because no recording shows one end (the longest recorded hold, 38
  ticks, ends sooner) and only the Burgh held forms have an end animation in the cache.
- The rod spends a charge on a hold only, as the hold lands, because a refusal costs no energy either; a vampyre gone
  before the hold lands (turned to mist, say) takes no charge and no projectile. The Wiki says only "Each special
  attack consumes one charge from the rod. After all charges have been used, the player will be left with rod dust in
  their weapon slot."; the rod (1) leaves rod dust (7636) in the weapon slot, with no message, because no recording
  shows a rod's hold.
- The rod casts with `burgh_human_holding_cast` (3547) and the hallowed flail with
  `burgh_human_holding_cast_hallowed_flail` (14250), each with spotanim 604, because no recording shows either weapon's
  cast and the cache names those animations for them; 604 rather than the cache's
  `burgh_holding_cast_player_spot_red` (3807), because no recording shows when the red one plays.
- Every target with no held form (a player, any other NPC, a vampyre held already or taken by another player's cast on
  the same tick) gets the juvenile message, because it is the only line that names a wrong target.
- After a refusal the player keeps attacking without a new click, because no recording separates the two (in 391, 1637
  and 4288 the player clicks again) and the fight goes on as the player started it.
- No recording shows Retainer without the energy for it; core's "You don't have enough power left." applies.
- The Burgh juvinates and the Darkmeyer juveniles respawn after 50 ticks, as the recorded juveniles (4436-4438, in
  Slepe) and Darkmeyer juvinates do, because no recording shows either come back. The Wiki gives no value for the Burgh
  juvinates and 51 for the Darkmeyer juveniles, the same as for their recorded neighbours.

## Not covered

- The vampyre can still claw and hit the player on the hold tick (391 t6126, 399 t51), its attack animation replacing
  the hold animation; here the hold comes first and it does not attack.

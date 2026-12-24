# Vampyre juveniles and juvinates

The Retainer special attack and the hold it puts on a vampyre juvenile or juvinate, their escape as mist, Guthix balance
used on a held one and their respawn times. Implemented in `server/plugins/combat/specials/Retainer.SpecialAttack.js`
(the special) and `server/plugins/npcs/VampyreJuveniles.plugin.js` with its units in
`server/plugins/npcs/vampyrejuveniles/` (the hold, the mist and the cure). The families, their held, feral and human
forms are in `server/plugins/npcs/data/vampyre-juveniles.json`, the cure's reward table in
`server/plugins/npcs/data/vampyre-cure-rewards.json`. The Sins of the Father trek's juvinates escape through the trek's
own code (`Trek.SinsOfTheFather.js`). Tests: `server/tests/retainer-special.test.cjs`,
`server/tests/vampyre-juvenile-respawn.test.cjs`, `server/tests/vampyre-juvenile-mist.test.cjs`,
`server/tests/guthix-balance-held-vampyre.test.cjs`, `server/tests/sins-ivan-trek.test.cjs`.

## Sources

- OSRS Wiki: [Rod of Ivandis](https://oldschool.runescape.wiki/w/Rod_of_Ivandis) (revision 15397984; "Retainer"
  redirects there), [Ivandis flail](https://oldschool.runescape.wiki/w/Ivandis_flail) (15403675),
  [Blisterwood flail](https://oldschool.runescape.wiki/w/Blisterwood_flail) (15403674),
  [Hallowed flail](https://oldschool.runescape.wiki/w/Hallowed_flail) (15387551),
  [Special attacks](https://oldschool.runescape.wiki/w/Special_attacks) (15421099),
  [Vampyre Juvenile](https://oldschool.runescape.wiki/w/Vampyre_Juvenile) (15305880),
  [Vampyre Juvinate](https://oldschool.runescape.wiki/w/Vampyre_Juvinate) (15392016),
  [Slayer task/Vampyres](https://oldschool.runescape.wiki/w/Slayer_task/Vampyres) (15434817),
  [Guthix balance](https://oldschool.runescape.wiki/w/Guthix_balance) (15369286),
  [Former Vampyre](https://oldschool.runescape.wiki/w/Former_Vampyre) (15392052),
  [Benjamin](https://oldschool.runescape.wiki/w/Benjamin) (15392059) and
  [Feral Vampyre](https://oldschool.runescape.wiki/w/Feral_Vampyre) (15356500).
- rsprox recordings, all on normal worlds: 391 (revision 231, Slepe juveniles, blisterwood flail), 396 and 399
  (revision 231, Meiyerditch), 2503 (revision 229, a Burgh juvinate), 3051 (revision 231, Darkmeyer juvinates), 1637
  (revision 226, the Sins of the Father trek) and 4288 (revision 239, hallowed flail).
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

## The mist escape

The juveniles and juvinates of Burgh de Rott, Slepe, Meiyerditch and Darkmeyer, held or not, never die of damage:
19 escapes recorded in 391, 396, 399, 2503, 3051 and 1637.

- A hit that leaves one at 25% of its hitpoints or less, 0 included, makes it escape on the next tick (18 of 19:
  391 t5241 to t5242, 396 t1926 to t1927, 399 t95 to t96 among them; a hit to 0 in 3051 t638 to t639). The recordings
  fit the Wiki's "25% or lower" (the most health left without an escape is 16 of 60, 396 t2871; the most left at an
  escape is about 20 of 85, 3051 t515 to t516); none tells "25% or lower" from "below 25%".
- On that tick the player is told "The vampyre transforms into a vaporous cloud and escapes.", and the vampyre says
  "Ha, ha, ha, time to disappear and rejuvenate!" in a chat head of the form it escapes in (held or not), with
  `chathap1`. It leaves the world with no drop and no XP. Mist (`burgh_juvinate_vampyre_misty`, 3x3) appears with its
  south-west tile one or two tiles south and west of the vampyre's, facing the player as they move (391 t5242). The
  mist plays `mist_disappear` 9 ticks later and leaves a tick after that.
- It gives no Slayer credit: the Wiki's Slayer task/Vampyres page says a juvenile does not "count for task progression
  unless the dose of Guthix balance kills it instantly or the feral vampyre is slain as well". No recording shows it.
- The Wiki (Vampyre Juvenile, Vampyre Juvinate) says they "become mist and retreat at 25% or lower health unless they
  are held". The recordings show held ones escape too (391 t6143, 2503 t260), so a held vampyre escapes and its hold
  ends.
- One recorded escape came on the hit's own tick, from a bow (396 t2875, no hitsplat sent); the others, melee and
  ranged, came a tick after.
- The Sins of the Father trek's juvinates (9614, 9615) escape the same way, recorded in 1637 (t2934 to t2935, t2979
  to t2980; their mist two tiles south and west both times, walking a step a tick to 2388,5000 from the next tick on
  over what blocks walkers: t2936 to t2944 south-west 6 times, then west 3; t2981 to t2989 south-west 4 times, south,
  south-west twice, then west twice). The trek still counts each as one of its foes and gives the Slayer credit the
  death used to give (the Wiki's Slayer task/Vampyres page: the quest's juvinates "also count").
- Temple Trekking's juvinates still die: the Wiki says they must be killed, and no recording shows one die or escape.
  In Aid of the Myreque's own juvinates keep that quest's escape at 0 hitpoints.

## Guthix balance on a held vampyre

Any dose works. Recorded in 391, 396 and 399 (30 outcomes: 21 human, 7 dies, 2 feral). The odds are the Wiki's, quoting
Mod Ash on 16 March 2026: "16% instant die, 68% turn human, 16% get angry, with no chance modifiers". Darkmeyer's
juveniles and juvinates always die (Wiki).

- The player faces the vampyre and plays `burgh_human_capture_pour` (3553) as the potion is used; the outcome comes two
  ticks later, on the tick the dose goes (a (1) leaves a vial).
- Not held (391 t8794): "This vampyre seems too strong to be influenced by the potion." and "You need to use this on a
  held vampyre for it to have an effect.", and nothing else.
- Dies (391 t8823, 399 t190 and t220): "The vampyre dies instantly.", the held form plays `burgh_dust_human_start`
  (3555) or `myq3_juvinate_juvenile_dust_start` (4769) with `burgh_vampire_dust` (608) and says "Graahhhhhhh!", synth
  882 and 100 Prayer XP. Two ticks later it leaves and its drop (vampyre dust) lands on its tile, owned by the player;
  the loot tracker names the held form. It counts as a Slayer kill (the Wiki's Slayer task/Vampyres page: a juvenile
  counts when "the dose of Guthix balance kills it instantly").
- Human (391 t7003): "The vampyre is turned back into a human.", synth 881; the vampyre leaves and a human takes its
  tile facing south: Benjamin, Liam, Miala or Verak in Burgh de Rott, Slepe and Temple Trekking, a Former Vampyre in
  Meiyerditch. The human thanks the player in a chat head (`chathap3`): "Thanks so much for saving me from being a
  vampyre. Here, take this certificate, I'm sorry but it's all I can offer as a reward." On that line's Continue, or
  when it is closed (391 t9477), the reward is rolled and handed over in an item box with "You're handed a
  certificate of treasure as a reward.": into the pack, or under the player when it is full (18 of the 21 recorded),
  owned by the player. Talk-to then gives "Thanks for changing me back, it must have been hard for you. I must be off
  now." (the Former Vampyres have no Talk-to). The human leaves 200 ticks after it came (391, 399).
- Feral (391 t10737, 399 t262): "The vampyre becomes feral.", it turns into its feral form (4431 in Burgh de Rott and
  Slepe, 3707 or 3708 in Meiyerditch, 5640 to 5642 in Temple Trekking), says "Rarrrghhhh!" and attacks, with synth 887.
  It turns to the player who poured and claws 3 ticks after the outcome (391 t10737 to t10740), in every family. A
  player not yet tolerant of the area (ten minutes in it) is attacked sooner by the feral's own aggression: in TSPS it
  turns to them on the outcome tick and claws a tick later. Our inference is that tolerance explains why 399's claw came
  a tick after the outcome (t262 to t263, under three minutes into the recording) and 391's three ticks after (more than
  100 minutes in); 399 shows the facing only on the claw tick. It is fought and dies like any feral vampyre, with its
  Slayer credit, and never turns to mist, but it drops only vampyre dust (Wiki: Feral Vampyre, "have no drops besides
  vampyre dust"; 391 t10794, 399 t306), not the Haunted Woods ferals' table its id shares.
- The reward table is the Wiki's (Former Vampyre 15392052, Benjamin 15392059: the same 37 rows, 256 of 256). Every
  reward the recordings show (21) is a row of it with the same item, noted state and quantity, so nothing differs
  between them. With a medium clue already held, 391 t9959 shows "You have a sneaking suspicion that you would have
  received a medium clue scroll." and then another reward.
- Temple Trekking counts a juvinate that dies or turns human as a kill (the route's kill points), so the room can end;
  its human stands in the trek's room. The Wiki's Temple Trekking page: cured juvinates "will give a variety of items".

The Wiki's Former Vampyre page says the human walks north and despawns "after about 3 minutes". The recordings show it
wander near where it was cured and leave 200 ticks (two minutes) after it came; that is what is built.

## Respawn

`respawn` in `server/data/definitions/npc-combat-defs.json`, the ticks from removal to the re-add at the spawn tile:

| Family | Ticks | Recorded |
| --- | --- | --- |
| Burgh and Slepe juveniles (4436-4438) | 50 | 391: +50 after each of 9 mists and 18 cures |
| Burgh juvinates (4427-4430) | 50 | none |
| Darkmeyer juvinates (9727, 9728) | 50 | 3051: +50 after each of 3 mists |
| Darkmeyer juveniles (9731, 9732) | 50 | none |
| Meiyerditch (3692-3695) | 25 | 396 and 399: +25 after each of 4 mists and 3 cures |

A vampyre killed by the potion, or killed as a feral one, comes back a tick sooner: 49 ticks (391, 5 times) and 24 in
Meiyerditch (396 and 399, 4 times).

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
- Every target with no held form (a player, any other NPC, a vampyre held already, turned feral by Guthix balance or
  taken by another player's cast on the same tick) gets the juvenile message, because it is the only line that names a
  wrong target.
- After a refusal the player keeps attacking without a new click, because no recording separates the two (in 391, 1637
  and 4288 the player clicks again) and the fight goes on as the player started it.
- No recording shows Retainer without the energy for it; core's "You don't have enough power left." applies.
- The mist lands one or two tiles south and west at random, because those four offsets are the only ones recorded
  ((-1, -1) 8 times, (-2, -1) 5, (-1, -2) 2 and (-2, -2) 4 of 19).
- The trek's mist walks diagonally first, then straight, and keeps its south-west tile out of x < 2392 while y > 5001,
  stepping straight south there instead, because that is the smallest rule that gives both recorded walks (the second
  goes round there at t2985).
- The escape threshold counts the unheld form's hitpoints, also for a held vampyre, because the escape is only
  recorded where the held and unheld forms have the same hitpoints (4439 and 4432); the held Meiyerditch and Darkmeyer
  juveniles have 85 against their unheld forms' 60 in the cache, so a held one escapes at 15 or less. The server's
  monster data (`monsters-complete.json`) gives those held forms 60 as well, so today both rules agree.
- The message and the chat head go to the player who last damaged the vampyre, the only case recorded.
- The Darkmeyer juveniles and the Burgh juvinates escape like the recorded families, because no recording shows
  either reach a quarter of its hitpoints and the Wiki gives them the same mechanic.
- The Sins of the Father trek's juvinates always die to the potion, and the trek counts them, because they have no
  feral or human form.
- Both refusal lines go out every time the potion is used on a vampyre that is not held, the only case recorded.
- The feral form starts at its full hitpoints, as the recorded health bar after its first hit suggests (391 t10741).
- The human wanders within 2 tiles, because the recorded ones only step about near where they were cured.
- A medium clue rolled while the player cannot take one is rolled again after the "sneaking suspicion" line, as 391
  t9959 shows another reward after that line.
- A player who logs out, or is saved at a server shutdown, on the thanks line gets the reward all the same, into the
  pack or, when it is full, under them as they leave (a logout closes the line, which hands it over; a shutdown hands
  it over before its save), because the cure has happened and the reward would otherwise be lost.
- A second cure's thanks line replacing the first hands over the first reward, because that line is closed as a walk
  click closes it (391 t9477).
- Forms no recording shows are taken from the cache's names and their family: the Darkmeyer dust animation (4769, as
  its hold animation is Meiyerditch's), Temple Trekking's and the trek's (3555), the ferals 3707 and 5640 to 5642, the
  Temple Trekking humans 1569 to 1572 and the Former Vampyres 3701, 3704 and 3705.
- The Burgh juvinates and the Darkmeyer juveniles respawn after 50 ticks, as the recorded juveniles (4436-4438, in
  Slepe) and Darkmeyer juvinates do, because no recording shows either come back. The Wiki gives no value for the Burgh
  juvinates and 51 for the Darkmeyer juveniles, the same as for their recorded neighbours.

## Not covered

- The vampyre can still claw and hit the player on the hold tick (391 t6126, 399 t51), its attack animation replacing
  the hold animation; here the hold comes first and it does not attack.
- A feral one nobody kills stays feral until it dies; no recording shows one left alone.
- The roaming vampyres' mist stands still. The recordings show it step away with no pattern: one step in 391 and 396,
  four in 3051 (t1107 to t1110).

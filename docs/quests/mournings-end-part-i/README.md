---
quest: Mourning's End Part I
key: mournings_end_part_i
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Mourning's End Part I

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

- **fixed (handler and test level, not played in game)** Oronwen takes the silk and bear fur item by item. Using
  silk or bear fur on her while the ripped trousers wait now keeps the item and starts the Wiki transcript's
  "Using necessary items on Oronwen" variant (the test records the start; the lines are not played) so she says what she still needs; the last item brings the
  mourner trousers back. The transcript gives the silk box and the four "still needs" lines; the bear fur's own
  message, the refusal of a third silk or second fur, and the trousers returning at the last item are our wording
  and rules (inference). No rsprox capture was found (text searches for "bear fur", "I need two pieces of silk"
  and "Oronwen" returned nothing on 2026-11-11). Her Talk-to menu's own lines still say "I need bear fur and two pieces of
  silk" whatever was handed over, but its "I have all I need" hand-over credits what she already holds and
  takes only what she still wants. Test: `server/tests/qh728-q078.test.cjs` (handler-level, the transcript start
  is recorded, not played).

## Aim and Fire

Scripted from the cache's mourning_gun (143) scope and the Wiki (Fixed device: "To hit a specific object, aim at the
square it's on"; the quest page: Aim and Fire in the Combat Options, hit a sheep of the flock, a miss uses the toad
up). No recording shows the screen, so its step, reach and camera are ours, named in
`server/plugins/quests/mourningsendparti/Device.MourningsEndPartI.js`; mourning_gun_side (150) carries the
transcript's aiming line. The old "use the loaded device directly on a sheep" line is gone, and the device used on
a sheep does nothing now. The shot itself is recorded (normal worlds: 243/921028 tick 18446, 242/920082 tick 3328,
243/920834, 243/923116, 243/923775): it is judged as it leaves, on the sheep on the aimed tile; the projectile locks
on to that sheep (start 11, landing 11 + 5 a tile, angle 2, progress 60, heights 40 to 30) and its impact is sent at
launch at height 50, delayed to the landing; a shot at a bare tile sends its impact the same way (243/923056 tick
1108). When the dye shows is not recorded: the flock is dyed as the shot lands.

The fixed device's ammo follows the Wiki's Fixed device page, with these lines of our own wording, none seen in a capture:

- The loaded colour is saved with the player and sent as varbit 804 at login (red 1, green 2, blue 3, yellow 4: the
  mourning_toad_settoad CS2 picks a toad model per value, and the models are the recoloured toads).
- Only one toad is held ("Only one toad may be placed in the device at a time"). A second is refused and kept: "The device already holds a toad."
- A toad whose sheep is already dyed is refused and kept, as it could never be fired and would block the other colours: "That colour of sheep is already dyed, so the device won't take that toad."
- "The device can only be wielded when filled with ammo." An empty device is refused: "The device can only be wielded when it holds a toad." This applies only at the fixed-device stage (7), where our plugin can load it; at stage 8 and later it isn't enforced.
- Empty gives the loaded toad back to the pack (ours: the Wiki names the option, not what it does), and needs a free slot.

The Arandar mourner's vial is scripted in `server/plugins/quests/mourningsendparti/Mourner.MourningsEndPartI.js`: a
player's first hit that leaves it alive drains their combat stats to 20 with the Wiki's message, once a fight. For as long as
the mourner lives, every second tick puts back to 20 whatever is above it, so a potion or food restores nothing for longer
(rsprox 243/976154, ticks 2172-2202; the Wiki: "cannot be instantly restored with a potion"). Ours: the stats are let go when
the mourner or the player dies, when the player logs out or is more than 15 tiles away, and at the latest 100 ticks after the
drain. Except for those 100 ticks, each also ends the fight, and the next one gets a new vial.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q078); PRs: [#1145](https://github.com/RSPSApp/tsps/pull/1145).

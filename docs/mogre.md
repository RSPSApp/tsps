# Mogres and the fishing explosive

Mudskipper Point's three Ominous Fishing Spots hold no Mogre of their own: one comes out when
a fishing explosive is thrown at the spot. `server/plugins/npcs/Mogre.plugin.js` does this;
`SkippyAndTheMogres.Quest.js` owns the miniquest (the Slayer task and kill credit come from it;
[skippy.md](skippy.md)).

## Captured (rsprox captures 464, 3299, 101150, 101499 and 101663)

Using a fishing explosive on an Ominous Fishing Spot (`ominous_fishing_spot_a`/`_b`):

| tick (after the click) | what live sends |
| ---: | --- |
| 0 | player animation `human_stake2` (929, delay 1), graphic `vial_launch` (50, height 96), synth sound 2708, "You hurl the shuddering vial into the water..." (spam), one explosive removed, projectile `vial_travel` (49; start height 163, end height 30 in the packet (a quarter of that in server units), angle 15, progress 11, launch delay 41, end 61-91 by distance) |
| 3 | synth sound 1487 (the blast) |
| 5 (3 to 6) | "...and a Mogre appears!" (spam), the hint arrow reset onto the Mogre (`mudskipper_ogre`, npc 2592) |
| 6-12 | the Mogre hits the thrower (21 of 28 throws in 3299 and 464 produced a Mogre) |

While that Mogre is alive a second throw sends only "There is already one Mogre attacking you!"
(game message) and keeps the explosive (3 of 28 attempts).

The Mogre is added already shouting overhead, then walks to the thrower. Over 36 captured Mogres the
seven lines came up 4 to 6 times each: "Da boom-boom kill all da fishies!", "Human hit me on the
head!", "Human scare all da fishies!", "I get you!", "I smack you good!", "Smash stupid human!",
"Tasty human!".

Where it surfaces:

| spot (loc tile) | Mogre | captures |
| --- | --- | --- |
| 2982,3113 | 2983,3113 | every one (3299, 101150, 464) |
| 3005,3117 | 3004,3117 | one (464) |
| 2996,3106 | 2996,3108 | 2996,3108, 2996,3109 and 2993,3107 once each |

## From the Wiki

- [Fishing explosive](https://oldschool.runescape.wiki/w/Fishing_explosive): before the miniquest is
  finished the thrower says "Sinister as that fishing spot is, why would I want to explode it?";
  within two squares of the spot they say "If this thing explodes, I think I should stand a
  liiiiittle further away...".
- [Mogre](https://oldschool.runescape.wiki/w/Mogre): Lure and Bait on the spot do nothing but say
  "Something seems to have scared all the fishes away...". Mogres are level 60 with 48 hitpoints,
  need 32 Slayer, and are only met by luring them out (there are no standing Mogres at the Point).

## What was wrong

Nothing handled the explosive on the spots, so using it ended in "You can't reach that!" and no
Mogre could be summoned. Instead three standing Mogres (npc spawns on the three spot tiles) attacked
anyone who walked up; those spawns are removed, as the Wiki has Mogres come only from the explosive.

## Ownership and despawn

The Mogre belongs to its thrower: nobody else can attack it. It is counted as out from the moment
it is queued (a throw in that tick still gets "There is already one Mogre attacking you!"). It is
removed when it dies, when the thrower logs out or dies, or when they teleport or walk more than 20
tiles away or to another plane (estimate; the Wiki does not say), so a left-behind Mogre never
blocks later throws. The third fishing explosive item (18809) is not handled, so it gets the default
message.

## Estimates (not captured)

- The 2996,3106 spot always surfaces its Mogre at 2996,3108; live varied there.
- Throws are made from where the player stands within 10 tiles of the spot; no walk-up was captured.
- The vial's flight is 5 client cycles a tile (the three captured ends fit it).
- Lure and Bait are reached the same way as a throw.

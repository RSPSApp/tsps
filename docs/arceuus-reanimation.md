# Arceuus Reanimation

Casting Basic, Adept, Expert or Master Reanimation on an ensouled head
(`ArceuusItemSpells.castOnItem`) raises the matching reanimated creature, owned by its caster
(`plugins/skills/reanimation/Creature.Reanimation.js`). `plugins/skills/Reanimation.plugin.js` pays the head's
Prayer experience when the owner kills it. Tests: `reanimated-creatures.test.cjs`,
`reanimation-prayer-and-tiers.test.cjs` and `arceuus-reanimation-resurrect.test.cjs` in `server/tests`.

## The creature

rsprox recording 1672 (rev 226) has 27 casts at the Dark Altar; ticks count from the cast.

| Tick | What happens |
| --- | --- |
| 0 | The caster's animation and graphic, sound `3270`, and projectile `1289` to the tile east of them |
| 3 | Graphic `1290` and sounds `3271` and `1851` on that tile |
| 9 | The creature is there and starts its first attack on the caster |

- **Where:** the projectile goes to the west tile instead while a creature lies over the east one. In the
  recording that was the caster's last dragon, still dying. The creature's south-west tile is that tile, or as
  little further south as the walls ask (a dragon by the altar's north wall, 4 tiles).
- **It attacks its caster**, in single-way combat too: "the monster will attack after the animation completes, and
  they will override Single-way combat rules" ([Ensouled head](https://oldschool.runescape.wiki/w/Ensouled_head),
  revision 15368889). These creatures are combat level 0, so the ordinary aggression rule never picks anyone.
- **One at a time:** with one alive the spell is refused with "You should finish off your last one first."
  ([Reanimation spells](https://oldschool.runescape.wiki/w/Reanimation_spells), revision 15360389) and nothing is
  spent. A dying one doesn't count (recorded).

Ours, with no source:

- One still on its way counts as alive.
- North, then south, when both the east and west tiles are shut or taken.
- The creature goes when its caster logs out, and within 30 seconds (50 ticks) once they are more than 15 tiles away or
  in another instance. Otherwise one left behind would hold off the next cast for good.

Until 2026-12-22 the creature appeared on the caster's own tile on the tick of the cast and never attacked. Any number
could stand there, and they stayed after a logout.

## Zealot's robes

[Ensouled head](https://oldschool.runescape.wiki/w/Ensouled_head) and
[Zealot's robes](https://oldschool.runescape.wiki/w/Zealot%27s_robes): each worn piece (helm, top,
bottom, boots) gives a 1.25% chance, the full set 5%, that the cast spares the head. The cast still
happens: the creature rises and the runes and Magic experience are spent. The message is
"Your Zealot's robes save the ensouled head but still grant you experience."

The cast asks `reanimation:may-cast` (`{ player, refused }`) before anything is spent and ends with
`reanimation:cast` (`{ player, npcId }`). In between it emits `reanimation:head-consumed` (`{ player, saved }`); the plugin rolls the robes' chance
and sets `saved`. The pieces and chance are the ones `data/bone-altars.json` holds for the bone altars.

## Checked and already correct

- Slayer credit: from the cache's task data, imp, unicorn and dragon creatures count for no task, the
  giant only for Hill Giants, the horror only for Jungle Horrors, the demon only for Lesser Demons, the
  rest for their own category, as the Wiki's "Counts toward Slayer task" column says.

## Not implemented

- The Wiki limits a cast to a 31x31 area around where the head dropped (or the Dark Altar once banked or
  traded). Heads are not tracked back to their drop, so any carried head can be cast anywhere.
- No packet capture of a reanimation's Zealot's-robes save exists; the message and chances are the Wiki's.

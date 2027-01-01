# Arceuus Reanimation

Casting Basic, Adept, Expert or Master Reanimation on an ensouled head
(`ArceuusItemSpells.castOnItem`) raises the matching reanimated creature, owned by its caster
(`plugins/skills/reanimation/Creature.Reanimation.js`). `plugins/skills/Reanimation.plugin.js` pays the head's
Prayer experience when the owner kills it. Tests: `reanimated-creatures.test.cjs`,
`reanimation-places.test.cjs`, `reanimation-prayer-and-tiers.test.cjs` and `arceuus-reanimation-resurrect.test.cjs` in
`server/tests`.

## Where

`plugins/skills/reanimation/Heads.Reanimation.js`. A head can be reanimated within 15 tiles in each direction of where
its monster dropped it, picked up or not. Once it has been banked, offered in a trade or on the Grand Exchange, or price
checked, it works only within range of the Dark Altar
([Ensouled head](https://oldschool.runescape.wiki/w/Ensouled_head), revision 15368889). That range is x 1664-1746,
y 3871-3897, the map on [Reanimation spells](https://oldschool.runescape.wiki/w/Reanimation_spells) (revision
15360389). Elsewhere nothing is spent and the message is that page's: "That creature cannot be reanimated so far from
where it died, but the power of the crystals by the dark altar will increase the potency of the spell."

Each head has two items in the cache. The recordings show which is which:

- **Fresh** (`arceuus_corpse_goblin_initial`): what a monster drops. It lies for 200 ticks and never shows to others
  (rsprox 1463, 1844). Here it remembers its tile in the item meta `reanimation:dropped-at`.
- **Plain** (`arceuus_corpse_goblin`): what the bank holds. A fresh head deposited joins that stack (rsprox 1554).
  Bosses drop this one: the Dagannoth Kings, the Kalphite Queen, Obor and Bryophyta are recorded (rsprox 1856, 545, 91,
  569). The other bosses follow them.

`ItemDefinition.setPlainForm` pairs the two, so every way into the bank, a trade, the Grand Exchange, the price checker
and group storage takes a fresh head as the plain one. The drop code asks `npc-drops:landing`
([docs/npc-drops.md](npc-drops.md)) before a kill's loot lands.

Ours, with no source:

- The floor doesn't count, only the distance.
- The two Wiki pages give different ranges: Ensouled head says 31x31 (15 tiles each way), Reanimation spells 35x35 (17
  each way). No recording has a cast away from the altar. We follow 15, the stricter of the two, and the page this
  section's rules come from; move REACH in Heads.Reanimation.js if a recording shows 17.
- The Reanimation spells page also says teleporting ends it. The Ensouled head page says it works indefinitely, and
  that is followed: a head brought back to its place still works.
- A fresh head without a place (spawned by a command) and heads from before 2026-12-23 need the altar.
- A fresh head lost to another player drops for them as the plain one.
- This refusal comes before the ones below.

Until 2026-12-23 any head could be reanimated anywhere.

## The creature

rsprox recording 1672 (rev 226) has 27 casts at the Dark Altar; ticks count from the cast.

| Tick | What happens |
| --- | --- |
| 0 | The caster's animation and graphic, sound `3270`, and projectile `1289` to the tile east or west of them |
| 3 | Graphic `1290` and sounds `3271` and `1851` on that tile |
| 9 | The creature is there and starts its first attack on the caster |

- **Where:** 23 of the casts go to the tile east of the caster and 4 to the one west. That tile is the creature's
  south-west one, or its north-west one where walls are in the way (a dragon by the altar's north wall stands 4 tiles
  further south, also at tick 219, where 3 would do).
- **It needs room:** without any, the spell is refused with "The creature wouldn't have room to re-animate there."
  ([Reanimation spells](https://oldschool.runescape.wiki/w/Reanimation_spells), revision 15360389) and nothing is
  spent.
- **It attacks its caster**, in single-way combat too: "the monster will attack after the animation completes, and
  they will override Single-way combat rules" ([Ensouled head](https://oldschool.runescape.wiki/w/Ensouled_head),
  revision 15368889). These creatures are combat level 0, so the ordinary aggression rule never picks anyone.
- **One at a time:** with one alive the spell is refused with "You should finish off your last one first."
  ([Reanimation spells](https://oldschool.runescape.wiki/w/Reanimation_spells), revision 15360389) and nothing is
  spent. A dying one doesn't count (recorded).

Ours, with no source:

- One still on its way counts as alive.
- **East or west:** east, or west while another creature lies over the east tile. That fits two of the recording's four
  west casts (ticks 141 and 292, the caster's last dragon still dying on the east tile). At ticks 148 and 480 nothing is
  on the east tile and there is room for the creature, yet it rises west; at tick 368 a small bat is on the east tile
  and it still rises east. What decides it is not known.
- North, then south, when neither east nor west has room or both are taken. If every side with room is taken, the
  first of them.
- What counts as room: every tile of the creature is free of scenery and no wall runs between them. A side counts as
  too small only if the creature can't cover that tile at all, so it may also stand part of the way south, or further
  west. Monsters don't take room away.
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

The cast asks `reanimation:may-cast` (`{ player, npcId, item, refused }`) before anything is spent and ends with
`reanimation:cast` (`{ player, npcId }`). In between it emits `reanimation:head-consumed` (`{ player, saved }`); the plugin rolls the robes' chance
and sets `saved`. The pieces and chance are the ones `data/bone-altars.json` holds for the bone altars.

## Kbd heads

`plugins/items/KbdHeads.plugin.js`. A knife on [Kbd heads](https://oldschool.runescape.wiki/w/Kbd_heads), or their Separate option, gives three
ensouled dragon heads (the plain ones, for the Dark Altar). Separate needs the knife too: "Just get a
knife and split away" ([21 April 2016 update](https://oldschool.runescape.wiki/w/Update:Deadman_Changes_%26_Implings)). Ours, no recording found: the three lines.

## Checked and already correct

- Slayer credit: from the cache's task data, imp, unicorn and dragon creatures count for no task, the
  giant only for Hill Giants, the horror only for Jungle Horrors, the demon only for Lesser Demons, the
  rest for their own category, as the Wiki's "Counts toward Slayer task" column says.

## Not implemented

- No recording has a cast away from the Dark Altar, so the message and the distance are the Wiki's.
- No packet capture of a reanimation's Zealot's-robes save exists; the message and chances are the Wiki's.

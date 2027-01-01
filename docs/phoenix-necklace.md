# Phoenix necklace

Plugin: `server/plugins/items/PhoenixNecklace.plugin.js`. Source: the OSRS Wiki page
<https://oldschool.runescape.wiki/w/Phoenix_necklace> (no rsprox recording of the necklace
activating is indexed, so no recording ID backs any detail below).

## Behaviour

- A hit that leaves the wearer alive at 20% of their maximum Hitpoints or less, a hit for 0 on one already that
  low included ([Passive effect](https://oldschool.runescape.wiki/w/Passive_effect?oldid=15413889)), heals 30% of
  their base Hitpoints level, rounded down (29 at level 99), and destroys the necklace.
- Attacks still on their way in are cleared (delayed spells and arrows, the remaining hits of a
  multi-hit special). The wearer's own pending damage (poison, recoil) stays.
- It fires before a ring of life or a Defence cape (`phoenix-necklace:will-trigger`, asked by
  `RingOfLife.plugin.js`) and before Redemption, which then does not activate.
- At the Wintertodt it answers warmth in the same way, through `phoenix-necklace:activate`: see
  [wintertodt.md](wintertodt.md#warmth).
- No effect in the Bounty Hunter arena or where food is refused: a duel with No Food, the Tombs
  of Amascut On a Diet invocation, a Last Stand. Each answers the side-effect-free
  `phoenix-necklace:eligible` question; `onCanEat` is asked only once, when the necklace really
  fires (the Tombs count it as food), so refusals and tallies do not repeat per hit.
- Later splats of a delayed multi-hit special are dropped through `HitQueue.getIncomingGeneration`,
  and hits held by an animation stall go with `clearIncoming`. The heal uses `Player.heal`.
- The core only emits `combat:hit-landed` from `Mobile.decrementHealth`, for every hit, after HP is taken.
- A 0 that an escape crystal has answered, by taking the wearer out, doesn't use the necklace up too (ours):
  the crystals' plugins mark that hit (`HitDamage.markEscaped`). Nor does one that a fight called off as it
  ended (`HitDamage.cancel`), such as a boss's hit still on its way as it dies.

## Not verified

The Wiki does not quote the activation message; "Your phoenix necklace heals you, but is
destroyed in the process." is our wording. Self-inflicted damage such as a dwarven rock cake is
covered by the same event.

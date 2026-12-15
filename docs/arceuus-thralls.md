# Shared thrall parity correction

Bounded implementation plan (24 October 2026): reproduce inclusive 0–tier-max
damage rolls, applied-damage ownership, the shared ten-second resurrection
cooldown, and duration doubling only after claiming Master Combat Achievements
rewards. Use actual Task ticks, cast/rune checks and hit queues. Keep the current
range, attack interval and flight behavior; no per-boss adjustment. Add the
minimal existing applied-hit observer foundation as an explicit #882 dependency,
then implement the claimed reward through a plugin custom event. Run focused
regressions and a fresh build, request independent review, and commit locally.

Primary source: [Thralls](https://oldschool.runescape.wiki/w/Thralls), retrieved
24 October 2026. It specifies successful rolls including zero, four-tick attacks,
one tick per current Magic level, doubled after claiming Master rewards, and a
ten-second cooldown shared by resurrection spells. Its 25 June 2025 change entry
places the full duration extension at Master rather than Grandmaster.

Implementation: attacks retain the existing four-tick gate and use the shared
inclusive integer roller from zero through the tier maximum (1/2/3). The queued
hit identifies the summoner and credits only health actually removed when the
hit applies. An overkill, cancelled queue or earlier lethal hit cannot award
the original maximum as damage. This uses only the reviewed generic `onApplied`
observer hunks from #882 in `HitDamage`/`HitQueue`, before reactive healing;
integration with a branch already containing that foundation must retain one
copy of the same contract.

The nine resurrection spells keep their shared cooldown key, now ten seconds.
Upstream commit `3bbf1cc8e516c87ce03a9bdbfd771928d57d8f7d` converts the
shared spell clock to whole game cycles (17 whole 600-ms cycles for ten seconds).
The older installed integration retains its existing millisecond clock and an
exact 10,000-ms deadline. This bounded feature does not port that wider clock
refactor. Its cast regression fixes both clocks independently, accepts only
those two exact deadline protocols, and advances only the active clock while
checking rejection at cast time and immediately before expiry, then acceptance
at expiry for every resurrection variant. A 30-second gate or arbitrary deadline
still fails; the inactive clock stays frozen to expose mixed-unit behavior.
Rejected attempts spend neither runes nor Prayer. Duration remains one tick
per current Magic level at summon time, queried through `magic:thrall-duration`.
The existing Combat Achievement reward plugin doubles this only when its saved
claimed-tier set includes Master (5). Completed tasks or points without claiming
do not grant the perk. A later Magic change does not resize an existing summon;
replacement and logout keep the existing owned-task cleanup.
Each attack's max hit is asked through `magic:thrall-max-hit` { player, thrall,
target, maxHit } (Shattered Relics' Thrall Damage fragment raises it).
The hit goes straight to the target's HitQueue, past `onNpcHitModify`, and carries
`HitDamage.getOrigin()` "thrall" (recoil and vengeance carry "recoil" and "vengeance"):
content whose rules live in that hook applies them in `combat:damage-apply`, as Nex
(siphon, floors, immunity) and the Alchemical Hydra (its shield) do.

Four regressions were observed failing before implementation: a zero roll dealt
the tier maximum, launch awarded damage before application, cooldown was 30
seconds, and claimed Master duration did not double. The final focused run uses
actual Task ticks, real Spell cast/rune checks, Combat attribution and HitQueue
application with controlled entity fixtures. Fresh TypeScript build and all 46
thrall/hit-queue/magic/Combat Achievement checks pass. No complete-suite or live
installation claim is made here. Thrall range, flight, attack startup and other
unmeasured behavior are outside this bounded correction.

## Live parity (10 December 2026)

A revision 243 recording of the Yama arena, resurrecting and dismissing all nine thralls with the caster running
around and teleporting away, changed several of the rules this page describes. The Wiki page above stays the source
for damage, duration and cooldown; the numbers below are counted in that recording, and they supersede the range,
flight, attack-startup and duration statements above.

- **A thrall does not follow its owner.** It moves only to reach its target: 1 tile per tick while out of attack
  range, standing still (and still attacking) while in range, even from a tile inside a large target's footprint.
  The pet follow and its catch-up teleport are gone, so a thrall left behind by a teleport stays behind - the same
  rule as the Wiki's "thralls cannot pass between rooms" - and it faces its target at any distance while engaged.
- **The owner stops, the thrall stops.** It fights the last NPC its owner personally landed a hit on, and only while
  that hit is at most 15 ticks old: three measured stops put its facing updates at owner-last-hit+15 and its last
  four-tick attack at +12/+13, with the boss hitting the owner throughout, so the clock is the owner's own hits, not
  general combat. A zero-damage splash arms it, the thrall's own (owner-credited) hit does not, a click on a far
  target does nothing until a hit lands, and a fresh hit re-engages it at once rather than on a cadence slot. A
  summon starts stood down, so a monster the owner had already stopped attacking does not pull it in.
- **Attack animations** are one per kind for every tier: ghost 11101, skeleton 13672, zombie 13681. The ghost and the
  skeleton launch a travel projectile (1907 magic, 1906 ranged) and the hitsplat lands with it (+1/+2 for magic,
  +2/+3 for ranged, 10 client cycles per tile out); a melee swing's lands the next tick. A shot still in the air is
  dropped at impact when its target has died or turned untargetable, or its owner has died or logged out - the checks
  `HitQueue` makes for a hit it lands itself, which one queued before impact would otherwise skip.
- **The summon** raises the thrall on a free tile beside the caster (any of the eight, never the caster's own, and
  not one another body stands on), with the per-kind rise animation and impact graphic on the add and the caster's
  own spell sound for its tier; the first attack is due four ticks later.
- **Duration** is one tick per current Magic level counted from three ticks after the cast - removal at cast+102 and
  the grave line at cast+103 at Magic 99. This is a recorded difference from the Wiki, whose thrall page says
  `<math>0.6 * CurrentMagicLevel</math>` seconds (i.e. 1 tick per level) about a thrall that is up, and whose greater
  ghostly thrall page repeats "CurrentMagicLevel ticks"; neither mentions a rise. The recordings are explicit and
  public: 227/1000456 removes its thrall at cast + 99 + 3 (t437 to t539, Magic 99) and 227/1000586 at cast + 104 + 3
  (t845 to t952) and cast + 106 + 3 (t1782 to t1891). The Master Combat Achievement reward doubles the level's ticks,
  not those three.
- **Spellbook state**: the buff bar (`BuffTimers`) sends both varbits and owns them, so nothing here sends them
  directly. `arceuus_resurrection_cooldown` (12290) goes up with the cast and down at cast+17, from the spell's own
  ten-second cooldown (`arceuus:thrall-until`), as 227/1000456 (t437 to t454) and 227/1000586 (t845 to t862) show.
  `arceuus_resurrection_active` (12413) goes up with the resurrect message and down with every grave line, expiry and
  replacement alike, off an `arceuus:thrall-risen` attribute the thrall sets at +5 and clears with each grave line.
  `resurrect_end` (5054) plays with those grave lines.
- The grave and resurrect lines carry the client's `@mes_hl_mag@` highlight, and a thrall raised inside an instance
  joins the caster's private area, as every instance-spawned NPC does.

Left out on purpose: `arceuus_resurrection_used` (its value moves 6, 7, 8 and back down on a recast, and no capture
settles what it means); the exact `@mes_hl_mag@` colours (no capture carries them, so the earlier thrall pink
stands); the extra tile of range the Wiki gives against 2x2 and larger targets from their north or east side (a flat
6 reproduces every sample); and the add's own tick, which this engine's queue lands a tick or two after the cast.

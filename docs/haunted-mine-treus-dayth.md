# Haunted Mine: Treus Dayth encounter

## Scope

The quest's existing key/cutscene summons the owner-only Treus at its captured spawn tile.
A room Area drives combat after the ten-tick introduction, using the real room map and its
already-spawned loading cranes / mine carts. No generated definitions or map data are edited.
The new controller affects quest NPC 3616 only; Nightmare Zone forms are unchanged.

- Materialized Treus uses floor tiles reachable from the owner's walking component, excluding
  crane footprints and cramped dead-end landing tiles. His initial cinematic spawn is retained.
- Taking an attack starts the retreat cycle. He becomes the cache's non-attackable faded form,
  glides through obstacles, and reappears on connected, walkable ground. Existing HP is retained;
  pending incoming damage is denied while intangible. Freezes cannot stop the encounter movement.
- The hint arrow follows the same NPC. The default melee pursuit is disabled so it cannot pin
  him behind crates or add unintended attacks alongside the scripted encounter.
- Off machinery, pickaxe projectiles roll Ranged damage up to 15. Protect from Missiles reduces
  the damage to two thirds (maximum 10), rather than fully blocking it. A nearby visible Treus
  sometimes uses a standard melee roll up to 8 instead.
- An adjacent loading-crane footprint causes a visible swing, followed by a positional impact
  up to 10 typeless damage; moving away before impact avoids it.
- Carts move along the straight cache-placed rail run they guard while an engaged fighter is
  on that run. Overlap deals up to 9 typeless damage per cart per tick. They do not follow off-track
  targets. Their visual position advances once per world cycle, while each owner's collision is
  checked on that owner's post-movement turn. Players without an active encounter take no damage.
- Leaving the room suspends damage and clears pending impacts while preserving boss HP.
  Re-entry resumes the same fight. Logout, death, timeout and shutdown remove owned Treus,
  pending work and hints. Idle machinery returns home when no active fights remain.
- Only the quest's existing owned-boss death handler advances to stage 9. The crystal-mine key
  is then obtainable through the existing interaction; the controller awards no items, XP or QP.

## Source and cache evidence

Gameplay: [Treus Dayth](https://oldschool.runescape.wiki/w/Treus_Dayth),
[Haunted Mine](https://oldschool.runescape.wiki/w/Haunted_Mine), and
[Abandoned Mine](https://oldschool.runescape.wiki/w/Abandoned_Mine).

Verified against `osrs-242_2026-11-03` gamevals and actual map/NPC placements:

- `hauntedmine_boss_ghost` 3616; `hauntedmine_boss_ghost_faded` 3617;
  `crane_posessed_mine` 3618; `hauntedmine_boss_cart` 3620.
- `ghost_update_tendrill_attack` 5540 / `_summoning` 5545;
  `bossghost_fade_in` 1438 / `_fade_out` 1439.
- `mining_crane_attack` 1452, `hauntedmine_cart_travel` 1453,
  `pickaxe_travel_spotanim` 309.
- `lotr_trackstraight`, curves and point tiles come directly from the room's cache placements.
  Machinery anchors come from its registered static NPCs; no replacement actors are spawned.
- Existing `npc-captured-animations.json` records Treus's 5545 summon, 1439 fade, 5541 block
  and 5542 death. The quest previously used the old 1437 summon.

## Parity limits requiring live comparison

This is a functional implementation, not a claim of frame-perfect retail reproduction.
The Wiki does not specify all clocks or probabilities. These choices are explicit estimates:

- Four-tick attack opportunities, a one-tick crane/projectile impact delay and a 25% melee
  choice when adjacent. The melee prayer path uses normal combat rules; machinery hits are typeless.
- Visible windows shorten from eight to two ticks with remaining HP; fading lasts four ticks.
- Idle fights expire after 1,000 ticks (ten minutes). The Wiki establishes eventual reset, not its timer.
- Carts currently guard straight runs inferred from their cache starting rail. Retail curve/branch
  selection, exact cart activation ranges and the low-HP acceleration schedule remain unpinned.
- Exact pickaxe accuracy/range tuning and encounter sound timing need a modern capture. The
  implementation uses the existing NPC's combat stats; it does not invent or override generated stats.

These limits should be checked during visual playtesting before claiming full OSRS parity or
submitting the whole encounter upstream. The test world has no production player data.

## Verification

`haunted-mine-terrain.test.cjs` now covers the real cache's reachable landing component, intro
lock, fading/invulnerability/HP preservation, faster low-HP fades, projectile/prayer damage,
crane dodging, rail-bound cart movement, multi-fighter ordering, spectator isolation, suspend /
resume / expiry, lifecycle cleanup, stale replacement callbacks and the real quest summon /
death / key progression. A real hit-queue test forces a successful roll and verifies a
protected 15-damage pickaxe attack removes 10 HP.

## Live-test adjustments

Visible windows doubled at the operator's request: 16 ticks at full health, falling to a minimum 4 ticks. Faded duration remains 4 ticks. These are testing choices, not measured retail timings. Cranes now snap toward their target side before animating; damage is limited to that swing's eight-way sector and checked again at impact. Exact retail crane hit geometry remains unverified. Shared cranes cannot damage the opposite side without a corresponding swing.

## Second live-test adjustment

Cranes use gradual face-angle updates (instant=false), wait two ticks for turning, then play sequence 1452. Damage follows its cached 30-client-cycle duration plus the terminal-frame boundary, rounded to two server ticks. The end-of-sequence contact choice is a test approximation, not retail capture evidence. The innocent-looking key is held at its upstream configured crate spawn (2788,4455), with wandering and ordinary NPC steps disabled in the room area. No cache collision or generated spawn export is changed.

## Third live-test adjustment

Crane impact moved one tick earlier at the operator's request (one tick after the swing begins, following its separate turning windup). Treus sends a face-tile update toward the owner while visible. On reappearance, the shrinking animation is explicitly cleared; sequence 1438 is not used because its cache frames match the shrink sequence. Attack/summon animations no longer overwrite the faded body or the reappearance reset. A real HitQueue-to-actor-update regression verifies hazard damage generates an own-player red hitsplat; browser visibility still requires live verification.

## Final timing calibration

At the operator's next live-test request, crane damage moved one additional tick earlier: it now lands on the swing-animation start tick, after the separate two-tick turning windup. The cached swing length still sets recovery; contact timing is an explicit live-test calibration.

## Engagement adjustment

Treus acquires the owner through ordinary combat targeting when his introduction ends and when reappearing, releases it while faded or suspended, and no longer sends a per-tick face-tile override. The scripted CombatMethod permits target retention but returns no generic hits or attack sounds; movement remains blocked and the encounter supplies all damage. A rail suppresses pickaxes only if a real cart can serve that lane. This removes a passive-start gap without enabling relocation before the player first attacks.

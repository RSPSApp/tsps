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
- The hint arrow follows the same NPC. Normal combat targeting supplies facing while visible;
  movement is blocked and the scripted combat method adds no generic hits or attack sounds.
  Fading and suspension release the target; reappearance and re-entry reacquire it.
- Outside an active crane or cart lane, pickaxe projectiles roll Ranged damage up to 15. Protect from Missiles reduces
  the damage to two thirds (maximum 10), rather than fully blocking it. A nearby visible Treus
  sometimes uses a standard melee roll up to 8 instead.
- An adjacent loading crane turns gradually for two ticks, then starts its swing and applies
  up to 10 typeless damage on that same tick. Damage checks the committed eight-way attack
  sector at impact; moving away or to another side during the windup avoids it. Shared cranes
  cannot apply an opposite-side hit without a matching visible swing.
- Carts move along the straight cache-placed rail run they guard while an engaged fighter is
  on that run. Overlap deals up to 9 typeless damage per cart per tick. They do not follow off-track
  targets. Their visual position advances once per world cycle, while each owner's collision is
  checked on that owner's post-movement turn. Players without an active encounter take no damage.
- The innocent-looking key stays on its existing crate spawn (2788,4455), with wandering and
  ordinary NPC stepping disabled by the room Area. It is reachable from beside the crate.
- Reappearance clears the shrinking animation instead of replaying sequence 1438, which has
  the same cached frames as the shrink sequence. Attacks cannot overwrite the faded animation.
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

- Four-tick attack opportunities, one-tick pickaxe impacts, and a 25% adjacent melee choice.
  Crane turning takes two ticks; its hit lands at swing start. The cached 30-client-cycle
  sequence length, including its terminal-frame boundary, sets recovery, not contact timing.
  Crane sector geometry and contact timing were calibrated in private browser playtests.
- Visible windows are twice `max(2, ceil(8 * currentHP / maxHP))`: 16 ticks at full health,
  falling to a minimum of four; fading lasts four ticks. These are estimates adjusted through
  private testing, not timings established by a retail recording.
- Idle fights expire after 1,000 ticks (ten minutes). The Wiki establishes eventual reset, not its timer.
- Carts currently guard straight runs inferred from their cache starting rail. Retail curve/branch
  selection, exact cart activation ranges and the low-HP acceleration schedule remain unpinned.
- Exact pickaxe accuracy/range tuning and encounter sound timing need a modern capture. The
  implementation uses the existing NPC's combat stats; it does not invent or override generated stats.

These limits remain open for retail capture comparison; this PR does not claim exact OSRS parity.
Private browser testing verified the encounter is playable and informed the above timing choices.

## Verification

`haunted-mine-terrain.test.cjs` now covers the real cache's reachable landing component, intro
lock, fading/invulnerability/HP preservation, faster low-HP fades, projectile/prayer damage,
crane dodging, rail-bound cart movement, multi-fighter ordering, spectator isolation, suspend /
resume / expiry, lifecycle cleanup, stale replacement callbacks and the real quest summon /
death / key progression. A real hit-queue test forces a successful roll and verifies a
protected 15-damage pickaxe attack removes 10 HP.


Additional regressions cover stationary key behavior, gradual/directional crane swings, target
retention through the engine's real combat loop, immediate attacks after the intro before the
player retaliates, unserved rails, facing and clean reappearance. Actual hazard damage is checked
through HitQueue and PlayerSession's outgoing own-player hitsplat. Player hitsplats were also
visually verified in the browser.

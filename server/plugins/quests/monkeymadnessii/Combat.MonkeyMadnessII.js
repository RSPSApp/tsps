// Chapter V follows the Wiki where the author's private brazier rematches disagree.
// See docs/quests/monkey-madness-ii/README.md for the sources and remaining estimates.
const CameraShake = require("../../interface/CameraShake.plugin");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const ATTACK_SPEED = 6;
// With half protection, 42 gives the guide's room-two ceiling of 21.
const SECOND_ROOM_STAMP_MAX = 42;
const FINAL_MELEE_MAX = 66;
const FINAL_MAGIC_REACH = 11;
const SPECIAL_MAXIMUM = 44;
const PROTECTION_SHARE = 0.5;
const BLOCKED_TILE = 0x200100;

/** Room two beside the player: melee 1, stamp 2. Room three: as below (recorded frequencies). */
const ADJACENT_WITHOUT_SPELL = { melee: 1, stamp: 2 };
const ADJACENT_WITH_SPELL = { melee: 1, stamp: 2, spell: 1 };
const FINAL_ROOM_DISTANT = { stamp: 1, spell: 2 };

/** The spell's push or pull follows the style of most of the last 7 hits he took. */
const RECENT_HITS = 7;
const PUSH_TILES = 5;
/** A push from close in lands 6 tiles from him (recorded from 1 and 2 tiles away). */
const PUSH_LANDING_DISTANCE = 6;

const ANIM = { melee: 4666, stamp: 7183, spell: 7176, reset: -1 };
const PLAYER_ANIM = { knockdown: 7210, rockfall: 7212, levitate: 7208, blown: 368, getUp: 785 };
const GRAPHIC = { meleeImpact: 95, splash: 137, rockfall: 60 };
const SOUND = { meleeImpact: 446, stone: 860, rumble: 1464, spellCast: 3537, spellMove: 1629, land: 2455 };
const MELEE_DELAY_CYCLES = 20;
const SPELL_DELAY_CYCLES = 15;
const ROCKFALL_CYCLES_PER_TILE = 6;
const ROCKFALL_HEIGHT = 96;
const STAMP_SPLASH_DELAY = 40;
const SPELL_SPLASH_DELAY = 30;
const SPELL_SPLASH_HEIGHT = 180;
const MELEE_IMPACT_HEIGHT = 160;
const SIDESTEP_CYCLES = 30;
const MOVE_CYCLES_PER_TILE = 6;
const CAMERA_SHAKE = [4, 4, 0, 1];
const CAMERA_STILL = [4, 0, 0, 0];
/** The spell's screen glow: screenfilter (257) in the atmosphere slot, scripts 3128 and 3129. */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const SCREEN_FILTER = 257;
const GLOW_START_SCRIPT = 3128;
const GLOW_END_SCRIPT = 3129;
const GLOW_ARGS = [32896, SCREEN_FILTER << 16, 0, 60, 255, 0];
const HIT_DELAY = { melee: 1, stamp: 2, spell: 5 };
const SPELL_TICKS = { sidestep: 1, move: 2, land: 3, still: 4, end: 5 };

function attach(api, { lifecycle, contains, sceneFor }) {
  const { Animation, CombatMethod, CombatType, Graphic, Location, MeleeCombatMethod,
    RangedCombatMethod, PendingHit, RegionManager, Task, TaskManager } = api.core;
  const attacks = new WeakMap();
  const recentHits = new WeakMap();
  const ranged = new RangedCombatMethod();

  function later(ticks, action) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, undefined, false); }
      execute() { this.stop(); action(); }
    })());
  }

  function footprint(boss) {
    const at = boss.getLocation(), size = boss.getSize();
    return { minX: at.getX(), minY: at.getY(), maxX: at.getX() + size - 1, maxY: at.getY() + size - 1 };
  }

  function distance(boss, player) {
    const box = footprint(boss), p = player.getLocation ? player.getLocation() : player;
    return Math.max(0, box.minX - p.getX(), p.getX() - box.maxX, box.minY - p.getY(), p.getY() - box.maxY);
  }

  function live(state, target) {
    return !!state && state.active && lifecycle.forBoss(state.boss) === state
      && target === state.player && target.isRegistered() && target.getHitpoints() > 0
      && contains(state) && !state.deferredLethal && !state.finalDeath;
  }

  function pick(weights) {
    const entries = Object.entries(weights);
    let roll = Math.random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [style, weight] of entries) {
      roll -= weight;
      if (roll < 0) return style;
    }
    return entries[entries.length - 1][0];
  }

  function shake(player) {
    CameraShake.send(player.getPacketSender(), "combat", ...CAMERA_SHAKE);
    later(1, () => player.isRegistered() && CameraShake.send(player.getPacketSender(), "combat", ...CAMERA_STILL));
  }

  function openTile(scene, tile) {
    return scene.contains(tile) && (scene.getClip(tile) & BLOCKED_TILE) === 0;
  }

  /** Straight steps from `from`, at most `tiles`, stopping before a wall. */
  function slide(scene, from, dx, dy, tiles) {
    let tile = from;
    for (let step = 0; step < tiles; step++) {
      const next = tile.transform(dx, dy);
      if (!openTile(scene, next) || !RegionManager.canMovestart(tile, next, 1, 1, scene)) break;
      tile = next;
    }
    return tile;
  }

  /** Line up a pull with the nearest edge of his footprint. Walls stop either move. */
  function displacement(scene, boss, player, pushDistance) {
    const box = footprint(boss), at = player.getLocation();
    const gapX = at.getX() < box.minX ? box.minX - at.getX() : at.getX() > box.maxX ? at.getX() - box.maxX : 0;
    const gapY = at.getY() < box.minY ? box.minY - at.getY() : at.getY() > box.maxY ? at.getY() - box.maxY : 0;
    const alongX = gapX >= gapY;
    const gap = alongX ? gapX : gapY;
    const away = alongX ? Math.sign(at.getX() - box.minX) || 1 : Math.sign(at.getY() - box.minY) || 1;
    const [dx, dy] = alongX ? [away, 0] : [0, away];
    if (pushDistance) {
      const tiles = pushDistance - gap;
      return { sidestep: null, landing: slide(scene, at, dx, dy, tiles) };
    }
    const lined = alongX
      ? new Location(at.getX(), Math.max(box.minY, Math.min(box.maxY, at.getY())), at.getZ())
      : new Location(Math.max(box.minX, Math.min(box.maxX, at.getX())), at.getY(), at.getZ());
    const offset = alongX ? lined.getY() - at.getY() : lined.getX() - at.getX();
    const start = slide(scene, at, alongX ? 0 : Math.sign(offset), alongX ? Math.sign(offset) : 0, Math.abs(offset));
    return { sidestep: start.equals(at) ? null : start, landing: slide(scene, start, -dx, -dy, gap - 1) };
  }

  function recordHit(boss, melee) {
    const hits = recentHits.get(boss) ?? [];
    hits.push(melee);
    if (hits.length > RECENT_HITS) hits.shift();
    recentHits.set(boss, hits);
  }

  function pushes(boss) {
    const hits = recentHits.get(boss) ?? [];
    return hits.filter(Boolean).length * 2 > hits.length;
  }

  /** His tile nearest the player, where the stamp's splash goes; then each tile to the player's. */
  function rockLine(boss, player) {
    const box = footprint(boss), to = player.getLocation();
    const origin = new Location(Math.max(box.minX, Math.min(box.maxX, to.getX())),
      Math.max(box.minY, Math.min(box.maxY, to.getY())), to.getZ());
    const dx = to.getX() - origin.getX(), dy = to.getY() - origin.getY();
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    const tiles = [];
    for (let i = 1; i <= steps; i++) {
      tiles.push(new Location(origin.getX() + Math.trunc((dx * i) / steps), origin.getY() + Math.trunc((dy * i) / steps), to.getZ()));
    }
    return { origin, tiles };
  }

  function stamp(state, boss, player) {
    const { origin, tiles } = rockLine(boss, player);
    const sender = player.getPacketSender();
    sender.sendGlobalGraphic(Graphic.delayed(GRAPHIC.splash, STAMP_SPLASH_DELAY), origin);
    later(1, () => {
      if (!live(state, player)) return;
      tiles.forEach((tile, index) => sender.sendGlobalGraphic(
        Graphic.delayed(GRAPHIC.rockfall, ROCKFALL_CYCLES_PER_TILE * (index + 1), ROCKFALL_HEIGHT), tile));
      player.performAnimation(new Animation(PLAYER_ANIM.rockfall, ROCKFALL_CYCLES_PER_TILE * tiles.length));
      sender.sendSound(SOUND.stone, 1, 0);
      sender.sendSound(SOUND.rumble, 1, 0);
      shake(player);
    });
  }

  function meleeLands(state, player) {
    later(HIT_DELAY.melee, () => {
      if (!live(state, player)) return;
      player.performGraphic(Graphic.delayed(GRAPHIC.meleeImpact, MELEE_DELAY_CYCLES, MELEE_IMPACT_HEIGHT));
      player.performAnimation(new Animation(PLAYER_ANIM.knockdown, MELEE_DELAY_CYCLES));
      player.getPacketSender().sendSound(SOUND.meleeImpact, 1, 0);
      shake(player);
    });
  }

  function exactMove(from, to, cycles, facing) {
    return [
      { move: [to.getX(), to.getY()], from: [from.getX(), from.getY()], speed: [0, cycles], dir: facing, ticks: 0 },
      { tele: [to.getX(), to.getY()], preserveForceMovement: true },
    ];
  }

  function facingBoss(boss, tile) {
    const box = footprint(boss);
    if (tile.getY() > box.maxY) return "south";
    if (tile.getY() < box.minY) return "north";
    return tile.getX() > box.maxX ? "west" : "east";
  }

  /** The spell: cast now, the player moved on ticks 1-2 and down on 3, held until the hit on 5. */
  function spell(state, boss, player) {
    const scene = sceneFor(player);
    if (!scene) return;
    const gap = distance(boss, player);
    const throwDistance = gap < PUSH_LANDING_DISTANCE ? PUSH_LANDING_DISTANCE : gap + PUSH_TILES;
    const { sidestep, landing } = displacement(scene, boss, player, pushes(boss) ? throwDistance : 0);
    const sender = player.getPacketSender();
    player.getCombat().reset();
    player.getCombat().holdFullStall(false);
    player.performAnimation(new Animation(PLAYER_ANIM.levitate, SPELL_DELAY_CYCLES));
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, SCREEN_FILTER, 1, {
      postScripts: [{ scriptId: GLOW_START_SCRIPT, args: GLOW_ARGS }],
    });
    sender.sendSound(SOUND.spellCast, 1, 0);
    const start = player.getLocation().clone();
    const afterStep = sidestep ?? start;
    const splash = () => sender.sendGlobalGraphic(Graphic.delayed(GRAPHIC.splash, SPELL_SPLASH_DELAY, SPELL_SPLASH_HEIGHT), afterStep);
    const steps = [{ wait: SPELL_TICKS.sidestep }];
    if (sidestep) steps.push(...exactMove(start, sidestep, SIDESTEP_CYCLES, facingBoss(boss, sidestep)));
    steps.push({ run: () => { splash(); sender.sendSound(SOUND.spellMove, 1, 0); } });
    steps.push({ wait: SPELL_TICKS.move - SPELL_TICKS.sidestep });
    if (!landing.equals(afterStep)) {
      const tiles = Math.max(Math.abs(landing.getX() - afterStep.getX()), Math.abs(landing.getY() - afterStep.getY()));
      steps.push(...exactMove(afterStep, landing, MOVE_CYCLES_PER_TILE * tiles, facingBoss(boss, landing)));
    }
    steps.push({ anim: PLAYER_ANIM.blown });
    steps.push({ run: () => live(state, player) && boss.performAnimation(new Animation(ANIM.spell)) });
    steps.push({ wait: SPELL_TICKS.land - SPELL_TICKS.move });
    steps.push({ anim: PLAYER_ANIM.getUp });
    steps.push({ run: () => {
      sender.sendSound(SOUND.land, 1, 0);
      CameraShake.send(sender, "combat", ...CAMERA_SHAKE);
      sender.sendClientScript(GLOW_END_SCRIPT, ...GLOW_ARGS);
    } });
    steps.push({ wait: SPELL_TICKS.still - SPELL_TICKS.land });
    steps.push({ run: () => {
      CameraShake.send(sender, "combat", ...CAMERA_STILL);
      if (live(state, player)) boss.performAnimation(new Animation(ANIM.reset));
    } });
    steps.push({ wait: SPELL_TICKS.end - SPELL_TICKS.still });
    ObstacleRunner.run({ player }, steps, {
      busyVarbit: true,
      keepAnimation: true,
      onFinish: () => {
        player.getCombat().releaseFullStall();
        if (player.isRegistered()) sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
        // Placement can clear his target. Reacquire it without resetting the attack timer.
        if (live(state, player) && boss.isRegistered() && boss.getCombat().getTarget() !== player) {
          boss.getCombat().attack(player);
        }
      },
    });
  }

  class GloughCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.state = lifecycle.forBoss(npc);
      this.fallback = this.state ? null : new MeleeCombatMethod();
      this.phase = this.state?.phase ?? 0;
      const adjacent = this.state && distance(npc, this.state.player) <= 1;
      if (!this.state || this.phase === 0) this.action = "melee";
      else if (!adjacent) this.action = this.phase === 1 ? "stamp" : pick(FINAL_ROOM_DISTANT);
      else this.action = pick(this.phase === 2 && this.state.damagedSinceSpell ? ADJACENT_WITH_SPELL : ADJACENT_WITHOUT_SPELL);
    }
    type() {
      if (this.action === "stamp") return CombatType.RANGED;
      return this.action === "spell" ? CombatType.MAGIC : CombatType.MELEE;
    }
    attackSpeed(npc) {
      return this.fallback ? this.fallback.attackSpeed(npc) : ATTACK_SPEED;
    }
    attackDistance(npc) {
      if (this.fallback) return this.fallback.attackDistance(npc);
      if (this.action === "melee") return 1;
      return this.phase === 2 ? FINAL_MAGIC_REACH : ranged.attackDistance(npc);
    }
    /** The knockdown, the rockfall and the spell are the player's own animations (as recorded). */
    playsBlockAnimation() {
      return !!this.fallback;
    }
    canPursue(npc, target) {
      if (this.fallback) return this.fallback.canPursue(npc, target);
      return live(this.state, target) && this.state.pendingPhase === null
        && (this.phase !== 2 || distance(npc, target) <= FINAL_MAGIC_REACH);
    }
    canAttack(npc, target) {
      if (this.fallback) return this.fallback.canAttack(npc, target);
      return live(this.state, target) && this.state.phase === this.phase && this.state.pendingPhase === null
        && !ObstacleRunner.isBusy(target);
    }
    start(npc, target) {
      if (this.fallback) return this.fallback.start(npc, target);
      if (this.action === "melee") {
        npc.performAnimation(new Animation(ANIM.melee, MELEE_DELAY_CYCLES));
        meleeLands(this.state, target);
      } else if (this.action === "stamp") {
        npc.performAnimation(new Animation(ANIM.stamp));
        stamp(this.state, npc, target);
      } else {
        npc.performAnimation(new Animation(ANIM.spell, SPELL_DELAY_CYCLES));
        this.state.damagedSinceSpell = false;
        spell(this.state, npc, target);
      }
    }
    hits(npc, target) {
      if (this.fallback) return this.fallback.hits(npc, target);
      if (!live(this.state, target) || this.state.phase !== this.phase) return [];
      let maximum = SPECIAL_MAXIMUM;
      if (this.action === "melee") maximum = this.phase === 2 ? FINAL_MELEE_MAX : null;
      else if (this.phase === 1) maximum = SECOND_ROOM_STAMP_MAX;
      const hit = new PendingHit(npc, target, this, {
        delay: HIT_DELAY[this.action], ordinary: true,
        ...(maximum === null ? {} : { damage: Math.floor(Math.random() * (maximum + 1)) }),
      });
      hit.setProtectionShare(PROTECTION_SHARE);
      attacks.set(hit, this.state);
      return [hit];
    }
    handleAfterHitEffects(hit) {
      if (this.fallback) return this.fallback.handleAfterHitEffects(hit);
      const player = hit.getTarget();
      if (this.phase !== 2 || this.action !== "melee" || !hit.getTotalDamage() || !live(this.state, player)) return;
      const scene = sceneFor(player);
      if (!scene) return;
      // Melee only knocks the player out of reach. The long throw belongs to the spell.
      const { landing } = displacement(scene, this.state.boss, player, 2);
      if (!landing.equals(player.getLocation())) {
        player.getMovementQueue().reset();
        player.moveTo(landing);
      }
    }
  }

  /** A hit from an attempt that has ended (a retreat, a death, the player gone) does nothing. */
  function incoming({ player, hit }) {
    if (!attacks.has(hit)) return;
    if (live(attacks.get(hit), player)) return;
    for (const splat of hit.getHits()) splat.cancel();
    hit.updateTotalDamage();
  }

  /** Every hit the player makes on him counts towards the spell's push or pull, misses too. */
  function taken({ npc, hit }) {
    const state = lifecycle.forBoss(npc);
    if (!state || hit.getAttacker?.() !== state.player) return;
    recordHit(npc, hit.getCombatType?.() === CombatType.MELEE);
  }

  function damageApplied({ target, hit }) {
    const state = lifecycle.forBoss(target);
    if (state && hit.getHealthLost() > 0) state.damagedSinceSpell = true;
  }

  api.registerNpcCombatMethodProvider(api.core.NpcIdentifiers.GLOUGH_4, GloughCombat, { singleton: false });
  api.onPlayerHitModify(incoming);
  api.onNpcHitModify(taken);
  api.onCustomEvent("combat:damage-applied", damageApplied);
}

module.exports = { attach };

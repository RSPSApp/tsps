/**
 * Tick-owned Chompy bait/birds. Mechanics: OSRS Wiki Bloated toad / Chompy bird. Timings and the
 * overhead lines are from the user's rev 242 Big Chompy Bird Hunting capture
 * (docs/quests/big-chompy-bird-hunting/README.md):
 * - a bird lands with chompy_update_fly_down and "Sqwirk!" (ticks 992, 1323);
 * - at its bait it says "Sqwark!" with sound 1453, two ticks later plays chompy_update_attack, two more and
 *   the bait says "!!Croak!!" as the bird says "Gobble!", and the next tick the bait is gone (ticks 1013-1018);
 * - a bird that is not killed flies off with chompy_update_fly_up (30 client cycles late) and "Rawk!" (1098);
 * - a bait bursts with chompy_toad_exploding (30 cycles late) and toad_burst (1457, range 5) (943, 1367).
 * The bait's own clock (its tries at 24, 49, 74 and 99 ticks, the burst at 99, the toad gone at 100) is from the README's
 * public recordings ("The bait").
 */
module.exports = function createChompyHunt(api, callbacks = {}) {
  const { Location, Animation, Graphic, HitDamage, HitMask, RegionManager, World, Task, TaskManager, CacheDefinitions, NpcIdentifiers, Sounds } = api.core;
  const ROLL_INTERVAL = 25;
  const BAIT_LIFETIME = 100;
  /** A bird left alone flies off 106 ticks after it landed (README, "A bird leaves"). */
  const BIRD_LIFETIME = 106;
  const CARCASS_LIFETIME = 200;
  const MIN_LANDING_DISTANCE = 3;
  const MAX_LANDING_DISTANCE = 10;
  /** From the bird reaching its bait: attack anim at +2, the bait's "!!Croak!!" at +4, the bait gone at +5. */
  const EAT_ATTACK_TICK = 2;
  const EAT_CROAK_TICK = 4;
  const EAT_DONE_TICK = 5;
  const SQUAWK_SOUND = 1453;
  const CROAK_SOUND = 1458;
  const BURST_SOUND = 1457;
  const BURST_SOUND_RANGE = 5;
  const EFFECT_DELAY = 30;
  /** A bird that finds its hunter this close backs off (README, "A bird backs away"); the odds are ours, one to six tiles is what it lists. */
  const SHY_DISTANCE = 2;
  const SHY_CHANCE = 0.75;
  const SHY_MAX_STEPS = 6;
  const SCREECH_SOUND = 1448;
  /** Shared engine flags: an NPC that never hits back, and one that keeps facing whom it was turned to. */
  const NO_RETALIATE_FLAG = "combat:no-retaliate";
  const KEEP_FACING_FLAG = "interaction:keep";
  /** Transcript:Big Chompy Bird Hunting, "standing next to the bloated toad when it explodes"; spam in the README's recordings. */
  const BURST_MESSAGE = "You're hit by bits of exploding toad!";
  /** The tick a bait is put down is its first: its 25th, 50th, 75th and 100th are 24, 49, 74 and 99 later. */
  const FIRST_AGE = 1;
  const LEAVING_FLAG = "chompy-hunt:leaving";
  const BLOCKED_LANDING = RegionManager.BLOCKED_MASK;
  const baits = new Map(), birds = new Map(), carcasses = new Map(), departures = new Map();
  /** Toads that burst this tick: they stay to be seen bursting (the graphic is 30 cycles late) and go on the next. */
  const burstToads = new Set();
  let task = null;
  /**
   * Burst hits still waiting in their owner's hit queue. Wiki (Bloated toad): the burst "cannot kill
   * players", so each is capped again as it lands: another hit can take hitpoints between the queue and
   * the impact (a pending hit lands ahead of queued damage on the owner's turn).
   */
  const bursts = new WeakSet();
  api.onCustomEvent("combat:damage-apply", ({ target, hit }) => {
    if (bursts.delete(hit)) hit.capTo(target.getHitpoints() - 1);
  });

  function sequence(name) {
    const id = CacheDefinitions.getSeqId(name);
    if (id == null) throw new Error("Missing Chompy sequence: " + name);
    const seq = CacheDefinitions.getSeq(id);
    const cycles = seq.frameLengths?.reduce((total, length) => total + length, 0)
      || Math.max(0, seq.skeletalEnd - seq.skeletalStart);
    return { id, ticks: Math.max(1, Math.ceil(cycles / 30)) };
  }
  const landing = sequence("chompy_update_fly_down"), leaving = sequence("chompy_update_fly_up");
  const eating = sequence("chompy_update_attack");
  const burstGraphic = CacheDefinitions.getSpotanimId("chompy_toad_exploding");
  if (burstGraphic == null) throw new Error("Missing Chompy toad burst graphic");

  function spawn(id, at, player, area) {
    if (area?.isDestroyed()) return null;
    // Owned (only the owner can attack or pluck) but world-visible: other hunters see them on live.
    const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player });
    if (!npc?.isRegistered()) {
      if (npc) api.removeNpc(npc);
      return null;
    }
    // spawnNpc does not inherit the owner's instance. Never use the owner's later location/area.
    if (area) area.add(npc);
    else npc.setArea(null);
    return npc;
  }

  function removeActor(npc) {
    npc.getPrivateArea()?.detach(npc);
    api.removeNpc(npc);
  }

  function occupied(at, area, nearby) {
    return nearby.some(entity => {
      const loc = entity.getLocation();
      return entity.isRegistered() && entity.getPrivateArea() === area && loc.getZ() === at.getZ()
        && at.getX() >= loc.getX() && at.getX() < loc.getX() + entity.getSize()
        && at.getY() >= loc.getY() && at.getY() < loc.getY() + entity.getSize();
    });
  }

  /**
   * The tiles around the bait a bird could walk from to reach it (#6281): a walk out from the bait within the
   * landing square, step by step through the collision, never onto water. Sea tiles off the Feldip coast are
   * not collision-blocked, only water overlays, so a blocked-mask check alone landed birds in the sea.
   */
  function walkableAround(bait) {
    const x0 = bait.at.getX(), y0 = bait.at.getY(), z = bait.at.getZ(), span = MAX_LANDING_DISTANCE * 2 + 1;
    const key = (x, y) => (x - x0 + MAX_LANDING_DISTANCE) * span + (y - y0 + MAX_LANDING_DISTANCE);
    const seen = new Set([key(x0, y0)]), queue = [[x0, y0]], reached = [];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      reached.push([x, y]);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = x + dx, ny = y + dy;
          if ((dx === 0 && dy === 0) || Math.abs(nx - x0) > MAX_LANDING_DISTANCE || Math.abs(ny - y0) > MAX_LANDING_DISTANCE) continue;
          const k = key(nx, ny);
          if (seen.has(k)) continue;
          if (!RegionManager.getRegion(nx, ny) || RegionManager.isWater(new Location(nx, ny, z))) continue;
          if (!RegionManager.canMove(x, y, nx, ny, z, 1, 1, bait.area)) continue;
          seen.add(k);
          queue.push([nx, ny]);
        }
      }
    }
    return reached;
  }

  function landingTile(bait) {
    const possible = [];
    const nearby = [...World.getNpcsNear(bait.at, MAX_LANDING_DISTANCE * 2, bait.area),
      ...World.getPlayers()].filter(Boolean);
    for (const [x, y] of walkableAround(bait)) {
      if (Math.max(Math.abs(x - bait.at.getX()), Math.abs(y - bait.at.getY())) < MIN_LANDING_DISTANCE) continue;
      const at = new Location(x, y, bait.at.getZ());
      if ((RegionManager.getClipping(x, y, at.getZ(), bait.area) & BLOCKED_LANDING) !== 0) continue;
      if (!RegionManager.canProjectileAttackBounds(at, bait.at, 1, 1, 1, 1, bait.area) || occupied(at, bait.area, nearby)) continue;
      possible.push(at);
    }
    return possible.length ? possible[Math.floor(Math.random() * possible.length)] : null;
  }

  function doubleChance(player) {
    for (const [tier, chance] of [["elite", 1], ["medium", 0.5], ["easy", 0.25]]) {
      const request = { player, diary: "western", tier, claimed: false };
      api.emitCustomEvent("diary:is-reward-claimed", request);
      if (request.claimed === true) return chance;
    }
    return 0;
  }

  function land(bait, at) {
    const npc = at && spawn(NpcIdentifiers.CHOMPY_BIRD, at, bait.player, bait.area);
    if (!npc) return null;
    birds.set(npc, { npc, player: bait.player, area: bait.area, bait, age: 0, eating: -1 });
    // A chompy that is shot at never pecks back (README, "A bird backs away").
    npc.setFlag(NO_RETALIATE_FLAG);
    npc.performAnimation(new Animation(landing.id));
    npc.forceChat("Sqwirk!");
    return npc;
  }

  function attract(bait) {
    const first = land(bait, landingTile(bait));
    if (!first) return false;
    const arrived = [first];
    bait.attracted = true;
    const chance = doubleChance(bait.player);
    if (chance === 1 || (chance > 0 && Math.random() < chance)) {
      const second = land(bait, landingTile(bait));
      if (second) arrived.push(second);
    }
    for (const bird of arrived) callbacks.onAttracted?.({ player: bait.player, npc: bird, bait: bait.npc });
    return true;
  }

  function removeBait(bait, burst = false) {
    if (!baits.delete(bait.npc)) return;
    if (burst) burstToads.add(bait.npc);
    else removeActor(bait.npc);
    if (burst) {
      const player = bait.player;
      Sounds.playAreaSound({ soundId: BURST_SOUND, x: bait.at.getX(), y: bait.at.getY(), level: bait.at.getZ(),
        radius: BURST_SOUND_RANGE, source: bait.npc });
      if (player.isRegistered() && player.getPrivateArea() === bait.area && player.getLocation().isWithinDistance(bait.at, 16)) {
        player.getPacketSender().sendGraphic(new Graphic(burstGraphic, EFFECT_DELAY), bait.at);
        // The burst cannot kill: damage is clamped to leave the owner at 1 HP, and skipped at 1 HP; the
        // cap is applied again at impact (bursts).
        const damage = player.getLocation().isWithinDistance(bait.at, 1)
          ? Math.min(1 + Math.floor(Math.random() * 2), player.getHitpoints() - 1) : 0;
        if (damage >= 1) {
          const hit = new HitDamage(damage, HitMask.RED);
          bursts.add(hit);
          player.getCombat().getHitQueue().addPendingDamage([hit]);
          player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, BURST_MESSAGE);
        }
      }
    }
    callbacks.onBaitExpired?.({ player: bait.player, attracted: bait.attracted, eaten: bait.eaten === true,
      remaining: [...baits.values()].filter(other => other.player === bait.player).length });
  }

  function isEating(npc) { return birds.get(npc)?.eating >= 0; }
  function ownsBird(player, npc) { return birds.get(npc)?.player === player; }
  function removeBird(npc) { birds.delete(npc); }
  function ownsCarcass(player, npc) { return carcasses.get(npc)?.player === player; }
  function hasCarcass(player) { return [...carcasses.values()].some(corpse => corpse.player === player && corpse.npc.isRegistered()); }
  function forgetCarcass(npc) { carcasses.delete(npc); }
  /** `npc` is the killed bird itself, now its carcass (the death's remains keep it in the world). */
  function trackCarcass(npc, player) {
    carcasses.set(npc, { npc, player, area: npc.getPrivateArea(), age: 0 });
    ensureTask();
  }

  function leave(bird) {
    birds.delete(bird.npc);
    bird.npc.setFlag(LEAVING_FLAG);
    bird.npc.getMovementQueue().reset();
    bird.npc.getCombat().reset();
    stopFacing(bird);
    bird.npc.performAnimation(new Animation(leaving.id, EFFECT_DELAY));
    bird.npc.forceChat("Rawk!");
    departures.set(bird.npc, { npc: bird.npc, player: bird.player, area: bird.area, age: 0 });
    callbacks.onBirdLeft?.({ player: bird.player, npc: bird.npc });
  }

  /** A bird backing off faces its hunter until it turns back to its bait (README, "A bird backs away"). */
  function faceHunter({ npc, player }) {
    npc.setFlag(KEEP_FACING_FLAG);
    npc.setMobileInteraction(player);
  }
  function stopFacing({ npc }) {
    npc.removeFlag(KEEP_FACING_FLAG);
    npc.setMobileInteraction(null);
  }

  /** The first tile up to `steps` straight away from the hunter that the bird can walk to, or null. */
  function awayFrom(bird, steps) {
    const at = bird.npc.getLocation(), from = bird.player.getLocation(), z = at.getZ();
    const dx = Math.sign(at.getX() - from.getX()), dy = Math.sign(at.getY() - from.getY());
    let x = at.getX(), y = at.getY();
    for (let i = 0; i < steps; i++) {
      if (!RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, bird.area) || RegionManager.isWater(new Location(x + dx, y + dy, z))) break;
      x += dx;
      y += dy;
    }
    return x === at.getX() && y === at.getY() ? null : { x, y };
  }

  /**
   * The first time a bird comes within two tiles of its hunter it mostly stops with "Screech!", walks away from them the
   * next tick and then goes back to its bait. True while it does.
   */
  function shies(bird) {
    const { npc, player } = bird;
    if (bird.shy === undefined) {
      if (player.getPrivateArea() !== bird.area || !player.getLocation().isWithinDistance(npc.getLocation(), SHY_DISTANCE)) return false;
      bird.shy = Math.random() < SHY_CHANCE ? "stopped" : "over";
      if (bird.shy === "over") return false;
      npc.getMovementQueue().reset();
      faceHunter(bird);
      npc.forceChat("Screech!");
      player.getPacketSender().sendSound(SCREECH_SOUND);
      return true;
    }
    if (bird.shy === "stopped") {
      const to = awayFrom(bird, 1 + Math.floor(Math.random() * SHY_MAX_STEPS));
      bird.shy = to ? "leaving" : "over";
      if (to) {
        api.core.PathFinder.calculateWalkRoute(npc, to.x, to.y);
        faceHunter(bird);
      } else stopFacing(bird);
      return to !== null;
    }
    if (bird.shy === "leaving" && !npc.getMovementQueue().getDestination()) {
      bird.shy = "over";
      stopFacing(bird);
    }
    return bird.shy === "leaving";
  }

  /** The bird at its bait: "Sqwark!", the peck, the bait's "!!Croak!!" and "Gobble!", then the bait is gone. */
  function eat(bird) {
    const bait = bird.bait;
    if (bird.eating < 0) {
      bird.eating = 0;
      bird.npc.getMovementQueue().reset();
      bird.npc.setPositionToFace?.(bait.at);
      bird.npc.forceChat("Sqwark!");
      Sounds.playAreaSound({ soundId: SQUAWK_SOUND, x: bird.npc.getLocation().getX(), y: bird.npc.getLocation().getY(),
        level: bird.npc.getLocation().getZ(), radius: BURST_SOUND_RANGE, source: bird.npc });
      return;
    }
    // The bait burst or another bird ate it first: this one gives up.
    if (!baits.has(bait.npc)) {
      bird.eating = -1;
      return;
    }
    bird.eating++;
    if (bird.eating === EAT_ATTACK_TICK) bird.npc.performAnimation(new Animation(eating.id));
    else if (bird.eating === EAT_CROAK_TICK) {
      bait.npc.forceChat("!!Croak!!");
      Sounds.playAreaSound({ soundId: CROAK_SOUND, x: bait.at.getX(), y: bait.at.getY(), level: bait.at.getZ(),
        radius: BURST_SOUND_RANGE, source: bait.npc });
      bird.npc.forceChat("Gobble!");
    } else if (bird.eating >= EAT_DONE_TICK) {
      bait.eaten = true;
      removeBait(bait);
      bird.eating = -1;
    }
  }

  function tick() {
    for (const toad of burstToads) removeActor(toad);
    burstToads.clear();
    for (const departure of [...departures.values()]) {
      if (!departure.player.isRegistered() || departure.area?.isDestroyed() || ++departure.age >= leaving.ticks) {
        departures.delete(departure.npc);
        removeActor(departure.npc);
      }
    }
    for (const corpse of [...carcasses.values()]) {
      if (!corpse.player.isRegistered() || corpse.area?.isDestroyed() || !corpse.npc.isRegistered() || ++corpse.age >= CARCASS_LIFETIME) {
        carcasses.delete(corpse.npc);
        removeActor(corpse.npc);
      }
    }
    // Existing birds first: a bird born on this tick starts at age zero.
    for (const bird of [...birds.values()]) {
      if (!bird.player.isRegistered() || bird.area?.isDestroyed() || !bird.npc.isRegistered()) {
        birds.delete(bird.npc);
        removeActor(bird.npc);
      } else if (bird.npc.getHitpoints() <= 0) {
        continue; // retain identity until the actual death hook transfers ownership
      } else if (++bird.age >= BIRD_LIFETIME) {
        leave(bird);
      } else if (bird.eating >= 0) {
        if (bird.npc.getCombat().getAttacker()) bird.eating = -1;
        else eat(bird);
      } else if (shies(bird)) {
        continue;
      } else if (bird.age >= landing.ticks && baits.has(bird.bait.npc) && !bird.npc.getCombat().getAttacker()) {
        if (bird.npc.getLocation().isWithinDistance(bird.bait.at, 1)) eat(bird);
        else if (!bird.npc.getMovementQueue().getDestination()) {
          api.core.PathFinder.calculateWalkRoute(bird.npc, bird.bait.at.getX(), bird.bait.at.getY());
        }
      }
    }
    for (const bait of [...baits.values()]) {
      if (!bait.player.isRegistered() || bait.area?.isDestroyed() || !bait.npc.isRegistered()) {
        removeBait(bait);
        continue;
      }
      bait.age++;
      // Fourth attempt precedes the age-100 burst, even if it succeeds.
      if (!bait.attracted && bait.age % ROLL_INTERVAL === 0 && Math.random() < 1 / 5) attract(bait);
      if (bait.age >= BAIT_LIFETIME) removeBait(bait, true);
    }
    if (baits.size + birds.size + carcasses.size + departures.size + burstToads.size === 0) {
      task.stop();
      task = null;
    }
  }

  class ChompyHuntTask extends Task { execute() { tick(); } }
  function ensureTask() {
    if (!task) {
      task = new ChompyHuntTask(1);
      TaskManager.submit(task);
    }
  }

  function place(player) {
    const at = player.getLocation().clone(), area = player.getPrivateArea();
    if (World.getNpcsNear(at, 1, area).some(npc => npc.getId() === NpcIdentifiers.BLOATED_TOAD && npc.getLocation().equals(at))) {
      player.sendMessage("There is a bloated toad already placed at this location.");
      return false;
    }
    const npc = spawn(NpcIdentifiers.BLOATED_TOAD, at, player, area);
    if (!npc) return false;
    baits.set(npc, { npc, at, area, player, age: FIRST_AGE, attracted: false });
    ensureTask();
    return true;
  }

  function cleanup(player) {
    for (const collection of [baits, birds, carcasses, departures]) {
      for (const [npc, state] of collection) {
        if (state.player === player) {
          collection.delete(npc);
          removeActor(npc);
        }
      }
    }
  }
  function shutdown() {
    for (const toad of burstToads) removeActor(toad);
    burstToads.clear();
    for (const collection of [baits, birds, carcasses, departures]) {
      for (const npc of collection.keys()) removeActor(npc);
      collection.clear();
    }
    task?.stop();
    task = null;
  }
  return { CARCASS_TICKS: CARCASS_LIFETIME, place, isEating, ownsBird, removeBird, ownsCarcass, hasCarcass, trackCarcass, forgetCarcass, cleanup, shutdown,
    isLeaving: npc => npc?.hasFlag?.(LEAVING_FLAG) === true };
};

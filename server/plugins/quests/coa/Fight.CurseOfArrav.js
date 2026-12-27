"use strict";

/**
 * Arrav's fight in the vault (The Curse of Arrav): coa_arrav_combat 14132, his flying axe, and the armoured zombies with
 * the venom they leave. Heart.CurseOfArrav places him and carries on once he is beaten.
 *
 * RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11159-11766, one fight fought with a crossbow and Protect from
 * Melee; what it leaves open is from the Wiki (Arrav, Strategies; Armoured zombie).
 * - He runs, two tiles a tick, and swings (seq 395, synth 2498) every five ticks from beside the player, the first time three
 *   ticks after he sets off. The hit comes on the same tick: 0-6 through Protect from Melee in some 50 swings, a fifth of
 *   his 30.
 * - After one to four swings (27 times: 6, 13, 6 and 2) the next is the axe instead: seq 11785, turned to the side the
 *   player is on, and he stays turned. Three ticks later it flies up to three tiles that way (projectile 3014, fewer where
 *   the arena ends), spins there and comes back to his hand (seq 11786) two, three or five ticks after for one, two or three
 *   tiles. He swings again four ticks after that.
 * - The axe hit twice, 20 and 23, through the prayer and on the tile the player had a tick before. Wiki: "up to 26 damage in
 *   both directions". Whoever is in its way back with nothing in hand catches it (Wiki, with the message's colour).
 * - The tick after he falls below 480 hitpoints a zombie rises in a corner of the arena, and every 35-44 ticks again; from
 *   240 on, one of each kind. They stand for four ticks, then walk to one tile after another and never attack.
 * - A zombie leaves a pool (55778) on every tile it has left, for 20 ticks. A pool under the player at the start of a tick
 *   hits for 3 or 4 and envenoms; four ticks in a row gave 3, 3, 4 and 4.
 *
 * Ours: the axe's roll (1-26, whatever the prayer), the damage of the caught axe (the same roll, on him), and how the pools
 * reach the Wiki's "maximum of 20 damage per tick if the player does not move" (one more a tick from the fifth on).
 */
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const NPC = { ARRAV: 14132, FALLEN: 14133, ZOMBIES: [14135, 14136] };
const MELEE = { seq: 395, sound: 2498, speed: 5, firstAfter: 3, protectedShare: 0.2 };
/** Swings before each throw, as often as the capture had them. */
const SWINGS = [1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4];
const AXE = {
  throwSeq: 11785, catchSeq: 11786, struckSeq: 11787, spotanim: 3014, lastSpin: 3015, height: 136,
  throwTicks: 3, reach: 3, backTicks: [0, 2, 3, 5], nextSwing: 4, maxHit: 26,
  withoutAxe: 50174, withAxe: 50175, struckSound: 9826,
  caught: "<col=229628>You catch the flying axe and embed it in Arrav's chest!</col>",
};
const ZOMBIES = {
  from: 480, twoFrom: 240, every: [35, 44], stand: 4, spawnSeq: 11797, spawnGraphic: 2863, drip: 3019, dripSlot: 5,
  sounds: [[9842, 0], [9865, 29]], soundRange: 15, deathSound: 3348, deathRange: 10, deathSeq: 5569,
  corners: [[3630, 4579], [3636, 4579], [3630, 4586], [3636, 4586]],
};
const POOL = { loc: 55778, ticks: 20, sound: 3308, soundRange: 4, hit: [3, 4], steady: 4, maxHit: 20, hurt: 2285, splat: 5, venom: [6, 2] };
/** The floor the zombies walk over. */
const ARENA = { minX: 3628, maxX: 3638, minY: 4579, maxY: 4586 };
/** Face angles by step: south 0, west 512, north 1024, east 1536. */
const ANGLES = new Map([["0,-1", 0], ["-1,0", 512], ["0,1", 1024], ["1,0", 1536]]);

const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const key = (x, y) => `${x},${y}`;

module.exports = function registerFight(api) {
  const { Animation, CombatFactory, CombatMethod, CombatType, Equipment, GameObject, Graphic, HitDamage, HitMask, Location, ObjectManager, PendingHit,
    RegionManager, World } = api.core;
  /** Arrav -> his fight. */
  const fights = new WeakMap();
  const now = () => World.getProcessCycle();

  class Fight {
    /** `scenes`: the QuestScenes `scene` plays in; `fallen()` runs on the tick after his hitpoints reach 0. */
    constructor(scenes, scene, arrav, fallen) {
      Object.assign(this, { scenes, scene, arrav, fallen, player: scene.owner });
      this.events = [];
      this.swings = pick(SWINGS);
      this.throwing = false;
      this.zombies = new Map();
      this.pools = new Map();
      this.nextZombies = null;
      this.poolTicks = 0;
      this.beaten = false;
      arrav.setMovementSteps(2);
      fights.set(arrav, this);
      api.emitCustomEvent("boss-hud:show", { player: this.player, npcId: NPC.ARRAV, current: arrav.getHitpoints(), maximum: arrav.getMaxHitpoints() });
      arrav.getCombat().attack(this.player);
      arrav.getCombat().setAttackDelay(MELEE.firstAfter);
      this.tick();
    }

    /** Runs with the scene's tasks: at the start of a tick, before anyone moves or attacks. */
    tick() {
      this.scenes.later(this.scene, 1, () => {
        if (this.stopped) return;
        const due = this.events.filter((event) => event.cycle <= now());
        this.events = this.events.filter((event) => event.cycle > now());
        for (const event of due) event.run();
        this.tickPools();
        for (const [zombie, state] of this.zombies) this.tickZombie(zombie, state);
        this.riseZombies();
        if (!this.beaten) {
          api.emitCustomEvent("boss-hud:update", { player: this.player, npcId: NPC.ARRAV, current: Math.max(0, this.arrav.getHitpoints()), maximum: this.arrav.getMaxHitpoints() });
          if (!this.throwing && this.arrav.getCombat().getTarget() !== this.player) this.arrav.getCombat().attack(this.player);
        }
        this.tick();
      });
    }

    at(ticks, run) {
      this.events.push({ cycle: now() + ticks, run });
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      this.events.length = 0;
      fights.delete(this.arrav);
      for (const { object } of this.pools.values()) ObjectManager.deregister(object, true);
      this.pools.clear();
      api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
    }

    // ---------------------------------------------------------------- the axe

    throwAxe() {
      const { arrav, player } = this;
      const from = arrav.getLocation(), to = player.getLocation();
      const dx = to.getX() - from.getX(), dy = to.getY() - from.getY();
      const step = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
      this.throwing = true;
      this.swings = pick(SWINGS);
      arrav.setFlag("combat:keep-facing");
      arrav.setMobileInteraction(null);
      arrav.setFaceAngle(ANGLES.get(key(...step)), false);
      arrav.getMovementQueue().reset().setBlockMovement(true);
      arrav.performAnimation(new Animation(AXE.throwSeq));
      const path = this.axePath(from, step);
      const back = AXE.throwTicks + AXE.backTicks[path.length];
      arrav.getCombat().setAttackDelay(back + AXE.nextSwing);
      this.at(AXE.throwTicks, () => this.releaseAxe(path));
      this.at(back, () => this.axeReturns(path));
      this.at(back + 1, () => this.axeInHand());
    }

    /** The tiles the axe flies over, up to three, as far as the arena goes. */
    axePath(from, [dx, dy]) {
      const path = [];
      let x = from.getX(), y = from.getY();
      while (path.length < AXE.reach && RegionManager.canMove(x, y, x + dx, y + dy, from.getZ(), 1, 1, this.scene.area)) {
        x += dx;
        y += dy;
        path.push(new Location(x, y, from.getZ()));
      }
      // The player is beside him, so there is always a first tile.
      if (path.length === 0) path.push(new Location(x + dx, y + dy, from.getZ()));
      return path;
    }

    inPath(path) {
      const at = this.player.getLocation();
      return this.player.getHitpoints() > 0 && path.some((tile) => tile.equals(at));
    }

    releaseAxe(path) {
      if (this.beaten) return;
      const { arrav } = this, target = path.at(-1);
      arrav.setModelCustomisation([{ slot: 0, modelId: AXE.withoutAxe }]);
      this.flyAxe(arrav.getLocation(), target, 30, 64, null, arrav);
      const spins = AXE.backTicks[path.length] - 1;
      for (let tick = 1; tick <= spins; tick++) {
        this.at(tick, () => this.player.getPacketSender().sendGraphic(Graphic.atHeight(tick < spins ? AXE.spotanim : AXE.lastSpin, AXE.height), target));
      }
      if (this.inPath(path)) this.axeHits();
    }

    axeReturns(path) {
      if (this.beaten) return;
      const { arrav, player } = this, target = path.at(-1);
      // As captured, three copies at once.
      for (let copy = 0; copy < 3; copy++) this.flyAxe(target, arrav.getLocation(), 20, 0, arrav, null);
      if (this.inPath(path)) {
        if (player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId() > 0) this.axeHits();
        else return this.axeCaught();
      }
      arrav.performAnimation(new Animation(AXE.catchSeq));
    }

    axeInHand() {
      const { arrav } = this;
      this.throwing = false;
      if (this.beaten) return;
      arrav.setModelCustomisation([{ slot: 0, modelId: AXE.withAxe }]);
      arrav.removeFlag("combat:keep-facing");
      arrav.setFaceAngle(null);
      arrav.getMovementQueue().setBlockMovement(false);
      arrav.getCombat().attack(this.player);
    }

    flyAxe(from, to, endCycle, progress, lockon, source) {
      this.player.getPacketSender().sendProjectile(from, to, 0, endCycle, AXE.spotanim, AXE.height / 4, AXE.height / 4, lockon, 0, 127, progress, source);
    }

    axeHits() {
      this.hurt(between(1, AXE.maxHit));
    }

    axeCaught() {
      const { arrav, player } = this;
      player.sendMessage(AXE.caught);
      player.getPacketSender().sendSoundEffect(AXE.struckSound, 1, 0, 255);
      arrav.performAnimation(new Animation(AXE.struckSeq));
      arrav.getCombat().getHitQueue().addPendingDamage([new HitDamage(between(1, AXE.maxHit), HitMask.RED)]);
    }

    /** Damage no prayer or armour takes off. */
    hurt(amount, splat = null, sound = null) {
      const { player } = this;
      const hit = new HitDamage(amount, HitMask.RED).markAttack().onApplied((taken) => {
        if (taken <= 0) return;
        if (sound === null) PlayerHitSounds.playOwnHurtSound(player);
        else player.getPacketSender().sendSoundEffect(sound, 1, 0, 255);
      });
      // The pools' venom splat: Block on Dinh's bulwark doesn't cut a pool of poison, nor does one set off a ring of life.
      if (splat !== null) hit.setSplatTypes(splat, splat).markMonsterHit(false).markStatusDamage();
      player.getCombat().getHitQueue().addPendingDamage([hit]);
    }

    // ---------------------------------------------------------------- the zombies and their venom

    riseZombies() {
      if (this.beaten) return;
      const left = this.arrav.getHitpoints();
      if (this.nextZombies === null) {
        if (left >= ZOMBIES.from) return;
      } else if (now() < this.nextZombies) return;
      this.nextZombies = now() + between(...ZOMBIES.every);
      const corners = [...ZOMBIES.corners];
      for (const id of left > ZOMBIES.twoFrom ? [pick(NPC.ZOMBIES)] : NPC.ZOMBIES) this.riseZombie(id, corners.splice(Math.floor(Math.random() * corners.length), 1)[0]);
    }

    riseZombie(id, corner) {
      const zombie = this.scenes.actor(this.scene, id, [...corner, 0]);
      if (!zombie) return;
      zombie.setFlag("movement:walk-through-entities");
      zombie.setFlag("combat:no-retaliate");
      zombie.performAnimation(new Animation(ZOMBIES.spawnSeq));
      zombie.performGraphic(new Graphic(ZOMBIES.spawnGraphic));
      const at = zombie.getLocation().clone();
      for (const [id, delay] of ZOMBIES.sounds) this.areaSound(id, at, ZOMBIES.soundRange, delay);
      this.zombies.set(zombie, { walksAt: now() + ZOMBIES.stand, at, goal: null });
      this.drip(zombie);
    }

    drip(zombie) {
      zombie.performGraphicInSlot(ZOMBIES.dripSlot, new Graphic(ZOMBIES.drip));
    }

    tickZombie(zombie, state) {
      if (!zombie.isRegistered()) return void this.zombies.delete(zombie);
      const at = zombie.getLocation(), moved = !at.equals(state.at);
      if (moved) {
        this.pour(state.at);
        state.at = at.clone();
      }
      if (zombie.getHitpoints() <= 0) return void zombie.getMovementQueue().reset();
      this.drip(zombie);
      if (now() < state.walksAt || this.beaten) return;
      // One that a wall or the pedestal stops goes somewhere else.
      if (state.goal && !at.equals(state.goal) && moved) return;
      if (!state.goal) this.pour(at);
      state.goal = this.randomTile();
      zombie.getMovementQueue().reset().addCheckpoint(state.goal);
    }

    randomTile() {
      for (let tries = 0; tries < 20; tries++) {
        const tile = this.scenes.tileFor(this.scene, [between(ARENA.minX, ARENA.maxX), between(ARENA.minY, ARENA.maxY), 0]);
        if (!RegionManager.blocked(tile, this.scene.area)) return tile;
      }
      return this.scenes.tileFor(this.scene, [...ZOMBIES.corners[0], 0]);
    }

    /** Venom on a tile a zombie has left; one that has some already keeps the time it had. */
    pour(tile) {
      const at = key(tile.getX(), tile.getY());
      if (this.pools.has(at)) return;
      const object = new GameObject(POOL.loc, tile.clone(), 10, between(0, 2), this.scene.area);
      ObjectManager.register(object, true);
      this.pools.set(at, { object, driesAt: now() + POOL.ticks });
      this.areaSound(POOL.sound, tile, POOL.soundRange);
    }

    tickPools() {
      for (const [at, pool] of this.pools) {
        if (now() < pool.driesAt) continue;
        ObjectManager.deregister(pool.object, true);
        this.pools.delete(at);
      }
      const { player } = this, here = player.getLocation();
      if (!this.pools.has(key(here.getX(), here.getY())) || player.getHitpoints() <= 0 || this.beaten) {
        this.poolTicks = 0;
        return;
      }
      this.poolTicks = this.stoodAt?.equals(here) ? this.poolTicks + 1 : 1;
      this.stoodAt = here.clone();
      this.hurt(Math.min(POOL.maxHit, between(...POOL.hit) + Math.max(0, this.poolTicks - POOL.steady)), POOL.splat, POOL.hurt);
      CombatFactory.poisonEntity(player, ...POOL.venom);
    }

    areaSound(id, at, range, delay = 0) {
      this.player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, delay, range);
    }

    // ---------------------------------------------------------------- the end

    /** His hitpoints are gone: he stands where he is, and the next tick is Heart.CurseOfArrav's. */
    fall() {
      if (this.beaten) return;
      this.beaten = true;
      const { arrav } = this;
      arrav.getCombat().reset(false);
      arrav.setUntargetable(true);
      arrav.setFlag("combat:keep-facing");
      arrav.getMovementQueue().reset().setBlockMovement(true);
      api.emitCustomEvent("boss-hud:update", { player: this.player, npcId: NPC.ARRAV, current: 0, maximum: arrav.getMaxHitpoints() });
      this.scenes.later(this.scene, 1, () => {
        arrav.setNpcTransformationId(NPC.FALLEN);
        arrav.setModelCustomisation(null);
        this.fallen();
      });
    }

    zombiesFall() {
      for (const zombie of this.zombies.keys()) {
        if (!zombie.isRegistered() || zombie.getHitpoints() <= 0) continue;
        zombie.setUntargetable(true);
        zombie.getMovementQueue().reset().setBlockMovement(true);
        zombie.performAnimation(new Animation(ZOMBIES.deathSeq));
        this.areaSound(ZOMBIES.deathSound, zombie.getLocation(), ZOMBIES.deathRange);
      }
    }
  }

  class ArravCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackSpeed() { return MELEE.speed; }
    attackDistance() { return 1; }
    playsOwnAttackSound() { return true; }
    start(arrav, target) {
      const fight = fights.get(arrav);
      this.threw = Boolean(fight && fight.swings === 0);
      if (this.threw) return void fight.throwAxe();
      if (fight) fight.swings--;
      arrav.performAnimation(new Animation(MELEE.seq));
      if (target.isPlayer?.()) target.getPacketSender().sendSoundEffect(MELEE.sound, 1, 0, 255);
    }
    hits(arrav, target) {
      if (this.threw) return [];
      const hit = new PendingHit(arrav, target, this, { delay: 0 });
      hit.setProtectionShare(MELEE.protectedShare);
      return [hit];
    }
  }

  function beforeDeath(event) {
    const fight = fights.get(event.npc);
    if (!fight) return;
    event.preventDeath = true;
    fight.fall();
  }

  api.registerNpcCombatMethodProvider([NPC.ARRAV], ArravCombat, { singleton: false });
  api.onNpcBeforeDeath(beforeDeath);

  return { start: (scenes, scene, arrav, fallen) => new Fight(scenes, scene, arrav, fallen), NPC };
};

module.exports._test = { NPC, MELEE, AXE, ZOMBIES, POOL, SWINGS };

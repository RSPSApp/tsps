// Run after `yarn build`: node --test tests/inferno.test.cjs
// Drives the Inferno plugin against a small fake engine, so it runs without the game cache.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Location } = require('../dist/game/model/Location');
const { Area } = require('../dist/game/model/areas/Area');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const { CombatType } = require('../dist/game/content/combat/CombatType');
const { NpcIdentifiers: Npcs } = require('../dist/util/NpcIdentifiers');
const { ItemIdentifiers: Items } = require('../dist/util/ItemIdentifiers');
const { ObjectIdentifiers: Objects } = require('../dist/util/ObjectIdentifiers');
const { waveAt, FINAL_WAVE } = require('../plugins/minigames/inferno/Waves.Inferno');

const HITPOINTS = {
  [Npcs.JAL_NIB]: 10, [Npcs.JAL_MEJRAH]: 25, [Npcs.JAL_AK]: 40, [Npcs.JAL_AKREK_MEJ]: 15,
  [Npcs.JAL_AKREK_XIL]: 15, [Npcs.JAL_AKREK_KET]: 15, [Npcs.JAL_IMKOT]: 75, [Npcs.JAL_XIL]: 125,
  [Npcs.JAL_ZEK]: 220, [Npcs.JALTOK_JAD]: 350, [Npcs.YT_HURKOT_2]: 90, [Npcs.JAL_XIL_2]: 125,
  [Npcs.JAL_ZEK_2]: 220, [Npcs.JALTOK_JAD_2]: 350, [Npcs.YT_HURKOT_3]: 90, [Npcs.TZKAL_ZUK]: 1200,
  [Npcs.COL_00FFFF_ANCESTRAL_GLYPH_COL]: 600, [Npcs.JAL_MEJJAK]: 75,
  [Npcs.COL_00FFFF_ROCKY_SUPPORT_COL]: 255, [Npcs.COL_00FFFF_ROCKY_SUPPORT_COL_2]: 255,
};
const SIZES = {
  [Npcs.JAL_MEJRAH]: 2, [Npcs.JAL_AK]: 3, [Npcs.JAL_IMKOT]: 4, [Npcs.JAL_XIL]: 3, [Npcs.JAL_ZEK]: 4,
  [Npcs.JALTOK_JAD]: 5, [Npcs.JALTOK_JAD_2]: 5, [Npcs.TZKAL_ZUK]: 7, [Npcs.COL_00FFFF_ANCESTRAL_GLYPH_COL]: 3,
  [Npcs.COL_00FFFF_ROCKY_SUPPORT_COL]: 3, [Npcs.COL_00FFFF_ROCKY_SUPPORT_COL_2]: 3,
};
const SUPPORT_VARBITS = { 30353: 5655, 30354: 5656, 30355: 5657 }; // varp 1573's first three bytes
const ENTRANCE_VARBIT = 5646;
// The fake Skill ids of the five combat stats, by the definition's stat slot (the order the bat's
// BAT_DRAINS rolls): the plugin reads the definition's stat through the slot.
const BAT_SLOTS = new Map([[0, 0], [2, 1], [1, 2], [4, 3], [6, 4]]);
const BAT_STATS = [10, 10, 10, 10, 10];
// The real multilocs: 257 entries, 30284 x64, 30285 x64, 30286 x64, 30287 x64, then the fallback -1.
const SUPPORT_TRANSFORMS = [
  ...Array(64).fill(30284), ...Array(64).fill(30285), ...Array(64).fill(30286), ...Array(64).fill(30287), -1,
];

function footprint(mob) {
  const tiles = [];
  for (let x = 0; x < mob.getSize(); x++) for (let y = 0; y < mob.getSize(); y++) tiles.push(mob.getLocation().transform(x, y));
  return tiles;
}

class FakeMob {
  constructor(location, hitpoints) {
    this.location = location;
    this.hitpoints = hitpoints;
    this.registered = true;
    this.animations = [];
    this.target = null;
    this.attackDelay = 0;
    const mob = this;
    this.combat = {
      attack(target) { mob.target = target; },
      getTarget: () => mob.target,
      reset() { mob.target = null; },
      clearInteraction() { mob.target = null; mob.attacksStopped = (mob.attacksStopped ?? 0) + 1; },
      setAttackDelay(ticks) { mob.attackDelay = ticks; },
      getLastAttack: () => ({ reset() {} }),
      getHitQueue: () => ({ addPendingDamage(hits) { for (const hit of hits) mob.hitpoints -= hit.damage; } }),
    };
    this.movement = {
      blocked: false, reset() {}, size: () => 0, generation: 0, setBlockMovement(value) { this.blocked = value; this.generation++; },
      getBlockMovementGeneration() { return this.generation; }, isMovementBlocked() { return this.blocked; },
      addSteps(to) { mob.walkingTo = { x: to.getX(), y: to.getY() }; },
    };
  }

  getLocation() { return this.location; }
  getHitpoints() { return this.hitpoints; }
  setHitpoints(value) { this.hitpoints = value; return this; }
  getCombat() { return this.combat; }
  getMovementQueue() { return this.movement; }
  isRegistered() { return this.registered; }
  calculateDistance(other) { return Location.calculateDistance(footprint(this), footprint(other)); }
  moveTo(location) { this.location = location.clone(); return this; }
  // A telejump moves it in view (NPC.telejump): the client snaps it onto the new tile.
  telejump(location) { this.telejumps = (this.telejumps ?? 0) + 1; return this.moveTo(location); }
  performAnimation(animation) {
    this.animations.push(animation.id);
    (this.animationDelays ??= []).push(animation.delay ?? 0);
  }
  performGraphic() {}
  setMobileInteraction(mobile) { this.interaction = mobile; return this; }
  setUntargetable(value) { this.untargetable = value; }
  setScriptedMovement(value) { this.scripted = value; }
  setHealthBar(bar) { this.healthBar = bar; }
}

class FakeNpc extends FakeMob {
  constructor(id, location) {
    super(location, HITPOINTS[id] ?? 10);
    this.id = id;
  }

  getId() { return this.id; }
  setScriptedMovement(value) { this.scripted = value; }
  setFlag(flag, enabled = true) {
    (this.flags ??= new Set());
    if (enabled) this.flags.add(flag); else this.flags.delete(flag);
    return this;
  }
  hasFlag(flag) { return this.flags?.has(flag) === true; }
  getSize() { return SIZES[this.id] ?? 1; }
  getDefinition() { return { getHitpoints: () => HITPOINTS[this.id] ?? 10 }; }
  setMaxHitpoints(value) { this.maxHitpoints = value; return this; }
  getMaxHitpoints() { return this.maxHitpoints ?? this.getDefinition().getHitpoints(); }
  heal(amount) { this.hitpoints = Math.min(this.getMaxHitpoints(), this.hitpoints + amount); }
  faceTile(location) { this.faced = { x: location.getX(), y: location.getY() }; return this; }
  getBaseAttackSpeed() { return this.attackSpeedTicks ?? 8; }
  getCurrentDefinition() { return { getHitpoints: () => HITPOINTS[this.id] ?? 10, getStats: () => BAT_STATS }; }
  getMaxLevel(skill) { return BAT_STATS[BAT_SLOTS.get(skill)] + (this.maxBoosts?.get(skill) ?? 0); }
  getCurrentLevel(skill) { return this.statLevels?.get(skill) ?? this.getMaxLevel(skill); }
  setCurrentLevels(skill, level) { (this.statLevels ??= new Map()).set(skill, level); return this; }
  setMaxLevelBoost(skill, amount) { (this.maxBoosts ??= new Map()).set(skill, amount); (this.boosts ??= []).push([skill, amount]); return this; }
  isNpc() { return true; }
  isPlayer() { return false; }
}

class FakePlayer extends FakeMob {
  constructor(attributes = {}) {
    super(new Location(2495, 5111, 0), 99);
    this.attributes = new Map(Object.entries(attributes));
    this.messages = [];
    this.dialogues = [];
    this.varbits = new Map();
    this.items = new Map();
    this.cape = -1;
    this.runEnergy = 100;
    const player = this;
    const mounts = new Map();
    this.packets = {
      getBusyWrites: () => 0, isBusyModal: () => false, minimapWrites: 0, getMinimapStateWrites() { return this.minimapWrites; },
      getSubInterfaceAt: target => mounts.get(target),
      sendVarbit(id, value) { if (id === 6719) this.minimapWrites++; player.varbits.set(id, value); return this; },
      sendRunEnergy() { return this; },
      sendObjectAnimation() { return this; },
      sendSound(id, volume, delay) { (player.sounds ??= []).push([world.cycle, id, delay]); return this; },
      sendSong(id) { (player.songs ??= []).push([world.cycle, id]); return this; },
      sendJingle(id) { (player.jingles ??= []).push([world.cycle, id]); return this; },
      sendCameraLookAt(x, y, height, motion) { (player.camera ??= []).push(['lookAt', world.cycle, x, y, height, motion]); return this; },
      sendCameraMoveTo(x, y, height, motion) { (player.camera ??= []).push(['moveTo', world.cycle, x, y, height, motion]); return this; },
      sendCameraUnlock(unlock) { (player.camera ??= []).push(['unlock', world.cycle, unlock]); return this; },
      sendCameraReset() { (player.camera ??= []).push(['reset', world.cycle]); return this; },
      sendAreaSound(id, x, y, level, loops, delay, radius) {
        (player.areaSounds ??= []).push([world.cycle, id, x, y, delay, radius]);
        return this;
      },
      sendGraphic(graphic, location) {
        (player.graphics ??= []).push([world.cycle, graphic.id, location.getX(), location.getY()]);
        return this;
      },
      sendGlobalGraphic() { return this; },
      sendSubInterface(target, id, type, options) {
        mounts.set(target, { groupId: id });
        if (target === ((162 << 16) | 568)) return this;
        player.overlay = id;
        if (options?.postScripts) (player.fadeArgs ??= []).push([world.cycle, options.postScripts[0].args]);
        return this;
      },
      sendInterfaceRemoval() { (player.removals ??= []).push(world.cycle); return this; },
      closeSubInterface(target) {
        mounts.delete(target);
        if (target === ((162 << 16) | 568)) return this.sendInterfaceRemoval();
        player.overlay = null;
        return this;
      },
      sendTypedMessage(chatType, message) { (player.typedMessages ??= []).push([world.cycle, chatType, message]); return this; },
      closeInterface(groupId) { if (groupId === 229) return this.closeSubInterface((162 << 16) | 568); (player.closedChatboxes ??= []).push([world.cycle, groupId]); return this; },
    };
    const held = new Map();
    this.inventory = {
      getSlotForItemId: id => player.items.get(id) ? id : -1,
      get(id) {
        if (!this.contains(id)) return;
        if (!held.has(id)) held.set(id, { getId: () => id, getAmount: () => 1 });
        return held.get(id);
      },
      deleteAtSlot(id) { held.delete(id); this.delete(id, 1); },
      isSlotFree: id => !held.has(id),
      contains: (id) => (player.items.get(id) ?? 0) > 0,
      adds(id, amount) { player.items.set(id, (player.items.get(id) ?? 0) + amount); },
      delete(id, amount) { player.items.set(id, (player.items.get(id) ?? 0) - amount); },
      getFreeSlots: () => 28,
    };
  }

  getSize() { return 1; }
  getAttribute(key) { return this.attributes.get(key); }
  setNpcViewDistance(distance) { this.npcViewDistance = distance; return this; }
  getNpcViewDistance() { return this.npcViewDistance ?? null; }
  getSkillManager() {
    const player = this;
    return {
      getCurrentLevel: (skill) => (player.levels ??= new Map([[skill, 99]])).get(skill) ?? 99,
      setCurrentLevel(skill, level) { (player.levels ??= new Map()).set(skill, level); return this; },
    };
  }
  setPositionToFace(location) { this.faced = location; return this; }
  setAttribute(key, value) { this.attributes.set(key, value); }
  sendMessage(message) { this.messages.push(message); }
  getPacketSender() { return this.packets; }
  getInterfaceId() { return -1; }
  getTeleportSerial() { return 0; }
  getTeleportStarts() { return 0; }
  getInterfaceOpens() { return 0; }
  getForceMovementGeneration() { return 0; }
  getInventory() { return this.inventory; }
  getEquipment() { return { get: () => ({ getId: () => this.cape }) }; }
  getDialogueManager() { return { startDialogues: (chain) => { this.dialogues.push(chain.lines); (this.chats ??= []).push(chain.entries); } }; }
  getRunEnergy() { return this.runEnergy; }
  setRunEnergy(value) { this.runEnergy = value; }
  getArea() { return this.area; }
  setArea(area) { this.area = area; }
  isNpc() { return false; }
  isPlayer() { return true; }
}

class FakeTask {
  constructor(delay) { this.delay = delay; }
  stop() { this.stopped = true; }
}

class FakeArea {
  constructor() { this.destroyed = false; this.members = new Set(); }
  enter(mob) { this.add(mob); }
  add(mob) { this.members.add(mob); mob.area = this; }
  leave(mob) { this.members.delete(mob); }
  destroy() { this.destroyed = true; }
  isDestroyed() { return this.destroyed; }
  getNpcs() { return [...this.members].filter((mob) => mob.isNpc?.() && mob.isRegistered?.() !== false); }
}

function createWorld() {
  const world = { cycle: 0, tasks: [], npcs: [], objects: new Set(), removedObjects: [], hits: [], projectiles: 0, sent: [], areaProjectiles: [], forceMoves: [], providers: new Map(), hooks: {}, random: 0, events: [], listeners: new Map() };
  const core = {
    World: { getProcessCycle: () => world.cycle },
    Location,
    Boundary: class {},
    PrivateArea: FakeArea,
    Misc: {
      getRandom: (max) => Math.min(max, world.randoms?.length ? world.randoms.shift() : world.random),
      randomInclusive: (min, max) => Math.min(max, Math.max(min, min + world.random)),
    },
    NpcIdentifiers: Npcs,
    ItemIdentifiers: Items,
    ObjectIdentifiers: Objects,
    CombatType,
    CombatMethod: class { attackSpeed(character) { return character.getBaseAttackSpeed?.() ?? 8; } },
    Skill: { ATTACK: 0, DEFENCE: 1, STRENGTH: 2, HITPOINTS: 3, RANGED: 4, PRAYER: 5, MAGIC: 6 },
    PendingHit: class {
      constructor(attacker, target, method, config) {
        Object.assign(this, { attacker, target, style: method.type(), rollAccuracy: config?.rollAccuracy ?? true, delay: typeof config === 'number' ? config : config?.delay ?? 0 });
        // One splat, as the engine builds it. What it lands for is the engine's own roll, which the
        // fake engine sets: one hitpoint, or `world.hitDamage` for a hit that missed.
        const splat = {
          damage: world.hitDamage ?? 1,
          observers: [],
          onApplied(observer) { this.observers.push(observer); return this; },
        };
        this.splats = [splat];
      }

      getHits() { return this.splats; }
      getTarget() { return this.target; }
      getProtectionType() { return this.style; }
      bypassesProtectionPrayer() { return false; }
      hasAppliedImpactProtection() { return this.protectionRead === true; }
      markImpactProtectionApplied() { this.protectionRead = true; }
    },
    // The hit queue applies a hit on its landing tick (its delay on from the tick it was queued), once
    // the attack that armed it is done - which is where `onApplied` hears what it took. The fake applies
    // it from `tick`, below.
    CombatFactory: { addPendingHit: (hit) => { hit.queuedAt = world.cycle; world.hits.push(hit); (world.queued ??= []).push(hit); } },
    PrayerHandler: {
      PROTECT_FROM_MAGIC: 16, PROTECT_FROM_MISSILES: 17,
      isActivated: (mob, prayer) => mob.prayers?.has(prayer) === true,
      isProtecting: (mob, type) => mob.prayers?.has({ [CombatType.MAGIC]: 16, [CombatType.RANGED]: 17 }[type]) === true,
    },
    Projectile: class {
      constructor(from, to, target, id, delay, speed, startHeight, endHeight) {
        Object.assign(this, { from, to, target, id, delay, speed, startHeight, endHeight });
      }
      static createProjectile(source, target, id, start, end, startHeight, endHeight) {
        const sent = { id, start, end, startHeight, endHeight, progress: 64, source, target };
        return {
          withProgress(progress) { sent.progress = progress; return this; },
          withAngle(angle) { sent.angle = angle; return this; },
          withSource(from) { sent.source = from; return this; },
          sendProjectile: () => { world.projectiles++; world.sent.push(sent); },
        };
      }
      static flightDistance(start, end) { return Math.max(Math.abs(start.getX() - end.getX()), Math.abs(start.getY() - end.getY())); }
      static arrivalCycles() { return world.arrivalCycles ?? 60; }
      static arrivalTicks() { return 2; }
      static centreOf(mob) { const offset = (mob.getSize() - 1) >> 1; return mob.getLocation().transform(offset, offset); }
      sendProjectile() { world.projectiles++; world.areaProjectiles.push(this); }
    },
    Task: FakeTask,
    ForceMovement: class {
      constructor(start, end, speed, reverseSpeed, direction, animation) { Object.assign(this, { start, end, speed, reverseSpeed, direction, animation }); }
    },
    ForceMovementTask: class {
      stop() {}
      constructor(player, delay, movement) { Object.assign(this, { player, delay, movement }); world.forceMoves.push(movement); }
      execute() { this.player.moveTo(this.movement.start.transform(this.movement.end.getX(), this.movement.end.getY(), 0)); }
    },
    StatementDialogue: { send(player, text, canContinue) {
      player.packets.sendSubInterface((162 << 16) | 568, 229);
      (player.boxes ??= []).push([world.cycle, text, canContinue]);
    } },
    ChatType: { GAME: 0, SPAM: 105 },
    Music: { MODE_VARP: 18, AREA_MODE: 0, SILENCE_TRACK: 147 },
    TaskManager: { submit: (task) => world.tasks.push({ task, remaining: task.delay }) },
    Animation: class { constructor(id, delay = 0) { Object.assign(this, { id, delay }); } },
    Graphic: class {
      constructor(id) { this.id = id; this.delay = 0; this.height = 0; }
      static delayed(id, delay, height = 0) { return Object.assign(new this(id), { delay, height }); }
      static atHeight(id, height, delay = 0) { return this.delayed(id, delay, height); }
    },
    HitDamage: class { constructor(damage) { this.damage = damage; } markAttack() { this.attack = true; return this; } },
    HitMask: { RED: 1, BLUE: 0 },
    GameObject: class { constructor(id, location, type, face) { Object.assign(this, { id, location, type, face }); } },
    ObjectManager: {
      register: (object) => world.objects.add(object),
      deregister: (object) => { world.objects.delete(object); world.removedObjects.push(object.id); },
    },
    CacheDefinitions: {
      getObject: (id) => {
        if (id >= 30353 && id <= 30355) return { transforms: SUPPORT_TRANSFORMS, transformVarbit: SUPPORT_VARBITS[id] };
        if (id === 30352) return { transforms: [30281, 30281, 30282], transformVarbit: ENTRANCE_VARBIT }; // as in the cache
        return { actions: id === 30282 ? ['Jump-in'] : [null] };
      },
    },
    NpcDefinition: { forId: (id) => ({ getHitpoints: () => HITPOINTS[id] ?? 10 }) },
    ItemDefinition: { forId: () => ({ isStackable: () => true }) },
    Item: class {},
    ItemOnGroundManager: { registerLocation() {} },
    RegionManager: { blocked: (at) => world.blockedTiles?.has(`${at.getX()},${at.getY()}`) === true },
    PathFinder: { calculateWalkRoute: (npc, x, y) => { npc.walkingTo = { x, y }; } },
    DialogueChainBuilder: class { constructor() { this.lines = []; this.entries = []; } add(entry) { if (entry.text) { this.lines.push(entry.text); this.entries.push(entry); } return this; } },
    NpcDialogue: class {
      constructor(index, npcId, text, speaker, expression) { Object.assign(this, { npcId, text, speaker, expression }); }
      // A line whose continue is held back (the cutscene's): sent outside any chain.
      sendHeld(player) { player.packets.sendSubInterface((162 << 16) | 568, 231); (player.heldLines ??= []).push([this.npcId, this.text, this.speaker, this.expression]); }
    },
    DoubleItemStatementDialogue: class {
      constructor(index, firstItemId, secondItemId, text) { Object.assign(this, { firstItemId, secondItemId, text }); }
    },
    EndDialogue: class {},
    Bank: { MAIN_INTERFACE_ID: 12 },
    MultiChatboxPrompt: { getPending: () => null, showPrompt(plugin, player, title, pairs, beforeSelect) { world.prompt = { title, pairs, beforeSelect }; return true; } },
    Equipment: { CAPE_SLOT: 1 },
  };
  const hook = (name) => (...args) => { (world.hooks[name] ??= []).push(args.at(-1)); };
  const api = {
    core,
    spawnNpc: ({ id, x, y }) => {
      const npc = new FakeNpc(id, new Location(x, y, 0));
      world.npcs.push(npc);
      return npc;
    },
    removeNpc: (npc) => { npc.registered = false; },
    registerNpcCombatMethodProvider: (ids, ctor) => { for (const id of [ids].flat()) world.providers.set(id, ctor); },
    persistAttribute: (key) => (world.persisted ??= []).push(key),
    sendMultiChatboxPrompt: (player, title, ...pairs) => { world.prompt = { title, pairs }; return true; },
    emitCustomEvent: (name, event) => {
      world.events.push(name);
      if (name === "pets:award") event.awarded = true;
      for (const listener of world.listeners.get(name) ?? []) listener(event);
      if (name === 'diary:tokkul' && world.eliteKaramja) event.amount *= 2;
    },
  };
  for (const name of ['onServerShutdown', 'onNpcDialogueCondition', 'onCustomEvent', 'onObjectFirstClick', 'onObjectSecondClick', 'onObjectRoute', 'onPlayerLogin', 'onPlayerLogout', 'onPlayerProcess',
    'onPlayerBeforeDeath', 'onPlayerDeath', 'onShouldDropItemsOnDeath', 'onCanTeleport', 'onCanAttack', 'onNpcBeforeDeath', 'onCombatHitResolved',
    'onPlayerDealtDamage', 'onNpcDeath', 'onNpcInteraction', 'onItemOnNpc', 'onCanLogout',
    'registerCommand']) {
    api[name] = hook(name);
  }
  return { world, api };
}

// One plugin load per file: its modules keep their state at module scope.
const { world, api } = createWorld();
require('../plugins/minigames/Inferno.plugin').register(api);
const run = require('../plugins/minigames/inferno/Run.Inferno');
const combatAchievements = require('../plugins/minigames/inferno/CombatAchievements.Inferno');
const entry = require('../plugins/minigames/inferno/Entry.Inferno');

// The engine's death (NPCDeathTask): the animation plays a tick after the killing blow and the body is
// removed two ticks later, so a wave's last creature is gone three ticks after its hitpoints ran out.
const deathAt = new Map();
function removeBodies() {
  for (const [npc, at] of deathAt) {
    if (world.cycle - at < 2) continue;
    npc.registered = false;
    deathAt.delete(npc);
  }
}

function tick(player, ticks = 1) {
  for (let count = 0; count < ticks; count++) {
    // The engine reads a queued hit's protection prayer once, in the player's turn of the tick it was
    // queued (after their clicks): the prayer as this tick ends.
    for (const hit of world.queued ?? []) if (!hit.hasAppliedImpactProtection?.()) hit.markImpactProtectionApplied?.();
    world.cycle++;
    // A body whose two death animations are up leaves the world before the run's tick runs.
    removeBodies();
    for (const scheduled of [...world.tasks]) {
      if (--scheduled.remaining > 0) continue;
      world.tasks.splice(world.tasks.indexOf(scheduled), 1);
      scheduled.task.execute();
    }
    // What lands this tick takes its hitpoints now, after the run's own tick armed it.
    for (const hit of [...(world.queued ?? [])]) {
      if (world.cycle < hit.queuedAt + (hit.delay ?? 0)) continue;
      world.queued.splice(world.queued.indexOf(hit), 1);
      for (const splat of hit.getHits?.() ?? []) for (const observer of splat.observers) observer(splat.damage);
    }
    run.processRun({ player });
    for (const npc of world.npcs) {
      if (npc.registered && npc.hitpoints <= 0 && !deathAt.has(npc)) deathAt.set(npc, world.cycle);
    }
  }
}

/** Ticks until the bodies of everything just killed are gone. */
const BODY_TICKS = 3;

const living = (id) => world.npcs.filter((npc) => npc.id === id && npc.registered && npc.hitpoints > 0);
const kill = (npc) => npc.setHitpoints(0);
const killWave = (session) => [...session.npcs].forEach(kill);

// A resumed run's first wave comes this many ticks after the login rebuilds it (Run.Inferno.js).
const RESUME_TICKS = 16;

/** A run saved between waves: the player logged in where they were saved, the arena's middle. */
function startAt(wave, attributes = {}, at = new Location(2270, 5344, 0)) {
  const player = new FakePlayer({ [run.ATTR_WAVE]: wave, ...attributes });
  player.moveTo(at);
  run.resumeRun({ player });
  return { player, session: run.sessionOf(player) };
}

test('a run saved by someone already out of the arena is dropped on login, not restarted where they stand', () => {
  const player = new FakePlayer({ [run.ATTR_WAVE]: 12, [run.ATTR_SUPPORTS]: [true, true, true] });
  player.moveTo(new Location(3222, 3218, 0)); // left by a route past canTeleport
  run.resumeRun({ player });
  assert.ok(!run.sessionOf(player), 'no run starts');
  assert.equal(player.getAttribute(run.ATTR_WAVE), null);
  assert.equal(player.getAttribute(run.ATTR_SUPPORTS), null);
  assert.equal(player.getLocation().getX(), 3222, 'and they are not pulled in');
});

test('a login back into a saved run skips the welcome screen; one outside the arena or without a run does not', () => {
  const skips = (wave, at) => {
    const player = new FakePlayer(wave === null ? {} : { [run.ATTR_WAVE]: wave });
    player.moveTo(at);
    const event = { player, skip: false };
    run.skipWelcomeScreen(event);
    return event.skip;
  };
  const arena = new Location(2271, 5353, 0); // live's resumed run logged back in here, straight into the arena
  assert.equal(skips(66, arena), true);
  assert.equal(skips(null, arena), false, 'no saved run: the login puts them outside, behind the welcome screen');
  assert.equal(skips(66, new Location(3222, 3218, 0)), false, 'a run saved by someone already out of the arena');
});

test('the wave table has 69 waves built from the tier rule', () => {
  assert.equal(FINAL_WAVE, 69);
  assert.deepEqual(waveAt(1), { nibblers: 3, monsters: ['bat'] });
  for (const wave of [3, 8, 17, 34]) assert.deepEqual(waveAt(wave), { nibblers: 6, monsters: [] });
  assert.deepEqual(waveAt(62), { nibblers: 3, monsters: ['bat', 'bat', 'blob', 'meleer', 'ranger', 'mager'] });
  assert.deepEqual(waveAt(66), { nibblers: 3, monsters: ['mager', 'mager'] });
  assert.deepEqual(waveAt(67).monsters, ['jad']);
  assert.deepEqual(waveAt(68).monsters, ['jad', 'jad', 'jad']);
  assert.deepEqual(waveAt(69).monsters, ['zuk']);
  assert.equal(waveAt(70), null);
});

test('an area can declare itself multi-combat outside the Wilderness', () => {
  class MultiArea extends Area { isMulti() { return true; } }
  class SingleArea extends Area {}
  const at = new Location(2271, 5343, 0);
  assert.equal(AreaManager.inMulti({ getArea: () => new MultiArea([]), getLocation: () => at }), true);
  assert.equal(AreaManager.inMulti({ getArea: () => new SingleArea([]), getLocation: () => at }), false);
  assert.equal(AreaManager.inMulti({ getArea: () => null, getLocation: () => at }), false);
});

test('every creature has a combat method', () => {
  for (const id of [Npcs.JAL_MEJRAH, Npcs.JAL_AK, Npcs.JAL_AKREK_MEJ, Npcs.JAL_AKREK_XIL, Npcs.JAL_AKREK_KET,
    Npcs.JAL_IMKOT, Npcs.JAL_XIL, Npcs.JAL_ZEK, Npcs.JALTOK_JAD, Npcs.JAL_XIL_2, Npcs.JAL_ZEK_2, Npcs.JALTOK_JAD_2]) {
    assert.ok(world.providers.has(id), `no combat method for ${id}`);
  }
});

test('a run raises three supports and opens with Jal-Nib on a support and a bat on the player', () => {
  const player = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  entry.jumpIn({ player });
  tick(player, 16); // the fall
  const session = run.sessionOf(player);
  assert.ok(session);
  assert.equal(session.supports.length, 3);
  assert.equal(player.varbits.get(SUPPORT_VARBITS[30353]), 0, 'a pristine support');
  assert.equal(player.npcViewDistance, 64, 'the arena is seen across, not 15 tiles of it');
  assert.equal(player.varbits.get(5653) ?? 0, 0, 'the Zuk overlay is not up yet');
  assert.equal(player.getLocation().getX(), 2270);
  tick(player, 21);
  assert.ok(player.messages.some((message) => message.includes('Wave: 1')));
  const nibblers = [...session.npcs].filter((npc) => npc.id === Npcs.JAL_NIB);
  assert.equal(nibblers.length, 3);
  assert.ok(nibblers.every((npc) => npc.target === session.supports[0].npc));
  const bat = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  assert.equal(bat.target, player);

  // The wave ends on the tick the last body is gone, not on the killing blow.
  killWave(session);
  tick(player);
  assert.equal(player.getAttribute(run.ATTR_WAVE), 1, 'a dying body still holds the wave');
  tick(player, BODY_TICKS - 1);
  assert.equal(player.getAttribute(run.ATTR_WAVE), 2);
  assert.ok(player.messages.includes('Wave completed!'), 'the completion message');
  assert.ok(player.jingles.some(([, id]) => id === 76), 'and its jingle');
  assert.deepEqual(player.getAttribute(run.ATTR_SUPPORTS), { west: 255, north: 255, south: 255 });
  tick(player, 6);
  assert.ok(player.messages.some((message) => message.includes('Wave: 2')), 'the next wave 6 ticks later');
  run.leave(player);
});

test('a damaged support draws a later stage, and collapses on whatever stands beside it', () => {
  const { player, session } = startAt(1);
  tick(player, RESUME_TICKS);
  const support = session.supports[0];
  support.npc.setHitpoints(100);
  tick(player);
  assert.equal(player.varbits.get(SUPPORT_VARBITS[support.objectId]), 155, 'damage taken, 255 - hitpoints');
  assert.equal(player.varbits.get(SUPPORT_VARBITS[30354]) ?? 0, 0, 'the other supports keep their own');

  assert.equal(support.npc.getMaxHitpoints(), 255, 'not the definition class default of 10');
  assert.equal(support.npc.hasFlag('combat:no-regen'), true, 'and it keeps the damage it has taken');

  const nibbler = [...session.npcs].find((npc) => npc.id === Npcs.JAL_NIB);
  nibbler.moveTo(support.npc.getLocation().transform(-1, 0));
  const bat = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  bat.moveTo(support.npc.getLocation().transform(3, 0));
  support.npc.setHitpoints(0);
  tick(player);
  assert.equal(session.supports.length, 2);
  assert.ok(!world.objects.has(support.object));
  assert.equal(support.npc.isRegistered(), false);
  assert.equal(nibbler.getHitpoints(), 0);
  assert.equal(bat.getHitpoints(), 13);
  tick(player);
  const others = [...session.npcs].filter((npc) => npc.id === Npcs.JAL_NIB && npc.getHitpoints() > 0);
  assert.ok(others.every((npc) => npc.target !== support.npc), 'the rest go for a standing support');
  run.leave(player);
});

test("the Jad wave's scripted collapse crushes what stands beside a pillar too", () => {
  const { player, session } = startAt(66);
  tick(player, RESUME_TICKS);
  player.setHitpoints(86);
  player.moveTo(session.supports[0].npc.getLocation().transform(-1, 0));
  // The wave's last creature dies: the wave completes and the three pillars come down with it.
  // Wave 66's magers revive a fallen creature, so it takes a few kills to empty the wave.
  for (let ticks = 0; ticks < 30 && session.supports.length > 0; ticks++) {
    killWave(session);
    tick(player);
  }
  assert.equal(session.supports.length, 0, 'all three come down');
  assert.equal(player.getHitpoints(), 43, 'the player pressed against one takes half, as a crushed pillar deals');
  run.leave(player);
});

test('fallen supports stay down when a run resumes', () => {
  const { player, session } = startAt(10, { [run.ATTR_SUPPORTS]: { west: 0, north: 40, south: 255 } });
  assert.deepEqual(session.supports.map((support) => support.key), ['north', 'south']);
  assert.equal(session.supports[0].npc.getHitpoints(), 40);
  run.leave(player);
});

test('a Jal-Ak splits into three blobs that hold the wave open', () => {
  const { player, session } = startAt(4);
  tick(player, RESUME_TICKS);
  const blob = [...session.npcs].find((npc) => npc.id === Npcs.JAL_AK);
  [...session.npcs].filter((npc) => npc !== blob).forEach(kill);
  kill(blob);
  tick(player, BODY_TICKS);
  const blobs = [...session.npcs].map((npc) => npc.id).sort();
  assert.deepEqual(blobs, [Npcs.JAL_AKREK_MEJ, Npcs.JAL_AKREK_XIL, Npcs.JAL_AKREK_KET].sort());
  assert.equal(player.getAttribute(run.ATTR_WAVE), 4);
  const trio = [...session.npcs].filter((npc) => npc.id !== blob.id);
  assert.equal(trio.length, 3);
  assert.ok(trio.every((npc) => npc.attackDelay === 3), 'they attack 3 ticks after the split');
  // Live's facing blocks are `facing player=(index=...)`: an entity facing, which the client turns
  // toward as the player moves (a per-tick tile facing read as choppy).
  assert.ok(trio.every((npc) => npc.interaction === player), 'facing the player');
  assert.ok(trio.every((npc) => npc.hasFlag('interaction:keep')), 'and held past the two-tile reach');
  killWave(session);
  tick(player, BODY_TICKS);
  assert.equal(player.getAttribute(run.ATTR_WAVE), 5);
  run.leave(player);
});

test('Jal-Zek raises a fallen creature once, at half health', () => {
  const { player, session } = startAt(36);
  tick(player, RESUME_TICKS);
  const bat = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  const mager = [...session.npcs].find((npc) => npc.id === Npcs.JAL_ZEK);
  kill(bat);
  tick(player, BODY_TICKS);
  assert.deepEqual(session.fallen, [Npcs.JAL_MEJRAH], "only this wave's dead can be raised");
  world.random = 1;
  assert.equal(run.tryRevive(mager), false, 'the roll can pass on it (Wiki: a 1/10 chance)');
  world.random = 0;
  assert.equal(run.tryRevive(mager), true);
  const revived = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  assert.equal(revived.getHitpoints(), 12, 'at half health, on the tick of the resurrect');
  assert.equal(revived.target, player);
  // Live files it under the chatbox's filter (inferno1 [3423], rsprox type=spam).
  assert.deepEqual(player.typedMessages.map(([, chatType, message]) => [chatType, message]),
    [[105, 'Jal-Zek uses his power to trigger the rebirth of a fallen foe.']], 'a filtered message');
  assert.ok(player.areaSounds.some(([, id, , , , radius]) => id === 1095 && radius === 10), 'zanik_resurrection');
  assert.equal(mager.animations.at(-1), 7611, 'the resurrect');
  assert.ok(mager.faced, 'and it faces the tile it raises on');
  assert.equal(mager.interaction, null, 'the entity facing let go: live sends the coord alone');
  const raisedAt = revived.getLocation();
  assert.ok(raisedAt.getX() >= 2271 && raisedAt.getX() <= 2276 && raisedAt.getY() >= 5343 && raisedAt.getY() <= 5346);
  assert.deepEqual(mager.faced, { x: raisedAt.getX(), y: raisedAt.getY() });
  kill(revived);
  tick(player, BODY_TICKS);
  assert.deepEqual(session.fallen, [], 'a raised creature that dies again is not raised again');
  run.leave(player);
});

test("a reviving Jal-Zek turns back to the player one tick before it attacks again", () => {
  const { player, session } = startAt(36);
  tick(player, RESUME_TICKS);
  const bat = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  const mager = [...session.npcs].find((npc) => npc.id === Npcs.JAL_ZEK);
  kill(bat);
  tick(player, BODY_TICKS);
  player.moveTo(new Location(2262, 5350, 0)); // clear of the revival band
  world.random = 0;
  const method = new (world.providers.get(Npcs.JAL_ZEK))();
  method.start(mager, player);
  assert.equal(mager.attackDelay, 8, 'the resume is one slow cycle out (Wiki)');
  assert.equal(method.playsOwnAttackSound(), true,
    'the engine does not add the captured attack sound to a revive (live sends none)');
  const corpse = mager.faced;
  assert.ok(corpse, 'the resurrect faces the tile it raises on');
  assert.equal(mager.hasFlag('combat:keep-facing'), true, 'and holds it through the skipped cycle');
  tick(player, 6);
  assert.deepEqual(mager.faced, corpse, 'still on the corpse with a tick to go');
  tick(player);
  // Live (inferno2 [146]-[154]): the resurrect faces the revival tile at [146], the player is
  // faced at [153] and the attack is [154] - one tick before the resume, not with it.
  assert.equal(mager.interaction, player, 'back to the player one tick before it attacks again');
  assert.equal(mager.hasFlag('combat:keep-facing'), false, 'the hold is gone by then');
  // And it keeps the player faced afterwards, like the AkRek trio: an entity facing, which the
  // client keeps turning toward as the player walks (the corpse tile is never touched again).
  player.moveTo(new Location(player.getLocation().getX() + 3, player.getLocation().getY(), 0));
  tick(player);
  assert.equal(mager.interaction, player, 'the facing follows the player through combat');
  // A plain attack is not a revive: the engine's captured attack sound plays with it.
  method.start(mager, player);
  assert.equal(method.playsOwnAttackSound(), false, 'an ordinary attack keeps the engine sound');
  run.leave(player);
});

test('a meleer digs 50 ticks into the wave and comes up with its north-east tile on the player', () => {
  const { player, session } = startAt(9);
  tick(player, RESUME_TICKS);
  const meleer = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT);
  // Wiki (Jal-ImKot): 50 ticks after the wave opens, not 15 after its last attack.
  tick(player, 49);
  assert.notEqual(meleer.untargetable, true, 'still up 49 ticks in');
  tick(player);
  assert.equal(meleer.untargetable, true);
  assert.ok(meleer.animations.includes(7600), 'the dig');
  assert.ok(player.areaSounds.some(([, id, , , , radius]) => id === 1641 && radius === 10), 'mole_burrow_down');
  tick(player, 3);
  const at = meleer.getLocation();
  assert.deepEqual([at.getX(), at.getY()],
    [player.getLocation().getX() - 3, player.getLocation().getY() - 3], 'its NE tile on the player');
  // Live brings it up three ticks after the dig with the rise animation and its sound on the very
  // tick it appears (inferno1 [2526], [5497], [5664], [7692]): the telejump keeps it in view, so
  // they ride the move instead of waiting a tick for it to be placed.
  assert.equal(meleer.telejumps, 1, 'it telejumps onto the rise tile');
  assert.equal(meleer.untargetable, false);
  assert.ok(meleer.animations.includes(7601), 'it rises on the third tick after the dig');
  assert.ok(player.areaSounds.some(([, id]) => id === 1644), 'mole_burrow_up');
  // The Wiki's six ticks count from the end of the 3-tick rise animation: live's first attack is
  // rise+9 on 16 of its 24 rises.
  assert.equal(meleer.attackDelay, 9, 'and waits 9 ticks from the rise before it attacks');
  // Live holds the rise tile through the rise animation: risen with its NE tile on the player,
  // the first step off that overlap is a walk 3-6 ticks after the rise (inferno1 [2526->2530],
  // [5497->5500]; blobs_meleers [766->770]), never on the rise tick.
  assert.equal(meleer.scripted, true, 'scripted movement holds the rise tile');
  tick(player, 2);
  assert.equal(meleer.scripted, true, 'held through the rise animation');
  tick(player);
  assert.equal(meleer.scripted, false, 'released on the third tick after the rise');
  run.leave(player);
});

test('a Jal-ImKot raised by a Jal-Zek starts its burrow clock over', () => {
  const { player, session } = startAt(42);
  tick(player, RESUME_TICKS);
  const meleer = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT);
  const mager = [...session.npcs].find((npc) => npc.id === Npcs.JAL_ZEK);
  kill(meleer);
  tick(player, BODY_TICKS);
  assert.deepEqual(session.fallen, [Npcs.JAL_IMKOT]);
  world.random = 1;
  assert.equal(run.tryRevive(mager), false, 'the roll can pass on it');
  world.random = 0;
  assert.equal(run.tryRevive(mager), true);
  const revived = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT && npc.__infernoRevived);
  assert.ok(revived, 'the meleer is back');
  // The four revived diggers of the recordings all dug 50 ticks after their revival: the wave they
  // died in opened long before, so the old deadline would have dug on the next tick.
  tick(player, 49);
  assert.notEqual(revived.untargetable, true, 'still up 49 ticks after its revival, fighting or not');
  tick(player);
  assert.equal(revived.untargetable, true);
  assert.ok(revived.animations.includes(7600), 'it digs on the 50th');
  run.leave(player);
});

test("a swing inside a meleer's first 30 ticks does not re-arm the dig clock", () => {
  const { player, session } = startAt(9);
  tick(player, RESUME_TICKS);
  const meleer = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT);
  tick(player, 10); // wave tick 20
  meleer.__infernoLastStrike = world.cycle; // its swing, 10 ticks after it appeared (the Wiki's guard)
  tick(player, 39);
  assert.notEqual(meleer.untargetable, true, 'still up 49 ticks in, the guarded swing not counting');
  tick(player); // wave tick 60: the plain +50
  assert.equal(meleer.untargetable, true, 'the guard keeps the opening dig on its +50');
  run.leave(player);
});

test('every swing past the first 30 ticks re-arms a meleer\'s dig clock, so one trading blows never goes down', () => {
  const { player, session } = startAt(9);
  tick(player, RESUME_TICKS);
  const meleer = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT);
  tick(player, 30); // wave tick 40, past the guard
  meleer.__infernoLastStrike = world.cycle; // a swing on the player
  tick(player, 25); // wave tick 65: 5 past the plain +50 deadline
  assert.notEqual(meleer.untargetable, true, 'a digger trading blows never goes down');
  tick(player, 15); // wave tick 80: the swing + 40 (world.random 0 rolls the minimum)
  assert.equal(meleer.untargetable, true, 'it digs 40-60 ticks after its last swing');
  assert.ok(meleer.animations.includes(7600), 'the dig');
  run.leave(player);
});

test('the Jad waves call healers at half health, then hand over to TzKal-Zuk', () => {
  const { player, session } = startAt(67);
  assert.equal(session.supports.length, 0);
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  assert.equal(jad.attackDelay, 4);
  jad.setHitpoints(170);
  tick(player);
  assert.equal(living(Npcs.YT_HURKOT_2).length, 5);
  kill(jad);
  tick(player, BODY_TICKS);
  assert.equal(living(Npcs.YT_HURKOT_2).length, 0);
  assert.equal(player.getAttribute(run.ATTR_WAVE), 68);
  tick(player, 6);
  const jads = [...session.npcs].filter((npc) => npc.id === Npcs.JALTOK_JAD);
  assert.deepEqual(jads.map((npc) => npc.attackDelay), [4, 7, 10]);
  assert.deepEqual(jads.map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]),
    [[2274, 5346], [2268, 5335], [2265, 5347]], 'the recorded order');
  assert.ok(jads.every((npc) => npc.__infernoAttackTicks === 9), 'each attacks every 9 ticks');
  killWave(session);
  tick(player, BODY_TICKS);
  assert.equal(player.getAttribute(run.ATTR_WAVE), 69);
  tick(player, 10);
  assert.ok(session.zuk, "wave 69's transition starts 10 ticks after wave 68 completes");
  run.leave(player);
});

test("a Jad's healers go with its body, not with the killing blow", () => {
  const { player, session } = startAt(67);
  world.random = 0;
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  jad.setHitpoints(170);
  tick(player);
  const healers = living(Npcs.YT_HURKOT_2);
  assert.equal(healers.length, 5);
  healers.forEach((healer) => healer.moveTo(jad.getLocation().transform(-1, 0)));
  kill(jad);
  // Live keeps them through the death animation and pulls them with the body: the Jad's `del`
  // and all of its healers' `del` go out on one tick, six ticks after the animation (inferno2
  // [411]/[417], [573]/[579], [752]/[758], [994]/[1000], [1641]/[1647]).
  tick(player);
  assert.equal(living(Npcs.YT_HURKOT_2).length, 5, 'still up on the death animation');
  assert.equal(jad.getHitpoints(), 0, 'and nothing is healed into the dying Jad');
  tick(player, BODY_TICKS);
  assert.equal(living(Npcs.YT_HURKOT_2).length, 0, 'pulled with the body');
  run.leave(player);
});

test('Inferno Yt-HurKot heal JalTok-Jad 15-24 every 4 ticks (Wiki)', () => {
  const { player, session } = startAt(67);
  world.random = 0;
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  jad.setHitpoints(170);
  tick(player);
  const healers = living(Npcs.YT_HURKOT_2);
  assert.equal(healers.length, 5);
  healers.forEach((healer) => healer.moveTo(jad.getLocation().transform(-1, 0)));
  const before = jad.getHitpoints();
  tick(player, 4);
  assert.equal(jad.getHitpoints() - before, 5 * 15, 'one heal each in 4 ticks, at least 15');
  world.random = 100;
  const top = jad.setHitpoints(100).getHitpoints();
  tick(player, 4);
  assert.equal(jad.getHitpoints() - top, 5 * 24, 'at most 24');
  world.random = 0;
  run.leave(player);
});

test('a Yt-HurKot drawn onto the player never heals its Jad again (running through Jad)', () => {
  const { player, session } = startAt(67);
  world.random = 0;
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  const earlier = new Set(world.npcs);
  jad.setHitpoints(170);
  tick(player);
  const healers = world.npcs.filter((npc) => npc.id === Npcs.YT_HURKOT_2 && !earlier.has(npc));
  assert.equal(healers.length, 5);
  healers.forEach((healer) => { healer.moveTo(jad.getLocation().transform(-1, 0)); healer.animations.length = 0; });
  const drawnOff = healers[0];
  drawnOff.getCombat().attack(player);
  const before = jad.setHitpoints(100).getHitpoints();
  tick(player, 8);
  assert.ok(jad.getHitpoints() > before, 'the healers left alone heal it');
  assert.ok(!drawnOff.animations.includes(2639), 'the drawn-off one never heals again, melee distance or not');
  assert.equal(drawnOff.__infernoDrawnOff, true);
  assert.ok(healers[1].animations.includes(2639), 'the others do');
  world.random = 0;
  run.leave(player);
});

test("a Jad's healers walk up beside it, never onto its model", () => {
  const { player, session } = startAt(67);
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  const earlier = new Set(world.npcs);
  jad.setHitpoints(170);
  tick(player);
  const healers = world.npcs.filter((npc) => npc.id === Npcs.YT_HURKOT_2 && !earlier.has(npc));
  assert.equal(healers.length, 5);
  // And their head is the Jad's from the spawn on, held past the engine's two-tile reach: live's
  // 166 healer facing blocks carry not one reset (inferno2), where a bare interaction went out on
  // the heal tick and was dropped a tick later (tsps7: 21 resets in 90 blocks).
  healers.forEach((healer) => {
    assert.equal(healer.interaction, jad, 'facing the Jad');
    assert.ok(healer.hasFlag('interaction:keep'), 'held past the two-tile reach');
    assert.equal(healer.faced, undefined, 'no tile facing');
  });
  // They are called on a ring around it and sent at the tile just past its body, not at its own
  // south-west tile (which the Fight Caves copy used, and which walked them onto it). Live keeps
  // them off it: none of the 566 healer tiles across inferno2's five Jad kills is inside a 5x5
  // footprint, and 16 of the 17 healers never came closer than one tile.
  const body = new Set(footprint(jad).map((at) => `${at.getX()},${at.getY()}`));
  const gap = (at) => Math.max(
    Math.max(jad.getLocation().getX() - at.x, 0, at.x - (jad.getLocation().getX() + jad.getSize() - 1)),
    Math.max(jad.getLocation().getY() - at.y, 0, at.y - (jad.getLocation().getY() + jad.getSize() - 1)),
  );
  const spots = healers.map((healer) => {
    tick(player);
    assert.ok(healer.walkingTo, 'it walks to its Jad');
    const at = healer.walkingTo;
    assert.ok(!body.has(`${at.x},${at.y}`), 'never onto the Jad');
    assert.equal(gap(at), 1, 'one tile out from the footprint');
    return `${at.x},${at.y}`;
  });
  // Each one keeps to its own side rather than piling onto one tile.
  assert.equal(new Set(spots).size, 5);
  // And it is the side the healer came in on: the three that spawn around it stop on their own.
  const jadAt = jad.getLocation();
  healers.forEach((healer) => {
    const at = healer.walkingTo;
    assert.ok(at.x < jadAt.getX() || at.x > jadAt.getX() + 4 || at.y < jadAt.getY() || at.y > jadAt.getY() + 4);
  });
  // A Jad that shifts onto a healer steps it back out rather than leaving it inside the body
  // (live's Jads shuffle a tile now and then, e.g. 53207 at [692]).
  healers[0].moveTo(jad.getLocation());
  tick(player);
  assert.equal(gap(healers[0].walkingTo), 1, 'pushed out on the nearest side');
  run.leave(player);
});

test('Inferno Yt-HurKot heal from two tiles out, the range live shows', () => {
  const { player, session } = startAt(67);
  world.random = 0;
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  const earlier = new Set(world.npcs);
  jad.setHitpoints(170);
  tick(player);
  const healers = world.npcs.filter((npc) => npc.id === Npcs.YT_HURKOT_2 && !earlier.has(npc));
  assert.equal(healers.length, 5);
  // Live's 53 heals: 38 from one tile out, 15 from two (inferno2).
  healers.forEach((healer) => healer.moveTo(jad.getLocation().transform(-2, 0)));
  const before = jad.getHitpoints();
  tick(player, 4);
  assert.equal(jad.getHitpoints() - before, 5 * 15, 'all five heal from two tiles out');
  // Three tiles out is beyond it.
  healers.forEach((healer) => healer.moveTo(jad.getLocation().transform(-3, 0)));
  const out = jad.setHitpoints(100).getHitpoints();
  tick(player, 4);
  assert.equal(jad.getHitpoints(), out, 'nothing heals from three tiles out');
  run.leave(player);
});

test('Inferno Yt-HurKot do not respawn when JalTok-Jad heals to full and drops again (Wiki)', () => {
  const { player, session } = startAt(67);
  tick(player, RESUME_TICKS);
  const jad = [...session.npcs].find((npc) => npc.id === Npcs.JALTOK_JAD);
  const earlier = new Set(world.npcs);
  jad.setHitpoints(170);
  tick(player);
  const fresh = () => world.npcs.filter((npc) => npc.id === Npcs.YT_HURKOT_2 && !earlier.has(npc));
  const mine = fresh();
  assert.equal(mine.length, 5);
  mine.slice(0, 2).forEach(kill);
  tick(player);
  const alive = () => fresh().filter((npc) => npc.registered && npc.hitpoints > 0).length;
  assert.equal(alive(), 3);
  jad.setHitpoints(jad.getDefinition().getHitpoints());
  tick(player);
  jad.setHitpoints(170);
  tick(player, 2);
  assert.equal(alive(), 3, 'the dead healers stay dead');
  run.leave(player);
});

test('JalTok-Jad melees up close and attacks again 4 ticks later; its ranged and magic keep the 8', () => {
  const player = new FakePlayer();
  player.delayedGraphic = () => {};
  const jad = new FakeNpc(Npcs.JALTOK_JAD, new Location(2265, 5348, 0));
  const method = new (world.providers.get(Npcs.JALTOK_JAD))();
  player.moveTo(new Location(2270, 5348, 0));
  world.random = 0;
  method.start(jad, player);
  assert.notEqual(jad.animations.at(-1), 7590, 'one time in three it keeps to ranged or magic up close');
  world.random = 1;
  method.start(jad, player);
  assert.equal(jad.animations.at(-1), 7590, 'the melee swing');
  assert.equal(jad.attackDelay, 4);
  assert.equal(method.hits(jad, player)[0].style, CombatType.MELEE);
  jad.attackDelay = 0;
  player.moveTo(new Location(2275, 5348, 0));
  method.start(jad, player);
  assert.notEqual(jad.animations.at(-1), 7590);
  assert.equal(jad.attackDelay, 8, 'a ranged or magic attack keeps the cadence');
});

test('JalTok-Jad launches 3 ticks after its tell, as recorded: the prayer then counts, the splat follows its flight', () => {
  const player = new FakePlayer();
  const sounds = [];
  const tiles = [];
  const graphics = [];
  player.packets.sendSound = (id, volume, delay) => { sounds.push([id, delay]); return player.packets; };
  player.packets.sendGlobalGraphic = (graphic, at) => { tiles.push([graphic.id, graphic.height, at.getX(), at.getY()]); return player.packets; };
  player.performGraphic = (graphic) => graphics.push([graphic.id, graphic.delay]);
  const jad = new FakeNpc(Npcs.JALTOK_JAD, new Location(2265, 5348, 0));
  const method = new (world.providers.get(Npcs.JALTOK_JAD))();
  const attack = (random) => {
    world.random = random;
    world.hits.length = 0;
    world.sent.length = 0;
    sounds.length = tiles.length = graphics.length = 0;
    method.start(jad, player);
    method.hits(jad, player);
  };

  // Magic, 7 tiles south of Jad's centre (2267,5350): the fireballs end at 58, 62 and 68.
  player.moveTo(new Location(2267, 5343, 0));
  attack(1);
  assert.equal(jad.animations.at(-1), 7592);
  assert.deepEqual(sounds, [[159, 0]]);
  tick(player, 2);
  assert.equal(world.hits.length, 0, 'nothing leaves Jad before T+3');
  tick(player);
  assert.equal(world.hits.length, 1);
  assert.equal(world.hits[0].style, CombatType.MAGIC);
  assert.deepEqual(world.sent.map(({ id, start, end }) => [id, start, end]), [[448, 2, 58], [449, 6, 62], [450, 10, 68]]);
  assert.ok(world.sent.every((sent) => sent.startHeight === 128 && sent.endHeight === 31 && sent.progress === 32 && sent.source === null));
  assert.deepEqual(graphics, [[157, 58]]);
  assert.deepEqual(sounds, [[159, 0], [162, 0], [163, 58]]);
  assert.equal(world.hits[0].delay, 1, 'the splat at T+4');

  // Three tiles from its centre (next to it, as recorded) the first fireball lands at 26: the splat at T+3.
  player.moveTo(new Location(2267, 5347, 0));
  world.randoms = [0];
  attack(1);
  tick(player, 3);
  assert.equal(world.sent[0].end, 26);
  assert.equal(world.hits[0].delay, 0);

  // Ranged: the rocks on the target's tile at T+3, the splat at T+5.
  world.randoms = [0];
  attack(0);
  assert.equal(jad.animations.at(-1), 7593);
  assert.deepEqual(sounds, []);
  tick(player, 3);
  assert.equal(world.hits[0].style, CombatType.RANGED);
  assert.deepEqual(tiles, [[451, 92, 2267, 5347]]);
  assert.deepEqual(graphics, [[157, 60]]);
  assert.deepEqual(sounds, [[163, 0]]);
  assert.equal(world.hits[0].delay, 2);
  assert.equal(world.sent.length, 0, 'no projectile for the rocks');

  // Jad dead before T+3: nothing is launched.
  world.randoms = [0];
  attack(0);
  jad.setHitpoints(0);
  tick(player, 3);
  assert.equal(world.hits.length, 0);
  jad.setHitpoints(350);
  world.random = 0;
});

test('TzKal-Zuk: the glyph shields, summons arrive on cue and his death wins the cape', () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 4); // the transition's message box, then Zuk two ticks on
  const { zuk, glyph } = session.zuk;
  assert.deepEqual(zuk.healthBar, { id: 22, width: 160 }, "Zuk's wide headbar, as live draws it over him");
  assert.equal(player.getMovementQueue().blocked, true);
  assert.ok(world.removedObjects.includes(30338));
  assert.equal(glyph.getHitpoints(), 600);
  assert.ok([zuk, glyph].every((npc) => npc.hasFlag('combat:no-retaliate')), 'a hit does not stop the glyph or turn either');
  assert.equal(player.varbits.get(6719), 2, 'the minimap dims while the prison breaks');
  assert.ok([30339, 30340, 30341, 30342].every((id) => [...world.objects].some((object) => object.id === id)), 'the wall is patched');
  assert.equal(player.getRequestedFace?.(), undefined);
  tick(player, 22 - 14);
  assert.equal(player.getMovementQueue().blocked, false);
  assert.equal(player.overlay, 596, "Zuk's health overlay");
  assert.ok(player.messages.some((message) => message.includes('Wave: 69')), 'the wave message with it');
  assert.equal(player.varbits.get(5654), zuk.getDefinition().getHitpoints());
  assert.equal(player.varbits.get(5653), zuk.getHitpoints());
  assert.equal(player.varbits.get(6719), 0);

  glyph.moveTo(new Location(2270, 5361, 0));
  player.moveTo(new Location(2271, 5357, 0));
  const before = player.getHitpoints();
  world.random = 100;
  tick(player, 15 + 2);
  assert.equal(player.getHitpoints(), before, 'shielded behind the glyph');
  // Wiki: the glyph sustains Zuk's own attacks indefinitely; 8 more blocked hits of 100 would
  // be well past its 600 hitpoints.
  for (let i = 0; i < 8 * 10; i++) {
    glyph.moveTo(new Location(2270, 5361, 0));
    player.moveTo(new Location(2271, 5357, 0));
    tick(player);
  }
  assert.equal(player.getHitpoints(), before, 'still shielded after 900 damage of blocked hits');
  assert.equal(glyph.getHitpoints(), 600, "Zuk's own hits do not wear the glyph down");
  player.moveTo(new Location(2280, 5350, 0));
  tick(player, 10 + 10);
  assert.ok(player.getHitpoints() < before, 'struck when out in the open');
  world.random = 0;

  zuk.setHitpoints(470);
  tick(player);
  assert.equal(player.varbits.get(5653), 470, 'the overlay follows his hitpoints');
  const summonedJad = living(Npcs.JALTOK_JAD_2)[0];
  assert.equal(summonedJad.target, glyph);
  summonedJad.setHitpoints(170);
  tick(player);
  assert.equal(living(Npcs.YT_HURKOT_3).length, 3);
  zuk.setHitpoints(230);
  tick(player);
  assert.equal(living(Npcs.JAL_MEJJAK).length, 4);

  player.setHitpoints(99);
  kill(zuk);
  // The block rides the tick his death animation plays (live [2090]), so the arena empties then.
  tick(player, 2);
  assert.equal(living(Npcs.JAL_MEJJAK).length, 0);
  // Live (inferno2 [2090]): Zuk's death carries the HUD's close, the song to silence and the wave
  // jingle - no "Wave completed!" line for wave 69.
  assert.equal(player.overlay, null, 'the overlay closes as he falls');
  assert.ok(player.songs.some(([tickAt, id]) => id === 147 && tickAt === world.cycle), 'silence');
  assert.ok(player.jingles.some(([tickAt, id]) => id === 76 && tickAt === world.cycle), 'the wave jingle');
  // Live (inferno2 [2090]): the run's duration is paid on the killing hit, before the exit.
  assert.ok(player.messages.some((message) => /^Duration: <col=ff0000>[\d:.]+<\/col> \(new personal best\)$/.test(message)),
    "the run's duration as he falls");
  tick(player, 8);
  assert.equal(run.sessionOf(player), null);
  assert.equal(player.overlay, null, 'the overlay closes with the run');
  assert.ok(player.jingles.some(([, id]) => id === 76), 'the exit jingles once more ([2095])');
  assert.equal(player.items.get(Items.INFERNAL_CAPE), 1);
  assert.equal(player.items.get(Items.TOKKUL), 16440);
  assert.equal(run.completions(player), 1);
  assert.equal(player.getAttribute(run.ATTR_WAVE), null);
  assert.ok(Math.abs(player.getLocation().getX() - 2495) <= 2 && Math.abs(player.getLocation().getY() - 5113) <= 2, 'out by TzHaar-Ket-Keh');
  // Keh's three boxes, as live sends them (inferno2 [2095], [2104], [2106]): his proud head and his
  // calm one, each with its own <br>, then the item box holding the TokKul and the cape.
  const [line1, line2, gift] = player.chats.at(-1);
  assert.deepEqual([line1.npcId, line1.expression, line1.speaker, line1.text],
    [7690, 568, 'TzHaar-Ket-Keh', 'You are very impressive for a JalYt. You managed to<br>defeat TzKal-Zuk, for now...']);
  assert.deepEqual([line2.expression, line2.text], [567, 'Please accept this cape as a token of appreciation.']);
  assert.deepEqual([gift.firstItemId, gift.secondItemId, gift.text],
    [Items.TOKKUL, Items.INFERNAL_CAPE, 'TzHaar-Ket-Keh hands you an Infernal cape and<br>16440 TokKul.']);
  assert.ok(!player.messages.some((message) => message.includes('hands you an Infernal cape')),
    'the box carries the gift, not a plain game message');
});

test('the run clock and the personal best are saved with the player, as every other boss keeps its best', () => {
  assert.ok(world.persisted.includes(run.ATTR_ELAPSED_TICKS), 'the clock rides a logout');
  assert.ok(world.persisted.includes(combatAchievements.ATTR_BEST_TICKS), 'and so does the best');
});

test('a kill slower than the saved best is not a new personal best', () => {
  const { player, session } = startAt(69);
  world.random = 0;
  // Five ticks: any run that starts when it resumes beats it, so the kill below is the slower one.
  const best = 5;
  player.setAttribute(combatAchievements.ATTR_BEST_TICKS, best);
  tick(player, RESUME_TICKS + 4); // the transition's message box, then Zuk two ticks on
  const { zuk } = session.zuk;
  kill(zuk);
  tick(player, 2);
  assert.ok(player.messages.some((message) => /^Duration: <col=ff0000>[\d:.]+<\/col>\. Personal best: [\d:.]+$/.test(message)),
    'the duration names the best instead of claiming one');
  assert.ok(!player.messages.some((message) => message.includes('new personal best')), 'no claim');
  assert.equal(player.getAttribute(combatAchievements.ATTR_BEST_TICKS), best, 'and the record is left alone');
  run.leave(player);
});

test('a faster kill does replace the saved best', () => {
  const { player, session } = startAt(69);
  world.random = 0;
  player.setAttribute(combatAchievements.ATTR_BEST_TICKS, 100000);
  tick(player, RESUME_TICKS + 4); // the transition's message box, then Zuk two ticks on
  const { zuk } = session.zuk;
  kill(zuk);
  tick(player, 2);
  assert.ok(player.messages.some((message) => /^Duration: <col=ff0000>[\d:.]+<\/col> \(new personal best\)$/.test(message)));
  const stored = player.getAttribute(combatAchievements.ATTR_BEST_TICKS);
  assert.ok(stored > 0 && stored < 100000, 'the new best is kept');
  run.leave(player);
});

test("a paused run's clock resumes where it stopped, so its duration covers the whole run", () => {
  // Live's own resumed run reports "Duration: 1:59:05" (inferno2 [2090]): the clock spans the
  // pause, so the ticks saved with the wave are the ones the run comes back on.
  const saved = 100;
  const { player, session } = startAt(40, { [run.ATTR_ELAPSED_TICKS]: saved });
  assert.equal(session.startedAt, world.cycle - saved, 'the clock is the saved elapsed, not the login');
  run.leave(player);
});

test('the ticks a run spent put away are counted back in, so the pause is still part of its length', () => {
  // Live's 1:59:05 covers about 21 minutes of play: the time between the save and the next login is
  // in the run's length, which no process cycle can hold, so the save carries the epoch it paused at.
  const saved = 100;
  const pausedAt = Date.now() - 60_000; // a minute out: 100 ticks at 600 ms
  const { player, session } = startAt(40, { [run.ATTR_ELAPSED_TICKS]: saved, [run.ATTR_PAUSED_AT_MS]: pausedAt });
  assert.equal(session.startedAt, world.cycle - saved - 100, 'the pause is part of the length');
  assert.equal(player.getAttribute(run.ATTR_ELAPSED_TICKS), saved + 100, 'and the clock it writes back keeps it');
  run.leave(player);
});

test('a save outside the logout hook carries a fresh epoch, so a shutdown counts the pause once', () => {
  // The logout hook is not the only save: a shutdown or a crash keeps whatever clock was last set, so
  // the ticks and the epoch they were measured at are written together. Beside an epoch from an
  // earlier pause, a fresh count would put that pause in the length a second time.
  const saved = 100;
  const pausedAt = Date.now() - 60_000; // a minute out: 100 ticks at 600 ms
  const { player } = startAt(40, { [run.ATTR_ELAPSED_TICKS]: saved, [run.ATTR_PAUSED_AT_MS]: pausedAt });
  const rewrittenAt = player.getAttribute(run.ATTR_PAUSED_AT_MS);
  assert.ok(rewrittenAt > pausedAt, 'the epoch is this login, not the old pause');
  const carried = { [run.ATTR_ELAPSED_TICKS]: player.getAttribute(run.ATTR_ELAPSED_TICKS),
    [run.ATTR_PAUSED_AT_MS]: rewrittenAt };
  run.leave(player);
  // Restarting from those two alone is what a shutdown does; the ticks it adds are the ones since.
  const resumed = startAt(40, carried);
  const span = world.cycle - resumed.session.startedAt;
  assert.ok(span >= saved + 100 && span < saved + 150, `the pause is counted once (${span}, not 300)`);
  run.leave(resumed.player);
});

test('a fresh run starts its own clock, whatever an abandoned save left behind', () => {
  const player = new FakePlayer({ [run.ATTR_WAVE]: 3, [run.ATTR_ELAPSED_TICKS]: 5000 });
  player.moveTo(new Location(3222, 3218, 0)); // outside the arena: the stale run is dropped
  run.resumeRun({ player });
  assert.equal(player.getAttribute(run.ATTR_ELAPSED_TICKS), null, 'the abandoned clock goes with it');
});

test("the saved clock is elapsed ticks, so another process's cycle cannot mispay the duration", () => {
  // A start saved as a cycle, resumed in a process whose counter was shorter than it, printed no
  // Duration line at all (and stretched one printed in the other direction). Elapsed ticks cannot.
  const saved = 500000; // far past this process's cycle count
  const { player, session } = startAt(69, { [run.ATTR_ELAPSED_TICKS]: saved });
  world.random = 0;
  tick(player, RESUME_TICKS + 4); // the transition's message box, then Zuk two ticks on
  kill(session.zuk.zuk);
  tick(player, 2);
  assert.ok(player.messages.some((message) => message.startsWith('Duration:')), 'the run prints its duration');
  const ticks = Number(player.getAttribute(combatAchievements.ATTR_BEST_TICKS));
  assert.ok(ticks >= saved, `the whole run counts (${ticks} >= ${saved})`);
  run.leave(player);
});

test('a death on the tick Zuk falls is still the win, on that tick and on the one his body goes down', () => {
  // On the killing tick: his body is down, the run's own tick has not read it yet.
  const first = startAt(69);
  world.random = 0;
  tick(first.player, RESUME_TICKS + 4);
  kill(first.session.zuk.zuk);
  run.runDeath({ player: first.player, handled: false });
  assert.equal(run.completions(first.player), 1, 'the killing hit is the win, blasts and all');

  // The tick after: the death block waits for the animation, and a queued hit that lands then - the
  // wave's blasts and the summoned Jad are deliberately still alive - still finds the win made.
  const second = startAt(69);
  tick(second.player, RESUME_TICKS + 4);
  kill(second.session.zuk.zuk);
  tick(second.player);
  assert.equal(second.session.exitAt, -1, 'the death block waits for the animation');
  second.player.setHitpoints(0);
  run.runDeath({ player: second.player, handled: false });
  assert.equal(run.completions(second.player), 1, 'and the death after it still wins');
  assert.equal(second.player.items.get(Items.INFERNAL_CAPE), 1, 'the cape is paid');
});

function winZuk(random) {
  const { player, session } = startAt(69);
  tick(player, 21);
  world.random = random;
  world.events.length = 0;
  kill(session.zuk.zuk);
  tick(player, 1 + 8);
  world.random = 0;
  return player;
}

test("Zuk's death is claimed from NpcDrops, so the dumped tz_kal_zuk table cannot roll Jal-Nib-Rek a second time", () => {
  const zuk = require('../plugins/minigames/inferno/Zuk.Inferno');
  assert.ok(world.hooks.onCustomEvent.includes(zuk.claimZukDrops), 'the plugin registers the claim');
  const claim = { npcId: Npcs.TZKAL_ZUK, handled: false };
  zuk.claimZukDrops(claim);
  assert.equal(claim.handled, true);
  const other = { npcId: Npcs.JALTOK_JAD, handled: false };
  zuk.claimZukDrops(other);
  assert.equal(other.handled, false, 'only Zuk is claimed');
});

test("the completion's own Jal-Nib-Rek roll is unchanged: 1 in 100, one npc-drops:roll when it hits", () => {
  const lucky = winZuk(0);
  assert.equal(lucky.items.get(Items.JAL_NIB_REK), 1);
  assert.equal(world.events.filter((name) => name === 'npc-drops:roll').length, 1);
  const unlucky = winZuk(1);
  assert.equal(unlucky.items.get(Items.JAL_NIB_REK) ?? 0, 0);
  assert.equal(world.events.filter((name) => name === 'npc-drops:roll').length, 0);
  assert.equal(unlucky.items.get(Items.INFERNAL_CAPE), 1, 'the cape is still paid');
});

test('the Elite Karamja Diary doubles the TokKul a run pays', () => {
  world.eliteKaramja = true;
  try {
    const { player } = startAt(3);
    run.runDeath({ player, handled: false });
    assert.equal(player.items.get(Items.TOKKUL), 2 * Math.floor((25 * 3) / 2));
  } finally {
    world.eliteKaramja = false;
  }
});

test('a death in a run says "You have been defeated!", not the usual line (rsprox 227/00193, 227/00210)', () => {
  const { player } = startAt(3);
  const inside = { player, preventDeath: false, announce: true };
  run.defeatedLine(inside);
  assert.equal(inside.message, 'You have been defeated!');
  run.runDeath({ player, handled: false });
  const after = { player, preventDeath: false, announce: true };
  run.defeatedLine(after);
  assert.equal(after.message, undefined, 'outside a run the usual line stays');
});

test('dying keeps the items and pays half the hitpoints of the waves cleared in TokKul', () => {
  const { player } = startAt(3);
  const event = { player, handled: false };
  run.runDeath(event);
  assert.equal(event.handled, true);
  // Waves 1 and 2: a bat, then two bats.
  assert.equal(player.items.get(Items.TOKKUL), Math.floor((25 * 3) / 2));
  assert.equal(run.sessionOf(player), null);
  const drop = { player, shouldDrop: null };
  run.keepItemsInRun(drop);
  assert.equal(drop.shouldDrop, null, 'only inside a run');
});

test('players cannot strike the supports or glyph, and only Jal-Nib go for supports', () => {
  const { player, session } = startAt(1);
  const support = session.supports[0].npc;
  const deny = (attacker, target) => {
    const event = { attacker, target, allow: null };
    run.guardPassives(event);
    return event.allow;
  };
  const nibbler = run.spawn(session, Npcs.JAL_NIB, { x: 2266, y: 5345 });
  const zuk = run.spawn(session, Npcs.TZKAL_ZUK, { x: 2268, y: 5364 });
  assert.equal(deny(player, support), false);
  assert.equal(deny(nibbler, support), null);
  assert.equal(deny(support, nibbler), false);
  assert.equal(deny(zuk, player), false);
  assert.equal(deny(player, zuk), null);
  run.leave(player);
});

test('TzHaar-Ket-Keh takes the fire cape and opens the chasm', () => {
  const definition = { getName: () => 'TzHaar-Ket-Keh' };
  const player = new FakePlayer();
  player.inventory.adds(Items.FIRE_CAPE, 1);
  const ask = (text) => entry.answerCondition({ player, definition, text });
  assert.equal(ask('If the player has not yet sacrificed a fire cape:'), true);
  assert.equal(ask('If the player has sacrificed a fire cape:'), false);
  assert.equal(ask('If the player has a fire cape in their inventory:'), true);
  assert.equal(ask('If the player does not have a fire cape:'), false);
  assert.equal(ask('If the player has not yet beaten the Inferno:'), true);
  assert.equal(entry.answerCondition({ player, definition: { getName: () => 'Banker' }, text: 'If the player has sacrificed a fire cape:' }), null);

  entry.jumpIn({ player });
  assert.equal(run.sessionOf(player), null, 'no entry before the sacrifice');

  const startedOn = player.getLocation().clone();
  require('../plugins/minigames/inferno/CapeExchange.Inferno').offer?.({ player, definition, startedOn, prompt: 'Fire cape: Really sacrifice it?' });
  const handOver = { player, definition, startedOn, stepId: '9TOkei', handled: false };
  entry.handOverCape(handOver);
  assert.equal(player.items.get(Items.FIRE_CAPE), 1, 'the action announcement is not the hand-over');
  const before = world.events.filter((name) => name === 'inferno:cape-sacrificed').length;
  entry.handOverCape({ ...handOver, kind: 'message' });
  assert.equal(player.items.get(Items.FIRE_CAPE), 0);
  assert.equal(world.events.filter((name) => name === 'inferno:cape-sacrificed').length, before + 1, "inferno:cape-sacrificed (a league's task)");
  assert.equal(ask('If the player has sacrificed a fire cape:'), true);
  assert.equal(player.varbits.get(ENTRANCE_VARBIT), 2);
});

test('TzHaar-Ket-Keh gambles a spare infernal cape for Jal-Nib-Rek, 1/100, taking the cape either way (Wiki)', () => {
  const exchange = require('../plugins/minigames/inferno/CapeExchange.Inferno');
  const definition = { getName: () => 'TzHaar-Ket-Keh' };
  const player = new FakePlayer();
  const ask = (stepId, text = '') => exchange.answer({ player, definition, stepId, text });
  assert.equal(ask(undefined, 'If the player has an infernal cape in their inventory:'), false);
  player.inventory.adds(Items.INFERNAL_CAPE, 2);
  assert.equal(ask(undefined, 'If the player has an infernal cape in their inventory:'), true);
  const option = "Yes, I accept that I won't get my cape back.";
  const gamble = () => {
    const startedOn = player.getLocation().clone();
    exchange.offer?.({ player, definition, startedOn, options: [{ text: option }] });
    exchange.chose({ player, definition, option, startedOn });
  };
  world.random = 1;
  gamble();
  assert.equal(player.items.get(Items.INFERNAL_CAPE), 1, 'the cape goes on a miss');
  assert.equal(ask('9NLiKz'), true);
  assert.equal(ask('Nl1UrI'), false);
  world.random = 0;
  gamble();
  assert.equal(player.items.get(Items.INFERNAL_CAPE), 0, 'and on a win');
  assert.equal(ask('Nl1UrI'), true);
  const noCape = { player, definition, option };
  exchange.chose(noCape);
  assert.equal(noCape.end, true, 'no cape, no roll');
  assert.equal(exchange.PET_CHANCE, 100);
});

test("a creature's shot is queued on its attack's tick, so the prayer up then is the one that counts", () => {
  // Live, every creature: a prayer up on the attack's tick and down by the impact blocked all 492 such
  // shots; one up only at the impact let 18 of 34 through. The engine reads a queued hit's prayer on
  // the tick it is queued (after the target's clicks), so the shot must be queued as it is fired.
  const player = new FakePlayer();
  player.moveTo(new Location(2273, 5354, 0));
  const mager = new FakeNpc(Npcs.JAL_ZEK, new Location(2273, 5347, 0));
  const method = new (world.providers.get(Npcs.JAL_ZEK))();
  world.hits.length = 0;
  try {
    world.arrivalCycles = 76; // a fireball of 2.5 ticks' flight
    method.start(mager, player);
    assert.deepEqual(method.hits(mager, player), []);
    assert.equal(world.hits.length, 1, 'queued with the cast, not when it lands');
    assert.equal(world.hits[0].style, CombatType.MAGIC);
    assert.equal(world.hits[0].delay, 2, "a 76-cycle flight lands two ticks out (live's splat), not three");
    world.arrivalCycles = 132;
    method.start(mager, player);
    method.hits(mager, player);
    assert.equal(world.hits[1].delay, 4, '132 cycles: four ticks');
  } finally {
    delete world.arrivalCycles;
    tick(player, 5);
  }
});

test("a Jal-MejRah's run drain comes on its attack's tick, by the engine's prayer read for the bite", () => {
  const player = new FakePlayer();
  const bat = new FakeNpc(Npcs.JAL_MEJRAH, new Location(2270, 5340, 0));
  const method = new (world.providers.get(Npcs.JAL_MEJRAH))();
  // `clicked` is the prayer as the player's clicks of the attack's tick leave it (the bat acts
  // first); `after` the one up from the next tick to the landing.
  const bite = (before, clicked, after) => {
    player.runEnergy = 100;
    player.prayers = new Set(before);
    method.start(bat, player);
    method.hits(bat, player);
    player.prayers = new Set(clicked);
    tick(player); // the attack's tick ends
    const drained = player.runEnergy;
    player.prayers = new Set(after);
    tick(player, 3); // and it lands (two ticks out), whatever is up by then
    return [drained, player.runEnergy];
  };
  world.randoms = [5]; // the unshielded bite's stat roll misses its one in ten
  assert.deepEqual(bite([], [], []), [97, 97], 'drained as it attacks, not again as it lands');
  assert.deepEqual(bite([17], [17], []), [100, 100], 'up on the attack, down at the impact: no drain');
  assert.deepEqual(bite([], [], [17]), [97, 97], 'up only at the impact: drained');
  assert.deepEqual(bite([], [17], []), [100, 100], "switched on on the attack's tick: no drain");
  assert.deepEqual(bite([17], [], [17]), [97, 97], "switched off on the attack's tick: drained");
  assert.equal(method.attackDistance(bat), 4, 'Wiki: 4 squares, one further than before');
});

test('Jal-Ak attacks with the style the protection prayer does not cover', () => {
  const player = new FakePlayer();
  const blob = new FakeNpc(Npcs.JAL_AK, new Location(2270, 5330, 0));
  const method = new (world.providers.get(Npcs.JAL_AK))();
  const styleAgainst = (prayer) => {
    player.prayers = new Set(prayer == null ? [] : [prayer]);
    world.hits.length = 0;
    method.start(blob, player);
    method.hits(blob, player);
    tick(player, 4);
    return world.hits[0].style;
  };
  assert.equal(styleAgainst(16), CombatType.RANGED);
  assert.equal(styleAgainst(17), CombatType.MAGIC);
  assert.equal(method.type(), CombatType.RANGED, 'keeps its distance');
});

test('Jal-Xil keeps range between melee swings and reaches further on the Zuk wave', () => {
  const player = new FakePlayer();
  const Ranger = world.providers.get(Npcs.JAL_XIL);
  const method = new Ranger();
  const ranger = new FakeNpc(Npcs.JAL_XIL, new Location(2270, 5357, 0));
  player.moveTo(new Location(2273, 5357, 0));
  method.start(ranger, player);
  const hits = method.hits(ranger, player);
  assert.equal(method.type(), CombatType.RANGED);
  assert.equal(method.attackDistance(ranger), 14);
  assert.equal(method.attackDistance(new FakeNpc(Npcs.JAL_XIL_2, new Location(0, 0, 0))), 30);
  if (hits.length) assert.equal(hits[0].style, CombatType.MELEE);
});

test('the jump and the fall run as recorded: the leap, four boxes, the fades, the landing and the release', () => {
  // rsprox 20261116T222326: three jumps, the same each time.
  const player = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  player.moveTo(new Location(2496, 5115, 0));
  world.forceMoves.length = 0;
  const start = world.cycle;
  entry.jumpIn({ player });
  assert.equal(player.getMovementQueue().blocked, true, 'held still from the jump');
  const [leap] = world.forceMoves;
  assert.deepEqual([leap.end.getX(), leap.end.getY(), leap.direction, leap.animation], [0, 11, 0, 6723]);
  assert.deepEqual([leap.speed, leap.reverseSpeed], [15, 255], 'the waypoints at cycles 15 and 255, as recorded');
  entry.jumpIn({ player });
  assert.equal(world.forceMoves.length, 1, 'a second click mid-fall does nothing');
  assert.equal(player.getAttribute(run.ATTR_WAVE), undefined);
  tick(player, 15);
  assert.equal(run.sessionOf(player), null, 'still falling');
  assert.equal(entry.noTeleportMidFall(Object.assign({ player, allow: true })), undefined);
  const teleport = { player, allow: true };
  entry.noTeleportMidFall(teleport);
  assert.equal(teleport.allow, false, 'no teleport out of the air');
  tick(player);
  const session = run.sessionOf(player);
  assert.ok(session, 'landed 16 ticks after the jump');
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2270, 5344]);
  assert.equal(player.animations.at(-1), 4367, 'the landing');
  assert.deepEqual(player.boxes.map(([at, text, canContinue]) => [at - start, text, canContinue]), [
    [5, 'You jump into the fiery cauldron of the Inferno. Your heart is<br>pulsating.', false],
    [11, 'You fall and fall and feel the temperature rising.', false],
    [14, 'Your heart is in your throat...', false],
    [16, 'You hit the ground in the centre of The Inferno.', false],
  ]);
  tick(player, 10);
  assert.deepEqual(player.fadeArgs.map(([at, args]) => [at - start, args]), [[6, [0, 255, 0, 0, 50]], [17, [0, 0, 0, 255, 50]]]);
  assert.deepEqual(player.removals.map((at) => at - start), [26], 'the last box closes 26 ticks after the jump');
  assert.equal(player.getMovementQueue().blocked, false, 'and the player may move');
  assert.equal(session.nextWaveAt - (start + 16), 21, 'Wave 1 comes 21 ticks after the landing');
  run.leave(player);
});

test('logging out mid-fall puts the player back on the walkway, not in the chasm', () => {
  const player = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  player.moveTo(new Location(2496, 5115, 0));
  entry.jumpIn({ player });
  tick(player, 3);
  entry.fallLogout({ player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2496, 5115]);
  tick(player, 30);
  assert.equal(run.sessionOf(player), null, 'the fall does not carry on without them');
});

test('dying mid-fall ends that fall: the respawned player is not carried into a run', () => {
  const player = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  player.moveTo(new Location(2496, 5115, 0));
  entry.jumpIn({ player });
  tick(player, 5);
  entry.fallDeath({ player });
  assert.equal(player.getMovementQueue().blocked, false);
  tick(player, 1);
  entry.jumpIn({ player });
  tick(player, 10);
  assert.equal(run.sessionOf(player), null, 'the first fall landing does nothing');
  tick(player, 6);
  assert.ok(run.sessionOf(player), 'the new jump lands on its own time');
  run.leave(player);
  const dead = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  entry.jumpIn({ player: dead });
  tick(dead, 5);
  entry.fallDeath({ player: dead });
  tick(dead, 30);
  assert.equal(run.sessionOf(dead), null);
});

test('the chasm is jumped into from 2496,5115 on the walkway, as its pit has no walkable edge (rsprox)', () => {
  const { routeToChasm } = require('../plugins/minigames/inferno/Entry.Inferno');
  const route = (x) => {
    const event = { objectId: 30352, player: { getLocation: () => new Location(x, 5110, 0) } };
    routeToChasm(event);
    return event.destination;
  };
  assert.deepEqual(route(2496), { x: 2496, y: 5115, z: 0 });
  assert.deepEqual(route(2499), { x: 2496, y: 5115, z: 0 }, 'always the recorded jump tile');
  const other = { objectId: 30283, player: { getLocation: () => new Location(2496, 5110, 0) } };
  routeToChasm(other);
  assert.equal(other.destination, undefined);
});

test('Jal-Nib leave the player alone while a support stands, then always hit them', () => {
  const { player, session } = startAt(1);
  tick(player, 20);
  const nibblers = [...session.npcs].filter((npc) => npc.id === Npcs.JAL_NIB);
  assert.ok(nibblers.length > 0);
  assert.ok(nibblers.every((npc) => npc.hasFlag('combat:no-retaliate')), 'hitting one does not turn it');
  const deny = (attacker, target) => {
    const event = { attacker, target, allow: null };
    run.guardPassives(event);
    return event.allow;
  };
  assert.equal(deny(nibblers[0], player), false);

  nibblers[0].target = player;
  tick(player);
  assert.ok(session.supports.some((support) => support.npc === nibblers[0].target), 'back onto a support');

  session.supports.length = 0;
  nibblers[0].target = null;
  tick(player);
  assert.equal(nibblers[0].target, player, 'with no support left it goes for the player');
  assert.equal(deny(nibblers[0], player), null);
  tick(player);
  assert.equal(nibblers[0].target, player, 'and stays on them');

  const method = new (world.providers.get(Npcs.JAL_NIB))();
  const strike = (target) => {
    method.start(nibblers[0], target);
    return method.hits(nibblers[0], target)[0];
  };
  const onPlayer = strike(player);
  assert.equal(onPlayer.style, CombatType.MELEE);
  assert.equal(onPlayer.rollAccuracy, false, 'every attack on the player lands');
  const support = new FakeNpc(Npcs.COL_00FFFF_ROCKY_SUPPORT_COL, new Location(2257, 5349, 0));
  assert.equal(strike(support).rollAccuracy, true, 'on a support it is rolled');
  run.leave(player);
});

test('::infernowave sets the next wave: after the one under way, or for the next run', () => {
  const player = new FakePlayer();
  run.setNextWave({ player, parts: ['infernowave', '70'] });
  assert.match(player.messages.at(-1), /^Usage/);
  run.setNextWave({ player, parts: ['infernowave', '30'] });
  run.enter(player);
  const session = run.sessionOf(player);
  assert.equal(session.wave, 30, 'the run starts there');

  tick(player, 22);
  assert.equal(session.nextWaveAt, -1, 'wave 30 is under way');
  run.setNextWave({ player, parts: ['infernowave', '67'] });
  assert.equal(session.wave, 30, 'the wave under way is finished first');
  for (const npc of [...session.npcs]) { npc.hitpoints = 0; session.npcs.delete(npc); }
  tick(player);
  assert.equal(session.wave, 67);
  assert.equal(session.supports.length, 0, 'the supports come down before the Jads');
  run.leave(player);
  assert.equal(run.sessionOf(player), null);
});

test('the cave exit, a map loc, can be walked to from inside the arena, and Quick-exit leaves', () => {
  const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
  const { player, session } = startAt(1);
  const at = (z, area) => ({ getLocation: () => new Location(2269, 5325, z), getPrivateArea: () => area, getId: () => 30283, getType: () => 10 });
  const valid = (object) => MovementQueue.prototype.isInteractionObjectValid.call(
    { player: { getLocation: () => new Location(2271, 5330, 0), getPrivateArea: () => session.area } }, object, 30283, 10);
  assert.equal(valid(at(0, null)), true, 'shared by the arena laid over the map');
  assert.equal(valid(at(0, session.area)), true);
  assert.equal(valid(at(0, { other: true })), false, "another private area's loc");
  assert.equal(valid(at(1, null)), false, 'another plane');

  const entry = require('../plugins/minigames/inferno/Entry.Inferno');
  assert.equal(entry.quickExit({ player }), true);
  assert.equal(run.sessionOf(player), null, 'out without being asked');
  const [line] = player.chats.at(-1);
  assert.deepEqual([line.npcId, line.speaker, line.expression, line.text],
    [7690, 'TzHaar-Ket-Keh', 610, 'Not a very good attempt JalYt. Better luck next time.'], 'named, with the recorded chathead seq');
});

test('the supports the map has standing are removed when a run starts without them', () => {
  world.removedObjects.length = 0;
  const { player: jadPlayer } = startAt(67);
  assert.deepEqual([...world.removedObjects].sort(), [30353, 30354, 30355], 'none on the Jad waves');
  run.leave(jadPlayer);

  world.removedObjects.length = 0;
  const { player, session } = startAt(10, { [run.ATTR_SUPPORTS]: { west: 0, north: 200, south: 255 } });
  assert.deepEqual(world.removedObjects, [30353], 'a support that collapsed before the logout stays down');
  assert.equal(session.supports.length, 2);
  run.leave(player);
});

test('an NPC flagged to ignore clipping steps straight on (the glyph, over the pit before Zuk)', () => {
  const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
  const step = (flagged) => MovementQueue.prototype.validatedStep.call(
    { character: { hasFlag: (flag) => flagged && flag === MovementQueue.IGNORE_CLIPPING_FLAG } },
    new Location(2270, 5361, 0), new Location(2257, 5361, 0));
  assert.deepEqual([step(true).getX(), step(true).getY()], [2269, 5361]);
  assert.equal(MovementQueue.IGNORE_CLIPPING_FLAG, 'movement:ignore-clipping', 'the flag the Zuk plugin sets');
});

test('a logout asked for mid-wave pauses the run at the wave end and resumes at the next wave', () => {
  const { player: waiting, session: kept } = startAt(3);
  assert.notEqual(kept.nextWaveAt, -1, 'wave 3 has not begun');
  run.runLogout({ player: waiting });
  assert.equal(run.sessionOf(waiting), null, 'the arena goes, the run is kept on the player');
  assert.equal(waiting.getAttribute(run.ATTR_WAVE), 3, 'wave 3 is what the next login resumes at');
  assert.deepEqual(waiting.getAttribute(run.ATTR_SUPPORTS), { west: 255, north: 255, south: 255 });
  assert.equal(waiting.npcViewDistance, null);

  const { player, session } = startAt(3);
  tick(player, 20);
  assert.equal(session.nextWaveAt, -1, 'wave 3 is under way');
  const request = { player, allow: null };
  run.holdLogout(request);
  assert.equal(request.allow, false, 'the logout waits for the wave');
  assert.match(request.reason, /will be paused at the end of this wave/);
  assert.equal(player.varbits.get(1548), 1, 'tzhaar_fightcave_logout');

  killWave(session);
  tick(player, BODY_TICKS);
  assert.equal(player.varbits.get(1548), 2, 'paused');
  assert.equal(session.paused, true);
  tick(player);
  assert.ok(player.messages.includes('<col=ef1020>The Inferno has been paused. You may now log out.'), 'the second message, a tick on');
  tick(player, 10);
  assert.equal(session.nextWaveAt, -1, 'no wave comes while it is paused');
  assert.equal(player.getAttribute(run.ATTR_WAVE), 4, 'the next wave is the one that resumes');

  run.runLogout({ player });
  assert.equal(run.sessionOf(player), null);
  assert.equal(player.items.get(Items.TOKKUL) ?? 0, 0, 'a logout pays nothing');
  assert.equal(player.npcViewDistance, null, 'and the wide view goes with the run');

  // A second click inside the wave goes straight through, and that wave is repeated.
  const { player: forced, session: forcedSession } = startAt(3);
  tick(forced, 20);
  run.holdLogout({ player: forced, allow: null });
  const again = { player: forced, allow: null };
  run.holdLogout(again);
  assert.equal(again.allow, null, 'the second click logs out at once');
  run.runLogout({ player: forced });
  assert.equal(run.sessionOf(forced), null);
  assert.equal(forced.getAttribute(run.ATTR_WAVE), 3, 'the wave it happened in is repeated');
  assert.ok(forcedSession.paused === false);
  assert.equal(forced.items.get(Items.TOKKUL) ?? 0, 0);
});

test('a resumed run keeps the player on their logout tile and calls its wave 16 ticks after the login rebuilds it', () => {
  // Live's one resumed run: logged out and back in on the same tile, north of the north support,
  // and "Wave: 66" on the login's 15th recorded tick (ours, at 10, showed on the 9th).
  const { player, session } = startAt(12, {}, new Location(2275, 5354, 0));
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2275, 5354], 'not moved to the middle');
  assert.deepEqual([session.previousPlayerTile.getX(), session.previousPlayerTile.getY()], [2275, 5354]);
  tick(player, 15);
  assert.ok(!player.messages.some((message) => message.includes('Wave: 12')), 'not before its 16th tick');
  tick(player);
  assert.ok(player.messages.some((message) => message.includes('Wave: 12')));
  run.leave(player);
});

test("Zuk's ranger and mager come as a set, and not again while the last set stands", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 11 + 75);
  const set = () => [...living(Npcs.JAL_XIL_2), ...living(Npcs.JAL_ZEK_2)];
  assert.equal(set().length, 2, 'the first set, 45 seconds in');
  tick(player, 350);
  assert.equal(set().length, 2, 'no second set while the first is up');
  set().forEach(kill);
  tick(player, 350);
  assert.equal(set().length, 2, 'the next set once the last is down');

  session.zuk.zuk.setHitpoints(200);
  tick(player, 2); // the Jad, then the healers
  const healer = living(Npcs.JAL_MEJJAK)[0];
  assert.ok(healer.hasFlag('combat:no-retaliate'));
  const before = session.zuk.zuk.getHitpoints();
  tick(player, 10);
  const healed = session.zuk.zuk.getHitpoints() - before;
  assert.ok(healed > 0 && healed <= 4 * 4 * 24, 'healers heal 15-24 each, every 3 ticks (Wiki)');
  assert.ok(healer);
  run.leave(player);
});

test('Inferno NPCs block and die with their own animations, not ones guessed from what they play', () => {
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const anims = (id) => [NpcDefinition.forId(id).getDefenceAnim(), NpcDefinition.forId(id).getDeathAnim()];
  assert.deepEqual(anims(Npcs.COL_00FFFF_ANCESTRAL_GLYPH_COL), [-1, 7569], 'a hit on the glyph is not its collapse');
  // Both play their hit reaction from the run, which is the only way to give it its client delay
  // (zuk_defend 7565, jalakxil_ready 7609); the data no longer plays it on the hit itself.
  assert.deepEqual(anims(Npcs.TZKAL_ZUK), [-1, 7562], 'a hit on Zuk is not his breakout (7563)');
  assert.deepEqual(anims(Npcs.JAL_ZEK), [-1, 7613], 'nor is a hit on Jal-Zek its resurrect (7611)');
  assert.deepEqual(anims(Npcs.JAL_MEJJAK), [2869, 2866], 'a hit on a healer is not its rising (2864)');
  assert.deepEqual(anims(Npcs.JAL_XIL_2), [7607, 7606], 'Jal-Xil does not die with its melee swing (7604)');
  assert.deepEqual(anims(Npcs.JAL_NIB), [7575, 7576]);
});

test('the League-only small Jal-ImKot uses the Inferno melee combat method', () => {
  assert.equal(world.providers.get(Npcs.JAL_IMKOT_3), world.providers.get(Npcs.JAL_IMKOT));
  assert.equal(typeof world.providers.get(Npcs.JAL_IMKOT_3), 'function');
});

test('the waves take their creatures from the nine recorded spawn spots, one each', () => {
  const SPOTS = [
    [2258, 5353], [2260, 5347], [2262, 5335], [2258, 5330], [2272, 5330],
    [2280, 5333], [2280, 5346], [2279, 5353], [2273, 5341],
  ];
  const seen = [];
  for (let wave = 1; wave <= 5; wave++) {
    const { player, session } = startAt(wave);
    tick(player, RESUME_TICKS);
    const at = [...session.npcs]
      .filter((npc) => npc.id !== Npcs.JAL_NIB)
      .map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]);
    for (const tile of at) assert.ok(SPOTS.some(([x, y]) => x === tile[0] && y === tile[1]), `wave ${wave}: ${tile} is not one of the nine`);
    assert.equal(new Set(at.map(String)).size, at.length, `wave ${wave}: no two creatures share a spot`);
    seen.push(...at);
    run.leave(player);
  }
  assert.ok(seen.length >= 5);
});

test('the AkRek take the recorded train around the blob, Ket picked by the player\'s direction', () => {
  /** Splits a blob at `blobTile` with the player at `playerTile`, returning the trio's offsets. */
  /** `squatter` is the id standing on every `occupied` tile; its size decides how many tiles it takes. */
  const splitAt = (blobTile, playerTile, { blocked = [], occupied = [], squatter = Npcs.JAL_NIB } = {}) => {
    const { player, session } = startAt(4);
    tick(player, RESUME_TICKS);
    const blob = [...session.npcs].find((npc) => npc.id === Npcs.JAL_AK);
    blob.moveTo(new Location(blobTile[0], blobTile[1], 0));
    [...session.npcs].filter((npc) => npc !== blob).forEach(kill);
    world.blockedTiles = new Set(blocked.map(([x, y]) => `${x},${y}`));
    // A monster standing on the tile (the double-blob waves' transients).
    for (const [x, y] of occupied) {
      const other = run.spawn(session, squatter, { x, y });
      other.setHitpoints(25);
    }
    player.moveTo(new Location(playerTile[0], playerTile[1], 0));
    kill(blob);
    tick(player, BODY_TICKS);
    const at = (id) => {
      const npc = [...session.npcs].find((other) => other.id === id);
      return npc && [npc.getLocation().getX() - blobTile[0], npc.getLocation().getY() - blobTile[1]];
    };
    const offsets = { ket: at(Npcs.JAL_AKREK_KET), xil: at(Npcs.JAL_AKREK_XIL), mej: at(Npcs.JAL_AKREK_MEJ) };
    world.blockedTiles = undefined;
    run.leave(player);
    return offsets;
  };

  // A, player east: Xil on the corpse's centre, Mej on its north-east corner, Ket beside Xil.
  assert.deepEqual(splitAt([2271, 5353], [2276, 5354]), { ket: [1, 1], xil: [1, 1], mej: [2, 2] });
  // B, player due north: the train stands up the blob's north side.
  assert.deepEqual(splitAt([2273, 5348], [2273, 5353]), { ket: [0, 1], xil: [0, 2], mej: [1, 2] });
  // F, player due west: Ket outside the west edge, Xil on the south-west corner.
  assert.deepEqual(splitAt([2273, 5348], [2270, 5348]), { ket: [-1, 0], xil: [0, 0], mej: [1, 1] });
  // K, player due east and level: the south-east train.
  assert.deepEqual(splitAt([2264, 5334], [2268, 5334]), { ket: [1, 0], xil: [1, 1], mej: [2, 2] });
  // F reaches one tile further west than its nearest recorded row (-2, 0): still the west train.
  // The player stands on the Ket's own tile, so its one-tile chain is exhausted and it takes it anyway.
  assert.deepEqual(splitAt([2273, 5348], [2272, 5348]), { ket: [-1, 0], xil: [0, 0], mej: [1, 1] });
  // H reaches to dy -2, two tiles due south of its nearest recorded row (0, -3): the SSW train.
  assert.deepEqual(splitAt([2273, 5348], [2273, 5346]), { ket: [0, -1], xil: [0, 0], mej: [1, 1] });
  // D, player north-west: Ket's ring tile is under the north pillar (the support NPC standing on it),
  // so it steps to (0,1), as recorded.
  assert.deepEqual(
    splitAt([2277, 5353], [2274, 5354], { blocked: [[2276, 5354]] }),
    { ket: [0, 1], xil: [1, 1], mej: [2, 2] },
  );
  // Dead against the north side of the west support, the player round its south: the Ket's one tile is inside the support, where
  // nothing could reach it. It stays on the corpse's own tile.
  assert.deepEqual(
    splitAt([2258, 5352], [2259, 5347], { blocked: [[2258, 5351]] }),
    { ket: [0, 0], xil: [1, 0], mej: [2, 1] },
  );
  // A 1x1 monster on the Xil's corner sends it one step along its chain, onto the Mej's tile (stacking).
  assert.deepEqual(
    splitAt([2266, 5338], [2263, 5338], { occupied: [[2266, 5338]] }),
    { ket: [-1, 0], xil: [1, 1], mej: [1, 1] },
  );
  // A 2x2 one covers both of the Xil's tiles: with its chain exhausted it takes the first tile anyway,
  // and the Mej steps past it.
  assert.deepEqual(
    splitAt([2266, 5338], [2263, 5338], { occupied: [[2266, 5338]], squatter: Npcs.JAL_MEJRAH }),
    { ket: [-1, 0], xil: [0, 0], mej: [2, 2] },
  );
});

test('a hit on Jal-Zek plays its ready animation two ticks out, not the resurrect', () => {
  const player = new FakePlayer();
  const mager = new FakeNpc(Npcs.JAL_ZEK, new Location(2270, 5340, 0));
  run.hitReaction({ attacker: player, target: mager });
  assert.deepEqual([mager.animations.at(-1)], [7609], 'jalakxil_ready, not 7611');
  assert.equal(mager.animationDelays?.at(-1) ?? 52, 52);
  // Zuk flinches with the recorded weapon's flight: 5 cycles a tile from the player plus 36
  // (live: 76 at 8 tiles, 91 at 11).
  const zuk = new FakeNpc(Npcs.TZKAL_ZUK, new Location(2268, 5364, 0));
  for (const [tiles, delay] of [[8, 76], [11, 91]]) {
    player.moveTo(new Location(2268, 5364 + tiles, 0));
    run.hitReaction({ attacker: player, target: zuk });
    assert.equal(zuk.animations.at(-1), 7565, 'zuk_defend');
    assert.equal(zuk.animationDelays.at(-1), delay, `${tiles} tiles out`);
  }
  const nibbler = new FakeNpc(Npcs.JAL_NIB, new Location(2266, 5346, 0));
  nibbler.animations.length = 0;
  run.hitReaction({ attacker: player, target: nibbler });
  assert.deepEqual(nibbler.animations, [], 'only the two the run animates itself');
});

test("the Zuk transition runs on live's offsets: the box, the teleport, Zuk, the walls, the roar, the wave", () => {
  const { player, session } = startAt(69);
  const start = world.cycle;
  tick(player, RESUME_TICKS + 1);
  const box = player.boxes.at(-1);
  assert.deepEqual([box[0] - (start + RESUME_TICKS), box[1], box[2]], [0, 'A great power is starting to shake the cavern...', false]);
  assert.ok(player.songs.some(([, id]) => id === 147), 'the music goes to silence');
  assert.equal(player.fadeArgs.at(-1)[1][1], 255, 'the screen fades out');

  tick(player);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2271, 5356], 'teleported two ticks after the box');
  assert.equal(player.varbits.get(4606), 1, 'the cutscene varbits');
  assert.equal(player.varbits.get(542), 1);
  assert.ok(player.sounds.some(([, id]) => id === 1678), 'the rumble');

  tick(player);
  const lookAt = player.camera?.find(([kind]) => kind === 'lookAt');
  const moveTo = player.camera?.find(([kind]) => kind === 'moveTo');
  assert.ok(lookAt, 'the camera looks north three ticks after the box');
  assert.deepEqual([lookAt[2], lookAt[3], lookAt[4]], [2268, 5368, 140], 'at the rock face over Zuk');
  assert.deepEqual([moveTo[2], moveTo[3], moveTo[4]], [2275, 5347, 1000], 'from south-east above the arena');
  assert.deepEqual([lookAt[5].rate, lookAt[5].rate2], [0, 100], 'turning at rate 100');

  tick(player);
  assert.ok(session.zuk.zuk, 'Zuk four ticks after the box');
  assert.equal(session.zuk.zuk.animations.at(-1), 7563, 'his spawn sequence');
  assert.equal(player.varbits.get(5652), 1, 'the prison roof hidden');
  // Keh's line goes with him, held: live sends it under his scared head with its own <br> and no
  // continue button at all (inferno2 [1014]).
  assert.deepEqual(player.heldLines.at(-1), [7690,
    "No! TzKal-Zuk's prison is breaking down. There's<br>nothing I can do for you now, JalYt!",
    'Tzhaar-Ket-Keh', 597], 'the cutscene line, held');

  tick(player);
  assert.ok(player.sounds.some(([, id]) => id === 1487), 'the explosion at +15');
  const wallAnims = world.objects.size;
  assert.ok(wallAnims > 0);
  tick(player);
  assert.ok(player.sounds.some(([, id]) => id === 3686), 'the roar at +16');

  const placed = new Set(world.objects);
  tick(player, 6);
  assert.equal(player.varbits.get(542), 0, 'the cutscene off twelve ticks after the box');
  assert.equal(player.varbits.get(6719), 0);
  assert.ok(player.camera?.some(([kind]) => kind === 'unlock'), 'the camera unlocked');
  assert.ok(player.camera?.some(([kind]) => kind === 'reset'), 'and back with the player');
  assert.equal(player.overlay, 596, 'the health overlay');
  assert.ok(player.messages.some((message) => message.includes('Wave: 69')));
  assert.deepEqual(player.closedChatboxes.at(-1).slice(1), [231], 'the cutscene line closed with it');
  // The rocks that fell come to rest over their own tiles, state 3 (inferno2 [1022]).
  assert.deepEqual([...world.objects].filter((object) => !placed.has(object)).map((object) => object.id).sort(),
    [30345, 30346]);
  assert.equal(session.zuk.nextAttackAt, session.zuk.spawnAt + 21, "Zuk's first attack 21 ticks after he appears");
  run.leave(player);
});

test('the two falling walls animate with their own sequences, 7559 right and 7560 left', () => {
  const { player, session } = startAt(69);
  const animations = [];
  player.packets.sendObjectAnimation = (object, animation) => {
    animations.push([object.id, animation.id]);
    return player.packets;
  };
  tick(player, RESUME_TICKS + 5);
  assert.deepEqual(animations.sort(), [[30343, 7559], [30344, 7560]]);
  run.leave(player);
});

test("Zuk's attacks carry their two area sounds: the cast at the muzzle, the hit where it lands", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 23);
  player.areaSounds = [];
  tick(player, 21);
  const cast = player.areaSounds.find(([, id]) => id === 155);
  const hit = player.areaSounds.find(([, id]) => id === 156);
  assert.deepEqual([cast[2], cast[3], cast[5]], [2271, 5367, 15], 'fireblast_cast_and_fire at the muzzle, range 15');
  assert.equal(hit[5], 10, 'fireblast_hit, range 10');
  assert.ok(hit[4] > 0, 'delayed by the projectile flight');
  run.leave(player);
});

test("a provoked Jal-MejJak rains its fire in front of itself, not at the player", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 12); // through the transition: Zuk is fighting from here
  const zuk = session.zuk.zuk;
  zuk.setHitpoints(470);
  tick(player); // the summoned Jad
  zuk.setHitpoints(230);
  tick(player); // then the healers
  const healers = session.zuk.healers;
  assert.equal(healers.length, 4);
  // Live sends the enrage message with the healers' appearance (inferno2 [1867]).
  assert.ok(player.messages.includes('TzKal-Zuk has become enraged and is fighting for his life.'),
    'the enrage message');
  const healer = healers[0];
  healer.__infernoAngry = true;
  player.moveTo(new Location(2271, 5330, 0)); // far south, away from the healers
  world.areaProjectiles.length = 0;
  tick(player, 3);
  const blasts = world.areaProjectiles.filter((shot) => shot.id === 660);
  assert.ok(blasts.length >= 3);
  for (const blast of blasts) {
    const dy = blast.to.getY() - healer.getLocation().getY();
    const dx = blast.to.getX() - healer.getLocation().getX();
    assert.ok(dy >= -8 && dy <= -5, `a blast ${dy} tiles south of the healer`);
    assert.ok(Math.abs(dx) <= 4, 'and within its own column');
  }
  run.leave(player);
});

test("a blast lands as the meteor's own explosion on its tile, with the fireblast's hit sound", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 12); // through the transition: Zuk is fighting from here
  const zuk = session.zuk.zuk;
  zuk.setHitpoints(470);
  tick(player); // the summoned Jad
  zuk.setHitpoints(230);
  tick(player); // then the healers
  const healer = session.zuk.healers[0];
  healer.__infernoAngry = true;
  world.random = 0; // every roll its floor: three blasts, the first at (healer.x - 4, y - 5)
  // Live (inferno2 [1877], all 63 of its blasts): the spark lands flat - off at once, three
  // ticks in the air, from height 70 to 0 - and explodes as wild_falloff_meteor_blast (659) on
  // the tile with fireblast_hit (156) at range 8.
  player.moveTo(new Location(healer.getLocation().getX() - 4, healer.getLocation().getY() - 5, 0));
  world.areaProjectiles.length = 0;
  player.graphics = [];
  player.areaSounds = [];
  tick(player, 3); // the provoked healer's volley
  const blasts = world.areaProjectiles.filter((shot) => shot.id === 660);
  assert.equal(blasts.length, 3, 'the provoked healer fires its three');
  for (const blast of blasts) {
    assert.equal(blast.delay, 0, 'a blast leaves at once');
    assert.equal(blast.speed, 90, 'and flies a flat three ticks');
    assert.equal(blast.startHeight, 18, 'from packet height 70 (the engine quarters it)');
    assert.equal(blast.endHeight, 0, 'to the floor');
  }
  assert.equal(player.graphics.length, 0, 'nothing has landed yet');
  tick(player, 3); // the volley's impacts
  for (const blast of blasts) {
    assert.ok(player.graphics.some(([, id, x, y]) => id === 659 && x === blast.to.getX() && y === blast.to.getY()),
      'the meteor blast graphic on its landing tile');
    assert.ok(player.areaSounds.some(([, id, x, y, , radius]) => id === 156 && x === blast.to.getX() && y === blast.to.getY() && radius === 8),
      'the fireblast hit sound beside it');
  }
  assert.equal(player.hitpoints, 99 - 5, 'burned by the blast it stood in');
  // The blast lands whatever becomes of the healer in flight (inferno2 [1919]-[1922]): the
  // second volley, already in the air once the healer is killed, still explodes.
  kill(healer);
  player.graphics = [];
  tick(player, 3);
  assert.equal(player.graphics.filter(([, id]) => id === 659).length, 3, 'a volley past its healer still explodes');
  run.leave(player);
});

test("the glyph sweeps west from the centre and turns only at a wall, on live's stands", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 4); // Zuk and the glyph appear with the intro
  const { glyph } = session.zuk;
  // The first sweep is west (inferno2 [1023]) - Zuk's attacks then only ever catch the glyph at
  // the six anchors of the 60-tick period against his 10-tick cadence, which the four pre-healer
  // safespots ride; a coin flip here put tsps4's whole fight out of phase.
  let waited = 0;
  while (glyph.walkingTo?.x === 2270 && waited++ < 12) tick(player); // past its walk to the rest
  assert.deepEqual(glyph.walkingTo, { x: 2257, y: 5360 }, 'the first sweep goes west');
  // A wall stand: live rests five position-ticks (inferno2 [51]-[55]); the queue's own tick of
  // latency is one of them, so three are counted - the fourth tick below still holds the rest.
  glyph.moveTo(new Location(2257, 5360, 0));
  tick(player, 4);
  assert.deepEqual(glyph.walkingTo, { x: 2257, y: 5360 }, 'still resting at the west wall');
  tick(player);
  assert.deepEqual(glyph.walkingTo, { x: 2283, y: 5360 }, 'then east');
  glyph.moveTo(new Location(2283, 5360, 0));
  tick(player, 4);
  assert.deepEqual(glyph.walkingTo, { x: 2283, y: 5360 }, 'the east wall rests the same');
  tick(player);
  assert.deepEqual(glyph.walkingTo, { x: 2257, y: 5360 }, 'and back west');
  run.leave(player);
});

test('Jal-MejJak heal Zuk with the tzhaar_heal spotanim on him, not on themselves', () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 12); // through the transition: Zuk is fighting from here
  const zuk = session.zuk.zuk;
  const graphics = [];
  zuk.performGraphic = (graphic) => graphics.push([graphic.id, graphic.height]);
  zuk.setHitpoints(470);
  tick(player);
  zuk.setHitpoints(230);
  world.sent.length = 0;
  player.areaSounds = [];
  tick(player, 4);
  assert.ok(graphics.some(([id, height]) => id === 444 && height === 256), 'tzhaar_heal at height 256');
  // Live's heal (inferno2 [1871]): off at once, a flat three ticks in the air, height 70 to 128,
  // with the fireblast's cast sound at the healer's own tile.
  const heal = world.sent.filter((shot) => shot.id === 660);
  assert.ok(heal.length > 0, 'the healers fire their heals');
  for (const shot of heal) {
    assert.equal(shot.start, 0, 'a heal leaves at once');
    assert.equal(shot.end, 90, 'and flies a flat three ticks');
    assert.equal(shot.startHeight, 18, 'from packet height 70');
    assert.equal(shot.endHeight, 32, 'to 128 over Zuk');
  }
  assert.ok(player.areaSounds.some(([, id, , , delay, radius]) => id === 155 && delay === 51 && radius === 8),
    'the fireblast cast sound at the healer');
  run.leave(player);
});

test('a collapsing pillar is heard: 100_cauldron_explodes, range 10, at the pillar + (1,1)', () => {
  const { player, session } = startAt(1);
  tick(player, RESUME_TICKS);
  const support = session.supports[0];
  player.areaSounds = [];
  support.npc.setHitpoints(0);
  tick(player);
  const sound = player.areaSounds.find(([, id]) => id === 1021);
  assert.ok(sound, 'the collapse sound, mid-run included');
  assert.deepEqual([sound[2], sound[3], sound[5]], [support.x + 1, support.y + 1, 10]);
  run.leave(player);
});

test('a Jal-MejRah saps run energy every bite and, on a chance of the ones that land, every combat stat (Wiki)', () => {
  const player = new FakePlayer();
  player.prayers = new Set();
  const bat = new FakeNpc(Npcs.JAL_MEJRAH, new Location(2270, 5340, 0));
  const method = new (world.providers.get(Npcs.JAL_MEJRAH))();
  assert.equal(method.attackDistance(bat), 4, 'Wiki (Jal-MejRah): "a very short attack range, at only 4 squares"');
  const lands = () => {
    world.hits.length = 0;
    method.start(bat, player);
    method.hits(bat, player);
    tick(player, 2);
  };
  // The five combat stats the Wiki's sentence names, by FakePlayer's Skill ids.
  const stats = () => [0, 2, 1, 4, 6].map((skill) => player.getSkillManager().getCurrentLevel(skill));
  world.random = 0;
  lands();
  assert.equal(player.runEnergy, 97, '3 run energy a bite, hitting or not');
  assert.deepEqual(stats(), [98, 98, 98, 98, 98], 'and every combat stat by one, not one of them');
  assert.equal(bat.getCurrentLevel(0), 10, 'the bat takes nothing for itself');
  lands();
  assert.deepEqual(stats(), [97, 97, 97, 97, 97], 'the stats keep draining');

  // The Wiki's "chance": the roll is one bite in ten, and a bite that misses (a blue 0) takes nothing.
  world.randoms = [5]; // not the one roll in ten
  lands();
  assert.deepEqual(stats(), [97, 97, 97, 97, 97], 'the roll that misses the chance drains nothing');
  world.hitDamage = 0;
  world.random = 0;
  lands();
  assert.deepEqual(stats(), [97, 97, 97, 97, 97], 'a missed bite drains no stat');
  assert.equal(player.runEnergy, 88, 'its run energy still goes');
  delete world.hitDamage;

  player.prayers = new Set([17]);
  player.runEnergy = 100;
  const energy = player.runEnergy;
  lands();
  assert.equal(player.runEnergy, energy, 'Protect from Missiles stops the drain');
  assert.deepEqual(stats(), [97, 97, 97, 97, 97], 'and the stats with it');
});

test('a Jal-Zek that raises the dead skips an attack cycle, then keeps its cadence', () => {
  const { player, session } = startAt(36);
  tick(player, RESUME_TICKS);
  const mager = [...session.npcs].find((npc) => npc.id === Npcs.JAL_ZEK);
  const bat = [...session.npcs].find((npc) => npc.id === Npcs.JAL_MEJRAH);
  kill(bat);
  tick(player, BODY_TICKS);
  mager.attackSpeedTicks = 4;
  const method = new (world.providers.get(Npcs.JAL_ZEK))();
  world.random = 0;
  method.start(mager, player);
  assert.equal(mager.attackDelay, 8, '8 after a resurrect');
  assert.equal(mager.hasFlag('combat:keep-facing'), true, 'facing the revival tile through the pause');
  method.start(mager, player);
  assert.equal(mager.attackDelay, 4, 'the cycle after that is its usual 4 again');
  assert.equal(mager.hasFlag('combat:keep-facing'), false, 'and it turns back to the player');
  assert.equal(method.attackSpeed(mager), 4, 'the engine reads the plain cadence whenever it asks');
  run.leave(player);
});

test("a Jad's melee swing delays only the attack that follows it", () => {
  const player = new FakePlayer();
  player.moveTo(new Location(2266, 5347, 0)); // adjacent to the Jad
  const method = new (world.providers.get(Npcs.JALTOK_JAD))();
  const jad = new FakeNpc(Npcs.JALTOK_JAD, new Location(2265, 5347, 0));
  world.random = 1; // adjacent and the roll says melee
  method.start(jad, player);
  assert.equal(method.style, CombatType.MELEE);
  assert.equal(jad.attackDelay, 4, 'the next attack is 4 ticks out (Wiki: melee every 4)');
  method.start(jad, player);
  assert.equal(jad.attackDelay, 4, 'melee again: still 4');
  // The attack after a ranged one is back on the cadence - the old code left the melee's 4
  // sticking, so the Jad hit every 4 ticks twice in a row.
  jad.__infernoAttackTicks = 9;
  player.moveTo(new Location(2280, 5338, 0)); // out of melee reach
  world.random = 0;
  method.start(jad, player);
  assert.equal(method.style, CombatType.RANGED);
  assert.equal(jad.attackDelay, 9, 'a ranged attack restores the trio cadence');
  delete jad.__infernoAttackTicks;
  method.style = CombatType.MELEE; // the engine asks with the previous attack's style still set
  assert.equal(method.attackSpeed(jad), 8, 'attackSpeed keeps the cadence, melee or not');
  world.random = 0;
});

test('a TzKal-Zuk task makes every creature of the run on task, and cast no kill', () => {
  // The wiring: the plugin answers the Slayer plugin's `slayer:on-task-match`, which is the only way
  // the helmet's boost reaches the waves (tests/slayer.test.cjs drives the other end).
  assert.ok(world.hooks.onCustomEvent.includes(run.onTaskMatch), 'the plugin answers slayer:on-task-match');
  const { player, session } = startAt(12);
  const creature = [...session.npcs][0];
  const request = { player, task: { taskId: 105 }, npc: creature, onTask: false };
  run.onTaskMatch(request);
  assert.equal(request.onTask, true, 'the helmet boost covers the waves');

  const wrongTask = { player, task: { taskId: 96 }, npc: creature, onTask: false };
  run.onTaskMatch(wrongTask);
  assert.equal(wrongTask.onTask, false, 'another task is another task');

  const outside = { player: new FakePlayer(), task: { taskId: 105 }, npc: creature, onTask: false };
  run.onTaskMatch(outside);
  assert.equal(outside.onTask, false, 'no run, no match');

  const byId = { player, task: { taskId: 105 }, npcId: Npcs.JAL_AK, onTask: false };
  run.onTaskMatch(byId);
  assert.equal(byId.onTask, true, 'asked by id inside the arena');
  run.leave(player);
});

test("a digging meleer reads the player's tile from the tick before it digs, and keeps it", () => {
  const { player, session } = startAt(9);
  tick(player, RESUME_TICKS);
  const meleer = [...session.npcs].find((npc) => npc.id === Npcs.JAL_IMKOT);
  // Walk the player south one tile a tick into and through the dig, so the tile at the dig and
  // the tile at the rise never agree: live pins the rise tile as the meleer goes under.
  let digs = 0;
  let anchor = null;
  for (let step = 0; step < 60 && !digs; step++) {
    player.moveTo(new Location(2271, 5343 - Math.min(step, 8), 0));
    const wasUp = meleer.untargetable !== true;
    if (wasUp) anchor = session.previousPlayerTile; // the tile this tick's dig, if it digs, reads
    tick(player);
    if (wasUp && meleer.untargetable === true) digs++;
  }
  assert.equal(digs, 1, 'it dug');
  for (let step = 0; step < 4; step++) { // the player keeps moving under it
    player.moveTo(new Location(2271, 5334 - step, 0));
    tick(player);
  }
  const at = meleer.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [anchor.getX() - 3, anchor.getY() - 3],
    "its north-east tile lands on the tile the player stood on the tick before it dug");
  run.leave(player);
});

test('the music with the waves: silence and the jingle at the completion, the track back two ticks on', () => {
  const { player, session } = startAt(1);
  const start = world.cycle;
  tick(player, RESUME_TICKS);
  // Live's resumed run: the track on the login's 4th recorded tick, "Wave:" on its 15th.
  assert.ok(player.songs.some(([tickAt, id]) => tickAt === start + 5 && id === 500), 'a resumed run opens with the track');
  player.songs = [];
  player.jingles = [];
  killWave(session);
  tick(player, BODY_TICKS);
  const completedAt = world.cycle;
  assert.ok(player.songs.some(([tickAt, id]) => tickAt === completedAt && id === 147), 'the completion silences it');
  assert.ok(player.jingles.some(([tickAt, id]) => tickAt === completedAt && id === 76), 'and jingles');
  player.songs = [];
  tick(player, 6);
  assert.equal(player.songs.length, 0, 'the message tick carries no song');
  tick(player, 2);
  assert.ok(player.songs.some(([tickAt, id]) => tickAt === completedAt + 8 && id === 500),
    'the track again, two ticks after the next wave\'s message');
  player.songs = [];
  tick(player, 501); // the replay loop: live re-sends the track every ~501 ticks (three samples)
  assert.ok(player.songs.some(([, id]) => id === 500), 'replayed, so a long wave\'s music never just stops');
  run.leave(player);
});

test('a Jal-Nib gnawing a support is heard: lavabeast_attack at it, no hit sound of its own', () => {
  const { player, session } = startAt(1);
  tick(player, RESUME_TICKS);
  const nibbler = [...session.npcs].find((npc) => npc.id === Npcs.JAL_NIB);
  const support = session.supports[0].npc;
  const method = new (world.providers.get(Npcs.JAL_NIB))();
  player.areaSounds = [];
  player.sounds = [];
  method.start(nibbler, support);
  method.hits(nibbler, support);
  const at = nibbler.getLocation();
  assert.ok(player.areaSounds.some(([, id, x, y, , radius]) =>
    id === 595 && x === at.getX() && y === at.getY() && radius === 7), 'lavabeast_attack, range 7, at the nibbler');
  // No lavabeast_hit of its own: live played 597 on only 13 of its 251 support attacks, and those
  // are the player's hits landing on the support the same tick (the engine's own hit sound).
  assert.ok(!player.sounds.some(([, id]) => id === 597), 'no hit sound on the support');
  run.leave(player);
});

test('the Jal-AkRek keep facing the player, walking or standing, not the tile they appeared on', () => {
  const { player, session } = startAt(4);
  tick(player, RESUME_TICKS);
  const blob = [...session.npcs].find((npc) => npc.id === Npcs.JAL_AK);
  kill(blob);
  tick(player, BODY_TICKS);
  player.moveTo(new Location(2269, 5341, 0)); // the player moves after the split
  tick(player);
  for (const id of [Npcs.JAL_AKREK_MEJ, Npcs.JAL_AKREK_XIL, Npcs.JAL_AKREK_KET]) {
    const akrek = [...session.npcs].find((npc) => npc.id === id);
    assert.equal(akrek.interaction, player, 'facing the player, kept on it every tick');
    assert.equal(akrek.hasFlag('interaction:keep'), true, 'held past the engine\'s reach');
    assert.equal(akrek.faced, undefined, 'no tile facing: live sends `facing player=`');
  }
  run.leave(player);
});

test("a Zuk healer turns on its aggroer, and the player's attack on it stops with the turn", () => {
  const zuk = require('../plugins/minigames/inferno/Zuk.Inferno');
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 12);
  session.zuk.zuk.setHitpoints(470);
  tick(player);
  session.zuk.zuk.setHitpoints(230);
  tick(player);
  const healer = session.zuk.healers[0];
  assert.deepEqual(healer.faced, { x: 2271, y: 5367 }, 'facing Zuk while it heals him');
  player.target = healer; // the player is attacking it
  zuk.provoke({ attacker: player, target: healer });
  assert.equal(healer.__infernoAngry, true, 'angry');
  tick(player);
  assert.deepEqual(healer.faced, { x: player.getLocation().getX(), y: player.getLocation().getY() }, 'it turns to its attacker');
  assert.equal(player.target, null, "and the player's attack stops");
  assert.equal(player.attacksStopped ?? 0, 1, 'the interaction dropped, as live leaves them to click again');
  run.leave(player);
});

test("TzHaar-Ket-Rak's challenges get no TzKal-Zuk task bonus: the arena is not the Inferno", () => {
  const challenger = new FakePlayer();
  challenger.moveTo(new Location(2270, 5344, 0)); // inside the arena bounds, but no run
  const jad = new FakeNpc(Npcs.JALTOK_JAD, new Location(2269, 5349, 0));
  const request = { player: challenger, task: { taskId: 105 }, npc: jad, onTask: false };
  run.onTaskMatch(request);
  assert.equal(request.onTask, false, 'no run: no match, challenges included');
  const byId = { player: challenger, task: { taskId: 105 }, npcId: Npcs.JALTOK_JAD, onTask: false };
  run.onTaskMatch(byId);
  assert.equal(byId.onTask, false);
});

test("Zuk's fireball is decided when it is fired: the shield then is the shield that eats it", () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 12);
  const { zuk, glyph } = session.zuk;
  glyph.moveTo(new Location(2270, 5360, 0));
  world.random = 50;
  // Fired at out in the open, ducked behind the glyph before it lands: still struck.
  player.moveTo(new Location(2271, 5350, 0));
  const before = player.getHitpoints();
  let sent = world.sent.length;
  for (let i = 0; i < 30 && world.sent.length === sent; i++) tick(player);
  assert.ok(world.sent.length > sent, 'Zuk fired');
  assert.equal(world.sent.at(-1).target, player, 'the fireball flies at the exposed player');
  assert.equal(world.sent.at(-1).angle, 0, 'a flat arc, as live sends it');
  player.moveTo(new Location(2271, 5357, 0)); // ducked behind the glyph's middle in flight
  tick(player, 8);
  assert.ok(player.getHitpoints() < before, 'exposed at the launch: struck however it ends');
  // Fired at while shielded, stepped out before it lands: eaten.
  const sentBefore = world.sent.length;
  for (let i = 0; i < 30 && world.sent.length === sentBefore; i++) tick(player);
  assert.ok(world.sent.length > sentBefore, 'Zuk fired again');
  assert.equal(world.sent.at(-1).target, glyph, 'the fireball is locked onto the glyph');
  const shielded = player.getHitpoints();
  player.moveTo(new Location(2271, 5347, 0)); // out from behind in flight
  tick(player, 8);
  assert.equal(player.getHitpoints(), shielded, 'covered at the launch: the shield takes it');
  run.leave(player);
});

// --- A TzKal-Zuk Slayer task (#7974): his credit and XP, and a lost run ending it.

/** Every `name` event's payload until the test ends. */
function listen(t, name, listener = null) {
  const seen = [];
  const record = (event) => { seen.push(event); listener?.(event); };
  world.listeners.set(name, [...(world.listeners.get(name) ?? []), record]);
  t.after(() => world.listeners.set(name, world.listeners.get(name).filter((each) => each !== record)));
  return seen;
}

test("a TzKal-Zuk task: his kill is credited after his kill count, as he falls, and gives the Wiki's 101,890 Slayer XP with the recorded line", (t) => {
  assert.ok(world.hooks.onCustomEvent.includes(run.zukSlayerXp), 'the plugin answers slayer:task-kill');
  const { player, session } = startAt(69);
  const orderAtCredit = [];
  const credits = listen(t, 'slayer:credit-kill', () => orderAtCredit.push([...world.events]));
  const leaves = listen(t, 'slayer:leave-task-area');
  tick(player, 21);
  const zuk = session.zuk.zuk;
  kill(zuk);
  for (let i = 0; i < 4 && credits.length === 0; i++) tick(player);
  assert.equal(credits.length, 1, 'credited once, with the kill');
  assert.equal(credits[0].player, player);
  assert.equal(credits[0].npc, zuk);
  const events = orderAtCredit[0];
  // rsprox 199: the duration and kill count lines, then the Slayer reward line and its XP, on one tick.
  assert.ok(events.lastIndexOf('combat-achievements:kill') > -1, 'after the kill count');
  assert.ok(player.messages.some((message) => message.startsWith('Duration:')), 'and the duration line');

  const reward = { player, npcId: Npcs.TZKAL_ZUK, xp: 1200 };
  run.zukSlayerXp(reward);
  assert.equal(reward.xp, run.ZUK_SLAYER_XP);
  assert.equal(run.ZUK_SLAYER_XP, 101890);
  assert.equal(player.messages.at(-1), 'You are granted an extra reward of 100k Slayer XP for slaying TzKal-Zuk.');
  const other = { player, npcId: Npcs.JALTOK_JAD, xp: 350 };
  run.zukSlayerXp(other);
  assert.equal(other.xp, 350, 'only Zuk');

  tick(player, 8);
  assert.equal(run.sessionOf(player), null, 'control: the run is over');
  assert.equal(leaves.length, 0, 'a won run keeps the rest of a task of 2 or 3');
});

test('a lost run - the leave prompt, or a death - ends a TzKal-Zuk task, naming the Inferno', (t) => {
  const leaves = listen(t, 'slayer:leave-task-area');
  const left = startAt(12);
  run.leave(left.player);
  assert.deepEqual(leaves.map(({ player, npcId, message }) => [player, npcId, message]), [[left.player, Npcs.TZKAL_ZUK, 'the Inferno']]);
  const died = startAt(12);
  tick(died.player, RESUME_TICKS);
  died.player.setHitpoints(0);
  run.runDeath({ player: died.player, handled: false });
  assert.equal(leaves.length, 2, 'a death too');
  assert.equal(leaves[1].player, died.player);
  assert.equal(run.sessionOf(died.player), null, 'control: the run is over');
});

test('a death on the tick of his killing hit still credits a TzKal-Zuk task, once, with the pay-out', (t) => {
  const credits = listen(t, 'slayer:credit-kill');
  const leaves = listen(t, 'slayer:leave-task-area');
  const { player, session } = startAt(69);
  tick(player, 21);
  const zuk = session.zuk.zuk;
  kill(zuk);
  player.setHitpoints(0);
  run.runDeath({ player, handled: false });
  assert.equal(run.sessionOf(player), null, 'control: the death paid the win');
  assert.equal(player.items.get(Items.INFERNAL_CAPE), 1, 'control: the cape');
  assert.deepEqual(credits.map(({ npc }) => npc), [zuk], 'credited with the pay-out');
  tick(player, 6);
  assert.equal(credits.length, 1, 'and only once');
  assert.equal(leaves.length, 0, 'a win');
});

test('a failed jump never unlocks a later movement hold or closes a replacement overlay', () => {
  const player = new FakePlayer({ [entry.ATTR_SACRIFICED]: true });
  entry.jumpIn({ player });
  tick(player, 7);
  player.movement.setBlockMovement(true);
  player.packets.sendSubInterface((161 << 16) | 1, 77);
  player.setHitpoints(0);
  tick(player, 20);
  assert.equal(run.sessionOf(player), null);
  assert.equal(player.overlay, 77);
  assert.equal(player.movement.blocked, true);
});

test('a crystal during the Zuk introduction cleans up the camera and only its own holds', () => {
  const { player, session } = startAt(69);
  tick(player, RESUME_TICKS + 4);
  player.packets.sendSubInterface((161 << 16) | 1, 77);
  player.movement.setBlockMovement(true);
  player.packets.getBusyWrites = () => 1;
  const request = { player };
  require('../plugins/minigames/inferno/EscapeCrystal.Inferno').escape(request);
  assert.equal(request.escaped, true);
  assert.equal(session.area.isDestroyed(), true);
  assert.equal(player.movement.blocked, true);
  assert.equal(player.varbits.get(12393), 1);
  assert.equal(player.overlay, 77);
  assert.equal(player.camera.at(-1)[0], 'reset');
});

test('a dead player cannot consume a crystal or bypass the death handler', () => {
  const { player, session } = startAt(2);
  player.setHitpoints(0);
  const request = { player, escaped: false };
  require('../plugins/minigames/inferno/EscapeCrystal.Inferno').escape(request);
  assert.equal(request.handled, true);
  assert.equal(request.escaped, false);
  assert.ok(run.sessionOf(player) === session);
  run.runDeath({ player });
  assert.equal(session.area.isDestroyed(), true);
});

test('a late exit from the previous run cannot end the new one', () => {
  const { player } = startAt(1);
  entry.exitCave({ player });
  const yes = world.prompt.pairs[1];
  run.leave(player);
  run.enter(player);
  const session = run.sessionOf(player);
  if (world.prompt.beforeSelect?.(0) !== false) yes(player);
  assert.ok(run.sessionOf(player) === session);
  run.leave(player);
});

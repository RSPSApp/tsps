// Run after `yarn build`: node --test tests/colosseum.test.cjs
const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const Shared = require('../plugins/minigames/colosseum/Shared.Colosseum');
const Waves = require('../plugins/minigames/colosseum/Waves.Colosseum');
const Modifiers = require('../plugins/minigames/colosseum/Modifiers.Colosseum');
const Run = require('../plugins/minigames/colosseum/Run.Colosseum');
const Lobby = require('../plugins/minigames/colosseum/Lobby.Colosseum');
const Arena = require('../plugins/minigames/colosseum/Arena.Colosseum');
const Enemies = require('../plugins/minigames/colosseum/Enemies.Colosseum');
const Effects = require('../plugins/minigames/colosseum/ModifierEffects.Colosseum');
const Hazards = require('../plugins/minigames/colosseum/Hazards.Colosseum');
const Sol = require('../plugins/minigames/colosseum/SolHeredit.Colosseum');
const CombatAchievements = require('../plugins/minigames/colosseum/CombatAchievements.Colosseum');
const Patterns = require('../plugins/minigames/colosseum/SolPatterns.Colosseum');
const Scoreboard = require('../plugins/minigames/colosseum/Scoreboard.Colosseum');

const allPlayers = [];
const hooks = { objects: {}, npcs: {}, buttons: [], prompts: [], dialogues: [], variants: [], custom: {}, login: [], death: [], drops: [], attack: [], emitted: [], npcDeath: [] };
const spawned = [];
let nextIndex = 1;

function fakeNpc(id, x, y) {
  const npc = {
    id, index: nextIndex++, location: new Location(x, y, 0), hp: 10, registered: true, chats: [], anims: [], target: null,
    getId: () => id,
    getIndex: () => npc.index,
    getLocation: () => npc.location,
    moveTo(location) { npc.location = location; },
    getHitpoints: () => npc.hp,
    setHitpoints(value) { npc.hp = value; },
    isRegistered: () => npc.registered,
    isPlayer: () => false,
    isNpc: () => true,
    getAsNpc: () => npc,
    // The real PendingHit rolls accuracy through these; the fake levels just have to exist.
    getDefenceLevel: () => 1,
    getCurrentLevel: () => 1,
    getRollFactor: () => 1,
    getDefenceRollFactor: () => 1,
    getCurrentMaxHit: () => 1,
    getCurrentDefinition: () => ({ getStats: () => Array(20).fill(0) }),
    setArea() {},
    attributes: new Map(),
    setAttribute(key, value) { npc.attributes.set(key, value); },
    forceChat(text) { npc.chats.push(text); },
    performAnimation(animation) { npc.anims.push(animation.getId?.() ?? animation.id); (npc.animDelays ??= []).push(animation.getDelay?.() ?? animation.delay ?? 0); },
    performGraphic(graphic) { npc.graphics.push(graphic?.getId?.() ?? graphic?.id); npc.graphicHeights.push(graphic?.height ?? 0); },
    graphics: [],
    graphicHeights: [],
    crawling: false,
    setCrawling(value) { npc.crawling = value; },
    faced: null,
    setFace(value) { npc.faced = value; },
    faceTile(location) { npc.faceTileState = { x: location.getX(), y: location.getY() }; },
    interaction: null,
    setMobileInteraction(mobile) { npc.interaction = mobile; },
    splats: [],
    showHitsplat(damage, splat) { npc.splats.push([damage, splat.mine]); },
    slots: new Map(),
    slotHeights: new Map(),
    performGraphicInSlot(slot, graphic) {
      if (graphic) {
        npc.slots.set(slot, graphic.getId?.() ?? graphic.id);
        npc.slotHeights.set(slot, graphic.height);
      } else {
        npc.slots.delete(slot);
        npc.slotHeights.delete(slot);
      }
    },
    delay: 0,
    maxHp: 10,
    getMaxHitpoints: () => npc.maxHp,
    getSize: () => 1,
    getPrivateArea: () => null,
    flags: new Set(),
    moved: false,
    steps: 1,
    preserved: 0,
    setFlag(flag) { npc.flags.add(flag); },
    enabledOps: undefined,
    setEnabledOps(mask) { npc.enabledOps = mask; },
    getEnabledOps() { return npc.enabledOps; },
    modelCustomisation: undefined,
    setModelCustomisation(models) { npc.modelCustomisation = models; },
    headbarsRemoved: [],
    removeHeadbar(id) { npc.headbarsRemoved.push(id); },
    setMovementSteps(steps) { npc.steps = steps; },
    getMovementQueue: () => movementQueue,
    timers: new Map(),
    getTimers: () => ({ registers: (key, ticks) => npc.timers.set(key, ticks) }),
    getCombat: () => ({
      // Combat.attack resets the movement preserve whenever the target changes (Combat.ts);
      // model that, so a preserve placed before attack() is visibly lost.
      attack(target) { if (npc.target !== target) npc.preserved = -1; npc.target = target; },
      getTarget: () => npc.target,
      setAttackDelay(t) { npc.delay = t; },
      preserveMovementForTicks(t) { npc.preserved = t; },
      getSelectedSpell: () => null,
    }),
  };
  const movementQueue = {
    didMoveThisCycle: () => npc.moved,
    setBlockMovement(block) { npc.blockedMovement = block; return movementQueue; },
    reset() {},
  };
  return npc;
}

function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onObjectInteraction: (name, actions) => { hooks.objects[name] = { ...(hooks.objects[name] ?? {}), ...actions }; },
    onBeforeObjectInteraction: (handler) => (hooks.beforeObject ??= []).push(handler),
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
    onNpcRoute: (handler) => (hooks.npcRoute ??= []).push(handler),
    onCanUnequip: () => {},
    onCombatHitRoll: () => {},
    onCombatHitResolved: (handler) => (hooks.hitResolved ??= []).push(handler),
    registerNpcCombatMethodProvider: (ids, method, options) => (hooks.combatMethods ??= []).push({ ids, method, options }),
    onInterfaceActionButton: (ids, handler) => hooks.buttons.push({ ids: [].concat(ids), handler }),
    onNpcDialogueVariant: (handler) => hooks.variants.push(handler),
    onCustomEvent: (name, handler) => (hooks.custom[name] ??= []).push(handler),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onPlayerDeath: (handler) => hooks.death.push(handler),
    onNpcDeath: (handler) => hooks.npcDeath.push(handler),
    onNpcBeforeDeath: (handler) => (hooks.beforeDeath ??= []).push(handler),
    onServerStartup: (handler) => (hooks.startup ??= []).push(handler),
    onPlayerDeathItemDrop: (handler) => hooks.drops.push(handler),
    onCanAttack: (handler) => hooks.attack.push(handler),
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    emitCustomEvent: (name, payload) => {
      hooks.emitted.push([name, payload]);
      if (name === 'npc-dialogue:start') {
        hooks.dialogues.push(payload.variant);
        payload.handled = true;
      }
      if (name === 'echo-boss:configure') payload.configured = hooks.echoConfigure !== false;
      if (name === 'echo-boss:completed') hooks.echoCompleted?.(payload);
      if (name === 'pets:owns') payload.owns = hooks.ownsPet === true;
      if (name === 'pets:award') (hooks.petsAwarded ??= []).push(payload.itemId);
    },
    spawnNpc: ({ id, x, y, face = 6 }) => {
      const npc = fakeNpc(id, x, y);
      npc.face = face;
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { npc.registered = false; },
  };
}

/** Base and current levels by skill index, with the core's temporary cap on base levels. */
function fakeSkills() {
  const base = new Map();
  const current = new Map();
  const caps = new Map();
  const skills = {
    base, current, caps,
    getMaxLevel: (skill) => Math.min(base.get(skill.getIndex()) ?? 99, caps.get(skill.getIndex()) ?? Infinity),
    getCurrentLevel: (skill) => current.get(skill.getIndex()) ?? skills.getMaxLevel(skill),
    setCurrentLevel(skill, level) { current.set(skill.getIndex(), level); return skills; },
    decreaseCurrentLevel(skill, amount, minimum) {
      current.set(skill.getIndex(), Math.max(minimum, skills.getCurrentLevel(skill) - amount));
    },
    setMaxLevelCap(skill, cap) {
      if (cap == null) caps.delete(skill.getIndex());
      else caps.set(skill.getIndex(), cap);
      if (skills.getCurrentLevel(skill) > skills.getMaxLevel(skill)) current.set(skill.getIndex(), skills.getMaxLevel(skill));
      return skills;
    },
  };
  return skills;
}

function fakePlayer(name = 'Gladiator') {
  const varbits = new Map();
  const attributes = new Map();
  const skills = fakeSkills();
  const bonuses = new (PluginManager.getCoreApi().BonusManager)();
  const quickPrayers = { enabled: false, checkActive() {}, setEnabled(on) { this.enabled = on; } };
  const p = {
    skills, damage: [], splats: [], poison: [], venomed: false, inventories: {}, texts: {},
    getSkillManager: () => skills,
    getHitpoints: () => skills.getCurrentLevel(PluginManager.getCoreApi().Skill.HITPOINTS),
    getCombat: () => ({
      getHitQueue: () => ({
        addPendingDamage: (hits) => p.damage.push(...hits.map((hit) => hit.getDamage())),
        // An NPC's hit (Sol's attacks): its damage, and the hit itself, for who dealt it.
        addPendingHit: (hit) => { p.damage.push(hit.getTotalDamage()); (p.pendingHits ??= []).push(hit); },
        hasProcessed: () => false,
        landDueNow() {},
      }),
      getPoisonImmunityTimer: () => ({ finished: () => true }),
      getPoisonClock: () => ({ finished: () => true, isVenomImmune: () => false, clearCounter() {} }),
      getCastSpell: () => null,
      getAutocastSpell: () => null,
    }),
    showHitsplat: (damage, splat) => p.splats.push([damage, splat.mine]),
    anims: [],
    performAnimation: (animation) => p.anims.push(animation.getId?.() ?? animation.id),
    slotGraphics: [],
    performGraphicInSlot: (slot, graphic) => p.slotGraphics.push([slot, graphic?.getId?.() ?? graphic?.id ?? null,
      graphic?.getDelay?.() ?? graphic?.delay ?? 0, graphic?.getHeight?.() ?? graphic?.height ?? 0]),
    graphics: [],
    performGraphic: (graphic) => p.graphics.push([graphic?.getId?.() ?? graphic?.id, 0]),
    faced: null,
    setPositionToFace: (location) => { p.faced = location; },
    // The accuracy rolls read the stance; any non-defensive style will do.
    getFightType: () => ({ getStyle: () => 0, getBonusType: () => 0 }),
    deaths: [],
    appendDeath: () => p.deaths.push(true),
    getRights: () => p.rights ?? null,
    getMovementQueue: () => ({ setClickRunOverride() {}, reset() {} }),
    prayers: [],
    getPrayerActive: () => p.prayers,
    notePrayerSwitched() {},
    getQuickPrayers: () => quickPrayers,
    getAppearance: () => ({ setHeadHint() {} }),
    getBonusManager: () => bonuses,
    equipment: [],
    getEquipment: () => ({ getItems: () => p.equipment }),
    isVenomed: () => p.venomed,
    setVenomed(value) { p.venomed = value; },
    // Already poisoned, so the core starts no poison task on this fake.
    isPoisoned: () => true,
    getPoisonDamage: () => p.poison.at(-1) ?? 0,
    setPoisonDamage(value) { p.poison.push(value); },
    jingles: [], graphics: [],
    location: new Location(1805, 9506, 0), area: null, messages: [], scripts: [], interfaces: [], statements: [], flags: [],
    getUsername: () => name,
    getIndex: () => 7,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => p,
    getSize: () => 1,
    isRegistered: () => true,
    getSession: () => p.session,
    getNpcViewDistance: () => p.npcViewDistance ?? 15,
    setNpcViewDistance(distance) { p.npcViewDistance = distance ?? 15; },
    songs: [], sounds: [], areaSounds: [], chatMessages: [],
    session: {
      sendClientPacket: (buffer) => { (p.clientPackets ??= []).push(buffer); return true; },
      getCurrentMusicTrack: () => -1,
      setCurrentMusicTrack(track) { p.session.currentMusicTrack = track; },
      noteSongSent() {},
    },
    clientPackets: [],
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    setForceMovement(movement) { p.forceMovement = movement; (p.forceMovements ??= []).push(movement); },
    getForceMovement: () => p.forceMovement ?? null,
    getArea: () => p.area,
    setArea(area) { p.area = area; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInterfaceId: () => p.interfaceId ?? -1,
    getEnteredAmountAction: () => p.amountAction,
    setEnteredAmountAction: (action) => { p.amountAction = action; },
    sendMessage: (message) => p.messages.push(message),
    configs: [],
    getDialogueManager: () => ({
      startDialogues: (chain, owner) => { p.statements.push(chain); p.dialogueOwner = owner; p.chatbox = 231; },
      getOwner: () => p.dialogueOwner,
    }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); p.configs.push(['varbit', id, value]); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); p.configs.push(['varp', id, value]); return sender; },
        sendSubInterface: (uid, id) => { p.interfaces.push(id); return sender; },
        sendInterface: (id) => { p.interfaceId = id; p.interfaces.push(id); return sender; },
        // The core's resetInterfaceState clears busy on every main modal close.
        sendInterfaceRemoval: () => {
          if (varbits.get(12393)) sender.setBusyModal(false);
          p.interfaceId = -1;
          p.interfaces.push(-1);
          return sender;
        },
        setBusyModal: (open) => sender.sendVarbit(12393, Number(open)),
        isBusyModal: () => varbits.get(12393) === 1,
        sendQuickPrayersState: (open) => sender.sendVarbit(4103, Number(open)),
        sendJingle: (...args) => { p.jingles.push(args); return sender; },
        sendSong: (id, fades) => { (p.songs ??= []).push([id, fades]); return sender; },
        sendSound: (id, volume, delay) => { (p.sounds ??= []).push([id, volume, delay]); return sender; },
        sendAreaSound: (id, x, y, z, loops, delay, radius) => { (p.areaSounds ??= []).push([id, x, y, delay, radius]); return sender; },
        sendTypedMessage: (type, message, name) => { (p.chatMessages ??= []).push([message, name]); return sender; },
        sendEnterAmountPrompt: (text) => { p.amountPrompt = text; return sender; },
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceScript: (id, args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceFlagsRange: (...args) => { p.flags.push(args); return sender; },
        sendGraphic: (graphic, tile) => {
          p.graphics.push([graphic.getId(), tile.getX(), tile.getY(), graphic.delay]);
          return sender;
        },
        sendProjectile: () => sender,
        sendPoisonType: () => sender,
        sendInventory: (id, capacity, items) => { p.inventories[id] = items.map(({ id: item, amount }) => [item, amount]); return sender; },
        sendString: (text, uid) => { p.texts[uid] = text; return sender; },
        sendObjectAnimation: () => sender,
        getChatboxGroupId: () => p.chatbox ?? -1,
        sendCameraShake: (axis, amplitude) => { (p.shakes ??= []).push([axis, amplitude]); return sender; },
        sendCameraReset: () => { (p.cameraResets ??= []).push(true); return sender; },
        sendCameraMoveTo: (x, y, height, motion) => {
          (p.cameraMoves ??= []).push([x, y, height, motion]);
          return sender;
        },
        sendCameraLookAt: (x, y, height, motion) => {
          (p.cameraLooks ??= []).push([x, y, height, motion]);
          return sender;
        },
        closeChatForPlayerAction: () => { p.chatbox = -1; (p.chatCloses ??= []).push(true); return sender; },
        sendInterfaceDisplayState: () => sender,
      };
      return sender;
    },
    varbits,
  };
  allPlayers.push(p);
  return p;
}

/**
 * The engine's order within a tick: tasks, then the NPCs' turns, then each player's input, then the
 * player's area's process (which runs after input). `click` stands for the player's input of this tick.
 */
function tickWith(click) {
  TaskManager.process();
  engineNpcCombat();
  click?.();
  for (const player of allPlayers) {
    const run = Run.runOf(player);
    if (run?.area) run.area.process(player);
  }
}

/**
 * The engine's post-movement combat step for the Manticores (Combat.postMovementProcess, inside
 * World's NPC phase - after the tasks, before any player moves): the standard reach check, then
 * the attack delay, then the method's canAttack, then start, the attack speed, and the NPC's attack
 * sound unless the method plays its own. The fake's `delay` is the attack delay: setAttackDelay(t)
 * makes the first attack possible t ticks on. Only the Manticores, whose whole cycle runs through
 * it; the other enemies' tests drive their methods directly.
 */
function engineNpcCombat() {
  const { CombatFactory, CombatRange } = PluginManager.getCoreApi();
  for (const player of allPlayers) {
    const run = Run.runOf(player);
    if (!run) continue;
    for (const npc of [...run.npcs]) {
      if (!npc.__manticore || !npc.isRegistered() || npc.getHitpoints() <= 0) continue;
      if (npc.delay > 0) npc.delay--;
      // The tests' stand-in methods only record throws; the engine side is the real method.
      const own = CombatFactory.getMethod(npc);
      const method = typeof own?.canAttack === 'function' ? own : (npc.__engineMethod ??= new (Enemies.build().ManticoreMethod)());
      if (!CombatRange.canReach(npc, method, player)) continue;
      if (npc.delay > 0 || !method.canAttack(npc, player)) continue;
      npc.delay = method.attackSpeed(npc);
      method.start(npc, player);
      if (method.playsOwnAttackSound?.() !== true) (npc.attackSounds ??= []).push(run.waveTicks);
    }
  }
}

function ticks(count) {
  for (let i = 0; i < count; i++) tickWith();
}

/**
 * Clears a wave the way the capture does: the enemies' hitpoints reach zero, and three to four ticks
 * later they leave the world (the del). The wave-completed message is keyed on the del, not the death.
 */
function clearWave(run, { remove = true } = {}) {
  for (const npc of run.npcs) {
    npc.hp = 0;
    if (remove) npc.registered = false;
  }
}

const realCalculateWalkRoute = PluginManager.getCoreApi().PathFinder.calculateWalkRoute;
const SCOREBOARD_FILE = require('node:path').join(require('node:os').tmpdir(), `colosseum-scoreboard-${process.pid}.json`);
after(() => require('node:fs').rmSync(SCOREBOARD_FILE, { force: true }));

before(async () => {
  await CachePipeline.initialize();
  RegionManager.init();
  // The scoreboard's world records go to a scratch file, never the server's saves.
  Scoreboard._useFile(SCOREBOARD_FILE);
  // The fake NPCs here have no real movement queue to route.
  PluginManager.getCoreApi().PathFinder.calculateWalkRoute = () => {};
  const api = fakeApi();
  Lobby(api);
  Arena(api);
  Hazards.register(api);
  Rewards(api);
  Sol(api);
});

beforeEach(() => {
  hooks.prompts.length = 0;
  hooks.dialogues.length = 0;
  // A test can leave the plugin's pending tasks behind (an orb's hit, a forced walk); one that
  // throws on a fake aborts the whole task cycle for whichever test ticks next (TaskManager
  // catches at the loop level), so drain the manager between tests. A throwing task is dropped
  // by that same abort, and the next iteration clears the rest.
  for (let i = 0; i < 40; i++) TaskManager.process();
});

// ------------------------------------------------------------------ waves

test('every Colosseum enemy id is wired to a combat method, one per kind', () => {
  const wired = [];
  const api = { ...fakeApi(), registerNpcCombatMethodProvider: (ids, method, options) => wired.push({ ids, method, options }) };
  Enemies(api);
  const I = Waves.ids();
  const expected = [I.berserker, I.archer, I.seer, I.shaman, I.jaguar, I.javelin, I.manticore, I.shockwave, I.minotaur, I.minotaurRouting];
  const got = wired.flatMap(({ ids }) => ids).sort((a, b) => a - b);
  assert.deepEqual(got, [...expected].sort((a, b) => a - b), 'every enemy id has a provider, none twice');
  assert.equal(new Set(wired.map(({ method }) => method)).size, 9,
    'one method per kind: the two minotaur ids share theirs, the other eight kinds have their own');
  for (const { ids, method, options } of wired) {
    assert.equal(typeof method, 'function');
    assert.equal(options?.singleton, false, 'not a singleton: every spawn is its own NPC');
    assert.equal(new Set(ids.map((id) => Enemies.kindOf(id))).size, 1, `ids ${ids.join(',')} cover one kind`);
  }
});

test('wave composition follows the Wiki breakdown', () => {
  const I = Waves.ids();
  const none = new Modifiers.ModifierSet();
  const count = (list, id) => list.filter((x) => x === id).length;
  const w1 = Waves.startingNpcs(1, none);
  assert.deepEqual(w1, [I.berserker, I.archer, I.seer, I.shaman], 'capture: the trio and a shaman');
  assert.equal(count(Waves.startingNpcs(3, none), I.javelin), 2);
  assert.equal(count(Waves.startingNpcs(4, none), I.manticore), 1);
  assert.equal(count(Waves.startingNpcs(9, none), I.manticore), 2);
  assert.equal(count(Waves.startingNpcs(7, none), I.shockwave), 1);
  assert.deepEqual(Waves.reinforcements(1, none), [I.jaguar]);
  assert.deepEqual(Waves.reinforcements(10, none), [I.shaman, I.minotaur]);
  const quartet = new Modifiers.ModifierSet();
  quartet.add(6);
  assert.equal(Waves.startingNpcs(1, quartet).filter((id) => Waves.isFremennik(id)).length, 4, 'Quartet adds a warbander');
});

test('the trio forms around a middle tile; the rest take distinct points away from the player', () => {
  const I = Waves.ids();
  const player = { getLocation: () => new Location(1811, 3104, 0) };
  const npcs = [I.berserker, I.archer, I.seer, I.shaman, I.javelin, I.manticore];
  for (let seed = 0; seed < 50; seed++) {
    let s = seed + 1;
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const placed = Waves.placeWave(npcs, player, random);
    const berserker = placed.find((p) => p.id === I.berserker);
    const archer = placed.find((p) => p.id === I.archer);
    const seer = placed.find((p) => p.id === I.seer);
    assert.deepEqual([archer.x - berserker.x, archer.y - berserker.y], [-1, -1]);
    assert.deepEqual([seer.x - berserker.x, seer.y - berserker.y], [1, -1]);
    const others = placed.slice(3);
    assert.equal(new Set(others.map((p) => `${p.x},${p.y}`)).size, others.length, 'distinct points');
    for (const p of others) assert.ok(Math.max(Math.abs(p.x - 1811), Math.abs(p.y - 3104)) > 4, 'not on the player');
  }
});

test('the spawn exclusion reads the player where they stand as the wave tick begins, not at the click', () => {
  const I = Waves.ids();
  // Capture (R3 w7): the Confirm click at (1827,3097) is 3 tiles from the point (1824,3099) that
  // then spawned; the player ran east, standing at (1829,3097) as the wave tick began (5 tiles off,
  // inside the rule) and live's spawns never sit within 4 of that tile.
  const at = (x, y) => ({ getLocation: () => new Location(x, y, 0) });
  const placed = Waves.placeWave([I.shaman], at(1829, 3097), () => 0.9999, null);
  assert.ok(Math.max(Math.abs(placed[0].x - 1829), Math.abs(placed[0].y - 3097)) > 4, 'a point near the tile is excluded');
  // Confirm on 1815,3108 and step off on the wave tick: the spawns still avoid 1815,3108.
  for (let i = 0; i < 50; i++) {
    const [one] = Waves.placeWave([I.shaman], at(1815, 3108), () => Math.random(), null);
    assert.ok(Math.max(Math.abs(one.x - 1815), Math.abs(one.y - 3108)) > 4, 'the spawn avoids the standing tile');
  }
});

// ------------------------------------------------------------------ modifiers

test('modifiers come from the cache; wave 1 offers Blasphemy, Relentless and Frailty', () => {
  const blasphemy = Modifiers.byKey(4);
  assert.equal(blasphemy.name, 'Blasphemy');
  assert.equal(blasphemy.tiered, true);
  assert.equal(blasphemy.glory, 100, 'capture: varp 4135 became 100');
  assert.equal(Modifiers.byKey(13).name, 'Red Flag');
  assert.equal(Modifiers.byKey(13).tiered, false);
  const set = new Modifiers.ModifierSet();
  assert.deepEqual(set.offer(1), [4, 5, 12], 'capture: script 4931 got 4, 5, 12');
});

test('offers skip maxed modifiers and hold Red Flag and Dynamic Duo back until wave 7', () => {
  const set = new Modifiers.ModifierSet();
  for (let i = 0; i < 3; i++) set.add(4);
  set.add(6);
  for (let i = 0; i < 200; i++) {
    const offer = set.offer(3);
    assert.equal(offer.length, 3);
    assert.equal(new Set(offer).size, 3);
    assert.ok(!offer.includes(4), 'Blasphemy (III) is maxed');
    assert.ok(!offer.includes(6), 'Quartet has no tiers');
    assert.ok(!offer.includes(13) && !offer.includes(9), 'not before wave 7');
  }
  assert.ok(Array.from({ length: 200 }, () => set.offer(7)).some((offer) => offer.includes(13)));
});

// ------------------------------------------------------------------ lobby

test("the tunnel waits for Minimus's introduction; then a warning and a choice", () => {
  const player = fakePlayer();
  Lobby.tunnel({ player, objectId: 50751 });
  assert.deepEqual(hooks.dialogues, ['attempting-to-enter-the-arena-before-talking-to-minimus']);
  assert.equal(hooks.variants[0]({ player, npcId: Shared.NPC.MINIMUS_LOBBY }), 'first-time-dialogue');
  assert.equal(player.varbits.get(Shared.VARBIT.INTRO), 1, 'capture: varbit 9807');
  assert.equal(hooks.variants[0]({ player, npcId: Shared.NPC.MINIMUS_LOBBY }), null, 'only once');
  Lobby.tunnel({ player, objectId: 50751 });
  assert.equal(player.statements.length, 1, 'the warning box');
});

test('the entrance click sets the busy lock before the fade (R1 t11)', () => {
  const player = fakePlayer();
  const real = Shared.fadeMove;
  let faded = 0;
  Shared.fadeMove = () => { faded++; };
  try {
    Lobby.enterArena(player);
  } finally { Shared.fadeMove = real; }
  assert.equal(player.varbits.get(12393), 1, 'busy: the arrival walk clears it when Minimus has greeted');
  assert.equal(faded, 1);
});

test('the Colosseum\'s wire forms: a jingle with its length, and an NPC\'s enabled ops after its mask', () => {
  const { createNpcSyncState, encodeNpcSync, encodePlayJingle } = require('../dist/net/protocol/ClientProtocol');
  // id 305 and the capture's 4,671 ms (0x00123F): the length goes high, low, middle.
  assert.equal(encodePlayJingle(305, 4671).subarray(-5).toString('hex'), '0131003f12');
  const local = { x: 1830, y: 3103, level: 0 };
  const view = { ...local, index: 9, typeId: 12808, rotation: 0, walkDirection: -1, runDirection: -1, enabledOps: 0b00100 };
  const state = createNpcSyncState();
  const first = encodeNpcSync(1, local, [view], state);
  assert.equal(first.subarray(-2).toString('hex'), '0284', 'mask 0x2, then the ops byte plus 128 (capture: 0b00100, Leave only)');
  const again = encodeNpcSync(2, local, [view], state);
  assert.notEqual(again.subarray(-2).toString('hex'), '0284', 'unchanged, not sent again');
  const changed = encodeNpcSync(3, local, [{ ...view, enabledOps: 0b11111 }], state);
  assert.equal(changed.subarray(-2).toString('hex'), '029f', 'a change is sent');
});

test('the lobby bank chest is for Brawlers (2,000 Glory) and up', () => {
  const player = fakePlayer();
  assert.equal(Lobby.bankChest({ player, objectId: Shared.OBJECT.BANK_CHEST }), true);
  assert.deepEqual(hooks.dialogues, ['attempting-to-use-the-bank-chest-without-enough-glory']);
  player.setAttribute(Shared.ATTR.GLORY, 2000);
  assert.equal(Lobby.bankChest({ player, objectId: Shared.OBJECT.BANK_CHEST }), false, 'the bank opens');
  assert.equal(Lobby.bankChest({ player, objectId: 12345 }), false, 'other chests untouched');
});

test("Minimus's [rank] is the Glory title", () => {
  const player = fakePlayer();
  player.setAttribute(Shared.ATTR.GLORY, 8500);
  const request = { player, npcId: Shared.NPC.MINIMUS_LOBBY, text: 'Welcome, [rank].' };
  hooks.custom['npc-dialogue:line'][0](request);
  assert.equal(request.text, 'Welcome, Gladiator.');
});

// ------------------------------------------------------------------ a run

test('a run: Minimus greets, the screen offers the modifiers, and confirming starts wave 1', (t) => {
  const player = fakePlayer('Runner');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  assert.ok(Shared.inArena(player.location));
  assert.deepEqual([player.location.getX(), player.location.getY()], [1824, 3094], 'capture');
  const route = PluginManager.getCoreApi().PathFinder.calculateWalkRoute;
  const walked = [];
  PluginManager.getCoreApi().PathFinder.calculateWalkRoute = (who, x, y) => walked.push([who, x, y]);
  ticks(1);
  PluginManager.getCoreApi().PathFinder.calculateWalkRoute = route;
  assert.deepEqual(walked, [[player, 1824, 3101]],
    'capture (R1 t16-22): the forced walk ends three tiles short of Minimus');
  assert.equal(run.minimus ?? null, null, 'capture (R1 t19): Minimus is only added mid-walk, at +4');
  ticks(3);
  assert.deepEqual([player.faced.getX(), player.faced.getY()], [1824, 3104],
    'the teleport faces up the column');
  assert.deepEqual(run.minimus.chats, ['A Rookie approaches!'], 'the greeting on his add tick (+4)');
  ticks(3);
  assert.deepEqual(run.minimus.chats, ['A Rookie approaches!', 'Let me know when you want to begin.']);
  assert.equal(run.sol.getId(), Shared.NPC.SOL_SEATED);

  hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
  assert.ok(player.interfaces.includes(Shared.INTERFACE.INTERMISSION));
  const [script, ...args] = player.scripts.at(-1);
  assert.equal(script, 4931);
  assert.equal(args.length, 8, "this cache's 4931 takes 8 ints");
  assert.ok(args.every((arg) => Number.isInteger(arg)));
  assert.deepEqual([args[0], args[1], args[2], args[3], args[4], args[6], args[7]], [0, 4, 5, 12, 0, 0, 0],
    'waves done, the offer, the loot so far, (next wave), the last wave, 0');
  assert.deepEqual(player.inventories[844], [[28924, 80]], 'capture: wave 1 is worth 80 sunfire splinters');
  const click = (component) => hooks.buttons.find((b) => b.ids.includes((865 << 16) | component)).handler({ player, buttonId: (865 << 16) | component });
  click(15);
  assert.equal(player.varbits.get(Shared.VARBIT.SELECTED_MODIFIER), 1);
  assert.deepEqual(player.scripts.slice(-2), [[4934, 4, 5, 12, 0], [4932, 0]], 'the highlight and Continue redrawn');
  click(41);
  assert.equal(player.varbits.get(9790), 1, 'Blasphemy tier varbit');
  assert.equal(player.varbits.get('varp4135'), 100);
  assert.equal(run.minimus?.getId() ?? null, null);
  ticks(4);
  assert.equal(run.stage, 'starting');
  ticks(1);
  assert.equal(run.stage, 'wave');
  assert.ok(player.messages.includes('@mes_hl_red@Wave: 1</col>'));
  assert.equal(run.npcs.size, 4);
  assert.equal(player.varbits.get(Shared.VARBIT.HIGHEST_WAVE), 1);
  for (const npc of run.npcs) assert.equal(npc.target, player, 'they come for the player');

  clearWave(run);
  ticks(1);
  assert.equal(run.wave, 1);
  assert.equal(run.stage, 'intermission');
  assert.match(player.messages.at(-1), /^Wave 1 completed! Wave duration: @mes_hl_red@0:\d\d\.\d\d<\/col>$/);
  for (let offset = 0; offset <= 2; offset++) {
    assert.equal(run.minimus?.getId() ?? null, null, `237/1150 t12186-12188: no Minimus at +${offset}`);
    assert.equal(player.getInterfaceId(), -1);
    ticks(1);
  }
  assert.equal(run.minimus?.getId(), 12808, '237/1150 t12189: Minimus returns at +3');
  assert.deepEqual([run.minimus.location.getX(), run.minimus.location.getY()],
    [player.location.getX(), player.location.getY() + 1]);
  assert.deepEqual(run.minimus.anims, [10862]);
  assert.equal(run.minimus.face, 6);
  assert.equal(player.getInterfaceId(), 865, 'the modal opens on the same tick without a click');
  assert.equal(player.varbits.get(12393), 1, 'busy on the automatic open tick');
});

test('Start-wave before wave 1 keeps prayers on and never busy-locks the player', (t) => {
  const player = fakePlayer('First offer');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  // Capture (R1 t19): Minimus only appears at +4, mid-walk.
  ticks(4);
  const magic = PluginManager.getCoreApi().PrayerHandler.PROTECT_FROM_MAGIC;
  player.prayers[magic] = true;
  player.getPacketSender().sendVarbit(4116, 1).sendQuickPrayersState(true);
  player.getQuickPrayers().setEnabled(true);
  const start = hooks.npcs.Minimus['Start-wave'];
  start({ player, npc: run.minimus });
  const offer = player.scripts.at(-1);
  assert.equal(player.getInterfaceId(), 865);
  // Before wave 1 the screen does not lock anything - on live the player
  // clicks away from the pre-wave-1 screen and walks. Busy is a between-waves lock only.
  assert.equal(player.varbits.get(12393) ?? 0, 0, 'no busy before wave 1, on the opening tick or ever');
  ticks(1);
  assert.equal(player.prayers[magic], true, '237/1150 t27297–27299: prayer stays on');
  assert.equal(player.varbits.get(4103), 1);
  assert.equal(player.varbits.get(12393) ?? 0, 0, 'busy never comes before wave 1');
  const messages = player.messages.length;
  player.getPacketSender().sendInterfaceRemoval();
  assert.equal(player.varbits.get(12393) ?? 0, 0);
  start({ player, npc: run.minimus });
  assert.deepEqual(player.scripts.at(-1), offer);
  assert.equal(player.messages.length, messages, '237/1150 t32509-32517: no warning before wave 1');
  ticks(1);
  run.selectModifier(1);
  const clickTile = { x: player.getLocation().getX(), y: player.getLocation().getY() };
  assert.equal(run.confirm(), true);
  assert.equal(player.varbits.get(12393) ?? 0, 0, 'no busy to clear before wave 1');
  assert.equal(player.getInterfaceId(), -1);
  assert.equal(run.minimus?.getId() ?? null, null);
  ticks(1);
  assert.equal(player.varbits.get(12393), 0,
    '237/01150 t12158-t12167: no lock comes back - live\'s player runs seven tiles in the gap');
  ticks(3);
  // Where a running player stands as the wave tick begins (the end of the tick before it).
  const standing = new Location(clickTile.x + 1, clickTile.y + 3, 0);
  player.moveTo(standing);
  ticks(1);
  assert.equal(run.stage, 'wave');
  for (const enemy of run.npcs) {
    if (Waves.isFremennik(enemy.getId())) continue;
    const at = enemy.getLocation();
    const distance = Math.max(Math.abs(at.getX() - standing.getX()), Math.abs(at.getY() - standing.getY()));
    assert.ok(distance > 4, `every non-trio spawn stays 5+ tiles from where the player stood a tick before (got ${distance} for ${enemy.getId()})`);
  }
});

test('automatic intermission turns off active prayers and quick prayers on the return tick', (t) => {
  const { player, run } = runWith({}, 'Prayers');
  t.after(() => run.end('left'));
  const magic = PluginManager.getCoreApi().PrayerHandler.PROTECT_FROM_MAGIC;
  player.prayers[magic] = true;
  player.getPacketSender().sendVarbit(4116, 1).sendVarbit(4101, 1 << 12).sendQuickPrayersState(true);
  player.getQuickPrayers().setEnabled(true);
  // A route still in flight when the screen opens - live's client cancels it at the modal, and
  // no live capture shows a single move inside an intermission window.
  let resetCalls = 0;
  const realQueue = player.getMovementQueue();
  player.getMovementQueue = () => ({ ...realQueue, reset() { resetCalls++; } });
  run.tick();
  assert.equal(run.wave, 1);
  ticks(2);
  assert.equal(player.prayers[magic], true);
  assert.equal(player.varbits.get(4103), 1);
  ticks(1);
  assert.equal(resetCalls, 1, 'the intermission open cancels the route in flight, on the open tick');
  assert.equal(player.prayers[magic], false, '237/1150 t12189: prayer off at +3');
  assert.equal(player.varbits.get(4116), 0);
  assert.equal(player.varbits.get(4101), 0);
  assert.equal(player.varbits.get(4103), 0);
  assert.equal(player.getQuickPrayers().enabled, false);
});

test('closing a between-wave modal keeps Minimus and all eight offer arguments on reopening', (t) => {
  const { player, run } = runWith({}, 'Reopen');
  t.after(() => run.end('left'));
  run.random = () => 0;
  run.tick();
  ticks(3);
  const start = hooks.npcs.Minimus['Start-wave'];
  const minimus = run.minimus;
  assert.equal(minimus?.getId(), 12808);
  // Both the manual baseline and the automatic return reach the same screen here.
  if (player.getInterfaceId() !== 865) start({ player, npc: minimus });
  const offer = player.scripts.at(-1);
  assert.equal(offer[0], 4931);
  const messages = player.messages.length;
  player.getPacketSender().sendInterfaceRemoval();
  assert.equal(player.varbits.get(12393) ?? 0, 0);
  assert.equal(player.messages.length, messages, '237/1150 t12660: a plain close is silent');
  assert.ok(run.minimus === minimus, 'closing leaves the same Minimus in place');
  run.random = () => 0.999;
  start({ player, npc: minimus });
  assert.equal(player.getInterfaceId(), 865, '237/1150 t12662: Start-wave reopens it');
  assert.deepEqual(player.scripts.at(-1), offer, 'the eight arguments are unchanged');
});

test('the intermission uses a bit per chosen key, including after a tier upgrade', (t) => {
  const player = fakePlayer('Mask');
  const run = Run.start(player, { random: () => 0.25 });
  t.after(() => run.end('left'));
  ticks(4);
  const start = hooks.npcs.Minimus['Start-wave'];
  start({ player, npc: run.minimus });
  for (const key of [4, 3, 3]) {
    const offer = player.scripts.at(-1).slice(2, 5);
    assert.ok(offer.includes(key), `key ${key} is offered`);
    run.selectModifier(offer.indexOf(key) + 1);
    assert.equal(run.confirm(), true);
    ticks(5);
    assert.equal(run.stage, 'wave');
    clearWave(run);
    ticks(4);
    if (player.getInterfaceId() !== 865) start({ player, npc: run.minimus });
  }
  assert.equal(run.modifiers.tier(4), 1);
  assert.equal(run.modifiers.tier(3), 2);
  const script = player.scripts.at(-1);
  assert.equal(script[0], 4931);
  assert.equal(script[8], 24, '237/1150 t12493,12576: keys 4 and 3, irrespective of tier');
});

test('forfeit closes the intermission before opening its dialogue', (t) => {
  const { player, run } = runWith({}, 'Forfeit modal');
  t.after(() => run.end('left'));
  run.tick();
  ticks(3);
  if (player.getInterfaceId() !== 865) hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
  assert.equal(player.getInterfaceId(), 865);
  hooks.npcs.Minimus.Leave({ player, npc: run.minimus });
  assert.equal(player.statements.length, 1);
  assert.equal(player.getInterfaceId(), -1);
  assert.equal(player.varbits.get(12393) ?? 0, 0);
});

test('reopening a between-wave offer sends the retail choice warning', (t) => {
  const { player, run } = runWith({}, 'Choice warning');
  t.after(() => run.end('left'));
  run.tick();
  ticks(3);
  assert.equal(run.stage, 'intermission');
  assert.equal(run.wave, 1, 'a wave is behind the screen');
  const start = hooks.npcs.Minimus['Start-wave'];
  const minimus = run.minimus;
  // Capture (R1 t1068, t3332, t3528; R2 t602; R6 t1131, t1591; R7 t1270 -
  // 7 of 7): a click on Minimus with the choice pending answers with the plain game message on its
  // own tick, then the screen comes back with it.
  player.getPacketSender().sendInterfaceRemoval();
  const messages = player.messages.length;
  start({ player, npc: minimus });
  assert.deepEqual(player.messages.slice(messages), ['You must make a choice before continuing!']);
  assert.equal(player.getInterfaceId(), 865, 'the screen re-opens with the warning');
  // The wave return's own open is not a click: it stays silent.
  run.openIntermission({ automatic: true });
  assert.equal(player.messages.length, messages + 1, 'the automatic open says nothing');
});

test('reinforcements come through the nearest gate after 40 seconds', () => {
  const player = fakePlayer('Slow');
  const run = Run.start(player);
  ticks(4);
  hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
  run.selectModifier(2);
  run.confirm();
  ticks(5);
  const before = run.npcs.size;
  ticks(Waves.REINFORCEMENT_TICKS - 1);
  assert.equal(run.npcs.size, before);
  ticks(1);
  const jaguar = [...run.npcs].find((npc) => npc.getId() === Waves.ids().jaguar);
  assert.ok(jaguar, 'the jaguar warrior joins wave 1');
  assert.equal(jaguar.getLocation().getY(), 3092, 'the south gate, nearer the player (live: y 3092, 9 of 9)');
  run.end('left');
});

test('reinforcements land on live\'s tiles inside the gate nearer the player, the 3x3 Minotaur on open floor', () => {
  const { RegionManager } = PluginManager.getCoreApi();
  const at = (y) => ({ getLocation: () => new Location(1824, y, 0) });
  const minotaur = Waves.ids().minotaur;
  assert.equal(Waves.placeReinforcements([minotaur], at(3106), () => 0)[0].y, 3120, 'y 3106 is as near the north gate: north');
  assert.equal(Waves.placeReinforcements([minotaur], at(3105), () => 0)[0].y, 3092, 'south below it');
  for (const y of [3092, 3120]) {
    for (const r of [0, 0.5, 0.99]) {
      const [spot] = Waves.placeReinforcements([minotaur], at(y === 3120 ? 3115 : 3095), () => r);
      assert.ok(spot.x >= 1823 && spot.x <= 1825, `x ${spot.x}`);
      for (let dx = 0; dx < 3; dx++) {
        for (let dy = 0; dy < 3; dy++) {
          assert.equal(RegionManager.getClipping(spot.x + dx, spot.y + dy, 0) & RegionManager.BLOCKED_MASK, 0,
            `the Minotaur's ${spot.x + dx},${spot.y + dy} is open`);
        }
      }
    }
  }
});

test('leaving before wave 1 asks once; dying ends the run in the lobby', () => {
  const player = fakePlayer('Leaver');
  const run = Run.start(player);
  ticks(4);
  hooks.npcs.Minimus.Leave({ player, npc: run.minimus });
  assert.equal(hooks.prompts[0].title, 'Are you sure you wish to leave?');
  hooks.prompts[0].args[1]();
  assert.equal(run.stage, 'ended');
  ticks(2);
  assert.deepEqual([player.location.getX(), player.location.getY()], [1804, 9508]);

  const dier = fakePlayer('Dier');
  const second = Run.start(dier);
  const event = { player: dier, handled: false };
  hooks.death[0](event);
  assert.equal(event.handled, true);
  assert.equal(second.stage, 'ended');
  assert.equal(Run.runOf(dier), null);
  assert.deepEqual([dier.location.getX(), dier.location.getY()], [1804, 9508]);
});

// ------------------------------------------------------------------ phase 2: enemies

test('enemy numbers follow the Wiki', () => {
  const E = Enemies.ENEMY;
  assert.deepEqual([E.berserker.max, E.seer.max, E.archer.max], [29, 12, 14]);
  assert.deepEqual([E.berserker.range, E.seer.range, E.archer.range], [1, 1, 1], 'the trio fight in melee range');
  assert.deepEqual([E.shaman.max, E.shaman.range, E.shaman.speed], [27, 10, 5]);
  assert.deepEqual([E.jaguar.max, E.jaguar.hits], [47, 3]);
  assert.deepEqual([E.javelin.max, E.javelin.range], [48, 15]);
  assert.deepEqual([E.shockwave.max, E.shockwave.range], [56, 15]);
  assert.deepEqual([E.manticore.speed, E.manticore.range], [10, 15]);
  assert.deepEqual([E.minotaur.max, E.minotaur.hitDelay], [74, 1], 'R3 t2396/t2401: the splat is one tick after the swing, not two');
});

test('every enemy waits 3 ticks after appearing; the trio then swing berserker, seer, archer', () => {
  const I = Waves.ids();
  const delays = [I.berserker, I.seer, I.archer, I.shaman].map((id) => {
    const npc = fakeNpc(id, 0, 0);
    Enemies.onSpawn(npc);
    return npc.delay;
  });
  assert.deepEqual(delays, [3, 4, 5, 3]);
});

test('a spawned enemy keeps its spawn tile on the first sync: the preserve survives engaging', (t) => {
  const player = fakePlayer('SpawnTile');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  const npc = run.spawnEnemy({ id: Waves.ids().jaguar, x: 1824, y: 3091 });
  assert.ok(npc, 'the enemy spawned');
  assert.equal(npc.preserved, 1,
    'the movement hold is still in force after attack() - Combat.attack resets it on a target change');
});

test('every orb is one projectile at the capture heights divided by four', (t) => {
  const { Projectile } = PluginManager.getCoreApi();
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const restore = patchManticoreCycle({ method: new (Enemies.build().ManticoreMethod)() });
  const sent = [];
  const realCreate = Projectile.createProjectile;
  Projectile.createProjectile = (npc, target, id, start, end, from, to) => {
    sent.push([id, start, from, to]);
    return realCreate(npc, target, id, start, end, from, to);
  };
  try {
    const manticore = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    assert.equal(manticore.blockedMovement, undefined,
      'capture (R1, R2, R3): a Manticore walks to the player, it does not camp where it appears');
    assert.equal(manticore.attributes.get('combat:close-in-distance'), undefined,
      'it walks until it sees the player and stops there (live: 167 steps without sight against 30 with it)');
    ticks(13); // the spot at the spawn +3, the charge four ticks later, the first volley at the spot +10
    assert.notEqual(manticore.blockedMovement, true,
      'a charged Manticore keeps pathing (R6 t1607 walks twelve tiles after its first throw; a pin read off samples where the player stood still in sight would miss it)');
    ticks(2); // the three orbs leave a tick apart
    assert.equal(sent.length, 3, 'one projectile per orb, none sent twice');
    assert.deepEqual(sent.map(([id]) => id).sort(), [2681, 2683, 2685]);
    // The orbs: live wire 300/400/500 rising to 50; the API takes tile units and PacketSender
    // multiplies by four, so the call carries the wire values divided (75/100/125, end 12.5).
    assert.deepEqual(sent.map(([, , from]) => from), [75, 100, 125], 'the slot heights, in throwing order');
    assert.ok(sent.every(([, , , to]) => to === 50 / 4), 'end height 12.5');
    assert.ok(sent.every(([, start]) => start === 0), "each orb's own projectile starts now");
    // The enemies' own projectiles (seer fireblast 172->124, javelin 200->138) go through the
    // same fire() helper, so the division is pinned for them by the same line.
  } finally {
    Projectile.createProjectile = realCreate;
    restore();
  }
});

test('the first charge waits for the standard combat line, not a ray to any tile', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const real = PluginManager.getCoreApi().CombatRange.canReach;
  player.getPrivateArea = () => run.area; // the standard check compares areas; the fake player has none
  const restore = patchManticoreCycle({ method: new (Enemies.build().ManticoreMethod)(), reach: real });
  try {
    const manticore = run.spawnEnemy({ id: Waves.ids().manticore, x: 1819, y: 3113 });
    manticore.getSize = () => 3;
    manticore.getPrivateArea = () => run.area;
    // The pillar trap (live wave 4, 82 ticks held; wave 7, 271): the player at (1818,3112)
    // beside the SW pillar, the Manticore at (1819,3113) east of it. A hand-rolled ray to any of its
    // tiles finds the far ones; the standard line to its footprint runs through the pillar's corner
    // tile (1818,3113) and is blocked.
    player.moveTo(new Location(1818, 3112, 0));
    ticks(7); // well past the spawn's attack delay
    assert.equal(manticore.__manticore.seen, false,
      'the standard line is blocked beside the pillar: live does not charge');
    // The tick the player steps where the standard line opens (t998/999 in the capture): the spot.
    player.moveTo(new Location(1819, 3112, 0));
    ticks(1);
    assert.equal(manticore.__manticore.seen, true, 'spotting is the standard combat line');
  } finally {
    restore();
  }
});

test('the charge follows the spot by four ticks, even when the line closes in between', (t) => {
  const { run } = runWith({});
  t.after(() => run.end('left'));
  let open = true;
  const restore = patchManticoreCycle({
    method: new (Enemies.build().ManticoreMethod)(),
    reach: () => open,
  });
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(3);
    assert.equal(npc.__manticore.spottedAt, 3, 'the spot: the first attack the engine allows, at the spawn +3');
    assert.ok(!npc.anims.includes(10868), 'the spot itself plays nothing');
    assert.deepEqual(npc.attackSounds ?? [], [], 'and sounds nothing (R1 t718: no 8382 on the spot)');
    open = false; // the line closes on the next tick (R6: open only on t2308, the charge at t2312)
    ticks(3);
    assert.ok(!npc.anims.includes(10868), 'not before the spot +4');
    ticks(1);
    assert.ok(npc.anims.includes(10868), 'the charge at the spot +4, the line closed or not (33 of 33 live)');
    assert.equal(npc.__manticore.chargedAt, 7);
    open = true;
    ticks(6);
    assert.deepEqual(npc.attackSounds, [13],
      'the first volley at the spot +10, the engine attack delay, with the throw sound (R1 t728)');
  } finally {
    restore();
  }
});

test('two manticores interleave: only the launching is staggered, five ticks apart', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const volleys = [];
  const restore = patchManticoreCycle({
    method: { throwOrb: (npc, target, style, index) => { if (index === 0) volleys.push(run.waveTicks); } },
  });
  try {
    const first = run.spawnEnemy({ id: Waves.ids().manticore, x: 1815, y: 3095 });
    const second = run.spawnEnemy({ id: Waves.ids().manticore, x: 1833, y: 3095 });
    ticks(7); // both spot at the spawn +3 and charge four ticks later
    assert.ok(first.anims.includes(10868) && second.anims.includes(10868),
      'capture (R1 w9): both charge on the same tick - the charging is not staggered');
    ticks(6);
    assert.equal(volleys.length, 1, 'the first launches at charge+6');
    ticks(5);
    assert.equal(volleys.length, 2, 'the second, ready on the same tick, launches five ticks later');
    assert.equal(volleys[1] - volleys[0], 5, 'R1 w9: throws +160/170/180 against +165/175/185 - never together');
  } finally {
    restore();
  }
});

test('the routefinders chase through the route finder: the trio and the Red Flag minotaur, not the plain minotaur or Sol Heredit', () => {
  const I = Waves.ids();
  const flagged = (id) => {
    const npc = fakeNpc(id, 0, 0);
    Enemies.onSpawn(npc);
    return npc.flags.has('combat:smart-pathing');
  };
  assert.deepEqual([I.berserker, I.seer, I.archer, I.minotaurRouting].map(flagged), [true, true, true, true]);
  assert.deepEqual([I.minotaur, I.sol, I.jaguar, I.shaman, I.javelin, I.manticore].map(flagged), [false, false, false, false, false, false]);
});

test('the Javelin Colossus throws a javelin up every fifth attack; it lands 3 ticks later on that tile', () => {
  const { JavelinMethod } = Enemies.build();
  const method = new JavelinMethod();
  const npc = fakeNpc(Waves.ids().javelin, 1820, 3110);
  const target = fakePlayer('Javelined');
  target.location = new Location(1820, 3100, 0);
  target.hp = 99;
  target.getHitpoints = () => target.hp;
  target.getSize = () => 1;
  target.getPrivateArea = () => null;
  const damage = [];
  npc.__colosseumRun = { stage: 'wave', modifiers: new Modifiers.ModifierSet(), hurt: (amount) => damage.push(amount) };
  for (let i = 0; i < 4; i++) { method.start(npc, target); assert.equal(method.artillery, false); }
  method.start(npc, target);
  assert.equal(method.artillery, true);
  assert.equal(method.hits(npc, target).length, 0, 'no ordinary hit');
  assert.ok(npc.anims.includes(10893));
  // Capture (114 of 114 live artillery casts): the tile is the player's at the end of the tick AFTER
  // the cast; the shadow and the falling javelin are drawn a tick later, on the third. Not the cast
  // tick's tile, and not where the player stands when the shadow appears.
  target.location = new Location(1821, 3100, 0); // moved on the cast tick: not the tile
  ticks(1);
  target.location = new Location(1822, 3099, 0); // the end of cast+1: the tile
  ticks(1);
  target.location = new Location(1823, 3099, 0); // the end of cast+2: too late to be followed
  ticks(1);
  assert.equal(damage.length, 0, 'nothing when the shadow and the falling javelin land at +3');
  assert.ok(target.graphics.some(([id, x, y]) => (id === 1446 || id === 2674) && x === 1822 && y === 3099),
    'the shadow and the falling javelin are on the tile the player stood on after the first tick');
  assert.equal(target.graphics.some(([id, x, y]) => id === 1446 && x === 1823), false, 'not where they ran to');
  assert.equal(target.graphics.some(([id]) => id === 2265), false, 'no blast yet');
  target.location = new Location(1822, 3099, 0); // back on the tile: the impact reads it at +6
  ticks(3);
  assert.equal(damage.length, 1, 'the blast, the floor sound and the damage all at +6');
  assert.ok(target.graphics.some(([id, x, y]) => id === 2265 && x === 1822 && y === 3099), 'the blast on the tile');
  assert.ok(damage[0] >= 0 && damage[0] <= 40);
  // A move after the shadow appeared (between +3 and +6) is the dodge: the blast lands, the damage does not.
  for (let i = 0; i < 5; i++) method.start(npc, target);
  ticks(3);
  const shadowTick = target.graphics.filter(([id]) => id === 1446).length;
  assert.ok(shadowTick > 0, 'the second javelin is already falling');
  target.location = new Location(1825, 3096, 0);
  ticks(3);
  assert.equal(damage.length, 1, 'moved off after the shadow: the blast lands, the damage does not');
});

test("the Manticore's orb order is rolled once a wave and shared; the usual orders end in melee", (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const thrown = [];
  const restore = patchManticoreCycle({
    method: { throwOrb: (npc, target, style, index) => thrown.push([style, index]) },
  });
  try {
    const first = run.spawnEnemy({ id: Waves.ids().manticore, x: 1815, y: 3095 });
    const second = run.spawnEnemy({ id: Waves.ids().manticore, x: 1833, y: 3095 });
    assert.equal(first.__manticore.order, second.__manticore.order,
      'capture (R1 w9/w11): one order per wave, shared by every Manticore in it');
    assert.equal(first.__manticore.order.at(-1), 'MELEE', 'melee last');
    assert.deepEqual([...first.__manticore.order.slice(0, 2)].sort(), ['MAGIC', 'RANGED']);
    ticks(20); // the spots at 3, the charges at 7, the first volley at 13, the second's five past it
    assert.deepEqual(thrown.filter(([, index]) => index === 0).map(([style]) => style),
      [first.__manticore.order[0], first.__manticore.order[0]], 'both first orbs are the same style');
    assert.equal(thrown.filter(([style, index]) => style === 'MELEE' && index === 2).length, 2,
      'and both third orbs are the melee');
  } finally {
    restore();
  }
});

test('the reload charge redraws the three orbs', (t) => {
  const { run } = runWith({});
  t.after(() => run.end('left'));
  const restore = patchManticoreCycle({ method: new (Enemies.build().ManticoreMethod)() });
  try {
    const manticore = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(14); // the spot at 3, the charge at 7, the first orb away at 13, the second a tick later
    assert.equal(manticore.slots.get(1), undefined,
      "the first orb's slot clears when it leaves, and the throw window hides the redraw");
    ticks(6); // the third orb away at 15, the reload charge at 17, its orbs back at 18/19/20
    assert.ok([1, 2, 3].every((slot) => manticore.slots.get(slot) !== undefined),
      'after the first volley the orbs are drawn again for the reload charge');
    assert.equal(new Set([1, 2, 3].map((slot) => manticore.slots.get(slot))).size, 3,
      'three distinct orbs spinning again');
  } finally {
    restore();
  }
});

test('two manticores keep their volleys five apart, whatever tick each was ready on', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const volleys = [];
  const restore = patchManticoreCycle({
    method: { throwOrb: (npc, target, style, index) => { if (index === 0) volleys.push([npc.getLocation().getX() < 1820 ? 'A' : 'B', run.waveTicks]); } },
    // One sees the player a tick before the other, so their cycles start a tick apart.
    reach: (npc) => (npc.getLocation().getX() < 1820 ? run.waveTicks >= 3 : run.waveTicks >= 4),
  });
  try {
    const near = run.spawnEnemy({ id: Waves.ids().manticore, x: 1815, y: 3095 });
    const far = run.spawnEnemy({ id: Waves.ids().manticore, x: 1833, y: 3095 });
    ticks(18); // A spots at 3 and launches at 13; B spots at 4 and is ready at 14
    assert.deepEqual(volleys, [['A', 13], ['B', 18]],
      'capture (R1 w9): the launching is phased - B waits for the tick five past A\'s volley');
    ticks(10);
    assert.deepEqual(volleys.slice(2), [['A', 23], ['B', 28]], 'and the phase holds, volley after volley');
  } finally {
    restore();
  }
});

test('a Minotaur away from the player heals an eligible nearby enemy to full', () => {
  const I = Waves.ids();
  const minotaur = fakeNpc(I.minotaur, 1820, 3100);
  const near = fakeNpc(I.javelin, 1824, 3102);
  const far = fakeNpc(I.javelin, 1830, 3100);
  near.maxHp = far.maxHp = 220;
  near.hp = far.hp = 100;
  const player = fakePlayer();
  player.location = new Location(1810, 3100, 0);
  const run = { npcs: new Set([minotaur, near, far]), player };
  Enemies.tendMinotaurs(run, 5);
  assert.equal(near.hp, 220);
  assert.equal(far.hp, 100, 'out of range');
  assert.equal(near.graphics.includes(444), true, 'the tzhaar heal graphic');
  assert.equal(near.graphicHeights.at(-1), 64, 'capture: height 64 on a size-1 enemy');
  near.getSize = () => 3;
  near.hp = 100;
  Enemies.tendMinotaurs(run, 10);
  assert.equal(near.graphicHeights.at(-1), 128, 'capture: height 128 on a size-3 colossus');
  near.hp = 100;
  player.location = new Location(1821, 3100, 0);
  Enemies.tendMinotaurs(run, 10);
  assert.equal(near.hp, 100, 'busy fighting in melee range');
});

test('the trio run to their own tiles beside the player, through other NPCs, skipping swings on the move', () => {
  const I = Waves.ids();
  const core = PluginManager.getCoreApi();
  const routes = [];
  const original = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = (npc, x, y) => routes.push([npc.getId(), x, y]);
  try {
    const player = fakePlayer();
    player.location = new Location(1820, 3100, 0);
    const berserker = fakeNpc(I.berserker, 1825, 3110);
    const seer = fakeNpc(I.seer, 1821, 3100);
    const quartet = fakeNpc(I.archer, 1826, 3110);
    quartet.__colosseumOffset = Waves.TRIO_OFFSETS.quartet;
    for (const npc of [berserker, seer, quartet]) Enemies.onSpawn(npc);
    assert.equal(berserker.steps, 2, 'they run');
    assert.ok(berserker.flags.has(core.NPC.WALK_THROUGH_ENTITIES_FLAG));
    Enemies.tendWarband({ player, npcs: new Set([berserker, seer, quartet]) });
    assert.deepEqual(routes, [[I.berserker, 1820, 3101], [I.archer, 1820, 3099]], 'the seer is already east');
    assert.equal(berserker.preserved, 1, 'no ordinary chase while routing');
  } finally {
    core.PathFinder.calculateWalkRoute = original;
  }
  const { forKind } = Enemies.build();
  const method = new (forKind('seer'))();
  const seer = fakeNpc(I.seer, 0, 0);
  assert.equal(method.canAttack(seer), true);
  seer.moved = true;
  assert.equal(method.canAttack(seer), false, 'moving: the swing is skipped');
  assert.equal(seer.delay, 6, 'and the next waits a full cycle');
});

test("a warbander's skipped swing waits a full cycle from its own due tick - the trio's phases survive", () => {
  const { World } = PluginManager.getCoreApi();
  const realCycle = World.getProcessCycle;
  World.getProcessCycle = () => 100;
  try {
    const { forKind } = Enemies.build();
    const I = Waves.ids();
    const staggered = (kind, dueIn) => {
      const npc = fakeNpc(I[kind], 0, 0);
      npc.moved = true;
      npc.__colosseumSwingDue = 100 + dueIn;
      new (forKind(kind))().canAttack(npc);
      return npc;
    };
    const berserker = staggered('berserker', 3); // spawn + 3
    const archer = staggered('archer', 5); // spawn + 3 + 2
    assert.equal(berserker.delay, 3 + 6, 'a full cycle past its own due tick, not from the tick it skipped on');
    assert.equal(archer.delay - berserker.delay, 2,
      'live keeps the spawn stagger forever (R1 w8: mage 1458, archer 1459, never together)');
    assert.equal(archer.__colosseumSwingDue - berserker.__colosseumSwingDue, 2, 'and the due ticks stay two apart');
  } finally {
    World.getProcessCycle = realCycle;
  }
});

test("the style each of the trio is weak to always hits for the player's maximum", () => {
  const I = Waves.ids();
  const { CombatType } = PluginManager.getCoreApi();
  const player = fakePlayer();
  const roll = (id, combatType) => {
    const target = fakeNpc(id, 0, 0);
    target.__colosseumRun = {};
    const event = { attacker: player, target, combatType, forceAccurate: false, forceMaxHit: false };
    Enemies.weakness(event);
    return event.forceAccurate && event.forceMaxHit;
  };
  assert.equal(roll(I.berserker, CombatType.MAGIC), true);
  assert.equal(roll(I.seer, CombatType.RANGED), true);
  assert.equal(roll(I.archer, CombatType.MELEE), true);
  assert.equal(roll(I.berserker, CombatType.MELEE), false);
  assert.equal(roll(I.shaman, CombatType.MAGIC), false);
});

test('Start-wave and Leave reach Minimus from anywhere in the arena', () => {
  const player = fakePlayer('Far');
  const run = Run.start(player);
  ticks(4);
  const event = { player, npc: run.minimus, range: 1 };
  hooks.npcRoute[0](event);
  assert.ok(event.range >= 30);
  const other = { player, npc: fakeNpc(1, 0, 0), range: 1 };
  hooks.npcRoute[0](other);
  assert.equal(other.range, 1, 'other NPCs are walked to as usual');
  run.end('left');
});

/**
 * Patches the world for the Manticore's own cycle tests: the standard combat reach check (or a
 * controllable substitute) and the combat method the volleys resolve through. Returns the restore
 * function. `reach` takes the engine's signature (npc, method, target).
 */
function patchManticoreCycle({ method, reach, sees, poison } = {}) {
  const { CombatFactory, CombatRange } = PluginManager.getCoreApi();
  const real = {
    method: CombatFactory.getMethod,
    reach: CombatRange.canReach,
    poison: CombatFactory.poisonEntity,
    styleDamage: CombatFactory.applyStyleDamage,
    addPendingHit: CombatFactory.addPendingHit,
  };
  CombatFactory.getMethod = () => method ?? { throwOrb() {} };
  CombatRange.canReach = reach ?? sees ?? (() => true);
  if (poison) CombatFactory.poisonEntity = poison;
  // A fake npc cannot roll damage through the real factory; these tests look at the rest of the orb.
  CombatFactory.applyStyleDamage = () => {};
  CombatFactory.addPendingHit = () => {};
  return () => {
    CombatFactory.getMethod = real.method;
    CombatRange.canReach = real.reach;
    CombatFactory.poisonEntity = real.poison;
    CombatFactory.applyStyleDamage = real.styleDamage;
    CombatFactory.addPendingHit = real.addPendingHit;
  };
}

// ------------------------------------------------------------------ modifier effects

/** A run in the middle of a wave, with the given modifier tiers. */
function runWith(tiers, name = 'Modified') {
  const player = fakePlayer(name);
  const run = Run.start(player);
  for (const [id, tier] of Object.entries(tiers)) run.modifiers.tiers.set(Modifiers.byId(id).key, tier);
  run.stage = 'wave';
  run.removeMinimus();
  return { player, run };
}

test('damage taken: the wave total, Blasphemy drains prayer, Doom stacks and kills', () => {
  const { Skill } = PluginManager.getCoreApi();
  // The wave counter is the bonus-losing damage only: the Arena's own hits (Solarflare, sand, the
  // sky javelin) go through `hurt` without the flag and leave varp 4134 alone.
  const plain = runWith({}, 'Environment');
  plain.run.hurt(10);
  assert.equal(plain.player.varbits.get('varp4134'), 0,
    "an enemy's damage is what the wave counter and the summary tab's damage line show");
  plain.run.hurt(4, 'RED', true);
  assert.equal(plain.player.varbits.get('varp4134'), 4, "an enemy's is");

  const { player, run } = runWith({ blasphemy: 2, doom: 3 });
  run.hurt(10);
  assert.equal(player.skills.getCurrentLevel(Skill.PRAYER), 99 - 4, '40% of 10');
  for (let i = 0; i < 3; i++) run.hurt(5);
  assert.deepEqual(player.splats.map(([stacks, splat]) => [stacks, splat]), [[1, 73], [2, 73], [3, 73], [4, 73]]);
  assert.equal(player.damage.length, 4);
  run.hurt(1);
  assert.equal(player.damage.at(-1), 1, 'the killing stack adds no damage of its own (R1 t1024-1025)');
  assert.equal(player.messages.includes('<col=ff0000>You have been doomed!</col>'), false,
    'R1 t1024: the killing stack only says its own line');
  ticks(1);
  assert.ok(player.messages.includes('<col=ff0000>You have been doomed!</col>'),
    'R1 t1025: the scene one tick after the killing stack');
  assert.equal(player.varbits.get(12393), 1, 'the scene busy-locks the player');
  assert.deepEqual(player.anims, [10873], 'the death animation');
  assert.deepEqual(player.slotGraphics.map(([slot, id]) => [slot, id]), [[1, 2711]], 'the death graphic in slot 1');
  const lines = player.messages.length;
  run.hurt(5);
  assert.equal(player.messages.length, lines, 'no stack line after "doomed" (R1: none past 5/5)');
  assert.deepEqual(player.splats.map(([stacks]) => stacks), [1, 2, 3, 4, 5]);
  ticks(1);
  assert.equal(player.deaths.length, 0, 'the scene itself is not the death');
  ticks(1);
  assert.equal(player.deaths.length, 1,
    'R1 t1025 -> t1034: the death goes out at scene+2, and the engine\'s PlayerDeathTask spends its seven ticks landing it on the ninth');
  hooks.emitted.length = 0;
  run.completeWave();
  assert.equal(run.doomStacks, 0, 'stacks clear with the wave');
  const waves = hooks.emitted.filter(([name]) => name === 'colosseum:wave-completed');
  assert.equal(waves.length, 1, 'colosseum:wave-completed, once (a league\'s Colosseum wave tasks)');
  assert.equal(waves[0][1].player, player);
  assert.equal(waves[0][1].wave, run.wave, 'the wave just cleared (completeWave counts it first)');
  run.end('left');

  // ::mortal off: a developer taking no damage is never killed, and the stacks keep counting.
  const { PlayerRights } = PluginManager.getCoreApi();
  const developer = fakePlayer('Unkillable');
  developer.rights = PlayerRights.DEVELOPER;
  const devRun = Run.start(developer);
  devRun.modifiers.tiers.set(Modifiers.byId('doom').key, 3);
  devRun.stage = 'wave';
  for (let i = 0; i < 6; i++) devRun.hurt(1);
  assert.equal(developer.deaths.length, 0, 'no death scene for the no-damage developer');
  assert.equal(devRun.doomStacks, 6, 'the stacks keep accruing past the limit');
  assert.ok(developer.messages.some((message) => message.includes('6/5 points')), 'their lines keep showing');
  devRun.end('left');
});

test('an enemy blow counts as damage taken; other blows do not', () => {
  const { player, run } = runWith({ blasphemy: 1 });
  const npc = fakeNpc(Waves.ids().berserker, 0, 0);
  npc.__colosseumRun = run;
  Effects.enemyHitLanded({ attacker: npc, target: player, hit: { getTotalDamage: () => 20 } });
  Effects.enemyHitLanded({ attacker: fakeNpc(1, 0, 0), target: player, hit: { getTotalDamage: () => 20 } });
  assert.equal(run.waveDamage, 20);
  run.end('left');
});

test('Relentless: higher max hits, and at III every blow hits', () => {
  const { CombatType } = PluginManager.getCoreApi();
  const { player, run } = runWith({ relentless: 3 });
  assert.equal(Effects.maxHitBonus(run), 6);
  const npc = fakeNpc(Waves.ids().berserker, 0, 0);
  npc.__colosseumRun = run;
  const event = { attacker: npc, target: player, combatType: CombatType.MELEE, forceAccurate: false };
  Effects.relentless(event);
  assert.equal(event.forceAccurate, true);
  run.modifiers.tiers.set(Modifiers.byId('relentless').key, 1);
  assert.equal(Effects.maxHitBonus(run), 1);
  run.end('left');
});

test('Myopia shortens the player\'s reach, but not a manual cast', () => {
  const { player, run } = runWith({ myopia: 2 });
  const event = { attacker: player, distance: 10, manualCast: false };
  Effects.myopia(event);
  assert.equal(event.distance, 6);
  const melee = { attacker: player, distance: 1, manualCast: false };
  Effects.myopia(melee);
  assert.equal(melee.distance, 1, 'never below 1');
  const cast = { attacker: player, distance: 10, manualCast: true };
  Effects.myopia(cast);
  assert.equal(cast.distance, 10);
  run.end('left');
});

test('Frailty lowers the Hitpoints level for the run, without overhealing', () => {
  const { Skill } = PluginManager.getCoreApi();
  const { player, run } = runWith({ frailty: 2 });
  Effects.picked(run);
  assert.equal(player.skills.getMaxLevel(Skill.HITPOINTS), 80, '99 less 20%, rounded down');
  assert.equal(player.getHitpoints(), 80);
  player.skills.setCurrentLevel(Skill.HITPOINTS, 90);
  Effects.tick(run);
  assert.equal(player.getHitpoints(), 80, 'no overheal');
  run.end('left');
  assert.equal(player.skills.getMaxLevel(Skill.HITPOINTS), 99, 'back after the run');
});

test('Quartet adds a random warbander', () => {
  const I = Waves.ids();
  const quartet = new Modifiers.ModifierSet();
  quartet.add(Modifiers.byId('quartet').key);
  const fourth = (roll) => Waves.startingNpcs(1, quartet, () => roll)[3];
  assert.deepEqual([fourth(0), fourth(0.5), fourth(0.9)], [I.berserker, I.archer, I.seer]);
});

test('Solarflare circles a pillar on its 16 open tiles', () => {
  for (const pillar of Hazards.PILLARS) {
    const path = Hazards.squareRing({ minX: pillar.x - 1, minY: pillar.y - 1, maxX: pillar.x + 3, maxY: pillar.y + 3 });
    assert.equal(path.length, 16);
    assert.equal(path.filter((tile) => tile.corner).length, 4);
    for (const tile of path) {
      assert.equal(RegionManager.getClipping(tile.x, tile.y, 0) & RegionManager.BLOCKED_MASK, 0, `${tile.x},${tile.y} is open`);
    }
    for (let x = pillar.x; x < pillar.x + 3; x++) {
      assert.notEqual(RegionManager.getClipping(x, pillar.y + 1, 0) & RegionManager.BLOCKED_MASK, 0, 'the pillar blocks');
    }
  }
});

test('the bees crawl by distance in eight directions, never leash home, and poison from 10', (t) => {
  const player = fakePlayer('Beekeeper');
  const run = Run.start(player, { random: () => 0.99 });
  run.modifiers.tiers.set(Modifiers.byId('bees').key, 1);
  run.stage = 'wave';
  run.removeMinimus();
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  const route = PluginManager.getCoreApi().PathFinder.calculateWalkRoute;
  const walked = [];
  PluginManager.getCoreApi().PathFinder.calculateWalkRoute = (npc, x, y) => walked.push([npc, x, y]);
  const rolls = [];
  run.random = () => (rolls.length ? rolls.shift() : 0.99);
  try {
    Hazards.waveStarted(run);
    ticks(5);
    const [bee] = run.bees;
    assert.ok(bee.npc, 'the swarm is in at +5');
    assert.deepEqual([bee.home.x, bee.home.y],
      [bee.npc.location.getX(), bee.npc.location.getY()], 'its spawn tile is its home');
    run.waveTicks = 10;
    // One due crawl: the player's tile, the rolls beeStep draws (skip, class, then any pick), and
    // the step it asked PathFinder for, as an offset from the swarm's own tile.
    const crawl = (tile, heading, ...next) => {
      bee.heading = heading;
      rolls.length = 0;
      rolls.push(...next);
      player.location = new Location(tile.x, tile.y, 0);
      walked.length = 0;
      run.waveTicks += 2;
      Hazards.tick(run);
      const step = walked.filter(([who]) => who === bee.npc).at(-1);
      const from = { x: bee.npc.location.getX(), y: bee.npc.location.getY() };
      return step ? { x: step[1] - from.x, y: step[2] - from.y } : null;
    };
    const gap = (step) => Math.max(Math.abs(tile.x - (bee.home.x + step.x)), Math.abs(tile.y - (bee.home.y + step.y)));
    let tile = { x: bee.home.x, y: bee.home.y + 9 };
    // Nine tiles out, no skip is possible (idle 0 there): a low class roll closes, diagonally.
    let step = crawl(tile, null, 0.5, 0.5);
    assert.ok(step.x !== 0 && step.y !== 0, 'the crawl is one of the eight compass steps, diagonal here');
    assert.equal(gap(step), 8, 'nine tiles out it closes');
    // The residual at that range holds the gap; it never steps away.
    step = crawl(tile, null, 0.5, 0.98);
    assert.equal(gap(step), 9, 'the residual at nine tiles is level, never away (0 of 419 live crawls)');
    // Two tiles out a mid roll is level: the swarm mills round the player instead of closing.
    tile = { x: bee.home.x, y: bee.home.y + 2 };
    step = crawl(tile, null, 0.5, 0.6);
    assert.equal(gap(step), 2, 'at two tiles it holds the gap - the mill');
    // Idle at three tiles is 0.29: a low roll takes no crawl at all, and the heading is forgotten.
    tile = { x: bee.home.x, y: bee.home.y + 3 };
    assert.equal(crawl(tile, { x: 0, y: 1 }, 0.1), null, 'the skipped crawl moves nothing');
    assert.equal(bee.heading, null, 'a pause forgets the heading (chance-level repeat after one)');
    // Momentum: a heading that is a crawl of the rolled class is taken as it is.
    tile = { x: bee.home.x, y: bee.home.y + 5 };
    step = crawl(tile, { x: 0, y: 1 }, 0.5, 0);
    assert.deepEqual([step.x, step.y], [0, 1], 'the heading is kept when the class allows it');
    assert.deepEqual([bee.heading.x, bee.heading.y], [0, 1], 'and stays the heading');
    // BEES.hold: a heading the class disagrees with is kept on a low roll, corrected on a high one.
    step = crawl(tile, { x: 0, y: -1 }, 0.5, 0, 0);
    assert.deepEqual([step.x, step.y], [0, -1], 'a blunder past the class (73.6% repeat their heading)');
    step = crawl(tile, { x: 0, y: -1 }, 0.5, 0, 0.9);
    assert.equal(gap(step), 4, 'otherwise the class wins and the heading turns toward the player');
    // No leash: a swarm 14 tiles from home keeps crawling. Live's swarms roam 13-20 tiles out
    // (R2 5 of 5 swarms over 13, up to 20; R6 7 of 15, up to 18) and not one of the 130
    // recorded swarms ever teleports while it is up - every teleport follows its despawn animation.
    const npc = bee.npc;
    npc.location = new Location(bee.home.x + 14, bee.home.y, 0);
    walked.length = 0;
    tile = { x: bee.home.x + 14, y: bee.home.y + 6 };
    rolls.length = 0;
    rolls.push(0.5, 0.5);
    run.waveTicks += 2;
    Hazards.tick(run);
    assert.equal(walked.filter(([who]) => who === npc).length, 1, 'fourteen tiles from home it still crawls');
    assert.notDeepEqual([npc.location.getX(), npc.location.getY()], [bee.home.x, bee.home.y], 'and never hops home');
    // The swarm's poison starts at 10 (R1 t512-514: varp 102 decays 10, 9, 8...).
    npc.location = new Location(player.location.getX(), player.location.getY(), 0);
    run.waveTicks += 2;
    const poisons = player.poison.length;
    Hazards.tick(run);
    assert.equal(player.poison.length, poisons + 1, 'under the player, it poisons');
    assert.equal(player.poison.at(-1), 10, 'starting at severity 10, not 1');
  } finally {
    PluginManager.getCoreApi().PathFinder.calculateWalkRoute = route;
  }
});

test('hazards never hold a wave open: bees and the orbs go when it is cleared', () => {
  const { run } = runWith({ bees: 2, solarflare: 1 });
  // The run's own tick would clear this enemy-less wave straight away; drive the hazards by hand.
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  // Capture: four Solarflare orbs, one per corner, all on the wave's first tick.
  assert.equal(run.hazards.size, 4);
  assert.deepEqual([...run.hazards].map((npc) => npc.getId()).sort(), [12826, 12826, 12826, 12826]);
  ticks(5);
  assert.equal(run.hazards.size, 6, 'capture: the swarms come in five ticks into the wave');
  run.tick();
  assert.equal(run.stage, 'intermission', 'no enemies left: the wave is done');
  assert.ok([...run.hazards].length === 0 && spawned.filter((npc) => npc.getId() === 12823).every((npc) => !npc.registered));
  run.end('left');
});

test('a swarm under the player stings every tick for 5-10, and Bees! III doubles that', () => {
  const { player, run } = runWith({ bees: 1 });
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  ticks(5);
  const [bee] = run.bees;
  bee.npc.location = new Location(player.location.getX() - 1, player.location.getY(), 0);
  bee.npc.getSize = () => 2;
  run.waveTicks = 1;
  Hazards.tick(run);
  assert.equal(player.damage.length, 1);
  assert.ok(player.damage[0] >= 5 && player.damage[0] <= 10,
    'capture (R2 t377-514, R6 t359/440): 5-10 a sting under Bees! I');
  assert.equal(bee.npc.anims.at(-1), 10823, 'capture: the attack animation plays on every stinging tick');
  // Bees! III: every sting of R6's twelve came out 10, 12, 14, 16, 18 or 20 - the roll doubled.
  run.modifiers.tiers.set(Modifiers.byId('bees').key, 3);
  const seen = [];
  for (let i = 0; i < 30; i++) {
    run.waveTicks += 2;
    Hazards.tick(run);
    seen.push(player.damage.at(-1));
  }
  assert.equal(seen.length, 30, 'a sting every tick the swarm covers the player');
  assert.ok(seen.every((damage) => damage >= 10 && damage <= 20 && damage % 2 === 0),
    `capture (R6 t936-2312): III hits for an even 10-20 - got ${seen.join(',')}`);
  run.end('left');
});

test('a killed swarm plays its despawn animation, teleports home and returns on the same tile', () => {
  const { player, run } = runWith({ bees: 1 });
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  ticks(5);
  const [bee] = run.bees;
  const home = { ...bee.home };
  bee.npc.location = new Location(home.x + 6, home.y + 6, 0);
  bee.lastStep = run.waveTicks; // it stepped on the killing tick: the animation waits three
  const event = { npc: bee.npc, preventDeath: false };
  hooks.beforeDeath[0](event);
  assert.equal(event.preventDeath, true, 'the engine must not take the swarm out of the world');
  assert.equal(bee.down, true);
  ticks(4);
  assert.equal(bee.npc.anims.at(-1), 10824, 'capture (R6, 41 deaths): the despawn animation');
  assert.equal(bee.npc.isRegistered(), true, 'still there - live never sends a del for a swarm');
  ticks(4);
  assert.deepEqual([bee.npc.location.getX(), bee.npc.location.getY()], [home.x, home.y],
    'three ticks after the animation it is back on its home tile');
  assert.equal(bee.npc.anims.at(-1), -1, 'with the sequence reset live sends');
  // R6 t214: the same block takes every option, the model (32709) and the health bar - the
  // user: the swarm is invisible at home and cannot be attacked, but still examines.
  assert.equal(bee.npc.enabledOps, 0, 'enabled_ops 0b00000: no Attack option while down');
  assert.deepEqual(bee.npc.modelCustomisation, [{ slot: 0, modelId: 32709 }], 'the invisible model');
  assert.deepEqual(bee.npc.headbarsRemoved, [0], 'the health bar is taken away');
  run.waveTicks = bee.reviveAt;
  Hazards.tick(run);
  assert.equal(bee.down, false);
  assert.equal(bee.npc.hp, 1, 'up again fifty ticks after the teleport');
  assert.equal(bee.npc.enabledOps, 2, 'the Attack option is back at the come-back (enabled_ops 0b00010)');
  assert.equal(bee.npc.modelCustomisation, null, 'and its own model (an empty body_customisation)');
  assert.deepEqual(bee.home, home, 'its home never changes (live reuses the same tile)');
  run.end('left');
});

test('Reentry leaves molten sand; from II it stays for the run', () => {
  const { player, run } = runWith({ reentry: 3 });
  const tile = { x: 1824, y: 3105 };
  run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 }); // keeps the wave open while it ticks
  Hazards.javelinLanded(run, tile);
  assert.deepEqual([...run.sand.keys()], ['1824,3105'], 'R5: the targeted tile alone on the impact tick');
  assert.equal(run.sand.get('1824,3105').object.getId(), 50743, 'colosseum_molten_pool_1');
  assert.equal(run.sand.get('1824,3105').object.getType(), 10);
  assert.ok(player.areaSounds.some(([id, x, y, delay, radius]) => id === 7991 && x === 1824 && y === 3105 && delay === 1 && radius === 15),
    'lava_spawn_06_large from tier II, once, on the targeted tile');
  ticks(1);
  assert.deepEqual([...run.sand.keys()], ['1824,3105', '1823,3104', '1823,3105'],
    'a tick later: south-west of the target, and west of the TARGET, not of the south-west tile');
  for (const key of ['1823,3104', '1823,3105']) {
    const side = run.sand.get(key).object;
    assert.ok([50744, 50745].includes(side.getId()), 'pool_2 or pool_3');
    assert.equal(side.getType(), 22, 'a ground decoration, not the targeted pool\'s shape 10');
  }
  // Capture (R5, 36 of 36): hurt EVERY tick, 5-14, by the pool you stood on as the tick began.
  player.location = new Location(1823, 3104, 0);
  player.damage.length = 0;
  ticks(1);
  assert.equal(player.damage.length, 1, 'the tick after the pool appears under a player who stood there');
  ticks(30);
  assert.equal(player.damage.length, 31, 'every tick, not every other');
  assert.ok(player.damage.every((amount) => amount >= 5 && amount <= 14), `5-14, got ${[...new Set(player.damage)].sort((x, y) => x - y)}`);
  assert.ok(new Set(player.damage).size > 3, 'a spread, not a constant');
  run.completeWave();
  assert.equal(run.sand.size, 3, 'permanent');
  run.end('left');
  assert.equal(run.sand.size, 0);

  const first = runWith({ reentry: 1 }, 'Tier one');
  first.run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 });
  Hazards.javelinLanded(first.run, tile);
  assert.equal(first.run.sand.size, 1);
  ticks(1);
  assert.equal(first.run.sand.size, 1, 'tier I: the targeted tile only');
  assert.ok(first.player.areaSounds.some(([id]) => id === 7973), 'lava_spawn_06 at tier I');
  first.run.completeWave();
  assert.equal(first.run.sand.size, 0, 'gone with the wave');
  first.run.end('left');

  const second = runWith({ reentry: 2 }, 'Tier two');
  second.run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 });
  Hazards.javelinLanded(second.run, tile);
  ticks(1);
  assert.deepEqual([...second.run.sand.keys()], ['1824,3105', '1823,3104'], 'tier II: the south-west tile only');
  second.run.end('left');
});

test('a temporary pool is swapped for the invisible floor loc when the wave ends, not animated away', () => {
  // Capture: R3 t2299 (wave 7's three pools, wave 8's screen opening three ticks later) and R5
  // t473 and t792. The tile takes `invisible_type8_nonblocking` (29733) with the pool's own shape and
  // rotation, a plain loc change: no despawn animation (10814 belongs to the kill tick) and no del.
  const { run } = runWith({ reentry: 1 });
  run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 });
  Hazards.javelinLanded(run, { x: 1824, y: 3105 });
  const pool = run.sand.get('1824,3105').object;
  assert.equal(pool.getId(), 50743);
  const { ObjectManager, Location } = PluginManager.getCoreApi();
  run.completeWave();
  assert.equal(run.sand.size, 0, 'the run forgets the pool');
  const left = ObjectManager.objectsAt(new Location(1824, 3105, 0));
  const gone = left.filter((object) => object.getId() === 29733);
  assert.equal(gone.length, 1, 'the tile holds the invisible loc');
  assert.equal(left.filter((object) => object.getId() === 50743).length, 0, 'and not the pool');
  assert.deepEqual([gone[0].getType(), gone[0].getFace()], [pool.getType(), pool.getFace()],
    'same shape slot and rotation as the pool');
  run.end('left');
});

test('Reentry: a pool lands under you without hurting that tick; the hit is for the tick after', () => {
  const { player, run } = runWith({ reentry: 1 });
  run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 });
  player.location = new Location(1824, 3105, 0);
  player.damage.length = 0;
  // The impact is a run task (after the run's own tick, which is where the sand hurts).
  Shared.later(run, 1, () => Hazards.javelinLanded(run, { x: 1824, y: 3105 }));
  ticks(1);
  assert.equal(run.sand.size, 1);
  assert.equal(player.damage.length, 0, 'R5 t616: the javelin landed on a player and the sand did not hit on that tick');
  ticks(1);
  assert.equal(player.damage.length, 1, 'the next tick');
  // The tile as the tick began is what counts: stepping off during a tick costs nothing the next one
  // (R5 t640: hit for the tile left on that very tick, none on the following).
  player.location = new Location(1825, 3105, 0);
  ticks(3);
  assert.equal(player.damage.length, 1, 'no more once they have left');
  run.end('left');
});

test('Reentry III: a side pool whose own tile is taken goes to a free tile beside the target', () => {
  // R5 w6, javelins two and three: the south-west and west tiles were sand already, so the pools
  // went to the north-west and north of the target (one), and the south-east (the other).
  const { run } = runWith({ reentry: 3 });
  run.spawnEnemy({ id: Waves.ids().jaguar, x: 1830, y: 3090 });
  const tile = { x: 1824, y: 3105 };
  Hazards.addSand(run, { x: 1823, y: 3104 }, true);
  Hazards.addSand(run, { x: 1823, y: 3105 }, true);
  Hazards.javelinLanded(run, tile);
  ticks(1);
  const added = [...run.sand.keys()].filter((key) => !['1823,3104', '1823,3105', '1824,3105'].includes(key));
  assert.equal(added.length, 2, 'both side pools still come');
  for (const key of added) {
    const [x, y] = key.split(',').map(Number);
    assert.ok(Math.max(Math.abs(x - 1824), Math.abs(y - 3105)) === 1, `${key} is beside the target`);
  }
  assert.equal(new Set(added).size, 2, 'two different tiles');
  run.end('left');
});

test('Volatility: the explosion is the del tick - the gib, the blast, the fireblast wave and the damage', () => {
  // The del tick arrives through the area's postLeave (the death task leaves the area as it
  // removes the NPC), so the wiring is checked at the bottom of this test.
  const { player, run } = runWith({ volatility: 1 });
  const npc = fakeNpc(Waves.ids().berserker, 1820, 3100);
  player.location = new Location(1821, 3101, 0);
  Hazards.enemyDied(run, npc, 'berserker');
  assert.equal(player.damage.length, 0, 'nothing on the kill tick - the enemy is still standing there');
  Hazards.enemyLeft(run, npc, 'berserker');
  assert.equal(player.damage.length, 1, 'caught in it, on the del tick');
  assert.ok(player.damage[0] >= 15 && player.damage[0] <= 25, 'the roll is 15-25 (141 live rolls)');
  assert.ok(player.graphics.some(([id, x, y]) => id === 2713 && x === 1820 && y === 3100),
    'the explosion graphic at its centre');
  const wave = player.graphics.filter(([id]) => id === 131);
  assert.equal(wave.length, 9, 'the fireblast wave covers a 3x3 for a 1x1 (R2 t774)');
  assert.ok(wave.every(([, x, y, delay]) => delay === 2 * Math.max(Math.abs(x - 1820), Math.abs(y - 3100))),
    'each tile fires at twice its Chebyshev distance from the centre');
  assert.ok(player.areaSounds.some(([id, x, y]) => id === Shared.SOUND.VOLATILITY_EXPLOSION && x === 1820 && y === 3100),
    'the explosion sound');
  const gib = spawned.find((n) => n.__colosseumRun === run && n.getId() === 12828);
  assert.ok(gib?.anims.includes(10834), 'the human gib plays its own animation');
  player.location = new Location(1822, 3100, 0);
  Hazards.enemyLeft(run, fakeNpc(Waves.ids().berserker, 1820, 3100), 'berserker');
  assert.equal(player.damage.length, 1, 'two tiles away is clear at tier I');
  // A Manticore is size 3: the wave covers its whole blast area (5x5 at tier I), and the sound
  // is still the small one - the tier picks the sound, not the size (R2: the size-3 colossi get
  // 7970 at tier I, 1x1 humans get 7992 from tier II).
  const manticore = fakeNpc(Waves.ids().manticore, 1820, 3094);
  manticore.getSize = () => 3;
  player.location = new Location(1820, 3096, 0);
  const blasts = player.graphics.filter(([id]) => id === 131).length;
  Hazards.enemyLeft(run, manticore, 'manticore');
  assert.equal(player.damage.length, 2, 'the blast of a 3x3 reaches further');
  const { RegionManager } = PluginManager.getCoreApi();
  const expected = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if ((RegionManager.getClipping(1821 + dx, 3095 + dy, 0, run.area) & RegionManager.BLOCKED_MASK) === 0) {
        expected.push(`${1821 + dx},${3095 + dy}`);
      }
    }
  }
  const fired = player.graphics.filter(([id]) => id === 131).slice(blasts).map(([, x, y]) => `${x},${y}`);
  assert.deepEqual(fired.sort(), expected.sort(), 'a 5x5 wave for a 3x3 at tier I, minus the pillars');
  assert.equal(player.areaSounds.filter(([id]) => id === Shared.SOUND.VOLATILITY_EXPLOSION_LARGE).length, 0,
    'a size-3 enemy still gets the small sound at tier I');
  assert.ok(spawned.find((n) => n.__colosseumRun === run && n.getId() === 12829)?.anims.includes(10835),
    'the Manticore gib');
  // A jaguar is 2x2 (R2 t547, the live capture): the wave is its footprint grown by the reach -
  // 4x4 - and the delays run from the tile nearest its middle, its own south-west corner.
  {
    const jaguar = fakeNpc(Waves.ids().jaguar, 1819, 3112);
    jaguar.getSize = () => 2;
    const before = player.graphics.length;
    Hazards.enemyLeft(run, jaguar, 'jaguar');
    const jagWave = player.graphics.slice(before).filter(([id]) => id === 131);
    const tiles = jagWave.map(([, x, y]) => `${x},${y}`).sort();
    const expected = [];
    for (let dx = -1; dx <= 2; dx++) {
      for (let dy = -1; dy <= 2; dy++) {
        if ((RegionManager.getClipping(1819 + dx, 3112 + dy, 0, run.area) & RegionManager.BLOCKED_MASK) === 0) {
          expected.push(`${1819 + dx},${3112 + dy}`);
        }
      }
    }
    assert.equal(expected.length, 14, 'control: the live capture has 14 of the 16 - the pillar takes two');
    assert.deepEqual(tiles, expected.sort(),
      'capture (R2 t547): the footprint plus the ring, minus the tiles the pillar takes');
    assert.ok(jagWave.every(([, x, y, delay]) => delay === 2 * Math.max(Math.abs(x - 1819), Math.abs(y - 3112))),
      'each tile delayed twice its Chebyshev distance from the south-west corner');
    assert.ok(player.graphics.slice(before).some(([id, x, y]) => id === 2713 && x === 1819 && y === 3112),
      'the explosion graphic on that same middle tile');
  }
  // Tier II: everyone gets the large sound, and the wave gains a ring.
  const { player: second, run: hotRun } = runWith({ volatility: 2 });
  second.location = new Location(1821, 3101, 0);
  const small = fakeNpc(Waves.ids().berserker, 1820, 3100);
  Hazards.enemyLeft(hotRun, small, 'berserker');
  assert.ok(second.areaSounds.some(([id]) => id === Shared.SOUND.VOLATILITY_EXPLOSION_LARGE),
    'from tier II even a 1x1 gets the large sound');
  const hotExpected = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if ((RegionManager.getClipping(1820 + dx, 3100 + dy, 0, hotRun.area) & RegionManager.BLOCKED_MASK) === 0) {
        hotExpected.push(`${1820 + dx},${3100 + dy}`);
      }
    }
  }
  const ring = second.graphics.filter(([id]) => id === 131).map(([, x, y]) => `${x},${y}`);
  assert.deepEqual(ring.sort(), hotExpected.sort(), 'a 5x5 wave for a 1x1 at tier II, minus the pillars');
  hotRun.end('left');
  // The wiring: the del tick arrives through the area's postLeave, not Run.tick's fallback.
  const { player: wired, run: wiredRun } = runWith({ volatility: 1 });
  const leaving = fakeNpc(Waves.ids().berserker, 1820, 3100);
  leaving.hp = 0;
  wiredRun.npcs.add(leaving);
  wired.location = new Location(1821, 3101, 0);
  wiredRun.area.postLeave(leaving, false);
  assert.equal(wired.damage.length, 1, 'the postLeave del fires the explosion');
  assert.equal(wiredRun.npcs.has(leaving), false, 'and takes the enemy out of the wave');
  wiredRun.end('left');
  run.end('left');
});

test('Totemic: a wounded enemy gets a totem to its south-west that heals 30% at a time', () => {
  const { Projectile } = PluginManager.getCoreApi();
  const { run } = runWith({ totemic: 1 });
  const enemy = fakeNpc(Waves.ids().javelin, 1825, 3110);
  enemy.maxHp = 100;
  enemy.hp = 50;
  run.npcs.add(enemy);
  run.waveTicks = 10;
  Hazards.tick(run);
  const record = run.totems.get(enemy);
  assert.ok(record?.totem);
  const totem = record.totem;
  assert.deepEqual([totem.location.getX(), totem.location.getY()], [1824, 3109]);
  const shots = [];
  const realCreate = Projectile.createProjectile;
  Projectile.createProjectile = (from, to, id, start, travel, fromHeight, toHeight) => {
    shots.push([id, start, travel, fromHeight, toHeight]);
    return realCreate(from, to, id, start, travel, fromHeight, toHeight);
  };
  try {
    run.waveTicks = 17; // spawn+7 (R3): the first heal
    Hazards.tick(run);
    assert.ok(totem.anims.includes(10828), 'the healing animation');
    assert.deepEqual(shots.at(-1), [2687, 90, 180, 55, 34.5],
      'the heal projectile: cycle 90 to 180, heights 220 -> 138, quartered for the API');
    ticks(5);
    assert.equal(enemy.hp, 50, 'still in flight at +5');
    ticks(1);
    assert.equal(enemy.hp, 80, 'the heal lands six ticks after the throw');
    run.waveTicks = 23; // +6: the next heal
    Hazards.tick(run);
    totem.hp = 0; // killed mid-flight
    ticks(6);
    assert.equal(enemy.hp, 80, 'R3, 12 of 12: a heal whose totem dies before it lands is lost');
  } finally {
    Projectile.createProjectile = realCreate;
  }
  enemy.hp = 0;
  run.tick();
  assert.equal(totem.registered, false, 'the totem goes with its enemy');
  run.end('left');
});

// ------------------------------------------------------------------ Sol Heredit

test("Sol's patterns: Spear 1 is 5x6 and two lines of 4; the Shields leave one safe ring", () => {
  const sol = { x: 1823, y: 3105 };
  const player = { x: 1822, y: 3107 };
  assert.equal(Patterns.directionTo(sol, player), 'W');
  const first = Patterns.spear(sol, player, false);
  assert.equal(first.length, 25 + 5 + 8);
  assert.ok(first.some((tile) => tile.x === 1821 && tile.y === 3106), 'the line from (x-2, y+1)');
  assert.ok(!first.some((tile) => tile.x === 1821 && tile.y === 3105), 'Spear 1 leaves the corner line gap');
  const second = Patterns.spear(sol, player, true);
  assert.equal(second.length, 25 + 5 + 12);
  // Near the east side the west lines are not clipped by the arena's edge, so they show their
  // whole 8-tile run (the capture's rule) instead of the four the divider cuts Spear 1 to.
  const east = { x: 1827, y: 3105 };
  const long = Patterns.spear(east, { x: 1826, y: 3107 }, false);
  for (const [dx, dy] of [[-2, 1], [-2, 3]]) {
    for (let step = 0; step < 8; step++) {
      assert.ok(long.some((tile) => tile.x === east.x + dx - step && tile.y === east.y + dy), `line tile ${step} of 8`);
    }
    assert.ok(!long.some((tile) => tile.x === east.x + dx - 8 && tile.y === east.y + dy), 'the line stops at 8 (1817 is outside)');
  }
  const centre = { x: sol.x + 2, y: sol.y + 2 };
  const ring = (tiles, r) => tiles.some((tile) => Math.max(Math.abs(tile.x - centre.x), Math.abs(tile.y - centre.y)) === r);
  assert.equal(ring(Patterns.shield(sol, false), 4), false, 'Shield 1: safe at 9x9');
  assert.equal(ring(Patterns.shield(sol, false), 5), true);
  assert.equal(ring(Patterns.shield(sol, true), 5), false, 'Shield 2: safe at 11x11');
  for (const tile of Patterns.shield(sol, true)) assert.ok(Patterns.inside(tile.x, tile.y));
});

test('the barricade closes the gaps between the four pillars', () => {
  const tiles = Patterns.barricade();
  const blocked = (x, y) => tiles.some((tile) => tile.x === x && tile.y === y) ||
    (RegionManager.getClipping(x, y, 0) & RegionManager.BLOCKED_MASK) !== 0;
  const { minX, maxX, minY, maxY } = Patterns.BARRICADE;
  for (let x = minX; x <= maxX; x++) assert.ok(blocked(x, minY) && blocked(x, maxY), `x ${x}`);
  for (let y = minY; y <= maxY; y++) assert.ok(blocked(minX, y) && blocked(maxX, y), `y ${y}`);
});

/** A run at wave 12 with Sol landed. */
function solRun(name = 'Challenger') {
  const player = fakePlayer(name);
  const run = Run.start(player);
  run.removeMinimus();
  run.wave = 11;
  run.stage = 'sol-landing';
  Sol.land(run);
  const sol = run.solFight.npc;
  sol.maxHp = 1500;
  sol.hp = 1500;
  return { player, run, fight: run.solFight, sol };
}

function hudEvents(player) {
  return hooks.emitted.filter(([name, payload]) => name.startsWith('boss-hud:') && payload.player === player);
}

/** The boss-hud events one call (usually one tick) emits. */
function hudEventsDuring(player, action) {
  const before = hudEvents(player).length;
  action();
  return hudEvents(player).slice(before);
}

test('Sol shows his own health bar two ticks after landing and keeps it on his hitpoints', () => {
  const { player, run, sol } = solRun('SolHud');
  try {
    ticks(1);
    assert.deepEqual(hudEvents(player), [], '243/930008 ticks 4922–4923: no bar on landing or the next tick');
    ticks(1);
    assert.deepEqual(hudEvents(player), [
      ['boss-hud:show', { player, npcId: Sol.SOL, current: 1500, maximum: 1500, fadeIn: false }],
    ], '243/930008 tick 4924: Sol shows at full health in boss mode, the open script once on the show tick');

    for (const current of [1474, 1468]) {
      sol.setHitpoints(current);
      for (const onDamage of hooks.custom['combat:damage-applied']) onDamage({ target: sol });
    }
    assert.deepEqual(hudEvents(player).slice(1), [
      ['boss-hud:update', { player, current: 1474 }],
      ['boss-hud:update', { player, current: 1468 }],
    ], '237/1150 tick 14777 (Leagues VI, corroboration only): two hits in one tick each update the bar');

    sol.setHitpoints(1500);
    assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [
      ['boss-hud:update', { player, current: 1500 }],
      ['boss-hud:reopen', { player }],
    ], 'the bar also follows healing, before the tick\'s re-open');
    assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [
      ['boss-hud:reopen', { player }],
    ], 'unchanged HP sends no redundant update');
  } finally {
    run.end('left');
  }
});

test('Sol re-opens his health bar every fight tick, refreshes it after a phase change and from the kill-message tick', () => {
  const { player, run, sol } = solRun('SolHudTimings');
  const hides = () => hudEvents(player).filter(([name]) => name === 'boss-hud:hide');
  const reopen = ['boss-hud:reopen', { player }];
  const fade = ['boss-hud:fade', { player, fadeIn: true }];
  try {
    ticks(2);
    for (let tick = 1; tick <= 3; tick++) {
      assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [reopen],
        '243/930008 t4925–5357, 231/911282 t10962–11387: colours and 2376 again on every fight tick');
    }
    sol.setHitpoints(1350);
    assert.deepEqual(hudEventsDuring(player, () => Sol.attack(sol)), [], 'the phase line comes first'); // the transition is his next attack
    assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [['boss-hud:update', { player, current: 1350 }], fade],
      '243/930008 t4988: a refresh tick re-sends no colours or open script');
    for (let count = 2; count <= 5; count++) {
      assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [fade], '243/930008 ticks 4988–4992: refresh after the phase line');
    }
    assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [reopen], 'the phase refresh is over and the re-opens resume');

    sol.setHitpoints(0);
    sol.registered = false;
    assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [['boss-hud:update', { player, current: 0 }], fade],
      '243/930008 t5358, 231/911282 t11388: the refresh starts on the kill-message tick (+0) and the re-opens stop');
    assert.equal(run.stage, 'won');
    for (let count = 1; count <= 8; count++) {
      assert.deepEqual(hudEventsDuring(player, () => ticks(1)), [fade], '243/930008 t5359–5366: refresh through kill +8');
    }
    assert.deepEqual(hudEventsDuring(player, () => ticks(4)), [], 'no more refreshes or re-opens');
    assert.deepEqual(hides(), [], 'no fade-out by kill +12');
    ticks(1);
    assert.deepEqual(hides(), [
      ['boss-hud:hide', { player, clearContainer: true }],
    ], '243/930008 t5371 and t5375: fade at +13 and empty the container when the bar clears');
  } finally {
    run.end('left');
  }
});

test('Sol drops the health bar on player death and the arena exit always empties its container', () => {
  const reset = (player) => ['boss-hud:reset', { player }];
  const { player, run } = solRun('SolHudDeath');
  try {
    ticks(2);
    assert.equal(hudEvents(player).at(-1)?.[0], 'boss-hud:show', 'the player has a bar to hide');
    Arena.dyingInRun({ player });
    assert.deepEqual(hudEvents(player).at(-1), ['boss-hud:hide', { player, fade: false, afterTicks: 0 }]);
    ticks(1);
    assert.equal(hudEvents(player).at(-1)?.[0], 'boss-hud:hide', 'a dying player gets no re-open');
    assert.deepEqual(hudEventsDuring(player, () => run.end('death')), [reset(player)],
      '231/911282 t3791 and t7285: the death\'s teleport tick hides hp and runs 2249 on the container');
    ticks(17);
    assert.equal(hudEvents(player).filter(([name]) => name === 'boss-hud:hide').length, 1, 'clearing the run does not hide the bar a second time');
  } finally {
    run.end('left');
  }

  const early = solRun('SolHudEarlyLeave');
  assert.deepEqual(hudEventsDuring(early.player, () => early.run.end('teleported')), [reset(early.player)],
    'the container is emptied on the way out even with no bar showing');
  ticks(2);
  assert.deepEqual(hudEvents(early.player), [reset(early.player)], 'a delayed show cannot survive the end of the run');

  const left = solRun('SolHudLeave');
  assert.deepEqual(hudEventsDuring(left.player, () => left.run.end('left')), [reset(left.player)], '243/930008 t5403: on the confirm tick');
  assert.deepEqual(hudEventsDuring(left.player, () => ticks(1)), []);
  assert.deepEqual(hudEventsDuring(left.player, () => ticks(1)), [reset(left.player)], '243/930008 t5405: and again on the teleport tick');
});

test("Sol's weapon and footwork achievements track attacks and actual run steps", () => {
  const { Equipment, ItemIdentifiers } = Shared.core();
  const { player, run, fight, sol } = solRun();
  const weaponSlot = Equipment.WEAPON_SLOT;
  player.equipment[weaponSlot] = { getId: () => ItemIdentifiers.BRONZE_SPEAR };
  CombatAchievements.solAttack({ player, target: sol });
  assert.equal(fight.achievements.onlyAllowedWeapons, true, 'a spear is allowed');
  player.equipment[weaponSlot] = { getId: () => ItemIdentifiers.BRONZE_SCIMITAR };
  CombatAchievements.solAttack({ player, target: sol });
  assert.equal(fight.achievements.onlyAllowedWeapons, false, 'an unlisted weapon fails the restriction');

  let ranThisCycle = false;
  player.getMovementQueue = () => ({ didRunThisCycle: () => ranThisCycle });
  CombatAchievements.solTick(run);
  assert.equal(fight.achievements.ran, false, 'walking does not count as running');
  ranThisCycle = true;
  CombatAchievements.solTick(run);
  assert.equal(fight.achievements.ran, true, 'an actual run step fails the no-running task');
  run.end('left');
});

test('wave 12: the first visit pans the camera to his seat, and he jumps with the greeting still up', (t) => {
  const player = fakePlayer('FirstTime');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  const seated = run.sol;
  run.removeMinimus();
  run.wave = 11;
  run.loot.future = Loot.roll(12, player);
  run.stage = 'starting';
  run.startWave();
  // rsprox.net 1150 t14753, its first entry ever: the shot's first tick.
  assert.equal(run.stage, 'sol');
  assert.equal(player.varbits.get(9809), 1, 'capture: colosseum_boss_cutscene_seen comes on at +0');
  assert.equal(player.getAttribute(Sol.ATTR.CUTSCENE), 1);
  assert.equal(player.varbits.get(12393), 1, 'capture: busy comes on with the shot');
  assert.equal(player.statements.length, 0, 'the page is not up yet');
  ticks(2);
  assert.equal(player.varbits.get(542), 1, 'capture t14755: cutscene_status at +2');
  assert.deepEqual(player.cameraMoves?.[0], [1824, 3104, 1390, { rate: 232, rate2: 100 }],
    'capture: cam_moveto(1824, 3104) height 1390, rate 232/100');
  assert.deepEqual(player.cameraLooks?.[0], [1824, 3122, 990, { rate: 232, rate2: 232 }],
    'capture: cam_lookat(1824, 3122) height 990');
  assert.equal(player.varbits.get(6719), 2, 'the minimap goes with the camera');
  ticks(1);
  assert.deepEqual(player.cameraMoves?.[1], [1824, 3112, 1390, { rate: 7, rate2: 0 }],
    'capture t14756: the camera settles on the seat at +3 under the black fade');
  ticks(3);
  assert.equal(player.statements.length, 1, 'capture t14759: his greeting at +6');
  assert.ok(seated.anims.includes(10876), 'and the seated arena jump on the same tick');
  assert.equal(run.stage, 'sol-landing', 'capture t14760: he jumps the tick after the page, box still up');
  ticks(1);
  assert.ok(player.messages.includes('@mes_hl_red@Sol Heredit jumps down from his seat...</col>'));
  ticks(4);
  assert.equal(player.varbits.get(542), 0, 'capture t14764: the shot hands the camera back');
  assert.deepEqual(player.cameraResets, [true], 'with cam_reset on that tick');
  assert.equal(player.chatbox, -1, 'and the landing HUD replaces the greeting box');
  assert.equal(player.chatCloses?.length, 1, 'one close, five ticks after the page');
});

test('wave 12: a second visit has no shot - the greeting, if any, jumps with the wave start', (t) => {
  const player = fakePlayer('SecondTime');
  player.setAttribute(Sol.ATTR.CUTSCENE, 1);
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.removeMinimus();
  run.wave = 11;
  run.loot.future = Loot.roll(12, player);
  run.stage = 'starting';
  run.startWave();
  assert.equal(player.cameraMoves, undefined, 'no camera pan after the first visit (32 of 33 entries)');
  assert.equal(player.cameraLooks, undefined);
  assert.equal(player.statements.length, 1, 'his greeting for this attempt still comes');
  assert.equal(run.stage, 'sol-landing', 'and he jumps on the same tick, as upstream had him do');
  assert.equal(player.varbits.get(9809), undefined, 'the flag is only written by the shot');
});

test('wave 12: Sol greets by attempt, lands behind the barricade, and his death brings out the chest', (t) => {
  const player = fakePlayer('Twelve');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.removeMinimus();
  run.wave = 11;
  run.loot.future = Loot.roll(12, player);
  run.stage = 'starting';
  run.startWave();
  assert.equal(run.stage, 'sol', 'his greeting first');
  assert.equal(player.getAttribute(Sol.ATTR.ATTEMPTS), 1);
  assert.equal(player.statements.length, 0, 'the whole shot comes first (the test above)');
  run.stage = 'sol-landing';
  run.modifiers.add(Modifiers.byId('solarflare').key);
  Sol.land(run);
  assert.equal(run.stage, 'wave');
  assert.equal(run.sol, null, 'the seated Sol is gone');
  const sol = run.solFight.npc;
  sol.maxHp = sol.hp = 1500;
  assert.equal(sol.getId(), Sol.SOL);
  assert.deepEqual(sol.chats, [], 'capture: he speaks three ticks after landing, not on it');
  ticks(3);
  assert.deepEqual(sol.chats, ["Let's start by testing your footwork."]);
  assert.deepEqual(player.chatMessages.at(-1), ["Let's start by testing your footwork.", 'Sol Heredit'],
    'capture: the line goes to the chatbox as npc_say too');
  assert.ok(run.barricade.length > 40);
  assert.ok(run.npcs.has(sol));
  const orb = run.solarflare.orbs[0].npc;
  assert.equal(orb.isRegistered(), true);
  sol.hp = 0;
  sol.registered = false;
  run.tick();
  assert.equal(run.stage, 'won');
  const completed = hooks.emitted.filter(([name, payload]) =>
    name === 'colosseum:wave-completed' && payload.player === player);
  assert.equal(completed.length, 1, 'wave completion event is emitted on the kill tick');
  assert.equal(completed[0][1].wave, 12);
  assert.equal(orb.isRegistered(), false, '237/1150 t25440: orb goes on the kill tick');
  assert.equal(hooks.emitted.filter(([name, payload]) => name === 'collection-log:obtain' && payload.player === player).length, 0,
    'the kill tick counts nothing: live logs the win when the chest is opened (t14991 kill -> t15013 log)');
  assert.equal(player.getAttribute(Sol.ATTR.KILLS), 1);
  assert.equal(player.getAttribute(Scoreboard.ATTR.BEST), run.totalTicks, "the run's time is the scoreboard's best");
  ticks(7);
  assert.equal(run.minimus?.getId() ?? null, null, '237/1150 t25447: no Minimus through +7');
  assert.equal(run.chest?.getId() ?? null, null);
  assert.deepEqual(player.jingles, [], 'no sendJingle: that would re-send the track');
  ticks(1);
  assert.deepEqual(player.songs.slice(-2), [[147, Shared.MUSIC_NO_FADES], [147, Shared.MUSIC_KILL_TAIL_FADES]],
    'capture: silence, the jingle, silence fading out');
  assert.equal(player.session.currentMusicTrack, 147,
    'a popup jingle after the victory resumes the silence, not the run track (R1 plays nothing)');
  assert.equal(player.clientPackets.length, 1, 'one bare jingle packet');
  assert.equal(player.clientPackets[0].readUInt16BE(1), 305, 'the victory jingle');
  assert.deepEqual(player.messages.at(-1), '<col=00ff00>Search the chest nearby to retrieve your earned rewards!</col>',
    'capture: the chest is pointed out when Minimus comes out');
  assert.deepEqual([run.minimus.location.getX(), run.minimus.location.getY(), run.minimus.face],
    [1830, 3103, 3], 'Minimus appears at +8 facing west');
  assert.equal(run.chest?.getId() ?? null, null);
  ticks(1);
  assert.equal(run.stage, 'finished');
  assert.deepEqual(
    [run.chest.getId(), run.chest.getLocation().getX(), run.chest.getLocation().getY(), run.chest.getType(), run.chest.getFace()],
    [50741, 1829, 3105, 10, 1], '237/1150 t25449: the rewards chest at +9');
  assert.deepEqual(player.areaSounds.filter(([id]) => id === Shared.SOUND.MODIFIER_CLAIM_CHEST || id === Shared.SOUND.MODIFIER_CLAIM),
    [[Shared.SOUND.MODIFIER_CLAIM_CHEST, 1829, 3105, 10, 15], [Shared.SOUND.MODIFIER_CLAIM, 1829, 3105, 45, 15]],
    'the win\'s chest falls with the same two sounds, on its own tick (R1 t5367)');
  assert.ok(run.loot.rewards.some(({ id }) => id === 28947), "Dizana's quiver");
  assert.ok(Shared.gloryOf(player) > 0, 'Glory kept');
  run.end('left');
  assert.equal(run.barricade.length, 0);
});

test('Volatility delays the chest and Solarflare and leaves Sol’s gib for three ticks', (t) => {
  const { player, run, sol } = solRun('Volatile');
  t.after(() => run.end('left'));
  run.modifiers.add(Modifiers.byId('volatility').key);
  run.modifiers.add(Modifiers.byId('solarflare').key);
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0].npc;
  assert.equal(orb.isRegistered(), true);
  // The body in the capture is five tiles wide, with its origin at the south-west corner.
  sol.location = new Location(1822, 3106, 0);
  sol.getSize = () => 5;
  sol.hp = 0;
  sol.registered = false;
  run.tick();
  assert.equal(player.getAttribute(Sol.ATTR.KILLS), 1);
  ticks(8);
  assert.equal(run.chest?.getId() ?? null, null);
  assert.equal(run.minimus?.getId() ?? null, null);
  assert.deepEqual(player.jingles, []);
  assert.equal(orb.isRegistered(), true, '237/1150 t14991–14999: the orb survives the kill tick');
  assert.equal(player.graphics.some(([id]) => id === 2724), false, 'no early explosion');
  ticks(1);
  const gib = spawned.find((npc) => npc.__colosseumRun === run && npc.getId() === 12832);
  assert.ok(gib?.isRegistered(), '237/1150 t15000: the gib at +9');
  assert.ok(gib?.anims.includes(10836), 'the gib plays the colossi gib animation (t15000: 10836)');
  assert.deepEqual([gib.location.getX(), gib.location.getY()], [1822, 3106]);
  assert.equal(run.npcs.has(gib), false, 'the gib is not an enemy');
  assert.deepEqual(player.graphics.filter(([id]) => id === 2724), [[2724, 1824, 3108, 0]]);
  // Capture (t15000): his explosion is the full Volatility one - the fireblast wave runs out over
  // the blast area, each tile delayed twice its Chebyshev distance from the middle tile.
  const solWave = player.graphics.filter(([id]) => id === 131);
  assert.ok(solWave.length >= 40, `the wave covers his blast area (${solWave.length} tiles)`);
  assert.ok(solWave.every(([, x, y, delay]) =>
    delay === 2 * Math.max(Math.abs(x - 1824), Math.abs(y - 3108))),
    'each tile fires at twice its distance from the middle tile (1824,3108)');
  assert.ok(solWave.some(([, x, y]) => x === 1822 && y === 3106) && solWave.some(([, x, y]) => x === 1827 && y === 3111),
    'from his south-west corner to a tile past his north-east edge (anchor + [-1..5])');
  assert.ok(player.areaSounds.some(([id, x, y]) => id === Shared.SOUND.VOLATILITY_EXPLOSION && x === 1824 && y === 3108),
    'the explosion sound, at his middle tile');
  assert.equal(run.minimus?.getId() ?? null, null);
  ticks(1);
  assert.deepEqual(player.songs.slice(-2), [[147, Shared.MUSIC_NO_FADES], [147, Shared.MUSIC_KILL_TAIL_FADES]],
    'capture: silence, the jingle, silence fading out');
  assert.equal(run.minimus?.getId(), 12808);
  assert.equal(run.minimus?.getEnabledOps(), 0b00100,
    'capture (R1 t5366): the post-win Minimus offers only Leave');
  assert.equal(run.chest?.getId() ?? null, null);
  assert.equal(orb.isRegistered(), true);
  ticks(1);
  assert.equal(run.chest?.getId(), 50741, '237/1150 t15002: chest at +11');
  assert.equal(orb.isRegistered(), false, 'orb removed with the chest');
  assert.equal(gib.isRegistered(), true);
  ticks(1);
  assert.equal(gib.isRegistered(), false, '237/1150 t15003: gib removed at +12');
});

test('Volatility keeps the Solarflare orbs walking after Sol’s kill until the chest tick, harmlessly', (t) => {
  // 231/911282 (normal world, Solarflare I + Volatility I): the orbs reach their corners at t11385,
  // Sol dies at t11388, the four orbs crawl on t11392/11394/11396/11398 (kill +4/+6/+8/+10) and are
  // deleted with the chest at t11399 (+11).
  const { player, run, sol } = solRun('Flare walker');
  t.after(() => run.end('left'));
  run.modifiers.add(Modifiers.byId('volatility').key);
  run.modifiers.add(Modifiers.byId('solarflare').key);
  const core = PluginManager.getCoreApi();
  const routed = [];
  const originalRoute = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = (npc, x, y) => routed.push([npc, x, y]);
  t.after(() => { core.PathFinder.calculateWalkRoute = originalRoute; });
  Hazards.waveStarted(run);
  const orbs = run.solarflare.orbs;
  assert.equal(orbs.length, 4);
  // As live: every orb arrived on a corner three ticks before the kill, so its hold ends at kill +4.
  const killTick = run.waveTicks + 1;
  for (const orb of orbs) orb.nextStep = killTick + 4;
  sol.hp = 0;
  sol.registered = false;
  run.tick();
  assert.equal(run.stage, 'won');
  const damageBefore = player.damage.length;
  const home = player.location;
  const moves = [];
  for (let after = 1; after <= 11; after++) {
    const before = routed.length;
    ticks(1);
    if (routed.length > before) moves.push([after, routed.length - before]);
    if (after === 4) {
      // Put the player on the first orb's new tile: it rests there at +5 and steps off at +6, which
      // would burn during a wave; after the kill it does not (the recording shows neither way).
      const tile = orbs[0].path[orbs[0].index];
      orbs[0].npc.location = new Location(tile.x, tile.y, 0);
      player.location = new Location(tile.x, tile.y, 0);
    }
    if (after === 7) {
      // Back where they stood before Sol's explosion at +9, which is not what this test is about.
      assert.equal(player.damage.length, damageBefore, 'no damage after the kill (main\u2019s solarflareHit also drops it outside the wave; the prayer drain test covers harmless)');
      player.location = home;
    }
    if (after < 11) assert.ok(orbs.every(({ npc }) => npc.isRegistered()), `the orbs are still out at +${after}`);
  }
  assert.deepEqual(moves, [[4, 4], [6, 4], [8, 4], [10, 4]],
    '231/911282 t11392-t11398: all four orbs crawl at kill +4, +6, +8 and +10');
  assert.equal(run.chest?.getId(), 50741, 'chest at +11');
  assert.ok(orbs.every(({ npc }) => !npc.isRegistered()), '231/911282 t11399: all four orbs go with the chest');
});

test('leaving a run cancels Sol’s gib while its spawn is still queued', (t) => {
  const { run, sol } = solRun('Queued gib');
  const api = Shared.api();
  const spawnNpc = api.spawnNpc;
  const removeNpc = api.removeNpc;
  const queue = api.core.World.getAddNPCQueue();
  const gibId = 12832;
  let gib;
  t.after(() => {
    run.end('logout');
    if (gib) PluginManager.removeNpc(gib);
  });
  t.mock.method(api, 'spawnNpc', (options) => {
    const npc = spawnNpc(options);
    if (options.id === gibId) {
      gib = npc;
      gib.registered = false;
      queue.push(gib);
    }
    return npc;
  });
  t.mock.method(api, 'removeNpc', (npc) => npc === gib ? PluginManager.removeNpc(npc) : removeNpc(npc));
  run.modifiers.add(Modifiers.byId('volatility').key);

  sol.hp = 0;
  sol.registered = false;
  run.tick();
  ticks(9);
  assert.ok(gib && queue.includes(gib) && !gib.isRegistered(), 'the gib is pending registration');
  run.end('logout');
  assert.equal(queue.includes(gib), false, 'the ended run leaves no queued gib');
});

test('dying after Sol falls cancels the pending victory rewards', (t) => {
  const { player, run, sol } = solRun('Dying victor');
  t.after(() => run.end('death'));
  sol.hp = 0;
  sol.registered = false;
  run.tick();
  assert.equal(run.stage, 'won');
  ticks(7);
  Arena.dyingInRun({ player });
  ticks(4);
  assert.equal(run.chest?.getId() ?? null, null);
  assert.equal(run.minimus?.getId() ?? null, null);
  assert.deepEqual(player.jingles, []);
});

test('victory sends the retail chest message at the reward tick', {
  skip: 'The retail system message is omitted from this change.',
}, () => {});

test("Sol's Spear and Shield land 3 ticks after the swing as his own hits, smoke and damage together", () => {
  const smokes = new Set([2669, 2670, 2671, 2672]);
  for (const style of ['spear', 'shield']) {
    const { run, fight, sol, player } = solRun(`Swing${style}`);
    const at = { x: sol.location.getX(), y: sol.location.getY() };
    const tile = style === 'spear' ? { x: at.x + 2, y: at.y + 2 } : Patterns.shield(at, false)[0];
    player.location = new Location(tile.x, tile.y, 0);
    player.graphics.length = 0;
    fight.forced = style;
    Sol.attack(sol);
    ticks(2);
    assert.equal(player.graphics.filter(([id]) => smokes.has(id)).length, 0, `${style}: no smoke 2 ticks after the swing`);
    assert.equal(player.damage.length, 0, `${style}: no damage 2 ticks after the swing`);
    ticks(1);
    assert.equal(player.damage.length, 1, `${style}: the damage 3 ticks after the swing`);
    assert.ok(player.damage[0] >= 1 && player.damage[0] <= 44);
    // Live (rsprox.net recordings): Thorns and shield reflect answer his spear, shield, triple and
    // grapple, so each is his own hit through the hit queue (tests/colosseum-sol-pacts.test.cjs).
    assert.equal(player.pendingHits.at(-1).getAttacker(), sol, 'his own hit');
    run.end('left');
  }
});

test('the crystals: one of the first three tiles of their edge, and the next charge 25-35 after the fire', () => {
  const seen = [new Set(), new Set(), new Set(), new Set()];
  for (const r of [0, 0.5, 0.99]) {
    const { run, fight, sol } = solRun(`Crystal${r}`);
    run.random = () => r;
    run.waveTicks = 1;
    for (const hp of [1300, 1100, 700, 300]) {
      sol.hp = hp;
      Sol.attack(sol);
      ticks(2);
      const { npc } = fight.crystals.at(-1);
      seen[fight.crystals.length - 1].add(`${npc.location.getX()},${npc.location.getY()}`);
      ticks(6);
    }
    if (r === 0) {
      fight.laserCooldown = 1;
      Sol.tick(run);
      for (const { npc } of fight.crystals) assert.ok(npc.anims.includes(10801), 'all charge together');
      assert.ok(fight.laserCooldown >= 4 + 25 && fight.laserCooldown <= 4 + 35,
        `counted from the charge: its 4 ticks, then 25-35 from the fire (${fight.laserCooldown})`);
    }
    run.end('left');
  }
  assert.deepEqual(seen.map((tiles) => [...tiles].sort()), [
    ['1819,3113', '1820,3113', '1821,3113'], ['1831,3101', '1831,3102', '1831,3103'],
    ['1819,3100', '1820,3100', '1821,3100'], ['1818,3101', '1818,3102', '1818,3103'],
  ], 'rsprox.net recordings: 132 crystals; the normal-world fight\'s 1821, 3103, 1819, 3102');
});

test("Sol opens with a Spear, and a second Spear or Shield in a row uses the second pattern", () => {
  const { run, fight, sol } = solRun();
  assert.equal(Sol.nextAttack(fight), 'spear');
  assert.equal(Sol.attack(sol), 7);
  assert.deepEqual([fight.last, fight.second], ['spear', false]);
  fight.forced = 'spear';
  Sol.attack(sol);
  assert.deepEqual([fight.last, fight.second], ['spear', true], 'Spear 2');
  fight.forced = 'spear';
  Sol.attack(sol);
  assert.equal(fight.second, false, 'then Spear 1 again');
  fight.forced = 'shield';
  assert.equal(Sol.attack(sol), 6);
  assert.equal(fight.second, false, 'a different attack resets');
  for (let i = 0; i < 50; i++) assert.ok(['spear', 'shield'].includes(Sol.nextAttack(fight)), 'no specials in phase 1');
  run.end('left');
});

test('a Special is forced once its 2-8 attack gap is up, from the pool the phase has unlocked', (t) => {
  const { run, fight, sol } = solRun();
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  assert.deepEqual(Sol.SPECIAL_GAP, { min: 2, max: 8 }, 'capture: gaps between the one fight\'s specials were 2,3,5,5,6,7,7,8');
  // A whole-fight walk: the fight's own attack loop, counting plain attacks between specials.
  fight.phase = 2;
  fight.forced = null;
  fight.specialCooldown = 0;
  const gaps = [];
  let plain = 0;
  for (let i = 0; i < 500; i++) {
    const before = fight.specialCooldown;
    Sol.attack(sol);
    if (fight.specialCooldown > before) {
      // A special just fired and reset the gap.
      if (i > 0) gaps.push(plain);
      plain = 0;
    } else {
      plain++;
    }
  }
  assert.ok(gaps.length >= 20, `enough specials sampled (${gaps.length})`);
  for (const gap of gaps) assert.ok(gap >= 2 && gap <= 8, `gap ${gap} within 2-8, never the old 5-10 chance`);
  assert.ok(gaps.includes(2) && gaps.includes(8), `both ends of the range occur (${gaps.join(',')})`);
  // With the gap up, nextAttack never falls back to a plain blow - even in phase 2, where both
  // specials are unlocked.
  fight.specialCooldown = 0;
  for (let i = 0; i < 100; i++) assert.ok(['triple', 'grapple'].includes(Sol.nextAttack(fight)), 'a special is forced');
  fight.phase = 1;
  for (let i = 0; i < 50; i++) assert.equal(Sol.nextAttack(fight), 'triple', 'phase 1 has only the triple');
});

test("his first telegraph comes five ticks after he lands, not four, and his first step six", (t) => {
  // Capture: R1 4922 -> 4927, and the first Sol fight of each of the six rsprox.net captures that
  // lands him (rsprox.net 1150 14765 -> 14770, rsprox.net 1156 9687 -> 9692, rsprox.net 1239 751 -> 756, rsprox.net 1247 741 -> 746, rsprox.net 4119
  // 8603 -> 8608, rsprox.net 4143 647 -> 652): landing + 5, 7 of 7 - 38 of the 46 fights replayed, the rest waiting
  // for the player to arrive. His first step is at landing+6 when he has to take one (6 of 6 that did before a late
  // first swing).
  //
  // The swing is the attack timer, not the freeze: a freeze keeps him from moving, and a swing in reach is not a move
  // (the replay found it going out at +4 when the player was already beside him). A register of N is spent on the
  // tick it is set, so a register of 7 frees him on the 6th tick after it. The harness has no engine combat step for
  // him (see engineNpcCombat), so what it pins is the two numbers, not a simulated swing.
  const { TimerKey } = PluginManager.getCoreApi();
  const { run, sol } = solRun('SolFirstAttack');
  t.after(() => run.end('left'));
  assert.equal(sol.delay, 5, 'the first swing at landing+5');
  const freeze = sol.timers.get(TimerKey.FREEZE);
  assert.equal(freeze - 1, 6, `the first step at landing+6, got landing+${freeze - 1}`);
});

test('Sol is held on landing, follows the player, faces the player, and the spear lands at +3', (t) => {
  const { TimerKey } = PluginManager.getCoreApi();
  const { run, fight, sol, player } = solRun('SolTiming');
  t.after(() => run.end('left'));
  assert.equal(sol.timers.get(TimerKey.FREEZE), 7, 'he cannot step before landing+6 (6 of 6 first steps), his first swing being the attack timer');
  assert.ok(sol.flags.has('combat:smart-pathing'),
    'capture: he follows the player out of reach (9 moves in 445 ticks), routed like any melee fighter');
  assert.equal(sol.steps, 2, 'and runs: the first live run, t5172 and t5283, are two tiles in a tick, and 940 of 940 moves in 17 recordings follow it');
  Sol.tick(run);
  assert.equal(sol.interaction, player, 'he faces the player every tick (R1: 126 facing blocks)');
  assert.ok(sol.flags.has('interaction:keep'), 'with the interaction kept, so the dedup keeps sending it');
  player.location = new Location(1824, 3109, 0);
  const damage = player.damage.length;
  fight.forced = 'spear';
  Sol.attack(sol);
  ticks(2);
  assert.equal(player.damage.length, damage, 'nothing at telegraph+2');
  ticks(1);
  assert.ok(player.damage.length > damage, 'R1 4943: the blow lands at telegraph+3');
});

test('a phase change: his line, beams that leave sand, a crystal, and a Spear next', () => {
  const { run, fight, sol, player } = solRun();
  sol.hp = 1300;
  run.waveTicks = 1;
  Sol.attack(sol); // the transition takes the place of his next attack
  assert.equal(fight.phase, 1);
  assert.equal(sol.chats.at(-1), 'Not bad. Let\'s try something else...');
  assert.equal(fight.forced, 'spear');
  assert.equal(run.sand.size, 0);
  ticks(7);
  assert.equal(run.sand.size, 6, 'six pools, one on the player');
  assert.equal(fight.crystals.length, 1);
  assert.ok(run.sand.has(`${player.location.getX()},${player.location.getY()}`));
  sol.hp = 100;
  // One phase per transition: each is an attack of its own, so the later phases need the next due attacks.
  for (let phase = 2; phase <= 5; phase++) {
    assert.equal(Sol.attack(sol), 7, 'a transition takes his transition cadence');
    assert.equal(fight.phase, phase);
    ticks(8);
  }
  assert.equal(fight.crystals.length, 4, 'one per phase up to four');
  run.end('left');
});

test('the triple attack: a click on the hit tick blocks, anything standing the tick before is "early"', () => {
  const core = PluginManager.getCoreApi();
  const { PrayerHandler } = core;
  const original = PrayerHandler.deactivatePrayer;
  PrayerHandler.deactivatePrayer = (player, id) => { player.prayers[id] = false; };
  try {
    const { run, fight, sol, player } = solRun();
    fight.phase = 1;
    fight.forced = 'triple';
    Sol.attack(sol);
    const melee = PrayerHandler.PROTECT_FROM_MELEE;
    const magic = PrayerHandler.PROTECT_FROM_MAGIC;
    ticks(2);
    // Capture (R1, 11 triples): protect-from-melee switched on by the click ON the hit tick blocks
    // it, and is switched off again the tick after - the check must run after that tick's input.
    tickWith(() => { player.prayers[melee] = true; });
    assert.deepEqual(player.damage, [0], 'clicked on the hit tick: blocked, with the parry\'s BLUE 0 hitsplat');
    assert.equal(fight.achievements.perfectFootwork, true, 'a blocked hit does not fail the task');
    tickWith(() => { player.prayers[melee] = false; });
    assert.equal(player.messages.filter((m) => m.includes("doesn't take kindly")).length, 0,
      'the usual flick (on at H, off at H+1) draws no line');
    // The second blow: a click on the tick before is early - the magic sample (237/01150
    // t23561-23564) shows the line there and that every protection prayer is switched off.
    tickWith(() => { player.prayers[melee] = true; player.prayers[magic] = true; });
    assert.equal(player.prayers[melee], false, 'clicked on H-1: turned off');
    assert.equal(player.prayers[magic], false, 'every protection prayer goes, with the one line');
    assert.equal(player.messages.filter((m) => m.includes("doesn't take kindly")).length, 1);
    tickWith(() => { player.prayers[melee] = true; });
    assert.deepEqual(player.damage, [0, 25], 'the second blow lands although the prayer is on again at H');
    assert.equal(fight.achievements.perfectFootwork, false, 'damage from Sol fails the task');
    run.end('left');
  } finally {
    PrayerHandler.deactivatePrayer = original;
  }
});

test('the grapple: a click defends on its tick, a click as the grab lands is a perfect parry, and the item stays worn', () => {
  const { Equipment, World } = PluginManager.getCoreApi();
  // A game tick: the cycle moves on, its tasks run, then this tick's clicks (Sol.defend), as in World.process.
  const step = (count = 1, click) => { for (let i = 0; i < count; i++) { World.processCycle++; tickWith(i === count - 1 ? click : undefined); } };
  const landed = (hit) => { for (const handler of hooks.hitResolved) handler({ attacker: hit.getAttacker(), target: player, hit }); };
  const { run, fight, sol, player } = solRun();
  fight.phase = 2;

  // The call: the say and its chat copy, and the telegraph a tick late.
  fight.forced = 'grapple';
  Sol.attack(sol);
  let grip = fight.grapple;
  assert.equal(sol.animDelays.at(-1), 30, 'capture (every live grapple): the telegraph is sent with delay=30, a tick after the call');
  assert.match(sol.chats.at(-1), /^<col=ff0000>I'LL [A-Z ]+<col=ffffff>[A-Z]+<col=ff0000>( OFF)?!$/, 'live\'s colours');
  const chat = player.messages.at(-1);
  assert.equal(chat, `Sol Heredit: @mes_hl_red@${sol.chats.at(-1).replace(/^<col=ff0000>/, '')}`,
    'the chat copy is the say text with the opening red tag swapped for the message highlight');
  if (['hands', 'feet'].includes(grip.part)) assert.ok(chat.endsWith(' OFF!'), '" OFF!" included');
  assert.equal(player.varbits.get(9800), 1, 'colosseum_sol_grapple_pending on the call');
  assert.equal(player.chatMessages.some(([message]) => message.includes("I'LL")), false, 'not sent as npc_say');

  // Defended on the click (live: +3 with the parry animation), the item staying on.
  const early = { player, slot: grip.slot, allow: null };
  step(3, () => Sol.defend(early));
  assert.equal(early.allow, false, 'the item stays on');
  assert.match(player.messages.at(-1), /^@mes_hl_gre@You successfully defend your [A-Z][a-z]+ from Sol Heredit's grapple!<\/col>$/);
  assert.ok(player.anims.includes(4177), 'the parry animation');
  assert.equal(player.varbits.get(9800), 0, 'and off with the defend');
  step(2);
  assert.equal(player.damage.length, 0);
  const roll0 = { attacker: player, target: sol, forceAccurate: false, forceMaxHit: false };
  Sol.parried(roll0);
  assert.equal(roll0.forceMaxHit, false, 'an early defend is not a perfect parry');

  // A wrong slot, then the right one on the 4th tick, as the grab lands: a perfect parry.
  fight.forced = 'grapple';
  Sol.attack(sol);
  grip = fight.grapple;
  const wrong = grip.slot === Equipment.BODY_SLOT ? Equipment.LEG_SLOT : Equipment.BODY_SLOT;
  step(1, () => Sol.defend({ player, slot: wrong, allow: null }));
  assert.equal(player.messages.at(-1), '@mes_hl_red@You defended the wrong body part!</col>');
  step(2);
  step(1, () => {
    assert.equal(player.pendingHits?.length, 1, 'the grab is queued on the 4th tick, before its clicks');
    Sol.defend({ player, slot: grip.slot, allow: null });
  });
  assert.equal(player.messages.at(-1), "@mes_hl_gre@You perfectly parry Sol Heredit's grapple!", 'a wrong click does not lock it; live leaves the line unclosed');
  landed(player.pendingHits[0]);
  assert.ok(!player.messages.some((message) => message.includes('grabs hold')), 'a parried grab says nothing');
  assert.equal(fight.achievements.perfectFootwork, true, 'a perfect parry takes no damage');
  const roll = { attacker: player, target: sol, forceAccurate: false, forceMaxHit: false };
  Sol.parried(roll);
  assert.deepEqual([roll.forceAccurate, roll.forceMaxHit], [true, true]);
  const again = { attacker: player, target: sol, forceAccurate: false, forceMaxHit: false };
  Sol.parried(again);
  assert.equal(again.forceMaxHit, false, 'only the next blow');
  step(1);

  // Undefended: his hit on the 4th tick and its line once it lands. The item stays worn: every
  // recorded failed grapple (18 Leagues VI, one normal-world) leaves it on, against the Wiki.
  fight.forced = 'grapple';
  Sol.attack(sol);
  grip = fight.grapple;
  const worn = { getId: () => 4722, getDefinition: () => ({ getName: () => "Torag's platelegs 100" }) };
  player.equipment[grip.slot] = worn;
  step(4);
  const grab = player.pendingHits.at(-1);
  assert.equal(grab.getAttacker(), sol, 'his own hit');
  assert.equal(player.varbits.get(9800), 0, 'off as the grab lands');
  assert.ok(player.damage.at(-1) >= 20 && player.damage.at(-1) <= 45);
  assert.equal(fight.achievements.perfectFootwork, true, 'not before it lands');
  landed(grab);
  assert.equal(player.messages.at(-1), "@mes_hl_red@Sol Heredit grabs hold of your @mes_hl_cya@Torag's platelegs 100</col> @mes_hl_red@and deals massive damage!</col>");
  assert.equal(fight.achievements.perfectFootwork, false, 'a failed grapple parry takes damage');
  assert.equal(player.equipment[grip.slot], worn, 'the item stays worn');
  run.end('left');
});

// ------------------------------------------------------------------ rewards and Glory

const Rewards = require('../plugins/minigames/colosseum/Rewards.Colosseum');
const Loot = require('../plugins/minigames/colosseum/Loot.Colosseum');

test('the loot tables add up to the Wiki\'s odds', () => {
  const totals = Object.fromEntries(Object.entries(Loot.TABLES).map(([wave, table]) => [wave, table.reduce((sum, row) => sum + row[2], 0)]));
  assert.deepEqual(totals, { 2: 7, 3: 70, 4: 43400, 5: 19250, 6: 16800, 7: 45920, 8: 114240, 9: 21600, 10: 16000, 11: 2080, 12: 4800 });
  const player = fakePlayer('Fanatic');
  const first = Loot.roll(4, player, () => 0.9999);
  assert.ok(Loot.FANATIC_PIECES.includes(first[0].id), 'the last row: a fanatic piece');
  Loot.received(player, first);
  const second = Loot.roll(4, player, () => 0.9999);
  assert.notEqual(second[0].id, first[0].id, 'no duplicate before the set is done');
  assert.deepEqual(Loot.roll(12, player, () => 0).at(-1), { id: Loot.DIZANAS_QUIVER, amount: 1 });
});

test('a cleared wave banks its loot and earns Glory; dying loses the loot but keeps the Glory', () => {
  const { player, run } = runWith({ blasphemy: 1 }, 'Glorious');
  run.waveTicks = 50;
  run.wave = 0;
  run.completeWave();
  assert.deepEqual(run.loot.rewards, [{ id: 28924, amount: 80 }]);
  assert.deepEqual(run.loot.previous, [{ id: 28924, amount: 80 }]);
  assert.equal(run.loot.future.length, 1, 'wave 2 is rolled');
  assert.equal(run.glory, 100 + 100 + 100 + 450, 'completion, no damage, Blasphemy, 50 ticks');
  assert.equal(player.varbits.get('varp4132'), run.glory);
  assert.equal(player.varbits.get('varp4136'), 50, "the summary tab's wave duration (ticks)");
  assert.equal(player.varbits.get('varp4137'), 50, 'and the run total');
  run.stage = 'wave';
  run.waveDamage = 7;
  run.waveTicks = 100;
  run.completeWave();
  assert.equal(run.glory, 750 + 200 + 100 + 800, 'no no-damage bonus when hit');
  assert.equal(player.varbits.get('varp4136'), 100);
  assert.equal(player.varbits.get('varp4137'), 150, 'the two durations add up');
  run.end('death');
  assert.equal(Shared.gloryOf(player), 1850);
  assert.equal(player.varbits.get('varp4136'), 0, 'the durations zero on the way out (1239 t189)');
  assert.equal(player.varbits.get('varp4137'), 0);
  assert.equal(player.varbits.get('varp4132'), 0);
  assert.equal(player.getAttribute(Scoreboard.ATTR.WAVES), 2, 'the scoreboard counts both waves');
  assert.equal(player.getAttribute(Scoreboard.ATTR.DEATHS), 1, 'and the death');
  assert.deepEqual(player.inventories[844], [], 'the preview is emptied');
});

test("a wave's Glory is the Wiki's four parts, the time bonus unrounded, with wave 12's extra 1,000", () => {
  const Rewards = require('../plugins/minigames/colosseum/Rewards.Colosseum');
  // Blasphemy I (100) and Myopia II (200 x 2): the modifiers are worth 500 a wave from here on.
  const { run } = runWith({ blasphemy: 1, myopia: 2 }, 'GloryMath');
  // Wave 1 over 21 ticks with a hit: 100 completion + 0 (damage) + 500 + (500 - 21) x 1 = 1,079.
  // The 479 is odd and stays odd: the Wiki rounds the time bonus down to even, but normal-world
  // completions keep the odd figure (wave 1 in 63 ticks: 837 = 100 + 100 + 200 + 437) and so do 125 of
  // the Leagues VI captures' 482 (rsprox.net 1239 t93 is one: 679).
  run.waveDamage = 10;
  run.waveTicks = 21;
  assert.equal(Rewards.gloryFor(run, 1), 1079, 'no rounding down to even');
  // Wave 3 in 167 ticks: (500 - 167) x 3 = 999 stays 999.
  run.waveTicks = 167;
  assert.equal(Rewards.gloryFor(run, 3), 300 + 500 + 999, 'wave 3 in 167 ticks: 999, not 998');
  run.waveDamage = 0;
  run.waveTicks = 21;
  assert.equal(Rewards.gloryFor(run, 2), 200 + 200 + 500 + 2 * 479, 'wave 2, no damage: 1,858');
  // A wave past 500 ticks is worth no time bonus at all: floored at 0, never negative (1156 w2 and
  // 1239 w2 both ran long and kept their completion and modifier Glory only).
  run.waveDamage = 5;
  run.waveTicks = 822;
  assert.equal(Rewards.gloryFor(run, 2), 200 + 500, 'no negative time bonus');
  // Wave 12 carries 1,000 more (cache script 4943 adds it to the summary tab's own line as well).
  run.waveDamage = 0;
  run.waveTicks = 144;
  assert.equal(Rewards.gloryFor(run, 12), 1200 + 1000 + 1200 + 500 + 12 * (500 - 144), 'wave 12: 8,172');
  // A normal-world completion: wave 1 in 63 ticks, no damage, one 200-Glory modifier: 837.
  const { run: single } = runWith({ myopia: 1 }, 'GloryNormalWorld');
  single.waveDamage = 0;
  single.waveTicks = 63;
  assert.equal(Rewards.gloryFor(single, 1), 100 + 100 + 200 + 437, 'normal-world wave 1 in 63 ticks: 837');
});

test('a completion sends the lifetime wave count first, then the durations, then the Glory', (t) => {
  const { player, run } = runWith({}, 'Lifetime');
  t.after(() => run.end('left'));
  player.configs.length = 0;
  run.waveTicks = 21;
  run.completeWave();
  // Live, in this order (rsprox.net 1239 t93): 4131, 4136, 4137, then 4132 from waveCompleted.
  const stats = (name) => player.configs.filter(([, id]) => [4131, 4132, 4136, 4137].includes(id))
    .map(([kind, id, value]) => [kind, id, value]);
  assert.deepEqual(stats().map(([, id]) => id), [4131, 4136, 4137, 4132], "live's order");
  assert.equal(player.varbits.get('varp4131'), 1, 'the lifetime count is the wave just cleared');
  assert.equal(player.varbits.get('varp4136'), 21);
  assert.equal(player.varbits.get('varp4137'), 21);
  run.end('left');
  assert.equal(player.varbits.get('varp4131'), 1, 'the lifetime count is never reset with the run');
  assert.equal(player.varbits.get('varp4136'), 0, 'the wave\'s own numbers are (1239 t189)');
});

test("Sol's kill sends the lifetime kill count, the latest and best times, and wave 12's count", (t) => {
  const { player, run, sol } = solRun('LifetimeKill');
  t.after(() => run.end('death'));
  player.setAttribute(Scoreboard.ATTR.WAVES, 40);
  player.setAttribute(Sol.ATTR.KILLS, 4);
  player.setAttribute(Scoreboard.ATTR.BEST, 100);
  run.totalTicks = 69;  // the kill tick adds the wave's own, taking the run to 70
  player.configs.length = 0;
  sol.hp = 0;
  run.tick();
  const sent = player.configs.filter(([, id]) => [4131, 4136, 4137, 4187, 9811, 9812].includes(id))
    .map(([kind, id, value]) => [kind, id, value]);
  // Live, in this order (1150 t14991): the durations, then the kill count, the latest time, the
  // wave count (which completeWave leaves out on wave 12) and the best.
  assert.deepEqual(sent, [['varp', 4136, 1], ['varp', 4137, 70], ['varp', 4187, 5], ['varbit', 9812, 70],
    ['varp', 4131, 41], ['varbit', 9811, 70]], "live's order");
  assert.equal(player.messages.at(-2), 'Wave 12 completed! Wave duration: @mes_hl_red@0:42.00</col>');
  assert.equal(player.getAttribute(Shared.ATTR.LAST_KILL), 70, 'the latest time is kept for the next entry');
  assert.equal(player.getAttribute(Scoreboard.ATTR.BEST), 70, 'and it was a new best');

  // A slower kill sends the latest one only: live's 9811 moves when it is beaten, never otherwise.
  const slower = solRun('LifetimeSlower');
  t.after(() => slower.run.end('death'));
  slower.player.setAttribute(Scoreboard.ATTR.BEST, 100);
  slower.run.totalTicks = 119;
  slower.player.configs.length = 0;
  slower.sol.hp = 0;
  slower.run.tick();
  assert.equal(slower.player.varbits.get(9812), 120);
  assert.equal(slower.player.configs.some(([, id]) => id === 9811), false, 'no best varbit: 100 stands');
});

test('entering the arena sends the account\'s lifetime Colosseum numbers', () => {
  const player = fakePlayer('Returning');
  player.setAttribute(Scoreboard.ATTR.WAVES, 30);
  player.setAttribute(Sol.ATTR.KILLS, 2);
  player.setAttribute(Scoreboard.ATTR.BEST, 90);
  player.setAttribute(Shared.ATTR.LAST_KILL, 140);
  player.setAttribute(Shared.ATTR.GLORY, 9000);
  player.configs.length = 0;
  const run = Run.start(player);
  try {
    const stats = player.configs.filter(([, id]) => [4131, 4187, 9811, 9812].includes(id))
      .map(([kind, id, value]) => [kind, id, value]);
    assert.deepEqual(stats, [['varp', 4131, 30], ['varp', 4187, 2], ['varbit', 9812, 140], ['varbit', 9811, 90]]);
    assert.equal(player.varbits.get('varp4130'), 9000, 'and the best Glory, which the salute emote reads');
  } finally {
    run.end('left');
  }
});

test('forfeiting between waves brings out the chest; teleporting out loses it all', () => {
  const { player, run } = runWith({}, 'Forfeit');
  run.completeWave();
  run.finish();
  assert.equal(run.stage, 'finished');
  const tracked = [];
  const origEmit = Shared.api().emitCustomEvent;
  Shared.api().emitCustomEvent = (name, payload) => {
    if (name === 'loot-tracker:add') tracked.push(payload);
    return origEmit?.(name, payload);
  };
  try {
    assert.equal(Rewards.openChest({ player }), true);
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].source, 115);
    assert.equal(tracked[0].category, 3);
    assert.deepEqual(tracked[0].items, [[28924, 80]]);
    assert.equal(Rewards.openChest({ player }), true);
    assert.equal(tracked.length, 1, 'reopening Colosseum chest tracks nothing again');
  } finally {
    Shared.api().emitCustomEvent = origEmit;
  }
  assert.ok(player.interfaces.includes(864), 'the rewards modal from rsprox 1227');
  assert.ok(player.scripts.some((script) => script[0] === 4923), 'initializes the rewards modal');
  assert.ok(player.scripts.some((script) => script[0] === 4929 && typeof script[1] === 'bigint'), 'sends the rewards value as a long');
  assert.ok(player.flags.some(([uid, start, end]) => uid === ((864 << 16) | 17) && start === 0 && end === 30), 'enables the captured reward slots');
  assert.deepEqual(player.inventories[843], [[28924, 80]]);
  assert.equal(player.texts[(246 << 16) | 3], `Total Value: ${Rewards.valueOf(run.loot.rewards).toLocaleString('en-US')}`);
  run.end('left');

  const away = runWith({}, 'Teleporter');
  away.run.completeWave();
  const before = away.player.location;
  away.run.end('teleported', { fromArea: true });
  ticks(3);
  assert.equal(away.player.location, before, 'not pulled back to the lobby');
  assert.equal(Shared.gloryOf(away.player), 0, 'no Glory for a teleport');

  // A first death goes to Death's Office, whose death hook answers before the arena's: leaving that way is a death.
  const first = runWith({}, 'FirstDeath');
  first.run.completeWave();
  const glory = first.run.glory;
  hooks.custom['player:death-held'].forEach((handler) => handler({ player: first.player }));
  const taken = first.player.damage.length;
  first.run.hurt(8);
  assert.equal(first.player.damage.length, taken, 'nothing more lands on a dying player (it landed after the respawn)');
  first.run.area.postLeave(first.player, false);
  assert.equal(first.run.stage, 'ended');
  assert.equal(Shared.gloryOf(first.player), glory, "a death keeps the run's Glory");
  assert.equal(first.player.getAttribute(Scoreboard.ATTR.DEATHS), 1, 'the death is counted');
});

test("the intermission screen's Claim, once confirmed (865:22), forfeits like Minimus's Leave", () => {
  const { player, run } = runWith({}, 'Claimer');
  const claimUid = (865 << 16) | 22;
  const claim = () => hooks.buttons.find((b) => b.ids.includes(claimUid)).handler({ player, buttonId: claimUid });
  run.completeWave();
  if (player.getInterfaceId() !== 865) run.openIntermission();
  assert.equal(player.getInterfaceId(), 865);
  claim();
  assert.notEqual(player.getInterfaceId(), 865, 'the screen closes');
  assert.equal(run.stage, 'claimed', 'Minimus, the silence and the line come on the click tick');
  assert.deepEqual([run.minimus.location.getX(), run.minimus.location.getY(), run.minimus.face], [1830, 3103, 3],
    'Minimus beside the chest, facing west');
  assert.deepEqual(player.songs.at(-1), [147, Shared.MUSIC_KILL_TAIL_FADES], 'the track fades to silence');
  assert.equal(player.messages.at(-1), '<col=00ff00>Search the chest nearby to retrieve your earned rewards!</col>');
  assert.equal(run.chest?.getId() ?? null, null, 'the chest is a tick behind');
  assert.equal(player.areaSounds.filter(([id]) => id === Shared.SOUND.MODIFIER_CLAIM_CHEST).length, 0);
  ticks(1);
  assert.equal(run.stage, 'finished', 'the chest comes out');
  assert.equal(Shared.gloryOf(player), run.glory, 'the Glory is kept');
  assert.deepEqual(player.areaSounds.filter(([id]) => id === Shared.SOUND.MODIFIER_CLAIM_CHEST || id === Shared.SOUND.MODIFIER_CLAIM),
    [[Shared.SOUND.MODIFIER_CLAIM_CHEST, 1829, 3105, 10, 15], [Shared.SOUND.MODIFIER_CLAIM, 1829, 3105, 45, 15]],
    'the chest falls with its drop and its claim sound, not on the open');
  Rewards.openChest({ player });
  assert.equal(player.areaSounds.filter(([id]) => id === Shared.SOUND.MODIFIER_CLAIM).length, 1, 'opening it adds none');
  run.end('left');

  const early = runWith({}, 'EarlyClaimer');
  early.run.stage = 'intermission';
  early.run.wave = 0;
  early.run.openIntermission();
  assert.equal(early.player.getInterfaceId(), 865);
  hooks.buttons.find((b) => b.ids.includes(claimUid)).handler({ player: early.player, buttonId: claimUid });
  assert.equal(early.run.stage, 'intermission', 'nothing to claim before wave 1');
});

test('a player standing on the chest when it appears is put on the clearance tile; one beside it stays', () => {
  const claimUid = (865 << 16) | 22;
  const claimAt = (name, x, y) => {
    const { player, run } = runWith({}, name);
    run.completeWave();
    if (player.getInterfaceId() !== 865) run.openIntermission();
    player.moveTo(new Location(x, y, 0));
    hooks.buttons.find((b) => b.ids.includes(claimUid)).handler({ player, buttonId: claimUid });
    ticks(1);
    assert.equal(run.stage, 'finished');
    const at = [player.getLocation().getX(), player.getLocation().getY()];
    const flew = player.forceMovements?.at(-1) ?? null;
    if (flew) {
      assert.deepEqual([flew.getStart().getX(), flew.getStart().getY()], [x, y], 'the exact move is drawn from where the player stood');
      assert.deepEqual([flew.getStart().getX() + flew.getEnd().getX(), flew.getStart().getY() + flew.getEnd().getY()], [1826, 3107]);
      assert.deepEqual([flew.getSpeed(), flew.getReverseSpeed(), flew.getDirection(), flew.getAnimation()], [0, 60, 1, 1157],
        'live: 60 cycles, facing east, human_troll_flyback');
      assert.ok(player.anims.includes(1157));
      assert.equal(player.getForceMovement(), flew, 'sent with the chest tick\'s update');
      ticks(1);
      assert.equal(player.getForceMovement(), null, 'the next tick clears it');
    }
    run.end('left');
    return flew ? at : at.concat('stayed');
  };
  assert.deepEqual(claimAt('ChestCornerEast', 1831, 3107), [1826, 3107], 'our claim: the far corner');
  assert.deepEqual(claimAt('ChestCornerWest', 1829, 3105), [1826, 3107], 'our claim: the near corner');
  assert.deepEqual(claimAt('ChestMiddle', 1830, 3106), [1826, 3107], 'the middle of the chest');
  assert.deepEqual(claimAt('BesideChest', 1826, 3108), [1826, 3108, 'stayed'], 'our claim: beside it, it stays');
  assert.deepEqual(claimAt('JustEast', 1832, 3106), [1832, 3106, 'stayed'], 'one tile past the 3x3');
});

test('rewards chest supports captured item withdrawals and bank-all (rsprox 4117 and 1227)', () => {
  const { player, run } = runWith({}, 'Rewards');
  run.completeWave();
  run.finish();
  Rewards.openChest({ player });
  const received = [];
  player.getInventory = () => ({
    getAddableAmount: (item) => item.getAmount(),
    add: (item) => received.push(item.getAmount()),
    refreshItems() {},
  });
  const banked = [];
  player.getBank = () => ({ contains: () => true, getAddableAmount: (item) => item.getAmount(), add: (item) => banked.push(item.getAmount()) });
  const click = (child, opId, slot = 0) => {
    const buttonId = (864 << 16) | child;
    const hook = hooks.buttons.find((entry) => entry.ids.includes(buttonId));
    assert.ok(hook, `handler for ${child}`);
    hook.handler({ player, buttonId, slot, opId, itemId: 28924 });
  };
  click(17, 1);
  assert.deepEqual(received, [1]);
  assert.equal(run.loot.rewards[0].amount, 79);
  click(17, 4);
  assert.equal(player.amountPrompt, 'Enter amount:');
  player.amountAction.execute(2);
  assert.deepEqual(received, [1, 2]);
  assert.equal(run.loot.rewards[0].amount, 77);
  click(15, 6);
  assert.deepEqual(banked, [77]);
  assert.deepEqual(run.loot.rewards, []);
  assert.ok(player.scripts.some((script) => script[0] === 4929 && script[1] === 0n));
  assert.equal(Rewards.openChest({ player }), true);
  assert.equal(player.messages.at(-1), 'The chest appears to be empty.');
  run.end('left');
  assert.equal(player.varbits.get(9802), 0, 'leaving clears the loot-opened state');
});

test('reward quantities are bounded to the available stack and stale prompts cannot withdraw', () => {
  const { player, run } = runWith({}, 'Quantity');
  run.completeWave();
  run.finish();
  Rewards.openChest({ player });
  const received = [];
  player.getInventory = () => ({ getAddableAmount: (item) => item.getAmount(), add: (item) => received.push(item.getAmount()), refreshItems() {} });
  const buttonId = (864 << 16) | 17;
  const handler = hooks.buttons.find((entry) => entry.ids.includes(buttonId)).handler;
  const click = (opId) => handler({ player, buttonId, slot: 0, itemId: 28924, opId });
  click(2);
  assert.deepEqual(received, [5]);
  click(4);
  const stale = player.amountAction;
  player.setEnteredAmountAction(null);
  stale.execute(20);
  assert.equal(run.loot.rewards[0].amount, 75);
  click(3);
  assert.deepEqual(received, [5, 75]);
  assert.deepEqual(run.loot.rewards, []);
  run.end('left');
});

test('the rewards value retains amounts above a signed 32-bit integer', () => {
  const { player, run } = runWith({}, 'Value');
  run.completeWave();
  run.finish();
  run.loot.rewards[0].amount = 2147483647;
  Rewards.openChest({ player });
  const script = player.scripts.find(([id]) => id === 4929);
  assert.equal(script[1], BigInt(Rewards.valueOf(run.loot.rewards)));
  assert.ok(script[1] > 2147483647n);
  run.end('left');
});

test('reward clicks reject stale items and leave what does not fit in the chest', () => {
  const { player, run } = runWith({}, 'Capacity');
  run.completeWave();
  run.finish();
  Rewards.openChest({ player });
  const received = [];
  player.getInventory = () => ({ getAddableAmount: () => 2, add: (item) => received.push(item.getAmount()), refreshItems() {} });
  const buttonId = (864 << 16) | 17;
  const handler = hooks.buttons.find((entry) => entry.ids.includes(buttonId)).handler;
  handler({ player, buttonId, slot: 0, itemId: 995, opId: 3 });
  assert.deepEqual(received, []);
  handler({ player, buttonId, slot: 0, itemId: 28924, opId: 3 });
  assert.deepEqual(received, [2]);
  assert.equal(run.loot.rewards[0].amount, 78);
  player.getPacketSender().sendInterfaceRemoval();
  handler({ player, buttonId, slot: 0, itemId: 28924, opId: 3 });
  assert.deepEqual(received, [2]);
  run.end('left');
});

test('a full bank or inventory gives one refusal line and the chest keeps its rewards (rsprox 1193, 1194)', () => {
  const { player, run } = runWith({}, 'Refusals');
  run.completeWave();
  run.finish();
  run.loot.rewards.push({ id: 1201, amount: 4 });
  Rewards.openChest({ player });
  let space = 0;
  const received = [];
  player.getInventory = () => ({ getAddableAmount: (item) => Math.min(space, item.getAmount()), add: (item) => received.push([item.getId(), item.getAmount()]), refreshItems() {} });
  let bankSpace = 0;
  const banked = [];
  player.getBank = () => ({ contains: () => bankSpace > 0, getFreeSlots: () => bankSpace, getAddableAmount: (item) => (bankSpace > 0 ? item.getAmount() : 0), add: (item) => banked.push([item.getId(), item.getAmount()]) });
  const handler = (child) => hooks.buttons.find((entry) => entry.ids.includes((864 << 16) | child)).handler;
  const VALUE = (246 << 16) | 3;
  const before = player.texts[VALUE];
  const lines = () => player.messages.splice(0);
  lines();

  delete player.texts[VALUE];
  handler(15)({ player, opId: 6 });
  assert.deepEqual(lines(), ['Your bank cannot hold your items.'], 'one line for the whole chest');
  assert.deepEqual(run.loot.rewards, [{ id: 28924, amount: 80 }, { id: 1201, amount: 4 }]);
  assert.equal(player.texts[VALUE], before, 'the value line is resent');

  handler(14)({ player, opId: 1 });
  assert.deepEqual(lines(), ["You don't have enough space to take anything."]);
  assert.deepEqual(received, []);

  handler(17)({ player, buttonId: (864 << 16) | 17, slot: 0, itemId: 28924, opId: 1 });
  assert.deepEqual(lines(), ["You don't have enough inventory space to take any."]);
  assert.equal(run.loot.rewards[0].amount, 80);

  space = 1;
  handler(14)({ player, opId: 1 });
  assert.deepEqual(lines(), [], 'no line when some of it fits');
  assert.deepEqual(received, [[28924, 1], [1201, 1]]);
  assert.deepEqual(run.loot.rewards, [{ id: 28924, amount: 79 }, { id: 1201, amount: 3 }]);

  bankSpace = 1;
  handler(15)({ player, opId: 6 });
  assert.deepEqual(lines(), []);
  assert.deepEqual(banked, [[28924, 79], [1201, 3]]);
  assert.deepEqual(run.loot.rewards, []);
  handler(15)({ player, opId: 6 });
  assert.deepEqual(lines(), ['You have nothing to deposit.']);
  assert.ok(player.scripts.at(-1)[0] === 4929 && player.scripts.at(-1)[1] === 0n, 'the empty value is resent');
  run.end('left');
});

test('discarding the rewards asks for confirmation and cancellation reopens the chest (rsprox 4117)', () => {
  const { player, run } = runWith({}, 'Discard');
  run.completeWave();
  run.finish();
  Rewards.openChest({ player });
  const handler = hooks.buttons.find((entry) => entry.ids.includes((864 << 16) | 13)).handler;
  handler({ player, opId: 6 });
  let prompt = hooks.prompts.at(-1);
  assert.equal(prompt.title, "Are you sure? You can't get your discarded rewards back!");
  assert.equal(prompt.args[0], 'Yes, discard my rewards.');
  assert.equal(prompt.args[2], 'No, keep my rewards.');
  prompt.args[3]();
  assert.equal(player.getInterfaceId(), 864);
  assert.equal(run.loot.rewards[0].amount, 80);
  handler({ player, opId: 6 });
  prompt = hooks.prompts.at(-1);
  prompt.args[1]();
  assert.deepEqual(run.loot.rewards, []);
  assert.ok(player.messages.includes('The chest empties before your eyes...'));
  run.end('left');
});

test("a warbander whose tile is under a pillar takes a free side tile, never the player's", () => {
  const I = Waves.ids();
  const player = fakePlayer('Pillar');
  player.location = new Location(1817, 3112, 0); // the NW pillar fills (1816-1818, 3113-3115)
  const run = { player, area: null };
  const berserker = fakeNpc(I.berserker, 1820, 3108);
  const seer = fakeNpc(I.seer, 1821, 3108);
  const archer = fakeNpc(I.archer, 1819, 3108);
  const trio = [berserker, seer, archer];
  assert.deepEqual(Enemies.warbandTile(run, berserker, trio), { x: 1817, y: 3111 }, 'north is pillar: the unclaimed south');
  assert.deepEqual(Enemies.warbandTile(run, seer, trio), { x: 1818, y: 3112 }, 'its own east tile');
  const quartet = fakeNpc(I.berserker, 1820, 3107);
  quartet.__colosseumOffset = Waves.TRIO_OFFSETS.quartet;
  assert.equal(Enemies.warbandTile(run, berserker, [...trio, quartet]), null, 'every side claimed: it holds still');
});

test("the Manticore's charged orbs show on it in throwing order, each in its own slot, until thrown", (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const restore = patchManticoreCycle({ method: new (Enemies.build().ManticoreMethod)() });
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(10); // the spot at 3, the charge at 7, the three orbs surfacing a tick apart behind it
    const ids = [...npc.slots.entries()].sort(([a], [b]) => a - b).map(([, id]) => id);
    assert.equal(ids.length, 3, 'three orbs at once, slots 1-3');
    assert.equal(ids[2], 2685, 'melee last');
    assert.deepEqual([...ids.slice(0, 2)].sort(), [2681, 2683], 'magic and ranged first');
    npc.slots.clear();
    ticks(1);
    assert.equal(npc.slots.size, 3, 'held orbs are shown again every tick before their spin ends');
    ticks(2); // the volley at the charge +6: the first orb leaves
    assert.equal(npc.slots.size, 2, 'each slot cleared as its orb goes');
    ticks(1);
    assert.equal(npc.slots.size, 1);
    ticks(1);
    assert.equal(npc.slots.size, 0);
  } finally {
    restore();
  }
});

test("reinforcements follow the Wiki's waves, and Sol Heredit's wave has none", () => {
  const I = Waves.ids();
  const none = new Modifiers.ModifierSet();
  assert.deepEqual(Waves.reinforcements(4, none), [I.jaguar, I.shaman]);
  assert.deepEqual(Waves.reinforcements(8, none), [I.minotaur]);
  assert.deepEqual(Waves.reinforcements(11, none), [I.shaman, I.minotaur]);
  assert.deepEqual(Waves.reinforcements(12, none), []);
});

// Controlled Run.tick calls use real registered actors, the private arena and cache clipping.
// This does not advance the World clock or demonstrate NPC routing or retail timing.
test('native Minotaur healing uses the arena visibility and eligibility rules', async t => {
  const core = PluginManager.getCoreApi();
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  assert.deepEqual([Waves.ids().minotaur, Waves.ids().minotaurRouting, Waves.ids().javelin], [12812, 12813, 12817]);
  const oldRoute = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = realCalculateWalkRoute;
  t.after(() => { core.PathFinder.calculateWalkRoute = oldRoute; Shared.bind(fakeApi()); });
  const liveApi = PluginManager.createApi('native-colosseum-minotaur');
  Shared.bind(liveApi);
  const tile = (x, y) => new Location(x, y, 0);
  const center = npc => core.Projectile.centreOf(npc);
  const sight = (a, b, area) => RegionManager.canProjectileAttackReturn(center(a), center(b), 1, area);
  let serial = 0;

  function fixture(test, targetId = Waves.ids().javelin) {
    let player, run;
    test.after(() => {
      if (run) {
        const npcs = [...run.npcs].map(npc => [npc, npc.getIndex()]);
        for (const [npc] of npcs) npc.getCombat().reset();
        run.end('logout');
        assert.equal(Run.runOf(player), null);
        for (const [npc, index] of npcs) {
          assert.notEqual(core.World.getNpcs().get(index), npc);
          assert.equal(npc.isRegistered(), false);
        }
        core.TaskManager.cancelTasks(run);
      }
      if (player?.isRegistered()) core.World.getPlayers().remove(player);
      if (player) {
        core.TaskManager.cancelTasks(player);
        core.TaskManager.cancelTasks(player.getIndex());
      }
      core.World.refreshActiveRegions();
    });
    const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
    const session = new PlayerSession(channel);
    player = new Player(session);
    session.setPlayer(player);
    player.setUsername(`native-colosseum-${serial++}`);
    player.setLocation(tile(1830, 3106));
    test.mock.method(player, 'onAdd', () => {});
    test.mock.method(player, 'onRemove', () => {});
    assert.equal(core.World.getPlayers().add(player), true);
    assert.equal(core.World.getPlayers().get(player.getIndex()), player);
    run = new Run.ColosseumRun(player);
    run.area.add(player);
    run.stage = 'wave';
    run.reinforced = true;
    const minotaur = run.spawnEnemy({ id: Waves.ids().minotaur, x: 1815, y: 3110 });
    const target = run.spawnEnemy({ id: targetId, x: 1815, y: 3116 });
    assert.ok(minotaur?.isRegistered() && target?.isRegistered());
    assert.equal(core.World.getNpcs().get(minotaur.getIndex()), minotaur);
    assert.equal(core.World.getNpcs().get(target.getIndex()), target);
    assert.ok(run.npcs.has(minotaur) && run.npcs.has(target));
    assert.equal(minotaur.getPrivateArea(), run.area);
    assert.equal(target.getPrivateArea(), run.area);
    assert.equal(minotaur.getSize(), 3);
    assert.equal(target.getSize(), 3);
    assert.equal(target.getMaxHitpoints(), targetId === Waves.ids().minotaurRouting ? 225 : 220);
    target.setHitpoints(Math.floor(target.getMaxHitpoints() / 2));
    const pulse = () => {
      for (const actor of [player, minotaur, target]) {
        const at = actor.getLocation();
        for (let dx = 0; dx < actor.getSize(); dx++) for (let dy = 0; dy < actor.getSize(); dy++) {
          assert.equal(RegionManager.getClipping(at.getX() + dx, at.getY() + dy, at.getZ(), run.area) & RegionManager.BLOCKED_MASK, 0, 'actor occupies an open cache tile');
        }
      }
      run.waveTicks = 4;
      assert.equal(run.tick(), true);
    };
    return { player, run, minotaur, target, pulse };
  }

  await t.test('the same pair is blocked behind the actual pillar, heals in the open, and is blocked again', test => {
    const f = fixture(test);
    const { run, minotaur, target, pulse } = f;
    assert.equal(target.getSize(), 3);
    assert.equal(target.getMaxHitpoints(), 220);
    assert.notEqual(RegionManager.getClipping(1816, 3114, 0, run.area) & RegionManager.BLOCKED_MASK, 0);
    assert.equal(center(minotaur).getDistance(center(target)), 6);
    assert.equal(sight(minotaur, target, run.area), false, 'centre ray hits the cache pillar');
    assert.equal(RegionManager.canProjectileAttackBounds(minotaur.getLocation(), target.getLocation(), 3, 3, 3, 3, run.area), true, 'closest footprint edge is open');
    pulse();
    assert.equal(target.getHitpoints(), 110, 'pillar blocks the heal');
    target.setLocation(tile(1812, 3116));
    assert.equal(sight(minotaur, target, run.area), true, 'moved clear of the same pillar');
    pulse();
    assert.equal(target.getHitpoints(), 220);
    target.setHitpoints(110).setLocation(tile(1815, 3116));
    assert.equal(sight(minotaur, target, run.area), false);
    pulse();
    assert.equal(target.getHitpoints(), 110);
  });

  for (const [label, hp, expected] of [['below 75%', 164, 220], ['at 75%', 165, 165], ['above 75%', 166, 166]]) {
    await t.test(`health ${label}`, test => {
      const { run, minotaur, target, pulse } = fixture(test);
      target.setLocation(tile(1812, 3116)).setHitpoints(hp);
      assert.equal(sight(minotaur, target, run.area), true);
      assert.ok(center(minotaur).getDistance(center(target)) <= 7);
      pulse();
      assert.equal(target.getHitpoints(), expected);
    });
  }

  for (const [distance, expected] of [[7, 220], [8, 110]]) {
    await t.test(`centre distance ${distance}`, test => {
      const { run, minotaur, target, pulse } = fixture(test);
      minotaur.setLocation(tile(1819, 3103));
      target.setLocation(tile(1819 + distance, 3103));
      assert.equal(center(minotaur).getDistance(center(target)), distance);
      assert.equal(sight(minotaur, target, run.area), true);
      pulse();
      assert.equal(target.getHitpoints(), expected);
    });
  }

  await t.test('another Minotaur is not an eligible target', test => {
    const { run, minotaur, target, pulse } = fixture(test, Waves.ids().minotaurRouting);
    target.setLocation(tile(1812, 3116));
    assert.equal(sight(minotaur, target, run.area), true);
    assert.ok(center(minotaur).getDistance(center(target)) <= 7);
    pulse();
    assert.equal(target.getMaxHitpoints(), 225);
    assert.equal(target.getHitpoints(), 112);
  });

  await t.test('the Red Flag minotaur walks through the colossus standing in its way', test => {
    const f = fixture(test);
    const { player, run } = f;
    const routing = run.spawnEnemy({ id: Waves.ids().minotaurRouting, x: 1823, y: 3120 });
    const colossus = run.spawnEnemy({ id: Waves.ids().javelin, x: 1827, y: 3111 });
    assert.ok(routing?.isRegistered() && colossus?.isRegistered());
    player.setHitpoints(100);
    const distance = () => center(routing).getDistance(player.getLocation());
    let at = distance();
    assert.ok(at > 8, `starts ${at} tiles out`);
    // The colossus's footprint (1827-1829, 3111-3113) sits squarely on the straight line
    // from the minotaur to the player at (1830, 3106): without walking through entities the
    // route is recomputed into its tiles every tick and refused - the pursuit never closes.
    for (let i = 0; i < 25 && at > 4; i++) {
      core.World.processCycle++;
      core.TaskManager.process();
      player.process();
      player.setHitpoints(100);
      routing.process();
      player.setHitpoints(100);
      at = distance();
    }
    assert.ok(at <= 4, `the minotaur stalled ${at} tiles out`);
  });

  await t.test('the player at the south-east diagonal of the footprint has melee priority', test => {
    const { player, run, minotaur, target, pulse } = fixture(test);
    target.setLocation(tile(1812, 3116));
    player.setLocation(tile(1818, 3109));
    assert.equal(core.CombatRange.footprintDistance(minotaur.getLocation(), 3, player.getLocation()), 1);
    assert.equal(sight(minotaur, target, run.area), true);
    pulse();
    assert.equal(target.getHitpoints(), 110);
    player.setLocation(tile(1830, 3106));
    pulse();
    assert.equal(target.getHitpoints(), 220);
  });
});

test('a spare uncharged quiver used on Minimus trades for 4,000 splinters or a 1/200 Smol Heredit gamble', (t) => {
  const Exchange = require('../plugins/minigames/colosseum/QuiverExchange.Colosseum');
  Shared.bind(fakeApi());
  const I = PluginManager.getCoreApi().ItemIdentifiers;
  const bag = new Map();
  const player = {
    getInventory: () => ({
      contains: (id) => (bag.get(id) ?? 0) > 0,
      getAmount: (id) => bag.get(id) ?? 0,
      deleteNumber: (id, n) => bag.set(id, (bag.get(id) ?? 0) - n),
      adds: (id, n) => bag.set(id, (bag.get(id) ?? 0) + n),
      refreshItems() {},
    }),
  };
  const use = (itemId) => {
    const event = { player, npcId: Shared.NPC.MINIMUS_LOBBY, itemId, handled: false };
    Exchange.useQuiverOnMinimus(event);
    return event.handled;
  };
  const choose = (option) => Exchange.chose({ player, npcId: Shared.NPC.MINIMUS_LOBBY, option });
  const ask = (stepId) => Exchange.answer({ player, npcId: Shared.NPC.MINIMUS_LOBBY, stepId });

  assert.equal(use(I.BLESSED_DIZANAS_QUIVER), true);
  assert.equal(hooks.dialogues.at(-1), Exchange.VARIANT.REFUSE, 'only spare uncharged quivers');

  bag.set(I.DIZANAS_QUIVER_UNCHARGED_, 1);
  assert.equal(use(I.DIZANAS_QUIVER_UNCHARGED_), true);
  assert.equal(hooks.dialogues.at(-1), Exchange.VARIANT.OFFER);
  choose('Yes, exchange Dizana\'s quiver for 4,000 Sunfire splinters?');
  assert.equal(bag.get(I.DIZANAS_QUIVER_UNCHARGED_), 0);
  assert.equal(bag.get(I.SUNFIRE_SPLINTERS), 4000);
  assert.equal(ask('mejTXJ'), true);
  assert.equal(ask('dgiQD4'), false);

  bag.set(I.DIZANAS_QUIVER_UNCHARGED_, 1);
  use(I.DIZANAS_QUIVER_UNCHARGED_);
  t.mock.method(Math, 'random', () => 0);
  choose('Yes, gamble for a Smol Heredit?');
  assert.equal(bag.get(I.DIZANAS_QUIVER_UNCHARGED_), 0);
  assert.deepEqual(hooks.petsAwarded, [I.SMOL_HEREDIT]);
  assert.equal(ask('0LFF3m'), true);

  hooks.ownsPet = true;
  bag.set(I.DIZANAS_QUIVER_UNCHARGED_, 1);
  use(I.DIZANAS_QUIVER_UNCHARGED_);
  assert.equal(hooks.dialogues.at(-1), Exchange.VARIANT.OFFER_HAS_PET, 'with the pet, only the splinters');
  hooks.ownsPet = false;
});

// ------------------------------------------------------------------ capture parity (recordings)

test('a wave is completed on the tick its last enemy leaves the world, not on its death', (t) => {
  const player = fakePlayer('DelTick');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  ticks(4);
  hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
  hooks.buttons.find((b) => b.ids.includes((865 << 16) | 15)).handler({ player, buttonId: (865 << 16) | 15 });
  hooks.buttons.find((b) => b.ids.includes((865 << 16) | 41)).handler({ player, buttonId: (865 << 16) | 41 });
  ticks(5);
  assert.equal(run.stage, 'wave');
  const enemies = [...run.npcs];
  // The death tick: the enemies' hitpoints reach zero, but they are still in the world (the death
  // animation plays for three to four ticks).
  clearWave(run, { remove: false });
  ticks(1);
  assert.equal(run.stage, 'wave', 'the capture keys the wave on the del, not the death');
  assert.equal(run.wave, 0);
  // The del tick: the death task leaves the area as it removes the NPC, and the wave ends there -
  // same tick, same message (R1: 11 of 11 waves).
  for (const npc of enemies) run.area.postLeave(npc, false);
  assert.equal(run.wave, 1, 'the wave completes on the del tick itself');
  assert.equal(run.stage, 'intermission');
  assert.match(player.messages.at(-1), /^Wave 1 completed! Wave duration: @mes_hl_red@0:\d\d\.\d\d<\/col>$/);
});

test('Minimus returns on the tile directly north of the player, not the nearest free one', (t) => {
  const player = fakePlayer('North');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  player.location = new Location(1820, 3104, 0);
  const tile = run.minimusTileNearPlayer();
  assert.deepEqual([tile.x, tile.y], [1820, 3105], 'capture: 11 of 11 intermissions');
});

test('wave 12 is not announced as "Wave: 12"; the jump line is', (t) => {
  const player = fakePlayer('Final');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.removeMinimus();
  run.wave = 11;
  run.stage = 'starting';
  run.startWave();
  assert.equal(player.messages.some((message) => message.includes('Wave: 12')), false,
    'capture: live sends "Wave: N" for waves 1-11 only');
  assert.equal(run.stage, 'sol');
});

test('wave 12 opens with the seated Sol jumping, the player moved to (1825, 3103) and the camera forced', (t) => {
  const player = fakePlayer('Cutscene');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  const seated = run.sol;
  const { ObjectManager } = PluginManager.getCoreApi();
  const registered = [];
  const realRegister = ObjectManager.register;
  ObjectManager.register = (object, ...rest) => { registered.push(object.getId()); return realRegister(object, ...rest); };
  player.location = new Location(1820, 3114, 0);
  run.stage = 'sol';
  Sol.jump(run);
  assert.ok(seated.anims.includes(10876), 'capture: the seated Sol plays the arena jump at +0');
  assert.equal(player.varbits.get(12393), 1, 'capture: busy comes on with the jump');
  ticks(1);
  assert.ok(player.messages.includes('@mes_hl_red@Sol Heredit jumps down from his seat...</col>'), 'capture: the line at +1');
  ticks(3);
  assert.deepEqual([player.location.getX(), player.location.getY()], [1825, 3103], 'capture: the player is put on (1825, 3103) at +4');
  ticks(1);
  assert.ok(player.scripts.some(([id, pitch, yaw]) => id === 143 && pitch === 181 && yaw === 0),
    'capture: cam_forceangle(181, 0) at +5');
  ObjectManager.register = realRegister;
  assert.ok(registered.includes(52514), 'capture (R1 t4921): his seat becomes the throne at +5');
  ticks(1);
  assert.equal(run.stage, 'wave', 'capture: he lands at +6');
  assert.equal(run.solFight.npc.getId(), Sol.SOL);
  assert.equal(player.varbits.get(12393), 0, 'capture: busy comes off on the landing tick');
  ticks(1);
  assert.deepEqual((player.shakes ?? []).map(([axis]) => axis), [0, 1, 2], 'capture: cam_shake on all three axes at +7');
});

test('the trio always form on three different tiles', () => {
  const kinds = ['berserker', 'archer', 'seer'];
  for (let seed = 0; seed < 200; seed++) {
    const base = { x: 1821 + (seed % 7), y: 3105 + ((seed * 3) % 6) };
    const tiles = Waves.trioTiles(base, null);
    const keys = kinds.map((kind) => [tiles.get(kind).x, tiles.get(kind).y].join(','));
    assert.equal(new Set(keys).size, 3, 'seed ' + seed + ': three distinct tiles');
    assert.deepEqual([tiles.get('berserker').x - base.x, tiles.get('berserker').y - base.y], [0, 1]);
    assert.deepEqual([tiles.get('archer').x - base.x, tiles.get('archer').y - base.y], [-1, 0]);
    assert.deepEqual([tiles.get('seer').x - base.x, tiles.get('seer').y - base.y], [1, 0]);
    // Quartet's extra warbander takes the fourth (south) slot, whatever id it rolls.
    const withQuartet = Waves.trioTiles(base, null, true);
    const four = [...kinds, 'quartet'].map((kind) => [withQuartet.get(kind).x, withQuartet.get(kind).y].join(','));
    assert.equal(new Set(four).size, 4, 'seed ' + seed + ': four distinct tiles with Quartet');
    assert.deepEqual([withQuartet.get('quartet').x - base.x, withQuartet.get('quartet').y - base.y], [0, -1]);
  }
});

test("Quartet's extra warbander never lands on a trio member's tile", () => {
  const player = fakePlayer('Quartet');
  const active = new Set(['quartet']);
  for (const roll of [0, 0.5, 0.9]) {
    const npcs = Waves.startingNpcs(3, active, () => roll);
    const places = Waves.placeWave(npcs, player, () => 0.5, null);
    const warband = places.filter((place) => Waves.isFremennik(place.id));
    assert.equal(warband.length, 4, 'the trio plus one');
    const keys = warband.map((place) => place.x + ',' + place.y);
    assert.equal(new Set(keys).size, 4, 'four warbanders on four tiles: ' + keys.join(' | '));
    assert.deepEqual(warband.at(-1).offset, [0, -1], 'the extra one holds the south slot');
  }
});

test('reinforcements come through the north gate at y=3120, 66 ticks in, with their spawn animation', (t) => {
  const player = fakePlayer('Gate');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  assert.equal(Waves.REINFORCEMENT_TICKS, 66, 'capture: 66 ticks, not 67');
  assert.equal(Waves.GATES.north, 3120, 'capture: two tiles inside the north edge');
  player.location = new Location(1824, 3114, 0);
  const places = Waves.placeReinforcements([Waves.ids().minotaur], player, () => 0.5);
  assert.ok(places[0].x >= 1823 && places[0].x <= 1825 && places[0].y === 3120,
    'capture: x 1823-1825, y 3120');
  const pair = Waves.placeReinforcements([Waves.ids().shaman, Waves.ids().minotaur], player, () => 0.5);
  assert.notEqual(pair[0].x, pair[1].x,
    'capture (R1 w10: 1823/1824; w11: 1825/1824): two reinforcements never share a gate tile');
  assert.ok(pair.every((place) => place.y === 3120 && place.x >= 1823 && place.x <= 1825));
  const minotaur = run.spawnEnemy({ id: Waves.ids().minotaur, x: 1824, y: 3120 });
  assert.ok(minotaur.anims.includes(10845), 'capture: the minotaur spawns with 10845');
  const jaguar = run.spawnEnemy({ id: Waves.ids().jaguar, x: 1823, y: 3120 });
  assert.ok(jaguar.anims.includes(10862), 'capture: the jaguar with 10862');
});

test('Doom stacks say their line and play the Doom sound; the reset waits for the next wave', (t) => {
  const { player, run } = runWith({ doom: 1 });
  run.hurt(5);
  assert.ok(player.messages.includes('You now have @mes_hl_red@1/15 points</col> of @mes_hl_red@doom!</col>'),
    'capture: the stack line');
  assert.ok(player.sounds.some(([id]) => id === 8025), 'capture: doom_player_impact03');
  run.completeWave();
  ticks(1);
  assert.equal(player.messages.some((message) => message.includes('reset to 0')), false,
    'capture: the reset lands on the next wave start, not the completion tick');
  run.stage = 'starting';
  run.startWave();
  assert.ok(player.messages.includes('@mes_hl_gre@Your Doom points have reset to 0.</col>'));
});

test('every Colosseum line also goes to the chatbox as npc_say', (t) => {
  const player = fakePlayer('Chatbox');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  ticks(4);
  assert.deepEqual(player.chatMessages.at(-1), ['A Rookie approaches!', 'Minimus']);
  ticks(3);
  assert.deepEqual(player.chatMessages.at(-1), ['Let me know when you want to begin.', 'Minimus']);
});

test('the intermission writes the offer to varps if4/if5/if6; before wave 1 it never sets busy', (t) => {
  const player = fakePlayer('Offer');
  const run = Run.start(player, { random: () => 0.25 });
  t.after(() => run.end('left'));
  ticks(4);
  hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
  const offer = run.offered;
  assert.deepEqual([player.varbits.get('varp264'), player.varbits.get('varp265'), player.varbits.get('varp266')], offer,
    'capture: the three offered keys, in if4/if5/if6');
  assert.equal(player.varbits.get(12393) ?? 0, 0, 'before wave 1 the Start-wave screen sets no busy');
  ticks(1);
  assert.equal(player.varbits.get(12393) ?? 0, 0, 'the pre-wave-1 screen is an ordinary modal');
  const start = player.scripts.find(([id]) => id === 4931);
  assert.ok(start, 'the interface init script is still sent');
});

test('the Colosseum track is re-sent at every wave start, wave 1 without fades', (t) => {
  const player = fakePlayer('Tunes');
  const run = Run.start(player, { random: () => 0.25 });
  t.after(() => run.end('left'));
  ticks(4);
  const advance = () => {
    if (player.getInterfaceId() !== 865) hooks.npcs.Minimus['Start-wave']({ player, npc: run.minimus });
    hooks.buttons.find((b) => b.ids.includes((865 << 16) | 15)).handler({ player, buttonId: (865 << 16) | 15 });
    hooks.buttons.find((b) => b.ids.includes((865 << 16) | 41)).handler({ player, buttonId: (865 << 16) | 41 });
    ticks(5);
  };
  advance();
  assert.deepEqual(player.songs.at(-1), [782, Shared.MUSIC_NO_FADES], 'capture: wave 1 sends it with no fades');
  assert.equal(player.session.currentMusicTrack, 782,
    'the session knows the track: a popup jingle resumes it, not a stale one');
  clearWave(run);
  ticks(4);
  advance();
  assert.deepEqual(player.songs.at(-1), [782, Shared.MUSIC_WAVE_FADES], 'capture: every later wave start fades it');
});

test('the arena widens the NPC view distance so the seated Sol never has to be re-added', (t) => {
  const player = fakePlayer('Watcher');
  const run = Run.start(player);
  assert.ok(player.getNpcViewDistance() >= 27, 'capture: the seated Sol is 27 tiles away at the far end');
  assert.equal(player.varbits.get(12390), 1, 'the normal health overlay is off inside the run');
  run.end('left');
  assert.equal(player.getNpcViewDistance(), 15, 'back to the client default afterwards');
  assert.equal(player.varbits.get(12390), 0);
});

test("the Manticore's orbs float in throwing order, 300/400/500, a tick after the charge", (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const restore = patchManticoreCycle();
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(3);
    assert.equal(npc.slots.size, 0, 'nothing on the spot');
    ticks(4);
    assert.equal(npc.slots.size, 0, 'nothing on the charge tick');
    ticks(1);
    assert.deepEqual([...npc.slots.keys()], [1], 'capture: the first orb appears a tick after the charge');
    assert.equal(npc.slotHeights.get(1), 300, 'the first slot floats at 300');
    ticks(1);
    assert.deepEqual([...npc.slots.keys()], [1, 2], 'the second follows a tick later');
    ticks(1);
    assert.deepEqual([...npc.slots.keys()], [1, 2, 3], 'the third too, so the three are a tick apart');
    assert.deepEqual([1, 2, 3].map((slot) => npc.slotHeights.get(slot)), [300, 400, 500],
      "capture: the heights belong to the slot, not the style");
    assert.deepEqual([1, 2, 3].map((slot) => npc.slots.get(slot)).sort(), [2681, 2683, 2685]);
  } finally {
    restore();
  }
});

test("the Manticore's charge and every volley need a live line of sight, rechecked every tick", (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  let sees = false;
  const volleys = [];
  const restore = patchManticoreCycle({
    method: { throwOrb: (npc, target, style, index) => { if (index === 0) volleys.push(run.waveTicks); } },
    reach: () => sees,
  });
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(5);
    assert.ok(!npc.anims.includes(10868), 'R3 w8: a Manticore that never sees the player never charges');
    assert.equal(npc.__manticore.seen, false);
    sees = true;
    ticks(1);
    assert.equal(npc.__manticore.spottedAt, 6, 'the spot on the first sighted tick');
    ticks(4);
    assert.ok(npc.anims.includes(10868), 'the charge four ticks after it');
    const chargedAt = npc.__manticore.chargedAt;
    sees = false;
    ticks(6);
    assert.equal(volleys.length, 0, 'the volley does not go out blind at charge+6 - it waits');
    sees = true;
    ticks(1);
    assert.equal(volleys.length, 1, 'it goes out the moment the sight check passes again');
    assert.equal(volleys[0], chargedAt + 7, 'one tick past the charge+6 the earliest it could have been');
    // Reloads need sight too (R5 w5: due 1441, held to 1464, thrown the tick the player was back
    // in view; R2 w5: due 1132, thrown 1136) - but the reload CHARGE is automatic, at volley+4.
    const charges = () => npc.anims.filter((id) => id === 10868).length;
    const before = charges();
    sees = false;
    ticks(14);
    assert.equal(volleys.length, 1, 'the reload volley is held while the player is out of sight');
    assert.equal(charges(), before + 1, 'the reload charge still plays at volley+4, sight or none');
    sees = true;
    ticks(1);
    assert.equal(volleys.length, 2, 'it goes the tick sight is back');
    const second = volleys[1];
    ticks(10);
    assert.equal(volleys.length, 3, 'then the cycle runs on: volley, charge at +4, volley at +10');
    assert.equal(volleys[2] - second, 10);
  } finally {
    restore();
  }
});

test('the volley uses the same standard combat line as the charge: the pillar trap holds it', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const { CombatRange } = PluginManager.getCoreApi();
  const volleys = [];
  player.getPrivateArea = () => run.area; // the standard check compares areas; the fake player has none
  const method = new (Enemies.build().ManticoreMethod)(); // canReach reads its type and range
  method.throwOrb = (npc, target, style, index) => { if (index === 0) volleys.push(run.waveTicks); };
  const restore = patchManticoreCycle({ method, reach: CombatRange.canReach });
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1819, y: 3113 });
    npc.getSize = () => 3;
    npc.getPrivateArea = () => run.area;
    // The live pillar trap (wave 4): the line is blocked beside the SW pillar, so it cannot even
    // spot the player; the step to (1819,3112) does.
    player.moveTo(new Location(1818, 3112, 0));
    ticks(4);
    assert.equal(npc.__manticore.seen, false, 'no line, no spot');
    player.moveTo(new Location(1819, 3112, 0));
    ticks(1);
    assert.equal(npc.__manticore.seen, true, 'the line opens: the spot');
    // Step back into the trap at once; the charge still comes, but the volley is held.
    player.moveTo(new Location(1818, 3112, 0));
    ticks(4);
    assert.ok(npc.anims.includes(10868), 'the charge four ticks after the spot, line or none');
    ticks(8); // past the spot +10 two ticks over
    assert.equal(volleys.length, 0, 'live wave 4 held 82 ticks, wave 7 271: any-tile rays are not enough');
    player.moveTo(new Location(1819, 3112, 0));
    ticks(1);
    assert.equal(volleys.length, 1, 'the volley leaves the tick the standard line opens');
  } finally {
    restore();
  }
});

test('Mantimayhem II venoms through an unprayed orb; the lower tiers never do', (t) => {
  const { PrayerHandler } = PluginManager.getCoreApi();
  const venoms = [];
  // Tier I: two orbs per style, but no venom.
  {
    const { player, run } = runWith({ mantimayhem: 1 });
    t.after(() => run.end('left'));
    const restore = patchManticoreCycle({
      method: new (Enemies.build().ManticoreMethod)(),
      poison: (target, severity) => venoms.push(severity),
    });
    try {
      const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
      ticks(15); // the spot at 3, the charge at 7, the volley at 13, the orbs through 15
      assert.equal(venoms.length, 0, 'tier I doubles the orbs (Wiki) but never venoms');
    } finally {
      restore();
    }
  }
  // Tier II: venom through an unprayed orb, none through a prayed one.
  {
    const { player, run } = runWith({ mantimayhem: 2 });
    t.after(() => run.end('left'));
    const restore = patchManticoreCycle({
      method: new (Enemies.build().ManticoreMethod)(),
      poison: (target, severity) => venoms.push(severity),
    });
    try {
      const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
      ticks(15);
      assert.ok(venoms.length >= 1, 'an unprayed orb venoms (Wiki; no live recording of it)');
      venoms.length = 0;
      player.prayers[PrayerHandler.PROTECT_FROM_MAGIC] = true;
      player.prayers[PrayerHandler.PROTECT_FROM_MISSILES] = true;
      player.prayers[PrayerHandler.PROTECT_FROM_MELEE] = true;
      ticks(8); // the automatic second volley at +10
      assert.equal(venoms.length, 0, 'an orb prayed against does not venom');
    } finally {
      restore();
    }
  }
});

test('Mantimayhem II reads the prayer on the orb\'s land tick, not its throw tick', (t) => {
  const { PrayerHandler } = PluginManager.getCoreApi();
  const venoms = [];
  const { player, run } = runWith({ mantimayhem: 2 });
  t.after(() => run.end('left'));
  const restore = patchManticoreCycle({
    method: new (Enemies.build().ManticoreMethod)(),
    poison: (target, severity) => venoms.push(severity),
  });
  try {
    const npc = fakeNpc(Waves.ids().manticore, 1820, 3110);
    npc.__colosseumRun = run;
    npc.__manticore = { thrown: 0 };
    const method = new (Enemies.build().ManticoreMethod)();
    // Thrown unprayed, landed prayed: no venom.
    method.throwOrb(npc, player, 'MELEE', 0);
    player.prayers[PrayerHandler.PROTECT_FROM_MELEE] = true;
    ticks(1);
    assert.equal(venoms.length, 0, 'the melee orb landed prayed: no venom, though it left unprayed');
    // Thrown prayed, landed unprayed: venom - the hit is the unprotected moment the Wiki names.
    player.prayers[PrayerHandler.PROTECT_FROM_MAGIC] = true;
    method.throwOrb(npc, player, 'MAGIC', 1);
    player.prayers[PrayerHandler.PROTECT_FROM_MAGIC] = false;
    ticks(1);
    assert.equal(venoms.length, 1, 'the magic orb landed unprayed: venom, though it left prayed');
  } finally {
    restore();
  }
});

test('the track is resent every 552 ticks: silence fading out, then the song again', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  run.trackPlayed = true;
  run.refreshIn = 3;
  run.tick();
  run.tick();
  assert.equal(player.songs.length, 0, 'not yet');
  run.tick();
  assert.deepEqual(player.songs, [[Shared.MUSIC.SILENCE, Shared.MUSIC_REFRESH_SILENCE_FADES]],
    'the silence first, fading out over 20 cycles');
  ticks(2);
  assert.deepEqual(player.songs, [[Shared.MUSIC.SILENCE, Shared.MUSIC_REFRESH_SILENCE_FADES],
    [Shared.MUSIC.COLOSSEUM, Shared.MUSIC_NO_FADES]], 'the track again two ticks later, without fades');
  assert.ok(run.refreshIn > 540, 'and the next refresh is 552 ticks out');
});

test('the victory replaces the track for good: no 552-tick refresh once the run is won or the chest is out', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  run.trackPlayed = true;
  // Capture (R1): the last refresh is 5011/5013, before the kill; live sends nothing after the
  // victory jingle until the exit, so a refresh must not restart the track during the loot.
  for (const stage of ['won', 'finished']) {
    run.stage = stage;
    run.refreshIn = 1;
    run.tick();
    assert.equal(player.songs.length, 0, `no silence or track at "${stage}"`);
    assert.equal(run.refreshIn, 1, 'and the pending refresh stays parked');
  }
});

test('the Shockwave Colossus flies from its centre and lands with live\'s impact', (t) => {
  const { Projectile } = PluginManager.getCoreApi();
  const I = Waves.ids();
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const shock = fakeNpc(I.shockwave, 1822, 3110);
  shock.maxHp = 200;
  shock.hp = 200;
  shock.getSize = () => 3; // 3x3: its centre is (1823, 3111)
  shock.__colosseumRun = run;
  run.npcs.add(shock); // the wave stays live, so the deferred impact is not dropped as it ends
  player.location = new Location(1819, 3111, 0); // four tiles west of the centre
  const sent = [];
  const realSend = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function send() { sent.push(this); };
  try {
    const method = new (Enemies.build().forKind('shockwave'))();
    method.start(shock, player);
    assert.equal(sent.length, 1, 'one projectile');
    assert.equal(sent[0].projectileId, 2520);
    // Capture (R1 66 of 66 casts, R3 47 of 47): end - start = 8 x the gap between the two
    // CENTRES + 26. From the corner it comes out 8 cycles short.
    assert.deepEqual(sent[0].getTiming(), { startCycleOffset: 50, endCycleOffset: 50 + 8 * 4 + 26, legacyMagic: false },
      '58 cycles of flight over four tiles, from the centre');
    // Capture: the graphic 2254 in slot 2 at height 64 on three casts in four, and the impact sound
    // 5774 (synth_sound, delay 108) on every one.
    const impact = player.slotGraphics.find(([, id]) => id === 2254);
    assert.ok(impact, 'akkha_magic_impact on the player');
    assert.deepEqual(impact, [2, 2254, 50 + 8 * 4 + 26, 64], 'slot 2, delayed by the flight, height 64');
    ticks(4);
    assert.ok(player.sounds.some(([id]) => id === 5774), 'toa_akka_projectle_impact_01 as it lands');
  } finally {
    Projectile.prototype.sendProjectile = realSend;
  }
});

test("a hit on the Manticore plays live's 600 as an area sound, and a zero plays none", (t) => {
  const I = Waves.ids();
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  const manticore = fakeNpc(I.manticore, 1824, 3108);
  manticore.__colosseumRun = run;
  // Capture (R1 112 of 112 damaging hits, R3 39 of 39): magmaquiris_hit (600), area, range 10,
  // at its own tile; the 34 recorded zero splats and the heal splat play nothing.
  for (const handler of hooks.custom['combat:damage-applied'] ?? []) {
    handler({ target: manticore, hit: { getHealthLost: () => 12 } });
  }
  const heard = player.areaSounds.filter(([id]) => id === 600);
  assert.equal(heard.length, 1, 'one hit sound');
  assert.deepEqual([heard[0][1], heard[0][2], heard[0][4]], [1824, 3108, 10], 'at its tile, range 10');
  for (const handler of hooks.custom['combat:damage-applied'] ?? []) {
    handler({ target: manticore, hit: { getHealthLost: () => 0 } });
  }
  assert.equal(player.areaSounds.filter(([id]) => id === 600).length, 1, 'a zero is silent');
});

test("the enemy projectile tuples are the capture's", () => {
  const table = Enemies.ENEMY;
  assert.deepEqual(table.javelin.projectile, { id: 2673, start: 58, end: 90, from: 200, to: 138, angle: 16, progress: 0 });
  assert.equal(table.shockwave.projectile.end(5), 50 + 8 * 5 + 26, 'capture: 8d + 26 cycles');
  assert.equal(table.shaman.projectile.end(2), 67 + 13, 'capture: at least 13 cycles');
  assert.equal(table.shaman.projectile.end(5), 67 + 20, 'capture: 4 cycles a tile past three');
  assert.deepEqual([table.archer.projectile.from, table.archer.projectile.to], [163, 146], 'capture heights');
});

test('a Minotaur heals with the magic-attack animation and a heal splat on the healed enemy', () => {
  const I = Waves.ids();
  const minotaur = fakeNpc(I.minotaur, 1820, 3100);
  const near = fakeNpc(I.javelin, 1824, 3102);
  near.maxHp = 220;
  near.hp = 100;
  const player = fakePlayer('Healed');
  player.location = new Location(1810, 3100, 0);
  Enemies.tendMinotaurs({ npcs: new Set([minotaur, near]), player }, 5);
  assert.equal(near.hp, 220);
  assert.ok(minotaur.anims.includes(10844), 'capture: npc_minotaur_boss_attack_magic');
  assert.deepEqual(near.splats, [[120, 6]], 'capture: a heal splat (type 6) with the amount healed');
});

test('the Solarflare is four orbs on the ring corners, and each totem faces its enemy', (t) => {
  const { run } = runWith({ solarflare: 1, totemic: 1 });
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const tiles = run.solarflare.orbs.map(({ npc }) => [npc.location.getX(), npc.location.getY()]);
  assert.equal(tiles.length, 4, 'capture: four orbs, not one');
  for (const [x, y] of tiles) {
    assert.ok(x === 1819 || x === 1830, 'a corner of the ring');
    assert.ok(y === 3101 || y === 3112, 'a corner of the ring');
  }
  const enemy = fakeNpc(Waves.ids().javelin, 1825, 3110);
  enemy.maxHp = 100;
  enemy.hp = 50;
  run.npcs.add(enemy);
  run.waveTicks = 10;
  Hazards.tick(run);
  const record = run.totems.get(enemy);
  assert.equal(record.totem.interaction, enemy, 'capture: the totem turns to the enemy it heals');
  run.waveTicks = 17;
  const { Projectile } = PluginManager.getCoreApi();
  const sent = [];
  const realCreate = Projectile.createProjectile;
  Projectile.createProjectile = (npc, target, id, start, end, from, to) => {
    sent.push([id, from, to]);
    return realCreate(npc, target, id, start, end, from, to);
  };
  Hazards.tick(run);
  Projectile.createProjectile = realCreate;
  assert.ok(record.totem.anims.includes(10828), 'its first heal is seven ticks after it appears');
  assert.ok(sent.some(([id, from, to]) => id === 2687 && from === 220 / 4 && to === 138 / 4),
    'capture: the heal projectile at wire 220 -> 138, so the API takes 55 -> 34.5');
  run.end('left');
});

test('the Solarflare orbs each patrol their own pillar ring, a tile every two ticks with a 7-tick corner hold', (t) => {
  const { run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  const core = PluginManager.getCoreApi();
  const routed = [];
  const originalRoute = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = (npc, x, y) => routed.push([npc, x, y]);
  t.after(() => { core.PathFinder.calculateWalkRoute = originalRoute; });
  Hazards.waveStarted(run);
  const orbs = run.solarflare.orbs;
  assert.equal(orbs.length, 4, 'capture: four orbs, one per pillar');
  // Capture: the four are added on the inner corner of their own 5x5 ring around a pillar.
  const starts = orbs.map(({ npc }) => npc.location.getX() + ',' + npc.location.getY()).sort();
  assert.deepEqual(starts, ['1819,3101', '1819,3112', '1830,3101', '1830,3112']);
  for (const orb of orbs) {
    assert.equal(orb.path.length, 16, 'a 5x5 ring, 16 tiles');
    assert.equal(orb.path.filter((tile) => tile.corner).length, 4);
    const pillar = Hazards.PILLARS.find((p) => JSON.stringify(Hazards.squareRing({ minX: p.x - 1, minY: p.y - 1, maxX: p.x + 3, maxY: p.y + 3 })) === JSON.stringify(orb.path.map(({ x, y, corner }) => ({ x, y, corner }))));
    assert.ok(pillar, "the orb's path is one pillar's ring");
  }
  // Capture (tier I): 2,2,2,7 - four tiles a side, then seven ticks held on the corner.
  const orb = orbs[0];
  const startIndex = orb.index;
  const steps = [];
  let index = orb.index;
  for (let waveTicks = 1; waveTicks <= 20; waveTicks++) {
    run.waveTicks = waveTicks;
    Hazards.tick(run);
    if (orb.index !== index) {
      steps.push(waveTicks);
      index = orb.index;
    }
  }
  assert.deepEqual(steps.slice(0, 5), [1, 3, 5, 7, 14],
    'capture: crawls at wave+1/3/5/7 then +14 - four tiles a side, then the corner hold');
  assert.deepEqual(steps.slice(5, 8), [16, 18, 20], 'then two ticks a tile along the next side');
  // The route actually taken: every step is a crawl to the next tile of that orb's own ring, in
  // order - not just the index bookkeeping the steps above show.
  const walked = routed.filter(([npc]) => npc === orb.npc).map(([, x, y]) => `${x},${y}`);
  const expected = walked.map((_, n) => {
    const tile = orb.path[(startIndex + n + 1) % orb.path.length];
    return `${tile.x},${tile.y}`;
  });
  assert.deepEqual(walked, expected, 'each move routed to the path tile after the current one');
});

test("wave 12's four orbs patrol the barricaded square's inner corners", (t) => {
  const { run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  run.wave = 11;
  Hazards.waveStarted(run);
  const starts = run.solarflare.orbs.map(({ npc }) => npc.location.getX() + ',' + npc.location.getY()).sort();
  assert.deepEqual(starts, ['1823,3105', '1823,3108', '1826,3105', '1826,3108']);
  assert.ok(run.solarflare.orbs.every(({ npc }) => npc.crawling), 'capture: every orb move is a crawl, never a walk');
  for (const orb of run.solarflare.orbs) {
    assert.equal(orb.path.length, 16);
    const xs = orb.path.map((tile) => tile.x);
    const ys = orb.path.map((tile) => tile.y);
    assert.equal(Math.max(...xs) - Math.min(...xs), 4, "a 5x5 loop, as live's wave-12 orbs have");
    assert.equal(Math.max(...ys) - Math.min(...ys), 4);
  }
});

test("Sol Heredit's kill closes wave 12 on the death tick, before his body leaves the world", (t) => {
  const { player, run, sol } = solRun('SolDeathTick');
  t.after(() => run.end('death'));
  assert.equal(run.stage, 'wave');
  sol.hp = 0;
  run.tick();
  // Capture t5357/t5358: the completion line, his lines and the boss bar are keyed on the killing hit,
  // ten ticks before his del (t5367).
  assert.equal(run.stage, 'won', 'the wave completes on the kill, not on the del');
  assert.match(player.messages.at(-3), /^Your Sol Heredit kill count is: <col=ff0000>1<\/col>\.$/);
  assert.match(player.messages.at(-2), /^Wave 12 completed! Wave duration: @mes_hl_red@\d:\d\d\.\d\d<\/col>$/);
  assert.match(player.messages.at(-1), /^Colosseum duration: @mes_hl_red@\d:\d\d\.\d\d<\/col> \(new personal best\)$/);
  assert.equal(sol.registered, true, 'his body is still in the world');
  ticks(1);
  assert.equal(player.chatMessages.at(-1)?.[1], 'Sol Heredit', 'his death line goes overhead and to the chatbox');
  const line = player.chatMessages.at(-1)[0];
  assert.ok(sol.chats.includes(line), 'the chat copy is the line he said overhead');
});

test("Sol's kill effects: the crystals' despawn anim on the hit, his death graphic and the sand a tick later", (t) => {
  const { run, fight, sol } = solRun('SolKillEffects');
  t.after(() => run.end('death'));
  const crystal = fakeNpc(12824, 1822, 3113);
  fight.crystals.push({ npc: crystal, data: {} });
  Hazards.addSand(run, { x: 1824, y: 3106 }, true, 'sol');
  sol.hp = 0;
  for (const handler of hooks.custom['combat:damage-applied'] ?? []) {
    handler({ target: sol, hit: { getHealthLost: () => 1500 } });
  }
  assert.ok(crystal.anims.includes(10800), 'R1 t5357: the crystals despawn on the killing hit');
  ticks(1);
  assert.ok(sol.graphics.includes(2680), 'R1 t5358: his death graphic lands a tick later');
  assert.equal(run.sand.has('1824,3106'), false, 'and his molten sand goes with it');
});

test('the intro cutscene hides the minimap, shakes the camera with amplitude 5 and releases it', (t) => {
  const player = fakePlayer('CutsceneCamera');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.stage = 'sol';
  Sol.jump(run);
  ticks(1);
  assert.equal(player.varbits.get(6719), 2, 'capture t4918: the minimap goes at +1');
  for (let guard = 0; run.stage !== 'wave' && guard < 12; guard++) ticks(1);
  assert.equal(run.stage, 'wave', 'he lands');
  assert.equal(player.varbits.get(6719), 0, 'capture t4922: and comes back on the landing tick');
  ticks(1);
  assert.deepEqual((player.shakes ?? []).map(([axis, amplitude]) => [axis, amplitude]),
    [[0, 5], [1, 5], [2, 5]], 'capture t4923: cam_shake random=5 on all three axes');
  assert.deepEqual(player.cameraResets, undefined, 'not yet');
  ticks(3);
  assert.deepEqual(player.cameraResets, [true], 'capture t4926: cam_reset four ticks after the landing');
});

test('Doom\'s reset line lands before the wave line on the next wave start', (t) => {
  const { player, run } = runWith({ doom: 1 });
  t.after(() => run.end('left'));
  run.hurt(5);
  run.completeWave();
  ticks(1);
  run.stage = 'starting';
  player.messages.length = 0;
  run.startWave();
  assert.deepEqual(player.messages.slice(0, 2), [
    '@mes_hl_gre@Your Doom points have reset to 0.</col>',
    '@mes_hl_red@Wave: 2</col>',
  ], 'capture t3542: the reset line precedes "Wave: N"');
});

test('the intermission window is dead input: no walk, no screen close, and the route in flight is cancelled', async t => {
  const core = PluginManager.getCoreApi();
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const oldRoute = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = realCalculateWalkRoute;
  t.after(() => { core.PathFinder.calculateWalkRoute = oldRoute; Shared.bind(fakeApi()); });
  const liveApi = PluginManager.createApi('native-colosseum-intermission-lock');
  Shared.bind(liveApi);
  // The suite registers its plugins with the fake api only; this test drives the REAL packet
  // dispatch, so the Arena plugin's world-input refusal needs the real event bus.
  Arena(liveApi);
  const tile = (x, y) => new Location(x, y, 0);

  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('native-colosseum-lock');
  player.setLocation(tile(1824, 3101));
  player.setHitpoints(100);
  t.mock.method(player, 'onAdd', () => {});
  t.mock.method(player, 'onRemove', () => {});
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  connection.sendPlayerBootstrap();
  const run = new Run.ColosseumRun(player);
  t.after(() => {
    run.end('logout');
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.refreshActiveRegions();
  });
  run.area.add(player);
  run.stage = 'intermission';
  run.wave = 1;
  run.loot = { rewards: [], future: [], previous: [] };

  // A route in flight, as a player mid-fight has when the last enemy dies.
  player.getMovementQueue().requestWalk(tile(1824, 3108));
  assert.ok(player.getMovementQueue().size() > 0, 'the route is queued');
  run.openIntermission({ automatic: true });
  assert.equal(player.getInterfaceId(), 865);
  assert.ok(player.getPacketSender().isBusyModal(), 'the automatic return sets busy on the open tick');
  assert.equal(player.getMovementQueue().size(), 0,
    'live: the route stops ON the open tick - no capture shows a move inside an intermission window');

  // A walk click while the screen is up: dead input. It must not close the screen either -
  // A close here would let the same click walk on.
  const at = player.getLocation();
  await connection.dispatch([{ type: 'move', worldX: 1824, worldY: 3108, modifierFlags: 0, run: false }]);
  connection.processTurnPackets();
  assert.equal(player.getInterfaceId(), 865, 'the screen stays open');
  assert.ok(player.getPacketSender().isBusyModal(), 'busy stays on');
  assert.equal(player.getMovementQueue().size(), 0, 'and the click never routes');

  // The X: closing the screen without confirming makes the player walkable again (live).
  run.closeIntermission();
  assert.equal(player.getInterfaceId(), -1);
  assert.equal(player.getPacketSender().isBusyModal(), false);
  await connection.dispatch([{ type: 'move', worldX: 1824, worldY: 3108, modifierFlags: 0, run: false }]);
  connection.processTurnPackets();
  assert.ok(player.getMovementQueue().size() > 0, 'with the screen closed the click walks, as on live');

  // A Start-wave re-open: the screen is up a tick before busy lands (237/01150 t12401-12402) -
  // the click in that gap is dead on live (the client refuses it), and the run refuses it too.
  run.openIntermission({});
  assert.equal(player.getInterfaceId(), 865);
  assert.equal(player.getPacketSender().isBusyModal(), false, 'busy lands a tick later');
  player.getMovementQueue().reset();
  await connection.dispatch([{ type: 'move', worldX: 1824, worldY: 3108, modifierFlags: 0, run: false }]);
  connection.processTurnPackets();
  assert.equal(player.getInterfaceId(), 865, 'the reopen window refuses the click without closing the screen');
  assert.equal(player.getMovementQueue().size(), 0);
  // A leftover harness task can abort one process() pass mid-loop; each pass drops the thrower,
  // so a few passes are enough (the suite's beforeEach drain uses the same trick).
  // The +1 busy landing itself is pinned by the Start-wave test above (its ticks() runs ahead of
  // the suite's leftover tasks); here the refusal is the point, and the busy task still pending
  // is what live shows in that same tick.
  assert.equal(player.getPacketSender().isBusyModal(), false, 'busy has not landed yet - live sends it at +1');
  assert.ok(run.intermissionBusyTask?.isRunning?.(), 'the +1 busy task is armed');
});

test("the Colosseum's own busy lock drops a walk click; the core's busy screens still close and walk", async t => {
  const core = PluginManager.getCoreApi();
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const oldRoute = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = realCalculateWalkRoute;
  t.after(() => { core.PathFinder.calculateWalkRoute = oldRoute; Shared.bind(fakeApi()); });
  const liveApi = PluginManager.createApi('native-colosseum-walk-lock');
  Shared.bind(liveApi);
  Arena(liveApi);
  const tile = (x, y) => new Location(x, y, 0);
  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('native-colosseum-walk');
  player.setLocation(tile(1824, 3101));
  player.setHitpoints(100);
  t.mock.method(player, 'onAdd', () => {});
  t.mock.method(player, 'onRemove', () => {});
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  connection.sendPlayerBootstrap();
  t.after(() => {
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.refreshActiveRegions();
  });
  const click = async (type) => {
    player.getMovementQueue().reset();
    const packet = type === 'move'
      ? { type, worldX: 1824, worldY: 3108, modifierFlags: 0, run: false }
      : { type, toX: 1824, toY: 3108 };
    await connection.dispatch([packet]);
    connection.processTurnPackets();
  };
  const sender = player.getPacketSender();

  // On the entrance: the click set busy, the fade is running and no run exists yet.
  sender.setBusyModal(true);
  player.setAttribute(Shared.ATTR.ENTERING, true);
  for (const type of ['move', 'pathfind']) {
    await click(type);
    assert.equal(player.getMovementQueue().size(), 0, `a ${type} click on the entrance is dead input`);
    assert.ok(sender.isBusyModal(), 'and busy is not cleared by it');
  }
  // Busy without the entrance or a run is not the Colosseum's lock.
  player.setAttribute(Shared.ATTR.ENTERING, false);
  await click('move');
  assert.ok(player.getMovementQueue().size() > 0, 'outside the Colosseum the same click walks');

  // In a run: Sol's landing, the Doom scene and the claim hold busy with no screen open.
  const run = new Run.ColosseumRun(player);
  t.after(() => run.end('logout'));
  run.area.add(player);
  run.stage = 'wave';
  sender.setBusyModal(true);
  for (const type of ['move', 'pathfind']) {
    await click(type);
    assert.equal(player.getMovementQueue().size(), 0, `a ${type} click under the run's lock is dead input`);
    assert.ok(sender.isBusyModal(), 'and busy stays on');
  }

  // A core busy screen inside the arena is an ordinary modal: the click closes it and walks.
  sender.setBusyModal(false);
  player.interfaceId = 84;
  sender.setBusyModal(true);
  for (const type of ['move', 'pathfind']) {
    player.interfaceId = 84;
    sender.setBusyModal(true);
    await click(type);
    assert.equal(player.getInterfaceId(), -1, `a ${type} click closes View equipment stats in the arena`);
    assert.equal(sender.isBusyModal(), false, 'and clears busy');
    assert.ok(player.getMovementQueue().size() > 0, 'and walks');
  }
});

// ------------------------------------------------------------------ jaguar, wave-12 offer, swarm spawns

test('the jaguar hitsplat lands on the swing tick, not one late', () => {
  const E = Enemies.ENEMY;
  assert.equal(E.jaguar.hitDelay, 0,
    "live, 41/41 swings: the splat offset is 0");
});

test('the wave-12 offer never has Dynamic Duo, Mantimayhem, Reentry or Red Flag', () => {
  const set = new Modifiers.ModifierSet();
  // Keys: 0 mantimayhem, 1 reentry, 9 dynamic-duo, 13 red-flag (the Wiki: "Will not be given as
  // an option after wave 11").
  const banned = new Set([0, 1, 9, 13]);
  const seeds = [0.05, 0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 0.95];
  for (const seed of seeds) {
    const offered = set.offer(12, () => seed);
    assert.ok(offered.every((key) => !banned.has(key)), `none of the four at seed ${seed}: ${offered}`);
  }
  assert.ok(seeds.some((seed) => set.offer(11, () => seed).some((key) => banned.has(key))),
    'the wave-11 offer can still hold them');
});

test('the bee jar is thrown on the wave tick: the fall and the two breaks, the swarm five ticks in', (t) => {
  const { Projectile } = PluginManager.getCoreApi();
  const { player, run } = runWith({ bees: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  const sent = [];
  const realSend = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function send() { sent.push(this); };
  try {
    Hazards.waveStarted(run);
    const trio = player.areaSounds.filter(([id]) => [8016, 7974, 7983].includes(id));
    assert.equal(trio.length, 3, 'capture (R2 t152/344/614/854): the jar trio on the wave-start tick itself');
    assert.ok(trio.every(([, x, y, , radius]) => x === 1824 && y === 3104 && radius === 15),
      'the sounds play at the arena middle, range 15');
    assert.deepEqual(trio.map(([, , , delay]) => delay), [0, 123, 143],
      'the fall now, the breaks 123 and 143 client cycles later');
    // The jar itself (R6 t185 and 125 jars over both revisions): projectile 2708 flies 120
    // cycles, launched five tiles north of the tile it breaks on, and map animation 2707 breaks
    // there at the end of the flight.
    assert.equal(sent.length, 1, 'one jar per swarm');
    assert.equal(sent[0].projectileId, 2708, 'vfx_colosseum_bee_jar_travel');
    assert.deepEqual([sent[0].start.getX(), sent[0].start.getY()],
      [sent[0].end.getX(), sent[0].end.getY() + 5],
      'launched five tiles north of the landing tile (110/110 league, 15/15 R6)');
    assert.deepEqual(sent[0].getTiming(), { startCycleOffset: 0, endCycleOffset: 120, legacyMagic: false },
      '120 client cycles, four ticks');
    assert.deepEqual([sent[0].startHeight, sent[0].endHeight], [100, 0],
      'wire 400 -> 0, so 100 -> 0 through the API');
    assert.deepEqual([sent[0].angle, sent[0].progress], [20, 1], 'angle 20, progress 1');
    const impact = player.graphics.find(([id]) => id === 2707);
    assert.ok(impact, 'vfx_colosseum_bee_jar_impact_01 on the landing tile');
    assert.deepEqual([impact[1], impact[2], impact[3]], [sent[0].end.getX(), sent[0].end.getY(), 120],
      'same tile as the flight ends on, delayed 120 cycles');
    ticks(5);
    assert.equal(run.bees.length, 1, 'the swarm NPCs themselves still come in five ticks (capture)');
    assert.deepEqual([run.bees[0].home.x, run.bees[0].home.y], [sent[0].end.getX(), sent[0].end.getY()],
      'and on the tile the jar broke on');
  } finally {
    Projectile.prototype.sendProjectile = realSend;
  }
});

test("wave 12's bee swarm spawns inside the barricaded sol arena", (t) => {
  const { player, run } = runWith({ bees: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  run.wave = 11; // the wave being set up is 12
  player.location = new Location(1824, 3106, 0);
  Hazards.waveStarted(run);
  ticks(5);
  assert.equal(run.bees.length, 1);
  const { x, y } = run.bees[0].npc.getLocation();
  // The barricaded square's interior (SolPatterns.ARENA), one ring wider than the orb rings: the
  // league wave-12 anchors reach x 1831 and y 3113 (rsprox.net 1150, 1156, 1239, 4119).
  assert.ok(x >= 1818 && x <= 1831 && y >= 3100 && y <= 3113,
    `a swarm spawned outside the barricades and never threatens anyone - got ${x},${y}`);
});

test('the swarm tile is drawn independently per jar, from the free anchor tiles', (t) => {
  const { player, run } = runWith({ bees: 2 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  run.random = () => 0;
  const jars = [];
  const { Projectile } = PluginManager.getCoreApi();
  const realSend = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function send() { if (this.projectileId === 2708) jars.push(this); };
  try {
    Hazards.waveStarted(run);
    assert.equal(jars.length, 2, 'one jar per swarm');
    assert.deepEqual([jars[0].end.getX(), jars[0].end.getY()], [jars[1].end.getX(), jars[1].end.getY()],
      'two jars of one wave may land on the same tile (1239 wave 8, two swarms on (1830,3102))');
    ticks(5);
    assert.deepEqual(run.bees.map((bee) => [bee.home.x, bee.home.y]),
      [[jars[0].end.getX(), jars[0].end.getY()], [jars[0].end.getX(), jars[0].end.getY()]],
      'both swarms on it');
  } finally {
    Projectile.prototype.sendProjectile = realSend;
  }
});

test('the jar lands at least five tiles from the player, and its 2x2 body may cover a pillar', (t) => {
  const { player, run } = runWith({});
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  player.location = new Location(1824, 3110, 0);
  const drawn = new Set();
  for (let i = 0; i < 1000; i++) {
    run.random = () => i / 1000;
    const tile = Hazards.beeTile(run);
    if (tile) drawn.add(`${tile.x},${tile.y}`);
  }
  // The 84 league swarms thrown while the player stood still are 5 to 16 tiles from his tile and
  // none is nearer; live reads the tile as the jar tick began (the 26 he moved on all pass on their
  // start-of-tick tile). (1824,3106) is four tiles away and must never be drawn.
  for (const tile of drawn) {
    const [x, y] = tile.split(',').map(Number);
    assert.ok(Math.max(Math.abs(x - 1824), Math.abs(y - 3110)) >= 5, `${tile} is under five tiles out`);
  }
  assert.equal(drawn.has('1824,3106'), false, 'four tiles from the player: never');
  // League anchors whose 2x2 covers a pillar tile: (1830,3114) over (1831,3114) and (1818,3112)
  // over (1818,3113) - the anchor alone must be free, not the footprint.
  assert.ok(drawn.has('1830,3114'), 'the tile whose body lies over the SE pillar is allowed');
  assert.ok(drawn.has('1818,3112'), 'so is the one under the SW pillar');
  for (const blocked of ['1831,3114', '1818,3113', '1818,3100', '1832,3100']) {
    assert.equal(drawn.has(blocked), false, `a pillar tile itself is never drawn (${blocked})`);
  }
});

test("Quartet's extra warbander still joins Sol's wave, three ticks after he lands", (t) => {
  // rsprox.net 1239's three runs and 1247's one: every run that had Quartet by wave 12 adds one
  // warbander three ticks after Sol's landing (13376 -> 13379, 741 -> 744, 751 -> 754, 7613 -> 7616)
  // on the formation's own (south) slot, with the human spawn animation.
  const player = fakePlayer('QuartetSol');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.modifiers.tiers.set(Modifiers.byId('quartet').key, 1);
  run.wave = 11; // the wave being set up is 12
  run.stage = 'sol';
  run.timer?.stop?.();
  const spawned = [];
  const realSpawn = run.spawnEnemy.bind(run);
  run.spawnEnemy = (spawn) => {
    const npc = realSpawn(spawn);
    if (npc) spawned.push(npc);
    return npc;
  };
  Sol.jump(run);
  for (let guard = 0; run.stage !== 'wave' && guard < 12; guard++) ticks(1);
  assert.equal(run.stage, 'wave', 'he lands');
  ticks(2);
  assert.equal(spawned.length, 1, 'Sol alone on the landing tick and the two after it');
  ticks(1);
  const extra = spawned.slice(1);
  assert.equal(extra.length, 1, 'one warbander at landing+3');
  assert.ok([12814, 12815, 12816].includes(extra[0].getId()), 'one of the three warbander ids');
  const { x, y } = extra[0].getLocation();
  assert.ok(x >= 1821 && x <= 1827 && y >= 3104 && y <= 3110,
    `the formation's south slot inside the trio zone, got (${x},${y})`);
});

test("wave 12's modifiers start three ticks after Sol lands", (t) => {
  const player = fakePlayer('LateHazards');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.modifiers.tiers.set(Modifiers.byId('bees').key, 1);
  run.modifiers.tiers.set(Modifiers.byId('solarflare').key, 1);
  run.wave = 11; // the wave being set up is 12
  run.stage = 'sol';
  run.timer?.stop?.();
  const jars = [];
  const { Projectile } = PluginManager.getCoreApi();
  const realSend = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function send() { if (this.projectileId === 2708) jars.push(this); };
  try {
    Sol.jump(run);
    for (let guard = 0; run.stage !== 'wave' && guard < 12; guard++) ticks(1);
    assert.equal(run.stage, 'wave', 'he lands');
    ticks(2);
    assert.equal(jars.length, 0, 'nothing on the landing tick or the two after it');
    assert.equal(run.solarflare, null, 'not even the orbs');
    ticks(1);
    // Capture (the twelve Leagues VI recordings): the four orbs are added at landing+3 in all 18
    // Sol fights that have them, and the bee jars are thrown then in all 7 with Bees!.
    assert.equal(jars.length, 1, 'the jar at landing+3');
    assert.equal(run.solarflare.orbs.length, 4, 'the four orbs at landing+3');
  } finally {
    Projectile.prototype.sendProjectile = realSend;
  }
});

test('the orb hurts when it steps off the player, one tick later, for 10-20 at any tier', (t) => {
  const { player, run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  // Capture (24 step-offs, four live runs): live reads the player's tile as the orb begins to move
  // - the start of the tick - and the hitsplat lands on the next tick. Not the contact tick.
  orb.npc.location = new Location(1820, 3110, 0);
  player.location = new Location(1820, 3110, 0);
  const before = orb.index;
  run.waveTicks = 1;
  Hazards.tick(run);
  assert.equal(player.damage.length, 0, 'nothing on the step-off tick itself');
  assert.equal(orb.index, (before + 1) % orb.path.length, 'the orb moved off');
  ticks(1);
  assert.equal(player.damage.length, 1, 'one hit, the tick after the step-off');
  assert.ok(player.damage[0] >= 10 && player.damage[0] <= 20, `10-20 on every tier, got ${player.damage[0]}`);
});

test('standing on a resting orb burns every tick it rests there', (t) => {
  const { player, run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  // Capture (R8 w7, a tier I corner rest under the player): six hits, one per resting
  // tick: standing in the path of a resting orb is not safe.
  orb.npc.location = new Location(1820, 3110, 0);
  orb.nextStep = 100;
  player.location = new Location(1820, 3110, 0);
  for (let waveTicks = 8; waveTicks <= 11; waveTicks++) {
    run.waveTicks = waveTicks;
    Hazards.tick(run);
    assert.equal(player.damage.length, waveTicks - 8, 'the hitsplat is a tick behind the resting tick');
    ticks(1);
  }
  assert.equal(player.damage.length, 4, 'one hit per resting tick');
  assert.ok(player.damage.every((value) => value >= 10 && value <= 20), `10-20, got ${player.damage}`);
});

test('a tile swap does nothing, and the tick the orb steps onto the player does not burn', (t) => {
  const { player, run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  // A swap: neither actor ends the tick on the other's tile.
  orb.npc.location = new Location(1819, 3110, 0);
  player.location = new Location(1820, 3110, 0);
  orb.nextStep = 1;
  run.waveTicks = 1;
  Hazards.tick(run);
  // The engine lands the orb on the player's tile during that tick; the next task phase sees them
  // together, but the tick just ended was the move, not a rest.
  orb.npc.location = new Location(1820, 3110, 0);
  run.waveTicks = 2;
  Hazards.tick(run);
  ticks(1);
  assert.equal(player.damage.length, 0, 'the arrival tick does not burn (all 29 live landings start after the arrival)');
  // The tick after that is a rest under the player, and it does.
  orb.nextStep = 5;
  run.waveTicks = 3;
  Hazards.tick(run);
  ticks(1);
  assert.equal(player.damage.length, 1);
});

test('stepping off before the orb moves dodges it', (t) => {
  const { player, run } = runWith({ solarflare: 1 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  // The orb arrives on the player's tile and the player is gone before it rests another tick:
  // live's three dodges never hurt.
  orb.npc.location = new Location(1819, 3110, 0);
  player.location = new Location(1820, 3110, 0);
  orb.nextStep = 1;
  run.waveTicks = 1;
  Hazards.tick(run);
  orb.npc.location = new Location(1820, 3110, 0);
  run.waveTicks = 2;
  Hazards.tick(run);
  // The player leaves during this tick; the orb steps off on the next.
  player.location = new Location(1820, 3111, 0);
  orb.nextStep = 3;
  run.waveTicks = 3;
  Hazards.tick(run);
  ticks(1);
  assert.equal(player.damage.length, 0, 'the player was gone when the orb stepped off (3 live dodges)');
});

test('tier III turns the protection prayer off on the step-off tick, with its line, a tick before the hit', (t) => {
  const { PrayerHandler } = PluginManager.getCoreApi();
  const { player, run } = runWith({ solarflare: 3 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  const turned = [];
  const real = PrayerHandler.deactivatePrayer;
  PrayerHandler.deactivatePrayer = (victim, id, audible) => { turned.push([id, audible]); victim.prayers[id] = false; };
  try {
    player.prayers[PrayerHandler.PROTECT_FROM_MELEE] = true;
    player.prayers[PrayerHandler.PIETY] = true;
    orb.npc.location = new Location(1820, 3110, 0);
    player.location = new Location(1820, 3110, 0);
    run.waveTicks = 1;
    Hazards.tick(run);
    // Capture (R9, four times): the varbit and the line land on the step-off tick,
    // silently (no prayer-off sound on the wire), and only the protection prayer goes.
    assert.deepEqual(turned, [[PrayerHandler.PROTECT_FROM_MELEE, false]], 'only the protection prayer, silently');
    assert.equal(player.prayers[PrayerHandler.PIETY], true, 'Piety stays on');
    assert.ok(player.messages.includes('@mes_hl_red@The Solar Flare disables your protection prayer!</col>'));
    assert.equal(player.damage.length, 0, 'the hit is a tick behind the prayer going off');
    ticks(1);
    assert.equal(player.damage.length, 1);
  } finally {
    PrayerHandler.deactivatePrayer = real;
  }
});

test('tier III: an orb kept after Sol\u2019s kill steps off the player without turning the protection prayer off', (t) => {
  // 231/911282 shows the kept orbs crawling after the kill but never on the player; ours keeps them harmless,
  // and the tier III prayer drain is the one step-off effect with no stage guard of its own.
  const { PrayerHandler } = PluginManager.getCoreApi();
  const { player, run } = runWith({ solarflare: 3 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  const turned = [];
  const real = PrayerHandler.deactivatePrayer;
  PrayerHandler.deactivatePrayer = (victim, id, audible) => { turned.push([id, audible]); victim.prayers[id] = false; };
  try {
    player.prayers[PrayerHandler.PROTECT_FROM_MELEE] = true;
    orb.npc.location = new Location(1820, 3110, 0);
    player.location = new Location(1820, 3110, 0);
    run.waveTicks = 1;
    run.stage = 'won';
    Hazards.tendKeptSolarflare(run);
    assert.deepEqual(turned, [], 'the protection prayer stays on');
    assert.equal(player.prayers[PrayerHandler.PROTECT_FROM_MELEE], true);
    assert.equal(player.messages.includes('@mes_hl_red@The Solar Flare disables your protection prayer!</col>'), false);
  } finally {
    PrayerHandler.deactivatePrayer = real;
  }
});

test('tier III says nothing when no protection prayer is on', (t) => {
  const { player, run } = runWith({ solarflare: 3 });
  t.after(() => run.end('left'));
  run.timer?.stop?.();
  Hazards.waveStarted(run);
  const orb = run.solarflare.orbs[0];
  orb.npc.location = new Location(1820, 3110, 0);
  player.location = new Location(1820, 3110, 0);
  run.waveTicks = 1;
  Hazards.tick(run);
  ticks(1);
  assert.equal(player.messages.includes('@mes_hl_red@The Solar Flare disables your protection prayer!</col>'), false,
    'capture: no line when nothing was on (8 of 12 tier III step-offs have none)');
  assert.equal(player.damage.length, 1, 'the damage still lands');
});

test('Minimus leaving lets go of the facing first, so the player is not turned south', (t) => {
  const { player, run } = runWith({}, 'FaceMinimus');
  t.after(() => run.end('left'));
  run.random = () => 0;
  run.tick();
  ticks(3);
  const minimus = run.minimus;
  assert.ok(minimus, 'Minimus is there');
  // Start-wave faces the player to him; the gateway's facing has no fallback angle, so the client
  // turns the player south the tick the NPC is gone unless the facing is released with him.
  let facing = minimus;
  player.getInteractingMobile = () => facing;
  player.setMobileInteraction = (mobile) => { facing = mobile; };
  run.removeMinimus();
  assert.equal(facing, null, 'the facing is released in the tick Minimus leaves');
  assert.equal(run.minimus, null);
  facing = {};
  run.removeMinimus();
  assert.notEqual(facing, null, 'someone else the player is facing is left alone');
});

test('the X is never refused: the client closes its own copy, and Minimus brings the screen back', (t) => {
  const { player, run } = runWith({}, 'XClose');
  t.after(() => run.end('left'));
  // After cancelling the modifier screen a click on Minimus did nothing. The
  // web client closes its copy of the screen on the X whatever the server answers, so refusing the
  // close left the server believing 865 was still open and the Start-wave click was swallowed.
  assert.equal((hooks.custom['interface:close'] ?? []).length, 0, 'the Arena plugin no longer intercepts the close');
  run.random = () => 0;
  run.tick();
  ticks(3);
  const start = hooks.npcs.Minimus['Start-wave'];
  if (player.getInterfaceId() !== 865) start({ player, npc: run.minimus });
  const scripts = player.scripts.length;
  // The server still believes the screen is open (the client closed its copy): the click re-sends it.
  start({ player, npc: run.minimus });
  assert.equal(player.getInterfaceId(), 865);
  assert.ok(player.scripts.length > scripts, 'Start-wave sends the screen again although 865 is "open"');
  run.stage = 'intermission';
  run.wave = 1;
  // The world-input refusal: dead for a walk click, but a potion drunk through the screen is
  // live input (four drinks close it: R1 t1066/t3208/t3513, R2 t585) - the inventory click
  // falls through to the ordinary close instead of being swallowed.
  player.interfaceId = 865;
  const worldHandlers = hooks.custom['player:world-input'] ?? [];
  const walk = { player, packet: { type: 'move' }, handled: false };
  for (const handler of worldHandlers) handler(walk);
  assert.equal(walk.handled, true, 'a walk through the screen is dead input');
  const drink = { player, packet: { type: 'inventory_action' }, handled: false };
  for (const handler of worldHandlers) handler(drink);
  assert.equal(drink.handled ?? false, false, 'a drink through the screen works, as live shows');
  // A click on Minimus through the screen is not dead either: live closes it and warns (rsprox.net 1156
  // t16666, t17860, t18186 - the tick after the screen opened - and rsprox.net 1234 t116), then the click
  // re-opens it. Ours lets the click run as the Start-wave it was.
  const onMinimus = { player, packet: { type: 'npc_option', index: run.minimus.getIndex(), clickType: 1 }, handled: false };
  for (const handler of worldHandlers) handler(onMinimus);
  assert.equal(onMinimus.handled ?? false, false, 'a click on Minimus is let through');
  run.minimus = null;
  const noMinimus = { player, packet: { type: 'npc_option', index: onMinimus.packet.index, clickType: 1 }, handled: false };
  for (const handler of worldHandlers) handler(noMinimus);
  assert.equal(noMinimus.handled, true, 'with no Minimus out, an NPC click is dead as before');
  run.wave = 0;
  const preWalk = { player, packet: { type: 'move' }, handled: false };
  for (const handler of worldHandlers) handler(preWalk);
  assert.equal(preWalk.handled ?? false, false, 'and before wave 1 a click away walks');
});

test("the engine's own venom roll never fires on a Colosseum attacker", () => {
  const handlers = hooks.custom['combat:npc-poison'] ?? [];
  assert.ok(handlers.length > 0, 'the Arena plugin blocks the auto-venom');
  const inside = { attacker: { __colosseumRun: {} }, handled: undefined };
  for (const handler of handlers) handler(inside);
  assert.equal(inside.handled, true,
    'the Manticore is venomous in the monster data, but live venoms only under Mantimayhem II');
  const outside = { attacker: {}, handled: undefined };
  for (const handler of handlers) handler(outside);
  assert.notEqual(outside.handled, true, 'outside the Colosseum the engine roll stands');
});

test('the collection log counts the chest when it is opened, one tick later - never at the wave end or on a take', (t) => {
  const obtains = () => hooks.emitted.filter(([name]) => name === 'collection-log:obtain');
  const baseline = obtains().length;
  const { player, run } = runWith({}, 'Counted');
  t.after(() => run.end('left'));
  run.completeWave();
  assert.equal(obtains().length - baseline, 0,
    'the wave end never counts it - Continue can still forfeit the chest');
  run.loot.rewards = [{ id: 28947, amount: 1 }, { id: 28942, amount: 1 }];
  run.finish();
  Rewards.openChest({ player });
  assert.equal(obtains().length - baseline, 0,
    'not on the tick the chest opens (237/1150 opens on t15012 and logs on t15013)');
  ticks(1);
  assert.deepEqual(obtains().slice(baseline).map(([, payload]) => [payload.itemId, payload.amount]),
    [[28947, 1], [28942, 1]],
    'one tick after the open the chest counts itself, in chest order (237/1150 t15013: quiver, Echo crystal)');
  Rewards.openChest({ player });
  ticks(1);
  assert.equal(obtains().length - baseline, 2, 'reopening the chest counts nothing again');
  player.getInventory = () => ({
    getAddableAmount: (item) => item.getAmount(),
    add: () => {}, refreshItems() {},
  });
  const buttonId = (864 << 16) | 17;
  const handler = hooks.buttons.find((entry) => entry.ids.includes(buttonId)).handler;
  handler({ player, buttonId, slot: 0, itemId: 28947, opId: 1 });
  handler({ player, buttonId, slot: 1, itemId: 28942, opId: 1 });
  assert.equal(obtains().length - baseline, 2,
    'a take counts nothing - the player still takes on t15014-15, after the log');
});

// ------------------------------------------------------------------ round-5 review pass

test("the spot waits out the spawn's attack delay: a line open only before it is not seen", (t) => {
  const { run } = runWith({});
  t.after(() => run.end('left'));
  // Live (20 of 33 first charges): the line is open on the spawn tick and the two after it and shut
  // on the spawn +3, and none of those charges then; R6 w2's opens again at the spawn +5 and
  // charges at the spawn +9. Every enemy waits 3 ticks after appearing (SPAWN_ATTACK_DELAY).
  const restore = patchManticoreCycle({ reach: () => ![3, 4].includes(run.waveTicks) });
  try {
    const npc = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3110 });
    ticks(4);
    assert.equal(npc.__manticore.seen, false, 'the line at the spawn and the two ticks after it does not count');
    ticks(1);
    assert.equal(npc.__manticore.spottedAt, 5, 'the first line after the delay is the spot');
    ticks(4);
    assert.equal(npc.__manticore.chargedAt, 9, 'R6 t791: the charge at the spawn +9');
  } finally {
    restore();
  }
});


// ------------------------------------------------------------------ the Manticore on the real engine

// A real player and a real Manticore in the private arena, ticked in the engine's own order (tasks,
// then NPC.process with its post-movement combat step). Pins that the spot and the volleys are the
// engine's attacks - canAttack/start reached through Combat.postMovementProcess - and not the plugin's.
test("the Manticore's spot and volleys are the engine's own attacks, after its step", async t => {
  const core = PluginManager.getCoreApi();
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  const { NpcCombatSounds } = require('../dist/game/definition/NpcCombatSounds');
  new NpcDefinitionLoader().load();
  const liveApi = PluginManager.createApi('native-colosseum-manticore');
  Shared.bind(liveApi);
  // The plugin's own provider, as register() wires it; removed again so no later test sees it.
  liveApi.registerNpcCombatMethodProvider([Waves.ids().manticore], Enemies.build().ManticoreMethod, { singleton: false });
  t.after(() => {
    PluginManager.npcCombatMethodProviders = PluginManager.npcCombatMethodProviders
      .filter((entry) => entry.pluginName !== 'native-colosseum-manticore');
    Shared.bind(fakeApi());
  });
  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('native-colosseum-manticore');
  player.setLocation(new Location(1826, 3104, 0));
  t.mock.method(player, 'onAdd', () => {});
  t.mock.method(player, 'onRemove', () => {});
  assert.equal(core.World.getPlayers().add(player), true);
  const run = new Run.ColosseumRun(player);
  run.area.add(player);
  run.stage = 'wave';
  run.reinforced = true;
  let manticore;
  t.after(() => {
    manticore?.getCombat().reset();
    run.end('logout');
    core.TaskManager.cancelTasks(run);
    if (manticore) core.TaskManager.cancelTasks(manticore);
    if (player.isRegistered()) core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
    core.World.refreshActiveRegions();
  });
  manticore = run.spawnEnemy({ id: Waves.ids().manticore, x: 1820, y: 3102 });
  assert.ok(manticore?.isRegistered());
  assert.equal(manticore.getPrivateArea(), run.area);
  const method = core.CombatFactory.getMethod(manticore);
  assert.equal(method.constructor.name, 'ManticoreMethod');
  const seen = [];
  t.mock.method(manticore, 'performAnimation', function (animation) { seen.push([run.waveTicks, animation.getId()]); });
  const sounds = [];
  t.mock.method(NpcCombatSounds, 'attack', () => sounds.push(run.waveTicks));
  const tick = () => {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    // The run's own repeating task, which this fixture does not schedule; submitted at the run's
    // start, it runs ahead of every task the Manticore submits later.
    run.tick();
    core.TaskManager.process();
    manticore.process();
  };
  assert.equal(core.CombatRange.canReach(manticore, method, player), true, 'in range and in the open');
  for (let i = 0; i < 3; i++) tick();
  assert.equal(manticore.__manticore.spottedAt, 3, 'the spot: the engine attack at the spawn +3');
  for (let i = 0; i < 4; i++) tick();
  assert.deepEqual(seen.filter(([, id]) => id === 10868).map(([at]) => at), [7], 'the charge at the spot +4');
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual(seen.filter(([, id]) => id === 10869).map(([at]) => at), [13],
    'the first throw at the spot +10, from the engine attack delay');
  assert.deepEqual(sounds, [13], 'the engine plays the throw sound with the volley, not the spot');
  // The player runs out of range before the next volley is due (13 + 10); the Manticore chases and
  // throws on the tick its step brings the player back in range - the step comes first, in the same
  // tick (live: 14 of 252 volleys leave on a tick the Manticore steps).
  for (let i = 0; i < 7; i++) tick();
  // Three steps out of range at the volley's due tick -3, so the third step lands on 23.
  player.setLocation(new Location(1821, 3122, 0));
  assert.equal(core.CombatRange.canReach(manticore, method, player), false, 'out of range');
  const steps = [];
  for (let i = 0; i < 12 && seen.filter(([, id]) => id === 10869).length < 2; i++) {
    const before = manticore.getLocation();
    tick();
    if (!manticore.getLocation().equals(before)) steps.push(run.waveTicks);
  }
  const throws = seen.filter(([, id]) => id === 10869).map(([at]) => at);
  assert.equal(throws.length, 2, 'the second volley went out');
  assert.ok(throws[1] >= 23, 'not before the engine attack delay');
  assert.equal(steps.at(-1), throws[1], 'the volley leaves on the tick of the step that brought it in range');
});

test('the arena lets only its own player fight the run, and never its scenery', (t) => {
  const { player, run } = runWith({}, 'OwnRun');
  t.after(() => run.end('left'));
  const stranger = fakePlayer('Stranger');
  const shaman = run.spawnEnemy({ id: Waves.ids().shaman, x: 1820, y: 3110 });
  assert.equal(run.area.canAttack(player, shaman), null, 'the owner fights the run\'s NPCs under the usual rules');
  assert.equal(run.area.canAttack(shaman, player), null);
  assert.equal(run.area.canAttack(stranger, shaman), false, 'another player cannot attack the run\'s NPC');
  assert.equal(run.area.canAttack(shaman, stranger), false, 'nor can it attack them');
  assert.equal(run.area.canAttack(player, stranger), null, 'two players: no opinion');
  run.sol = shaman;
  assert.equal(run.area.canAttack(player, shaman), false, 'the seated Sol Heredit is scenery');
  run.sol = null;
  run.minimus = shaman;
  assert.equal(run.area.canAttack(player, shaman), false, 'Minimus is scenery');
});

test("Raging Echoes' Echo Sol: the waves are skipped, the Echo fight lands, pools come every 3 ticks, and its kill goes to the chest", (t) => {
  hooks.echoCompleted = (request) => {
    hooks.echoRequest = request;
    request.completed = true;
    request.queueReward([{ itemId: 30369, amount: 1 }]);
  };
  t.after(() => { delete hooks.echoCompleted; delete hooks.echoRequest; });
  const player = fakePlayer('EchoRunner');
  const run = Run.start(player, { echoToken: 'echo-token' });
  t.after(() => run.end('left'));
  assert.deepEqual([run.wave, run.stage], [11, 'starting'], 'no waves, no modifiers, no Minimus: the boss fight is next');
  assert.deepEqual(run.loot.future.length > 0, true, "wave 12's loot is rolled and waiting");
  ticks(5);
  assert.equal(run.stage, 'sol', 'the fight begins as a confirmed wave 12 does');
  run.stage = 'sol-landing';
  Sol.land(run);
  assert.equal(run.stage, 'wave');
  assert.equal(run.solFight.echo, true);
  const configure = hooks.emitted.findLast(([name, payload]) => name === 'echo-boss:configure' && payload.player === player)[1];
  assert.deepEqual([configure.boss, configure.role, configure.token, configure.npc], ['sol-heredit', 'boss', 'echo-token', run.solFight.npc]);
  const sol = run.solFight.npc;
  sol.maxHp = sol.hp = 1725;
  ticks(10);
  assert.ok(run.sand.size > 0, 'molten pools from the start, as the enraged phase places them (every 3 ticks)');
  sol.hp = 0;
  sol.registered = false;
  run.tick();
  assert.equal(run.stage, 'won');
  assert.equal(hooks.echoRequest.boss, 'sol-heredit');
  assert.deepEqual(hooks.echoRequest.npcs, [sol]);
  assert.ok(run.loot.rewards.some((entry) => entry.id === 30369), 'the Echo equipment is in the chest');
  assert.ok(hooks.emitted.some(([name, payload]) => name === 'echo-boss:release' && payload.token === 'echo-token'));
  assert.equal(hooks.emitted.filter(([name, payload]) => name === 'colosseum:wave-completed' && payload.player === player).length, 0, 'an Echo run completes no wave');
  assert.equal(player.getAttribute(Sol.ATTR.KILLS) ?? 0, 0, "the normal Sol's kill count is left alone");
  assert.equal(run.glory, 0, 'no Glory');
});

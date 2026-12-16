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

const hooks = { objects: {}, npcs: {}, buttons: [], prompts: [], dialogues: [], variants: [], custom: {}, login: [], death: [], drops: [], attack: [], emitted: [] };
const spawned = [];
let nextIndex = 1;

function fakeNpc(id, x, y) {
  const npc = {
    id, index: nextIndex++, location: new Location(x, y, 0), hp: 10, registered: true, chats: [], anims: [], target: null,
    getId: () => id,
    getIndex: () => npc.index,
    getLocation: () => npc.location,
    getHitpoints: () => npc.hp,
    setHitpoints(value) { npc.hp = value; },
    isRegistered: () => npc.registered,
    isPlayer: () => false,
    isNpc: () => true,
    getAsNpc: () => npc,
    setArea() {},
    forceChat(text) { npc.chats.push(text); },
    performAnimation(animation) { npc.anims.push(animation.getId?.() ?? animation.id); },
    performGraphic() {},
    slots: new Map(),
    performGraphicInSlot(slot, graphic) {
      if (graphic) npc.slots.set(slot, graphic.getId?.() ?? graphic.id);
      else npc.slots.delete(slot);
    },
    delay: 0,
    maxHp: 10,
    getMaxHitpoints: () => npc.maxHp,
    getCurrentMaxHit: () => 0,
    getSize: () => 1,
    getPrivateArea: () => null,
    flags: new Set(),
    moved: false,
    steps: 1,
    preserved: 0,
    setFlag(flag) { npc.flags.add(flag); },
    setMovementSteps(steps) { npc.steps = steps; },
    getMovementQueue: () => ({ didMoveThisCycle: () => npc.moved }),
    timers: new Map(),
    getTimers: () => ({ registers: (key, ticks) => npc.timers.set(key, ticks) }),
    getCombat: () => ({
      attack(target) { npc.target = target; },
      getTarget: () => npc.target,
      setAttackDelay(t) { npc.delay = t; },
      preserveMovementForTicks(t) { npc.preserved = t; },
    }),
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
    registerNpcCombatMethodProvider: () => {},
    onInterfaceActionButton: (ids, handler) => hooks.buttons.push({ ids: [].concat(ids), handler }),
    onNpcDialogueVariant: (handler) => hooks.variants.push(handler),
    onCustomEvent: (name, handler) => (hooks.custom[name] ??= []).push(handler),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onPlayerDeath: (handler) => hooks.death.push(handler),
    onPlayerDeathItemDrop: (handler) => hooks.drops.push(handler),
    onCanAttack: (handler) => hooks.attack.push(handler),
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    emitCustomEvent: (name, payload) => {
      hooks.emitted.push([name, payload]);
      if (name === 'npc-dialogue:start') {
        hooks.dialogues.push(payload.variant);
        payload.handled = true;
      }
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
      }),
      getPoisonImmunityTimer: () => ({ finished: () => true }),
      getPoisonClock: () => ({ finished: () => true, isVenomImmune: () => false, clearCounter() {} }),
      getCastSpell: () => null,
      getAutocastSpell: () => null,
    }),
    showHitsplat: (damage, splat) => p.splats.push([damage, splat.mine]),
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
    isRegistered: () => true,
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    anims: [],
    performAnimation(animation) { p.anims.push(animation.getId?.() ?? animation.id); },
    getArea: () => p.area,
    setArea(area) { p.area = area; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInterfaceId: () => p.interfaceId ?? -1,
    getEnteredAmountAction: () => p.amountAction,
    setEnteredAmountAction: (action) => { p.amountAction = action; },
    sendMessage: (message) => p.messages.push(message),
    // A chain stays the manager's (its owner) until it ends; its box shows until something closes it.
    getDialogueManager: () => ({
      startDialogues: (chain, owner) => { p.statements.push(chain); p.dialogueOwner = owner; p.chatbox = 231; },
      getOwner: () => p.dialogueOwner,
    }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); return sender; },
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
        sendQuickPrayersState: (open) => sender.sendVarbit(4103, Number(open)),
        sendJingle: (...args) => { p.jingles.push(args); return sender; },
        sendEnterAmountPrompt: (text) => { p.amountPrompt = text; return sender; },
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceScript: (id, args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceFlagsRange: (...args) => { p.flags.push(args); return sender; },
        sendGraphic: (graphic, tile) => {
          p.graphics.push([graphic.getId(), tile.getX(), tile.getY()]);
          return sender;
        },
        sendProjectile: () => sender,
        sendPoisonType: () => sender,
        sendInventory: (id, capacity, items) => { p.inventories[id] = items.map(({ id: item, amount }) => [item, amount]); return sender; },
        sendString: (text, uid) => { p.texts[uid] = text; return sender; },
        sendObjectAnimation: () => sender,
        getChatboxGroupId: () => p.chatbox ?? -1,
      };
      return sender;
    },
    varbits,
  };
  return p;
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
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
  Rewards(api);
  Sol(api);
});

beforeEach(() => {
  hooks.prompts.length = 0;
  hooks.dialogues.length = 0;
});

// ------------------------------------------------------------------ waves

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
  assert.deepEqual(walked, [[player, 1824, 3104]], 'capture: then walks up to a tile short of Minimus');
  assert.deepEqual(run.minimus.chats, ['A Rookie approaches!']);
  ticks(2);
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
  assert.ok(player.messages.includes('<col=ef1020>Wave: 1</col>'));
  assert.equal(run.npcs.size, 4);
  assert.equal(player.varbits.get(Shared.VARBIT.HIGHEST_WAVE), 1);
  for (const npc of run.npcs) assert.equal(npc.target, player, 'they come for the player');

  for (const npc of run.npcs) npc.hp = 0;
  ticks(1);
  assert.equal(run.wave, 1);
  assert.equal(run.stage, 'intermission');
  assert.match(player.messages.at(-1), /^Wave 1 completed! Duration: /);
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

test('Start-wave before wave 1 keeps prayers on and sets busy one tick after opening', (t) => {
  const player = fakePlayer('First offer');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  const magic = PluginManager.getCoreApi().PrayerHandler.PROTECT_FROM_MAGIC;
  player.prayers[magic] = true;
  player.getPacketSender().sendVarbit(4116, 1).sendQuickPrayersState(true);
  player.getQuickPrayers().setEnabled(true);
  const start = hooks.npcs.Minimus['Start-wave'];
  start({ player, npc: run.minimus });
  const offer = player.scripts.at(-1);
  assert.equal(player.getInterfaceId(), 865);
  assert.equal(player.varbits.get(12393) ?? 0, 0, '237/1150 t27298: busy is not set yet');
  ticks(1);
  assert.equal(player.prayers[magic], true, '237/1150 t27297–27299: prayer stays on');
  assert.equal(player.varbits.get(4103), 1);
  assert.equal(player.varbits.get(12393), 1, 'busy at +1');
  const messages = player.messages.length;
  player.getPacketSender().sendInterfaceRemoval();
  assert.equal(player.varbits.get(12393), 0);
  start({ player, npc: run.minimus });
  assert.deepEqual(player.scripts.at(-1), offer);
  assert.equal(player.messages.length, messages, '237/1150 t32509-32517: no warning before wave 1');
  ticks(1);
  run.selectModifier(1);
  assert.equal(run.confirm(), true);
  assert.equal(player.varbits.get(12393), 0, '237/1150 t12203: Confirm clears busy immediately');
  assert.equal(player.getInterfaceId(), -1);
  assert.equal(run.minimus?.getId() ?? null, null);
});

test('automatic intermission turns off active prayers and quick prayers on the return tick', (t) => {
  const { player, run } = runWith({}, 'Prayers');
  t.after(() => run.end('left'));
  const magic = PluginManager.getCoreApi().PrayerHandler.PROTECT_FROM_MAGIC;
  player.prayers[magic] = true;
  player.getPacketSender().sendVarbit(4116, 1).sendVarbit(4101, 1 << 12).sendQuickPrayersState(true);
  player.getQuickPrayers().setEnabled(true);
  run.tick();
  assert.equal(run.wave, 1);
  ticks(2);
  assert.equal(player.prayers[magic], true);
  assert.equal(player.varbits.get(4103), 1);
  ticks(1);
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
  const start = hooks.npcs.Minimus['Start-wave'];
  start({ player, npc: run.minimus });
  for (const key of [4, 3, 3]) {
    const offer = player.scripts.at(-1).slice(2, 5);
    assert.ok(offer.includes(key), `key ${key} is offered`);
    run.selectModifier(offer.indexOf(key) + 1);
    assert.equal(run.confirm(), true);
    ticks(5);
    assert.equal(run.stage, 'wave');
    for (const npc of run.npcs) npc.hp = 0;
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

test('reopening a between-wave offer sends the retail choice warning', {
  skip: 'The retail system message is omitted from this change.',
}, () => {});

test('reinforcements come through the nearest gate after 40 seconds', () => {
  const player = fakePlayer('Slow');
  const run = Run.start(player);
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
  assert.equal(jaguar.getLocation().getY(), 3092, 'inside the south gate, nearer the player');
  assert.ok(jaguar.getLocation().getX() >= 1823 && jaguar.getLocation().getX() <= 1825, 'on one of the three tiles inside it');
  run.end('left');
});

// Live (61 Jaguars, shamans and Minotaurs in 12 recordings): x 1823-1825 at y 3120 or 3092, north from y 3106.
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
  assert.deepEqual([E.minotaur.max, E.minotaur.hitDelay], [74, 2]);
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
  ticks(3);
  assert.equal(damage.length, 1, 'still on the tile');
  assert.ok(damage[0] >= 0 && damage[0] <= 40);
  for (let i = 0; i < 5; i++) method.start(npc, target);
  target.location = new Location(1821, 3100, 0);
  ticks(3);
  assert.equal(damage.length, 1, 'moved off the tile');
});

test('the Manticore throws magic and ranged in either order, then melee, a tick apart from the sixth tick', () => {
  const { ManticoreMethod } = Enemies.build();
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const method = new ManticoreMethod();
    const thrown = [];
    method.throwOrb = (npc, target, style) => thrown.push([style, ticksNow]);
    let ticksNow = 0;
    const npc = fakeNpc(Waves.ids().manticore, 1820, 3110);
    method.start(npc, fakePlayer());
    assert.ok(npc.anims.includes(10868), 'charge');
    for (; ticksNow < 9; ticksNow++) ticks(1);
    assert.deepEqual(thrown.map(([, t]) => t), [5, 6, 7], 'ticks 6, 7 and 8');
    assert.equal(thrown[2][0], 'MELEE');
    seen.add(thrown.slice(0, 2).map(([style]) => style).join('-'));
    assert.deepEqual(method.hits(), [], 'the orbs carry the hits');
  }
  assert.deepEqual([...seen].sort(), ['MAGIC-RANGED', 'RANGED-MAGIC']);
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
  const event = { player, npc: run.minimus, range: 1 };
  hooks.npcRoute[0](event);
  assert.ok(event.range >= 30);
  const other = { player, npc: fakeNpc(1, 0, 0), range: 1 };
  hooks.npcRoute[0](other);
  assert.equal(other.range, 1, 'other NPCs are walked to as usual');
  run.end('left');
});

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
  const { player, run } = runWith({ blasphemy: 2, doom: 3 });
  run.hurt(10);
  assert.equal(player.varbits.get('varp4134'), 10, 'damage this wave');
  assert.equal(player.skills.getCurrentLevel(Skill.PRAYER), 99 - 4, '40% of 10');
  for (let i = 0; i < 3; i++) run.hurt(5);
  assert.deepEqual(player.splats.map(([stacks, splat]) => [stacks, splat]), [[1, 73], [2, 73], [3, 73], [4, 73]]);
  assert.equal(player.damage.length, 4);
  run.hurt(1);
  assert.equal(player.damage.at(-1), player.getHitpoints(), 'the fifth stack kills at Doom III');
  hooks.emitted.length = 0;
  run.completeWave();
  assert.equal(run.doomStacks, 0, 'stacks clear with the wave');
  const waves = hooks.emitted.filter(([name]) => name === 'colosseum:wave-completed');
  assert.equal(waves.length, 1, 'colosseum:wave-completed, once (a league\'s Colosseum wave tasks)');
  assert.equal(waves[0][1].player, player);
  assert.equal(waves[0][1].wave, run.wave, 'the wave just cleared (completeWave counts it first)');
  run.end('left');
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
    const path = Hazards.ring(pillar);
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

test('hazards never hold a wave open: bees and the orb go when it is cleared', () => {
  const { run } = runWith({ bees: 2, solarflare: 1 });
  Hazards.waveStarted(run);
  assert.equal(run.hazards.size, 3);
  assert.deepEqual([...run.hazards].map((npc) => npc.getId()).sort(), [12823, 12823, 12826]);
  run.tick();
  assert.equal(run.stage, 'intermission', 'no enemies left: the wave is done');
  assert.ok([...run.hazards].length === 0 && spawned.filter((npc) => npc.getId() === 12823).every((npc) => !npc.registered));
  run.end('left');
});

test('a swarm under the player stings every tick, and a killed one comes back after 30 seconds', () => {
  const { player, run } = runWith({ bees: 1 });
  Hazards.waveStarted(run);
  const [bee] = run.bees;
  const spawnedAt = [bee.npc.location.getX(), bee.npc.location.getY()];
  assert.ok(spawnedAt[0] >= 1818 && spawnedAt[0] <= 1832 && spawnedAt[1] >= 3100 && spawnedAt[1] <= 3114, `in the middle square: ${spawnedAt}`);
  assert.ok(bee.npc.anims.includes(10821), 'its spawn animation');
  bee.npc.location = new Location(player.location.getX() - 1, player.location.getY(), 0);
  bee.npc.getSize = () => 2;
  run.waveTicks = 1;
  Hazards.tick(run);
  assert.equal(player.damage.length, 1);
  assert.ok(player.damage[0] >= 1 && player.damage[0] <= 10);
  assert.ok(bee.npc.anims.includes(10823), 'stinging');
  bee.npc.hp = 0;
  Hazards.tick(run);
  assert.equal(bee.npc, null);
  run.waveTicks += 49;
  Hazards.tick(run);
  assert.equal(bee.npc, null);
  run.waveTicks += 1;
  Hazards.tick(run);
  assert.ok(bee.npc, 'back after 50 ticks');
  assert.deepEqual([bee.npc.location.getX(), bee.npc.location.getY()], spawnedAt, 'on its own spawn tile');
  run.end('left');
});

test('a swarm steps towards the player every 2 ticks, from the tick after it appears (live)', () => {
  const { PathFinder } = PluginManager.getCoreApi();
  const original = PathFinder.calculateWalkRoute;
  const steps = [];
  PathFinder.calculateWalkRoute = (npc, x, y) => { steps.push([run.waveTicks, x, y]); npc.location = new Location(x, y, 0); };
  const { player, run } = runWith({ bees: 1 });
  try {
    player.location = new Location(1810, 3090, 0);
    run.waveTicks = 0;
    Hazards.waveStarted(run);
    const [bee] = run.bees;
    bee.npc.getSize = () => 2;
    for (let tick = 1; tick <= 7; tick++) {
      run.waveTicks = tick;
      Hazards.tick(run);
    }
    assert.deepEqual(steps.map(([tick]) => tick), [1, 3, 5, 7]);
  } finally {
    PathFinder.calculateWalkRoute = original;
    run.end('left');
  }
});

test('Reentry leaves molten sand; from II it stays for the run', () => {
  const { player, run } = runWith({ reentry: 3 });
  const tile = { x: 1824, y: 3105 };
  Hazards.javelinLanded(run, tile);
  assert.deepEqual([...run.sand.keys()], ['1824,3105', '1823,3104', '1822,3104']);
  player.location = new Location(1823, 3104, 0);
  run.waveTicks = 2;
  Hazards.tick(run);
  assert.equal(player.damage.length, 1);
  run.completeWave();
  assert.equal(run.sand.size, 3, 'permanent');
  run.end('left');
  assert.equal(run.sand.size, 0);

  const first = runWith({ reentry: 1 }, 'Tier one');
  Hazards.javelinLanded(first.run, tile);
  assert.equal(first.run.sand.size, 1);
  first.run.completeWave();
  assert.equal(first.run.sand.size, 0, 'gone with the wave');
  first.run.end('left');
});

test('Volatility: a dead enemy explodes one tile past its size', () => {
  const { player, run } = runWith({ volatility: 1 });
  const npc = fakeNpc(Waves.ids().berserker, 1820, 3100);
  player.location = new Location(1821, 3101, 0);
  Hazards.enemyDied(run, npc, 'berserker');
  ticks(2);
  assert.equal(player.damage.length, 1, 'caught in it');
  player.location = new Location(1822, 3100, 0);
  Hazards.enemyDied(run, npc, 'berserker');
  ticks(2);
  assert.equal(player.damage.length, 1, 'two tiles away is clear at tier I');
  run.end('left');
});

test('Totemic: a wounded enemy gets a totem to its south-west that heals 30% at a time', () => {
  const { run } = runWith({ totemic: 1 });
  const enemy = fakeNpc(Waves.ids().javelin, 1825, 3110);
  enemy.maxHp = 100;
  enemy.hp = 50;
  run.npcs.add(enemy);
  run.waveTicks = 10;
  Hazards.tick(run);
  const record = run.totems.get(enemy);
  assert.ok(record?.totem);
  assert.deepEqual([record.totem.location.getX(), record.totem.location.getY()], [1824, 3109]);
  run.waveTicks = 16;
  Hazards.tick(run);
  assert.ok(!record.totem.anims.includes(10828), 'nothing yet 6 ticks in');
  run.waveTicks = 17;
  Hazards.tick(run);
  assert.ok(record.totem.anims.includes(10828), 'the first heal is cast 7 ticks after it appears (live)');
  ticks(5);
  assert.equal(enemy.hp, 50, 'in flight');
  ticks(1);
  assert.equal(enemy.hp, 80, 'it lands 6 ticks after the cast');
  enemy.hp = 0;
  run.tick();
  assert.equal(record.totem.registered, false, 'the totem goes with its enemy');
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

test('Sol shows his own health bar two ticks after landing and keeps it on his hitpoints', () => {
  const { player, run, sol } = solRun('SolHud');
  try {
    ticks(1);
    assert.deepEqual(hudEvents(player), [], '237/1150 ticks 14765–14766: no bar on landing or the next tick');
    ticks(1);
    assert.deepEqual(hudEvents(player), [
      ['boss-hud:show', { player, npcId: Sol.SOL, current: 1500, maximum: 1500, fadeIn: false }],
    ], '237/1150 tick 14767: Sol shows at full health in boss mode');

    for (const current of [1474, 1468]) {
      sol.setHitpoints(current);
      for (const onDamage of hooks.custom['combat:damage-applied']) onDamage({ target: sol });
    }
    assert.deepEqual(hudEvents(player).slice(1), [
      ['boss-hud:update', { player, current: 1474 }],
      ['boss-hud:update', { player, current: 1468 }],
    ], '237/1150 tick 14777: two hits in one tick each update the bar');

    sol.setHitpoints(1500);
    ticks(1);
    assert.deepEqual(hudEvents(player).at(-1), ['boss-hud:update', { player, current: 1500 }], 'the bar also follows healing');
    ticks(1);
    assert.equal(hudEvents(player).length, 4, 'unchanged HP sends no redundant update');
  } finally {
    run.end('left');
  }
});

test('Sol refreshes his health bar after a phase change and keeps it through the end of the fight', () => {
  const { player, run, sol } = solRun('SolHudTimings');
  const fades = () => hudEvents(player).filter(([name]) => name === 'boss-hud:fade').map(([, payload]) => payload.fadeIn);
  const hides = () => hudEvents(player).filter(([name]) => name === 'boss-hud:hide');
  try {
    ticks(2);
    sol.setHitpoints(1350);
    ticks(1);
    assert.deepEqual(fades(), [], 'the phase line comes first');
    for (let count = 1; count <= 5; count++) {
      ticks(1);
      assert.deepEqual(fades(), Array(count).fill(true), '237/1150 ticks 14798–14802: refresh each tick');
    }
    ticks(1);
    assert.equal(fades().length, 5, 'the phase refresh is over');

    sol.setHitpoints(0);
    ticks(1);
    assert.equal(run.stage, 'won');
    assert.deepEqual(hudEvents(player).at(-1), ['boss-hud:update', { player, current: 0 }], 'zero HP on the kill tick');
    for (let count = 1; count <= 8; count++) {
      ticks(1);
      assert.equal(fades().length, 5 + count, '237/1150 ticks 14992–14999: refresh after the kill');
    }
    ticks(4);
    assert.equal(fades().length, 13, 'no more refreshes');
    assert.deepEqual(hides(), [], 'no fade-out by kill +12');
    ticks(1);
    assert.deepEqual(hides(), [
      ['boss-hud:hide', { player, clearContainer: true }],
    ], '237/1150 ticks 15004 and 15008: fade at +13 and empty the container when the bar clears');
  } finally {
    run.end('left');
  }
});

test('Sol drops the health bar on player death and never opens it after a player leaves', () => {
  const { player, run } = solRun('SolHudDeath');
  try {
    ticks(2);
    assert.equal(hudEvents(player).at(-1)?.[0], 'boss-hud:show', 'the player has a bar to hide');
    Arena.dyingInRun({ player });
    assert.deepEqual(hudEvents(player).at(-1), ['boss-hud:hide', { player, fade: false, afterTicks: 0 }]);
    run.end('death');
    ticks(17);
    assert.equal(hudEvents(player).length, 2, 'clearing the run does not hide the bar a second time');
  } finally {
    run.end('left');
  }

  const early = solRun('SolHudEarlyLeave');
  early.run.end('teleported');
  ticks(2);
  assert.deepEqual(hudEvents(early.player), [], 'a delayed show cannot survive the end of the run');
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

// Live (rsprox.net 1150, 237): the greeting closes with no continue clicked and he jumps the next tick.
// A prayer click (closeChatForPlayerAction) closes the box but leaves the chain the manager's.
test('wave 12: Sol jumps once his greeting box is closed, though its chain never finished', (t) => {
  const player = fakePlayer('Flicker');
  const run = Run.start(player);
  t.after(() => run.end('left'));
  run.removeMinimus();
  run.wave = 11;
  run.loot.future = Loot.roll(12, player);
  run.stage = 'starting';
  run.startWave();
  assert.equal(run.stage, 'sol');
  ticks(3);
  assert.equal(run.stage, 'sol', 'he waits while the greeting shows');
  player.chatbox = -1;
  ticks(1);
  assert.equal(run.stage, 'sol-landing', 'the box gone: he jumps');
  assert.ok(player.messages.includes('Sol Heredit jumps down from his seat...'));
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
  assert.equal(player.statements.length, 1);
  run.stage = 'sol-landing';
  run.modifiers.add(Modifiers.byId('solarflare').key);
  Sol.land(run);
  assert.equal(run.stage, 'wave');
  assert.equal(run.sol, null, 'the seated Sol is gone');
  const sol = run.solFight.npc;
  assert.equal(sol.getId(), Sol.SOL);
  assert.deepEqual(sol.chats, ["Let's start by testing your footwork."]);
  assert.ok(run.barricade.length > 40);
  assert.ok(run.npcs.has(sol));
  const orb = run.solarflare.npc;
  assert.equal(orb.isRegistered(), true);
  sol.hp = 0;
  run.tick();
  assert.equal(run.stage, 'won');
  const completed = hooks.emitted.filter(([name, payload]) =>
    name === 'colosseum:wave-completed' && payload.player === player);
  assert.equal(completed.length, 1, 'wave completion event is emitted on the kill tick');
  assert.equal(completed[0][1].wave, 12);
  assert.equal(orb.isRegistered(), false, '237/1150 t25440: orb goes on the kill tick');
  assert.equal(player.getAttribute(Sol.ATTR.KILLS), 1);
  assert.equal(player.getAttribute(Scoreboard.ATTR.BEST), run.totalTicks, "the run's time is the scoreboard's best");
  ticks(7);
  assert.equal(run.minimus?.getId() ?? null, null, '237/1150 t25447: no Minimus through +7');
  assert.equal(run.chest?.getId() ?? null, null);
  assert.deepEqual(player.jingles, []);
  ticks(1);
  assert.deepEqual(player.jingles, [[305, 0]], '237/1150 t25448: jingle at +8');
  assert.deepEqual([run.minimus.location.getX(), run.minimus.location.getY(), run.minimus.face],
    [1830, 3103, 3], 'Minimus appears at +8 facing west');
  assert.equal(run.chest?.getId() ?? null, null);
  ticks(1);
  assert.equal(run.stage, 'finished');
  assert.deepEqual(
    [run.chest.getId(), run.chest.getLocation().getX(), run.chest.getLocation().getY(), run.chest.getType(), run.chest.getFace()],
    [50741, 1829, 3105, 10, 1], '237/1150 t25449: the rewards chest at +9');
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
  const orb = run.solarflare.npc;
  assert.equal(orb.isRegistered(), true);
  // The body in the capture is five tiles wide, with its origin at the south-west corner.
  sol.location = new Location(1822, 3106, 0);
  sol.getSize = () => 5;
  sol.hp = 0;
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
  assert.deepEqual([gib.location.getX(), gib.location.getY()], [1822, 3106]);
  assert.equal(run.npcs.has(gib), false, 'the gib is not an enemy');
  assert.deepEqual(player.graphics.filter(([id]) => id === 2724), [[2724, 1824, 3108]]);
  assert.equal(run.minimus?.getId() ?? null, null);
  ticks(1);
  assert.deepEqual(player.jingles, [[305, 0]], '237/1150 t15001: jingle at +10');
  assert.equal(run.minimus?.getId(), 12808);
  assert.equal(run.chest?.getId() ?? null, null);
  assert.equal(orb.isRegistered(), true);
  ticks(1);
  assert.equal(run.chest?.getId(), 50741, '237/1150 t15002: chest at +11');
  assert.equal(orb.isRegistered(), false, 'orb removed with the chest');
  assert.equal(gib.isRegistered(), true);
  ticks(1);
  assert.equal(gib.isRegistered(), false, '237/1150 t15003: gib removed at +12');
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

// Live (rsprox.net 1150, 1156, 1239, 1247, 4119, 4143): the smoke and the damage come 3 ticks after the
// Spear or Shield swing, together (490 of 490 smokes; e.g. 4143, swing t652, smoke t655). Was 2.
test("Sol's Spear and Shield land 3 ticks after the swing, smoke and damage together, nothing at 2", () => {
  const smokes = new Set([2669, 2670, 2671, 2672]);
  for (const style of ['spear', 'shield']) {
    const { run, fight, sol, player } = solRun(`Swing${style}`);
    const at = { x: sol.location.getX(), y: sol.location.getY() };
    // A tile the swing covers: the middle of his 5x5 is in Spear's, and Shield's first tile is in its own.
    const tile = style === 'spear' ? { x: at.x + 2, y: at.y + 2 } : Patterns.shield(at, false)[0];
    player.location = new Location(tile.x, tile.y, 0);
    player.graphics.length = 0;
    fight.forced = style;
    Sol.attack(sol);
    ticks(2);
    assert.equal(player.graphics.filter(([id]) => smokes.has(id)).length, 0, `${style}: no smoke 2 ticks after the swing`);
    assert.equal(player.damage.length, 0, `${style}: no damage 2 ticks after the swing`);
    ticks(1);
    assert.ok(player.graphics.some(([id]) => smokes.has(id)), `${style}: the smoke 3 ticks after the swing`);
    assert.equal(player.damage.length, 1, `${style}: the damage with it`);
    assert.ok(player.damage[0] >= 1 && player.damage[0] <= 44);
    assert.equal(player.pendingHits.at(-1).getAttacker(), sol, 'his own hit');
    run.end('left');
  }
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

test('a phase change: his line, beams that leave sand, a crystal, and a Spear next', () => {
  const { run, fight, sol, player } = solRun();
  sol.hp = 1300;
  run.waveTicks = 1;
  Sol.tick(run);
  assert.equal(fight.phase, 1);
  assert.equal(sol.chats.at(-1), 'Not bad. Let\'s try something else...');
  assert.equal(fight.crystals.length, 1);
  assert.equal(fight.forced, 'spear');
  assert.equal(run.sand.size, 0);
  ticks(2);
  assert.equal(run.sand.size, 6, 'six pools, one on the player');
  assert.ok(run.sand.has(`${player.location.getX()},${player.location.getY()}`));
  sol.hp = 100;
  Sol.tick(run);
  assert.equal(fight.phase, 5, 'straight to enraged');
  assert.equal(fight.crystals.length, 4, 'one per phase up to four');
  run.end('left');
});

// Live (132 crystals, 119 beams in six recordings): the first three tiles of each edge; every crystal
// charges at once and fires 4 ticks later; the next charge 25-35 ticks after the fire; on his death
// tick their despawn, and gone the tick after.
test('the crystals: spawn tiles, all charging together, firing 4 ticks later, and their despawn on his death', () => {
  const { run, fight, sol } = solRun();
  const seen = [new Set(), new Set(), new Set(), new Set()];
  for (const r of [0, 0.5, 0.99]) {
    const { run: each, fight: f, sol: s } = solRun(`Crystal${r}`);
    each.random = () => r;
    s.hp = 100;
    each.waveTicks = 1;
    Sol.tick(each);
    f.crystals.forEach(({ npc }, i) => seen[i].add(`${npc.location.getX()},${npc.location.getY()}`));
    each.end('left');
  }
  assert.deepEqual(seen.map((tiles) => [...tiles].sort()), [
    ['1819,3113', '1820,3113', '1821,3113'], ['1831,3101', '1831,3102', '1831,3103'],
    ['1819,3100', '1820,3100', '1821,3100'], ['1818,3101', '1818,3102', '1818,3103'],
  ]);

  sol.hp = 1300;
  run.waveTicks = 1;
  Sol.tick(run);
  sol.hp = 1100;
  Sol.tick(run);
  assert.equal(fight.crystals.length, 2);
  fight.laserCooldown = 1;
  Sol.tick(run);
  for (const { npc } of fight.crystals) assert.ok(npc.anims.includes(10801), 'all charge together');
  assert.ok(fight.laserCooldown >= 4 + 25 && fight.laserCooldown <= 4 + 35, `next charge 25-35 after the fire: ${fight.laserCooldown}`);
  ticks(3);
  assert.ok(fight.crystals.every(({ npc }) => !npc.anims.includes(10802)), 'not yet');
  ticks(1);
  assert.ok(fight.crystals.every(({ npc }) => npc.anims.includes(10802)), 'fired 4 ticks after the charge');

  const crystals = fight.crystals.map(({ npc }) => npc);
  sol.hp = 0;
  run.tick();
  assert.ok(crystals.every((npc) => npc.anims.includes(10800) && npc.registered), 'their despawn on his death tick');
  ticks(1);
  assert.ok(crystals.every((npc) => !npc.registered), 'gone the tick after');
  run.end('left');
});

test('the triple attack: Protect from Melee too early is turned off and the blow lands', () => {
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
    ticks(2);
    player.prayers[melee] = true;
    ticks(1);
    assert.equal(player.damage.length, 0, 'prayed on the tick: blocked');
    assert.equal(fight.achievements.perfectFootwork, true, 'a blocked hit does not fail the task');
    ticks(1);
    assert.equal(player.prayers[melee], false, 'still on before the next one: turned off');
    assert.ok(player.messages.includes("Sol Heredit doesn't take kindly to your eager prayer."));
    ticks(2);
    assert.deepEqual(player.damage, [25], 'the second blow lands');
    assert.equal(player.pendingHits.at(-1).getAttacker(), sol, "his hit on the player (Thorns and reflect answer it)");
    assert.equal(fight.achievements.perfectFootwork, false, 'damage from Sol fails the task');
    run.end('left');
  } finally {
    PrayerHandler.deactivatePrayer = original;
  }
});

test('the grapple: defending in time blocks it, on the last tick it is a perfect parry', (t) => {
  const { Equipment, World } = PluginManager.getCoreApi();
  // A game tick: the cycle moves on, then its tasks run; clicks (Sol.defend) come after them, as in World.process.
  const step = (count = 1) => { for (let i = 0; i < count; i++) { World.processCycle++; TaskManager.process(); } };
  const landed = (hit) => { for (const handler of hooks.hitResolved) handler({ attacker: hit.getAttacker(), target: player, hit }); };
  const { run, fight, sol, player } = solRun();
  fight.phase = 2;

  // Defended on the click (live: +3 with the parry animation), the item staying on.
  fight.forced = 'grapple';
  Sol.attack(sol);
  let grip = fight.grapple;
  assert.match(sol.chats.at(-1), /^<col=ff0000>I'LL [A-Z ]+<col=ffffff>[A-Z]+<col=FF0000>( OFF)?!$/, 'live\'s colours');
  step(3);
  const early = { player, slot: grip.slot, allow: null };
  Sol.defend(early);
  assert.equal(early.allow, false, 'the item stays on');
  assert.match(player.messages.at(-1), /^<col=229628>You successfully defend your [A-Z][a-z]+ from Sol Heredit's grapple!<\/col>$/);
  assert.ok(player.anims.includes(4177), 'the parry animation');
  step(2);
  assert.equal(player.damage.length, 0);

  // A wrong slot, then the right one on the 4th tick, as the grab lands: a perfect parry.
  fight.forced = 'grapple';
  Sol.attack(sol);
  grip = fight.grapple;
  const wrong = grip.slot === Equipment.BODY_SLOT ? Equipment.LEG_SLOT : Equipment.BODY_SLOT;
  step(1);
  Sol.defend({ player, slot: wrong, allow: null });
  assert.equal(player.messages.at(-1), '<col=ff3045>You defended the wrong body part!</col>');
  step(3);
  assert.equal(player.pendingHits?.length, 1, 'the grab is queued on the 4th tick');
  Sol.defend({ player, slot: grip.slot, allow: null });
  assert.equal(player.messages.at(-1), "<col=229628>You perfectly parry Sol Heredit's grapple!", 'a wrong click does not lock it');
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

  // Undefended: his hit on the 4th tick, its line once it lands, and the item torn off (the Wiki; the
  // Leagues VI recordings show it staying worn, an unexplained contradiction kept as the Wiki has it).
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  const unequipped = [];
  t.mock.method(EquipPacketListener, 'unequip', (who, slot) => { unequipped.push(slot); who.equipment[slot] = null; return true; });
  fight.forced = 'grapple';
  Sol.attack(sol);
  grip = fight.grapple;
  player.equipment[grip.slot] = { getId: () => 4722, getDefinition: () => ({ getName: () => "Torag's platelegs 100" }) };
  step(4);
  assert.deepEqual(unequipped, [], 'nothing comes off before it lands');
  const grab = player.pendingHits.at(-1);
  assert.equal(grab.getAttacker(), sol);
  assert.ok(player.damage.at(-1) >= 20 && player.damage.at(-1) <= 45);
  assert.equal(fight.achievements.perfectFootwork, true, 'not before it lands');
  landed(grab);
  assert.equal(player.messages.at(-1), "<col=ff3045>Sol Heredit grabs hold of your <col=00e6e6>Torag's platelegs 100</col> <col=ff3045>and deals massive damage!</col>");
  assert.equal(fight.achievements.perfectFootwork, false, 'a failed grapple parry takes damage');
  assert.deepEqual(unequipped, [grip.slot], 'torn off into the inventory');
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
  run.stage = 'wave';
  run.hitByEnemy = true;
  run.waveTicks = 100;
  run.completeWave();
  assert.equal(run.glory, 750 + 200 + 100 + 800, 'no no-damage bonus when hit');
  run.end('death');
  assert.equal(Shared.gloryOf(player), 1850);
  assert.equal(player.getAttribute(Scoreboard.ATTR.WAVES), 2, 'the scoreboard counts both waves');
  assert.equal(player.getAttribute(Scoreboard.ATTR.DEATHS), 1, 'and the death');
  assert.deepEqual(player.inventories[844], [], 'the preview is emptied');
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
  hooks.custom['player:dying'].forEach((handler) => handler({ player: first.player }));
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
  assert.equal(run.stage, 'finished', 'the chest comes out');
  assert.notEqual(player.getInterfaceId(), 865, 'the screen closes');
  assert.equal(Shared.gloryOf(player), run.glory, 'the Glory is kept');
  run.end('left');

  const early = runWith({}, 'EarlyClaimer');
  early.run.stage = 'intermission';
  early.run.wave = 0;
  early.run.openIntermission();
  assert.equal(early.player.getInterfaceId(), 865);
  hooks.buttons.find((b) => b.ids.includes(claimUid)).handler({ player: early.player, buttonId: claimUid });
  assert.equal(early.run.stage, 'intermission', 'nothing to claim before wave 1');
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

test("the Manticore's charged orbs show on it in throwing order, each in its own slot, until thrown", () => {
  const { ManticoreMethod } = Enemies.build();
  const method = new ManticoreMethod();
  const npc = fakeNpc(Waves.ids().manticore, 1820, 3110);
  const player = fakePlayer('Flicker');
  method.start(npc, player);
  ticks(3);
  const ids = [...npc.slots.entries()].sort(([a], [b]) => a - b).map(([, id]) => id);
  assert.equal(ids.length, 3, 'three orbs at once, slots 1-3');
  assert.equal(ids[2], 2685, 'melee last');
  assert.deepEqual([...ids.slice(0, 2)].sort(), [2681, 2683], 'magic and ranged first');
  npc.slots.clear();
  ticks(2);
  assert.equal(npc.slots.size, 3, 'held orbs are shown again before their spin ends');
  player.skills.setCurrentLevel(PluginManager.getCoreApi().Skill.HITPOINTS, 0); // no throw, just the orbs leaving
  ticks(4);
  assert.equal(npc.slots.size, 0, 'each slot cleared as its orb goes');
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

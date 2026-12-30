// Run after `yarn build`: node --test tests/wintertodt.test.cjs
const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { World } = require('../dist/game/World');
const { Location } = require('../dist/game/model/Location');
const Shared = require('../plugins/minigames/wintertodt/Shared.Wintertodt');
const Round = require('../plugins/minigames/wintertodt/Round.Wintertodt');
const Doors = require('../plugins/minigames/wintertodt/Doors.Wintertodt');
const Braziers = require('../plugins/minigames/wintertodt/Braziers.Wintertodt');
const Supplies = require('../plugins/minigames/wintertodt/Supplies.Wintertodt');
const Pyromancers = require('../plugins/minigames/wintertodt/Pyromancers.Wintertodt');
const Cart = require('../plugins/minigames/wintertodt/Cart.Wintertodt');
const Ignisia = require('../plugins/minigames/wintertodt/Ignisia.Wintertodt');
const Crates = require('../plugins/minigames/wintertodt/Crates.Wintertodt');
const Corners = require('../plugins/minigames/wintertodt/Corners.Wintertodt');
const Warmth = require('../plugins/minigames/wintertodt/Warmth.Wintertodt');
const Attacks = require('../plugins/minigames/wintertodt/Attacks.Wintertodt');
const Rewards = require('../plugins/minigames/wintertodt/Rewards.Wintertodt');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');

const hooks = {
  objects: {}, zoneEnter: [], zoneExit: [], login: [], logout: [], prompts: [], events: [],
  itemOnObject: {}, itemOnItem: {}, items: {}, itemOnNpc: [], drops: [], custom: {}, npcs: {},
};

function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onServerStartup() {},
    onObjectInteraction: (name, actions) => { hooks.objects[name] = actions; },
    onZoneEnter: (zone, handler) => hooks.zoneEnter.push({ zone, handler }),
    onZoneExit: (zone, handler) => hooks.zoneExit.push({ zone, handler }),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onPlayerLogout: (handler) => hooks.logout.push(handler),
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    emitCustomEvent: (name, payload) => {
      hooks.events.push(name);
      for (const handler of hooks.custom[name] ?? []) handler(payload);
    },
    onItemOnObject: (item, object, handler) => { hooks.itemOnObject[`${item}|${object}`] = handler; },
    onItemOnItem: (a, b, handler) => { hooks.itemOnItem[`${a}|${b}`] = handler; },
    onItemAction: (name, actions) => { hooks.items[name] = actions; },
    onItemOnNpc: (handler) => hooks.itemOnNpc.push(handler),
    onItemDropPolicy: (handler) => hooks.drops.push(handler),
    onCustomEvent: (name, handler) => (hooks.custom[name] ??= []).push(handler),
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
    onObjectRoute: () => {},
    onSpellDisabled: () => {},
  };
}

/** A container of { id, amount } slots, close enough to ItemContainer for these units. */
function container(size) {
  const slots = new Array(size).fill(null);
  const view = (slot) => slot ? { getId: () => slot.id, getAmount: () => slot.amount } : null;
  const self = {
    slots,
    getItems: () => slots.map(view),
    // Plain mock slots copied as real Items for Ignisia's native inventory preflight.
    getCopiedItems: () => slots.map(slot => new (Shared.core().Item)(slot?.id ?? -1, slot?.amount ?? 0)),
    setItem(slot, item) {
      const id = item?.getId?.() ?? -1;
      slots[slot] = id > 0 ? { id, amount: item.getAmount?.() || 1 } : null;
      return self;
    },
    /** Coins, and anything given more than one at a time (noted loot), stack in one slot. */
    adds(id, amount = 1) {
      const stacks = STACKABLE.has(id) || amount > 1;
      const stack = stacks && slots.find((slot) => slot?.id === id);
      if (stack) stack.amount += amount;
      else if (stacks) slots[slots.indexOf(null)] = { id, amount };
      else slots[slots.indexOf(null)] = { id, amount: 1 };
      return self;
    },
    add(item) {
      return self.adds(item?.getId?.() ?? -1, item?.getAmount?.() || 1);
    },
    delete(id, amount = 1) {
      for (let i = 0; i < slots.length && amount > 0; i++) {
        if (slots[i]?.id !== id) continue;
        const taken = Math.min(amount, slots[i].amount);
        slots[i].amount -= taken;
        amount -= taken;
        if (slots[i].amount <= 0) slots[i] = null;
      }
      return self;
    },
    contains: (id) => slots.some((slot) => slot?.id === id),
    getAmount: (id) => slots.reduce((sum, slot) => sum + (slot?.id === id ? slot.amount : 0), 0),
    getFreeSlots: () => slots.filter((slot) => !slot).length,
    forceAdd(player, item) {
      const id = item?.getId?.() ?? -1;
      const amount = item?.getAmount?.() || 1;
      if (id > 0) self.adds(id, amount);
      return self;
    },
    refreshItems() { return self; },
  };
  return self;
}
const STACKABLE = new Set([995]);

function fakePlayer(name = 'Tester', { firemaking = 99, level = 99, x = 1631, y = 3959 } = {}) {
  const varbits = new Map();
  const attributes = new Map();
  const p = {
    messages: [], spam: [], sounds: [], areaSounds: [], statements: [], scripts: [], interfaces: [], animations: [], splats: [], damage: [],
    xp: 0, xpBySkill: {}, hp: 99,
    location: new Location(x, y, 0),
    inventory: container(28),
    equipment: container(14),
    getUsername: () => name,
    getLocation: () => p.location,
    justArrived: false,
    getMovementQueue: () => ({ didMovePreviousCycle: () => p.justArrived }),
    moveTo(location) { p.location = location; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => p.messages.push(message),
    getInventory: () => p.inventory,
    getEquipment: () => p.equipment,
    getBanks: () => [],
    getHitpoints: () => p.hp,
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => p.damage.push(...hits.map((hit) => hit.getDamage())) }) }),
    showHitsplat: (damage, splat, health) => p.splats.push({ damage, splat, health }),
    performAnimation: (animation) => p.animations.push(animation.getId?.() ?? animation.id),
    getSkillManager: () => ({
      getMaxLevel: (skill) => (skill?.getName?.() === 'Firemaking' || String(skill?.name ?? skill).toUpperCase() === 'FIREMAKING' ? firemaking : level),
      getCurrentLevel: () => level,
      getExperience: () => 0,
      addExperiences(skill, amount) {
        p.xp += amount;
        const key = skill?.getName?.() ?? String(skill);
        p.xpBySkill[key] = (p.xpBySkill[key] ?? 0) + amount;
      },
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => p.statements.push(chain) }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); return sender; },
        sendSubInterface: (uid, id, type, options) => { p.interfaces.push([id, options?.postScripts?.[0]?.scriptId]); return sender; },
        closeSubInterface: (uid) => { p.interfaces.push([-1]); return sender; },
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        sendProjectile: () => sender,
        sendGraphic: () => sender,
        sendSoundEffect: (id, loops, delay) => { p.sounds.push(delay ? [id, delay] : id); return sender; },
        sendAreaSound: (id, x, y, level, loops, delay, radius) => { p.areaSounds.push([id, x, y, radius]); return sender; },
        sendTypedMessage: (type, text) => { p.spam.push(text); return sender; },
        sendInterfaceRemoval: () => sender,
      };
      return sender;
    },
    varbits,
    lastHud: () => p.scripts.filter((s) => s[0] === Shared.SCRIPT.HUD_UPDATE).at(-1)?.slice(1),
  };
  return p;
}

function ticks(count) {
  for (let i = 0; i < count; i++) {
    Round.tick();
    TaskManager.process();
  }
}

/** Runs the zone hooks the way the server does after a player moves. */
function moved(player, from) {
  const inside = (zone, at) => Shared.inZone(zone, at);
  for (const { zone, handler } of hooks.zoneExit) if (inside(zone, from) && !inside(zone, player.location)) handler({ player, zone });
  for (const { zone, handler } of hooks.zoneEnter) if (!inside(zone, from) && inside(zone, player.location)) handler({ player, zone });
}

function walkIn(player) {
  const from = player.location;
  player.location = new Location(1630, 3980, 0);
  moved(player, from);
}

function startRound() {
  if (!Round.isActive()) Round.startRound();
}

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  const api = fakeApi();
  require("../plugins/skills/herblore/Common.Herblore").init(api);
  Doors(api);
  Braziers(api);
  Supplies(api);
  Pyromancers(api);
  Cart(api);
  Ignisia(api);
  Crates(api);
});

const attacksTick = Attacks.tick;

beforeEach(() => {
  // The Wintertodt's random attacks are tested on their own.
  Attacks.tick = () => {};
  if (Round.isActive()) Round.endRound();
  Round._round.watchers.clear();
  hooks.prompts.length = 0;
});

test('rewards follow the Wiki: two at 500 points, one more per 500 and a share of a chance past it', () => {
  assert.equal(Round.rewardsFor(499), 0);
  assert.equal(Round.rewardsFor(500, () => 0), 2);
  assert.equal(Round.rewardsFor(580, () => 0.99), 2, 'the capture: 580 points, 2 rewards');
  assert.equal(Round.rewardsFor(580, () => 0.1), 3, '16% chance of a third');
  assert.equal(Round.rewardsFor(1200, () => 0.5), 3);
  assert.equal(Round.rewardsFor(1200, () => 0.3), 4, '1200 points: a 40% chance of a fourth');
});

test('the break counts down 100 ticks on varbit 7980, then a round starts at 3500 energy', () => {
  Round._round.timer = Shared.BREAK_TICKS;
  const player = fakePlayer('Watcher');
  walkIn(player);
  assert.deepEqual(player.interfaces.at(-1), [Shared.INTERFACE.HUD, Shared.SCRIPT.HUD_INSIDE]);
  assert.equal(player.varbits.get(Shared.VARBIT.ROUND_TIMER), 100);
  assert.equal(player.varbits.get(Shared.VARBIT.WARMTH), 1000, 'warmth is full on entering');
  assert.deepEqual(player.lastHud(), [0, 0, 1, 1, 1, 1, 1, 1, 1, 1], 'between rounds: no energy, all healthy, all unlit');
  ticks(10);
  assert.equal(player.varbits.get(Shared.VARBIT.ROUND_TIMER), 90);
  ticks(89);
  assert.equal(Round.isActive(), false);
  ticks(1);
  assert.equal(Round.isActive(), true);
  assert.equal(player.varbits.get(Shared.VARBIT.ROUND_TIMER), 0);
  assert.deepEqual(player.lastHud(), [0, 3500, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.ok(hooks.events.includes('wintertodt:round-start'));
});

test('lit braziers drain 5 energy per pyromancer every 2 ticks; with all out it recovers 1 a tick', () => {
  startRound();
  for (let i = 0; i < 4; i++) Round.corner(i).brazier = Shared.BRAZIER.LIT;
  ticks(2);
  assert.equal(Round.energy(), 3480, 'the capture: 20 every 2 ticks with all four lit');
  Round.corner(3).pyromancerHealthy = false;
  ticks(2);
  assert.equal(Round.energy(), 3465, 'a downed pyromancer stops draining');
  for (let i = 0; i < 4; i++) Round.corner(i).brazier = Shared.BRAZIER.UNLIT;
  ticks(5);
  assert.equal(Round.energy(), 3470);
  Round.corner(3).brazier = Shared.BRAZIER.LIT;
  ticks(5);
  assert.equal(Round.energy(), 3470, 'a lit brazier stops the recovery even with its pyromancer down');
});

test('a round ends at 0 energy: 500+ points earn XP, a kill and rewards; fewer earn the message', () => {
  startRound();
  const winner = fakePlayer('Winner');
  const loser = fakePlayer('Loser');
  walkIn(winner);
  walkIn(loser);
  assert.match(winner.messages[0], /perhaps you should find some warmer clothes/, 'no warm clothing on');
  winner.messages.length = 0;
  loser.messages.length = 0;
  Round.addPoints(winner, 490);
  assert.equal(winner.messages.length, 0);
  Round.addPoints(winner, 90);
  assert.deepEqual(winner.messages, ['You have helped enough to earn a supply crate.']);
  Round.addPoints(winner, 10);
  assert.equal(winner.messages.length, 1, 'only once');
  Round.addPoints(loser, 70);

  Round.setEnergy(0);
  assert.equal(Round.isActive(), false);
  assert.equal(winner.xp, 9900);
  const gained = 9900 * (PluginManager.getCoreApi().GameConstants.EXPERIENCE_MULTIPLIER ?? 1);
  // 233/03254:15102: "You have gained 9900 Firemaking XP." (no separator).
  assert.equal(winner.messages[1], `You have gained ${gained} Firemaking XP.`);
  assert.equal(winner.messages[2], 'Your subdued Wintertodt count is: <col=ff0000>1</col>.');
  const owed = Round.rewardsOwed(winner);
  assert.ok(owed === 2 || owed === 3);
  // 233/03262 (tick 2580): the new best comes after the count and before the cart line, its number plain.
  assert.equal(winner.messages[3], 'You have a new high score! 590');
  assert.equal(winner.getAttribute(Round.ATTR_BEST), 590);
  assert.equal(winner.messages[4], `You're owed an additional ${owed} rewards from the reward cart. You're now owed ${owed} rewards.`);
  assert.equal(winner.varbits.get(Shared.VARBIT.REWARDS_OWED), owed);
  assert.equal(winner.varbits.get(`varp${Shared.VARP.KILLS}`), 1);
  assert.deepEqual(loser.messages, ['You did not earn enough points to be worthy of a gift from the citizens of Kourend this time.']);
  assert.equal(loser.xp, 0);
  assert.equal(Round.pointsOf(winner), 0, 'points reset for the next round');
  assert.equal(winner.varbits.get(Shared.VARBIT.ROUND_TIMER), 100);
  assert.ok(hooks.events.includes('wintertodt:round-end'));
});

test('points only count during a round, and only inside the prison on the HUD', () => {
  const player = fakePlayer('Idle');
  walkIn(player);
  Round.addPoints(player, 100);
  assert.equal(Round.pointsOf(player), 0);
  startRound();
  Round.addPoints(player, 100);
  Round.sendHud(player);
  assert.equal(player.lastHud()[0], 100);
});

test('the doors need 50 Firemaking, fade you in two ticks later, and Peek reports the round', () => {
  const novice = fakePlayer('Novice', { firemaking: 49 });
  hooks.objects['Doors of Dinh'].Enter({ player: novice });
  assert.equal(novice.statements.length, 1);
  assert.ok(!Round.inPrison(novice));

  const player = fakePlayer('Entrant');
  hooks.objects['Doors of Dinh'].Enter({ player });
  assert.deepEqual(player.interfaces[0], [Shared.INTERFACE.FADE, Shared.SCRIPT.FADE]);
  ticks(1);
  assert.ok(!Round.inPrison(player));
  ticks(1);
  assert.ok(Round.inPrison(player), 'moved two ticks after the fade');

  hooks.objects['Doors of Dinh'].Peek({ player: novice });
  assert.equal(novice.statements.length, 2);
});

test('leaving mid-round asks first and loses the points and the prison supplies', () => {
  startRound();
  const player = fakePlayer('Leaver');
  walkIn(player);
  Round.addPoints(player, 300);
  player.inventory.adds(Shared.ITEM.BRUMA_ROOT, 5);
  player.inventory.adds(Shared.ITEM.BRUMA_KINDLING, 3);
  hooks.objects['Doors of Dinh'].Enter({ player });
  assert.equal(hooks.prompts.length, 1, 'a round is on: confirm first');
  assert.equal(hooks.prompts[0].args[0], 'Leave and lose all progress.');
  hooks.prompts[0].args[1]();
  const from = player.location;
  ticks(2);
  moved(player, from);
  assert.ok(Shared.inZone(Shared.CAMP_ZONE, player.location));
  assert.equal(Round.pointsOf(player), 0);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT), 0);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 0);
  assert.deepEqual(player.interfaces.at(-1), [Shared.INTERFACE.HUD, Shared.SCRIPT.HUD_OUTSIDE], 'the HUD stays up in the camp');
});

test('leaving between rounds asks nothing; a login inside the prison wakes up outside', () => {
  const player = fakePlayer('Breaker');
  walkIn(player);
  hooks.objects['Doors of Dinh'].Enter({ player });
  assert.equal(hooks.prompts.length, 0);
  ticks(2);
  assert.ok(!Round.inPrison(player));

  const sleeper = fakePlayer('Sleeper', { x: 1630, y: 3990 });
  sleeper.setAttribute(Round.ATTR_KILLS, 12);
  hooks.login[0]({ player: sleeper });
  assert.ok(!Round.inPrison(sleeper));
  assert.equal(sleeper.varbits.get(`varp${Shared.VARP.KILLS}`), 12);
});

test('the round keeps the storm and braziers in the world in step', () => {
  const at = (tile) => World.getObjects().find((o) => o.getLocation().getX() === tile.x && o.getLocation().getY() === tile.y)?.getId();
  startRound();
  assert.equal(at(Shared.STORM_TILE), Shared.OBJECT.STORM);
  Round.endRound();
  assert.equal(at(Shared.STORM_TILE), Shared.OBJECT.STORM_IDLE);
  for (const c of Shared.CORNERS) assert.equal(at(c.brazier), Shared.OBJECT.BRAZIER_UNLIT);
});

// ------------------------------------------------------------------ phase 2: the fight

/** A player standing by the south-west brazier, inside the prison and out of the safe area. */
function fighter(name, options = {}) {
  const player = fakePlayer(name, options);
  player.location = new Location(1623, 3999, 0);
  moved(player, new Location(1631, 3959, 0));
  player.messages.length = 0;
  return player;
}

const SW = 0;
const swBrazier = { getLocation: () => new Location(1620, 3997, 0) };

test('the Wiki damage formulas give the captured hits', () => {
  const player = fighter('Cold');
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) player.equipment.adds(id);
  assert.equal(Warmth.warmItems(player), 4);
  startRound();
  for (let i = 0; i < 3; i++) Corners.corner(i).brazier = Shared.BRAZIER.LIT;
  assert.equal(Warmth.damageFor(player, 'standard'), 6, 'capture: 6 at 99 FM, 4 warm items');
  assert.equal(Warmth.damageFor(player, 'brazier'), 12, 'capture: shrapnel 12');
  assert.equal(Warmth.damageFor(player, 'area'), 18, 'capture: area attack 18');
  const novice = fighter('Novice', { firemaking: 50 });
  for (let i = 0; i < 4; i++) Corners.corner(i).brazier = Shared.BRAZIER.UNLIT;
  assert.equal(Warmth.damageFor(novice, 'standard'), 32);
  assert.equal(Warmth.damageFor(novice, 'area'), 60);
});

test('warm clothing is read from cache names, variants included', () => {
  for (const id of [I.PYROMANCER_HOOD, 29777, 11865, I.WARM_GLOVES, 32930, 32932]) assert.ok(Warmth.isWarm(id), String(id));
  assert.equal(Warmth.isWarm(1127), false, 'rune platebody');
});

test('cold hits deduct exact 0-1000 warmth with half-down hitsplat rounding, show on bar 79, and kill at 0', () => {
  const player = fighter('Freezing');
  startRound();
  Warmth.hurt(player, 'standard', Attacks.COLD_MESSAGE);
  const loss = Warmth.warmthDamageFor(player, 'standard');
  assert.equal(Warmth.warmthOf(player), 1000 - loss);
  assert.equal(player.varbits.get(Shared.VARBIT.WARMTH), 1000 - loss);
  assert.equal(player.splats[0].damage, Warmth.hitsplatFor(loss));
  assert.deepEqual(player.splats[0].splat, { mine: 75, others: 76 });
  assert.deepEqual(player.splats[0].health.bar, { id: 79, width: 30 });
  Warmth.setWarmth(player, 10);
  Warmth.hurt(player, 'area', Attacks.AREA_MESSAGE);
  assert.ok(player.messages.includes('<col=ef1020>The cold of the Wintertodt has overcome you!'));
  assert.deepEqual(player.damage, [99], 'a hit for all your hitpoints');
});

test('warmth dropping below 10% asks the ring of life to save the player; 10% and 0% do not', () => {
  const player = fighter('Lifesaver');
  startRound();
  const asked = [];
  (hooks.custom['ring-of-life:activate'] ??= []).push((request) => asked.push(request.player));
  const cost = Warmth.warmthDamageFor(player, 'standard');
  Warmth.setWarmth(player, 100 + cost);
  Warmth.hurt(player, 'standard', Attacks.COLD_MESSAGE);
  assert.equal(Warmth.warmthOf(player), 100);
  assert.deepEqual(asked, [], 'exactly 10% is not below it');
  Warmth.setWarmth(player, 99 + cost);
  Warmth.hurt(player, 'standard', Attacks.COLD_MESSAGE);
  assert.equal(Warmth.warmthOf(player), 99);
  assert.deepEqual(asked, [player], 'wiki: a ring of life will activate if warmth drops below 10%');
  Warmth.setWarmth(player, cost);
  Warmth.hurt(player, 'standard', Attacks.COLD_MESSAGE);
  assert.equal(Warmth.warmthOf(player), 0);
  assert.deepEqual(asked, [player], 'dropping to 0% is instant death, not a save');
  hooks.custom['ring-of-life:activate'].pop();
});

test('warmth regenerates 8% a minute plus 1% per warm item; food and potions restore it', () => {
  const player = fighter('Thawing');
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB]) player.equipment.adds(id);
  Warmth.setWarmth(player, 500);
  Round._round.ticks = 99;
  ticks(1);
  assert.equal(Warmth.warmthOf(player), 600, '80 + 2 x 10 at the 100-tick beat');
  hooks.custom['food:eaten'][0]({ player, itemId: I.SHARK, heal: 0, restores: 20 });
  assert.equal(Warmth.warmthOf(player), 950);
  hooks.custom['food:eaten'][0]({ player, itemId: I.SHRIMPS, heal: 0, restores: 3 });
  assert.equal(Warmth.warmthOf(player), 950, 'under 4 healed does nothing');
  Warmth.setWarmth(player, 100);
  player.inventory.adds(Shared.ITEM.REJUVENATION_2);
  // The Potions plugin counts the sip (tracking_potions_sipped) between the two lines (233/03262.txt:4957-4960).
  (hooks.custom['potions:sip'] ??= []).push(({ player: sipper }) => sipper.spam.push('<sip>'));
  hooks.items['Rejuvenation potion (2)'].Drink({ player, slot: 0, itemId: Shared.ITEM.REJUVENATION_2 });
  hooks.custom['potions:sip'].pop();
  assert.equal(Warmth.warmthOf(player), 400);
  assert.equal(player.inventory.slots[0].id, Shared.ITEM.REJUVENATION_1);
  assert.deepEqual(player.spam, ['You drink some of your potion.', '<sip>', 'You have 1 dose of potion left.'], 'capture: spam');
  assert.deepEqual(player.sounds, [Shared.SOUND.DRINK]);
});

test('lighting needs a tinderbox or torch and a healthy pyromancer; it pays 25 points and 6x XP', () => {
  startRound();
  const player = fighter('Lighter');
  hooks.objects.Brazier.Light({ player, object: swBrazier });
  assert.deepEqual(player.messages, ['You need a tinderbox or bruma torch to light that brazier.']);
  player.inventory.adds(Shared.ITEM.TINDERBOX);
  Corners.damagePyromancer(SW, 14);
  ticks(1);
  hooks.objects.Brazier.Light({ player, object: swBrazier });
  assert.equal(player.messages.at(-1), 'Heal the Pyromancer before lighting the brazier.');
  Corners.healPyromancer(SW);
  hooks.objects.Brazier.Light({ player, object: swBrazier });
  assert.equal(player.animations.at(-1), Shared.ANIM.LIGHT_TINDERBOX);
  ticks(2);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.LIT, 'capture: lit on tick 3');
  assert.equal(player.messages.at(-1), 'You light the brazier.');
  assert.deepEqual(player.sounds, [Shared.SOUND.FIRE]);
  assert.equal(Round.pointsOf(player), 25);
  assert.equal(player.xp, 6 * 99);
  const torch = fighter('Torch');
  torch.equipment.adds(Shared.ITEM.BRUMA_TORCH);
  Corners.setBrazier(SW, Shared.BRAZIER.UNLIT);
  hooks.objects.Brazier.Light({ player: torch, object: swBrazier });
  assert.equal(torch.animations.at(-1), Shared.ANIM.LIGHT_TORCH, 'capture: 7174 with the bruma torch');
});

test('the pyromancer outfit raises the Firemaking XP of feeding but not of lighting, and no other skill', () => {
  // The Firemaking plugin answers "firemaking:xp-multiplier" with the outfit's bonus.
  const { Equipment } = require('../dist/game/model/container/impl/Equipment');
  const api = fakeApi();
  require('../plugins/skills/Firemaking.plugin').register({
    ...api,
    getTaskManager: () => ({ submit() {} }),
    getObjectManager: () => ({ register() {}, deregister() {} }),
    getItemOnGroundManager: () => ({ registerLocation() {}, getGroundItem() {}, deregister() {} }),
    getWorld: () => ({ getObjects: () => [] }),
    onPlayerDisconnect() {}, onItemOnItem() {}, onItemOnGroundItem() {}, onGroundItemClick() {}, log() {},
  });
  startRound();
  Corners.setBrazier(SW, Shared.BRAZIER.UNLIT);
  const dressed = fighter('Pyromancer');
  const Item = Shared.core().Item;
  dressed.inventory.adds(Shared.ITEM.TINDERBOX);
  dressed.inventory.adds(Shared.ITEM.BRUMA_KINDLING, 1);
  dressed.equipment.setItem(Equipment.HEAD_SLOT, new Item(I.PYROMANCER_HOOD, 1));
  hooks.objects.Brazier.Light({ player: dressed, object: swBrazier });
  ticks(3);
  // rsprox 233/03254 (tick 450): the full outfit worn, lighting gives exactly 6 x 99 = 594.
  assert.equal(dressed.xp, 6 * 99, 'no outfit bonus on lighting');
  dressed.equipment.setItem(Equipment.BODY_SLOT, new Item(I.PYROMANCER_GARB, 1));
  dressed.equipment.setItem(Equipment.LEG_SLOT, new Item(I.PYROMANCER_ROBE, 1));
  dressed.equipment.setItem(Equipment.FEET_SLOT, new Item(I.PYROMANCER_BOOTS, 1));
  dressed.xp = 0;
  hooks.objects['Burning brazier'].Feed({ player: dressed, object: swBrazier });
  ticks(3);
  assert.equal(dressed.xp, 99 * 3.8 * 1.025, 'the full set: 2.5% on feeding kindling');
  assert.equal(dressed.xpBySkill.Construction ?? 0, 0);
});

// rsprox_transcripts/233/03262: between rounds, "There's no use for bruma roots at this time." on the spam channel.
test("feeding a brazier between rounds: the bruma roots line, as spam", () => {
  const player = fighter('Early');
  hooks.objects['Burning brazier'].Feed({ player, object: swBrazier });
  assert.deepEqual(player.spam, ["There's no use for bruma roots at this time."]);
  assert.ok(!player.messages.includes("There's no use for bruma roots at this time."));
});

test('feeding burns kindling first, then roots, one every 3 ticks, until they run out', () => {
  startRound();
  Corners.setBrazier(SW, Shared.BRAZIER.LIT);
  const player = fighter('Feeder');
  player.inventory.adds(Shared.ITEM.BRUMA_KINDLING, 1);
  player.inventory.adds(Shared.ITEM.BRUMA_ROOT, 1);
  hooks.objects['Burning brazier'].Feed({ player, object: swBrazier });
  assert.equal(Round.pointsOf(player), 0, 'capture: nothing burns on the click');
  assert.deepEqual(player.sounds, [[Shared.SOUND.FIRE, 15]]);
  ticks(3);
  assert.equal(Round.pointsOf(player), 25, 'kindling first');
  assert.deepEqual(player.sounds.slice(1), [Shared.SOUND.FIRE, [Shared.SOUND.FIRE, 15]]);
  ticks(3);
  assert.equal(Round.pointsOf(player), 35, 'then a root');
  assert.equal(player.messages.at(-1), 'You have run out of bruma roots.', 'capture: on the last one\'s tick');
  assert.equal(player.xp, 99 * 3.8 + 99 * 3);
});

test("a small attack puts a brazier out and tells whoever was feeding it", () => {
  startRound();
  Corners.setBrazier(SW, Shared.BRAZIER.LIT);
  const player = fighter('Feeding');
  player.inventory.adds(Shared.ITEM.BRUMA_ROOT, 20);
  hooks.objects['Burning brazier'].Feed({ player, object: swBrazier });
  Attacks.smallBrazierAttack(SW, { players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast });
  ticks(3);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.LIT);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);
  const { x, y } = Shared.CORNERS[SW].brazier;
  assert.deepEqual(player.areaSounds, [[Shared.SOUND.BRAZIER_OUT, x, y, 2]], 'capture: on the tick it goes out, range 2');
  assert.equal(player.messages.at(-1), Attacks.GONE_OUT_MESSAGE);
  assert.equal(Shared.actionOf(player), null);
});

test('Spirit of Dinh still tells a feeder when the brazier goes out', t => {
  startRound();
  Corners.setBrazier(SW, Shared.BRAZIER.LIT);
  const player = fighter('Protected');
  const previous = hooks.custom['wintertodt:cold'];
  hooks.custom['wintertodt:cold'] = [event => { event.protected = true; }];
  t.after(() => { hooks.custom['wintertodt:cold'] = previous; });
  player.inventory.adds(Shared.ITEM.BRUMA_ROOT, 20);
  hooks.objects['Burning brazier'].Feed({ player, object: swBrazier });
  Attacks.smallBrazierAttack(SW, { players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast });
  ticks(4);
  assert.equal(player.messages.at(-1), Attacks.GONE_OUT_MESSAGE);
  assert.equal(Shared.actionOf(player), 'feed:' + SW);
});

test('a large attack breaks the brazier and its shrapnel hits players beside it; a hammer fixes it', () => {
  startRound();
  Corners.setBrazier(SW, Shared.BRAZIER.LIT);
  const near = fighter('Near');
  const far = fighter('Far');
  far.location = new Location(1630, 4000, 0);
  Attacks.largeBrazierAttack(SW, { players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast });
  ticks(4);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.BROKEN);
  const { x, y } = Shared.CORNERS[SW].brazier;
  assert.deepEqual(far.areaSounds, [[Shared.SOUND.BRAZIER_BREAK, x, y, 2]], 'capture: everyone in the prison is sent it');
  assert.ok(near.messages.includes(Attacks.SHRAPNEL_MESSAGE));
  assert.ok(!far.messages.includes(Attacks.SHRAPNEL_MESSAGE));
  hooks.objects.Brazier.Fix({ player: near, object: swBrazier });
  assert.equal(near.messages.at(-1), 'You need a hammer to fix this brazier.');
  near.inventory.adds(Shared.ITEM.HAMMER);
  hooks.objects.Brazier.Fix({ player: near, object: swBrazier });
  assert.equal(near.animations.at(-1), Shared.ANIM.FIX, 'capture: the hammer on the click (rsprox.com e6ecb2e2@5041)');
  assert.deepEqual(near.sounds, [Shared.SOUND.FIX]);
  ticks(2);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.BROKEN);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);
  assert.equal(near.messages.at(-1), 'You fix the brazier.');
  assert.equal(Round.pointsOf(near), 25);
  assert.equal(near.xpBySkill.Construction ?? 0, 0, 'no house, no Construction XP');
});

test('pyromancers fall at 14 damage; Help heals with the emptiest potion for 75 points', () => {
  startRound();
  const player = fighter('Healer');
  const npc = { getId: () => Shared.NPC.INCAPACITATED_PYROMANCER, getLocation: () => new Location(1619, 3996, 0) };
  assert.equal(Corners.damagePyromancer(SW, 8), false);
  assert.equal(Corners.damagePyromancer(SW, 8), true, 'two hits');
  ticks(1);
  assert.equal(Corners.corner(SW).pyromancerHealthy, false, 'falls 1 tick after reaching 0 HP');
  hooks.npcs['Incapacitated Pyromancer'].Help({ player, npc });
  assert.equal(player.statements.length, 1, 'no potion');
  player.inventory.adds(Shared.ITEM.REJUVENATION_4);
  player.inventory.adds(Shared.ITEM.REJUVENATION_2);
  hooks.npcs['Incapacitated Pyromancer'].Help({ player, npc });
  assert.equal(Corners.corner(SW).pyromancerHealthy, true);
  assert.equal(Round.pointsOf(player), 75);
  assert.deepEqual(player.inventory.slots.slice(0, 2).map((slot) => slot.id), [Shared.ITEM.REJUVENATION_4, Shared.ITEM.REJUVENATION_1]);
});

test('roots come every 3 ticks at 99 with a dragon axe; kindling every 4 outside the safe area', () => {
  startRound();
  const player = fighter('Chopper');
  hooks.objects['Bruma roots'].Chop({ player });
  assert.equal(player.messages.at(-1), 'You do not have an axe which you have the woodcutting level to use.');
  player.inventory.adds(I.DRAGON_AXE);
  hooks.objects['Bruma roots'].Chop({ player });
  ticks(1);
  assert.deepEqual(player.spam, []);
  ticks(1);
  assert.deepEqual(player.spam, ['You swing your axe at the roots.'], 'capture: tick 2, spam');
  ticks(1);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT), 1, 'capture: first root on tick 3');
  assert.equal(player.spam.at(-1), 'You get a bruma root.');
  ticks(6);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT), 3);

  player.inventory.adds(Shared.ITEM.KNIFE);
  const safe = player.location;
  player.location = new Location(1630, 3980, 0);
  hooks.itemOnItem['Knife|Bruma root']({ player });
  assert.equal(player.messages.at(-1), 'Your hands are too cold to fletch here - move closer to the braziers.');
  player.location = safe;
  hooks.itemOnItem['Knife|Bruma root']({ player });
  ticks(3);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 1);
  ticks(4);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 2);
  assert.equal(player.spam.at(-1), 'You carefully fletch the root into a bundle of kindling.');
});

test('a carried or worn fletching knife speeds up every kindling after the first', () => {
  startRound();
  const player = fighter('Fletcher');
  player.inventory.adds(Shared.ITEM.KNIFE);
  for (let i = 0; i < 4; i++) player.inventory.adds(Shared.ITEM.BRUMA_ROOT);
  player.inventory.adds(Shared.ITEM.FLETCHING_KNIFE);
  hooks.itemOnItem['Knife|Bruma root']({ player });
  ticks(3);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 1, 'the first keeps the normal 4 ticks');
  ticks(2);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 1, 'the knife speeds up only from the second');
  ticks(1);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 2, 'the second is 3 ticks later');
  ticks(3);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 3);

  const equipped = fighter('Wielder');
  equipped.inventory.adds(Shared.ITEM.KNIFE);
  for (let i = 0; i < 3; i++) equipped.inventory.adds(Shared.ITEM.BRUMA_ROOT);
  equipped.equipment.adds(Shared.ITEM.FLETCHING_KNIFE);
  hooks.itemOnItem['Knife|Bruma root']({ player: equipped });
  ticks(3);
  assert.equal(equipped.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 1);
  ticks(3);
  assert.equal(equipped.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 2, 'equipped works the same as carried');
  ticks(3);
  assert.equal(equipped.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 3);
});

test('the crates give one tool while you have none, and up to ten concoctions', () => {
  const player = fighter('Supplier');
  hooks.objects.Crate['Take-knife']({ player });
  assert.equal(player.messages.at(-1), 'You take a knife from the crate.', 'capture');
  hooks.objects.Crate['Take-knife']({ player });
  assert.equal(player.messages.at(-1), 'You already have a knife.');
  hooks.objects.Crate['Take-10 concoctions']({ player });
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_UNF), 10);
  for (let i = 0; i < 3; i++) player.inventory.adds(Shared.ITEM.BRUMA_HERB);
  hooks.itemOnItem['Bruma herb|Rejuvenation potion (unf)']({ player });
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 1);
  assert.equal(player.spam.at(-1), 'You combine the bruma herb into the unfinished potion.');
  ticks(2);
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 2, 'capture: the second 2 ticks later');
  ticks(2);
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 2);
  ticks(1);
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 3, 'then every 3');
  const outside = fakePlayer('Outside');
  hooks.itemOnItem['Bruma herb|Rejuvenation potion (unf)']({ player: outside });
  assert.equal(outside.messages.at(-1), 'You can only do that within the influence of the Bruma tree.');
});

test("the Wintertodt's attacks follow its energy: standard ones fade, brazier ones grow", () => {
  startRound();
  const player = fighter('Target');
  const ctx = { ticks: 5, energy: 3500, players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast };
  Attacks.useRandom(() => 0.5);
  attacksTick(ctx);
  // Spam, as recorded 53 times (233/03254, 03262).
  assert.equal(player.spam.at(-1), Attacks.COLD_MESSAGE, 'a roll under full energy hits');
  attacksTick({ ...ctx, ticks: 10 });
  assert.equal(player.spam.filter((m) => m === Attacks.COLD_MESSAGE).length, 1, '10-tick cooldown');
  attacksTick({ ...ctx, ticks: 15, energy: 100 });
  assert.equal(player.spam.filter((m) => m === Attacks.COLD_MESSAGE).length, 1, 'rare near the end');
  assert.equal(Attacks.standardChance(3500), 1);
  assert.ok(Math.abs(Attacks.standardChance(2100) - 0.216) < 0.001, '60% energy: 0.6 cubed');
  Attacks.useRandom(Math.random);
});

// ------------------------------------------------------------------ phase 3: the reward cart

test('the reward tables follow the Wiki module', () => {
  assert.equal(Rewards.interpolate(1, -70, 40), 0, 'no torstol at level 1');
  assert.equal(Rewards.interpolate(99, -70, 40), 41);
  assert.equal(Rewards.interpolate(50, 255, 255), 256, 'the last item always hits');
  const player = fighter('Looter');
  for (let i = 0; i < 2000; i++) {
    const reward = Rewards.roll(player);
    assert.ok(reward && reward.id > 0 && reward.amount > 0, JSON.stringify(reward));
  }
  const fish = Rewards.rollSkillTable(fakePlayer('Fisher', { level: 99 }), 'FISHING', () => 0);
  assert.equal(fish.id, 384, 'noted raw shark');
  assert.equal(Rewards.pyromancerPiece(player), I.PYROMANCER_GARB, 'ties: garb first');
  player.inventory.adds(I.PYROMANCER_GARB);
  assert.equal(Rewards.pyromancerPiece(player), I.PYROMANCER_HOOD);
});

test('the fourth-torch check counts torches in the magic wardrobe and off-hand ones (Wiki: Bruma torch)', (t) => {
  const Retrieval = require('../plugins/skills/construction/Retrieval.Construction');
  const { HOUSE_ATTRIBUTE } = require('../plugins/skills/construction/StorageState.Construction');
  const handlers = (hooks.custom['construction:costume-retrieve'] ??= []);
  const handler = Retrieval.retrieve.bind(null, { core: PluginManager.getCoreApi() });
  handlers.push(handler);
  t.after(() => handlers.splice(handlers.indexOf(handler), 1));
  // Phoenix, axe, tome and gloves miss; the torch hits; then 2-3 torstol seeds.
  const torchRoll = () => { const rolls = [0.5, 0.5, 0.5, 0.5, 0, 0.5]; return () => rolls.shift() ?? 0.5; };
  const wardrobe = (storage) => ({ rooms: [[[{ roomKey: 'COSTUME_ROOM', furnitureByLocation: { a: { hotspotKey: 'MAGIC_WARDROBE', storage } } }]]] });
  const player = fakePlayer('Hoarder');
  player.inventory.adds(I.BRUMA_TORCH);
  player.setAttribute(HOUSE_ATTRIBUTE, wardrobe({ [I.BRUMA_TORCH]: 1 }));
  assert.equal(Rewards.ownedTorches(player), 2);
  assert.equal(Rewards.roll(player, torchRoll(), () => 1).id, I.BRUMA_TORCH, 'two torches: another torch');
  player.equipment.adds(I.BRUMA_TORCH_OFF_HAND_);
  assert.equal(Rewards.ownedTorches(player), 3, 'carried, worn off-hand and stored');
  assert.deepEqual(Rewards.roll(player, torchRoll(), () => 1), { id: I.TORSTOL_SEED, amount: 3 });
  const stored = fakePlayer('Wardrobe only');
  stored.setAttribute(HOUSE_ATTRIBUTE, wardrobe({ [I.BRUMA_TORCH]: 2, [I.BRUMA_TORCH_OFF_HAND_]: 1 }));
  assert.equal(Rewards.roll(stored, torchRoll(), () => 1).id, I.TORSTOL_SEED, 'three in the wardrobe');
  assert.deepEqual(stored.getAttribute(HOUSE_ATTRIBUTE).rooms[0][0][0].furnitureByLocation.a.storage, { [I.BRUMA_TORCH]: 2, [I.BRUMA_TORCH_OFF_HAND_]: 1 }, 'counted, not taken');
});

test('the cart sends the loot line before the inventory update that adds it (233/03264 [503]; RuneLite loot tracker)', () => {
  const player = fakePlayer('Tracker');
  Round.setRewardsOwed(player, 1);
  const sent = [];
  const refresh = player.inventory.refreshItems;
  player.inventory.refreshItems = () => { sent.push(`inventory, owed ${Round.rewardsOwed(player)}`); return refresh.call(player.inventory); };
  const push = player.spam.push.bind(player.spam);
  player.spam.push = (line) => { sent.push(line); return push(line); };
  Cart.search({ player });
  ticks(3);
  const loot = sent.findIndex((line) => line.startsWith('You found some loot: '));
  assert.ok(loot >= 0, JSON.stringify(sent));
  assert.equal(sent[loot + 1], 'inventory, owed 0', 'the pool varbit, the line, then the inventory');
});

test('the cart: Check counts, Search takes one every 3 ticks, and the last ends with a message box', () => {
  const player = fakePlayer('Searcher');
  Cart.check({ player });
  assert.equal(player.messages.at(-1), "You aren't owed any rewards from the cart.");
  Cart.search({ player });
  assert.equal(player.statements.length, 1, 'There are no rewards here for you...');
  Round.setRewardsOwed(player, 2);
  assert.equal(player.varbits.get(Shared.VARBIT.REWARDS_OWED), 2, 'the cart multiloc');
  Cart.check({ player });
  assert.equal(player.messages.at(-1), 'You are owed 2 more rewards from the cart.', 'capture');
  Cart.search({ player });
  assert.equal(player.animations.at(-1), Shared.ANIM.CART_SEARCH);
  ticks(3);
  assert.equal(Round.rewardsOwed(player), 1);
  // 233/03264: "You found some loot: Grimy torstol" (one, no "1 x"), "...: 4,886 x Coins" (commas).
  assert.match(player.spam.at(-1), /^You found some loot: (?!1 x )((\d{1,3}(,\d{3})*) x )?.+/);
  assert.deepEqual(player.sounds, [Shared.SOUND.PICK]);
  const I2 = Shared.core().ItemIdentifiers;
  assert.equal(Cart.lootText({ id: I2.GRIMY_TORSTOL, amount: 1 }), "Grimy torstol");
  assert.equal(Cart.lootText({ id: I2.COINS, amount: 4886 }), "4,886 x Coins");
  assert.equal(Cart.lootText({ id: I2.MAHOGANY_LOGS, amount: 10 }), "10 x Mahogany logs");
  Cart.check({ player });
  assert.equal(player.messages.at(-1), 'You are owed one more reward from the cart.', 'capture');
  ticks(3);
  assert.equal(Round.rewardsOwed(player), 0, 'capture: Search keeps going, one every 3 ticks');
  assert.equal(player.statements.length, 2, "You think you've taken as much as you're owed...");

  player.inventory.slots.fill(null);
  Round.setRewardsOwed(player, 25);
  Cart.bigSearch({ player });
  ticks(2);
  assert.equal(Round.rewardsOwed(player), 25);
  ticks(1);
  assert.equal(Round.rewardsOwed(player), 20, 'capture and Wiki: five at a time');
  ticks(3);
  assert.equal(Round.rewardsOwed(player), 15, 'and again 3 ticks later');
  Shared.stopAction(player);
  player.inventory.slots.fill(null);
  Round.setRewardsOwed(player, 7);
  Cart.bigSearch({ player });
  ticks(6);
  assert.equal(Round.rewardsOwed(player), 0, 'five, then the two left');

  for (let i = 0; i < 28; i++) player.inventory.slots[i] = { id: I.SHARK, amount: 1 };
  Round.setRewardsOwed(player, 3);
  const before = player.statements.length;
  Cart.search({ player });
  assert.equal(player.statements.length, before + 1, 'You need at least one free inventory space...');
  assert.equal(Shared.actionOf(player), null);
});

test('a brazier click walks to the nearest open tile beside it, walled side included (as live)', () => {
  const seBrazier = { getLocation: () => new Location(1638, 3997, 0) };
  const event = { objectId: Shared.OBJECT.BRAZIER_UNLIT, object: seBrazier, sourceLocation: { x: 1638, y: 3994, z: 0 }, destination: null };
  Braziers.routeToBrazier(event);
  assert.deepEqual(event.destination, { x: 1638, y: 3996, z: 0 }, 'the capture: lit and fed from (1638, 3996)');
  const inner = { objectId: Shared.OBJECT.BRAZIER_LIT, object: seBrazier, sourceLocation: { x: 1634, y: 4003, z: 0 }, destination: null };
  Braziers.routeToBrazier(inner);
  assert.ok(inner.destination && (inner.destination.x === 1637 || inner.destination.y === 4000), JSON.stringify(inner.destination));
  const elsewhere = { objectId: Shared.OBJECT.BRAZIER_UNLIT, object: { getLocation: () => new Location(3200, 3200, 0) }, sourceLocation: { x: 3200, y: 3198, z: 0 }, destination: null };
  Braziers.routeToBrazier(elsewhere);
  assert.equal(elsewhere.destination, null);
});

test('bruma roots and kindling go at the end of a round; every prison supply on leaving or logging out', () => {
  startRound();
  const player = fighter('Hoarder');
  player.inventory.adds(Shared.ITEM.BRUMA_ROOT);
  player.inventory.adds(Shared.ITEM.BRUMA_KINDLING);
  player.inventory.adds(Shared.ITEM.REJUVENATION_4);
  player.inventory.adds(I.DRAGON_AXE);
  Round.endRound();
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT), 0);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 0);
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 1, 'potions last the break');
  assert.equal(player.inventory.getAmount(I.DRAGON_AXE), 1);

  player.inventory.adds(Shared.ITEM.BRUMA_ROOT);
  hooks.logout[0]({ player });
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT), 0);
  assert.equal(player.inventory.getAmount(Shared.ITEM.REJUVENATION_4), 0);
  assert.equal(player.inventory.getAmount(I.DRAGON_AXE), 1);

  const returning = fakePlayer('Returning', { x: 1630, y: 3990 });
  returning.inventory.adds(Shared.ITEM.BRUMA_KINDLING);
  hooks.login[0]({ player: returning });
  assert.equal(returning.inventory.getAmount(Shared.ITEM.BRUMA_KINDLING), 0);
});

test('herbs, a healthy pyromancer and the torch swap follow the captures', () => {
  startRound();
  const player = fighter('Picker');
  hooks.objects['Sprouting Roots'].Pick({ player });
  assert.equal(player.animations.at(-1), Shared.ANIM.PICK);
  ticks(3);
  assert.equal(player.inventory.getAmount(Shared.ITEM.BRUMA_HERB), 1);
  assert.deepEqual(player.spam, ['You pick a bruma herb.'], 'capture: spam');
  assert.deepEqual(player.sounds, [Shared.SOUND.PICK]);
  Shared.stopAction(player);

  Corners.healPyromancer(SW);
  const npc = { getId: () => Shared.NPC.PYROMANCER, getLocation: () => new Location(1619, 3996, 0) };
  hooks.npcs.Pyromancer.Help({ player, npc });
  assert.equal(player.messages.at(-1), "You don't need to do that.");
  assert.equal(player.statements.length, 1, "No need! I'm fine, thanks.");

  player.inventory.slots.fill(null);
  player.inventory.adds(Shared.ITEM.BRUMA_TORCH);
  hooks.items['Bruma torch'].Swap({ player, slot: 0, itemId: Shared.ITEM.BRUMA_TORCH });
  assert.equal(player.inventory.slots[0].id, Shared.ITEM.BRUMA_TORCH_OFFHAND);
  hooks.items['Bruma torch (off-hand)'].Swap({ player, slot: 0, itemId: Shared.ITEM.BRUMA_TORCH_OFFHAND });
  assert.equal(player.inventory.slots[0].id, Shared.ITEM.BRUMA_TORCH);
});

// ------------------------------------------------------------------ phase 4: Ignisia's exchange

/** The last dialogue chain a fake player was shown. */
function lastOption(player, index = 0) {
  const dialogue = player.statements.at(-1)?.getDialogues().get(index);
  assert.ok(dialogue, `no dialogue at ${index}`);
  return dialogue;
}

test('Ignisia trades a full outfit for 250 pages through the captured menu', () => {
  const player = fakePlayer('Ignisia');
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) {
    player.inventory.adds(id);
  }
  Ignisia.exchange({ player });
  assert.equal(lastOption(player, 0).getText(), 'Do you have something for me?');
  const hello = lastOption(player, 1);
  assert.deepEqual(hello.getOptions(), ['Yes, I do.', 'Err... nope. Sorry.']);
  hello.execute(1);

  const setQuestion = lastOption(player);
  assert.equal(setQuestion.getTitle(), 'Would you like to trade in a entire set?');
  setQuestion.execute(1);

  const menu = lastOption(player);
  assert.equal(menu.getTitle(), 'What would you like to trade for?');
  assert.deepEqual(menu.getOptions(), ['Extra Crate.', 'Burnt Pages.']);
  menu.execute(2);

  const confirm = lastOption(player);
  assert.equal(confirm.getTitle(), 'Trade in 1x Pyromancer outfit for 250x burnt pages?');
  confirm.execute(1);

  assert.equal(player.inventory.getAmount(I.BURNT_PAGE), 250);
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) {
    assert.equal(player.inventory.getAmount(id), 0);
  }
});

test('a piece, the gloves and either torch are 50 pages each; an empty tome is 250', () => {
  const player = fakePlayer('Collector');
  player.inventory.adds(I.PYROMANCER_HOOD, 2);
  player.inventory.adds(I.PYROMANCER_GARB);
  player.inventory.adds(I.WARM_GLOVES);
  player.inventory.adds(Shared.ITEM.BRUMA_TORCH);
  player.inventory.adds(Shared.ITEM.BRUMA_TORCH_OFFHAND);
  player.inventory.adds(I.TOME_OF_FIRE_EMPTY_);
  const groups = [...Ignisia.PIECES, ...Ignisia.OTHER];
  const pages = groups.reduce((sum, group) => sum + Ignisia.countOf(player, group) * group.pages, 0);
  assert.equal(pages, 550, '2 hoods + garb + gloves + two torches + tome');
  for (const group of groups) {
    const count = Ignisia.countOf(player, group);
    if (count > 0) Ignisia.trade(player, 'pages', group, count);
  }
  assert.equal(player.inventory.getAmount(I.BURNT_PAGE), 550);
  assert.equal(player.inventory.getAmount(I.TOME_OF_FIRE_EMPTY_), 0);
});

test('a whole outfit crate carries five rolls; every other crate carries one', () => {
  const player = fakePlayer('Crafter');
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) {
    player.inventory.adds(id);
  }
  Ignisia.trade(player, 'crate', Ignisia.OUTFIT, 1);
  assert.equal(player.inventory.getAmount(I.EXTRA_SUPPLY_CRATE), 1, 'one crate, not five');
  player.inventory.adds(I.WARM_GLOVES);
  Ignisia.trade(player, 'crate', Ignisia.OTHER[0], 1);
  assert.equal(player.inventory.getAmount(I.EXTRA_SUPPLY_CRATE), 2);

  const setCrate = new (Shared.core().Item)(I.EXTRA_SUPPLY_CRATE, 1, {
    [Ignisia.CRATE_ROLLS_META]: 5,
  });
  assert.equal(Crates.rollsOf(setCrate), 5);
  assert.equal(Crates.rollsOf(new (Shared.core().Item)(I.EXTRA_SUPPLY_CRATE, 1)), 1);

  const original = Rewards.rollCrate;
  Rewards.rollCrate = () => ({ id: I.SHARK, amount: 1 });
  try {
    player.inventory.slots.fill(null);
    player.inventory.slots[0] = { id: I.EXTRA_SUPPLY_CRATE, amount: 1 };
    assert.equal(Crates.openCrate({ player, item: setCrate, slot: 0, itemId: I.EXTRA_SUPPLY_CRATE }), true);
    assert.equal(player.inventory.getAmount(I.SHARK), 5);
    assert.equal(player.inventory.getAmount(I.EXTRA_SUPPLY_CRATE), 0);
  } finally {
    Rewards.rollCrate = original;
  }
});

test('extra crate rolls never give a unique other than the dragon axe, nor pages', () => {
  const player = fighter('Opener');
  assert.equal(Rewards.rollCrate(player, () => 0).id, I.DRAGON_AXE);
  const forbidden = new Set([
    I.PHOENIX, I.TOME_OF_FIRE_EMPTY_, I.WARM_GLOVES, I.BRUMA_TORCH,
    I.PYROMANCER_GARB, I.PYROMANCER_HOOD, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS, I.BURNT_PAGE,
  ]);
  for (let i = 0; i < 1000; i++) {
    const reward = Rewards.rollCrate(player);
    if (reward) assert.ok(!forbidden.has(reward.id), `${reward.id} is not an extra-crate unique`);
  }
});

test('accepting a confirmation after equipping the item pays nothing', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');

  const player = new Player(null);
  player.setUsername('Stale');
  player.getSession = () => ({ sendClientPacket() {}, write() {} });
  player.getFrameUpdater = () => ({
    clearGroup() {}, shouldUpdate() { return true; }, interfaceTextMap: new Map(),
  });
  player.getInventory().adds(I.PYROMANCER_HOOD, 1);

  Ignisia.exchange({ player });
  const manager = player.getDialogueManager();
  assert.equal(manager.handleResume((231 << 16) | 5, 1), true, 'continue the NPC line');
  assert.equal(manager.handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 1), true, 'Yes, I do.');
  const menu = manager.getCurrent();
  assert.equal(menu.getTitle(), 'What would you like to trade your Pyromancer pieces for?');
  assert.equal(manager.handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 2), true, 'Burnt Pages.');

  const confirm = manager.getCurrent();
  assert.equal(confirm.getTitle(), 'Trade in 1x Pyromancer hood for 50x burnt pages?');
  const slot = player.getInventory().getItems().findIndex((item) => item.getId() === I.PYROMANCER_HOOD);
  EquipPacketListener.equip(player, I.PYROMANCER_HOOD, slot, Inventory.INTERFACE_ID);
  assert.equal(player.getEquipment().getAmount(I.PYROMANCER_HOOD), 1, 'the hood is worn');
  assert.ok(manager.isActive(), 'native equipping leaves the chatbox confirmation open');

  assert.equal(manager.handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 1), true, 'Yes.');
  assert.equal(player.getInventory().getAmount(I.BURNT_PAGE), 0, 'the stale offer pays nothing');
  assert.equal(player.getInventory().getAmount(I.PYROMANCER_HOOD), 0);
  assert.equal(player.getEquipment().getAmount(I.PYROMANCER_HOOD), 1);

  assert.equal(Ignisia.trade(player, 'crate', Ignisia.PIECES[0], 1), false, 'the crate path rechecks too');
  assert.equal(player.getInventory().getAmount(I.EXTRA_SUPPLY_CRATE), 0);
});

test('a stale outfit offer leaves every piece in place', () => {
  const player = fakePlayer('StaleOutfit');
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) {
    player.inventory.adds(id);
  }
  player.inventory.delete(I.PYROMANCER_GARB, 1);
  assert.equal(Ignisia.trade(player, 'pages', Ignisia.OUTFIT, 1), false);
  assert.equal(player.inventory.getAmount(I.BURNT_PAGE), 0);
  assert.equal(player.inventory.getAmount(I.PYROMANCER_HOOD), 1, 'nothing was removed');
  assert.equal(player.inventory.getAmount(I.PYROMANCER_ROBE), 1);
});

// 233/03262 (tick 2580): "You have a new high score! 8530" only when the round beats the player's best.
test('a round below the best score has no high-score line; a better one does', () => {
  const player = fakePlayer('Scorer');
  const scores = [];
  for (const points of [700, 600, 800]) {
    startRound();
    walkIn(player);
    player.messages.length = 0;
    Round.addPoints(player, points);
    Round.setEnergy(0);
    scores.push(player.messages.filter((m) => m.startsWith('You have a new high score!')));
  }
  assert.deepEqual(scores, [['You have a new high score! 700'], [], ['You have a new high score! 800']]);
});

test('the rewards owed are asked as minigame:points: unanswered as rolled, an answer replaces them', () => {
  const asked = [];
  let multiplier = 1;
  const probe = (request) => { asked.push({ ...request }); request.points *= multiplier; };
  const listeners = (hooks.custom['minigame:points'] ??= []);
  listeners.push(probe);
  const p = fakePlayer('Cart');
  try {
    Round.reward(p, 1000); // 1,000 points: exactly 3
    multiplier = 2;
    Round.reward(p, 1000);
  } finally {
    listeners.splice(listeners.indexOf(probe), 1);
  }
  assert.deepEqual(asked, [{ player: p, minigame: 'wintertodt', points: 3 }, { player: p, minigame: 'wintertodt', points: 3 }]);
  assert.equal(Round.rewardsOwed(p), 9);
  assert.equal(p.messages.at(-1), "You're owed an additional 6 rewards from the reward cart. You're now owed 9 rewards.");
});

/** Runs fn with World.getNpcsNear answering from `npcs` (radius and plane honoured) and World.getNpcs() refused. */
function withNpcsNear(World, npcs, fn) {
  const { getNpcs, getNpcsNear } = World;
  World.getNpcs = () => { throw new Error('walked every NPC slot'); };
  World.getNpcsNear = (at, radius) => npcs.filter((npc) => npc.getLocation().getZ() === at.getZ()
    && Math.max(Math.abs(npc.getLocation().getX() - at.getX()), Math.abs(npc.getLocation().getY() - at.getY())) <= radius);
  try {
    return fn();
  } finally {
    World.getNpcs = getNpcs;
    World.getNpcsNear = getNpcsNear;
  }
}

test("a corner's pyromancer is the NPC on its tile, found by a region query", () => {
  const npc = (x, y, index) => ({ getIndex: () => index, getLocation: () => new Location(x, y, 0) });
  const { x, y } = Shared.CORNERS[0].pyromancer;
  const pyromancer = npc(x, y, 4);
  const beside = npc(x + 1, y, 1);
  withNpcsNear(World, [beside, pyromancer], () => {
    assert.equal(Corners.pyromancerNpc(0), pyromancer);
    assert.equal(Corners.pyromancerNpc(1), null);
  });
});

test('1000-scale warmth damage and half-down hitsplat rounding match live rev 241-243 captures', () => {
  startRound();
  for (let i = 0; i < 3; i++) Corners.corner(i).brazier = Shared.BRAZIER.LIT;
  const withFourWarm = (fm) => {
    const p = fighter(`FM${fm}`, { firemaking: fm });
    for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) p.equipment.adds(id);
    return p;
  };
  // Verified across 7 normal-world rev 241-243 captures (rsprox.com: cbd8e505, eb32f3be, 8b9f6551, 4feea069, 4341f1a2, 123fb873, f809169e).
  const cases = [
    [51, 'standard', 117, 12],
    [51, 'brazier', 234, 23],
    [51, 'area', 351, 35],
    [53, 'brazier', 226, 23],
    [54, 'standard', 111, 11],
    [54, 'brazier', 222, 22],
    [54, 'area', 333, 33],
    [55, 'standard', 109, 11],
    [56, 'brazier', 214, 21],
    [57, 'standard', 105, 10], // .5 even rounds down
    [57, 'brazier', 210, 21],
    [57, 'area', 315, 31],     // .5 odd rounds down
    [58, 'brazier', 206, 21],  // .6 rounds up
    [63, 'standard', 95, 9],   // .5 odd rounds down
    [63, 'brazier', 190, 19],
    [79, 'standard', 75, 7],   // .5 odd rounds down
    [79, 'brazier', 150, 15],
  ];
  for (const [fm, kind, expectedLoss, expectedSplat] of cases) {
    const p = withFourWarm(fm);
    assert.equal(Warmth.warmthDamageFor(p, kind), expectedLoss, `FM ${fm} ${kind} warmth loss`);
    assert.equal(Warmth.damageFor(p, kind), expectedSplat, `FM ${fm} ${kind} hitsplat`);
  }
  const commands = {};
  require('../plugins/minigames/wintertodt/Commands.Wintertodt')({
    core: Shared.core(),
    registerCommand: (name, handler) => { commands[name] = handler; },
  });
  const p79 = withFourWarm(79);
  commands.wtinfo({ player: p79 });
  assert.ok(p79.messages.includes('Damage: cold 7 (-7.5%), shrapnel 15 (-15%), area 22 (-22.5%).'), JSON.stringify(p79.messages));
});

test('standard cold interrupts fletching on tick 0 and deals warmth damage 1 tick later (unless player left)', () => {
  startRound();
  const fletcher = fighter('Fletcher', { firemaking: 54 });
  for (const id of [I.PYROMANCER_HOOD, I.PYROMANCER_GARB, I.PYROMANCER_ROBE, I.PYROMANCER_BOOTS]) fletcher.equipment.adds(id);
  for (let i = 0; i < 3; i++) Corners.corner(i).brazier = Shared.BRAZIER.LIT;
  fletcher.inventory.adds(Shared.ITEM.KNIFE);
  fletcher.inventory.adds(Shared.ITEM.BRUMA_ROOT, 5);
  hooks.itemOnItem['Knife|Bruma root']({ player: fletcher });
  assert.equal(Shared.actionOf(fletcher), 'fletch');

  const ctx = { ticks: 5, energy: 3500, players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast };
  Attacks.standardAttack(fletcher, ctx);
  assert.equal(fletcher.spam.at(-1), Attacks.COLD_MESSAGE, 'tick 0: cold spam');
  assert.equal(Shared.actionOf(fletcher), null, 'tick 0: fletching interrupted immediately');
  assert.equal(Warmth.warmthOf(fletcher), 1000, 'tick 0: warmth not yet deducted');
  assert.equal(fletcher.splats.length, 0, 'tick 0: no hitsplat yet');

  ticks(1);
  assert.equal(Warmth.warmthOf(fletcher), 889, 'tick +1: exact -111 warmth');
  assert.equal(fletcher.splats.length, 1);
  assert.equal(fletcher.splats[0].damage, 11);

  // Leaving the prison before tick +1 cancels the pending cold hit.
  const leaver = fighter('Leaver', { firemaking: 54 });
  Attacks.standardAttack(leaver, ctx);
  leaver.location = new Location(1630, 3955, 0);
  ticks(1);
  assert.equal(Warmth.warmthOf(leaver), 1000, 'left prison before tick +1');
  assert.equal(leaver.splats.length, 0);

  // Concurrent lethal shrapnel on tick 0 prevents tick +1 cold hit from double-overcoming the player.
  const doomed = fighter('Doomed', { firemaking: 54 });
  Warmth.setWarmth(doomed, 100);
  Attacks.standardAttack(doomed, ctx);
  Warmth.hurt(doomed, 'brazier', Attacks.SHRAPNEL_MESSAGE);
  assert.equal(Warmth.warmthOf(doomed), 0);
  ticks(1);
  assert.equal(doomed.messages.filter((m) => m.includes('The cold of the Wintertodt has overcome you!')).length, 1, 'no duplicate overcome');
  assert.equal(doomed.splats.length, 1, 'no duplicate cold splat after already reaching 0 warmth');

  // Direct call without ctx is cancelled when the round resets before tick +1.
  const survivor = fighter('Survivor', { firemaking: 54 });
  Attacks.standardAttack(survivor);
  Round.endRound();
  ticks(1);
  assert.equal(Warmth.warmthOf(survivor), 1000, 'round reset cancelled tick +1 cold hit');
  assert.equal(survivor.splats.length, 0);
});

test('large brazier shatter hits the pyromancer at +1 tick; fall staggers +1/+3, Help saves on +0 or +2, and reset cancels stale timers', () => {
  startRound();
  const viewer = fighter('Watcher');
  Corners.setBrazier(SW, Shared.BRAZIER.LIT);

  const pyroTile = Shared.CORNERS[SW].pyromancer;
  const fakePyro = {
    splats: [],
    anims: [],
    chats: [],
    transforms: [],
    getIndex: () => 5296,
    getId: () => Shared.NPC.PYROMANCER,
    getLocation: () => new Location(pyroTile.x, pyroTile.y, 0),
    showHitsplat(damage, splat, health) { fakePyro.splats.push({ damage, splat, health }); },
    performAnimation(anim) { fakePyro.anims.push(anim.getId?.() ?? anim.id); },
    forceChat(text) { fakePyro.chats.push(text); },
    setNpcTransformationId(id) { fakePyro.transforms.push(id); },
  };

  withNpcsNear(World, [fakePyro], () => {
    const ctx = { players: Round.playersInPrison, isActive: Round.isActive, broadcast: Round.broadcast };
    const caCompleted = [];
    const caListener = (payload) => caCompleted.push(payload.task);
    (hooks.custom['combat-achievements:complete'] ??= []).push(caListener);
    Attacks.useRandom(() => 0.5); // between(7, 13) -> 10
    try {
      Attacks.largeBrazierAttack(SW, ctx);
      ticks(4);
      assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.BROKEN);
      assert.equal(fakePyro.splats.length, 0, 'pyromancer not yet hit on shatter tick');

      ticks(1);
      assert.equal(fakePyro.splats.length, 1, 'pyromancer hit 1 tick after shatter');
      assert.equal(fakePyro.splats[0].damage, 10);
      assert.deepEqual(fakePyro.splats[0].splat, { mine: 16, others: 17 });
      assert.equal(fakePyro.splats[0].health.current, 4);
      assert.ok(viewer.areaSounds.some(([id, x, y, r]) => id === Shared.SOUND.PYROMANCER_HIT && x === pyroTile.x && y === pyroTile.y && r === 10), 'area sound 513 range 10');

      // Second hit takes her from 4 -> 0 (clamped splat = 4), staggered fall at +1 and transform 7372 at +3.
      assert.equal(Corners.damagePyromancer(SW, 10, { onFall: ctx.broadcast }), true);
      assert.equal(fakePyro.splats[1].damage, 4, 'hitsplat clamped to remaining HP');
      assert.equal(fakePyro.splats[1].health.current, 0);
      assert.equal(Corners.corner(SW).pyromancerHealthy, true, 'tick 0: still healthy until tick +1');
      assert.equal(Corners.isDraining(SW), false, 'falling pyromancer does not drain on her fall tick');
      assert.equal(fakePyro.transforms.length, 0);

      // While pyromancerFalling is true, specialAttack will not target her and finishLighting will not light her brazier.
      Corners.setBrazier(SW, Shared.BRAZIER.UNLIT);
      const lighter = fighter('FallLighter');
      lighter.inventory.adds(Shared.ITEM.TINDERBOX);
      hooks.objects.Brazier.Light({ player: lighter, object: swBrazier });
      // Advance 1 tick: pyromancer falls on tick +1 (anim 7627, chat, sound 512, HUD 0).
      ticks(1);
      assert.equal(Corners.corner(SW).pyromancerHealthy, false, 'tick +1: incapacitated');
      assert.equal(Corners.roundEvents.pyromancerFell, true);
      assert.equal(fakePyro.anims.at(-1), Shared.ANIM.PYROMANCER_FALL);
      assert.equal(fakePyro.chats.at(-1), 'Arg, it got me!');
      assert.ok(viewer.areaSounds.some(([id, x, y, r]) => id === Shared.SOUND.PYROMANCER_DEATH && x === pyroTile.x && y === pyroTile.y && r === 3), 'area sound 512 range 3');
      assert.equal(fakePyro.transforms.length, 0, 'tick +1: not yet transformed to 7372');

      ticks(1);
      assert.equal(fakePyro.transforms.length, 0, 'tick +2: still playing fall animation');
      ticks(1);
      assert.equal(fakePyro.transforms.at(-1), Shared.NPC.INCAPACITATED_PYROMANCER, 'tick +3: transformed to 7372');
      assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT, 'brazier was not lit while she fell');

      // Healing via Help after +3 restores 14 HP with purple splat 6, consumes potion, awards 75 pts + Mummy!, and reverts to 7371.
      const healer = fighter('RealHealer');
      healer.inventory.adds(Shared.ITEM.REJUVENATION_4);
      hooks.npcs['Incapacitated Pyromancer'].Help({ player: healer, npc: fakePyro });
      assert.equal(fakePyro.transforms.at(-1), Shared.NPC.PYROMANCER);
      assert.equal(fakePyro.anims.at(-1), -1);
      assert.equal(fakePyro.splats.at(-1).damage, 14);
      assert.deepEqual(fakePyro.splats.at(-1).splat, { mine: 6, others: 6 });
      assert.deepEqual(fakePyro.splats.at(-1).health, { current: 14, max: 14 });
      assert.equal(Round.pointsOf(healer), 75);
      assert.equal(healer.inventory.getAmount(Shared.ITEM.REJUVENATION_3), 1);
      assert.deepEqual(caCompleted, ['Mummy!']);

      // Same-tick Help at tick +0 keeps +1 fall presentation (say, anim 7627, sound 512) while skipping
      // incapacitation, HUD flip, Mummy! CA, and the +3 transform to 7372.
      Corners.resetAll();
      caCompleted.length = 0;
      fakePyro.splats.length = 0;
      fakePyro.anims.length = 0;
      fakePyro.chats.length = 0;
      fakePyro.transforms.length = 0;
      viewer.areaSounds.length = 0;
      const saver = fighter('SameTickSaver');
      saver.inventory.adds(Shared.ITEM.REJUVENATION_2);
      let sameTickFallBroadcasts = 0;
      Corners.damagePyromancer(SW, 14, { onFall: () => { sameTickFallBroadcasts++; } });
      hooks.npcs.Pyromancer.Help({ player: saver, npc: fakePyro });
      ticks(1);
      assert.equal(fakePyro.chats.at(-1), 'Arg, it got me!', 'same-tick Help still plays +1 fall line');
      assert.equal(fakePyro.anims.at(-1), Shared.ANIM.PYROMANCER_FALL, 'same-tick Help still plays +1 anim 7627');
      assert.ok(viewer.areaSounds.some(([id, x, y, r]) => id === Shared.SOUND.PYROMANCER_DEATH && x === pyroTile.x && y === pyroTile.y && r === 3), 'same-tick Help still plays +1 area sound 512 range 3');
      assert.equal(sameTickFallBroadcasts, 0, 'same-tick Help skips onFall HUD flip');
      ticks(3);
      assert.equal(Corners.corner(SW).pyromancerHealthy, true, 'same-tick Help prevented incapacitation');
      assert.equal(Corners.roundEvents.pyromancerFell, false);
      assert.deepEqual(fakePyro.transforms, [], 'same-tick Help skipped +3 transform to 7372');
      assert.equal(fakePyro.splats.at(-1).damage, 14);
      assert.deepEqual(fakePyro.splats.at(-1).splat, { mine: 6, others: 6 });
      assert.equal(Round.pointsOf(saver), 75);
      assert.equal(saver.inventory.getAmount(Shared.ITEM.REJUVENATION_1), 1);
      assert.deepEqual(caCompleted, [], 'tick +0 save did not fall, so no Mummy! CA');

      // Mid-fall Help at tick +2 (after +1 fall, before +3 transform 7372, as in rev 242 54bac834@2733):
      // awards 75 pts + Mummy!, shows splat 6, restores HUD, and cancels the pending +3 transform to 7372.
      Corners.resetAll();
      caCompleted.length = 0;
      fakePyro.splats.length = 0;
      fakePyro.transforms.length = 0;
      const midHealer = fighter('MidFallHealer');
      midHealer.inventory.adds(Shared.ITEM.REJUVENATION_1);
      Corners.damagePyromancer(SW, 14, { onFall: ctx.broadcast });
      ticks(2);
      assert.equal(Corners.corner(SW).pyromancerHealthy, false);
      assert.deepEqual(fakePyro.transforms, [], 'still pre-transform at tick +2');
      hooks.npcs.Pyromancer.Help({ player: midHealer, npc: fakePyro });
      ticks(2);
      assert.equal(Corners.corner(SW).pyromancerHealthy, true);
      assert.equal(fakePyro.transforms.includes(Shared.NPC.INCAPACITATED_PYROMANCER), false, 'mid-fall Help cancelled +3 transform to 7372');
      assert.equal(fakePyro.transforms.at(-1), Shared.NPC.PYROMANCER);
      assert.equal(fakePyro.splats.at(-1).damage, 14);
      assert.deepEqual(fakePyro.splats.at(-1).splat, { mine: 6, others: 6 });
      assert.equal(Round.pointsOf(midHealer), 75);
      assert.equal(midHealer.inventory.getAmount(Shared.ITEM.REJUVENATION_1), 0);
      assert.deepEqual(caCompleted, ['Mummy!']);

      // Round reset + immediate restart cancels pending large-brazier +1 pyromancer shrapnel and pending fall (including presentation) without heal splat.
      fakePyro.splats.length = 0;
      fakePyro.anims.length = 0;
      fakePyro.chats.length = 0;
      fakePyro.transforms.length = 0;
      Corners.setBrazier(SW, Shared.BRAZIER.LIT);
      Attacks.largeBrazierAttack(SW, ctx);
      ticks(4);
      Corners.damagePyromancer(SW, 14, { onFall: ctx.broadcast });
      Round.endRound();
      Round.startRound();
      ticks(4);
      assert.equal(Corners.corner(SW).pyromancerHp, Corners.PYROMANCER_HITPOINTS, 'stale shatter +1 task cancelled by Attacks.reset');
      assert.equal(Corners.corner(SW).pyromancerHealthy, true, 'pending fall cancelled by resetAll');
      assert.equal(Corners.roundEvents.pyromancerFell, false);
      assert.equal(fakePyro.chats.includes('Arg, it got me!'), false, 'resetAll suppresses +1 fall line');
      assert.equal(fakePyro.anims.includes(Shared.ANIM.PYROMANCER_FALL), false, 'resetAll suppresses +1 fall anim');
      assert.equal(fakePyro.transforms.includes(Shared.NPC.INCAPACITATED_PYROMANCER), false, 'stale transform cancelled by resetAll');
      assert.equal(fakePyro.splats.filter((s) => s.splat.mine === 6).length, 0, 'resetAll emits no heal splat');

      // Real TaskManager order on fall tick: Round.tick() and an earlier lighting task run before wintertodt-pyro-fall;
      // the dying pyromancer does not drain, does not get re-targeted, and cannot have her brazier lit on her fall tick.
      Corners.setBrazier(SW, Shared.BRAZIER.UNLIT);
      const fallLighter = fighter('PreFallLighter');
      fallLighter.inventory.adds(Shared.ITEM.TINDERBOX);
      hooks.objects.Brazier.Light({ player: fallLighter, object: swBrazier });
      ticks(2); // Next tick is tick 3 of Light, scheduled before wintertodt-pyro-fall
      Corners.damagePyromancer(SW, 14, { onFall: ctx.broadcast });
      TaskManager.process();
      assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT, 'finishLighting did not light brazier on fall tick');
      assert.equal(Corners.corner(SW).pyromancerHealthy, false);

      Corners.resetAll();
      Round._round.watchers.clear();
      Corners.setBrazier(SW, Shared.BRAZIER.LIT);
      Corners.corner(SW).resumeAt = 0;
      Round._round.energy = 100;
      Round._round.ticks = 4;
      Corners.damagePyromancer(SW, 14, { onFall: ctx.broadcast });
      const seqRolls = [0.9, 0.0, 0.9]; // roll > energy -> specialAttack, corner 0 (SW), >= 0.5 -> pyromancerAttack
      Attacks.useRandom(() => seqRolls.shift() ?? 0.5);
      Attacks.tick = attacksTick;
      try {
        Round.tick();
      } finally {
        Attacks.tick = () => {};
      }
      assert.equal(seqRolls.length, 0, 'real Attacks.tick executed specialAttack');
      assert.equal(Round._round.energy, 100, 'falling pyromancer did not drain energy on Round.tick');
      assert.equal(Corners.corner(SW).pyromancerTargeted, false, 'specialAttack did not target falling pyromancer');
      TaskManager.process();
      assert.equal(Corners.corner(SW).pyromancerHealthy, false);
    } finally {
      hooks.custom['combat-achievements:complete'].splice(hooks.custom['combat-achievements:complete'].indexOf(caListener), 1);
      Attacks.useRandom(Math.random);
    }
  });
});

test('Light clicked again while lighting only says so, and the first click still lights it on time', () => {
  // rsprox.com, rev 243, f74b0af3e9ff4407b88770173f076858@876-880: clicks on ticks 876 and 878, lit on 880.
  startRound();
  const player = fighter('Twice');
  player.inventory.adds(Shared.ITEM.TINDERBOX);
  const click = () => hooks.objects.Brazier.Light({ player, object: swBrazier });
  click();
  const animations = player.animations.length;
  ticks(1);
  click();
  assert.deepEqual(player.messages, ["You're already lighting the brazier."]);
  ticks(1);
  click();
  assert.equal(player.animations.length, animations, 'the lighting motion does not start over');
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.LIT, '3 ticks after the first click');
  assert.equal(player.messages.at(-1), 'You light the brazier.');
  assert.equal(Round.pointsOf(player), 25, 'one reward');
  assert.equal(player.xp, 6 * 99);
  // Once it is done, a brazier that has gone out can be lit again.
  Corners.setBrazier(SW, Shared.BRAZIER.UNLIT);
  click();
  ticks(3);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.LIT);
  assert.equal(Round.pointsOf(player), 50);
});

test('a player who just walked up lights, fixes and feeds 3 ticks after the last step', () => {
  // rsprox.com, rev 243: f74b0af3@2384-2387 (light), e6ecb2e2@4777-4780 (fix), f74b0af3@200-203 (feed).
  // The core runs the click the tick after the last step, so 2 ticks are left.
  startRound();
  const player = fighter('Walker');
  player.inventory.adds(Shared.ITEM.TINDERBOX).adds(Shared.ITEM.HAMMER).adds(Shared.ITEM.BRUMA_ROOT).adds(Shared.ITEM.BRUMA_ROOT);
  const arrive = (action, object) => {
    player.justArrived = true;
    action({ player, object });
    player.justArrived = false;
  };
  Corners.setBrazier(SW, Shared.BRAZIER.BROKEN);
  arrive(hooks.objects.Brazier.Fix, swBrazier);
  assert.equal(player.animations.at(-1), Shared.ANIM.FIX, 'the motion starts at once');
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.BROKEN);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);

  arrive(hooks.objects.Brazier.Light, swBrazier);
  assert.equal(player.animations.at(-1), Shared.ANIM.LIGHT_TINDERBOX);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.UNLIT);
  ticks(1);
  assert.equal(Corners.corner(SW).brazier, Shared.BRAZIER.LIT);

  const roots = () => player.inventory.getAmount(Shared.ITEM.BRUMA_ROOT);
  arrive(hooks.objects['Burning brazier'].Feed, swBrazier);
  assert.equal(player.animations.at(-1), Shared.ANIM.FEED);
  ticks(1);
  assert.equal(roots(), 2);
  ticks(1);
  assert.equal(roots(), 1, 'the first root 3 ticks after the last step');
  ticks(2);
  assert.equal(roots(), 1);
  ticks(1);
  assert.equal(roots(), 0, 'and every 3 ticks from there');
});

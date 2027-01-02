// Run after `yarn build`: node --test tests/nightmare-zone.test.cjs
//
// Nightmare Zone against the rsprox recordings (234/03279: Dominic, the dream menus, the coffer,
// the barrels; 224/01512: a Practice dream from the vial to the arena's potion) and the Wiki (the
// bosses, points, a death in a dream).
const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const { TimerRepository } = require('../dist/util/timers/TimerRepository');
const { World } = require('../dist/game/World');
/** The next game tick, as far as a once-a-tick check sees. */
const nextTick = () => { World.processCycle++; };

let Common, Dominic, Coffer, Dream, Potions, PowerUps, hooks, core;

/** Name hooks run in turn until one takes the click, as the plugin manager does. */
function chain(map, key, fn) {
  const prior = map.get(key);
  map.set(key, prior ? (event) => prior(event) || fn(event) : fn);
}

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  hooks = { objects: new Map(), npcs: new Map(), items: new Map(), events: {}, death: [], drops: [], npcDeath: [], playerHit: [], npcHit: [], canBank: [] };
  const api = {
    core,
    persistAttribute() {},
    displacedAttribute() {},
    emitCanDrink: (player) => player.canDrink !== false,
    onObjectInteraction: (name, actions) => { for (const [op, fn] of Object.entries(actions)) chain(hooks.objects, `${name}:${op}`, fn); },
    onNpcInteraction: (name, actions) => { for (const [op, fn] of Object.entries(actions)) chain(hooks.npcs, `${name}:${op}`, fn); },
    onNpcDeath: (fn) => hooks.npcDeath.push(fn),
    onItemAction: (name, actions) => { for (const [op, fn] of Object.entries(actions)) chain(hooks.items, `${name}:${op}`, fn); },
    onItemOnItem() {},
    onPlayerHitModify: (fn) => hooks.playerHit.push(fn),
    onNpcHitModify: (fn) => hooks.npcHit.push(fn),
    onPlayerDeath: (fn) => hooks.death.push(fn),
    onShouldDropItemsOnDeath: (fn) => hooks.drops.push(fn),
    onPlayerLogin: (fn) => (hooks.login ??= []).push(fn),
    onPlayerLogout: (fn) => (hooks.logout ??= []).push(fn),
    onPlayerDisconnect: (fn) => (hooks.disconnect ??= []).push(fn),
    onCanBank: (fn) => hooks.canBank.push(fn),
    onInterfaceActionClick: (fn) => { hooks.click = fn; },
    onCustomEvent: (name, fn) => { const prior = hooks.events[name]; hooks.events[name] = prior ? (e) => { prior(e); fn(e); } : fn; },
    emitCustomEvent: (name, payload) => {
      if (name === 'quest:is-complete') payload.complete = payload.player.quests?.has(payload.key) ?? false;
      else if (name === 'ironman:mode') payload.mode = payload.player.ironman ? 'ironman' : 'none';
      else hooks.events[name]?.(payload);
    },
    registerArea: (area) => { hooks.enclosure = area; },
    onInterfaceActionButton: (ids, fn) => { for (const id of [].concat(ids)) (hooks.buttons ??= new Map()).set(id, fn); },
  };
  require('../plugins/minigames/NightmareZone.plugin').register(api);
  require('../plugins/achievements/diaries/ArdougneSalveDiary.AchievementDiaries').register(api);
  const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
  const AchievementDiaries = require('../plugins/achievements/AchievementDiaries.plugin');
  Progress(api);
  api.onCustomEvent('diary:task', AchievementDiaries._test.onTask);
  Common = require('../plugins/minigames/nightmarezone/Common.NightmareZone');
  Dominic = require('../plugins/minigames/nightmarezone/Dominic.NightmareZone');
  Coffer = require('../plugins/minigames/nightmarezone/Coffer.NightmareZone');
  Dream = require('../plugins/minigames/nightmarezone/Dream.NightmareZone');
  Potions = require('../plugins/minigames/nightmarezone/Potions.NightmareZone');
  PowerUps = require('../plugins/minigames/nightmarezone/PowerUps.NightmareZone');
  Dream.engine.attack = (npc, player) => { npc.target = player; };
  Dream.engine.free = () => true;
});

beforeEach(() => {
  for (const player of [...Dream.dreams.keys()]) Dream.wake({ player });
  ticks(2);
});

function container(capacity = 28) {
  const slots = [];
  // Like Inventory, return the same item until the slot is replaced.
  const items = new WeakMap();
  function itemFor(s) {
    if (!items.has(s)) items.set(s, { getId: () => s.id, getAmount: () => s.amount, getMeta: () => s.meta ?? null });
    return items.get(s);
  }
  return {
    slots,
    add(item) { const stacks = item.getId() === 995; const slot = stacks && slots.find((s) => s.id === item.getId() && s.amount > 0); if (slot) slot.amount += item.getAmount(); else slots.push({ id: item.getId(), amount: item.getAmount() }); },
    delete(id, amount = 1) { for (const s of slots) { if (s.id !== id || amount <= 0) continue; const n = Math.min(s.amount, amount); s.amount -= n; amount -= n; } },
    getAmount: (id) => slots.filter((s) => s.id === id).reduce((sum, s) => sum + s.amount, 0),
    getAddableAmount: (item) => item.getAmount(),
    getFreeSlots: () => capacity - slots.filter((s) => s.amount > 0).length,
    getItems: () => slots.map((s) => (s.amount > 0 ? itemFor(s) : null)),
    setItem(slot, item) { slots[slot] = { id: item.getId(), amount: item.getAmount(), meta: item.getMeta?.() ?? null }; },
    refreshItems() {},
  };
}

const QUESTS = () => Common.data.bosses.map((boss) => boss.quest);

function fakePlayer({ quests = QUESTS().slice(0, 12), coins = 0 } = {}) {
  const attributes = new Map();
  const p = {
    location: new Location(2608, 3116, 0), messages: [], varbits: new Map(), varps: new Map(), texts: new Map(), pages: [], worn: [],
    quests: new Set(quests), inventory: container(),
    isPlayer: () => true, getAsPlayer: () => p, isRegistered: () => true, getUsername: () => 'Dreamer',
    getLocation: () => p.location, moveTo(l) { p.location = l; }, setLocation(l) { p.location = l; }, getArea: () => p.area, setArea(a) { p.area = a; },
    getPrivateArea: () => null, getIndex: () => 1,
    timers: new TimerRepository(), getTimers: () => p.timers,
    getAttribute: (k) => attributes.get(k), setAttribute: (k, v) => attributes.set(k, v),
    getInventory: () => p.inventory,
    getEquipment: () => ({ getItems: () => p.worn }),
    sendMessage: (m) => p.messages.push(m),
    hp: 99, levels: {}, damage: [], special: 0,
    getHitpoints: () => p.hp, heal(amount) { p.hp = Math.min(99, p.hp + amount); },
    performAnimation() {}, setSpecialPercentage(v) { p.special = v; }, getSpecialPercentage: () => p.special,
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => { for (const h of hits) { p.damage.push(h.getDamage()); p.hp -= h.getDamage(); } } }) }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => p.levels[skill.getName?.() ?? skill] ?? 99,
      getMaxLevel: () => 99,
      setCurrentLevel(skill, level) { p.levels[skill.getName?.() ?? skill] = level; return this; },
      // As SkillManager: up by `amount`, capped at `max`, never lowering a level already past it.
      increaseCurrentLevel(skill, amount, max) {
        const key = skill.getName?.() ?? skill, current = p.levels[key] ?? 99;
        if (current < max) p.levels[key] = Math.min(max, current + amount);
      },
    }),
    getEnteredAmountAction() { return p.amount; },
    setEnteredAmountAction(action) { p.amount = action; },
    getDialogueManager: () => (p.dialogue ??= dialogueManager(p)),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { p.varbits.set(id, value); return sender; },
        sendConfig: (id, value) => { p.varps.set(id, value); return sender; },
        sendString: (text, id) => { p.texts.set(id, text); return sender; },
        sendSubInterface: () => sender, closeSubInterface: () => sender, sendInterfaceScript: () => sender,
        mountSubInterface(targetUid, groupId) { return p.shop = { targetUid, groupId }; },
        getSubInterfaceAt: (target) => !p.shopClosed && p.shop?.targetUid === target ? p.shop : undefined,
        isSubInterfaceOpen: () => p.shopClosed !== true,
        sendInterface: (id) => { p.interface = id; return sender; },
        sendClientScript: (id, ...args) => { p.script = [id, ...args]; return sender; },
        sendInterfaceFlagsRange: () => sender, sendInterfaceRemoval: () => sender, sendSound: () => sender, sendSong: () => sender,
        sendEnterAmountPrompt: (text) => { p.prompt = text; return sender; },
        sendInventory: (id, capacity, items) => { (p.invs ??= {})[id] = items; return sender; },
      };
      return sender;
    },
  };
  if (coins) p.inventory.add(new core.Item(995, coins));
  return p;
}

function dialogueManager(p) {
  return {
    entries: null, index: -1,
    startDialogues(builder) { this.entries = builder.getDialogues(); this.startDialogue(0); },
    startDialogue(i) {
      this.index = i;
      const page = this.entries?.get(i);
      if (!page) { this.entries = null; return; }
      if (page.constructor.name === 'ActionDialogue') page.send(p);
      else if (page.constructor.name !== 'OptionDialogue') p.pages.push(page);
    },
    reset() { this.entries = null; this.index = -1; },
    current() { return this.entries?.get(this.index); },
    continueAll() { for (let n = 0; n < 200 && this.entries && this.current()?.constructor.name !== 'OptionDialogue'; n++) this.startDialogue(this.index + 1); },
    options() { return this.current()?.getOptions(); },
    title() { return this.current()?.getTitle(); },
    choose(option) { const menu = this.current(); this.reset(); menu.execute(option); },
  };
}

const pageText = (page) => page.text ?? page.getText?.();
const varbit = (p, name) => p.varbits.get(core.CacheDefinitions.getVarbitId(name));
const DOMINIC = { getId: () => 1120 };

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

function talk(p) {
  p.pages.length = 0;
  assert.ok(hooks.npcs.get('Dominic Onion:Talk-to')({ player: p, npc: DOMINIC }));
  p.getDialogueManager().continueAll();
}

/** Talk-to, "Can I choose a dream?", then `path` through the menus. */
function chooseDream(p, ...path) {
  talk(p);
  p.getDialogueManager().choose(4);
  p.getDialogueManager().continueAll();
  for (const option of path) {
    p.getDialogueManager().choose(option);
    p.getDialogueManager().continueAll();
  }
}

test('Dominic: the recorded greeting and menu; "Who are you?" and back to the menu', () => {
  const p = fakePlayer();
  talk(p);
  assert.equal(pageText(p.pages[0]), 'Welcome to the Nightmare Zone! Would you like me to create a dream for you?');
  assert.deepEqual(p.getDialogueManager().options(), ['Who are you?', 'What is this place?', 'Can you tell me about the dreams?', 'Can I choose a dream?', "I'll come back another time."]);
  p.getDialogueManager().choose(1);
  p.getDialogueManager().continueAll();
  assert.equal(pageText(p.pages.at(-1)), 'Good times...');
  assert.equal(p.getDialogueManager().title(), 'Select an option');
});

test('an Endurance dream, normal: the price, "Agree to pay 1,000 coins?", prepared (code 124) and nothing taken yet', () => {
  const p = fakePlayer();
  chooseDream(p, 2, 1);
  assert.match(pageText(p.pages.at(-1)), /^For an Endurance dream, normal mode, I'll want 1,000 coins\./);
  assert.equal(p.getDialogueManager().title(), 'Agree to pay 1,000 coins?');
  p.getDialogueManager().choose(1);
  p.getDialogueManager().continueAll();
  assert.equal(varbit(p, 'nzone_purchaseddream'), 124);
  assert.match(pageText(p.pages.at(-1)), /I'll deduct 1,000 coins from the coffer when you do\.$/);
  // Op3 with a dream prepared offers to cancel it.
  p.pages.length = 0;
  hooks.npcs.get('Dominic Onion:Dream')({ player: p, npc: DOMINIC });
  p.getDialogueManager().continueAll();
  assert.equal(pageText(p.pages[0]), "I've already created a dream for you. Do you want me to cancel it?");
  p.getDialogueManager().choose(1);
  p.getDialogueManager().continueAll();
  assert.equal(varbit(p, 'nzone_purchaseddream'), 0);
});

test('Practice: the boss list, an unfinished quest shown "not complete"; Trapped Soul is code 47', () => {
  const p = fakePlayer();
  chooseDream(p, 1, 1);
  const [, , title, labels] = p.script;
  assert.equal(title, 'Practice: Normal mode');
  const list = labels.split('|');
  assert.equal(list.length, 50);
  assert.equal(list[0], 'The Ascent of Arceuus: Trapped Soul');
  assert.equal(list[49], 'Dream Mentor: <col=ff0000>not complete</col>');
  hooks.click({ player: p, groupId: core.CacheDefinitions.getInterfaceId('menu'), childId: 3, slot: 0, handled: false });
  assert.equal(varbit(p, 'nzone_purchaseddream'), 47);
});

test('a dream needs five of the quests (Wiki)', () => {
  const p = fakePlayer({ quests: QUESTS().slice(0, 2) });
  chooseDream(p);
  assert.ok(p.messages.includes(Common.message('notEnoughQuests', { needed: 5 })));
});

test('the five are quests, not bosses: four quests with fifteen bosses get no dream from his talk or from the vial', () => {
  const four = ['recipe_for_disaster', 'desert_treasure_i', 'dream_mentor', 'vampyre_slayer'];
  const p = fakePlayer({ quests: four });
  assert.equal(Common.unlockedBosses(p).length, 15);
  const refusal = Common.message('notEnoughQuests', { needed: 5 });
  chooseDream(p);
  assert.deepEqual(p.messages, [refusal]);
  Common.setCoffer(p, 10_000);
  Common.setPreparedDream(p, { mode: 'endurance', difficulty: 'normal' });
  Dream.start(p);
  assert.deepEqual(p.messages, [refusal, refusal]);
  assert.equal(Common.coffer(p), 10_000, 'no fee');
  assert.equal(Dream.dreams.has(p), false);
  p.quests.add('fight_arena');
  Dream.start(p);
  assert.equal(Dream.dreams.has(p), true);
  assert.equal(Common.coffer(p), 9_000);
});

test('the coffer: "The coffer is empty.", Deposit money., in thousands (nzone_cash 10000 for 10,000,000)', () => {
  const p = fakePlayer({ coins: 10_000_500 });
  hooks.objects.get("Dominic's coffer:Use")({ player: p });
  assert.equal(pageText(p.pages[0]), 'The coffer is empty.');
  p.getDialogueManager().continueAll();
  assert.equal(p.getDialogueManager().title(), "Dominic's Coffer (Empty)");
  assert.deepEqual(p.getDialogueManager().options(), ['Deposit money.', 'Cancel.']);
  p.getDialogueManager().choose(1);
  assert.equal(p.prompt, 'How much do you wish to deposit? (10,000,500)');
  p.amount.execute(10_000_500);
  assert.equal(varbit(p, 'nzone_cash'), 10000);
  assert.equal(Common.coffer(p), 10_000_000);
  assert.equal(p.inventory.getAmount(995), 500, 'only whole thousands go in');
  assert.equal(p.getDialogueManager().title(), "Dominic's Coffer (10,000,000 coins)");
  assert.deepEqual(p.getDialogueManager().options(), ['Deposit money.', 'Withdraw money.', 'Cancel.']);
});

test('a locked Bank PIN comes before the coffer opens (Wiki: Bank_PIN), then Use resumes', (t) => {
  const requests = [];
  hooks.events['bank-pin:guard'] = (request) => { requests.push(request); request.locked = true; };
  t.after(() => { delete hooks.events['bank-pin:guard']; });
  const p = fakePlayer({ coins: 5000 });
  hooks.objects.get("Dominic's coffer:Use")({ player: p });
  assert.equal(p.pages.length, 0, 'nothing shows before the PIN');
  assert.deepEqual(requests.map((request) => request.feature), ['nmz-coffer']);
  delete hooks.events['bank-pin:guard'];
  requests[0].resume();
  assert.equal(pageText(p.pages[0]), 'The coffer is empty.');
});

test('the vial: "Start dream", the fee from the coffer, then the arena, a boss and points; the potion wakes you', () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(p, 5000);
  Common.setPreparedDream(p, { mode: 'endurance', difficulty: 'normal' });
  hooks.objects.get('<col=ff9040>Potion:Drink')({ player: p, object: { getId: () => core.CacheDefinitions.getLocId('nzone_lobby_vial') } });
  assert.equal(p.getDialogueManager().title(), 'Start dream: Endurance');
  p.getDialogueManager().choose(1);
  assert.equal(Common.coffer(p), 4000);
  ticks(3);
  assert.ok(p.messages.includes('Welcome to the Nightmare Zone.'));
  const state = Dream.dreams.get(p);
  assert.deepEqual([p.location.getX() - state.area.getBaseX() + state.area.origin[0], p.location.getY() - state.area.getBaseY() + state.area.origin[1]], [2276, 4680]);
  assert.equal(varbit(p, 'nzone_purchaseddream'), 0);
  ticks(Common.data.arena.firstSpawnTicks);
  const [boss] = state.npcs;
  assert.equal(boss.getId(), core.CacheDefinitions.getNpcId('nzone_arceuusquest_soul_normal'));
  Dream.bossDied({ npc: boss });
  assert.equal(varbit(p, 'nzone_currentpoints'), 183, "every boss unlocked: the full figure, on the dream's counter");
  assert.equal(Common.points(p), 0, 'paid when the dream ends');
  assert.ok(Dream.wake({ player: p }));
  assert.equal(Common.points(p), 183);
  assert.equal(varbit(p, 'nzone_currentpoints'), 0);
  assert.deepEqual([p.location.getX(), p.location.getY()], [2608, 3115]);
  assert.equal(Dream.dreams.has(p), false);
});

test("the dream plays Attack 1 for the whole dream, not the copied map tiles' Attack 5 (224/01512 [243])", () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setPreparedDream(p, { mode: 'practice', difficulty: 'normal', boss: 6 });
  Dream.start(p);
  ticks(3);
  const state = Dream.dreams.get(p);
  const [x, y] = Common.data.arena.start;
  assert.deepEqual(core.Music.tracksAt(x, y, 0, false), [28], "the arena map's own track, which the instance would play");
  assert.equal(state.area.getMusicTrack(p), 24, "the session plays the area's track over the tiles'");
  Dream.wake({ player: p });
});

test("bosses with several forms fight through them all (Witch's experiment); a death in a dream is safe", () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setPreparedDream(p, { mode: 'practice', difficulty: 'normal', boss: 6 });
  Dream.start(p);
  ticks(3 + Common.data.arena.firstSpawnTicks);
  const state = Dream.dreams.get(p);
  for (const form of ['shapeshifterglob', 'shapeshifterspider', 'shapeshifterbear', 'shapeshifterwolf']) {
    const [npc] = state.npcs;
    assert.equal(npc.getId(), core.CacheDefinitions.getNpcId(`nzone_${form}_normal`));
    Dream.bossDied({ npc });
  }
  assert.equal(state.npcs.size, 0);
  assert.equal(Common.points(p), 0, 'Practice gives no points');
  const again = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(again, 6000);
  Common.setPreparedDream(again, { mode: 'rumble', difficulty: 'hard' });
  Dream.start(again);
  ticks(3 + Common.data.arena.firstSpawnTicks);
  assert.equal(Dream.dreams.get(again).npcs.size, Common.data.rumbleBosses);
  const event = { player: again, handled: false };
  for (const fn of hooks.death) fn(event);
  assert.equal(event.handled, true);
  assert.equal(Dream.dreams.has(again), false);
  assert.deepEqual([again.location.getX(), again.location.getY()], [2608, 3115]);
});

// ------------------------------------------------------------------ potions and power-ups

/** A player in a running Rumble with every boss unlocked. */
function dreamer() {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(p, 2000);
  Common.setPreparedDream(p, { mode: 'rumble', difficulty: 'normal' });
  Dream.start(p);
  ticks(3);
  return p;
}

const drink = (p, id) => hooks.items.get(`${core.CacheDefinitions.getItem(id).name}:Drink`)({ player: p, itemId: id });

test("absorption: only in a dream; 50 a dose up to 1,000; it takes monsters' damage first and is gone after the dream", () => {
  const outside = fakePlayer();
  outside.inventory.add(new core.Item(11734, 1));
  assert.ok(drink(outside, 11734));
  assert.ok(outside.messages.includes(Common.message('onlyInDream')));
  assert.equal(outside.inventory.getAmount(11734), 1);
  const p = dreamer();
  p.inventory.add(new core.Item(11734, 1));
  drink(p, 11734);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 50);
  assert.equal(p.inventory.getAmount(11735), 1, 'the next dose is left');
  for (let i = 0; i < 25; i++) {
    p.inventory.add(new core.Item(11737, 1));
    nextTick(); // one dose a tick
    drink(p, 11737);
  }
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 1000, 'capped');
  let total = 30;
  const hit = { getTotalDamage: () => total, setTotalDamage(d) { total = d; }, getAttacker: () => ({ isNpc: () => true }) };
  for (const fn of hooks.playerHit) fn({ player: p, hit });
  assert.equal(total, 0);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 970);
  Dream.wake({ player: p });
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 0);
});

// Wiki (Nightmare Zone, Benefits): the dream potions "excluding overloads" can be drunk "extremely quickly" without
// delaying hits, at herb-cleaning speed and mixed with food. Overload keeps the normal potion delay.
test("absorption, super magic and super ranging: no potion or food delay, one dose a tick, none stunned or barred", () => {
  const p = dreamer();
  p.inventory.add(new core.Item(11737, 4));
  nextTick();
  drink(p, 11737);
  drink(p, 11737);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 50, 'a second dose the same tick does nothing');
  assert.equal(p.inventory.getAmount(11737), 3);
  assert.equal(p.getTimers().has(core.TimerKey.POTION), false, 'no potion delay');
  assert.equal(p.getTimers().has(core.TimerKey.FOOD), false, 'and no food delay');
  nextTick();
  drink(p, 11737);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 100, 'the next tick takes another dose');
  for (const [id, skill] of [[11726, 'Magic'], [11722, 'Ranged']]) {
    p.inventory.add(new core.Item(id, 1));
    p.getTimers().registers(core.TimerKey.POTION, 3); // another potion's delay doesn't hold these back either
    nextTick();
    drink(p, id);
    assert.equal(p.levels[skill], 99 + 14 + 5, `${skill} boosted at once`);
    p.getTimers().cancel(core.TimerKey.POTION);
  }
  nextTick();
  p.getTimers().registers(core.TimerKey.STUN, 5);
  drink(p, 11737);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 100, 'not while stunned');
  assert.equal(p.messages.at(-1), "You're currently stunned and cannot use potions.");
  p.getTimers().cancel(core.TimerKey.STUN);
  p.canDrink = false;
  drink(p, 11737);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 100, 'not where drinking is barred');
  assert.equal(p.messages.at(-1), 'You cannot use potions here.');
  Dream.wake({ player: p });
});

test("overload keeps the potion delay and the food delay, and is refused while stunned before its own checks", () => {
  const p = dreamer();
  p.inventory.add(new core.Item(11730, 1));
  p.hp = 50;
  p.getTimers().registers(core.TimerKey.STUN, 5);
  drink(p, 11730);
  assert.equal(p.messages.at(-1), "You're currently stunned and cannot use potions.", 'the stun is told first');
  p.getTimers().cancel(core.TimerKey.STUN);
  p.hp = 99;
  p.getTimers().registers(core.TimerKey.POTION, 3);
  drink(p, 11730);
  assert.equal(varbit(p, 'nzone_overload_potion_effects') ?? 0, 0, "not inside another potion's delay");
  p.getTimers().cancel(core.TimerKey.POTION);
  drink(p, 11730);
  assert.equal(varbit(p, 'nzone_overload_potion_effects'), 20);
  assert.equal(p.getTimers().has(core.TimerKey.POTION), true, 'it sets the potion delay');
  assert.equal(p.getTimers().has(core.TimerKey.FOOD), true, 'and the food delay');
  Dream.wake({ player: p });
});

test('a restart mid-dream: logging in still marked as dreaming wakes the player by Dominic, effects gone', () => {
  const p = fakePlayer();
  p.location = new Location(9000, 9000, 0); // the gone dream's instance tiles
  p.setAttribute('nightmare-zone:in-dream', true);
  p.setAttribute('nightmare-zone:absorb', 500);
  p.levels.Strength = 118;
  p.inventory.add(new core.Item(11721, 1));
  for (const fn of hooks.login) fn({ player: p });
  assert.equal(p.inventory.getAmount(11721), 0, 'no (nz) pickaxe kept');
  const [x, y, z] = Common.data.lobby.afterDream;
  assert.deepEqual([p.location.getX(), p.location.getY(), p.location.getZ()], [x, y, z ?? 0], 'by Dominic');
  assert.equal(p.getAttribute('nightmare-zone:in-dream'), false);
  assert.equal(varbit(p, 'nzone_absorb_potion_effects'), 0, 'absorption gone');
  const outside = fakePlayer();
  const start = outside.location;
  for (const fn of hooks.login) fn({ player: outside });
  assert.equal(outside.location, start, 'a player not dreaming stays put');
});

/** The same save loaded into a new player after a restart: no logout ran, and this server has no dream for it. */
function restarted(p) {
  const back = fakePlayer({ quests: [...p.quests] });
  back.getAttribute = p.getAttribute;
  back.setAttribute = p.setAttribute;
  back.location = p.location;
  return back;
}

test("a restart mid-dream pays the dream's points at the next login, once", () => {
  const p = dreamer();
  ticks(Common.data.arena.firstSpawnTicks);
  // A boss with several forms pays only for its last one: kill until the counter shows points.
  for (let i = 0; i < 10 && !(varbit(p, 'nzone_currentpoints') > 0); i++) Dream.bossDied({ npc: [...Dream.dreams.get(p).npcs][0] });
  const earned = varbit(p, 'nzone_currentpoints');
  assert.ok(earned > 0);
  const before = Common.points(p);
  const back = restarted(p); // a new player object: this server has no dream for it
  for (const fn of hooks.login) fn({ player: back });
  assert.equal(Common.points(back), before + earned, 'the points gathered before the restart');
  const [x, y] = Common.data.lobby.afterDream;
  assert.deepEqual([back.location.getX(), back.location.getY()], [x, y], 'by Dominic');
  for (const fn of hooks.login) fn({ player: back });
  assert.equal(Common.points(back), before + earned, 'a second login pays nothing more');
});

test('a restart during the entry fade gives the fee back and keeps the dream prepared', () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(p, 5000);
  Common.setPreparedDream(p, { mode: 'endurance', difficulty: 'normal' });
  Dream.start(p);
  ticks(1);
  assert.equal(Common.coffer(p), 4000);
  assert.equal(Common.preparedDream(p), null, 'the vial is emptied a tick into the fade');
  const back = restarted(p);
  for (const fn of hooks.login) fn({ player: back });
  assert.equal(Common.coffer(back), 5000, 'the fee is back');
  assert.deepEqual(Common.preparedDream(back), { mode: 'endurance', difficulty: 'normal' });
  assert.equal(Common.points(back), 0);
  for (const fn of hooks.login) fn({ player: back });
  assert.equal(Common.coffer(back), 5000, 'refunded once');
});

test('real executeHit protects before absorption spends points', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
  const { CombatType } = require('../dist/game/content/combat/CombatType');

  const channel = { isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(2608, 3116, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setHitpoints(99);
  player.setAutoRetaliate(false);
  player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
  player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  player.setAttribute('nightmare-zone:absorb', 50);

  const npc = new core.NPC(1, new core.Location(2608, 3117, 0));
  npc.setRegistered(true);
  npc.setHitpoints(100);

  const method = { type: () => CombatType.MELEE, accuracyDefenceType: () => undefined, handleAfterHitEffects() {} };
  const hit = new PendingHit(npc, player, method, {
    damage: 20, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  });

  Common.dreams.set(player, { player });
  PluginManager.createApi('NightmareZoneOrderRegression').onPlayerHitModify(Potions.absorb);
  try {
    CombatFactory.executeHit(hit);
  } finally {
    Common.dreams.delete(player);
  }

  assert.equal(Potions.absorbOf(player), 50, 'the prayer blocked the 20 before absorption could spend points');
  assert.equal(player.getHitpoints(), 99, 'the protected hit dealt no damage');
});

// The shared potion rule (ConsumableEffects.boostSkill, 226/01696.txt): a drained stat gains the boost from its
// current level; one between base and the cap goes to the cap; one past the cap is left alone.
test('super ranging and overload add to a drained level, up to base + boost, like every other potion', () => {
  const p = dreamer();
  p.inventory.add(new core.Item(11722, 3));
  for (const [before, after] of [[60, 60 + 14 + 5], [110, 99 + 14 + 5], [120, 120]]) {
    p.levels.Ranged = before;
    nextTick();
    drink(p, 11722);
    assert.equal(p.levels.Ranged, after, `Ranged ${before}`);
  }
  p.levels.Strength = 50;
  p.inventory.add(new core.Item(11730, 1));
  drink(p, 11730);
  assert.equal(p.levels.Strength, 50 + 14 + 5, 'the overload adds to drained Strength');
  Dream.wake({ player: p });
});

test('overload: not under 51 Hitpoints; +floor(15%)+5 to the combat skills, 50 damage of its own, 5 minutes, 50 back at the end', () => {
  const p = dreamer();
  p.hp = 50;
  p.inventory.add(new core.Item(11730, 1));
  drink(p, 11730);
  assert.ok(p.messages.includes(Common.message('overloadLowHp', { hp: 51 })));
  p.hp = 99;
  drink(p, 11730);
  assert.equal(p.levels.Strength, 99 + 14 + 5);
  assert.equal(varbit(p, 'nzone_overload_potion_effects'), 20);
  ticks(10);
  assert.deepEqual(p.damage.slice(0, 5), [10, 10, 10, 10, 10]);
  ticks(500);
  assert.equal(varbit(p, 'nzone_overload_potion_effects'), 0);
  assert.equal(p.levels.Strength, 99);
  assert.ok(p.messages.includes(Common.message('overloadEnds')));
  Dream.wake({ player: p });
});

test('barrels: Store takes every dose of the potion carried; Check counts them; Take makes potions of 4', () => {
  const p = fakePlayer();
  const barrel = { getDefinition: () => ({ getName: () => 'Absorption potion' }) };
  p.inventory.add(new core.Item(11734, 1));
  p.inventory.add(new core.Item(11736, 1));
  hooks.objects.get('Absorption potion:Store')({ player: p, object: barrel });
  assert.equal(varbit(p, 'nzone_potion_4'), 6);
  assert.equal(p.inventory.getAmount(11734) + p.inventory.getAmount(11736), 0);
  hooks.objects.get('Absorption potion:Check')({ player: p, object: barrel });
  assert.equal(pageText(p.pages.at(-1)), 'This barrel contains 6 doses of absorption potion.');
  hooks.objects.get('Absorption potion:Take')({ player: p, object: barrel });
  p.amount.execute(6);
  assert.equal(p.inventory.getAmount(11734), 1);
  assert.equal(p.inventory.getAmount(11736), 1);
  assert.equal(varbit(p, 'nzone_potion_4'), 0);
});

test('power-ups: one appears in a Rumble; Power surge fills the special bar; Ultimate force kills everything for no points', () => {
  const p = dreamer();
  ticks(Common.data.arena.firstSpawnTicks);
  const state = Dream.dreams.get(p);
  ticks(Common.data.powerUps.spawnEvery[1] + 1);
  const power = PowerUps.powerState(state);
  assert.ok(power.floor, 'a power-up is on the floor');
  power.floor.kind = 'surge';
  assert.ok(PowerUps.activate({ player: p, object: power.floor.object }));
  assert.equal(p.special, 100);
  assert.equal(power.floor, null);
  const before = [...state.npcs];
  PowerUps.nuke(state);
  assert.ok(before.length > 0 && before.every((npc) => npc.__noPoints));
  for (const npc of before) Dream.bossDied({ npc });
  assert.equal(varbit(p, 'nzone_currentpoints'), 0, 'no points');
  Dream.wake({ player: p });
});

test('the arena pickaxe (Wiki): on both map pins once a Slagilith spawns; Pick-up gives the (nz) pickaxe of the Attack level; none leaves the dream', () => {
  const Pickaxe = require('../plugins/minigames/nightmarezone/Pickaxe.NightmareZone');
  const pickaxeId = core.CacheDefinitions.getLocId('nzone_pickaxe');
  const slagilith = Common.data.bosses.findIndex((boss) => boss.forms.includes('slagilith'));
  const dream = (boss) => {
    const p = fakePlayer({ quests: QUESTS() });
    Common.setCoffer(p, 2000);
    Common.setPreparedDream(p, { mode: 'practice', difficulty: 'normal', boss });
    Dream.start(p);
    ticks(3);
    return p;
  };
  const pickaxes = (state) => state.locs.filter((object) => object.getId() === pickaxeId);

  const p = dream(slagilith);
  const state = Dream.dreams.get(p);
  assert.equal(pickaxes(state).length, 0, 'none before the Slagilith');
  ticks(Common.data.arena.firstSpawnTicks);
  const template = (object) => [object.getLocation().getX() - state.area.getBaseX() + state.area.origin[0], object.getLocation().getY() - state.area.getBaseY() + state.area.origin[1]];
  assert.deepEqual(pickaxes(state).map(template), Pickaxe.TILES.map(([x, y]) => [x, y]));
  const placed = pickaxes(state).map((object) => object.getLocation());
  assert.ok(placed.every((at) => core.ObjectManager.exists(pickaxeId, at)), 'both in the world');
  Pickaxe.bossSpawned(state, slagilith);
  assert.equal(pickaxes(state).length, 2, 'another Slagilith brings no more');

  const pickUp = hooks.objects.get('<col=ff9040>Pickaxe:Pick-up');
  const skills = p.getSkillManager;
  for (const [attack, id] of [[1, 11721], [19, 11721], [20, 11720], [39, 11720], [40, 11719], [99, 11719]]) {
    p.getSkillManager = () => ({ getMaxLevel: () => attack });
    assert.ok(pickUp({ player: p, object: pickaxes(state)[0] }));
    assert.equal(p.inventory.getAmount(id), 1, `Attack ${attack}`);
    p.inventory.delete(id, 1);
  }
  p.getSkillManager = skills;
  for (let i = 0; i < 28; i++) p.inventory.add(new core.Item(995 + 1 + i, 1));
  assert.ok(pickUp({ player: p, object: pickaxes(state)[0] }));
  assert.equal(p.messages.at(-1), "You don't have enough inventory space.");
  p.inventory.slots.length = 0;

  pickUp({ player: p, object: pickaxes(state)[1] });
  assert.equal(p.inventory.getAmount(11719), 1);
  Dream.wake({ player: p });
  assert.equal(p.inventory.getAmount(11719), 0, 'no (nz) pickaxe leaves the dream');
  assert.ok(placed.every((at) => !core.ObjectManager.exists(pickaxeId, at)), 'the pickaxes go with the dream');
  assert.equal(pickUp({ player: p, object: { getId: () => pickaxeId } }), false, 'outside a dream nothing happens');

  const other = dream(0);
  ticks(Common.data.arena.firstSpawnTicks);
  assert.equal(pickaxes(Dream.dreams.get(other)).length, 0, 'no pickaxe without a Slagilith');
  Dream.wake({ player: other });
});

test('Recurrent damage: a hit the dreamer lands brings another of 3/4 of it, a tick later', () => {
  const p = dreamer();
  ticks(Common.data.arena.firstSpawnTicks);
  const state = Dream.dreams.get(p);
  PowerUps.powerState(state).active.recurrent = state.tick + 75;
  const [npc] = state.npcs;
  const queued = [];
  npc.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => queued.push(...hits.map((h) => h.getDamage())) }) });
  for (const fn of hooks.npcHit) fn({ npc, hit: { getAttacker: () => p, getTotalDamage: () => 35 } });
  ticks(1);
  assert.deepEqual(queued, [26]);
  Dream.wake({ player: p });
});

// ------------------------------------------------------------------ rewards

function button(name, event) {
  const { player } = event;
  if (!player.shop && !player.shopClosed) hooks.objects.get("Rewards chest:Search")({
    player, object: { getId: () => core.CacheDefinitions.getLocId("nzone_lobby_chest") },
  });
  return hooks.buttons.get(core.CacheDefinitions.getComponentId(`nzone_rewards:${name}`))(event);
}

test('the rewards chest: the recorded opening (invs 464 and 108, the modal, the panes\' ops)', () => {
  const p = fakePlayer();
  assert.ok(hooks.objects.get('Rewards chest:Search')({ player: p, object: { getId: () => core.CacheDefinitions.getLocId('nzone_lobby_chest') } }));
  assert.equal(p.invs[464].find((item) => item.id === 1779).amount, 75, 'flax: 75 points');
  assert.equal(p.invs[464].find((item) => item.id === 11737).amount, 1000, 'absorption: 1,000 a dose');
  assert.equal(p.invs[108].find((item) => item.id === 11864).amount, 1250, 'slayer helmet: 1,250,000 / 1000');
  assert.equal(hooks.objects.get('Rewards chest:Search')({ player: p, object: { getId: () => 1 } }), false, 'only its own chest');
});

test("normal-world chest prices stay in wire order, including the four prices without buttons", () => {
  const p = fakePlayer();
  assert.equal(core.CacheDefinitions.getLocId("nzone_lobby_chest"), 26273);
  hooks.objects.get("Rewards chest:Search")({ player: p, object: { getId: () => 26273 } });
  const rows = (inv) => p.invs[inv].map(({ id, amount }) => [id, amount]);
  // rsprox.com 6fc84458df884a7280e476c905a52600, revision 241, tick 1222.
  assert.deepEqual(rows(464), [
    [231, 175], [223, 300], [1779, 75], [1783, 200], [3138, 1250], [401, 200],
    [556, 25], [555, 25], [557, 25], [554, 25], [1436, 60], [7936, 70], [6470, 5000],
    [241, 750], [11738, 9500], [227, 145], [11740, 775],
    [11725, 250], [11729, 250], [11733, 1500], [11737, 1000],
  ]);
  assert.deepEqual(rows(108), [
    [6731, 650], [6733, 650], [6735, 650], [6737, 650], [8901, 1250], [8903, 1250],
    [8905, 1250], [8907, 1250], [8909, 1250], [8911, 1250], [8913, 1250], [8915, 1250],
    [8917, 1250], [8919, 1250], [8921, 1250], [11864, 1250], [4081, 800], [10588, 800],
    [12603, 650], [12605, 650], [12601, 650], [19550, 725], [21739, 500],
  ]);
  const shop = require("../plugins/minigames/nightmarezone/Rewards.NightmareZone");
  const offered = [...core.CacheDefinitions.getEnumValues(Common.data.rewards.enums.resources).values()].map(shop.uncert);
  assert.deepEqual(offered, [1779, 1783, 401, 6470, 556, 555, 557, 554, 1436, 7936, 11738, 227, 11740]);
  assert.equal(shop.imbuePrice(20655), 725_000, "script 275 supplies this price separately");
});

test("lost sessions reject the old amount even after play resumes", () => {
  for (const reason of ["logout", "disconnect", "death", "leaving"]) {
    const p = fakePlayer();
    Common.addPoints(p, 1000);
    button("resources", { player: p, slot: 0, opId: 5 });
    const answer = p.amount;
    assert.ok(answer, reason);
    if (reason === "leaving") p.isLeavingWorld = () => true;
    else for (const fn of hooks[reason]) fn({ player: p });
    answer.execute(2);
    assert.equal(Common.points(p), 1000, reason);
    p.isLeavingWorld = () => false;
    p.setEnteredAmountAction(null);
    p.shop = null;
    button("resources", { player: p, slot: 0, opId: 1 });
    assert.equal(Common.points(p), 925, reason);
  }
});

test("the shop input listener leaves native option replies to core", () => {
  const player = fakePlayer();
  button("resources", { player, slot: 0, opId: 5 });
  const widgetId = core.OptionDialogue.OPTIONS_WIDGET_ID;
  for (const type of ["dialogue_continue", "widget_action"]) {
    const input = { player, packet: { type, widgetId, groupId: widgetId >>> 16 }, handled: false };
    hooks.events["player:input"]?.(input);
    assert.equal(input.handled, false);
  }
});

test('the reward chest answers only while open: a Buy with it closed buys nothing', () => {
  const p = fakePlayer();
  Common.addPoints(p, 1000);
  p.shopClosed = true;
  button('resources', { player: p, slot: 0, opId: 3 });
  assert.equal(p.inventory.getAmount(1780), 0);
  assert.equal(Common.points(p), 1000);
});

test('Resources: Buy-10 of flax (sub 0) gives noted flax for 750 points; too few points buys nothing', () => {
  const p = fakePlayer();
  Common.addPoints(p, 1000);
  button('resources', { player: p, slot: 0, opId: 3 });
  assert.equal(p.inventory.getAmount(1780), 10);
  assert.equal(Common.points(p), 250);
  button('resources', { player: p, slot: 0, opId: 3 });
  assert.ok(p.messages.includes(Common.message('notEnoughPoints')));
  assert.equal(p.inventory.getAmount(1780), 10);
});

test("Resources: an ironman buys only scrolls of redirection (Wiki: Dom Onion's Reward Shop)", () => {
  const p = fakePlayer();
  p.ironman = true;
  assert.ok(hooks.objects.get('Rewards chest:Search')({ player: p, object: { getId: () => core.CacheDefinitions.getLocId('nzone_lobby_chest') } }));
  Common.addPoints(p, 100000);
  button('resources', { player: p, slot: 0, opId: 3 });
  assert.equal(p.inventory.getAmount(1780), 0, 'no flax');
  // The recorded refusal, byte for byte (rsprox 237/01150.txt:342295).
  assert.equal(Common.message('ironmanResource'), 'Ironmen can purchase redirection scrolls, but not other resources.');
  assert.deepEqual(p.messages.filter((m) => m.startsWith('Ironmen')), ['Ironmen can purchase redirection scrolls, but not other resources.']);
  // The recorded click: the herb box (11738) gets the same line.
  // Buttons use enum 709, not positions in the price inventory.
  const resources = core.CacheDefinitions.getEnumValues(Common.data.rewards.enums.resources);
  const herbBox = [...resources].find(([, id]) => id === 11738)[0];
  assert.ok(herbBox >= 0, 'the herb box is on the Resources tab');
  p.messages.length = 0;
  button('resources', { player: p, slot: herbBox * 2, opId: 2 });
  assert.equal(p.inventory.getAmount(11738), 0, 'no herb box');
  assert.deepEqual(p.messages, ['Ironmen can purchase redirection scrolls, but not other resources.']);
  assert.equal(Common.points(p), 100000, 'no points spent');
  const scroll = [...resources].find(([, id]) => id === 11740)[0];
  assert.ok(scroll >= 0, 'the scroll is on the Resources tab');
  button('resources', { player: p, slot: scroll * 2, opId: 1 }); // a sub is twice its item's index
  assert.equal(p.inventory.getAmount(11740), 1, 'a scroll of redirection');
});

test('Benefits: Buy-5 of absorption (sub 9) puts 5 doses in its barrel for 5,000 points', () => {
  const p = fakePlayer();
  Common.addPoints(p, 6000);
  button('benefits', { player: p, slot: 9, opId: 2 });
  assert.equal(varbit(p, 'nzone_potion_4'), 5);
  assert.equal(Common.points(p), 1000);
});

test('Upgrades: Imbue (sub = 2 x the backpack slot) quotes the price when short, as recorded, and imbues when not', () => {
  const p = fakePlayer();
  p.inventory.slots.push({ id: 995, amount: 1 }, { id: 11864, amount: 1 });
  button('upgrades', { player: p, slot: 2, opId: 1 });
  assert.ok(p.messages.includes('Slayer helmet: This item costs 1,250,000 points to imbue.'));
  Common.addPoints(p, 1_300_000);
  button('upgrades', { player: p, slot: 2, opId: 1 });
  assert.equal(p.inventory.slots[1].id, 11865, 'the slayer helmet (i)');
  assert.equal(Common.points(p), 50_000);
});

test('the Ardougne Elite diary credits the NMZ Salve imbue and a worn NMZ amulet once', (t) => {
  const p = fakePlayer();
  const ids = core.ItemIdentifiers;
  const salveBase = ids.SALVE_AMULET_E_;
  const salveImbued = ids.SALVE_AMULET_EI_;
  const imbues = core.CacheDefinitions.getEnumValues(Common.data.rewards.enums.imbues);
  assert.equal(imbues.get(salveBase), salveImbued, 'the NMZ cache enum maps its enchanted Salve amulet to its NMZ imbued form');
  const area = { id: 'test-private-area' };
  p.getPrivateArea = () => area;
  p.inventory.slots.push({ id: salveBase, amount: 1, meta: { custom: 'preserved' } });
  Common.addPoints(p, 800_000);

  button('upgrades', { player: p, slot: 0, opId: 1 });

  assert.equal(p.inventory.slots[0].id, salveImbued);
  assert.deepEqual(p.inventory.slots[0].meta, { custom: 'preserved' });
  assert.equal(Common.points(p), 0);
  const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
  const tasks = Progress.doneTasks(p, require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne'));
  assert.deepEqual([...tasks], ['imbue-a-salve-amulet-at-nightmare-zone-or-equip']);
  assert.equal(p.varbits.get(require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne').tiers.elite.countVarbit), 1);

  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => hooks.events[name]?.(event));
  const oldSalve = new Player({ sendClientPacket() {} });
  oldSalve.setRegistered(true);
  oldSalve.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(ids.SALVE_AMULET_I_, 1));
  oldSalve.getEquipment().refreshItems();
  assert.deepEqual([...Progress.doneTasks(oldSalve, require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne'))], [],
    'the real equipment refresh event does not credit an item restored on the player');
  oldSalve.getInventory().setItem(0, new core.Item(ids.SALVE_AMULET_I_, 1));
  EquipPacketListener.equip(oldSalve, ids.SALVE_AMULET_I_, 0, 3214);
  assert.equal(oldSalve.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), ids.SALVE_AMULET_I_);
  assert.deepEqual([...Progress.doneTasks(oldSalve, require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne'))], [
    'imbue-a-salve-amulet-at-nightmare-zone-or-equip',
  ], 'the real equip handler credits a same-id replacement');

  const originalSalve = fakePlayer();
  originalSalve.inventory.slots.push({ id: ids.SALVE_AMULET, amount: 1 });
  Common.addPoints(originalSalve, 800_000);
  button('upgrades', { player: originalSalve, slot: 0, opId: 1 });
  assert.equal(originalSalve.inventory.slots[0].id, ids.SALVE_AMULET_I_);
  assert.deepEqual([...Progress.doneTasks(originalSalve, require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne'))], [
    'imbue-a-salve-amulet-at-nightmare-zone-or-equip',
  ], 'the NMZ upgrade to the older imbued item id counts too');
});

test('the diary does not credit a failed NMZ imbue or a same-looking Soul Wars Salve', () => {
  const p = fakePlayer();
  const ids = core.ItemIdentifiers;
  p.inventory.slots.push({ id: ids.SALVE_AMULET_E_, amount: 1 });
  Common.addPoints(p, 799_999);
  button('upgrades', { player: p, slot: 0, opId: 1 });
  assert.equal(p.inventory.slots[0].id, ids.SALVE_AMULET_E_);

  for (const [baseItemId, imbuedItemId] of [
    [ids.SALVE_AMULET_I__3, ids.SALVE_AMULET_EI__3],
    [ids.SALVE_AMULET_I__5, ids.SALVE_AMULET_EI__5],
  ]) hooks.events['nightmare-zone:imbued']({ player: p, baseItemId, imbuedItemId });
  for (const id of [ids.SALVE_AMULET_I__3, ids.SALVE_AMULET_EI__3, ids.SALVE_AMULET_I__5, ids.SALVE_AMULET_EI__5]) {
    p.worn[core.Equipment.AMULET_SLOT] = new core.Item(id, 1);
    hooks.events['equipment:changed']?.({ player: p });
  }
  const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
  const diary = require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('ardougne');
  assert.deepEqual([...Progress.doneTasks(p, diary)], []);
  assert.equal(Common.points(p), 799_999);
});

test('a logout during the entry fade cancels the dream: the fee back in the coffer, the dream still prepared', () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(p, 5000);
  Common.setPreparedDream(p, { mode: 'endurance', difficulty: 'normal' });
  Dream.start(p);
  assert.equal(Common.coffer(p), 4000);
  ticks(1);
  for (const fn of hooks.logout) fn({ player: p });
  p.isRegistered = () => false;
  ticks(3);
  assert.equal(Dream.dreams.has(p), false);
  assert.equal(Common.coffer(p), 5000, 'the fee is back');
  assert.deepEqual(Common.preparedDream(p), { mode: 'endurance', difficulty: 'normal' });
  assert.deepEqual([p.location.getX(), p.location.getY()], [2608, 3116], 'never moved into the arena');
});

test('a logout on the very first tick of the fade keeps the dream prepared too', () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setPreparedDream(p, { mode: 'practice', difficulty: 'normal', boss: 1 });
  Dream.start(p);
  for (const fn of hooks.logout) fn({ player: p });
  p.isRegistered = () => false;
  ticks(4);
  assert.deepEqual(Common.preparedDream(p), { mode: 'practice', difficulty: 'normal', boss: 1 });
  assert.equal(Dream.dreams.has(p), false);
});

test('Upgrades: an imbue keeps what the item carries (a charged ring of suffering, a preset)', () => {
  const p = fakePlayer();
  p.inventory.slots.push({ id: 20655, amount: 1, meta: { 'ring-of-suffering': 1000, preset: true } });
  Common.addPoints(p, 725_000);
  button('upgrades', { player: p, slot: 0, opId: 1 });
  assert.equal(p.inventory.slots[0].id, 20657);
  assert.deepEqual(p.inventory.slots[0].meta, { 'ring-of-suffering': 1000, preset: true });
});

test('a dropped connection during the entry fade cancels the dream and refunds the fee too', () => {
  const p = fakePlayer({ quests: QUESTS() });
  Common.setCoffer(p, 5000);
  Common.setPreparedDream(p, { mode: 'endurance', difficulty: 'normal' });
  Dream.start(p);
  assert.equal(Common.coffer(p), 4000);
  ticks(1);
  for (const fn of hooks.disconnect) fn({ player: p, username: 'Dreamer', source: 'connection-lost' });
  p.isRegistered = () => false;
  ticks(3);
  assert.equal(Dream.dreams.has(p), false);
  assert.equal(Common.coffer(p), 5000, 'the fee is back');
  assert.deepEqual(Common.preparedDream(p), { mode: 'endurance', difficulty: 'normal' });
  assert.deepEqual([p.location.getX(), p.location.getY()], [2608, 3116], 'never moved into the arena');
});

test('a dropped connection inside a dream ends it, pays its points and leaves nothing in the instance', (t) => {
  const multiFormBoss = Common.data.bosses.findIndex(boss => boss.forms.length > 1);
  assert.ok(multiFormBoss >= 0);
  const randomInt = Common.randomInt;
  t.mock.method(Common, 'randomInt', (min, max) =>
    min === 0 && max === Common.data.bosses.length - 1 ? multiFormBoss : randomInt(min, max));
  const p = dreamer();
  ticks(Common.data.arena.firstSpawnTicks);
  const state = Dream.dreams.get(p);
  const [boss] = state.npcs;
  const bossIndex = boss.__nightmareZone.boss;
  assert.equal(bossIndex, multiFormBoss, 'exercise the multi-form case deterministically');
  // Rumble chooses randomly; a multi-form boss pays only after its last form.
  for (let form = 0; form < Common.bossForms(bossIndex, state.dream.difficulty).length; form++) {
    const current = [...state.npcs].find(npc => npc.__nightmareZone.boss === bossIndex && npc.__nightmareZone.form === form);
    assert.ok(current, 'the next form was spawned');
    Dream.bossDied({ npc: current });
  }
  const earned = varbit(p, 'nzone_currentpoints');
  assert.ok(earned > 0, 'a boss was killed before the connection dropped');
  assert.equal(Dream.dreams.has(p), true);
  for (const fn of hooks.disconnect) fn({ player: p, username: 'Dreamer', source: 'connection-lost' });
  assert.equal(Dream.dreams.has(p), false);
  assert.equal(varbit(p, 'nzone_currentpoints'), 0);
  assert.equal(Common.points(p), earned, 'the dream is paid as it ends');
  assert.deepEqual([p.location.getX(), p.location.getY()], [2608, 3115], 'saved by Dominic');
});

test('banking is refused inside a dream and allowed outside it', () => {
  const outside = fakePlayer();
  const allowed = { player: outside, allow: true };
  for (const fn of hooks.canBank) fn(allowed);
  assert.equal(allowed.allow, true, 'no dream, no refusal');
  assert.equal(outside.messages.includes(Common.message('noBank')), false);

  const p = dreamer();
  const refused = { player: p, allow: true, source: 'open' };
  for (const fn of hooks.canBank) fn(refused);
  assert.equal(refused.allow, false);
  assert.ok(p.messages.includes(Common.message('noBank')));
  Dream.wake({ player: p });
});

test("a leaver who stays a ranked Group Ironman loses the coins in the coffer (Wiki)", () => {
  const p = fakePlayer();
  Common.setCoffer(p, 5000);
  hooks.events["group-ironman:wipe-tradeables"]({ player: p });
  assert.equal(Common.coffer(p), 0);
});

test('the Hard Combat Achievement rewards halve imbue prices, as the cache script 275 shows them (script6931(3))', (t) => {
  const tiers = { Easy: 2, Medium: 2, Hard: 2 };
  const answer = (request) => {
    const status = tiers[request.tier] ?? 0;
    request.unlocked = status > 0;
    request.claimed = status === 2;
  };
  const prior = hooks.events['combat-achievements:tier'];
  hooks.events['combat-achievements:tier'] = answer;
  t.after(() => { if (prior) hooks.events['combat-achievements:tier'] = prior; else delete hooks.events['combat-achievements:tier']; });
  const p = fakePlayer();
  p.inventory.slots.push({ id: 995, amount: 1 }, { id: 11864, amount: 1 });
  button('upgrades', { player: p, slot: 2, opId: 1 });
  assert.ok(p.messages.includes('Slayer helmet: This item costs 625,000 points to imbue.'), 'the halved price is quoted');
  Common.addPoints(p, 625_000);
  button('upgrades', { player: p, slot: 2, opId: 1 });
  assert.equal(p.inventory.slots[1].id, 11865, 'imbued for exactly half');
  assert.equal(Common.points(p), 0);
  const Rewards = require('../plugins/minigames/nightmarezone/Rewards.NightmareZone');
  assert.equal(Rewards.imbuePrice(19550, p), 362_500, 'the ring of suffering: 725,000 halved');
  tiers.Hard = 1;
  assert.equal(Rewards.imbuePrice(11864, p), 1_250_000, 'Hard reached but not claimed: full price');
  tiers.Hard = 2;
  tiers.Medium = 0;
  assert.equal(Rewards.imbuePrice(11864, p), 1_250_000, 'Medium not reached: full price, as the script checks');
});

test("Uncharge on a black mask (i) refunds its whole imbue price in points (Wiki, Black mask (i)), never past the cap", () => {
  const Rewards = require('../plugins/minigames/nightmarezone/Rewards.NightmareZone');
  const p = fakePlayer();
  const request = { player: p, baseItemId: 8921, refunded: null };
  Rewards.refundImbue(request);
  assert.equal(request.refunded, 1_250_000, "the black mask's price");
  assert.equal(Common.points(p), 1_250_000);
  const charged = { player: p, baseItemId: 8901, refunded: null };
  Rewards.refundImbue(charged);
  assert.equal(charged.refunded, 1_250_000, 'a charged mask costs the same');
  const none = { player: p, baseItemId: 4151, refunded: null };
  Rewards.refundImbue(none);
  assert.equal(none.refunded, null, 'nothing imbued here, nothing refunded');
  Common.addPoints(p, Common.data.pointsCap - Common.points(p));
  const full = { player: p, baseItemId: 8921, refunded: null };
  Rewards.refundImbue(full);
  assert.equal(full.refunded, null, 'points at the cap: refused, so none are lost');
});

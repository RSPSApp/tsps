// Run after `npx tsc --build`: node --test tests/pvp-arena-unranked.test.cjs
//
// PvP Arena unranked duels (plugins/minigames/duelarena/), as the rsprox captures of world 578
// show them: Challenge both ways, the duel screen's two steps, cancelling, the fight on the arena
// copy, a death, a forfeit and the way out, the stash of the player's own character, load-out
// copying and sharing, and the normal world's choice between an unranked and a Legacy Duel. Real
// Players and cache; the network is stubbed and the packets recorded.
const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

const DuelArena = require('../plugins/minigames/DuelArena.plugin');
const UnrankedDuel = require('../plugins/minigames/duelarena/UnrankedDuel.DuelArena');
const Battle = require('../plugins/minigames/duelarena/Battle.DuelArena');
const Loadouts = require('../plugins/minigames/duelarena/Loadouts.DuelArena');
const Stash = require('../plugins/minigames/duelarena/Stash.DuelArena');
// The mid-fight save tests go through PlayerSave.fromPlayer's real "persistence:snapshot" emit: this file's api stub
// keeps custom events to itself, so Stash's handler is also attached to the real PluginManager.
Stash.attachStash(PluginManager.createApi('PvpArenaSnapshotFixture'));
const ToxicStaff = require('../plugins/items/ToxicStaffOfTheDead.plugin');

const config = { pvpArenaWorld: true };
const hooks = {
  buttons: new Map(), custom: {}, objects: new Map(), beforeDeath: [], deaths: [], drops: [],
  process: [], logins: [], prompts: [], options: [], shutdowns: [],
};
let core;
let cache;
let index = 1;

before(() => {
  CachePipeline.initialize();
  const noop = () => {};
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    getPluginConfig: (key, fallback) => key === 'DuelArena:pvpArenaWorld' ? config.pvpArenaWorld : fallback,
    onInterfaceActionButton: (ids, handler) => { for (const id of [].concat(ids)) hooks.buttons.set(id, handler); },
    onObjectFirstClick: (ids, handler) => { for (const id of ids) hooks.objects.set(id, handler); },
    onCustomEvent: (name, handler) => { (hooks.custom[name] ??= []).push(handler); },
    emitCustomEvent: (name, payload) => { for (const handler of hooks.custom[name] ?? []) handler(payload); },
    onPlayerBeforeDeath: (handler) => hooks.beforeDeath.push(handler),
    onPlayerDeath: (handler) => hooks.deaths.push(handler),
    onShouldDropItemsOnDeath: (handler) => hooks.drops.push(handler),
    onPlayerProcess: (handler) => hooks.process.push(handler),
    onPlayerOption: (handler) => hooks.options.push(handler),
    onServerShutdown: (handler) => hooks.shutdowns.push(handler),
    sendMultiChatboxPrompt: (player, title, ...pairs) => hooks.prompts.push({ player, title, pairs }),
  }, { get: (target, key) => target[key] ?? noop });
  DuelArena.register(api);
  ToxicStaff.register(api);
  core = api.core;
  cache = core.CacheDefinitions;
  // The arena copy's tasks, without the game loop: run them by hand.
  core.TaskManager.submit = (task) => { task.running = true; tasks.push(task); };
});

const tasks = [];
function tick(times = 1) {
  for (let i = 0; i < times; i++) {
    for (const task of [...tasks]) if (task.isRunning()) task.execute();
    for (let j = tasks.length - 1; j >= 0; j--) if (!tasks[j].isRunning()) tasks.splice(j, 1);
  }
}

beforeEach(() => {
  config.pvpArenaWorld = true;
  hooks.prompts.length = 0;
});

/** A real Player in the Emir's Arena with only the network stubbed; what it is sent is recorded. */
function realPlayer(t, name, x = 3366, y = 3270) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setIndex(index++);
  p.setRegistered(true);
  p.setUsername?.(name);
  t.mock.method(p, 'getDisplayName', () => name);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  p.setLocation(new core.Location(x, y, 0));
  const sender = p.getPacketSender();
  p.sent = { varbits: new Map(), messages: [], typed: [], requests: [], interfaces: [], options: new Map(), scripts: [], removed: 0 };
  const wrap = (method, record) => {
    const original = sender[method];
    t.mock.method(sender, method, function (...args) { record(...args); return original.apply(this, args); });
  };
  wrap('sendVarbit', (id, value) => p.sent.varbits.set(id, value));
  wrap('sendTypedMessage', (type, text) => p.sent.typed.push([type, text]));
  wrap('sendRequestMessage', (type, text, from) => p.sent.requests.push([type, text, from]));
  wrap('sendInterface', (id) => p.sent.interfaces.push(id));
  wrap('sendPlayerOption', (slot, text) => p.sent.options.set(slot, text));
  wrap('sendInterfaceScript', (id, args, _varps, _varbits, inventories) => p.sent.scripts.push({ id, args, inventories }));
  wrap('sendInterfaceRemoval', () => { p.sent.removed++; });
  t.mock.method(p, 'sendMessage', (text) => p.sent.messages.push(text));
  return p;
}

const varbit = (p, name) => p.sent.varbits.get(cache.getVarbitId(name));
const click = (player, name, slot = -1, opId = 1) => hooks.buttons.get(cache.getComponentId(name))({
  player, buttonId: cache.getComponentId(name), slot, action: opId, opId,
});
const emit = (name, payload) => { for (const handler of hooks.custom[name] ?? []) handler(payload); return payload; };
const process = (player) => { for (const handler of hooks.process) handler({ player }); };

function closeScreen(player) {
  const id = player.getInterfaceId();
  player.setInterfaceId(-1);
  emit('interface:closed', { player, interfaceId: id });
}

/** a and b at the duel screen's second step, on `build`. */
function toLoadouts(t, build = 1) {
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  UnrankedDuel.challenge(a, b);
  UnrankedDuel.challenge(b, a);
  if (build !== Loadouts.preferredBuild(a)) click(a, 'pvp_arena_unrankedduel:buildtypes', build);
  click(a, 'pvp_arena_unrankedduel:build_confirm');
  click(b, 'pvp_arena_unrankedduel:build_confirm');
  return [a, b];
}

function toFight(t, build = 1) {
  const [a, b] = toLoadouts(t, build);
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  return [a, b];
}

test('a challenge and its answer open the duel screen for both', (t) => {
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  UnrankedDuel.challenge(a, b);
  assert.deepEqual(a.sent.typed.at(-1), [102, 'Challenging Bravo...']);
  assert.deepEqual(b.sent.requests.at(-1), [103, 'Alpha is inviting you to an unranked duel.', 'Alpha']);
  assert.equal(a.sent.interfaces.length, 0);

  UnrankedDuel.challenge(b, a);
  const screen = cache.getInterfaceId('pvp_arena_unrankedduel');
  for (const p of [a, b]) {
    assert.deepEqual(p.sent.interfaces, [screen]);
    assert.match(p.sent.messages.at(-1), /unofficial duel/);
    assert.equal(varbit(p, 'pvpa_unrankedduel_transmit_progress'), 1);
    assert.equal(varbit(p, 'pvpa_transmit_caneditbuild'), 1);
    assert.equal(varbit(p, 'pvpa_transmit_battletype'), 1005);
  }
  closeScreen(a);
});

test('the build is the pair\'s: a change clears both acceptances; both accepting moves to the load-outs', (t) => {
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  UnrankedDuel.challenge(a, b);
  UnrankedDuel.challenge(b, a);
  click(a, 'pvp_arena_unrankedduel:build_confirm');
  assert.equal(varbit(a, 'pvpa_unrankedduel_transmit_iacceptbuild'), 1);
  click(b, 'pvp_arena_unrankedduel:buildtypes', 2);
  assert.equal(varbit(a, 'pvpa_transmit_build'), 2);
  assert.equal(varbit(b, 'pvpa_transmit_build'), 2);
  assert.equal(varbit(a, 'pvpa_unrankedduel_transmit_iacceptbuild'), 0, 'the change clears the accept');

  click(a, 'pvp_arena_unrankedduel:build_confirm');
  click(b, 'pvp_arena_unrankedduel:build_confirm');
  for (const p of [a, b]) {
    assert.equal(varbit(p, 'pvpa_unrankedduel_transmit_progress'), 2);
    assert.equal(varbit(p, 'pvpa_transmit_caneditbuild'), 0);
    const shown = p.sent.scripts.findLast((s) => s.inventories?.[207]);
    assert.equal(shown.id, 6200);
    assert.equal(shown.inventories[207].capacity, 42);
  }
  closeScreen(b);
});

test('closing the screen cancels the challenge for both', (t) => {
  const [a, b] = toLoadouts(t);
  closeScreen(b);
  assert.deepEqual(b.sent.typed.at(-1), [102, 'Cancelling challenge.']);
  assert.deepEqual(a.sent.typed.at(-1), [102, 'Bravo has cancelled the challenge.']);
  assert.ok(a.sent.removed > 0);
  assert.equal(UnrankedDuel._test.sessions.has(a), false);
});

test('copying the opponent\'s load-out asks first, and only Yes copies it', (t) => {
  const [a, b] = toLoadouts(t, 1);
  const editedB = { ...Loadouts.loadout(b, 1), inventory: Loadouts.loadout(b, 1).inventory.map((v, i) => (i === 0 ? 39 : v)) };
  b.setAttribute('pvp-arena:loadouts', { b: editedB });
  click(a, 'pvp_arena_unrankedduel:opponent_copy');
  a.getEnteredAmountAction().execute(0);
  assert.equal(a.sent.messages.at(-1), 'Your load-out has not been changed.');
  click(a, 'pvp_arena_unrankedduel:opponent_copy');
  a.getEnteredAmountAction().execute(1);
  assert.match(a.sent.messages.at(-1), /^You've copied the Zerker load-out of Bravo/);
  assert.equal(Loadouts.loadout(a, 1).inventory[0], 39);
  closeScreen(a);
});

test('a fight: the build, the countdown, a death, the win, and both back to their own characters', (t) => {
  const [a, b] = toLoadouts(t, 2);
  a.getInventory().add(new core.Item(995, 1234));
  const ownAttack = a.getSkillManager().getMaxLevel(core.Skill.ATTACK);
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');

  const fight = Battle.fightFor(a);
  assert.ok(fight);
  assert.equal(fight, Battle.fightFor(b));
  assert.match(a.sent.messages.find((m) => /participation/.test(m)), /Unranked Duel participation: <col=ef1020>\d+<\/col>/);
  assert.equal(a.getSkillManager().getMaxLevel(core.Skill.DEFENCE), 1, '1 Def Pure');
  assert.equal(a.getInventory().getAmount(995), 0, 'their own things are put aside');
  assert.equal(varbit(a, 'pvpa_battlearea_status'), 1);
  assert.equal(a.sent.options.get(1), 'Fight');
  assert.equal(fight.canAttack(a, b), false);
  assert.ok(a.sent.messages.includes('The fight has not yet begun.'));

  tick(21);
  assert.ok(a.sent.messages.includes('<col=ef1020>Combat has begun!</col>'));
  assert.equal(fight.canAttack(a, b), true);
  assert.equal(varbit(a, 'pvpa_battlearea_timeremaining'), 2000);
  process(a);
  const fightClick = emit('player:option-route', { player: a, target: b, option: 1, handled: false });
  assert.equal(fightClick.handled, false, 'in the arena option 1 is Fight: the core attacks');

  for (const handler of hooks.beforeDeath) handler({ player: b, preventDeath: false });
  assert.ok(a.sent.messages.includes('<col=ef1020>Alpha has won!</col>'));
  assert.ok(b.sent.messages.includes('<col=ef1020>Alpha has won!</col>'));
  assert.match(a.sent.messages.find((m) => /wins:/.test(m)), /Unranked Duel wins: <col=ef1020>\d+<\/col> \/ \d+/);
  assert.ok(a.sent.messages.includes('The fight is over.'));
  const death = { player: b, killer: a, handled: false };
  for (const handler of hooks.deaths) handler(death);
  assert.equal(death.handled, true);
  assert.equal(varbit(b, 'pvpa_battlearea_status'), 2);

  const trapdoor = hooks.objects.get(cache.getLocId('pvpa_battlearea_trapdoor'));
  trapdoor({ player: b });
  assert.equal(b.sent.messages.at(-1), "I can't reach that!");
  trapdoor({ player: a });
  assert.equal(Battle.fightFor(a), null);
  assert.equal(a.getInventory().getAmount(995), 1234, 'their own things are back');
  assert.equal(a.getSkillManager().getMaxLevel(core.Skill.ATTACK), ownAttack);
  assert.equal(varbit(a, 'pvpa_battlearea_status'), 0);
  hooks.objects.get(cache.getLocId('pvpa_battlearea_spectatorportal'))({ player: b });
  assert.equal(Battle.fightFor(b), null);
  assert.equal(Stash.stashed(b), null);
});

test('quitting through the trapdoor hands the opponent the win', (t) => {
  const [a, b] = toFight(t);
  tick(21);
  hooks.objects.get(cache.getLocId('pvpa_battlearea_trapdoor'))({ player: a });
  const stay = hooks.prompts.at(-1);
  assert.deepEqual([stay.pairs[0], stay.pairs[2]], ['Stay for the fight', 'Exit the Duel']);
  stay.pairs[3]();
  const sure = hooks.prompts.at(-1);
  assert.equal(sure.title, 'Are you sure you wish to quit this Duel?');
  sure.pairs[1]();
  assert.equal(Battle.fightFor(a), null);
  assert.ok(b.sent.messages.includes('<col=ef1020>Bravo has won!</col>'));
  assert.ok(!b.sent.messages.includes('The fight is over.'), 'only a death ends with that line');
  hooks.objects.get(cache.getLocId('pvpa_battlearea_trapdoor'))({ player: b });
  assert.equal(Battle.fightFor(b), null);
});

test('a normal world asks which duel; Legacy goes to the Legacy Duel', (t) => {
  config.pvpArenaWorld = false;
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  // The Legacy screens' layouts aren't loaded here; their opening isn't under test.
  for (const p of [a, b]) t.mock.method(p.getPacketSender(), 'sendConfiguredInterface', function () { return this; });
  UnrankedDuel.challenge(a, b);
  const choice = hooks.prompts.at(-1);
  assert.deepEqual([choice.pairs[0], choice.pairs[2]], ['Unranked Duel', 'Legacy Duel']);
  choice.pairs[3]();
  assert.deepEqual(a.sent.typed.at(-1), [102, 'Challenging Bravo...']);
  assert.deepEqual(b.sent.requests.at(-1), [103, 'Alpha is inviting you to a duel.', 'Alpha']);
  UnrankedDuel.challenge(b, a);
  assert.ok(DuelArena._test.sessions.has(a), 'challenging back accepts the Legacy Duel');
  DuelArena._test.end(DuelArena._test.sessions.get(a));
});

test('the Emir\'s Arena offers Challenge and Load-outs; Challenge is routed past the attack', (t) => {
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  process(a);
  assert.equal(a.sent.options.get(1), 'Challenge');
  assert.equal(a.sent.options.get(4), 'Load-outs');
  t.mock.method(a.getMovementQueue(), 'walkToEntity', (_target, arrived) => arrived());
  const route = emit('player:option-route', { player: a, target: b, option: 1, handled: false });
  assert.equal(route.handled, true);
  assert.deepEqual(b.sent.requests.at(-1)?.[0], 103);
});

test('Load-outs: offers both ways open the share screen; closing it closes the other\'s', (t) => {
  const a = realPlayer(t, 'Alpha');
  const b = realPlayer(t, 'Bravo', 3367, 3270);
  process(a);
  process(b);
  const offer = (player, target) => {
    const event = { player, target, option: 4, handled: false };
    for (const handler of hooks.options) handler(event);
  };
  offer(a, b);
  assert.deepEqual(a.sent.typed.at(-1), [102, 'Sending load-out sharing offer...']);
  assert.deepEqual(b.sent.requests.at(-1), [101, 'wishes to share load-outs with you.', 'Alpha']);
  offer(b, a);
  const screen = cache.getInterfaceId('pvp_arena_stagingarea_shareloadout');
  assert.deepEqual(a.sent.interfaces.at(-1), screen);
  assert.deepEqual(b.sent.interfaces.at(-1), screen);
  click(a, 'pvp_arena_stagingarea_shareloadout:tab_equipment2');
  assert.equal(varbit(a, 'pvpa_transmit_build'), 2);
  click(a, 'pvp_arena_stagingarea_shareloadout:copy');
  a.getEnteredAmountAction().execute(1);
  assert.match(a.sent.messages.at(-1), /^You've copied the 1 Def Pure load-out of Bravo/);
  closeScreen(b);
  assert.equal(a.sent.messages.at(-1), 'Bravo has closed the menu.');
});

test('a load-out\'s charged items come full: the Max/Med toxic staff has its scales', (t) => {
  const a = realPlayer(t, 'Alpha');
  Stash.save(a);
  Loadouts.equip(a, 0);
  const staff = a.getEquipment().getItems()[3];
  assert.equal(staff.getId(), core.ItemIdentifiers.TOXIC_STAFF_OF_THE_DEAD);
  assert.equal(ToxicStaff._test.charges(staff), ToxicStaff._test.MAX_CHARGES);
  Stash.restore(a);
});

test('a duel started during a Spellbook Swap ends it: Lunar is stashed and comes back, the fight keeps its book', (t) => {
  const { MagicSpellbook, LunarSpells, World } = core;
  const SWAP = 'lunar:spellbook-swap';
  const a = realPlayer(t, 'Alpha');
  a.setSpellbook(MagicSpellbook.LUNAR);
  a.setAttribute(SWAP, { expiresAt: World.getProcessCycle() + 200 });
  a.setSpellbook(MagicSpellbook.ANCIENT);
  Stash.save(a);
  assert.equal(Stash.stashed(a).spellbook, 'LUNAR', 'the stash keeps the book the swap returns to');
  assert.equal(Stash.stashed(a).autocast, null, 'and no autocast from the swapped book');
  assert.equal(a.getAttribute(SWAP), null, 'no swap is left running in the fight');
  Loadouts.equip(a, 0);
  const fightBook = a.getSpellbook();
  const left = a.getAttribute(SWAP);
  if (left) left.expiresAt = 0; // two minutes later, mid-fight
  LunarSpells.expireSpellbookSwap(a);
  assert.equal(a.getSpellbook(), fightBook, "the fight's book is not flipped to Lunar");
  Stash.restore(a);
  assert.equal(a.getSpellbook(), MagicSpellbook.LUNAR, 'Lunar comes back, not the swapped Ancient book');
});

test("a Tele Block or antifire from the fight stays in the arena; the player's own come back", (t) => {
  const a = realPlayer(t, 'Alpha');
  const combat = a.getCombat();
  combat.getFireImmunityTimer().start(300); // their own antifire, from before the fight
  Stash.save(a);
  assert.equal(combat.getFireImmunityTimer().secondsRemaining(), 0, 'the fight starts without it');
  combat.getTeleblockTimer().start(300); // teleblocked in the arena (no Wilderness check there)
  combat.getFireImmunityTimer().start(360); // an arena antifire
  Stash.restore(a);
  assert.equal(combat.getTeleblockTimer().secondsRemaining(), 0, "the arena's Tele Block stays behind");
  const fire = combat.getFireImmunityTimer().secondsRemaining();
  assert.ok(fire > 290 && fire <= 300, `their own antifire back (${fire}s)`);
});

test('a save taken mid-fight writes their own character in the Emir\'s Arena, never the arena\'s', (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const [a, b] = toLoadouts(t, 1);
  a.getInventory().add(new core.Item(995, 777));
  const ownMagicXp = a.getSkillManager().getExperience(core.Skill.MAGIC);
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.ok(Battle.fightFor(a));
  const save = PlayerSave.fromPlayer(a);
  const saved = save.getInventory().filter((item) => item.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
  assert.deepEqual(saved, [[995, 777]], 'only their own items');
  assert.equal(save.getEquipment().some((item) => item.getId() > 0), false);
  assert.equal(save.getSkills().experience[core.Skill.MAGIC.getIndex()], ownMagicXp);
  const at = save.getPosition();
  assert.ok(at.getX() > 3300 && at.getX() < 3400 && at.getY() > 3200 && at.getY() < 3300, 'standing in the Emir\'s Arena');
  assert.equal(Object.keys(save.attributes ?? {}).some((key) => /stash/.test(key)), false);
  for (const handler of hooks.shutdowns) handler();
});

test("the arena's antifire and anti-venom never leave it, even through a mid-fight save; the player's own antifire comes back", (t) => {
  const Dragonfire = require('../plugins/combat/DragonfireProtection');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const [a, b] = toLoadouts(t, 1);
  Dragonfire.setDragonfireProtection(a, { tier: Dragonfire.DragonfireProtectionTier.ANTIFIRE, seconds: 300, label: 'antifire potion' });
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.ok(Battle.fightFor(a));
  assert.equal(Dragonfire.getDragonfireProtectionTier(a), Dragonfire.DragonfireProtectionTier.NONE, 'their own antifire waits outside');
  const combat = a.getCombat();
  Dragonfire.setDragonfireProtection(a, { tier: Dragonfire.DragonfireProtectionTier.SUPER_ANTIFIRE, seconds: 360, label: 'extended super antifire' });
  combat.getTeleblockTimer().start(300);
  combat.getPoisonClock().protectBriefly(300);
  const save = PlayerSave.fromPlayer(a);
  assert.equal(save.teleblockTimer, 0, 'no arena Tele Block in the save');
  assert.ok(save.fireImmunityTimer > 290 && save.fireImmunityTimer <= 300, `their own antifire timer (${save.fireImmunityTimer})`);
  assert.equal(save.poisonClock, undefined, 'no poison clock of their own');
  assert.equal(save.getPoisonImmunityTimer(), 0, 'the arena anti-venom is not rebuilt from the legacy seconds');
  assert.equal(save.attributes[Dragonfire.ATTR_DRAGONFIRE_STATE]?.tier, Dragonfire.DragonfireProtectionTier.ANTIFIRE, 'their own antifire, not the arena super antifire');
  Stash.restore(a);
  assert.equal(Dragonfire.getDragonfireProtectionTier(a), Dragonfire.DragonfireProtectionTier.ANTIFIRE, 'their own antifire back');
  for (const handler of hooks.shutdowns) handler();
});

// A relog rebuilds the antifire from the saved fire timer and the saved tier: a mid-fight save must write the player's
// own of both, not the arena's tier beside their own timer.
for (const [own, arena] of [['SUPER_ANTIFIRE', 'ANTIFIRE'], ['ANTIFIRE', 'SUPER_ANTIFIRE']]) {
  test(`a mid-fight save keeps their own ${own.toLowerCase()} across a relog, not the arena's ${arena.toLowerCase()}`, (t) => {
    const Dragonfire = require('../plugins/combat/DragonfireProtection');
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const Tier = Dragonfire.DragonfireProtectionTier;
    // The server persists the tier when DragonfireProtection attaches; this file's api stub drops persistAttribute.
    PlayerSave.persistAttribute(Dragonfire.ATTR_DRAGONFIRE_TIER, null);
    const [a, b] = toLoadouts(t, 1);
    t.after(() => { for (const handler of hooks.shutdowns) handler(); }); // ends the fight even if an assert fails
    Dragonfire.setDragonfireProtection(a, { tier: Tier[own], seconds: 300, label: 'their own' });
    click(a, 'pvp_arena_unrankedduel:opponent_confirm');
    click(b, 'pvp_arena_unrankedduel:opponent_confirm');
    assert.ok(Battle.fightFor(a));
    Dragonfire.setDragonfireProtection(a, { tier: Tier[arena], seconds: 360, label: "the arena's" });
    const save = PlayerSave.fromPlayer(a);
    assert.deepEqual(save.attributes[Dragonfire.ATTR_DRAGONFIRE_TIER], { tier: Tier[own], label: 'their own' }, 'their own tier saved');
    const relogged = new Player(null);
    relogged.getSession = () => ({ sendClientPacket: () => true, write: () => true });
    relogged.setUsername('relogged');
    // The relog: the stashed state isn't loaded (it's rebuilt), so only the saved timer and tier remain.
    delete save.attributes[Dragonfire.ATTR_DRAGONFIRE_STATE];
    save.applyToPlayer(relogged);
    assert.equal(Dragonfire.getDragonfireProtectionTier(relogged), Tier[own], `still their own ${own.toLowerCase()} after the relog`);
  });
}

test('a fight never starts on top of a character already put aside', (t) => {
  const [a, b] = toLoadouts(t, 1);
  a.getInventory().add(new core.Item(995, 5));
  Stash.save(a);
  a.getInventory().add(new core.Item(995, 9));
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.equal(Battle.fightFor(a), null);
  assert.equal(Battle.fightFor(b), null);
  assert.equal(a.getInventory().getAmount(995), 9, 'nothing replaced');
  Stash.restore(a);
  assert.equal(a.getInventory().getAmount(995), 5);
});

test('a shutdown ends fights with no winner, and a death under way still drops nothing', (t) => {
  const [a, b] = toFight(t);
  tick(21);
  for (const handler of hooks.beforeDeath) handler({ player: b, preventDeath: false });
  b.isDying = true; // the core's death task is under way (4 ticks) as the world stops
  const wins = a.sent.messages.filter((m) => /wins:/.test(m)).length;
  const [c, d] = toFight(t);
  tick(21);
  for (const handler of hooks.shutdowns) handler();
  assert.equal(Battle.fightFor(c), null);
  assert.equal(Battle.fightFor(d), null);
  assert.ok(!c.sent.messages.some((m) => /has won/.test(m)) && !d.sent.messages.some((m) => /has won/.test(m)), 'no winner');
  assert.equal(a.sent.messages.filter((m) => /wins:/.test(m)).length, wins);
  assert.equal(Battle.fightFor(b), null, 'out of the arena, their own character back');
  const drop = { player: b, shouldDrop: true };
  for (const handler of hooks.drops) handler(drop);
  assert.equal(drop.shouldDrop, false, 'the dying loser keeps their own items');
  const death = { player: b, killer: a, handled: false };
  for (const handler of hooks.deaths) handler(death);
  assert.equal(death.handled, true);
  b.isDying = false;
});

test('forged load-out slots change nothing', (t) => {
  const a = realPlayer(t, 'Alpha');
  hooks.objects.get(cache.getLocId('pvpa_lobby_supplies_chest'))({ player: a });
  const before = JSON.stringify(Loadouts.loadout(a, 0));
  const inv = cache.getComponentId('pvp_arena_stagingarea_supplies:0inventory');
  const list = cache.getComponentId('pvp_arena_stagingarea_supplies:0items_list');
  for (const [from, to, fromSlot, toSlot] of [[inv, inv, 0, 65535], [list, inv, 39, 65535], [list, inv, 99999, 3], [inv, inv, -1, 2]]) {
    emit('player:widget-action', { player: a, packet: { sourceWidgetId: from, targetWidgetId: to, sourceSlot: fromSlot, targetSlot: toSlot }, handled: false });
  }
  click(a, 'pvp_arena_stagingarea_supplies:0items_list', 70000);
  click(a, 'pvp_arena_stagingarea_supplies:0inventory', 500, 2);
  assert.equal(JSON.stringify(Loadouts.loadout(a, 0)), before);
  a.setAttribute('pvp-arena:loadouts', { a: { spellbook: 9, worn: { hat: 1e9, bogus: 4 }, inventory: new Array(70000).fill(39) } });
  const value = Loadouts.loadout(a, 0);
  assert.equal(value.inventory.length, 28);
  assert.equal(value.spellbook, 0);
  assert.deepEqual(Object.keys(value.worn), []);
});

test('the arena starts per-character counters afresh and puts the real ones back', (t) => {
  const a = realPlayer(t, 'Alpha');
  a.setAttribute('ring-of-recoil:damage', 17);
  a.setAttribute('imbued-heart:ready-at', 123456);
  a.setHasVengeance(true);
  Stash.save(a);
  assert.equal(a.getAttribute('ring-of-recoil:damage'), 0);
  assert.equal(a.getAttribute('imbued-heart:ready-at'), 0);
  assert.equal(a.hasVengeanceReturn(), false);
  a.setAttribute('ring-of-recoil:damage', 30);
  a.setHasVengeance(true);
  Stash.restore(a);
  assert.equal(a.getAttribute('ring-of-recoil:damage'), 17);
  assert.equal(a.getAttribute('imbued-heart:ready-at'), 123456);
  assert.equal(a.hasVengeanceReturn(), false);
});

test('a player who died with the screen open is not taken into a fight', (t) => {
  const [a, b] = toLoadouts(t, 1);
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  a.isDying = true;
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.equal(Battle.fightFor(a), null);
  assert.equal(Battle.fightFor(b), null);
  a.isDying = false;
});

test("a load-out item the build's levels can't wear isn't worn: no 70 Defence armour on a 1 Def Pure", (t) => {
  const { EquipmentRequirements } = require('../dist/game/model/equipment/EquipmentRequirements');
  // The items' wear requirements, as the server loads them.
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const a = realPlayer(t, 'Alpha');
  Stash.save(a);
  // An enum 4390 body that needs more than 1 Defence, put in the 1 Def Pure's (build 2) body slot.
  const values = core.CacheDefinitions.getEnumValues(4390);
  let pick = null;
  for (const [index, id] of values) {
    const definition = core.ItemDefinition.forId(id);
    if (definition.getEquipmentType?.()?.getSlot?.() !== core.Equipment.BODY_SLOT) continue;
    const pure = { getSkillManager: () => ({ getMaxLevel: (skill) => (skill === core.Skill.DEFENCE ? 1 : 99), getCombatLevel: () => 90 }), getCombat: () => ({}) };
    if (EquipmentRequirements.getUnmet(pure, definition) != null) { pick = { index, id }; break; }
  }
  assert.ok(pick, 'a body needing Defence is in the list');
  const value = Loadouts.loadout(a, 2);
  value.worn.torso = pick.index;
  a.setAttribute('pvp-arena:loadouts', { c: value });
  Loadouts.equip(a, 2);
  assert.notEqual(a.getEquipment().getItems()[core.Equipment.BODY_SLOT]?.getId?.(), pick.id, 'the body is not worn');
  Stash.restore(a);
});

// A skill the build doesn't set is the player's own; it doesn't stop a load-out item (Bow of Faerdhinen, 70 Agility).
test("a load-out item needing a skill the build doesn't set is worn whatever the player's own level: Bow of Faerdhinen at 1 Agility", (t) => {
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const a = realPlayer(t, 'Alpha');
  const agility = core.Skill.AGILITY;
  a.getSkillManager().setMaxLevels(agility, 1, false).setCurrentLevel(agility, 1, false);
  Stash.save(a);
  const bow = core.ItemIdentifiers.BOW_OF_FAERDHINEN;
  assert.ok((core.ItemDefinition.forId(bow).getRequirements?.() ?? [])[agility.getIndex()] >= 70, 'control: the bow needs 70 Agility');
  const entry = [...core.CacheDefinitions.getEnumValues(4390)].find(([, id]) => id === bow);
  assert.ok(entry, 'the bow is in the load-out list');
  const value = Loadouts.loadout(a, 0); // Max/Med
  value.worn.rhand = entry[0];
  a.setAttribute('pvp-arena:loadouts', { a: value });
  Loadouts.equip(a, 0);
  assert.equal(a.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.(), bow, 'the bow is worn');
  Stash.restore(a);
  assert.equal(a.getSkillManager().getMaxLevel(agility), 1, 'their own Agility back');
});

test("the player's own Tele Block ends as the fight starts (Wiki: it ends on leaving the Wilderness) and is not given back, mid-fight save included", (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const [a, b] = toLoadouts(t, 1);
  t.after(() => { for (const handler of hooks.shutdowns) handler(); });
  a.getCombat().getTeleblockTimer().start(300); // their own, from before the fight
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.ok(Battle.fightFor(a));
  assert.equal(a.getCombat().getTeleblockTimer().secondsRemaining(), 0, 'ended as the fight starts');
  assert.equal(PlayerSave.fromPlayer(a).teleblockTimer, 0, 'a mid-fight save holds no Tele Block');
  Stash.restore(a);
  assert.equal(a.getCombat().getTeleblockTimer().secondsRemaining(), 0, 'not given back after the fight');
});

test("a Vengeance cooldown and a divine potion from the fight stay in the arena; the player's own come back, mid-fight save included", (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const DIVINE = 'potions:divine:state';
  const own = { endsAt: Date.now() + 200000, targets: [{ skillIndex: core.Skill.STRENGTH.getIndex(), target: 1, endsAt: Date.now() + 200000 }] };
  const [a, b] = toLoadouts(t, 1);
  t.after(() => { for (const handler of hooks.shutdowns) handler(); });
  a.getVengeanceTimer().start(20);
  a.setAttribute(DIVINE, own);
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  assert.ok(Battle.fightFor(a));
  assert.equal(a.getVengeanceTimer().secondsRemaining(), 0, 'the fight starts with no cooldown');
  assert.equal(a.getAttribute(DIVINE), null, 'nor their own divine potion');
  a.getVengeanceTimer().start(30); // a Lunar load-out's Vengeance
  a.setAttribute(DIVINE, { endsAt: Date.now() + 300000, targets: [] }); // an arena divine potion
  const save = PlayerSave.fromPlayer(a);
  assert.ok(save.getLastVengeanceTimer() > 15 && save.getLastVengeanceTimer() <= 20, `their own cooldown saved (${save.getLastVengeanceTimer()})`);
  assert.equal(save.attributes[DIVINE], own, 'their own divine potion saved');
  Stash.restore(a);
  const left = a.getVengeanceTimer().secondsRemaining();
  assert.ok(left > 15 && left <= 20, `their own cooldown back, not the arena's 30 (${left}s)`);
  assert.equal(a.getAttribute(DIVINE), own, "their own divine potion back, not the arena's");
});

test("the player's own poison or venom is put aside for the fight and comes back after it, through a mid-fight save too", (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const [a, b] = toLoadouts(t, 1);
  a.setPoisonDamage(6);
  a.setVenomed(true);
  a.setLastVenomDamage(10);
  b.setPoisonDamage(4); // ordinary poison
  click(a, 'pvp_arena_unrankedduel:opponent_confirm');
  click(b, 'pvp_arena_unrankedduel:opponent_confirm');
  const fight = Battle.fightFor(a);
  assert.ok(fight);
  assert.equal(a.getPoisonDamage(), 0, 'the fight starts clean');
  assert.equal(a.isVenomed(), false);
  assert.equal(b.getPoisonDamage(), 0);
  const save = PlayerSave.fromPlayer(a);
  assert.equal(save.getPoisonDamage(), 6, "a mid-fight save writes their own venom");
  assert.equal(save.isVenomed(), true);
  assert.equal(save.lastVenomDamage, 10);
  b.setPoisonDamage(8); // poisoned in the arena
  b.setVenomed(true);
  fight.forfeit(a);
  for (const player of [a, b]) {
    if (Battle.fightFor(player)) fight.left(player, false);
  }
  assert.equal(Stash.stashed(a), null);
  assert.equal(Stash.stashed(b), null);
  assert.equal(a.getPoisonDamage(), 6, 'their own venom comes back');
  assert.equal(a.isVenomed(), true);
  assert.equal(a.getLastVenomDamage(), 10);
  assert.equal(b.getPoisonDamage(), 4, "the arena's venom stays behind; their own poison comes back");
  assert.equal(b.isVenomed(), false);
  tick(40);
  assert.equal(a.getPoisonDamage(), 8, 'their venom ticks again: a hit of 6, then 8 next');
  assert.equal(b.getPoisonDamage(), 3, 'their poison ticks again');
});

test('the winner cannot carry the duel load-out through the Gateway in Guide prices (#8945)', (t) => {
  require("../plugins/items/ItemDefinitionLoader.plugin").register(PluginManager.createApi("ArenaItems"));
  const checker = PluginManager.createApi('ArenaPriceChecker');
  require('../plugins/interface/PriceChecker.plugin').register(checker);
  hooks.custom['price-checker:remove-temporary-items'] = [
    event => checker.emitCustomEvent('price-checker:remove-temporary-items', event),
  ];
  t.after(() => { delete hooks.custom['price-checker:remove-temporary-items']; });
  const [a, b] = toLoadouts(t);
  b.getInventory().add(new core.Item(995, 1234));
  for (const player of [a, b]) click(player, 'pvp_arena_unrankedduel:opponent_confirm');
  tick(21);
  Battle.fightFor(a).forfeit(a);
  const button = (buttonId) => PluginManager.emitInterfaceActionClick({ player: b, buttonId, action: 1, handled: false });
  const occupied = () => b.getInventory().getValidItems().length;
  const before = occupied();
  b.setNeedsPlacement(false); // the arena just placed it, and no tick has passed
  button((387 << 16) | 3);
  assert.equal(b.getInterfaceId(), 464);
  button((464 << 16) | 10);
  assert.ok(occupied() < before, 'a real load-out item entered the checker');
  hooks.objects.get(cache.getLocId('pvpa_battlearea_trapdoor'))({ player: b });
  assert.equal(Battle.fightFor(b), null);
  const open = b.getInterfaceId();
  b.getPacketSender().sendInterfaceRemoval();
  assert.equal(occupied(), 1, 'only the original coins remain after closing');
  assert.equal(b.getInventory().getAmount(995), 1234);
  assert.notEqual(open, 464);
});

test("the load-out's gear needs no quests of the player's own while they fight (Wiki: duellists use a separate profile)", (t) => {
  const hooks = [];
  Battle.attachBattle(new Proxy({}, { get: (_, key) => (key === 'onCustomEvent' ? (name, fn) => { if (name === 'quest:equipment-waived') hooks.push(fn); } : () => {}) }), { leftFight() {} });
  const waived = (player) => {
    const request = { player, itemId: core.ItemIdentifiers.DRAGON_DAGGER, waived: false };
    hooks.forEach((hook) => hook(request));
    return request.waived;
  };
  const [a, b] = toFight(t);
  assert.equal(waived(a), true);
  assert.equal(waived(b), true);
  assert.equal(waived(realPlayer(t, 'Watcher', 3368, 3270)), false, 'someone standing by');
});

// Run after yarn build: node --test tests/shield-of-arrav-capture.test.cjs
// Shield of Arrav as the revision 243 captures ShieldOfArrav-BlackArmGang (BA) and -PhoenixGang (PH) play it.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');
const { buildJournal } = require('../plugins/quests/shieldofarrav/Journal.ShieldOfArrav');
const core = PluginManager.getCoreApi();
const N = core.NpcIdentifiers;
const PAGES = [{ page: 'Shield of Arrav' }];
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
});

function register() {
  const hooks = new Map(), custom = new Map(), ground = [], prompts = [], tasks = [], areas = [];
  const on = (map, key, fn) => map.set(key, [...(map.get(key) ?? []), fn]);
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: (task) => { task.setRunning(true); tasks.push(task); } } },
    persistAttribute() {}, registerArea: (area) => areas.push(area),
    onCustomEvent: (event, fn) => on(custom, event, fn),
    emitCustomEvent: (event, payload) => { for (const fn of custom.get(event) ?? []) fn(payload); },
    getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args) }),
    getWorld: () => ({ getNpcs: () => [] }),
    sendMultiChatboxPrompt: (player, title, ...options) => prompts.push({ title, options }),
  }, { get: (target, prop) => target[prop] ?? ((...args) => {
    const fn = args.findLast((arg) => typeof arg === 'function');
    if (fn) on(hooks, prop, fn);
  }) });
  require('../plugins/quests/quests/ShieldOfArrav.Quest')(api);
  return { hooks, on: (event, fn) => on(custom, event, fn), ground, prompts, tasks, areas,
    quest: getRegisteredQuests().findLast((quest) => quest.key === 'shield_of_arrav'),
    emit: (event, payload) => { api.emitCustomEvent(event, payload); return payload; },
    call: (event, payload) => { for (const fn of hooks.get(event) ?? []) fn(payload); return payload; },
    tick: () => { for (const task of [...tasks]) if (task.isRunning()) task.tick(); } };
}

function player({ gang = 0, at = [3228, 3369, 0] } = {}) {
  const attributes = new Map(gang ? [['shield-of-arrav.gang', gang]] : []), items = new Map(), bank = new Map();
  const packets = [], messages = [], boxes = [];
  const container = (map) => ({
    getAmount: (id) => map.get(id) ?? 0, contains: (id) => (map.get(id) ?? 0) > 0,
    adds: (id, amount) => map.set(id, (map.get(id) ?? 0) + amount),
    deleteNumber: (id, amount) => map.set(id, Math.max(0, (map.get(id) ?? 0) - amount)),
    getFreeSlots: () => 28 - [...map].reduce((sum, [id, n]) => sum + ([995, 11173, 11174].includes(id) ? Number(n > 0) : n), 0),
    isFull() { return this.getFreeSlots() <= 0; }, getItems: () => [],
  });
  const inventory = container(items), vault = container(bank);
  const packet = new Proxy({}, { get: (_, method) => (...args) => { packets.push([method, ...args]); return packet; } });
  let location = new core.Location(...at);
  const p = { attributes, items, bank, packets, messages, boxes,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory, getBanks: () => [vault], getEquipment: () => container(new Map()),
    getLocation: () => location, moveTo: (tile) => { location = tile; }, getPrivateArea: () => null,
    getUsername: () => 'Tester', getDisplayName: () => 'Tester', getPacketSender: () => packet, getFrameUpdater: () => ({ clear() {} }),
    getDialogueManager: () => ({ reset() {}, isActive: () => false,
      startDialogues: (chain) => boxes.push([...chain.getDialogues().values()].map((d) => d.text ?? d.getText?.())) }),
    getSkillManager: () => ({ getCombatLevel: () => 20, addExperiences() {} }),
    sendMessage: (message) => messages.push(message), isPlayer: () => true, isNpc: () => false, isRegistered: () => true,
    getAsPlayer: () => p, getIndex: () => 1, performAnimation: (animation) => packets.push(['animation', animation.getId(), animation.getDelay()]),
  };
  return p;
}
const varbit = (p, id) => p.packets.filter(([method, key]) => method === 'sendVarbit' && key === id).at(-1)?.[2];
const sounds = (p) => p.packets.filter(([method]) => method === 'sendSound').map(([, id, , delay]) => [id, delay]);
const boxText = (p) => p.boxes.at(-1)?.join(' ');
const door = (q, p, id, x, y, face) => q.emit('door:toggle', { player: p, objectId: id, handled: false,
  object: new core.GameObject(id, new core.Location(x, y, 0), 0, face, null) });
const line = (q, p, npcId, text, step = { text }) => q.emit('npc-dialogue:line', { player: p, npcId, text, step, pages: PAGES });

test('gang doors refuse outsiders in a box, let members through to Doors and never hold anyone in', () => {
  const q = register();
  const stranger = player({ at: [3185, 3387, 0] });
  assert.equal(door(q, stranger, 2399, 3185, 3388, 3).handled, true);
  assert.equal(stranger.messages.at(-1), 'This door seems to be locked from the inside.');
  assert.deepEqual(sounds(stranger), [[2402, 0]], 'BA653');
  const inside = player({ at: [3185, 3388, 0] });
  assert.equal(door(q, inside, 2399, 3185, 3388, 3).handled, false);
  const member = player({ gang: 2, at: [3185, 3387, 0] }); q.quest.setStage(member, 4);
  assert.equal(door(q, member, 2399, 3185, 3388, 3).handled, false);

  const store = player({ at: [3251, 3386, 0] });
  assert.equal(door(q, store, 2398, 3251, 3386, 3).handled, true);
  assert.equal(boxText(store), 'The door is securely locked.');
  store.items.set(759, 1);
  const opened = []; q.on('door:open', (event) => opened.push(event.player));
  assert.equal(door(q, store, 2398, 3251, 3386, 3).handled, true); door(q, store, 2398, 3251, 3386, 3);
  assert.equal(opened.length, 0, 'BA1049: the message first'); q.tick(); assert.deepEqual(opened, [store], 'BA1050: then the door');
  assert.deepEqual(store.messages, ["You unlock the door using the key you're carrying."]);
  store.moveTo(new core.Location(3251, 3385, 0));
  door(q, store, 2398, 3251, 3386, 3);
  assert.equal(store.messages.length, 1, 'BA1095: leaving says nothing');

  const phoenix = player({ gang: 1, at: [3247, 9780, 0] }); q.quest.setStage(phoenix, 4);
  assert.equal(door(q, phoenix, 2397, 3247, 9779, 1).handled, false);
  phoenix.attributes.set('shield-of-arrav.gang', 2);
  const request = { player: phoenix, objectId: 2397, handled: false, object: new core.GameObject(2397, new core.Location(3247, 9779, 0), 0, 1, null) };
  try { q.emit('door:toggle', request); } catch { /* no dialogue runtime here: Straven's talk was started */ }
  assert.deepEqual([phoenix.getLocation().getX(), phoenix.getLocation().getY()], [3247, 9780]);
});

test('the chest and cupboard open, show their contents and shut on the recorded ticks', () => {
  for (const [gang, id, open, tile, half, opening, finding, text] of [
    [1, 2403, 2404, [3235, 9761, 0], 763, 52, 51, 'chest'], [2, 2400, 2401, [3189, 3385, 1], 765, 58, 57, 'cupboard'],
  ]) {
    const q = register(), p = player({ gang, at: tile }); q.quest.setStage(p, 4); p.items.set(526, 28);
    const object = new core.GameObject(id, new core.Location(...tile), 10, 0, null);
    const click = () => q.call('onObjectInteraction', { player: p, objectId: id, object, clickType: 1, definition: { getInteractions: () => ['Open'] } });
    click(); click();
    assert.equal(q.tasks.length, 1, 'a second click while it opens does nothing');
    assert.deepEqual(p.packets.find(([method]) => method === 'animation'), ['animation', 536, 10]);
    assert.deepEqual(sounds(p), [[opening, 10]]);
    const swaps = () => p.packets.filter(([method]) => method === 'sendObject').map(([, loc]) => loc.getId());
    q.tick();
    assert.deepEqual(swaps(), [open]); assert.deepEqual(sounds(p).at(-1), [finding, 45]);
    assert.equal(boxText(p), `You open the ${text} and find half of a shield inside, but you don't have enough room to take it.`);
    assert.equal(p.items.get(half) ?? 0, 0);
    q.tick(); q.tick(); assert.deepEqual(swaps(), [open, id]);
    // With room: the half comes with the box and a banked one goes.
    p.items.clear(); p.bank.set(half, 1);
    const [find, empty] = gang === 1 ? ['PCs1ps', 'e9Vp8e'] : ['T17vKO', 'ZP1-L8'];
    const answer = (stepId) => q.hooks.get('onNpcDialogueCondition')[0]({ player: p, stepId, text: '', pages: PAGES });
    assert.deepEqual([answer(find), answer(empty)], [true, false]);
    const found = q.emit('npc-dialogue:action', { player: p, stepId: gang === 1 ? '1Bl-Ee' : 'OVz4IP' });
    assert.deepEqual(found.box, { items: [half] }); assert.equal(p.items.get(half), 1); assert.equal(p.bank.get(half), 0);
    assert.deepEqual([answer(find), answer(empty)], [false, true]);
    q.quest.setStage(p, 6); p.items.clear();
    assert.deepEqual([answer(find), answer(empty)], [false, true], 'nothing after the hand-in');
  }
});

test("Straven's task, key and chat bits land on their recorded lines", () => {
  const q = register(), p = player(); q.quest.setStage(p, 2); p.attributes.set('shield-of-arrav.phoenix-location-known', true);
  q.emit('npc-dialogue:choice', { player: p, npcId: N.STRAVEN, option: "I'd like to offer you my services." });
  assert.equal(q.quest.getStage(p), 2);
  line(q, p, N.STRAVEN, 'Now, obviously I know nothing about the Phoenix Gang...').before();
  assert.equal(q.quest.getStage(p), 3); assert.equal(q.quest.varpValue(3, p), 8, 'PH1176');
  p.items.set(761, 1);
  const show = q.emit('npc-dialogue:action', { player: p, npcId: N.STRAVEN, stepId: 'yTjspJ' });
  assert.deepEqual(show.box, { items: [761] }); assert.equal(q.quest.getStage(p), 3);
  const key = q.emit('npc-dialogue:action', { player: p, npcId: N.STRAVEN, stepId: 'G02Ai7' });
  assert.deepEqual(key.box, { items: [759] }); assert.equal(q.quest.varpValue(4, p), 9);
  assert.equal(p.items.get(761), 0); assert.equal(p.items.get(759), 1);
  line(q, p, N.STRAVEN, 'This other group? Any idea who they are?').before(); assert.equal(varbit(p, 11516), 1);
  line(q, p, N.STRAVEN, 'Still, if you really want to go there, ask the tramp.').before(); assert.equal(varbit(p, 11515), 1);
});

test("Straven's menus: the gang option needs Baraek, and an asked option isn't offered again", () => {
  const q = register(), p = player(); q.quest.setStage(p, 2);
  const menu = (extra = {}) => q.emit('npc-dialogue:menu', { player: p, npcId: N.STRAVEN, prompt: '', via: null, chosen: null,
    options: ['I know who you are!', 'Other', "Who's there?"].map((text) => ({ text })), ...extra }).options.map((option) => option.text);
  assert.deepEqual(menu(), ['Other', "Who's there?"], 'BA1115');
  p.attributes.set('shield-of-arrav.phoenix-location-known', true);
  assert.equal(menu().length, 3, 'PH1132');
  assert.deepEqual(menu({ via: 'other', chosen: 'Other' }), ['I know who you are!', "Who's there?"]);
});

test('the Weaponsmaster is hidden from his killer on Katrine\'s task until the hand-in', async () => {
  const q = register(), p = player(); q.quest.setStage(p, 3);
  const npc = { getLocation: () => new core.Location(3246, 3384, 1), getId: () => 5211 };
  q.call('onNpcDeath', { killer: p, npc, npcId: 14137 }); await null;
  assert.ok(!p.attributes.get('shield-of-arrav:weaponsmaster-dead'), 'not without the task');
  p.attributes.set('shield-of-arrav:black-arm-task', true);
  q.call('onNpcDeath', { killer: p, npc, npcId: 14137 });
  assert.notEqual(varbit(p, 11513), 1, 'his drops resolve first');
  await null; assert.equal(varbit(p, 11513), 1);
  p.items.set(767, 2);
  q.emit('npc-dialogue:action', { player: p, npcId: N.KATRINE, stepId: 'i8Y3sS' });
  assert.equal(varbit(p, 11513), 0); assert.equal(q.quest.getStage(p), 4);
  const spawns = JSON.stringify(require('../data/definitions/npc-spawns.json'));
  assert.ok(spawns.includes('"x":3246,"y":3384,"id":5211'), 'spawned as the multinpc, which varbit 11513 hides');
  assert.equal(core.CacheDefinitions.getNpcId('weaponsmaster'), 5211);
});

test("Jonny's report is the killer's alone and only for Straven's task", () => {
  const q = register(), p = player(); q.quest.setStage(p, 3);
  const kill = () => q.call('onNpcDeath', { killer: p, npcId: 14139, npc: { getLocation: () => new core.Location(3222, 3395, 0) } });
  kill(); assert.equal(q.ground.length, 0);
  p.attributes.set('shield-of-arrav:phoenix-task', true); kill();
  assert.equal(q.ground.length, 1); assert.equal(q.ground[0][0], p); assert.equal(q.ground[0][1].getId(), 761);
  assert.equal(q.ground[0][4].goesGlobal, false);
  assert.deepEqual(p.messages, ['<col=ef1020>Untradeable drop: Intel report</col>']);
  p.items.set(761, 1); kill(); assert.equal(q.ground.length, 1);
});

test('the report and the plaque can be read', () => {
  const q = register(), p = player(); p.items.set(761, 1);
  assert.equal(q.call('onItemAction', { player: p, itemId: 761, option: 'Read' }).handled, true);
  assert.ok(p.packets.some(([method, text, uid]) => method === 'sendString' && text === 'Intelligence Report' && uid === ((291 << 16) | 6)));
  assert.ok(p.packets.some(([method, id]) => method === 'sendInterface' && id === 291));
  const plaque = q.call('onObjectInteraction', { player: p, objectId: 23636, clickType: 1, definition: { getInteractions: () => ['Read'] } });
  assert.equal(plaque.handled, true);
  assert.ok(p.packets.some(([method, id]) => method === 'sendInterface' && id === 531));
});

test('the curator swaps the half in a full inventory, and the halves combine with their sound', () => {
  const q = register(), p = player({ gang: 1 }); q.quest.setStage(p, 4); p.items.set(763, 1); p.items.set(526, 27);
  const give = q.emit('npc-dialogue:action', { player: p, npcId: N.CURATOR_HAIG_HALEN, stepId: 'uVC1_f' });
  assert.deepEqual(give.box, { items: [763, 11173] }); assert.equal(p.items.get(11173), 2); assert.equal(varbit(p, 11514), 1, 'PH1748');
  p.items.set(526, 0); p.items.set(11174, 1);
  q.call('onItemAction', { player: p, itemId: 11173, option: 'Inspect' });
  assert.equal(q.prompts.at(-1).title, 'Combine the two half-certificates?'); assert.equal(p.items.get(769) ?? 0, 0);
  q.prompts.at(-1).options[1]();
  assert.equal(p.items.get(769), 1); assert.deepEqual(sounds(p).at(-1), [1413, 0]);
  const blackArm = player({ gang: 2 }); q.quest.setStage(blackArm, 4); blackArm.items.set(765, 1);
  q.emit('npc-dialogue:action', { player: blackArm, npcId: N.CURATOR_HAIG_HALEN, stepId: 'uVC1_f' });
  assert.equal(varbit(blackArm, 11514), 2, 'BA1369');
});

test("the king turns down another player's certificate and pays the player's own once", () => {
  const q = register(), p = player({ gang: 1 }); q.quest.setStage(p, 4); p.items.set(769, 1);
  const use = q.call('onItemOnNpc', { player: p, itemId: 769, npcId: N.KING_ROALD_3 });
  assert.equal(use.handled, true); assert.match(boxText(p), /^The name on this certificate isn't yours!/);
  q.emit('npc-dialogue:action', { player: p, npcId: N.KING_ROALD_3, stepId: '25_j1f' });
  assert.equal(q.quest.getStage(p), 4); assert.equal(p.items.get(769), 1);
  q.quest.setStage(p, 6);
  q.emit('npc-dialogue:action', { player: p, npcId: N.KING_ROALD_3, stepId: '25_j1f' });
  assert.equal(q.quest.getStage(p), 7); assert.equal(p.items.get(995), 600);
  assert.equal(q.quest.varpValue(7, p), 10); assert.equal(p.attributes.get('shield-of-arrav:lamp'), 1);
});

test('a lost lamp comes back from the king until it has been used', () => {
  const q = register(), p = player({ gang: 1 }); q.quest.setStage(p, 7); p.attributes.set('shield-of-arrav:lamp', 1);
  const talk = () => q.call('onNpcInteraction', { player: p, npcId: N.KING_ROALD_3, clickType: 1, definition: { getActions: () => ['Talk-to'] } }).handled === true;
  p.bank.set(34755, 1); assert.equal(talk(), false, 'banked');
  p.bank.clear(); assert.equal(talk(), true); assert.equal(boxText(p), 'Here, citizen. I have this lamp for you. Thanks!');
  q.emit('quest-lamps:used', { player: p, itemId: 34755 });
  assert.equal(varbit(p, 16795), 1); assert.equal(talk(), false);
  assert.equal(q.emit('quest-lamps:use', { player: p, itemId: 34755, allowed: true }).allowed, false);
});

test('the bookcase gives the book again after it was read, and nothing before the quest', () => {
  const q = register(), p = player();
  const search = () => q.call('onObjectInteraction', { player: p, objectId: 2402, clickType: 1, definition: { getInteractions: () => ['Search'] } }).handled;
  assert.ok(!search(), 'an ordinary bookcase');
  q.quest.setStage(p, 2); p.items.set(757, 1);
  assert.ok(!search(), 'already carried');
  const found = q.emit('npc-dialogue:action', { player: (p.items.clear(), p), stepId: 'SIJP5j' });
  assert.deepEqual(found.box, { items: [757] }); assert.deepEqual(sounds(p).at(-1), [2582, 0]);
});

test('recorded chat heads play on the quest\'s lines only', () => {
  const q = register(), p = player();
  const request = (pages) => q.emit('npc-dialogue:line', { player: p, npcId: N.RELDO, text: 'Good luck.', step: { text: 'Good luck.' }, pages });
  assert.equal(request(PAGES).expression, 588); assert.equal(request([{ page: 'Reldo' }]).expression, undefined);
});

test('the journal strikes finished parts and lists the contact not asked yet', () => {
  const plain = (state) => buildJournal(state).map((text) => text.replace(/<col=\w+>/g, ''));
  const both = plain({ stage: 'gangs' });
  assert.ok(both.slice(0, 4).every((text) => text.startsWith('<str>'))); assert.equal(both.length, 11, 'BA289');
  const charlie = plain({ stage: 'gangs', charlieMet: true });
  assert.equal(charlie[11], ''); assert.match(charlie[12], /^According to Reldo, Baraek/, 'BA458');
  const baraek = plain({ stage: 'gangs', baraekPaid: true });
  assert.match(baraek[12], /^According to Reldo, Charlie the Tramp/, 'PH961');
  assert.equal(plain({ stage: 'gangs', baraekPaid: true, stravenTask: true }).length, 16, 'PH1201');
  for (const phoenix of [true, false]) {
    const done = buildJournal({ stage: 'complete', phoenix });
    assert.equal(done.at(-1), '<col=ff0000>QUEST COMPLETE!'); assert.ok(done.slice(0, -1).every((text) => text.startsWith('<str>')));
  }
});

test('Reldo stops offering the quest once a gang is joined, and no quest option is left without an answer', () => {
  const q = register(), p = player({ gang: 2 });
  const variants = require('../data/definitions/npc-dialogues.json')['Shield of Arrav'].variants;
  for (const stage of [4, 6, 7]) {
    q.quest.setStage(p, stage);
    const { variant } = q.hooks.get('onNpcDialogueVariant')[0]({ player: p, npcId: N.RELDO });
    assert.deepEqual(variants[variant].find((step) => step.options).options.map((option) => option.text),
      ['Do you have anything to trade?', "I'd better get going."], 'BA1530');
  }
  const silent = [];
  const walk = (steps) => { for (const step of steps ?? []) { walk(step.steps);
    for (const option of step.options ?? []) option.steps?.length ? walk(option.steps) : silent.push(option.text); } };
  for (const [name, steps] of Object.entries(variants)) if (!name.startsWith('tradeable-items')) walk(steps);
  assert.deepEqual(silent, ['Can you sell me some furs?', "Hello! I'm in search of a quest."], "both play Baraek's own page");
});

test("Charlie's first five coins are not remembered and the second five pay him in full", () => {
  const q = register(), p = player(); q.quest.setStage(p, 3); p.items.set(995, 20);
  const pay = (stepId) => q.emit('npc-dialogue:action', { player: p, npcId: N.CHARLIE_THE_TRAMP, stepId, text: 'You give five coins to Charlie.' });
  pay('4B02GK'); pay('4B02GK'); assert.notEqual(varbit(p, 11511), 1);
  pay('-8uDmL'); assert.equal(varbit(p, 11511), 1); assert.equal(p.items.get(995), 5);
});

test("the Weaponsmaster keeps the Wiki's stats and respawn under his multinpc", () => {
  const q = register(); let override;
  q.areas[0].postEnter({ isNpc: () => true, getId: () => 5211, setCombatOverride: (value) => { override = value; } });
  assert.equal(override.maxHit, 3); assert.equal(override.attackSpeed, 5);
  assert.deepEqual(override.stats.slice(10, 15), [21, 23, 21, -6, 20]);
  assert.equal(core.NpcDefinition.forId(5211).getRespawn(), 350);
});

test('the curator gives more halves on top of a stack, and combining two full stacks needs a slot', () => {
  const q = register(), p = player({ gang: 1 }); q.quest.setStage(p, 6); p.items.set(11173, 2); p.items.set(11174, 2); p.items.set(526, 26);
  const talk = () => q.call('onNpcInteraction', { player: p, npcId: N.CURATOR_HAIG_HALEN, clickType: 1, handled: false, definition: { getActions: () => ['Talk-to'] } }).handled;
  const variant = () => q.hooks.get('onNpcDialogueVariant')[0]({ player: p, npcId: N.CURATOR_HAIG_HALEN });
  assert.match(variant().variant, /curator-again/);
  q.emit('npc-dialogue:action', { player: p, npcId: N.CURATOR_HAIG_HALEN, stepId: 'g7REXu' }); assert.equal(p.items.get(11173), 4);
  const combine = () => q.call('onItemOnItem', { player: p, usedItemId: 11173, usedWithItemId: 11174 });
  combine(); assert.equal(p.items.get(769) ?? 0, 0); assert.equal(p.items.get(11173), 4); assert.equal(p.items.get(11174), 2);
  p.items.set(526, 25); combine(); assert.equal(p.items.get(769), 1); assert.equal(p.items.get(11174), 1);
  q.on('quest:get-stage', (request) => { if (request.key === 'the_dig_site') request.stage = digSite; });
  let digSite = 1, done = false; q.on('quest:is-complete', (request) => { if (request.key === 'the_dig_site') request.complete = done; });
  assert.ok(!variant() && !talk(), "The Dig Site's letter comes first");
  digSite = 5; assert.ok(variant() && talk());
  done = true; assert.ok(!variant() && !talk(), 'then Bone Voyage and his own page');
  const NEWS = 'Have you any interesting news?';
  const menu = (...texts) => q.emit('npc-dialogue:menu', { player: p, npcId: N.CURATOR_HAIG_HALEN, history: [], via: null, chosen: null, options: texts.map((text) => ({ text })) }).options.map((option) => option.text);
  assert.deepEqual(menu(NEWS), ["I'm here about the Shield of Arrav.", NEWS], 'which offer the shield talk');
  assert.deepEqual(menu('Yes.', 'No.'), ['Yes.', 'No.'], "not in a relic's trade question");
  assert.equal(q.emit('npc-dialogue:choice', { player: p, npcId: N.CURATOR_HAIG_HALEN, option: "I'm here about the Shield of Arrav." }).end, true);
  q.quest.setStage(p, 7); assert.deepEqual(menu(NEWS), [NEWS]); q.quest.setStage(p, 6);
  p.items.set(11173, 0); p.items.set(769, 0); assert.ok(variant() && talk(), 'lost halves always come back');
});

test('a completion without a gang cannot be undone by Katrine or Straven, and a stale accept does nothing', () => {
  const q = register(), p = player(); q.quest.setStage(p, 7);
  q.emit('npc-dialogue:choice', { player: p, npcId: N.KATRINE, option: 'Okay, no problem.' });
  line(q, p, N.KATRINE, 'Okay, no problem.', { player: 'Okay, no problem.' }).after?.();
  line(q, p, N.STRAVEN, 'Now, obviously I know nothing').before?.();
  assert.equal(q.quest.getStage(p), 7);
  const fresh = player(); q.quest.setStage(fresh, 2);
  q.emit('npc-dialogue:choice', { player: fresh, npcId: N.KATRINE, option: 'Okay, no problem.' });
  line(q, fresh, N.KATRINE, 'What is this place?', { player: 'What is this place?' }).after?.();
  assert.equal(q.quest.getStage(fresh), 2);
  line(q, fresh, N.KATRINE, 'Okay, no problem.', { player: 'Okay, no problem.' }).after();
  assert.equal(q.quest.getStage(fresh), 3);
});

test('a lamp kept from before it was tracked is replaceable after a login, a used one is not', () => {
  const q = register(), lamp = require('../plugins/items/QuestRewardLamps.plugin').LAMP_IDS.SHIELD_OF_ARRAV;
  const login = (p) => { q.quest.setStage(p, 7); q.call('onPlayerLogin', { player: p }); return p.attributes.get('shield-of-arrav:lamp') ?? 0; };
  const banked = player({ gang: 1 }); banked.bank.set(lamp, 1); assert.equal(login(banked), 1);
  assert.equal(login(player({ gang: 1 })), 0);
});

test('leaving during the chest delay finds nothing', () => {
  const q = register(), p = player({ gang: 1, at: [3235, 9760, 0] }); q.quest.setStage(p, 4);
  q.call('onObjectInteraction', { player: p, objectId: 2403, clickType: 1, definition: { getInteractions: () => ['Open'] },
    object: new core.GameObject(2403, new core.Location(3235, 9761, 0), 10, 0, null) });
  assert.equal(q.tasks.length, 1);
  p.moveTo(new core.Location(3222, 3218, 0)); q.tick(); q.tick(); q.tick();
  assert.equal(p.packets.filter(([method]) => method === 'sendObject').length, 0);
});

test("Inspect has the Wiki's texts for Ironmen, and the lamp can't be banked", () => {
  const q = register(), p = player(); let mode = 'none'; q.on('ironman:mode', (query) => { query.mode = mode; });
  const inspect = (itemId) => { p.items.set(itemId, 1); q.call('onItemAction', { player: p, itemId, option: 'Inspect' }); p.items.set(itemId, 0); return boxText(p); };
  for (const id of [759, 767, 11173]) assert.match(inspect(id), /player who's restricted from trading/);
  mode = 'standard';
  for (const id of [759, 767, 11173]) assert.match(inspect(id), /^It's .* Although your account is restricted from trading, you can still give /);
  const lamp = require('../plugins/items/QuestRewardLamps.plugin').LAMP_IDS.SHIELD_OF_ARRAV;
  const bank = (id) => q.call('onCanBankItem', { player: p, item: new core.Item(id, 1) }).allow;
  assert.equal(bank(lamp), false); assert.equal(bank(995), undefined);
});

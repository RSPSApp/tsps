// Build first: node --test tests/older-holiday-rewards.test.cjs
// Rewards of past holiday events a player can still get on live: Gilbert's rainbow items, Diango's free ones and his
// banana hat, the earlier birthday events' items, the Premier Shield emote, and the reward options that change a style.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const spawns = require('../data/definitions/npc-spawns.json');
const Birthday = require('../plugins/world/seasonal/Data.BirthdayAnniversary');
const BirthdayProgress = require('../plugins/world/seasonal/Progress.BirthdayAnniversary');
const BirthdayRewards = require('../plugins/world/seasonal/Rewards.BirthdayAnniversary');

const { HOUSE_ATTRIBUTE } = require('../plugins/skills/construction/StorageState.Construction');

const UNLOCKED = 'holiday-rewards:unlocked';
const RAINBOW = { Cape: 'pride24_cape', Shirt: 'pride24_shirt', Jumper: 'pride23_jumper', 'Flower Crown': 'pride22_flower_crown', Scarf: 'pride17_scarf' };
const NO_SPACE = "You don't have enough inventory space to take that.";
const CLAIM = 'Do you have any rainbow items I can claim?';
const MEADOW = 'The meadow is looking lovely!', ASK = 'Can I have a flower crown?';
const TAKE_HAT = "Sure, I'll take the hat.", NO_HAT = "No thanks, I don't want it right now.";
const CHECK_ITEMS = "I'd like to check holiday items please!";
const received = name => `You've received a holiday item: <col=ef1020>${name}</col>`;
const unlockedAtDiango = name => `You've unlocked a holiday item: <col=ef1020>${name}</col> - collect it from Diango.`;
let core, nextIndex = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const id = symbol => core.CacheDefinitions.getObjId(symbol);
const unlocked = f => f.player.getAttribute(UNLOCKED) ?? [];
const amount = (f, symbol) => f.player.getInventory().getAmount(id(symbol));
const options = f => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];

function fixture(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`older${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3127, 3398));
  const messages = [];
  player.sendMessage = message => messages.push(message);
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, messages, boxes: [] };
}
function fillInventory(f, free = 0) {
  for (let slot = 0; slot < 28 - free; slot++) f.player.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1));
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}
/** Continues until the next menu or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 30 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    // The text comes back wrapped for the chatbox.
    const shown = f.player.getDialogueManager().getCurrent(), pair = shown.getItemIds?.();
    lines.push(shown.getText?.().replace(/\s+/g, ' '));
    if (pair) f.boxes.push(pair);
    await resume(f);
  }
  return lines;
}
async function talk(f, npcId) {
  const npc = core.NPC.create(npcId, new core.Location(3127, 3399));
  const action = core.CacheDefinitions.getNpc(npcId).actions[0];
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action, clickType: 1, handled: false });
  return readLines(f);
}
async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `${text} is offered: ${options(f).join(' | ')}`);
  await resume(f, index + 1);
  return readLines(f);
}

test('Gilbert and Sir Kit Breaker stand still on their recorded meadow tiles', () => {
  const at = npcId => spawns.filter(row => row.id === npcId).map(({ x, y, level, direction, wanderRadius }) => ({ x, y, level, direction, wanderRadius }));
  assert.deepEqual(at(core.NpcIdentifiers.GILBERT), [{ x: 3127, y: 3399, level: 0, direction: 1, wanderRadius: 0 }]);
  assert.deepEqual(at(core.NpcIdentifiers.SIR_KIT_BREAKER), [{ x: 3128, y: 3400, level: 0, direction: 1, wanderRadius: 0 }]);
  for (const [x, y] of [[3127, 3399], [3128, 3400]]) assert.equal(core.RegionManager.blocked(new core.Location(x, y, 0), null), false, `${x},${y} is open ground`);
});

test("Gilbert offers a player who did neither Pride event live's three options, and hands each item over once", async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers;
  assert.match((await talk(f, GILBERT)).at(-1), /^Hey, older/i);
  // rev 232 recording 3219, tick 13967.
  assert.deepEqual(options(f), ['The meadow is looking lovely!', 'Anything happening around here?', CLAIM]);
  assert.equal((await choose(f, CLAIM)).at(-1), 'Absolutely! I have a cape, shirt, jumper, flower crown and scarf for you. Which would you like?');
  assert.deepEqual(options(f), ['All of them', 'Cape', 'Shirt', 'Jumper', 'More']);
  assert.deepEqual(await choose(f, 'Cape'), ['Gilbert hands you a rainbow cape.']);
  assert.equal(amount(f, RAINBOW.Cape), 1);
  await talk(f, GILBERT); await choose(f, CLAIM);
  assert.deepEqual(await choose(f, 'Cape'), ['Oh, you appear to already have one of those.']);
  assert.equal(amount(f, RAINBOW.Cape), 1);
  await talk(f, GILBERT); await choose(f, CLAIM); await choose(f, 'More');
  assert.deepEqual(options(f), ['Flower Crown', 'Scarf', 'Previous']);
  assert.deepEqual(await choose(f, 'Scarf'), ['Gilbert hands you a rainbow scarf.']);
  await talk(f, GILBERT); await choose(f, CLAIM);
  assert.deepEqual(await choose(f, 'All of them'), ['You should have all of the old rainbow items now!']);
  for (const symbol of Object.values(RAINBOW)) {
    assert.equal(amount(f, symbol), 1, symbol);
    assert.ok(unlocked(f).includes(symbol), `${symbol} is Diango's to give back`);
  }
});

test('a banked rainbow item counts as owned, and a lost one is handed over again', async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers;
  f.player.getBank(0).addItem(new core.Item(id(RAINBOW.Shirt), 1));
  await talk(f, GILBERT); await choose(f, CLAIM);
  assert.deepEqual(await choose(f, 'Shirt'), ['Oh, you appear to already have one of those.']);
  f.player.getBank(0).resetItems();
  await talk(f, GILBERT); await choose(f, CLAIM);
  assert.deepEqual(await choose(f, 'Shirt'), ['Gilbert hands you a rainbow shirt.']);
  assert.equal(amount(f, RAINBOW.Shirt), 1);
});

test("opening Gilbert's item menu unlocks every rainbow item, the love crossbow and poet's jacket at Diango, once", async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers;
  await talk(f, GILBERT);
  assert.deepEqual(unlocked(f), [], 'saying hello is not enough');
  await resume(f, options(f).indexOf(CLAIM) + 1);
  while (!options(f).length) {
    assert.deepEqual([f.messages, unlocked(f)], [[], []], 'nor is asking, until his answer is continued');
    await resume(f);
  }
  // Rev 240 recording 911378, ticks 1776-1778: the first five in this order.
  const lines = ['Rainbow crown shirt', 'Rainbow cape', 'Love crossbow', "Poet's jacket", 'Rainbow jumper', 'Flower crown', 'Rainbow scarf'].map(unlockedAtDiango);
  assert.deepEqual(f.messages, lines);
  for (const symbol of [...Object.values(RAINBOW), 'pride23_crossbow', 'pride23_poets_jacket']) assert.ok(unlocked(f).includes(symbol), symbol);
  await choose(f, 'Cape'); await talk(f, GILBERT); await choose(f, CLAIM);
  assert.deepEqual(f.messages, lines);
});

test('without room Gilbert gives what fits and Diango holds the rest', async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers;
  fillInventory(f, 2);
  await talk(f, GILBERT); await choose(f, CLAIM); f.messages.length = 0;
  assert.deepEqual(await choose(f, 'All of them'), [], 'he does not say the player has them all');
  assert.deepEqual(f.messages, [NO_SPACE]);
  assert.equal(Object.values(RAINBOW).filter(symbol => amount(f, symbol) === 1).length, 2);
  for (const symbol of Object.values(RAINBOW)) assert.ok(unlocked(f).includes(symbol), symbol);
});

test('an item kept in the costume room asks for the bank PIN, then comes from there', async (t) => {
  const pin = require('../plugins/interface/bankpin/Common.BankPin');
  const keypad = core.CacheDefinitions.getInterfaceId('bankpin_keypad');
  const asks = [[RAINBOW.Cape, CLAIM, 'Cape'], [RAINBOW.Cape, CLAIM, 'All of them'],
    [RAINBOW.Scarf, MEADOW, ASK]];
  for (const [symbol, ...path] of asks) {
    const f = fixture(t), box = { hotspotKey: 'TOY_BOX', storage: { [id(symbol)]: 1 } };
    f.player.setAttribute(HOUSE_ATTRIBUTE, { rooms: [[[{ furnitureByLocation: { box } }]]] });
    f.player.setAttribute(pin.ATTRIBUTES.hash, pin.hash(f.player, '1234'));
    await talk(f, core.NpcIdentifiers.GILBERT);
    for (const option of path) await choose(f, option);
    assert.equal(f.player.getInterfaceId(), keypad, `${path.at(-1)}: the keypad stays open`);
    assert.equal(amount(f, symbol), 0);
    await f.connection.dispatch([{ type: 'dialogue_amount', amount: 1234 }]);
    f.connection.processTurnPackets(); core.TaskManager.process(); core.TaskManager.process();
    assert.equal(amount(f, symbol), 1, path.at(-1));
    assert.deepEqual(box.storage, {}, 'moved, not copied');
    if (symbol === RAINBOW.Scarf) assert.deepEqual(f.messages.filter(line => !/PIN/.test(line)), [received('Rainbow scarf'), received('Flower crown')], 'each once');
  }
});

test("Gilbert's meadow talk ends in a flower crown and scarf for someone without a crown, and speaks of colours to someone with one", async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers;
  await talk(f, GILBERT);
  const first = await choose(f, MEADOW);
  assert.ok(first.includes("I know! It didn't always look like this though. It used to be dull and grey!"), 'nobody here did the 2022 event');
  assert.ok(!first.some(line => /Thank you again for your help/.test(line)));
  assert.deepEqual(options(f), [ASK, 'Sounds very colourful!']);
  // Rev 240 recording 911378, ticks 1762-1767.
  assert.deepEqual(await choose(f, ASK), [ASK, "Of course you can. I'll even give you a lovely rainbow scarf to go with it!",
    'Gilbert hands you a flower crown and rainbow scarf.', 'There you go.', "Thank you, I'll wear them with Pride!"]);
  assert.deepEqual(f.messages, [received('Rainbow scarf'), received('Flower crown')]);
  assert.deepEqual(f.boxes, [[id(RAINBOW.Scarf), id(RAINBOW['Flower Crown'])]], 'the scarf on the left');
  assert.deepEqual([amount(f, RAINBOW['Flower Crown']), amount(f, RAINBOW.Scarf)], [1, 1]);
  await talk(f, GILBERT);
  assert.equal((await choose(f, MEADOW)).at(-1), "I'll make sure not too!");

  const scarfed = fixture(t);
  scarfed.player.getBank(0).addItem(new core.Item(id(RAINBOW.Scarf), 1));
  await talk(scarfed, GILBERT); await choose(scarfed, MEADOW);
  assert.ok((await choose(scarfed, ASK)).includes('Gilbert hands you a rainbow flower crown.'));
  assert.deepEqual(scarfed.messages, [received('Flower crown')]);
  assert.equal(amount(scarfed, RAINBOW.Scarf), 0, 'the banked scarf is his one');
});

test('a flower crown refused for want of room can be asked for again, and one kept in the costume room was received', async (t) => {
  const f = fixture(t), { GILBERT } = core.NpcIdentifiers, crown = RAINBOW['Flower Crown'];
  const RECEIVED = "I'll make sure not too!";
  const askAbout = async () => { await talk(f, GILBERT); return choose(f, MEADOW); };
  fillInventory(f);
  await askAbout();
  assert.match((await choose(f, ASK)).at(-1), /^Of course you can\./, 'the talk ends there');
  assert.deepEqual([f.messages, amount(f, crown)], [[NO_SPACE], 0]);

  f.player.getInventory().deleteAtSlot(0, 1);
  await askAbout();
  assert.ok(options(f).includes(ASK), 'he has not handed it over yet');
  f.messages.length = 0;
  await choose(f, ASK);
  assert.deepEqual(f.messages, [received('Rainbow scarf'), NO_SPACE], 'room for the scarf alone');
  assert.deepEqual([amount(f, RAINBOW.Scarf), amount(f, crown)], [1, 0]);

  f.player.getInventory().deleteAtSlot(1, 1);
  await askAbout();
  f.messages.length = 0;
  await choose(f, ASK);
  assert.deepEqual(f.messages, [received('Flower crown')]);
  assert.equal(amount(f, crown), 1);
  assert.equal((await askAbout()).at(-1), RECEIVED);

  const box = { hotspotKey: 'TOY_BOX', storage: { [id(crown)]: 1 } };
  f.player.getInventory().deleteNumber(id(crown), 1);
  f.player.setAttribute(HOUSE_ATTRIBUTE, { rooms: [[[{ furnitureByLocation: { box } }]]] });
  assert.equal((await askAbout()).at(-1), RECEIVED);
  assert.deepEqual([amount(f, crown), box.storage[id(crown)]], [0, 1], 'and it stays in the costume room');
});

test('Sir Kit Breaker introduces himself to a player who never knighted him', async (t) => {
  const f = fixture(t);
  const lines = await talk(f, core.NpcIdentifiers.SIR_KIT_BREAKER);
  assert.equal(lines[1], "Hello! The name's Kit. Sir Kit Breaker.");
  assert.equal(lines.at(-1), 'Sounds good!');
});

test('Diango offers the banana hat until it is taken, then goes on to his usual menu', async (t) => {
  const f = fixture(t), { DIANGO } = core.NpcIdentifiers;
  assert.equal((await talk(f, DIANGO)).at(-1), 'A banana hat! Would you like it?');
  assert.deepEqual(options(f), [TAKE_HAT, NO_HAT]);
  assert.equal((await choose(f, NO_HAT)).at(-1), 'No problem amigo, come back to me to claim it if you change your mind.');
  assert.equal(amount(f, 'osb8_banana_hat'), 0);
  await talk(f, DIANGO);
  const taken = await choose(f, TAKE_HAT);
  assert.ok(taken.includes('There you go amigo, enjoy!'));
  assert.deepEqual(f.messages, [received('Banana hat')]);
  assert.equal(taken.at(-1), 'So what else can I do for you partner? Want to see my spinning plates? Or did ya want a holiday item back?');
  assert.equal(amount(f, 'osb8_banana_hat'), 1);
  const usual = [...options(f)];
  assert.ok(!usual.includes(TAKE_HAT), usual.join(' | '));
  f.player.closeInterruptibleInterfaces();
  assert.match((await talk(f, DIANGO))[0], /^Howdy there partner! Want to see my spinning plates\?/);
  assert.deepEqual(options(f), usual);
  assert.deepEqual(await choose(f, CHECK_ITEMS), [CHECK_ITEMS], 'rev 240 recording 911348: no line of his in between');
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('rareitems_diango'), 'his list opens');
});

test('with nothing to give back Diango says so, from Holiday-items and from his talk', async (t) => {
  const f = fixture(t), { DIANGO } = core.NpcIdentifiers, list = core.CacheDefinitions.getInterfaceId('rareitems_diango');
  const EVERYTHING = 'It looks as if you already have everything!';
  const ask = async () => {
    PM.emitNpcInteraction({ player: f.player, npc: core.NPC.create(DIANGO, new core.Location(3081, 3247)), npcId: DIANGO, action: 'Holiday-items', clickType: 4, handled: false });
    return f.player.getInterfaceId() === list ? list : readLines(f);
  };
  await talk(f, DIANGO); await choose(f, TAKE_HAT);
  f.player.closeInterruptibleInterfaces();
  for (const symbol of ['runefest17_shield', 'oculus']) f.player.getInventory().addItem(new core.Item(id(symbol), 1));
  assert.deepEqual(await ask(), [EVERYTHING]);
  await talk(f, DIANGO);
  assert.deepEqual(await choose(f, CHECK_ITEMS), [CHECK_ITEMS, EVERYTHING]);
  f.player.getInventory().deleteNumber(id('oculus'), 1);
  assert.equal(await ask(), list, 'one lost item opens the list');
});

test('with a full inventory Diango holds the banana hat for Holiday-items', async (t) => {
  const f = fixture(t), { DIANGO } = core.NpcIdentifiers;
  fillInventory(f);
  await talk(f, DIANGO);
  const lines = await choose(f, TAKE_HAT);
  assert.ok(lines.some(line => /I'll hold onto it till you do/.test(line)));
  assert.ok(!lines.includes('There you go amigo, enjoy!'));
  assert.deepEqual(f.messages, []);
  assert.equal(amount(f, 'osb8_banana_hat'), 0);
  assert.ok(unlocked(f).includes('osb8_banana_hat'));
});

test('a new account can take the Runefest shield and oculus orb from Holiday-items, and nothing else', (t) => {
  const f = fixture(t), cache = core.CacheDefinitions, { DIANGO } = core.NpcIdentifiers;
  const npc = core.NPC.create(DIANGO, new core.Location(3081, 3247));
  PM.emitNpcInteraction({ player: f.player, npc, npcId: DIANGO, action: 'Holiday-items', clickType: 4, handled: false });
  const items = cache.getComponentId('rareitems_diango:items');
  for (const [slot] of cache.getEnumValues(708)) PM.emitInterfaceActionClick({ player: f.player, buttonId: items, slot, opId: 1, action: 1, handled: false });
  const got = f.player.getInventory().getItems().filter(item => item && item.getId() > 0).map(item => item.getId()).sort((a, b) => a - b);
  assert.deepEqual(got, [id('runefest17_shield'), id('oculus')].sort((a, b) => a - b));
});

test('a finished birthday event puts every earlier birthday item in Diango\'s list, also for a save rewarded before', (t) => {
  const f = fixture(t);
  assert.equal(new Set(Birthday.PREVIOUS_REWARDS).size, 35);
  BirthdayRewards.importClaim(PM.createApi('OlderRewardsFixture'), { player: f.player });
  assert.equal(unlocked(f).length, 0, 'a player who did not finish it gets nothing');
  BirthdayProgress.markRewarded(f.player);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (const symbol of Birthday.PREVIOUS_REWARDS) assert.ok(unlocked(f).includes(symbol), symbol);
  assert.ok(unlocked(f).includes('_25th_anniversary_helmet') || unlocked(f).some(name => /25th/.test(name)), 'and its own');
});

test('the Premier Shield emote needs no unlock and is not saved as one', (t) => {
  const f = fixture(t), played = [];
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const varbit = core.CacheDefinitions.getVarbitId('emote_premier_club_2018');
  assert.equal(f.player.getPacketSender().getVarbit(varbit), 1);
  t.mock.method(f.player, 'performAnimation', animation => played.push(animation.getId()));
  PM.emitInterfaceActionClick({ player: f.player, buttonId: (216 << 16) | 2, slot: 48, action: 1, handled: false });
  assert.deepEqual(played, [core.CacheDefinitions.getSeqId('premier_club_emote')]);
  assert.deepEqual(f.player.getAttribute('emotes:unlocked') ?? [], []);
});

/** Clicks an option of the item in the inventory or on the worn tab; the item id then in that slot. */
function click(f, container, slot, option) {
  const itemId = container.getItems()[slot].getId(), definition = core.CacheDefinitions.getItem(itemId);
  const worn = container === f.player.getEquipment();
  const clickType = worn ? 2 + [0, 1, 2, 3, 4].findIndex(n => definition.params?.get?.(451 + n) === option)
    : 1 + definition.inventoryActions.indexOf(option);
  assert.ok(clickType >= (worn ? 2 : 1), `${definition.name} has ${option}`);
  const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
  ItemActionPacketListener.handleAction(f.player, worn ? core.Equipment.INVENTORY_INTERFACE_ID
    : core.CacheDefinitions.getComponentId('inventory:items'), itemId, slot, clickType);
  return container.getItems()[slot].getId();
}
const slotOf = name => core.ItemDefinition.forId(id(name)).getEquipmentType().getSlot();
const STYLES = [
  ...['hat', 'torso', 'legs', 'feet', 'staff'].map(part => ['Change-style', `xmas22_nutcracker_${part}01`, `xmas22_nutcracker_${part}02`]),
  ['Change-style', 'osb10_bob_slippers', 'osb10_jad_slippers'],
  ['Change-style', 'osb10_plush_gnomechild', 'osb10_plush_jad', 'osb10_plush_straydog'],
  ['Change-style', ...['red', 'yellow', 'blue', 'purple', 'green', 'white'].map(colour => `osb10_jumper_${colour}`)],
  ['Change-style', 'easter23_nest_hat_egg', 'easter23_nest_hat_chick'],
  ['Change', 'hw23_reward_cobwebcape', 'hw23_reward_cobwebcape2'],
];
test('each restylable reward goes round its styles, carried and worn, and stays the player\'s one item at Diango', (t) => {
  for (const [option, ...cycle] of STYLES) {
    const f = fixture(t), inventory = f.player.getInventory(), equipment = f.player.getEquipment();
    inventory.setItem(0, new core.Item(id(cycle[0]), 1));
    for (const next of [...cycle.slice(1), cycle[0]]) assert.equal(click(f, inventory, 0, option), id(next), `${cycle[0]} -> ${next}`);
    const slot = slotOf(cycle[0]);
    equipment.setItem(slot, new core.Item(id(cycle[0]), 1));
    assert.equal(click(f, equipment, slot, option), id(cycle[1]), `worn ${cycle[0]}`);
    // The other style is still the item Diango would give back, so he has nothing to give.
    inventory.resetItems();
    PM.emitCustomEvent('holiday-rewards:unlock', { player: f.player, items: [cycle[0]] });
    PM.emitNpcInteraction({ player: f.player, npc: core.NPC.create(core.NpcIdentifiers.DIANGO, new core.Location(3081, 3247)),
      npcId: core.NpcIdentifiers.DIANGO, action: 'Holiday-items', clickType: 4, handled: false });
    const [entry] = [...core.CacheDefinitions.getEnumValues(708)].find(([, itemId]) => itemId === id(cycle[0]));
    PM.emitInterfaceActionClick({ player: f.player, buttonId: core.CacheDefinitions.getComponentId('rareitems_diango:items'), slot: entry, opId: 1, action: 1, handled: false });
    assert.equal(amount(f, cycle[0]), 0, `${cycle[0]} is not given twice`);
  }
});

test('the prop sword writes RS, and the treat cauldron answers its four options', (t) => {
  const f = fixture(t), equipment = f.player.getEquipment(), played = [], graphics = [];
  t.mock.method(f.player, 'performAnimation', animation => played.push(animation.getId()));
  t.mock.method(f.player, 'performGraphic', graphic => graphics.push(graphic.getId()));
  const cache = core.CacheDefinitions, slot = slotOf('hw22_treat_cauldron_0');
  equipment.setItem(slotOf('osb5_sword'), new core.Item(id('osb5_sword'), 1));
  click(f, equipment, slotOf('osb5_sword'), 'Slash');
  assert.deepEqual([played, graphics], [[cache.getSeqId('osb5_human_rs_slash')], [cache.getSpotanimId('osb5_slash_rs_spot')]]);
  for (let style = 0; style < 5; style++) {
    played.length = 0;
    equipment.setItem(slot, new core.Item(id(`hw22_treat_cauldron_${style}`), 1));
    click(f, equipment, slot, 'Emote');
    assert.deepEqual(played, [cache.getSeqId(`emote_trick_or_treat_${style}`)]);
  }
  f.messages.length = 0;
  click(f, equipment, slot, 'Check');
  click(f, equipment, slot, 'Accept trick-or-treat');
  assert.deepEqual(f.messages, ['You have <col=3366ff>0</col> treats stored in your Treat cauldron.',
    'No one has requested to Trick-or-Treat with you recently.']);
});

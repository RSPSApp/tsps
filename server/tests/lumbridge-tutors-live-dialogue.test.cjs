// Run after `yarn build`: node --test tests/lumbridge-tutors-live-dialogue.test.cjs
//
// The revision 242 Lumbridge rework renamed the Crafting, Melee combat, Woodsman, Fishing and Mining tutors and the
// Smithing apprentice (Cadmus, Captain Harlan, Wilfred, Finlay, Monlum, Feoras) and rewrote the Lumbridge Guide; the Wiki moved their transcripts and kept the earlier conversations only
// under "Historical". Each now plays its live standard dialogue, answered from the player's own state: every plugin
// loaded, a real Player, the NPCs' own spawns and native npc_option / dialogue_continue packets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, after } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');

const WILFRED = { id: 16808, at: [3228, 3245, 0] };
const CADMUS = { id: 16807, at: [3210, 3212, 1] };
const GUIDE = { id: 306, at: [3238, 3220, 0] };
const FINLAY = { id: 16810, at: [3245, 3157, 0] };
const MONLUM = { id: 16809, at: [3227, 3146, 0] };
const FEORAS = { id: 16806, at: [3227, 3253, 0] };
const SANI = { id: 16816, at: [3187, 3423, 0] };
const MIKASI = { id: 16804, at: [3234, 3214, 0] };
const WILFRED_MENU = ['Could you give me some advice on chopping trees?', 'Could you give me some advice on lighting fires?',
  'Do you have any tools I could have?', "About that cape you're wearing...", "I'd better be off."];
let core, next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  new (require('../dist/game/definition/loader/impl/ShopDefinitionLoader').ShopDefinitionLoader)().load();
  require('../dist/game/model/container/shop/ShopManager').ShopManager.initialize();
  for (const { at } of [WILFRED, CADMUS, GUIDE, FINLAY, MONLUM, FEORAS, SANI, MIKASI]) core.RegionManager.loadMapFiles(at[0], at[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function npcOf({ id, at }) {
  return [...core.World.getNpcs()].find((npc) => npc && npc.getId() === id)
    ?? PM.spawnNpc({ id, x: at[0], y: at[1], z: at[2], wanderRadius: 0 });
}

function harness(t, npc, { items = [], woodcutting, full = false } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('tutor' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  const at = npc.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY(), at.getZ())); player.needsPlacement = false;
  for (const [id, amount] of items) player.getInventory().add(new core.Item(id, amount), false);
  if (full) while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
  if (woodcutting) {
    player.getSkillManager().setMaxLevel(core.Skill.WOODCUTTING, woodcutting);
    player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, woodcutting, false);
  }
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { messages.push(String(message)); return sendMessage(message, ...rest); };
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const tick = () => { core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process(); c.processTurnPackets(); };
  const send = async (packet) => { await c.dispatch([packet]); for (let i = 0; i < 3; i++) tick(); };
  const group = () => player.getPacketSender().getChatboxGroupId();
  const text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  const said = [];
  /** Continues through lines (recording them) to the next menu; null when the chat ends. */
  async function menu() {
    for (let i = 0; i < 60; i++) {
      const current = player.getDialogueManager().getCurrent();
      if (typeof current?.getOptions === 'function') return current.getOptions();
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      if (text()) said.push(text());
      await send({ type: 'dialogue_continue', widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return null;
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: options.indexOf(option) + 1 });
  }
  async function talk() {
    const op = npc.getCurrentDefinition(player).getActions().findIndex((action) => action === 'Talk-to') + 1;
    await send({ type: 'npc_option', index: npc.getIndex(), clickType: op });
  }
  const amount = (id) => player.getInventory().getAmount(id);
  return { player, said, messages, menu, choose, talk, amount };
}

test('no Lumbridge tutor script names a Historical transcript section', () => {
  const files = ['plugins/npcs/Tutors.plugin.js', 'plugins/npcs/lumbridgeguide/Dialogue.LumbridgeGuide.js',
    'plugins/quests/mudfoot/Harlan.MudfootsBigAdventure.js', 'plugins/minigames/guardiansoftherift/Amulet.GuardiansOfTheRift.js',
    'plugins/items/data/skillcapes.json', 'plugins/quests/deathtothedorgeshuun/Tour.DeathToTheDorgeshuun.js',
    'plugins/quests/deathtothedorgeshuun/Script.DeathToTheDorgeshuun.js'];
  for (const file of files) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.equal(/["'`]historical(?:-[a-z0-9-]*)?["'`]/i.test(source), false, `${file} names a historical-* variant`);
  }
  const skillcapes = JSON.parse(fs.readFileSync(path.join(__dirname, '../plugins/items/data/skillcapes.json'), 'utf8'));
  const masters = Object.assign({}, ...skillcapes.capes.map((cape) => cape.masters));
  assert.deepEqual(masters['Captain Harlan'], {});
  assert.deepEqual(masters.Wilfred, {});
});

for (const level of [98, 99]) {
  test(`Wilfred at ${level} Woodcutting: his live menu, the cape option once, and the sale only at 99`, async (t) => {
    const coins = core.ItemIdentifiers.COINS;
    const f = harness(t, npcOf(WILFRED), { items: [[coins, 99000]], woodcutting: level });
    await f.talk();
    const options = await f.menu();
    assert.deepEqual(options, WILFRED_MENU);
    assert.ok(f.said.some((line) => line.startsWith('Hello there. Here to chop some trees?')), JSON.stringify(f.said));
    await f.choose("About that cape you're wearing...");
    assert.deepEqual(await f.menu(), ['Could I buy another one?', 'Could I have another hood for mine?']);
    assert.ok(f.said.includes('What about it?'), JSON.stringify(f.said));
    await f.choose('Could I buy another one?');
    await f.menu();
    const cape = core.CacheDefinitions.getObjId('skillcape_woodcutting');
    const hood = core.CacheDefinitions.getObjId('skillcape_woodcutting_hood');
    assert.equal(f.amount(cape), level === 99 ? 1 : 0);
    assert.equal(f.amount(hood), level === 99 ? 1 : 0);
    assert.equal(f.amount(coins), level === 99 ? 0 : 99000);
  });
}

// His cape menu's sale and hood lines are missing on the live page and no recording has them (only the old
// Woodsman tutor's, a different conversation), so the sale and the hood are made without words of his.
test('Wilfred\'s cape menu: a new hood for a cape held, and no sale or hood without room', async (t) => {
  const { COINS, LOGS, BRONZE_AXE, TINDERBOX } = core.ItemIdentifiers;
  const cape = core.CacheDefinitions.getObjId('skillcape_woodcutting');
  const hood = core.CacheDefinitions.getObjId('skillcape_woodcutting_hood');
  const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new core.Item(LOGS, 1), false); };
  const pick = async (f, ...path) => { await f.talk(); for (const option of path) await f.choose(option); await f.menu(); };

  const holder = harness(t, npcOf(WILFRED), { items: [[cape, 1]], woodcutting: 99 });
  await pick(holder, "About that cape you're wearing...", 'Could I have another hood for mine?');
  assert.equal(holder.amount(hood), 1);

  const full = harness(t, npcOf(WILFRED), { items: [[COINS, 99000]], woodcutting: 99 });
  fill(full);
  await pick(full, "About that cape you're wearing...", 'Could I buy another one?');
  assert.equal(full.amount(cape), 0);
  assert.equal(full.amount(COINS), 99000, 'no coins taken without room for the cape and hood');

  const noHoodRoom = harness(t, npcOf(WILFRED), { items: [[cape, 1]], woodcutting: 99 });
  fill(noHoodRoom);
  await pick(noHoodRoom, "About that cape you're wearing...", 'Could I have another hood for mine?');
  assert.equal(noHoodRoom.amount(hood), 0);

  const tools = harness(t, npcOf(WILFRED));
  fill(tools);
  await pick(tools, 'Do you have any tools I could have?', 'Both please.');
  assert.equal(tools.amount(BRONZE_AXE), 0, 'the live page has no full-inventory line: nothing fits, nothing is given');
  assert.equal(tools.amount(TINDERBOX), 0);
});

test('Wilfred hands out an axe, a tinderbox or both by what the player already carries', async (t) => {
  const { BRONZE_AXE, TINDERBOX } = core.ItemIdentifiers;
  const empty = harness(t, npcOf(WILFRED));
  await empty.talk();
  await empty.choose('Do you have any tools I could have?');
  await empty.choose('Both please.');
  await empty.menu();
  assert.equal(empty.amount(BRONZE_AXE), 1);
  assert.equal(empty.amount(TINDERBOX), 1);

  const axe = harness(t, npcOf(WILFRED), { items: [[BRONZE_AXE, 1]] });
  await axe.talk();
  await axe.choose('Do you have any tools I could have?');
  await axe.choose('Yes please.');
  await axe.menu();
  assert.ok(axe.said.some((line) => line.startsWith('Well, I can see you have an axe already')), JSON.stringify(axe.said));
  assert.equal(axe.amount(TINDERBOX), 1);
  assert.equal(axe.amount(BRONZE_AXE), 1);

  const tinderbox = harness(t, npcOf(WILFRED), { items: [[TINDERBOX, 1]] });
  await tinderbox.talk();
  await tinderbox.choose('Do you have any tools I could have?');
  await tinderbox.choose('Yes please.');
  await tinderbox.menu();
  assert.ok(tinderbox.said.some((line) => line.startsWith('Well, I can see you have a tinderbox already')), JSON.stringify(tinderbox.said));
  assert.equal(tinderbox.amount(BRONZE_AXE), 1);
  assert.equal(tinderbox.amount(TINDERBOX), 1);
  assert.ok(tinderbox.messages.includes('Wilfred gives you a bronze axe.'), JSON.stringify(tinderbox.messages));
  assert.equal(tinderbox.messages.includes('Wilfred gives you a tinderbox.'), false, 'the line names what he gives');

  const both = harness(t, npcOf(WILFRED), { items: [[BRONZE_AXE, 1], [TINDERBOX, 1]] });
  await both.talk();
  await both.choose('Do you have any tools I could have?');
  assert.deepEqual(await both.menu(), WILFRED_MENU);
  assert.ok(both.said.some((line) => line.startsWith('I do, but it looks like you already have both an axe and a tinderbox.')), JSON.stringify(both.said));
  assert.equal(both.amount(BRONZE_AXE), 1);
  assert.equal(both.amount(TINDERBOX), 1);
});

test('Cadmus plays his own transcript, not the Crafting tutor\'s', async (t) => {
  const f = harness(t, npcOf(CADMUS));
  await f.talk();
  assert.deepEqual(await f.menu(), ['What do you do here?', 'Is there any advice you could give me?', "I'm good, thanks."]);
  assert.ok(f.said.includes('Hello there! Anything I can do for you?'), JSON.stringify(f.said));
});

test('the Lumbridge Guide greets a new player once, then as a returning one, with no owed experience', async (t) => {
  const f = harness(t, npcOf(GUIDE));
  const xp = () => core.Skill.values().reduce((sum, skill) => sum + f.player.getSkillManager().getExperience(skill), 0);
  const before = xp();
  await f.talk();
  const first = await f.menu();
  assert.deepEqual(first, ['What kind of goals should I be aiming for?', "I'm looking for a quest to go on.",
    "What's the best way to get better at combat?", 'How should I go about improving my skills?', 'More options...']);
  assert.ok(f.said.some((line) => line.startsWith("Greetings, adventurer! I see that you're new here.")), JSON.stringify(f.said));
  await f.choose('More options...');
  const more = await f.menu();
  assert.equal(more.includes('I lost that amulet you gave me.'), false, JSON.stringify(more));
  await f.choose("I'd better be off.");
  await f.menu();
  f.said.length = 0;
  await f.talk();
  await f.menu();
  assert.ok(f.said.includes('Hello there, adventurer! Is there anything I can help you with?'), JSON.stringify(f.said));
  assert.equal(f.said.some((line) => /valuable experience|You are owed/.test(line)), false, JSON.stringify(f.said));
  assert.equal(xp(), before);
});

// No recording picks "I'm looking for a quest to go on." (242/900150, 243/930057 and 243/930087 show the menu only),
// the live page marks the answer missing, and the Historical section's quest routing is another conversation
// ("Where can I find a quest to go on?"), so the option still has no answer of its own.
test('the Lumbridge Guide\'s quest option has no answer on the live page: the chat ends, no other menu', async (t) => {
  const f = harness(t, npcOf(GUIDE));
  await f.talk();
  await f.choose("I'm looking for a quest to go on.");
  assert.equal(await f.menu(), null);
  assert.equal(f.said.some((line) => /Father Aereck|Veos|Farmer Fred|the cook is in need/.test(line)), false, JSON.stringify(f.said));
});

const questKeyed = (key) => require('../plugins/quests/QuestRuntime').getRegisteredQuests().filter((quest) => quest.key === key).at(-1);
const HARLAN = { id: 16821, at: [3219, 3240, 0] };

/** On Death to the Dorgeshuun's tour with Zanik following: login brings her (stage 2, the tour). */
function onTour(t, npc) {
  const f = harness(t, npc);
  questKeyed('death_to_the_dorgeshuun').setStage(f.player, 2);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  const zanik = [...core.World.getNpcs()].find((other) => other?.getFollowing?.() === f.player);
  assert.ok(zanik, 'Zanik follows on the tour');
  t.after(() => { if (zanik.isRegistered?.()) PM.removeNpc?.(zanik); });
  return f;
}

test('on the tour, Wilfred and Captain Harlan hand over from Zanik\'s lines to their own live menus', async (t) => {
  const page = require('../data/definitions/npc-dialogues.json')['Death to the Dorgeshuun'].variants;
  const firstLine = (variant) => page[variant].find((step) => step.type === 'line' && step.speaker !== 'Zanik').text;

  const wilfred = onTour(t, npcOf(WILFRED));
  await wilfred.talk();
  assert.deepEqual(await wilfred.menu(), WILFRED_MENU);
  assert.ok(wilfred.said.includes(firstLine('a-tour-of-lumbridge-woodsman-tutor').replace(/\s+/g, ' ')), JSON.stringify(wilfred.said));

  const harlan = onTour(t, npcOf(HARLAN));
  await harlan.talk();
  const options = await harlan.menu();
  assert.ok(harlan.said.includes(firstLine('a-tour-of-lumbridge-captain-harlan').replace(/\s+/g, ' ')), JSON.stringify(harlan.said));
  assert.deepEqual(options, ['Do you need help with anything?', 'If you lead the Lumbridge Guard, where are the other guards?',
    "About that cape you're wearing...", "I'd better be off."], 'his own menu (Mudfoot\'s Big Adventure not started), not his transcript\'s');
});

test('on the tour, the Cook hands over from Zanik\'s lines to his live menu, and the tour carries on', async (t) => {
  const page = require('../data/definitions/npc-dialogues.json')['Death to the Dorgeshuun'].variants['a-tour-of-lumbridge-cook'];
  const cook = onTour(t, npcOf({ id: 4626, at: [3209, 3215, 0] }));
  const quest = questKeyed('death_to_the_dorgeshuun');
  await cook.talk();
  const options = await cook.menu();
  const tourLines = page.filter((step) => step.type === 'line' && step.speaker === 'Cook').map((step) => step.text.replace(/\s+/g, ' '));
  for (const line of tourLines) assert.ok(cook.said.includes(line), `${line} in ${JSON.stringify(cook.said)}`);
  assert.ok(Array.isArray(options) && options.length > 1, `the Cook's own menu follows: ${JSON.stringify(options)}`);
  assert.equal(quest.getStage(cook.player), 2, 'still on the tour');
});

test('on the tour after Cook\'s Assistant, the Cook shows the menu recording 930057 shows, and answers it', async (t) => {
  const cook = onTour(t, npcOf({ id: 4626, at: [3209, 3215, 0] }));
  const cooks = questKeyed('cooks_assistant');
  cooks.complete(cook.player);
  assert.equal(cooks.isComplete(cook.player), true);
  await cook.talk();
  assert.deepEqual(await cook.menu(), ['Do you have any other quests for me?', 'Could you give me some cooking advice?', 'Can I use your range?', "I'd best be off."]);
  assert.ok(cook.said.includes('Hello there. Hope the adventuring is going well, my friend.'), JSON.stringify(cook.said));
  await cook.choose('Could you give me some cooking advice?');
  await cook.menu();
  assert.ok(cook.said.some((line) => line.startsWith('Well, there are a lot of different things you can cook')), JSON.stringify(cook.said));
  assert.equal(questKeyed('death_to_the_dorgeshuun').getStage(cook.player), 2, 'still on the tour');
});

const FINLAY_MENU = ['Could you give me some advice on catching fish?', 'Do you have any fishing tools I could have?', "I'd better get going."];

test('Finlay plays his own page and gives a small net only to a player without one', async (t) => {
  const net = core.ItemIdentifiers.SMALL_FISHING_NET;
  const empty = harness(t, npcOf(FINLAY));
  await empty.talk();
  assert.deepEqual(await empty.menu(), FINLAY_MENU);
  assert.ok(empty.said.includes('Ahoy there. It be a nice day for fishing.'), JSON.stringify(empty.said));
  await empty.choose('Do you have any fishing tools I could have?');
  await empty.menu();
  assert.equal(empty.amount(net), 1);
  assert.ok(empty.messages.includes('Finlay gives you a small net.'), JSON.stringify(empty.messages));

  const holding = harness(t, npcOf(FINLAY), { items: [[net, 1]] });
  await holding.talk();
  await holding.choose('Do you have any fishing tools I could have?');
  await holding.menu();
  assert.ok(holding.said.some((line) => line.endsWith('but it looks like you already have one.')), JSON.stringify(holding.said));
  assert.equal(holding.amount(net), 1);
  assert.equal(holding.messages.includes('Finlay gives you a small net.'), false);

  // His page has no full-inventory line: nothing is given, and the core's line says why.
  const full = harness(t, npcOf(FINLAY), { full: true });
  await full.talk();
  await full.choose('Do you have any fishing tools I could have?');
  await full.menu();
  assert.equal(full.amount(net), 0);
  assert.equal(full.messages.includes('Finlay gives you a small net.'), false);
  assert.ok(full.messages.includes("You don't have enough inventory space."), JSON.stringify(full.messages));
});

test('Monlum plays his own page and gives a bronze pickaxe only to a player without one, carried or worn', async (t) => {
  const { BRONZE_PICKAXE } = core.ItemIdentifiers;
  const empty = harness(t, npcOf(MONLUM));
  await empty.talk();
  assert.deepEqual(await empty.menu(), ['Could you give me some mining advice?', 'Do you have a pickaxe I could have?', "I'd better be off."]);
  await empty.choose('Do you have a pickaxe I could have?');
  await empty.menu();
  assert.equal(empty.amount(BRONZE_PICKAXE), 1);
  assert.ok(empty.messages.includes('Monlum gives you a bronze pickaxe.'), JSON.stringify(empty.messages));

  const worn = harness(t, npcOf(MONLUM));
  worn.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(BRONZE_PICKAXE, 1));
  await worn.talk();
  await worn.choose('Do you have a pickaxe I could have?');
  await worn.menu();
  assert.ok(worn.said.some((line) => line.endsWith('given you already have one on you.')), JSON.stringify(worn.said));
  assert.equal(worn.amount(BRONZE_PICKAXE), 0, 'no second pickaxe');

  const full = harness(t, npcOf(MONLUM), { full: true });
  await full.talk();
  await full.choose('Do you have a pickaxe I could have?');
  await full.menu();
  assert.equal(full.amount(BRONZE_PICKAXE), 0);
  assert.ok(full.messages.includes("You don't have enough inventory space."), JSON.stringify(full.messages));
});

// Recording 242/930029 t662-682: "Hello there. What can I do for you?", the four-option menu, and the smithing advice
// as the page has it (its three message boxes between his lines).
test('Feoras plays his own page: advice as recorded, a hammer only with room, and his shop', async (t) => {
  const { HAMMER } = core.ItemIdentifiers;
  const f = harness(t, npcOf(FEORAS));
  await f.talk();
  assert.deepEqual(await f.menu(), ['What do you have for sale?', 'Could you give me some smithing advice?', 'Could I have a hammer?', 'Nothing, thanks.']);
  assert.ok(f.said.includes('Hello there. What can I do for you?'), JSON.stringify(f.said));
  await f.choose('Could you give me some smithing advice?');
  await f.menu();
  for (const line of ['Once you have some ore, you\'ll want to use a furnace, like this one here, to smelt it into bars.',
    'Anyway, I think that covers everything you need to get started, though I\'m sure you\'ll end up learning plenty more as you progress.',
    'Great! Thanks for the help.', "Don't mention it. Now, is there anything else I can do for you?"]) {
    assert.ok(f.said.includes(line), `${line} in ${JSON.stringify(f.said)}`);
  }
  await f.choose('Could I have a hammer?');
  await f.menu();
  assert.equal(f.amount(HAMMER), 1);
  assert.ok(f.messages.includes('Feoras gives you a hammer.'), JSON.stringify(f.messages));

  const full = harness(t, npcOf(FEORAS), { full: true });
  await full.talk();
  await full.choose('Could I have a hammer?');
  await full.menu();
  assert.equal(full.amount(HAMMER), 0);
  assert.ok(full.said.includes("Well, I do have one spare, but it doesn't look like you have room to carry it."), JSON.stringify(full.said));

  const buyer = harness(t, npcOf(FEORAS));
  await buyer.talk();
  await buyer.choose('What do you have for sale?');
  await buyer.menu();
  assert.equal(core.ShopManager.getOpenShop(buyer.player)?.name, 'Lumbridge Blacksmith');
});

test('Sani gives a hammer to a player without one, and none with a full inventory', async (t) => {
  const { HAMMER } = core.ItemIdentifiers;
  const f = harness(t, npcOf(SANI));
  await f.talk();
  await f.choose('How can I train my smithing?');
  await f.menu();
  assert.equal(f.amount(HAMMER), 1);
  const full = harness(t, npcOf(SANI), { full: true });
  await full.talk();
  await full.choose('How can I train my smithing?');
  await full.menu();
  assert.equal(full.amount(HAMMER), 0);
  assert.ok(full.said.includes("To be able to smith anything, you're going to need a hammer."), JSON.stringify(full.said));
});

test('Mikasi talks as the Lumbridge diary\'s NPC, not the old Magic combat tutor', async (t) => {
  const f = harness(t, npcOf(MIKASI));
  await f.talk();
  const options = await f.menu();
  assert.ok(options?.includes('I have a question about my Achievement Diary'), JSON.stringify(options));
  assert.equal(options.includes('Tell me about magic combat please.'), false);
});

// Build first: node --test tests/hallowed-sepulchre-tools.test.cjs
//
// The Mysterious Stranger's tool storage: Exchange opens hallowed_tools (666) and
// hallowed_tool_side (632) as rev 227 recording 1862 does; the caps are the cache's enum_342
// (Wiki: at most 1 of each tool and 1000 tokens).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');

let core, c;
const LOBBY = [2400, 5986, 0];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  c = core.CacheDefinitions;
  require('../plugins/minigames/HallowedSepulchre.plugin').register(PM.createApi('HallowedSepulchre'));
});

function setup() {
  const player = new Player(null), messages = [], scripts = [];
  player.setRegistered(true);
  player.setUsername('hallowedtools');
  player.getSession = () => ({ sendClientPacket: () => true });
  player.sendMessage = (text) => messages.push(text);
  player.moveTo(new core.Location(LOBBY[0], LOBBY[1] - 1, 0));
  player.setNeedsPlacement(false);
  const sender = player.getPacketSender(), script = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, ...args) => { scripts.push(id); return script(id, ...args); };
  const npc = core.NPC.create(c.getNpcId('hallowed_lobby_npc_3op'), new core.Location(...LOBBY));
  const exchange = () => PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 5, handled: false,
    definition: { getName: () => 'Mysterious Stranger', getActions: () => ['Talk-to', null, 'Trade', 'Collect', 'Exchange'] } });
  const click = (name, opId = 1) => PM.emitInterfaceActionClick({ player, buttonId: c.getComponentId(name), opId, action: opId, handled: false });
  const item = (name) => c.getObjId(name);
  const bit = (name) => sender.getVarbit(c.getVarbitId(name));
  const has = (name) => player.getInventory().getAmount(item(name));
  return { player, sender, messages, scripts, npc, exchange, click, item, bit, has };
}

test('Exchange opens both recorded screens, and a tool goes in and back out', () => {
  const f = setup();
  f.player.getInventory().add(new core.Item(f.item('hallowed_grapple'), 1), false);
  assert.equal(f.exchange(), true);
  assert.equal(f.player.getInterfaceId(), c.getInterfaceId('hallowed_tools'));
  assert.equal(f.sender.isSubInterfaceOpen(c.getInterfaceId('hallowed_tool_side')), true);
  assert.ok(f.scripts.includes(917), 'the main modal background script, as recorded');
  f.click('hallowed_tool_side:grapple');
  assert.equal(f.has('hallowed_grapple'), 0);
  assert.equal(f.bit('hallowed_storage_grapple'), 1);
  f.click('hallowed_tools:grapple');
  assert.equal(f.has('hallowed_grapple'), 1);
  assert.equal(f.bit('hallowed_storage_grapple'), 0);
  assert.deepEqual(f.messages, []);
});

test('the caps: one of each tool, a second stays in the inventory; tokens stop at 1000', () => {
  const f = setup();
  f.player.getInventory().add(new core.Item(f.item('hallowed_hammer'), 1), false);
  f.player.getInventory().add(new core.Item(f.item('hallowed_hammer'), 1), false);
  // Tokens don't stack (cache): 998 are stored already and 5 are carried.
  f.player.setAttribute('hallowed:stored-tools', { token: 998 });
  f.player.getInventory().add(new core.Item(f.item('hallowed_token'), 5), false);
  f.exchange();
  f.click('hallowed_tool_side:hammer');
  f.click('hallowed_tool_side:hammer');
  assert.equal(f.bit('hallowed_storage_hammer'), 1);
  assert.equal(f.has('hallowed_hammer'), 1);
  f.click('hallowed_tool_side:token', 4); // Store-All while Store-1 is selected
  assert.equal(f.bit('hallowed_storage_token'), 1000);
  assert.equal(f.has('hallowed_token'), 3);
});

test('the quantity buttons reorder the ops as the scripts do, and X asks once then reuses it', () => {
  const f = setup();
  f.player.getInventory().add(new core.Item(f.item('hallowed_token'), 20), false);
  f.exchange();
  f.click('hallowed_tools:quantity_5');
  assert.equal(f.bit('farming_tools_selectedquantity'), 1);
  f.click('hallowed_tool_side:token', 1); // Store-5
  assert.equal(f.bit('hallowed_storage_token'), 5);
  f.click('hallowed_tool_side:token', 2); // Store-1
  assert.equal(f.bit('hallowed_storage_token'), 6);
  f.click('hallowed_tools:quantity_x');
  f.player.getEnteredAmountAction().execute(7);
  f.click('hallowed_tools:token', 1); // Remove-X
  assert.equal(f.bit('hallowed_storage_token'), 0, 'only 6 were stored');
  assert.equal(f.has('hallowed_token'), 20);
  f.click('hallowed_tool_side:token', 1); // Store-X: the 7 entered before
  assert.equal(f.bit('hallowed_storage_token'), 7);
  f.click('hallowed_tools:quantity_all');
  f.click('hallowed_tool_side:token', 1); // Store-All
  assert.equal(f.bit('hallowed_storage_token'), 20);
});

test('Withdraw and Deposit move everything, a full inventory keeps the rest stored, and it is saved', () => {
  const f = setup();
  for (const name of ['hallowed_grapple', 'hallowed_focus', 'hallowed_symbol', 'hallowed_ring']) f.player.getInventory().add(new core.Item(f.item(name), 1), false);
  f.player.getInventory().add(new core.Item(f.item('hallowed_token'), 3), false);
  f.exchange();
  f.click('hallowed_tool_side:store_all');
  assert.equal(f.player.getInventory().getFreeSlots(), 28);
  assert.deepEqual(f.player.getAttribute('hallowed:stored-tools'), { token: 3, grapple: 1, focus: 1, symbol: 1, ring: 1 });
  // Four free slots: the three tokens (they don't stack) and the grapple come out, the rest stays.
  for (let slot = 0; slot < 24; slot++) f.player.getInventory().setItem(slot, new core.Item(c.getObjId('logs'), 1));
  f.click('hallowed_tools:withdrawal_all');
  assert.equal(f.has('hallowed_token'), 3);
  assert.equal(f.has('hallowed_grapple'), 1);
  assert.deepEqual(f.player.getAttribute('hallowed:stored-tools'), { focus: 1, symbol: 1, ring: 1 });
  assert.equal(f.messages.length, 1, 'one inventory-full message');
});

test('nothing moves once the player walks off or the screen is closed', () => {
  const f = setup();
  f.player.getInventory().add(new core.Item(f.item('hallowed_symbol'), 1), false);
  f.exchange();
  f.player.moveTo(new core.Location(LOBBY[0], LOBBY[1] - 10, 0));
  f.click('hallowed_tool_side:symbol');
  assert.equal(f.has('hallowed_symbol'), 1);
  f.player.moveTo(new core.Location(LOBBY[0], LOBBY[1] - 1, 0));
  f.exchange();
  f.sender.sendInterfaceRemoval();
  f.click('hallowed_tool_side:symbol');
  assert.equal(f.has('hallowed_symbol'), 1);
  assert.equal(f.bit('hallowed_storage_symbol'), 0);
});


test('Sepulchre storage rejects malformed counts without replacing the save', () => {
  for (const value of [{ token: 1001 }, { token: '4' }, { ring: 2 }, { token: -1 }, [1]]) {
    const f = setup();
    f.player.setAttribute('hallowed:stored-tools', value);
    f.exchange();
    f.click('hallowed_tools:withdrawal_all');
    assert.equal(f.player.getInventory().getFreeSlots(), 28);
    assert.equal(f.player.getAttribute('hallowed:stored-tools'), value);
  }
});

test('Sepulchre storage validates packed components and unused slots', () => {
  const f = setup();
  f.player.getInventory().adds(f.item('hallowed_token'), 5);
  f.exchange();
  const buttonId = c.getComponentId('hallowed_tool_side:token');
  const send = extra => PM.emitInterfaceActionClick({ player: f.player, buttonId, opId: 1, action: 1, handled: false, ...extra });
  for (const extra of [{ slot: 0 }, { groupId: 666 }, { widgetId: buttonId + 1 }, { childId: 999 }]) send(extra);
  assert.equal(f.has('hallowed_token'), 5);
  for (const slot of [null, -1]) send({ slot, widgetId: buttonId, groupId: buttonId >>> 16, childId: buttonId & 65535 });
  assert.equal(f.has('hallowed_token'), 3);
});

test('Sepulchre Store-X cannot take replacement items or answer under a new modal', () => {
  for (const replace of ['item', 'modal', 'travel']) {
    const f = setup(), bag = f.player.getInventory(), id = f.item('hallowed_token');
    bag.adds(id, 1);
    f.exchange();
    f.click('hallowed_tool_side:token', 3);
    const action = f.player.getEnteredAmountAction();
    if (replace === 'item') bag.setItem(0, new core.Item(id, 1));
    if (replace === 'modal') f.sender.sendInterface(c.getInterfaceId('hallowed_tools'));
    if (replace === 'travel') {
      f.player.moveTo(f.player.getLocation().clone());
      f.player.setNeedsPlacement(false);
    }
    action.execute(1);
    assert.equal(bag.getAmount(id), 1, replace);
    assert.equal(f.bit('hallowed_storage_token'), 0);
  }
});

test('Sepulchre menu rejects stale replies before removing a newer window', () => {
  const Common = require('../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre');
  for (const changed of ['none', 'busy', 'window', 'bank', 'teleport', 'leave']) {
    const { player, sender } = setup();
    let accepted = false;
    Common.menu(player, 'Enter?', [['Yes', () => { accepted = true; }], ['No', () => {}]]);
    if (changed === 'window') sender.sendInterface(84);
    if (changed === 'bank') sender.sendInterface(12);
    if (changed === 'teleport') player.moveTo(player.getLocation().clone());
    if (changed === 'busy') sender.sendVarbit(12393, 1);
    if (changed === 'leave') player.isLeavingWorld = () => true;
    core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: (219 << 16) | 1, slot: 1 });
    assert.equal(accepted, ['none', 'busy', 'window'].includes(changed), changed);
    if (changed === 'bank') assert.ok(sender.isSubInterfaceOpen(12));
  }
});

test('Sepulchre continued boxes cannot act after another chatbox takes the mount', () => {
  const Common = require('../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre');
  const { player, sender } = setup();
  let accepted = false;
  Common.box(player, 'Enter?', () => { accepted = true; });
  sender.sendChatboxInterface(219, true);
  player.getDialogueManager().advance();
  assert.equal(accepted, false);
  assert.ok(sender.isChatboxInterface(219));
});

test('Sepulchre Stranger declines malformed lots and accepts legacy tuples', () => {
  const Retrieval = require('../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre');
  for (const [paid, entry] of [[true, [995, -1]], ['false', [995, 7]], [false, { id: 995, amount: 0.5 }]]) {
    const { player, npc, sender } = setup();
    const lot = { paid, items: [entry] };
    player.setAttribute(Retrieval.ATTR, lot);
    assert.equal(Retrieval.collect({ player, npc }), true);
    assert.equal(sender.isSubInterfaceOpen(602), false);
    assert.equal(player.getAttribute(Retrieval.ATTR), lot);
  }
  const { player, npc, sender } = setup();
  player.setAttribute(Retrieval.ATTR, { paid: false, items: [[995, 7], null] });
  Retrieval.collect({ player, npc });
  assert.ok(sender.isSubInterfaceOpen(602));
  assert.deepEqual(Retrieval.held(player).items, [{ id: 995, amount: 7 }]);
});

test('Sepulchre invalid cache item never opens or normalizes a paid lot', () => {
  const Retrieval = require('../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre');
  const { player, npc, sender } = setup();
  const lot = { paid: true, items: [[99999999, 1]] };
  player.setAttribute(Retrieval.ATTR, lot);
  Retrieval.collect({ player, npc });
  assert.equal(sender.isSubInterfaceOpen(602), false);
  assert.equal(player.getAttribute(Retrieval.ATTR), lot);
  assert.deepEqual(lot.items, [[99999999, 1]]);
});

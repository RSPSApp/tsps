// Run after `yarn build`: node --test tests/agent-mcp-bank.test.cjs
//
// Withdraw-X and Deposit-X make the server ask "Enter amount:" (Bank.promptAmount). bank_withdraw and bank_deposit sent
// the amount before that click, so it was dropped: nothing moved and the prompt stayed open.
const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { createContext } = require('../plugins/agent/mcp/Context.AgentMcp');

const COWHIDE = 1739;
const COOKED_MEAT = 2142;
let core;
let next = 2460;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

after(() => {
  for (const player of players) {
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
  }
  PluginManager.emitServerShutdown({});
});

/** A player with an open bank holding `banked`, carrying `carried`, and the bank tools acting through its connection. */
function banker(banked, carried = []) {
  const channel = { kind: 'test', binaryTransport: true, isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('bank' + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3208, 3220, 2));
  player.needsPlacement = false;
  players.push(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  for (const [id, amount] of banked) player.getBank(0).add(new core.Item(id, amount));
  for (const [id, amount] of carried) for (let i = 0; i < amount; i++) player.getInventory().add(new core.Item(id, 1));
  player.getBank(0).open();
  assert.ok(core.Bank.isOpen(player), 'the bank is open');

  // Every message the tools send reaches the server through the connection, in order.
  let pending = Promise.resolve();
  const dispatchClientMessages = (_player, messages) => {
    pending = pending.then(async () => { await connection.dispatch(messages); connection.processTurnPackets(); });
    return true;
  };
  // The tools count ticks by the world's cycle, which no game loop advances here.
  let cycle = core.World.getProcessCycle();
  const world = Object.create(core.World, {
    getPlayerByName: { value: () => player },
    getProcessCycle: { value: () => ++cycle },
  });
  const ctx = createContext({ ...core, World: world, dispatchClientMessages }, { registerTool() {} });
  const tools = new Map();
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  require('../plugins/agent/mcp/Bank.AgentMcp')(ctx);
  ctx.status(player);
  const call = async (name, args) => {
    await tools.get(name)({ player: player.getUsername(), ...args });
    await pending;
  };
  return { player, call };
}

const name = (id) => core.ItemDefinition.forId(id).getName();
const carried = (player, id) => player.getInventory().getAmount(id);

test('bank_withdraw takes the amount asked of the named item, one call after another', async () => {
  const { player, call } = banker([[COWHIDE, 7], [COOKED_MEAT, 20]]);
  await call('bank_withdraw', { item: name(COWHIDE), amount: 3 });
  assert.equal(carried(player, COWHIDE), 3);
  assert.ok(!player.getEnteredAmountAction(), 'no prompt left open');
  await call('bank_withdraw', { item: name(COOKED_MEAT), amount: 10 });
  assert.equal(carried(player, COOKED_MEAT), 10);
  assert.equal(carried(player, COWHIDE), 3);
  assert.ok(!player.getEnteredAmountAction(), 'no prompt left open');
});

test('bank_deposit puts back part of a stack', async () => {
  const { player, call } = banker([[COOKED_MEAT, 5]], [[COWHIDE, 4]]);
  await call('bank_deposit', { item: name(COWHIDE), amount: 2 });
  assert.equal(carried(player, COWHIDE), 2);
  assert.ok(!player.getEnteredAmountAction(), 'no prompt left open');
});

test('"all" moves the whole stack without asking', async () => {
  const { player, call } = banker([[COOKED_MEAT, 5]], [[COWHIDE, 4]]);
  await call('bank_withdraw', { item: name(COOKED_MEAT), amount: 'all' });
  await call('bank_deposit', { item: name(COWHIDE), amount: 'all' });
  assert.equal(carried(player, COOKED_MEAT), 5);
  assert.equal(carried(player, COWHIDE), 0);
  assert.ok(!player.getEnteredAmountAction(), 'no prompt left open');
});

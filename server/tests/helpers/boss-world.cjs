// A world with every plugin loaded and real players in it, ticked by World.process(): for tests that
// fight a boss for real. Only the network is stubbed.
const path = require('node:path');

if (!process.env.PLAYER_SAVE_DATABASE_PATH) require('./isolated-plugin-runtime.cjs')('boss-world');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../../dist/game/cache/CachePipeline');
const { PluginManager } = require('../../dist/plugins/PluginManager');
const { Player } = require('../../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../../dist/net/PlayerSession');
const { ClientConnection } = require('../../dist/net/NetworkBuilder');
const { ItemActionPacketListener } = require('../../dist/net/packet/impl/ItemActionPacketListener');

const ROOT = path.resolve(__dirname, '../..');
const INVENTORY_GROUP = 149;
const ITEM_OPS = [1, 2, 3, 4, 5, 6, 7];
let core = null;
let api = null;
let named = 0;

/**
 * Loads the cache and every plugin, and starts the server's plugins. `tiles` are places to load maps for.
 * `questsDone: false` leaves quest progress as each player's own.
 */
async function start(tiles = [], { questsDone = true } = {}) {
  await CachePipeline.initialize(ROOT);
  PluginManager.loadFromDirectory(path.join(ROOT, 'plugins'));
  core = PluginManager.getCoreApi();
  api = PluginManager.createApi('boss-world-test');
  core.RegionManager.init();
  for (const [x, y] of tiles) core.RegionManager.loadMapFiles(x, y, true);
  PluginManager.emitServerStartup({});
  // Every quest is done, so nothing worn or entered is refused.
  if (questsDone) {
    api.onCustomEvent('quest:is-started', (request) => { request.started = true; });
    api.onCustomEvent('quest:is-complete', (request) => { request.complete = true; });
  }
  watchAchievements();
  api.onCombatHitRoll(landFixed);
  api.onPlayerDealtDamage(rollFixed);
  return { core, api };
}

const stop = () => PluginManager.emitServerShutdown({});

function tick(count = 1, each = null) {
  for (let i = 0; i < count; i++) {
    if (each?.(i) === false) return;
    core.World.process();
  }
}

/** Ticks until `done()`, up to `limit` ticks; whether it came. */
function until(done, limit = 100) {
  for (let i = 0; i < limit; i++) {
    if (done()) return true;
    core.World.process();
  }
  return done();
}

/**
 * A player with 99s standing at [x, y, z], who doesn't retaliate by themselves. `completed` and
 * `failed` fill with the Combat Achievements finished and failed, `messages` with the chat lines.
 */
function player(t, [x, y, z = 0]) {
  const transport = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const it = new Player(new PlayerSession(transport), new core.Location(x, y, z));
  it.setUsername(`bossworld${++named}`);
  it.setAttribute('bot-skip-persistence', true);
  core.World.getPlayers().add(it, false);
  it.setRegistered(true);
  it.needsPlacement = false;
  it.client = new ClientConnection(transport);
  it.client.player = it;
  it.getSession().setTurnPacketProcessor(() => it.client.processTurnPackets());
  const skills = it.getSkillManager();
  for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC', 'PRAYER', 'HITPOINTS', 'FARMING', 'MINING', 'SMITHING', 'RUNECRAFTING', 'SLAYER']) {
    skills.setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  const sender = it.getPacketSender();
  it.setAutoRetaliate(false);
  it.completed = [];
  it.failed = [];
  it.messages = [];
  for (const name of ['sendMessage', 'sendTypedMessage']) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { it.messages.push(name === 'sendMessage' ? args[0] : args[1]); return send(...args); };
  }
  t.after(() => {
    PluginManager.emitPlayerLogout({ player: it, username: it.getUsername() });
    core.TaskManager.cancelTasks(it);
    core.World.getPlayers().remove(it);
    it.setRegistered(false);
  });
  watched.set(it, it);
  return it;
}

/** The player's client sends a packet. A click is acted on at the start of their next turn. */
async function send(it, packet) {
  it.client.inject([packet]);
  await it.client.idle();
}

/** Clicks slot `slot` of an interface's component, as its first option unless `op` says another. */
const click = (it, groupId, childId, slot, { op = 1, itemId = -1 } = {}) =>
  send(it, { type: 'widget_action', widgetId: (groupId << 16) | childId, groupId, childId, slot, buttonNum: op, itemId });

/** Clicks an option ("Drink") of an item in the inventory. */
function clickItem(it, itemId, option) {
  const op = ITEM_OPS.find((each) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, each)?.option === option);
  if (!op) throw new Error(`item ${itemId} has no ${option}`);
  return click(it, INVENTORY_GROUP, 0, it.getInventory().getSlotForItemId(itemId), { op, itemId });
}

/** Wields or wears items through the real equip action. */
function wear(it, ...names) {
  for (const name of names) {
    const id = Number.isInteger(name) ? name : core.ItemIdentifiers[name];
    const amount = core.ItemDefinition.forId(id).isStackable() ? 5000 : 1;
    const inventory = it.getInventory();
    inventory.adds(id, amount);
    core.EquipPacketListener.equip(it, id, inventory.getSlotForItemId(id), core.Inventory.INTERFACE_ID);
    if (!it.getEquipment().getItems().some((item) => item?.getId() === id)) throw new Error(`could not equip ${name}: ${it.messages.at(-1)}`);
  }
}

/** Arms the wielded weapon's special attack, with its energy full. */
function armSpecial(it) {
  it.setSpecialPercentage(100);
  core.CombatSpecial.activate(it);
  if (!it.isSpecialActivated()) throw new Error(`no special attack: ${it.messages.at(-1)}`);
}

/** The player's next attack is this spell, cast by hand with its runes. */
function castNext(it, name) {
  const spell = core.CombatSpells[name];
  for (const item of spell.itemsRequired(it) ?? []) it.getInventory().adds(item.getId(), item.getAmount() * 10);
  it.getCombat().setCastSpell(spell);
}

/** From now on the player's attacks on `npc` land and roll these hitsplats, in order (only the dice are fixed). */
function fixDice(it, npc, damages) {
  dice.set(it, { npc, damages });
}
const dice = new WeakMap();
function landFixed(event) {
  if (event.target && dice.get(event.attacker)?.npc === event.target) event.forceAccurate = true;
}
function rollFixed({ player: it, target, hit }) {
  const fixed = dice.get(it);
  if (fixed?.npc !== target) return;
  hit.getHits().forEach((splat, index) => splat.setDamage(fixed.damages[index] ?? 0));
  hit.updateTotalDamage();
}

/** The registered NPCs `test` holds for. */
const npcs = (test) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered() && test(npc));

const watched = new WeakMap();
function watchAchievements() {
  api.onCustomEvent('combat-achievements:completed', (event) => watched.get(event.player)?.completed.push(event.task.name));
  api.onCustomEvent('combat-achievements:failed', (event) => watched.get(event.player)?.failed.push(`${event.task}: ${event.reason}`));
}

module.exports = {
  start, stop, tick, until, player, send, click, clickItem, wear, armSpecial, castNext, fixDice, npcs,
};

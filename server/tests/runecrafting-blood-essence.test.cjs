// Run after `yarn build`: node --test tests/runecrafting-blood-essence.test.cjs
// Blood essence (Wiki: Blood essence): Activate, one at a time, Check, and the extra blood runes at the
// Blood Altar while it is carried, spending a charge a rune.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test, afterEach } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Item } = require('../dist/game/model/Item');

let core, I, depleted;
const realRandom = Math.random;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  const api = PluginManager.createApi('BloodEssenceTest');
  depleted = [];
  api.onCustomEvent('runecrafting:blood-essence-depleted', event => depleted.push(event));
  require('../plugins/skills/Runecrafting.plugin').register(api);
  PluginManager.emitServerStartup({});
});
afterEach(() => { Math.random = realRandom; depleted.length = 0; });

let index = 3400;
function crafter(essence = 28) {
  const player = new Player(null, new core.Location(2845, 4832, 0));
  player.setIndex(index++);
  player.setUsername('blood-essence');
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  player.messages = [];
  player.sendMessage = text => player.messages.push(text);
  player.getSkillManager().setCurrentLevels(core.Skill.RUNECRAFTING, 99);
  if (essence > 0) player.getInventory().add(new Item(I.PURE_ESSENCE, essence), false);
  return player;
}

const itemAction = (player, item, option) => PluginManager.emitItemAction({
  player, item, itemId: item.getId(), slot: player.getInventory().getItems().indexOf(item),
  interfaceId: core.Inventory.INTERFACE_ID, option, clickType: 1, handled: false });
const active = player => player.getInventory().getItems().find(item => item?.getId?.() === I.BLOOD_ESSENCE_ACTIVE_);

function activate(player) {
  const item = player.getInventory().getItems().find(it => it?.getId?.() === I.BLOOD_ESSENCE);
  itemAction(player, item, 'Activate');
}

function craftAtBloodAltar(player) {
  const objectId = core.ObjectIdentifiers.ALTAR_83;
  const location = new core.Location(2845, 4832, 0);
  const object = new core.GameObject(objectId, location, 10, 0, null);
  const definition = core.ObjectDefinition.forPlayer(objectId, player);
  const event = { player, object, objectId, definition, clickType: 1, handled: false };
  assert.equal(PluginManager.emitObjectInteraction(event), true);
}

test('Activate takes one blood essence and gives an active one with 1,000 charges; a second is refused', () => {
  const player = crafter(0);
  player.getInventory().add(new Item(I.BLOOD_ESSENCE, 2), false);
  activate(player);
  assert.ok(active(player));
  assert.equal(player.getInventory().getAmount(I.BLOOD_ESSENCE), 1);
  activate(player);
  assert.equal(player.getInventory().getAmount(I.BLOOD_ESSENCE), 1, 'nothing taken');
  assert.equal(player.messages.at(-1), 'You can only have one active blood essence at a time.');
});

test('Check reads the charges', () => {
  const player = crafter(0);
  player.getInventory().add(new Item(I.BLOOD_ESSENCE, 1), false);
  activate(player);
  itemAction(player, active(player), 'Check');
  assert.equal(player.messages.at(-1), 'Your blood essence has 1,000 charges remaining.');
});

test('the Blood Altar gives half the essence again as blood runes, a charge each', () => {
  const player = crafter(27);
  player.getInventory().add(new Item(I.BLOOD_ESSENCE, 1), false);
  activate(player);
  Math.random = () => 0.4; // every roll lands
  craftAtBloodAltar(player);
  assert.equal(player.getInventory().getAmount(I.BLOOD_RUNE), 27 + 27);
  const item = active(player);
  assert.equal(require('../plugins/skills/runecrafting/BloodEssence.Runecrafting').chargesOf(item), 973);
  Math.random = () => 0.6; // none land
  player.getInventory().add(new Item(I.PURE_ESSENCE, 26), false);
  craftAtBloodAltar(player);
  assert.equal(player.getInventory().getAmount(I.BLOOD_RUNE), 27 + 27 + 26, 'no bonus');
});

test('without an active essence there is no bonus, and the last charge depletes it', () => {
  const player = crafter(28);
  Math.random = () => 0;
  craftAtBloodAltar(player);
  assert.equal(player.getInventory().getAmount(I.BLOOD_RUNE), 28);
  const BE = require('../plugins/skills/runecrafting/BloodEssence.Runecrafting');
  const essence = crafter(0);
  essence.getInventory().add(new Item(I.BLOOD_ESSENCE, 1), false);
  activate(essence);
  active(essence).setMetaValue('blood-essence', { charges: 10 });
  essence.getInventory().add(new Item(I.PURE_ESSENCE, 27), false);
  craftAtBloodAltar(essence);
  assert.equal(essence.getInventory().getAmount(I.BLOOD_RUNE), 27 + 10, 'capped at the charges left');
  assert.equal(active(essence), undefined, 'spent');
  assert.equal(depleted.length, 1);
  assert.ok(BE.CHARGES === 1000);
});

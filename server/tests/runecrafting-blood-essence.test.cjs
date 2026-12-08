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
  assert.equal(player.messages.at(-1), 'Your blood essence has 1000 charges remaining.');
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


test('Activate with a full inventory preserves a stack; one essence can replace its own slot', () => {
  for (const count of [3, 1]) {
    const p = crafter(0);
    p.getInventory().adds(I.BLOOD_ESSENCE, count);
    p.getInventory().adds(I.PURE_ESSENCE, 27);
    assert.equal(p.getInventory().getFreeSlots(), 0);
    activate(p);
    assert.equal(p.getInventory().getAmount(I.BLOOD_ESSENCE), count === 1 ? 0 : count);
    assert.equal(p.getInventory().getAmount(I.BLOOD_ESSENCE_ACTIVE_), count === 1 ? 1 : 0);
    assert.equal(p.getInventory().getAmount(I.PURE_ESSENCE), 27);
  }
});

test('Activate sends the recorded message and sound; Check reads part-used charges without grouping', t => {
  const p = crafter(0), sounds = [];
  t.mock.method(p.getPacketSender(), 'sendSound', (...args) => { sounds.push(args); return p.getPacketSender(); });
  p.getInventory().adds(I.BLOOD_ESSENCE, 1);
  activate(p);
  assert.deepEqual(p.messages, ['You activate the blood essence.']);
  assert.equal(sounds.length, 1);
  assert.equal(sounds[0][0], 146);
  active(p).setMetaValue('blood-essence', { charges: 37 });
  itemAction(p, active(p), 'Check');
  assert.equal(p.messages.at(-1), 'Your blood essence has 37 charges remaining.');
});

test('a banked active essence prevents activation in every real tab, but placeholders and search copies do not', () => {
  for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS; tab++) {
    const p = crafter(0);
    const banked = new Item(I.BLOOD_ESSENCE_ACTIVE_, 1);
    banked.setMetaValue('blood-essence', { charges: 400 });
    p.getBank(tab).add(banked, false);
    p.getInventory().adds(I.BLOOD_ESSENCE, 1);
    activate(p);
    const realTab = tab !== core.Bank.BANK_SEARCH_TAB_INDEX;
    assert.equal(!!active(p), !realTab, `tab ${tab}`);
    assert.equal(p.getInventory().getAmount(I.BLOOD_ESSENCE), realTab ? 1 : 0);
    assert.equal(banked.getMetaValue('blood-essence').charges, 400);
  }
  const p = crafter(0);
  p.getBank(0).setItem(0, new Item(I.BLOOD_ESSENCE_ACTIVE_, 0));
  p.getInventory().adds(I.BLOOD_ESSENCE, 1);
  activate(p);
  assert.ok(active(p), 'amount-zero entry owns nothing');
});

test('Ourania blood crafts leave the active essence and its last charge untouched, while raiments still add runes', () => {
  for (const outfit of [false, true]) {
    const p = crafter(0);
    p.getInventory().adds(I.BLOOD_ESSENCE, 1);
    activate(p);
    active(p).setMetaValue('blood-essence', { charges: 1 });
    p.getInventory().adds(I.PURE_ESSENCE, 10);
    if (outfit) {
      p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new Item(I.HAT_OF_THE_EYE, 1));
      p.getEquipment().setItem(core.Equipment.BODY_SLOT, new Item(I.ROBE_TOP_OF_THE_EYE, 1));
      p.getEquipment().setItem(core.Equipment.LEG_SLOT, new Item(I.ROBE_BOTTOMS_OF_THE_EYE, 1));
      p.getEquipment().setItem(core.Equipment.FEET_SLOT, new Item(I.BOOTS_OF_THE_EYE, 1));
    }
    Math.random = () => 0.1; // level-99 Ourania blood row, and a winning essence roll on the old code
    const objectId = core.ObjectIdentifiers.ALTAR_31;
    const object = new core.GameObject(objectId, p.getLocation(), 10, 0, null);
    PluginManager.emitObjectInteraction({ player: p, object, objectId, definition: core.ObjectDefinition.forPlayer(objectId, p), clickType: 1, handled: false });
    assert.equal(p.getInventory().getAmount(I.BLOOD_RUNE), outfit ? 16 : 10);
    assert.equal(active(p)?.getMetaValue('blood-essence').charges, 1);
    assert.equal(depleted.length, 0);
  }
});

// Run after `yarn build`: node --test tests/infernal-tools-toggle.test.cjs
// #8077: Toggle did nothing on the infernal axe, pickaxe and harpoon, and the pickaxe had no Check. Wiki (14 October 2026,
// "More Gathering Efficiencies"): "a toggle has been added to disable the auto-burning functions (cook, light, smelt)",
// kept between sessions and leaving the charges alone. Options per the cache: charged "Check, Toggle" in the inventory
// and worn, uncharged "Toggle"; the (or) versions have Toggle worn only.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { ItemActionPacketListener: Items } = require('../dist/net/packet/impl/ItemActionPacketListener');
const InfernalAxe = require('../plugins/skills/woodcutting/InfernalAxe.Woodcutting');
const InfernalPickaxe = require('../plugins/skills/mining/InfernalPickaxe.Mining');
const InfernalHarpoon = require('../plugins/skills/fishing/InfernalHarpoon.Fishing');

let core, c, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi(); c = core.CacheDefinitions; I = core.ItemIdentifiers;
  for (const name of ['Woodcutting', 'Firemaking', 'Mining', 'Fishing', 'Cooking']) {
    require(`../plugins/skills/${name}.plugin.js`).register(PM.createApi(name));
  }
});

function player() {
  const p = new Player(null);
  p.setUsername('infernalqa');
  p.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const messages = [];
  p.sendMessage = (m) => messages.push(m);
  return { p, messages };
}

/** Clicks `option` on the item in the inventory (slot 0) or worn (weapon slot), as the client sends it. */
function click(p, id, option, worn) {
  const def = c.getItem(id);
  const container = worn ? p.getEquipment() : p.getInventory();
  const slot = worn ? core.Equipment.WEAPON_SLOT : 0;
  container.setItem(slot, new core.Item(id, 1));
  const clickType = worn
    ? 2 + Array.from({ length: 5 }, (_, i) => def.params?.get?.(451 + i)).indexOf(option)
    : def.inventoryActions.indexOf(option) + 1;
  assert.ok(clickType >= 1, `${def.name} (${id}) has ${option}${worn ? ' worn' : ''}`);
  const iface = worn ? core.Equipment.INVENTORY_INTERFACE_ID : c.getComponentId('inventory:items');
  Items.handleAction(p, iface, id, slot, clickType);
  container.setItem(slot, null);
}

const TOOLS = () => [
  {
    name: 'axe', attribute: InfernalAxe.AUTO_BURN_ATTRIBUTE,
    off: 'Your infernal axe will no longer burn logs when woodcutting.',
    on: 'Your infernal axe will now burn logs when woodcutting.',
    charged: [I.INFERNAL_AXE, I.INFERNAL_AXE_OR_, I.INFERNAL_AXE_OR__3],
    uncharged: [I.INFERNAL_AXE_UNCHARGED_, I.INFERNAL_AXE_UNCHARGED__2, I.INFERNAL_AXE_UNCHARGED__4],
  },
  {
    name: 'pickaxe', attribute: InfernalPickaxe.AUTO_SMELT_ATTRIBUTE,
    off: 'Your infernal pickaxe will no longer smelt ores into bars automatically when mined.',
    on: 'Your infernal pickaxe will smelt ores into bars automatically when mined.',
    charged: [I.INFERNAL_PICKAXE, I.INFERNAL_PICKAXE_OR_, I.INFERNAL_PICKAXE_OR__3],
    uncharged: [I.INFERNAL_PICKAXE_UNCHARGED_, I.INFERNAL_PICKAXE_UNCHARGED__2, I.INFERNAL_PICKAXE_UNCHARGED__4],
  },
  {
    name: 'harpoon', attribute: InfernalHarpoon.AUTO_COOK_ATTRIBUTE,
    off: 'Your infernal harpoon will no longer cook fish automatically.',
    on: 'Your infernal harpoon will cook fish automatically.',
    charged: [I.INFERNAL_HARPOON, I.INFERNAL_HARPOON_OR_, I.INFERNAL_HARPOON_OR__3],
    uncharged: [I.INFERNAL_HARPOON_UNCHARGED_, I.INFERNAL_HARPOON_UNCHARGED__2, I.INFERNAL_HARPOON_UNCHARGED__4],
  },
];

test('Toggle flips the auto-burning on every infernal tool, charged or not, carried or worn', () => {
  for (const tool of TOOLS()) {
    for (const id of [...tool.charged, ...tool.uncharged]) {
      const def = c.getItem(id);
      const places = def.inventoryActions.includes('Toggle') ? [false, true] : [true];
      for (const worn of places) {
        const { p, messages } = player();
        assert.notEqual(p.getAttribute(tool.attribute), false, 'on by default');
        click(p, id, 'Toggle', worn);
        click(p, id, 'Toggle', worn);
        assert.deepEqual(messages, [tool.off, tool.on], `${def.name} (${id}) ${worn ? 'worn' : 'carried'}`);
        assert.equal(p.getAttribute(tool.attribute), true);
      }
    }
  }
});

test('the infernal pickaxe Checks its charges as a percentage, carried or worn (rsprox 3139: "59.4% remaining")', () => {
  for (const worn of [false, true]) {
    const { p, messages } = player();
    click(p, I.INFERNAL_PICKAXE, 'Check', worn);
    assert.deepEqual(messages, ['Infernal pickaxe: 100.0% remaining.']);
  }
  const { p, messages } = player();
  const pickaxe = new core.Item(I.INFERNAL_PICKAXE, 1);
  pickaxe.setMetaValue('infernal-pickaxe', { charges: 2970 });
  p.getInventory().setItem(0, pickaxe);
  Items.handleAction(p, c.getComponentId('inventory:items'), I.INFERNAL_PICKAXE, 0,
    c.getItem(I.INFERNAL_PICKAXE).inventoryActions.indexOf('Check') + 1);
  assert.deepEqual(messages, ['Infernal pickaxe: 59.4% remaining.']);
});

test('with Toggle off no log, ore or fish is burnt and no charge is used; on again, they are', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { p } = player();
  p.getSkillManager().setMaxLevel(core.Skill.COOKING, 99, false).setCurrentLevel(core.Skill.COOKING, 99, false);
  const axe = new core.Item(I.INFERNAL_AXE, 1);
  const pickaxe = new core.Item(I.INFERNAL_PICKAXE, 1);
  const harpoon = new core.Item(I.INFERNAL_HARPOON, 1);
  p.getInventory().setItem(0, axe);
  p.getInventory().setItem(1, pickaxe);
  p.getInventory().setItem(2, harpoon);
  const burnt = () => [
    InfernalAxe.tryBurnLog(p, I.INFERNAL_AXE, I.YEW_LOGS),
    InfernalPickaxe.tryCombustOre(p, I.INFERNAL_PICKAXE, I.IRON_ORE),
    InfernalHarpoon.tryCookFish(p, I.RAW_SHARK),
  ];
  for (const tool of TOOLS()) p.setAttribute(tool.attribute, false);
  assert.deepEqual(burnt(), [false, false, false]);
  assert.equal(axe.getMetaValue('infernal-axe'), undefined, 'no axe charge used');
  assert.equal(pickaxe.getMetaValue('infernal-pickaxe'), undefined, 'no pickaxe charge used');
  assert.equal(InfernalHarpoon.charges(harpoon), InfernalHarpoon.MAX_CHARGES, 'no harpoon charge used');
  for (const tool of TOOLS()) p.setAttribute(tool.attribute, true);
  assert.deepEqual(burnt(), [true, true, true]);
});

test('the setting is saved with the player, starting on (kept between sessions)', () => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  for (const tool of TOOLS()) {
    assert.ok(PlayerSave.persistentAttributeKeys.has(tool.attribute), tool.attribute);
    assert.equal(PlayerSave.attributeDefaults.get(tool.attribute), 'true', tool.attribute);
  }
});

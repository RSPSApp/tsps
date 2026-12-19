// Run after `yarn build`: node --test tests/infernal-tools-recharge.test.cjs
// Wiki (Update:More Gathering Efficiencies, 14 October 2026): "Infernal Tools can now be recharged without needing to
// be fully depleted first." Wiki Infernal axe/pickaxe/harpoon ("Charges"): a smouldering stone or the dragon tool is
// consumed, "adding 5,000 charges and granting 350 Firemaking and 200 [tool skill] experience". The cap at 5,000 on a
// top-up is ours (the Wiki doesn't say). Wiki Infernal axe: made from a dragon axe at 61 Woodcutting and 85 Firemaking.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');

let core, I, S;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi(); I = core.ItemIdentifiers; S = core.Skill;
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
  for (const skill of [S.WOODCUTTING, S.FIREMAKING, S.MINING, S.SMITHING, S.FISHING, S.COOKING]) {
    p.getSkillManager().setMaxLevel(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  return { p, messages };
}

const xp = (p, skill) => p.getSkillManager().getExperience(skill);

const TOOLS = () => [
  { name: 'axe', key: 'infernal-axe', skill: S.WOODCUTTING, stone: I.SMOULDERING_STONE, dragon: I.DRAGON_AXE,
    pairs: [[I.INFERNAL_AXE, I.INFERNAL_AXE_UNCHARGED_], [I.INFERNAL_AXE_OR_, I.INFERNAL_AXE_UNCHARGED__2],
      [I.INFERNAL_AXE_OR__3, I.INFERNAL_AXE_UNCHARGED__4]] },
  { name: 'pickaxe', key: 'infernal-pickaxe', skill: S.MINING, stone: I.SMOULDERING_STONE, dragon: I.DRAGON_PICKAXE,
    pairs: [[I.INFERNAL_PICKAXE, I.INFERNAL_PICKAXE_UNCHARGED_], [I.INFERNAL_PICKAXE_OR_, I.INFERNAL_PICKAXE_UNCHARGED__2],
      [I.INFERNAL_PICKAXE_OR__3, I.INFERNAL_PICKAXE_UNCHARGED__4]] },
  { name: 'harpoon', key: 'infernal-harpoon', skill: S.FISHING, stone: I.SMOULDERING_STONE, dragon: I.DRAGON_HARPOON,
    pairs: [[I.INFERNAL_HARPOON, I.INFERNAL_HARPOON_UNCHARGED_], [I.INFERNAL_HARPOON_OR_, I.INFERNAL_HARPOON_UNCHARGED__2],
      [I.INFERNAL_HARPOON_OR__3, I.INFERNAL_HARPOON_UNCHARGED__4]] },
];

/** Uses `sourceId` (slot 0) on the tool (slot 1), or the other way round, through the use-item packet path. */
function use(p, sourceId, tool, reversed) {
  p.getInventory().resetItems();
  p.getInventory().setItem(reversed ? 1 : 0, new core.Item(sourceId, 1));
  p.getInventory().setItem(reversed ? 0 : 1, tool);
  UseItemPacketListener.itemOnItem(p, 0, 1);
}

test('a partly charged infernal tool takes a smouldering stone or dragon tool: back to 5,000, 350 Firemaking and 200 skill XP', () => {
  for (const tool of TOOLS()) {
    for (const [charged] of tool.pairs) {
      for (const [sourceId, reversed] of [[tool.stone, false], [tool.dragon, true]]) {
        const { p, messages } = player();
        const item = new core.Item(charged, 1);
        item.setMetaValue(tool.key, { charges: 1234 });
        const fm = xp(p, S.FIREMAKING), sk = xp(p, tool.skill);
        use(p, sourceId, item, reversed);
        const label = `${tool.name} ${charged} with ${sourceId}`;
        assert.equal(p.getInventory().getAmount(sourceId), 0, `${label}: source used`);
        assert.equal(item.getId(), charged, label);
        assert.equal(item.getMetaValue(tool.key)?.charges, 5000, `${label}: capped at 5,000`);
        assert.equal(xp(p, S.FIREMAKING) - fm, 350, label);
        assert.equal(xp(p, tool.skill) - sk, 200, label);
        assert.deepEqual(messages.slice(-1), [`You recharge your infernal ${tool.name}.`], label);
      }
    }
  }
});

test('an uncharged infernal tool, (or) versions too, recharges to its own charged form with the same XP', () => {
  for (const tool of TOOLS()) {
    for (const [charged, uncharged] of tool.pairs) {
      const { p } = player();
      const item = new core.Item(uncharged, 1);
      const fm = xp(p, S.FIREMAKING);
      use(p, tool.stone, item, false);
      assert.equal(item.getId(), charged, `${tool.name} ${uncharged}`);
      assert.equal(item.getMetaValue(tool.key)?.charges, 5000);
      assert.equal(p.getInventory().getAmount(tool.stone), 0);
      assert.equal(xp(p, S.FIREMAKING) - fm, 350);
    }
  }
});

test('a fully charged infernal tool keeps the stone and gives no XP', () => {
  for (const tool of TOOLS()) {
    const { p, messages } = player();
    const item = new core.Item(tool.pairs[0][0], 1);
    const fm = xp(p, S.FIREMAKING);
    use(p, tool.stone, item, false);
    assert.equal(p.getInventory().getAmount(tool.stone), 1, tool.name);
    assert.equal(xp(p, S.FIREMAKING), fm);
    assert.deepEqual(messages, [`Your infernal ${tool.name} is already fully charged.`]);
  }
});

test('a smouldering stone on a dragon axe makes an infernal axe at 61 Woodcutting and 85 Firemaking', () => {
  const { p, messages } = player();
  p.getSkillManager().setMaxLevel(S.FIREMAKING, 84, false).setCurrentLevel(S.FIREMAKING, 90, false);
  const axe = new core.Item(I.DRAGON_AXE, 1);
  use(p, I.SMOULDERING_STONE, axe, false);
  assert.equal(axe.getId(), I.DRAGON_AXE, 'boosts do not count');
  assert.deepEqual(messages, ['You need a Woodcutting level of 61 and a Firemaking level of 85 to do that.']);

  const crafter = player();
  const fm = xp(crafter.p, S.FIREMAKING), wc = xp(crafter.p, S.WOODCUTTING);
  const dragon = new core.Item(I.DRAGON_AXE, 1);
  use(crafter.p, I.SMOULDERING_STONE, dragon, true);
  assert.equal(dragon.getId(), I.INFERNAL_AXE);
  assert.equal(crafter.p.getInventory().getAmount(I.SMOULDERING_STONE), 0);
  assert.equal(xp(crafter.p, S.FIREMAKING) - fm, 350);
  assert.equal(xp(crafter.p, S.WOODCUTTING) - wc, 200);
});

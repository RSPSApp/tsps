// Run after `yarn build`: node --test tests/worn-bonuses-follow-equipment.test.cjs
// Combat reads BonusManager's cached totals. Content that changes worn gear itself (a last thrown knife, an item out
// of charges, a minigame handing out gear) only calls Equipment.refreshItems, so the totals have to follow that.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BonusManager } = require("../dist/game/model/equipment/BonusManager");

let core, I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

function player() {
  const p = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  p.getPacketSender = () => sender;
  return p;
}

const totals = (p) => [p.getBonusManager().getAttackBonus(), p.getBonusManager().getDefenceBonus(),
  p.getBonusManager().getOtherBonus()].map((bonuses) => [...bonuses]);

test("a redraw of changed worn gear recounts the bonuses", () => {
  const p = player();
  const equipment = p.getEquipment();
  BonusManager.update(p); // counted once, as at login
  const bare = totals(p);

  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_SCIMITAR));
  equipment.refreshItems();
  const armed = totals(p);
  assert.notDeepEqual(armed, bare, "the scimitar's bonuses count");
  BonusManager.update(p);
  assert.deepEqual(armed, totals(p), "as a fresh count");

  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  equipment.refreshItems();
  assert.deepEqual(totals(p), bare, "an emptied slot stops counting");
});

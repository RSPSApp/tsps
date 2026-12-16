// Run after `yarn build`: node --test tests/gridmaster-items.test.cjs
// The reward items' effects that are not their cache stats.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Barrows } = require("../dist/game/content/combat/Barrows");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Items = require("../plugins/modes/gridmaster/Items.GridMaster");
const Food = require("../plugins/items/Food.plugin");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init({ core: { CacheDefinitions, Equipment }, getPluginConfig: () => true, setWorldProfile: () => {} });
});

function wearing(slot, id) {
  const player = {
    isPlayer: () => true,
    getAsPlayer: () => player,
    getEquipment: () => ({ get: (at) => ({ getId: () => (at === slot ? id : -1) }) }),
  };
  return player;
}

const item = (gameval) => CacheDefinitions.getObjId(gameval);

test("the Battlehat is an imbued slayer helmet", () => {
  const request = { player: wearing(Equipment.HEAD_SLOT, item("event_battlehat")), worn: null };
  Items.slayerHelmet(request);
  assert.equal(request.worn, "imbued");
});

test("the Thousand-dragon ward stops its statuses while worn", () => {
  const ward = item("thousand_bone_door");
  assert.equal(CacheDefinitions.getItem(ward).name, "Thousand-dragon ward");
  const apply = (player, kind) => { const status = { target: player, kind, allow: true }; Items.immunity(status); return status.allow; };
  assert.equal(apply(wearing(Equipment.SHIELD_SLOT, ward), "venom"), false);
  assert.equal(apply(wearing(Equipment.SHIELD_SLOT, ward), "freeze"), true);
  assert.equal(apply(wearing(Equipment.SHIELD_SLOT, -1), "venom"), true);
  for (const kind of ["icy-breath", "ice-prison", "karuulm-heat", "gas-cloud"]) {
    assert.equal(apply(wearing(Equipment.SHIELD_SLOT, ward), kind), false, kind);
    assert.equal(apply(wearing(Equipment.SHIELD_SLOT, -1), kind), true, kind);
  }
  const heat = (id) => { const request = { player: wearing(Equipment.SHIELD_SLOT, id), protected: false }; Items.heatProtect(request); return request.protected; };
  assert.equal(heat(ward), true);
  for (const ask of [Items.decayProtect, Items.chillProtect]) {
    const request = { player: wearing(Equipment.SHIELD_SLOT, ward), protected: false };
    ask(request);
    assert.equal(request.protected, true);
  }
  assert.equal(heat(-1), false);
  for (const id of [ward, -1]) {
    const request = { player: wearing(Equipment.SHIELD_SLOT, id), found: false };
    Items.carriesHeatProtection(request);
    assert.equal(request.found, id === ward, "told to the sunbaked seas too");
  }
});

test("Sunlit bracers double a heal", () => {
  const healed = (id) => { const healing = { player: wearing(Equipment.HANDS_SLOT, id), amount: 7 }; Items.heal(healing); return healing.amount; };
  assert.equal(healed(item("sunlight_cuffs")), 14);
  assert.equal(healed(-1), 7);
});

test("the Gloves of the Damned count as the amulet of the damned", () => {
  assert.equal(CacheDefinitions.getItem(Barrows.GLOVES_OF_THE_DAMNED).name, "Gloves of the Damned");
  assert.equal(Barrows.hasDamnedAmulet(wearing(Equipment.HANDS_SLOT, Barrows.GLOVES_OF_THE_DAMNED)), true);
  assert.equal(Barrows.hasDamnedAmulet(wearing(Equipment.HANDS_SLOT, -1)), false);
});

test("the corrupted shark is food that is not used up", () => {
  const id = item("event_corrupted_shark");
  const found = Food._test.foodBite;
  Food.register({ core: { CacheDefinitions }, persistAttribute() {}, onPlayerLogin() {}, onItemAction() {}, onCustomEvent() {} });
  assert.deepEqual([found(id).food.heal, found(id).food.keeps], [20, true]);
});

// Run after yarn build: node --test tests/player-ranks.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PlayerRanks } = require("../dist/game/model/rights/PlayerRanks");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const builtin = require("../data/definitions/ranks.json");

test("rank IDs and display names cannot confer permissions", t => {
  const original = PlayerRanks.ranks;
  t.after(() => { PlayerRanks.ranks = original; });
  PlayerRanks.ranks = PlayerRanks.validate([...builtin,
    { id: 999999, name: "Developer fan", crown: { kind: "sprite", id: 2000000 } },
    { id: 42, name: "Senior moderator", permissionLevel: 1 },
  ]);
  const player = new Player(null);
  player.setRankId(999999);
  assert.equal(player.getRights(), PlayerRights.NONE);
  assert.equal(PlayerRights.hasAdminRights(player), false);
  assert.equal(player.getRankId(), 999999);
  player.setRankId(42);
  assert.equal(player.getRights(), PlayerRights.MODERATOR);
  assert.equal(player.isStaff(), true);
  player.setRankId(123456);
  assert.equal(player.getRankId(), 0);
  assert.equal(player.getRights(), PlayerRights.NONE);
});

test("legacy staff saves migrate and explicit rights assignments still work", () => {
  const save = new PlayerSave();
  save.setRights(PlayerRights.DEVELOPER);
  assert.equal(save.getRankId(), 4);
  save.setRankId(987654);
  assert.equal(save.getRights(), PlayerRights.NONE);
  save.setRights(PlayerRights.MODERATOR);
  assert.equal(save.getRankId(), 1);
  assert.equal(save.getRights(), PlayerRights.MODERATOR);
});

test("invalid permissions, duplicate ranks and changed built-in access are rejected", () => {
  for (const permissionLevel of [-1, 5, "4", 2.5, null]) {
    assert.throws(() => PlayerRanks.validate([...builtin, { id: 12, name: "Custom", permissionLevel }]));
  }
  assert.throws(() => PlayerRanks.validate([...builtin, builtin[0]]), /duplicate/);
  assert.throws(() => PlayerRanks.validate(builtin.map(rank => rank.id === 0 ? { ...rank, permissionLevel: 4 } : rank)), /retain/);
  assert.throws(() => PlayerRanks.validate([...builtin, { id: 10, name: "Crown", crown: { kind: "sprite", id: 5 } }]), /crown/);
});

test("login clears prior custom crowns before selecting the rank icon", () => {
  const hooks = {}, sent = [];
  const plugin = require("../plugins/interface/StaffCrowns.plugin");
  plugin.register({
    core: { PlayerRanks, PlayerRights, encodeContentData: () => Buffer.alloc(8) },
    onServerStartup: handler => { hooks.startup = handler; },
    onPlayerLogin: handler => { hooks.login = handler; },
    onCustomEvent() {}, emitCustomEvent() {},
  });
  const player = {
    getRankId: () => 1,
    getSession: () => ({}),
    getPacketSender: () => ({ sendContentData: (mode, rows) => sent.push([mode, rows]) }),
    setChatIcons: icons => sent.push(icons),
  };
  hooks.login({ player });
  assert.deepEqual(sent, [["server", [{ key: "customModIcons", rows: [] }]], [0]]);
});

test("invalid crown payloads fail registration before any player hook is attached", () => {
  const plugin = require("../plugins/interface/StaffCrowns.plugin");
  let attached = 0;
  assert.throws(() => plugin.register({
    core: { PlayerRanks, PlayerRights, encodeContentData: () => Buffer.alloc(65536) },
    onPlayerLogin() { attached++; }, onCustomEvent() { attached++; },
  }), /transport budget/);
  assert.equal(attached, 0);
});

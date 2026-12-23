// Run after `yarn build`: node --test tests/private-room-loot-logout.test.cjs
// A kill in a private room whose player is leaving the world: what it dropped stays theirs, also when a hit just before the
// kill holds them there for 16 ticks (docs/npc-drops.md, "Leaving a private room"). Every plugin is loaded and the world ticks.
// Supplied, not played: the account, the way in, the hit that holds the player and the killing hit's damage, bones
// as loot. Desert Treasure II's rooms, whose loot has an exit for a player who only leaves the room, are in
// dt2-boss-kill-settled.test.cjs.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Scurrius = require("../plugins/bosses/scurrius/Common.Scurrius");
const ScurriusLair = require("../plugins/bosses/scurrius/Lair.Scurrius");
const Sarachnis = require("../plugins/bosses/sarachnis/Common.Sarachnis");
const SarachnisLair = require("../plugins/bosses/sarachnis/Lair.Sarachnis");
const YamaDomain = require("../plugins/bosses/yama/Domain.Yama");
const YamaFight = require("../plugins/bosses/yama/Fight.Yama");

const WAITING = "inventory:window-items"; // Player.WINDOW_ITEMS_ATTRIBUTE

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

const inRoom = (v, id) => [...v.core.World.getNpcs()].find((npc) => npc?.getId() === id && npc.getPrivateArea() === v.player.getPrivateArea());

/** Each room's boss, ready for its killing hit. Scurrius's plugin lays its own loot, Sarachnis's is the drop table's, Yama's comes later. */
const ROOMS = {
  Scurrius: { at: Scurrius.OUTSIDE_TILE, enter(v) {
    ScurriusLair._test.enter(v.player, "private");
    v.ticks(6);
    return inRoom(v, Scurrius.SOLO_ID);
  } },
  Sarachnis: { at: Sarachnis.OUTSIDE_TILE, enter(v) {
    v.player.moveTo(new v.core.Location(...Sarachnis.TELEPORT_TILE));
    SarachnisLair.createInstance(v.player);
    v.ticks(6);
    return inRoom(v, Sarachnis.BOSS_ID);
  } },
  Yama: { at: [1440, 10080], enter(v) {
    YamaDomain.enter(v.player);
    v.ticks(8);
    const session = YamaDomain.sessionOf(v.player);
    YamaFight.challenge(session);
    v.ticks(20);
    return session.fight.yama;
  } },
};

async function visit(t, { at, enter }) {
  const v = await bossVisit(t, { at, quests: { all: "complete" } });
  const manager = v.core.ItemOnGroundManager;
  const register = manager.registerLocation;
  // Sarachnis's table can come up empty: bones beside it, so that every kill has loot.
  v.PM.createApi(`PrivateRoomLoot-${v.username}`).onCustomEvent("npc-drops:add", ({ player, drops }) => {
    if (player === v.player) drops.push({ itemId: v.core.ItemIdentifiers.BIG_BONES, amount: 1 });
  });
  v.fell = [];
  t.mock.method(manager, "registerLocation", function (player, item, ...rest) {
    if (player === v.player) v.fell.push([item.getId(), item.getAmount()]);
    return register.call(this, player, item, ...rest);
  });
  v.boss = enter(v);
  assert.ok(v.boss && v.player.getPrivateArea());
  v.room = v.player.getPrivateArea();
  return v;
}
function kill(v) {
  v.lethalHit(v.boss);
  v.until(() => v.boss.getHitpoints() <= 0, 5, "the killing hit");
}
const waiting = (v) => (v.player.getAttribute(WAITING) ?? []).map(({ id, amount }) => [id, amount]);
/** Each item's total: two rolls of one stackable item lie as one pile. */
function totals(rows) {
  const sum = {};
  for (const [id, amount] of rows) sum[id] = (sum[id] ?? 0) + amount;
  return sum;
}

for (const [name, room] of Object.entries(ROOMS)) {
  test(`${name}: the loot waits for a player who logs out after the kill, held by a hit just before it or not`, async (t) => {
    for (const held of [true, false]) for (const ticks of [0, 4]) {
      const what = `${held ? "held" : "not held"}, ${ticks} ticks after the killing hit`;
      const v = await visit(t, room);
      if (held) v.player.getCombat().markHeldHit(v.boss);
      kill(v);
      v.ticks(ticks);
      v.player.requestLogout();
      v.until(() => !v.player.isRegistered(), 25, `${what}: gone`);
      v.ticks(12);
      assert.ok(v.fell.length > 0, `${what}: loot`);
      assert.deepEqual(totals(waiting(v)), totals(v.fell), what);
      assert.ok(v.room.isDestroyed(), `${what}: the room is closed`);
      assert.equal(v.core.World.getItems().some((pile) => !pile.isPendingRemoval() && pile.getOwner() === v.player.getUsername()), false, `${what}: once`);
    }
  });
}

test("loot the player left lying before they began to leave goes with the room", async (t) => {
  const v = await visit(t, ROOMS.Sarachnis);
  kill(v);
  v.until(() => v.fell.length > 0, 15, "loot");
  v.ticks(6);
  v.player.getCombat().markHeldHit(v.boss);
  v.player.requestLogout();
  v.until(() => !v.player.isRegistered(), 25, "gone");
  assert.deepEqual(waiting(v), []);
  assert.ok(v.room.isDestroyed());
});

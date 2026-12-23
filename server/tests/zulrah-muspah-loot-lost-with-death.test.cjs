// Run after `yarn build`: node --test tests/zulrah-muspah-loot-lost-with-death.test.cjs
// A player who dies with Zulrah or the Phantom Muspah has the kill, and its loot is lost with the room, whether it falls
// before their respawn or after it; one who leaves alive keeps it (docs/npc-drops.md, "A death with the boss"). Every
// plugin is loaded, the fights are entered and the world ticks. Supplied, not played: the accounts, the Muspah's shield
// being done, the damage the player did, and the last hit on each side.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const LUMBRIDGE = [3222, 3218], WHIP = 4151;
/** Longer than the boss's death and the player's together. */
const SETTLED = 20;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard files are neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && /scoreboard.*\.json$/.test(path.basename(file));
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

const FIGHTS = {
  Zulrah: async (t) => {
    const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete" } });
    const fight = require("../plugins/bosses/zulrah/Fight.Zulrah").start(v.player);
    v.until(() => fight.attackable, 30, "Zulrah is up");
    return Object.assign(v, { boss: fight.zulrah, kills: "zulrah:kills" });
  },
  "the Phantom Muspah": async (t) => {
    const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete", "Secrets of the North": "complete" } });
    const Lair = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
    Lair.enter(v.player);
    v.until(() => Lair.sessionOf(v.player)?.fight, 30, "the Muspah appears");
    const { fight } = Lair.sessionOf(v.player);
    fight.shieldDone = true;
    v.ticks(3);
    return Object.assign(v, { boss: fight.muspah, kills: "phantom-muspah:kills", exit: Lair.exitLocation() });
  },
};

async function visit(t, enter) {
  const v = await enter(t);
  v.room = v.boss.getPrivateArea();
  v.before = new Set(v.core.World.getItems());
  v.rolls = 0;
  v.PM.createApi(`LootLost-${v.username}`).onCustomEvent("npc-drops:roll", (event) => {
    if (event.player !== v.player) return;
    v.rolls++;
    // Whatever the tables gave, this is among it.
    event.drops.push({ itemId: WHIP, amount: 1 });
  });
  const lastHit = (mobile, damage) => mobile.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(damage, v.core.HitMask.RED)]);
  v.killBoss = () => {
    v.boss.getCombat().addDamage(v.player, Math.max(1, v.boss.getHitpoints() - 1));
    lastHit(v.boss, v.boss.getHitpoints());
  };
  v.die = () => {
    v.survives = false;
    v.player.setHitpoints(99);
    lastHit(v.player, 99);
  };
  /** What lies on any floor since the visit began. */
  v.lying = () => [...v.core.World.getItems()].filter((item) => !v.before.has(item) && !item.isPendingRemoval());
  v.waiting = () => v.player.getAttribute("inventory:window-items") ?? [];
  return v;
}

/** The boss's last hit in the first tick, the player's `ticks` after it (before it when negative). */
function killAndDie(v, ticks) {
  for (let tick = Math.min(0, ticks); tick <= Math.max(0, ticks); tick++) {
    if (tick === ticks) v.die();
    if (tick === 0) v.killBoss();
    v.tick();
  }
}

function assertLost(v, what) {
  assert.ok(v.room.isDestroyed(), `${what}: the room is gone`);
  assert.equal(v.rolls, 1, `${what}: one roll of the loot`);
  assert.equal(v.player.getAttribute(v.kills), 1, `${what}: the kill counts`);
  assert.equal(v.lying().filter((item) => item.loot || item.getItem().getId() === WHIP).length, 0, `${what}: no loot lies anywhere`);
  assert.equal(v.waiting().length, 0, `${what}: none of it waits`);
}

for (const [name, enter] of Object.entries(FIGHTS)) {
  // Up to the death of a player who has seen the loot fall and stayed: every order of the loot and the respawn.
  test(`${name}: the loot is lost with the room when its player dies with it`, async (t) => {
    for (let ticks = -1; ticks <= 12; ticks++) {
      const v = await visit(t, enter);
      killAndDie(v, ticks);
      v.ticks(SETTLED);
      assertLost(v, `dying ${ticks} ticks after it`);
    }
  });

  test(`${name}: a player who dies with it and loses the connection finds no loot at the next login`, async (t) => {
    for (const ticks of [-1, 0, 1, 4, 7]) {
      const v = await visit(t, enter);
      killAndDie(v, ticks);
      v.player.requestLogout();
      v.ticks(30);
      assert.equal(v.player.isRegistered(), false);
      assert.equal(v.rolls, 1);
      assert.equal(v.lying().filter((item) => item.loot || item.getItem().getId() === WHIP).length, 0, `${ticks}: no loot lies anywhere`);
      assert.equal(v.waiting().length, 0, `${ticks}: none of it waits`);
    }
  });

  test(`${name}: a player who leaves alive as it dies still has the loot, also after a death that failed`, async (t) => {
    const v = await visit(t, enter);
    v.PM.emitCustomEvent("player:death-began", { player: v.player, killer: null });
    v.PM.emitCustomEvent("player:death-failed", { player: v.player });
    v.killBoss();
    v.ticks(2);
    v.player.moveTo(new v.core.Location(...LUMBRIDGE, 0));
    v.ticks(SETTLED);
    const whip = v.lying().filter((item) => item.getItem().getId() === WHIP);
    assert.equal(whip.length, 1, "the loot");
    assert.ok(whip[0].getPrivateArea() === null, "in the open world");
    if (name === "Zulrah") assert.deepEqual([whip[0].getPosition().getX(), whip[0].getPosition().getY()], LUMBRIDGE, "under the player");
  });

  test(`${name}: loot that has just fallen waits for a player who logs out alive`, async (t) => {
    const v = await visit(t, enter);
    v.killBoss();
    v.until(() => v.rolls === 1, SETTLED, "the loot");
    v.player.requestLogout();
    v.ticks(30);
    assert.equal(v.player.isRegistered(), false);
    assert.equal(v.waiting().filter(({ id }) => id === WHIP).length, 1);
  });

  test(`${name}: a separate roll of the same kill is lost with it`, async (t) => {
    const v = await visit(t, enter);
    killAndDie(v, 0);
    v.ticks(SETTLED);
    const where = { player: v.player, npc: v.boss, npcId: v.boss.getId(), location: v.boss.getLocation(), public: false };
    v.PM.emitCustomEvent("npc-drops:location", where);
    v.PM.emitCustomEvent("npc-drops:place", { ...where, npcId: undefined, drops: [{ itemId: WHIP, amount: 1 }] });
    assertLost(v, "a separate roll");
  });
}

test("the Phantom Muspah: what the player had dropped in the cave is still carried out to the crevice", async (t) => {
  const v = await visit(t, FIGHTS["the Phantom Muspah"]);
  const SCIMITAR = 1333;
  v.core.ItemOnGroundManager.registerLocation(v.player, new v.core.Item(SCIMITAR), v.player.getLocation().clone());
  killAndDie(v, 0);
  v.ticks(SETTLED);
  const dropped = v.lying().filter((item) => item.getItem().getId() === SCIMITAR);
  assert.equal(dropped.length, 1);
  assert.ok(dropped[0].getPosition().equals(v.exit) && dropped[0].getPrivateArea() === null);
  assertLost(v, "beside it");
});

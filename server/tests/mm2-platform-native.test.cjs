// Monkey Madness II, chapter III: the Airship Platform. Run with node --test tests/mm2-platform-native.test.cjs after
// a build. Clicks go through the real connection, registered plugins, the cache's map and world ticks.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KRUK_GREEGREE = 19525;
const MSPEAK_AMULET = 4021;
const START = [2066, 5404, 1];
/** Stage 80: Garkor has sent the player to the platform. */
const PLATFORM_STAGE = 80;

before(async () => {
  h.key = "monkey_madness_ii";
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const current = read(...args);
    return { ...current, plugins: { ...current.plugins, WorldAdmin: false } };
  });
  try {
    await h.setup([[2693, 2784], [2070, 5390], [2070, 5430], [2098, 5390], [2098, 5430]], { definitions: true });
  } finally {
    config.mock.restore();
  }
});
after(() => h.teardown());

function actor(t, at, items = [], stage = PLATFORM_STAGE, attributes = {}) {
  const f = h.actor(t, { stage, at, done: [], items, attributes });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99, false).setCurrentLevels(h.core.Skill.AGILITY, 99, false);
  ticks(2);
  return f;
}

function ticks(count) {
  for (let i = 0; i < count; i++) h.core.World.process();
}

function position(f) {
  const loc = f.player.getLocation();
  return [loc.getX(), loc.getY(), loc.getZ()];
}

async function click(f, id, x, y, action, count = 8) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, action }]);
  ticks(count);
}

const amount = (f, id) => f.player.getInventory().getAmount(id);
const said = (f, text) => f.messages.some((message) => message.text === text);

/** The rowboat's guard, by a player in Kruk's form. */
async function askGuard(t, stage, attributes) {
  const f = actor(t, [2694, 2784, 0], [], stage, attributes);
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(MSPEAK_AMULET, 1));
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(KRUK_GREEGREE, 1));
  const guard = h.spawn(f, 6811, [2693, 2784, 0]);
  return { f, guard };
}

test("the boat lands beside the ladder where the walkway starts", async (t) => {
  const { f, guard } = await askGuard(t, PLATFORM_STAGE);
  await h.converse(f, () => h.talk(f, guard), ["What's going on here?", "Construction platform?", "Can I visit the platform?"]);
  ticks(1);
  assert.deepEqual(position(f), START);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
});

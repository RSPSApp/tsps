// Run after `yarn build`: node --test tests/pet-200m-rates.test.cjs
// Quetzin (expert and master hunters' loot sacks) and the phoenix (Wintertodt reward cart) are fifteen
// times more common at 200 million experience in their skill (Wiki: Quetzin, Phoenix).
const assert = require("node:assert/strict"), path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
const Rewards = require("../plugins/minigames/wintertodt/Rewards.Wintertodt");

let core, I, next = 1660;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi(); I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, skill, experience) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("pet200m" + next); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  p.getSkillManager().setExperience(skill, experience);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return p;
}

/** The item each pets:award names while `run` runs with every random roll landing at `roll`. */
function awards(t, roll, run) {
  const seen = [];
  const emit = PM.emitCustomEvent.bind(PM);
  const events = t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "pets:obtained" || name === "collection-log:obtain") seen.push(payload.itemId);
    return emit(name, payload);
  });
  const random = t.mock.method(Math, "random", () => roll);
  try { run(); } finally { random.mock.restore(); events.mock.restore(); }
  return seen;
}

for (const sack of ["HUNTERS_LOOT_SACK_EXPERT_", "HUNTERS_LOOT_SACK_MASTER_"]) {
  test(`${sack}: 1 in 1,000 for Quetzin, 15 in 1,000 at 200M Hunter experience`, t => {
    const opens = (experience, roll) => {
      const p = player(t, core.Skill.HUNTER, experience);
      p.getInventory().add(new core.Item(I[sack]), false);
      const items = awards(t, roll, () => assert.equal(Rumours.open({ player: p, itemId: I[sack] }), true));
      assert.equal(p.getInventory().getAmount(I[sack]), 0, "the sack is opened");
      return items.includes(I.QUETZIN);
    };
    assert.equal(opens(199_999_999, 0.0149), false);
    assert.equal(opens(200_000_000, 0.0149), true);
    assert.equal(opens(200_000_000, 0.0151), false);
    assert.equal(opens(13_034_431, 0.0009), true);
  });
}

test("the reward cart: 1 in 5,000 for the phoenix, 15 in 5,000 at 200M Firemaking experience", t => {
  const pet = (experience, roll) => Rewards.roll(player(t, core.Skill.FIREMAKING, experience), () => roll).pet === true;
  assert.equal(pet(199_999_999, 0.0029), false);
  assert.equal(pet(200_000_000, 0.0029), true);
  assert.equal(pet(200_000_000, 0.0031), false);
  assert.equal(pet(13_034_431, 0.0001), true);
});

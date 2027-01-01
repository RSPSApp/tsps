// Run after `yarn build`: node --test tests/guardians-of-the-rift-windows.test.cjs
// Ordinary play during the temple's repeated actions: a window, a level-up box, a prompt, another animation or an
// item that holds the player a moment leaves them going. Real client frames, the temple's own map and every plugin loaded.
const h = require("./quest-capture-harness.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Shared = require("../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift");
const Game = require("../plugins/minigames/guardiansoftherift/Game.GuardiansOfTheRift");
const Records = require("../plugins/minigames/guardiansoftherift/Records.GuardiansOfTheRift");

h.tick = h.worldTick;
before(async () => {
  await h.setup([[3615, 9490]], { definitions: true });
  h.key = "temple_of_the_eye";
});
after(h.teardown);

// ------------------------------------------------------------------ the client's own bytes

const WINDOWS = {
  "All Settings": [134, () => "1700740020ffffffff"],
  "equipment stats": [84, () => "1701830001ffffffff"],
  "items kept on death": [4, () => "1701830005ffffffff"],
  "the XP drops setup": [137, () => `19${h.core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0")}ffffffff`],
};
const CLOSE = "37";
const IF_BUTTON7 = "0e";

const byte = (value) => (value & 255).toString(16).padStart(2, "0");
const short = (value) => byte(value >> 8) + byte(value);
const shortLE = (value) => byte(value) + byte(value >> 8);
const shortAdd = (value) => byte(value + 128) + byte(value >> 8);
const shortAddLE = (value) => byte(value >> 8) + byte(value + 128);
const OPLOC = {
  1: ({ id, x, y }) => "60" + shortAdd(x) + shortLE(y) + "00" + shortAddLE(id),
  3: ({ id, x, y }) => "2a" + shortLE(y) + shortLE(id) + shortAddLE(x) + "80",
};
/** The item in `slot` used on a loc. */
const use = (slot, item) => ({ id, x, y }) =>
  "56" + shortAddLE(slot) + shortAdd(id) + shortLE(0) + shortLE(149) + "80" + shortLE(x) + short(y) + shortAddLE(item);

/** One turn with the packets the client sent in it. */
async function bytes(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
  h.tick(f);
}

// ------------------------------------------------------------------ the temple

/** The loc on the map, nearest to `near`. */
function onMap(name, near) {
  const id = Shared.loc(name);
  const distance = ({ x, y }) => Math.max(Math.abs(x - near[0]), Math.abs(y - near[1]));
  const found = [];
  for (const objects of h.core.MapObjects.mapObjects.values()) {
    for (const object of objects) {
      const at = object.getLocation();
      if (object.getId() === id && at.getZ() === 0 && at.getX() >> 6 === 56 && at.getY() >> 6 === 148) found.push({ id, x: at.getX(), y: at.getY() });
    }
  }
  assert.ok(found.length, name);
  return found.sort((a, b) => distance(a) - distance(b))[0];
}

const give = (f, name, amount = 1) => f.player.getInventory().adds(Shared.obj(name), amount);
const has = (f, name) => f.player.getInventory().getAmount(Shared.obj(name));

// Each: where it starts, what it needs, the click, and what it has given after `ticks`.
const ACTIONS = {
  "mining fragments": {
    at: [3616, 9500, 0], ticks: 24, loc: "gotr_essence_tier_1", click: OPLOC[1],
    setup: (f) => give(f, "dragon_pickaxe"), done: (f) => has(f, Shared.ITEM.FRAGMENTS),
  },
  "the workbench": {
    at: [3616, 9492, 0], ticks: 24, loc: "gotr_workbench", click: OPLOC[1],
    setup: (f) => give(f, Shared.ITEM.FRAGMENTS, 20), done: (f) => has(f, Shared.ITEM.ESSENCE),
  },
  "assembling a guardian": {
    at: [3617, 9492, 0], ticks: 14, loc: "gotr_guardian_spawn_east", click: OPLOC[1],
    setup: (f) => { give(f, "chisel"); give(f, Shared.ITEM.CELLS[3]); }, done: (f) => 1 - has(f, Shared.ITEM.CELLS[3]),
  },
  "Search": {
    at: [3614, 9480, 0], ticks: 24, loc: "gotr_reward_rift", click: OPLOC[1],
    setup: (f) => Records.setPoints(f.player, 4, 4), done: (f) => Records.searches(f.player),
  },
  "Big-search": {
    at: [3614, 9480, 0], ticks: 24, loc: "gotr_reward_rift", click: OPLOC[3],
    setup: (f) => Records.setPoints(f.player, 13, 13), done: (f) => Records.searches(f.player),
  },
  "a pearl search": {
    at: [3614, 9480, 0], ticks: 14, loc: "gotr_reward_rift", click: (at) => use(0, Shared.obj(Shared.ITEM.PEARL))(at),
    setup: (f) => give(f, Shared.ITEM.PEARL, 25), done: (f) => Records.searches(f.player),
  },
};

/** What the action gives with `open` in the turn before the click and `during` in the turn `when` after it began. */
async function play(t, name, { open = null, during = null, when = 1, free = false } = {}) {
  const action = ACTIONS[name];
  const { player, ...rest } = h.actor(t, { stage: h.quest().completionValue, at: action.at });
  const f = Object.assign(rest, { player });
  const { Skill } = h.core;
  for (const skill of [Skill.MINING, Skill.CRAFTING, Skill.RUNECRAFTING]) {
    player.getSkillManager().setExperience(skill, h.core.SkillManager.getExperienceForLevel(80)).setMaxLevels(skill, 80).setCurrentLevel(skill, 80, false);
  }
  const game = Game._game;
  const reset = () => {
    for (const other of [...Game.players()]) Game.leave(other);
    Object.assign(game, { phase: Game.PHASE.LOBBY, timer: 100, elapsed: 0, power: 0, surged: false });
    require("../plugins/minigames/guardiansoftherift/RiftGuardians.GuardiansOfTheRift").dismissAll();
  };
  reset();
  t.after(reset);
  t.mock.method(Math, "random", () => 0.85);
  if (action.at[1] > 9482) {
    Game.join(player);
    Game.skip();
  }
  h.ticks(f, 3);
  player.getPacketSender().sendInterfaceRemoval();
  action.setup(f);
  const loc = onMap(action.loc, action.at);
  if (open) await open(f);
  await bytes(f, action.click(loc));
  for (let i = 0; i < 10 && !player.__gotrAction; i++) h.tick(f);
  const began = !!player.__gotrAction;
  h.ticks(f, when);
  if (during) await during(f);
  h.ticks(f, action.ticks - when);
  const result = { began, done: action.done(f) };
  if (free) {
    h.ticks(f, 12);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false, "free again");
  }
  t.mock.restoreAll();
  return { f, ...result };
}

const window = ([group, frame], close = false) => async (f) => {
  await bytes(f, frame());
  // Core opens the worn-items windows for nobody who is held, as a player assembling a guardian is.
  if (!f.player.getMovementQueue().isMovementBlocked()) assert.equal(f.player.getInterfaceId(), group);
  if (close) await bytes(f, CLOSE);
};

// Each from the last backpack slot (IF_BUTTON2 on 149:0): these hold the player on their tile for a few ticks.
const HOLDS = {
  "a bullroarer swung": [716, "1900950000001b02cc"],
  "a dossier read": [9589, "1900950000001b2575"],
  "a Zadimus corpse buried": [610, "1900950000001b0262"],
};
const hold = ([id, frame]) => async (f) => {
  const queue = f.player.getMovementQueue(), before = queue.getBlockMovementGeneration();
  f.player.getInventory().setItem(27, new h.core.Item(id, 1));
  await bytes(f, frame);
  assert.notEqual(queue.getBlockMovementGeneration(), before, "the item holds the player");
};

const DISTURBANCES = {
  ...Object.fromEntries(Object.entries(WINDOWS).flatMap(([name, spec]) => [
    [`${name} open before the click`, { open: window(spec) }],
    [`${name} opened during it`, { during: window(spec) }],
    [`${name} opened and closed during it`, { during: window(spec, true) }],
  ])),
  ...Object.fromEntries(Object.entries(HOLDS).flatMap(([name, spec]) => [1, 2, 3].map((when) =>
    [`${name} at tick ${when}`, { during: hold(spec), when, free: true }]))),
  "a level-up box": { during: async (f) => {
    const skills = f.player.getSkillManager(), { Skill } = h.core;
    skills.addExperience(Skill.COOKING, 100);
    h.tick(f);
    assert.ok(f.player.getPacketSender().getChatboxGroupId() >= 0, "the box is up");
  } },
  "an amount prompt": { during: async (f) => {
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    h.tick(f);
  } },
  "another animation": { during: async (f) => {
    f.player.performAnimation(new h.core.Animation(829));
    h.tick(f);
  } },
};

for (const name of Object.keys(ACTIONS)) {
  test(`${name} goes on under windows, boxes, prompts, other animations and holds`, async (t) => {
    const plain = await play(t, name);
    assert.ok(plain.began && plain.done > 0, "undisturbed");
    const less = [];
    for (const [what, how] of Object.entries(DISTURBANCES)) {
      const { began, done } = await play(t, name, how);
      if (!began || done < plain.done) less.push(`${what}: ${began ? done : "never began"}, not ${plain.done}`);
    }
    assert.deepEqual(less, []);
  });
}

// The chisel is asked for at the click only: one dropped (IF_BUTTON7) once the assembly has begun still raises the guardian.
for (const when of [1, 2, 3]) {
  test(`a chisel dropped at tick ${when} leaves the assembly going`, async (t) => {
    const dropChisel = async (f) => {
      const id = Shared.obj("chisel"), slot = f.player.getInventory().getSlotForItemId(id);
      await bytes(f, IF_BUTTON7 + "00950000" + short(slot) + short(id));
      assert.equal(has(f, "chisel"), 0, "dropped");
    };
    const { f, began, done } = await play(t, "assembling a guardian", { during: dropChisel, when, free: true });
    assert.deepEqual([began, done], [true, 1]);
    assert.ok(f.messages.some((line) => String(line.text ?? line).endsWith("A Guardian comes to life.")));
  });
}

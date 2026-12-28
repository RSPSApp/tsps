// Run after `yarn build`: node --test tests/lost-city-ladder.test.cjs
// Lost City: the ladder down to the Dramen tree, against nine rsprox.com recordings (normal worlds). On the tick the last
// line is continued live sends "You climb down the ladder.", the landing at 2822,9774 and the drained prayer level.
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LADDER = { type: "object_option", id: 2408, x: 2820, y: 3374, clickType: 1 };
const LANDING = "2822,9774,0";
const DOWN = "Well that is a risk I will have to take.";
const STAY = "I don't think I'm strong enough to enter then.";
const LINE = "You climb down the ladder.";
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[2820, 3374], [2822, 9774]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const prayer = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const lines = (f) => f.messages.filter(({ text }) => text === LINE);

function actor(t, points, level = 70) {
  const f = h.actor(t, { stage: 2, at: [2821, 3373, 0], done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.PRAYER, level);
  skills.setCurrentLevel(core.Skill.PRAYER, points, false);
  f.sent = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendSkill.bind(sender);
  sender.sendSkill = (skill, ...rest) => {
    if (skill === core.Skill.PRAYER) f.sent.push({ tick: f.tick, level: prayer(f) });
    return original(skill, ...rest);
  };
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  f.sent.length = 0;
  return f;
}

/** Clicks the ladder and answers the Cave monk, leaving the player's own last line open. */
async function toLastLine(f, answer) {
  await f.connection.dispatch([LADDER]);
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f);
    if (line?.text === answer && line.who === "PLAYER") return;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, answer);
    else await h.continueLine(f);
  }
  assert.fail(`never reached ${answer}`);
}

test("the descent says so and leaves the recorded prayer points", async (t) => {
  // Points before and after: 577cff7c t2278, f6804888 t705, dfada83c t15982, f4478f73 t642, 72bd2739 t990, 3feb9315 t2660,
  // f5656a49 t668, 1ff3ec63 t16136, 4f8a1d72 t3970.
  for (const [before, left] of [[64, 4], [60, 3], [50, 3], [47, 3], [44, 3], [37, 2], [30, 2], [28, 2], [17, 1], [1, 1], [0, 0]]) {
    const f = actor(t, before);
    await toLastLine(f, DOWN);
    assert.equal(prayer(f), before);
    assert.equal(lines(f).length, 0);
    await h.continueLine(f);
    assert.equal(at(f), LANDING);
    assert.equal(prayer(f), left, `${before} points`);
    assert.deepEqual(lines(f).map(({ tick }) => tick), [f.tick]);
    assert.deepEqual(f.sent.at(-1), { tick: f.tick, level: left }, "the client is sent the new level with the landing");
  }
});

test("staying up, or leaving before the last line is continued, costs nothing", async (t) => {
  const stay = actor(t, 60);
  await toLastLine(stay, STAY);
  await h.continueLine(stay);
  h.ticks(stay, 3);
  const leave = {
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2824, worldY: 3372, modifierFlags: 0, run: false }]),
    teleport: (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
    moved: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  };
  const left = [stay];
  for (const go of Object.values(leave)) {
    const f = actor(t, 60);
    await toLastLine(f, DOWN);
    await go(f);
    h.ticks(f, 8);
    left.push(f);
  }
  for (const f of left) {
    assert.notEqual(at(f), LANDING);
    assert.equal(prayer(f), 60);
    assert.equal(lines(f).length, 0);
  }
});

test("two Continues in one tick go down once", async (t) => {
  const f = actor(t, 60);
  await toLastLine(f, DOWN);
  const cont = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([cont, cont]);
  h.ticks(f, 3);
  assert.equal(at(f), LANDING);
  assert.equal(prayer(f), 3);
  assert.equal(lines(f).length, 1);
});

test("talking to the Cave monk himself never goes down", async (t) => {
  const f = actor(t, 60);
  const monk = h.spawn(f, 1164, [2822, 3374, 0]);
  await h.converse(f, () => h.talk(f, monk), [DOWN]);
  h.ticks(f, 2);
  assert.notEqual(at(f), LANDING);
  assert.equal(prayer(f), 60);
});

// Run after `yarn build`: node --test tests/getting-ahead-beast.test.cjs
//
// The Headless Beast's stomp and death as the public recordings on docs/quests/getting-ahead/README.md show them.
// Real packets, every plugin, the real combat, cache and map; the beast is ticked as World.process ticks an NPC.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OUTSIDE = [1212, 3648, 0];
const INSIDE = [1190, 10028, 0];
const STOMP = 8835, SWING = 2267, DEATH = 4929;
const DEATH_LINE = "So that's what's been stealing the livestock? No wonder Gordon wanted me to get its head...";
let core;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([OUTSIDE, INSIDE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** A player in the lair with the beast beside them; `roll` is Math.random's answer. */
async function fight(t, roll) {
  const f = h.actor(t, { stage: 10, at: OUTSIDE, done: [] });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE]) { skills.setMaxLevels(skill, 99); skills.setCurrentLevel(skill, 99, false); }
  await h.clickObject(f, core.ObjectIdentifiers.CAVE_55, [1211, 3646]);
  await h.choose(f, "Yes.");
  for (let i = 0; i < 6 && !f.player.getPrivateArea(); i++) h.tick(f);
  t.mock.method(Math, "random", () => roll);
  f.lair = f.player.getPrivateArea();
  f.beast = f.lair.getNpcs().find((npc) => npc.getId() === core.NpcIdentifiers.HEADLESS_BEAST_2);
  // What World.process does with a queued spawn.
  const queue = core.World.getAddNPCQueue();
  if (queue.includes(f.beast)) { queue.splice(queue.indexOf(f.beast), 1); core.World.getNpcs().add(f.beast); }
  f.npcs.push(f.beast);
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendSoundEffect", "sendAreaSound", "sendGraphic", "sendCameraShake", "sendCameraReset"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.sent.push([f.tick, name, ...args.map((arg) => arg?.id !== undefined ? [arg.id, arg.delay] : arg?.getX ? [arg.getX(), arg.getY()] : arg)]);
      return send(...args);
    };
  }
  f.beastAnimations = [];
  const animate = f.beast.performAnimation.bind(f.beast);
  f.beast.performAnimation = (animation) => { f.beastAnimations.push([f.tick, animation.getId()]); return animate(animation); };
  return f;
}

function tick(f) {
  h.tick(f);
  if (f.beast.isRegistered()) f.beast.process();
  f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
}

/** Ticks until the beast plays `animation` (at most 30); returns the tick. */
function until(f, animation) {
  for (let i = 0; i < 30; i++) {
    const found = f.beastAnimations.find(([, id]) => id === animation);
    if (found) return found[0];
    tick(f);
  }
  assert.fail(`no animation ${animation} in ${JSON.stringify(f.beastAnimations)}`);
}

const since = (f, from, names) => f.sent.filter(([at, name]) => at >= from && names.includes(name)).map(([at, ...rest]) => [at - from, ...rest]);

test("the stomp: its two sounds, then the rock, rumble and shake, and the landing", async (t) => {
  const f = await fight(t, 0);
  const from = until(f, STOMP);
  const hitpoints = f.player.getHitpoints();
  const [x, y, z] = INSIDE;
  for (let i = 0; i < 3; i++) tick(f);
  // Only the stomp: the beast's next attack would come four ticks after it.
  f.beast.getCombat().reset();
  for (let i = 0; i < 3; i++) tick(f);
  assert.equal(f.player.getHitpoints(), hitpoints, "not before it lands");
  assert.deepEqual(since(f, from, ["sendSoundEffect", "sendAreaSound", "sendGraphic", "sendCameraShake", "sendCameraReset"]).map((row) => row.slice(0, 5)), [
    [0, "sendSoundEffect", 2406, 1, 0], [0, "sendSoundEffect", 4460, 1, 46],
    [2, "sendGraphic", [317, 20], [x, y]],
    [2, "sendAreaSound", 4459, x, y],
    [2, "sendCameraShake", 0, 5], [2, "sendCameraShake", 1, 5], [2, "sendCameraShake", 2, 5],
    [2, "sendSoundEffect", 1678, 5, 0],
  ]);
  assert.deepEqual(f.sent.find(([, name]) => name === "sendAreaSound").slice(4), [y, z, 1, 155, 10]);
  while (f.tick < from + 7) tick(f);
  assert.deepEqual(since(f, from, ["sendCameraReset"]), [[7, "sendCameraReset"]]);
  assert.equal(f.player.getHitpoints(), hitpoints, "not with the end of the shake");
  tick(f);
  assert.equal(f.player.getHitpoints(), hitpoints - 12, "the tick after it");
});

test("with combat camera shakes off in All Settings the stomp shakes nothing, and all the rest of it stays", async (t) => {
  const f = await fight(t, 0);
  const from = until(f, STOMP);
  // "Toggle all combat camera shake effects".
  f.player.getPacketSender().sendVarbit(16106, 1);
  while (f.tick < from + 3) tick(f);
  assert.deepEqual(since(f, from, ["sendSoundEffect", "sendAreaSound", "sendGraphic", "sendCameraShake"]).map((row) => row.slice(0, 3)), [
    [0, "sendSoundEffect", 2406], [0, "sendSoundEffect", 4460],
    [2, "sendGraphic", [317, 20]], [2, "sendAreaSound", 4459], [2, "sendSoundEffect", 1678],
  ]);
});

for (const [name, step] of [["a tick before the shake ends", 6], ["on the tick the shake ends", 7]]) test(`a player who steps off the tile ${name} is not hurt`, async (t) => {
  const f = await fight(t, 0);
  const from = until(f, STOMP);
  while (f.tick < from + 3) tick(f);
  f.beast.getCombat().reset();
  const hitpoints = f.player.getHitpoints();
  while (f.tick < from + step - 1) tick(f);
  await h.dispatch(f, { type: "move", worldX: INSIDE[0] + 1, worldY: INSIDE[1], modifierFlags: 0, run: false });
  assert.deepEqual([f.tick - from, f.player.getLocation().getX()], [step, INSIDE[0] + 1], "the step's tick");
  for (let i = 0; i < 5; i++) tick(f);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [INSIDE[0] + 1, INSIDE[1]]);
  assert.equal(f.player.getHitpoints(), hitpoints);
});

test("a swing plays the swing's sound, not the stomp's", async (t) => {
  const f = await fight(t, 0.99);
  const from = until(f, SWING);
  assert.deepEqual(since(f, from, ["sendSoundEffect"]).filter(([, , sound]) => [2426, 2406, 4460].includes(sound)).map(([, , sound]) => sound), [2426]);
});

test("the death: its sound with the animation, the stage a tick later and the player's line one after that", async (t) => {
  const f = await fight(t, 0.99);
  for (let i = 0; i < 3; i++) tick(f);
  f.beast.getCombat().addDamage(f.player, 100);
  f.beast.setHitpoints(0);
  if (!f.beastAnimations.some(([, id]) => id === DEATH)) f.beast.appendDeath();
  const from = until(f, DEATH);
  assert.equal(h.stage(f), 12);
  assert.deepEqual(since(f, from, ["sendSoundEffect"]).filter(([, , sound]) => sound === 4457).map((row) => row.slice(0, 3)), [[0, "sendSoundEffect", 4457]]);
  while (f.tick < from + 1) h.tick(f);
  assert.equal(h.stage(f), 14);
  assert.equal(h.shown(f), null, "the line comes a tick after the stage");
  h.tick(f);
  assert.equal(h.shown(f)?.who, "PLAYER");
  assert.deepEqual(since(f, from, ["sendCameraReset"]).map(([at]) => at), [1]);
});

test("one who teleports out between the kill and the line keeps the stage and says nothing", async (t) => {
  const f = await fight(t, 0.99);
  for (let i = 0; i < 3; i++) tick(f);
  f.beast.getCombat().addDamage(f.player, 100);
  f.beast.setHitpoints(0);
  if (!f.beastAnimations.some(([, id]) => id === DEATH)) f.beast.appendDeath();
  const from = until(f, DEATH);
  while (f.tick < from + 1) h.tick(f);
  f.player.moveTo(new core.Location(1248, 3684, 0));
  for (let i = 0; i < 4; i++) { h.tick(f); assert.equal(h.shown(f), null); }
  assert.equal(h.stage(f), 14);
});

test("the kill ends a falling rock: no damage, and the shake stops", async (t) => {
  const f = await fight(t, 0);
  const from = until(f, STOMP);
  while (f.tick < from + 3) tick(f);
  const hitpoints = f.player.getHitpoints();
  f.beast.getCombat().addDamage(f.player, 100);
  f.beast.setHitpoints(0);
  if (!f.beastAnimations.some(([, id]) => id === DEATH)) f.beast.appendDeath();
  const died = until(f, DEATH);
  for (let i = 0; i < 10; i++) h.tick(f);
  assert.equal(f.player.getHitpoints(), hitpoints);
  assert.deepEqual(since(f, died, ["sendCameraReset"]).map(([at]) => at), [1]);
});

for (const [name, leave, after = 3] of [
  ["the player teleports out", (f) => f.player.moveTo(new core.Location(1248, 3684, 0))],
  ["the player teleports out as the shake ends", (f) => f.player.moveTo(new core.Location(1248, 3684, 0)), 7],
  ["the beast leaves the world", (f) => core.World.getNpcs().remove(f.beast)],
]) {
  test(`mid-stomp, ${name}: no damage, and the shake stops`, async (t) => {
    const f = await fight(t, 0);
    const from = until(f, STOMP);
    while (f.tick < from + 3) tick(f);
    f.beast.getCombat().reset();
    while (f.tick < from + after) tick(f);
    const hitpoints = f.player.getHitpoints();
    leave(f);
    for (let i = 0; i < 8; i++) h.tick(f);
    assert.equal(f.player.getHitpoints(), hitpoints);
    assert.equal(since(f, from, ["sendCameraReset"]).length, 1);
  });
}

// Run after `yarn build`: node --test tests/at-first-light-stale-lines.test.cjs
// At First Light's stale lines: a line, a box, a menu, a pause or a delayed step still open or running when something takes the
// player out of it. Continued, chosen or waited out, it moves no stage, takes and gives nothing and says nothing more.
// Ours: no public recording shows it. The first tests walk through every line and every option of every talk of the quest;
// at-first-light-displaced.test.cjs has another chatbox over them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");

const {
  h, setup, click, slotOf, progress, closed, sendVars, begin, answer, chat, TALKS, OTHERS, walkThrough, nothingMore,
  FOX, ATZA, LEAFY, PILE, HAMMER, SMOOTH, LUMBRIDGE, VARS, ASKED, BUILT,
} = require("./helpers/at-first-light.cjs");

const RUNES = [556, 557, 554, 563], TABLET = 8007;
let varrock;

before(async () => {
  await setup();
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === "Varrock Teleport") varrock = child;
});
after(() => h.teardown());

for (const [name, talk] of Object.entries(TALKS)) test(`moved away, no line or option goes on: ${name}`, async () => {
  const count = await walkThrough(talk, async (f, option) => {
    const was = progress(f), said = f.said.length;
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    await answer(f, option);
    await nothingMore(f, was, said);
  });
  assert.ok(count > 0, "the talk opens");
});

for (const name of ["Apatura, first", "Verity, first", "Wolf, first", "Fox's poultice", "Atza, first", "Atza's pile", "the bed repaired", "Apatura, the end"]) {
  test(`carried off by a forced movement that has not landed, no line or option goes on: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length;
      const { ForceMovement, Location } = h.core;
      const at = f.player.getLocation().clone();
      f.player.setForceMovement(new ForceMovement(at, new Location(0, 2), 0, 60, 0, 819));
      await answer(f, option);
      f.player.setForceMovement(null);
      await nothingMore(f, was, said);
    });
  });
}

// ------------------------------------------------------------------ the delayed steps

const send = (f, packet) => f.connection.dispatch([packet]);
const button = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
const WAYS = {
  "a step": (f) => {
    const at = f.player.getLocation(), next = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => new h.core.Location(at.getX() + x, at.getY() + y, at.getZ()))
      .find((tile) => h.core.RegionManager.canMovestart(at, tile, 1, 1, null));
    return send(f, { type: "move", worldX: next.getX(), worldY: next.getY(), modifierFlags: 0, run: false });
  },
  "a teleport spell": (f) => send(f, button(218, varrock, { option: "Cast" })),
  "a teleport tablet": (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: slotOf(f, TABLET), widgetId: 149 << 16, option: "Break" }),
  "a real death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a move": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
  "a logout": (f) => f.player.onLogout(),
  "a forced movement": (f) => f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819)),
  "the bank": (f) => f.player.getBank(0).open(),
  ...Object.fromEntries(Object.entries(OTHERS).map(([kind, [, open]]) => [kind, (f) => open(f.player)])),
};
/** The steps that come ticks after their click: the pick of a leaf, and Atza's first line at the pile. */
const STEPS = {
  "the pick": { npc: FOX, at: [1618, 2978, 0], stage: 5, start: click(LEAFY), done: (f) => f.player.getInventory().getAmount(SMOOTH) === 1 },
  "the pile": { npc: ATZA, at: [1697, 3062, 0], stage: 8, vars: ASKED, items: [HAMMER], start: click(PILE), done: (f) => /^So anyway/.test(h.shown(f)?.text ?? "") },
};
for (const [name, step] of Object.entries(STEPS)) for (const [way, leave] of Object.entries(WAYS)) test(`${name} is over on ${way}, and can be done again`, async (t) => {
  const f = h.actor(t, { done: ["children_of_the_sun", "eagles_peak"], at: step.at, stage: step.stage, items: step.items ?? [],
    attributes: { "at-first-light:stage-version": 1, [VARS]: step.vars ?? 0 } });
  sendVars(f, step.vars);
  for (const id of [...RUNES, TABLET]) f.player.getInventory().add(new h.core.Item(id, id === TABLET ? 1 : 100), false);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99).setCurrentLevel(h.core.Skill.MAGIC, 99, false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  h.tick(f);
  const [id, [x, y]] = name === "the pick" ? LEAFY : PILE;
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  for (let i = 0; i < 6 && !f.animations.length; i++) h.tick(f);
  assert.equal(f.animations.length, 1, "it has begun");
  await leave(f);
  if (way === "a step") h.tick(f), assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], step.at.slice(0, 2));
  h.ticks(f, way === "a logout" ? 4 : 20);
  assert.equal(step.done(f), false);
  assert.ok(!f.said.some(({ text }) => /smooth leaf|So anyway/.test(text)));
  if (way === "the bank") assert.equal(f.player.getInterfaceId(), 12, "the bank stays open");
  if (OTHERS[way]) assert.equal(chat(f), OTHERS[way][0], "what was opened stays");
  f.player.setForceMovement(null);
  if (["a real death", "a logout"].includes(way)) return;
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(...step.at));
  h.ticks(f, 2);
  await step.start(f);
  for (let i = 0; i < 8 && !step.done(f); i++) h.tick(f);
  assert.equal(step.done(f), true);
});

const CHANGED = {
  "the hammer dropped": (f) => send(f, { type: "inventory_action", itemId: HAMMER, slot: slotOf(f, HAMMER), widgetId: 149 << 16, option: "Drop" }),
  "the pile already built": (f) => f.player.setAttribute(VARS, BUILT),
  "the fur already given": (f) => h.quest("at_first_light").setStage(f.player, 9),
};
for (const [name, change] of Object.entries(CHANGED)) test(`the pile's talk does not begin with ${name} since the click`, async (t) => {
  const f = await begin({ ...TALKS["Atza's pile"], start: async () => {} });
  t.after(() => f.leave());
  const [id, [x, y]] = PILE;
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  for (let i = 0; i < 6 && !f.animations.length; i++) h.tick(f);
  assert.equal(f.animations.length, 1, "it has begun");
  await change(f);
  f.connection.processTurnPackets();
  if (name === "the hammer dropped") assert.equal(slotOf(f, HAMMER), -1);
  const was = progress(f);
  h.ticks(f, 10);
  assert.deepEqual(progress(f), was);
  assert.equal(f.animations.filter(({ id: animation }) => animation === 3676).length, 1);
  assert.deepEqual(f.said, []);
  closed(f);
});

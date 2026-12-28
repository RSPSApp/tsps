// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-edges.test.cjs
//
// Work of In Aid of the Myreque that something cuts short without taking the player away: the route map closed on the way, a
// boost that runs out under the pickaxe or the spell, a walk away from the completion scroll. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, at, tileOf, varbit, held, send, widget, spellWidget, answer, logout, each, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
const { TALKS, open, goOn } = require("./helpers/in-aid-of-the-myreque-talks.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const said = (f) => f.messages.map((message) => message.text ?? message);
const level = (f, skill, base, current) => f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], base, false).setCurrentLevel(h.core.Skill[skill], current, false);
const xp = (f, skill) => f.player.getSkillManager().getExperience(h.core.Skill[skill]);
/** The Potions plugin's own decay, a minute after the last, on this tick. */
function boostEnds(f, skill, left) {
  f.player.setAttribute("potions:drain-timer", 25); f.player.setAttribute("potions:boost-cycle", 1);
  h.PM.emitCustomEvent("stats:restore-timer-sent", { player: f.player });
  h.PM.emitPlayerProcess({ player: f.player });
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill[skill]), left);
}

const MAP = 53, IN_COPY = 6400;
async function mapFor(t) {
  const f = await open(t, TALKS["Ivan ready"]);
  for (let i = 0; i < 12 && f.player.getInterfaceId() !== MAP; i++) await send(f, answer(f));
  assert.equal(f.player.getInterfaceId(), MAP);
  return f;
}
async function setOff(f) {
  await send(f, widget(MAP, 23));
  await send(f, widget(MAP, 38));
  assert.ok(said(f).at(-1).startsWith("You decide to take the route"), said(f).join("|"));
}

test("route map: closed on the way, the trip is off, and a map opened again waits for its own", async () => {
  for (let wait = 0; wait < 6; wait++) await each(async (t) => {
    const f = await mapFor(t), before = at(f);
    await setOff(f);
    h.ticks(f, wait);
    await send(f, { type: "interface_close" });
    assert.equal(f.player.getInterfaceId(), -1);
    // Asked again at once, by the same talk.
    await h.talk(f, f.talker);
    for (let i = 0; i < 12 && f.player.getInterfaceId() !== MAP && h.shown(f); i++) await send(f, answer(f));
    assert.equal(f.player.getInterfaceId(), MAP, "open again");
    h.ticks(f, 8);
    assert.deepEqual([at(f), f.player.getInterfaceId()], [before, MAP], `closed after ${wait}`);
    await setOff(f);
    h.ticks(f, 8);
    assert.ok(at(f)[0] >= IN_COPY, `on the way: ${at(f)}`);
  });
});

test("route map: a logout on the way leaves nothing of the trip", async (t) => {
  const f = await mapFor(t);
  await setOff(f);
  h.ticks(f, 2);
  logout(f);
  f.player.setRegistered(false);
  f.player.setInterfaceId(-1);
  h.ticks(f, 1);
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const before = at(f);
  await h.talk(f, f.talker);
  for (let i = 0; i < 12 && f.player.getInterfaceId() !== MAP && h.shown(f); i++) await send(f, answer(f));
  h.ticks(f, 8);
  assert.deepEqual(at(f), before);
  await setOff(f);
  h.ticks(f, 8);
  assert.ok(at(f)[0] >= IN_COPY, "a new trip goes");
});

/** The rubble's pickaxe work: [the player, the click, what shows a step of it, its ticks]. */
const DIGS = {
  "the collapsed wall": [{ stage: STAGE.WALL_CLIMBED, at: [3490, 3231, 0] }, (f) => {
    const slot = slotOf(f, I.RUNE_PICKAXE), [x, y] = tileOf(12738, [3490, 3231, 0]);
    return send(f, { type: "item_on_object", itemId: I.RUNE_PICKAXE, slot, widgetId: 149 << 16, objectId: 12738, x, y });
  }, (f) => varbit(f, VARBIT.INN_WALL)],
  "the cellar's rubble": [{ stage: 100, at: [3490, 3231, 0], vars: { [VARBIT.INN_WALL]: 1, [VARBIT.INN_TRAPDOOR]: 1, [VARBIT.INN_RUBBLE]: 14 } }, async (f) => {
    const heap = () => f.player.getPrivateArea?.()?.getObjects?.().find((object) => object.getId() >= 12812 && object.getId() <= 12815);
    if (!heap()) {
      await send(f, { type: "object_option", id: 12743, x: 3490, y: 3232, clickType: 1 });
      for (let i = 0; i < 6 && !heap(); i++) h.tick(f);
      const tile = heap().getLocation();
      f.player.moveTo(new h.core.Location(tile.getX() - 1, tile.getY(), tile.getZ()));
      h.tick(f);
    }
    const tile = heap().getLocation();
    await send(f, { type: "object_option", id: heap().getId(), x: tile.getX(), y: tile.getY(), clickType: 1 });
  }, (f) => xp(f, "MINING")],
};
for (const [name, [config, click, steps]] of Object.entries(DIGS)) test(`${name}: a Mining boost that runs out stops the pickaxe with nothing done, and boosted again it goes on`, async () => {
  let stopped = 0;
  for (let wait = 1; wait < 9; wait++) await each(async (t) => {
    const f = actor(t, { ...config, items: [I.RUNE_PICKAXE] });
    level(f, "MINING", 40, 41);
    f.animations.length = 0;
    await click(f);
    for (let i = 0; i < 8 && !f.animations.length; i++) h.tick(f);
    assert.ok(f.animations.length, `no swing: ${said(f).join("|")}`);
    h.ticks(f, wait);
    const before = steps(f);
    if ([-1, h.core.Animation.DEFAULT_RESET_ANIMATION?.getId()].includes(f.animations.at(-1).id)) return; // the work was done by then
    boostEnds(f, "MINING", 40);
    const swings = f.animations.length;
    h.ticks(f, 12);
    assert.equal(steps(f), before, `after ${wait}`);
    assert.deepEqual(f.animations.slice(swings).map(({ id }) => id), [-1], `after ${wait}: the pickaxe is put away`);
    assert.equal(said(f).filter((text) => /Mining level to use/.test(text)).length, 1);
    stopped++;
    level(f, "MINING", 40, 41);
    await click(f);
    h.ticks(f, 12);
    assert.notEqual(steps(f), before, "again");
  });
  assert.ok(stopped > 0);
});

test("Lvl-1 Enchant: a Magic boost that runs out before the ninth tick leaves the rod, the runes and the stage as they were", async () => {
  const cast = (f) => send(f, { type: "widget_target", sourceWidgetId: spellWidget("lvl-1 enchant"), sourceSlot: -1, sourceItemId: -1,
    targetWidgetId: 149 << 16, targetSlot: slotOf(f, I.SILVTHRILL_ROD_2), targetItemId: I.SILVTHRILL_ROD_2 });
  const state = (f) => [h.stage(f), held(f, I.SILVTHRILL_ROD_2), held(f, I.SILVTHRILL_ROD_3), held(f, I.COSMIC_RUNE), xp(f, "MAGIC")];
  for (let wait = 0; wait < 9; wait++) await each(async (t) => {
    const f = actor(t, { stage: STAGE.ROD_MADE, at: [3493, 9630, 0], items: [I.SILVTHRILL_ROD_2, I.WATER_RUNE, I.COSMIC_RUNE] });
    level(f, "MAGIC", 6, 7);
    const before = state(f);
    await cast(f);
    assert.equal(h.stage(f), STAGE.ROD_ENCHANTED, "with the cast (t4563)");
    h.ticks(f, wait);
    boostEnds(f, "MAGIC", 6);
    h.ticks(f, 12);
    assert.deepEqual(state(f), before, `after ${wait}`);
    assert.equal(varbit(f, 12393), 0);
    level(f, "MAGIC", 6, 7);
    await cast(f);
    h.ticks(f, 12);
    assert.deepEqual(state(f).slice(0, 4), [STAGE.ROD_ENCHANTED, 0, 1, 0], "boosted again");
  });
});

/** The completion scroll on screen, Veliaf beside the player. */
async function scroll(t) {
  const f = await open(t, TALKS["the Rod of Ivandis"]);
  while (await goOn(f, []));
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), f.player.getInterfaceId()], [STAGE.COMPLETE, 153]);
  return f;
}
const DARKNESS = "So what now?";
test("the completion scroll: closed, Veliaf goes on; walked away from, he does not (docs/quest-completion.md)", async () => {
  const closes = { button: (f) => send(f, widget(153, 16)), Escape: (f) => send(f, { type: "interface_close" }) };
  for (const [name, close] of Object.entries(closes)) await each(async (t) => {
    const f = await scroll(t);
    await close(f);
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, DARKNESS, name);
  });
  const leaves = {
    "a walk": (f) => send(f, { type: "move", worldX: at(f)[0] - 3, worldY: at(f)[1], modifierFlags: 0 }),
    "a move": (f) => { f.player.moveTo(new h.core.Location(3222, 3218, 0)); },
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };
  for (const [name, leave] of Object.entries(leaves)) await each(async (t) => {
    const f = await scroll(t), before = f.said.length;
    await leave(f);
    h.ticks(f, 14);
    if (name === "a walk") assert.equal(f.player.getInterfaceId(), -1, "the walk closed it");
    assert.deepEqual(f.said.slice(before).map(({ text }) => text), [], name);
    await send(f, { type: "interface_close" });
    h.ticks(f, 2);
    assert.equal(h.shown(f), null, name);
  });
});

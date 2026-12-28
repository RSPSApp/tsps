// Run after `yarn build`: node --test tests/one-small-favour-scenes.test.cjs
// One Small Favour's held scenes, on the quest capture harness: the sculpture's camera, both casts of the animate rock scroll
// and the landing lights' switch, as the public recordings play them (docs/quests/one-small-favour/README.md), and each left
// on every one of its ticks in every way a player can: real packets for a step, a far walk, a teleport spell, a broken tablet,
// Escape, the run orb, an emote and a side tab, a real death, a logout, and being moved by something else.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, HERE, N, answerPrompt, shove, OVER, LONE_BOXES } = require("./one-small-favour-harness.cjs");

const PASSAGE = [2607, 9832, 0], TRIGGER = [2608, 9834, 0], NEAR = [2620, 9833, 0], CAST_TILE = [2616, 9835, 0];
const PILE = 1363, BIRTH = 1364, SLAGILITH = 1362, PETRA = 1360, SCROLL = 4428, TABLET = 8007;
const RUNES = [556, 557, 554, 563];
const MULTI = "one-small-favour:multi", PETRA_CAMERA = 1 << 18, ALL_LIGHTS = 1 << 25, LIGHTS_FIXED = 0x1fffe;
const RUN = 173, HINT = "sendEntityHint";
let varrock, pilot;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // its save is shared with the files run beside this
  await h.setup([[2616, 9835], HERE, [3213, 3424]]);
  pilot = h.spawn({ npcs: [] }, N.GNORMADIUM, [HERE[0] + 1, HERE[1], 0]);
  h.spawn({ npcs: [] }, PILE, [2620, 9836, 0]);
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === "Varrock Teleport") varrock = child;
});
after(() => h.teardown());

const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const npcs = (id) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.isRegistered?.() !== false);
const pile = () => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === PILE || npc?.getRealId?.() === PILE);
const multi = (f) => Number(f.player.getAttribute(MULTI)) || 0;
const held = (f) => f.player.getMovementQueue().isMovementBlocked?.() ?? f.player.getMovementQueue().blockMovement === true;

const SENT = ["sendCameraLookAt", "sendCameraMoveTo", "sendCameraReset", "sendJingle", "sendSong", "sendSound", "sendSoundEffect", "sendAreaSound", "sendGraphic", HINT];
function player(t, { stage, tile, items = [], multi: bits = 0 }) {
  const f = h.actor(t, { stage, at: tile, items: [...items, ...RUNES, TABLET], attributes: { "one-small-favour:save-version": 3, [MULTI]: bits } });
  for (const id of RUNES) f.player.getInventory().add(new h.core.Item(id, 100), false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99).setCurrentLevel(h.core.Skill.MAGIC, 99, false);
  const sender = f.player.getPacketSender();
  f.sent = [];
  for (const name of SENT) {
    const original = sender[name];
    if (typeof original !== "function") continue;
    sender[name] = function (...args) { f.sent.push([f.tick, name, args]); return original.apply(this, args); };
  }
  h.tick(f);
  return f;
}
const send = (f, packet) => f.connection.dispatch([packet]);
const walk = (f, [x, y]) => send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const read = (f) => send(f, { type: "inventory_action", itemId: SCROLL, slot: slotOf(f, SCROLL), widgetId: 149 << 16, option: "Read" });
const names = (f, name) => f.sent.filter(([, sent]) => sent === name);

const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === 12393).map(({ tick, args }) => [tick, args[1]]);

// ------------------------------------------------------------------ as recorded

test("the sculpture's camera starts a tick after 2608,9834 and not before it, and plays once (fc1f7ab9 t2774-t2788)", async (t) => {
  const f = player(t, { stage: 95, tile: [2608, 9826, 0] });
  for (const y of [9828, 9830, 9832]) {
    f.player.setLocation(new h.core.Location(y === 9828 ? 2608 : 2607, y, 0));
    h.ticks(f, 2);
    assert.deepEqual(names(f, "sendCameraLookAt"), [], `nothing at y ${y}`);
  }
  await walk(f, [2610, 9834]);
  while (at(f)[1] !== 9834 && f.tick < 40) h.tick(f);
  const arrived = f.tick;
  h.ticks(f, 2);
  const start = names(f, "sendJingle")[0]?.[0];
  assert.equal(start - arrived, 1, "a tick after the arrival");
  assert.deepEqual(names(f, "sendJingle").map(([, , args]) => args[0]), [146]);
  assert.deepEqual(names(f, "sendSong").filter(([tick]) => tick === start).map(([, , args]) => args[0]), [147]);
  h.ticks(f, 12);
  const look = names(f, "sendCameraLookAt").map(([tick, , [x, y, height, { rate, rate2 }]]) => [tick - start, x, y, height, rate, rate2]);
  assert.deepEqual(look, [[0, 2615, 9835, 150, 100, 100], [1, 2623, 9835, 150, 20, 2], [3, 2623, 9837, 150, 3, 3], [5, 2623, 9838, 150, 4, 4]]);
  assert.deepEqual(names(f, "sendCameraReset").map(([tick]) => tick - start), [9]);
  assert.deepEqual(busy(f), [[start + 1, 1], [start + 9, 0]]);
  assert.equal(multi(f), PETRA_CAMERA);
  assert.equal(held(f), false);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [2610, 9834, 0], "the walk goes on with no new click (a21ec6db t7790)");
  f.sent.length = 0;
  h.ticks(f, 4);
  assert.deepEqual(names(f, "sendJingle"), [], "once");
});

test("the first cast: the walk, the misfire's two lines with no continue, the pile awake, then the Slagilith (c5626bac t21-t38)", async (t) => {
  const f = player(t, { stage: 145, tile: NEAR, items: [SCROLL] });
  await read(f);
  let cast = null, awake = null, risen = null;
  for (let i = 0; i < 20 && !risen; i++) {
    h.tick(f);
    if (cast === null && h.stage(f) === 150) cast = f.tick;
    if (awake === null && pile().getNpcTransformationId?.() === BIRTH) awake = f.tick;
    if (npcs(SLAGILITH).length) risen = f.tick;
  }
  assert.deepEqual(at(f), CAST_TILE);
  assert.deepEqual([awake - cast, risen - cast], [3, 5]);
  assert.deepEqual(f.said.map(({ tick, text }) => [tick - cast, text]), []);
  assert.deepEqual(f.messages.filter(({ text }) => /prepare to cast/.test(text)).length, 1);
  assert.deepEqual(names(f, "sendAreaSound").map(([tick, , args]) => [tick - cast, args[0], args[4], args[5], args[6]]), [[0, 1724, 1, 86, 10]]);
  assert.equal(names(f, HINT).length, 1);
  assert.deepEqual([held(f), f.player.getPacketSender().getChatboxGroupId()], [false, -1]);
  h.core.World.getNpcs().remove(npcs(SLAGILITH)[0]);
  h.ticks(f, 8);
  assert.equal(pile().isVisible(), true, "the pile is back");
});

/** The ticks from the click to the cast, and from the player's last step to it. */
async function castTicks(f) {
  const [from, clicked] = [at(f), f.tick + 1]; // the click is taken up in the next tick
  await read(f);
  let stepped = null;
  for (let i = 0, was = from; i < 25 && !f.messages.some(({ text }) => /prepare to cast/.test(text)); i++) {
    h.tick(f);
    if (String(at(f)) !== String(was)) { was = at(f); stepped = f.tick; }
  }
  return [f.tick - clicked, stepped === null ? null : f.tick - stepped];
}
test("the cast comes three ticks after the last step, or two after the click of a player already there (c5626bac t25-t28, t193-t196, 7f3bb30e t3912-t3914, t3977-t3980)", async (t) => {
  assert.equal((await castTicks(player(t, { stage: 152, tile: NEAR, items: [SCROLL] })))[1], 3);
  assert.equal((await castTicks(player(t, { stage: 152, tile: [2617, 9835, 0], items: [SCROLL] })))[1], 3);
  assert.deepEqual(await castTicks(player(t, { stage: 152, tile: CAST_TILE, items: [SCROLL] })), [2, null]);
});

/** Petra out and talking, after the second cast. */
async function petraOut(t) {
  const f = player(t, { stage: 152, tile: NEAR, items: [SCROLL] });
  await read(f);
  for (let i = 0; i < 25 && !h.shown(f); i++) {
    h.tick(f);
    if (f.cast === undefined && h.stage(f) === 155) f.cast = f.tick;
    if (f.out === undefined && npcs(PETRA).length) f.out = f.tick;
  }
  assert.match(h.shown(f).text, /^Oh thank goodness you released me/);
  return f;
}
test("the second cast is heard by the caster alone; Petra is out four ticks on, wanders, and goes with the last line (c5626bac t196-t241)", async (t) => {
  const f = await petraOut(t);
  assert.equal(f.out - f.cast, 4);
  assert.deepEqual(names(f, "sendSoundEffect").filter(([, , args]) => args[0] === 1724).map(([, , args]) => args[1]), [4]);
  assert.deepEqual(names(f, "sendAreaSound"), []);
  assert.deepEqual(names(f, "sendGraphic").map(([tick, , [graphic, tile]]) => [tick - f.cast, graphic.id, graphic.delay, graphic.height, tile.getX(), tile.getY()]),
    [[0, 160, 96, 144, 2621, 9835]], "the impact on the wall");
  assert.deepEqual([held(f), npcs(PETRA)[0].getWanderRadius?.() ?? 5], [false, 5]);
  const said = [];
  for (let i = 0; i < 40 && h.shown(f); i++) {
    said.push([h.shown(f).text.slice(0, 24), h.stage(f)]);
    await h.continueLine(f);
  }
  assert.deepEqual(said, [["Oh thank goodness you re", 155], ["Oh, not so long...I don'", 155], ["I mean...that is... I'm ", 155], ["Well, at least I'm ok...", 155],
    ["Well, actually, I think ", 155], ["Oh, right, yes, well I g", 155], ["No problem...I'll probab", 160]]);
  assert.deepEqual([npcs(PETRA).length, h.stage(f)], [0, 160]);
});

test("Petra stays when her talk is left: the scroll only says the player is too busy, and Talk-to has the talk again (7f3bb30e t3984-t4022)", async (t) => {
  const f = await petraOut(t);
  await read(f);
  h.ticks(f, 3);
  assert.equal(f.messages.at(-1).text, "You're a little too busy fighting to cast that right now.");
  assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId(), h.stage(f), npcs(PETRA).length], [null, -1, 155, 1]);
  await walk(f, [2617, 9834]);
  h.ticks(f, 3);
  assert.notDeepEqual(at(f), CAST_TILE, "free to walk");
  await h.talk(f, npcs(PETRA)[0]);
  assert.match(h.shown(f).text, /^Oh thank goodness you released me/);
  for (let i = 0; i < 40 && h.shown(f); i++) await h.continueLine(f);
  assert.deepEqual([h.stage(f), npcs(PETRA).length], [160, 0]);
});

test("Petra goes when only the player's last line is left, and with a logout", async (t) => {
  const f = await petraOut(t);
  for (let i = 0; i < 6; i++) await h.continueLine(f);
  assert.deepEqual([h.stage(f), npcs(PETRA).length], [160, 1]);
  await send(f, { type: "interface_close" });
  h.ticks(f, 6);
  assert.equal(npcs(PETRA).length, 0);
  const g = await petraOut(t);
  h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  assert.equal(npcs(PETRA).length, 0);
});

test("with the Slagilith up the scroll says the player is too busy, and no second one rises", async (t) => {
  const f = player(t, { stage: 145, tile: CAST_TILE, items: [SCROLL] });
  await read(f);
  h.ticks(f, 9);
  assert.equal(npcs(SLAGILITH).length, 1);
  await read(f);
  h.ticks(f, 9);
  assert.equal(f.messages.at(-1).text, "You're a little too busy fighting to cast that right now.");
  assert.equal(npcs(SLAGILITH).length, 1);
  h.core.World.getNpcs().remove(npcs(SLAGILITH)[0]);
});

/** Gnormadium's switch line, open. */
async function toSwitch(f) {
  await h.talk(f, pilot);
  await h.continueLine(f);
  await h.choose(f, "I've fixed all the lights!");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Hmm\. That seems a tad unlikely/);
}

test("the switch: 130 on the continue, ten ticks of camera behind a closed chat, reset with the last line", async (t) => {
  const f = player(t, { stage: 125, tile: HERE, multi: LIGHTS_FIXED });
  await toSwitch(f);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), multi(f) & ALL_LIGHTS], [130, ALL_LIGHTS]);
  let closed = 0;
  while (!h.shown(f) && closed < 20) { closed++; h.tick(f); assert.equal(held(f), true); }
  assert.ok(closed >= 9 && closed <= 10, `${closed} ticks`);
  assert.equal(names(f, "sendCameraMoveTo").length, 4);
  assert.match(h.shown(f).text, /^I don't believe it/);
  await h.continueLine(f);
  assert.equal(names(f, "sendCameraReset").length, 0);
  assert.match(h.shown(f).text, /^I know one Ogre/);
  await h.continueLine(f);
  h.tick(f);
  assert.deepEqual([names(f, "sendCameraReset").length, held(f)], [1, false]);
});

// ------------------------------------------------------------------ left early

const button = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
/** The clicks a held scene ignores: it plays on to its end. */
const IGNORED = {
  "a step": (f) => walk(f, [at(f)[0] - 1, at(f)[1]]),
  "a far walk": (f) => walk(f, [at(f)[0] - 6, at(f)[1]]),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: RUN, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, button(216, 2, { slot: 0 })),
  "a side tab": (f) => send(f, button(399, 7, { slot: 0 })),
  "a teleport tablet": (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: slotOf(f, TABLET), widgetId: 149 << 16, option: "Break" }),
  "a teleport spell": (f) => send(f, button(218, varrock, { option: "Cast" })),
};
/** What takes the player out of it: the scene ends there. */
const TAKEN = {
  "a teleport already on its way": (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3213, 3424, 0), h.core.TeleportType.NORMAL, false),
  "a real death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  "a forced move": (f) => shove(f),
  "being moved": (f) => f.player.moveTo(new h.core.Location(...HERE.with(0, HERE[0] + 9))),
};

/** The scenes: how each starts, whether it has begun and is done, and what must hold however it was left. */
const SCENES = {
  "the sculpture": {
    actor: { stage: 95, tile: PASSAGE }, start: (f) => walk(f, TRIGGER), begun: (f) => names(f, "sendJingle").length > 0,
    done: (f) => multi(f) === PETRA_CAMERA,
    sound: (f) => assert.equal(names(f, "sendCameraReset").length >= (names(f, "sendCameraLookAt").length ? 1 : 0), true, "the camera is the player's again"),
  },
  "the first cast": {
    actor: { stage: 145, tile: NEAR, items: [SCROLL] }, start: read, begun: (f) => f.steps > 0, // the click is taken up in the next tick
    done: (f) => h.stage(f) === 150 && names(f, HINT).length === 1,
    sound: () => { assert.equal(pile().getId(), PILE, "the pile sleeps"); assert.equal(pile().isVisible(), true, "and stands there"); },
  },
  "the second cast": {
    actor: { stage: 152, tile: NEAR, items: [SCROLL] }, start: read, begun: (f) => f.steps > 0,
    done: (f) => h.stage(f) === 155 && npcs(PETRA).length === 1,
    sound: () => assert.equal(npcs(PETRA).length, 0, "Petra never came out"),
  },
  "the switch": {
    actor: { stage: 125, tile: HERE, multi: LIGHTS_FIXED }, start: async (f) => { await toSwitch(f); await h.continueLine(f); }, begun: () => true,
    done: (f) => h.stage(f) === 130 && names(f, "sendCameraReset").length >= 1,
    sound: (f) => { assert.equal(h.stage(f), 130, "the lights stay on"); assert.ok(names(f, "sendCameraReset").length >= 1, "the camera is the player's again"); },
  },
};
const ELSE = "Something else altogether.";
/** Another feature's own chat, with no owner. */
const OTHERS = {
  "a dialogue": (p) => p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE))),
  "a lone message box": (p) => h.core.StatementDialogue.send(p, ELSE),
  "a lone item box": (p) => h.core.ItemStatementDialogue.send(p, TABLET, ELSE),
  "a menu": (p) => h.PM.createApi("FavourOtherMenu").sendMultiChatboxPrompt(p, ELSE, "One", () => {}, "Two", () => {}),
};
const GROUP = { "a dialogue": 229, "a lone message box": 229, "a lone item box": 193, "a menu": 219 };
/** A tick of the scene, or the line it has up continued. */
const step = async (f) => { f.steps++; await (h.shown(f) ? h.continueLine(f) : h.tick(f)); };
/** The slots are free again once the world has sent the removals, which this harness does not. */
const clear = () => { for (const npc of [...npcs(SLAGILITH), ...npcs(PETRA)]) h.PM.removeNpc(npc); h.core.World.getNpcs().releaseHeldSlots(); };
/** The scene played `ticks` steps in; `leave` takes the player out of the world. */
async function into(scene, ticks) {
  const over = [], f = player({ after: (leave) => over.push(leave) }, scene.actor);
  f.leave = () => { clear(); over[0](); };
  f.steps = 0;
  await scene.start(f);
  for (let i = 0; i < ticks; i++) await step(f);
  return f;
}
const seen = (f) => [at(f), h.shown(f)?.text ?? null];

/** Each scene as it goes with nobody touching it: [where the player is, what is said] by step, and the steps it has the player for. */
const RUNS = new Map();
async function runOf(name) {
  if (RUNS.has(name)) return RUNS.get(name);
  const scene = SCENES[name], f = await into(scene, 0), trace = [seen(f)];
  let from = scene.begun(f) ? 0 : null, until = null;
  for (let i = 1; i < 30 && until === null; i++) {
    await step(f);
    trace.push(seen(f));
    if (from === null && scene.begun(f)) from = i;
    if (from !== null && scene.done(f)) until = i;
  }
  assert.ok(from !== null && until !== null && until - from >= 8, `${name}: ${from} to ${until}`);
  f.leave();
  const run = { trace, on: Array.from({ length: until - from }, (_, i) => from + i) };
  RUNS.set(name, run);
  return run;
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}: busy through the hold, cleared on exit and silent on logout`, async () => {
    const { on } = await runOf(name);
    for (const exit of ["finish", "move", "logout"]) {
      const f = await into(scene, on[1]);
      assert.deepEqual(busy(f).map(([, value]) => value), [1]);
      if (exit === "finish") {
        for (let i = 0; i < 30 && !scene.done(f); i++) await step(f);
        assert.ok(scene.done(f));
      } else if (exit === "move") await TAKEN["being moved"](f);
      else {
        // Other plugins reset this shared varbit on logout. Compare the same logout outside a scene.
        const control = await into({ actor: scene.actor, start() {} }, 0);
        control.leave();
        f.leave();
        assert.deepEqual(busy(f).slice(1).map(([, value]) => value), busy(control).map(([, value]) => value));
        continue;
      }
      h.ticks(f, 2);
      assert.deepEqual(busy(f).map(([, value]) => value), [1, 0], exit);
      f.leave();
    }
  });
  for (const kind of ["amount", "name"]) test(`${name}: ${kind} prompt answered in the same turn ends the scene`, async () => {
    const { on } = await runOf(name);
    const f = await into(scene, on[1]), was = h.stage(f), said = f.said.length;
    await answerPrompt(f, kind);
    assert.equal(held(f), false);
    if (name === "the sculpture") assert.equal(names(f, "sendCameraReset").length, 1);
    h.ticks(f, 22);
    assert.deepEqual([held(f), h.stage(f), f.said.length, npcs(SLAGILITH).length, npcs(PETRA).length], [false, was, said, 0, 0]);
    scene.sound(f);
    f.leave();
  });
  for (const [way, act] of Object.entries(IGNORED)) test(`${name}: ${way} on any tick is ignored, and the scene plays on`, async () => {
    const { trace, on } = await runOf(name);
    for (const tick of on.slice(0, -1)) { // a click in the last tick is taken up after the scene
      const f = await into(scene, tick);
      assert.deepEqual(seen(f), trace[tick], `tick ${tick}`);
      await act(f);
      for (let next = tick + 1; !scene.done(f); next++) {
        assert.ok(next < trace.length, `tick ${tick}: late, ${h.stage(f)}`);
        await step(f);
        assert.deepEqual(seen(f), trace[next], `tick ${tick}, at ${next}`);
      }
      h.ticks(f, 8);
      assert.equal(held(f), false, `tick ${tick}`);
      f.leave();
    }
  });
  for (const [way, act] of Object.entries(TAKEN)) test(`${name}: ${way} on any tick ends it there, with nothing left behind`, async () => {
    const { on } = await runOf(name);
    for (const tick of on) {
      const f = await into(scene, tick);
      await act(f);
      const [was, said] = [h.stage(f), f.said.length];
      h.ticks(f, way === "a logout" ? 9 : 22);
      assert.equal(f.said.length, said, `tick ${tick}: nothing more is said`);
      assert.equal(h.stage(f), was, `tick ${tick}: no stage`);
      assert.equal(h.shown(f), null, `tick ${tick}`);
      assert.deepEqual([npcs(SLAGILITH).length, npcs(PETRA).length], [0, 0], `tick ${tick}`);
      scene.sound(f);
      if (way !== "a logout") assert.equal(held(f), false, `tick ${tick}: free to walk`);
      f.leave();
    }
  });
  // -------------------------------------------------------------- something else opened over it
  // A lone box's own continue closes it, as it does with nothing of the quest behind it; a window has none.
  for (const [what, [open, isUp]] of Object.entries(OVER)) test(`${name}: ${what} opened over any tick of it ends it there, and stays`, async () => {
    const { on } = await runOf(name);
    for (const tick of on) for (const click of [false, true]) {
      const f = await into(scene, tick), was = h.stage(f), said = f.said.length, label = `tick ${tick}${click ? ", continued" : ""}`;
      open(f.player);
      if (click) {
        const group = f.player.getPacketSender().getChatboxGroupId();
        await send(f, { type: "dialogue_continue", widgetId: ((group < 0 ? 217 : group) << 16) | 5, childIndex: -1 });
      }
      const up = !(click && what in LONE_BOXES);
      h.ticks(f, 6);
      assert.equal(isUp(f.player), up, `${label}: still up`);
      h.ticks(f, 16);
      assert.deepEqual([isUp(f.player) === up, held(f), h.stage(f), f.said.length - said], [true, false, was, 0], label);
      assert.deepEqual([npcs(SLAGILITH).length, npcs(PETRA).length], [0, 0], label);
      scene.sound(f);
      f.leave();
    }
  });
  for (const [kind, openOther] of Object.entries(OTHERS)) test(`${name}: ${kind} in its place ends it, answered in the same tick or not`, async () => {
    const { on } = await runOf(name);
    for (const tick of on) for (const click of [false, true]) {
      const f = await into(scene, tick), was = h.stage(f), said = f.said.length, label = `tick ${tick}${click ? ", answered" : ""}`;
      openOther(f.player);
      if (click && kind === "a menu") await h.choose(f, "One");
      else if (click) await h.continueLine(f);
      h.ticks(f, 22);
      if (!click) assert.equal(f.player.getPacketSender().getChatboxGroupId(), GROUP[kind], `${label}: still up`);
      assert.deepEqual([held(f), h.stage(f), f.said.slice(said).filter(({ text }) => text !== ELSE && text !== "One|Two")], [false, was, []], label);
      assert.deepEqual([npcs(SLAGILITH).length, npcs(PETRA).length], [0, 0], label);
      scene.sound(f);
      f.leave();
    }
  });
}

test("the sculpture's camera waits for a forced move to land", async (t) => {
  const f = player(t, { stage: 95, tile: [2608, 9835, 0] });
  h.ticks(f, 14);
  const g = player(t, { stage: 95, tile: PASSAGE });
  shove(g, 5);
  g.player.setLocation(new h.core.Location(...TRIGGER));
  h.ticks(g, 3);
  assert.deepEqual([names(f, "sendJingle").length, names(g, "sendJingle").length, held(g)], [1, 0, false]);
});

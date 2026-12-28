// The Final Dawn: Forebearer Janus comes home and is caught, tick for tick as rsprox 232/3128 (ticks 1111-1147) and
// 237/1162 (8714-8748) have it between the player's clicks, and every other way out of it.
// From server/: node --test tests/final-dawn-janus-trap.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VIBIA = 14303, JANUS = 14241, JANUS_SACK = 14242, JANUS_OUT = 14243, DOG = 14235;
const EMPTY_SACK = 5418, BLACKJACK = 30944;
const HOUSE = [1650, 3093, 0], HALL = [1646, 3093, 0];
const MINIMAP = 6719, CUTSCENE = 542;
const TRACK = 787; // The City of Sun
const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };
const RETURNS = /^I believe you're right\. Now just to wait for him to return home/;

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1648, 3096], [1600, 3096], [1600, 3050], [1648, 3050], [1680, 3096], [1680, 3050], [1600, 3136], [1648, 3136], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

const real = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** The street's tile a place in the copy stands for: the copy starts at 1592,3040. */
function source(f, [x, y, z]) {
  const area = f.player.getArea();
  return area?.getBaseX ? [x - area.getBaseX() + 1592, y - area.getBaseY() + 3040, z] : [x, y, z];
}
const tile = (f, mobile = f.player) => source(f, real(mobile));
const inCopy = (f) => !!f.player.getArea()?.getBaseX;
const actors = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.player);
const actor = (f, id) => actors(f).find((npc) => npc.getId() === id);
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === id && npc.getOwner?.() === f.player);
const varbit = (f, id) => f.calls.findLast((call) => call.name === "sendVarbit" && call.args[0] === id)?.args[1] ?? 0;
const has = (f, id) => f.player.getInventory().getAmount(id);

/** The harness moves only the player; the world also moves the scene's cast and lists who the player sees. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    if (f.sees !== false) f.player.getLocalNpcs().splice(0, Infinity, ...actors(f));
    for (const npc of actors(f)) { npc.getMovementQueue().process(); note(f, npc); npc.resetUpdating(); }
  }
}
/** What the scene's cast did this tick, where the harness records nothing. */
function note(f, npc) {
  const id = npc.getId(), at = tile(f, npc).slice(0, 2).join();
  const steps = (f.steps[id] ??= []);
  if (steps.at(-1)?.[1] !== at) steps.push([f.tick, at]);
  const said = npc.getForcedChat?.();
  if (said && f.shouts.at(-1)?.[1] !== said) f.shouts.push([f.tick, said]);
}

function watch(f) {
  Object.assign(f, { camera: [], fades: [], locs: [], steps: {}, shouts: [], acts: [], songs: [], heads: [] });
  const sender = f.player.getPacketSender();
  const spy = (name, note_) => { const own_ = sender[name].bind(sender); sender[name] = (...args) => { note_(args); return own_(...args); }; };
  spy("sendCameraMoveTo", ([x, y, height]) => f.camera.push([f.tick, ...source(f, [x, y, 0]).slice(0, 2), height]));
  spy("sendCameraReset", () => f.camera.push([f.tick, "reset"]));
  spy("mountSubInterface", ([, group, , options]) => { if (group === 174) f.fades.push([f.tick, options.postScripts[0].args[1] === 255 ? "out" : "in"]); });
  spy("sendObject", ([object]) => f.locs.push([f.tick, object.getId(), ...source(f, [object.getLocation().getX(), object.getLocation().getY(), 0]).slice(0, 2), object.getFace()]));
  spy("sendSong", (args) => f.songs.push([f.tick, ...args]));
  spy("sendInterfaceAnimation", ([, animation]) => f.heads.push([f.tick, animation?.getId?.() ?? animation]));
  return f;
}
const box = (f) => f.player.getPacketSender().getChatboxGroupId();

/** At stage 22 in the house, with Vibia. */
function wait(t, { items = [EMPTY_SACK, BLACKJACK], stage = 22 } = {}) {
  const f = watch(h.actor(t, { stage, at: HOUSE, items, done: ["the_heart_of_darkness", "perilous_moons"] }));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  f.player.getSession().setCurrentMusicTrack(TRACK);
  return f;
}
/** Talks to Vibia up to the line the scene follows on, which is left open. */
async function talkUp(f) {
  await h.talk(f, own(f, VIBIA));
  for (let i = 0; i < 20 && !RETURNS.test(h.shown(f)?.text ?? ""); i++) {
    assert.equal(inCopy(f), false, "the talk is had in the house");
    assert.equal(varbit(f, CUTSCENE), 0);
    await h.continueLine(f);
  }
  assert.match(h.shown(f)?.text ?? "", RETURNS);
}
/** Continues a line and plays the tick it is handled on, `f.from`. */
async function go(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 }]);
  tick(f);
  f.from = f.tick;
}
/** Into the copy: `f.start` is the tick the player came into it. */
async function begin(f) {
  await talkUp(f);
  await go(f);
  for (let i = 0; i < 6 && !inCopy(f); i++) {
    assert.deepEqual([varbit(f, MINIMAP), varbit(f, CUTSCENE), f.player.getMovementQueue().isMovementBlocked()], [0, 0, true]);
    tick(f);
  }
  assert.ok(inCopy(f));
  f.area = f.player.getArea();
  f.start = f.tick;
  for (const npc of actors(f)) note(f, npc);
  return f;
}
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick >= f.start).map((c) => [c.tick - f.start, c.args[0], c.args[2]]);
const since = (f, list, from = f.start) => list.filter(([at]) => at >= from).map(([at, ...rest]) => [at - from, ...rest]);
/** Continues lines until one matches. */
async function until(f, text) {
  for (let i = 0; i < 60 && !text.test(h.shown(f)?.text ?? ""); i++) h.shown(f)?.text ? await go(f) : tick(f);
  assert.match(h.shown(f)?.text ?? "", text);
}

test("the talk is had in the house; the screen goes dark on its last line and the copy opens two ticks later", async (t) => {
  const f = await begin(wait(t));
  assert.equal(f.start - f.from, 2);
  assert.deepEqual(since(f, f.fades, f.from).slice(0, 1), [[0, "out"]]);
  assert.deepEqual(tile(f), HALL);
  assert.equal(varbit(f, MINIMAP), 2);
  assert.equal(varbit(f, CUTSCENE), 1);
  assert.deepEqual([varbit(f, 4606), varbit(f, 17775)], [3, 2], "the field of view and the roofs with it, as in every other cutscene");
  assert.deepEqual(since(f, f.songs, f.from), [[2, TRACK, SONG_FADES]]);
  assert.deepEqual(actors(f).map((npc) => [npc.getId(), ...tile(f, npc)]).sort(),
    [[DOG, 1645, 3097, 0], [JANUS, 1648, 3104, 0], [VIBIA, 1649, 3092, 0]]);
  const floor = h.core.World.getItems().filter((item) => item.getPrivateArea?.() === f.area).map((item) => [item.getItem().getId(), ...source(f, real({ getLocation: () => item.getPosition() })).slice(0, 2)]);
  assert.deepEqual(floor.sort((a, b) => a[0] - b[0]), [[946, 1646, 3095], [1925, 1644, 3093], [1985, 1646, 3094]]);
});

test("the sack and the blackjack are shown in one talk; the sack goes to Vibia, and is not asked for twice", async (t) => {
  const f = wait(t);
  await talkUp(f);
  const told = () => f.messages.map((message) => message.text).filter((text) => /to Captain Vibia\.$/.test(text));
  assert.deepEqual(told(), ["You give the sack to Captain Vibia.", "You show the makeshift blackjack to Captain Vibia."]);
  assert.deepEqual([has(f, EMPTY_SACK), has(f, BLACKJACK), h.stage(f)], [0, 1, 22]);
  f.player.getPacketSender().sendInterfaceRemoval(); // the talk may be left like any other
  tick(f, 2);
  f.messages.length = 0;
  await talkUp(f);
  assert.deepEqual(told(), ["You show the makeshift blackjack to Captain Vibia."]);
});

test("Janus walks up, greets the dog, and comes in through the front doors", async (t) => {
  const f = await begin(wait(t));
  tick(f, 17);
  assert.deepEqual(since(f, f.fades), [[2, "in"]]);
  assert.deepEqual(since(f, f.camera).filter(([, x]) => x !== "reset"), [[1, 1648, 3104, 500], [16, 1652, 3093, 330]]);
  assert.deepEqual(since(f, f.steps[JANUS]), [[0, "1648,3104"], [3, "1648,3103"], [4, "1648,3102"], [5, "1649,3101"], [6, "1650,3101"], [7, "1650,3100"],
    [8, "1650,3099"], [9, "1650,3098"], [10, "1649,3098"], [12, "1648,3097"], [13, "1648,3096"], [14, "1648,3095"], [15, "1648,3094"], [16, "1648,3093"]]);
  assert.deepEqual(since(f, f.steps[DOG]), [[0, "1645,3097"], [1, "1646,3097"], [2, "1647,3097"], [3, "1648,3097"], [4, "1649,3097"], [5, "1650,3097"],
    [7, "1649,3097"], [8, "1648,3097"], [9, "1647,3097"], [10, "1646,3097"], [11, "1645,3097"], [13, "1646,3097"], [14, "1647,3097"],
    [15, "1648,3097"], [16, "1649,3097"], [17, "1650,3097"]]);
  assert.deepEqual(since(f, f.shouts), [[10, "Good dog."], [11, "Woof!"]]);
  assert.deepEqual(sounds(f), [[11, 3717, 0], [14, 62, 0]]);
  assert.deepEqual(since(f, f.locs).filter(([at]) => at > 0), [
    [14, 56508, 1647, 3095, 0], [14, 44066, 1647, 3096, 3], [14, 56510, 1648, 3095, 2], [14, 44066, 1648, 3096, 3],
    [17, 56507, 1647, 3096, 3], [17, 56509, 1648, 3096, 3]]);
  assert.equal(h.shown(f)?.text, "Hey, look! I'm a distraction!");
  assert.equal(f.said.at(-1).tick - f.start, 17);
});

test("the sack goes over his head and the blow puts him out", async (t) => {
  const f = await begin(wait(t));
  await until(f, /^Hey, look!/);
  await go(f);
  assert.equal(h.shown(f)?.text, "What the...");
  assert.equal(h.shown(f)?.npcId, JANUS);
  const janus = actor(f, JANUS), vibia = actor(f, VIBIA);
  const acts = [];
  for (const [who, npc] of [["janus", janus], ["vibia", vibia]]) {
    for (const name of ["performAnimation", "performGraphic"]) {
      const perform = npc[name].bind(npc);
      npc[name] = (what) => { acts.push([f.tick, who, what.getId()]); return perform(what); };
    }
  }
  await go(f);
  let from = f.from;
  assert.deepEqual(tile(f, vibia), [1649, 3093, 0]);
  tick(f);
  assert.deepEqual(since(f, acts, from), [[1, "vibia", 832]]);
  assert.equal(janus.getNpcTransformationId(), -1);
  tick(f);
  assert.equal(janus.getNpcTransformationId(), JANUS_SACK);
  assert.deepEqual([h.shown(f)?.text, h.shown(f)?.npcId], ["Hey! Get this thing off me!", JANUS_SACK]);
  await go(f);
  assert.equal(h.shown(f)?.text, "Whack him!");
  acts.length = 0;
  await go(f);
  from = f.from;
  assert.equal(h.stage(f), 22);
  const player = [], boxes = [];
  for (let i = 1; i <= 7; i++) {
    tick(f);
    player.push([i, ...tile(f).slice(0, 2), inCopy(f), h.stage(f), has(f, BLACKJACK)]);
    boxes.push(box(f));
  }
  assert.deepEqual(boxes, [229, 229, 229, 229, 229, 229, -1]);
  assert.deepEqual(since(f, f.songs, from), [[5, TRACK, SONG_FADES]]);
  assert.deepEqual(player, [[1, 1647, 3093, true, 22, 1], [2, 1647, 3093, true, 22, 1], [3, 1647, 3093, true, 23, 0], [4, 1647, 3093, true, 23, 0],
    [5, 1646, 3093, false, 23, 0], [6, 1646, 3093, false, 23, 0], [7, 1646, 3093, false, 23, 0]]);
  assert.deepEqual(since(f, acts, from), [[2, "janus", 836], [2, "janus", 2373]]);
  assert.deepEqual(f.animations.filter((a) => a.tick >= from).map((a) => [a.tick - from, a.id]), [[1, 12300]]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick >= from).map((c) => [c.tick - from, c.args[0], c.args[2]]), [[1, 2512, 10], [2, 2727, 0]]);
  assert.deepEqual(since(f, f.fades, from), [[3, "out"], [7, "in"]]);
});

test("afterwards the house is as it was: controls, camera, the open door, Janus on the floor, and he can be searched", async (t) => {
  const f = await begin(wait(t));
  const area = f.area;
  await until(f, /^Whack him!/);
  await go(f);
  tick(f, 9);
  assert.equal(inCopy(f), false);
  assert.equal(varbit(f, MINIMAP), 0);
  assert.equal(varbit(f, CUTSCENE), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.camera.at(-1)[1], "reset");
  assert.equal(actors(f).length, 0);
  assert.equal(h.core.World.getItems().filter((item) => item.getPrivateArea?.() === area && !item.isPendingRemoval()).length, 0);
  assert.equal(h.shown(f), null);
  assert.ok(f.locs.some(([at, id, x, y]) => at > f.start + 17 && id === 56514 && x === 1648 && y === 3093));
  await h.talk(f, own(f, JANUS_OUT), 1);
  assert.equal(h.stage(f), 24);
});

for (const [name, leave] of [
  ["moved away", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["a logout", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
]) {
  for (const [when, text] of [["as he walks up", null], ["with the sack on him", /^Hey! Get this/]]) {
    test(`${name} ${when}: nothing is sprung, and Vibia starts it again`, async (t) => {
      const f = await begin(wait(t));
      text ? await until(f, text) : tick(f, 6);
      leave(f);
      tick(f, 25);
      assert.equal(actors(f).length, 0);
      assert.deepEqual([h.stage(f), has(f, BLACKJACK)], [22, 1]);
      if (name === "a logout") assert.deepEqual(real(f.player), HALL);
      else assert.equal(h.shown(f), null);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(f.camera.at(-1)[1], "reset");
      f.player.moveTo(new h.core.Location(...HOUSE));
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      tick(f, 3);
      await begin(f); // the sack is Vibia's already
      assert.ok(inCopy(f));
    });
  }
}

for (const [ticks, stage] of [[1, 22], [2, 22], [3, 23], [4, 23], [5, 23]]) {
  test(`moved away ${ticks} tick(s) after the blow: the player stays there, at stage ${stage}`, async (t) => {
    const f = await begin(wait(t));
    await until(f, /^Whack him!/);
    await go(f);
    tick(f, ticks);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    tick(f, 8);
    assert.deepEqual(real(f.player), [3222, 3218, 0]);
    assert.deepEqual([h.stage(f), has(f, BLACKJACK), actors(f).length, box(f)], [stage, stage === 22 ? 1 : 0, 0, -1]);
    assert.deepEqual([varbit(f, MINIMAP), varbit(f, CUTSCENE), f.player.getMovementQueue().isMovementBlocked()], [0, 0, false]);
  });
}

test("a talk begun while the house is still dark is not closed as it lights up", async (t) => {
  const f = await begin(wait(t));
  await until(f, /^Whack him!/);
  await go(f);
  tick(f, 5);
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Mine.")));
  tick(f, 4);
  assert.equal(h.shown(f)?.text, "Mine.");
  assert.equal(f.fades.at(-1)[1], "in");
});

for (const [name, group, widget] of [["equipment stats", 84, (387 << 16) | 1], ["the settings", 134, null]]) {
  test(`${name} opened while the house is still dark stays open as it lights up`, async (t) => {
    const f = await begin(wait(t));
    await until(f, /^Whack him!/);
    await go(f);
    tick(f, 5);
    await f.connection.dispatch([{ type: "widget_action", widgetId: widget ?? h.core.CacheDefinitions.getComponentId("settings_side:settings_open"), buttonNum: 1, slot: -1, itemId: -1 }]);
    tick(f, 4);
    assert.deepEqual([f.player.getInterfaceId(), box(f), f.fades.at(-1)[1]], [group, -1, "in"]);
    assert.equal(f.player.getDialogueManager().isActive(), false);
  });
}

test("the heads are live's: calm for the player and Vibia, shocked for Janus", async (t) => {
  const f = await begin(wait(t));
  const seen = [];
  for (const text of [/^Hey, look!/, /^What the/, /^Hey! Get/, /^Whack him!/]) {
    await until(f, text);
    seen.push(f.heads.at(-1)?.[1]);
  }
  assert.deepEqual(seen, [588, 571, 571, 588]);
});

test("taken elsewhere as the screen goes dark, the player stays there", async (t) => {
  const f = wait(t);
  await talkUp(f);
  await go(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  tick(f, 6);
  assert.deepEqual(real(f.player), [3222, 3218, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.fades.at(-1)[1], "in");
  assert.equal(varbit(f, CUTSCENE), 0);
  assert.equal(h.stage(f), 22);
});

test("a click while the screen goes dark, or in the scene, moves nobody and closes nothing", async (t) => {
  const f = wait(t);
  await talkUp(f);
  await go(f);
  const click = ([x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }, { type: "interface_close" }]);
  const from = real(f.player);
  await click([from[0] + 1, from[1]]);
  tick(f);
  assert.deepEqual([real(f.player), box(f)], [from, 229]);
  for (let i = 0; i < 6 && !inCopy(f); i++) tick(f);
  assert.ok(inCopy(f));
  f.area = f.player.getArea(); f.start = f.tick;
  await until(f, /^Hey, look!/);
  const [x, y] = real(f.player);
  await click([x + 1, y]);
  tick(f, 2);
  assert.equal(h.shown(f)?.text, "Hey, look! I'm a distraction!");
  assert.deepEqual(tile(f), HALL);
});

test("a line with nobody there to say it gives the player back to the house, not held in the copy", async (t) => {
  const f = await begin(wait(t));
  f.sees = false;
  f.player.getLocalNpcs().length = 0;
  tick(f, 14);
  assert.equal(inCopy(f), false);
  assert.deepEqual(real(f.player), HALL);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(varbit(f, CUTSCENE), 0);
  assert.deepEqual([h.stage(f), has(f, BLACKJACK), actors(f).length], [22, 1, 0]);
});

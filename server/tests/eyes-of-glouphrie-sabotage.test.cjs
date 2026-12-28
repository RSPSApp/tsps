// Run after `yarn build`: node --test tests/eyes-of-glouphrie-sabotage.test.cjs
//
// The sabotage of Oaknock's machine, as four public rsprox.com recordings on normal worlds time it
// (docs/quests/eyes-of-glouphrie-sabotage.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const BRIMSTAIL = 4913, HOST = 4914, SABOTEUR = 1426, UNSEEN = 716;
const MACHINE_BROKEN = 2502, CUTSCENE = 542, MINIMAP = 6719;
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const AT = [2409, 9816, 0], STORY = "I've visited Hazelmere, he told me all sorts of interesting things.";
const BEGINS = "Right. Well it starts during the Great Migration...";
const MET_HAZELMERE = 3, SABOTAGED = 4;
/** The scene's lines: speaker, words, recorded head. */
const LINES = [
  ["Brimstail", "So the machine emits an anti-illusion glamour?", 567],
  ["PLAYER", "Glamour? What's that?", 567],
  ["Brimstail", "Don't you know anything? *sigh* A glamour is a type of enchantment or magical effect.", 611],
  ["PLAYER", "Oh yes it does have such a glamour. It seems to use crystal discs to work in some way.", 568],
  ["StatementDialogue", "You show Brimstail the disc Hazelmere gave you."],
  ["Brimstail", "Oh, crystal discs? I may have a few of those in a drawer somewhere.", 568],
  ["PLAYER", "What's that? Something just moved behind you...", 571],
  ["Brimstail", "Really? Wait - what's that banging noise?", 554],
  ["Brimstail", "What's happened to the machine? It's broken!", 571],
  ["PLAYER", "Hmm, something is afoot. I sense sabotage....", 592],
];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2409, 9816], [2390, 9825]], { definitions: true });
});
after(h.teardown);

function actor(t, at = AT) {
  const f = h.actor(t, { stage: MET_HAZELMERE, at, done: ["grand_tree"] });
  const sender = f.player.getPacketSender();
  f.cut = [];
  f.heads = {};
  for (const [name, note] of [
    ["sendCameraMoveTo", (x, y, height, rates) => ["move", height, rates.rate, rates.rate2]],
    ["sendCameraLookAt", (x, y, height, rates) => ["look", height, rates.rate, rates.rate2]],
    ["sendCameraReset", () => ["reset"]],
    ["sendJingle", (id, length = 0) => ["jingle", id, length]],
    ["sendSound", (id) => ["sound", id]],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { f.cut.push([f.tick, ...note(...args)]); return real(...args); };
  }
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
/** Where a mobile stands, on the cave's own tiles whether or not it is in the copy of it. */
function where(mobile) {
  const at = mobile.getLocation(), area = mobile.getPrivateArea?.();
  const tile = area?.toSource ? area.toSource(at) : at;
  return [tile.getX(), tile.getY()];
}
const cast = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player && npc.isRegistered());
/** One tick, with the scene's actors walking as the world walks them. */
function tick(f) {
  h.tick(f);
  walk(f);
}
/** The actors' own step of a tick. */
function walk(f) {
  for (const id of [HOST, SABOTEUR]) {
    cast(f, id)?.getMovementQueue().process();
    cast(f, id)?.resetUpdating();
  }
}
/** A continue, which is a tick of its own. */
async function proceed(f) {
  await h.continueLine(f);
  walk(f);
}

/** Talks to Brimstail up to the scene's first line; returns the tick it is shown on. */
async function begin(f) {
  await h.talk(f, h.spawn(f, BRIMSTAIL, [2409, 9817, 0]));
  for (let i = 0; i < 20 && h.shown(f)?.text !== BEGINS; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, STORY);
    else if (f.player.getDialogueManager().isActive()) await h.continueLine(f);
    if (f.messages.some((m) => String(m.text).endsWith(BEGINS))) break;
  }
  const first = f.messages.find((m) => String(m.text).endsWith(BEGINS));
  assert.ok(first, "the story begins");
  return first.tick;
}
/** Ticks until `text` is up, at most `limit`. */
function until(f, text, limit = 40) {
  for (let i = 0; i < limit && h.shown(f)?.text !== text; i++) tick(f);
  assert.equal(h.shown(f)?.text, text);
}
async function playTo(f, last) {
  for (const [, text] of LINES) {
    until(f, text);
    if (text === last) return;
    await proceed(f);
  }
}

test("the scene: its lines, heads and the ticks between them", async (t) => {
  const f = actor(t);
  const start = await begin(f);
  const waits = [];
  let since = start;
  for (const [who, text, head] of LINES) {
    until(f, text);
    waits.push(f.tick - since);
    assert.equal(h.shown(f).who, who);
    if (head) assert.equal(f.heads[who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], head, text);
    await h.continueLine(f);
    since = f.tick;
  }
  // dcbee996: 1479 to 1496, then from each continue: 1498-1502, 1504, 1508, 1511, 1516-1520, 1523-1529, 1532-1542, 1546-1559, 1561.
  assert.deepEqual(waits, [17, 4, 0, 0, 0, 4, 6, 10, 13, 0]);
  const last = f.tick;
  while (h.stage(f) === MET_HAZELMERE && f.tick < last + 20) tick(f);
  assert.equal(f.tick - last, 7, "20 as the screen goes dark (1565 to 1572)");
  while (varbit(f, CUTSCENE) && f.tick < last + 40) tick(f);
  assert.equal(f.tick - last, 13, "and the controls six ticks later (1578)");
  assert.equal(h.stage(f), SABOTAGED);
});

test("the camera, the sounds and the client's side of it", async (t) => {
  const f = actor(t);
  const start = await begin(f);
  await playTo(f, LINES[0][1]);
  assert.deepEqual(f.cut.map(([at, ...what]) => [at - start, ...what]), [[7, "jingle", 221, 150000], [14, "move", 350, 5, 10], [14, "look", 100, 50, 44]]);
  assert.deepEqual([varbit(f, CUTSCENE), varbit(f, MINIMAP)], [1, 2]);
  await h.continueLine(f);
  for (const [, text] of LINES.slice(1, 7)) { until(f, text); await h.continueLine(f); }
  assert.deepEqual(f.cut.slice(3).map(([, ...what]) => what), [["move", 300, 50, 100], ["look", 300, 50, 100]]);
  const moved = f.tick;
  until(f, LINES[7][1]);
  assert.deepEqual(f.cut.slice(5).map(([at, ...what]) => [at - moved, ...what]), [[6, "sound", 2934], [6, "sound", 2937]]);
});

test("the hidden gnome walks past them and to the machine, which breaks as Brimstail hears it", async (t) => {
  const f = actor(t);
  await begin(f);
  await playTo(f, LINES[0][1]);
  assert.deepEqual([where(f.player), where(cast(f, HOST)), where(cast(f, SABOTEUR))], [[2409, 9817], [2410, 9818], [2411, 9815]]);
  await h.continueLine(f);
  walk(f);
  until(f, LINES[1][1]);
  assert.deepEqual(where(cast(f, SABOTEUR)), [2412, 9817]);
  await h.continueLine(f);
  for (const [, text] of LINES.slice(2, 6)) { until(f, text); await proceed(f); }
  until(f, LINES[6][1]);
  assert.deepEqual(where(cast(f, SABOTEUR)), [2411, 9823]);
  await proceed(f);
  until(f, LINES[7][1]);
  assert.deepEqual([where(f.player), where(cast(f, HOST)), where(cast(f, SABOTEUR))], [[2390, 9822], [2391, 9822], [2390, 9825]]);
  assert.equal(varbit(f, MACHINE_BROKEN), 0);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN, "only the gnome's work is to be seen");
  await h.continueLine(f);
  assert.equal(varbit(f, MACHINE_BROKEN), 1);
  walk(f);
  for (let i = 0; i < 4; i++) tick(f);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN);
  tick(f);
  assert.equal(f.player.getNpcTransformationId(), -1, "1546 to 1551");
  until(f, LINES[8][1]);
  assert.deepEqual([where(f.player), where(cast(f, HOST)), where(cast(f, SABOTEUR))], [[2390, 9825], [2391, 9825], [2393, 9824]]);
});

test("the player comes back to where they stood, free, with the actors gone", async (t) => {
  const at = [2408, 9817, 0];
  const f = actor(t, at);
  await begin(f);
  await playTo(f);
  for (let i = 0; i < 14; i++) tick(f);
  assert.deepEqual(f.cut.filter(([, kind]) => kind === "jingle").map(([, , id, length]) => [id, length]), [[221, 150000], [222, 15000]]);
  assert.deepEqual([where(f.player), f.player.getPrivateArea()], [at.slice(0, 2), null]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([cast(f, HOST), cast(f, SABOTEUR)], [undefined, undefined]);
  assert.deepEqual([varbit(f, MACHINE_BROKEN), varbit(f, CUTSCENE), varbit(f, MINIMAP), varbit(f, 2497)], [1, 0, 0, 20]);
});

test("a walk click or a closed chatbox does not leave the scene", async (t) => {
  const f = actor(t);
  await begin(f);
  await playTo(f, LINES[2][1]);
  const at = where(f.player);
  await f.connection.dispatch([{ type: "move", worldX: f.player.getLocation().getX() - 3, worldY: f.player.getLocation().getY(), modifierFlags: 0 }]);
  tick(f);
  tick(f);
  tick(f);
  assert.deepEqual(where(f.player), at);
  assert.equal(h.shown(f)?.text, LINES[2][1], "the line comes back");
  await h.continueLine(f);
  until(f, LINES[3][1]);
});

for (const [name, cut] of [
  ["a teleport out", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["death", (f) => { f.player.setHitpoints(0); f.player.moveTo(new h.core.Location(3222, 3218, 0)); }],
]) {
  test(`${name} stops the scene: nothing is kept, the player is free and can tell the story again`, async (t) => {
    const f = actor(t);
    await begin(f);
    await playTo(f, LINES[7][1]);
    await proceed(f);
    assert.deepEqual([varbit(f, MACHINE_BROKEN), f.player.getNpcTransformationId()], [1, UNSEEN]);
    cut(f);
    for (let i = 0; i < 30; i++) tick(f);
    f.player.setHitpoints(10);
    assert.equal(h.stage(f), MET_HAZELMERE);
    assert.deepEqual([varbit(f, MACHINE_BROKEN), varbit(f, CUTSCENE), varbit(f, MINIMAP)], [0, 0, 0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getNpcTransformationId(), -1);
    assert.deepEqual([cast(f, HOST), cast(f, SABOTEUR)], [undefined, undefined]);
    f.messages.length = 0;
    f.player.moveTo(new h.core.Location(...AT));
    tick(f);
    await begin(f);
  });
}

test("a tablet and a teleport spell are refused during the scene, and it plays on", async (t) => {
  const f = actor(t);
  await begin(f);
  await playTo(f, LINES[2][1]);
  await refusesTeleports(f, tick);
  until(f, LINES[2][1]);
  for (let i = 0; i < 200 && h.stage(f) === MET_HAZELMERE; i++) {
    if (h.shown(f)) await proceed(f);
    else tick(f);
  }
  assert.notEqual(h.stage(f), MET_HAZELMERE);
});

test("a logout inside the scene is saved where the player stood", async (t) => {
  const f = actor(t);
  await begin(f);
  await playTo(f, LINES[5][1]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  assert.deepEqual(where(f.player), AT.slice(0, 2));
  for (let i = 0; i < 20; i++) tick(f);
  assert.equal(h.stage(f), MET_HAZELMERE);
  assert.equal(cast(f, HOST), undefined);
});

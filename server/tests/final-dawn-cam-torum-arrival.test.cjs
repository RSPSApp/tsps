// The Final Dawn: the arrival in Cam Torum and the meeting with Highlord Katlo, tick for tick as rsprox 232/3128
// (ticks 1226-1294) and 237/1162 (8820-8874) have it, and every way out of it.
// From server/: node --test tests/final-dawn-cam-torum-arrival.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GATE_QUEEN = 14261;
const QUEEN = 14288, SERVIUS = 14307, KATLO = 14348, ATTALA = 14336, HASTA = 14371, BATTLEAXE = 14372;
const GATE = [1440, 9519, 1], MET = [1440, 9525, 1];
const KATLO_FIRST = /^Zyanyi Arkan\. What an unexpected surprise\./;
const LEAVE_AFTER = /I will wait for you in the market/;
const LAST = /let us meet with this dwarf in the market\.$/;
const UNDER_THE_MOUNTAIN = 784;
const MINIMAP = 6719, CUTSCENE = 542;
const FOV_CLAMP = 4606, HIDE_ROOFS = 17775; // set and cleared with it, the roofs to 1 here

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1440, 9525], [1440, 9480], [1440, 9600], [1400, 9525], [1400, 9480], [1400, 9600], [1490, 9525], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

const real = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** The city's tile a mobile stands for: the copy starts at 1392,9472. */
function tile(f, mobile = f.player) {
  const area = f.player.getArea();
  const [x, y, z] = real(mobile);
  return area?.getBaseX ? [x - area.getBaseX() + 1392, y - area.getBaseY() + 9472, z] : [x, y, z];
}
function own(f, id) {
  for (const npc of h.core.World.getNpcs()) {
    if (npc?.getId?.() === id && (npc.__questSceneOwner === f.player || npc.getOwner?.() === f.player)) return npc;
  }
  return undefined;
}
const sceneActors = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.player).length;
const varbit = (f, id) => f.calls.findLast((call) => call.name === "sendVarbit" && call.args[0] === id)?.args[1] ?? 0;

/** The harness moves only the player; the world also moves the scene's cast. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of h.core.World.getNpcs()) if (npc?.__questSceneOwner === f.player) npc.getMovementQueue().process();
  }
}

/** Notes the camera and the fades beside what the harness records. */
function watch(f) {
  f.camera = [];
  f.screen = "clear";
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.camera.push({ tick: f.tick, name, args }); return original(...args); };
  }
  f.songs = [];
  const song = sender.sendSong.bind(sender);
  sender.sendSong = (id, ...rest) => { f.songs.push(id); return song(id, ...rest); };
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === 174) f.screen = options.postScripts[0].args[1] === 255 ? "black" : "clear";
    return mount(uid, group, type, options);
  };
  return f;
}
function arrive(t, stage = 27) {
  const f = watch(h.actor(t, { stage, at: GATE, done: ["the_heart_of_darkness", "perilous_moons"], items: [995] }));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}
/** Talks to the waiting Queen; returns with the player in the copy and `f.start` the tick they came into it. */
async function begin(f) {
  await f.connection.dispatch([{ type: "npc_option", index: own(f, GATE_QUEEN).getIndex(), clickType: 1 }]);
  for (let i = 0; i < 20 && !own(f, KATLO); i++) h.tick(f);
  assert.ok(own(f, KATLO), "the meeting's cast stands");
  f.start = f.tick;
}
async function readTo(f, text) {
  for (let i = 0; i < 200; i++) {
    const line = h.shown(f);
    if (line && text.test(line.text)) return;
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never heard ${text}; at ${JSON.stringify(h.shown(f))}`);
}
/** Free to walk, with the game's own camera, minimap and picture, and nobody of the scene left. */
function free(f, why) {
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true, `${why}: can walk`);
  assert.equal(f.camera.at(-1)?.name ?? "sendCameraReset", "sendCameraReset", `${why}: the camera is back`);
  assert.equal(varbit(f, MINIMAP), 0, `${why}: the minimap is back`);
  assert.equal(varbit(f, CUTSCENE), 0, `${why}: no cutscene`);
  assert.deepEqual([varbit(f, FOV_CLAMP), varbit(f, HIDE_ROOFS)], [0, 0], `${why}: the view is the player's`);
  assert.equal(f.screen, "clear", `${why}: the screen is clear`);
  assert.equal(sceneActors(f), 0, `${why}: the cast is gone`);
  assert.ok(!f.player.getAttribute("music:hold"), `${why}: the music is free`);
}

test("the arrival: positions, camera, walks and music on the recorded ticks", async (t) => {
  const f = arrive(t);
  await begin(f);
  assert.deepEqual(tile(f), GATE);
  assert.equal(f.screen, "black");
  assert.equal(varbit(f, MINIMAP), 2);
  assert.equal(varbit(f, CUTSCENE), 1);
  assert.deepEqual([varbit(f, FOV_CLAMP), varbit(f, HIDE_ROOFS)], [3, 1]);
  assert.equal(sceneActors(f), 16);
  const cast = { [QUEEN]: [1439, 9520], [SERVIUS]: [1439, 9519], [KATLO]: [1439, 9529], [ATTALA]: [1440, 9531], [HASTA]: [1440, 9517], [BATTLEAXE]: [1439, 9517] };
  for (const [id, [x, y]] of Object.entries(cast)) assert.deepEqual(tile(f, own(f, +id)), [x, y, 1], `${id}`);
  const held = () => f.player.getAttribute("music:hold") === true;
  assert.ok(held());
  const seen = { path: [] };
  const cameras = f.camera.length;
  for (let i = 1; i <= 16; i++) {
    tick(f);
    if (f.camera.length > cameras && !seen.camera) seen.camera = i;
    if (f.screen === "clear" && !seen.clear) seen.clear = i;
    if (!held() && !seen.music) seen.music = i;
    if (h.shown(f) && !seen.line) seen.line = i;
    seen.path.push(tile(f)[1]);
  }
  assert.equal(f.player.getSession().lastMusicTrack, UNDER_THE_MOUNTAIN);
  assert.equal(seen.camera - seen.music, 1, "the music starts a tick before the camera is set");
  assert.deepEqual(seen.path.slice(seen.clear - 1, seen.clear + 6), [9520, 9521, 9522, 9523, 9524, 9525, 9525], "one tile a tick");
  assert.equal(seen.clear - seen.camera, 1, "the picture comes back a tick after the camera is set");
  assert.equal(seen.line - seen.clear, 6, "Katlo speaks six ticks after that");
  assert.match(h.shown(f).text, KATLO_FIRST);
  const [cameraTo, cameraAt] = f.camera.slice(cameras);
  const area = f.player.getArea();
  assert.deepEqual([cameraTo.args[0] - area.getBaseX() + 1392, cameraTo.args[1] - area.getBaseY() + 9472, cameraTo.args[2]], [1428, 9528, 660]);
  assert.deepEqual([cameraAt.args[0] - area.getBaseX() + 1392, cameraAt.args[1] - area.getBaseY() + 9472, cameraAt.args[2]], [1433, 9528, 659]);
  assert.deepEqual(tile(f), MET);
  assert.deepEqual(tile(f, own(f, QUEEN)), [1439, 9526, 1]);
  assert.deepEqual(tile(f, own(f, SERVIUS)), [1439, 9525, 1]);
  assert.deepEqual(tile(f, own(f, HASTA)), [1440, 9523, 1]);
  assert.deepEqual(tile(f, own(f, BATTLEAXE)), [1439, 9523, 1]);
  assert.deepEqual(tile(f, own(f, KATLO)), [1439, 9529, 1]);
});

test("the dwarves walk off, and after the last line the player stands in the real city at stage 28", async (t) => {
  const f = arrive(t);
  await begin(f);
  await readTo(f, LEAVE_AFTER);
  const cameras = f.camera.length;
  await h.continueLine(f);
  const from = f.tick;
  const dwarves = () => [ATTALA, KATLO].map((id) => tile(f, own(f, id))[1]);
  const [attala, katlo] = dwarves();
  while (dwarves()[0] === attala && f.tick < from + 5) tick(f);
  assert.deepEqual(dwarves(), [attala + 1, katlo + 1], "they step off together");
  while (f.camera.length === cameras && f.tick < from + 20) tick(f);
  assert.equal(f.tick - from, 8, "the second view");
  assert.ok(tile(f, own(f, ATTALA))[1] >= 9538 && tile(f, own(f, KATLO))[1] >= 9536, "both are walking north");
  while (!h.shown(f) && f.tick < from + 20) tick(f);
  assert.equal(f.tick - from, 10);
  assert.match(h.shown(f).text, /^So you've worked with the dwarves here before\?/);
  await readTo(f, LAST);
  assert.equal(h.stage(f), 27);
  await h.continueLine(f);
  assert.equal(h.stage(f), 28);
  assert.equal(f.screen, "black");
  h.ticks(f, 2);
  assert.deepEqual(real(f.player), MET);
  assert.equal(f.player.getArea(), null);
  f.songs.length = 0;
  h.ticks(f, 2);
  assert.deepEqual(f.songs, [UNDER_THE_MOUNTAIN], "the city's track once more with the picture");
  free(f, "after the meeting");
  assert.equal(h.shown(f), null);
});

/** Moments of the scene, as ticks after the copy opens and as talk. */
const MOMENTS = [
  ...[0, 1, 4, 5, 6, 7, 8, 10, 12, 13, 14].map((n) => [`${n} ticks in`, async (f) => h.ticks(f, n)]),
  ["in Katlo's talk", async (f) => readTo(f, /Then what can you tell me of these enemies/)],
  ...[0, 3, 7, 8, 9].map((n) => [`${n} ticks after the dwarves turn to go`, async (f) => { await readTo(f, LEAVE_AFTER); await h.continueLine(f); h.ticks(f, n); }]),
];
const ENDINGS = [0, 1, 2, 3].map((n) => [`${n} ticks into the way out`, async (f) => { await readTo(f, LAST); await h.continueLine(f); h.ticks(f, n); }]);

for (const [name, reach] of MOMENTS) {
  test(`${name}: a closed chat, a teleport, a death and a logout all leave the player free, and it can start again`, async (t) => {
    const closed = arrive(t);
    await begin(closed);
    await reach(closed);
    closed.player.getDialogueManager().reset();
    closed.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(closed, 4);
    free(closed, "closed chat");
    assert.deepEqual(real(closed.player), GATE);
    assert.equal(h.stage(closed), 27);
    await begin(closed);

    const moved = arrive(t);
    await begin(moved);
    await reach(moved);
    moved.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.ticks(moved, 4);
    free(moved, "teleport");
    assert.deepEqual(real(moved.player), [3222, 3218, 0]);

    const dead = arrive(t);
    await begin(dead);
    await reach(dead);
    dead.player.setHitpoints(0);
    dead.player.appendDeath();
    h.ticks(dead, 14);
    free(dead, "death");
    assert.ok(dead.player.getHitpoints() > 0);
    assert.notDeepEqual(real(dead.player), GATE);
    assert.equal(h.stage(dead), 27);

    const gone = arrive(t);
    await begin(gone);
    await reach(gone);
    h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
    assert.deepEqual(real(gone.player), GATE, "saved at the gate");
    assert.equal(sceneActors(gone), 0);
    assert.equal(h.stage(gone), 27);
  });
}

for (const [name, reach] of ENDINGS) {
  test(`${name}: a teleport, a death and a logout leave the player free at stage 28`, async (t) => {
    const moved = arrive(t);
    await begin(moved);
    await reach(moved);
    moved.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.ticks(moved, 6);
    free(moved, "teleport");
    assert.equal(h.stage(moved), 28);

    const dead = arrive(t);
    await begin(dead);
    await reach(dead);
    dead.player.setHitpoints(0);
    dead.player.appendDeath();
    h.ticks(dead, 14);
    free(dead, "death");
    assert.ok(dead.player.getHitpoints() > 0);

    const gone = arrive(t);
    await begin(gone);
    await reach(gone);
    h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
    assert.deepEqual(real(gone.player), MET);
    assert.equal(sceneActors(gone), 0);
    assert.equal(h.stage(gone), 28);
  });
}

test("a second click on the Queen during the fade changes nothing", async (t) => {
  for (const later of [1, 2, 3]) {
    const f = arrive(t);
    const queen = own(f, GATE_QUEEN).getIndex();
    const click = () => f.connection.dispatch([{ type: "npc_option", index: queen, clickType: 1 }]);
    await click();
    for (let i = 0; i < 20 && f.screen !== "black"; i++) h.tick(f);
    h.ticks(f, later - 1);
    await click();
    h.ticks(f, 20);
    assert.ok(own(f, KATLO), `${later} ticks later: the meeting goes on`);
    assert.match(h.shown(f)?.text ?? "", KATLO_FIRST, `${later} ticks later`);
    await readTo(f, LAST);
    await h.continueLine(f);
    h.ticks(f, 5);
    free(f, `${later} ticks later`);
    assert.equal(h.stage(f), 28);
  }
});

test("clicks to walk change nothing", async (t) => {
  const f = arrive(t);
  await begin(f);
  for (let i = 0; i < 15; i++) {
    const [x, y] = real(f.player);
    await f.connection.dispatch([{ type: "move", worldX: x, worldY: y - 2, modifierFlags: 0, run: true }]);
    h.tick(f);
  }
  assert.ok(own(f, KATLO), "the meeting goes on");
  assert.deepEqual(tile(f), MET);
  await readTo(f, LAST);
  await h.continueLine(f);
  h.ticks(f, 5);
  free(f, "after the meeting");
  assert.deepEqual(real(f.player), MET);
});

test("a drop packet at any moment of the arrival leaves the item in the pack", async (t) => {
  for (const n of [0, 3, 6, 9, 12, 14]) {
    const f = arrive(t);
    await begin(f);
    h.ticks(f, n);
    await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, opId: 7, option: "Drop", slot: 0, itemId: 995 }]);
    h.ticks(f, 4);
    assert.equal(f.player.getInventory().getAmount(995), 1, `${n} ticks in`);
    free(f, `${n} ticks in`);
    assert.deepEqual(real(f.player), GATE);
  }
});

test("a teleport or a death while the screen goes dark: no meeting, and the group still waits", async (t) => {
  for (const what of ["teleport", "death"]) {
    const f = arrive(t);
    await f.connection.dispatch([{ type: "npc_option", index: own(f, GATE_QUEEN).getIndex(), clickType: 1 }]);
    for (let i = 0; i < 20 && f.screen !== "black"; i++) h.tick(f);
    assert.equal(f.screen, "black");
    if (what === "teleport") f.player.moveTo(new h.core.Location(3222, 3218, 0));
    else { f.player.setHitpoints(0); f.player.appendDeath(); }
    h.ticks(f, 14);
    free(f, what);
    assert.equal(h.stage(f), 27);
  }
});

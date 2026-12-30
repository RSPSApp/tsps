// Run after `yarn build`: node --test tests/while-guthix-sleeps-early-cutscenes.test.cjs
//
// The five early While Guthix Sleeps cutscenes as rsprox 1698 (rev 226) captured them:
// the McGrubor pan (ticks 2017-2021), the interrogation (2343-2388), the Dark Squall
// development (3822-3910), the ladder guard into Surok's room (4771-4795) and Lucien's
// ambush (6341-6525; instance tiles translated by (-1118,-445)). Real player, plugins,
// cache and map through the quest capture harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const TILES = [[2657, 3503, 0], [2989, 3342, 0], [4142, 4854, 1], [2943, 3822, 1]];
const LADDER = 53370, LEDGE = 53288;
const ROBES = [29566, 29568, 29570];
let core;

before(async () => {
  h.key = "while_guthix_sleeps";
  await h.setup(TILES, { definitions: true });
  ({ core } = h);
});
after(() => h.teardown());

const own = (f, id) => [...core.World.getNpcs()].filter((n) => n && n.isRegistered() && n.getOwner?.() === f.player && (!id || n.getId() === id));

function actor(t, stage, at, dressed = false) {
  const f = h.actor(t, { stage, at, done: [] });
  f.cam = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraMoveArc", "sendCameraReset", "sendSong"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.cam.push([f.tick, name, ...args]); return send(...args); };
  }
  f.fades = [];
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => { const s = args[3]?.postScripts?.[0]; if (s?.scriptId === 948) f.fades.push([f.tick, s.args?.[1] ? "out" : "in"]); return mount(...args); };
  const closeSub = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (...args) => { f.fades.push([f.tick, "close"]); return closeSub(...args); };
  const closeMount = sender.closeSubInterfaceMount?.bind(sender);
  if (closeMount) sender.closeSubInterfaceMount = (...args) => { f.fades.push([f.tick, "close"]); return closeMount(...args); };
  if (dressed) for (const id of ROBES) f.player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}

const moves = (f) => f.cam.filter(([, n]) => n === "sendCameraMoveTo").map(([, , x, y, height]) => [x, y, height]);
const resets = (f) => f.cam.filter(([, n]) => n === "sendCameraReset");
const lastFade = (f) => f.fades.at(-1)?.[1];
const sameArea = (f, n) => !!n && !!n.getArea() && n.getArea() === f.player.getArea();

async function readTo(f, text) {
  for (let i = 0; i < 600; i++) {
    const line = h.shown(f);
    if (line?.text === text) return;
    if (line && line.text !== "") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never said: ${text}; said=${JSON.stringify(f.said.slice(-3))}`);
}

/** Continues lines until the chat closes. */
async function drain(f) {
  for (let idle = 0, i = 0; i < 400 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
}

test("McGrubor: the pan over the battle plays, then the camera is given back", (t) => {
  const f = actor(t, 200, [2657, 3503, 0]);
  h.ticks(f, 3);
  assert.ok(moves(f).some(([x, y, height]) => x === 2657 && y === 3516 && height === 650), JSON.stringify(moves(f)));
  assert.ok(moves(f).some(([x, y, height]) => x === 2657 && y === 3508 && height === 500), "the cycles pan");
  h.ticks(f, 25);
  assert.ok(resets(f).length > 0, "camera reset after the pan");
  assert.equal(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 6719).at(-1)?.args[1], 0, "minimap back on");
});

test("McGrubor: logging out inside the pan still resets the camera", (t) => {
  const f = actor(t, 200, [2657, 3503, 0]);
  h.ticks(f, 3);
  assert.ok(moves(f).length > 0);
  const before = resets(f).length;
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(resets(f).length > before, "logout released the camera");
});

test("McGrubor: leaving during the pan still resets the camera", (t) => {
  const f = actor(t, 200, [2657, 3503, 0]);
  h.ticks(f, 3);
  assert.ok(moves(f).length > 0);
  const before = resets(f).length;
  f.player.moveTo(new core.Location(2600, 3500, 0));
  h.ticks(f, 3);
  assert.ok(resets(f).length > before, "camera reset on leaving the battle area");
});

test("the interrogation: the cell camera plays over the dialogue and releases at the end", async (t) => {
  const f = actor(t, 240, [2989, 3342, 0]);
  const akrisae = own(f, 13543)[0];
  assert.ok(akrisae, "castle group spawned at login");
  await h.talk(f, akrisae);
  await readTo(f, "Over to you, Thaerisk.");
  h.ticks(f, 5);
  assert.ok(moves(f).some(([x, y, height]) => x === 2988 && y === 3339 && height === 315), JSON.stringify(moves(f)));
  const transformed = own(f, 13547);
  assert.equal(transformed.length, 1, "stranger staged (transformed captive)");
  assert.deepEqual([transformed[0].getLocation().getX(), transformed[0].getLocation().getY(), transformed[0].getLocation().getZ()], [2988, 3345, 0], "stranger staged in the cell");
  assert.ok(sameArea(f, own(f, 13513)[0]), "staged Thaerisk is in the player's scene");
  assert.ok(sameArea(f, transformed[0]), "staged stranger is in the player's scene");
  for (let i = 0; i < 40 && h.stage(f) < 250; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(h.stage(f), 250);
  assert.ok(sameArea(f, own(f, 13513)[0]), "staged Thaerisk survives the 250 advance inside the scene");
  await drain(f);
  h.ticks(f, 8);
  assert.ok(resets(f).length > 0, "camera reset when the scene ends");
  assert.ok(["in", "close"].includes(lastFade(f)), `fade released when the scene ends, last=${lastFade(f)} ${JSON.stringify(f.fades)}`);
  assert.equal(own(f, 13511).length, 1, "Thaerisk respawned at home after the scene");
  assert.ok(h.stage(f) >= 250, `quest advanced, stage ${h.stage(f)}`);
});

test("the interrogation: logging out mid-scene releases the camera", async (t) => {
  const f = actor(t, 240, [2989, 3342, 0]);
  const akrisae = own(f, 13543)[0];
  await h.talk(f, akrisae);
  await readTo(f, "Over to you, Thaerisk.");
  h.ticks(f, 5);
  const before = resets(f).length;
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(resets(f).length > before, "logout released the camera");
});

test("the development: Hazelmere's arrival plays inside the cutscene and releases", async (t) => {
  const f = actor(t, 340, [2989, 3342, 0]);
  const akrisae = own(f, 13543)[0];
  assert.ok(akrisae, "castle group spawned at login");
  await h.talk(f, akrisae);
  await readTo(f, "Hang on... did you hear that?");
  h.ticks(f, 5);
  assert.ok(moves(f).some(([x, y, height]) => x === 2987 && y === 3339 && height === 310), JSON.stringify(moves(f)));
  assert.ok(sameArea(f, own(f, 13544)[0]), "staged Akrisae is in the player's scene");
  assert.ok(sameArea(f, own(f, 13513)[0]), "staged Thaerisk is in the player's scene");
  let hazelmere = null;
  for (let i = 0; i < 300 && !hazelmere; i++) { hazelmere = own(f, 13564)[0]; if (!hazelmere) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); } }
  assert.ok(hazelmere, "Hazelmere spawned at the knock (message step CLZNsQ)");
  assert.ok(sameArea(f, hazelmere), "Hazelmere is in the player's scene");
  await drain(f);
  h.ticks(f, 15);
  assert.ok(resets(f).length > 0, "camera reset when the scene ends");
  assert.ok(["in", "close"].includes(lastFade(f)), `fade released when the scene ends, last=${lastFade(f)} ${JSON.stringify(f.fades)}`);
  assert.equal(own(f, 13543).length, 1, "Akrisae respawned at home after the scene");
  assert.equal(own(f, 13511).length, 1, "Thaerisk respawned at home after the scene");
});

for (const [name, leave] of [["accepts at the staged tile", false], ["refuses after leaving it", true]]) {
  test(`the development: Akrisae's Ice Mountain choice ${name}`, async (t) => {
    const f = actor(t, 340, [2989, 3342, 0]);
    const akrisae = own(f, 13543)[0];
    await h.talk(f, akrisae);
    await readTo(f, "If you want, I can speed things up a bit by teleporting you to Ice Mountain.");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.who, "menu");
    assert.equal(akrisae.isRegistered(), false);
    h.ticks(f, 12);
    assert.equal(h.stage(f), 400, "development advanced the castle chapter");
    assert.equal(f.player.busy(), false, "the scene released the player before choosing");
    if (leave) f.player.setLocation(new core.Location(2995, 3343, 0));
    await h.choose(f, "Yes.");
    h.ticks(f, 12);
    const tile = f.player.getLocation();
    assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], leave ? [2995, 3343, 0] : [3019, 3486, 0]);
    assert.equal(f.player.getAttribute("while-guthix-sleeps:ice-mountain-teleport") ?? 0, leave ? 0 : 1);
    assert.equal(h.shown(f), null);
  });
}


test("the ladder guard: the room camera plays, then the fight starts with the camera back", async (t) => {
  const f = actor(t, 580, [4142, 4854, 1], true);
  if (!own(f, 13566).length) h.spawn(f, 13566, [4143, 4855, 1]);
  f.player.moveTo(new core.Location(4141, 4854, 1));
  h.tick(f);
  await h.clickObject(f, LADDER, [4142, 4855]);
  await readTo(f, "Yes master!");
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.ok(moves(f).some(([x, y, height]) => x === 4139 && y === 4849 && height === 380), JSON.stringify(moves(f)));
  await drain(f);
  h.ticks(f, 6);
  assert.ok(own(f, 13482).length > 0, "Surok revealed for the fight");
  assert.ok(resets(f).length > 0, "camera reset as the fight starts");
});


test("the ladder guard: closing the chat during Surok's intro cannot soft-lock the player", async (t) => {
  const f = actor(t, 580, [4142, 4854, 1], true);
  if (!own(f, 13566).length) h.spawn(f, 13566, [4143, 4855, 1]);
  f.player.moveTo(new core.Location(4141, 4854, 1));
  h.tick(f);
  await h.clickObject(f, LADDER, [4142, 4855]);
  await readTo(f, "Who in the world are you?");
  const close = { player: f.player };
  h.PM.emitCustomEvent("interface:close", close);
  assert.equal(close.handled, true, "Escape/interface close is held during the intro");
  await drain(f);
  h.ticks(f, 6);
  assert.ok(own(f, 13482).length > 0, "Surok revealed for the fight after the held clicks");
  assert.ok(resets(f).length > 0, "camera reset as the fight starts");
});

test("Lucien's ambush: the translated camera plays over the confrontation and releases at the roof", async (t) => {
  const f = actor(t, 630, [2943, 3822, 1], true);
  await h.clickObject(f, LEDGE, [2943, 3822, 1]);
  h.ticks(f, 4);
  assert.ok(moves(f).some(([x, y, height]) => x === 2952 && y === 3817 && height === 650), JSON.stringify(moves(f)));
  assert.ok(own(f, 13525).length > 0, "Lucien staged");
  const lucien = own(f, 13525)[0];
  await drain(f);
  h.ticks(f, 8);
  assert.equal(h.stage(f), 650);
  assert.ok(resets(f).length > 0, "camera reset at the end");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [2957, 3819, 1], "player put down on the temple roof");
  assert.ok(["in", "close"].includes(lastFade(f)), `fade released at the ambush end, last=${lastFade(f)} ${JSON.stringify(f.fades)}`);
});

test("Lucien's ambush: logging out mid-scene releases the camera", async (t) => {
  const f = actor(t, 630, [2943, 3822, 1], true);
  await h.clickObject(f, LEDGE, [2943, 3822, 1]);
  h.ticks(f, 4);
  assert.ok(moves(f).length > 0);
  const before = resets(f).length;
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(resets(f).length > before, "logout released the camera");
});

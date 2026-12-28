// Run after `yarn build`: node --test tests/wgs-late-cutscenes.test.cjs
// While Guthix Sleeps late cutscenes, from rsprox 226/01698 (temple door, t8376-8438) and
// 226/01696 (Balance Elemental intro t551-608, Stone vision t1773-1807, epilogue t2153-2314):
// the captured camera shots are sent, and every way out releases the camera and controls.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const PUZZLE = "while-guthix-sleeps:temple-puzzle";
const FINAL_DOLMEN = "As the final dolmen rises into place, the giant door behind the stone circle slowly descends into the ground, opening the path to what lies beyond...";

before(() => h.setup([[4076, 4439], [4134, 4383], [2989, 3343], [1571, 5086], [4013, 4771], [3303, 3886]]));
after(() => h.teardown());

/** Records the camera packets the harness's own recorder does not. */
function recordCamera(f) {
  f.cam = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraMoveArc", "sendCameraRotateBy", "sendCameraRotateToCoordinate", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.cam.push({ tick: f.tick, name, args }); return original(...args); };
  }
  return f;
}
const camTo = (f, x, y, height) => f.cam.some((c) => c.name === "sendCameraMoveTo" && c.args[0] === x && c.args[1] === y && c.args[2] === height);
const camLook = (f, x, y, height) => f.cam.some((c) => c.name === "sendCameraLookAt" && c.args[0] === x && c.args[1] === y && c.args[2] === height);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

/** Seven dolmens placed, the eighth (Combat, 29545) in hand: the final placement shot. */
async function templeActor(t) {
  const f = recordCamera(h.actor(t, {
    stage: 770, at: [4076, 4439, 0], items: [29545],
    attributes: { [PUZZLE]: { types: [0, 1, 2, 3, 4, 5, 6, 7], ingredients: Array.from({ length: 8 }, () => []), finished: 255, placed: 127, revealed: 255 } },
  }));
  h.PM.emitCustomEvent("wgs:enter-temple", { player: f.player });
  f.player.setLocation(new h.core.Location(4076, 4439, 0));
  return f;
}

test("the final dolmen plays the captured door shot, then the door opens south of the circle", async (t) => {
  const f = await templeActor(t);
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: 29545, target: { kind: "loc", id: 54083, x: 4075, y: 4436 } });
  for (let i = 0; i < 30 && !camTo(f, 4076, 4444, 720); i++) h.tick(f);
  assert.ok(camTo(f, 4076, 4444, 720), JSON.stringify(f.cam));
  assert.ok(camLook(f, 4076, 4435, 320), JSON.stringify(f.cam));
  assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 9047), "dolmen sound");
  assert.ok(f.messages.some((m) => m.text === FINAL_DOLMEN), JSON.stringify(f.messages));
  for (let i = 0; i < 30 && h.stage(f) !== 800; i++) h.tick(f);
  assert.equal(h.stage(f), 800);
  assert.deepEqual(at(f), [4076, 4423, 0]);
  assert.ok(f.cam.some((c) => c.name === "sendCameraReset"), "camera released");
});

test("logging out during the door shot leaves the stage at 770 for a clean re-entry", async (t) => {
  const f = await templeActor(t);
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: 29545, target: { kind: "loc", id: 54083, x: 4075, y: 4436 } });
  for (let i = 0; i < 30 && !camTo(f, 4076, 4444, 720); i++) h.tick(f);
  assert.ok(camTo(f, 4076, 4444, 720), JSON.stringify(f.cam));
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 10);
  assert.equal(h.stage(f), 770);
});

test("teleporting out during the final dolmen shot restores the minimap", async (t) => {
  const f = await templeActor(t);
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: 29545, target: { kind: "loc", id: 54083, x: 4075, y: 4436 } });
  for (let i = 0; i < 30 && f.player.getPacketSender().getVarbit(6719) !== 2; i++) h.tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 2, "minimap hidden by the final shot");
  f.player.moveTo(new h.core.Location(3000, 3000, 0));
  h.ticks(f, 5);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 0, "minimap restored on leaving the temple");
});

test("approaching the Stone plays the Balance Elemental intro shots before the fight", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 800, at: [4110, 4390, 0] }));
  h.PM.emitCustomEvent("wgs:approach-stone", { player: f.player });
  await h.converse(f, async () => h.ticks(f, 45));
  assert.ok(camTo(f, 4121, 4390, 500), JSON.stringify(f.cam));
  assert.ok(camLook(f, 4109, 4388, 300), JSON.stringify(f.cam));
  assert.ok(f.cam.some((c) => c.name === "sendCameraMoveArc" && c.args[0] === 4117 && c.args[1] === 4387 && c.args[2] === 4116 && c.args[3] === 4383 && c.args[4] === 1210), JSON.stringify(f.cam));
  assert.ok(f.cam.some((c) => c.name === "sendCameraMoveArc" && c.args[0] === 4119 && c.args[4] === 950), JSON.stringify(f.cam));
  assert.ok(f.said.some((s) => s.text.includes("In the name of Guthix, what rights do you have here?")), JSON.stringify(f.said));
  assert.equal(h.stage(f), 805);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 0, "minimap released");
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene status released");
});

test("logging out during the Balance intro leaves the stage at 800", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 800, at: [4110, 4390, 0] }));
  h.PM.emitCustomEvent("wgs:approach-stone", { player: f.player });
  h.ticks(f, 10);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 50);
  assert.equal(h.stage(f), 800);
  assert.ok(!f.said.some((s) => s.text.includes("In the name of Guthix")), "the delayed dialogue never starts for a logged-out player");
});

test("touching the Stone plays the vision shots and releases the cutscene when it fades to black", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 820, at: [4134, 4380, 0] }));
  h.PM.emitCustomEvent("wgs:approach-stone", { player: f.player });
  await h.clickObject(f, 53823, [4139, 4383]);
  const visited = new Set();
  let vInScene = false;
  for (let i = 0, idle = 0; i < 600 && idle < 12; i++) {
    visited.add(at(f).join(","));
    const v = [...h.core.World.getNpcs().stream()].find((n) => n?.isRegistered() && n.getOwner?.() === f.player && n.getId() === 13593);
    if (v && at(f)[0] === 4013 && at(f)[1] === 4777) vInScene = !!v.getArea() && v.getArea() === f.player.getArea();
    if (h.shown(f)) { idle = 0; await h.continueLine(f); } else { idle++; h.tick(f); }
  }
  h.ticks(f, 5);
  assert.ok(camTo(f, 4012, 4778, 600), JSON.stringify(f.cam));
  assert.ok(camLook(f, 4004, 4767, 200), JSON.stringify(f.cam));
  assert.ok(camTo(f, 3303, 3886, 1150), JSON.stringify(f.cam));
  assert.ok(camTo(f, 3545, 10393, 1000), JSON.stringify(f.cam));
  assert.ok(camTo(f, 4120, 4383, 1100), JSON.stringify(f.cam));
  assert.ok(camLook(f, 4139, 4383, 500), JSON.stringify(f.cam));
  assert.ok(visited.has("4013,4777,0"), `player moved to V for the first shot, visited=${[...visited].join(" ")}`);
  assert.ok(vInScene, "V is in the player's area at the first shot");
  assert.ok(visited.has("3302,3886,0"), `player moved to the Demonic Ruins shot, visited=${[...visited].join(" ")}`);
  assert.ok(visited.has("3545,10392,0"), `player moved to the Lithkren shot, visited=${[...visited].join(" ")}`);
  assert.ok(visited.has("4122,4383,0"), `player back at the Stone for the last shot`);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene status released at the fade to black");
  assert.equal(h.stage(f), 850, "drained dialogue runs on into the demon fight after the vision");
  assert.deepEqual(at(f), [4137, 4383, 0], "player put back at the Stone as the vision ends");
});

test("the epilogue plays the dragonkin shots and completes the quest back in Falador", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  const event = { player: f.player, text: "And the world will be safe once more." };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  assert.equal(typeof event.after, "function");
  event.after();
  h.ticks(f, 140);
  assert.ok(camTo(f, 1567, 5062, 710), JSON.stringify(f.cam));
  assert.ok(camTo(f, 1567, 5092, 710), "the long cycles move");
  assert.ok(f.cam.some((c) => c.name === "sendCameraMoveArc" && c.args[0] === 1570 && c.args[4] === 710), JSON.stringify(f.cam));
  const kin = [...h.core.World.getNpcs().stream()].filter((n) => n?.getOwner?.() === f.player && [13583, 13584, 13585].includes(n.getId()));
  assert.deepEqual(kin.map((n) => n.getId()).sort(), [13583, 13584, 13585]);
  assert.equal(h.stage(f), 880, "quest not complete mid-epilogue");
  h.ticks(f, 25);
  assert.deepEqual(at(f), [2989, 3341, 0]);
  assert.equal(h.stage(f), 900);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene status released");
});

test("without Dragon Slayer II the epilogue does not play and the line completes the quest", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: [] }));
  const event = { player: f.player, text: "And the world will be safe once more." };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  assert.equal(typeof event.after, "function");
  event.after();
  assert.equal(h.stage(f), 900, "quest completes on the line's continue");
  h.ticks(f, 20);
  assert.ok(!camTo(f, 1567, 5062, 710), "no epilogue shots without DS2");
});

test("with Dragon Slayer II the kin chat lines are skipped for the overhead epilogue", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  for (const text of ["Zorgoth?", "Yes! The dragonkin will rise once more!"]) {
    const event = { player: f.player, text };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    assert.equal(event.skip, true, `chat copy skipped: ${text}`);
  }
  const g = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: [] }));
  const plain = { player: g.player, text: "Zorgoth?" };
  h.PM.emitCustomEvent("npc-dialogue:line", plain);
  assert.notEqual(plain.skip, true, "no epilogue, no skip without DS2");
});

test("logging out during the epilogue leaves the stage at 880 and returns the player to Falador at login", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  const event = { player: f.player, text: "And the world will be safe once more." };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  event.after();
  h.ticks(f, 20);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 5);
  assert.equal(h.stage(f), 880);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.tick(f);
  assert.deepEqual(at(f), [2989, 3343, 0]);
});

test("dying during the epilogue leaves the stage at 880 past the original completion time", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  let afterCalls = 0;
  const event = { player: f.player, text: "And the world will be safe once more.", after: () => afterCalls++ };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  event.after();
  h.ticks(f, 20);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40 && at(f)[0] >= 1540 && at(f)[0] <= 1585 && at(f)[1] >= 5055 && at(f)[1] <= 5110; i++) h.tick(f);
  const respawn = at(f);
  assert.notDeepEqual(respawn, [1571, 5086, 0], "the death took the player out of the epilogue");
  h.ticks(f, 170);
  assert.equal(h.stage(f), 880, "the interrupted epilogue never completes the quest");
  assert.equal(afterCalls, 0, "the line's own continue never runs for the interrupted scene");
  assert.deepEqual(at(f), respawn, "the delayed completion does not move the player to Falador");
});

test("dying in the epilogue fade leaves the stage at 880 past the original completion time", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  let afterCalls = 0;
  const event = { player: f.player, text: "And the world will be safe once more.", after: () => afterCalls++ };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  event.after();
  h.ticks(f, 153);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40 && at(f)[0] >= 1540 && at(f)[0] <= 1585 && at(f)[1] >= 5055 && at(f)[1] <= 5110; i++) h.tick(f);
  const respawn = at(f);
  assert.notDeepEqual(respawn, [1571, 5086, 0], "the death took the player out of the epilogue");
  h.ticks(f, 20);
  assert.equal(h.stage(f), 880, "death in the final fade never completes the quest");
  assert.equal(afterCalls, 0, "the line's own continue never runs for the interrupted scene");
  assert.deepEqual(at(f), respawn, "the delayed return does not move the player to Falador");
});

test("leaving the epilogue area leaves the stage at 880 past the original completion time", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 880, at: [2989, 3343, 0], done: ["dragon_slayer_ii"] }));
  let afterCalls = 0;
  const event = { player: f.player, text: "And the world will be safe once more.", after: () => afterCalls++ };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  event.after();
  h.ticks(f, 20);
  f.player.moveTo(new h.core.Location(2989, 3343, 0));
  h.ticks(f, 5);
  const away = at(f);
  h.ticks(f, 165);
  assert.equal(h.stage(f), 880, "the abandoned epilogue never completes the quest");
  assert.equal(afterCalls, 0, "the line's own continue never runs for the abandoned scene");
  assert.deepEqual(at(f), away);
});

test("ordinary logins inside the vision boxes keep their saved location, on any plane", async (t) => {
  for (const saved of [[4013, 4777, 0], [3302, 3886, 0], [3545, 10392, 0], [4013, 4777, 1], [3302, 3886, 2], [3545, 10392, 1], [1571, 5086, 1]]) {
    const f = h.actor(t, { stage: 0, at: saved });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    h.tick(f);
    assert.deepEqual(at(f), saved, `an ordinary login saved at ${saved} stays there`);
  }
});

test("a login saved inside an active vision recovers once, then ordinary logins stay put", async (t) => {
  const f = recordCamera(h.actor(t, { stage: 820, at: [4134, 4380, 0] }));
  h.PM.emitCustomEvent("wgs:approach-stone", { player: f.player });
  await h.clickObject(f, 53823, [4139, 4383]);
  for (let i = 0; i < 600 && at(f).join(",") !== "4013,4777,0"; i++) {
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  assert.deepEqual(at(f), [4013, 4777, 0], "the vision carried the player to V");
  assert.ok(f.player.getAttribute("while-guthix-sleeps:stone-vision"), "the recovery marker is recorded while the vision is active");
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.tick(f);
  assert.deepEqual(at(f), [3229, 9527, 2], "the interrupted vision is recovered at the chasm rim");
  assert.ok(!f.player.getAttribute("while-guthix-sleeps:stone-vision"), "recovery consumes the marker");
  f.player.setLocation(new h.core.Location(4013, 4777, 0));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.tick(f);
  assert.deepEqual(at(f), [4013, 4777, 0], "a later ordinary login in the same box stays put");
});

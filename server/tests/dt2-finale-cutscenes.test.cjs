// DT2 finale cutscenes as rsprox 1703 plays them: the altar shot (16419), Smith's betrayal
// shot (17314), the horn-room pan and its arcs through the Mahjarrat arrivals (17356-17548),
// and the aftermath shots (17914-17976). Each drives the real Finale entry point and asserts
// the captured camera packets (translated into the final room's copy) and the release.
const assert = require("node:assert/strict");
const { test } = require("node:test");

class Location {
  constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
  clone() { return new Location(this.x, this.y, this.z); }
  equals(o) { return !!o && this.x === o.getX() && this.y === o.getY() && this.z === o.getZ(); }
}

function fixture() {
  const record = [];
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => { record.push([key, ...args]); return sender; },
  });
  const timers = [];
  let now = 0;
  class Task {
    constructor(ticks) { this.delay = ticks; }
    stop() { this.stopped = true; }
  }
  const finalArea = {
    tile: (x, y, z = 0) => new Location(8192 + x, 1600 + y, z),
    add() {}, leave() {}, destroy() {}, isDestroyed: () => false, entities: [],
  };
  const vaultArea = {
    tile: (x, y, z = 0) => new Location(3904 + x, 9600 + y, z),
    add() {}, leave() {}, destroy() {}, isDestroyed: () => false, entities: [],
  };
  const spawnedNpcs = [], removedNpcs = [], transcripts = [], talks = [], statements = [];
  const state = { stage: 11, trial: false, wightsStarted: false };
  const fakeNpc = (id, x, y, z = 0) => ({
    id, form: id, location: new Location(x, y, z), said: [],
    setPositionToFace(tile) { this.facing = tile; },
    setNpcTransformationId(next) { this.form = next; },
    performAnimation() {}, performGraphic() {}, forceChat(text) { this.said.push(text); },
    isRegistered: () => true, getLocation() { return this.location; },
    getHitpoints: () => 450, getArea: () => null,
  });
  const smith = fakeNpc(12292, 3932, 9631, 1);
  const player = {
    attrs: new Map(), location: new Location(3106, 9248, 0), privateArea: null,
    getAttribute(k) { return this.attrs.get(k); },
    setAttribute(k, v) { if (v === undefined) this.attrs.delete(k); else this.attrs.set(k, v); },
    getLocation: () => player.location,
    moveTo(loc) { player.location = loc; },
    getPrivateArea: () => player.privateArea,
    getPacketSender: () => sender,
    getMovementQueue: () => ({ reset() {}, setBlockMovement: () => ({ reset() {} }), addCheckpoint() {} }),
    getDialogueManager: () => ({ reset() {}, isActive: () => true }),
    getInventory: () => ({ getAmount: () => 0, getFreeSlots: () => 28, adds() {}, deleteNumber() {}, refreshItems() {} }),
    getEquipment: () => ({ getAmount: () => 0, refreshItems() {} }),
    getBanks: () => [],
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    getHitpoints: () => 99, isRegistered: () => true,
    getUsername: () => "Blurite Rock", getDisplayName: () => "Blurite Rock",
    setPositionToFace() {}, performAnimation() {}, performGraphic() {}, sendMessage() {},
  };
  const core = {
    Location, Task,
    TaskManager: { submit: (task) => timers.push({ task, left: task.delay ?? 1 }), cancelTasks() {} },
    Animation: class { constructor(id) { this.id = id; } },
    Graphic: class { constructor(id) { this.id = id; } },
    GameObject: class { constructor(id, location) { this.id = id; this.location = location; } setOwner() {} },
    ObjectManager: { register() {}, deregister() {} },
    World: { getAddNPCQueue: () => [], getRemoveNPCQueue: () => [] },
    StatementDialogue: { send: (p, text) => statements.push(text) },
    NpcDialogue: class { constructor(...a) { this.args = a; } sendHeld() {} },
    Projectile: class { sendProjectile() {} },
    Area: class { constructor(b) { this.boundaries = b; } },
    Boundary: class { constructor(...a) { this.args = a; } },
    ObjectIdentifiers: { ALTAR_91: 48780 },
    Skill: { ATTACK: 0 },
    Bank: {},
  };
  const handlers = new Map();
  const on = (name) => (event, handler) => {
    const fn = typeof event === "string" ? handler : event;
    const key = typeof event === "string" ? event : name;
    if (!handlers.has(key)) handlers.set(key, []);
    handlers.get(key).push(fn);
  };
  const api = {
    core,
    persistAttribute() {}, registerArea() {},
    onCustomEvent: on("custom"), onNpcDialogueCondition() {}, onNpcDialogueVariant() {},
    onNpcInteraction() {}, onNpcBeforeDeath() {}, onGroundItemPickup() {}, onCanBankItem() {},
    emitCustomEvent() {}, sendMultiChatboxPrompt() {},
    spawnNpc: (spec) => { const npc = fakeNpc(spec.id, spec.x, spec.y, spec.z ?? 0); spawnedNpcs.push(npc); return npc; },
    removeNpc: (npc) => removedNpcs.push(npc),
  };
  const A = {};
  for (const k of ["FINAL_CELL_CHEST", "FINAL_FIGURE_STARTED", "FINAL_CELL_ACTIVE", "FINAL_CELL_GATE_OPENED", "FINAL_FIGURE_DEFEATED", "FINAL_ROOM", "FINAL_WIGHTS_STARTED", "FINAL_WIGHTS_COMPLETE", "FINAL_AFTERMATH_PROGRESS", "REWARD_LAMP_USED", "FINAL_CELL_OPEN", "FINAL_CELL_GEAR"]) A[k] = "attr:" + k;
  const dt2 = {
    I: { HAIR_CLIP_3: 28408, RING_OF_VISIBILITY: 28328, RING_OF_SHADOWS: 28330, RING_OF_SHADOWS_UNCHARGED_: 28329, ANCIENT_LAMP: 28411 },
    N: {
      MYSTERIOUS_FIGURE_2: 12297, MYSTERIOUS_FIGURE_3: 12298, MYSTERIOUS_FIGURE_5: 12301,
      ASGARNIA_SMITH_3: 12292, DR_BANIKAN_2: 12294, AZZANADRA_3: 12305, AZZANADRA_4: 12306,
      HAZEEL_6: 12302, ENAKHRA_4: 12309, AKTHANAKOS_2: 12311, SLISKE: 12314, SLISKE_2: 12315,
      GUTHAN_THE_INFESTED_2: 12324, DHAROK_THE_WRETCHED_2: 12323, AHRIM_THE_BLIGHTED_2: 12322,
      TORAG_THE_CORRUPTED_2: 12326, KARIL_THE_TAINTED_2: 12325, VERAC_THE_DEFILED_2: 12327,
    },
    S: { STARTED: 1, CHAPTERS: 7, FINALE: 11, COMPLETE: 12 },
    PAGE: "Desert Treasure II - The Fallen Empire", attrs: A,
    quest: () => ({ isComplete: () => false }),
    spawned: () => fixtureSpawned,
    stage: () => state.stage, has: () => false,
    statement: (p, text) => statements.push(text), itemStatement() {},
    talk: (p, npcId, variant) => talks.push({ npcId, variant }),
    syncNativeProgress() {}, inLastMedallionTrial: () => state.trial,
    lastMedallion: () => 28407, lastMedallionUnclaimed: () => false,
    storeFinalCellGear() {}, restoreFinalCellGear: () => true,
    spawnFinalFigure() {}, dismissFinalFigure() {},
    enterVault: () => { player.privateArea = vaultArea; return vaultArea; },
    vaultSmith: () => smith,
    giveSmithLastMedallion() {},
    enterFinalRoom: () => { player.privateArea = finalArea; return finalArea; },
    spawnFinalActor: (p, id, x, y) => { const t = finalArea.tile(x - 3264, y - 6400, 0); const npc = fakeNpc(id, t.x, t.y, 0); spawnedNpcs.push(npc); return npc; },
    startFinalWights: () => { state.wightsStarted = true; },
    setFinalAftermath: (p, v) => p.setAttribute(A.FINAL_AFTERMATH_PROGRESS, v),
    rewardFinalQuest() {},
    talkAftermath: (p, npcId) => talks.push({ npcId, variant: "the-desert-treasure-aftermath" }),
    startTranscript: (_api, p, npcId, page, variant) => { transcripts.push({ npcId, variant }); return true; },
  };
  const fixtureSpawned = new Map();
  require("../plugins/quests/QuestScenes").init(core);
  const finale = require("../plugins/quests/dt2/Finale.DesertTreasureII")(api, dt2);
  // The quest's close guard, wired as DesertTreasureII.Quest wires it over inDt2Scene: while a
  // finale chat holds the camera, Escape and world clicks do nothing.
  require("../plugins/quests/QuestScenes").holdSceneClicks(api, (p) => finale.holdsCutscene(p) && p.getDialogueManager()?.isActive?.() === true);
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      now++;
      for (const timer of timers.filter((t) => --t.left <= 0)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.task.execute();
      }
    }
  };
  const fire = (name, event) => (handlers.get(name) ?? []).forEach((h) => h(event));
  const sent = (name) => record.filter(([m]) => m === name);
  const varbit = (id) => sent("sendVarbit").filter(([, v]) => v === id).at(-1)?.[2];
  const cam = (name, x, y, h) => sent(name).some(([, a, b, c]) => a === x && b === y && c === h);
  const released = () => varbit(542) === 0 && sent("sendCameraReset").length > 0;
  return { api, core, dt2, A, finale, player, record, tick, fire, sent, varbit, cam, released, state, transcripts, talks, spawnedNpcs, removedNpcs, finalArea, vaultArea, statements };
}

test("altar: the captured shot over the Figure, held through her lines, reset as the fight starts", () => {
  const f = fixture();
  f.state.stage = 7; f.state.trial = true;
  f.player.setAttribute(f.A.FINAL_CELL_ACTIVE, true);
  f.player.setAttribute(f.A.FINAL_CELL_CHEST, true);
  f.finale.handleObject({ player: f.player, objectId: 48780, location: { x: 3086, y: 9259, z: 0 } }, 48780, "inspect");
  f.tick(3);
  assert.equal(f.varbit(542), 1, "cutscene_status on at [16418]");
  f.tick(1);
  assert.ok(f.cam("sendCameraMoveTo", 3081, 9263, 540), "[16419] move (3081,9263) h540");
  assert.ok(f.cam("sendCameraLookAt", 3100, 9257, 240), "[16419] look (3100,9257) h240");
  f.tick(6);
  assert.equal(f.transcripts.length, 1, "the altar talk starts");
  const line = { player: f.player, text: "Very well...", npcId: 12298, step: { type: "line", speaker: "Mysterious Figure" } };
  f.fire("npc-dialogue:line", line);
  line.after();
  f.tick(2);
  assert.ok(f.released(), "camera reset and cutscene off as the fight instance loads [16443]");
});

test("altar: a death mid-talk releases the camera and choices, and the fight never starts", () => {
  const f = fixture();
  f.state.stage = 7; f.state.trial = true;
  f.player.setAttribute(f.A.FINAL_CELL_ACTIVE, true);
  f.player.setAttribute(f.A.FINAL_CELL_CHEST, true);
  f.finale.handleObject({ player: f.player, objectId: 48780, location: { x: 3086, y: 9259, z: 0 } }, 48780, "inspect");
  f.tick(10);
  assert.equal(f.varbit(542), 1);
  f.finale.handleDeath(f.player);
  assert.ok(f.released(), "death gives the camera and tabs back");
  f.tick(4);
  assert.equal(f.player.getAttribute(f.A.FINAL_FIGURE_STARTED), undefined, "no fight starts after the respawn");
});

test("betrayal and horn room: the vault shot, the smoke-bomb reset, then the pan and arcs to the wights", () => {
  const f = fixture();
  f.finale.startBetrayal(f.player);
  f.tick(4);
  assert.ok(f.cam("sendCameraMoveTo", 3925, 9631, 700), "[17314] move (3925,9631) h700");
  assert.ok(f.cam("sendCameraLookAt", 3937, 9631, 10), "[17314] look (3937,9631) h10");
  assert.equal(f.varbit(542), 1, "cutscene on for the betrayal [17313]");
  f.tick(5);
  assert.equal(f.transcripts.length, 1, "Smith's lines play");
  const bomb = { player: f.player, stepId: "lnBBaf" };
  f.fire("npc-dialogue:action", bomb);
  f.tick(15);
  assert.ok(f.released(), "smoke bomb: cutscene off and camera reset at the landing [17345]");
  assert.deepEqual([f.player.location.x, f.player.location.y], [3165, 6431], "lands at the vault steps");
  f.tick(5); // the smoke scene's last step (+20, the fade close) ends it before the steps can be climbed
  f.finale.resumeHornRoom(f.player);
  f.tick(3);
  // Final-room copy tiles: instance (8192,1600) + local (source - 3264,6400).
  assert.ok(f.cam("sendCameraMoveTo", 8192 + 32, 1600 + 36, 420), "[17356] move (3296,6436) h420 in the copy");
  assert.ok(f.cam("sendCameraLookAt", 8192 + 32, 1600 + 25, 220), "[17356] look (3296,6425) h220");
  f.tick(9);
  assert.ok(f.sent("sendCameraMoveTo").some(([, x, y, h, m]) => x === 8192 + 32 && y === 1600 + 39 && h === 420 && m.cycles === 90), "[17365] glide to (3296,6439) over 90 cycles");
  f.tick(2);
  assert.ok(f.sent("sendCameraMoveArc").some(([, cx, cy, dx, dy, h, c]) => cx === 8192 + 33 && cy === 1600 + 40 && dx === 8192 + 38 && dy === 1600 + 42 && h === 420 && c === 270), "[17367] arc centre (3297,6440) to (3302,6442)");
  f.tick(4);
  assert.equal(f.transcripts.length, 2, "the horn-room talk starts");

  const action = (stepId) => f.fire("npc-dialogue:action", { player: f.player, stepId });
  action("OKeago");
  assert.ok(f.sent("sendCameraMoveArc").some(([, cx, cy, dx, dy, h, c]) => h === 850 && c === 240), "[17376] high arc at varbit 2");
  f.fire("npc-dialogue:line", { player: f.player, text: "Do you feel that? There's a power radiating off it unlike anything I've felt before...", step: { type: "line", speaker: "Asgarnia Smith" }, pages: [{ variants: ["the-desert-treasure-disputes-of-the-mahjarrat"] }] });
  assert.ok(f.sent("sendCameraMoveTo").some(([, , , h, m]) => h === 370 && m.cycles === 150), "[17388] glide to (3296,6436) h370");
  f.fire("npc-dialogue:line", { player: f.player, text: "Its rediscovery would be revolutionary, but there's just one problem...", step: { type: "line", speaker: "Mysterious Voice" }, pages: [{ variants: ["the-desert-treasure-disputes-of-the-mahjarrat"] }] });
  assert.ok(f.sent("sendCameraRotateBy").some(([, pitch, yaw, c]) => pitch === 0 && yaw === 640 && c === 240), "[17402] turn by 640");
  action("CQXcy8");
  assert.ok(f.sent("sendCameraRotateBy").some(([, pitch, yaw, c]) => yaw === 304 && c === 210), "[17429] turn by 304 with Hazeel");
  action("F2TgOo");
  assert.ok(f.sent("sendCameraMoveTo").some(([, , , h, m]) => h === 580 && m.cycles === 120), "[17442] glide to (3296,6446) h580");
  action("P2nG_c");
  assert.ok(f.sent("sendCameraMoveTo").some(([, , , h, m]) => h === 560 && m.cycles === 300), "[17460] pan to (3296,6432) h560");
  assert.ok(f.sent("sendCameraRotateToCoordinate").some(([, x, y, h]) => x === 8192 + 32 && y === 1600 + 63 && h === 120), "[17460] looking up at (3296,6463) h120");
  action("FG6aPB");
  f.tick(8);
  assert.ok(f.sent("sendCameraMoveArc").some(([, cx, cy, dx, dy, h, c]) => cx === 8192 + 35 && cy === 1600 + 34 && dx === 8192 + 37 && dy === 1600 + 38 && h === 810 && c === 240), "[17548] arc centre (3299,6434) to (3301,6438) h810");
  assert.ok(f.sent("sendCameraRotateBy").some(([, pitch, yaw, c]) => pitch === 62 && yaw === 212 && c === 240), "[17548] pitch 62 yaw 212");
  const resets = f.sent("sendCameraReset").length;
  action("2at3Ae");
  assert.ok(f.sent("sendCameraReset").length > resets && f.varbit(542) === 0, "wights: cutscene off, camera reset [17576]");
  assert.ok(f.state.wightsStarted, "the wight trial starts");
});

test("horn room: a death during the talk releases the camera", () => {
  const f = fixture();
  f.finale.resumeHornRoom(f.player);
  f.tick(18);
  assert.equal(f.varbit(542), 1);
  f.finale.handleDeath(f.player);
  assert.ok(f.released(), "death in the horn dialogue gives camera and tabs back");
});

test("aftermath: the group shot, Sliske's farewell glide and pan, then the static room reset", () => {
  const f = fixture();
  f.player.privateArea = f.finalArea;
  f.finale.wightsDefeated(f.player);
  f.tick(2);
  assert.ok(f.cam("sendCameraMoveTo", 8192 + 37, 1600 + 38, 800), "[17914+] move (3301,6438) h800 in the copy");
  assert.ok(f.cam("sendCameraLookAt", 8192 + 30, 1600 + 52, 100), "look (3294,6452) h100");
  assert.equal(f.varbit(542), 1, "cutscene on as the wights fall");
  f.tick(2);
  assert.equal(f.talks.length, 1, "the aftermath talk starts");
  const action = (stepId) => { const e = { player: f.player, stepId }; f.fire("npc-dialogue:action", e); return e; };
  action("acAj3M");
  assert.ok(f.sent("sendCameraMoveTo").some(([, , , h, m]) => h === 575 && m.cycles === 90), "glide to (3301,6438) h575 before the speech");
  assert.ok(f.sent("sendCameraRotateBy").some(([, , yaw, c]) => yaw === 68 && c === 90), "the small turn with it");
  const leaving = action("nMmtg3");
  assert.ok(f.sent("sendCameraMoveArc").some(([, cx, cy, dx, dy, h, c]) => cx === 8192 + 36 && cy === 1600 + 44 && dx === 8192 + 34 && dy === 1600 + 49 && h === 520 && c === 300), "the pan to the group as Sliske leaves");
  assert.ok(f.sent("sendCameraRotateBy").some(([, pitch, yaw]) => pitch === 31 && yaw === 740), "pitch 31 yaw 740");
  assert.equal(typeof leaving.wait, "function", "Sliske's leaving still holds the talk");
  const toStatic = action("THImb4");
  let resumed = false;
  toStatic.wait(() => { resumed = true; });
  f.tick(6);
  assert.ok(f.released(), "the rebuild: cutscene off and camera reset [17976]");
  assert.deepEqual([f.player.location.x, f.player.location.y], [3296, 6442], "in the static aftermath room");
  f.tick(4);
  assert.ok(resumed, "the talk carries on in the static room");
});

test("aftermath: a death during Sliske's speech releases the camera", () => {
  const f = fixture();
  f.player.privateArea = f.finalArea;
  f.finale.wightsDefeated(f.player);
  f.tick(4);
  assert.equal(f.varbit(542), 1);
  f.finale.handleDeath(f.player);
  assert.ok(f.released(), "death gives camera and tabs back");
});

test("betrayal, horn room and aftermath: Escape and world clicks cannot close a chat that holds the camera", () => {
  const held = (f, label) => {
    assert.equal(f.finale.holdsCutscene(f.player), true, `${label}: the chat holds the cutscene`);
    for (const name of ["interface:close", "player:world-input"]) {
      const event = { player: f.player, handled: false };
      f.fire(name, event);
      assert.equal(event.handled, true, `${label}: ${name} is held, so the chat cannot be dropped mid-scene`);
    }
  };
  const free = (f, label) => {
    assert.equal(f.finale.holdsCutscene(f.player), false, `${label}: the cutscene is released`);
    for (const name of ["interface:close", "player:world-input"]) {
      const event = { player: f.player, handled: false };
      f.fire(name, event);
      assert.equal(event.handled, false, `${label}: ${name} is ordinary again`);
    }
  };
  { // betrayal: held through Smith's lines, free from the smoke bomb's landing
    const f = fixture();
    f.finale.startBetrayal(f.player);
    f.tick(9);
    assert.equal(f.transcripts.length, 1, "betrayal: Smith's lines are playing");
    held(f, "betrayal");
    f.fire("npc-dialogue:action", { player: f.player, stepId: "lnBBaf" });
    f.tick(15);
    free(f, "betrayal after the smoke bomb");
  }
  { // horn room: held through the Mahjarrat arrivals
    const f = fixture();
    f.finale.resumeHornRoom(f.player);
    f.tick(18);
    assert.equal(f.transcripts.length, 1, "horn room: the talk is playing");
    held(f, "horn room");
    f.finale.handleDeath(f.player);
    free(f, "horn room after a death");
  }
  { // aftermath: held through Sliske's speech
    const f = fixture();
    f.player.privateArea = f.finalArea;
    f.finale.wightsDefeated(f.player);
    f.tick(4);
    assert.equal(f.talks.length, 1, "aftermath: Sliske's speech is playing");
    held(f, "aftermath");
    f.finale.handleDeath(f.player);
    free(f, "aftermath after a death");
  }
});

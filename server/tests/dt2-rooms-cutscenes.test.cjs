// DT2 room cutscenes as rsprox 1703 plays them: the vault walk-in (ticks 723-752), the Whisperer
// cathedral entry (15802-15833) and, in dt2-sucellus-prison.test.cjs, the frozen Jhallan ending
// (10128-10143). Each drives the real entry point and asserts the captured camera and the release.
const test = require("node:test");
const assert = require("node:assert/strict");

class Location {
  constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; }
  getY() { return this.y; }
  getZ() { return this.z; }
  clone() { return new Location(this.x, this.y, this.z); }
  equals(other) { return other && this.x === other.getX() && this.y === other.getY() && this.z === other.getZ(); }
}

function clock() {
  let now = 0;
  const timers = [];
  return {
    nextTicks: (_p, ticks, action) => timers.push({ at: now + ticks, action }),
    tick(count = 1) {
      for (let i = 0; i < count; i++) {
        now++;
        for (const timer of timers.filter((entry) => entry.at <= now)) {
          timers.splice(timers.indexOf(timer), 1);
          timer.action();
        }
      }
    },
    now: () => now,
  };
}

function chainSender(record) {
  const sender = new Proxy({}, {
    get: (_target, key) => (...args) => {
      record.push([key, ...args]);
      return sender;
    },
  });
  return sender;
}
const sent = (record, name) => record.filter(([m]) => m === name);
const varbit = (record, id) => sent(record, "sendVarbit").filter(([, v]) => v === id).at(-1)?.[2];

// ------------------------------------------------------------------ the vault walk-in

function vaultFixture() {
  const area = {
    tile: (x, y, z = 0) => new Location(3904 + x, 9600 + y, z),
    add() {},
    isDestroyed: () => false,
  };
  const record = [];
  const sender = chainSender(record);
  const addQueue = [];
  const dialogues = [];
  const smiths = [];
  const player = {
    attrs: new Map(),
    location: new Location(3511, 2970, 0),
    checkpoints: [],
    privateArea: null,
    getAttribute(key) { return this.attrs.get(key); },
    setAttribute(key, value) { this.attrs.set(key, value); },
    getLocation: () => player.location,
    moveTo(location) { player.location = location; },
    getPrivateArea: () => player.privateArea,
    getPacketSender: () => sender,
    getMovementQueue: () => ({ reset() {}, addCheckpoint(tile) { player.checkpoints.push(tile); } }),
    getDialogueManager: () => ({ startDialogues(chain) { dialogues.push(chain); }, reset() {}, isActive: () => true }),
    getInventory: () => ({ refreshItems() {} }),
    getEquipment: () => ({ refreshItems() {} }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    setPositionToFace() {},
    isRegistered: () => true,
  };
  const dialogue = (kind) => class { constructor(...args) { this.kind = kind; this.args = args; } };
  const api = {
    core: {
      Location,
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class { constructor(id) { this.id = id; } },
      NPC: {
        create(id, location) {
          const npc = {
            id, location, checkpoints: [], registered: true,
            setOwner() {}, setOwnerOnly() {},
            setPositionToFace(tile) { this.facing = tile; },
            getMovementQueue: () => ({ addCheckpoint(tile) { npc.checkpoints.push(tile); } }),
            isRegistered: () => npc.registered,
          };
          smiths.push(npc);
          return npc;
        },
      },
      World: { getAddNPCQueue: () => addQueue, getProcessCycle: () => 0 },
      DialogueChainBuilder: class { constructor() { this.entries = []; } add(entry) { this.entries.push(entry); return this; } },
      NpcDialogue: dialogue("npc"),
      ActionDialogue: dialogue("action"),
    },
    removeNpc(npc) { npc.registered = false; },
  };
  const clk = clock();
  const fades = [];
  const spawnedSmith = [];
  const ctx = {
    S: { STARTED: 0, VAULT: 1, DIG: 2, ROCKS: 3, GUARDIAN: 4, MACHINE: 5 },
    N: {}, I: {},
    stage: () => 0,
    setStage() {},
    syncNativeProgress() {},
    ghorrock: { fadeOut: () => fades.push("out"), fadeIn: () => fades.push("in"), blackout: () => { fades.push("out"); return { black: () => null, lift: () => fades.push("in") }; } },
    nextTicks: clk.nextTicks,
    talk() {},
    statement() {},
    golemReactionLine: () => false,
    allNamesSearched: () => false,
    warRoomBanikan: () => null,
    enterVault(p) { p.privateArea = area; p.moveTo(area.tile(25, 31, 1)); return area; },
    spawnVaultSmith(_p, a) { spawnedSmith.push(a); },
    keys: { ATTR_SMITH_INTRO: "smith-intro", BANIKAN_BRIEFED: "banikan-briefed", BANIKAN_LEFT: "banikan-left", GOLEM_INSPECTED: "golem-inspected", GOLEM_SOLVED: "golem-solved" },
  };
  const opening = require("../plugins/quests/dt2/Opening.DesertTreasureII")(api, ctx);
  return { opening, player, area, record, addQueue, dialogues, smiths, clk, fades, spawnedSmith };
}

test("the vault walk-in: the camera shot, the walk east, Smith following, then the release (1703 [726]-[752])", () => {
  const f = vaultFixture();
  f.opening.playVaultScene(f.player);
  f.clk.tick(3); // fade 2, camera +1 from the copy's entry
  assert.deepEqual(sent(f.record, "sendCameraMoveTo").map(([, x, y, h]) => [x, y, h]), [[3944, 9628, 560]], "the one camera shot of the capture");
  assert.deepEqual(sent(f.record, "sendCameraLookAt").map(([, x, y, h]) => [x, y, h]), [[3917, 9637, 360]]);
  assert.equal(varbit(f.record, 542), 1, "cutscene_status on");
  f.clk.tick(5); // the walk checkpoint at entry +6
  assert.deepEqual(f.player.checkpoints.map((t) => [t.x, t.y, t.z]), [[3937, 9631, 1]], "the player walks the hall to 3937,9631");
  f.clk.tick(13); // Smith in at entry +17, his walk at +19 (the capture's [742]/[744])
  assert.equal(f.addQueue[0].id, 12292, "the cutscene Smith enters at the door");
  assert.deepEqual([f.smiths[0].location.x, f.smiths[0].location.y], [3929, 9631]);
  assert.deepEqual(f.smiths[0].checkpoints.map((t) => [t.x, t.y, t.z]), [[3932, 9631, 1]], "Smith follows to 3932,9631");
  f.clk.tick(2); // his line at entry +21
  assert.equal(f.dialogues.length, 1);
  assert.equal(f.dialogues[0].entries[0].args[2], "I don't understand... How?");
  f.dialogues[0].entries[1].args[1].execute();
  f.clk.tick(2);
  assert.equal(varbit(f.record, 542), 0, "cutscene_status back");
  assert.equal(sent(f.record, "sendCameraReset").length, 1, "camera reset");
  assert.deepEqual([f.player.location.x, f.player.location.y, f.player.location.z], [3937, 9631, 1]);
  assert.equal(f.spawnedSmith.length, 1, "the room's Smith stands in his place");
});

test("leaving the vault copy during the walk-in stops it there and frees the door to play it again", () => {
  const f = vaultFixture();
  f.opening.playVaultScene(f.player);
  f.clk.tick(8);
  f.player.privateArea = null; // teleported out after the fade check
  f.clk.tick(20);
  assert.equal(f.addQueue.length, 0, "no cutscene Smith follows a player who left");
  assert.equal(varbit(f.record, 542), 0, "the side tabs and minimap come back");
  assert.equal(sent(f.record, "sendCameraReset").length >= 1, true, "camera reset");
  assert.equal(f.player.__dt2VaultScenePlaying, false, "the door is not left waiting on the stopped scene");
});

// ------------------------------------------------------------------ the Whisperer cathedral

function lassarFixture() {
  const ids = new Map();
  const idOf = (kind) => new Proxy({}, { get: (_t, key) => { const name = `${kind}:${key}`; if (!ids.has(name)) ids.set(name, 1000 + ids.size); return ids.get(name); } });
  const record = [];
  const sender = chainSender(record);
  const npcs = [];
  const titles = [];
  const handlers = { custom: new Map() };
  let serial = 0;
  let now = 1000;
  const timers = [];
  const player = {
    attrs: new Map([["desert-treasure-ii:lassar", { entered: true, cameTo: true, cathedralTentacles: true, sanity: 100 }]]),
    location: new Location(2656, 6384, 0),
    getAttribute(key) { return this.attrs.get(key); },
    setAttribute(key, value) { this.attrs.set(key, value); },
    getUsername: () => "rooms-test",
    getDisplayName: () => "rooms-test",
    getLocation: () => player.location,
    moveTo(location) { player.location = location; },
    getPacketSender: () => sender,
    getMovementQueue: () => ({ reset() {}, setBlockMovement() { return this; } }),
    getInventory: () => ({ getAmount: () => 0, adds() {}, deleteNumber() {}, getFreeSlots: () => 20, refreshItems() {} }),
    getEquipment: () => ({ getItems: () => [], refreshItems() {} }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    getDialogueManager: () => ({ startDialogues() {}, reset() {} }),
    getTeleportSerial: () => serial,
    performAnimation() {},
    sendMessage() {},
  };
  class GameObject {
    constructor(id, location) { this.id = id; this.location = location; }
    getId() { return this.id; }
    getLocation() { return this.location; }
    setOwner(owner) { this.owner = owner; return this; }
  }
  const api = {
    core: {
      ItemIdentifiers: idOf("item"),
      NpcIdentifiers: idOf("npc"),
      Location,
      Item: class { constructor(id, amount) { this.id = id; this.amount = amount; } getId() { return this.id; } },
      Animation: class { constructor(id) { this.id = id; } },
      GameObject,
      ObjectManager: { register() {}, deregister() {} },
      World: { getProcessCycle: () => now },
      Equipment: { RING_SLOT: 12 },
      EquipPacketListener: { unequip() {} },
    },
    onCustomEvent(name, handler) { if (!handlers.custom.has(name)) handlers.custom.set(name, []); handlers.custom.get(name).push(handler); },
    onNpcDialogueCondition() {},
    onCanEquip() {},
    onPlayerLogout() {},
    sendMultiChatboxPrompt() {},
    spawnNpc(definition) {
      const npc = {
        ...definition, registered: true, animations: [],
        getId() { return this.id; },
        getLocation: () => new Location(definition.x, definition.y, definition.z ?? 0),
        isRegistered() { return this.registered; },
        setPositionToFace(location) { this.facing = [location.getX(), location.getY()]; },
        performAnimation(animation) { this.animations.push(animation.id); },
        getMovementQueue: () => ({ walkStep() {} }),
      };
      npcs.push(npc);
      return npc;
    },
    removeNpc(npc) { npc.registered = false; },
    getItemOnGroundManager: () => ({ getGroundItem: () => null, registerLocation() {}, deregister() {} }),
  };
  const ctx = {
    LASSAR: "desert-treasure-ii:lassar",
    setLassar: (p, value) => p.setAttribute("desert-treasure-ii:lassar", value),
    inChapter: () => true,
    has: () => false,
    talk() {},
    nextTicks: (_p, ticks, action) => timers.push({ at: now + ticks, action }),
    showChapterTitle: (_p, text) => titles.push(text),
    statement() {},
    markBossStarted: () => { player.bossStarted = true; },
    syncWhispererRemains() {},
    medallionOpen: () => true,
    ensureKetla() {},
    hasBanked: () => false,
    liftFade: (p) => { p.getPacketSender().mountSubInterface((161 << 16) | 1, 174, 1, { postScripts: [{ scriptId: 948, args: [0, 0, 0, 255, 50] }] }); },
    CISTERN_DRAIN: 49488,
    KETLA_WORKBENCH: 48247,
  };
  const lassar = require("../plugins/quests/dt2/Lassar.DesertTreasureII")(api, ctx);
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      now++;
      for (const timer of timers.filter((entry) => entry.at <= now)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.action();
      }
    }
  };
  return { lassar, player, record, npcs, titles, tick, teleportOut: () => { serial++; } };
}

test("the cathedral entry: the camera at +3, the figure and title, then the fight landing releases it (1703 [15804]-[15829])", () => {
  const f = lassarFixture();
  f.lassar.process({ player: f.player });
  f.tick(3);
  assert.equal(varbit(f.record, 542), 1, "cutscene_status on at +2");
  assert.deepEqual(sent(f.record, "sendCameraMoveTo")[0].slice(1, 4), [2656, 6384, 500], "the camera move at +3");
  assert.deepEqual(sent(f.record, "sendCameraMoveTo")[0][4], { rate: 232, rate2: 100 });
  assert.deepEqual(sent(f.record, "sendCameraLookAt")[0].slice(1, 4), [2656, 6379, 498], "the camera look at +3");
  // [15805] sends the settled move and rotate with cycles=0; the encoder requires at least one, so
  // they play as single-cycle commands. Encode the whole +3 sequence through the real packet encoder.
  const settled = sent(f.record, "sendCameraMoveTo")[1];
  assert.deepEqual(settled.slice(1, 4), [2656, 6380, 500], "the settled move at +3");
  assert.deepEqual(settled[4], { cycles: 1, easing: "linear", ignoreTerrain: false }, "the captured 0 cycles play as one");
  const rotate = sent(f.record, "sendCameraRotateToCoordinate")[0];
  assert.deepEqual(rotate.slice(1), [2656, 6379, 498, 1, "linear"], "the settled rotate of [15805], as one cycle");
  const encode = require("../dist/net/protocol/ClientProtocol");
  for (const [name, ...args] of f.record.filter(([m]) => m.startsWith("sendCamera"))) {
    const fn = { sendCameraMoveTo: encode.encodeCameraMoveTo, sendCameraLookAt: encode.encodeCameraLookAt,
      sendCameraRotateToCoordinate: encode.encodeCameraRotateToCoordinate }[name];
    if (fn) assert.ok(fn(...args).length > 0, `${name} encodes`);
  }
  assert.deepEqual([f.player.location.x, f.player.location.y], [2656, 6376]);
  f.tick(6);
  const figure = f.npcs.find((npc) => npc.id === 12213);
  assert.ok(figure, "the cutscene Whisperer rises at +9");
  assert.deepEqual(figure.animations, [10228]);
  f.tick(1);
  assert.ok(f.titles.includes("The Whisperer"), "the title at +10");
  f.tick(17);
  assert.equal(f.player.getAttribute("desert-treasure-ii:lassar").cathedralEntered, true, "dt2_lassar 42 at +25");
  assert.equal(figure.registered, false, "the cutscene figure leaves at the landing");
  assert.deepEqual([f.player.location.x, f.player.location.y], [2656, 6382], "the fight landing at +27");
  assert.equal(varbit(f.record, 542), 0, "cutscene_status back at +27");
  assert.ok(sent(f.record, "sendCameraReset").length >= 1, "camera reset");
  assert.equal(f.player.bossStarted, true);
});

test("teleporting out of the cathedral entry stops it: no figure, no fight landing, the interface back", () => {
  const f = lassarFixture();
  f.lassar.process({ player: f.player });
  f.tick(2);
  assert.equal(varbit(f.record, 542), 1, "the cutscene had opened");
  f.teleportOut();
  f.player.location = new Location(2600, 6400, 0);
  f.tick(30);
  assert.equal(varbit(f.record, 542), 0, "cutscene_status given back");
  assert.ok(sent(f.record, "sendCameraReset").length >= 1, "camera reset");
  assert.ok(!f.npcs.some((npc) => npc.id === 12213), "no cutscene Whisperer");
  assert.equal(f.player.getAttribute("desert-treasure-ii:lassar").cathedralEntered, undefined, "they never entered");
  assert.deepEqual([f.player.location.x, f.player.location.y], [2600, 6400], "they stay where they teleported to");
});

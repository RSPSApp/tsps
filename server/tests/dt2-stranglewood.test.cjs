const test = require("node:test");
const assert = require("node:assert/strict");

const createStranglewood = require("../plugins/quests/dt2/Stranglewood.DesertTreasureII");
const createHideout = require("../plugins/quests/dt2/Hideout.DesertTreasureII");
const createGhorrock = require("../plugins/quests/dt2/Ghorrock.DesertTreasureII");

const I = { STINK_BOMB: 28471, HAMMER: 2347, BARRICADE_5: 28390, SATCHEL_3: 28392, DETONATOR: 28393, TEMPLE_KEY_3: 1 };

class Location {
  constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; }
  getY() { return this.y; }
  getZ() { return this.z; }
  getDistance(o) { return Math.max(Math.abs(o.getX() - this.x), Math.abs(o.getY() - this.y)); }
  clone() { return new Location(this.x, this.y, this.z); }
}
class Animation { constructor(id, delay = 0) { this.id = id; this.delay = delay; } }
class Graphic {
  constructor(id) { this.id = id; this.delay = 0; this.height = 0; }
  static delayed(id, delay, height = 0) { const g = new Graphic(id); g.delay = delay; g.height = height; return g; }
}

function rig() {
  const handlers = { objects: {}, items: {} };
  const later = [];
  const sounds = [], messages = [], anims = [], routes = [], ground = [], scripts = [];
  const counts = new Map();
  const core = {
    Location, Animation, Graphic,
    Item: class { constructor(id, amount) { this.id = id; this.amount = amount; } },
    PathFinder: { calculateWalkRoute: (npc, x, y) => routes.push([npc, x, y]) },
    World: { getAddNPCQueue: () => [], getRemoveNPCQueue: () => [] },
    Task: class { constructor(delay) { this.delay = delay; } stop() {} },
    TaskManager: { submit: (task) => later.push({ left: task.delay, task }) },
  };
  const api = {
    core,
    onObjectInteraction: (name, options) => { handlers.objects[name] = options; },
    onItemAction: (name, options) => { handlers.items[name] = options; },
    onCustomEvent() {},
    spawnNpc: () => null,
    removeNpc() {},
    getItemOnGroundManager: () => ({
      getGroundItem: (owner, id, location, area) => ground.find((g) => g.id === id && g.location.x === location.x && g.location.y === location.y && g.area === area) ?? null,
      registerLocation: (player, item, location, area, options) => ground.push({ id: item.id, location, area, options }),
    }),
  };
  const sender = new Proxy({}, {
    get: (_t, name) => name === "sendSoundEffect" ? (id, _loops, delay) => sounds.push([id, delay])
      : name === "mountSubInterface" ? (_uid, _group, _type, opts) => scripts.push(opts?.postScripts?.[0]?.args)
        : () => {},
  });
  const attrs = new Map([["desert-treasure-ii:vardorvis-progress", 9], ["city", true]]);
  const player = {
    getAttribute: (k) => attrs.get(k), setAttribute: (k, v) => attrs.set(k, v),
    getPacketSender: () => sender, sendMessage: (m) => messages.push(m),
    performAnimation: (a) => anims.push(a.id), getLocation: () => new Location(1190, 3404, 0),
    getUsername: () => "tester", isRegistered: () => true,
    getInventory: () => ({
      getAmount: (id) => counts.get(id) ?? 0, getFreeSlots: () => 20,
      adds: (id, n) => counts.set(id, (counts.get(id) ?? 0) + n),
      deleteNumber: (id, n) => counts.set(id, Math.max(0, (counts.get(id) ?? 0) - n)),
    }),
  };
  const ghorrock = createGhorrock(api);
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      for (const entry of [...later]) {
        if (--entry.left > 0) continue;
        later.splice(later.indexOf(entry), 1);
        entry.task.execute();
      }
    }
  };
  const ctx = {
    I, N: {}, keys: { VARDORVIS_PROGRESS: "desert-treasure-ii:vardorvis-progress", STRANGLEWOOD_CITY_ENTERED: "city" },
    inChapter: () => true, has: (p, id) => (counts.get(id) ?? 0) > 0, syncNativeProgress() {}, markBossStarted() {},
    showChapterTitle() {}, ghorrock, spawned: () => new Map(),
    nextTicks: (_p, ticks, fn) => later.push({ left: ticks, task: { execute: fn } }),
  };
  return { api, core, ctx, handlers, player, counts, sounds, messages, anims, routes, ground, scripts, tick, ghorrock };
}

test("DT2 fades are opaque (255) unless a caller passes Ghorrock Prison's 200", () => {
  const r = rig();
  r.ghorrock.fadeOut(r.player);
  r.ghorrock.fadeIn(r.player);
  r.ghorrock.fadeOut(r.player, 0, 50, 200);
  assert.deepEqual(r.scripts, [[0, 255, 0, 0, 50], [0, 0, 0, 255, 50], [0, 200, 0, 0, 50]],
    "rsprox 1703: 948 [0,255,0,0,50] out and [0,0,0,255,50] in outside the prison");
});

test("DT2 the south-east stone chest gives stink bombs, and one set off draws the nearest Strangled", () => {
  const r = rig();
  createStranglewood(r.api, r.ctx);
  const search = r.handlers.objects["Stone chest"].Search;
  assert.equal(search({ player: r.player, objectId: 48758, location: { x: 1196, y: 3404 } }), false, "other stone chests fall through");
  assert.equal(search({ player: r.player, objectId: 49550, location: { x: 1196, y: 3404 } }), true);
  assert.equal(r.anims.at(-1), 827);
  assert.equal(r.messages.at(-1), "You search through the chest...");
  r.tick();
  assert.ok(r.counts.get(I.STINK_BOMB) > 0, "Wiki: some stink bombs");
  assert.deepEqual(r.sounds.at(-1), [2582, 0]);

  const near = { getId: () => 12270, getHitpoints: () => 30, getLocation: () => new Location(1195, 3404, 0),
    getCombat: () => ({ reset() { near.reset = true; } }), getMovementQueue: () => ({ reset() {} }), setMobileInteraction() {} };
  const far = { getId: () => 12271, getHitpoints: () => 30, getLocation: () => new Location(1201, 3404, 0) };
  const outOfRange = { getId: () => 12272, getHitpoints: () => 30, getLocation: () => new Location(1180, 3420, 0) };
  r.player.getLocalNpcs = () => [far, outOfRange, near];
  const held = r.counts.get(I.STINK_BOMB);
  assert.equal(r.handlers.items["Stink bomb"]["Set-off"]({ player: r.player, itemId: I.STINK_BOMB }), true);
  assert.equal(r.counts.get(I.STINK_BOMB), held - 1);
  assert.equal(r.messages.at(-1), "You set off a stink bomb. It smells as bad as you'd expect.");
  assert.equal(near.reset, true, "the nearest Strangled drops its fight");
  assert.deepEqual(r.routes.map(([npc, x, y]) => [npc, x, y]), [[near, 1190, 3404]], "and walks to the bomb");
});

test("DT2 the Mysterious Figure leaves the vault meeting with live's delays", () => {
  const r = rig();
  const figure = { anims: [], graphics: [], isRegistered: () => false,
    performAnimation(a) { this.anims.push(a); }, performGraphic(g) { this.graphics.push(g); } };
  r.ctx.spawned = () => new Map([[r.player, { meetingFigure: figure }]]);
  const sw = createStranglewood(r.api, r.ctx);
  r.player.setAttribute("desert-treasure-ii:first-medallion-meeting-pending", true);
  sw.endPursuerMeeting(r.player, "NoRYcT", { countMeeting() {}, setCutscene() {} });
  assert.deepEqual([figure.anims[0].id, figure.anims[0].delay], [714, 18], "rsprox 1703 [4290]");
  assert.deepEqual([figure.graphics[0].id, figure.graphics[0].delay, figure.graphics[0].height], [111, 19, 92]);
  assert.deepEqual(r.sounds.at(-1), [200, 18]);
});

test("DT2 each copy of Kasonde's hideout has the floor hammer at 20,26", () => {
  const r = rig();
  const hideout = createHideout(r.api, { ...r.ctx, setStep() {} });
  const area = { getBaseX: () => 5000, getBaseY: () => 6000, tile: (x, y, z) => new Location(5000 + x, 6000 + y, z) };
  r.core.NPC = { create: (id, location) => ({ id, location, setOwner() {}, setOwnerOnly() {}, setMaxHitpoints() {}, setHitpoints() {} }) };
  area.add = () => {};
  hideout.setUp(r.player, area);
  hideout.setUp(r.player, area);
  assert.equal(r.ground.length, 1, "one hammer per copy");
  assert.deepEqual([r.ground[0].id, r.ground[0].location.x, r.ground[0].location.y], [I.HAMMER, 5020, 6026], "rsprox 1703 [2104]");
  assert.equal(r.ground[0].options.goesGlobal, false);
  assert.equal(r.ground[0].area, area);
});

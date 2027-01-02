// From server/: node --test tests/contact-scenes.test.cjs (after yarn build).
//
// Contact!'s cut scenes and Giant Scarab fight (plugins/quests/contact/Scenes.Contact.js) against
// RSProx capture 106029 (rev 242): which copy each opens, who is in it, and on which tick after its
// trigger each part happens. QuestScenes is replaced by a recorder, so the copies are not built here;
// the in-game run covers them.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const runtime = require("../plugins/quests/QuestRuntime");

const core = PluginManager.getCoreApi();
const noop = () => {};

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
});

/** A recording QuestScenes: tasks run on `tick`, scene tiles are the source tiles themselves. */
function fakeScenes(log) {
  const tasks = [];
  const scenes = new Map();
  const tileFor = (_, target) => (target instanceof core.Location ? target : new core.Location(target[0], target[1], target[2] ?? 0));
  let onEnd = noop;
  const api = {
    later: (key, ticks, callback) => tasks.push({ key, at: log.now + ticks, callback }),
    song: (player, track) => log.push(["song", track]),
    cancel: (player) => { for (const task of tasks) if (task.key === player) task.cancelled = true; },
    fade: (player, out, cycles, alpha) => log.push(["fade", out ? "out" : "in", alpha]),
    controls: (player, active, cutscene) => log.push(["controls", active, cutscene === true]),
    hold: () => log.push(["hold"]),
    adopt: noop,
    face: noop,
    camera: (player, move, look) => log.push(["camera", move, look]),
    open: (player, name, bounds, rules, { instance, at, exit }) => {
      const scene = { name, owner: player, rules, instance, at, exit, actors: [], locs: [] };
      scenes.set(player, scene);
      log.push(["open", name, instance.sourceChunk, at, exit]);
      if (at) player.moveTo(tileFor(player, at));
      return scene;
    },
    get: (player) => scenes.get(player) ?? null,
    actor: (scene, id, [x, y, z = 0]) => {
      let at = new core.Location(x, y, z);
      const npc = {
        id, removed: false, scene, getId: () => id, isRegistered: () => !npc.removed, getLocation: () => at,
        setPositionToFace: noop, performAnimation: (anim) => log.push(["anim", id, anim.getId?.() ?? anim.id]),
        performGraphic: noop, setFlag: noop, getHitpoints: () => npc.hp ?? 100, getCombat: () => ({ attack: noop, reset: noop }),
        getMovementQueue: () => ({ getBlockMovementGeneration: () => 0, reset() { return this; }, setBlockMovement() { return this; } }),
        moveTo: (value) => { at = value; },
      };
      scene.actors.push(npc);
      log.push(["actor", id, x, y, npc]);
      return npc;
    },
    removeActor: (scene, npc) => { npc.removed = true; log.push(["remove", npc.id]); },
    loc: (scene, loc) => { scene.locs.push(loc); log.push(["loc", loc.id, loc.x, loc.y, loc.face]); },
    end: (player, logout) => {
      const scene = scenes.get(player);
      if (!scene) return;
      scenes.delete(player);
      for (const task of tasks) if (task.key === scene) task.cancelled = true;
      log.push(["end", scene.name]);
      onEnd(player, scene, logout);
    },
    walk: (mobile, target) => log.push(["walk", mobile?.id ?? "player", target[0], target[1]]),
    place: (player, target) => player.moveTo(tileFor(player, target)),
    toSource: (mobile) => mobile.getLocation(),
    tileFor,
    hideTabs: noop,
    restoreTabs: noop,
    chatOpen: () => false,
  };
  return {
    tasks,
    module: {
      createQuestScenes: (_, options) => { onEnd = options.onEnd ?? noop; return api; },
      holdSceneClicks: noop,
    },
  };
}

function harness() {
  const log = [];
  log.now = 0;
  const fake = fakeScenes(log);
  const questScenes = require.resolve("../plugins/quests/QuestScenes");
  const scenesFile = require.resolve("../plugins/quests/contact/Scenes.Contact");
  const saved = require.cache[questScenes];
  delete require.cache[scenesFile];
  require.cache[questScenes] = { id: questScenes, filename: questScenes, loaded: true, exports: fake.module };
  const transcripts = [];
  const originalTranscript = runtime.startTranscript;
  runtime.startTranscript = (api, player, npcId, page, variant, select) => {
    transcripts.push({ npcId, variant, from: select ? 3 : 0, select, at: log.now });
    return true;
  };
  const events = [];
  const api = {
    core,
    emitCustomEvent: (name, payload) => events.push([name, payload.trackId]),
  };
  const calls = [];
  const ctx = {
    takeBusy: noop, releaseBusy: noop, trackBoxes: noop,
    afterSpy: () => transcripts.push({ variant: "spy", select: steps => steps.slice(3) }),
    PAGE: "Contact!",
    VARIANTS: {
      BRIDGE: "bridge", SPY: "spy", CAVERN: "cavern", OSMAN_AFTER: "osman-after",
    },
    COENUS_NPC_ID: 11499,
    OSMAN_NPC_ID: 4286,
  };
  for (const name of ["bridgeFinished", "afterBridge", "spyFinished", "fightStarted", "bossKilled", "osmanLeft"]) {
    ctx[name] = (player, extra) => calls.push([name, log.now, extra]);
  }
  let scenes;
  try {
    scenes = require("../plugins/quests/contact/Scenes.Contact").createContactScenes(api, ctx);
  } finally {
    if (saved) require.cache[questScenes] = saved; else delete require.cache[questScenes];
    delete require.cache[scenesFile];
  }
  const tick = (count = 1) => {
    while (count-- > 0) {
      log.now++;
      for (const task of fake.tasks.filter((task) => task.at === log.now && !task.cancelled)) task.callback();
    }
  };
  // Every task queued so far has been driven: startTranscript is restored after each test.
  const done = () => { runtime.startTranscript = originalTranscript; };
  return { scenes, log, tick, transcripts, calls, events, done };
}

function player() {
  let location = new core.Location(3281, 2771, 0);
  const sent = { projectiles: [], varbits: new Map(), sounds: [], graphics: [], jingles: [] };
  const packet = new Proxy({
    sendProjectile: (from, to) => { sent.projectiles.push([from.getX(), from.getY(), to.getX(), to.getY()]); return packet; },
    sendVarbit: (id, value) => { sent.varbits.set(id, value); return packet; },
    sendSoundEffect: (id) => { sent.sounds.push(id); return packet; },
    sendGraphic: (graphic, at) => { sent.graphics.push([graphic.id, at.getX(), at.getY()]); return packet; },
    sendJingle: (id, length) => { sent.jingles.push([id, length]); return packet; },
    getChatboxGroupId: () => sent.group ?? 231, getVarbit: id => sent.varbits.get(id),
    getOpenSubInterfaces: () => [], getSubInterfaceAt: () => undefined, hasInputPrompt: () => false,
    getInterruptibleInterfaceOpens: () => 0, getVarp: () => 0,
  }, { get: (target, key) => target[key] ?? (() => packet) });
  const p = {
    sent,
    getPacketSender: () => packet,
    getLocation: () => location,
    getForceMovementGeneration: () => 0, getTeleportStarts: () => 0, isLeavingWorld: () => false,
    getTeleportSerial: () => 0, isQueuedToLeave: () => false, getInterfaceId: () => -1, getInterfaceOpens: () => 0,
    moveTo: (value) => { location = value; },
    getMovementQueue: () => ({ getLastMoveCycle: () => 0, getBlockMovementGeneration: () => 0, reset() { return this; }, setBlockMovement() { return this; } }),
    getDialogueManager: () => ({ getOwner: noop, reset: noop, isActive: () => false }),
    getSession: () => ({}),
    performAnimation: noop,
    setPositionToFace: noop,
    isRegistered: () => true,
    isRunningReturn: () => false,
    setRunning: noop,
    // No prayer is on: the cavern's prayer reset has nothing to turn off.
    getPrayerActive: () => [],
    isPlayer: () => true,
    getAsPlayer: () => p,
    getQuickPrayers: () => ({ setEnabled: noop }),
  };
  return p;
}

const at = (log, kind) => log.filter((entry) => entry[0] === kind);

test("cut scene 1: the bridge copy, the archers' four volleys and the High Priest after it", () => {
  const h = harness();
  try {
    const p = player();
    assert.equal(h.scenes.playBridge(p), true);
    assert.deepEqual(at(h.log, "fade")[0], ["fade", "out", 255], "951: the fade out on the continue");
    assert.equal(at(h.log, "hold").length, 1, "951: the empty messagebox holds the chat");
    h.tick(2);
    assert.deepEqual(at(h.log, "open")[0], ["open", "contact-bridge", [402, 342], [3266, 2784, 0], [3281, 2771, 0]],
      "953: chunk 402,342 copied, the player at 3266,2784, home is where they stood");
    assert.deepEqual(h.events[0], ["music:unlock-track", 727], "953: The Gates of Menaphos unlocks");
    const actors = at(h.log, "actor").map(([, id, x, y]) => [id, x, y]);

    assert.deepEqual(actors, [
      [11639, 3264, 2784], [11640, 3264, 2785], [11639, 3267, 2784], [11640, 3267, 2785], [11641, 3267, 2786],
      [11640, 3267, 2783], [11576, 3269, 2784], [11604, 3279, 2784], [11606, 3281, 2784], [11606, 3281, 2785],
    ]);
    assert.deepEqual(at(h.log, "loc")[0], ["loc", 44049, 3265, 2784, 3], "the barricade, shape 10 rotation 3");
    h.tick(1);
    assert.deepEqual(at(h.log, "camera")[0], ["camera", [3278, 2786, 480], [3261, 2783, 320]], "954: the bridge camera");
    h.tick(1);
    assert.deepEqual(at(h.log, "fade")[1], ["fade", "in", 255], "955: the fade in");
    h.tick(6);
    assert.deepEqual(h.transcripts.map((entry) => [entry.npcId, entry.variant, entry.at]), [[11499, "bridge", 10]], "961: Coenus's first line");

    const request = { player: p, step: { text: "Fire!" } };
    h.scenes.handleLine(request);
    assert.equal(typeof request.before, "function", "Fire! starts the volleys as it shows");
    const fire = h.log.now;
    request.before();
    assert.deepEqual([at(h.log, "song"), p.sent.jingles], [[["song", 147]], [[88, 13500]]], "989: the contact intro jingle, over silence");
    h.tick(8);
    assert.equal(p.sent.projectiles.length, 16, "991-997: four volleys of four arrows");
    assert.deepEqual(p.sent.projectiles.slice(0, 4), [[3267, 2784, 3277, 2784], [3267, 2785, 3277, 2785], [3267, 2786, 3277, 2786], [3267, 2783, 3277, 2783]]);
    assert.deepEqual(h.calls.find(([name]) => name === "bridgeFinished")?.[1], fire + 8, "997: contact 20 eight ticks after Fire!");
    h.tick(2);
    assert.ok(h.log.some((entry) => entry[0] === "end" && entry[1] === "contact-bridge"), "999: the copy goes");
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3281, 2771], "999: back where they stood");
    h.tick(5);
    assert.deepEqual(h.calls.find(([name]) => name === "afterBridge")?.[1], fire + 15, "1004: the High Priest talks");
    assert.equal(h.scenes.isPlaying(p), false);
  } finally {
    h.done();
  }
});

test("cut scene 2: Jex walks into Osman's cudgel; contact 90 nineteen ticks after Huh?", () => {
  const h = harness();
  try {
    const p = player();
    h.scenes.playSpy(p);
    h.tick(2);
    assert.deepEqual(at(h.log, "open")[0], ["open", "contact-spy", [408, 344], [3308, 2802, 0], [3288, 2818, 0]]);
    assert.deepEqual(h.events[0], ["music:unlock-track", 728], "The Spymaster unlocks");
    assert.deepEqual(at(h.log, "loc").map(([, id]) => id), [44032, 44044, 44064]);
    h.tick(8);
    assert.deepEqual(h.transcripts.map((entry) => [entry.npcId, entry.variant]), [[4286, "spy"]], "2097: Psst!");

    const huh = { player: p, step: { text: "Huh?" } };
    h.scenes.handleLine(huh);
    const continued = h.log.now;
    huh.after();
    assert.ok(h.log.some((entry) => entry[0] === "walk" && entry[1] === 11562 && entry[2] === 3309 && entry[3] === 2804), "Jex walks to Osman");
    h.tick(8);
    assert.ok(h.log.some((entry) => entry[0] === "anim" && entry[1] === 11565 && entry[2] === 401), "Osman's cudgel");
    h.tick(11);
    assert.equal(h.calls.find(([name]) => name === "spyFinished")?.[1], continued + 19, "2120: contact 90");
    h.tick(7);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3288, 2818], "outside the gates");
    h.tick(5);
    const line = h.transcripts.at(-1);
    assert.equal(line.variant, "spy");
    assert.deepEqual(line.select(["Psst!", "Huh?", "action", "Osman's been gone"]), ["Osman's been gone"], "only the yawn line plays");
  } finally {
    h.done();
  }
});

test("cut scene 3 and the fight: the scarab forms, the summons come thirty ticks apart, Osman fades in after", () => {
  const h = harness();
  try {
    const p = player();
    h.scenes.playCavern(p);
    assert.deepEqual(at(h.log, "fade")[0], ["fade", "out", 200], "2403: the screen dims to 200");
    h.tick(2);
    assert.deepEqual(at(h.log, "open")[0], ["open", "contact-cavern", [280, 536], [2257, 4316, 0], [2297, 4298, 0]]);
    assert.deepEqual(at(h.log, "actor").map(([, id, x, y]) => [id, x, y]), [[11566, 2264, 4317], [11564, 2258, 4317]]);
    h.tick(4);
    assert.equal(h.transcripts.at(-1).variant, "cavern");

    const getOut = { player: p, step: { text: "Get out of here quick! Before the cave collapses!" } };
    h.scenes.handleLine(getOut);
    getOut.before();
    getOut.after();
    assert.deepEqual(h.events.at(-1), ["music:unlock-track", 615], "2421: Beetle Juice");
    h.tick(15);
    assert.ok(h.log.some((entry) => entry[0] === "actor" && entry[1] === 798 && entry[2] === 2269 && entry[3] === 4316), "2436: the forming scarab");
    h.tick(13);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2284, 4314], "2444: the player is thrown east");
    const osmanLine = h.transcripts.at(-1);
    assert.equal(osmanLine.variant, "cavern");
    assert.equal(osmanLine.at, h.log.now, "2449: Osman!");

    assert.equal(h.scenes.startFight(p), true, "Uh oh... continued");
    assert.equal(h.calls.at(-1)[0], "fightStarted");
    const boss = at(h.log, "actor").filter(([, id]) => id === 797);
    assert.equal(boss.length, 1, "2455: the Giant Scarab takes the forming one's place");
    const fightStart = h.log.now + 1; // 2456: the cut scene ends a tick after the continue
    h.tick(31);
    assert.ok(h.log.some((entry) => entry[0] === "actor" && entry[1] === 799 && entry[2] === 2275 && entry[3] === 4318), "2486: the mage");
    assert.equal(p.sent.varbits.get(3281), 1, "got_mage");
    h.tick(30);
    assert.ok(h.log.some((entry) => entry[0] === "actor" && entry[1] === 801 && entry[2] === 2277 && entry[3] === 4319), "2516: the archer");
    assert.equal(p.sent.varbits.get(3283), 1, "got_bow");
    assert.equal(h.log.now, fightStart + 60);
  } finally {
    h.done();
  }
});

test("the scarab's death: its summons fall, the Keris at its centre, contact 110, then Osman", () => {
  const h = harness();
  try {
    const p = player();
    h.scenes.playCavern(p);
    h.tick(6);
    h.scenes.startFight(p);
    h.tick(31);
    const boss = at(h.log, "actor").find(([, id]) => id === 797)[4];
    const mage = at(h.log, "actor").find(([, id]) => id === 799)[4];
    assert.equal(h.scenes.bossDied(p, mage), false, "a summon's death is not the scarab's");

    boss.hp = 0;
    h.tick(1);
    assert.ok(h.log.some((entry) => entry[0] === "anim" && entry[1] === 799 && entry[2] === 836), "2536: the mage dies with it");
    assert.ok(p.sent.graphics.some(([id, x, y]) => id === 990 && x === 2270 && y === 4316), "2536: the swarm comes apart");
    h.tick(1);
    const death = h.log.now;
    assert.equal(h.scenes.bossDied(p, boss), true);
    const keris = h.scenes.kerisTile(p, boss);
    assert.deepEqual([keris.getX(), keris.getY()], [2270, 4317], "2537: the table's Keris moves to the centre tile");
    assert.equal(h.scenes.kerisTile(p, mage), null, "only the scarab's drop moves");
    assert.equal(at(h.log, "actor").filter(([, id]) => id === 11569).length, 3, "2537: three swarms scatter");
    h.tick(1);
    assert.equal(h.calls.find(([name]) => name === "bossKilled")?.[1], death + 1, "2538: contact 110");
    assert.equal(mage.removed, true, "2538: the summons are gone");
    h.tick(4);
    assert.ok(h.log.some((entry) => entry[0] === "actor" && entry[1] === 11568 && entry[2] === 2278 && entry[3] === 4314), "2542: Osman fades in");
    p.sent.group = -1;
    h.tick(1);
    assert.equal(h.transcripts.at(-1).variant, "osman-after", "2543: Osman talks");

    const message = { player: p };
    assert.equal(h.scenes.osmanLeaves(p, message), true);
    assert.deepEqual(message.box, { statement: true, holdTicks: 4 }, "2603: the box holds four ticks");
    const leaves = h.log.now;
    h.tick(3);
    assert.equal(h.calls.find(([name]) => name === "osmanLeft")?.[1], leaves + 3, "2606: contact 120 as Osman goes");
    assert.ok(at(h.log, "remove").some(([, id]) => id === 11568));
  } finally {
    h.done();
  }
});

test("the Giant Scarab stabs only square-on beside its 3x3 body, otherwise it fires (capture 106029 tick 2458)", () => {
  const { inMeleeReach } = require("../plugins/quests/contact/Boss.Contact")._test;
  const scarab = { getLocation: () => new core.Location(2269, 4316, 0), getSize: () => 3 };
  const standing = (x, y, z = 0) => ({ getLocation: () => new core.Location(x, y, z) });
  assert.equal(inMeleeReach(scarab, standing(2272, 4317)), true, "east of its middle");
  assert.equal(inMeleeReach(scarab, standing(2270, 4315)), true, "south of its middle");
  assert.equal(inMeleeReach(scarab, standing(2272, 4315)), false, "a diagonal corner");
  assert.equal(inMeleeReach(scarab, standing(2276, 4316)), false, "the capture's ranged distance");
  assert.equal(inMeleeReach(scarab, standing(2272, 4317, 1)), false, "another plane");
});

// Run after `yarn build`: node --test tests/slayer-kill-log.test.cjs
//
// The Slayer Kill Log (docs/slayer.md): the 54 captured rows (rsprox 4083, 237.1), the per-monster counts
// and streak that feed them, and the kill_log interface the boss log already owns.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");

const Data = require("../plugins/skills/slayer/Data.Slayer");
const Superiors = require("../plugins/skills/slayer/Superiors.Slayer");
const Log = require("../plugins/skills/slayer/Log.Slayer");
const KillLog = require("../plugins/interface/KillLog.plugin");
const CollectionLog = require("../plugins/achievements/CollectionLog.plugin");
const ClogData = require("../plugins/achievements/collectionlog/Data.CollectionLog");
const ClogProgress = require("../plugins/achievements/collectionlog/Progress.CollectionLog");
const { REVENANT_IDS, MALEDICTUS_ID } = require("../plugins/npcs/revenants/Data.Revenants");
const ROWS = require("../plugins/skills/slayer/data/slayer-kill-log.json");

let api;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  api = PluginManager.createApi("SlayerKillLogTest");
  Data.init(api);
  Superiors.init(api);
  KillLog.register(api);
  Log.attach(api);
  CollectionLog.register(api);
});

function player() {
  const attributes = new Map();
  const sent = [];
  const sender = {
    sent,
    sendClientScript: (...args) => { sent.push(args); return sender; },
    sendInterface: () => sender,
    sendInterfaceFlagsRange: () => sender,
    isSubInterfaceOpen: () => true,
    getVarp: () => 0,
  };
  return {
    attributes,
    sent,
    isPlayer: () => true,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getUsername: () => "logtest",
  };
}

function npcOf(id) {
  const name = api.core.NpcDefinition.forId(id)?.getName?.() ?? "";
  const definition = { getName: () => name };
  return { getId: () => id, getDefinition: () => definition, getCurrentDefinition: () => definition };
}

/** The first cache NPC matching a predicate, scanning each id once. */
function findNpc(match, what = "?") {
  for (let id = 0; id < 20000; id++) {
    const definition = CacheDefinitions.getNpc(id);
    if (!definition) continue;
    const name = api.core.NpcDefinition.forId(id)?.getName?.() ?? "";
    if (match(definition, npcOf(id), name)) return id;
  }
  throw new Error(`no cache NPC matched: ${what}`);
}

const param50 = (definition) => Number(definition?.params?.get?.(50)) || 0;

test("the provider serves the 54 captured rows, in the captured order and with the captured title", () => {
  assert.equal(ROWS.title, "Slayer Kill Log");
  assert.equal(ROWS.rows.length, 54);
  const p = player();
  const request = { player: p, owner: p, log: "slayer", rows: [], title: "" };
  Log.provideRows(request);
  assert.equal(request.title, "Slayer Kill Log");
  assert.deepEqual(request.rows.map((row) => row.name), ROWS.rows.map((row) => row.name));
  assert.deepEqual(request.rows.map((row) => row.count), new Array(ROWS.rows.length).fill(0));
  assert.equal(request.rows[0].name, "Aberrant spectres");
  assert.equal(request.rows[request.rows.length - 1].name, "Wyrms");
});

test("every row can count a kill: some cache NPC is attributed to its task", () => {
  const reachable = new Set();
  for (let id = 0; id < 20000; id++) {
    const definition = CacheDefinitions.getNpc(id);
    if (!definition) continue;
    const name = api.core.NpcDefinition.forId(id)?.getName?.() ?? "";
    if (!name) continue;
    for (const task of Data.npcTaskIdsFor(id, name)) reachable.add(task);
  }
  const orphans = ROWS.rows.filter((row) => !row.superior && !reachable.has(row.task));
  assert.deepEqual(orphans, [], "rows no monster is attributed to (they would never count)");
});

test("a task's monsters named in the data, not its param, count for it too", () => {
  // A fever spider's param 50 holds 4 (spiders), not its own task 69: the named list links it.
  const feverSpider = findNpc((definition, npc, name) => /^Fever spider$/i.test(name), "fever spider");
  const araxyte = findNpc((definition, npc, name) => /^Araxyte$/i.test(name), "araxyte");
  assert.notEqual(param50(CacheDefinitions.getNpc(feverSpider)), 69, "the fever spider's param is not its task");
  assert.equal(Log.rowFor(npcOf(feverSpider), feverSpider), "Fever spiders");
  assert.equal(Log.rowFor(npcOf(araxyte), araxyte), "Araxytes");
  const p = player();
  Log.npcKilled({ killer: p, npc: npcOf(feverSpider), npcId: feverSpider });
  assert.equal(p.getAttribute(Log.KILLS_ATTRIBUTE)["Fever spiders"], 1);
});

test("a logged monster's kill counts, on task or not, and an unlogged one does not", () => {
  const spectre = findNpc((definition) => param50(definition) === 41, "spectre");
  const rockslug = findNpc((definition) => param50(definition) === 51, "rockslug");
  const notSlayer = findNpc((definition, npc, name) => param50(definition) === 0 && /^Goblin$/.test(name), "goblin");
  const p = player();
  Log.npcKilled({ killer: p, npc: npcOf(spectre), npcId: spectre });
  Log.npcKilled({ killer: p, npc: npcOf(spectre), npcId: spectre });
  Log.npcKilled({ killer: p, npc: npcOf(rockslug), npcId: rockslug });
  Log.npcKilled({ killer: p, npc: npcOf(notSlayer), npcId: notSlayer });
  const counts = p.getAttribute(Log.KILLS_ATTRIBUTE);
  assert.equal(counts["Aberrant spectres"], 2);
  assert.equal(counts["Rockslugs"], 1);
  assert.deepEqual(Object.keys(counts).sort(), ["Aberrant spectres", "Rockslugs"]);
});

test("rows live splits inside one task are split here too, and superiors have their own row", () => {
  const basilisk = findNpc((definition, npc, name) => param50(definition) === 43 && /knight/i.test(name), "basilisk knight");
  const spiritualMage = findNpc((definition, npc, name) => param50(definition) === 89 && /mage/i.test(name), "spiritual mage");
  const spiritualWarrior = findNpc((definition, npc, name) => param50(definition) === 89 && /warrior/i.test(name), "spiritual warrior");
  const superior = findNpc((definition, npc) => Superiors.isSuperior(npc), "superior");
  assert.equal(Log.rowFor(npcOf(basilisk), basilisk), "Basilisk knights");
  assert.equal(Log.rowFor(npcOf(spiritualMage), spiritualMage), "Spiritual mages");
  assert.equal(Log.rowFor(npcOf(spiritualWarrior), spiritualWarrior), "Spiritual warriors");
  assert.equal(Log.rowFor(npcOf(superior), superior), Log.SUPERIOR_ROW);
});

test("a reset zeroes that row's streak and keeps its kills", () => {
  const spectre = findNpc((definition) => param50(definition) === 41, "spectre");
  const p = player();
  for (let kill = 0; kill < 3; kill++) Log.npcKilled({ killer: p, npc: npcOf(spectre), npcId: spectre });
  const before_ = { player: p, owner: p, log: "slayer", rows: [], title: "" };
  Log.provideRows(before_);
  const row = before_.rows.find((entry) => entry.name === "Aberrant spectres");
  assert.deepEqual({ count: row.count, streak: row.streak }, { count: 3, streak: 3 });

  Log.resetRow({ player: p, owner: p, log: "slayer", name: "Aberrant spectres" });
  const after = { player: p, owner: p, log: "slayer", rows: [], title: "" };
  Log.provideRows(after);
  const reset = after.rows.find((entry) => entry.name === "Aberrant spectres");
  assert.deepEqual({ count: reset.count, streak: reset.streak }, { count: 3, streak: 0 });
});

test("the worn ring's own Log row opens the same log (#6967 review)", () => {
  const p = player();
  const worn = { player: p, item: null, action: "Log", handled: false };
  Log.jewelleryAction(worn);
  assert.equal(worn.handled, true);
  assert.equal(p.sent.length, 1);
  const [script, names, kills, streaks, title] = p.sent[0];
  assert.equal(script, KillLog.KILLCOUNTS_SCRIPT);
  assert.equal(title, "Slayer Kill Log");
  assert.deepEqual(names, ROWS.rows.map((row) => row.name));
});

test("the ring's and gem's Log opens the kill log with the slayer rows, and the boss log is unchanged", () => {
  const spectre = findNpc((definition) => param50(definition) === 41, "spectre");
  const p = player();
  Log.npcKilled({ killer: p, npc: npcOf(spectre), npcId: spectre });

  const ring = { player: p, item: null, action: "Open Log", handled: false };
  Log.jewelleryAction(ring);
  assert.equal(ring.handled, true);
  assert.equal(p.sent.length, 1);
  const [script, names, kills, streaks, title, canReset] = p.sent[0];
  assert.equal(script, KillLog.KILLCOUNTS_SCRIPT);
  assert.deepEqual(names, ROWS.rows.map((row) => row.name));
  assert.equal(kills[0], 1);
  assert.equal(streaks[0], 1);
  assert.equal(title, "Slayer Kill Log");
  assert.equal(canReset, 1);

  const boss = player();
  const event = { player: boss, log: "boss", handled: false };
  api.emitCustomEvent("kill-log:open", event);
  assert.equal(event.handled, true);
  assert.equal(boss.sent.length, 1);
  assert.equal(boss.sent[0][4], "Boss Kill Log");
  assert.equal(boss.sent[0][1].length, 71);
});

test("the collection log's Revenants page shows the revenants killed, every kind of them, streak reset or not", () => {
  const COUNT_VARP = 2048;
  const page = ClogData.tabs().flatMap((tab) => tab.categories).find((category) => category.name === "Revenants");
  /** The count the page sends the client as it is drawn ("Revenant kills: 1"). */
  const shown = (p) => {
    const varps = new Map();
    p.getPacketSender().sendConfig = (id, value) => varps.set(id, value);
    ClogProgress.sendCategoryCounts(p, page);
    return varps.get(COUNT_VARP);
  };

  const p = player();
  assert.equal(shown(p), 0);
  [...REVENANT_IDS, MALEDICTUS_ID].forEach((npcId, index) => {
    Log.npcKilled({ killer: p, npc: npcOf(npcId), npcId });
    assert.equal(shown(p), index + 1, `${npcOf(npcId).getDefinition().getName()} (${npcId})`);
  });

  const spectre = findNpc((definition) => param50(definition) === 41, "spectre");
  Log.npcKilled({ killer: p, npc: npcOf(spectre), npcId: spectre });
  Log.resetRow({ player: p, log: "slayer", name: "Revenants" });
  assert.equal(shown(p), REVENANT_IDS.length + 1, "another monster adds none, and a streak reset takes none away");

  const veteran = player();
  veteran.setAttribute(Log.KILLS_ATTRIBUTE, { Revenants: 3070 });
  assert.equal(shown(veteran), 3070, "kills from before the page was counted");

  const other = { player: veteran, category: "Zulrah", count: null };
  Log.collectionLogCount(other);
  assert.equal(other.count, null, "other pages are left to their own plugins");
});

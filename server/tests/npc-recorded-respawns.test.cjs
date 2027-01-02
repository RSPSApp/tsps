// Run after `yarn build`: node --test tests/npc-recorded-respawns.test.cjs
//
// A killed NPC comes back after the wait recorded for it (npc-captured-respawns.json, written by
// scripts/rsprox-npc-respawns.mjs; docs/npc-respawns.md), and after a third of it on a league world.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const League = require("../plugins/modes/league/Common.LeagueMode");

const RECORDED = require("../data/definitions/npc-captured-respawns.json").npcs;
const HAND_SET = require("../data/definitions/npc-combat-defs.json").npcs;
const SCRIPT = path.resolve(__dirname, "../../scripts/rsprox-npc-respawns.mjs");
const RAT = 2854, MAN = 3106, MOSS_GIANT = 2091, NECHRYAEL = 7278, SMOKE_DEVIL = 498, UNRECORDED = 2855, CHAOS_FANATIC = 6619;
const TILE = [3222, 3214];

before(async () => {
  await boot();
  new NpcDefinitionLoader().load();
});

test("every recorded NPC has its recorded wait, a hand-set one its own, and one without either 25", () => {
  for (const [id, { name, ticks }] of Object.entries(RECORDED)) {
    assert.equal(NpcDefinition.forId(Number(id)).getRespawn(), HAND_SET[id]?.respawn ?? ticks, `${id} ${name}`);
  }
  assert.equal(NpcDefinition.forId(SMOKE_DEVIL).getRespawn(), HAND_SET[SMOKE_DEVIL].respawn);
  assert.equal(RECORDED[UNRECORDED], undefined);
  assert.equal(NpcDefinition.forId(UNRECORDED).getRespawn(), 25);
});

/** World ticks between a killed NPC leaving the world and its return, through its real death. */
async function wait(t, s, id) {
  const { NPCDeathTask, TaskManager, World } = s.core;
  const npc = PluginManager.spawnNpc({ id, x: TILE[0], y: TILE[1], z: 0, wanderRadius: 0 });
  await s.ticks(1);
  TaskManager.submit(new NPCDeathTask(npc));
  for (let tick = 0; tick < 20 && npc.isRegistered(); tick++) await s.ticks(1);
  assert.equal(npc.isRegistered(), false, "it died");
  const gone = World.getProcessCycle();
  const back = () => [...World.getNpcs()].find((other) => other && other !== npc && other.getId() === id
    && other.getLocation().getX() === TILE[0] && other.getLocation().getY() === TILE[1]);
  for (let tick = 0; tick < 60 && !back(); tick++) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it came back");
  const ticks = World.getProcessCycle() - gone;
  PluginManager.removeNpc(clone);
  await s.ticks(1);
  return ticks;
}

test("a killed rat, man, moss giant and greater nechryael are back on the recorded tick, on a main and a league world", async (t) => {
  const s = await scenario(t, { at: [TILE[0], TILE[1] - 3] });
  for (const [id, main, league] of [[RAT, 2, 1], [MAN, 24, 7], [MOSS_GIANT, 29, 9], [NECHRYAEL, 14, 4]]) {
    const name = RECORDED[id].name;
    assert.equal(await wait(t, s, id), main, `${name}, main game`);
    const world = t.mock.method(League, "worldLeague", () => 5);
    assert.equal(await wait(t, s, id), league, `${name}, league`);
    world.mock.restore();
  }
});

test("the Chaos Fanatic respawns in 15 ticks (Wiki), so he is gone for 14", async (t) => {
  const s = await scenario(t, { at: [TILE[0], TILE[1] - 3] });
  assert.equal(RECORDED[CHAOS_FANATIC], undefined, "no recorded wait to use instead");
  assert.equal(await wait(t, s, CHAOS_FANATIC), 14);
});

/** A transcript with one NPC per wait: it dies, goes two ticks later and is back `wait` ticks after that. */
function transcript({ flags = 1, id = 100, waits, animation = "thing_death (9999)", jump = "true" }) {
  const lines = ["version: 236.1", `world: 301, host: x, flags: ${flags}, location: 0, activity: -`];
  let tick = 10;
  for (const wait of waits) {
    const npc = `npc=(index=7, id=thing (${id}), coord=(3200, 3200, 0))`;
    lines.push(`[${tick}]`, `        [idle] ${npc}`, `            [sequence] id=${animation}, delay=0`);
    lines.push(`[${tick + 2}]`, `        [del] ${npc}`, `[${tick + 2 + wait}]`, `        [add] ${npc}, jump=${jump}`);
    tick += 100 + wait;
  }
  return `${lines.join("\n")}\n`;
}

test("the script keeps a wait seen 5 times in 2 main-game recordings and in 4 of 5 returns, and nothing else", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "respawns-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "236"));
  const recordings = [
    [{ id: 100, waits: [14, 14, 14] }, { id: 100, waits: [14, 14, 90] }],
    [{ id: 101, waits: [14, 14] }, { id: 101, waits: [14, 14] }],
    [{ id: 102, waits: [14, 14, 14, 14, 14, 14] }],
    [{ id: 103, waits: [14, 14, 14, 20] }, { id: 103, waits: [14, 14, 20] }],
    [{ id: 104, waits: [4, 4, 4], flags: 1073741825 }, { id: 104, waits: [4, 4, 4], flags: 1073741825 }],
    [{ id: 105, waits: [14, 14, 14], animation: "thing_attack (9998)" }, { id: 105, waits: [14, 14, 14], animation: "thing_attack (9998)" }],
    [{ id: 106, waits: [14, 14, 14], jump: "false" }, { id: 106, waits: [14, 14, 14], jump: "false" }],
  ].flat();
  recordings.forEach((recording, at) => fs.writeFileSync(path.join(root, "236", `0000${at}.txt`.slice(-9)), transcript(recording)));
  const run = (...args) => {
    const out = path.join(root, "out.json");
    execFileSync(process.execPath, [SCRIPT, root, "--workers", "2", "--out", out, ...args]);
    return JSON.parse(fs.readFileSync(out, "utf8")).npcs;
  };
  assert.deepEqual(run(), { 100: { name: "thing", ticks: 14, seen: 5, of: 6, recordings: 2, at: "236/0 tick 26" } });
  assert.deepEqual(Object.keys(run("--league")), ["104"]);
});

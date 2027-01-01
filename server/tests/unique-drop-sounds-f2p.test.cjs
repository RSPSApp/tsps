// Run after `yarn build`: node --test tests/unique-drop-sounds-f2p.test.cjs
//
// Brutus is a free-to-play boss, so his Mooleta has its sound (6765) on a free world too. The world runs as a free one
// with every plugin loaded; the kill goes through the drop table and the sound packets the client gets are read.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before, after, mock } = require("node:test");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "unique-drop-sounds-f2p-"));
const worldFile = path.join(temp, "data", "definitions", "world.json");
fs.mkdirSync(path.dirname(worldFile), { recursive: true });
const shipped = require("../data/definitions/world.json");
fs.writeFileSync(worldFile, JSON.stringify({ ...shipped, plugins: { ...shipped.plugins, FreeToPlay: true } }));
const cwd = process.cwd();
let world;
try {
  process.chdir(temp);
  world = require("../dist/game/definition/WorldDefinition");
} finally {
  process.chdir(cwd);
}
const boss = require("./helpers/boss-world.cjs");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { PluginManager } = require("../dist/plugins/PluginManager");

const HOME = [3222, 3218, 0];
const SOUND = encodeSound(1);
const HEADER = SOUND.length - 8;
let core, api;

before(async () => {
  const read = fs.readFileSync, exists = fs.existsSync;
  const shippedPath = path.resolve(__dirname, "../data/definitions/world.json");
  const localPath = path.resolve(__dirname, "../data/definitions/world.local.json");
  const reads = mock.method(fs, "readFileSync", (file, ...args) => read(file === shippedPath ? worldFile : file, ...args));
  const files = mock.method(fs, "existsSync", (file) => file !== localPath && exists(file));
  try {
    ({ core, api } = await boss.start([HOME]));
  } finally {
    reads.mock.restore();
    files.mock.restore();
  }
});
after(() => {
  boss.stop();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("Brutus' Mooleta has its sound on a free world, his steak has not", (t) => {
  assert.equal(world.isMembersWorld(), false, "a free world");
  const { ItemIdentifiers: I, NpcIdentifiers: N } = core;
  const it = boss.player(t, HOME);
  const session = it.getSession(), send = session.sendClientPacket.bind(session);
  const heard = [];
  session.sendClientPacket = (frame) => {
    if (frame[0] === SOUND[0]) heard.push(frame.readUInt16BE(HEADER));
    return send(frame);
  };
  let rolled;
  api.onCustomEvent("npc-drops:roll", ({ player, drops }) => {
    if (player === it) drops.splice(0, drops.length, { itemId: rolled, amount: 1 });
  });
  const kill = (itemId) => {
    rolled = itemId;
    heard.length = 0;
    const brutus = core.NPC.create(N.BRUTUS, new core.Location(3224, 3220, 0));
    brutus.__skipDefaultRespawn = true;
    core.World.getNpcs().add(brutus);
    PluginManager.emitNpcDeath({ npc: brutus, npcId: N.BRUTUS, killer: it, damagers: [it], location: { x: 3224, y: 3220, z: 0 }, remains: null });
    boss.tick(2);
    core.World.getNpcs().remove(brutus);
    assert.ok([...core.World.getItems()].some((pile) => pile.getItem().getId() === itemId), "the drop lies on the ground");
    return heard.filter((id) => id === 6765).length;
  };
  assert.deepEqual([kill(I.RAW_T_BONE_STEAK), kill(I.MOOLETA)], [0, 1]);
});

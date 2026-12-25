// Run after `yarn build`: node --test tests/harmony-tunnel-pvp.test.cjs
//
// The flooded tunnel under Harmony Island on a PvP world (the shipped world.json with one map-wide pvp zone): the water is
// no safe ground. Real client packets, World ticks and every plugin.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const WORLD_JSON = path.join("definitions", "world.json"), readFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  const text = readFileSync.call(this, file, ...rest);
  if (!String(file).endsWith(WORLD_JSON)) return text;
  const world = JSON.parse(String(text));
  return JSON.stringify({ ...world, zones: [...world.zones, { tags: ["pvp"] }] });
};

const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const OVERLAY = (161 << 16) | 1, WATER = 448;
let core, nextName = 1;
before(async () => { core = await boot(); });

function fighter(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...at));
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setUsername(`harmonypvp${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  applySetup(player, planSetup({ skills: { attack: 99, strength: 99, defence: 99, hitpoints: 99 }, quests: { "The Great Brain Robbery": "complete" } }, core), core);
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.FISHBOWL_HELMET));
  player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(core.ItemIdentifiers.DIVING_APPARATUS));
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return { player, attack: (other) => connection.dispatch([{ type: "player_option", index: other.player.getIndex(), option: 1 }]) };
}

test("a player can be attacked under water as on the dry floor beside it, and the PvP icons stay", async (t) => {
  assert.equal(core.WorldDefinition.hasGlobalWorldTag("pvp"), true);
  const seen = [];
  for (const [x, y, z] of [[3800, 9254, 1], [3800, 9254, 0]]) {
    const attacker = fighter(t, [x, y, z]), target = fighter(t, [x + 1, y, z]);
    for (let i = 0; i < 3; i++) core.World.process();
    const sender = target.player.getPacketSender();
    assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId === WATER, z === 1);
    await attacker.attack(target);
    for (let i = 0; i < 12; i++) core.World.process();
    seen.push({ area: target.player.getArea()?.getName?.(), icons: sender.getSubInterfaceAt((161 << 16) | 3)?.groupId, attacked: attacker.player.isSkulled() });
  }
  assert.equal(seen[0].attacked, true);
  assert.deepEqual(seen[0], seen[1]);
});

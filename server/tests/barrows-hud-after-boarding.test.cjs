// Run after `yarn build`: node --test tests/barrows-hud-after-boarding.test.cjs
//
// A trip can leave its finished fade (fade_overlay, 174) in the atmosphere slot for the rest of the session, as
// boarding a boat did until it closed its own. The brothers' HUD (24) uses the same slot and takes its place, as live opens 24 on the landing
// (rsprox.com 617bcca1 t1160). A fade that is still running, or anything else there, keeps the slot.
// A real player in a headless world (helpers/scenario.cjs) boards as the client does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const ATMOSPHERE = (161 << 16) | 1;
const HUD = 24;
const FADE = 174;
const FADE_SCRIPT = 948;
const DARKNESS = 96;
const PORT_SARIM = [3050, 3193];
const MOUND = [3565, 3289, 0];
const CHEST_ROOM = [3551, 9694, 0];
const LUMBRIDGE = [3222, 3218, 0];
/** Longer than any fade runs. */
const FADE_OVER = 10;

async function boarded(t) {
  const s = await scenario(t, { at: PORT_SARIM, skills: { sailing: 50, construction: 50 }, quests: { all: "complete" } });
  const { player, core } = s, sender = player.getPacketSender();
  const Barrows = require("../plugins/minigames/Barrows.plugin")._test;
  for (const [x, y] of [MOUND, CHEST_ROOM]) core.RegionManager.loadMapFiles(x, y);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.SPADE, 1));
  Sailing.giveBoat(player, "raft", "port_sarim");
  const run = await s.run(async (sdk) => {
    await sdk.client.actions.interactLoc(/^Gangplank$/, "Board");
    await sdk.client.actions.waitForTicks(6);
  });
  assert.equal(run.reached, true, run.why);
  assert.ok(Sailing.instanceAboard(player), "aboard");
  const group = () => sender.getSubInterfaceAt(ATMOSPHERE)?.groupId ?? null;
  assert.equal(group(), null, "boarding closes its fade");
  sender.mountSubInterface(ATMOSPHERE, FADE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: [0, 0, 0, 255, 50] }] });
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = player;
  const state = () => [player.getLocation().getZ(), group()];
  return {
    player, core, sender, Barrows, group, state,
    ticks: (count) => Array.from({ length: count }, () => { core.World.process(); return state(); }),
    go: (tile) => player.moveTo(new core.Location(...tile)),
    fade: (out) => sender.mountSubInterface(ATMOSPHERE, FADE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }] }),
    /** The client's own bytes for the spade's Dig. */
    async dig() {
      const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === core.ItemIdentifiers.SPADE);
      const frame = Buffer.alloc(9);
      frame[0] = ClientPacketId.IF_BUTTON2;
      frame.writeInt32BE(core.CacheDefinitions.getComponentId("inventory:items"), 1);
      frame.writeUInt16BE(slot, 5);
      frame.writeUInt16BE(core.ItemIdentifiers.SPADE, 7);
      await connection.dispatch(decodeClientPackets(frame));
      connection.processTurnPackets();
    },
  };
}

test("after boarding: a first run has the HUD from the surface on, and the next run after a chest from its landing", async (t) => {
  const f = await boarded(t);
  f.ticks(FADE_OVER);
  f.go(MOUND);
  assert.deepEqual(f.ticks(2), [[0, HUD], [0, HUD]]);
  await f.dig();
  assert.deepEqual(f.ticks(3), [[0, HUD], [3, HUD], [3, HUD]]);
  f.go(CHEST_ROOM);
  assert.deepEqual(f.ticks(1), [[0, HUD]]);
  Object.assign(f.player.getAttribute("barrows"), { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 600, chestOpen: true });
  f.Barrows.searchChest(f.player, 1);
  f.go(MOUND);
  assert.deepEqual(f.ticks(2), [[0, null], [0, null]]);
  await f.dig();
  assert.deepEqual(f.ticks(2), [[0, null], [3, HUD]]);
});

test("after boarding: the chest looted under a leftover fade, then the next run", async (t) => {
  const f = await boarded(t);
  f.ticks(FADE_OVER);
  f.go(MOUND);
  f.ticks(1);
  f.player.getAttribute("barrows").looted = true;
  f.fade(false);
  f.ticks(FADE_OVER + 1);
  assert.equal(f.group(), FADE, "no HUD wanted: the slot is left alone");
  await f.dig();
  assert.deepEqual(f.ticks(2), [[0, FADE], [3, HUD]]);
});

test("after boarding: leaving Barrows closes the HUD, and coming back opens it", async (t) => {
  const f = await boarded(t);
  f.ticks(FADE_OVER);
  for (let visit = 0; visit < 2; visit++) {
    f.go(MOUND);
    assert.deepEqual(f.ticks(1), [[0, HUD]]);
    f.go(LUMBRIDGE);
    assert.deepEqual(f.ticks(2), [[0, null], [0, null]]);
  }
});

test("after boarding and a teleport elsewhere, the HUD still takes the fade's place", async (t) => {
  const f = await boarded(t);
  f.go(LUMBRIDGE);
  f.ticks(FADE_OVER);
  assert.equal(f.group(), FADE, "nothing else has closed it");
  f.go(MOUND);
  assert.deepEqual(f.ticks(1), [[0, HUD]]);
  await f.dig();
  assert.deepEqual(f.ticks(3), [[0, HUD], [3, HUD], [3, HUD]]);
});

test("a transition's fade keeps the slot until it lifts, also after boarding", async (t) => {
  const f = await boarded(t);
  f.ticks(FADE_OVER);
  // As a climb fades (LocTeleports): black, the move, the fade back in a tick later, closed two ticks after that.
  f.fade(true);
  f.ticks(2);
  f.go(MOUND);
  assert.deepEqual(f.ticks(1), [[0, FADE]]);
  const back = f.fade(false);
  assert.deepEqual(f.ticks(2), [[0, FADE], [0, FADE]]);
  f.sender.closeSubInterfaceMount(back);
  assert.deepEqual(f.ticks(1), [[0, HUD]]);
});

test("a fade that stays after it is over gives way, and another display does not", async (t) => {
  const f = await boarded(t);
  f.go(MOUND);
  f.ticks(FADE_OVER);
  assert.equal(f.group(), HUD);
  f.fade(false);
  const seen = f.ticks(FADE_OVER + 1).map(([, group]) => group);
  assert.deepEqual(seen.slice(0, 3), [FADE, FADE, FADE], "still running");
  assert.equal(seen.at(-1), HUD, "over");
  const dark = f.sender.mountSubInterface(ATMOSPHERE, DARKNESS, 1);
  f.ticks(FADE_OVER * 2);
  assert.ok(f.sender.getSubInterfaceAt(ATMOSPHERE) === dark);
  f.sender.closeSubInterfaceMount(dark);
  assert.deepEqual(f.ticks(1), [[0, HUD]]);
});

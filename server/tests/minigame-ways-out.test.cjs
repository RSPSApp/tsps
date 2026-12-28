// Run after `yarn build`: node --test tests/minigame-ways-out.test.cjs
// What three minigames leave on the screen, or refuse at the door: the skull and multi-combat icons after Last Man
// Standing, the shaking camera after Barrows, and a Pest Control lander at 4,000 points. Every plugin is loaded,
// World.process() ticks real players, and clicks arrive as client packets.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const PVP_ICONS = 90;
const PVP_ICONS_SLOT = (161 << 16) | 3; // toplevel_osrs_stretch:pvp_icons
const MULTIWAY = 4605;
const PALACE = [3293, 3172]; // Al Kharid palace, a multi-combat area
const LMS_LOBBY = [3141, 3637, 1];
const TUNNELS = [3551, 9694];
const LANDER = [2657, 2639];
const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);

let core;
before(async () => {
  ({ core } = await World.start([PALACE, LMS_LOBBY, TUNNELS, [3565, 3288], LANDER]));
});
after(() => World.stop());

/** Watches the packets a player is sent: the interface in the icons' slot, the varbits, the camera. */
function watch(player) {
  const sender = player.getPacketSender();
  const seen = { icons: null, varbits: new Map(), camera: [] };
  const spy = (name, note) => {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return send(...args); };
  };
  spy("sendSubInterface", (uid, id) => { if (uid === PVP_ICONS_SLOT) seen.icons = id; });
  spy("closeSubInterface", (uid) => { if (uid === PVP_ICONS_SLOT) seen.icons = null; });
  spy("sendVarbit", (id, value) => seen.varbits.set(id, value));
  spy("sendCameraShake", () => seen.camera.push("shake"));
  spy("sendCameraReset", () => seen.camera.push("still"));
  return seen;
}

const clickObject = (player, id, x, y) => World.send(player, { type: "object_option", id, x, y, clickType: 1 });

const ENDINGS = {
  won: (game, player, other) => game.forfeit(other),
  dead: (game, player) => game.died(player, null),
  forfeit: (game, player) => game.forfeit(player),
};
for (const [ending, end] of Object.entries(ENDINGS)) {
  test(`Last Man Standing, ${ending}: the skull and multi-combat icons are back on the screen after the game`, (t) => {
    const player = World.player(t, LMS_LOBBY);
    const other = World.player(t, LMS_LOBBY);
    const seen = watch(player);
    const game = new (lms("Match").Game)([player, other], lms("Common").data.modes.find((mode) => mode.key === "casual"));
    game.start();
    World.tick(3);
    assert.equal(seen.icons, PVP_ICONS, "in the game");
    game.begun = true;
    end(game, player, other);
    World.tick(10);
    assert.equal(lms("Match").gameOf(player) ?? null, null, "out of the game");
    assert.equal(seen.icons, PVP_ICONS, "back in the lobby");
    player.moveTo(new core.Location(...PALACE, 0));
    World.tick(3);
    assert.deepEqual([seen.icons, seen.varbits.get(MULTIWAY)], [PVP_ICONS, 1], "a multi-combat area shows its icon");
  });
}

/** A player in the tunnels whose run is done but for the chest. */
function atTheChest(t) {
  const { _test: Barrows } = require("../plugins/minigames/Barrows.plugin");
  const player = World.player(t, TUNNELS);
  const seen = watch(player);
  World.tick(2);
  Object.assign(Barrows.getRun(player), { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 600, chestOpen: true });
  const { chest, ladders } = Barrows.getTunnelMap();
  // Looting moves the way out, so it is looked up when it is used.
  const ladder = () => ladders.find((each) => Barrows.roomAt(new core.Location(each.x, each.y, 0)) === Barrows.getRun(player).exitRoom);
  return { player, seen, chest, ladder };
}

test("Barrows: the ladder out of the looted tunnels stills the camera, and so does a death in them", async (t) => {
  for (const way of ["ladder", "death"]) {
    const { player, seen, chest, ladder } = atTheChest(t);
    player.moveTo(new core.Location(chest.x, chest.y - 1, 0));
    World.tick(2);
    await clickObject(player, chest.id, chest.x, chest.y);
    assert.ok(World.until(() => seen.camera.length > 0, 15), `the chest is looted: ${player.messages.at(-1)}`);
    assert.deepEqual(seen.camera, ["shake"]);
    if (way === "ladder") {
      const { id, x, y } = ladder();
      player.moveTo(new core.Location(x, y - 1, 0));
      World.tick(1);
      await clickObject(player, id, x, y);
      assert.ok(World.until(() => player.getLocation().getZ() === 3, 15), "up in the crypt");
    } else {
      player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
      assert.ok(World.until(() => player.getLocation().getY() < 9000, 30), "respawned");
    }
    World.tick(2);
    assert.equal(seen.camera.at(-1), "still", way);
    const sent = seen.camera.length;
    World.tick(5);
    assert.equal(seen.camera.length, sent, `${way}: and stays still`);
  }
});

test("Pest Control: the squire lets nobody with 4,000 points board (Wiki)", async (t) => {
  const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");
  const novice = require("../plugins/minigames/PestControl.plugin")._test.BOATS.find((boat) => boat.key === "novice");
  const player = World.player(t, LANDER);
  const board = async () => {
    await clickObject(player, novice.gangplankId, 2658, 2639);
    World.tick(4);
    return novice.waitingBounds.inside(player.getLocation());
  };
  Rewards.setPoints(player, 4000);
  assert.equal(await board(), false);
  assert.match(player.getDialogueManager().getCurrent()?.getText() ?? "", /4,000 commendation points/);
  assert.equal(Rewards.getPoints(player), 4000);
  player.getDialogueManager().reset();
  Rewards.setPoints(player, 3999);
  assert.equal(await board(), true, "one short of the limit still boards");
});

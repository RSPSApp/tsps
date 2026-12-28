// From server/: node --test tests/hunter-polar-kebbit-tracking.test.cjs (after yarn build).
//
// A polar kebbit's trail starts at one of two holes in the Rellekka Hunter area (Wiki, Polar kebbit and Hole (Hunter)):
// Inspect shows the first tracks, the logs and tunnels show the next ones, and the noose wand takes the kebbit from the
// snow drift at the end, from Hunter level 1. A whole world: every plugin loaded, a new account, the map's own objects,
// each click through the object packet handler and the walk that follows it.
// - The lines, the catch in one tick and the kebbit that runs from an unworn wand: rsprox 75 (rev 227, Leagues V,
//   ticks 14704-14805). Wiki, Noose wand: "the player must equip the wand to catch it".
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

/** The two holes, and the objects the trails run past, from the map (floor 1). */
const HOLES = [[19640, 2711, 3830], [19641, 2717, 3819]];
const STOPS = [[19422, 2708, 3825], [19419, 2711, 3819], [19418, 2712, 3815], [19425, 2713, 3827], [19423, 2714, 3821],
  [19420, 2715, 3820], [19424, 2718, 3829], [19426, 2718, 3832], [19421, 2721, 3827]];
const DRIFTS = [[19435, 2708, 3819], [19435, 2712, 3831], [19435, 2716, 3827], [19435, 2718, 3820]];
const START = [2714, 3825, 1];
const FOUND = "It looks like there might be something hiding under this snowdrift.";
const INTO_TUNNEL = "You can just make out some tracks leading into the tunnel.";
const LINES = ["Nothing seems to be out of place here.", "You find more tracks.", INTO_TUNNEL, FOUND];

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  core.RegionManager.loadMapFiles(START[0], START[1], true);
});
after(() => PM.emitServerShutdown({}));

function hunter(t) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`kebbit${hunter.count = (hunter.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...START));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  const messages = [];
  const send = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (text) => { messages.push(String(text)); return send(text); });
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
  });
  /** Clicks option `op` of an object, walks there, and gives the first new line; null when nothing answers. */
  const click = ([id, x, y], op = 1, ticks = 40) => {
    messages.length = 0;
    new ObjectActionPacketListener().executeAction(player, id, x, y, op);
    for (let i = 0; i < ticks && !messages.length; i++) core.World.process();
    return messages[0] ?? null;
  };
  return { player, click, messages };
}

/** Starts at `hole` and looks at every stop until the snow drift that hides the kebbit; that drift. */
function track(click, hole) {
  assert.equal(click(hole), "Closer inspection reveals tracks leading away from the burrow.");
  const look = (stop) => {
    const line = click(stop);
    assert.ok(LINES.includes(line), `${stop}: ${line}`);
    return line;
  };
  for (let step = 0; step < 14; step++) {
    for (const stop of STOPS) assert.notEqual(look(stop), FOUND, `${stop} is no snow drift`);
    const drift = DRIFTS.find((stop) => look(stop) === FOUND);
    if (drift) return drift;
  }
  return assert.fail("the trail ends at a snow drift");
}

for (const hole of HOLES) {
  test(`the hole ${hole[0]} starts a trail that ends in a caught polar kebbit`, (t) => {
    const { player, click, messages } = hunter(t);
    const I = core.ItemIdentifiers;
    const { Skill } = core;
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.NOOSE_WAND, 1));
    assert.equal(player.getSkillManager().getMaxLevel(Skill.HUNTER), 1);
    const drift = track(click, hole);

    const xp = player.getSkillManager().getExperience(Skill.HUNTER);
    const sounds = [], animations = [];
    const sender = player.getPacketSender();
    t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
    const animate = player.performAnimation.bind(player);
    t.mock.method(player, "performAnimation", (animation) => { animations.push(animation.getId()); return animate(animation); });
    assert.equal(click(drift, 2), "You manage to noose a polar kebbit that is hiding in the snowdrift.");
    assert.deepEqual([messages.length, sounds, animations], [1, [2566, 2637], [5256]]);
    assert.equal(player.getSkillManager().getExperience(Skill.HUNTER) - xp, 30);
    for (const item of [I.POLAR_KEBBIT_FUR, I.RAW_BEAST_MEAT, I.BONES]) assert.equal(player.getInventory().getAmount(item), 1);
  });
}

test("with the wand only in the pack the kebbit runs off, and the trail is gone", (t) => {
  const { player, click, messages } = hunter(t);
  const I = core.ItemIdentifiers;
  player.getInventory().add(new core.Item(I.NOOSE_WAND, 1));
  const drift = track(click, HOLES[0]);
  const xp = player.getSkillManager().getExperience(core.Skill.HUNTER);
  click(drift, 2);
  assert.deepEqual(messages, ["As you kick randomly, a creature scrabbles out from the snowdrift and runs off.", "Maybe you would be better off using a noose wand."]);
  assert.equal(player.getSkillManager().getExperience(core.Skill.HUNTER), xp);
  assert.equal(player.getInventory().getAmount(I.POLAR_KEBBIT_FUR), 0);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.NOOSE_WAND, 1));
  assert.notEqual(click(drift, 2, 10), "You manage to noose a polar kebbit that is hiding in the snowdrift.", "a new trail is needed");
});

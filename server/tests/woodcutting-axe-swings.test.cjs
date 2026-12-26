// Run after `yarn build`: node --test tests/woodcutting-axe-swings.test.cjs
//
// Each axe's chop plays the swing that holds that axe: the cache's sequence names the item it puts in the hand.
// Both Infernal axes (or) played `human_openheavychest` (8778), an empty-handed heave at a chest's lid. Recorded:
// rsprox.net 3254 (revision 233, a normal members' world) plays 12026 and 11939 at the Wintertodt.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("woodcutting-axe-swings");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AXES_BEST_FIRST } = require("../plugins/skills/Woodcutting.plugin.js");

const AT = { x: 3109, y: 3424 };
/** A sequence names a held item as its id plus 512. */
const HELD_ITEM = 512;
let core, C, I, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  C = core.CacheDefinitions;
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT.x, AT.y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const swingOf = (id) => AXES_BEST_FIRST.find((axe) => axe.id === id).animationId;
function heldIn(sequence) {
  const { leftHandItem = -1, rightHandItem = -1 } = C.getSeq(sequence);
  return [leftHandItem, rightHandItem].filter((item) => item >= HELD_ITEM).map((item) => item - HELD_ITEM);
}

test("both Infernal axes (or), charged or not, swing their own axe", () => {
  assert.deepEqual([I.INFERNAL_AXE_OR_, I.INFERNAL_AXE_UNCHARGED__2].map((id) => heldIn(swingOf(id))), Array(2).fill([I.INFERNAL_AXE_OR_]));
  assert.deepEqual([I.INFERNAL_AXE_OR__3, I.INFERNAL_AXE_UNCHARGED__4].map((id) => heldIn(swingOf(id))), Array(2).fill([I.INFERNAL_AXE_OR__3]));
});

test("every axe's swing holds that axe; one out of charges holds its charged self, a league's crystal axe the crystal axe", () => {
  const HOLDS = new Map([
    [I.ECHO_AXE, I.CRYSTAL_AXE], [50003, I.CRYSTAL_AXE],
    // Both are named plain "Infernal axe (uncharged)".
    [I.INFERNAL_AXE_UNCHARGED__2, I.INFERNAL_AXE_OR_], [I.INFERNAL_AXE_UNCHARGED__4, I.INFERNAL_AXE_OR__3],
  ]);
  assert.ok(AXES_BEST_FIRST.length > 30, `${AXES_BEST_FIRST.length} axes`);
  for (const { id, animationId } of AXES_BEST_FIRST) {
    const name = C.getItem(HOLDS.get(id) ?? id).name.replace(/ \((?:uncharged|inactive)\)$/, "");
    assert.deepEqual(heldIn(animationId).map((item) => C.getItem(item).name), [name], `${id} plays ${C.getSeqName(animationId)}`);
  }
});

for (const [axe, swing] of [["INFERNAL_AXE_OR_", 12026], ["INFERNAL_AXE_OR__3", 11939]]) {
  test(`chopping a tree with ${axe} plays ${swing} until the log comes`, async (t) => {
    t.mock.method(Math, "random", () => 0.3);
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setUsername("axeswing" + next++);
    player.setAttribute("bot-skip-persistence", true);
    player.setLocation(new core.Location(AT.x, AT.y, 0));
    assert.equal(core.World.getPlayers().add(player), true);
    player.needsPlacement = false;
    for (const skill of [core.Skill.WOODCUTTING, core.Skill.FIREMAKING]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
    player.getInventory().setItem(0, new core.Item(I[axe]));
    const connection = new ClientConnection(channel);
    connection.player = player;
    const played = [], animate = player.performAnimation.bind(player);
    player.performAnimation = (animation) => { played.push(animation.getId()); return animate(animation); };
    const tree = new core.GameObject(C.getLocId("oaktree"), new core.Location(AT.x + 1, AT.y, 0), 10, 0, null);
    core.ObjectManager.register(tree, true);
    t.after(() => {
      core.TaskManager.cancelTasks(player.getIndex());
      if (player.isRegistered()) core.World.getPlayers().removes(player);
      core.ObjectManager.deregister(tree, true);
    });
    await connection.dispatch([{ type: "object_option", id: tree.getId(), x: AT.x + 1, y: AT.y, action: "Chop down" }]);
    connection.processTurnPackets();
    const xp = () => player.getSkillManager().getExperience(core.Skill.WOODCUTTING);
    const had = xp();
    for (let i = 0; i < 16 && xp() === had; i++) core.World.process();
    assert.ok(xp() > had, "a log came");
    assert.deepEqual([...new Set(played)], [swing]);
  });
}

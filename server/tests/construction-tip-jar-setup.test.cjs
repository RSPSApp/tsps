// Run after `yarn build`: node --test tests/construction-tip-jar-setup.test.cjs
// The tip jar's Setup (rsprox 253 rev229): a mesbox shows "Donation notifications: Active /
// Attempt to bank on logout: Disabled" (green 004f00 / red 7f0000), Continue opens "Select an
// option" (Mute donation notifications? / Enable banking on logout? / No changes), and after
// each toggle the mesbox shows the new state and the menu returns until "No changes".
// Real engine: every plugin, a real Player, a real house with a garden tip jar.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.TSPS_CLANS_FILE = path.join(require("./helpers/isolated-plugin-runtime.cjs")("construction-tip-jar-setup"), "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Instance, Data, Construction;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, PvpMode: false, TutorialIsland: false, WorldAdmin: false } };
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); }
  finally { noAdmin.mock.restore(); }
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Construction = require("../plugins/skills/construction/Core.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 8850;
function owner(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername("jarowner" + nextIndex++);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  const save = Instance.createDefaultHouseSave();
  save.owned = true;
  save.location = 1;
  const garden = save.rooms.flat(2).find(room => room?.roomKey === "GARDEN");
  assert.ok(garden, "the default house has a garden");
  garden.furniture.GARDEN_TIP_JAR = "TIP_JAR";
  p.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(p, true));
  t.mock.method(House, "saveHouse", () => {});
  p.moveTo(new core.Location(2954, 3224, 0));
  p.setNeedsPlacement(false);
  assert.equal(House.enterHouse(p, false), true);
  const house = House.houseFor(p);
  t.after(() => core.TaskManager.cancelTasks(house));
  const jarId = Data.BUILDABLE_BY_KEY.get("TIP_JAR").objectIds[0];
  const jar = house.furnitureObjects.find(object => object.getId() === jarId);
  assert.ok(jar, "the tip jar stands in the garden");
  return { player: p, house, jar };
}

const GREEN = "004f00", RED = "7f0000";
const stateLine = (muted, bank) =>
  `Donation notifications: <col=${muted ? RED : GREEN}>${muted ? "Muted" : "Active"}</col><br>Attempt to bank on logout: <col=${bank ? GREEN : RED}>${bank ? "Enabled" : "Disabled"}</col>`;

function setupJar(player, jar) {
  const at = jar.getLocation();
  const clickType = core.ObjectDefinition.forId(jar.getId()).getInteractions().indexOf("Setup") + 1;
  assert.ok(clickType > 0, "the jar has a Setup option");
  const event = { player, object: jar, objectId: jar.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  assert.equal(event.handled, true);
}

function continueBox(player) {
  const current = player.getDialogueManager().getCurrent();
  assert.equal(current?.constructor?.name, "StatementDialogue");
  assert.equal(player.getDialogueManager().handleResume((229 << 16) | 2, 0), true);
}

test("Setup loops: state box, Select an option, toggle re-shows the box (rsprox-253)", (t) => {
  const { player, house, jar } = owner(t);
  const prompts = [];
  t.mock.method(Construction.api, "sendMultiChatboxPrompt", (who, title, ...pairs) => prompts.push({ title, pairs }));
  setupJar(player, jar);
  assert.equal(player.getDialogueManager().getCurrent()?.getText?.(), stateLine(false, false));
  continueBox(player);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].title, "Select an option");
  assert.deepEqual([prompts[0].pairs[0], prompts[0].pairs[2], prompts[0].pairs[4]],
    ["Mute donation notifications?", "Enable banking on logout?", "No changes"]);
  prompts[0].pairs[1](); // mute
  assert.equal(player.getDialogueManager().getCurrent()?.getText?.(), stateLine(true, false));
  continueBox(player);
  assert.equal(prompts.length, 2);
  assert.deepEqual([prompts[1].pairs[0], prompts[1].pairs[2], prompts[1].pairs[4]],
    ["Unmute donation notifications?", "Enable banking on logout?", "No changes"]);
  prompts[1].pairs[3](); // bank on logout
  assert.equal(player.getDialogueManager().getCurrent()?.getText?.(), stateLine(true, true));
  continueBox(player);
  assert.equal(prompts.length, 3);
  assert.deepEqual([prompts[2].pairs[0], prompts[2].pairs[2], prompts[2].pairs[4]],
    ["Unmute donation notifications?", "Disable banking on logout?", "No changes"]);
  prompts[2].pairs[5](); // No changes: the menu closes without showing the box again
  assert.equal(prompts.length, 3);
  assert.deepEqual({ muted: house.save.tipJar.muted, bankOnLogout: house.save.tipJar.bankOnLogout }, { muted: true, bankOnLogout: true });
});

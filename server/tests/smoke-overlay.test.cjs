// Run after `yarn build`: node --test tests/smoke-overlay.test.cjs
// The smoke on the screen (smokeoverlay 313 in overlay_atmosphere) in the Smoke Dungeon and the Smoke
// Devil Dungeon, mask or not, and the Smoke option's chat menu that hides it or brings it back
// (rsprox 3009, rev 231; Leagues VI 1161, 1158, 4099).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const ATMOSPHERE = (161 << 16) | 1;
let core;
let Smoke;
const hooks = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  require("../plugins/skills/slayer/State.Slayer").init({ core, emitCustomEvent() {} });
  Smoke = require("../plugins/world/SmokeOverlay.plugin");
  Smoke.register({
    core,
    persistAttribute() {},
    onPlayerProcess: (handler) => (hooks.process = handler),
    onObjectInteraction: (name, actions) => (hooks[name] = actions),
  });
});

function player(x, y) {
  const varbits = new Map();
  const attributes = new Map();
  const mounts = new Map();
  const dialogues = [];
  let location = new core.Location(x, y, 0);
  const sender = {
    getVarbit: (id) => varbits.get(id) ?? 0,
    sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
    getVarp: () => 0,
    getSubInterfaceAt: (uid) => mounts.get(uid),
    sendSubInterface: (uid, groupId) => { mounts.set(uid, { targetUid: uid, groupId }); return sender; },
    closeSubInterface: (uid) => { mounts.delete(uid); return sender; },
    sendInterfaceRemoval: () => sender,
  };
  const self = {
    getLocation: () => location,
    moveTo: (to) => (location = to),
    getPacketSender: () => sender,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getDialogueManager: () => ({ startDialogues: (chain) => dialogues.push(chain) }),
    overlay: () => mounts.get(ATMOSPHERE)?.groupId ?? null,
    mounts,
    dialogues,
    tick: () => hooks.process({ player: self }),
  };
  return self;
}

/** The menu the Smoke option opened: its title and options, and a way to pick one. */
function menu(player) {
  const chain = player.dialogues.at(-1);
  const dialogue = chain.getDialogues().get(0);
  return { title: dialogue.getTitle(), options: dialogue.getOptions(), pick: (option) => dialogue.execute(option) };
}

test("the smoke shows in either dungeon and goes as the player leaves; the boss room and the surface have none", () => {
  assert.equal(Smoke.placeAt(new core.Location(3206, 9379, 0))?.name, "Smoke Dungeon", "the well's landing");
  assert.equal(Smoke.placeAt(new core.Location(2404, 9415, 0))?.name, "Smoke Devil Dungeon", "the cave's landing");
  assert.equal(Smoke.placeAt(new core.Location(2360, 9450, 0)), null, "the Thermonuclear boss room");
  assert.equal(Smoke.placeAt(new core.Location(3310, 2962, 0)), null, "the well on the surface");
  const devil = player(2404, 9415);
  devil.tick();
  assert.equal(devil.overlay(), Smoke.SMOKE_OVERLAY);
  devil.moveTo(new core.Location(2411, 3061, 0));
  devil.tick();
  assert.equal(devil.overlay(), null, "out of the cave");
  const desert = player(3206, 9379);
  desert.tick();
  assert.equal(desert.overlay(), Smoke.SMOKE_OVERLAY);
});

test("a transition's fade in the slot is left alone; the smoke follows once it closes", () => {
  const someone = player(3206, 9379);
  someone.mounts.set(ATMOSPHERE, { targetUid: ATMOSPHERE, groupId: 174 });
  someone.tick();
  assert.equal(someone.overlay(), 174);
  someone.mounts.delete(ATMOSPHERE);
  someone.tick();
  assert.equal(someone.overlay(), Smoke.SMOKE_OVERLAY);
});

test("the Smoke option asks as live does and hides or brings back the smoke, for each dungeon on its own", () => {
  const someone = player(2411, 3061);
  hooks["Smoky cave"].Smoke({ player: someone });
  let asked = menu(someone);
  assert.equal(asked.title, "Do you want to turn the smoke overlay off?");
  assert.deepEqual(asked.options, ["Yes, hide the smoke overlay.", "No, leave it on."]);
  asked.pick(2);
  someone.moveTo(new core.Location(2404, 9415, 0));
  someone.tick();
  assert.equal(someone.overlay(), Smoke.SMOKE_OVERLAY, "No keeps it");
  hooks["Smoky cave"].Smoke({ player: someone });
  menu(someone).pick(1);
  const toggle = core.CacheDefinitions.getVarbitId("slayer_smoke_toggle");
  assert.equal(someone.getPacketSender().getVarbit(toggle), 1, "slayer_smoke_toggle set, as 1161 records it");
  someone.tick();
  assert.equal(someone.overlay(), null, "hidden");
  someone.moveTo(new core.Location(3206, 9379, 0));
  someone.tick();
  assert.equal(someone.overlay(), Smoke.SMOKE_OVERLAY, "the Smoke Dungeon keeps its own choice");
  hooks["Smokey well"].Smoke({ player: someone });
  menu(someone).pick(1);
  someone.tick();
  assert.equal(someone.overlay(), null);
  assert.equal(someone.getAttribute(Smoke.SMOKE_DUNGEON_HIDDEN), true);
  hooks["Smokey well"].Smoke({ player: someone });
  asked = menu(someone);
  assert.equal(asked.title, "Do you want to turn the smoke overlay back on?");
  assert.deepEqual(asked.options, ["Yes, turn the smoke overlay on.", "No, leave it off."]);
  asked.pick(1);
  someone.tick();
  assert.equal(someone.overlay(), Smoke.SMOKE_OVERLAY, "back on");
});

// Leagues VI 1161 tick 9489-9495 (and rev 226 1654): Breive's warning at an unprotected Enter.
test("Breive warns an unprotected player at the Smoky cave; Enter anyway goes in, Stay outside does not; a mask goes straight past", () => {
  require("../plugins/skills/slayer/Equipment.Slayer").init({ core, emitCustomEvent() {} });
  require("../plugins/bosses/thermonuclear/Common.ThermonuclearSmokeDevil").init({ core });
  const Area = require("../plugins/bosses/thermonuclear/Area.ThermonuclearSmokeDevil");
  const cave = { getId: () => core.CacheDefinitions.getLocId("smokedevil_cave_entrance") };
  const visitor = (head) => {
    const someone = player(2411, 3061);
    someone.getLocation().clone = () => new core.Location(2411, 3061, 0);
    someone.getEquipment = () => ({ getItems: () => (head ? [new core.Item(head)] : []) });
    return someone;
  };
  const enter = (someone) => {
    const event = { player: someone, object: cave, clickType: 1, handled: false };
    Area.warnAtEntrance(event);
    return event;
  };

  const masked = visitor(core.ItemIdentifiers.FACEMASK);
  assert.equal(enter(masked).handled, false, "a facemask: the cave's own Enter goes in");
  assert.equal(enter(visitor(core.ItemIdentifiers.SLAYER_HELMET)).handled, false, "a Slayer helmet too");

  const bare = visitor(null);
  assert.equal(enter(bare).handled, true, "no mask: Breive stops it");
  const chain = bare.dialogues.at(-1).getDialogues();
  assert.equal(chain.get(0).getText?.() ?? chain.get(0).text, Area.SMOKE_WARNING.line);
  const options = chain.get(1);
  assert.equal(options.getTitle(), "Select an option");
  assert.deepEqual(options.getOptions(), ["Enter anyway.", "Stay outside."]);
  options.execute(2);
  assert.deepEqual([bare.getLocation().getX(), bare.getLocation().getY()], [2411, 3061], "Stay outside.");
  options.execute(1);
  assert.deepEqual([bare.getLocation().getX(), bare.getLocation().getY()], [2404, 9415], "Enter anyway.: the dungeon's entrance");
  const other = { getId: () => core.CacheDefinitions.getLocId("sword_haunted_well") };
  const event = { player: visitor(null), object: other, clickType: 1, handled: false };
  Area.warnAtEntrance(event);
  assert.equal(event.handled, false, "other locs are left alone");
});

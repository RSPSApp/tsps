// Run after `yarn build`: node --test tests/wizards-guild-refusal.test.cjs
// The Wizards' Guild doors under 66 Magic: live turns the player to Wizard Distentor, who says why
// (local recording 1002291, revision 242, tick 1449, the north-west leaf 1732 at 2584,3088).
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const diary = require("../plugins/achievements/diaries/ArdougneMagicGuildDiary.AchievementDiaries");

const SHORT_LINE = "You need a magic level of 66. The magical energy in here is unsafe for those below that level.";
const LONG_LINE = "You need a magic level of 66 for admittance to the guild. The magical energy inside the guild is unsafe for anyone below that level. For any other business please ring for attention.";
/** Wizard Distentor's spawn in npc-spawns.json (guild_wizard, a multi-NPC). */
const DISTENTOR_SPAWN = { id: 3248, x: 2594, y: 3089 };

const savedAreas = [...AreaManager.areas];
let core, doorIds, index = 26900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  require("../plugins/npcs/NpcDialogues.plugin").register(PM.createApi("NpcDialogues"));
  diary.register(PM.createApi("ArdougneMagicGuildDiaryRefusalTest"));
  doorIds = new Set([core.ObjectIdentifiers.MAGIC_GUILD_DOOR, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2]);
});

after(() => AreaManager.areas.splice(0, AreaManager.areas.length, ...savedAreas));

function fixture(t, { x, y, magic, distentor = true }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setRegistered(true);
  player.setUsername(`wizguild${index}`);
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, magic, false);
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, magic, false);
  const npc = distentor ? core.NPC.create(DISTENTOR_SPAWN.id, new core.Location(DISTENTOR_SPAWN.x, DISTENTOR_SPAWN.y, 0)) : null;
  player.getLocalNpcs = () => (npc ? [npc] : []);
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, npc };
}

function open(player, id, x, y) {
  const event = {
    player,
    objectId: id,
    definition: core.ObjectDefinition.forId(id),
    location: { x, y, z: 0 },
    // As Doors.plugin.js sends it: the click's option index, no option name.
    clickType: 1,
    handled: false,
  };
  diary._test.toggleDoor(doorIds, event);
  return event;
}

function shown(player) {
  const current = player.getDialogueManager().getCurrent();
  return current ? String(current.text ?? current.getText?.() ?? current.lines?.join?.(" ") ?? JSON.stringify(current)) : "";
}

const words = (text) => text.replace(/<br>/g, " ").replace(/\s+/g, " ").trim();

test("under 66 Magic, Wizard Distentor turns the player away with the leaf's line, facing him", (t) => {
  const { MAGIC_GUILD_DOOR: LEFT, MAGIC_GUILD_DOOR_2: RIGHT } = core.ObjectIdentifiers;
  for (const [id, x, y, standX, line, leaf] of [
    [LEFT, 2584, 3088, 2584, SHORT_LINE, "north-west (captured)"],
    [LEFT, 2597, 3087, 2598, SHORT_LINE, "south-east"],
    [RIGHT, 2584, 3087, 2583, LONG_LINE, "south-west"],
    [RIGHT, 2597, 3088, 2597, LONG_LINE, "north-east"],
  ]) {
    const { player, npc } = fixture(t, { x: standX, y, magic: 65 });
    const event = open(player, id, x, y);
    assert.equal(event.handled, true, `${leaf}: the door stays shut`);
    assert.equal(player.getDialogueManager().isActive(), true, `${leaf}: a dialogue opens`);
    assert.equal(words(shown(player)), line, `${leaf}: Wizard Distentor's line`);
    assert.ok(player.getPositionToFace()?.equals(npc.getLocation()), `${leaf}: the player turns to Wizard Distentor`);
  }
});

test("the refusal still plays when Wizard Distentor is out of view", (t) => {
  const { player } = fixture(t, { x: 2584, y: 3088, magic: 1, distentor: false });
  const event = open(player, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088);
  assert.equal(event.handled, true);
  assert.equal(words(shown(player)), SHORT_LINE);
});

test("66 Magic, boosted or not, opens the door with no dialogue", (t) => {
  for (const [magic, base] of [[66, 66], [66, 60], [99, 99]]) {
    const { player } = fixture(t, { x: 2584, y: 3088, magic });
    player.getSkillManager().setMaxLevels(core.Skill.MAGIC, base, false);
    const event = open(player, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088);
    assert.equal(event.handled, false, `${magic} (base ${base}) Magic: the door opens`);
    assert.equal(player.getDialogueManager().isActive(), false, `${magic} Magic: nobody speaks`);
  }
});

test("leaving and closing never start the refusal", (t) => {
  const { player } = fixture(t, { x: 2585, y: 3088, magic: 1 });
  const leaving = open(player, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088);
  assert.equal(leaving.handled, false, "a player inside walks out");
  assert.equal(player.getDialogueManager().isActive(), false);

  const { player: outside } = fixture(t, { x: 2584, y: 3088, magic: 1 });
  const closing = { player: outside, objectId: core.ObjectIdentifiers.MAGIC_GUILD_DOOR,
    definition: core.ObjectDefinition.forId(core.ObjectIdentifiers.MAGIC_GUILD_DOOR),
    location: { x: 2584, y: 3088, z: 0 }, option: "close", handled: false };
  diary._test.toggleDoor(doorIds, closing);
  assert.equal(closing.handled, false);
  assert.equal(outside.getDialogueManager().isActive(), false);
});

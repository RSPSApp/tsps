// Laying a trap that lies on the ground, by its own option there: whose may be laid. Real players, packets, plugins,
// cache and map. From server/: node --test tests/hunter-ground-trap-owners.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
// The groups made here go with this file's own player saves, which are deleted after it.
const saves = path.dirname(process.env.PLAYER_SAVE_DATABASE_PATH);
process.env.TSPS_GROUPS_FILE = path.join(saves, "groups.json");
process.env.TSPS_GROUP_IRONMAN_FILE = path.join(saves, "group-ironman.json");

const TILE = [3200, 3290, 0];
const REFUSED = "You're an Ironman, so you can't take items that other players have dropped.";
const KINDS = { BIRD_SNARE: "Bird snare", BOX_TRAP: "Box trap", MAGIC_BOX: "Magic box" };
let core, I, Traps;

before(async () => {
  await h.setup([[TILE[0], TILE[1]]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  Traps = require("../plugins/skills/hunter/Traps.Hunter");
});
after(() => h.teardown());

function player(t, mode = null) {
  const f = h.actor(t, { at: TILE, done: ["eagles_peak"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  f.player.setLocation(new core.Location(...TILE));
  f.player.getInventory().resetItems();
  for (const set of ["setMaxLevels", "setCurrentLevel"]) f.player.getSkillManager()[set](core.Skill.HUNTER, 99, false);
  if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
  t.after(() => {
    for (const stack of core.ItemOnGroundManager.ownedBy(f.player.getUsername())) core.ItemOnGroundManager.deregister(stack);
  });
  f.messages.length = 0;
  return f;
}
const lying = (id) => core.World.getItems().filter((stack) => stack.getItem().getId() === id && !stack.isPendingRemoval());
const said = (f) => f.messages.map((message) => message.text);

/** Drops the trap with its own Drop click, and waits until everybody sees it. */
async function drop(f, id) {
  f.player.getInventory().adds(id, 1);
  await h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Drop" });
  for (let i = 0; i < 101; i++) {
    core.World.processCycle++;
    core.ItemOnGroundManager.process();
  }
  assert.equal(lying(id).length, 1, "dropped");
  return lying(id)[0];
}
/** "Lay" (a magic box's "Activate"), the fourth option, then the time to set it up: whether it stands. It is cleared again. */
async function lay(f, id) {
  await h.dispatch(f, { type: "ground_item_action", itemId: id, x: TILE[0], y: TILE[1], optionIndex: 4 });
  h.ticks(f, 8);
  const trap = core.ObjectManager.objectsAt(new core.Location(...TILE)).map((object) => Traps.find(object)).find(Boolean);
  if (!trap) return false;
  assert.equal(trap.player, f.player);
  Traps.remove(trap);
  f.player.setLocation(new core.Location(...TILE));
  return true;
}

for (const [key, name] of Object.entries(KINDS)) {
  test(`${name}: every kind of Ironman is refused another player's, and another player is not`, async (t) => {
    const id = I[key];
    const owner = player(t);
    const stack = await drop(owner, id);
    for (const mode of ["ironman", "hardcore", "ultimate", "group", "group-hardcore", "group-unranked"]) {
      const iron = player(t, mode);
      assert.deepEqual([await lay(iron, id), said(iron), lying(id)], [false, [REFUSED], [stack]], mode);
    }
    const other = player(t);
    assert.deepEqual([await lay(other, id), lying(id)], [true, []], "an ordinary player lays it");
  });

  test(`${name}: an Ironman lays their own, and a Group Ironman a group mate's`, async (t) => {
    const id = I[key];
    const iron = player(t, "ironman");
    await drop(iron, id);
    assert.deepEqual([await lay(iron, id), lying(id)], [true, []]);

    const leader = player(t, "group");
    const mate = player(t, "group");
    const command = async (f, text) => { await h.dispatch(f, { type: "chat", messageType: "public", text: `::group ${text}` }); h.ticks(f, 2); };
    await command(leader, "create");
    await command(leader, `invite ${mate.player.getUsername()}`);
    await command(mate, `accept ${leader.player.getUsername()}`);
    await drop(leader, id);
    assert.deepEqual([await lay(mate, id), lying(id)], [true, []]);
  });
}

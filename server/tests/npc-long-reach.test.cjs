// Run after `yarn build`: node --test tests/npc-long-reach.test.cjs
// Options that work from several tiles away in sight (a grave's Check, flash powder on a Rogues' Den guard, a falcon
// after a kebbit) from behind a wall: the player walks towards the NPC and acts from the first tile that sees it. The
// walk aimed at the edge of the reach, so it could end behind the wall, even further away: "I can't reach that!".
// Every plugin is loaded, World.process() ticks real players, and clicks arrive as client packets.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
const Run = require("../plugins/minigames/roguesden/Run.RoguesDen");

const CANT_REACH = "I can't reach that!";
// Where the player died -> where they come back to it from.
const GRAVES = {
  "Lumbridge Castle's ground floor": [[3208, 3214], [[3209, 3211], [3210, 3211], [3209, 3210], [3216, 3219]]],
  "a shop in Varrock": [[3217, 3415], [[3212, 3416], [3212, 3414], [3210, 3420]]],
  "a field with a fence": [[3226, 3296], [[3231, 3295], [3232, 3295]]],
};
const BOAT = [2655, 2964];

let core;
let I;
before(async () => {
  ({ core } = await World.start([...Object.values(GRAVES).map(([tile]) => tile), [2958, 5003], [2370, 3587], BOAT]));
  I = core.ItemIdentifiers;
});
after(() => World.stop());

/** The spawns aren't loaded here, so an NPC is put on its own spawn tile, and stays there. */
function spawn(t, id, [x, y, z = 0]) {
  const npc = core.NPC.create(id, new core.Location(x, y, z));
  npc.getMovementCoordinator().setRadius(0);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

for (const [place, [[x, y], starts]] of Object.entries(GRAVES)) {
  test(`a grave in ${place} opens from around the walls near it`, async (t) => {
    const it = World.player(t, [x, y]);
    it.getInventory().adds(I.ROPE, 1);
    it.getInventory().adds(I.BRONZE_PICKAXE, 1);
    it.setSkullTimer(100);
    it.setHitpoints(0);
    assert.ok(World.until(() => Grave.npcOf(it) && it.getHitpoints() > 0, 30), "the death left a grave");
    const grave = Grave.npcOf(it);
    const check = grave.getCurrentDefinition(it).getActions().indexOf("Check") + 1;
    for (const [fromX, fromY] of starts) {
      it.moveTo(new core.Location(fromX, fromY, 0));
      it.needsPlacement = false;
      World.tick(2);
      Grave.close(it);
      it.messages.length = 0;
      await World.send(it, { type: "npc_option", index: grave.getIndex(), clickType: check });
      World.until(() => Grave.isOpen(it) || it.messages.includes(CANT_REACH), 30);
      assert.ok(Grave.isOpen(it), `from ${fromX}, ${fromY}: ${it.messages} at ${it.getLocation()}`);
      const at = it.getLocation();
      assert.ok(Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= Grave.ACCESS_RANGE, "from within its seven tiles");
    }
  });
}

test("flash powder is thrown at a Rogues' Den guard from around a corner", async (t) => {
  const guard = spawn(t, core.NpcIdentifiers.ROGUE_GUARD, [2958, 5003, 1]);
  for (const from of [[2957, 5007, 1], [2957, 5009, 1]]) {
    const it = World.player(t, from);
    Run.start(it);
    it.getInventory().adds(I.FLASH_POWDER, 1);
    const slot = it.getInventory().getSlotForItemId(I.FLASH_POWDER);
    await World.send(it, { type: "item_on_npc", targetIndex: guard.getIndex(), itemId: I.FLASH_POWDER, slot, widgetId: 149 << 16 });
    const thrown = () => it.getInventory().getAmount(I.FLASH_POWDER) === 0;
    World.until(() => thrown() || it.messages.includes(CANT_REACH), 30);
    assert.ok(thrown(), `from ${from}: ${it.messages} at ${it.getLocation()}`);
  }
});

test("the falcon is sent after a kebbit from behind the rocks", async (t) => {
  const kebbit = spawn(t, core.NpcIdentifiers.SPOTTED_KEBBIT, [2370, 3587]);
  const option = kebbit.getDefinition().getActions().indexOf("Catch") + 1;
  for (const from of [[2375, 3583], [2376, 3583]]) {
    const it = World.player(t, from);
    await World.send(it, { type: "npc_option", index: kebbit.getIndex(), clickType: option });
    World.until(() => it.messages.length > 0, 30);
    // Without a falcon on the arm the hunt says so, once the kebbit is in reach.
    assert.ok(it.messages.length > 0 && !it.messages.includes(CANT_REACH), `from ${from}: ${it.messages} at ${it.getLocation()}`);
  }
});

test("the ogre boat, five tiles wide, is boarded from right beside it where its corner tile is out of sight", async (t) => {
  const boat = spawn(t, 6260, BOAT);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "recipe_for_disaster");
  for (const from of [[2657, 2963], [2657, 2962]]) {
    const it = World.player(t, from);
    it.setAttribute("recipe-for-disaster:skrach-progress", 100); // the boat has come, once the stage is sent
    quest.setStage(it, 4);
    World.tick(1);
    const board = boat.getCurrentDefinition(it).getActions().indexOf("Board") + 1;
    await World.send(it, { type: "npc_option", index: boat.getIndex(), clickType: board });
    World.until(() => it.getDialogueManager().isActive() || it.messages.includes(CANT_REACH), 30);
    assert.ok(it.getDialogueManager().isActive(), `from ${from}: ${it.messages} at ${it.getLocation()}`);
  }
});

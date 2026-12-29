// Run after `yarn build`: node --test tests/dt2-memory-room-air.test.cjs
// Desert Treasure II: the memory room's air. Touching its fourth growth solves the room and starts the fade out;
// if the player had little air left, the air ran out during that fade and pulled them back to the passage entrance.
// That move cancelled the fade's own exit, so the room was never marked complete and the Brain Pillar room stayed sealed.
// Now the fourth growth ends the underwater air at once and refills it, so the player is moved out and the room is solved.
// Every plugin is loaded and the world ticks; supplied, not played: the account, its quest progress and where it stands.
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const GROWTH = 49391, AIR_VARBIT = 15211;
process.env.TSPS_CLANS_FILE = path.join(path.dirname(process.env.PLAYER_SAVE_DATABASE_PATH), "clans.json"); // with the file's own saves

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** A player leaves the world with their areas before the next one comes. */
let visits = [];
function clear() {
  const over = visits.splice(0);
  for (const { v } of over) if (v.player.isRegistered()) v.core.World.getRemovePlayerQueue().push(v.player);
  over[0]?.v.core.World.process();
  for (const { end } of over) end();
}
afterEach(clear);
/** The helper listens for each player's combat tasks, which this test doesn't ask for. */
const TASKS = ["completed", "complete", "failed"].map((name) => `combat-achievements:${name}`);
async function visit(t, at, progress = {}, inventory = [], stage = CHAPTERS_STAGE) {
  let end;
  const v = await bossVisit({ after: (remove) => { end = remove; } }, { at, quests: { all: "complete", [QUEST]: stage }, inventory });
  for (const name of TASKS) v.PM.customEventHooks.get(name).pop();
  visits.push({ v, end });
  for (const [key, value] of Object.entries(progress)) v.player.setAttribute(PREFIX + key, value);
  v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.at = () => { const at = v.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  return v;
}
const varbit = (v, id) => v.player.getPacketSender().getVarbit(id) ?? 0;

test("the memory room's air does not run out after its fourth growth is touched", async (t) => {
  const v = await visit(t, [3610, 9473], { "scar-maze-three-active": true });
  v.ticks(1);
  const area = v.player.getAttribute(PREFIX + "scar-maze-three");
  assert.ok(area, "the player is in the final passage");
  // The fourth growth in the order [0, 1, 2, 3] is source (1914, 6434); stand beside it at (1913, 6434).
  const growth = area.tile(1914 - 1856, 6434 - 6400, 0);
  const exit = area.tile(57, 26, 0);
  v.player.moveTo(area.tile(1913 - 1856, 6434 - 6400, 0));
  v.ticks(1);
  v.player.setAttribute(PREFIX + "scar-memory-underwater", true);
  v.player.setAttribute(PREFIX + "scar-maze-three-air", 1);
  v.player.setAttribute(PREFIX + "scar-memory-order", [0, 1, 2, 3]);
  v.player.setAttribute(PREFIX + "scar-memory-step", 3);
  const shown = varbit(v, AIR_VARBIT);
  v.input(() => v.clickObject(GROWTH, [growth.getX(), growth.getY()], "Touch"));
  v.ticks(8);
  assert.ok(!v.messages.some((line) => /run out of air/.test(line)), `the air does not run out: ${JSON.stringify(v.messages)}`);
  assert.equal(v.player.getAttribute(PREFIX + "scar-memory-complete"), true, "the room is marked solved");
  assert.deepEqual(v.at(), [exit.getX(), exit.getY(), exit.getZ()], "the player is out at the room's exit");
  assert.equal(varbit(v, AIR_VARBIT), shown, "the breath display is left as it was");
});

// Run after `yarn build`: node --test tests/random-event-bot-login.test.cjs
// A saved bot logs in where it was saved. Saved inside a random event's area (the server stopped during its stay), it goes back
// where the event took it from, as a player does, whether or not its plan asks for random events now. Real plugins and login.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { spawnBot } = require("../plugins/bots/Spawn.Bots");

const RETURN = "random-events:return-location";
const MAZE = [2911, 4576, 0], HOME = [3222, 3222, 0], LUMBRIDGE = [3222, 3218, 0];
const place = (player) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

before(() => h.setup([[2911, 4576], [3222, 3218]], { definitions: true }));
after(() => h.teardown());

let next = 0;
function login(t, { at, from = null, randomEvents = false, bot = true }) {
  const { core, PM } = h;
  const saves = core.GameConstants.PLAYER_PERSISTENCE;
  const save = { applyToPlayer: (player) => {
    player.setLocation(new core.Location(...at));
    if (from) player.setAttribute(RETURN, { x: from[0], y: from[1], z: from[2] });
  } };
  core.GameConstants.PLAYER_PERSISTENCE = { load: () => save };
  let player;
  try { player = spawnBot(core, "stay" + next++, { x: 3200, y: 3200, z: 0 }, { persistent: true, resume: true }); } finally { core.GameConstants.PLAYER_PERSISTENCE = saves; }
  core.World.getAddPlayerQueue().splice(core.World.getAddPlayerQueue().indexOf(player), 1);
  player.setAttribute("bot-skip-persistence", true);
  player.setPlayerBot(bot);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  assert.deepEqual(place(player), at, "logs in where it was saved");
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  if (randomEvents) player.setBotRules({ randomEvents });
  for (let i = 0; i < 3; i++) PM.emitPlayerProcess({ player });
  return player;
}

test("a bot, or a player, saved in an event's area goes back where it came from", (t) => {
  for (const how of [{}, { randomEvents: true }, { bot: false }]) {
    const player = login(t, { at: MAZE, from: HOME, ...how });
    assert.deepEqual(place(player), HOME, JSON.stringify(how));
    assert.equal(player.getAttribute(RETURN) ?? null, null);
    assert.deepEqual(place(login(t, { at: MAZE, ...how })), LUMBRIDGE, "without a place to go back to");
    assert.deepEqual(place(login(t, { at: HOME, ...how })), HOME, "anywhere else it stays");
  }
});

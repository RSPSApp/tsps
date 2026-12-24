// A player's login ends with "player:bootstrap-complete", on which the quests and others send what the player's client is to show
// (NetworkBuilder.sendPlayerBootstrap). The bots host logs its bots in itself, so it ends their login the same way, once their
// account is set up: a bot sees what a player with that account sees.
// Run after `yarn build`: node --test tests/bot-login-finished.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TEOMAT = [1454, 3173];
const ITZLA_VIS_VARBIT = 11123; // vmq3_itzla_vis: 1 shows Prince Itzla at the Teomat
before(() => h.setup([TEOMAT], { definitions: true }));
after(() => h.teardown());

/** Logs a bot in through the real host, as far as its first turn: its script does not play. */
function logIn(t, setup) {
  const Host = require("../plugins/bots/Host.Bots");
  const { World } = h.core;
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  const [username] = Host.deploy({ script: script.id, at: { x: TEOMAT[0], y: TEOMAT[1] - 1, z: 0 }, names: ["Finisher"], setup });
  const entry = Host.entryOf(username), { player } = entry;
  t.after(() => { Host.remove(username); World.getPlayers().remove(player); });
  entry.held = true;
  const queue = World.getAddPlayerQueue();
  queue.splice(queue.indexOf(player), 1);
  assert.equal(World.getPlayers().add(player, true), true);
  Host.turn(entry, Date.now());
  return { Host, entry, player };
}

test("a bot whose account has finished Twilight's Promise is shown Prince Itzla at the Teomat, as a player is", (t) => {
  const { player } = logIn(t, { quests: { "Twilight's Promise": "complete" } });
  assert.equal(player.getPacketSender().getVarbit(ITZLA_VIS_VARBIT), 1);
});

test("a bot's login finishes once, on its first turn", (t) => {
  const finished = [], emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, event) {
    if (name === "player:bootstrap-complete") finished.push(event.username);
    return emit.call(this, name, event);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  const { Host, entry } = logIn(t, null);
  Host.turn(entry, Date.now());
  assert.deepEqual(finished, ["Finisher"]);
});

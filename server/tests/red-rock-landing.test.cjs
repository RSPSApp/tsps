// Run after `yarn build`: node --test tests/red-rock-landing.test.cjs
//
// Red Rock's port is shut until The Red Reef leads there. rsprox 2010069 (rev 243, quest not started, Sailing level 1 where
// the port needs 52): Disembark at t1384, t1387 and t1389 and Dock at t1452 answer with a message box that names the quest,
// not the level, on the click's tick; the sails come down first (t1384). 4152 (t477) and 1002457 (t836, t4492) land and dock
// from stage 10 on. A real player in a headless world (helpers/scenario.cjs) clicks as the client does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { setSailMode } = require("../plugins/skills/sailing/Helm.Sailing");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
const castaway = require("../plugins/skills/sailing/Castaway.Sailing");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const GANGPLANKS = 59835; // plus the port id
const RED_ROCK_BUOY = 59791; // sailing_docking_buoy_red_rock
const NO_DISEMBARK = "You need to progress through The Red Reef quest to disembark here.";
const NO_DOCK = "You need to progress through The Red Reef quest to dock here.";
const [LOW_DISEMBARK, LOW_DOCK] = ["disembark", "dock"].map((verb) => `You need a Sailing level of 52 to ${verb} here.`);
const HOME = "the_pandemonium";
const MAN = castaway.KINDS[0];
const quest = () => getRegisteredQuests().find(({ key }) => key === "the_red_reef");
const port = (id) => content().docks.find((dock) => dock.id === id);

/** The lines `player` is sent from now on, in message boxes or the chatbox. */
function linesOf(t, player) {
  const lines = [];
  const sender = player.getPacketSender(), send = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { lines.push(text); return send(type, text, ...rest); });
  return lines;
}

/** A player aboard their own raft beside the port `id`, last docked at The Pandemonium. */
async function beside(t, id, { stage = 0, sailing = 99, ...setup } = {}) {
  const dock = port(id);
  const s = await scenario(t, { at: [dock.landing.x, dock.landing.y], skills: { sailing }, ...setup });
  const { player } = s;
  player.setAttribute("quest.the_red_reef.stage", stage);
  Sailing.giveBoat(player, "raft", HOME);
  Sailing.board(player, HOME);
  const boat = Sailing.instanceAboard(player);
  t.after(() => { if (Sailing.instanceAboard(player)) Sailing.disembark(player, HOME); });
  const place = () => Object.assign(boat, { fineX: dock.mooring.fineX, fineY: dock.mooring.fineY });
  place();
  await s.run((sdk) => sdk.client.actions.waitForTicks(2));
  place();
  const click = async (tile, loc, option, ticks = 5) => {
    const run = await s.run(async (sdk) => {
      sdk.client.write.interactLoc(tile.x, tile.y, loc, option);
      await sdk.client.actions.waitForTicks(ticks);
    });
    assert.equal(run.reached, true, run.why);
  };
  return {
    s, player, boat, lines: linesOf(t, player),
    disembark: () => click(dock.gangplank, GANGPLANKS + dock.portId, "Disembark"),
    dock: () => click(dock.buoy, RED_ROCK_BUOY, "Dock"),
    aboard: () => Sailing.instanceAboard(player) === boat,
    lastDock: () => player.getSailing().lastDock,
  };
}

test("not started: Disembark and Dock name the quest, even below the port's level, and the boat stays as it was", async (t) => {
  for (const sailing of [1, 99]) {
    const f = await beside(t, "red_rock", { sailing });
    await f.disembark();
    assert.deepEqual(f.lines, [NO_DISEMBARK], `level ${sailing}`);
    f.lines.length = 0;
    await f.dock();
    assert.deepEqual(f.lines, [NO_DOCK], `level ${sailing}`);
    assert.ok(f.aboard());
    assert.equal(f.lastDock(), HOME);
  }
});

test("the sails come down before the refusal (t1384)", async (t) => {
  const f = await beside(t, "red_rock");
  setSailMode(f.player, f.boat, "full");
  assert.notEqual(f.boat.moveMode, BoatMoveMode.Stopped);
  await f.disembark();
  assert.equal(f.boat.moveMode, BoatMoveMode.Stopped);
  assert.deepEqual(f.lines, [NO_DISEMBARK]);
});

test("stage 8 is refused; from 10, where Floopa sends the player there, they land and the quest goes on", async (t) => {
  const early = await beside(t, "red_rock", { stage: 8 });
  await early.disembark();
  await early.dock();
  assert.deepEqual(early.lines, [NO_DISEMBARK, NO_DOCK]);

  const sent = await beside(t, "red_rock", { stage: 10 });
  await sent.dock();
  assert.equal(sent.lastDock(), "red_rock");
  assert.ok(sent.aboard());
  await sent.disembark();
  assert.ok(!sent.aboard());
  assert.equal(quest().getStage(sent.player), 12);

  const done = await beside(t, "red_rock", { stage: 42 });
  await done.disembark();
  assert.ok(!done.aboard());
  assert.ok(![...sent.lines, ...done.lines].some((line) => /progress through/.test(line)));
});

test("with the quest far enough, the port still needs its Sailing level", async (t) => {
  const f = await beside(t, "red_rock", { stage: 10, sailing: 51 });
  await f.disembark();
  await f.dock();
  assert.deepEqual(f.lines, [LOW_DISEMBARK, LOW_DOCK]);
  assert.ok(f.aboard());
});

test("a castaway still goes ashore where the quest keeps the player aboard", async (t) => {
  const f = await beside(t, "red_rock");
  const at = f.player.getLocation();
  const npc = castaway.spawn(f.player, { x: at.getX(), y: at.getY(), z: at.getZ() }, () => 0);
  castaway.adrift.delete(npc);
  castaway.passengers.set(f.boat, { npc, kind: MAN });
  t.after(() => castaway.passengers.delete(f.boat));
  await f.disembark();
  assert.ok(!castaway.passengers.has(f.boat));
  assert.deepEqual(f.lines, [`${castaway.NAME}|${MAN.thanks}`]);
  assert.ok(f.aboard());
  f.lines.length = 0;
  await f.disembark();
  assert.deepEqual(f.lines, [NO_DISEMBARK]);
});

test("a guest's own quest counts when they step off a friend's boat", async (t) => {
  const owner = await beside(t, "red_rock", { stage: 42 });
  const s = await scenario(t, { at: [port("red_rock").landing.x, port("red_rock").landing.y] });
  const guest = s.player;
  Sailing.dock(owner.player, "red_rock");
  assert.equal(Sailing.boardAsGuest(guest, owner.player, "red_rock", 5), null);
  await s.run((sdk) => sdk.client.actions.waitForTicks(2)); // the gangplank turns to Disembark
  t.after(() => { if (Sailing.guestBoat(guest)) Sailing.disembarkGuest(guest, "red_rock"); });
  const lines = linesOf(t, guest);
  const { gangplank, portId } = port("red_rock");
  const leave = async () => {
    const run = await s.run(async (sdk) => {
      sdk.client.write.interactLoc(gangplank.x, gangplank.y, GANGPLANKS + portId, "Disembark");
      await sdk.client.actions.waitForTicks(5);
    });
    assert.equal(run.reached, true, run.why);
  };
  await leave();
  assert.deepEqual(lines, [NO_DISEMBARK]);
  assert.ok(Sailing.guestBoat(guest));
  guest.setAttribute("quest.the_red_reef.stage", 42);
  await leave();
  assert.ok(!Sailing.guestBoat(guest));
});

test("other ports don't ask for the quest, and Entrana's search still comes after its level", async (t) => {
  const other = await beside(t, "port_sarim");
  await other.disembark();
  assert.ok(!other.aboard());
  const entrana = { inventory: ["Iron platebody"] };
  const low = await beside(t, "entrana", { ...entrana, sailing: 1 });
  await low.disembark();
  assert.deepEqual(low.lines, [`You need a Sailing level of ${port("entrana").level} to disembark here.`]);
  const armed = await beside(t, "entrana", entrana);
  await armed.disembark();
  assert.equal(armed.lines.length, 1);
  assert.doesNotMatch(armed.lines[0], /Sailing level|Red Reef/);
  assert.ok(armed.aboard());
});

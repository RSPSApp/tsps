// Run after `yarn build`: node --test tests/one-way-climbs.test.cjs
//
// Stairs and ladders whose only option is "Climb" go the one way they lead and never ask "Which way would you like to
// climb?" (docs/climbing.md); the middle of a flight asks, in live's words. Real object_option packets with every plugin loaded; each place is climbed there and back.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const ClimbLinks = require("../plugins/objects/ClimbLinks");
const { travelDestinations } = require("../plugins/objects/Ladders.plugin");

const CLIMB_UP = 828;
let core, nextName = 1;
before(async () => { core = await boot(); });

/** [what, the loc, the tile climbed from, the landing, the animation, the loc that leads back]. */
const PAIRS = [
  ["Shayzien house stairs", [27201, 1521, 3562, 0], [1524, 3563, 0], [1520, 3563, 1], null, [27202, 1521, 3562, 1]],
  ["Arceuus house stairs, seven tiles across in the same lane (as rsprox.com 23bd23bb@703-722)", [27851, 1654, 3721, 0], [1655, 3724, 0], [1655, 3717, 1], null, [27852, 1654, 3718, 1]],
  ["Arceuus, the eastern of two stairs side by side", [27854, 1717, 3766, 0], [1718, 3765, 0], [1718, 3772, 1], null, [27856, 1717, 3768, 1]],
  ["Lovakengj house ladder", [28539, 1452, 3746, 0], [1453, 3746, 0], [1453, 3746, 1], CLIMB_UP, [28540, 1452, 3746, 1]],
  ["Port Piscarilius ladder, ground floor", [27634, 1781, 3719, 0], [1782, 3719, 0], [1782, 3719, 1], CLIMB_UP, [27635, 1781, 3719, 1]],
  ["Port Piscarilius ladder, first floor, two tiles from the one down", [27634, 1781, 3717, 1], [1782, 3717, 1], [1782, 3717, 2], CLIMB_UP, [27635, 1781, 3717, 2]],
  ["Taverley Dungeon steps (rsprox 3250)", [30189, 2904, 9813, 0], [2906, 9813, 0], [2903, 9813, 1], null, [30190, 2904, 9813, 1]],
  ["Mount Karuulm's lower steps", [34531, 1330, 10205, 1], [1334, 10205, 1], [1329, 10205, 0], null, [34530, 1330, 10205, 0]],
  ["Ferox Enclave stairs, first floor", [39643, 3142, 3635, 1], [3142, 3634, 1], [3142, 3637, 2], null, [39650, 3142, 3635, 2]],
  ["Lithkren's dungeon stairs in the copy Dragon Slayer II uses (as the other copy's in rsprox 717)", [32113, 3549, 10410, 0], [3549, 10409, 0], [3549, 10414, 0], null, [32113, 3549, 10410, 0]],
  ["the ladder out of the Ourania Cave", [29636, 3015, 5630, 0], [3015, 5629, 0], [2453, 3231, 0], CLIMB_UP, [29635, 2452, 3231, 0]],
];

function climber(t, at, setup = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...at));
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setUsername(`oneway${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  applySetup(player, planSetup({ skills: { hitpoints: 99 }, ...setup }, core), core); // Mount Karuulm's floor burns
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const animations = [];
  const performAnimation = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { animations.push(animation.getId()); return performAnimation(animation); };
  const click = ([id, x, y]) => connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  const answer = (childIndex) => connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex }]);
  return { player, animations, click, answer, at: () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], asked: () => MultiChatboxPrompt.getPending(player)?.title ?? null };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };

/** The placed loc, from the cache's own map. */
function placed([id, x, y, z]) {
  core.RegionManager.loadMapFiles(x, y);
  const object = (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? []).find((o) => o.getId() === id);
  assert.ok(object, `loc ${id} at ${x},${y},${z}`);
  return object;
}

for (const [what, loc, from, to, animation, back] of PAIRS) {
  test(`${what}: one click goes the one way, and the way back returns`, async (t) => {
    const p = climber(t, from);
    await p.click(loc);
    ticks(6);
    assert.equal(p.asked(), null, "no question");
    assert.deepEqual(p.at(), to);
    assert.deepEqual(p.animations, animation === null ? [] : [animation]);
    await p.click(back);
    ticks(6);
    assert.equal(p.asked(), null, "no question on the way back");
    assert.deepEqual(p.at(), from);
    assert.equal(p.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("Lithkren's top stairs in the copy Dragon Slayer II uses lead out to the island", async (t) => {
  const p = climber(t, [3549, 10389, 0]);
  await p.click([32112, 3549, 10385]);
  ticks(10);
  assert.deepEqual(p.at(), [3554, 4002, 0]);
});

test("the stairs in Duke Sucellus' asylum lead back out to the heavy door (where rsprox 3285@19761 starts from)", async (t) => {
  const p = climber(t, [3039, 6417, 0], { quests: { "Desert Treasure II": "complete" } });
  await p.click([49101, 3038, 6415]);
  ticks(10);
  assert.deepEqual(p.at(), [2927, 10353, 0]);
  assert.equal(p.player.getMovementQueue().isMovementBlocked(), false);
});

test("the same click on every tick climbs once, though the other end stands on the same tile a floor up", async (t) => {
  const p = climber(t, [1453, 3746, 0]);
  for (let tick = 0; tick < 6; tick++) {
    await p.click([28539, 1452, 3746]);
    await p.click([28539, 1452, 3746]);
    ticks(1);
  }
  ticks(4);
  assert.deepEqual(p.at(), [1453, 3746, 1]);
  assert.deepEqual(p.animations, [CLIMB_UP]);
  assert.equal(p.asked(), null);
});

/** [where, the loc, the tile clicked from, the question, its options, the floor each option leads to]. */
const QUESTIONS = [
  ["Lumbridge castle's stairs (rsprox.com 3fb34705@4338)", [16672, 3204, 3207, 1], [3205, 3209, 1],
    "Climb up or down the stairs?", ["Climb up the stairs.", "Climb down the stairs."], [2, 0]],
  ["the ladder of Lumbridge's general store (rsprox 2818@182)", [16684, 3229, 3213, 1], [3229, 3214, 1],
    "Climb up or down the ladder?", ["Climb Up.", "Climb Down."], [2, 0]],
  ["the Grand Tree's ladder (rsprox 1151@89)", [56233, 2466, 3495, 1], [2466, 3494, 1],
    "Climb up or down the ladder?", ["Climb Up.", "Climb Down.", "Climb all the way up."], [2, 0, 3]],
  ["the Wizards' Tower (rsprox 1693@4406)", [12537, 3103, 3159, 1], [3105, 3160, 1], "Which way do you want to go?", ["Up", "Down"], [2, 0]],
  ["the Dark Wizards' Tower (rsprox.com 6b502198@3585)", [11889, 2907, 3334, 1], [2906, 3335, 1],
    "Select an option", ["Climb up", "Climb down"], [2, 0]],
  ["the Dark Warriors' Fortress (rsprox.com 387b0757@4027)", [14747, 3022, 3625, 1], [3023, 3625, 1],
    "Select an option", ["Climb up", "Climb down"], [2, 0]],
  ["the Lighthouse (rsprox.com 1a591ab3@931)", [4569, 2506, 3640, 1], [2505, 3641, 1], "Select an option", ["Climb up.", "Climb down."], [2, 0]],
  ["the Lighthouse of its quest (the same recording's)", [4569, 2442, 4600, 1], [2441, 4601, 1],
    "Select an option", ["Climb up.", "Climb down."], [2, 0]],
  ["the Wilderness stairs (rsprox 463@3)", [14736, 3280, 3936, 1], [3281, 3938, 1], "Select an option", ["Climb up", "Climb down"], [2, 0]],
  ["Civitas illa Fortis' wooden stairs (rsprox 1162@8636)", [52631, 1647, 3091, 1], [1646, 3092, 1],
    "Climb up or down the stairs?", ["Climb up.", "Climb down."], [2, 0]],
];

for (const [where, loc, from, title, options, floors] of QUESTIONS) {
  test(`the middle of a flight asks which way in live's words: ${where}`, async (t) => {
    for (const [index, floor] of floors.entries()) {
      const p = climber(t, from);
      const shown = [], sender = p.player.getPacketSender(), script = sender.sendClientScript.bind(sender);
      sender.sendClientScript = (id, ...args) => { if (id === 58) shown.push(args); return script(id, ...args); };
      placed(loc);
      await p.click(loc);
      ticks(6);
      assert.deepEqual(shown, [[title, options.join("|")]]);
      assert.equal(p.at()[2], from[2], "nobody moves before the answer");
      await p.answer(index + 1);
      ticks(4);
      assert.equal(p.at()[2], floor, options[index]);
    }
  });
}

test("a plain Climb leads one way only where the other end leads back (Port Piscarilius, first floor)", () => {
  // 1781,3717 goes up and 1781,3719 goes down; from either, the search finds the other's far end too.
  const up = placed([27634, 1781, 3717, 1]), down = placed([27635, 1781, 3719, 1]);
  for (const object of [up, down]) for (const direction of [ClimbLinks.UP, ClimbLinks.DOWN]) assert.ok(ClimbLinks.otherEnd(object, direction));
  assert.deepEqual(ClimbLinks.directions(up), [ClimbLinks.UP]);
  assert.deepEqual(ClimbLinks.directions(down), [ClimbLinks.DOWN]);
  placed([27635, 1781, 3717, 2]);
  assert.deepEqual(travelDestinations(up, "Climb").map((way) => way.to[2]), [2], "the map editor lists the one way too");
});

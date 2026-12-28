// Run after `yarn build`: node --test tests/harmony-tunnel.test.cjs
//
// The flooded tunnel under Harmony Island against rsprox 3032 (revision 231, normal world 367): the water over the screen,
// run off on the way in and the diving gear that stays on. Real client packets, World ticks and every plugin.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const OVERLAY = (161 << 16) | 1;
const WATER = 448;
const DOWN_WEST = [22365, 3788, 9254], UP_WEST = [22367, 3785, 9254], DOWN_EAST = [22366, 3827, 9254], UP_EAST = [22370, 3829, 9254];
const CANNOT_WEAR = "You cannot wear that without drowning.";
const CANNOT_REMOVE = "You can't remove that without drowning.";
const NO_WAY_BACK = "If you remove that, how will you get back to the other side of the flooded tunnel?";
const NO_GEAR = "You cannot go diving without your diving helmet and diving apparatus!";
const STATUE = [22355, 3795, 2844], WINDMILL_DOOR = [22435, 3786, 2822], WINDMILL_DOOR_EAST = [22437, 3787, 2822], LIBRARY_LADDER = [22164, 3819, 2843], TUNNEL_LADDER = [22372, 3831, 9254];
const DONE = "complete";
const HEAD_BUTTON = 15, CAPE_BUTTON = 16, AMULET_BUTTON = 17;
let core, nextName = 1;
before(async () => { core = await boot(); });

const item = (name, amount = 1) => new core.Item(core.ItemIdentifiers[name], amount);

/** A player at `at`, wearing `worn`, with the quest done (or null: never started), so the east stairs are repaired. */
function diver(t, at, { worn = { HEAD_SLOT: "FISHBOWL_HELMET", CAPE_SLOT: "DIVING_APPARATUS" }, login = false, quest = DONE } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...at));
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setUsername(`harmony${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  applySetup(player, planSetup({ skills: { hitpoints: 99, defence: 99, ranged: 99, prayer: 99 }, quests: quest === null ? {} : { "The Great Brain Robbery": quest } }, core), core);
  for (const [slot, name] of Object.entries(worn)) player.getEquipment().setItem(core.Equipment[slot], item(name));
  player.setRunning(true);
  if (login) PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const messages = [], sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return sendMessage(text, ...rest); };
  const button = (groupId, childId, buttonNum, extra = {}) => connection.dispatch([{
    type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum, slot: -1, itemId: -1, ...extra }]);
  return {
    player, messages,
    climb: ([id, x, y], clickType = 1) => connection.dispatch([{ type: "object_option", id, x, y, clickType }]),
    wear: (name) => {
      const itemId = core.ItemIdentifiers[name];
      const op = core.ItemDefinition.forId(itemId).getInterfaceOptions?.().findIndex((option) => /^(wear|wield)$/i.test(option ?? "")) ?? -1;
      return button(149, 0, op < 0 ? 3 : op + 2, { slot: player.getInventory().getSlotForItemId(itemId), itemId });
    },
    remove: (child) => button(387, child, 1),
    walk: ([x, y]) => connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]),
    at: () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()],
    overlay: () => player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId ?? null,
    wearing: (slot) => player.getEquipment().getItems()[core.Equipment[slot]].getId(),
  };
}
const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
/** Ticks until the player stands on `tile`, with the overlay of every tick on the way. */
function until(p, tile) {
  const seen = [];
  for (let tick = 0; tick < 8; tick++) {
    ticks(1);
    seen.push(p.overlay());
    if (String(p.at()) === String(tile)) return seen;
  }
  assert.fail(`never reached ${tile}, at ${p.at()}: ${p.messages.join(" / ")}`);
}

test("down either stairs: the water opens as the player lands, without a fade, and run goes off (ticks 6553, 7254)", async (t) => {
  for (const [stairs, from, to] of [[DOWN_WEST, [3787, 9254, 0], [3787, 9254, 1]], [DOWN_EAST, [3828, 9254, 0], [3828, 9254, 1]]]) {
    const p = diver(t, from);
    const opened = [], sender = p.player.getPacketSender(), open = sender.sendSubInterface.bind(sender);
    sender.sendSubInterface = (uid, group, ...rest) => { if (uid !== OVERLAY || group !== WATER) opened.push(group); return open(uid, group, ...rest); };
    assert.equal(p.overlay(), null);
    await p.climb(stairs);
    const seen = until(p, to);
    assert.equal(seen.at(-1), WATER, "open on the landing's tick");
    assert.ok(seen.slice(0, -1).every((group) => group === null), "and not before");
    assert.equal(p.player.isRunningReturn(), false);
    assert.equal(opened.includes(174), false, "no fade");
    p.player.setRunning(true);
    ticks(3);
    assert.equal(p.player.isRunningReturn(), true, "run can go on again in the water");
    assert.equal(p.overlay(), WATER);
  }
});

test("up the stairs or away by a teleport the water closes (ticks 7152, 7258, 9470)", async (t) => {
  for (const [stairs, op, from, to] of [[UP_EAST, 2, [3828, 9254, 1], [3828, 9254, 0]], [UP_WEST, 1, [3786, 9254, 1], [3787, 9254, 0]]]) {
    const p = diver(t, from);
    ticks(2);
    assert.equal(p.overlay(), WATER);
    await p.climb(stairs, op);
    assert.equal(until(p, to).at(-1), null, "closed on the landing's tick");
    assert.equal(p.player.isRunningReturn(), true, "the way out leaves run alone");
  }
  const away = diver(t, [3800, 9254, 1]);
  ticks(2);
  assert.equal(away.overlay(), WATER);
  away.player.moveTo(new core.Location(3222, 3218, 0));
  ticks(2);
  assert.equal(away.overlay(), null);
});

test("another overlay in its place is not closed on the way out", (t) => {
  const p = diver(t, [3800, 9254, 1]);
  ticks(2);
  p.player.getPacketSender().sendSubInterface(OVERLAY, 174, 1);
  p.player.moveTo(new core.Location(3222, 3218, 0));
  ticks(2);
  assert.equal(p.overlay(), 174);
});

test("the diving gear can't be taken off or swapped under water, and can in the dry (ticks 6873, 7028, 7113, 7114)", async (t) => {
  const p = diver(t, [3800, 9254, 1]);
  p.player.getInventory().adds(core.ItemIdentifiers.SERPENTINE_HELM, 1);
  p.player.getInventory().adds(core.ItemIdentifiers.CAPE_OF_LEGENDS, 1);
  p.player.getInventory().adds(core.ItemIdentifiers.RUNE_PLATEBODY, 1);
  ticks(2);
  const { FISHBOWL_HELMET, DIVING_APPARATUS } = core.ItemIdentifiers;
  for (const [act, line] of [
    [() => p.remove(HEAD_BUTTON), CANNOT_REMOVE], [() => p.remove(CAPE_BUTTON), CANNOT_REMOVE],
    [() => p.wear("SERPENTINE_HELM"), CANNOT_WEAR], [() => p.wear("CAPE_OF_LEGENDS"), CANNOT_WEAR],
  ]) {
    p.messages.length = 0;
    await act();
    ticks(1);
    assert.deepEqual(p.messages, [line]);
    assert.deepEqual([p.wearing("HEAD_SLOT"), p.wearing("CAPE_SLOT")], [FISHBOWL_HELMET, DIVING_APPARATUS]);
  }
  p.player.moveTo(new core.Location(3800, 9254, 0));
  ticks(2);
  p.messages.length = 0;
  await p.remove(HEAD_BUTTON);
  ticks(1);
  assert.equal(p.wearing("HEAD_SLOT"), -1, "off in the dry tunnel");
  assert.deepEqual(p.messages.filter((text) => /drown/.test(text)), []);
});

/** The tiles that can be reached on foot from `start` on its floor. */
function reachable([x, y, z]) {
  const seen = new Map([[`${x},${y}`, [x, y]]]);
  for (const [cx, cy] of seen.values()) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const [nx, ny] = [cx + dx, cy + dy];
      if (!seen.has(`${nx},${ny}`) && core.RegionManager.canMove(cx, cy, nx, ny, z, 1, 1, null)) seen.set(`${nx},${ny}`, [nx, ny]);
    }
    assert.ok(seen.size < 1000, "the tunnel has walls all round");
  }
  return [...seen.values()];
}

test("every tile that can be walked under water is in the water, to the east wall", async (t) => {
  const p = diver(t, [3828, 9254, 1]);
  ticks(2);
  for (const tile of [[3830, 9253], [3830, 9255]]) {
    await p.walk(tile);
    ticks(4);
    assert.deepEqual(p.at(), [...tile, 1]);
    assert.equal(p.overlay(), WATER, `${tile}`);
    p.messages.length = 0;
    await p.remove(HEAD_BUTTON);
    ticks(1);
    assert.deepEqual(p.messages, [CANNOT_REMOVE]);
  }
  const water = reachable([3787, 9254, 1]);
  assert.ok(water.some(([x, y]) => x === 3830 && y === 9253), "one tunnel from end to end");
  for (const [x, y] of water) {
    p.player.moveTo(new core.Location(x, y, 1));
    PM.updatePlayerZones(p.player);
    assert.equal(p.overlay(), WATER, `${x},${y}`);
  }
  for (const [x, y] of [...reachable([3786, 9254, 0]), ...reachable([3829, 9254, 0])]) {
    p.player.moveTo(new core.Location(x, y, 0));
    PM.updatePlayerZones(p.player);
    assert.equal(p.overlay(), null, `${x},${y} is dry`);
  }
});

test("on the dry side past the water the gear stays on too, until the player is up the ladder (the transcript)", async (t) => {
  const far = reachable([3829, 9254, 0]);
  assert.equal(far.length, 9);
  const p = diver(t, [3829, 9254, 0]);
  p.player.getInventory().adds(core.ItemIdentifiers.SERPENTINE_HELM, 1);
  for (const [x, y] of far) {
    p.player.moveTo(new core.Location(x, y, 0));
    ticks(1);
    for (const act of [() => p.remove(HEAD_BUTTON), () => p.remove(CAPE_BUTTON), () => p.wear("SERPENTINE_HELM")]) {
      p.messages.length = 0;
      await act();
      ticks(1);
      assert.deepEqual(p.messages, [NO_WAY_BACK], `${x},${y}`);
      assert.equal(p.wearing("HEAD_SLOT"), core.ItemIdentifiers.FISHBOWL_HELMET);
    }
  }
  p.player.moveTo(new core.Location(3830, 9254, 0));
  ticks(2);
  await p.climb(TUNNEL_LADDER);
  until(p, [3819, 2844, 0]);
  await p.remove(HEAD_BUTTON);
  ticks(1);
  assert.equal(p.wearing("HEAD_SLOT"), -1, "off in the library");
  await p.climb(LIBRARY_LADDER);
  until(p, [3830, 9254, 0]);
  p.messages.length = 0;
  await p.climb(DOWN_EAST);
  ticks(6);
  assert.deepEqual(p.messages, [NO_GEAR]);
  assert.equal(p.at()[2], 0, "nobody goes into the water without it from this side either");
});

test("no pet goes into the water, on foot or in the pack (the Wiki's Pet page)", async (t) => {
  for (const [stairs, from, to] of [[DOWN_WEST, [3787, 9254, 0], [3787, 9254, 1]], [DOWN_EAST, [3828, 9254, 0], [3828, 9254, 1]]]) {
    for (const pet of ["PET_KRAKEN", "HELL_CAT"]) {
      const p = diver(t, from), itemId = core.ItemIdentifiers[pet];
      p.player.getInventory().adds(itemId, 1);
      const refused = async (line) => {
        p.messages.length = 0;
        await p.climb(stairs);
        ticks(6);
        assert.deepEqual(p.messages, [line], `${pet} at ${stairs}`);
        assert.equal(p.at()[2], 0);
        assert.equal(p.overlay(), null);
      };
      await refused("You cannot go diving with that follower in your bag.");
      p.player.getInventory().deleteNumber(itemId, 1);
      const summon = { player: p.player, itemId, summoned: false, following: false };
      PM.emitCustomEvent("pets:summon", summon);
      assert.equal(summon.following, true);
      ticks(1);
      await refused("You cannot go diving with that follower.");
      const current = { player: p.player, pet: null };
      PM.emitCustomEvent("pets:current", current);
      PM.emitCustomEvent("pets:release", { player: p.player, npc: current.pet });
      await p.climb(stairs);
      until(p, to);
    }
  }
});

test("down the statue's hole: round the statue to it, and the landing, as recorded (ticks 6423-6430), without the gear too", async (t) => {
  const line = "You climb down into a dank, cramped cavern.";
  for (const [worn, box, run] of [[{}, false, true], [undefined, true, false]]) {
    const p = diver(t, [3795, 2848, 0], { worn });
    p.player.setRunning(run);
    await p.climb(STATUE);
    for (let tick = 0; tick < 12 && String(p.at()) !== "3794,2844,0"; tick++) ticks(1);
    const seen = [String(p.at())];
    for (let tick = 0; tick < 7; tick++) {
      assert.equal(p.messages.includes(line), false, "said on the landing's tick");
      ticks(1);
      seen.push(String(p.at()));
    }
    const hole = "3796,2843,0";
    assert.deepEqual(seen, ["3794,2844,0", "3794,2844,0", "3794,2843,0", "3795,2843,0", hole, hole, hole, "3785,9254,0"]);
    assert.equal(p.messages.includes(line), true);
    assert.equal(p.player.getDialogueManager().isActive(), box, "only somebody with the gear on is told that it is flooded");
    assert.equal(p.player.getMovementQueue().isMovementBlocked(), false);
    p.messages.length = 0;
    if (box) continue;
    await p.climb(DOWN_WEST);
    ticks(8);
    assert.deepEqual(p.messages, [NO_GEAR]);
  }
});

test("somebody who never started the quest is sent off Harmony by the statue and the windmill (the Wiki's Harmony Island page)", async (t) => {
  const away = "You are suddenly, mysteriously and instantly teleported away from Harmony.";
  for (const [thing, from] of [[STATUE, [3796, 2843, 0]], [WINDMILL_DOOR, [3786, 2821, 0]]]) {
    const p = diver(t, from, { quest: null });
    await p.climb(thing);
    ticks(3);
    assert.deepEqual(p.messages.filter((text) => !text.includes("music track")), [away]);
    assert.deepEqual(p.at(), [3678, 2963, 0], "Mos Le'Harmless");
    const done = diver(t, from);
    await done.climb(thing);
    ticks(3);
    assert.equal(done.messages.includes(away), false);
  }
});

test("somebody who never started the quest can't walk in through a windmill door that another player opened", async (t) => {
  for (const [door, inside] of [[WINDMILL_DOOR, [3786, 2822, 0]], [WINDMILL_DOOR_EAST, [3787, 2822, 0]]]) {
    const stranger = diver(t, [inside[0], 2820, 0], { quest: null }), opener = diver(t, inside);
    await opener.climb(door);
    ticks(1);
    assert.equal(core.MapObjects.get(door[0], new core.Location(door[1], door[2], 0), null), null, "the door is open");
    await stranger.walk(inside);
    ticks(5);
    assert.ok(stranger.at()[1] <= 2821, `outside the windmill, at ${stranger.at()}`);
  }
});

test("each windmill door lets only its opener through and is shut two ticks later (rsprox 3032 ticks 1029-1033 and 4318-4324)", async (t) => {
  const shut = ([id, x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null) != null;
  for (const [door, from, inside] of [[WINDMILL_DOOR, [3785, 2824, 0], [3786, 2822, 0]], [WINDMILL_DOOR_EAST, [3788, 2824, 0], [3787, 2822, 0]]]) {
    const outside = [inside[0], 2821, 0], opener = diver(t, from);
    const sounds = [], sender = opener.player.getPacketSender(), send = sender.sendSoundEffect.bind(sender);
    sender.sendSoundEffect = (id, ...rest) => { sounds.push(id); return send(id, ...rest); };
    await opener.climb(door);
    const seen = [];
    for (let tick = 0; tick < 8 && String(opener.at()) !== String(outside); tick++) {
      ticks(1);
      seen.push([String(opener.at()), shut(door)]);
    }
    const arrived = seen.findIndex(([tile]) => tile === String(inside));
    assert.deepEqual(seen.slice(arrived), [[String(inside), true], [String(inside), true], [String(outside), false]]);
    assert.equal(sounds.filter((id) => id === 62).length, 1);
    ticks(1);
    assert.equal(shut(door), false);
    ticks(1);
    assert.equal(shut(door), true);
    await opener.climb(door);
    ticks(4);
    assert.deepEqual(opener.at(), inside, "and back in");
    assert.equal(shut(door), true);
  }
});

test("the Medallion of the Deep stays on by itself; with the diving gear on as well either may go (ours)", async (t) => {
  const { MEDALLION_OF_THE_DEEP } = core.ItemIdentifiers;
  const alone = diver(t, [3800, 9254, 1], { worn: { AMULET_SLOT: "MEDALLION_OF_THE_DEEP" } });
  ticks(2);
  alone.messages.length = 0;
  await alone.remove(AMULET_BUTTON);
  ticks(1);
  assert.equal(alone.wearing("AMULET_SLOT"), MEDALLION_OF_THE_DEEP);
  assert.deepEqual(alone.messages, [CANNOT_REMOVE]);
  const both = diver(t, [3800, 9254, 1], { worn: { HEAD_SLOT: "FISHBOWL_HELMET", CAPE_SLOT: "DIVING_APPARATUS", AMULET_SLOT: "MEDALLION_OF_THE_DEEP" } });
  ticks(2);
  await both.remove(HEAD_BUTTON);
  ticks(1);
  assert.equal(both.wearing("HEAD_SLOT"), -1);
  await both.remove(AMULET_BUTTON);
  ticks(1);
  assert.equal(both.wearing("AMULET_SLOT"), MEDALLION_OF_THE_DEEP, "the last thing to breathe with");
});

test("somebody without anything to breathe with, as an older save may leave, can still change clothes", async (t) => {
  const p = diver(t, [3800, 9254, 1], { worn: { HEAD_SLOT: "FISHBOWL_HELMET" } });
  ticks(2);
  await p.remove(HEAD_BUTTON);
  ticks(1);
  assert.equal(p.wearing("HEAD_SLOT"), -1);
});

test("under water a player is in the same area as beside it, so nothing else of the world changes there", (t) => {
  const wet = diver(t, [3800, 9254, 1]), dry = diver(t, [3800, 9254, 0]);
  ticks(3);
  assert.equal(wet.overlay(), WATER);
  assert.equal(wet.player.getArea(), dry.player.getArea());
});

test("logging in under water shows it again, also after Play sends the game window, and leaves run alone", (t) => {
  const p = diver(t, [3800, 9254, 1], { login: true });
  ticks(3);
  assert.equal(p.overlay(), WATER);
  p.player.getPacketSender().closeSubInterface(OVERLAY);
  PM.emitCustomEvent("gameframe:ready", { player: p.player });
  assert.equal(p.overlay(), WATER);
  assert.equal(p.player.isRunningReturn(), true);
  const dry = diver(t, [3800, 9254, 0], { login: true });
  ticks(3);
  PM.emitCustomEvent("gameframe:ready", { player: dry.player });
  assert.equal(dry.overlay(), null, "the dry tunnel has none");
});

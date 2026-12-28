// Run after `yarn build`: node --test tests/sea-slug-reward.test.cjs
// Sea Slug's ending against seven rsprox.com recordings (revisions 241 to 243, normal worlds), which all agree: when the
// reward and the completion scroll come, and how the scroll shows the sea slug. Ticks are
// dc66ff420374457db30ec0894ac9cf87's. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetOpenSub, encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");

const CAROLINE = [5067, 2715, 3303, 0];
const REWARD_LINE = "Here, take these Oyster pearls as a reward.";
const LAST_LINE = "Thank you. Take care of yourself";
const SCROLL = 153;
const SCROLL_MODEL = (SCROLL << 16) | 5;
const MAIN_MODAL = (161 << 16) | 16;
// The packets of the ending, as the client gets them.
const WIRE = {
  "quest jingle": encodePlayJingle(154, 5869),
  scroll: encodeWidgetOpenSub(MAIN_MODAL, SCROLL, 0),
  "window closed": encodeWidgetCloseSub(MAIN_MODAL),
  "level-up jingle": encodePlayJingle(41, 0),
};
let I, Skill;

/** One world tick as World.process runs it: every task first, then each player's own turn and its plugin hooks. */
function turn(...actors) {
  const { core } = h;
  core.World.processCycle++;
  core.TaskManager.process();
  for (const f of actors) {
    f.tick++;
    f.player.process();
    h.PM.emitPlayerProcess({ player: f.player });
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}
h.tick = turn;

before(async () => {
  h.key = "sea_slug";
  await h.setup([[2716, 3303]], { definitions: true });
  I = h.core.ItemIdentifiers;
  Skill = h.core.Skill;
});
after(() => h.teardown());

function actor(t, { full = false } = {}) {
  const [id, x, y, z] = CAROLINE;
  const f = h.actor(t, { stage: 11, at: [x + 1, y, z], done: [], items: full ? Array(28).fill(I.LOGS) : [] });
  f.npc = h.spawn(f, id, [x, y, z]);
  return watch(f);
}
/** Runs the actor's packets on its turn, as a login sets up, and records what the client is sent. */
function watch(f) {
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const sender = f.player.getPacketSender();
  f.sent = [];
  for (const name of ["sendJingle", "sendInterface", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([name, ...args]); return original(...args); };
  }
  f.calls.length = 0;
  f.wire = [];
  f.closed = []; // what the client was sent before the scroll: another window's close
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    const name = Object.keys(WIRE).find((key) => WIRE[key].equals(frame));
    if (name) f.wire.push(name);
    return send(frame);
  };
  return f;
}
async function until(f, text) {
  await h.talk(f, f.npc);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text)) return;
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never reached "${text}"`);
}
const varp = (f, id) => f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === id).at(-1)?.args[1];
const fishing = (f) => f.player.getSkillManager().getExperience(Skill.FISHING);
const pearls = (f) => f.player.getInventory().getAmount(I.OYSTER_PEARLS);
const congratulated = (f) => f.messages.filter(({ text }) => /you've completed a quest/.test(text)).length;
const scrolls = (f) => f.sent.filter(([name, id]) => name === "sendInterface" && id === SCROLL).length;
const jingles = (f) => f.sent.filter(([name, id]) => name === "sendJingle" && id === 154).length;
const levelUps = (f, skill = "Fishing") => f.messages.filter(({ text }) => text.includes(`advanced your ${skill} level`)).length;

test("the reward comes with \"Thanks!\", the message, jingle and scroll after Caroline's last line (t14370-14383)", async (t) => {
  const f = actor(t);
  await until(f, REWARD_LINE);
  assert.deepEqual([h.stage(f), pearls(f), fishing(f)], [11, 0, 0], "nothing while her line is up");
  await h.continueLine(f); // t14370
  assert.equal(h.shown(f).text, "Thanks!");
  assert.deepEqual([varp(f, 159), varp(f, 101), pearls(f), fishing(f)], [12, 1, 1, 7175], "t14370");
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f), levelUps(f)], [0, 0, 0, 0], "no scroll or level-up yet");
  await h.continueLine(f); // t14372
  assert.ok(h.shown(f).text.startsWith(LAST_LINE));
  h.ticks(f, 5);
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f), levelUps(f)], [0, 0, 0, 0], "nor while her last line is up");
  await h.continueLine(f); // t14375
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f), levelUps(f)], [1, 1, 1, 0], "t14375");
  assert.equal(f.player.getInterfaceId(), SCROLL);
  h.ticks(f, 4);
  assert.deepEqual([scrolls(f), levelUps(f), pearls(f), fishing(f)], [1, 0, 1, 7175], "once; the level-up waits for the scroll");
  f.player.getPacketSender().sendInterfaceRemoval(); // t14382
  h.ticks(f, 3);
  assert.equal(levelUps(f), 1, "t14383");
});

test("the scroll shows the sea slug at zoom 400, at 78,128 (t14375)", async (t) => {
  const f = actor(t);
  await until(f, LAST_LINE);
  await h.continueLine(f);
  const model = f.calls.filter((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_MODEL).map((call) => call.args.slice(1));
  assert.deepEqual(model, [[I.SEA_SLUG, 400]]);
  assert.deepEqual(f.sent.filter(([name, uid]) => name === "sendInterfacePosition" && uid === SCROLL_MODEL), [["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
});

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const send = (f, ...packets) => f.connection.dispatch(packets);
const closeWindow = (f) => send(f, { type: "interface_close" });
const continuePacket = (f) => ({ type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
const walkTo = (worldX, worldY) => ({ type: "move", worldX, worldY, modifierFlags: 0, run: false });
const keyboard = (dx) => ({ type: "movement_input", seq: 1, dx, dy: 0, rotation: 512, duration: 10, active: true, running: false });
const item = (f, itemId, option, optionIndex) => ({ type: "inventory_action", widgetId: 149 << 16, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), option, optionIndex });
const breakTablet = (f) => item(f, I.VARROCK_TELEPORT, "Break", 1);
const button = (widgetId) => ({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 });
const cast = (name) => button(h.core.CacheDefinitions.getSpellByName(name).widgetId);
const castVarrock = () => cast("Varrock Teleport");
const ALL_SETTINGS = 134;
const ALL_SETTINGS_BUTTON = (116 << 16) | 32;
const BANK = 12;
/** The bank opens over the talk. No bank is within reach of Caroline, so this is the one step that is not a packet. */
const openBank = (f) => f.player.getBank(0).open();

/** An actor with what each way of leaving needs: the tablet, the runes and the level, the ectophial. */
function equipped(t) {
  const f = actor(t);
  const { Item } = h.core;
  for (const [id, amount] of [[I.VARROCK_TELEPORT, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1], [I.LAW_RUNE, 1], [I.ECTOPHIAL, 1]]) f.player.getInventory().add(new Item(id, amount), false);
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 25);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 25, false);
  return f;
}
async function equippedAt(t, line) {
  const f = equipped(t);
  await until(f, line);
  return f;
}

const landedIn = (f, x, y) => assert.ok(Math.abs(at(f)[0] - x) < 8 && Math.abs(at(f)[1] - y) < 8, `landed at ${at(f)}`);
const rewardedOnce = (f) => assert.deepEqual([h.stage(f), varp(f, 101), pearls(f), fishing(f)], [12, 1, 1, 7175], "the reward, once");
const nothingYet = (f, why) => assert.deepEqual([f.wire, congratulated(f), levelUps(f)], [f.closed, 0, 0], why);
/** Nothing holds back the next level-up. */
async function nextLevelUpShows(f) {
  if (h.shown(f) || f.player.getPacketSender().getChatboxGroupId() >= 0) await send(f, { type: "interface_close" });
  h.ticks(f, 3);
  f.player.getSkillManager().addExperiences(Skill.WOODCUTTING, 100);
  h.ticks(f, 3);
  assert.equal(levelUps(f, "Woodcutting"), 1, "a Woodcutting level-up shows");
}
/** Ticks until the scroll is up; the level-up is held all the way. */
function untilScroll(f, most) {
  for (let i = 0; i < most && f.player.getInterfaceId() !== SCROLL; i++) {
    nothingYet(f, "nothing before the scroll");
    h.tick(f);
  }
  scrollIsUp(f);
}
function scrollIsUp(f) {
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.deepEqual([f.wire, congratulated(f), levelUps(f)], [[...f.closed, "quest jingle", "scroll"], 1, 0], "message, jingle and scroll once, no level-up yet");
}
/** The scroll stays up until it is closed; the level-up comes the tick after ("levels" 0 when its task was cancelled). */
async function readsScroll(f, levels = 1) {
  h.ticks(f, 4);
  scrollIsUp(f);
  await closeWindow(f);
  h.tick(f);
  assert.deepEqual([f.wire, levelUps(f)], [[...f.closed, "quest jingle", "scroll", "window closed"], 0], "the scroll closes");
  h.tick(f);
  assert.equal(levelUps(f), levels, "the Fishing level the tick after");
  h.ticks(f, 15);
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f), levelUps(f)], [1, 1, 1, levels], "each once");
  rewardedOnce(f);
  await nextLevelUpShows(f);
}
async function endsWithoutScroll(f, levels = 1) {
  h.ticks(f, 20);
  assert.ok(!f.player.isTeleportingReturn() && !f.player.isDyingReturn(), "it is over");
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f), levelUps(f)], [0, 0, 0, levels], "no message, jingle or scroll");
  rewardedOnce(f);
}

// Leaving her talk after the reward. Ours, all of it: no public recording shows one. The scroll opens on the tick the
// talk, window or teleport in its way is over.
const LEAVES_AT_ONCE = {
  "walking off on \"Thanks!\"": ["Thanks!", () => [walkTo(2721, 3303)]],
  "walking off on her last line": [LAST_LINE, () => [walkTo(2721, 3303)]],
  "the keyboard, three tiles, on \"Thanks!\"": ["Thanks!", () => [keyboard(3)]],
  "the keyboard, one tile, on her last line": [LAST_LINE, () => [keyboard(1)]],
  "Escape on \"Thanks!\"": ["Thanks!", () => [{ type: "interface_close" }]],
  "dropping an item on \"Thanks!\"": ["Thanks!", (f) => [item(f, I.AIR_RUNE, "Drop", 5)]],
};
for (const [how, [line, packets]] of Object.entries(LEAVES_AT_ONCE)) {
  test(`${how} opens the scroll that tick`, async (t) => {
    const f = await equippedAt(t, line);
    nothingYet(f);
    await send(f, ...packets(f));
    h.tick(f);
    scrollIsUp(f);
    await readsScroll(f);
  });
}

test("All Settings opened on \"Thanks!\", then a walk: the scroll opens, once", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  await send(f, button(ALL_SETTINGS_BUTTON));
  h.tick(f);
  assert.deepEqual([f.player.getInterfaceId(), h.shown(f)?.text], [ALL_SETTINGS, "Thanks!"], "it opens beside the talk");
  nothingYet(f);
  f.closed = ["window closed"];
  await send(f, walkTo(2721, 3303));
  h.tick(f);
  scrollIsUp(f);
  await readsScroll(f);
});

test("the bank opened on \"Thanks!\": the scroll opens as it closes", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  openBank(f);
  h.ticks(f, 5);
  assert.equal(f.player.getInterfaceId(), BANK);
  nothingYet(f, "nothing over the bank");
  f.closed = ["window closed"];
  await closeWindow(f);
  h.tick(f);
  scrollIsUp(f);
  await readsScroll(f);
});

test("the bank opened on \"Thanks!\", then a teleport tablet: the scroll opens on landing", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  openBank(f);
  h.ticks(f, 2);
  f.closed = ["window closed"];
  await send(f, breakTablet(f));
  h.tick(f);
  assert.ok(f.player.isTeleportingReturn(), "the teleport starts");
  untilScroll(f, 12);
  landedIn(f, 3213, 3424);
  await readsScroll(f);
});

test("talking to Caroline again on \"Thanks!\": the scroll opens once that talk ends", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  await send(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 5 && h.shown(f)?.text !== "Hello again."; i++) { h.tick(f); nothingYet(f); }
  assert.equal(h.shown(f)?.text, "Hello again.", "her talk after the quest");
  for (let i = 0; i < 10 && h.shown(f); i++) { nothingYet(f); await h.continueLine(f); }
  scrollIsUp(f);
  await readsScroll(f);
});

const TELEPORTS = {
  "a teleport tablet": [breakTablet, 3213, 3424],
  "a teleport spell": [castVarrock, 3213, 3424],
};
for (const [how, [packet, x, y]] of Object.entries(TELEPORTS)) {
  test(`${how} on "Thanks!": the scroll opens on landing`, async (t) => {
    const f = await equippedAt(t, "Thanks!");
    await send(f, packet(f));
    h.tick(f);
    nothingYet(f, "nothing while it is under way");
    untilScroll(f, 12);
    landedIn(f, x, y);
    await readsScroll(f);
  });
}

// The ectophial holds the player's movement, not the player, so nothing is in the scroll's way.
test("the ectophial on \"Thanks!\": the scroll opens that tick and stays up through the landing", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  await send(f, item(f, I.ECTOPHIAL, "Empty", 1));
  h.tick(f);
  scrollIsUp(f);
  h.ticks(f, 6);
  landedIn(f, 3660, 3522);
  await readsScroll(f);
});

test("the home teleport leaves her talk open; walking off in Lumbridge opens the scroll", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  await send(f, cast("Lumbridge Home Teleport"));
  for (let i = 0; i < 40 && at(f)[0] < 3000; i++) { h.tick(f); nothingYet(f); }
  h.ticks(f, 3);
  landedIn(f, 3222, 3218);
  assert.equal(h.shown(f)?.text, "Thanks!");
  await send(f, walkTo(at(f)[0] + 1, at(f)[1]));
  h.tick(f);
  scrollIsUp(f);
  await readsScroll(f);
});

for (const [how, packet] of [["tablet", breakTablet], ["spell", castVarrock]]) {
  for (const order of ["[Continue, teleport]", "[teleport, Continue]"]) {
    test(`${order} in one tick on her last line, by ${how}: the scroll opens on landing`, async (t) => {
      const f = await equippedAt(t, LAST_LINE);
      const packets = [continuePacket(f), packet(f)];
      await send(f, ...(order.startsWith("[teleport") ? packets.reverse() : packets));
      h.tick(f);
      assert.ok(f.player.isTeleportingReturn(), "the teleport starts");
      nothingYet(f, "nothing while it is under way");
      untilScroll(f, 12);
      landedIn(f, 3213, 3424);
      await readsScroll(f);
    });
  }
}

test("[Continue, tablet] in one tick on the reward line: the reward, and the scroll on landing", async (t) => {
  const f = await equippedAt(t, REWARD_LINE);
  await send(f, continuePacket(f), breakTablet(f));
  h.tick(f);
  rewardedOnce(f);
  assert.ok(f.player.isTeleportingReturn(), "the teleport starts");
  nothingYet(f, "nothing while it is under way");
  untilScroll(f, 12);
  landedIn(f, 3213, 3424);
  await readsScroll(f);
});

// cancelTasks(player) also drops the Fishing level-up's own wait (SkillLevelUp), as it does for any level-up.
test("the player's tasks cancelled during her talk: the scroll still comes after her last line", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  h.core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 3);
  await h.continueLine(f);
  nothingYet(f);
  await h.continueLine(f);
  scrollIsUp(f);
  await readsScroll(f, 0);
});

test("the player's tasks cancelled while the bank is open: the scroll still opens as it closes", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  openBank(f);
  h.ticks(f, 2);
  h.core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 3);
  nothingYet(f);
  f.closed = ["window closed"];
  await closeWindow(f);
  h.tick(f);
  scrollIsUp(f);
  await readsScroll(f, 0);
});

test("the player's tasks cancelled during a teleport: no scroll, then or when a later window closes, and level-ups show", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  await send(f, breakTablet(f));
  h.tick(f);
  assert.ok(f.player.isTeleportingReturn(), "the teleport starts");
  h.core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 3);
  assert.ok(!f.player.isTeleportingReturn(), "and is stopped");
  assert.deepEqual(at(f), [2716, 3303]);
  f.player.getSkillManager().addExperiences(Skill.WOODCUTTING, 100);
  h.ticks(f, 3);
  assert.equal(levelUps(f, "Woodcutting"), 1, "a level-up is not held");
  openBank(f);
  h.ticks(f, 2);
  await closeWindow(f);
  await endsWithoutScroll(f, 0);
});

test("a death on \"Thanks!\" or her last line drops the scroll; the reward and later level-ups stay", async (t) => {
  for (const line of ["Thanks!", LAST_LINE]) {
    const f = actor(t);
    await until(f, line);
    f.player.appendDeath();
    await endsWithoutScroll(f);
    await nextLevelUpShows(f);
    assert.equal(scrolls(f), 0);
  }
});

test("a first death that loses items goes to Death's own talk with no scroll over it", async (t) => {
  const f = actor(t);
  for (let i = 0; i < 5; i++) f.player.getInventory().add(new h.core.Item(I.LOGS, 1), false);
  await until(f, "Thanks!");
  f.player.appendDeath();
  for (let i = 0; i < 40 && !/^So, mortal/.test(h.shown(f)?.text ?? ""); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^So, mortal/);
  h.ticks(f, 5);
  assert.match(h.shown(f)?.text ?? "", /^So, mortal/, "his talk stays up");
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f)], [0, 0, 0]);
  assert.deepEqual([h.stage(f), varp(f, 101), fishing(f)], [12, 1, 7175]);
});

test("a Continue of her last line and a death in one tick: no scroll", async (t) => {
  const f = actor(t);
  await until(f, LAST_LINE);
  await send(f, continuePacket(f));
  f.player.appendDeath();
  h.tick(f);
  await endsWithoutScroll(f);
  await nextLevelUpShows(f);
});

test("a logout on \"Thanks!\" keeps the reward and drops the scroll", async (t) => {
  const f = await equippedAt(t, "Thanks!");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  await closeWindow(f);
  h.ticks(f, 5);
  assert.deepEqual([congratulated(f), jingles(f), scrolls(f)], [0, 0, 0]);
  rewardedOnce(f);
});

test("leaving before the reward gives nothing; the next talk rewards on \"Thanks!\"", async (t) => {
  const f = await equippedAt(t, REWARD_LINE);
  await send(f, walkTo(2718, 3303));
  h.ticks(f, 10);
  assert.equal(h.shown(f), null, "it ended the talk");
  assert.deepEqual([h.stage(f), pearls(f), fishing(f)], [11, 0, 0]);
  nothingYet(f);
  await until(f, "Thanks!");
  rewardedOnce(f);
  nothingYet(f);
});

test("two players finishing on one tick each get their own", async (t) => {
  const [f, g] = [actor(t), actor(t)];
  for (const each of [f, g]) await until(each, REWARD_LINE);
  for (const expected of [[], [], ["quest jingle", "scroll"]]) {
    for (const each of [f, g]) await each.connection.dispatch([continuePacket(each)]);
    turn(f, g);
    for (const each of [f, g]) assert.deepEqual([h.stage(each), fishing(each), pearls(each), each.wire], [12, 7175, 1, expected]);
  }
  await closeWindow(f);
  for (let i = 0; i < 4; i++) turn(f, g);
  assert.deepEqual([levelUps(f), levelUps(g), g.player.getInterfaceId()], [1, 0, SCROLL], "one closes the scroll, the other reads on");
  await closeWindow(g);
  for (let i = 0; i < 4; i++) turn(f, g);
  assert.deepEqual([f.wire, g.wire], Array(2).fill(["quest jingle", "scroll", "window closed", "level-up jingle"]));
});

test("two Continues of the reward line in one tick reward once; a full pack drops the pearls", async (t) => {
  const f = actor(t, { full: true });
  await until(f, REWARD_LINE);
  await f.connection.dispatch([continuePacket(f), continuePacket(f)]);
  h.ticks(f, 3);
  assert.equal(fishing(f), 7175);
  assert.equal(varp(f, 101), 1);
  assert.equal(pearls(f), 0);
  const ground = h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.OYSTER_PEARLS, f.player.getLocation(), null);
  assert.equal(ground?.getItem().getAmount(), 1);
});

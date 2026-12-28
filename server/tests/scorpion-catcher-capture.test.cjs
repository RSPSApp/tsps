// Run after `yarn build`: node --test tests/scorpion-catcher-capture.test.cjs
// Scorpion Catcher as two live playthroughs have it (rsprox 3f36c1561aa94790844c8031213e9995, "A", and
// 5fbe0e5802594c26bc370ccee2875537, "B"; ticks in the test names are A's / B's). Real engine: every plugin
// loaded, a real Player, the world's own NPCs and locs, and native client messages.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const [THORMAC, SEER, ABBOT, MONK] = [5232, 5231, 2577, 2579];
const CAGE = 456;
let core, next = 9800;
const quest = (key) => getRegisteredQuests().filter((entry) => entry.key === key).at(-1);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2875, 9799], [3057, 3483], [2549, 3566]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("scorpion" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  const f = { p, c: new ClientConnection(channel), heads: {}, sounds: [], jingles: [], log: [], tick: 0, scroll: {} };
  f.c.player = p;
  const sender = p.getPacketSender();
  const spy = (name, record) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { record(...args); return original(...args); };
  };
  spy("sendInterfaceAnimation", (uid, animation) => { f.heads[uid] = animation; });
  spy("sendSoundEffect", (id, ...rest) => f.sounds.push([f.tick, id, ...rest]));
  spy("sendJingle", (...args) => f.jingles.push(args));
  spy("sendTypedMessage", (type, text) => f.log.push([f.tick, type === core.ChatType.SPAM ? "spam" : type, text]));
  spy("sendItemOnInterfaces", (uid, item, zoom) => { f.scroll[uid] = [item, zoom]; });
  spy("sendInterfacePosition", (uid, x, y) => { f.scroll.position = [x, y]; });
  spy("sendString", (text, uid) => { f.scroll["text" + uid] = text; });
  const send = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { f.log.push([f.tick, "game", text]); return send(text, ...rest); };
  t.after(() => { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getDialogueManager().reset(); p.setRegistered(false); });
  return f;
}

/** One server tick, in the server's order: tasks, then the player's packets, movement and walk-to. */
function tick(f) {
  f.tick++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  const queue = f.p.getMovementQueue();
  queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}
async function send(f, packet, ticks = 1) {
  await f.c.dispatch([packet]);
  for (let i = 0; i < ticks; i++) tick(f);
}
const line = (f) => f.p.getDialogueManager().getCurrent()?.getText?.();
const resume = (f) => send(f, { type: "dialogue_continue", widgetId: (f.p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }, 1);
const menu = (f) => core.MultiChatboxPrompt.getPending(f.p)?.options;
async function answer(f, option) {
  const index = menu(f)?.indexOf(option) ?? -1;
  assert.ok(index >= 0, `the menu offers "${option}": ${JSON.stringify(menu(f))}`);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
}
async function until(f, text) {
  for (let i = 0; i < 12 && line(f) !== text; i++) await resume(f);
  assert.equal(line(f), text);
}
function start(f, npcId, variant) {
  PM.emitCustomEvent("npc-dialogue:start", { player: f.p, npcId, variant: variant && { page: "Scorpion Catcher", variant }, handled: false });
}
const varp = (f, id) => f.p.getPacketSender().getVarp(id);
const said = (f, text) => f.log.filter((entry) => entry[2] === text);
const loc = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);

test("Thormac hands the cage over before he asks, and Yes starts the quest [744-751 / 263-272]", async (t) => {
  const f = actor(t, [2702, 3405, 3]);
  start(f, THORMAC, "starting-off-with-the-requirements");
  assert.equal(f.heads[NPC_HEAD], 589);
  await resume(f);
  await answer(f, "What do you need assistance with?");
  assert.equal(f.heads[PLAYER_HEAD], 554);
  await until(f, "Well I have a scorpion cage here which you can use to catch them in.");
  assert.equal(f.p.getInventory().getAmount(CAGE), 0);
  await resume(f);
  assert.match(line(f), /^If you go up to the village of Seers/);
  assert.equal(f.heads[NPC_HEAD], 590);
  assert.equal(f.p.getInventory().getAmount(CAGE), 1, "the cage comes with this line");
  assert.equal(said(f, "Thormac gives you a cage.").length, 1);
  assert.equal(quest("scorpion_catcher").getStage(f.p), 0, "and the quest has not started");
  await resume(f);
  await answer(f, "Yes.");
  assert.equal(line(f), "Okay, I will do it then.");
  assert.equal(f.heads[PLAYER_HEAD], 567);
  assert.equal(varp(f, 76), 1);
  assert.equal(f.log.filter(([, kind, text]) => kind === "game" && /^You've started a new quest: .*Scorpion Catcher/.test(text)).length, 1);
  assert.equal(f.p.getInventory().getAmount(CAGE), 1, "no second cage");
});

test("a full inventory puts the cage on the floor, and no second one is given while it lies there or is banked", async (t) => {
  const f = actor(t, [2702, 3405, 3]);
  for (let i = 0; i < 28; i++) f.p.getInventory().add(new core.Item(1931, 1), false);
  start(f, THORMAC, "starting-off-with-the-requirements");
  await resume(f);
  await answer(f, "What do you need assistance with?");
  for (let i = 0; i < 12 && !menu(f); i++) await resume(f);
  const dropped = core.World.getItems().filter((g) => !g.isPendingRemoval() && g.getItem().getId() === CAGE && g.getOwner() === f.p.getUsername());
  assert.equal(dropped.length, 1);
  f.p.getDialogueManager().reset();
  quest("scorpion_catcher").setStage(f.p, 1);
  const thormac = PM.spawnNpc({ id: THORMAC, x: 2702, y: 3406, z: 3, wanderRadius: 0 }, "ScorpionCatcherCapture");
  const talk = (player) => {
    PM.emitNpcInteraction({ player, npc: thormac, npcId: THORMAC, definition: thormac.getDefinition(), clickType: 1, handled: false });
    player.getDialogueManager().reset();
  };
  const lying = () => core.ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((ground) => ground.getItem().getId() === CAGE).length;
  for (let i = 0; i < 3; i++) talk(f.p);
  assert.equal(lying(), 1);

  const banked = actor(t, [2702, 3405, 3]);
  quest("scorpion_catcher").setStage(banked.p, 1);
  banked.p.getBank(0).add(new core.Item(CAGE, 1), false);
  talk(banked.p);
  assert.equal(banked.p.getInventory().getAmount(CAGE), 0);
  banked.p.getBank(0).deleteNumber(CAGE, 1);
  talk(banked.p);
  assert.equal(banked.p.getInventory().getAmount(CAGE), 1, "a lost cage is replaced");
});

test("the Seer's mirror: three messages 4 ticks apart with the chatbox closed, then varp 76 = 2 on the crack line [879-897 / 344-361]", async (t) => {
  for (const [stage, variant, option] of [
    [1, "first-scorpion-help-from-a-seer", "I need to locate some scorpions."],
    [2, "first-scorpion-subsequent-dialogue", "Where did you say that scorpion was again?"],
  ]) {
    const f = actor(t, [2710, 3484, 0]);
    quest("scorpion_catcher").setStage(f.p, stage);
    start(f, SEER, variant);
    await resume(f);
    await answer(f, option);
    await until(f, "Let me look into my looking glass.");
    f.log.length = 0;
    await resume(f);
    const from = f.log[0]?.[0];
    assert.ok(f.p.getPacketSender().getChatboxGroupId() !== 231, "the chatbox is closed");
    for (let i = 0; i < 20 && !line(f); i++) tick(f);
    assert.deepEqual(f.log.filter(([, kind]) => kind === "game").map(([at, kind, text]) => [at - from, kind, text]), [
      [0, "game", "The seer produces a small mirror"],
      [4, "game", "The seer gazes into the mirror"],
      [8, "game", "The seer smoothes his hair with his hand"],
    ]);
    assert.match(line(f), /^I can see a scorpion that you seek/);
    assert.equal(f.tick - from, 12, "the next line is 12 ticks after the first message");
    assert.equal(f.heads[NPC_HEAD], 577);
    assert.equal(varp(f, 76), stage);
    await resume(f);
    assert.match(line(f), /^The scorpion seems to be going/);
    assert.equal(varp(f, 76), 2);
  }
});

test("leaving the Seer mid-mirror stops the messages and gives no hint", async (t) => {
  const f = actor(t, [2710, 3484, 0]);
  quest("scorpion_catcher").setStage(f.p, 1);
  start(f, SEER, "first-scorpion-help-from-a-seer");
  await resume(f);
  await answer(f, "I need to locate some scorpions.");
  await until(f, "Let me look into my looking glass.");
  await resume(f);
  for (let i = 0; i < 2; i++) tick(f);
  f.p.getDialogueManager().reset();
  for (let i = 0; i < 20; i++) tick(f);
  assert.equal(said(f, "The seer produces a small mirror").length, 1);
  assert.equal(said(f, "The seer gazes into the mirror").length, 0);
  assert.equal(quest("scorpion_catcher").getStage(f.p), 1);
});

test("the Old wall is walked through both ways, open for two ticks [1129-1131 / 832-834]", async (t) => {
  const f = actor(t, [2875, 9799, 0]);
  quest("scorpion_catcher").setStage(f.p, 2);
  for (const [from, to] of [[9799, 9798], [9798, 9799]]) {
    assert.equal(f.p.getLocation().getY(), from);
    f.log.length = 0; f.sounds.length = 0;
    const teleports = f.p.getTeleportSerial();
    await f.c.dispatch([{ type: "object_option", id: 2117, x: 2875, y: 9799, clickType: 1 }]);
    for (let i = 0; i < 6 && !f.log.length; i++) tick(f);
    assert.deepEqual(f.log.map((entry) => entry[2]), ["You've found a secret door!"]);
    const opened = f.tick;
    assert.deepEqual(f.sounds.map((sound) => sound.slice(0, 2)), [[opened, 62]]);
    assert.ok(!loc(2117, 2875, 9799), "the wall is gone");
    assert.deepEqual([loc(38848, 2875, 9799)?.getType(), loc(38848, 2875, 9799)?.getFace()], [0, 3]);
    assert.deepEqual([loc(1631, 2875, 9798)?.getType(), loc(1631, 2875, 9798)?.getFace()], [0, 0]);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2875, to], "stepped through on the same tick");
    assert.equal(f.p.getTeleportSerial(), teleports, "walked, not teleported");
    tick(f);
    assert.ok(!loc(2117, 2875, 9799), "open for two ticks");
    tick(f);
    assert.ok(loc(2117, 2875, 9799) && !loc(38848, 2875, 9799) && !loc(1631, 2875, 9798), "shut again");
  }
});

test("walked up to, the Old wall opens the tick after the arrival [1128-1129 / 831-832]", async (t) => {
  const f = actor(t, [2872, 9799, 0]);
  quest("scorpion_catcher").setStage(f.p, 2);
  await f.c.dispatch([{ type: "object_option", id: 2117, x: 2875, y: 9799, clickType: 1 }]);
  let arrived;
  for (let i = 0; i < 10 && !f.log.length; i++) {
    tick(f);
    if (arrived === undefined && f.p.getLocation().equals(new core.Location(2875, 9799, 0))) arrived = f.tick;
  }
  assert.deepEqual(f.log, [[arrived + 1, "game", "You've found a secret door!"]]);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2875, 9798]);
  tick(f); tick(f);
});

test("the Old wall is also crossed by a player who clicks it from beside it", async (t) => {
  for (const x of [2874, 2876]) {
    const f = actor(t, [x, 9799, 0]);
    quest("scorpion_catcher").setStage(f.p, 2);
    await send(f, { type: "object_option", id: 2117, x: 2875, y: 9799, clickType: 1 }, 8);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2875, 9798]);
    assert.ok(loc(2117, 2875, 9799) && !loc(1631, 2875, 9798), "shut again");
  }
});

test("a caught scorpion leaves the world on the message's tick and comes back [1135 / 844]", async (t) => {
  for (const [id, x, y, z] of [[5228, 2877, 9796, 0], [5230, 3058, 3488, 1]]) {
    const scorpion = PM.spawnNpc({ id, x, y, z, wanderRadius: 0 }, "ScorpionCatcherCapture");
    assert.ok(scorpion);
    const f = actor(t, [x - 1, y, z]);
    quest("scorpion_catcher").setStage(f.p, 2);
    f.p.getInventory().add(new core.Item(CAGE, 1), false);
    PM.emitItemOnNpc({ player: f.p, itemId: CAGE, item: new core.Item(CAGE, 1), slot: 0, npcId: id, target: scorpion, definition: scorpion.getDefinition(), handled: false });
    assert.equal(said(f, "You catch a scorpion!").length, 1);
    assert.equal(f.p.getInventory().getAmount(CAGE), 0);
    assert.ok(!scorpion.isRegistered() && ![...core.World.getNpcs().stream()].includes(scorpion), "gone at once");
    const respawn = scorpion.getDefinition().getRespawn();
    const back = () => core.World.getAddNPCQueue().filter((npc) => npc.getId() === id);
    assert.equal(back().length, 0);
    for (let i = 0; i < respawn - 1; i++) tick(f);
    assert.equal(back().length, 0);
    tick(f); tick(f);
    assert.equal(back().length, 1, `back after ${respawn} ticks`);
    assert.deepEqual([back()[0].getLocation().getX(), back()[0].getLocation().getY()], [x, y]);
    core.World.getAddNPCQueue().splice(0);
  }
});

/** The world's order for one player: the tasks, then the player's own turn (packets, hits, movement, walk-to). */
function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.process();
}
test("the scorpion stings a tick after its message, 3 with the player's own hurt sound, beside it or walked up to, and after the quest [rsprox.net 469: 2625-2626, 2708-2709, 2712-2713]", async (t) => {
  // The third as recorded: at (3059,3486,1), beside it on (3058,3486) and walked up to from (3058,3488).
  for (const [id, [x, y, z], beside, off] of [
    [5228, [2877, 9796, 0], [2876, 9796], [2874, 9796]], [5229, [2549, 3566, 0], [2548, 3566], [2546, 3566]],
    [5230, [3059, 3486, 1], [3058, 3486], [3058, 3488]],
  ]) for (const from of [beside, off]) for (const stage of [0, 2, 4]) {
    const label = `${id} from ${from}, stage ${stage}`;
    const scorpion = PM.spawnNpc({ id, x, y, z, wanderRadius: 0 }, "ScorpionCatcherCapture");
    const f = actor(t, [...from, z]);
    quest("scorpion_catcher").setStage(f.p, stage);
    f.p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 50);
    f.p.setHitpoints(50);
    f.log.length = 0;
    f.sounds.length = 0;
    await f.c.dispatch([{ type: "npc_option", index: scorpion.getIndex(), clickType: scorpion.getDefinition().getActions().indexOf("Pick-up") + 1 }]);
    const hitpoints = [];
    for (let i = 0; i < 10; i++) {
      turn(f);
      hitpoints[f.tick] = f.p.getHitpoints();
    }
    assert.deepEqual(f.log.map((entry) => entry[2]), ["The scorpion stings you!"], label);
    const at = f.log[0][0];
    assert.deepEqual([hitpoints[at], hitpoints[at + 1], hitpoints.at(-1)], [50, 47, 47], label);
    assert.equal(f.sounds.length, 1, label);
    assert.equal(f.sounds[0][0], at + 1, label);
    assert.ok([518, 519, 520, 521].includes(f.sounds[0][1]) && f.sounds[0][3] === 20, `${label}: ${f.sounds}`);
    assert.equal(f.p.getPoisonDamage?.() ?? 0, 0, label);
    assert.ok(scorpion.isRegistered(), `${label}: it stays`);
    PM.removeNpc(scorpion);
  }
});

test("the cage keeps its slot, and of two cages the one that was used changes [954 / 844: only its own slot is sent]", async (t) => {
  const scorpion = PM.spawnNpc({ id: 5229, x: 2549, y: 3566, z: 0, wanderRadius: 0 }, "ScorpionCatcherCapture");
  const f = actor(t, [2548, 3566, 0]);
  quest("scorpion_catcher").setStage(f.p, 2);
  const inventory = f.p.getInventory();
  for (const slot of [3, 14]) inventory.setItem(slot, new core.Item(CAGE, 1));
  await send(f, { type: "inventory_use_on", slot: 14, itemId: CAGE, target: { kind: "npc", id: scorpion.getIndex() } }, 3);
  assert.equal(said(f, "You catch a scorpion!").length, 1);
  assert.deepEqual([0, 3, 14].map((slot) => inventory.getItems()[slot].getId()), [-1, CAGE, 460]);
  core.World.getAddNPCQueue().splice(0);
});

test("Abbot Langley stops the climb until the player joins the order [1210-1228 / 949-977]", async (t) => {
  const f = actor(t, [3057, 3484, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 31);
  const varbit = () => f.p.getPacketSender().getVarbit(4907);
  const climb = async (ticks = 4) => { await send(f, { type: "object_option", id: 2641, x: 3057, y: 3483, clickType: 1 }, ticks); };
  await climb();
  assert.equal(line(f), "Only members of our order can go up there.");
  assert.equal(f.heads[NPC_HEAD], 588);
  assert.equal(f.p.getLocation().getZ(), 0);
  await resume(f);
  assert.deepEqual(menu(f), ["Well can I join your order?", "Oh, sorry."]);
  await answer(f, "Well can I join your order?");
  assert.equal(f.heads[PLAYER_HEAD], 588);
  assert.equal(varbit(), 0);
  await resume(f);
  assert.equal(line(f), "Ok, I see you are someone suitable for our order. You may join.");
  assert.equal(f.heads[NPC_HEAD], 568);
  assert.equal(varbit(), 1, "varbit 4907 comes with the line");
  await resume(f);
  assert.equal(f.p.getLocation().getZ(), 0, "joining does not climb");
  await climb(5);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [3057, 3484, 1]);
  assert.deepEqual(f.log.filter(([, kind]) => kind === "spam").map((entry) => entry.slice(1)), [["spam", "You climb up the ladder."]]);
  f.p.getPacketSender().sendVarbit(4907, 0);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(varbit(), 1, "sent again at login");
});

test("30 Prayer is refused, a boost does not help, and the monk answers at the other ladder (Wiki transcripts)", async (t) => {
  const f = actor(t, [3057, 3484, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 30);
  f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 35, true);
  await send(f, { type: "object_option", id: 2641, x: 3057, y: 3483, clickType: 1 }, 4);
  await resume(f);
  await answer(f, "Well can I join your order?");
  await resume(f);
  assert.equal(line(f), "No. I am sorry, but I feel you are not devout enough.");
  await resume(f);
  assert.equal(said(f, "You need a prayer level of 31 to join the order.").length, 1);
  assert.equal(f.p.getPacketSender().getVarbit(4907), 0);

  const other = actor(t, [3046, 3484, 0]);
  await send(other, { type: "object_option", id: 2641, x: 3046, y: 3483, clickType: 1 }, 4);
  assert.match(line(other), /^Only members of our order can go up there\. You'll need to talk to Abbot Langley/);
  assert.equal(other.p.getLocation().getZ(), 0);
});

test("the hand-in: varp 76 to 6, varp 77 back to 0, and the scroll [1352 / 1278]", async (t) => {
  const f = actor(t, [2702, 3405, 3]);
  quest("alfred-grimhands-barcrawl").setStage(f.p, 2);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(varp(f, 77), 2);
  quest("scorpion_catcher").setStage(f.p, 2);
  assert.equal(varp(f, 77), 2, "only completing it matters");
  f.p.getInventory().add(new core.Item(463, 1), false);
  start(f, THORMAC, "finishing-up");
  assert.equal(line(f), "How goes your quest?");
  assert.equal(f.heads[NPC_HEAD], 554);
  await resume(f);
  assert.equal(f.heads[PLAYER_HEAD], 567);
  await resume(f);
  assert.equal(line(f), "Aha, my little scorpions home at last!");
  assert.equal(f.heads[NPC_HEAD], 567);
  await resume(f);
  for (let i = 0; i < 3; i++) tick(f);
  assert.equal(varp(f, 76), 6);
  assert.equal(varp(f, 77), 0);
  assert.deepEqual(f.jingles, [[154, 5869]]);
  assert.equal(quest("alfred-grimhands-barcrawl").isComplete(f.p), true, "the crawl itself stays done");
  assert.deepEqual(f.scroll[(153 << 16) | 5], [457, 400]);
  assert.deepEqual(f.scroll.position, [78, 128]);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(varp(f, 77), 0, "and at login");
  const texts = Object.entries(f.scroll).filter(([key]) => /^text/.test(key)).map(([, text]) => text);
  assert.ok(texts.includes("1 Quest Point") && texts.includes("6,625 Strength XP"));
  assert.ok(!texts.some((text) => /battlesta/.test(text)), "no third reward line");
});

/** Every box of the recorded talks, as both recordings have it: who, chat head and words, or a menu's title and options. */
const RECORDED_TALKS = {
  "the start [718-753 / 232-275]": { npc: THORMAC, stage: 0, variant: "starting-off-with-the-requirements", at: [2702, 3405, 3], boxes: [
    ["Thormac", 589, "Hello I am Thormac the sorcerer. I don't suppose you<br>could be of assistance to me?"],
    ["Select an option", "What do you need assistance with?", "I'm a little busy."],
    ["player", 554, "What do you need assistance with?"],
    ["Thormac", 611, "I've lost my pet scorpions. They're lesser Kharid<br>scorpions, a very rare breed."],
    ["Thormac", 611, "I left their cage door open, now I don't know where<br>they've gone."],
    ["Thormac", 589, "There's three of them, and they're quick little beasties.<br>They're all over Gielinor."],
    ["player", 554, "How would I go about catching them?"],
    ["Thormac", 589, "Well I have a scorpion cage here which you can use to<br>catch them in."],
    ["Thormac", 590, "If you go up to the village of Seers, to the North of<br>here, one of them will be able to tell you where the<br>scorpions are now."],
    ["Start the Scorpion Catcher quest?", "Yes.", "No."],
    ["player", 567, "Okay, I will do it then."],
  ] },
  "the Seer [858-907 / 320-370]": { npc: SEER, stage: 1, variant: "first-scorpion-help-from-a-seer", at: [2710, 3484, 0], boxes: [
    ["Seer", 567, "Many greetings."],
    ["Select an option", "I need to locate some scorpions.", "I seek knowledge and power!"],
    ["player", 588, "I need to locate some scorpions."],
    ["Seer", 568, "Well you have come to the right place. I am a master<br>of animal detection."],
    ["Seer", 555, "Do you need to locate any particular scorpion?<br>Scorpions are a creature somewhat in abundance."],
    ["player", 589, "I'm looking for some lesser Kharid scorpions. They<br>belong to Thormac the Sorcerer."],
    ["Seer", 588, "Let me look into my looking glass."],
    ["Seer", 577, "I can see a scorpion that you seek. It would appear to<br>be near some nasty spiders. I can see two coffins there<br>as well."],
    ["Seer", 576, "The scorpion seems to be going through some crack in<br>the wall. It's gone into some sort of secret room."],
    ["Seer", 589, "Well see if you can find that scorpion then, and I'll try<br>and get you some information on the others."],
  ] },
  "the hand-in [1343-1349 / 1266-1274]": { npc: THORMAC, stage: 2, variant: "finishing-up", at: [2702, 3405, 3], boxes: [
    ["Thormac", 554, "How goes your quest?"],
    ["player", 567, "I have retrieved all your scorpions."],
    ["Thormac", 567, "Aha, my little scorpions home at last!"],
  ] },
};
for (const [name, talk] of Object.entries(RECORDED_TALKS)) test(`${name}: every box, chat head and menu as recorded`, async (t) => {
  const f = actor(t, talk.at);
  quest("scorpion_catcher").setStage(f.p, talk.stage);
  start(f, talk.npc, talk.variant);
  const boxes = [];
  for (let i = 0; i < 60; i++) {
    const options = menu(f), sender = f.p.getPacketSender(), group = sender.getChatboxGroupId();
    if (options) {
      boxes.push([core.MultiChatboxPrompt.getPending(f.p).title, ...options]);
      await answer(f, options[0]);
    } else if (group === 231 || group === 217) {
      const words = core.ChatTextLayout.wrap(f.scroll["text" + ((group << 16) | 6)]).join("<br>");
      boxes.push(group === 217 ? ["player", f.heads[PLAYER_HEAD], words] : [f.scroll["text" + ((231 << 16) | 4)], f.heads[NPC_HEAD], words]);
      await resume(f);
    } else if (f.p.getDialogueManager().isActive()) tick(f);
    else break;
  }
  assert.deepEqual(boxes, talk.boxes);
});

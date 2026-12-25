// Run after `yarn build`: node --test tests/fremennik-trials-warrior.test.cjs
//
// The Fremennik Trials: Thorvald the Warrior's trial, as rsprox 1002236 (rev 242, ticks
// 8254-9696) and 1001646 (rev 241, ticks 2279-2722) show it: accepting spawns nothing; the hut
// ladder (4187) takes an unarmed player to the battleground; Koschei appears next to a player who
// has stood a while; one NPC transforms through four forms with a chat line each; form 4's
// would-be killing hit is the pass (kneel, balcony, Thorvald's talk); the balcony ladder (4189).
// Real Player, session and connection, the real plugins, cache and map; ticks are World.process.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const WARRIOR = 5;
const MERCHANT = 2;
const VARP_VIKING = 347;
const THORVALD = 3896;
const FORMS = [3897, 3898, 3899, 3900];
const HUT_LADDER = { id: 4187, x: 2667, y: 3694, z: 0 };
const ARENA_LADDER = { id: 4188, x: 2672, y: 10099, z: 2 };
const BALCONY_LADDER = { id: 4189, x: 2667, y: 3694, z: 1 };
const BY_HUT_LADDER = [2666, 3694, 0];
const ENTRY = [2671, 10098, 2];
const STAND = [2664, 10093, 2];
const BALCONY = [2667, 3692, 1];
const BELOW_BALCONY = [2666, 3694, 0];
const HINT_VARBIT = 14192;
const BUSY_VARBIT = 12393;
const OVERHEADS = [
  "Prepare to die, NAME!", "I will crush your dead bones!", "Outerlander... you made a mistake coming down here!",
  "What kind of person calls himself NAME?", "You have no idea of my true power, outerlander!",
  "Today is the day you die, outerlander!", "NAME! Meet your doom!", "Prepare to face my power, outerlander!",
  "Hey outerlander! Let's see what you have!",
];
const FORM_LINES = {
  2: "It seems you have some idea of combat after all, outerlander! I will not hold back so much this time!",
  3: "Impressive start... But now we fight for real!",
  4: "You show some skill at combat... I will hold back no longer! This time you lose your prayer however, and fight like a warrior!",
};

let core;
let next = 5100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  await new NpcDefinitionLoader().load();
  core.RegionManager.loadMapFiles(HUT_LADDER.x, HUT_LADDER.y);
  core.RegionManager.loadMapFiles(ENTRY[0], ENTRY[1]);
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  PM.emitServerStartup({});
  const forceChat = core.NPC.prototype.forceChat;
  core.NPC.prototype.forceChat = function (text) { said.push({ npc: this, text }); return forceChat.call(this, text); };
});
const said = [];
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "fremennik_trials");
const trial = (f) => (Number(f.player.getAttribute("quest.fremennik_trials.trials")) >>> (WARRIOR * 3)) & 7;

function actor(t, { at = BY_HUT_LADDER, warrior = 1, items = [], worn = [], prayer = 44 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("warr" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  connection.sendPlayerBootstrap();
  const f = { player, connection, tick: 0, messages: [], anims: [], varbits: [], graphics: [], sounds: [], configs: [], hints: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { f.messages.push({ tick: f.tick, text }); return send(text, ...rest); };
  const anim = player.performAnimation.bind(player);
  player.performAnimation = (a) => { f.anims.push({ tick: f.tick, id: a.getId?.() ?? a.id }); return anim(a); };
  const sender = player.getPacketSender();
  const wrap = (name, fn) => { const original = sender[name].bind(sender); sender[name] = (...args) => { fn(...args); return original(...args); }; };
  wrap("sendVarbit", (id, value) => f.varbits.push({ tick: f.tick, id, value }));
  wrap("sendConfig", (id, value) => f.configs.push({ tick: f.tick, id, value }));
  wrap("sendGraphic", (g, loc) => f.graphics.push({ tick: f.tick, id: g.id, x: loc.getX(), y: loc.getY() }));
  wrap("sendAreaSound", (id, x, y, z, loops, delay, radius) => f.sounds.push({ tick: f.tick, id, x, y, radius }));
  wrap("sendEntityHint", (npc) => f.hints.push({ tick: f.tick, npc }));
  wrap("clearHintArrow", () => f.hints.push({ tick: f.tick, npc: null }));
  const skills = player.getSkillManager();
  for (const [s, level] of [[core.Skill.HITPOINTS, 73], [core.Skill.PRAYER, 44], [core.Skill.ATTACK, 60], [core.Skill.DEFENCE, 60]]) {
    skills.setMaxLevel(s, level, false).setCurrentLevel(s, level, false);
  }
  skills.setCurrentLevel(core.Skill.PRAYER, prayer, false);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    if (player.isRegistered()) core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  quest().setStage(player, warrior === 2 ? 3 : 2);
  player.setAttribute("quest.fremennik_trials.trials", (warrior << (WARRIOR * 3)) | (2 << (MERCHANT * 3)));
  for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
  for (const [slot, id] of worn) player.getEquipment().setItem(slot, new core.Item(id, 1));
  tick(f);
  f.messages.length = 0;
  return f;
}

function tick(f) {
  f.tick++;
  core.World.process();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const atTile = (f, tile) => {
  const l = f.player.getLocation();
  return l.getX() === tile[0] && l.getY() === tile[1] && l.getZ() === tile[2];
};
const MUSIC = /^You have unlocked a new music track/;
const texts = (f) => f.messages.map((m) => m.text).filter((text) => !MUSIC.test(text));
const koschei = (f) => [...core.World.getNpcs()].find((npc) => npc && FORMS.includes(npc.getRealId?.() ?? npc.getId()) && npc.isRegistered() && npc.getOwner?.() === f.player);
const shown = (f) => {
  const current = f.player.getDialogueManager().getCurrent?.();
  return current && typeof current.getText === "function" ? current.getText() : null;
};
const busy = (f) => f.varbits.filter((v) => v.id === BUSY_VARBIT).at(-1)?.value ?? 0;
const prayer = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const hp = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);

async function continueLine(f) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 4, childIndex: -1 }]);
  tick(f);
}

async function climb(f, ladder, clickType) {
  await f.connection.dispatch([{ type: "object_option", id: ladder.id, x: ladder.x, y: ladder.y, clickType }]);
  for (let i = 0; i < 6; i++) tick(f);
}

/** Into the arena until Koschei comes (24-65 ticks after entering). */
async function untilKoschei(f) {
  f.player.moveTo(new core.Location(...STAND));
  for (let i = 0; i < 70 && !koschei(f); i++) tick(f);
  const npc = koschei(f);
  assert.ok(npc, "Koschei appears");
  return npc;
}

/** Koschei to 0 HP; returns once the new form's line is shown. */
function knockOut(f, npc) {
  npc.setHitpoints(0);
  for (let i = 0; i < 4 && !shown(f); i++) tick(f);
}

test("accepting the trial spawns nothing; the trial is started", async (t) => {
  const f = actor(t, { warrior: 0 });
  // The "Yes" choice of Thorvald's offer, as the dialogue engine emits it.
  PM.emitCustomEvent?.("npc-dialogue:choice", { player: f.player, npcId: THORVALD, option: "Yes", playing: { page: "The Fremennik Trials" }, startedOn: f.player.getLocation().clone() });
  ticks(f, 3);
  assert.equal(trial(f), 1);
  assert.equal(koschei(f), undefined);
  assert.deepEqual(texts(f), []);
});

test("the hut ladder refuses a player with a weapon or armour, with Thorvald's rule", async (t) => {
  const f = actor(t, { items: [core.ItemIdentifiers.BRONZE_DAGGER] });
  await climb(f, HUT_LADDER, 2);
  assert.ok(atTile(f, BY_HUT_LADDER) || f.player.getLocation().getZ() === 0);
  assert.equal(shown(f), "You may not enter the battleground with any armour or weaponry of any kind.");
  const worn = actor(t, { worn: [[core.Equipment.BODY_SLOT, core.ItemIdentifiers.BRONZE_PLATEBODY]] });
  await climb(worn, HUT_LADDER, 2);
  assert.equal(worn.player.getLocation().getZ(), 0);
  assert.ok(shown(worn));
  const runes = actor(t, { items: [core.ItemIdentifiers.AIR_RUNE] });
  await climb(runes, HUT_LADDER, 2);
  assert.equal(runes.player.getLocation().getZ(), 0);
});

test("unarmed (food and jewellery allowed), the ladder takes the player down; no drops in the arena", async (t) => {
  const f = actor(t, { items: [core.ItemIdentifiers.LOBSTER], worn: [[core.Equipment.RING_SLOT, core.ItemIdentifiers.RING_OF_RECOIL]] });
  await f.connection.dispatch([{ type: "object_option", id: HUT_LADDER.id, x: HUT_LADDER.x, y: HUT_LADDER.y, clickType: 2 }]);
  for (let i = 0; i < 6 && !atTile(f, ENTRY); i++) tick(f);
  assert.ok(atTile(f, ENTRY), `at ${f.player.getLocation()}`);
  const moved = f.tick;
  assert.ok(f.anims.some((a) => a.id === 828 && a.tick === moved), JSON.stringify({ moved, anims: f.anims }));
  ticks(f, 3);
  assert.deepEqual(f.messages.filter((m) => m.text.startsWith("Explore")), [{ tick: moved + 3, text: "Explore this battleground and find your foe..." }]);
  assert.equal(koschei(f), undefined, "nobody yet");
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === core.ItemIdentifiers.LOBSTER);
  const handled = PM.emitItemDropPolicy({ player: f.player, interfaceId: 149, item: f.player.getInventory().forSlot(slot), itemId: core.ItemIdentifiers.LOBSTER, slot, dropToGround: true, handled: false });
  assert.equal(handled, true);
  assert.ok(texts(f).includes("You cannot drop items in this area."));
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LOBSTER), 1);
});

test("Koschei appears 24-65 ticks into the arena even while walking, owner-only, with smoke, sound and hint", async (t) => {
  // rsprox 1002313 t4728 -> t4783: the player walked nearly every tick and he still came, 55 ticks in.
  const f = actor(t, { at: ENTRY });
  const entered = f.tick - 1; // the actor has spent its first tick in the arena
  let npc;
  for (let i = 0; i < 70 && !(npc = koschei(f)); i++) {
    f.player.moveTo(new core.Location(STAND[0] + (i % 2), STAND[1], STAND[2]));
    tick(f);
  }
  assert.ok(npc, "Koschei came although the player never stood still");
  const after = f.tick - entered;
  assert.ok(after >= 24 && after <= 67, `came ${after} ticks after entering`);
  const here = f.player.getLocation();
  const dx = Math.abs(npc.getLocation().getX() - here.getX());
  const dy = Math.abs(npc.getLocation().getY() - here.getY());
  assert.ok(Math.max(dx, dy) >= 1 && Math.max(dx, dy) <= 2, "on a tile within 2 of the player");
  assert.equal(npc.getId(), FORMS[0]);
  assert.equal(npc.isOwnerOnly(), true);
  const name = f.player.getDisplayName?.() ?? f.player.getUsername();
  const overhead = said.filter((entry) => entry.npc === npc).map((entry) => entry.text);
  assert.equal(overhead.length, 1);
  assert.ok(OVERHEADS.map((line) => line.replace("NAME", name)).includes(overhead[0]), overhead[0]);
  assert.deepEqual(f.graphics.map(({ id, x, y }) => ({ id, x, y })), [{ id: 86, x: npc.getLocation().getX(), y: npc.getLocation().getY() }]);
  assert.deepEqual(f.sounds.map(({ id, radius }) => ({ id, radius })), [{ id: 1930, radius: 10 }]);
  assert.ok(f.varbits.some((v) => v.id === HINT_VARBIT && v.value === 7));
  assert.equal(f.hints.at(-1).npc, npc);
  // He attacks first.
  ticks(f, 4);
  assert.equal(npc.getCombat().getTarget?.(), f.player);
});

test("Koschei can take up to 65 ticks to come (rsprox 243/922958 t5136 -> t5201, the player standing still)", async (t) => {
  const f = actor(t, { at: ENTRY });
  // Leave (ending the fight the setup tick began) and come back with the longest wait rolled.
  f.player.moveTo(new core.Location(...BY_HUT_LADDER));
  tick(f);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  f.player.moveTo(new core.Location(...ENTRY));
  const entered = f.tick;
  // The arena's first tick rolls the wait.
  Math.random = () => 0.999999;
  tick(f);
  Math.random = random;
  for (let i = 1; i < 58; i++) tick(f);
  assert.ok(!koschei(f), `not yet ${f.tick - entered} ticks in: live waited 65 ticks`);
  let npc;
  // The spawn tile is any free one within 2 (242/920001 and 243/923876: 2 tiles from a standing player); the bottom
  // roll takes the first, the outer-ring corner south-west of the entry (the entry's north and east sides are wall).
  Math.random = () => 0;
  for (let i = 0; i < 12 && !(npc = koschei(f)); i++) tick(f);
  Math.random = random;
  assert.ok(npc, "he comes by the longest recorded wait");
  const after = f.tick - entered;
  assert.ok(after >= 65 && after <= 67, `came ${after} ticks after entering`);
  const here = f.player.getLocation();
  const far = Math.max(Math.abs(npc.getLocation().getX() - here.getX()), Math.abs(npc.getLocation().getY() - here.getY()));
  assert.equal(far, 2, "he can come 2 tiles away, not only next to the player");
});

test("one NPC transforms through the forms with each form's line; form 4 takes the prayer", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (const form of [2, 3, 4]) {
    const before = f.tick;
    knockOut(f, npc);
    assert.equal(koschei(f), npc, "the same NPC");
    assert.equal(npc.getId(), FORMS[form - 1]);
    assert.equal(npc.getHitpoints(), [0, 30, 50, 70, 255][form]);
    assert.equal(shown(f), FORM_LINES[form] && shown(f));
    assert.equal(shown(f).replace(/<br>/g, " "), FORM_LINES[form]);
    assert.equal(busy(f), 1, "the player is busy");
    assert.ok(f.tick - before <= 3);
    if (form === 4) assert.equal(prayer(f), 0, "prayer drained with the line");
    else assert.equal(prayer(f), 44);
    await continueLine(f);
    assert.equal(shown(f), null);
    assert.equal(busy(f), 0);
  }
  // Form 4 fights with its own definition: 1-tick attacks, max hit 1.
  assert.equal(npc.getBaseAttackSpeed(), 1);
  assert.equal(npc.getCurrentDefinition().getMaxHit(), 1);
  const swings = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => { swings.push(f.tick); return animate(a); };
  // A restore works, then drains 1 a tick (Wiki: "1-2 every second"; 1002313 t5162-5168 drained faster).
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 36, true);
  const drained = [];
  for (let i = 0; i < 5; i++) { tick(f); drained.push(prayer(f)); }
  assert.deepEqual(drained, [35, 34, 33, 32, 31]);
  ticks(f, 10);
  assert.ok(swings.length >= 9, `form 4 swings every tick: ${swings}`);
  assert.ok(hp(f) >= 73 - 11, "for at most 1 a hit");
});

test("form 4 without prayer says only its first sentence", async (t) => {
  const f = actor(t, { at: ENTRY, prayer: 0 });
  const npc = await untilKoschei(f);
  knockOut(f, npc); await continueLine(f);
  knockOut(f, npc); await continueLine(f);
  const heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => { heads.push([uid >>> 16, id]); return animate(uid, id); };
  knockOut(f, npc);
  assert.equal(shown(f).replace(/<br>/g, " "), "You show some skill at combat... I will hold back no longer!");
  assert.deepEqual(heads.at(-1), [231, 589], "the short line's own head (rsprox.com 8178bcaa t2584)");
});

test("form 4's would-be killing hit is the pass: kneel, balcony, Thorvald's talk, then the balcony ladder", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (let i = 0; i < 3; i++) { knockOut(f, npc); await continueLine(f); }
  assert.equal(npc.getId(), FORMS[3]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 1, true);
  let hit;
  for (let i = 0; i < 60 && trial(f) !== 2; i++) tick(f);
  hit = f.tick;
  assert.equal(trial(f), 2, "passed on the hit");
  assert.equal(hp(f), 1, "no damage");
  assert.equal(quest().getStage(f.player), 3, "viking +1 on the hit's tick");
  assert.equal(busy(f), 1);
  ticks(f, 11);
  assert.ok(f.anims.some((a) => a.id === 1331 && a.tick === hit + 2), JSON.stringify(f.anims));
  assert.deepEqual(f.messages.filter((m) => m.tick === hit + 6 && !MUSIC.test(m.text)).map((m) => m.text), ["Oh dear you are..."]);
  assert.equal(koschei(f), undefined, "Koschei gone");
  assert.ok(f.varbits.some((v) => v.id === HINT_VARBIT && v.value === 0 && v.tick === hit + 6));
  assert.deepEqual(f.messages.filter((m) => m.tick === hit + 11 && !MUSIC.test(m.text)).map((m) => m.text),
    ["...still alive somehow?", "Congratulations! You have passed the warrior's trial!"]);
  assert.ok(atTile(f, BALCONY));
  assert.equal(hp(f), 73);
  assert.equal(prayer(f), 44);
  assert.ok(f.anims.some((a) => a.id === 1332 && a.tick === hit + 11));
  assert.equal(shown(f).replace(/<br>/g, " "), "Hahaha! Well fought outerlander! Now come down from there, you have passed my trial with flying colours!");
  await continueLine(f);
  assert.equal(shown(f).replace(/<br>/g, " "), "But... I don't understand... I did not manage to beat Koschei...");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (217 << 16) | 4, childIndex: -1 }]);
  tick(f);
  // Lines 3 and 4 from rsprox 1001646 t2705-2708 (osrsreboxed-db capture source).
  assert.equal(shown(f).replace(/<br>/g, " "), "I did not say you had to, outerlander! All I asked was that you fought to the death! And you did! The death was your own!");
  await continueLine(f);
  assert.equal(shown(f).replace(/<br>/g, " "), "I was not interested in how strong you are! I was interested in how BRAVE you are! You fought a superior enemy to your very last breath - THAT is bravery.");
  await continueLine(f);
  assert.equal(shown(f).replace(/<br>/g, " "), "I would be honoured to represent you to the council as worthy of being a Fremennik after watching that superb battle!");
  await continueLine(f);
  assert.equal(shown(f), null);
  await f.connection.dispatch([{ type: "object_option", id: BALCONY_LADDER.id, x: BALCONY_LADDER.x, y: BALCONY_LADDER.y, clickType: 1 }]);
  for (let i = 0; i < 6 && !atTile(f, BELOW_BALCONY); i++) tick(f);
  assert.ok(atTile(f, BELOW_BALCONY), `at ${f.player.getLocation()}`);
  // Down the hut ladder again: the player's own line, and no arena.
  await climb(f, HUT_LADDER, 2);
  assert.equal(f.player.getLocation().getZ(), 0);
  assert.equal(shown(f), "I'd really rather not go back down there again, now that I have Thorvald's vote at the council of elders.");
});

test("after passing, Thorvald answers with b1Fki8", async (t) => {
  const f = actor(t, { warrior: 2 });
  PM.emitCustomEvent?.("npc-dialogue:start", { player: f.player, npcId: THORVALD });
  tick(f);
  assert.equal(shown(f), "So can I count on your vote at the council of elders now Thorvald?");
});

test("a relog mid-fight removes Koschei and he comes back, in form 1", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  knockOut(f, npc); await continueLine(f);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  tick(f);
  assert.equal(npc.isRegistered(), false);
  assert.equal(trial(f), 1, "still started");
  const again = await untilKoschei(f);
  assert.notEqual(again, npc);
  assert.equal(again.getId(), FORMS[0]);
});

test("the arena ladder leaves: the fight resets, the trial can be retried", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  f.player.moveTo(new core.Location(2671, 10098, 2));
  tick(f);
  await climb(f, ARENA_LADDER, 1);
  assert.ok(atTile(f, BELOW_BALCONY), `at ${f.player.getLocation()}`);
  assert.equal(npc.isRegistered(), false);
  assert.equal(trial(f), 1);
});

test("a death in forms 1-3 is safe: no item lost, outside, retryable", async (t) => {
  const f = actor(t, { at: ENTRY, items: [core.ItemIdentifiers.LOBSTER] });
  const npc = await untilKoschei(f);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, true);
  f.player.appendDeath();
  tick(f);
  assert.equal(npc.isRegistered(), false);
  assert.ok(atTile(f, BELOW_BALCONY));
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LOBSTER), 1);
  assert.equal(hp(f), 73);
  assert.equal(trial(f), 1);
});

test("killing form 4 with a full inventory puts the Fremennik blade on the floor", async (t) => {
  const f = actor(t, { at: ENTRY, items: Array(28).fill(core.ItemIdentifiers.LOBSTER) });
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  const npc = await untilKoschei(f);
  for (let i = 0; i < 3; i++) { knockOut(f, npc); await continueLine(f); }
  npc.setHitpoints(0);
  tick(f);
  assert.equal(npc.isRegistered(), false);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.FREMENNIK_BLADE), 0);
  const blade = ItemOnGroundManager.getGroundItem(f.player.getUsername(), core.ItemIdentifiers.FREMENNIK_BLADE, f.player.getLocation(), null);
  assert.ok(blade, "the blade lies under the player");
  ItemOnGroundManager.deregister(blade);
  assert.equal(trial(f), 2);
});

test("killing form 4 (Wiki) gives the Fremennik blade and passes", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (let i = 0; i < 3; i++) { knockOut(f, npc); await continueLine(f); }
  npc.setHitpoints(0);
  tick(f);
  assert.equal(npc.isRegistered(), false);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.FREMENNIK_BLADE), 1);
  assert.equal(trial(f), 2);
  assert.ok(texts(f).includes("Congratulations! you have completed the warriors trial!"));
});

test("ten minutes in form 3 (Wiki, data ppj2xU): Koschei leaves and the fight starts over", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (let i = 0; i < 2; i++) { knockOut(f, npc); await continueLine(f); }
  assert.equal(npc.getId(), FORMS[2]);
  // Nobody wins: the player only stands there.
  f.player.setAutoRetaliate(false);
  f.player.getCombat().reset();
  for (let i = 0; i < 1005 && npc.isRegistered(); i++) {
    f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 73, false);
    tick(f);
  }
  assert.equal(npc.isRegistered(), false, JSON.stringify({ at: String(f.player.getLocation()), hp: hp(f), id: npc.getId(), msgs: texts(f), shown: shown(f) }));
  assert.deepEqual(texts(f).slice(-2), ["You have failed to impress Koschei. He has left in disgust.",
    "You will need to improve your combat skills before challenging him again."]);
  assert.equal(trial(f), 1);
  assert.equal(f.hints.at(-1).npc, null);
});

test("a worn combat bracelet is jewellery: the hut ladder lets the player down (rsprox 1002313 t4724-4728)", async (t) => {
  const f = actor(t, { worn: [[core.Equipment.HANDS_SLOT, core.ItemIdentifiers.COMBAT_BRACELET_2_]] });
  await climb(f, HUT_LADDER, 2);
  assert.ok(atTile(f, ENTRY), `at ${f.player.getLocation()}`);
});

test("form 4 has no time limit: 1002313 fought it 1409 ticks (t5138-t6547) and he stayed", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (let i = 0; i < 3; i++) { knockOut(f, npc); await continueLine(f); }
  assert.equal(npc.getId(), FORMS[3]);
  f.player.setAutoRetaliate(false);
  f.player.getCombat().reset();
  for (let i = 0; i < 1005; i++) {
    f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 73, false);
    tick(f);
  }
  assert.equal(npc.isRegistered(), true, "still there after ten minutes in form 4");
  assert.ok(!texts(f).includes("You have failed to impress Koschei. He has left in disgust."));
});

test("after the quest the hut ladder line says the player is one of the clan (rsprox 1002313 t7860)", async (t) => {
  const f = actor(t, { warrior: 2 });
  quest().setStage(f.player, 8);
  await climb(f, HUT_LADDER, 2);
  assert.equal(f.player.getLocation().getZ(), 0);
  assert.equal(shown(f), "I'd really rather not go back down there again, now that I have been accepted as a member of the Fremennik clan.");
});

test("the hut ladder refuses a looting bag, a shop pack, a clue scroll and a rune pouch with runes in it (Wiki)", async (t) => {
  const { LOOTING_BAG, FEATHER_PACK, CLUE_SCROLL_EASY_, RUNE_POUCH, AIR_RUNE } = core.ItemIdentifiers;
  const RunePouch = require("../plugins/items/runepouch/Common.RunePouch");
  const goesDown = async (f) => { await climb(f, HUT_LADDER, 2); return f.player.getLocation().getZ() === 2; };
  for (const id of [LOOTING_BAG, FEATHER_PACK, CLUE_SCROLL_EASY_]) {
    const f = actor(t, { items: [id] });
    assert.equal(await goesDown(f), false, `item ${id}`);
    assert.equal(shown(f), "You may not enter the battleground with any armour or weaponry of any kind.");
  }
  const full = actor(t, { items: [RUNE_POUCH] });
  RunePouch.setSlots(full.player, [{ id: AIR_RUNE, amount: 5 }, null, null, null]);
  assert.equal(await goesDown(full), false, "runes in the pouch");
  assert.equal(await goesDown(actor(t, { items: [RUNE_POUCH] })), true, "an empty pouch may come");
});

test("a player moved while on a warrior ladder is not pulled to the hut", async (t) => {
  const f = actor(t, { at: ENTRY });
  await f.connection.dispatch([{ type: "object_option", id: ARENA_LADDER.id, x: ARENA_LADDER.x, y: ARENA_LADDER.y, clickType: 1 }]);
  for (let i = 0; i < 6 && !f.anims.some((a) => a.id === 828); i++) tick(f);
  f.player.getMovementQueue().setBlockMovement(false);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  ticks(f, 3);
  assert.ok(atTile(f, [3222, 3218, 0]), `at ${f.player.getLocation()}`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a player moved out while kneeling keeps the vote, is let go and is not pulled to the balcony", async (t) => {
  const f = actor(t, { at: ENTRY });
  const npc = await untilKoschei(f);
  for (let i = 0; i < 3; i++) { knockOut(f, npc); await continueLine(f); }
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 1, true);
  for (let i = 0; i < 60 && trial(f) !== 2; i++) tick(f);
  assert.equal(trial(f), 2);
  ticks(f, 3);
  f.player.getMovementQueue().setBlockMovement(false);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  ticks(f, 12);
  assert.ok(atTile(f, [3222, 3218, 0]), `at ${f.player.getLocation()}`);
  assert.equal(busy(f), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(shown(f), null);
  assert.equal(koschei(f), undefined);
  assert.equal(trial(f), 2);
});

test("a raw sardine used on Thorvald during his trial: he was only joking (Wiki transcript)", async (t) => {
  const f = actor(t, { items: [core.ItemIdentifiers.RAW_SARDINE] });
  const at = f.player.getLocation();
  const npc = core.NPC.create(THORVALD, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const slot = f.player.getInventory().getSlotForItemId(core.ItemIdentifiers.RAW_SARDINE);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: core.ItemIdentifiers.RAW_SARDINE, slot, widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  for (let i = 0; i < 10 && !shown(f); i++) tick(f);
  assert.equal(shown(f), "I was only joking about the raw sardines outerlander.");
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.RAW_SARDINE), 1);
});

test("Koschei's swings sound as staff_stab in every form (rsprox.com 6cbc3414 t1599-2023)", async (t) => {
  const f = actor(t, { at: ENTRY });
  const heard = [];
  const sender = f.player.getPacketSender();
  const sound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { heard.push(id); return sound(id, ...rest); };
  const npc = await untilKoschei(f);
  for (let form = 0; form < FORMS.length; form++) {
    assert.equal(npc.getId(), FORMS[form]);
    heard.length = 0;
    for (let i = 0; i < 12 && !heard.includes(2562); i++) {
      f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 73, true);
      tick(f);
    }
    assert.ok(heard.includes(2562), `form ${form + 1}: ${JSON.stringify(heard)}`);
    if (form < FORMS.length - 1) { knockOut(f, npc); await continueLine(f); }
  }
});

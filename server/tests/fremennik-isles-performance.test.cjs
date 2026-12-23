// Run after `yarn build`: node --test tests/fremennik-isles-performance.test.cjs
//
// The Fremennik Isles, the jester's performances for Mawnis Burowgar (#6715 item 1). Real engine: every plugin loaded, the real map
// and NPC definitions, a real Talk-to (NPCOptionPacketListener), real "Click here to continue", the panel's presses as the client's
// own IF_BUTTON packets, and World.process() ticks. Only the network is stubbed. Sources and timings:
// plugins/quests/fremennikisles/Performance.FremennikIsles.js.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPacket } = require("../dist/net/protocol/ClientProtocol");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HALL = [2336, 3799, 0], THRONE = [2335, 3799, 0], EXIT = [2338, 3799, 0], ELSEWHERE = [2320, 3810, 0];
const HALL_MAWNIS = 2979, MAWNIS = 2980, THAKKRAD = 2984, FRIDLEIF = 2983, GUARDS = [2982, 2981];
/** The chatbox heads, in the videos and in the recording: Mawnis's winged helmet, and a guard of Neitiznot with a fair beard. */
const WINGED = 1878, FAIR = 1948;
const COSTUME = [10836, 10837, 10838, 10839];
const PERFORMANCES = "quest.the_fremennik_isles.performances";
const MISSION2 = "quest.the_fremennik_isles.mission2";
const JESTER = 5, PERFORMED = 6, BEARD_PAID = 13;
const PANEL = 506, SIDE_MODAL = (161 << 16) | 74, FADE = (161 << 16) | 1, MINIMAP = 6719, CUTSCENE_STATUS = 542, INVENTORY_TAB = (161 << 16) | 79, INVENTORY = 149;
const MUSIC_HOLD = "music:hold", JESTER_MINUTE = 221;
const CLAP = 865, CLAP_SOUND = [3387, 1, 10];
/** What he shouts for each button, what the player then does, and what they hear: [button, animation, graphic, [sound, loops, delay]...]. */
const TRICKS = {
  "Talk, fool": [5, 5762, null, [3400, 1, 0]],
  "Dance, fool": [9, 866, null, [3390, 1, 20], [3390, 1, 100]],
  "Juggle, fool": [12, 5759, 1020, [3394, 15, 0]],
  "Skip, fool": [15, 5761, null, [3399, 4, 0]],
  "Pie in your face": [18, 5763, 1021, [3401, 1, 1]],
  "Jig, you fool": [21, 5760, null, [3396, 1, 10], [3396, 1, 550]],
};
const BOW = 24;
const PLANS = [
  "When do we assault the caves?", "I can be ready in two days.", "Good, my recruits are nearly ready", "How many militia have you trained?",
  "Seventeen, so far", "More shields will be completed by noon.", "And the armour?", "I will finish their armour tomorrow",
  "And the two bridges we need repaired?", "I will fix them as soon as I can.",
];
const PLANS_AGAIN = [
  "So what do you think of the Burgher's Champion?", "He seems honourable and courageous to me.", "What about their collaboration with King Sorvott?",
  "Well I trust Mord Gunnars, and he works for the King.", "And the Champion did help repair your bridges.", "Yes, well. So are your militia ready?",
  "I have them anchored near Etceteria.", "Then I shall sail the potions to them tonight.", "Then we are ready to launch our raid at dawn?",
  "Absolutely. Long live Burgher Burowgar", "And may the Troll King be short-lived!",
];
const USELESS = "Useless fool! Return when you routine is more polished!";
let core, quest;
let next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HALL);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_fremennik_isles");
  assert.ok(quest, "The Fremennik Isles is registered");
});
after(() => PM.emitServerShutdown({}));

/** A jester in Mawnis's hall. */
function actor(t, { stage = JESTER, at = HALL, costume = COSTUME, weapon = false, attributes = {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`jester${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  for (const [name, value] of Object.entries(attributes)) player.setAttribute(name, value);
  const { HEAD_SLOT, BODY_SLOT, LEG_SLOT, FEET_SLOT, WEAPON_SLOT } = core.Equipment;
  [HEAD_SLOT, BODY_SLOT, LEG_SLOT, FEET_SLOT].forEach((slot, index) => costume[index] && player.getEquipment().set(slot, new core.Item(costume[index], 1)));
  if (weapon) player.getEquipment().set(WEAPON_SLOT, new core.Item(1277, 1));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  quest.setStage(player, stage);

  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  // `log`: what the client is told, as [tick since the last mark, what, ...]. `said`, `did` and `heard`: the scene's shouts, moves
  // and sounds. `songs`: the area songs started.
  const f = { player, connection, log: [], said: [], did: [], heard: [], songs: [], messages: [], start: 0, mounted: new Set([INVENTORY_TAB]) };
  const note = (...entry) => f.log.push([f.now(), ...entry]);
  const sender = player.getPacketSender();
  const spy = (name, record) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { record(...args); return real(...args); });
  };
  spy("mountSubInterface", (target, _group, _type, options) => {
    f.mounted.add(target);
    if (target === FADE) note(options.postScripts[0].args[1] === 255 ? "fade out" : "fade in");
  });
  spy("sendSubInterface", (target, group) => {
    f.mounted.add(target);
    if (group === PANEL) note("panel", target);
  });
  spy("closeSubInterface", (target) => {
    if (target === SIDE_MODAL && f.mounted.has(target)) note("panel off");
    f.mounted.delete(target);
  });
  spy("sendTabInterface", (_slot, group) => { if (group === INVENTORY) f.mounted.add(INVENTORY_TAB); });
  spy("sendVarbit", (id, value) => {
    if (id === MINIMAP) note(value ? "minimap off" : "minimap on");
    if (id === CUTSCENE_STATUS && value) note("interface hidden");
  });
  spy("sendCameraMoveTo", (x, y, height) => note("camera", ...f.source(x, y), height));
  spy("sendCameraReset", () => note("camera back"));
  spy("sendMessage", (text) => f.messages.push(text));
  spy("sendSoundEffect", (id, loops, delay) => f.heard.push([f.now(), id, loops, delay]));
  // What the session starts for the area the player is in, once nothing holds it back.
  const startTrack = session.startAreaTrack.bind(session);
  t.mock.method(session, "startAreaTrack", (...args) => { f.songs.push([f.now(), args[1]]); return startTrack(...args); });
  f.now = () => core.World.getProcessCycle() - f.start;
  f.mark = () => { f.start = core.World.getProcessCycle(); f.log.length = f.said.length = f.did.length = f.heard.length = f.songs.length = 0; };
  f.source = (x, y) => {
    const area = player.getPrivateArea();
    if (!area?.toSource) return [x, y];
    const tile = area.toSource(new core.Location(x, y, 0));
    return [tile.getX(), tile.getY()];
  };
  f.at = () => [...f.source(player.getLocation().getX(), player.getLocation().getY()), player.getLocation().getZ()];
  f.inScene = () => /Neitiznot hall scene/.test(player.getPrivateArea()?.getName?.() ?? "");
  listen(t, f, player, "player");
  t.after(() => {
    if (player.isRegistered()) leave(f);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    tick(2);
  });
  return f;
}

/** Records what `mobile` shouts and does. */
function listen(t, f, mobile, name) {
  const { forceChat, performAnimation, performGraphic } = mobile;
  t.mock.method(mobile, "forceChat", function (text) { f.said.push([f.now(), name, text]); return forceChat.call(this, text); });
  t.mock.method(mobile, "performAnimation", function (animation) { f.did.push([f.now(), name, animation.getId()]); return performAnimation.call(this, animation); });
  t.mock.method(mobile, "performGraphic", function (graphic) { f.did.push([f.now(), name, "graphic", graphic.getId()]); return performGraphic.call(this, graphic); });
}

/** What the world does with a player who logs out: Player.onLogout, the area's leave before the logout hooks. */
const leave = (f) => core.World.getPlayers().removes(f.player);

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
function until(what, done, limit = 40) {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    tick();
  }
  assert.fail(`${limit} ticks without: ${what}`);
}
function mawnis(t) {
  const npc = core.NPC.create(HALL_MAWNIS, new core.Location(...THRONE));
  npc.getMovementCoordinator?.().setRadius?.(0);
  core.World.getAddNPCQueue().push(npc);
  t.after(() => { core.World.getRemoveNPCQueue().push(npc); tick(2); });
  tick();
  return npc;
}
/** Mawnis talked to: the player's first line, or a box, is up. */
function talk(t, options) {
  const f = actor(t, options);
  f.npc = mawnis(t);
  tick();
  greet(f);
  return f;
}
function greet(f) {
  new NPCOptionPacketListener().executeOption(f.player, f.npc.getIndex(), 1);
  until("Mawnis's talk", () => line(f));
}
const line = (f) => f.player.getDialogueManager().getCurrent?.() ?? null;
/** Waits for the next line; [ticks since the mark, speaker, words, head]. */
function heard(f) {
  until("a line", () => line(f));
  const { constructor, speakerName, text, npcId } = line(f);
  return [f.now(), constructor.name === "PlayerDialogue" ? "player" : speakerName, text, npcId];
}
/** Continues past the line. `end` is the tick that closes the last one of a stretch. */
function read(f) {
  const said = heard(f);
  f.player.getDialogueManager().advance();
  f.end = f.now() + 1; // the packet is read, and the scene goes on, on the tick after this one
  return said;
}
/** The client's own "Click here to continue", read in the player's turn of the next tick. */
function proceed(f) {
  heard(f);
  f.connection.dispatch([{ type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }]);
  f.end = f.now() + 1;
  tick();
}
const readAll = (f, count) => Array.from({ length: count }, () => read(f));
/** Reads on until the talk in the hall fades to black. That tick is the mark. */
function enter(t, options) {
  const f = talk(t, options);
  fade(f);
  return f;
}
function fade(f) {
  f.log.length = 0;
  until("the fade out", () => {
    if (!f.log.length && line(f)) f.player.getDialogueManager().advance();
    return f.log.length > 0;
  });
  f.start += f.log[0][0];
  for (const entry of f.log) entry[0] = 0;
}
/** Into the hall's copy and through Mawnis's talk, up to the first order. That tick is the mark. */
function perform(t, options) {
  const f = enter(t, options);
  for (const id of [MAWNIS, THAKKRAD, FRIDLEIF, ...GUARDS]) f[id] = null;
  begin(t, f);
  return f;
}
function begin(t, f) {
  until("the copy", f.inScene);
  for (const npc of actors(f)) listen(t, f, npc, npc.getId());
  until("the panel", () => {
    if (line(f)) f.player.getDialogueManager().advance();
    return f.mounted.has(SIDE_MODAL);
  });
  f.said.length = f.did.length = f.heard.length = 0;
  until("the first order", () => orders(f).length > 0);
  const [[first]] = orders(f);
  f.start += first;
  for (const list of [f.said, f.did]) for (const entry of list) entry[0] -= first;
}
/** The show's own: a login gives the player other quests' NPCs too. */
const actors = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && [MAWNIS, THAKKRAD, FRIDLEIF, ...GUARDS].includes(npc.getId()));
const where = (f, npc) => f.source(npc.getLocation().getX(), npc.getLocation().getY());
const by = (f, name) => f.said.filter(([, who]) => who === name).map(([at, , text]) => [at, text]);
const orders = (f) => by(f, MAWNIS).filter(([, text]) => text in TRICKS);
const count = (f) => Number(f.player.getAttribute(PERFORMANCES) ?? 0);

/** A packet of the client's, read as the server reads it. */
function send(f, packet) {
  f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
/** The client's own packet for a press of the panel. */
function press(f, button) {
  const packet = Buffer.alloc(5);
  packet.writeUInt8(13, 0); // IF_BUTTON
  packet.writeUInt32BE(((PANEL << 16) | button) >>> 0, 1);
  send(f, decodeClientPacket(packet));
}
/** Waits for order `number`, then `wait` ticks more, and answers it. */
function answer(f, number, { wrong = false, wait = 2 } = {}) {
  until(`order ${number}`, () => orders(f).length >= number);
  const [at, text] = orders(f)[number - 1];
  until("the answer", () => f.now() >= at + wait);
  press(f, wrong ? otherThan(text) : TRICKS[text][0]);
  return [at, text];
}
const otherThan = (text) => TRICKS[text === "Skip, fool" ? "Jig, you fool" : "Skip, fool"][0];

/** The player has everything back: the screen, the minimap, the side tabs and their feet. */
function assertFree(f, message) {
  assert.equal(f.inScene(), false, message);
  assert.equal(f.mounted.has(FADE), false, `${message}: the black is gone`);
  assert.equal(f.mounted.has(SIDE_MODAL), false, `${message}: the panel is gone`);
  assert.equal(f.mounted.has(INVENTORY_TAB), true, `${message}: the side tabs are back`);
  assert.equal(f.log.filter((entry) => /minimap/.test(entry[1])).at(-1)?.[1] ?? "minimap on", "minimap on", message);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${message}: free to walk`);
  assert.notEqual(f.player.getAttribute(MUSIC_HOLD), true, `${message}: the music follows them again`);
  assert.deepEqual(actors(f).map((npc) => npc.getId()), [], message);
}

test("from the talk in the hall to the panel, on the recording's ticks", (t) => {
  const f = enter(t);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held while it fades");
  assert.equal(heard(f)[0], 9, "Mawnis speaks");
  assert.deepEqual(f.log.splice(0), [[0, "fade out"], [4, "minimap off"], [4, "camera", 2341, 3799, 650], [6, "fade in"]]);
  assert.equal(f.mounted.has(INVENTORY_TAB), false, "no side tabs");
  assert.ok(f.messages.some((text) => /Jester Minute/.test(text)), "the show's own music");
  for (const npc of actors(f)) listen(t, f, npc, npc.getId());
  readAll(f, 6);
  const over = f.end;
  until("the first order", () => orders(f).length > 0);
  assert.deepEqual(f.log, [[over, "panel", SIDE_MODAL]]);
  assert.deepEqual(by(f, "player"), [[over + 2, "Let me entertain you!"]]);
  assert.equal(orders(f)[0][0], over + 2);
});

test("his first words to a new jester, and the heads that say them", (t) => {
  const f = enter(t);
  assert.deepEqual(readAll(f, 6).map(([, ...rest]) => rest), [
    ["Mawnis Burowgar", "Well, new Jester! This had better be good.", WINGED],
    ["player", "I hope I can amuse and delight as much as your last jester.", undefined],
    ["Mawnis Burowgar", "If you can amuse or delight me at all, you'll be doing much better than the last one.", WINGED],
    ["Guard", "Actually his juggling was quite funny. Shame about the accident though.", FAIR],
    ["Mawnis Burowgar", "Bah, if he'd been a decent juggler, he could have juggled the battleaxe, flaming torches, and greased pigs we threw at him.", WINGED],
    ["player", "I see, a tough crowd then. I'd better get this right!", undefined],
  ]);
});

test("the hall's copy: the jester before the throne, his audience round him, all the player's alone", (t) => {
  const f = enter(t);
  heard(f);
  assert.deepEqual(f.at(), THRONE);
  assert.deepEqual(actors(f).map((npc) => [npc.getId(), ...where(f, npc)]).sort(), [
    [2980, 2337, 3799], [2981, 2338, 3800], [2982, 2338, 3798], [2983, 2334, 3800], [2984, 2334, 3798],
  ]);
  for (const npc of actors(f)) {
    const at = npc.getPositionToFace();
    assert.deepEqual(at && f.source(at.getX(), at.getY()), THRONE.slice(0, 2), `${npc.getId()} watches the jester`);
  }
  const area = f.player.getPrivateArea();
  assert.deepEqual([area.getChunk(0, 0, 0), area.getChunk(0, 1, 1)].map(({ sourceChunkX, sourceChunkY }) => [sourceChunkX, sourceChunkY]), [[291, 474], [292, 475]]);
  assert.equal(area.getChunk(0, 2, 0) ?? null, null, "and no more of the island");
  const other = actor(t);
  tick(2);
  assert.equal(other.player.getLocalNpcs().some((npc) => npc.getOwner?.() === f.player), false);
});

test("seven right answers: an order every 16 ticks, each trick played and clapped, then his thanks", (t) => {
  const f = perform(t);
  const asked = [];
  for (let number = 1; number <= 7; number++) {
    assert.equal(quest.getStage(f.player), JESTER);
    asked.push(answer(f, number));
  }
  assert.deepEqual(asked.map(([at]) => at), [0, 16, 32, 48, 64, 80, 96]);
  assert.equal(quest.getStage(f.player), PERFORMED, "with the seventh");
  assert.equal(count(f), 1);
  // The seventh trick is only heard: the player stands still as the screen goes dark.
  const RESET = core.Animation.DEFAULT_RESET_ANIMATION.getId();
  assert.deepEqual(f.did.filter(([, who]) => who === "player"), asked.flatMap(([at, text], index) => {
    const [, animation, graphic] = index < 6 ? TRICKS[text] : [null, RESET, -1];
    return [[at + 2, "player", animation], ...(graphic ? [[at + 2, "player", "graphic", graphic]] : [])];
  }));
  assert.deepEqual(f.did.filter(([, who]) => who === MAWNIS), asked.slice(0, 6).map(([at]) => [at + 6, MAWNIS, CLAP]));
  assert.deepEqual(f.heard, asked.flatMap(([at, text], index) => [
    ...TRICKS[text].slice(3).map((sound) => [at + 2, ...sound]), ...(index < 6 ? [[at + 6, ...CLAP_SOUND]] : []),
  ]));
  const last = f.now();
  const since = () => f.log.splice(0).filter(([at]) => at >= last).map(([at, ...what]) => [at - last, ...what]);
  until("the hall", () => !f.inScene());
  assert.deepEqual(since(), [[0, "panel off"], [0, "fade out"], [5, "minimap on"], [5, "camera back"]]);
  assert.deepEqual(f.at(), EXIT);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "until they can see");
  assert.deepEqual(heard(f), [last + 8, "Mawnis Burowgar", "Well, thank you, that was much better than the last jester.", WINGED]);
  assert.deepEqual(since(), [[8, "fade in"]]);
  read(f);
  assert.deepEqual(heard(f).slice(1, 3), ["player", "Thanks."]);
  tick(5);
  assert.deepEqual(f.songs.filter(([at]) => at >= last), [], "Jester Minute plays through his thanks");
  proceed(f);
  assert.equal(line(f), null);
  const [[at, song], ...more] = f.songs.filter(([when]) => when >= last);
  assert.deepEqual([at, more], [f.end, []], "the hall's own song on the tick they are over");
  assert.ok(song !== JESTER_MINUTE && core.Music.tracksAt(...EXIT).includes(song), String(song));
  tick(4);
  assertFree(f, "afterwards");
  assert.deepEqual(f.at(), EXIT);
});

test("Fridleif and Thakkrad's plans, over their heads through the show: ten lines, eleven the second time", (t) => {
  for (const [plans, options] of [[PLANS, {}], [PLANS_AGAIN, { stage: BEARD_PAID, attributes: { [PERFORMANCES]: 1, [MISSION2]: 1 } }]]) {
    const f = perform(t, options);
    for (let number = 1; number <= 6; number++) answer(f, number);
    until("past the last of them", () => f.now() >= 97);
    const heardPlans = f.said.filter(([, who]) => who === FRIDLEIF || who === THAKKRAD);
    assert.deepEqual(heardPlans, plans.map((text, index) => [5 + 9 * index, index % 2 ? THAKKRAD : FRIDLEIF, text]));
    leave(f);
  }
});

test("each trick is seen and heard, and so is his clap", (t) => {
  const seen = new Set();
  for (let show = 0; show < 12 && seen.size < 6; show++) {
    const f = perform(t);
    for (let number = 1; number <= 6; number++) {
      const [at, text] = answer(f, number);
      const [, animation, graphic, ...sounds] = TRICKS[text];
      seen.add(text);
      tick(4);
      const from = ([when]) => when >= at;
      assert.deepEqual(f.did.filter(from), [[at + 2, "player", animation], ...(graphic ? [[at + 2, "player", "graphic", graphic]] : []), [at + 6, MAWNIS, CLAP]], text);
      assert.deepEqual(f.heard.filter(from), [...sounds.map((sound) => [at + 2, ...sound]), [at + 6, ...CLAP_SOUND]], text);
    }
    leave(f);
  }
  assert.equal(seen.size, 6);
});

test("the show's music ends with his thanks, whatever ends them", (t) => {
  const thanks = () => {
    const f = perform(t);
    for (let number = 1; number <= 7; number++) answer(f, number);
    until("the hall", () => !f.inScene());
    heard(f);
    assert.equal(f.player.getAttribute(MUSIC_HOLD), true);
    f.mark();
    return f;
  };
  for (const [name, end] of [
    ["walking away", (f) => { send(f, { type: "move", x: EXIT[0] + 1, y: EXIT[1] }); }],
    ["a teleport", (f) => { f.player.moveTo(new core.Location(...ELSEWHERE)); f.player.getPacketSender().sendInterfaceRemoval(); }],
    ["the chat forgotten without a word", (f) => { f.player.getDialogueManager().reset(); }],
    ["another chat in its place", (f) => {
      f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Something else.")));
      assert.ok(line(f));
    }],
    ["moved with the chat still up", (f) => { f.player.moveTo(new core.Location(...ELSEWHERE)); assert.ok(line(f)); }],
  ]) {
    const f = thanks();
    end(f);
    tick(2);
    assert.notEqual(f.player.getAttribute(MUSIC_HOLD), true, name);
    assert.equal(f.songs.length, 1, name);
    leave(f);
  }
});

test("the guards' chatter: one in sixteen for each of them, every other tick, any of twelve lines", (t) => {
  const page = QuestRuntime.loadTranscripts({ core })["The Fremennik Isles"];
  const lines = page.variants["your-mission-should-you-choose-to-accept-it-performing-for-the-burgher-honour-guard-overhead-during-the-performance"].map(({ text }) => text);
  lines.push("Don't you owe me a pint of beer?", "Sigh."); // the videos' own
  assert.equal(lines.length, 12);
  const f = perform(t);
  const { random } = Math;
  let roll = () => 0.0624;
  // Only the show's own dice: the rest of the world keeps rolling.
  t.mock.method(Math, "random", () => (new Error().stack.includes("Performance.FremennikIsles.js") ? roll() : random()));
  const chatter = (from) => f.said.filter(([at, who]) => at >= from && GUARDS.includes(who));
  tick(6);
  assert.deepEqual(chatter(1), [2, 4, 6].flatMap((at) => GUARDS.map((guard) => [at, guard, lines[0]])));
  roll = () => 0.0626;
  answer(f, 1, { wait: 9 });
  answer(f, 2, { wait: 1 });
  assert.deepEqual(chatter(7), []);
  // A roll that lets the guard speak, then the one that picks the line.
  const rolls = lines.flatMap((_, index) => [0, (index + 0.5) / 12]);
  roll = () => rolls.shift();
  tick(11);
  assert.deepEqual(chatter(17).map(([, , text]) => text), lines);
});

test("another trick than he asked for ends it: his shout, the dark, the hall, and nothing gained", (t) => {
  const f = perform(t);
  answer(f, 1);
  const [, text] = answer(f, 2, { wrong: true });
  const [, , trick] = f.did.at(-1);
  assert.notEqual(trick, TRICKS[text][1]);
  const at = f.now();
  assert.deepEqual(by(f, MAWNIS).at(-1), [at, USELESS]);
  until("the hall", () => !f.inScene());
  assert.deepEqual(f.said.filter(([when]) => when > at), [], "nobody says a word more, though a plan was due");
  assert.deepEqual(f.did.at(-1), [at + 2, "player", core.Animation.DEFAULT_RESET_ANIMATION.getId()], "the trick is cut short");
  assert.deepEqual(f.log.filter((entry) => entry[0] >= at).map(([when, ...what]) => [when - at, ...what]), [
    [0, "panel off"], [2, "fade out"], [6, "minimap on"], [6, "camera back"], [6, "fade in"],
  ]);
  assert.deepEqual(f.at(), EXIT);
  tick(12);
  assertFree(f, "after the failure");
  assert.equal(line(f), null, "he says no more");
  assert.equal(f.did.filter(([, who]) => who === MAWNIS).length, 1, "nor claps");
  assert.deepEqual([quest.getStage(f.player), count(f)], [JESTER, 0]);

  greet(f);
  assert.equal(heard(f)[2], "Errr, hello. I'm an unemployed jester looking for work.", "from the start");
  fade(f);
  assert.equal(heard(f)[2], "Well, new Jester! This had better be good.");
});

test("no answer for ten ticks fails, on any order; the tick before is in time", (t) => {
  const idle = perform(t);
  until("his shout", () => by(idle, MAWNIS).at(-1)[1] === USELESS);
  assert.equal(by(idle, MAWNIS).at(-1)[0], 10);

  const late = perform(t);
  for (let number = 1; number <= 6; number++) answer(late, number, { wait: 9 });
  assert.equal(orders(late).length, 6);
  until("his shout", () => by(late, MAWNIS).at(-1)[1] === USELESS);
  assert.equal(by(late, MAWNIS).at(-1)[0], 106, "ten ticks after the seventh");
  tick(12);
  assertFree(late, "after the failure");
  assert.deepEqual([quest.getStage(late.player), count(late)], [JESTER, 0]);
});

test("a bow is never what he asked for", (t) => {
  const f = perform(t);
  tick(2);
  press(f, BOW);
  assert.deepEqual(by(f, MAWNIS).at(-1), [2, USELESS]);
  assert.deepEqual(f.did, [], "and has no animation");
});

test("the panel does nothing before the first order, after an answer, or out of the show", (t) => {
  const f = enter(t);
  until("the copy", f.inScene);
  for (const npc of actors(f)) listen(t, f, npc, npc.getId());
  readAll(f, 6);
  until("the panel", () => f.mounted.has(SIDE_MODAL));
  f.did.length = 0;
  press(f, BOW);
  assert.deepEqual(f.did, []);
  const [, text] = answer(f, 1);
  press(f, otherThan(text));
  tick(3);
  press(f, BOW);
  until("the second order", () => orders(f).length === 2);
  assert.equal(by(f, MAWNIS).some(([, said]) => said === USELESS), false);
  assert.equal(f.did.filter(([, who, what]) => who === "player" && what !== "graphic").length, 1);

  const outside = actor(t, { at: ELSEWHERE });
  press(outside, 9);
  assert.deepEqual([outside.did, outside.said], [[], []]);
});

test("an encore before the report to Slug: his other words, and the quest stays where it is", (t) => {
  const f = perform(t);
  for (let number = 1; number <= 7; number++) answer(f, number);
  until("the hall", () => !f.inScene());
  readAll(f, 2);
  tick(4);
  greet(f);
  fade(f);
  assert.deepEqual([heard(f)[2], ...readAll(f, 2).slice(1).map(([, , text]) => text)], ["Aha! An encore?", "Every good performance deserves a reprise."]);
  begin(t, f);
  for (let number = 1; number <= 7; number++) answer(f, number);
  assert.deepEqual([quest.getStage(f.player), count(f)], [PERFORMED, 2]);
});

test("the second mission: his words before and after a good show, its own plans, and what Slug waits for", (t) => {
  const f = enter(t, { stage: BEARD_PAID, attributes: { [PERFORMANCES]: 1, [MISSION2]: 1 } });
  assert.equal(heard(f)[2], "Ah, back again. I hope you've got a new act.", "his first words of this mission, though they have performed before");
  begin(t, f);
  for (let number = 1; number <= 6; number++) answer(f, number);
  assert.deepEqual(by(f, FRIDLEIF)[0], [5, "So what do you think of the Burgher's Champion?"]);
  assert.deepEqual(by(f, THAKKRAD)[0], [14, "He seems honourable and courageous to me."]);
  assert.equal(Number(f.player.getAttribute(MISSION2)) & 2, 0);
  answer(f, 7);
  assert.equal(Number(f.player.getAttribute(MISSION2)) & 2, 2);
  assert.equal(quest.getStage(f.player), BEARD_PAID);
  until("the hall", () => !f.inScene());
  readAll(f, 2);
  tick(4);
  greet(f);
  fade(f);
  assert.equal(heard(f)[2], "When you said you had a new act you were lying weren't you?");
});

test("Escape and clicks on the hall leave the panel up, and the show goes on", (t) => {
  const f = perform(t);
  const open = () => f.player.getPacketSender().isSubInterfaceOpen(PANEL);
  assert.equal(open(), true);
  assert.equal(f.player.getPacketSender().hasInterruptibleInterface(), false, "nothing a click would close: the client closes a modal by itself");
  const { x, y } = { x: f.player.getLocation().getX(), y: f.player.getLocation().getY() };
  for (const packet of [{ type: "interface_close" }, { type: "move", x: x + 1, y }, { type: "object_option", id: 21340, x: x + 5, y, option: 1 }]) {
    send(f, packet);
    tick();
    assert.equal(open(), true, packet.type);
    assert.deepEqual(f.at(), THRONE, packet.type);
  }
  answer(f, 1, { wait: 4 });
  answer(f, 2);
  assert.equal(by(f, MAWNIS).some(([, text]) => text === USELESS), false);
});

test("a weapon put on as the hall fades: too late", (t) => {
  const f = talk(t);
  f.player.getInventory().add(new core.Item(1277, 1));
  fade(f);
  tick();
  send(f, { type: "inventory_action", slot: 0, itemId: 1277, widgetId: INVENTORY << 16, option: "Wield", quantity: 1 });
  until("the copy", f.inScene);
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.isValid?.() ?? false, false);
});

test("full hands: he asks for them empty, and there is no show", (t) => {
  for (const [name, options, lines] of [
    ["first mission", {}, 7],
    ["second mission", { stage: BEARD_PAID, attributes: { [PERFORMANCES]: 1, [MISSION2]: 1 } }, 0],
  ]) {
    const f = talk(t, { ...options, weapon: true });
    f.log.length = 0;
    readAll(f, lines);
    until("the box", () => line(f));
    assert.equal(line(f).constructor.name, "StatementDialogue", name);
    assert.equal(line(f).text, "You will need to empty your hands of items before performing your tricks.", name);
    read(f);
    tick(10);
    assert.deepEqual([f.log, f.at(), line(f)], [[], HALL, null], name);
    leave(f);
  }
});

test("no costume, or no mission from Slug: his usual words and no show", (t) => {
  for (const [name, options] of [
    ["no hat", { costume: [undefined, ...COSTUME.slice(1)] }],
    ["second mission not given yet", { stage: BEARD_PAID, attributes: { [PERFORMANCES]: 1 } }],
  ]) {
    const f = talk(t, options);
    f.log.length = 0;
    for (let i = 0; i < 40; i++) {
      if (line(f)) f.player.getDialogueManager().advance();
      tick();
    }
    assert.deepEqual([f.log, f.at()], [[], HALL], name);
    leave(f);
  }
});

const STRETCHES = [
  ["before the copy", (t) => { const f = enter(t); tick(2); return f; }, HALL],
  ["over his first words", (t) => { const f = enter(t); heard(f); return f; }],
  ["during the show", (t) => { const f = perform(t); answer(f, 1); tick(3); return f; }],
  ["after a wrong answer", (t) => { const f = perform(t); tick(2); press(f, BOW); tick(3); assert.equal(f.inScene(), true); return f; }],
  ["after the seventh right one", (t) => { const f = perform(t); for (let n = 1; n <= 7; n++) answer(f, n); tick(3); assert.equal(f.inScene(), true); return f; }, EXIT, PERFORMED],
  ["over his thanks", (t) => { const f = perform(t); for (let n = 1; n <= 7; n++) answer(f, n); until("the hall", () => !f.inScene()); heard(f); return f; }, EXIT, PERFORMED],
  ["in the dark hall after it", (t) => { const f = perform(t); for (let n = 1; n <= 7; n++) answer(f, n); tick(6); assert.equal(f.inScene(), false); return f; }, EXIT, PERFORMED],
];

test("a logout at any point leaves the player in the hall, with what they had earned", (t) => {
  for (const [name, get, spot = EXIT, stage = JESTER] of STRETCHES) {
    const f = get(t);
    leave(f);
    const { player } = f;
    const at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
    assert.deepEqual(at(), spot, name);
    assert.equal(player.getPrivateArea(), null, name);
    tick(12);
    assert.deepEqual([at(), quest.getStage(player), count(f)], [spot, stage, stage === PERFORMED ? 1 : 0], `${name}: and nothing more happens`);
    assert.deepEqual(actors(f).map((npc) => npc.getId()), [], name);
  }
});

test("moved away on any tick, the player stays where they were put and gets everything back", (t) => {
  for (const [name, get, , stage = JESTER] of STRETCHES) for (let ticks = 0; ticks < 5; ticks++) {
    const f = get(t);
    tick(ticks);
    f.player.moveTo(new core.Location(...ELSEWHERE));
    tick(12);
    assert.deepEqual(f.at(), ELSEWHERE, `${name} +${ticks}`);
    f.player.getDialogueManager().reset();
    assertFree(f, `${name} +${ticks}`);
    assert.equal(quest.getStage(f.player), stage, `${name} +${ticks}`);
    leave(f);
  }
});

test("killed before the copy opens: no scene, and the controls come back", (t) => {
  const f = enter(t);
  f.player.setHitpoints(0);
  tick(5);
  assert.equal(f.inScene(), false);
  assert.equal(f.mounted.has(FADE), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a server stopped during the show brings the player back to the hall", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = perform(t);
  answer(f, 1);
  const save = PlayerSave.fromPlayer(f.player);
  const spot = f.player.getLocation();
  const back = actor(t, { at: [spot.getX(), spot.getY(), spot.getZ()] });
  save.applyToPlayer(back.player);
  PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  tick(2);
  assert.deepEqual(back.at(), EXIT);
  assert.deepEqual([quest.getStage(back.player), count(back)], [JESTER, 0]);
  assertFree(back, "signed in again");
});

test("a chatbox closed by something else doesn't strand the talk", (t) => {
  const f = enter(t);
  heard(f);
  for (const npc of actors(f)) listen(t, f, npc, npc.getId());
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getDialogueManager().reset();
  until("the first order", () => orders(f).length > 0, 6);
});

test("a show left half way leaves nothing behind for the next", (t) => {
  const f = perform(t);
  tick(6);
  f.player.moveTo(new core.Location(...HALL));
  tick(3);
  assertFree(f, "out");
  greet(f);
  fade(f);
  begin(t, f);
  for (let number = 1; number <= 6; number++) answer(f, number);
  assert.deepEqual(orders(f).map(([at]) => at), [0, 16, 32, 48, 64, 80]);
  assert.equal(by(f, FRIDLEIF).length + by(f, THAKKRAD).length, 9);
  assert.equal(by(f, MAWNIS).length, 6, "no shout from the first show's clock");
});

test("two jesters at once, each with their own show", (t) => {
  const one = perform(t), two = perform(t);
  tick(2);
  press(one, BOW);
  tick(1);
  assert.equal(by(two, MAWNIS).some(([, text]) => text === USELESS), false);
  answer(two, 1, { wait: 4 });
  until("one is out", () => !one.inScene());
  assert.equal(two.inScene(), true);
});

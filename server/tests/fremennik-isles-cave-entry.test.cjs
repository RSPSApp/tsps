// Run after `yarn build`: node --test tests/fremennik-isles-cave-entry.test.cjs
//
// The Fremennik Isles, the militia's scene behind the eastern cave mouth and the battle in the cave (#6715 item 7). Real engine:
// every plugin loaded, the real map and NPC definitions, real object clicks (ObjectActionPacketListener), real "Click here to
// continue" and World.process() ticks. Only the network is stubbed. Sources and timings:
// plugins/quests/fremennikisles/CaveEntry.FremennikIsles.js.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const EAST_CAVE = [21584, 2401, 3889];
const OUTSIDE = [2401, 3888, 0], LANDING = [2394, 10300, 1], AFTER_CHARGE = [2393, 10295, 1];
const BORK = 5827, SCENE_GUARDS = [2981, 2982], CAVE_GUARD = 1892, TROLLS = [5823, 5824, 5825, 5826];
const KILLS = "quest.the_fremennik_isles.troll-kills";
const FRIS_QUEST = 3311;
const FRIS_TASK = 3312;
const SEEN = "quest.the_fremennik_isles.cave-scene";
const CHAMPION = 18, TEN_TROLLS = 19, COMPLETE = 340;
const FADE = (161 << 16) | 1, MINIMAP = 6719, CUTSCENE_STATUS = 542, INVENTORY_TAB = (161 << 16) | 79, INVENTORY = 149;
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
  for (const at of [[2401, 3888], [2394, 10300], [2394, 10280]]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_fremennik_isles");
  assert.ok(quest, "The Fremennik Isles is registered");
});
after(() => PM.emitServerShutdown({}));

function actor(t, { stage = CHAMPION, kills = 0, at = OUTSIDE, attributes = {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`caveentry${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  for (const [name, value] of Object.entries(attributes)) player.setAttribute(name, value);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  quest.setStage(player, stage);
  player.setAttribute(KILLS, kills);

  // `log`: everything the client is told that the scene is made of, as [tick since the last mark, what, ...].
  const f = { player, log: [], songs: [], start: 0, mounted: new Set([INVENTORY_TAB]) }; // the login's gameframe, which sends raw packets
  const note = (...entry) => f.log.push([f.now(), ...entry]);
  const sender = player.getPacketSender();
  const spy = (name, record) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { record(...args); return real(...args); });
  };
  spy("mountSubInterface", (target, group, type, options) => {
    f.mounted.add(target);
    if (target === FADE) note(options.postScripts[0].args[1] === 255 ? "fade out" : "fade in");
  });
  spy("closeSubInterface", (target) => {
    f.mounted.delete(target);
    if (target === FADE) note("black off");
  });
  spy("sendTabInterface", (_slot, group) => { if (group === INVENTORY) f.mounted.add(INVENTORY_TAB); });
  spy("sendVarbit", (id, value) => {
    if (id === FRIS_QUEST) f.wire = value;
    if (id === FRIS_TASK) f.trolls = value;
    if (id === MINIMAP) note(value ? "minimap off" : "minimap on");
    if (id === CUTSCENE_STATUS) note(value ? "cutscene on" : "cutscene off");
  });
  spy("sendCameraMoveTo", (x, y, height, rates) => note("camera", ...f.source(x, y), height, rates.rate, rates.rate2));
  spy("sendCameraReset", () => note("camera back"));
  // What the session starts for the area the player is in, once nothing holds it back.
  const startTrack = session.startAreaTrack.bind(session);
  t.mock.method(session, "startAreaTrack", (...args) => { f.songs.push([core.World.getProcessCycle(), args[1]]); return startTrack(...args); });
  f.now = () => core.World.getProcessCycle() - f.start;
  f.mark = () => { f.start = core.World.getProcessCycle(); f.log.length = 0; };
  f.source = (x, y) => {
    const area = player.getPrivateArea();
    if (!area?.toSource) return [x, y];
    const tile = area.toSource(new core.Location(x, y, 1));
    return [tile.getX(), tile.getY()];
  };
  f.at = () => [...f.source(player.getLocation().getX(), player.getLocation().getY()), player.getLocation().getZ()];
  f.inScene = () => /Ice Troll Caves scene/.test(player.getPrivateArea()?.getName?.() ?? "");
  t.after(() => {
    if (player.isRegistered()) leave(f);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    tick(2);
  });
  return f;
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
function click(f, [id, x, y], option = 1) {
  new ObjectActionPacketListener().executeAction(f.player, id, x, y, option);
}

/** The cave mouth clicked: `mark` is the click's own tick, which fades the screen out. */
function enter(t, options) {
  const f = actor(t, options);
  click(f, EAST_CAVE);
  until("the fade out", () => f.log.length > 0);
  f.start += f.log[0][0];
  for (const entry of f.log) entry[0] = 0;
  return f;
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
const readAll = (f, count) => Array.from({ length: count }, () => read(f));
/** Reads up to the scene's stretch: the player's own line, the militia's, the greeting's, the orders. */
function readTo(f, stretch) {
  readAll(f, { waiting: 1, runIn: 4, orders: 9, answers: 18, charge: 19 }[stretch]);
  return f;
}
/** The scene's own: a login gives the player other quests' NPCs too. */
const actors = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && [BORK, ...SCENE_GUARDS].includes(npc.getId()));
const where = (f, npc) => f.source(npc.getLocation().getX(), npc.getLocation().getY());
const tracksAt = ([x, y, z]) => core.Music.tracksAt(x, y, z);
const facing = (f) => {
  const at = f.player.getPositionToFace();
  return at && f.source(at.getX(), at.getY());
};
/** The player has everything back: the screen, the minimap, the side tabs and their feet. */
function assertFree(f, message) {
  assert.equal(f.inScene(), false, message);
  assert.equal(f.mounted.has(FADE), false, `${message}: the black is gone`);
  assert.equal(f.mounted.has(INVENTORY_TAB), true, `${message}: the side tabs are back`);
  assert.equal(f.log.filter((entry) => /minimap/.test(entry[1])).at(-1)?.[1] ?? "minimap on", "minimap on", message);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${message}: free to walk`);
  assert.equal(f.player.isUntargetable(), false, message);
  assert.notEqual(f.player.getAttribute("music:hold"), true, `${message}: the music follows them again`);
  assert.notEqual(f.log.filter(([, what]) => /cutscene/.test(what)).at(-1)?.[1], "cutscene on", message);
  assert.deepEqual(actors(f).map((npc) => npc.getId()), [], message);
}

test("before the oaths the eastern cave refuses, as before", (t) => {
  const f = actor(t, { stage: CHAMPION - 1 });
  click(f, EAST_CAVE);
  tick(6);
  assert.deepEqual(f.at(), OUTSIDE);
  assert.equal(f.inScene(), false);
  assert.deepEqual(f.log, []);
});

test("the scene plays on the recording's ticks, from the click to the real cave", (t) => {
  const f = enter(t);
  const { log } = f;
  const since = (from) => log.splice(0).map(([at, ...what]) => [at - from, ...what]);

  assert.equal(heard(f)[0], 5, "the player's line, over black");
  assert.deepEqual(since(0), [[0, "fade out"], [3, "minimap off"], [3, "cutscene on"], [3, "camera", 2386, 10292, 550, 232, 100]]);
  assert.equal(f.mounted.has(INVENTORY_TAB), false, "no side tabs");
  assert.equal(f.trolls, 10, "ten trolls to kill from here (rsprox 970784 t7303)");
  read(f);

  const lost = f.end;
  assert.equal(heard(f)[0] - lost, 4, "Bork speaks");
  assert.deepEqual(since(lost), [[2, "fade in"]]);
  readAll(f, 3);

  const waited = f.end;
  assert.deepEqual(f.at(), [2393, 10299, 0], "still behind the militia");
  tick();
  assert.deepEqual(f.at(), [2393, 10299, 0]);
  assert.equal(heard(f)[0] - waited, 2, "Bork greets the player");
  assert.deepEqual(f.at(), [2394, 10297, 0], "who runs into the middle of it on the same tick");
  readAll(f, 5);

  const greeted = f.end;
  assert.equal(heard(f)[0] - greeted, 2);
  assert.deepEqual(since(greeted).filter(([, what]) => what === "camera"), [[2, "camera", 2390, 10292, 450, 2, 0]], "the camera glides closer");
  readAll(f, 9);

  const ready = f.end;
  assert.equal(heard(f)[0] - ready, 2, "Warriors, advance!");
  assert.equal(f.wire, undefined, "no new value before the charge");
  read(f);

  const advance = f.end;
  until("the real cave", () => !f.inScene());
  assert.deepEqual(f.at(), AFTER_CHARGE);
  assert.equal(f.wire, 310, "live's value for the fight");
  tick(6);
  assert.deepEqual(since(advance), [
    [0, "camera", 2394, 10292, 300, 4, 4], [2, "fade out"], [4, "minimap on"], [4, "cutscene off"], [4, "camera back"],
    [7, "fade in"], [10, "black off"],
  ]);
  const [outside, cave, ...more] = f.songs;
  assert.deepEqual([tracksAt(OUTSIDE).includes(outside[1]), tracksAt(AFTER_CHARGE).includes(cave[1]), more], [true, true, []], "two songs in all");
  assert.equal(cave[0] - f.start - advance, 7, "the cave's comes with the picture");
  assertFree(f, "after the charge");
});

test("the words and the heads that say them", (t) => {
  const f = enter(t);
  const said = readAll(f, 19).map(([, ...rest]) => rest);
  const [guard] = SCENE_GUARDS;
  assert.deepEqual(said.map(([who]) => who), [
    "player",
    "Bork Sigmundson", "Honour guard", "Bork Sigmundson",
    "Bork Sigmundson", "player", "Bork Sigmundson", "player", "Honour guard",
    "Honour guard", "Honour guard", "player", "Bork Sigmundson", "player", "Bork Sigmundson", "Bork Sigmundson", "Bork Sigmundson", "player",
    "player",
  ]);
  assert.deepEqual([...new Set(said.filter(([who]) => who === "Honour guard").map(([, , head]) => head))], [guard], "a scene guard's head, not the first Honour guard's");
  assert.deepEqual([...new Set(said.filter(([who]) => who === "Bork Sigmundson").map(([, , head]) => head))], [BORK]);
  assert.equal(said[0][1], "Hmm. Left, right, then left again... I'm lost. Best I head toward the sound of the fighting.");
  assert.equal(said[9][1], "Once you have helped to slay 10 trolls then you should be able to assault the Troll King.");
  assert.equal(said[18][1], "Warriors, advance!");
});

test("the militia: three guards and Bork, the player's alone, on a copy of the cave's own floor", (t) => {
  const f = readTo(enter(t), "waiting");
  assert.deepEqual(actors(f).map((npc) => [npc.getId(), ...where(f, npc)]).sort(), [
    [2981, 2392, 10296], [2981, 2393, 10295], [2982, 2396, 10296], [BORK, 2395, 10295],
  ]);
  const area = f.player.getPrivateArea();
  assert.equal(area.getChunk(0, 6, 6).sourcePlane, 1);
  for (const plane of [1, 2, 3]) assert.equal(area.getChunk(plane, 6, 6) ?? null, null, "neither the upper cliffs nor the exit's light");
  for (const npc of actors(f)) assert.equal(npc.getLocation().getZ(), 0, "they stand on it");
  const other = actor(t);
  tick(2);
  assert.equal(other.player.getLocalNpcs().some((npc) => npc.getOwner?.() === f.player), false);
});

test("once with the militia, the player turns to whoever speaks", (t) => {
  const f = readTo(enter(t), "runIn");
  assert.equal(heard(f)[1], "Bork Sigmundson");
  assert.deepEqual(facing(f), [2395, 10295]);
  readAll(f, 4);
  assert.equal(heard(f)[1], "Honour guard");
  assert.deepEqual(facing(f), [2392, 10296]);
});

test("the answers and the charge: shouts over their heads, and everyone's steps", (t) => {
  const f = enter(t);
  readAll(f, 17);
  heard(f);
  const shouts = [];
  for (const npc of actors(f)) {
    const say = npc.forceChat.bind(npc);
    t.mock.method(npc, "forceChat", (text) => { shouts.push([f.now(), npc.getId(), ...where(f, npc), text]); return say(text); });
  }
  read(f);
  const ready = f.end;
  heard(f);
  assert.deepEqual(shouts.splice(0), [[ready, 2981, 2393, 10295, "Aye Champion!."], [ready, BORK, 2395, 10295, "Aye sir!"]]);
  const cast = actors(f).sort((a, b) => where(f, a)[0] - where(f, b)[0]);
  read(f);
  const steps = [];
  for (let i = 0; i < 4; i++) {
    tick();
    steps.push([f.at().slice(0, 2), ...cast.map((npc) => where(f, npc))]);
  }
  assert.deepEqual(shouts, [[f.end, BORK, 2395, 10295, "Charge!"]]);
  // The player, then west to east: the guard who speaks, the one who answered, Bork, the third guard.
  assert.deepEqual(steps, [
    [[2394, 10295], [2392, 10295], [2393, 10294], [2395, 10295], [2396, 10295]],
    [[2394, 10294], [2392, 10294], [2393, 10295], [2396, 10295], [2396, 10294]],
    [[2394, 10294], [2392, 10293], [2393, 10295], [2396, 10295], [2396, 10293]],
    [[2394, 10294], [2392, 10292], [2393, 10295], [2395, 10295], [2396, 10292]],
  ]);
  tick();
  assert.deepEqual(actors(f).map((npc) => npc.getId()), [], "gone with the scene");
});

// The capital mid-sentence is the video's ("I knew He wouldn't let us down!").
test("a woman is announced as one", (t) => {
  const f = actor(t);
  f.player.getAppearance().setLook(0, 1);
  assert.equal(f.player.getAppearance().isMale(), false);
  click(f, EAST_CAVE);
  assert.match(readAll(f, 5)[4][2], /^Sir, Champion \S+ has arrived! I knew She wouldn't let us down!$/);
});

test("once seen, or with a troll killed, or the quest further on, the cave mouth leads straight in", (t) => {
  const first = readTo(enter(t), "charge");
  until("the real cave", () => !first.inScene());
  tick(2);
  assert.equal(first.player.getAttribute(SEEN), 1);
  for (const [name, options] of [
    ["seen", { attributes: { [SEEN]: 1 } }],
    ["a troll killed", { kills: 1 }],
    ["ten trolls", { stage: TEN_TROLLS, kills: 10 }],
  ]) {
    const f = actor(t, options);
    click(f, EAST_CAVE);
    until(name, () => f.at()[2] === 1, 4);
    assert.deepEqual(f.at(), LANDING, name);
    assert.deepEqual(f.log, [], `${name}: no fade, no scene`);
  }
});

test("once the quest is complete the caved-in cave mouth refuses entry (rsprox 3026 t1595)", (t) => {
  const f = actor(t, { stage: COMPLETE, kills: 10 });
  const sender = f.player.getPacketSender();
  const messages = [];
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  click(f, EAST_CAVE);
  tick(4);
  assert.deepEqual(f.at(), OUTSIDE, "still outside");
  assert.equal(f.inScene(), false);
  assert.deepEqual(f.log, [], "no fade, no scene");
  assert.ok(messages.includes("The caves appear to have caved in after your great troll battle. You cannot get in!"), messages.join(" / "));
});

test("once the quest is complete the western trapdoor leads into the caves (rsprox 3026 t1682-t1690)", (t) => {
  core.RegionManager.loadMapFiles(2316, 3894);
  const f = actor(t, { stage: COMPLETE, kills: 10, at: [2316, 3894, 0] });
  const sender = f.player.getPacketSender();
  const messages = [], sounds = [];
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  t.mock.method(sender, "sendSoundEffect", (...args) => { sounds.push(args); return sender; });
  click(f, [21585, 2316, 3894]);
  tick(4);
  assert.deepEqual(f.at(), [2420, 10279, 1]);
  assert.equal(f.inScene(), false);
  assert.ok(messages.includes("You climb down some crudely-hewn steps."), messages.join(" / "));
  assert.deepEqual(sounds.filter((args) => args[0] === 860), [[860, 1, 0, 0]]);
});

test("no travel route goes through the caved-in mouth, and the western entrance stays", () => {
  const rows = Object.values(require("../plugins/agent/data/transports.json").transports).flat();
  assert.deepEqual(rows.filter((row) => row[3] === 21584), [], "a completed player is refused at 21584, so nothing may path through it");
  assert.ok(rows.some((row) => row[3] === 21585), "the western entrance is still routable");
});

test("having seen it is saved, and so is the way out of a scene the server stopped in", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const reload = (from) => {
    const save = PlayerSave.fromPlayer(from.player);
    const back = actor(t, { at: [from.player.getLocation().getX(), from.player.getLocation().getY(), from.player.getLocation().getZ()] });
    save.applyToPlayer(back.player);
    PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    tick(2);
    return back;
  };
  const f = readTo(enter(t), "orders");
  assert.equal(Number(f.player.getAttribute(SEEN) ?? 0), 0, "not before it is over");
  const stopped = reload(f);
  assert.deepEqual(stopped.at(), OUTSIDE, "saved in the copy, back at the cave mouth");
  assert.equal(Number(stopped.player.getAttribute(SEEN) ?? 0), 0);
  readAll(f, 10);
  until("the real cave", () => !f.inScene());
  const arrived = reload(f);
  assert.equal(Number(arrived.player.getAttribute(SEEN)), 1);
  assert.deepEqual(arrived.at(), AFTER_CHARGE, "saved in the black after the scene: in the cave");
  assertFree(arrived, "signed in again");
});

test("a logout at any point of the scene leaves the player outside, and it plays again", (t) => {
  for (const [name, at] of [
    ["before the copy", (f) => f],
    ["over the first line", (f) => { heard(f); return f; }],
    ["on the run in", (f) => { readTo(f, "runIn"); until("the run", () => f.at()[1] < 10299); return f; }],
    ["during the orders", (f) => { readTo(f, "orders"); heard(f); return f; }],
    ["on the charge", (f) => { readTo(f, "charge"); tick(2); return f; }],
    ["in the black after it", (f) => { readTo(f, "charge"); tick(4); assert.equal(f.inScene(), true); return f; }],
  ]) {
    const f = at(enter(t));
    leave(f);
    const { player } = f;
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], OUTSIDE, name);
    assert.equal(player.getPrivateArea(), null, name);
    assert.equal(Number(player.getAttribute(SEEN) ?? 0), 0, `${name}: not seen yet`);
    tick(8);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], OUTSIDE.slice(0, 2), `${name}: nothing moves them later`);
    assert.deepEqual(actors(f).map((npc) => npc.getId()), [], name);
  }
});

test("killed or moved away before the copy opens: no scene, and the controls come back", (t) => {
  const moved = enter(t);
  moved.player.moveTo(new core.Location(2410, 3880, 0));
  tick(8);
  assert.deepEqual(moved.at(), [2410, 3880, 0]);
  assertFree(moved, "teleported away");

  const killed = enter(t);
  killed.player.setHitpoints(0);
  tick(4);
  assert.equal(killed.inScene(), false);
  assert.equal(killed.mounted.has(FADE), false);
});

test("a second click while the screen fades starts nothing more", (t) => {
  const f = enter(t);
  click(f, EAST_CAVE);
  until("the copy", f.inScene);
  assert.deepEqual(f.log.filter(([, what]) => what === "fade out").length, 1);
  assert.equal(heard(f)[1], "player");
});

test("a chatbox closed by something else doesn't strand the scene", (t) => {
  const f = enter(t);
  for (let i = 0; i < 5; i++) {
    heard(f);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().reset();
    tick();
  }
  until("the real cave", () => !f.inScene());
  tick(6);
  assert.deepEqual(f.at(), AFTER_CHARGE);
  assertFree(f, "after the charge");
});

test("moved out of the scene by a game master, the player gets everything back", (t) => {
  const f = readTo(enter(t), "orders");
  heard(f);
  f.player.moveTo(new core.Location(2410, 3880, 0));
  tick(4);
  assert.deepEqual(f.at(), [2410, 3880, 0]);
  assertFree(f, "moved out");
  assert.equal(Number(f.player.getAttribute(SEEN) ?? 0), 0, "and has not seen it through");
});

test("moved out on any tick round the run-in and the charge, the player stays where they were put", (t) => {
  for (const stretch of ["runIn", "charge"]) for (let ticks = 0; ticks < 9; ticks++) {
    const f = readTo(enter(t), stretch);
    tick(ticks);
    f.player.moveTo(new core.Location(2410, 3880, 0));
    tick(8);
    assert.deepEqual(f.at(), [2410, 3880, 0], `${stretch} +${ticks}`);
    assertFree(f, `${stretch} +${ticks}`);
    leave(f);
  }
});

const npcsOf = (id) => [...core.World.getNpcs()].filter((npc) => npc?.getId() === id);
/** Every spawn of the battle's own data in the northern cave, as the world loads them; or of some of its `ids` alone. */
function battle(t, ids = [CAVE_GUARD, BORK, ...TROLLS]) {
  const spawns = require("../data/definitions/npc-spawns.json").filter(({ id, level }) => level === 1 && ids.includes(id));
  for (const { id, x, y } of spawns) core.World.getAddNPCQueue().push(core.NPC.create(id, new core.Location(x, y, 1)));
  t.after(() => {
    // One that fell comes back on its own timer, whatever became of the test: outlast the longest, or it turns up in the next.
    const longest = Math.max(...ids.map((id) => core.NpcDefinition.forId(id).getRespawn()));
    for (let i = 0; i < longest + 10; i++) {
      for (const npc of core.World.getNpcs()) if (npc && ids.includes(npc.getId())) core.World.getRemoveNPCQueue().push(npc);
      tick();
    }
    assert.deepEqual(ids.flatMap(npcsOf), []);
  });
  tick(2);
}

test("the cave holds the recording's trolls once each", () => {
  const count = {};
  for (const { id, level } of require("../data/definitions/npc-spawns.json")) if (level === 1 && TROLLS.includes(id)) count[id] = (count[id] ?? 0) + 1;
  // 3026 saw 3 runts, 5 males, 6 females and 3 grunts; the seventh female stands alone in the east (2420, 10274).
  assert.deepEqual(count, { 5823: 3, 5824: 5, 5825: 7, 5826: 3 });
});

test("the militia and the frenzied trolls fight: guards hit up to 11 and Bork watches", (t) => {
  battle(t);
  const f = actor(t, { stage: TEN_TROLLS, kills: 3 });
  click(f, EAST_CAVE);
  until("the cave", () => f.at()[2] === 1);
  // Beside the line, where every fighter is in view; no troll may take them.
  f.player.moveTo(new core.Location(2393, 10291, 1));
  f.player.setUntargetable(true);

  const guards = [], by = new Map(TROLLS.map((id) => [id, 0]));
  const queue = core.CombatFactory.addPendingHit;
  t.mock.method(core.CombatFactory, "addPendingHit", function (hit) {
    const from = hit.getAttacker().getId?.(), on = hit.getTarget();
    if (from === CAVE_GUARD) {
      assert.ok(TROLLS.includes(on.getId()));
      guards.push(hit.getTotalDamage());
    } else if (by.has(from)) {
      assert.equal(on.getId?.(), CAVE_GUARD);
      by.set(from, Math.max(by.get(from), hit.getTotalDamage()));
    }
    return queue.apply(this, arguments);
  });
  const [bork] = npcsOf(BORK);
  until("a guard's best hit, and hits from the runts and the females behind them", () => {
    assert.equal(bork.getCombat().getTarget(), null);
    return Math.max(...guards) >= 11 && by.get(5823) > 1 && by.get(5825) > 1;
  }, 6000);
  assert.equal(Math.max(...guards), 11);
  assert.equal(f.player.getAttribute(KILLS), 3, "the guards' kills are not the player's");
});

test("a dead runt or female is back nine ticks after it goes, a guard four", (t) => {
  for (const [id, ticks] of [[5823, 9], [5825, 9], [CAVE_GUARD, 4]]) {
    battle(t, [id]); // alone, so that no other one falls meanwhile
    const count = npcsOf(id).length, [npc] = npcsOf(id);
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED)]);
    until("it goes", () => npcsOf(id).length === count - 1);
    assert.equal(until("it is back", () => npcsOf(id).length === count), ticks, `${id}`);
  }
});

test("guards and runts look five tiles for a fight", () => {
  for (const id of [CAVE_GUARD, 5823]) assert.equal(core.NpcDefinition.forId(id).getHuntRangeFor(1), 5, `${id}`);
});

test("ringing the Jatizso warning bell is ignored, with its sound (rsprox 3027 t5180)", (t) => {
  core.RegionManager.loadMapFiles(2374, 3801);
  const f = actor(t, { stage: CHAMPION, at: [2373, 3801, 2] });
  const sender = f.player.getPacketSender();
  const messages = [], sounds = [];
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  t.mock.method(sender, "sendSoundEffect", (...args) => { sounds.push(args); return sender; });
  click(f, [21394, 2374, 3801]);
  until("the bell message", () => messages.includes("You ring the warning bell, but everyone ignores it!"), 10);
  assert.ok(messages.includes("You ring the warning bell, but everyone ignores it!"), `messages: ${messages.join(" | ")}`);
  assert.deepEqual(sounds.filter(args => args[0] === 3385), [[3385, 1, 0, 0]]);
});

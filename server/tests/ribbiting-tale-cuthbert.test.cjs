// Run after `yarn build`: node --test tests/ribbiting-tale-cuthbert.test.cjs
//
// The fight with Cuthbert, Lord of Dread in The Ribbiting Tale of a Lily Pad Labour Dispute, against four public
// rsprox.com recordings on normal worlds: 00f9e47ab3884a55b2c1fd82c66653b4 ticks 1245-1280,
// 5c233a3a07df4e2fa5e7d38ec2bddf4c 1187-1203, ebad4536d9a847b387ba6cc5a537950c 5405-5421,
// 1cd8a386473d4f2b84efdddabdd26aea 8535-8555. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");

const DUNG = { id: 52979, x: 1694, y: 2976 }, BY_DUNG = [1693, 2975, 0], FAR = [1600, 2975, 0];
const CUTHBERT = 12957, BATTLE_SONG = 29;
const STAGE_CHEST = 24, STAGE_PLANTED = 26, STAGE_DEAD = 28;
const ATTACK = 842, HIT = 844, DEATH = 843;
const ATTACK_ANIMATION = 1793, BLOCK_ANIMATION = 1794, DEATH_ANIMATION = 1795;
const BAR_NPC = 1683, BAR_CURRENT = 6099, BAR_MAXIMUM = 6100, BAR_BOSS = 12401;
const BAR_OPENS = 2376, BAR_FADES_OUT = 2889;
const WIDGET_RUN_SCRIPT = 110, EMPTY_CONTAINER = 2249, BAR_CONTAINER = (303 << 16) | 1; // cc_deleteall, hpbar_hud:container
const LOOT_TRACKER_NPC = 7191; // loottracker_register_source_npc
const MUSIC_MODE = 18, SINGLE = 2;
/** Ticks from his end to the bar's fade out, and to its values gone. */
const FADES = 4, CLEARS = 8;
let core;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1692, 2983], [1600, 2975], [3222, 3218]], { definitions: true });
  core = h.core;
  // The server's order (World.process): tasks, packets, the npcs that leave, the npcs' turns, the players' turns.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    for (const gone of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(gone);
    const npcs = cuthberts(f);
    for (const npc of npcs) npc.process();
    f.player.process();
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
    for (const npc of npcs) npc.resetUpdating();
  };
});
after(h.teardown);

const cuthberts = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === CUTHBERT && npc.getOwner?.() === f.player);
const until = (f, done, max = 200) => { for (let i = 0; i < max && !done(); i++) h.tick(f); assert.ok(done()); };
const calls = (f, name, match = () => true) => f.calls.filter((call) => call.name === name && match(...call.args));
const ticksOf = (f, name, match) => calls(f, name, match).map(({ tick }) => tick);
const sound = (f, id) => ticksOf(f, "sendSoundEffect", (sent) => sent === id);
const barOpens = (f) => ticksOf(f, "sendInterfaceScript", (id) => id === BAR_OPENS);
const barFades = (f) => ticksOf(f, "sendInterfaceScript", (id) => id === BAR_FADES_OUT);
const bar = (f) => { const s = f.player.getPacketSender(); return [s.getVarp(BAR_NPC), s.getVarbit(BAR_CURRENT), s.getVarbit(BAR_MAXIMUM), s.getVarbit(BAR_BOSS)]; };
/** The ticks and components of the packets that run 2249: opcode, u16 length, i32 script, u8 count, then u8 type and i32 value. */
const emptied = (f) => f.frames.filter(({ frame }) => frame[0] === WIDGET_RUN_SCRIPT && frame.readInt32BE(3) === EMPTY_CONTAINER)
  .map(({ tick, frame }) => { assert.deepEqual([frame[7], frame[8]], [1, 1], "one number"); return [tick, frame.readInt32BE(9)]; });
const songs = (f, from) => calls(f, "sendSong").filter(({ tick }) => tick >= from).map(({ args, tick }) => [tick, args[0]]);
const UP = [CUTHBERT, 1, 1, 1], GONE = [-1, 0, 0, 0];

/** The plushy planted and its box continued: `f.came` is his tick. */
async function fight(t, prepare = () => {}) {
  const f = h.actor(t, { stage: STAGE_CHEST, at: BY_DUNG, done: ["children_of_the_sun"], items: [core.ItemIdentifiers.PLUSHY] });
  f.player.setHitpoints(99);
  const sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceScript", "sendClientScript", "sendSong"]) { // the harness does not note these
    const send = sender[name];
    sender[name] = function (...args) { f.calls.push({ tick: f.tick, name, args }); return send.apply(this, args); };
  }
  f.frames = [];
  const session = f.player.getSession(), sendFrame = session.sendClientPacket;
  session.sendClientPacket = function (frame, ...rest) { f.frames.push({ tick: f.tick, frame: Buffer.from(frame) }); return sendFrame.call(this, frame, ...rest); };
  prepare(f);
  h.ticks(f, 3);
  f.areaSong = f.player.getSession().getCurrentMusicTrack();
  await f.connection.dispatch([{ type: "object_option", ...DUNG, clickType: 1 }]);
  until(f, () => h.shown(f), 15);
  await h.continueLine(f);
  until(f, () => cuthberts(f).length === 1, 3);
  arrived(f);
  return f;
}
function arrived(f) {
  f.came = f.tick;
  [f.cuthbert] = cuthberts(f);
  f.moves = [];
  const perform = f.cuthbert.performAnimation;
  f.cuthbert.performAnimation = function (animation) { f.moves.push([f.tick, animation.getId()]); return perform.call(this, animation); };
}
const moved = (f, id) => f.moves.filter((move) => move[1] === id).map(([tick]) => tick);
/** Attacks him until he is gone; `f.end` is the tick the stage lands. */
async function kill(f) {
  await f.connection.dispatch([{ type: "npc_option", index: f.cuthbert.getIndex(), clickType: 2 }]);
  until(f, () => h.stage(f) === STAGE_DEAD);
  f.end = f.tick;
}

// 00f9e47a tick 1245, 5c233a3a 1187, ebad4536 5405, 1cd8a386 8535.
test("his health bar comes up with him", async (t) => {
  const f = await fight(t);
  assert.deepEqual(barOpens(f), [f.came]);
  assert.deepEqual(bar(f), UP);
});

// 00f9e47a ticks 1252-1268, 1cd8a386 8541.
test("each of his attacks is heard, by its player alone, once", async (t) => {
  const f = await fight(t, ({ player }) => player.setAutoRetaliate(false)); // else the player ends it
  const other = h.actor(t, { stage: STAGE_CHEST, at: BY_DUNG });
  until(f, () => moved(f, ATTACK_ANIMATION).length >= 3, 40);
  const swings = moved(f, ATTACK_ANIMATION);
  assert.deepEqual(sound(f, ATTACK), swings);
  assert.deepEqual(swings.map((tick) => tick - swings[0]), [0, 4, 8]);
  assert.deepEqual(sound(other, ATTACK), []);
});

// The hit and the end: 00f9e47a 1269-1280, ebad4536 5410-5421, 1cd8a386 8544-8555; he dies a tick after the hit there, two in
// 5c233a3a (1191-1203), and ours does either too.
test("the hit, his death, the area's song and the bar's end, each on its tick", async (t) => {
  const f = await fight(t);
  await kill(f);
  h.ticks(f, CLEARS - 1);
  assert.deepEqual(bar(f), [CUTHBERT, 0, 1, 1], "the empty bar stays till then");
  h.ticks(f, 5);
  const from = (ticks) => ticks.map((tick) => tick - f.end);
  const hit = from(sound(f, HIT)).at(-1); // a miss before it sounds too
  assert.ok(hit === -3 || hit === -4, `hit ${hit}`);
  assert.deepEqual(from(ticksOf(f, "sendVarbit", (id, value) => id === BAR_CURRENT && value === 0)).filter((tick) => tick > f.came - f.end), [hit, CLEARS]);
  assert.deepEqual(from(sound(f, DEATH)), [-2]);
  assert.deepEqual(from(moved(f, DEATH_ANIMATION)), [-2]);
  assert.ok(moved(f, BLOCK_ANIMATION).includes(f.end + hit - 1), "he flinches at the swing");
  assert.deepEqual(songs(f, f.came), [[f.came, BATTLE_SONG], [f.end, f.areaSong]]);
  const tracked = calls(f, "sendClientScript", (id) => id === LOOT_TRACKER_NPC);
  assert.deepEqual(tracked.map(({ args, tick }) => [tick - f.end, args[1], args[3], args[4]]), [[0, CUTHBERT, 1, -1]]);
  assert.ok(tracked[0].args[2] > 0, "the kill's key");
  assert.deepEqual(from(barFades(f)), [FADES]);
  assert.deepEqual(emptied(f), [[f.end + CLEARS, BAR_CONTAINER]]); // 00f9e47a 1280, 5c233a3a 1203, ebad4536 5421, 1cd8a386 8555
  assert.deepEqual(bar(f), GONE);
});

// Nobody is credited with these kills, so onNpcDeath does not fire. Ours: no public recording shows one.
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const MAX_WAIT = 600;
const UNCREDITED = {
  "a ring of recoil": ({ player }) => player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL, 1)),
  "Vengeance": ({ player }) => player.setHasVengeance(true),
  "poison": () => {},
};
for (const [how, prepare] of Object.entries(UNCREDITED)) {
  test(`a kill by ${how} alone ends the fight`, async (t) => {
    const f = await fight(t, (g) => { g.player.setAutoRetaliate(false); prepare(g); });
    if (how === "poison") assert.equal(CombatFactory.poisonEntity(f.cuthbert, 5), true);
    until(f, () => !f.cuthbert.isRegistered() || h.stage(f) === STAGE_DEAD, MAX_WAIT);
    h.ticks(f, 1);
    assert.equal(h.stage(f), STAGE_DEAD);
    const [[end]] = songs(f, f.came + 1);
    assert.deepEqual(songs(f, f.came), [[f.came, BATTLE_SONG], [end, f.areaSong]]);
    h.ticks(f, CLEARS + 2);
    assert.deepEqual(barFades(f), [end + FADES]);
    assert.deepEqual(bar(f), GONE);
    assert.equal(cuthberts(f).length, 0);
  });
}

test("taken out of the world alive, he comes back", async (t) => {
  const f = await fight(t);
  PluginManager.removeNpc(f.cuthbert);
  h.ticks(f, 3);
  assert.equal(h.stage(f), STAGE_PLANTED);
  assert.equal(cuthberts(f).length, 1);
  assert.ok(cuthberts(f)[0] !== f.cuthbert, "another one");
  assert.deepEqual(bar(f), UP);
  arrived(f);
  await kill(f);
  h.ticks(f, CLEARS + 1);
  assert.deepEqual(bar(f), GONE);
});

test("ours: with the music on Single, the chosen song comes back", async (t) => {
  const CHOSEN = 76;
  const f = await fight(t, ({ player }) => {
    player.setAudioSetting(MUSIC_MODE, SINGLE);
    player.getSession().setCurrentMusicTrack(CHOSEN);
  });
  await kill(f);
  assert.deepEqual(songs(f, f.end), [[f.end, CHOSEN]]);
});

test("ours: out of his sight the bar goes, back in it the bar returns", async (t) => {
  const f = await fight(t);
  f.player.moveTo(new core.Location(...FAR));
  h.ticks(f, FADES + 3);
  assert.equal(barFades(f).length, 1);
  assert.deepEqual(bar(f), GONE);
  f.player.moveTo(new core.Location(...BY_DUNG));
  h.ticks(f, 2);
  assert.equal(barOpens(f).length, 2);
  assert.deepEqual(bar(f), UP);
  await kill(f);
  h.ticks(f, CLEARS + 1);
  assert.deepEqual(bar(f), GONE);
});

const LEAVE = {
  "a teleport": (f) => TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "a death": (f) => f.player.setHitpoints(0),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} mid-fight takes the bar with it`, async (t) => {
    const f = await fight(t);
    leave(f);
    until(f, () => bar(f).join() === GONE.join(), 40);
    h.ticks(f, 5);
    assert.deepEqual(bar(f), GONE);
    assert.equal(h.stage(f), STAGE_PLANTED);
  });
  test(`${how} right after his end still clears the bar`, async (t) => {
    const f = await fight(t);
    assert.deepEqual(bar(f), UP);
    await kill(f);
    leave(f);
    h.ticks(f, CLEARS + 1);
    assert.deepEqual(bar(f), GONE);
    assert.deepEqual(barFades(f), [f.end + FADES]);
  });
}

test("cancelTasks on the player leaves neither the bar nor its end behind", async (t) => {
  const f = await fight(t);
  assert.deepEqual(bar(f), UP);
  const cancel = () => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); };
  cancel();
  await kill(f);
  cancel();
  h.ticks(f, FADES);
  cancel(); // the bar's own clearing is the HUD plugin's task, keyed on the player
  h.ticks(f, 1);
  assert.deepEqual(barFades(f), [f.end + FADES]);
});

test("another boss's bar is left alone", async (t) => {
  const f = await fight(t);
  await kill(f);
  PluginManager.emitCustomEvent("boss-hud:show", { player: f.player, npcId: 13016, current: 5, maximum: 9 });
  h.ticks(f, CLEARS + 2);
  assert.deepEqual(bar(f), [13016, 5, 9, 1]);
  assert.deepEqual(barFades(f), []);
});

test("a logout mid-fight stops it; the relog brings him and his bar back, and no song at his end", async (t) => {
  const f = await fight(t);
  PluginManager.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(cuthberts(f).length, 0);
  h.ticks(f, FADES + 2);
  assert.deepEqual(bar(f), GONE);
  const opened = barOpens(f).length;
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 1);
  assert.equal(cuthberts(f).length, 1);
  arrived(f);
  assert.equal(barOpens(f).length, opened + 1);
  assert.deepEqual(bar(f), UP);
  await kill(f);
  assert.deepEqual(songs(f, f.came), []);
});

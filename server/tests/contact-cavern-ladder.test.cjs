// Run after `yarn build`: node --test tests/contact-cavern-ladder.test.cjs
//
// Contact!'s Giant Scarab fight runs in a copy of the cavern (Scenes.Contact.js). The copy keeps the cave's
// Climb-up ladder (contact_boss_ug_ladder 20286) at copy coordinates, where LocTeleports and ClimbLinks (keyed
// by real tiles) do not find it, so the quest climbs the player out itself. Real Player, PlayerSession and
// ClientConnection, the real plugins and map; the ladders are clicked with object_option packets. No client ran.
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
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const CHASM_LADDER = { id: 20287, at: [2116, 4365, 2] };
const CAVERN_LADDER = { id: 20286, at: [2297, 4297, 0] };
const CAVERN_LANDING = [2297, 4298, 0];
const CHASM_LANDING = [2116, 4364, 2];
const BOSS = 797;
let core;
let next = 1;
let initialPiles;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(CHASM_LADDER.at[0], CHASM_LADDER.at[1]);
  core.RegionManager.loadMapFiles(CAVERN_LADDER.at[0], CAVERN_LADDER.at[1]);
  PM.emitServerStartup({});
  initialPiles = [...core.World.getItems()];
});
after(() => {
  PM.emitServerShutdown({});
  assert.deepEqual(core.World.getItems(), initialPiles);
});

function actor(t, start) {
  const initial = [...core.World.getItems()];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("contactladder" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    // This harness skips the world item pass after the private area closes.
    const items = core.World.getItems();
    for (const pile of [...items]) {
      if (initial.includes(pile)) continue;
      if (!pile.isPendingRemoval()) core.ItemOnGroundManager.deregister(pile);
      items.splice(items.indexOf(pile), 1);
    }
    assert.deepEqual(items, initial);
  });
  return { player, connection };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);
/** A click from where the player stands (two ticks first, so the player is placed and the walk-to runs). */
const click = async (f, { id }, [x, y]) => { ticks(f, 2); await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]); };
const bossesNear = (player) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === BOSS && npc.getLocation().getDistance?.(player.getLocation()) < 40);

test("Contact!: the cavern's Climb-up ladder takes the player out of the fight copy to the chasm", async (t) => {
  const f = actor(t, [2116, 4366, 2]);
  const contact = quest("contact");
  contact.setStage(f.player, 100);

  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  const [x, y, z] = xyz(f.player);
  assert.notDeepEqual([x, y, z], CAVERN_LANDING, "stage 100 lands in the fight copy, not on the real cavern");
  assert.ok(x > 6400, `the player is in a copy (${x},${y},${z})`);
  assert.equal(bossesNear(f.player).length, 1, "the Giant Scarab is in the copy");

  // The copy's ladder stands one tile south of the copy's landing, as the real ladder does.
  const ladder = [x + CAVERN_LADDER.at[0] - CAVERN_LANDING[0], y + CAVERN_LADDER.at[1] - CAVERN_LANDING[1]];
  await click(f, CAVERN_LADDER, ladder);
  ticks(f, 8);
  assert.deepEqual(xyz(f.player), CHASM_LANDING, "Climb-up lands at the captured chasm landing");
  assert.equal(bossesNear(f.player).length, 0, "the copy (and its scarab) went with the climb");
  assert.equal(contact.getStage(f.player), 100, "climbing out mid-fight leaves the stage at the fight");

  // Back down: the fight copy again, without the cut scene.
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  assert.ok(xyz(f.player)[0] > 6400, "the next descent at 100 re-enters the fight copy");
});

test("Contact!: on the real map the cavern ladder stays LocTeleports'", async (t) => {
  const f = actor(t, CAVERN_LANDING);
  quest("contact").setStage(f.player, 130);
  await click(f, CAVERN_LADDER, CAVERN_LADDER.at);
  ticks(f, 8);
  assert.deepEqual(xyz(f.player), CHASM_LANDING);
});

const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const FADE_UID = (161 << 16) | 1;
const FADE_GROUP = 174;

/** Whether the fade overlay (174 on 161:1) is mounted, from the sender's own mount and close calls. */
function watchFade(t, player) {
  const sender = player.getPacketSender();
  const state = { open: false, mounts: [] };
  const mount = sender.mountSubInterface.bind(sender);
  t.mock.method(sender, "mountSubInterface", (uid, group, ...rest) => {
    const handle = mount(uid, group, ...rest);
    if (uid === FADE_UID && group === FADE_GROUP) {
      state.open = true;
      state.mounts.push(handle);
    }
    return handle;
  });
  const closeMount = sender.closeSubInterfaceMount.bind(sender);
  t.mock.method(sender, "closeSubInterfaceMount", (handle) => {
    if (state.mounts.includes(handle) && handle === state.mounts.at(-1)) state.open = false;
    return closeMount(handle);
  });
  const close = sender.closeSubInterface.bind(sender);
  t.mock.method(sender, "closeSubInterface", (uid, ...rest) => {
    if (uid === FADE_UID) state.open = false;
    return close(uid, ...rest);
  });
  return state;
}

/** A client's Continue (or a menu's first option) on whatever chatbox is open, then a tick. */
async function continueChat(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (MultiChatboxPrompt.getPending(f.player)) {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  } else if (f.player.getDialogueManager().isActive() && group >= 0) {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
  }
  tick(f);
}

test("Contact!: climbing out while \"Osman leaves the cavern.\" dims the screen does not leave it dimmed", async (t) => {
  const f = actor(t, [2116, 4366, 2]);
  const contact = quest("contact");
  contact.setStage(f.player, 100);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  const [x, y] = xyz(f.player);
  const [boss] = bossesNear(f.player);
  assert.ok(boss, "the Giant Scarab is in the copy");

  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  ticks(f, 7);
  assert.equal(contact.getStage(f.player), 110, "the kill moves contact to 110");

  const fade = watchFade(t, f.player);
  for (let i = 0; i < 60 && !fade.open; i++) await continueChat(f);
  assert.ok(fade.open, "\"Osman leaves the cavern.\" dims the screen");

  const ladder = [x + CAVERN_LADDER.at[0] - CAVERN_LANDING[0], y + CAVERN_LADDER.at[1] - CAVERN_LANDING[1]];
  await f.connection.dispatch([{ type: "object_option", id: CAVERN_LADDER.id, x: ladder[0], y: ladder[1], clickType: 1 }]);
  ticks(f, 10);
  assert.deepEqual(xyz(f.player), CHASM_LANDING, "the climb lands at the chasm");
  assert.equal(fade.open, false, "the dimmed overlay is closed on the real map");
});

test("Contact!: the fight's song reaches the client, and the cavern's again once the scarab is dead", async (t) => {
  const f = actor(t, [2116, 4366, 2]), contact = quest("contact");
  const songs = require("./helpers/song-packets.cjs")(f.player.getSession(), () => core.World.processCycle);
  const heard = () => songs.map((words) => words.replace(/^\d+ /, ""));
  contact.setStage(f.player, 90);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  songs.length = 0;
  for (let i = 0; i < 200 && contact.getStage(f.player) < 100; i++) await continueChat(f);
  assert.equal(contact.getStage(f.player), 100, "the cut scene ran into the fight");
  // rsprox 242/912011 ticks 2405, 2421 and 2538; 227/00101 ticks 8374, 8416 and 8510. Here 606 is the session's first song, so without fades.
  assert.deepEqual(heard(), ["song 606 0/0/0/0", "song 615 0/60/60/0"]);

  ticks(f, 2);
  const [boss] = bossesNear(f.player);
  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  const died = core.World.processCycle;
  ticks(f, 3);
  assert.deepEqual(heard().slice(2), ["song 606 0/60/60/0"]);
  assert.equal(songs[2].split(" ")[0], String(died + 1), "a tick after its death");
});

test("Contact!: back down to the scarab its fight has its song again, and the cavern's once it is dead", async (t) => {
  const f = actor(t, [2116, 4366, 2]), contact = quest("contact");
  const songs = require("./helpers/song-packets.cjs")(f.player.getSession(), () => core.World.processCycle);
  const heard = () => songs.map((words) => words.split(" ")[2]);
  contact.setStage(f.player, 100);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  songs.length = 0;
  ticks(f, 8);
  assert.deepEqual(heard(), ["615"]);
  const [boss] = bossesNear(f.player);
  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  ticks(f, 3);
  assert.deepEqual(heard(), ["615", "606"]);
});

async function encounter(t, stage = 100) {
  const f = actor(t, [2116, 4366, 2]);
  quest("contact").setStage(f.player, stage);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  return f;
}

test("an uncredited scarab death retires just its fight and permits a retry", async (t) => {
  const f = await encounter(t), other = await encounter(t);
  ticks(f, 60);
  const [boss] = bossesNear(f.player);
  const helpers = [...core.World.getNpcs()].filter(n => n?.getOwner() === f.player && [799, 801].includes(n.getId()));
  assert.deepEqual(helpers.map(n => n.getId()).sort(), [799, 801]);
  boss.setHitpoints(0);
  ticks(f, 10);
  assert.deepEqual(xyz(f.player), CHASM_LANDING);
  assert.equal(quest("contact").getStage(f.player), 100);
  assert.equal(bossesNear(other.player).length, 1);
  for (const n of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(n);
  assert.ok(helpers.every(n => !n.isRegistered()));
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  assert.equal(bossesNear(f.player).length, 1);
  assert.notEqual(bossesNear(f.player)[0], boss);
});

test("the credited scarab drops one private Keris for 18000 ticks in the copy", async (t) => {
  const outsider = actor(t, CHASM_LANDING);
  const f = await encounter(t), p = f.player;
  const [boss] = bossesNear(p);
  const centre = boss.getLocation().transform(1, 1);
  p.moveTo(centre.transform(4, 0));
  ticks(f, 2);
  boss.getCombat().addDamage(p, 100);
  boss.setHitpoints(0);
  ticks(f, 8);
  assert.equal(quest("contact").getStage(p), 110);
  const drops = core.ItemOnGroundManager.ownedBy(p.getUsername()).filter(item => item.getItem().getId() === 10581);
  assert.equal(drops.length, 1);
  const [pile] = drops;
  assert.ok(pile.getPosition().equals(centre));
  assert.equal(pile.getPrivateArea(), p.getPrivateArea());
  assert.equal(pile.getgoesGlobal(), false);
  const { encodeGroundItems, GROUND_ITEM_BYTES } = require("../dist/net/protocol/ClientProtocol");
  const session = p.getSession(), send = session.sendClientPacket.bind(session);
  let stack;
  t.mock.method(session, "sendClientPacket", frame => {
    const accepted = send(frame);
    if (accepted && frame[0] === encodeGroundItems(0, [])[0]) {
      for (let end = frame.length; end >= GROUND_ITEM_BYTES; end -= GROUND_ITEM_BYTES) {
        const row = frame.subarray(end - GROUND_ITEM_BYTES, end);
        if (row.readUInt16BE(4) === 10581) stack = row;
      }
    }
    return accepted;
  });
  core.ItemOnGroundManager.onRegionChange(p);
  assert.ok(stack);
  assert.equal(stack.readInt32BE(23) - stack.readInt32BE(15), 18000);
  assert.equal(stack.readInt32BE(19), 0, "no public tick");
  assert.equal(stack.readInt32BE(27), p.getIndex());
  assert.deepEqual([...stack.subarray(31, 33)], [1, 1]);
  const bystander = outsider.player;
  p.getPrivateArea().add(bystander);
  bystander.setLocation(centre.clone());
  assert.equal(bystander.getPrivateArea(), pile.getPrivateArea());
  const advance = () => {
    core.World.processCycle++;
    core.ItemOnGroundManager.process();
  };
  for (let i = pile.getTick(); i < 17999; i++) advance();
  assert.equal(pile.getTick(), 17999);
  assert.ok(core.World.getItems().includes(pile));
  for (const source of ["pickup", "telegrab"]) {
    assert.equal(core.ItemOnGroundManager.canInteract(bystander, pile, source), false);
    assert.equal(core.ItemOnGroundManager.transferToInventory(bystander, pile, source), 0);
  }
  advance();
  assert.ok(!core.World.getItems().includes(pile));
  p.getPrivateArea().remove(bystander);
});

async function postKill(t) {
  const f = await encounter(t);
  const [boss] = bossesNear(f.player);
  boss.getCombat().addDamage(f.player, 100);
  boss.setHitpoints(0);
  for (let i = 0; i < 12 && quest("contact").getStage(f.player) === 100; i++) tick(f);
  assert.equal(quest("contact").getStage(f.player), 110);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 1);
  return f;
}

// What the client writes: IF_BUTTON1 or 2 with no slot and no item, and a Continue with no child.
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const wire = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex.replace(/ /g, ""), "hex")));
const WINDOWS = {
  "All Settings": [134, "17 00740020 ffff ffff"],
  "equipment stats": [84, "17 01830001 ffff ffff"],
  "items kept on death": [4, "17 01830005 ffff ffff"],
  "the XP drops setup": [137, "19 00a00006 ffff ffff"],
};
async function osmanGoes(f) {
  for (let i = 0; i < 60 && quest("contact").getStage(f.player) === 110; i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (group === 231) await wire(f, "3e ff7f 00e70005");
    else if (group === 217) await wire(f, "3e ff7f 00d90005");
    tick(f);
  }
  assert.equal(quest("contact").getStage(f.player), 120);
}

for (const [name, [group, click]] of Object.entries(WINDOWS)) {
  for (const when of ["during the fight", "during the pause"]) {
    test(`Osman speaks by himself after the kill with ${name} opened ${when}`, async t => {
      const f = await encounter(t), p = f.player;
      const open = async () => { await wire(f, click); f.connection.processTurnPackets(); assert.equal(p.getInterfaceId(), group); };
      if (when === "during the fight") await open();
      const [boss] = bossesNear(p);
      boss.getCombat().addDamage(p, 100);
      boss.setHitpoints(0);
      for (let i = 0; i < 12 && quest("contact").getStage(p) === 100; i++) tick(f);
      assert.equal(quest("contact").getStage(p), 110);
      if (when === "during the pause") await open();
      ticks(f, 5);
      assert.equal(p.getPacketSender().getChatboxGroupId(), 231);
      await osmanGoes(f);
      await wire(f, "37"); // Escape: the window's own busy goes with it
      tick(f);
      assert.equal(p.getPacketSender().getVarbit(12393), 0);
    });
  }
}

for (const steps of [1, 6]) {
  test(`Osman speaks by himself to a player ${steps} step(s) towards the Keris`, async t => {
    const f = await postKill(t), p = f.player, start = p.getLocation().clone();
    await f.connection.dispatch([{ type: "move", worldX: start.getX() - steps, worldY: start.getY(), modifierFlags: 0, run: false }]);
    ticks(f, 5);
    assert.ok(p.getLocation().getX() < start.getX());
    assert.equal(p.getPacketSender().getChatboxGroupId(), 231);
    await osmanGoes(f);
  });
}

test("the cave scene plays with All Settings open", async t => {
  const f = actor(t, [2116, 4366, 2]), p = f.player;
  quest("contact").setStage(p, 90);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  await wire(f, WINDOWS["All Settings"][1]);
  f.connection.processTurnPackets();
  assert.equal(p.getInterfaceId(), 134);
  for (let i = 0; i < 100 && quest("contact").getStage(p) === 90; i++) await continueChat(f);
  assert.equal(quest("contact").getStage(p), 100);
  ticks(f, 2);
  assert.equal(bossesNear(p).length, 1);
  assert.equal(p.getPacketSender().getVarbit(12393), 0);
});

for (const when of ["before", "during"]) {
  test("Osman preserves a foreign fade mounted " + when + " departure", async t => {
    const f = await postKill(t), sender = f.player.getPacketSender();
    ticks(f, 6);
    assert.equal(sender.getChatboxGroupId(), 231);
    const mount = () => sender.mountSubInterface(FADE_UID, FADE_GROUP, 1);
    let other;
    if (when === "before") other = mount();
    for (let i = 0; i < 60 && quest("contact").getStage(f.player) === 110; i++) {
      await continueChat(f);
      if (!other && sender.getSubInterfaceAt(FADE_UID)?.groupId === FADE_GROUP) other = mount();
    }
    ticks(f, 5);
    assert.equal(quest("contact").getStage(f.player), 120);
    assert.ok(other);
    assert.ok(sender.getSubInterfaceAt(FADE_UID) === other);
  });
}

test("busy covers the collapse, clears for the fight, and returns until Osman speaks", async t => {
  const f = await encounter(t, 90);
  const busy = () => f.player.getPacketSender().getVarbit(12393);
  assert.equal(busy(), 1);
  for (let i = 0; i < 100 && quest("contact").getStage(f.player) === 90; i++) await continueChat(f);
  assert.equal(quest("contact").getStage(f.player), 100);
  tick(f);
  assert.equal(busy(), 0);
  const [boss] = bossesNear(f.player);
  boss.getCombat().addDamage(f.player, 100);
  boss.setHitpoints(0);
  for (let i = 0; i < 12 && quest("contact").getStage(f.player) === 100; i++) tick(f);
  assert.equal(quest("contact").getStage(f.player), 110);
  assert.equal(busy(), 1);
  ticks(f, 5);
  assert.equal(busy(), 0);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231);
  for (let i = 0; i < 60 && quest("contact").getStage(f.player) === 110; i++) await continueChat(f);
  assert.equal(quest("contact").getStage(f.player), 120);
  assert.equal(f.player.getPacketSender().getVarbit(13843), 1);
});

const LIT_TORCH = 594;
const LIT_CANDLE = 33;
const LIT_OIL_LAMP = 4524;
const BULLSEYE_LANTERN = 4550; // lit
const slotGroup = (player) => player.getPacketSender().getSubInterfaceAt(FADE_UID)?.groupId ?? null;
/** A tick as the server runs it, with the plugins' own player pass. */
const worldTick = (f) => { PM.emitPlayerProcess({ player: f.player }); tick(f); };
const worldTicks = (f, count) => { for (let i = 0; i < count; i++) worldTick(f); };

/** A player at the chasm ladder with Contact 90 and one light (or none), its darkness overlay already up. */
function inTheDark(t, light, at = [2116, 4366, 2]) {
  const f = actor(t, at);
  quest("contact").setStage(f.player, 90);
  if (light) f.player.getInventory().adds(light, 1);
  worldTicks(f, 2);
  return f;
}

/** Every fade sent to the atmosphere slot: "out" to dark, "in" from it, as script 948's alphas say. */
function recordFades(t, player) {
  const sender = player.getPacketSender(), mount = sender.mountSubInterface.bind(sender), fades = [];
  t.mock.method(sender, "mountSubInterface", (uid, group, type, options) => {
    if (uid === FADE_UID && group === FADE_GROUP) {
      const [, to, , from] = options.postScripts[0].args;
      fades.push(to > from ? "out" : "in");
    }
    return mount(uid, group, type, options);
  });
  return fades;
}

const climbDown = (f) => f.connection.dispatch([{ type: "object_option", id: CHASM_LADDER.id, x: CHASM_LADDER.at[0], y: CHASM_LADDER.at[1], clickType: 1 }]);

async function climbOut(f) {
  const scene = f.player.getPrivateArea();
  const ladder = scene.sourceTile(CAVERN_LADDER.at[0], CAVERN_LADDER.at[1]);
  f.player.moveTo(scene.sourceTile(CAVERN_LANDING[0], CAVERN_LANDING[1]));
  worldTicks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id: CAVERN_LADDER.id, x: ladder.getX(), y: ladder.getY(), clickType: 1 }]);
  worldTicks(f, 8);
  assert.deepEqual(xyz(f.player), CHASM_LANDING);
}

// Recording 7539c31931d0430dbba4779a72d1d18c: darkness_light (97) is in the slot from 2199, fade_overlay takes it at 2403.
for (const [name, light, overlay] of [
  ["no light", null, 96], ["a lit torch", LIT_TORCH, 98], ["a lit candle", LIT_CANDLE, 98],
  ["a lit oil lamp", LIT_OIL_LAMP, 97], ["a bullseye lantern", BULLSEYE_LANTERN, null],
]) {
  test("the cave scene fades to dark and back with " + name, async t => {
    const f = inTheDark(t, light), p = f.player, fades = recordFades(t, p);
    assert.equal(slotGroup(p), overlay);
    await climbDown(f);
    for (let i = 0; i < 6 && !fades.length; i++) worldTick(f);
    assert.deepEqual(fades, ["out"]);
    for (let i = 0; i < 4 && xyz(p)[0] < 6400; i++) {
      assert.equal(slotGroup(p), FADE_GROUP, "the dark holds until the copy opens");
      worldTick(f);
    }
    assert.ok(xyz(p)[0] > 6400);
    worldTicks(f, 8);
    assert.deepEqual(fades, ["out", "in"]);
    assert.equal(slotGroup(p), null, "the fade in closes");
    for (let i = 0; i < 100 && quest("contact").getStage(p) === 90; i++) {
      await continueChat(f);
      PM.emitPlayerProcess({ player: p });
    }
    assert.equal(quest("contact").getStage(p), 100);
    worldTicks(f, 2);
    await climbOut(f);
    assert.deepEqual(fades, ["out", "in"]);
    assert.equal(slotGroup(p), overlay, "the darkness is back in the chasm");
  });
}

for (const group of [96, 97, 98, FADE_GROUP]) {
  test("the cave scene leaves somebody else's overlay " + group + " up in the dark", async t => {
    const f = inTheDark(t, LIT_TORCH), p = f.player, sender = p.getPacketSender();
    const other = sender.mountSubInterface(FADE_UID, group, 1);
    await climbDown(f);
    for (let i = 0; i < 100 && quest("contact").getStage(p) === 90; i++) {
      await continueChat(f);
      PM.emitPlayerProcess({ player: p });
      assert.ok(sender.getSubInterfaceAt(FADE_UID) === other);
    }
    assert.equal(quest("contact").getStage(p), 100);
    sender.closeSubInterfaceMount(other);
    worldTicks(f, 2);
    await climbOut(f);
    assert.equal(slotGroup(p), 98);
  });
}

for (const when of ["during", "after"]) {
  test("with a torch the darkness is back after a climb out " + when + " Osman's departure", async t => {
    const f = await postKill(t), p = f.player, fades = recordFades(t, p);
    p.getInventory().adds(LIT_TORCH, 1);
    for (let i = 0; i < 80 && !fades.length; i++) {
      await continueChat(f);
      PM.emitPlayerProcess({ player: p });
    }
    assert.deepEqual(fades, ["out"]);
    if (when === "after") {
      worldTicks(f, 8);
      assert.deepEqual(fades, ["out", "in"]);
      assert.equal(slotGroup(p), null);
      assert.equal(quest("contact").getStage(p), 120);
    }
    await climbOut(f);
    assert.equal(slotGroup(p), 98);
  });
}

const LIT_PLACE = [3222, 3218, 0];
for (const during of ["the fade", "the copy"]) {
  for (const way of ["move", "teleport", "force", "block", "logout", "death", "disconnect", "shutdown"]) {
    test("the cave scene ends on " + way + " in " + during + " and the darkness comes back", async t => {
      // An ordinary torch: the darkness overlay holds the slot the fade opens in.
      const f = inTheDark(t, LIT_TORCH), p = f.player;
      assert.equal(slotGroup(p), 98);
      const fade = watchFade(t, p);
      await climbDown(f);
      for (let i = 0; i < 6 && !fade.open; i++) worldTick(f);
      assert.ok(fade.open);
      if (during === "the copy") worldTicks(f, 3);
      assert.equal(xyz(p)[0] > 6400, during === "the copy");
      if (way === "move") p.moveTo(p.getLocation().clone());
      if (way === "teleport") p.moveTo(new core.Location(...LIT_PLACE));
      if (way === "force") {
        p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0));
        p.setForceMovement(null);
      }
      if (way === "block") p.getMovementQueue().setBlockMovement(true);
      if (way === "shutdown") PM.emitServerShutdown({});
      if (way === "logout") PM.emitPlayerLogout({ player: p, username: p.getUsername() });
      if (way === "disconnect") PM.emitPlayerDisconnect({ player: p, username: p.getUsername(), source: "removed" });
      if (way === "death") { p.setHitpoints(0); p.appendDeath(); }
      worldTicks(f, 10);
      assert.equal(fade.open, false);
      assert.ok(xyz(p)[0] < 6400);
      assert.equal(quest("contact").getStage(p), 90);
      assert.equal(p.getPacketSender().getVarbit(12393), 0);
      if (way === "block" && during === "the fade") assert.ok(p.getMovementQueue().isMovementBlocked());
      if (way === "teleport" || way === "death") {
        assert.equal(slotGroup(p), null, "no darkness where it is light");
        p.getInventory().resetItems().adds(LIT_TORCH, 1);
        p.moveTo(new core.Location(...CHASM_LANDING));
        worldTicks(f, 2);
      }
      assert.equal(slotGroup(p), 98);
      if (way === "logout") assert.equal(slotGroup(inTheDark(t, LIT_TORCH, xyz(p)).player), 98, "and at the next login");
      if (way === "shutdown") {
        // The stop was called off: the next climb has both fades again.
        p.moveTo(new core.Location(2116, 4366, 2));
        worldTicks(f, 2);
        const fades = recordFades(t, p);
        await climbDown(f);
        worldTicks(f, 10);
        assert.deepEqual(fades, ["out", "in"]);
      }
    });
  }
}

for (const [stage, sands, expected] of [[110, 0, 0], [120, 0, 1], [130, 0, 1], [130, 108, 0]]) {
  test("excavation on login at Contact " + stage + " and Sands " + sands, t => {
    const { player } = actor(t, [3281, 2771, 0]);
    quest("contact").setStage(player, stage);
    quest("beneath_cursed_sands").setStage(player, sands);
    const saved = player.getAttribute("quest.beneath_cursed_sands.varp3421");
    PM.emitPlayerLogin({ player, username: player.getUsername() });
    PM.emitCustomEvent("player:bootstrap-complete", { player });
    assert.equal(player.getPacketSender().getVarbit(13843), expected);
    assert.equal(player.getAttribute("quest.beneath_cursed_sands.varp3421"), saved);
  });
}

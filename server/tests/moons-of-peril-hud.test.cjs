// Run after `yarn build`: node --test tests/moons-of-peril-hud.test.cjs
//
// The Moons' HUD (pmoon_hud, 869) and Eyatlalli's glyph against rsprox 1693 (rev 226) and the Wiki.
// Real Player, PlayerSession and ClientConnection, the real plugins and map, NPC/object/item packets;
// each tick runs in World.process order. No client ran.
// - The HUD opens at the glyph line (stage 28, tick 2256), closes for a tunnel's fade, and opens
//   again on arrival (ticks 2408-2412); it stays shut before 28, outside Neypotzli, in Teumo's basement
//   (rec 232/03128 tick 1403), after leaving, and across a login it opens in Neypotzli (rec 228/02287
//   tick 6, line 3079).
// - At that line Eyatlalli casts (10997) and her glyph (13407) rises on the player's tile, sinks
//   eight ticks on and is gone the tick after (ticks 2256-2265); the "remind me" option draws it too
//   (the Wiki: she creates a glyph where the player stands; no recording asks).
// - The knife cuts the tail off the lizard as it cuts the scales (ticks 2095, 2180), and the
//   talismans are shown and handed back in the two-item box (ticks 1660, 1663, 1804).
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

const HUD_INTERFACE = 869; // pmoon_hud
const GLYPH_NPC_ID = 13407; // pmoon_boss_overlay_new
const EYATLALLI_NEY_ID = 12867;
const JESSAMINE_ID = 12862;
const ITEMS = { WATER_TALISMAN: 1444, EARTH_TALISMAN: 1440, BREAM_SCALES: 28970, MOSS_LIZARD_TAIL: 28969, PASTE: 29079, RAW_LIZARD: 29076, KNIFE: 946 };
const TUNNEL = 51377; // pmoon_telebox_3x3, (1527, 9670) -> (1513, 9596)
const OPTIONS_WIDGET_ID = (219 << 16) | 1;
const GLYPH_OPTION = "Could you remind me what your glyphs look like?";
let core;
let next = 8400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[1445, 9636], [1441, 9637], [1513, 9596], [1526, 9672], [1390, 9630], [1467, 9573]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("moonhud" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { t, player, connection, messages: [], tick: 0 };
  const message = player.sendMessage;
  t.mock.method(player, "sendMessage", function (text) {
    f.messages.push({ tick: f.tick, text: String(text) });
    return message.apply(this, arguments);
  });
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

function tick(f) {
  f.tick++;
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
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "perilous_moons");
const xyz = (l) => [l.getX(), l.getY(), l.getZ()];
const hudOpen = (f) => f.player.getPacketSender().isSubInterfaceOpen(HUD_INTERFACE) === true;
const ownNpcs = (f, id) => [...core.World.getNpcs()].filter((n) => n && n.getId() === id && n.getOwner?.() === f.player);
const amount = (f, id) => f.player.getInventory().getAmount(id);

function gatherer(t, stage, start) {
  const f = actor(t, start);
  ticks(f, 2);
  quest().setStage(f.player, stage);
  // A login reconciles the quest's own NPCs with the stage (syncNpcs); camp copies are stages 8-14's.
  if (stage >= 15) PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}

/**
 * Continues every chatbox, ticking through the scene's held moments, until `done`: the two-item
 * boxes each entry shows are noted, and a prompt carrying a label in `choose` is answered with it.
 */
async function playDialogue(f, done, seen, choose = [], byPacket = false) {
  const boxes = [];
  const cast = [];
  const noteCurrent = () => {
    const manager = f.player.getDialogueManager();
    const current = manager.isActive() ? manager.getCurrent() : null;
    if (current?.getItemIds && current.getText) boxes.push([current.getItemIds(), current.getText()]);
    const glyph = ownNpcs(f, GLYPH_NPC_ID)[0];
    if (glyph && !cast.includes(glyph)) cast.push(glyph);
    seen?.(boxes, cast);
    return current;
  };
  for (let i = 0; i < 400 && !done(); i++) {
    const manager = f.player.getDialogueManager();
    const current = noteCurrent();
    if (byPacket) {
      // The player's own continues, as camp-instance's Zuma talk is driven.
      if (manager.isActive() && current && current.constructor?.name !== "ActionDialogue") {
        const group = f.player.getPacketSender().getChatboxGroupId();
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
      }
    } else if (current && current.constructor?.name !== "ActionDialogue") {
      manager.advance();
    }
    const pending = core.MultiChatboxPrompt?.getPending?.(f.player);
    const label = choose.find((entry) => pending?.options?.includes(entry));
    if (label) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: OPTIONS_WIDGET_ID, childIndex: pending.options.indexOf(label) + 1 }]);
    }
    noteCurrent();
    tick(f);
  }
  noteCurrent();
  const manager = f.player.getDialogueManager();
  assert.ok(done(), `the conversation finished (stage ${quest().getStage(f.player)}, active ${manager.isActive()}, current ${manager.getCurrent()?.constructor?.name})`);
  return { boxes, cast };
}

test("the HUD stays shut in Neypotzli before the glyph line, and opens at it (rec 1693 tick 2256)", async (t) => {
  // Rec 1693 ticks 2237-2256: one talk places the scales, tail and paste, starts the ritual and
  // reaches the glyph line.
  const f = gatherer(t, 23, [1445, 9636, 1]);
  for (const id of [ITEMS.BREAM_SCALES, ITEMS.MOSS_LIZARD_TAIL, ITEMS.PASTE]) f.player.getInventory().adds(id, 1);
  ticks(f, 3);
  assert.equal(hudOpen(f), false, "no HUD before stage 28, though the player is in Neypotzli");
  const eyatlalli = ownNpcs(f, EYATLALLI_NEY_ID)[0];
  assert.ok(eyatlalli, "the antechamber Eyatlalli is there");
  const casts = [];
  const perform = eyatlalli.performAnimation.bind(eyatlalli);
  t.mock.method(eyatlalli, "performAnimation", function (animation) {
    casts.push(animation?.getId?.());
    return perform(animation);
  });
  PM.emitNpcInteraction({ player: f.player, npc: eyatlalli, npcId: eyatlalli.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  assert.equal(f.player.getDialogueManager().isActive(), true, "her conversation is open");
  const { cast } = await playDialogue(f, () => quest().getStage(f.player) === 28 && ownNpcs(f, GLYPH_NPC_ID).length > 0, null, [], true);
  const glyph = cast[0];
  assert.ok(glyph, "the glyph rises at the glyph line");
  assert.deepEqual(xyz(glyph.getLocation()), [1445, 9636, 1], "on the player's tile");
  assert.deepEqual(casts, [10997], "Eyatlalli casts (tick 2256)");
  assert.equal(hudOpen(f), true, "the HUD opens with the line (tick 2256)");
  ticks(f, 3);
  assert.ok(ownNpcs(f, GLYPH_NPC_ID)[0] === glyph, "the glyph is still up");
  ticks(f, 7);
  assert.equal(ownNpcs(f, GLYPH_NPC_ID).length, 0, "and gone after it sinks (ticks 2264-2265)");
  assert.equal(hudOpen(f), true, "the HUD stays while the player is in Neypotzli");
});

test("asking what the glyphs look like draws one where the player stands (Wiki; the ticks 2256-2265 shape)", async (t) => {
  const f = gatherer(t, 28, [1445, 9636, 1]);
  ticks(f, 3);
  assert.equal(hudOpen(f), true, "already open at stage 28 in Neypotzli");
  const eyatlalli = ownNpcs(f, EYATLALLI_NEY_ID)[0];
  assert.ok(eyatlalli, "the antechamber Eyatlalli is there");
  PM.emitNpcInteraction({ player: f.player, npc: eyatlalli, npcId: eyatlalli.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  assert.equal(f.player.getDialogueManager().isActive(), true, "her conversation is open");
  const { cast } = await playDialogue(f, () => ownNpcs(f, GLYPH_NPC_ID).length > 0, null, [GLYPH_OPTION]);
  const glyph = cast[0];
  assert.ok(glyph, "the glyph is drawn");
  assert.deepEqual(xyz(glyph.getLocation()), [1445, 9636, 1], "where the player stands");
  ticks(f, 10);
  assert.equal(ownNpcs(f, GLYPH_NPC_ID).length, 0, "and it goes");
  assert.equal(hudOpen(f), true, "still open in Neypotzli");
});

test("a tunnel closes the HUD for its fade and opens it on arrival (rec 1693 ticks 2408-2412)", async (t) => {
  const f = gatherer(t, 28, [1527, 9670, 0]);
  ticks(f, 3);
  assert.equal(hudOpen(f), true, "open in the streambound cavern");
  assert.ok(core.ObjectDefinition.forId(TUNNEL)?.getInteractions?.()?.includes("Pass-through"), "the tunnel gate");
  const gate = core.MapObjects.get(TUNNEL, new core.Location(1527, 9670, 0), null);
  assert.ok(gate, "the gate loc is on the real map");
  PM.emitObjectInteraction({ player: f.player, object: gate, objectId: TUNNEL, location: new core.Location(1527, 9670, 0), clickType: 1, handled: false });
  tick(f);
  assert.equal(hudOpen(f), false, "the fade takes the atmosphere layer, and the HUD goes (tick 2408)");
  ticks(f, 7);
  assert.deepEqual(xyz(f.player.getLocation()), [1513, 9596, 0], "through the tunnel");
  assert.equal(hudOpen(f), true, "and back once the fade is done (tick 2412)");
  f.player.moveTo(new core.Location(3222, 3218, 0));
  tick(f);
  assert.equal(hudOpen(f), false, "leaving Neypotzli closes it (rec 1693 tick 3633)");
});

test("a login in Neypotzli opens the HUD; before 28 it stays shut (rec 228/02287 tick 6, line 3079)", async (t) => {
  const done = actor(t, [1390, 9709, 0]);
  quest().setStage(done.player, 36);
  PM.emitPlayerLogin({ player: done.player, username: done.player.getUsername() });
  ticks(done, 3);
  assert.equal(hudOpen(done), true, "open after the quest, on the login tick");
  const early = actor(t, [1440, 9615, 1]);
  quest().setStage(early.player, 23);
  PM.emitPlayerLogin({ player: early.player, username: early.player.getUsername() });
  ticks(early, 3);
  assert.equal(hudOpen(early), false, "closed before the glyph line");
});

test("Teumo's basement under Cam Torum, inside the caverns' bounds, shows no HUD (rec 232/03128 tick 1403)", async (t) => {
  const walker = actor(t, [1466, 9572, 1]);
  quest().setStage(walker.player, 36);
  ticks(walker, 1);
  walker.player.moveTo(new core.Location(1467, 9573, 0));
  ticks(walker, 3);
  assert.equal(hudOpen(walker), false, "down Teumo's stairs: no HUD (3128 has none from tick 1403 to 1672)");
  const login = actor(t, [1468, 9572, 0]);
  quest().setStage(login.player, 36);
  PM.emitPlayerLogin({ player: login.player, username: login.player.getUsername() });
  ticks(login, 3);
  assert.equal(hudOpen(login), false, "nor on a login there");
  // 3128 ticks 1582-1594: from 1482,9556 west along the cave to the basement, with no HUD and no overlay at 1587-1595.
  walker.player.moveTo(new core.Location(1478, 9560, 0));
  ticks(walker, 3);
  assert.equal(hudOpen(walker), false, "the cave east of the basement: no HUD (3128 ticks 1587-1595)");
  const east = actor(t, [1478, 9560, 0]);
  quest().setStage(east.player, 36);
  PM.emitPlayerLogin({ player: east.player, username: east.player.getUsername() });
  ticks(east, 3);
  assert.equal(hudOpen(east), false, "nor on a login there");
});

test("walking across the HUD area's edge outside a region crossing opens and shuts the HUD (the basement's box spans x 1471/1472)", async (t) => {
  const f = actor(t, [1470, 9562, 0]);
  quest().setStage(f.player, 36);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  ticks(f, 3);
  assert.equal(hudOpen(f), false, "no HUD in the basement");
  // Into the next region (x 1472 on) while still in the box, then out of the box without another region crossing.
  f.player.moveTo(new core.Location(1472, 9561, 0));
  ticks(f, 3);
  assert.equal(hudOpen(f), false, "still in the box");
  f.player.moveTo(new core.Location(1485, 9554, 0));
  ticks(f, 3);
  assert.equal(hudOpen(f), true, "out of the box east of the basement, in the same region: open");
  f.player.moveTo(new core.Location(1478, 9560, 0));
  ticks(f, 3);
  assert.equal(hudOpen(f), false, "back into the box, still the same region: shut");
});

test("the knife cuts the tail off the lizard as it cuts the scales (rec 1693 ticks 2095, 2180)", async (t) => {
  const f = gatherer(t, 23, [1445, 9636, 1]);
  const sounds = [];
  const sender = f.player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", function (...args) {
    sounds.push(args);
    return sendSound(...args);
  });
  const anims = [];
  const perform = f.player.performAnimation.bind(f.player);
  t.mock.method(f.player, "performAnimation", function (animation) {
    anims.push(animation?.getId?.());
    return perform(animation);
  });
  f.player.getInventory().adds(ITEMS.KNIFE, 1);
  f.player.getInventory().adds(ITEMS.RAW_LIZARD, 1);
  const inventory = f.player.getInventory();
  const at = (id) => inventory.getItems()[inventory.getSlotForItemId(id)];
  const handled = PM.emitItemOnItem({
    player: f.player, usedItem: at(ITEMS.KNIFE), usedItemId: ITEMS.KNIFE, usedItemSlot: inventory.getSlotForItemId(ITEMS.KNIFE),
    usedWithItem: at(ITEMS.RAW_LIZARD), usedWithItemId: ITEMS.RAW_LIZARD, usedWithItemSlot: inventory.getSlotForItemId(ITEMS.RAW_LIZARD), handled: false,
  });
  assert.equal(handled, true, "the knife cut is handled");
  assert.equal(amount(f, ITEMS.RAW_LIZARD), 0);
  assert.equal(amount(f, ITEMS.MOSS_LIZARD_TAIL), 1);
  assert.ok(anims.includes(10937), "the cutting animation");
  assert.deepEqual(sounds.filter((s) => s[0] === 2605).map((s) => s[2] ?? 0), [0, 22, 44], "three scrapes");
  assert.ok(f.messages.some((m) => m.text === "You cut the tail off the lizard."), "the line, off and not from");
});

test("the talismans are shown and handed back in the two-item box (rec 1693 ticks 1660, 1663, 1804)", async (t) => {
  const f = gatherer(t, 13, [1441, 9637, 1]);
  const jessamine = core.NPC.create(JESSAMINE_ID, new core.Location(1442, 9637, 1));
  PM.emitNpcInteraction({ player: f.player, npc: jessamine, npcId: jessamine.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  assert.equal(f.player.getDialogueManager().isActive(), true, "her conversation is open");
  const { boxes } = await playDialogue(f, () => quest().getStage(f.player) === 15, null, ["What does the inscription say?", "What do we do now?"]);
  assert.equal(amount(f, ITEMS.WATER_TALISMAN), 1);
  assert.equal(amount(f, ITEMS.EARTH_TALISMAN), 1);
  const texts = boxes.map(([, text]) => text);
  assert.ok(texts.some((text) => text.includes("shows you an earth and a water talisman")), `shown in its box: ${texts}`);
  assert.ok(texts.some((text) => text.includes("hands you the talismans")), `handed in its box: ${texts}`);
  assert.ok(boxes.some(([ids]) => ids[0] === ITEMS.WATER_TALISMAN && ids[1] === ITEMS.EARTH_TALISMAN), "water, then earth, as live");
});

test("leaving the arena within the same map square reopens the HUD at the fight's end", async (t) => {
  const f = gatherer(t, 36, [1381, 9630, 0]);
  f.player.setAttribute("moons-of-peril:no-warning", true);
  ticks(f, 3);
  const Arena = require("../plugins/bosses/moonsofperil/Arena.MoonsOfPeril");
  const Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Arena.enter(f.player, "blood");
  const arena = Cycle.arenaOf("blood");
  for (let i = 0; i < 10 && !arena?.fights.has(f.player); i++) tick(f);
  assert.ok(arena?.fights.has(f.player), "in a fight in the Blood Moon's arena");
  assert.equal(hudOpen(f), true, "the HUD is up in the fight");
  // West of the arena's bounds (x 1378) but in its map square (1344-1407): no map-square change
  // re-settles the HUD, so the fight's end must.
  f.player.moveTo(new core.Location(1377, 9630, 0));
  ticks(f, 3);
  assert.equal(arena.fights.has(f.player), false, "the fight ended");
  assert.equal(hudOpen(f), true, "and the HUD is back, still in Neypotzli");
});

test("a full bag at Jessamine's hand-out: no talismans and no handing-over box", async (t) => {
  const f = gatherer(t, 13, [1441, 9637, 1]);
  f.player.getInventory().add(new core.Item(379, 28), true); // lobsters, a full bag
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  const jessamine = core.NPC.create(JESSAMINE_ID, new core.Location(1442, 9637, 1));
  PM.emitNpcInteraction({ player: f.player, npc: jessamine, npcId: jessamine.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  const manager = f.player.getDialogueManager();
  assert.equal(manager.isActive(), true, "her conversation is open");
  const done = () => !manager.isActive() && !core.MultiChatboxPrompt?.getPending?.(f.player);
  const { boxes } = await playDialogue(f, done, null, ["What does the inscription say?", "What do we do now?"]);
  assert.equal(amount(f, ITEMS.WATER_TALISMAN), 0);
  assert.equal(quest().getStage(f.player), 13, "nothing was handed over");
  assert.ok(!boxes.some(([, text]) => text.includes("hands you the talismans")), "no handing-over box without the give");
});

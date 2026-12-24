/**
 * The quest item retrieval services (Wiki: Item Retrieval Service; docs/gravestones.md): Torfinn and the Item Chest for
 * Dragon Slayer II, the chest in Ver Sinhaza for A Taste of Hope, the Rebel Scouts for Song of the Elves and Brundt for
 * The Fremennik Exiles. Every death here is a real one in the fight itself.
 */
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const COINS = 995, WHIP = 4151, SHARK = 385, SHIELD = 1187, BONES = 526, FIRE_CAPE = 6570;
const LUMBRIDGE = [3222, 3218, 0];
const LOST = { [WHIP]: 1, [SHIELD]: 1, [SHARK]: 5, [COINS]: 5000, [FIRE_CAPE]: 1 };
const SOTE = "quest.song_of_the_elves.";

const quest = (name) => QuestRuntime.questNamed(name);
const act = (player, stepId) => PM.emitCustomEvent("npc-dialogue:action", { player, stepId, handled: false });

/** What each service holds, its fee and titles (if1), where it stands and how it is claimed. */
const TORFINN = {
  attribute: "vorkath:retrieval", fee: 100000, states: { unpaid: 5, paid: 6 }, at: [2640, 3696, 0], quest: "Dragon Slayer II",
  collect: (f) => clickNpc(f, { id: 7504, at: [2640, 3697, 0], name: "Torfinn" }, "Collect"),
  retrieved: "Torfinn has retrieved some of your items. You can collect them from him in Rellekka.",
};
const ITEM_CHEST = {
  attribute: "quest-retrieval:dragon-slayer-ii", fee: 100000, states: { unpaid: 7, paid: 8 }, at: [2074, 3912, 0], quest: "Dragon Slayer II",
  collect: (f) => clickLoc(f, [32440, 32439], [2074, 3914, 0], "Claim"),
  retrieved: "A magical chest has retrieved some of your items. You can collect them from it on Lunar Isle.",
};
const SINHAZA = {
  attribute: "quest-retrieval:taste-of-hope", fee: 20000, states: { unpaid: 9, paid: 10 }, at: [3655, 3215, 0], quest: "A Taste of Hope",
  collect: (f) => clickLoc(f, [32656], [3657, 3215, 0], "Claim"),
  retrieved: "A magical chest has retrieved some of your items. You can collect them from it in Ver Sinhaza.",
};
const LLETYA = {
  attribute: "quest-retrieval:song-of-the-elves-lletya", fee: 80000, states: { unpaid: 19, paid: 20 }, at: [2303, 3196, 0], quest: "Song of the Elves",
  collect: (f, option = "Collect") => clickNpc(f, { id: 4559, copy: 8965, at: [2303, 3197, 0], name: "Rebel Scout" }, option),
  retrieved: "An elven rebel has retrieved some of your items. You can collect them from him in Lletya.",
};
const PASS = {
  attribute: "quest-retrieval:song-of-the-elves-pass", fee: 80000, states: { unpaid: 21, paid: 22 }, at: [2153, 4547, 1], quest: "Song of the Elves",
  collect: (f, option = "Collect") => clickNpc(f, { id: 4560, copy: 8966, at: [2153, 4546, 1], name: "Rebel Scout" }, option),
  retrieved: "An elven rebel has retrieved some of your items. You can collect them from him in the Underground Pass.",
};
const BRUNDT = {
  attribute: "quest-retrieval:the-fremennik-exiles", fee: 50000, states: { unpaid: 23, paid: 24 }, at: [2465, 4010, 0], quest: "The Fremennik Exiles",
  collect: (f, option = "Collect") => clickNpc(f, { id: 9269, copy: 9268, at: [2466, 4010, 0], name: "Brundt the Chieftain" }, option),
  retrieved: "Brundt the Chieftain has retrieved some of your items. You can collect them from him on the Island of Stone.",
};

/** The assault comes after Vorkath. */
const vorkathBeaten = (p, stage) => {
  quest("Dragon Slayer II").setStage(p, stage);
  p.setAttribute("dragon-slayer-ii:vorkath-defeated", true);
  p.getPacketSender().sendVarbit(6108, 30); // ds2_frem: Torfinn's form with Collect
};
const siege = (p) => { quest("Song of the Elves").setStage(p, 190); AreaManager.process(p); };
/** [fight, its service, where the player starts, how they get in] */
const FIGHTS = [
  ["Dragon Slayer II's Vorkath", TORFINN, [2272, 4054, 0], (p) => {
    quest("Dragon Slayer II").setStage(p, 8);
    p.setAttribute("dragon-slayer-ii:ungael-trip", true);
  }],
  ["Robert the Strong", ITEM_CHEST, [2100, 3914, 0], (p) => {
    quest("Dragon Slayer II").setStage(p, 7);
    p.setAttribute("dragon-slayer-ii:dream-progress", 2);
    act(p, "z9kHar");
  }],
  ["the assault's ship", TORFINN, [2640, 3695, 0], (p) => { vorkathBeaten(p, 12); act(p, "lXAPbM"); }],
  ["the assault's dragons", TORFINN, [2640, 3695, 0], (p) => {
    vorkathBeaten(p, 12);
    p.setAttribute("dragon-slayer-ii:assault-ship-defended", true);
    act(p, "lXAPbM");
  }],
  ["Galvek", TORFINN, [2640, 3695, 0], (p) => {
    vorkathBeaten(p, 13);
    const npc = core.NPC.create(10405, p.getLocation());
    PM.emitNpcInteraction({ player: p, npc, npcId: 10405, definition: npc.getDefinition(), clickType: 1, handled: false });
  }],
  ["Ranis Drakan", SINHAZA, [3649, 3234, 0], (p) => {
    if (quest("A Taste of Hope").getStage(p) === 150) return; // he waits there
    quest("A Taste of Hope").setStage(p, 145);
    act(p, "GRRtbS");
  }],
  ["Arianwyn", LLETYA, [2352, 3171, 0], (p) => {
    quest("Song of the Elves").setStage(p, 160);
    p.setAttribute(`${SOTE}lletya-traitor-revealed`, true);
    AreaManager.process(p);
    const line = { player: p, event: { player: p }, context: { player: p }, step: {}, text: "So be it.", definition: { getName: () => "Arianwyn" } };
    PM.emitCustomEvent("npc-dialogue:line", line);
    line.after();
  }],
  ["the dwarven camp's siege", PASS, [2445, 6092, 0], siege],
  ["Essyllt", PASS, [2445, 6092, 0], (p) => { p.setAttribute(`${SOTE}camp-defense-complete`, true); siege(p); act(p, "SCHkko"); }],
  ["the Fragment of Seren", PASS, [3284, 5918, 1], (p) => {
    quest("Song of the Elves").setStage(p, 190);
    for (const done of ["camp-defense-complete", "camp-battle"]) p.setAttribute(`${SOTE}${done}`, true); // after Essyllt
    act(p, "xfnkES");
  }],
  ["the Jormungand", BRUNDT, [2465, 4010, 0], (p) => {
    quest("The Fremennik Exiles").setStage(p, 105);
    p.setAttribute("quest.the_fremennik_exiles.typhor-dead", true);
    enterPrison({ player: p });
  }],
];
const fight = (name) => FIGHTS.find(([key]) => key === name);

let core;
let nextIndex = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function fixture(t, mode = "none") {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(nextIndex++);
  player.setUsername(`retrieve${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.SLAYER]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode);
  const connection = new ClientConnection(transport);
  connection.player = player;
  const f = { player, connection, lines: [] };
  t.mock.method(player, "sendMessage", (line) => f.lines.push(line));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  moveTo(f, LUMBRIDGE);
  return f;
}

function moveTo({ player }, [x, y, z]) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false; // the client has been placed
}

/** Dies in the fight (or, without one, in Lumbridge) with what is given. Returns what lies on the floor. */
function die(f, entry, items) {
  const { player } = f;
  const [, , start, enter] = entry ?? [];
  moveTo(f, start ?? LUMBRIDGE);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  enter?.(player);
  tick(2);
  player.getInventory().resetItems();
  if (typeof items === "function") items(player);
  else for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount);
  player.setSkullTimer(100);
  player.setHitpoints(99);
  const floor = new Set(core.World.getItems());
  f.lines.length = 0;
  player.appendDeath();
  tick(9);
  AreaManager.process(player);
  tick(3);
  player.setHitpoints(99);
  const at = player.getLocation();
  if (entry) assert.deepEqual([at.getX(), at.getY(), at.getZ()], LUMBRIDGE, "the usual respawn");
  return [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval() && item.getItem().getId() !== BONES);
}

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const carried = (player) => count([...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].map((item) => [item.getId(), item.getAmount()]));
const pile = (items) => count(items.map((item) => [item.getItem().getId(), item.getItem().getAmount()]));
const held = (service, player) => player.getAttribute(service.attribute) ?? null;
const stored = (service, player) => count((held(service, player)?.items ?? []).filter(Boolean).map(({ id, amount }) => [id, amount]));
const grave = (player) => player.getAttribute("gravestones:grave") ?? null;
const give = (items) => (player) => { for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount); };

async function packet(f, value) {
  await f.connection.dispatch([value]);
  f.connection.processTurnPackets();
}

/** The walk to what was clicked, and the action on arriving. */
function walk({ player }) {
  for (let i = 0; i < 8; i++) {
    tick();
    const queue = player.getMovementQueue();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(player.getIndex());
  }
}

/** What the player sees after a tick by the service, their own copy of a hidden keeper included. */
function stand(f, service) {
  moveTo(f, service.at);
  f.player.setHitpoints(99);
  PM.emitPlayerProcess({ player: f.player });
  tick();
}

/** The keepers only this player sees. */
const copies = ({ player }) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === player && [8965, 8966, 9268].includes(npc.getId())).length
  + core.ObjectManager.objectsAt(new core.Location(2074, 3914, 0)).filter((object) => object.getOwner() === player).length;

async function clickNpc(f, { id, copy, at, name }, option) {
  const { player } = f;
  const there = (npc) => npc?.isRegistered?.() && String(npc.getLocation()) === String(new core.Location(...at));
  const all = () => [...core.World.getNpcs()].filter(there);
  if (!all().some((npc) => npc.getId() === id)) {
    core.World.getAddNPCQueue().push(core.NPC.create(id, new core.Location(...at)));
    tick();
  }
  const seen = all().filter((npc) => [id, copy].includes(npc.getId()) && [null, undefined, player].includes(npc.getOwner?.())
    && npc.getCurrentDefinition(player)?.getActions?.()?.includes(option));
  assert.equal(seen.length, 1, `one ${name} with ${option}`);
  assert.equal(seen[0].getCurrentDefinition(player).getName(), name);
  await packet(f, { type: "npc_option", index: seen[0].getIndex(), clickType: seen[0].getCurrentDefinition(player).getActions().indexOf(option) + 1 });
  walk(f);
}

function clickLoc(f, ids, [x, y, z], option) {
  const { player } = f;
  for (const id of ids) {
    const object = core.MapObjects.get(id, new core.Location(x, y, z), null) ?? core.ObjectManager.objectsAt(new core.Location(x, y, z))
      .find((entry) => entry.getId() === id && entry.getOwner() === player);
    const op = object ? (ObjectDefinition.forPlayer(id, player)?.getInteractions() ?? []).indexOf(option) + 1 : 0;
    if (op === 0) continue;
    new ObjectActionPacketListener().executeAction(player, id, x, y, op);
    walk(f);
    return;
  }
  assert.fail(`nothing to ${option} at ${x}, ${y}`);
}
const enterPrison = (f) => clickLoc(f, [37433], [2464, 4011, 0], "Enter");

const widget = (name) => core.CacheDefinitions.getComponentId(`gravestone_retrieval:${name}`);
const isOpen = (f) => f.player.getPacketSender().isSubInterfaceOpen(widget("items") >>> 16);
const state = (f) => f.player.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("if1"));
const click = (f, name, extra = {}) => packet(f, {
  type: "widget_action", widgetId: widget(name), groupId: widget(name) >>> 16, childId: widget(name) & 0xffff, buttonNum: 1, ...extra,
});
const pick = (f, option) => packet(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
/** What the chat shows: the text its entry holds. */
function chat(f) {
  const seen = new Set();
  return JSON.stringify(f.player.getDialogueManager().getCurrent() ?? "", (key, value) => {
    if (["player", "npc"].includes(key) || (value && typeof value === "object" && seen.has(value))) return undefined;
    if (value && typeof value === "object") seen.add(value);
    return value;
  });
}
async function next(f) {
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current, "a chat is open");
  await packet(f, { type: "dialogue_continue", widgetId: ((current.groupId ?? current.constructor.GROUP_ID) << 16) | 5, childIndex: 0 });
}

/** Pays with carried coins and takes everything. */
async function claim(f, service) {
  f.player.getInventory().adds(COINS, service.fee + 7);
  assert.ok(isOpen(f), "open");
  assert.equal(state(f), service.states.unpaid);
  await click(f, "button");
  await pick(f, 1);
  assert.equal(state(f), service.states.paid);
  await click(f, "button");
}
function reload(t, { player }) {
  const saved = PlayerSave.fromPlayer(player);
  saved.attributes = JSON.parse(JSON.stringify(saved.attributes));
  const again = fixture(t, player.getAttribute("ironman:mode"));
  saved.applyToPlayer(again.player);
  again.player.getInventory().resetItems();
  again.player.getEquipment().resetItems();
  return again;
}

for (const entry of FIGHTS) for (const mode of ["none", "ultimate"]) {
  const [name, service] = entry;
  test(`${name}, ${mode === "none" ? "a normal player" : "an Ultimate Ironman"}: stored once, reloaded, claimed for the fee`, async (t) => {
    const f = fixture(t, mode);
    const floor = die(f, entry, LOST);
    assert.deepEqual(stored(service, f.player), LOST);
    assert.deepEqual([pile(floor), grave(f.player), carried(f.player)], [{}, null, {}], "and nowhere else");
    assert.ok(f.lines.includes(service.retrieved), f.lines.join("\n"));

    const again = reload(t, f);
    assert.deepEqual(stored(service, again.player), LOST, "after a save and reload");
    // What logging in does to the quest: its own state is sent again.
    PM.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
    assert.ok(again.lines.some((line) => line.includes("You have items stored in an item retrieval service.")), "told when logging in");
    if (name === "Dragon Slayer II's Vorkath") return; // his talk hands them over: its own test
    stand(again, service);
    await service.collect(again);
    await claim(again, service);
    assert.deepEqual(carried(again.player), { ...LOST, [COINS]: LOST[COINS] + 7 }, "all back, less the fee");
    assert.equal(held(service, again.player), null);
  });
}

for (const [name, service] of [fight("Robert the Strong"), fight("Galvek"), fight("Ranis Drakan"), fight("Arianwyn"), fight("the Fragment of Seren"), fight("the Jormungand")]) {
  // Brundt and the Lletya scout don't let a player with items back in: their own tests.
  const again = service !== BRUNDT && service !== LLETYA;
  test(`${name}: another unsafe death loses what is held${again ? "; in the same fight it stores the new items" : ""}`, (t) => {
    const f = fixture(t);
    die(f, fight(name), LOST);
    if (again) {
      die(f, fight(name), { [WHIP]: 1 });
      assert.deepEqual(stored(service, f.player), { [WHIP]: 1 });
    }
    die(f, null, { [SHARK]: 1 });
    assert.equal(held(service, f.player), null);
  });

  for (const [when, change] of [["finishing the quest", (q, p) => q.setStage(p, q.completionValue)], ["a quest reset", (q, p) => q.setStage(p, 0)]]) {
    test(`${name}: the items can still be collected after ${when}`, async (t) => {
      const f = fixture(t);
      const { player } = f;
      die(f, fight(name), LOST);
      const record = QuestRuntime.questNamed(service.quest);
      change(record, player);
      const again = reload(t, f);
      PM.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
      stand(again, service);
      await service.collect(again);
      await claim(again, service);
      assert.deepEqual(carried(again.player), { ...LOST, [COINS]: LOST[COINS] + 7 });
      PM.emitPlayerProcess({ player: again.player });
      tick(2);
      assert.equal(copies(again), 0, "their own copy is gone");
    });
  }
}

/** A looting bag with a helm, 500 death runes and 2 sharks, a worn bracelet of ethereum with 100 ether, and a whip. */
function bagAndBracelet(player) {
  const { store } = require("../plugins/items/LootingBag.plugin")._test;
  const bag = new core.Item(22586, 1);
  for (const [id, amount] of [[1163, 1], [560, 500], [SHARK, 2]]) store(bag, new core.Item(id, amount));
  const bracelet = new core.Item(21816, 1);
  bracelet.setMetaValue("charges", 100);
  player.getInventory().setItem(0, new core.Item(WHIP, 1));
  player.getInventory().setItem(1, bag);
  player.getEquipment().setItem(9, bracelet);
}

for (const name of ["Robert the Strong", "Galvek", "Ranis Drakan", "Arianwyn", "the dwarven camp's siege", "the Jormungand"]) {
  test(`${name}: a looting bag's contents and a charged bracelet are stored; the shared rules see them`, (t) => {
    const [, service] = fight(name);
    const f = fixture(t);
    const { player } = f;
    const all = { [WHIP]: 1, 1163: 1, 560: 500, [SHARK]: 2, 21816: 1 };
    assert.deepEqual(pile(die(f, fight(name), bagAndBracelet)), {});
    assert.deepEqual(stored(service, player), all);
    assert.equal(held(service, player).items.find(({ id }) => id === 21816).meta.charges, 100);
    const request = { player, items: [] };
    PM.emitCustomEvent("item-retrieval:items", request);
    assert.deepEqual(count(request.items.map(({ itemId, amount }) => [itemId, amount])), all, "once, by one service");
    PM.emitCustomEvent("group-ironman:wipe-tradeables", { player, lost: (id) => id !== 21816 });
    assert.deepEqual(stored(service, player), { 21816: 1 });
    PM.emitCustomEvent("item-retrieval:unsafe-death", { player });
    assert.equal(held(service, player), null);
  });
}

async function askTorfinn(f) {
  await clickNpc(f, { id: 7504, at: [2640, 3697, 0], name: "Torfinn" }, "Talk-to");
  await pick(f, 1);
  assert.match(chat(f), /Do you have any of my items\?/);
  await next(f);
  assert.match(chat(f), /I do have some of your items here/);
  await next(f);
}

test("Torfinn's talk hands over the quest Vorkath's items while he has no Collect, or goes on as before", async (t) => {
  const f = fixture(t);
  die(f, fight("Dragon Slayer II's Vorkath"), LOST);
  stand(f, TORFINN);
  await askTorfinn(f);
  await claim(f, TORFINN);
  assert.deepEqual(carried(f.player), { ...LOST, [COINS]: LOST[COINS] + 7 });

  die(f, fight("Dragon Slayer II's Vorkath"), LOST);
  stand(f, TORFINN);
  await clickNpc(f, { id: 7504, at: [2640, 3697, 0], name: "Torfinn" }, "Talk-to");
  await pick(f, 2);
  assert.equal(f.player.getLocation().getX(), 2272, "to Ungael");
  assert.deepEqual(stored(TORFINN, f.player), LOST);
});

test("Torfinn's assault talk opens the service when he has items, and says no when he has none", async (t) => {
  const f = fixture(t);
  die(f, fight("the assault's dragons"), LOST);
  for (const has of [true, false]) {
    if (!has) f.player.setAttribute(TORFINN.attribute, null);
    stand(f, TORFINN);
    await clickNpc(f, { id: 7504, at: [2640, 3697, 0], name: "Torfinn" }, "Talk-to");
    await next(f);
    await pick(f, 2);
    await next(f);
    assert.match(chat(f), has ? /I do have some of your items here/ : /I'm afraid not/);
    await next(f);
    assert.equal(isOpen(f), has);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

test("a scout stops a player with items at the cave; his talk opens the service (236/911325)", async (t) => {
  const f = fixture(t);
  die(f, fight("the Fragment of Seren"), LOST);
  moveTo(f, [2152, 4545, 1]);
  clickLoc(f, [3222], [2150, 4545, 1], "Descend");
  assert.match(chat(f), /Wait! Before you return to the battle, I have some things for you\./);
  assert.equal(f.player.getLocation().getZ(), 1, "not entered");

  f.player.setAttribute(`${SOTE}late-chapter`, 19);
  f.player.setAttribute(`${SOTE}camp-defense-complete`, true);
  const baxtorian = core.NPC.create(core.NpcIdentifiers.BAXTORIAN, new core.Location(2353, 3172, 0));
  const talk = { player: f.player, npc: baxtorian, npcId: baxtorian.getId(), clickType: 1 };
  moveTo(f, [2352, 3171, 0]);
  f.player.getPacketSender().sendInterfaceRemoval();
  PM.emitNpcInteraction({ ...talk, handled: false });
  assert.match(chat(f), /Wait! Before you return to the battle/);
  assert.equal(f.player.getPrivateArea() ?? null, null, "Baxtorian doesn't lead back to the camp");
  stand(f, PASS);
  await PASS.collect(f, "Talk-to");
  assert.match(chat(f), /I've managed to retrieve some of your things/);
  await next(f);
  await claim(f, PASS);
  await PASS.collect(f, "Collect");
  assert.match(chat(f), /I don't have anything for you/);
  moveTo(f, [2152, 4545, 1]);
  clickLoc(f, [3222], [2150, 4545, 1], "Descend");
  assert.equal(MultiChatboxPrompt.getPending(f.player)?.title, "Return to the Temple of Light?", "and now leads back (t5444)");
});

test("the Lletya scout stops a player with items from fighting Arianwyn again", async (t) => {
  const f = fixture(t);
  die(f, fight("Arianwyn"), LOST);
  moveTo(f, [2352, 3171, 0]);
  AreaManager.process(f.player); // to the village under attack, where he waits
  f.player.needsPlacement = false;
  AreaManager.process(f.player);
  tick();
  const arianwyn = f.player.getAttribute(`${SOTE}lletya-arianwyn-npc`);
  for (const part of ["Mourning's End Part I", "Mourning's End Part II"]) quest(part).setStage(f.player, quest(part).completionValue);
  await packet(f, { type: "npc_option", index: arianwyn.getIndex(), clickType: 1 });
  walk(f);
  assert.match(chat(f), /Wait! Before you return to the battle/);
  assert.equal(f.player.getPrivateArea() ?? null, null);
});

test("Brundt keeps a player with items out of the prison; his talk opens the service; Collect with nothing says so", async (t) => {
  const f = fixture(t);
  die(f, fight("the Jormungand"), LOST);
  stand(f, BRUNDT);
  enterPrison(f);
  assert.match(chat(f), /I have some things for you!/);
  assert.ok(f.player.getLocation().getY() < 5000, "not entered");
  await BRUNDT.collect(f, "Talk-to");
  await pick(f, 2);
  await next(f);
  assert.match(chat(f), /I do have some of your items here/);
  await next(f);
  await claim(f, BRUNDT);
  await BRUNDT.collect(f);
  assert.match(chat(f), /I'm afraid I don't have anything for you/);
  stand(f, BRUNDT);
  enterPrison(f);
  assert.ok(f.player.getLocation().getY() > 10000, "back in");
});

test("after a quest reset the longhall's Brundt hands them over: the Island of Stone is out of reach", async (t) => {
  const f = fixture(t);
  die(f, fight("the Jormungand"), LOST);
  quest("The Fremennik Exiles").setStage(f.player, 0);
  moveTo(f, [2658, 3669, 0]);
  await clickNpc(f, { id: 9263, at: [2658, 3668, 0], name: "Brundt the Chieftain" }, "Talk-to");
  await next(f);
  assert.match(chat(f), /I do have some of your items here/);
  await next(f);
  await claim(f, BRUNDT);
  assert.equal(held(BRUNDT, f.player), null);
});

test("Ver Sinhaza's chest is still the Theatre of Blood's when it has nothing of Ranis'", async (t) => {
  const f = fixture(t);
  stand(f, SINHAZA);
  await SINHAZA.collect(f);
  assert.match(f.lines.at(-1), /^The chest seems to be empty\./);
});

/** The boss whose death is fought, by name, near the player. */
function bossOf({ player }, name) {
  const here = player.getLocation();
  return [...core.World.getNpcs()].find((npc) => npc?.isRegistered?.() && npc.getCurrentDefinition(player)?.getName() === name
    && Math.abs(npc.getLocation().getX() - here.getX()) < 60 && Math.abs(npc.getLocation().getY() - here.getY()) < 60);
}

const BOSSES = [["Robert the Strong", "Robert the Strong"], ["Galvek", "Galvek"], ["Ranis Drakan", "Ranis Drakan"],
  ["the Fragment of Seren", "Fragment of Seren"], ["the Jormungand", "The Jormungand"], ["Essyllt", "Essyllt"], ["Arianwyn", "Arianwyn"]];
for (const [name, boss] of BOSSES) {
  test(`${name} falling to the player as they die, from 2 ticks before to 6 after: the items go to the keeper`, (t) => {
    const entry = fight(name);
    const [, service, start, enter] = entry;
    // The boss' death takes the player out of the fight three ticks after its hitpoints reach 0, and the items drop
    // five ticks after the player's death starts: from 4 ticks before the items drop to 4 after.
    for (let offset = -2; offset <= 6; offset++) {
      const f = fixture(t);
      const { player } = f;
      moveTo(f, start);
      enter(player);
      tick(2);
      player.getInventory().resetItems();
      give(LOST)(player);
      player.setSkullTimer(100);
      const npc = bossOf(f, boss);
      assert.ok(npc, `${boss} is there`);
      const kill = () => {
        npc.getCombat().addDamage(player, npc.getHitpoints());
        npc.setHitpoints(0);
      };
      const floor = new Set(core.World.getItems());
      if (offset <= 0) kill();
      tick(-Math.min(offset, 0));
      player.appendDeath();
      if (offset > 0) {
        tick(offset);
        kill();
      }
      tick(14 - Math.max(offset, 0));
      const lying = [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval() && item.getItem().getId() !== BONES);
      assert.deepEqual([stored(service, player), grave(player), pile(lying)], [LOST, null, {}], `boss at ${offset}`);
      if (name === "Galvek" && offset === 0) {
        // Wiki (Dragon Slayer II): dying together with him, he needn't be fought again.
        assert.equal(player.getAttribute("dragon-slayer-ii:galvek-defeated"), true);
      }
    }
  });
}

test("a death that begins outside a fight isn't its keeper's, wherever the player is when the items drop", (t) => {
  for (const name of ["Robert the Strong", "the Fragment of Seren"]) {
    const [, service, start, enter] = fight(name);
    const f = fixture(t);
    const { player } = f;
    give(LOST)(player);
    player.setSkullTimer(100);
    player.appendDeath();
    moveTo(f, start);
    enter(player);
    tick(14);
    assert.equal(held(service, player), null, name);
    assert.ok(grave(player), `${name}: a grave instead`);
  }
});

test("after a Fragment death the scout's cave asks to go back, and Yes is her fight again (236/911325 t5443-5449)", async (t) => {
  const f = fixture(t);
  die(f, fight("the Fragment of Seren"), {});
  moveTo(f, [2152, 4545, 1]);
  clickLoc(f, [3222], [2150, 4545, 1], "Descend");
  assert.deepEqual(MultiChatboxPrompt.getPending(f.player), { title: "Return to the Temple of Light?", options: ["Yes.", "No."] });
  await pick(f, 2);
  tick(2);
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "No stays");
  clickLoc(f, [3222], [2150, 4545, 1], "Descend");
  f.lines.length = 0;
  await pick(f, 1);
  tick(2);
  assert.equal(f.player.getPrivateArea()?.constructor.name, "FragmentArea");
  assert.ok(bossOf(f, "Fragment of Seren"), "she is there");
  assert.ok(!f.lines.some((line) => line.startsWith("The Fragment of Seren emerges")), "no intro: straight to the fight");
});

for (const name of ["the dwarven camp's siege", "Essyllt"]) {
  test(`after a death in ${name} the scout's cave leads down to the dwarven camp (Wiki)`, (t) => {
    const f = fixture(t);
    die(f, fight(name), {});
    assert.equal(bossOf(f, "Baxtorian"), undefined, "nobody to lead back where they stand up");
    moveTo(f, [2152, 4545, 1]);
    clickLoc(f, [3222], [2150, 4545, 1], "Descend");
    tick(4);
    assert.equal(f.player.getPrivateArea()?.constructor.name, "DwarvenCampArea");
    assert.equal(String(f.player.getLocation()), String(new core.Location(2464, 6082, 0)), "by the camp's cave (t3178)");
    if (name === "Essyllt") assert.match(chat(f), /./, "Elena calls him out again");
    else assert.ok(bossOf(f, "Baxtorian"), "Baxtorian, who starts the siege again");
  });
}

for (const [when, stage, extra] of [
  ["before her first fight (Iorwerth's scene comes first, 236/911325 t4176-4189)", 190, { "late-chapter": 19, "camp-defense-complete": true, "camp-battle": true }],
  ["while the charges are still to be placed (t3170-3178)", 180, {}],
]) {
  test(`the scout's cave leads down to the dwarven camp ${when}, without the Fragment's question`, (t) => {
    const f = fixture(t);
    quest("Song of the Elves").setStage(f.player, stage);
    for (const [key, value] of Object.entries(extra)) f.player.setAttribute(`${SOTE}${key}`, value);
    moveTo(f, [2152, 4545, 1]);
    clickLoc(f, [3222], [2150, 4545, 1], "Descend");
    tick(4);
    assert.equal(MultiChatboxPrompt.getPending(f.player), null);
    assert.equal(f.player.getPrivateArea()?.constructor.name, "DwarvenCampArea");
  });
}

test("after the cave route to the camp, Elena holds the explosive potions until Baxtorian has spoken (236/911325 t3225-3247)", async (t) => {
  const f = fixture(t);
  quest("Song of the Elves").setStage(f.player, 180);
  moveTo(f, [2152, 4545, 1]);
  clickLoc(f, [3222], [2150, 4545, 1], "Descend");
  tick(4);
  assert.equal(f.player.getPrivateArea()?.constructor.name, "DwarvenCampArea");
  f.player.needsPlacement = false; // the client has been placed
  const elena = { id: core.NpcIdentifiers.ELENA_3, at: [2454, 6091, 0], name: "Elena" };
  // The camp's paths wind round its tents: keep walking until the chat opens.
  const talk = async (npc) => {
    await clickNpc(f, npc, "Talk-to");
    for (let i = 0; i < 6 && !f.player.getDialogueManager().getCurrent(); i++) walk(f);
  };
  await talk(elena);
  assert.match(chat(f), /Baxtorian wants to talk to you/);
  while (f.player.getDialogueManager().getCurrent()) await next(f);
  assert.equal(f.player.getAttribute(`${SOTE}camp-explosives`) ?? null, null, "no potions yet");
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.EXPLOSIVE_POTION_3), 0);
  await talk({ id: core.NpcIdentifiers.BAXTORIAN_2, at: [2444, 6092, 0], name: "Baxtorian" });
  assert.match(chat(f), /You made it/);
  assert.equal(f.player.getAttribute(`${SOTE}camp-baxtorian-briefed`), true);
  f.player.getDialogueManager().close?.();
  tick();
  await talk(elena);
  assert.doesNotMatch(chat(f), /Baxtorian wants to talk to you/);
  assert.ok(f.player.getDialogueManager().getCurrent(), "her supply talk opens");
});

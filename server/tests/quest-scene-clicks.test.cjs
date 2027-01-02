// Escape, the run orb, a quest list row, a side tab, a walk, a world click, an emote, All Settings with its cross, the character
// summary, a minigame's Teleport, a typed ::settings and a key that walks, during a quest scene's lines
// (holdSceneClicks in plugins/quests/QuestScenes.js). Each scene goes on only from its line's continue, so a click that
// closed one left the player held in the scene. Real players, packets, dialogue and maps.
// From server/: node --test tests/quest-scene-clicks.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STATE_ATTRIBUTE, STAGE: BCS } = require("../plugins/quests/beneathcursedsands/Common.BeneathCursedSands");
const Hallowvale = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const CUTSCENE = 542, RUN_VARP = 173, QUEST_LIST = 399, QUEST_ROW = 1, EMOTES = 216, COINS = 995;
const ICTHLARIN_VARBITS = "icthlarins-little-helper:varbits";
let api;

before(async () => {
  await h.setup([[2598, 3084], [3315, 2778], [2795, 3420], [3609, 3186], [3522, 3357], [3572, 3331], [3391, 3480], [3617, 3530],
    [3378, 2792], [3340, 2725], [3412, 2848], [3437, 9245], [3400, 9248], [2809, 3354], [3158, 3430], [2333, 4646], [1465, 9632],
    [1615, 4828], [2647, 3221], [3107, 9563], [3214, 3425], [3281, 2772], [3290, 2804], [3511, 2970], [3306, 9199], [3087, 9260], [2958, 5809], [2081, 5344],
    [3277, 9171], [1650, 3093], [1650, 9493], [3601, 9484], [3222, 3218], [1684, 2974], [1366, 3367]], { definitions: true });
  api = h.PM.createApi("QuestSceneClicksTest");
  // The world tick's part the harness leaves out: a scene's own NPCs near the player, and their walks.
  const tick = h.tick;
  h.tick = (f) => {
    tick(f);
    const own = [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player || f.npcs.includes(npc));
    h.core.World.updateLocalNpcs(f.player, own);
    for (const npc of own) {
      npc.setNeedsPlacement(false);
      npc.getMovementQueue().process();
    }
  };
});
after(() => h.teardown());

const action = (npcId, stepId) => (f) => { api.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId, stepId }); };
const talk = (id, tile) => (f) => h.talk(f, h.spawn(f, id, tile));
const start = (npc) => (f) => { api.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: h.core.NpcIdentifiers[npc] }); };
const objectId = (id) => typeof id === "string" ? h.core.ObjectIdentifiers[id] : id;
const click = (id, option, [x, y, z]) => (f) => {
  const location = new h.core.Location(x, y, z);
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: new h.core.GameObject(objectId(id), location, 10, 0, null), objectId: objectId(id),
    location, definition: h.core.ObjectDefinition.forId(objectId(id)), clickType: 1, option, handled: false }), true);
};
/** Charcoal on the papyrus in `slot`, with the sketches already made in their own. */
const sketch = (slot, made) => (f) => {
  const inventory = f.player.getInventory(), CHARCOAL = 973, PAPYRUS = 970;
  inventory.set(14, new h.core.Item(CHARCOAL, 1));
  for (const at of [15, 16, 17]) inventory.set(at, new h.core.Item(made[at] ?? PAPYRUS, 1));
  h.PM.emitItemOnItem({ player: f.player, usedItem: inventory.getItems()[14], usedItemId: CHARCOAL, usedItemSlot: 14,
    usedWithItem: inventory.getItems()[slot], usedWithItemId: PAPYRUS, usedWithItemSlot: slot, handled: false });
};
const hallowvale = (stage, varbits = {}) => ({ key: "darkness_of_hallowvale", stage, attributes: {
  [Hallowvale.SAVE_VERSION_ATTRIBUTE]: 1, [Hallowvale.VARS_ATTRIBUTE]: { ...Hallowvale.impliedVarbits(stage), ...varbits } } });
const { STAGE: DOH, VARBIT: DOH_VARBIT } = Hallowvale;

/** A vyrewatch beside the player takes an interest in them. */
function vyrewatch(f) {
  h.spawn(f, 3717, [3609, 3187, 0]);
  const random = Math.random;
  Math.random = () => 0;
  try { for (let i = 0; i < 2; i++) AreaManager.process(f.player); } finally { Math.random = random; }
}

/** Into Klenter's pyramid with the cat, then the eastern room's door. */
async function ceremony(f) {
  const { VARBIT } = require("../plugins/quests/icthlarin/State.IcthlarinsLittleHelper");
  f.player.setAttribute(ICTHLARIN_VARBITS, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, [VARBIT.PRIESTS]: 1 });
  api.emitCustomEvent("pets:summon", { player: f.player, itemId: 1562, summoned: false, following: false });
  await h.dispatch(f, { type: "object_option", id: 6614, x: 3294, y: 2778, clickType: 1 });
  for (let i = 0; i < 60 && !f.player.getArea()?.sourceTile; i++) h.shown(f)?.text ? await h.continueLine(f) : h.tick(f);
  h.ticks(f, 3);
  const area = f.player.getArea();
  f.player.moveTo(area.sourceTile(3306, 9200, 0));
  h.tick(f);
  const door = area.sourceTile(3306, 9199, 0);
  await h.dispatch(f, { type: "object_option", id: 44060, x: door.getX(), y: door.getY(), clickType: 1 });
}

/** Imbued barronite on the sacred forge. */
function forge(f) {
  const FORGE = 41411, location = new h.core.Location(2959, 5809, 0);
  h.PM.emitItemOnObject({ player: f.player, itemId: h.core.ItemIdentifiers.IMBUED_BARRONITE, objectId: FORGE, location,
    object: new h.core.GameObject(FORGE, location, 10, 0, null), definition: h.core.ObjectDefinition.forId(FORGE), handled: false });
}

/** A login in the safe house, then Vibia there. */
async function safehouse(f) {
  const VIBIA_INSIDE = 14303;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.ticks(f, 3);
  await h.talk(f, [...h.core.World.getNpcs()].find((npc) => npc?.getId() === VIBIA_INSIDE && npc.getOwner?.() === f.player));
}

/** Into the tomb's copy and through its upper door. */
async function championDoor(f) {
  const { LOC } = require("../plugins/quests/beneathcursedsands/Common.BeneathCursedSands");
  await h.clickObject(f, LOC.TOMB_ENTRANCE, [3408, 2847]);
  for (let i = 0; i < 60 && (h.shown(f) || f.player.getLocation().getX() < 6400); i++) h.shown(f)?.text ? await h.continueLine(f) : h.tick(f);
  h.ticks(f, 3);
  const off = [f.player.getLocation().getX() - 3445, f.player.getLocation().getY() - 9248];
  f.player.moveTo(new h.core.Location(3433 + off[0], 9248 + off[1], 2));
  h.tick(f);
  await h.clickObject(f, LOC.DOOR_UPPER_OUTER, [3432 + off[0], 9248 + off[1], 2]);
}

/** `held`: the lines the scene waits on; `done`: the stage it leaves the player at. */
const SCENES = [
  { name: "Animal Magnetism, the chicken chase", key: "animal_magnetism", at: [3618, 3530, 0], stage: 80, amulet: true, done: 100, held: 10,
    quests: ["the_restless_ghost", "ernest_the_chicken", "priest_in_peril"], start: talk(4415, [3617, 3530, 0]) },
  { name: "Beneath Cursed Sands, the necropolis", key: "beneath_cursed_sands", at: [3379, 2792, 0], stage: BCS.CAMP, done: BCS.NECROPOLIS, held: 7,
    quests: ["contact"], start: (f) => talk(require("../plugins/quests/beneathcursedsands/Common.BeneathCursedSands").NPC.MAISA_CAMP, [3378, 2792, 0])(f), pick: "Let's go." },
  { name: "Beneath Cursed Sands, the champion", key: "beneath_cursed_sands", at: [3412, 2848, 0], stage: BCS.UPPER_DOOR, done: BCS.CHAMPION, held: 6,
    quests: ["contact"], attributes: { [STATE_ATTRIBUTE]: 0 }, start: championDoor },
  { name: "Contact!, the bridge", key: "contact", at: [3281, 2772, 0], stage: 10, done: 20, held: 11, start: action(4206, "DFAYNr") },
  { name: "Contact!, Osman and Jex", key: "contact", at: [3281, 2772, 0], stage: 70, done: 90, held: 2, start: action(4206, "CtRXdK") },
  { name: "Darkness of Hallowvale, the werewolves", ...hallowvale(DOH.DREZEL_TALKED, { [DOH_VARBIT.BUSH]: 1 }), at: [3391, 3480, 0], done: DOH.WEREWOLVES_SEEN,
    held: 5, start: click(17989, "Search", [3391, 3481, 0]) },
  { name: "Darkness of Hallowvale, the western sketch", ...hallowvale(DOH.NORTH_SKETCHED, { [DOH_VARBIT.SAFALAAN_VISIBLE]: 2 }), at: [3522, 3357, 0],
    done: DOH.WEST_SKETCHED, held: 10, start: sketch(15, { 17: 9646 }) },
  { name: "Darkness of Hallowvale, the ambush and Sarius", ...hallowvale(DOH.WEST_SKETCHED, { [DOH_VARBIT.SAFALAAN_VISIBLE]: 2 }), at: [3572, 3331, 0],
    done: DOH.SARIUS_TALKED, held: 3, start: sketch(16, { 15: 9647, 17: 9646 }) },
  { name: "Defender of Varrock, the dream", key: "defender_of_varrock", at: [2958, 5809, 0], stage: 34, done: 36, held: 13, items: ["IMBUED_BARRONITE"], start: forge },
  { name: "Defender of Varrock, the finale", key: "defender_of_varrock", at: [3214, 3425, 0], stage: 50, done: 56, held: 6,
    start: action(5215, "eUroT0") },
  { name: "Desert Treasure II, the vault", key: "desert_treasure_ii", at: [3511, 2971, 0], stage: 1, done: 1, held: 1,
    attributes: { "desert-treasure-ii:vault-scene": true }, start: click("VAULT_DOOR_2", "Open", [3511, 2970, 0]) },
  { name: "Desert Treasure II, the altar", key: "desert_treasure_ii", at: [3087, 9260, 0], stage: 7, done: 7, held: 12,
    attributes: { "desert-treasure-ii:final-cell-active": true, "desert-treasure-ii:final-cell-chest": true }, start: click("ALTAR_91", "Inspect", [3086, 9259, 0]) },
  { name: "Enlightened Journey, the first experiment", key: "enlightened_journey", at: [2809, 3355, 0], stage: 20, done: 40, held: 6, items: ["ORIGAMI_BALLOON"],
    start: start("AUGUSTE") },
  { name: "Enlightened Journey, the second experiment", key: "enlightened_journey", at: [2809, 3355, 0], stage: 40, done: 60, held: 1,
    items: ["PAPYRUS", "PAPYRUS", "POTATOES_10_"], start: start("AUGUSTE"), pick: "Yes, I have them here." },
  { name: "The Hand in the Sand, the sandpit", key: "hand_in_the_sand", at: [2598, 3084, 0], stage: 130, done: 140, held: 2, items: ["BUCKET_OF_SAND"],
    start: async (f) => {
      f.player.getInventory().adds(h.core.ItemIdentifiers.EARTH_RUNE, 5);
      await h.clickObject(f, 6847, [2598, 3085]);
    } },
  { name: "Icthlarin's Little Helper, the ceremony", key: "ictlharins_little_helper", at: [3294, 2779, 0], stage: 19, done: 22, held: 14, quests: ["gertrudes_cat"],
    items: ["HOLY_SYMBOL_3"], start: ceremony },
  { name: "Icthlarin's Little Helper, the last flashback", key: "ictlharins_little_helper", at: [3294, 2779, 0], stage: 24, done: 25, held: 6, quests: ["gertrudes_cat"],
    items: ["HOLY_SYMBOL_3"], start: ceremony },
  { name: "The Final Dawn, the safe house trap", key: "the_final_dawn", at: [1651, 3094, 0], stage: 22, done: 23, held: 4, quests: ["the_heart_of_darkness"],
    items: ["EMPTY_SACK", "MAKESHIFT_BLACKJACK"], start: safehouse },
  { name: "The Final Dawn, Janus' interrogation", key: "the_final_dawn", at: [1644, 3092, 0], stage: 24, done: 25, held: 8, quests: ["the_heart_of_darkness"],
    start: (f) => h.clickObject(f, 56512, [1643, 3092]) },
  { name: "Misthalin Mystery, the first night", key: "misthalin_mystery", at: [1615, 4828, 0], stage: 15, done: 20, held: 21,
    start: (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false }); } },
  { name: "Perilous Moons, the Eclipse Moon", key: "perilous_moons", at: [1465, 9632, 0], stage: 28, done: 29, held: 3, attributes: { "moons-of-peril:no-warning": true },
    start: (f) => { require("../plugins/bosses/moonsofperil/Arena.MoonsOfPeril").enter(f.player, "eclipse"); } },
  { name: "Romeo & Juliet, Juliet's room", key: "romeo_and_juliet", at: [3158, 3426, 1], stage: 50, done: 60, held: 15, items: ["CADAVA_POTION"], start: action(6268, "LEub3y") },
  { name: "Romeo & Juliet, the crypt", key: "romeo_and_juliet", at: [3215, 3425, 0], stage: 60, done: 100, held: 12, start: action(5037, "UCaOJi") },
  { name: "Temple of the Eye, the incantation", key: "temple_of_the_eye", at: [3104, 9570, 0], stage: 85, done: 100, held: 24, start: (f) => action(h.core.NpcIdentifiers.ARCHMAGE_SEDRIDOR, "DLPFdT")(f) },
  { name: "Tower of Life, the creation", key: "tower_of_life", at: [2648, 3221, 2], stage: 10, done: 11, held: 42, start: click(17974, "Climb-up", [2647, 3221, 2]) },
  { name: "Vale Totems, the break scene", key: "vale_totems", at: [1366, 3367, 0], stage: 20, done: 30, held: 2, start: talk(14577, [1366, 3366, 0]) },
];

const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const inScene = (f) => blocked(f) || f.player.getPacketSender().getVarbit(CUTSCENE) === 1;
const waiting = (f) => !!h.shown(f)?.text && f.player.getDialogueManager().isActive();
const widget = (group, child, op, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: op, opId: op, slot: 0, ...extra });
const CLICKS = {
  Escape: () => ({ type: "interface_close" }),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }),
  "a quest list row": () => widget(QUEST_LIST, 7, 2, { slot: QUEST_ROW }),
  "a side tab": () => widget(EMOTES, 2, 1),
  "a spell": () => {
    const { widgetId } = h.core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return widget(widgetId >>> 16, widgetId & 0xffff, 1, { slot: -1 });
  },
  "a walk": (f) => ({ type: "move", worldX: f.player.getLocation().getX() + 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false }),
  "a world click": (f) => ({ type: "object_option", id: 1, x: f.player.getLocation().getX() + 1, y: f.player.getLocation().getY(), clickType: 1 }),
  "an emote": () => ({ type: "emote", index: 0, loop: false }),
  "All Settings and its cross": () => [widget(116, 32, 1), settingsCross],
  "the collection log's row": () => widget(712, 3, 1, { slot: 6 }),
  "a minigame's Teleport": () => widget(76, 32, 1, { slot: 1 }),
  "::settings and its cross": () => [{ type: "chat", messageType: "public", text: "::settings" }, settingsCross],
  "a key that walks": () => ({ type: "movement_input", seq: ++keySequence, dx: 0, dy: -256, rotation: 0, duration: 20, active: true, running: false }),
};
const isUp = (f, window) => f.player.getPacketSender().subInterfaceTargets.has(window);
/** All Settings' cross, for a player who has the window up. */
const settingsCross = (f) => isUp(f, 134) ? widget(134, 4, 1) : [];
let keySequence = 0;

/** Sends the packet, or several one after another, and runs the turn's queue, where a widget click is handled. */
async function send(f, packets) {
  for (const packet of [packets].flat()) {
    await f.connection.dispatch([typeof packet === "function" ? packet(f) : packet].flat());
    f.connection.processTurnPackets();
  }
}
async function begin(t, scene) {
  h.key = scene.key;
  const f = h.actor(t, { at: scene.at, stage: scene.stage, amulet: scene.amulet, done: scene.quests ?? [], attributes: scene.attributes,
    items: [COINS, ...(scene.items ?? []).map((name) => h.core.ItemIdentifiers[name])] });
  // The stage change can rewrite what a save would hold.
  for (const [key, value] of Object.entries(scene.attributes ?? {})) f.player.setAttribute(key, value);
  await scene.start(f);
  return f;
}
async function step(f, scene) {
  const line = h.shown(f);
  if (line?.who === "menu") return h.choose(f, scene.pick ?? line.text.split("|")[0]);
  return waiting(f) ? h.continueLine(f) : h.tick(f);
}

for (const scene of SCENES) {
  test(`${scene.name}: no click closes a line the scene waits on`, async (t) => {
    const f = await begin(t, scene);
    const lines = new Set();
    let clear = 0;
    for (let i = 0; i < 400 && clear < 15; i++) {
      if (inScene(f) && waiting(f) && h.shown(f).who !== "menu") {
        const line = f.player.getDialogueManager().getCurrent(), { text } = h.shown(f);
        if (!lines.has(text)) {
          lines.add(text);
          for (const [name, packet] of Object.entries(CLICKS)) {
            await send(f, packet(f));
            assert.ok(f.player.getDialogueManager().getCurrent() === line && f.player.getPacketSender().getChatboxGroupId() !== -1, `"${text}" after ${name}`);
          }
        }
      }
      await step(f, scene);
      clear = inScene(f) || h.stage(f) !== scene.done ? 0 : clear + 1;
    }
    assert.equal(h.stage(f), scene.done);
    assert.equal(inScene(f), false);
    assert.equal(lines.size, scene.held);
  });
}

test("Vale Totems: Escape and an object click leave the break scene's line up, and the scene goes on", async (t) => {
  const scene = SCENES.find((entry) => entry.name === "Vale Totems, the break scene");
  const f = await begin(t, { ...scene, items: ["LOBSTER"] });
  for (let i = 0; i < 100 && h.shown(f)?.text !== "It's a beautiful totem."; i++) await step(f, scene);
  assert.equal(h.shown(f)?.text, "It's a beautiful totem.");
  assert.equal(blocked(f), true, "held by the scene");
  const line = f.player.getDialogueManager().getCurrent();
  const LOBSTER = h.core.ItemIdentifiers.LOBSTER;
  const slot = f.player.getInventory().getSlotForItemId(LOBSTER);
  assert.ok(slot >= 0, "carries food");
  const PACK = 149;
  const eat = { type: "widget_action", widgetId: PACK << 16, groupId: PACK, childId: 0, buttonNum: 2, opId: 2, slot,
    itemId: LOBSTER, option: "Eat" };
  // The scene closes the inventory tab, so a player has no food to click: the two Eat packets check the server side only.
  for (const [name, packet] of [
    ["Escape", CLICKS.Escape()],
    ["a pack Eat packet", eat],
    ["an inventory Eat packet", { type: "inventory_action", widgetId: 3214, slot, itemId: LOBSTER, option: "Eat" }],
    ["an object click", CLICKS["a world click"](f)],
  ]) {
    await send(f, packet);
    assert.equal(f.player.getDialogueManager().getCurrent(), line, `${name} leaves the line up`);
    assert.notEqual(f.player.getPacketSender().getChatboxGroupId(), -1, `${name} leaves its chat open`);
    assert.equal(f.player.getInventory().getAmount(LOBSTER), 1, `${name} leaves the food`);
  }
  for (let i = 0; i < 200 && inScene(f); i++) await step(f, scene);
  assert.equal(inScene(f), false, "the scene ends");
  assert.equal(blocked(f), false, "the player is released");
  assert.equal(h.stage(f), 30);
  assert.equal(h.shown(f)?.text, "Uh oh! The funny man broke the totem!", "Isadora's talk follows");
});

test("Romeo & Juliet: a window left open from before the scene closes no line with its cross or button", async (t) => {
  const scene = SCENES.find((entry) => entry.name === "Romeo & Juliet, Juliet's room");
  for (const [name, opener, closer] of [["All Settings", widget(116, 32, 1), widget(134, 4, 1)], ["an Achievement Diary", widget(259, 2, 1), widget(741, 205, 1)],
    ["Combat Achievements", widget(712, 3, 1, { slot: 5 }), widget(717, 8, 1)]]) {
    const f = await begin(t, { ...scene, start: async (f) => { await send(f, opener); await scene.start(f); } });
    for (let i = 0; i < 100 && !(inScene(f) && waiting(f) && h.shown(f).who !== "menu"); i++) await step(f, scene);
    assert.equal(isUp(f, closer.groupId), true, `${name} is still up`);
    const line = f.player.getDialogueManager().getCurrent();
    await send(f, closer);
    assert.ok(f.player.getDialogueManager().getCurrent() === line && f.player.getPacketSender().getChatboxGroupId() !== -1, name);
  }
});

const HELD_BOX = (f) => f.player.getDialogueManager().isActive() && blocked(f);
for (const [name, scene] of [
  ["the vyrewatch's words", { ...hallowvale(DOH.SENT_BACK), at: [3609, 3186, 0], start: vyrewatch, over: (f) => h.shown(f)?.who === "menu" }],
  ["the searched bush", { ...hallowvale(DOH.DREZEL_TALKED, { [DOH_VARBIT.BUSH]: 1 }), at: [3391, 3480, 0], start: click(17989, "Search", [3391, 3481, 0]),
    over: (f) => f.player.getPrivateArea() !== null }],
]) {
  test(`Darkness of Hallowvale, ${name}: no click closes the box that lets the player go on`, async (t) => {
    const f = await begin(t, scene);
    let boxes = 0;
    for (let i = 0; i < 40 && !scene.over(f); i++) {
      if (HELD_BOX(f)) {
        boxes++;
        for (const packet of Object.values(CLICKS)) await send(f, packet(f));
        assert.ok(HELD_BOX(f));
      }
      h.tick(f);
    }
    assert.ok(boxes > 0);
    assert.equal(scene.over(f), true);
  });
}

test("the vyrewatch's menu can still be walked off", async (t) => {
  const f = await begin(t, { ...hallowvale(DOH.SENT_BACK), at: [3609, 3186, 0], start: vyrewatch });
  for (let i = 0; i < 40 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  assert.equal(h.shown(f)?.who, "menu");
  await send(f, CLICKS["a walk"](f));
  h.tick(f);
  assert.notEqual(h.shown(f)?.who, "menu");
});

test("outside a scene an emote closes the open line, however it is sent", async (t) => {
  for (const name of ["a side tab", "an emote"]) {
    const f = await begin(t, { key: "contact", at: [3222, 3218, 0], stage: 0, start: () => {} });
    f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "A line.")));
    assert.equal(f.player.getDialogueManager().isActive(), true);
    await send(f, CLICKS[name](f));
    assert.equal(f.player.getDialogueManager().isActive(), false, name);
  }
});

/** Ways out of a scene other than its own end: the player is free there, with nothing of the scene left on them. */
const LUMBRIDGE = [3222, 3218, 0], AFTER_TICKS = 20, MET_DEATH = "account:onboarded";
const WAYS_OUT = {
  "a death": (f) => f.player.setHitpoints(0),
  "a move out": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
};
const MOMENTS = {
  "as it starts": (f) => blocked(f),
  "at a line in its copy": (f) => inScene(f) && waiting(f) && f.player.getPrivateArea() !== null,
};
async function isFree(f, what) {
  assert.equal(inScene(f), false, `${what}: the controls are back`);
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "A line.")));
  await send(f, CLICKS.Escape());
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: Escape closes a chat`);
  const running = f.player.isRunningReturn();
  await send(f, CLICKS["the run orb"](f));
  assert.equal(f.player.isRunningReturn(), !running, `${what}: the run orb switches`);
  const x = f.player.getLocation().getX();
  await send(f, CLICKS["a walk"](f));
  h.ticks(f, 2);
  assert.equal(f.player.getLocation().getX(), x + 1, `${what}: a click walks`);
}
/** The stage each is left at: the scene plays again, but for the second experiment, done by its one line. */
const LEFT_AT = {
  "Enlightened Journey, the first experiment": () => 20,
  "Enlightened Journey, the second experiment": (when) => when === "as it starts" ? 40 : 60,
  "Temple of the Eye, the incantation": () => 90,
  "Tower of Life, the creation": () => 10,
};
for (const [name, stage] of Object.entries(LEFT_AT)) {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    test(`${name}: ${way} leaves nothing of the scene on the player`, async (t) => {
      const scene = SCENES.find((entry) => entry.name === name);
      for (const [when, reached] of Object.entries(MOMENTS)) {
        // Before its copy there is nowhere to be moved out of.
        if (way === "a move out" && when === "as it starts") continue;
        const f = await begin(t, scene);
        f.player.setAttribute(MET_DEATH, true);
        for (let i = 0; i < 100 && !reached(f); i++) await step(f, scene);
        assert.equal(reached(f), true, when);
        leave(f);
        h.ticks(f, AFTER_TICKS);
        assert.equal(h.stage(f), stage(when));
        await isFree(f, when);
      }
    });
  }
}

test("The Ribbiting Tale: no click closes the box while Marcellus checks the dung", async (t) => {
  const DUNG_CHECK = "Marcellus goes to check on the dung...", HELD_TICKS = 4;
  for (const [name, packet] of Object.entries(CLICKS)) {
    const f = await begin(t, { key: "the_ribbiting_tale_of_a_lily_pad_labour_dispute", at: [1684, 2973, 0], stage: 28, quests: ["children_of_the_sun"],
      start: talk(13401, [1684, 2974, 0]) });
    for (let i = 0; i < 40 && !blocked(f); i++) await step(f, {});
    assert.equal(blocked(f), true);
    for (let i = 0; blocked(f); i++) {
      assert.ok(i <= HELD_TICKS);
      await send(f, packet(f));
      assert.equal(f.player.getDialogueManager().isActive(), true, name);
      h.tick(f);
    }
    assert.equal(h.shown(f)?.text, DUNG_CHECK, name);
    await send(f, CLICKS.Escape());
    assert.equal(h.shown(f), null, "with the light back it closes as any box");
  }
});

test("Temple of the Eye, the arrival: a move out leaves nothing of the scene on the player", async (t) => {
  const PORTAL_OPEN = 95, scene = SCENES.find((entry) => entry.key === "temple_of_the_eye");
  for (const [when, reached] of [["before its first line", (f) => blocked(f)], ["at a line", (f) => blocked(f) && !!h.shown(f)?.text]]) {
    const f = await begin(t, scene);
    for (let i = 0; i < 200 && !(h.stage(f) === PORTAL_OPEN && reached(f)); i++) await step(f, scene);
    assert.equal(h.stage(f), PORTAL_OPEN);
    WAYS_OUT["a move out"](f);
    h.ticks(f, AFTER_TICKS);
    await isFree(f, when);
  }
});

test("Temple of the Eye: a death in the arrival, the vision, the rift's opening or its closing lets the player go", async (t) => {
  const scene = SCENES.find((entry) => entry.key === "temple_of_the_eye"), PERSTEN = 11438, GREAT_GUARDIAN = 11456, MEDIUM_CELL = 70;
  const login = (f) => {
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    h.ticks(f, 3);
  };
  const temple = { key: scene.key, at: [3601, 9484, 0] };
  const vision = { ...temple, stage: 105, start: (f) => { login(f); action(PERSTEN, "Wc3Ys0")(f); } };
  const closing = { ...temple, stage: 115, items: ["ELEMENTAL_GUARDIAN_STONE"], start: async (f) => {
    f.player.setAttribute("temple-of-the-eye:tutorial", MEDIUM_CELL);
    login(f);
    await h.talk(f, [...h.core.World.getNpcs()].find((npc) => npc?.getId() === GREAT_GUARDIAN && npc.getOwner?.() === f.player));
  } };
  for (const [from, line, stage] of [[scene, /^Where are we\?/, 95], [vision, /^Saradomin be with you\./, 105], [vision, /^Persten!/, 110], [closing, /^We are safe, for now\./, 120]]) {
    const f = await begin(t, from);
    f.player.setAttribute(MET_DEATH, true);
    for (let i = 0; i < 400 && !line.test(h.shown(f)?.text ?? ""); i++) await step(f, from);
    assert.match(h.shown(f)?.text ?? "", line);
    assert.equal(inScene(f), true);
    WAYS_OUT["a death"](f);
    h.ticks(f, AFTER_TICKS);
    assert.equal(h.stage(f), stage);
    assert.equal(f.player.getPrivateArea(), null, "it does not pull them back");
    await isFree(f, String(line));
  }
});

test("Temple of the Eye: a first death in the incantation stays in Death's Office", async (t) => {
  const scene = SCENES.find((entry) => entry.key === "temple_of_the_eye");
  const f = await begin(t, { ...scene, items: ["PAPYRUS", "PAPYRUS", "PAPYRUS", "PAPYRUS"] });
  for (let i = 0; i < 100 && !MOMENTS["at a line in its copy"](f); i++) await step(f, scene);
  WAYS_OUT["a death"](f);
  h.ticks(f, AFTER_TICKS);
  assert.match(h.shown(f)?.text ?? "", /^So, mortal/);
  assert.equal(inScene(f), false);
});

test("The Hand in the Sand: Escape at the bell does not keep Zavistic's next line from coming", async (t) => {
  const scene = SCENES.find((entry) => entry.key === "hand_in_the_sand");
  const f = await begin(t, scene);
  for (let i = 0; i < 200 && !f.player.getPrivateArea(); i++) await step(f, scene);
  for (let i = 0; i < 200 && f.player.getPrivateArea(); i++) await step(f, scene);
  assert.equal(inScene(f), false);
  let ticks = 0;
  for (; ticks < 6 && !h.shown(f)?.text; ticks++) {
    await send(f, CLICKS.Escape());
    h.tick(f);
  }
  assert.ok(ticks > 0 && h.shown(f)?.text, "his line comes");
  await send(f, CLICKS.Escape());
  assert.equal(h.shown(f), null, "and can be closed again");
});

// ---- The side panels of every kind of world ---------------------------------------------------------------------------------------

const JOURNAL = 629, ORBS = [160, 895, 897, 898], TABS = [JOURNAL, 116, 162, 182, 239, 320, 429, 593, 707, 727];
/** Where the journal, the channels tab and a Group Ironman's show their page, and the middle of the screen. */
const PAGES = [(JOURNAL << 16) | 43, (707 << 16) | 7, (727 << 16) | 8], MIDDLE = (161 << 16) | 16;
/** What still opens over a scene, with a cross of its own that works there: the skill guide, the world map, the Activity Adviser and the report window. */
const OWN_CROSS = [860, 595, 372, 875];
/** What such a button may bring up beside the line: friends and ignore, the house's options, the orbs, the XP tracker, the notices. */
const SIDE = [429, 432, 370, 160, 729, 660];
/** A Group Ironman whose group is formed: only their page has the button for the group's settings. */
const GROUP_IRONMAN = {
  attributes: { "ironman:mode": "group" }, tabs: [727], page: 726,
  before(t) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scene-group-"));
    const stores = [require("../plugins/interface/Grouping.plugin")._test.Store, require("../plugins/modes/GroupIronman.plugin")._test.Store];
    stores.forEach((store, i) => { process.env[store.FILE_ENV] = path.join(folder, `${i}.json`); store.reset(); });
    t.after(() => {
      for (const store of stores) { delete process.env[store.FILE_ENV]; store.reset(); }
      fs.rmSync(folder, { recursive: true, force: true });
    });
  },
  ready(player) {
    const { Common, Store } = require("../plugins/modes/GroupIronman.plugin")._test;
    api.emitCustomEvent("grouping:create", { player });
    Store.update(Object.assign(Store.ensure(Common.groupOf(player).group.id, "ranked"), { formed: 1 }));
  },
};
const WORLDS = {
  "an ordinary world, a new player's Adventure Paths": { attributes: { "tutorial-island:experience": "new", "tutorial-island:progress": 1000 }, page: 644, tabs: TABS },
  "a world with the custom character summary": { plugin: ["interface/CustomCharacterSummary.entry", { plugins: { CustomCharacterSummary: true } }], page: 30015 },
  "Shattered Relics": { profile: "league", attributes: { "league:type": 3 }, page: 736 },
  "Raging Echoes": { profile: "league", attributes: { "league:type": 5 }, page: 656 },
  "Demonic Pacts": { profile: "league", attributes: { "league:type": 6 }, page: 656 },
  "a Grid Master world": { plugin: ["modes/GridMaster.plugin", { pluginConfig: { "GridMaster:enabled": true } }], profile: "gridmaster" },
  "an ordinary world, a Group Ironman's group": GROUP_IRONMAN,
};
for (const [name, world] of Object.entries(WORLDS)) test(`no side panel or orb takes a line away or opens a window over it: ${name}`, async (t) => {
  const { CacheDefinitions, WorldDefinition, World } = h.core, scene = SCENES.find((entry) => entry.name === "Romeo & Juliet, Juliet's room");
  if (world.plugin) {
    const [file, config] = world.plugin, read = WorldDefinition.readWorldConfig(), plugin = require(`../plugins/${file}`);
    t.mock.method(WorldDefinition, "readWorldConfig", () => ({ ...read, plugins: { ...read?.plugins, ...config.plugins } }));
    const setting = h.PM.getPluginConfig.bind(h.PM);
    t.mock.method(h.PM, "getPluginConfig", (key, fallback) => config.pluginConfig?.[key] ?? setting(key, fallback));
    plugin.register(h.PM.createApi(plugin.name));
  }
  world.before?.(t);
  const parts = new Map([...CacheDefinitions.getGamevals().allInterfaces()].map(([group, { components }]) => [group, Math.max(...components.keys()) + 1]));
  const over = [], seen = new Map(), queue = [...(world.tabs ?? [JOURNAL]), ...ORBS];
  let f, page = null;
  async function anew() {
    if (f) World.removeNow(f.player);
    f = await begin(t, { ...scene, attributes: { ...world.attributes, "gridmaster:tutorial": { stage: 4, kitDelivered: true } }, start: () => {} });
    if (world.profile) f.player.setProfile(world.profile);
    world.ready?.(f.player);
    await scene.start(f);
    for (let i = 0; i < 100 && !(inScene(f) && waiting(f)); i++) await step(f, scene);
    assert.ok(inScene(f) && waiting(f), "a line that the scene waits on");
    if (page) show(...page);
  }
  const sender = () => f.player.getPacketSender();
  /** The page stands where its stone puts it: the client has no buttons of a page that isn't up. */
  function show(group, target) {
    page = [group, target];
    sender().sendSubInterface(target, group);
    if (target === PAGES[0]) api.emitCustomEvent("side-journal:mounted", { player: f.player, groupId: group, tabIndex: 0 });
  }
  await anew();
  for (const group of queue) {
    if (seen.has(group)) show(group, seen.get(group));
    for (let child = 0; child < (parts.get(group) ?? 60); child++) for (const op of [1, 2, 3, 4, 10, 0]) for (const slot of op ? [-1, 0, 1, 2, 3, 4, 5, 6, 7] : [-1, 0]) {
      const line = f.player.getDialogueManager().getCurrent(), open = new Set(sender().subInterfaceTargets.keys());
      // Option 0 is a click that the cache's own script sends.
      await send(f, op ? widget(group, child, op, { slot }) : { type: "local_trigger", widgetId: (group << 16) | child, childIndex: slot, itemId: -1, opcodeParam: 0, argsData: Buffer.alloc(0) });
      for (const target of PAGES) {
        const brought = sender().getSubInterfaceAt(target)?.groupId;
        if (brought === undefined || queue.includes(brought)) continue;
        seen.set(brought, target);
        queue.push(brought);
      }
      const fresh = [...sender().subInterfaceTargets.keys()].filter((id) => !open.has(id) && !seen.has(id) && !SIDE.includes(id) && !OWN_CROSS.includes(id));
      if (f.player.getDialogueManager().getCurrent() === line && h.shown(f)?.who !== "menu" && sender().getSubInterfaceAt(MIDDLE) === undefined && !fresh.length) continue;
      over.push(`${group}:${child} option ${op} slot ${slot} [${fresh}]`);
      await anew();
    }
  }
  assert.deepEqual(over, []);
  if (world.page) assert.ok(seen.has(world.page), "its own page was up");
});


for (const scene of ["beers", "bake"]) test(`Rohak House Options packets: ${scene} hold drops repeated clicks and opens after release`, async (t) => {
  const { CacheDefinitions, DialogueChainBuilder, StatementDialogue, World, ItemIdentifiers } = h.core;
  h.key = "recipe_for_disaster";
  h.core.RegionManager.loadMapFiles(2866, 9875);
  const f = h.actor(t, { at: [2866, 9875, 0], stage: 4, attributes: {
    "recipe-for-disaster:dwarf-state": 0x100 | 4,
  } });
  const sender = f.player.getPacketSender(), combat = f.player.getCombat();
  const options = CacheDefinitions.getInterfaceId("poh_options");
  const houseButton = CacheDefinitions.getComponentId("settings_side:houseoptions");
  const packet = () => widget(houseButton >>> 16, houseButton & 0xffff, 1);
  let resumed = false;
  // Controlled scene entry only; the settings clicks below use the real connection and turn queue.
  const setup = { player: f.player, npcId: h.core.NpcIdentifiers.ROHAK_2,
    stepId: scene === "beers" ? "mP-U6j" : "90AKbB", kind: "message", handled: false,
    pages: [{ page: scene === "beers" ? "Recipe for Disaster/Freeing the Mountain Dwarf" : "Rohak" }] };
  if (scene === "beers") {
    // The action event alone does not present its transcript box: use a real chatbox to detect interruption.
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Several beers later....")));
  }
  api.emitCustomEvent("npc-dialogue:action", setup);
  if (scene === "bake") {
    assert.equal(typeof setup.wait, "function", "the real bake supplies its completion task");
    setup.wait(() => { resumed = true; });
  }
  assert.equal(combat.isHeldStall(), true, "scene entry really holds the player");
  const line = f.player.getDialogueManager().getCurrent(), chat = sender.getChatboxGroupId();
  if (scene === "beers") assert.ok(line && chat >= 0, "a real dialogue is showing");
  const cakesBefore = new Set(World.getItems());
  t.after(() => {
    for (const item of [...World.getItems()]) if (!cakesBefore.has(item) && item.getOwner() === f.player.getUsername()) {
      h.core.ItemOnGroundManager.deregister(item);
    }
  });
  // Both clicks arrive on the same turn; do not use a helper that waits for busy() to clear.
  await f.connection.dispatch([packet(), packet()]);
  f.connection.processTurnPackets();
  assert.equal(sender.isSubInterfaceOpen(options), false, "neither click opens House Options during the hold");
  assert.ok(f.player.getDialogueManager().getCurrent() === line, "the current dialogue is preserved");
  assert.equal(sender.getChatboxGroupId(), chat, "the chatbox is preserved");
  h.ticks(f, (scene === "beers" ? 9 : 21) - 1);
  assert.equal(combat.isHeldStall(), true, "still held before the final tick");
  assert.equal(sender.isSubInterfaceOpen(options), false, "dropped clicks do not open a panel later");
  h.tick(f);
  assert.equal(combat.isHeldStall(), false, "the scene releases normally");
  if (scene === "beers") {
    assert.ok(f.messages.some(({ text }) => text === "Rohak the dwarf looks very drunk."), "beers reach their normal completion");
    assert.equal(sender.getVarbit(1890), 2, "Rohak is seated drunk");
  } else {
    assert.equal(resumed, true, "the real bake completion resumes");
    assert.equal(World.getItems().filter(item => !cakesBefore.has(item) && item.getOwner() === f.player.getUsername()
      && item.getItem().getId() === ItemIdentifiers.DWARVEN_ROCK_CAKE).length, 1, "the bake places one cake");
  }
  assert.equal(sender.isSubInterfaceOpen(options), false, "old clicks are not replayed at release");
  await send(f, packet());
  assert.equal(sender.isSubInterfaceOpen(options), true, "a fresh click opens House Options after release");
});

// From server/: node --test tests/underground-pass-clicks.test.cjs (after yarn build).
//
// Underground Pass never swallows a click a player makes in the ordinary way:
// - every option the quest answers works from two, three and five tiles away where reachable as it does from beside it, also over another
//   feature's open box;
// - Talk-to is answered at once whatever chatbox is open, the quest's own or another's, for the quest's people and for others;
// - a menu or talk that opens while the player is still walking stays up as that walk ends, and a new walk ends it.
// Clicks and walks use packets. The mid-walk Koftik case starts the talk with the lair event.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { H, STAGE, BIT, ITEM, exits, setup, upass, count, state, xyz } = require("./underground-pass-scenes-harness.cjs");
const { NPC, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const { LOC: UP } = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");
const { LOC: LAIR } = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

setup([[2433, 3313], [2435, 3315], [2579, 3292], [2495, 9716], [2470, 9700], [2440, 9700], [2451, 9716], [2470, 9650], [2440, 9650], [2400, 9680],
  [2400, 9560], [2393, 9650], [2374, 9640], [2397, 9605], [2372, 9605], [2373, 9718], [2371, 9666], [2423, 9719], [2173, 4725], [2150, 4546],
  [2336, 9794], [2315, 9801], [2162, 4663], [2147, 4583], [2158, 4566], [2131, 4602], [2134, 4702], [2136, 4578], [2356, 9800], [2138, 4647],
  [2327, 9799], [2442, 9608], [2482, 9607], [2417, 9657]]);

const ALL_FOUND = (1 << BIT.VENOM) | (1 << BIT.DOVE) | (1 << BIT.ASHES) | (1 << BIT.SHADOW);
const loc = (id, target, at, more = {}) => ({ id, target, at, ...more });
const use = (item, id, target, at, more = {}) => ({ item, id, target, at, items: [item], ...more });
const npc = (id, target, at, more = {}) => ({ npc: id, target, at, ...more });

/** What the quest answers: the target, and a tile beside it. */
const OPTIONS = {
  "the cave entrance": loc(UP.CAVE_ENTRANCE, [2433, 3313], [2435, 3315, 0], { stage: STAGE.KOFTIK }),
  "a rockslide": loc(UP.ROCKSLIDE, [2458, 9712], [2458, 9713, 0], { stage: STAGE.KOFTIK }),
  "the swamp": loc(UP.SWAMP, [2473, 9716], [2474, 9716, 0], { stage: STAGE.KOFTIK }),
  "the equipment": loc(UP.EQUIPMENT, [2452, 9715], [2452, 9716, 0], { stage: STAGE.KOFTIK }),
  "the guide rope": loc(UP.GUIDE_ROPE, [2443, 9718], [2446, 9721, 0], { stage: STAGE.KOFTIK, bow: true }),
  "unlit arrows on the fire": use(ITEM.STEEL_UNLIT, UP.FIRE, [2451, 9715], [2452, 9716, 0], { stage: STAGE.KOFTIK, items: [[ITEM.STEEL_UNLIT, 3]] }),
  "the rope on the rock": use(ITEM.ROPE, UP.ROCK_NO_ROPE, [2460, 9699], [2459, 9699, 0], { stage: STAGE.BRIDGE }),
  "the pipe": loc(UP.PIPE, [2451, 9689], [2451, 9688, 0], { stage: STAGE.BRIDGE }),
  "a spear trap": loc(UP.SPEAR_TRAP, [2443, 9677], [2444, 9677, 0], { stage: STAGE.BRIDGE }),
  "a flat rock": loc(UP.FLAT_ROCK, [2418, 9681], [2418, 9680, 0], { stage: STAGE.BRIDGE }),
  "a plank on a flat rock": use(ITEM.PLANK, UP.FLAT_ROCK, [2418, 9681], [2418, 9680, 0], { stage: STAGE.BRIDGE }),
  "the log trap": loc(UP.LOG_TRAP, [2382, 9668], [2383, 9668, 0], { stage: STAGE.BRIDGE }),
  "an orb": loc(UP.ORBS[3], [2416, 9698], [2416, 9697, 0], { stage: STAGE.BRIDGE }),
  "the furnace": loc(UP.FURNACE, [2454, 9683], [2454, 9682, 0], { stage: STAGE.BRIDGE, items: [ITEM.ORBS[0]], click: 2 }),
  "an orb on the furnace": use(ITEM.ORBS[0], UP.FURNACE, [2454, 9683], [2454, 9682, 0], { stage: STAGE.BRIDGE }),
  "the bridge's lever": loc(UP.BRIDGE_LEVER, [2436, 9716], [2437, 9716, 0], { stage: STAGE.BRIDGE }),
  "the portcullis's lever": loc(UP.PORTCULLIS_LEVER, [2466, 9672], [2466, 9673, 0], { stage: STAGE.BRIDGE }),
  "the well": loc(UP.WELL, [2416, 9674], [2417, 9673, 0], { stage: STAGE.BRIDGE, bits: 0x1e0 }),
  "an orb on the well": use(ITEM.ORBS[0], UP.WELL, [2416, 9674], [2417, 9673, 0], { stage: STAGE.BRIDGE }),
  "a cell's lock": loc(3266, [2393, 9656], [2393, 9656, 0], { stage: STAGE.WELL }),
  "the loose mud": use(ITEM.SPADE, 3216, [2393, 9650], [2393, 9651, 0], { stage: STAGE.WELL }),
  "the ledge": loc(3238, [2374, 9644], [2375, 9644, 0], { stage: STAGE.WELL }),
  "a stone bridge": loc(3276, [2392, 9627], [2393, 9627, 0], { stage: STAGE.WELL }),
  "the pipe to the unicorn": loc(3237, [2417, 9605], [2419, 9605, 0], { stage: STAGE.WELL }),
  "the unicorn's cage": loc(3267, [2397, 9605], [2397, 9604, 0], { stage: STAGE.WELL, click: 2 }),
  // The push takes them to the same tile of a second room.
  "the boulder": npc(NPC.BOULDER, [2396, 9595, 0], [2397, 9594, 0], { shifts: true, stage: STAGE.WELL, items: [ITEM.RAILING] }),
  "the railing on the boulder": npc(NPC.BOULDER, [2396, 9595, 0], [2397, 9594, 0], { shifts: true, stage: STAGE.WELL, item: ITEM.RAILING, items: [ITEM.RAILING] }),
  "the smashed cage": loc(3308, [2371, 9603], [2370, 9602, 0], { stage: STAGE.BOULDER }),
  "the unicorn room's tunnel": loc(3219, [2375, 9611], [2375, 9610, 0], { stage: STAGE.BOULDER }),
  "the blood well": loc(3305, [2373, 9718], [2372, 9718, 0], { stage: STAGE.BOULDER }),
  "a badge in the blood well": use(ITEM.BADGES[0], 3305, [2373, 9718], [2372, 9718, 0], { stage: STAGE.BOULDER }),
  "the temple doors": loc(3221, [2368, 9719], [2370, 9719, 0], { stage: STAGE.BOULDER, bits: 0x1ffff | (1 << 23) | (1 << 22) }),
  "the tunnel to the dwarves": loc(LAIR.TUNNEL_DOWN, [2150, 4545], [2150, 4546, 1], { stage: STAGE.LAIR }),
  "a lair bridge": loc(LAIR.BRIDGES[1], [2147, 4583], [2150, 4583, 1], { stage: STAGE.CHEST }),
  "the witch's door": loc(LAIR.WITCH_DOOR, [2158, 4566], [2158, 4567, 1], { stage: STAGE.NILOOF, items: [ITEM.CAT] }),
  "the cat on the witch's door": use(ITEM.CAT, LAIR.WITCH_DOOR, [2158, 4566], [2158, 4567, 1], { stage: STAGE.NILOOF }),
  "the witch's chest": loc(LAIR.WITCH_CHEST, [2157, 4564], [2157, 4565, 1], { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT }),
  "the brew barrel": loc(LAIR.BREW_BARREL, [2327, 9799], [2326, 9799, 0], { stage: STAGE.CHEST, items: [ITEM.BUCKET] }),
  "a bucket on the brew barrel": use(ITEM.BUCKET, LAIR.BREW_BARREL, [2327, 9799], [2326, 9799, 0], { stage: STAGE.CHEST }),
  "Iban's tomb": loc(LAIR.TOMBS[0], [2356, 9800], [2357, 9799, 0], { stage: STAGE.CHEST }),
  "the brew on the tomb": use(ITEM.DWARF_BREW, LAIR.TOMBS[0], [2356, 9800], [2357, 9799, 0], { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK }),
  "a tinderbox on the tomb": use(ITEM.TINDERBOX, LAIR.TOMBS[0], [2356, 9800], [2357, 9799, 0], { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | (1 << BIT.BREW_TOMB) }),
  "the dove's cage": loc(LAIR.CAGE_DOVE, [2134, 4702], [2134, 4701, 1], { stage: STAGE.CHEST, items: [ITEM.DOLL], gauntlets: true }),
  "the shadow chest": loc(LAIR.SHADOW_CHEST, [2136, 4578], [2136, 4577, 1], { stage: STAGE.CHEST, items: [ITEM.DOLL, ...ITEM.AMULETS] }),
  // Iban's bolts throw a player back to the doors, so the walk is made between two of his rounds.
  "the doll in the pit": use(ITEM.DOLL, LAIR.ALTAR, [2136, 4647], [2138, 4647, 1], { wait: 14, stage: STAGE.TEMPLE, bits: ALL_FOUND }),
  "the witch's cat": npc(NPC.CAT, [2131, 4602, 1], [2131, 4603, 1], { stage: STAGE.NILOOF }),
  "the witch's cat, Talk-to": npc(NPC.CAT, [2131, 4602, 1], [2131, 4603, 1], { stage: STAGE.NILOOF, click: 3 }),
};
/** Whom the quest talks for. */
const PEOPLE = {
  "King Lathas": npc(NPC.LATHAS, [2578, 3292, 1], [2579, 3292, 1], { stage: STAGE.STARTED }),
  "Koftik outside": npc(NPC.KOFTIK_OUTSIDE, [2435, 3314, 0], [2436, 3314, 0], { stage: STAGE.STARTED }),
  "Koftik at the bridge": npc(NPC.KOFTIK_BRIDGE, [2448, 9716, 0], [2449, 9716, 0], { stage: STAGE.KOFTIK }),
  "Sir Jerro": npc(NPC.PALADINS[0], [2423, 9719, 0], [2424, 9719, 0], { stage: STAGE.BOULDER }),
  "Koftik in the lair": npc(NPC.KOFTIK_TEMPLE, [2173, 4725, 1], [2173, 4726, 1], { stage: STAGE.LAIR }),
  Niloof: npc(NPC.NILOOF, [2315, 9801, 0], [2316, 9801, 0], { stage: STAGE.LAIR }),
  Klank: npc(NPC.KLANK, [2319, 9807, 0], [2320, 9807, 0], { stage: STAGE.NILOOF }),
  Kamen: npc(NPC.KAMEN, [2325, 9801, 0], [2325, 9802, 0], { stage: STAGE.CHEST }),
  "Koftik's way out": npc(NPC.KOFTIK_END, [2442, 9608, 0], [2443, 9608, 0], { stage: STAGE.DOLL }),
};

const quietly = (f) => f.messages.map(({ text }) => String(text)).filter((text) => !/new music track|run energy/i.test(text));
function actor(t, scene) {
  const { core } = H;
  core.World.getNpcs().releaseHeldSlots(); // the server does so every tick, and every player brings NPCs of their own
  const f = H.actor(t, { at: scene.at, items: scene.items ?? [] }), skills = f.player.getSkillManager();
  f.serverOrder = true;
  for (const skill of ["HITPOINTS", "AGILITY", "THIEVING", "RANGED", "CRAFTING"]) {
    skills.setMaxLevels(core.Skill[skill], 80, false).setCurrentLevels(core.Skill[skill], 80, false);
  }
  const equipment = f.player.getEquipment();
  if (scene.bow) {
    equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(841, 1));
    equipment.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  }
  if (scene.gauntlets) equipment.setItem(core.Equipment.HANDS_SLOT, new core.Item(ITEM.GAUNTLETS, 1));
  QuestRuntime.getRegisteredQuests().filter((entry) => entry.key === "biohazard").forEach((quest) => quest.setStage(f.player, quest.completionValue));
  upass().setStage(f.player, scene.stage);
  f.player.setAttribute(BITS_ATTRIBUTE, scene.bits ?? 0);
  if (scene.npc) f.target = H.spawn(f, scene.npc, scene.target);
  H.ticks(f, scene.wait ?? 1);
  if (scene.wait) f.player.setLocation(new core.Location(...scene.at));
  return f;
}
const walk = (f, [x, y]) => exits.send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
/** Along the longer side: how many tiles off. */
const off = ([ax, ay], [bx, by]) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** The player walked `distance` tiles off the target, by their own click; null when the map has no such tile they can get to unhurt. */
async function awayFrom(t, scene, distance) {
  const [tx, ty] = scene.target, z = scene.at[2], tiles = [];
  for (let x = tx - distance; x <= tx + distance; x++) for (let y = ty - distance; y <= ty + distance; y++) {
    if (off([x, y], [tx, ty]) === distance) tiles.push([x, y, z]);
  }
  tiles.sort((a, b) => off(a, scene.at) - off(b, scene.at));
  let f = null;
  for (const tile of tiles) {
    // The last try's player goes back to the start, unless something has happened to them on the way.
    if (f) f.player.setLocation(new H.core.Location(...scene.at));
    else f = actor(t, scene);
    const had = state(f), hitpoints = f.player.getHitpoints(), words = quietly(f).length;
    await walk(f, tile);
    for (let i = 0; i < distance + 5 && off(xyz(f), tile) > 0; i++) H.tick(f);
    H.ticks(f, 2);
    if (off(xyz(f), tile) === 0 && state(f) === had && f.player.getHitpoints() === hitpoints && !H.shown(f) && quietly(f).length === words) return f;
    if (state(f) !== had || f.player.getHitpoints() !== hitpoints || H.shown(f) || f.player.getMovementQueue().isMovementBlocked()) f = null;
  }
  return null;
}
function press(f, scene) {
  const { id, item, target: [x, y], click = 1 } = scene, slot = item ? f.player.getInventory().getSlotForItemId(item) : -1;
  const widgetId = H.core.Inventory.INTERFACE_ID;
  if (scene.npc) {
    return exits.send(f, item ? { type: "item_on_npc", targetIndex: f.target.getIndex(), itemId: item, slot, widgetId: widgetId << 16 }
      : { type: "npc_option", index: f.target.getIndex(), clickType: click });
  }
  return exits.send(f, item ? { type: "item_on_object", objectId: id, x, y, itemId: item, slot, widgetId }
    : { type: "object_option", id, x, y, clickType: click });
}
/** What comes of a click with nothing answered: the first line or menu, what is said, given and taken, and where it leads. */
async function outcome(f, scene, over = null) {
  const words = quietly(f).length, had = state(f), from = xyz(f), moves = f.animations.length;
  await press(f, scene);
  let first = null, asked = false, window = false;
  const sender = f.player.getPacketSender();
  for (let i = 0; i < 45; i++) {
    H.tick(f);
    const line = H.shown(f)?.text ?? null;
    if (line !== over) first ??= line;
    asked ||= sender.hasInputPrompt() || f.player.getCreationMenu() != null;
    window ||= f.player.getInterfaceId() > 0;
  }
  const said = quietly(f).slice(words), shouted = f.target?.getForcedChat?.() ?? null;
  return { first, asked, window, said, state: state(f), at: off(xyz(f), scene.target) > 6 || xyz(f)[2] !== from[2] ? (scene.shifts ? "the next room" : xyz(f)) : "there",
    answered: first !== null || asked || window || said.length > 0 || state(f) !== had || shouted !== null || f.animations.length > moves };
}

for (const [name, scene] of Object.entries({ ...OPTIONS, ...PEOPLE })) {
  test(`${name}: from two, three and five tiles away as from beside it, over another feature's box too`, async (t) => {
    t.mock.method(Math, "random", () => 0); // every roll a success
    const beside = await outcome(actor(t, scene), scene), reached = [];
    assert.ok(beside.answered, "it does something");
    for (const distance of [2, 3, 5]) for (const over of [false, true]) {
      const f = await awayFrom(t, scene, distance);
      if (!f) continue;
      reached.push(distance);
      if (over) exits.otherBox(f);
      assert.deepEqual(await outcome(f, scene, over ? exits.OTHER : null), beside, `${distance} tiles away${over ? ", over the box" : ""}`);
    }
    t.diagnostic(`from ${[...new Set(reached)].join(", ")} tiles`);
    assert.ok(reached.length > 0, "there is a tile to walk to it from");
  });
}

test("Talk-to is answered at once whatever chatbox is open", async (t) => {
  for (const [name, scene] of Object.entries(PEOPLE)) {
    const alone = await outcome(actor(t, scene), scene);
    assert.ok(alone.first, `${name} speaks`);
    const boxes = {
      "another feature's box": exits.otherBox,
      "a make menu": exits.WINDOWS["a make menu"][0],
      "the quest's own line": async (f) => {
        const other = H.spawn(f, NPC.PALADINS[1], scene.at);
        await exits.send(f, { type: "npc_option", index: other.getIndex(), clickType: 1 });
        for (let i = 0; i < 6 && !H.shown(f); i++) H.tick(f);
        assert.ok(H.shown(f), `${name}: the paladin speaks`);
      },
    };
    for (const [box, open] of Object.entries(boxes)) {
      const f = actor(t, scene);
      await open(f);
      await press(f, scene);
      H.ticks(f, 4);
      assert.equal(H.shown(f)?.text, alone.first, `${name} over ${box}`);
      await H.continueLine(f);
      assert.notEqual(H.shown(f)?.text, alone.first, `${name} over ${box}: the talk goes on`);
    }
  }
});

test("Talk-to someone the quest knows nothing of is theirs, with a line of the quest open", async (t) => {
  const HANS = 3105, at = [2316, 9802, 0];
  const first = async (f, hans) => {
    await exits.send(f, { type: "npc_option", index: hans.getIndex(), clickType: 1 });
    H.ticks(f, 5);
    return H.shown(f)?.text;
  };
  const alone = actor(t, PEOPLE.Niloof), man = H.spawn(alone, HANS, at);
  H.tick(alone);
  const words = await first(alone, man);
  assert.ok(words, "Hans speaks");
  const f = actor(t, PEOPLE.Niloof), hans = H.spawn(f, HANS, at);
  await press(f, PEOPLE.Niloof);
  H.ticks(f, 3);
  assert.ok(H.shown(f) && H.shown(f).text !== words);
  assert.equal(await first(f, hans), words);
  H.ticks(f, 5);
  assert.equal(H.shown(f)?.text, words, "and stays up");
});

/** What opens with no stop to the walk under way: where, the walk's end, how it is opened, and whether it is up. */
const making = (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(270);
const onItem = (a, b) => (f) => {
  const pack = f.player.getInventory();
  return exits.send(f, { type: "inventory_use_on", slot: pack.getSlotForItemId(a), itemId: a, target: { kind: "inventory", slot: pack.getSlotForItemId(b) } });
};
const MID_WALK = {
  "cloths wrapped round arrows": { stage: STAGE.KOFTIK, at: [2452, 9716, 0], items: [ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH, [ITEM.STEEL_ARROW, 3]],
    open: onItem(ITEM.DAMP_CLOTH, ITEM.STEEL_ARROW), up: making },
  "arrows lit with a tinderbox": { stage: STAGE.KOFTIK, at: [2452, 9716, 0], items: [ITEM.TINDERBOX, [ITEM.STEEL_UNLIT, 3]],
    open: onItem(ITEM.TINDERBOX, ITEM.STEEL_UNLIT), up: making },
  "Koftik's talk in the lair": { stage: STAGE.LAIR, at: [2173, 4726, 1], open: (f) => H.PM.emitCustomEvent("underground-pass:entered-lair", { player: f.player }),
    up: (f) => H.shown(f) !== null },
};
for (const [name, scene] of Object.entries(MID_WALK)) test(`${name}, opened in the middle of a walk, stays up as the walk ends; a new walk ends it`, async (t) => {
  const probe = await awayFrom(t, { ...scene, target: scene.at }, 5);
  assert.ok(probe, "a tile five off");
  const end = xyz(probe);
  const midway = async () => {
    const f = actor(t, scene);
    await walk(f, end);
    H.ticks(f, 1);
    assert.ok(off(xyz(f), end) > 1 && off(xyz(f), scene.at) > 0, "on the way");
    await scene.open(f);
    H.tick(f);
    assert.ok(scene.up(f), "it opens");
    return f;
  };
  const f = await midway();
  for (let i = 0; i < 9; i++) {
    H.tick(f);
    assert.ok(scene.up(f), `${i + 1} ticks on`);
  }
  assert.deepEqual(xyz(f), end, "the walk went on to its end");
  if (scene.up === making) {
    await exits.send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 });
    H.ticks(f, 2);
    assert.ok(count(f, ITEM.STEEL_UNLIT) + count(f, ITEM.STEEL_LIT) > 0 && !making(f), "and its answer is heard");
  } else {
    const line = H.shown(f).text;
    await H.continueLine(f);
    assert.ok(H.shown(f) && H.shown(f).text !== line, "and its Continue is heard");
  }
  const g = await midway();
  await walk(g, scene.at);
  H.ticks(g, 2);
  assert.equal(scene.up(g), false, "a new walk ends it");
  if (scene.up === making) return; // only the talk gets a direct relocation here
  const h = await midway();
  exits.LEAVE["moved away"](h);
  H.ticks(h, 2);
  assert.equal(scene.up(h), false, "so does a move");
});

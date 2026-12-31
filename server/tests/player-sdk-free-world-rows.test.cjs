// From server/, after `yarn build`: node --test tests/player-sdk-free-world-rows.test.cjs
// The skill catalogue's `members` flags (plugins/player-sdk/data/skill-methods.json) against a real free-to-play world: every
// plugin loaded with world.json's FreeToPlay on, its own hooks asked, and the rows' work done at the facilities on free land,
// every way it can be started. That a free world won't let an item be USED proves nothing about MAKING it.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, mock, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("player-sdk-free-world-rows");
// The world's definition is read as its module loads: from a private copy that switches FreeToPlay on.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "free-world-rows-"));
const worldFile = path.join(temp, "data/definitions/world.json");
const shipped = require("../data/definitions/world.json");
fs.mkdirSync(path.dirname(worldFile), { recursive: true });
fs.writeFileSync(worldFile, JSON.stringify({ ...shipped, plugins: { ...shipped.plugins, FreeToPlay: true } }));
const cwd = process.cwd();
try {
  process.chdir(temp);
  require("../dist/game/definition/WorldDefinition");
} finally {
  process.chdir(cwd);
}
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
const ROWS = require("../plugins/player-sdk/data/skill-methods.json");

const SMITHING = 312;
const MEMBERS_ITEM = "To use this item please login to a members' server.";
let core, I;
const idsByName = new Map();
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  assert.equal(core.WorldDefinition.isMembersWorld(), false, "a free world, before its plugins load");
  const read = fs.readFileSync, exists = fs.existsSync;
  const definition = path.resolve("data/definitions/world.json"), local = path.resolve("data/definitions/world.local.json");
  const reads = mock.method(fs, "readFileSync", (file, ...args) => read(file === definition ? worldFile : file, ...args));
  const there = mock.method(fs, "existsSync", (file) => file !== local && exists(file));
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    reads.mock.restore();
    there.mock.restore();
  }
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (let id = 0; id < core.CacheDefinitions.getCounts().items; id++) {
    const item = core.CacheDefinitions.getItem(id);
    if (!item?.name || item.name === "null" || item.noteTemplate > 0 || item.placeholderTemplate > 0) continue;
    idsByName.set(item.name, [...(idsByName.get(item.name) ?? []), id]);
  }
});
after(() => {
  PM.emitServerShutdown({});
  fs.rmSync(temp, { recursive: true, force: true });
});

function actor(t, at, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`freerows${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender(), plain = sender.sendMessage.bind(sender), typed = sender.sendTypedMessage.bind(sender);
  sender.sendMessage = (text, ...args) => { messages.push(text); return plain(text, ...args); };
  sender.sendTypedMessage = (type, text, ...args) => { messages.push(text); return typed(type, text, ...args); };
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  for (const skill of ["SMITHING", "COOKING", "CRAFTING", "FIREMAKING", "WOODCUTTING", "MINING", "FISHING"]) p.getSkillManager().setLevel(core.Skill[skill], 99);
  // Camdozaal's table is for those who have done its quest, a free one.
  getRegisteredQuests().find(({ key }) => key === "below_ice_mountain").setStage(p, 5);
  messages.length = 0;
  items.forEach((item, slot) => p.getInventory().setItem(slot, new core.Item(...[item].flat())));
  const connection = new ClientConnection(channel);
  connection.player = p;
  const leave = () => {
    if (!p.isRegistered()) return;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  };
  t.after(leave);
  const f = { p, connection, messages, leave, amount: (id) => p.getInventory().getAmount(id), slot: (id) => p.getInventory().getSlotForItemId(id),
    async send(packet, ticks = 0) { await connection.dispatch([packet]); pass([f], ticks); } };
  return f;
}

/** `ticks` of the world with all these players in it. */
function pass(players, ticks) {
  for (let i = 0; i < ticks; i++) {
    for (const f of players) f.connection.processTurnPackets();
    core.World.process();
    for (const f of players) f.p.needsPlacement = false;
  }
}

/** Plugins roll with these dice while `run` runs. */
async function withDice(value, run) {
  const dice = mock.method(Math, "random", () => value);
  try { return await run(); } finally { dice.mock.restore(); }
}

const name = (id) => core.CacheDefinitions.getItem(id).name;
const isMembers = (id) => core.CacheDefinitions.getItem(id).isMembers === true;
/** An item's id by the name a row gives it: the plain one's where several share the name. */
const idOf = (text) => I[text.toUpperCase().replace(/['()]/g, "").replace(/[^A-Z0-9]+/g, "_")] ?? idsByName.get(text)?.[0];

/** The facilities the rows name, on free land: [object, x, y, where the player stands]. */
const STATIONS = {
  Anvil: [2097, 3188, 3424, [3187, 3424, 0]],
  Furnace: [24009, 3226, 3256, [3228, 3256, 0]],
  Range: [26181, 3230, 3196, [3231, 3196, 0]],
  Fire: [3769, 3233, 3197, [3233, 3196, 0]],
  "Spinning wheel": [14889, 3209, 3212, [3209, 3213, 1]],
  Loom: [8717, 3039, 3287, [3039, 3286, 0]],
  "Potter's Wheel": [14887, 3087, 3409, [3086, 3409, 0]],
  "Pottery Oven": [11601, 3084, 3407, [3085, 3408, 0]],
  "Preparation Table": [41545, 2935, 5774, [2935, 5773, 0]],
};

/** Open tiles in the cow field by Lumbridge: a fire needs one of its own. */
function openTiles() {
  const tiles = [];
  for (const y of [3256, 3296]) core.RegionManager.loadMapFiles(3243, y);
  for (let x = 3243; x <= 3263; x += 2) for (let y = 3256; y <= 3296; y += 2) {
    const at = new core.Location(x, y, 0);
    if (!core.RegionManager.blocked(at, null) && !core.ObjectManager.objectsAt(at).length) tiles.push([x, y, 0]);
  }
  return tiles;
}

/** Every way to start a row: at each of its facilities the option and each thing it takes used on it, else each used on the others. */
function waysInto(row) {
  // Camdozaal's table wants a knife, which its rows don't name.
  const tools = [...row.tools, ...row.at?.locs?.includes("Preparation Table") ? [["Knife"]] : []].map((names) => idOf(names.find((each) => !isMembers(idOf(each) ?? 0)) ?? names[0]));
  const inputs = row.inputs.map(({ name: only, any, count }) => [idOf(any?.[0] ?? only), count ?? 1]);
  const items = [...tools.map((id) => [id, 1]), ...inputs].filter(([id]) => id > 0)
    .flatMap(([id, count]) => core.ItemDefinition.forId(id).isStackable() ? [[id, count * 5]] : Array.from({ length: count }, () => [id, 1])).slice(0, 27);
  const kinds = [...new Set(items.map(([id]) => id))];
  const ways = [];
  for (const [id, x, y, at] of (row.at?.locs ?? []).map((loc) => STATIONS[loc]).filter(Boolean)) {
    const option = 1 + Math.max(0, (core.ObjectDefinition.forId(id).getInteractions() ?? []).findIndex(Boolean));
    ways.push({ way: `option at ${id}`, at, packet: () => ({ type: "object_option", id, x, y, clickType: option }) });
    for (const item of kinds) ways.push({ way: `${name(item)} on ${id}`, at, packet: (f) => ({ type: "item_on_object", itemId: item, slot: f.slot(item), widgetId: 149 << 16, objectId: id, x, y }) });
  }
  if (!ways.length) {
    for (const item of kinds) for (const other of kinds.filter((each) => each !== item)) {
      ways.push({ way: `${name(item)} on ${name(other)}`, at: null, packet: (f) => ({ type: "inventory_use_on", itemId: item, slot: f.slot(item), widgetId: 149 << 16, target: { kind: "inventory", itemId: other, slot: f.slot(other) } }) });
    }
  }
  return ways.map((way) => ({ ...way, row, items }));
}

/** The product's button in the window or menu that opened, if it is there; some menus list what is used, an uncut gem. */
function choose(f, products, inputs = new Set()) {
  const button = (group, component, childIndex) => childIndex === undefined
    ? { type: "widget_action", widgetId: (group << 16) | component, groupId: group, childId: component, slot: -1, itemId: -1, buttonNum: 1 }
    : { type: "dialogue_continue", widgetId: (group << 16) | component, childIndex };
  const listed = f.p.getCreationMenu()?.getItems() ?? [];
  const menu = Math.max(listed.findIndex((id) => products.has(id)), listed.findIndex((id) => inputs.has(id)));
  if (menu >= 0) return button(270, 15 + menu, 1);
  const window = f.p.getInterfaceId();
  const { gold, silver } = require("../plugins/skills/data/crafting.json");
  const shown = window === SMITHING ? BARS.filter((bar) => f.amount(bar) > 0).flatMap((bar) => Smithing().productsFor(bar)).map(({ component, itemId }) => [component, itemId])
    : window === 446 ? gold.types.flatMap(({ components, products: made }) => components.map((component, at) => [component, I[made[at]?.[0]]]))
    : window === 6 ? silver.products.map(({ component, item }) => [component, I[item]]) : [];
  const found = shown.find(([, id]) => products.has(id));
  return found ? button(window, found[0]) : null;
}

const Smithing = () => require("../plugins/skills/smithing/Data.Smithing");
const BARS = require("../plugins/skills/data/smithing-anvil-layout.json").bars.map(({ bar }) => bar);

/** Tries them all, many players side by side, each with what the row takes: whether something was made, or used up. */
async function attempt(t, tries) {
  const results = [], tiles = openTiles();
  const count = (f) => f.p.getInventory().getItems().reduce((sum, item) => sum + (item?.getId() > 0 ? item.getAmount() : 0), 0);
  for (let from = 0; from < tries.length; from += 120) {
    const batch = tries.slice(from, from + 120).map((each, at) => ({ ...each, f: actor(t, each.at ?? tiles[(from + at) % tiles.length], each.items) }));
    const players = batch.map(({ f }) => f);
    for (const each of batch) {
      each.skill = core.Skill[each.row.skill.toUpperCase()];
      each.products = new Set(each.row.outputs.flatMap((product) => idsByName.get(product) ?? []));
      each.carried = count(each.f);
      each.had = [each.f.p.getSkillManager().getExperience(each.skill), ...[...each.products].map((id) => each.f.amount(id))];
      await each.f.send(each.packet(each.f));
    }
    pass(players, 3);
    for (const each of batch) {
      const press = choose(each.f, each.products, new Set(each.items.map(([id]) => id)));
      if (press) await each.f.send(press);
    }
    pass(players, 12);
    for (const { f, row, way, skill, products, had, carried } of batch) {
      const has = [f.p.getSkillManager().getExperience(skill), ...[...products].map((id) => f.amount(id))];
      results.push({ row, way, made: has.some((now, at) => now > had[at]), used: count(f) !== carried });
      f.leave();
    }
  }
  return results;
}

/** Why the free world's own hooks refuse a row, or null: its skill's experience, or an item it needs or makes. */
function refusal(player, row) {
  const skill = core.Skill[row.skill.toUpperCase()];
  if (PM.emitCanGainExperience(player, skill, 1).allow === false) return "skill";
  const refused = (names) => {
    const ids = names.flatMap((name) => idsByName.get(name) ?? []);
    return ids.length > 0 && ids.every((id) => PM.emitCanUseItem(player, id, "use") === false);
  };
  const taken = row.inputs.find(({ name, any }) => refused(any ?? [name])) ?? row.tools.find((names) => names.length && refused(names));
  if (taken) return `takes ${taken.name ?? taken[0]}`;
  const made = row.outputs.find((name) => refused([name]));
  return made ? `makes ${made}` : null;
}

test("a row the free world refuses, for its skill or an item, says members", (t) => {
  const { p } = actor(t, [3222, 3218, 0], []);
  assert.deepEqual(ROWS.filter((row) => row.members !== true).map((row) => [row.skill, row.name, refusal(p, row)]).filter(([, , why]) => why), []);
});

test("and what a free player can do stays free", (t) => {
  const { p } = actor(t, [3222, 3218, 0], []);
  const free = (skill) => [...new Set(ROWS.filter((row) => row.skill === skill && !row.members).map((row) => row.name))];
  assert.deepEqual(free("firemaking"), ["Logs", "Oak logs", "Willow logs", "Maple logs", "Yew logs"]);
  assert.deepEqual(free("woodcutting"), ["normal tree", "oak", "willow", "maple", "yew"]);
  assert.deepEqual(free("runecrafting"), ["Air", "Mind", "Water", "Earth", "Fire", "Body"].map((rune) => `${rune} rune`));
  for (const [skill, names] of [["mining", ["Clay rocks", "Runite rocks"]], ["fishing", ["Raw shrimps", "Raw trout", "Raw lobster"]],
    ["cooking", ["Shrimps", "Bread", "Cake", "Swordfish"]], ["smithing", ["Bronze dagger", "Rune platebody", "Steel bar"]],
    ["magic", ["Wind Strike", "Varrock Teleport", "Amulet of power", "High Level Alchemy"]], ["prayer", ["Bones", "Big bones"]]]) {
    assert.deepEqual(names.filter((name) => !free(skill).includes(name)), [], skill);
  }
  // Beside spells, a members' row that no hook refuses is one for its place or by its own plugin's rule.
  const others = {};
  for (const row of ROWS.filter((each) => each.members && each.skill !== "magic" && !refusal(p, each))) (others[row.skill] ??= new Set()).add(row.name);
  assert.deepEqual(Object.fromEntries(Object.entries(others).map(([skill, names]) => [skill, [...names].sort()])), {
    woodcutting: ["burnt tree", "infected root"],
    mining: ["Gold vein", "Pure essence", "Soft clay rocks"],
    // Fished from a boat, or in the Fortis pond.
    fishing: ["Casket", "Lobster pot", "Newspaper", "Raw anchovies", "Raw herring", "Raw lobster", "Raw pike", "Raw sardine", "Raw shrimps", "Raw swordfish", "Raw tuna"],
    prayer: ["Big bones on the Chaos altar", "Bones", "Bones on the Chaos altar", "Burnt bones on the Chaos altar", "Monkey bones on the Chaos altar"],
    crafting: ["Coif"],
    runecrafting: ["Astral", "Blood", "Chaos", "Cosmic", "Death", "Law", "Nature", "Wrath"].map((rune) => `${rune} rune`),
  });
});

test("an enchantment is free only for the amulet the free world lets through", () => {
  for (const row of ROWS.filter(({ at }) => /^Lvl-\d Enchant$/.test(at?.spell ?? ""))) {
    const itemId = idsByName.get(row.inputs[0].name)[0];
    const policy = { spellName: row.at.spell, itemId, resultId: idsByName.get(row.outputs[0])?.[0] ?? 1 };
    PM.emitCustomEvent("magic:enchant-item-policy", policy);
    assert.equal(row.members, policy.declined === true, `${row.at.spell} on ${row.inputs[0].name}`);
  }
});

test("no members' row of Cooking, Smithing, Crafting or Firemaking is made on a free world, whichever way it is started", { timeout: 600000 }, async (t) => {
  const [id, x, y] = STATIONS.Fire;
  core.RegionManager.loadMapFiles(x, y);
  const fire = new core.GameObject(id, new core.Location(x, y, 0), 10, 0, null);
  core.ObjectManager.register(fire, true);
  t.after(() => core.ObjectManager.deregister(fire, true));
  const rows = ROWS.filter(({ skill }) => ["cooking", "smithing", "crafting", "firemaking"].includes(skill));
  // Dice that smelt iron and light logs; at level 99 no free food burns.
  const results = await withDice(0, () => attempt(t, rows.flatMap(waysInto)));
  const made = new Set(results.filter((each) => each.made).map(({ row }) => row));
  assert.deepEqual(results.filter((each) => (each.made || each.used) && each.row.members).map(({ row, way }) => [row.skill, row.name, way]), []);
  // The same clicks do make the free ones, so a refusal above is one.
  assert.deepEqual(rows.filter((row) => !row.members && !made.has(row)).map(({ skill, name: what }) => [skill, what]), []);
});

test("a members' tree or rock on free land gives nothing", async (t) => {
  const index = require("../plugins/player-sdk/data/object-index.json").r, wanted = new Map();
  for (const row of ROWS) if (["woodcutting", "mining"].includes(row.skill) && row.members) for (const loc of row.at.locs) wanted.set(loc, row);
  const standing = Object.entries(index).flatMap(([region, objects]) => Object.entries(objects).flatMap(([id, tiles]) => {
    const row = wanted.get(core.ObjectDefinition.forId(Number(id))?.getName?.());
    return row ? tiles.map(([dx, dy, z]) => [row, Number(id), (region >> 8) * 64 + dx, (region & 255) * 64 + dy, z ?? 0]) : [];
  })).filter(([, , x, y]) => !core.WorldDefinition.isMembersArea(x, y));
  assert.deepEqual(standing.filter(([row]) => row.name === "magic").map(([, , x, y]) => [x, y]), [[3356, 3311], [3368, 3311]], "by the Mage Training Arena");
  // The nearest open tile round the two-by-two it may stand on.
  const beside = (x, y, z) => {
    for (let far = 1; far < 5; far++) for (let dx = -far; dx <= far + 1; dx++) for (let dy = -far; dy <= far + 1; dy++) {
      if ((Math.abs(dx) >= far || Math.abs(dy) >= far) && !core.RegionManager.blocked(new core.Location(x + dx, y + dy, z), null)) return [x + dx, y + dy, z];
    }
    return assert.fail(`no open tile by ${x}, ${y}`);
  };
  const chop = (at, id, x, y) => withDice(0, async () => {
    const f = actor(t, at, [I.RUNE_AXE, I.RUNE_PICKAXE]);
    await f.send({ type: "object_option", id, x, y, clickType: 1 }, 20);
    return [f.p.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()), f.messages];
  });
  for (const [row, id, x, y, z] of standing) {
    core.RegionManager.loadMapFiles(x, y);
    const [has, said] = await chop(beside(x, y, z), id, x, y);
    assert.deepEqual(has, [I.RUNE_AXE, I.RUNE_PICKAXE], `${row.name} at ${x}, ${y}`);
    if (row.name === "magic") assert.ok(said.includes("You need to be on a members' world to chop down this tree."), said.join());
  }
});

test("a fishing spot on free land lands no members' fish, whatever it is fished with", async (t) => {
  const rows = ROWS.filter(({ skill }) => skill === "fishing"), named = new Set(rows.flatMap((row) => row.at.npcs));
  const onFreeLand = require("../data/definitions/npc-spawns.json").filter(({ x, y }) => !core.WorldDefinition.isMembersArea(x, y));
  const spots = [...new Set(onFreeLand.map(({ id }) => id))].filter((id) => named.has(core.CacheDefinitions.getNpc(id)?.name));
  const gear = [...new Set(rows.flatMap((row) => [...row.tools.flat(), ...row.inputs.flatMap(({ name: only, any }) => any ?? [only])]))].map(idOf).filter((id) => id > 0).slice(0, 25);
  const landed = new Set();
  for (const id of spots) for (const [at, option] of (core.CacheDefinitions.getNpc(id).actions ?? []).entries()) {
    if (!option) continue;
    const npc = core.NPC.create(id, new core.Location(3222, 3214, 0));
    core.World.getNpcs().add(npc);
    const f = actor(t, [3222, 3215, 0], gear.map((item) => [item, 1]));
    // Every fish the level allows is hooked, highest first; no trophy, which is far rarer.
    await withDice(0.001, () => f.send({ type: "npc_option", index: npc.getIndex(), clickType: at + 1 }, 14));
    for (const item of f.p.getInventory().getItems()) if (item?.getId() > 0 && !gear.includes(item.getId())) landed.add(item.getId());
    f.leave();
    core.World.getNpcs().remove(npc);
  }
  assert.deepEqual([...landed].filter(isMembers).map(name), []);
  assert.deepEqual(["RAW_SWORDFISH", "RAW_LOBSTER", "RAW_SALMON", "RAW_ANCHOVIES"].filter((fish) => !landed.has(I[fish])), [], "the free ones are");
});

test("an anvil on a free world makes no members' thing, from bars or from parts", async (t) => {
  const smith = async (items, product, press, itemId) => {
    const [id, x, y, at] = STATIONS.Anvil, f = actor(t, at, [I.HAMMER, ...items]);
    await f.send(itemId ? { type: "item_on_object", itemId, slot: f.slot(itemId), widgetId: 149 << 16, objectId: id, x, y } : { type: "object_option", id, x, y, clickType: 1 }, 4);
    if (press) await f.send(choose(f, new Set([product])));
    // A first box is clicked on, as the visage's asks.
    else if (f.p.getPacketSender().getChatboxGroupId() === 193) await f.send({ type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 });
    pass([f], 12);
    return { made: f.amount(product), kept: items.every((item) => f.amount(item) > 0), refused: f.messages.includes("You need to be on a members' world to make that.") };
  };
  const bars = [I.BRONZE_BAR, I.BRONZE_BAR];
  assert.deepEqual(await smith(bars, I.BRONZE_ARROWTIPS, true), { made: 0, kept: true, refused: true }, "arrowtips are members' (Wiki)");
  assert.deepEqual(await smith(bars, I.BRONZE_CLAWS, true), { made: 0, kept: true, refused: true });
  assert.deepEqual(await smith(bars, I.BRONZE_DAGGER, true), { made: 2, kept: false, refused: false }, "both bars, as All is chosen");
  const shards = [I.GODSWORD_SHARD_1, I.GODSWORD_SHARD_2], visage = [I.DRACONIC_VISAGE, I.ANTI_DRAGON_SHIELD];
  const shield = core.CacheDefinitions.getObjId("dragonfire_shield_uncharged");
  assert.deepEqual(await smith(shards, I.GODSWORD_SHARDS_1_2), { made: 0, kept: true, refused: false }, "godsword pieces");
  assert.deepEqual(await smith(visage, shield), { made: 0, kept: true, refused: false }, "a dragonfire shield");
  assert.equal(isMembers(I.ANTI_DRAGON_SHIELD), false, "a free item, so the item rule lets it be used");
  assert.deepEqual(await smith(visage, shield, false, I.ANTI_DRAGON_SHIELD), { made: 0, kept: true, refused: false }, "nor with the shield used on the anvil");
});

test("a range on a free world bakes no potato, and says what it says of members' raw food", async (t) => {
  const [id, x, y, at] = STATIONS.Range;
  const cook = async (raw, cooked) => {
    const f = actor(t, at, [raw]);
    await f.send({ type: "item_on_object", itemId: raw, slot: 0, widgetId: 149 << 16, objectId: id, x, y }, 12);
    return [f.amount(raw), f.amount(cooked), f.messages.includes(MEMBERS_ITEM)];
  };
  assert.deepEqual(await cook(I.POTATO, I.BAKED_POTATO), [1, 0, true], "a baked potato is members' (Wiki)");
  assert.deepEqual(await cook(I.RAW_BASS, I.BASS), [1, 0, true]);
  assert.deepEqual(await cook(I.RAW_SHRIMPS, I.SHRIMPS), [0, 1, false]);
});

// From server/, after `yarn build`: node --test tests/player-sdk-free-world-rows.test.cjs
// The skill catalogue's `members` flags (plugins/player-sdk/data/skill-methods.json) against what a real free-to-play world
// refuses: every plugin loaded with world.json's FreeToPlay on, its own hooks asked, and an anvil and a range used.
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
const ROWS = require("../plugins/player-sdk/data/skill-methods.json");

const SMITHING = 312;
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
  const sender = p.getPacketSender(), real = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...args) => { messages.push(text); return real(text, ...args); };
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  for (const skill of [core.Skill.SMITHING, core.Skill.COOKING]) p.getSkillManager().setLevel(skill, 99);
  messages.length = 0;
  items.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id)));
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  return { p, messages, amount: (id) => p.getInventory().getAmount(id), async send(packet, ticks) {
    await connection.dispatch([packet]);
    for (let i = 0; i < ticks; i++) {
      connection.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  } };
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
  const wrong = ROWS.filter((row) => row.members !== true).map((row) => [row.skill, row.name, refusal(p, row)]).filter(([skill, name, why]) => why
    // The plain plank is the one free thing the sawmill cuts (Wiki, Sawmill operator); it gives no Construction experience.
    && !(skill === "construction" && name === "Plank"));
  assert.deepEqual(wrong, []);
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
    woodcutting: ["burnt tree"],
    mining: ["Gold vein", "Pure essence", "Soft clay rocks"],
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

test("the anvil refuses what its rows call members', and still makes the rest", async (t) => {
  const smith = async (product, component) => {
    const f = actor(t, [3187, 3424, 0], [I.HAMMER, I.BRONZE_BAR, I.BRONZE_BAR]);
    await f.send({ type: "object_option", id: 2097, x: 3188, y: 3424, clickType: 1 }, 4);
    assert.equal(f.p.getInterfaceId(), SMITHING, "the smithing window");
    await f.send({ type: "widget_action", widgetId: (SMITHING << 16) | component, groupId: SMITHING, childId: component, slot: -1, itemId: -1, buttonNum: 1 }, 12);
    return [f.amount(product), f.amount(I.BRONZE_BAR), f.messages.includes("You need to be on a members' world to make that.")];
  };
  const at = (product) => require("../plugins/skills/smithing/Data.Smithing").productsFor(I.BRONZE_BAR).find(({ itemId }) => itemId === product).component;
  assert.deepEqual(await smith(I.BRONZE_CLAWS, at(I.BRONZE_CLAWS)), [0, 2, true], "bronze claws are members' (Wiki)");
  assert.deepEqual(await smith(I.BRONZE_DAGGER, at(I.BRONZE_DAGGER)), [2, 0, false], "both bars, as All is chosen");
});

test("a range on a free world bakes no potato, and still cooks shrimps", async (t) => {
  const cook = async (raw, cooked) => {
    const f = actor(t, [3231, 3196, 0], [raw]);
    await f.send({ type: "item_on_object", itemId: raw, slot: 0, widgetId: 149 << 16, objectId: 26181, x: 3230, y: 3196 }, 12);
    return [f.amount(raw), f.amount(cooked)];
  };
  assert.deepEqual(await cook(I.POTATO, I.BAKED_POTATO), [1, 0], "a baked potato is members' (Wiki)");
  assert.deepEqual(await cook(I.RAW_SHRIMPS, I.SHRIMPS), [0, 1]);
});

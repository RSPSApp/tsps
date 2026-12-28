// Run after `yarn build`: node --test tests/miscellania-approval-work.test.cjs
//
// What raises and lowers Miscellania's approval (OSRS Wiki, Managing Miscellania, revid 15399550) and the
// islanders' Check-Approval (Leagues V recordings rsprox 91, 1757 and 1835, and the Wiki transcripts).
// Real Player, PlayerSession and ClientConnection, every plugin, the real map; clicks are the client's packets.
// No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const SUPPORT = 90, COMPLETE = 100;
const QUESTION = "Can you tell me how the kingdom approves of me?";
const REFUSAL = "Kingdom? Etceteria is ruled by a Queen and we don't approve of you.";
const MISCELLANIA = [3653, 3654, 3655, 3656];
const ETCETERIA = [767, 768, 769, 770, 771, 772, 775, 776, 3658, 3659];
let core, I;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  new NpcDefinitionLoader().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const x of [2500, 2560, 2620]) for (const y of [3840, 3900]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const approval = (player) => {
  const request = { player, value: null };
  PM.emitCustomEvent("miscellania:get-approval", request);
  return request.value;
};
const setApproval = (player, value) => PM.emitCustomEvent("miscellania:set-approval", { player, value });

function actor(t, [x, y], { stage = COMPLETE, royalTrouble = false, value = 60 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("regent" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  PlayerSave.applyAttributeDefaults(player);
  player.setAttribute("quest.throne_of_miscellania.stage", stage);
  if (royalTrouble) player.setAttribute("quest.royal_trouble.stage", 30);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.WOODCUTTING, core.Skill.THIEVING]) {
    player.getSkillManager().setMaxLevels(skill, 99, false);
    player.getSkillManager().setCurrentLevels(skill, 99, false);
  }
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  setApproval(player, value);
  const boxes = [];
  const manager = player.getDialogueManager();
  const say = manager.startDialogues.bind(manager);
  manager.startDialogues = (chain, ...rest) => { boxes.push(...chain.getDialogues().values()); return say(chain, ...rest); };
  t.after(() => {
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const f = { player, connection, boxes, inv: player.getInventory() };
  for (let i = 0; i < 2; i++) tick(f);
  boxes.length = 0;
  return f;
}

/** The NPC the spawn table puts on the islands, with the player beside it. */
function npcOf(t, id) {
  const row = SPAWNS.find((spawn) => spawn.id === id && spawn.x >= 2496 && spawn.x <= 2623 && spawn.y >= 3840);
  const npc = core.NPC.create(id, new core.Location(row.x, row.y, 0));
  core.World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  return npc;
}

function tick(f) {
  f.connection.processTurnPackets();
  core.World.process();
}
async function send(f, packet, ticks = 3) {
  await f.connection.dispatch([packet]);
  for (let i = 0; i < ticks; i++) tick(f);
}
function choose(f, npc, option) {
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `the cache offers ${option}`);
  return send(f, { type: "npc_option", index: npc.getIndex(), clickType });
}
/** Clicks through a talk, picking the given options in turn, until it closes. */
async function talk(f, npc, picks) {
  await choose(f, npc, "Talk-to");
  const wanted = [...picks];
  for (let i = 0; i < 40; i++) {
    const pending = core.MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      const at = pending.options.indexOf(wanted[0]);
      assert.ok(at >= 0, `${wanted[0]} among ${pending.options}`);
      wanted.shift();
      await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 }, 2);
    } else if (f.player.getDialogueManager().getCurrent()) {
      await send(f, { type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }, 2);
    } else break;
  }
  assert.deepEqual(wanted, [], "every option came up");
}
const beside = (npc) => [npc.getLocation().getX(), npc.getLocation().getY() + 1];
const spoken = (f) => f.boxes.map((box) => box.getText());

test("Miscellania's four give a regent the recorded percentages", async (t) => {
  for (const id of MISCELLANIA) {
    const npc = npcOf(t, id);
    for (const [value, percent] of [[94, 74], [116, 91], [122, 96]]) {
      const f = actor(t, beside(npc), { value });
      await choose(f, npc, "Check-Approval");
      assert.deepEqual(spoken(f), [QUESTION, `${percent}% of people approve of you.`], npc.getDefinition().getName());
      assert.equal(approval(f.player), value, "asking changes nothing");
    }
  }
});

test("before the quest is complete Miscellania's four ask who you are (rsprox 91)", async (t) => {
  for (const id of MISCELLANIA) {
    const npc = npcOf(t, id);
    for (const stage of [0, SUPPORT]) {
      const f = actor(t, beside(npc), { stage });
      await choose(f, npc, "Check-Approval");
      assert.deepEqual(spoken(f), [QUESTION, "Who are you again?"], npc.getDefinition().getName());
    }
  }
});

test("Etceteria's ten refuse until Royal Trouble is complete, then answer", async (t) => {
  for (const id of ETCETERIA) {
    const npc = npcOf(t, id);
    const before = actor(t, beside(npc), { value: 94 });
    await choose(before, npc, "Check-Approval");
    assert.deepEqual(spoken(before), [QUESTION, REFUSAL], npc.getDefinition().getName());
    const f = actor(t, beside(npc), { value: 94, royalTrouble: true });
    await choose(f, npc, "Check-Approval");
    assert.deepEqual(spoken(f), [QUESTION, "74% of people approve of you."], npc.getDefinition().getName());
  }
});

test("a sale raises approval by 1 on its chance: 50% for flowers, 10% for a rake or sickle", async (t) => {
  const sales = [
    [3673, ["Yes, please."], "MIXED_FLOWERS", 0.49, 0.5],
    [3656, ["I'd like a rake, please."], "RAKE", 0.09, 0.1],
    [3656, ["I'd like an iron sickle, please."], "IRON_SICKLE", 0.09, 0.1],
  ];
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [id, picks, item, hit, miss] of sales) {
    const npc = npcOf(t, id);
    for (const [roll, gain] of [[hit, 1], [miss, 0]]) {
      const f = actor(t, beside(npc));
      f.inv.add(new core.Item(I.COINS, 15));
      Math.random = () => roll;
      await talk(f, npc, picks);
      Math.random = random;
      assert.equal(f.inv.getAmount(I[item]), 1, `${item} sold`);
      assert.equal(f.inv.getAmount(I.COINS), 0);
      assert.equal(approval(f.player), 60 + gain, `${item} at ${roll}`);
    }
  }
});

test("a sale before the quest is complete leaves approval to the quest", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const npc = npcOf(t, 3673);
  const f = actor(t, beside(npc), { stage: SUPPORT });
  f.inv.add(new core.Item(I.COINS, 15));
  Math.random = () => 0;
  await talk(f, npc, ["Yes, please."]);
  Math.random = random;
  assert.equal(f.inv.getAmount(I.MIXED_FLOWERS), 1);
  assert.equal(approval(f.player), 60);
});

test("a theft from a Miscellania stall costs 4, from an Etceteria stall nothing", async (t) => {
  for (const [id, at, value, left] of [
    [4705, [2513, 3862], 60, 56], [4706, [2517, 3862], 60, 56], [4705, [2519, 3866], 3, 0],
    [4707, [2606, 3876], 60, 60], [4708, [2600, 3876], 60, 60],
  ]) {
    const f = actor(t, standBeside(id, at), { value, royalTrouble: true });
    const before = f.player.getSkillManager().getExperience(core.Skill.THIEVING);
    await send(f, { type: "object_option", id, x: at[0], y: at[1], clickType: optionOf(id, "Steal-from") }, 8);
    assert.ok(f.player.getSkillManager().getExperience(core.Skill.THIEVING) > before, `stole from ${id}`);
    assert.equal(approval(f.player), left, `stall ${id}`);
  }
});

test("a theft below 25% is made good a day at a time, across logins (steps from rsprox 948)", async (t) => {
  const now = Date.now();
  let days = 0;
  t.mock.method(Date, "now", () => now + days * 86_400_000);
  const at = [2513, 3862];
  let f = actor(t, standBeside(4705, at), { value: 12, royalTrouble: true });
  await send(f, { type: "object_option", id: 4705, x: at[0], y: at[1], clickType: optionOf(4705, "Steal-from") }, 8);
  assert.equal(approval(f.player), 8);
  const seen = [];
  for (const wait of [0, 1, 1, 1, 1, 1, 1]) {
    const codec = new JsonPlayerPersistence();
    const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
    days += wait;
    f = actor(t, standBeside(4705, at));
    codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    seen.push(approval(f.player));
  }
  assert.deepEqual(seen, [8, 12, 17, 23, 30, 32, 32]);
});

const optionOf = (id, name) => core.ObjectDefinition.forId(id).getActions().indexOf(name) + 1;

/** A walkable tile against an object's south or north side. */
function standBeside(id, [x, y]) {
  const definition = core.ObjectDefinition.forId(id);
  const size = Math.max(definition.getSizeX(), definition.getSizeY());
  for (const [dx, dy] of [[0, -1], [0, size], [-1, 0], [size, 0], [1, -1], [1, size], [-1, 1], [size, 1]]) {
    const tile = new core.Location(x + dx, y + dy, 0);
    if (!core.RegionManager.blocked(tile, null)) return [x + dx, y + dy];
  }
  return assert.fail(`no tile beside ${id}`);
}

test("killing a Miscellania civilian costs 6, an Etceteria Skraeling nothing", async (t) => {
  for (const [id, value, left] of [[3674, 60, 54], [3682, 60, 54], [3684, 60, 54], [3677, 4, 0], [773, 60, 60]]) {
    const npc = npcOf(t, id);
    const f = actor(t, beside(npc), { value, royalTrouble: true });
    npc.getCombat().addDamage(f.player, 5);
    core.TaskManager.submit(new core.NPCDeathTask(npc));
    for (let i = 0; i < 8; i++) tick(f);
    assert.equal(approval(f.player), left, npc.getDefinition().getName());
  }
});

test("a felling axe's chop that gives no log gives no approval", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [id, at, log] of [[9036, [2593, 3893], "TEAK_LOGS"], [9034, [2607, 3895], "MAHOGANY_LOGS"]]) {
    const f = actor(t, standBeside(id, at), { royalTrouble: true });
    f.inv.add(new core.Item(I.RUNE_FELLING_AXE, 1));
    f.inv.add(new core.Item(I.FORESTERS_RATION, 50));
    Math.random = () => 0.19; // under the ration's one in five, over the tree's one in eight to fall
    await send(f, { type: "object_option", id, x: at[0], y: at[1], clickType: optionOf(id, "Chop down") });
    for (let i = 0; i < 100 && f.inv.getAmount(I.FORESTERS_RATION) > 48; i++) tick(f);
    Math.random = random;
    assert.ok(f.inv.getAmount(I.FORESTERS_RATION) <= 48, "two chops with a ration");
    assert.equal(f.inv.getAmount(I[log]), 0);
    assert.equal(approval(f.player), 60, log);
    core.TaskManager.cancelTasks(f.player.getIndex());
  }
});

test("each teak and mahogany log cut on Etceteria raises approval by 1 after Royal Trouble", async (t) => {
  const cutters = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "woodcutting:success") cutters.push(event.player); return emit(name, event); });
  for (const [id, at, log] of [[9036, [2593, 3893], "TEAK_LOGS"], [9034, [2607, 3895], "MAHOGANY_LOGS"]]) {
    for (const royalTrouble of [true, false]) {
      const f = actor(t, standBeside(id, at), { royalTrouble });
      f.inv.add(new core.Item(I.RUNE_AXE, 1));
      await send(f, { type: "object_option", id, x: at[0], y: at[1], clickType: optionOf(id, "Chop down") });
      for (let i = 0; i < 200 && !cutters.includes(f.player); i++) tick(f);
      const cut = cutters.filter((player) => player === f.player).length;
      assert.equal(f.inv.getAmount(I[log]), 0, `${log} go to Carpenter Kjallak`);
      // Before Royal Trouble the Queen's trees are refused: no log, so no approval.
      if (!royalTrouble) assert.equal(cut, 0, `${log} refused before Royal Trouble`);
      else assert.ok(cut >= 1, `${log} cut`);
      assert.equal(approval(f.player), 60 + (royalTrouble ? cut : 0), `${log}, Royal Trouble ${royalTrouble}`);
      core.TaskManager.cancelTasks(f.player.getIndex());
    }
  }
});

test("a regent's tuna, lobsters and swordfish go to Fisherman Frodi, whose thanks come with the approval", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  let certain = false;
  PM.createApi("MiscellaniaApprovalCatches").onCustomEvent("fishing:catch-chance", (event) => { if (certain) event.chance = 1; });
  const frodi = npcOf(t, 3655);
  for (const [value, gain] of [[0.49, 1], [0.5, 0]]) {
    const f = actor(t, [2577, 3853]);
    f.player.getSkillManager().setMaxLevels(core.Skill.FISHING, 99, false);
    f.player.getSkillManager().setCurrentLevels(core.Skill.FISHING, 99, false);
    f.inv.add(new core.Item(I.LOBSTER_POT, 1));
    const spot = core.NPC.create(3657, new core.Location(2577, 3854, 0));
    core.World.getNpcs().add(spot);
    t.after(() => { if (spot.isRegistered()) core.World.getNpcs().remove(spot); });
    core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
    const said = [], before = approval(f.player);
    frodi.forceChat = (text) => said.push(text);
    const xp = f.player.getSkillManager().getExperience(core.Skill.FISHING);
    certain = true;
    Math.random = () => value;
    await choose(f, spot, "Cage");
    for (let i = 0; i < 20 && f.player.getSkillManager().getExperience(core.Skill.FISHING) === xp; i++) tick(f);
    Math.random = random;
    certain = false;
    assert.ok(f.player.getSkillManager().getExperience(core.Skill.FISHING) > xp, "caught");
    assert.deepEqual([approval(f.player) - before, f.inv.getAmount(I.RAW_LOBSTER), said], [gain, 0, gain ? ["Thanks!"] : []]);
  }
});

test("the same fish caught off the islands stays the player's", () => {
  const ask = (x, y, itemId) => {
    const request = { player: { getLocation: () => new core.Location(x, y, 0) }, itemId, taker: null };
    PM.emitCustomEvent("fishing:hand-over", request);
    return request.taker;
  };
  assert.deepEqual([ask(2577, 3853, I.RAW_TUNA), ask(2577, 3853, I.RAW_SHARK), ask(2924, 3178, I.RAW_TUNA)], ["Fisherman Frodi", null, null]);
});

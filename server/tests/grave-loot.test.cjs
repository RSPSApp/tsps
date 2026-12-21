// Run after `yarn build`: node --test tests/grave-loot.test.cjs
// Loot on a grave, and the order a death fee is paid in at a grave and Death's Office (docs/gravestones.md, "Loot" and
// "Paying"). Real engine: every plugin loaded, the real death task, and clicks sent as a client sends them.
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
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");

const COINS = 995, WHIP = 4151, SCIMITAR = 1333, HELM = 1163, SHIELD = 1187, ROPE = 954, DEATH_RUNE = 560, BAG = 22586;
const HEAD = 0, WEAPON = 3;
const MAX = 2147483647;
const FIELD = [3222, 3218, 0], AWAY = [3222, 3240, 0];
const RETRIEVED = "You successfully retrieved everything from your gravestone.";
const FULL = "Your inventory is too full.";
const SHORT = "You don't have enough coins with you or in your bank to pay the fee.";
const PAID_ITEMS = { [WHIP]: 1, [SHIELD]: 1 };
const FREE_ITEMS = { [SCIMITAR]: 1, [ROPE]: 2, [DEATH_RUNE]: 500 };
const LOST = { ...PAID_ITEMS, ...FREE_ITEMS };

let core;
let nextIndex = 1900;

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

function fixture(t, { mode = "none", asks = false } = {}) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(nextIndex++);
  player.setUsername(`graveloot${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.DEFENCE]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode);
  const connection = new ClientConnection(transport);
  connection.player = player;
  const f = { player, connection, lines: [] };
  t.mock.method(player, "sendMessage", (line) => f.lines.push(line));
  PM.emitCustomEvent("gravestones:met-death", { player });
  varbit(f, "gravestone_disable_warning", asks ? 0 : 1);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  moveTo(f, FIELD);
  return f;
}

function varbit({ player }, name, value) {
  const id = core.CacheDefinitions.getVarbitId(name);
  if (value !== undefined) player.getPacketSender().sendVarbit(id, value);
  return player.getPacketSender().getVarbit(id);
}

function moveTo({ player }, [x, y, z]) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false; // the client has been placed
}

const item = (id, amount = 1, meta) => new core.Item(id, amount, meta);
const give = (items) => ({ player }) => { for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount); };

/** Dies in Lumbridge with what `load` gives, skulled so that nothing is kept, and comes back to the grave. */
function die(f, load) {
  const { player } = f;
  moveTo(f, FIELD);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  load(f);
  player.setSkullTimer(100);
  player.setHitpoints(0);
  tick(9);
  AreaManager.process(player);
  tick(3);
  assert.ok(player.getHitpoints() > 0, "alive again");
  player.setHitpoints(99);
  moveTo(f, FIELD);
  f.lines.length = 0;
}

async function packet(f, value) {
  await f.connection.dispatch([value]);
  f.connection.processTurnPackets();
}

/** A click on the grave's option. It is within reach, so it is done on the next tick. */
async function clickGrave(f, option, npc = Grave.npcOf(f.player)) {
  const op = npc.getCurrentDefinition(f.player)?.getActions?.()?.indexOf(option) + 1 || { Check: 1, Loot: 3 }[option];
  await packet(f, { type: "npc_option", index: npc.getIndex(), clickType: op });
  core.TaskManager.processWalkTo(f.player.getIndex());
}
const loot = (f) => clickGrave(f, "Loot");
const button = (f, name, extra = {}) => {
  const id = core.CacheDefinitions.getComponentId(name);
  return packet(f, { type: "widget_action", widgetId: id, groupId: id >>> 16, childId: id & 0xffff, buttonNum: 1, ...extra });
};
const pick = (f, option) => packet(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
const question = (f) => MultiChatboxPrompt.getPending(f.player)?.title ?? null;

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const items = (container) => count(container.getValidItems().map((held) => [held.getId(), held.getAmount()]));
const carried = ({ player }) => items(player.getInventory());
const graveOf = ({ player }) => player.getAttribute("gravestones:grave") ?? null;
const records = (list) => count((list ?? []).filter(Boolean).map(({ id, amount }) => [id, amount]));
const inGrave = (f) => records(graveOf(f)?.items);
const inOffice = ({ player }) => records(player.getAttribute("gravestones:office"));
const without = ({ [COINS]: _, ...rest }) => rest;
const coffer = ({ player }) => player.getAttribute("gravestones:coffer") ?? 0;
const banked = ({ player }) => player.getBank(0).getAmount(COINS);
const text = (amount) => amount.toLocaleString("en-US");

function fund(f, [inCoffer, inInventory, , inBank]) {
  if (inCoffer) PM.emitCustomEvent("gravestones:coffer-adjust", { player: f.player, amount: inCoffer, ok: false });
  if (inInventory) f.player.getInventory().adds(COINS, inInventory);
  if (inBank) f.player.getBank(0).add(item(COINS, inBank));
}

/** Coins in the Coffer, carried, held and banked, before and after: `lines` are the payment's. */
function purses(fee, unit, office) {
  const all = `Death charges you ${unit(fee)}.`;
  const nothingLeft = `${all} You have nothing left in Death's Coffer.`;
  const bank = (amount) => `Payment has been taken from your bank: ${unit(amount)}`;
  return [
    [[0, 0, 0, fee], [0, 0, 0, 0], [bank(fee)]],
    [[0, fee, fee, fee], [0, 0, fee, fee], [all]],
    [[0, fee - 1, 0, 1], [0, 0, 0, 0], [bank(1), all]],
    [[fee + 9, 7, 8, 9], [9, 7, 8, 9], [`${all} You have ${unit(9)} left in Death's Coffer.`]],
    [[1000, 200, 0, fee], [0, 0, 0, 1200], [bank(fee - 1200), nothingLeft]],
    [[0, 0, fee, 0], [0, 0, 0, 0], [all]],
    ...(office ? [
      [[0, 0, fee, fee], [0, 0, fee, 0], [bank(fee)]], // 227/00095 t10884, 00100 t4952
      [[0, 0, fee, fee - 5], [0, 0, fee - 5, 0], [bank(fee - 5), all]], // 243/923325 t93
    ] : [
      [[0, 0, fee, fee], [0, 0, 0, fee], [all]], // 238/04127 t715
      [[0, 768, fee - 768, 0], [0, 0, 0, 0], [all]], // 237/01156 t27066
      [[0, 0, fee - 1, fee], [0, 0, fee - 1, 0], [bank(fee)]], // 227/910600 t1273
    ]),
  ];
}

test("Loot pays the fee and takes everything, free and paid, on one click", async (t) => {
  const f = fixture(t);
  die(f, give(LOST));
  const fee = Grave.fee(f.player);
  assert.ok(fee >= 2000, `${fee}`);
  assert.deepEqual([inGrave(f), carried(f)], [LOST, {}]);
  fund(f, [0, 0, 0, fee + 3]);
  await loot(f);
  assert.deepEqual(f.lines, [`Payment has been taken from your bank: ${text(fee)} x Coins`, RETRIEVED]);
  assert.deepEqual([carried(f), banked(f), graveOf(f)], [LOST, 3, null]);
  assert.equal(question(f), null);
});

test("a grave's fee: the Coffer, then coins carried, then the grave's own coins if they cover the rest, else the bank", async (t) => {
  for (const index of purses(1, String, false).keys()) {
    for (const how of ["Loot", "pay button"]) {
      const f = fixture(t);
      die(f, give(LOST));
      const fee = Grave.fee(f.player);
      const [has, left, lines] = purses(fee, (n) => `${text(n)} x Coins`, false)[index];
      if (has[2]) graveOf(f).items.push({ id: COINS, amount: has[2], meta: null });
      fund(f, has);
      if (how === "Loot") {
        await loot(f);
        assert.deepEqual(f.lines, [...lines, RETRIEVED], `${has}`);
        assert.deepEqual([coffer(f), carried(f)[COINS] ?? 0, banked(f)], [left[0], left[1] + left[2], left[3]], `${has}`);
        assert.deepEqual(without(carried(f)), LOST);
        assert.equal(graveOf(f), null);
      } else {
        await clickGrave(f, "Check");
        await button(f, "gravestone_generic:paybutton");
        assert.deepEqual(f.lines, lines, `${has}`);
        assert.deepEqual([coffer(f), carried(f)[COINS] ?? 0, inGrave(f)[COINS] ?? 0, banked(f)], left, `${has}`);
        assert.deepEqual([without(inGrave(f)), graveOf(f).feePaid], [LOST, true]);
      }
    }
  }
});

test("one coin short: the line, nothing is paid, and Loot takes the free items", async (t) => {
  for (const place of [0, 1, 2, 3]) {
    const f = fixture(t, { asks: true });
    die(f, give(LOST));
    const has = [0, 0, 0, 0];
    has[place] = Grave.fee(f.player) - 1;
    if (has[2]) graveOf(f).items.push({ id: COINS, amount: has[2], meta: null });
    fund(f, has);
    await loot(f);
    assert.equal(question(f), null, "refused without asking");
    assert.deepEqual(f.lines, [SHORT]);
    assert.deepEqual([without(carried(f)), inGrave(f)], [FREE_ITEMS, PAID_ITEMS]);
    assert.deepEqual([coffer(f), (carried(f)[COINS] ?? 0), banked(f)], [has[0], has[1] + has[2], has[3]]);
    await loot(f);
    assert.deepEqual(inGrave(f), PAID_ITEMS, "never free");
  }
});

test("with no fee due, Loot takes everything without a payment", async (t) => {
  const f = fixture(t, { asks: true });
  die(f, give(FREE_ITEMS));
  await loot(f);
  assert.deepEqual([f.lines, carried(f), graveOf(f)], [[RETRIEVED], FREE_ITEMS, null]);
});

test("with the confirmation on, Loot asks first: no takes nothing, yes everything, and it can be turned off", async (t) => {
  const f = fixture(t, { asks: true });
  die(f, give(LOST));
  const fee = Grave.fee(f.player);
  fund(f, [0, 0, 0, 3 * fee]);
  const nothing = () => assert.deepEqual([carried(f), inGrave(f), banked(f), f.lines], [{}, LOST, 3 * fee, []]);
  await loot(f);
  assert.equal(question(f), `Pay ${text(fee)} x Coins?`);
  nothing();
  await pick(f, 3);
  nothing();
  await loot(f);
  moveTo(f, AWAY);
  await pick(f, 1);
  nothing();
  moveTo(f, FIELD);
  await loot(f);
  await pick(f, 1);
  assert.deepEqual([carried(f), graveOf(f), banked(f)], [LOST, null, 2 * fee]);
  assert.equal(varbit(f, "gravestone_disable_warning"), 0);

  die(f, give(LOST));
  await loot(f);
  await pick(f, 2);
  assert.deepEqual([carried(f), graveOf(f), banked(f)], [LOST, null, fee]);
  assert.equal(varbit(f, "gravestone_disable_warning"), 1);

  // A fee Death's Coffer covers alone isn't asked about (243/980001 t723, at a service).
  varbit(f, "gravestone_disable_warning", 0);
  die(f, give(LOST));
  fund(f, [fee, 0, 0, 0]);
  await loot(f);
  assert.deepEqual([carried(f), graveOf(f), coffer(f), banked(f)], [LOST, null, 0, fee]);
});

test("the grave expires before the answer: nothing is paid or lost", async (t) => {
  const f = fixture(t, { asks: true });
  die(f, give(LOST));
  fund(f, [0, 0, 0, 1000000]);
  await loot(f);
  assert.ok(question(f));
  PM.emitCustomEvent("gravestones:expire", { player: f.player });
  await pick(f, 1);
  assert.deepEqual([carried(f), graveOf(f), banked(f), inOffice(f)], [{}, null, 1000000, LOST]);
});

test("what doesn't fit stays, paid for: no line for a part, a line when nothing fits, and the fee is paid once", async (t) => {
  const f = fixture(t);
  die(f, give({ ...LOST, [ROPE]: 6 }));
  const fee = Grave.fee(f.player);
  fund(f, [0, 0, 0, 5 * fee]);
  f.player.getInventory().adds(HELM, 28);
  await loot(f);
  assert.deepEqual([f.lines, banked(f), inGrave(f)[ROPE]], [[FULL], 5 * fee, 6], "nothing fits: not paid either");
  await clickGrave(f, "Check");
  await button(f, "gravestone_generic:freeitems", { slot: graveOf(f).items.findIndex(({ id }) => id === ROPE), itemId: ROPE });
  assert.equal(f.lines.at(-1), "Your inventory is too full to take that.");

  f.player.getInventory().deleteNumber(HELM, 7);
  f.lines.length = 0;
  await loot(f);
  assert.deepEqual(f.lines, [`Payment has been taken from your bank: ${text(fee)} x Coins`]);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  const total = () => count([...Object.entries(carried(f)), ...Object.entries(inGrave(f))]);
  assert.deepEqual(total(), { ...LOST, [ROPE]: 6, [HELM]: 21 }, "nothing lost or doubled");

  // Still paid for after a save.
  const { attributes } = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player)));
  f.player.setAttribute("gravestones:grave", attributes["gravestones:grave"]);

  f.player.getInventory().deleteNumber(HELM, 21);
  await loot(f);
  assert.deepEqual([carried(f), graveOf(f), banked(f)], [{ ...LOST, [ROPE]: 6 }, null, 4 * fee]);
  assert.equal(f.lines.at(-1), RETRIEVED);
});

test("a stack near the maximum takes what it can; the rest stays in the grave", async (t) => {
  const f = fixture(t);
  die(f, give({ [DEATH_RUNE]: 500 }));
  f.player.getInventory().adds(DEATH_RUNE, MAX - 100);
  await loot(f);
  assert.deepEqual([carried(f), inGrave(f)], [{ [DEATH_RUNE]: MAX }, { [DEATH_RUNE]: 400 }]);
  await loot(f);
  assert.deepEqual([carried(f), inGrave(f), f.lines], [{ [DEATH_RUNE]: MAX }, { [DEATH_RUNE]: 400 }, [FULL]]);
});

test("a looting bag's lost contents come back once", async (t) => {
  const f = fixture(t);
  die(f, ({ player }) => {
    const bag = item(BAG);
    require("../plugins/items/LootingBag.plugin")._test.store(bag, item(DEATH_RUNE, 500));
    player.getInventory().setItem(0, bag);
    player.getInventory().adds(ROPE, 1);
  });
  const lost = inGrave(f);
  assert.equal(lost[DEATH_RUNE], 500);
  await loot(f);
  assert.deepEqual([carried(f), graveOf(f)], [lost, null]);
});

for (const mode of ["ironman", "hardcore", "group"]) {
  test(`${mode} Ironman: Loot costs half`, async (t) => {
    const normal = fixture(t);
    die(normal, give(LOST));
    const f = fixture(t, { mode });
    die(f, give(LOST));
    const fee = Grave.fee(normal.player) / 2;
    fund(f, [0, 0, 0, fee]);
    await loot(f);
    assert.deepEqual([carried(f), banked(f), graveOf(f)], [LOST, 0, null]);
  });
}

test("someone else's grave gives nothing", async (t) => {
  const owner = fixture(t);
  die(owner, give(FREE_ITEMS));
  const f = fixture(t);
  await clickGrave(f, "Loot", Grave.npcOf(owner.player));
  tick(2);
  assert.deepEqual([carried(f), inGrave(owner)], [{}, FREE_ITEMS]);
});

const wearing = (extra = {}) => (f) => {
  give(extra)(f);
  f.player.getEquipment().setItem(HEAD, item(HELM));
  f.player.getEquipment().setItem(WEAPON, item(SCIMITAR));
};

test("with auto-equip on, worn items go back on a tick after the Loot, and what then fits is taken", async (t) => {
  const f = fixture(t);
  varbit(f, "settings_gravestone_autoequip", 1);
  die(f, wearing({ [ROPE]: 3 }));
  f.player.getInventory().adds(SHIELD, 25);
  await loot(f);
  assert.deepEqual([items(f.player.getEquipment()), f.lines], [{}, []], "not yet");
  assert.deepEqual(inGrave(f), { [ROPE]: 2 });
  tick();
  assert.deepEqual(items(f.player.getEquipment()), { [HELM]: 1, [SCIMITAR]: 1 });
  assert.deepEqual([carried(f), graveOf(f), f.lines], [{ [SHIELD]: 25, [ROPE]: 3 }, null, [RETRIEVED]]);
});

test("the grave expiring, a death or a logout before that tick loses and doubles nothing", async (t) => {
  for (const event of ["expire", "death", "logout"]) {
    const f = fixture(t);
    const { player } = f;
    varbit(f, "settings_gravestone_autoequip", 1);
    die(f, wearing({ [ROPE]: 3 }));
    player.getInventory().adds(SHIELD, 25);
    await loot(f);
    if (event === "expire") PM.emitCustomEvent("gravestones:expire", { player });
    if (event === "death") player.setHitpoints(0);
    if (event === "logout") player.setRegistered(false);
    tick();
    const all = count([carried(f), items(player.getEquipment()), inGrave(f), inOffice(f)].flatMap(Object.entries));
    assert.deepEqual(all, { [HELM]: 1, [SCIMITAR]: 1, [ROPE]: 3, [SHIELD]: 25 }, event);
    if (event !== "expire") assert.deepEqual(items(player.getEquipment()), {}, event);
    player.setRegistered(true);
  }
});

test("a grave from an older save, without a layout, is looted the same", async (t) => {
  const f = fixture(t);
  varbit(f, "settings_gravestone_autoequip", 1);
  die(f, give(LOST));
  const { layout, feeMultiplier, ...old } = graveOf(f);
  f.player.setAttribute("gravestones:grave", JSON.parse(JSON.stringify(old)));
  fund(f, [0, 0, 0, 1000000]);
  await loot(f);
  tick();
  assert.deepEqual([carried(f), graveOf(f)], [LOST, null]);
});

test("Death's Office: the Coffer, then coins carried, then the bank, and the office's own coins pay what it can't", async (t) => {
  for (const index of purses(1, String, true).keys()) {
    const f = fixture(t);
    const { player } = f;
    const office = [{ id: COINS, amount: 1, meta: null }, { id: WHIP, amount: 1, meta: null }, { id: ROPE, amount: 2, meta: null }];
    player.setAttribute("gravestones:office", office);
    const state = { player };
    PM.emitCustomEvent("gravestones:state", state);
    const { fee } = state.office[1];
    const [has, left, lines] = purses(fee, (n) => `${text(n)} coins`, true)[index];
    if (has[2]) office[0].amount = has[2];
    else office[0] = null;
    fund(f, has);
    require("../plugins/areas/deathsoffice/Retrieval.DeathsOffice").open(player);
    await button(f, "death_office:takeall");
    assert.equal(question(f), `Death will charge ${text(fee)} coins.`);
    await pick(f, 1);
    assert.deepEqual(f.lines, lines, `${has}`);
    assert.deepEqual([coffer(f), carried(f)[COINS] ?? 0, banked(f)], [left[0], left[1] + left[2], left[3]], `${has}`);
    assert.deepEqual([without(carried(f)), inOffice(f)], [{ [WHIP]: 1, [ROPE]: 2 }, {}]);
    if (has[2] && !has[1]) {
      assert.equal(player.getInventory().getValidItems().at(-1).getId(), left[2] ? COINS : ROPE, "coins come out last");
    }
  }
});

// Run after `yarn build`: node --test tests/legacy-duel.test.cjs
//
// The Emir's Arena's Legacy Duel from the challenge to the way out, as captured (rsprox 1591-1604, rev 225.1; the lines
// asserted here are the captures', with other names). Every plugin loaded, players who logged in, clicks as the client
// sends them, real World ticks. The cache's own two screens first (DuelStaking off); the staking window at the end.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("legacy-duel");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
require("./helpers/with-plugins-off.cjs")("DuelStaking");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { DuelRule } = require("../dist/game/content/Duelling");

const DuelArena = require("../plugins/minigames/DuelArena.plugin");
const Battle = require("../plugins/minigames/duelarena/Battle.DuelArena");
const { messages: LINES, arena, legacy } = require("../plugins/minigames/data/pvp-arena.json");

const OPTIONS = 755, CONFIRM = 756, SIDE = (161 << 16) | 74, DUEL_SIDE = 268;
const ACCEPT = 86, DECLINE = 87, STATUS = 83;
const DUEL = [3366, 3270];
const SAVED = "duel-arena:saved-options", LAST = "duel-arena:last-options";
const WAITING = "inventory:window-items";
const uid = (group, child) => (group << 16) | child;
const mask = (...rules) => rules.reduce((bits, rule) => bits | rule.getConfigId(), 0);
/** The options screen's component for each option, by the cache's order. */
const BUTTON = new Map([
  [DuelRule.NO_RANGED, 30], [DuelRule.NO_MELEE, 31], [DuelRule.NO_MAGIC, 32], [DuelRule.NO_SPECIAL_ATTACKS, 33],
  [DuelRule.FUN_WEAPONS, 34], [DuelRule.NO_FORFEIT, 35], [DuelRule.NO_PRAYER, 36], [DuelRule.NO_POTIONS, 37],
  [DuelRule.NO_FOOD, 38], [DuelRule.NO_MOVEMENT, 39], [DuelRule.LOCK_WEAPON, 40], [DuelRule.SHOW_INVENTORIES, 41],
  [DuelRule.NO_HELM, 48], [DuelRule.NO_WEAPON, 51], [DuelRule.NO_SHIELD, 53], [DuelRule.NO_AMMUNITION, 58],
]);
let core, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");
  new InterfaceLayoutDefinitionLoader().load();
  // A new account's character designer would hold them.
  PM.createApi("LegacyDuelTest").onCustomEvent("account:initial-design", (event) => { event.handled = true; });
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

// ------------------------------------------------------------------ two players

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** What a player is sent, in order: [kind, ...values]. */
const RECORDED = {
  sendMessage: (text) => ["say", text],
  sendTypedMessage: (type, text) => ["chat", type, text],
  sendRequestMessage: (type, text) => ["request", type, text],
  sendString: (text, id) => ["text", `${id >>> 16}:${id & 0xffff}`, text],
  sendInterfaceScript: (id, args) => ["script", id, ...(args ?? [])],
  sendClientScript: (id, ...args) => ["script", id, ...args],
  sendInterfaceDisplayState: (id, hidden) => ["hide", `${id >>> 16}:${id & 0xffff}`, hidden],
  sendSubInterface: (target, group) => ["open", target, group],
  sendVarbit: (id, value) => ["varbit", id, value],
  sendJingle: (id) => ["jingle", id],
  sendPlayerOption: (slot, text) => ["option", slot, text],
  sendInterfaceFlagsRange: (id, from, to, events) => ["events", `${id >>> 16}:${id & 0xffff}`, from, to, events],
};

function enter(t, name, [x, y] = DUEL) {
  name = `${name}${next++}`;
  const line = channel();
  const connection = new ClientConnection(line);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => {
    const session = DuelArena._test.sessions.get(player);
    if (session) DuelArena._test.end(session);
    if (World.getPlayerByName(name) === player) World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  player.setAttribute("tutorial-island:progress", 1000);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  const f = { player, connection, channel: line, seen: [], name: player.getDisplayName() };
  for (const [method, entry] of Object.entries(RECORDED)) {
    const on = method === "sendMessage" ? player : player.getPacketSender();
    const original = on[method];
    on[method] = function (...args) {
      f.seen.push(entry(...args));
      return original.apply(this, args);
    };
  }
  levels(player, 99);
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  return f;
}

function levels(player, level, names = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS", "PRAYER"]) {
  for (const name of names) player.getSkillManager().setMaxLevels(core.Skill[name], level, false).setCurrentLevels(core.Skill[name], level, false);
}
const ticks = (n = 1) => { for (let i = 0; i < n; i++) World.process(); };
const both = (t) => [enter(t, "ana", DUEL), enter(t, "bo", [DUEL[0] + 1, DUEL[1]])];
const session = (f) => DuelArena._test.sessions.get(f.player);
/** Yes or no, so that a failure prints neither the arena nor the whole session. */
const dueling = (f) => Boolean(session(f));
const inCopy = (f) => Boolean(f.player.getPrivateArea());
const forget = (...fs) => { for (const f of fs) f.seen.length = 0; };
/** Everything of these kinds a player was sent since the last `forget`, without the kind when there is one. */
const got = (f, ...kinds) => f.seen.filter(([kind]) => kinds.includes(kind)).map((entry) => (kinds.length === 1 ? entry.slice(1) : entry));
const chat = (f) => got(f, "chat").map(([type, text]) => (type === 102 ? text : `${type}: ${text}`));
const said = (f) => got(f, "say").flat();
const texts = (f, group, child) => got(f, "text").filter(([id]) => id === `${group}:${child}`).map(([, text]) => text);
const scripts = (f, id) => got(f, "script").filter(([script]) => script === id).map(([, ...args]) => args);
const line = (name, values = {}) => LINES[name].replace(/\{(\w+)\}/g, (_, key) => values[key]);

/** A packet from the client, answered as in the player's next turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
const click = (f, group, child, { op = 1, slot = -1, id = -1 } = {}) => send(f,
  { type: "widget_action", widgetId: uid(group, child), groupId: group, childId: child, buttonNum: op, opId: op, slot, itemId: id });
const option = (f, target, slot = 1) => send(f, { type: "player_option", index: target.player.getIndex(), option: slot });
const cast = (f, target, name = "Wind Strike") => {
  const spell = core.CacheDefinitions.getSpellByName(name);
  return send(f, { type: "spell_on_player", targetIndex: target.player.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
};
/** A click on the gateway on the player's side of the arena, from wherever they stand. */
function gateway(f) {
  const { area, sides } = Battle.fightFor(f.player);
  const at = area.at(arena.sides[sides.get(f.player)].trapdoor);
  return send(f, { type: "object_option", id: core.CacheDefinitions.getLocId("pvpa_battlearea_trapdoor"), x: at.getX(), y: at.getY(), clickType: 1 });
}
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const inventory = (f, id, name) => send(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option: name });
const unequip = (f, child, id) => click(f, 387, child, { id });
/** Offers the whole stack from the inventory beside the staking window. */
const stake = (f, id) => click(f, 85, 0, { op: 4, slot: slotOf(f, id), id });
async function choose(f, text) {
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, `no menu for "${text}"`);
  const index = pending.options.indexOf(text);
  assert.ok(index >= 0, `"${text}" in ${JSON.stringify(pending.options)}`);
  await send(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  ticks();
}

/** Challenge, on a normal world, and the Legacy Duel from its menu. */
async function challenge(f, target) {
  ticks();
  await option(f, target);
  // Back from a duel they can stand a few tiles apart: the menu comes once the challenger is there.
  for (let i = 0; i < 10 && !MultiChatboxPrompt.getPending(f.player); i++) ticks();
  await choose(f, "Legacy Duel");
}
/** Two players with the options open. */
async function toOptions(t, pair = both(t)) {
  await challenge(pair[0], pair[1]);
  await option(pair[1], pair[0]);
  ticks();
  if (MultiChatboxPrompt.getPending(pair[1].player)) await choose(pair[1], "Legacy Duel");
  assert.equal(session(pair[0])?.stage, "options");
  return pair;
}
async function press(f, ...rules) {
  for (const rule of rules) await click(f, OPTIONS, BUTTON.get(rule));
}
async function toConfirm(t, rules = [], pair) {
  pair = await toOptions(t, pair);
  await press(pair[0], ...rules);
  ticks(legacy.acceptDelay);
  for (const f of pair) await click(f, OPTIONS, ACCEPT);
  assert.equal(session(pair[0])?.stage, "confirm", texts(pair[0], OPTIONS, STATUS).join(" | "));
  return pair;
}
/** The open screens declined again. */
async function cancelled(pair) {
  await click(pair[0], OPTIONS, DECLINE);
  ticks(5);
  assert.equal(dueling(pair[1]), false);
  return pair;
}
/** Both on the arena copy, the count still to come. */
async function toArena(t, rules = [], pair) {
  pair = await toConfirm(t, rules, pair);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.equal(session(pair[0])?.stage, "fight");
  return pair;
}
/** ...and the fight begun, the two side by side. */
async function toFight(t, rules = [], pair) {
  pair = await toArena(t, rules, pair);
  const fight = Battle.fightFor(pair[0].player);
  while (!fight.begun) ticks();
  const at = pair[0].player.getLocation();
  pair[1].player.moveTo(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  ticks();
  return pair;
}
const template = (f) => Battle.fightFor(f.player).area.templateOf(f.player.getLocation());
const count = (f, id) => f.player.getInventory().getAmount(id) + f.player.getEquipment().getAmount(id);
const wear = (f, slot, id, amount = 1) => f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, amount));
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), false);
const worn = (f, slot) => f.player.getEquipment().getItems()[core.Equipment[slot]].getId();
/** Kills a player the way a hit does. */
function kill(f) {
  f.player.setHitpoints(0);
  f.player.appendDeath();
}
// ------------------------------------------------------------------ the challenge

test("a challenge: both are told, a second one cancels the first, and Challenge back opens the options", async (t) => {
  const [a, b] = both(t);
  const c = enter(t, "cy", [DUEL[0], DUEL[1] + 1]);
  await challenge(a, c);
  assert.deepEqual(chat(a), [`Challenging ${c.name}...`]);
  assert.deepEqual(got(c, "request"), [[103, `${a.name} is inviting you to a duel.`]]);
  ticks(5);
  forget(a);
  await challenge(a, b);
  assert.deepEqual(chat(a), [`Cancelling previous challenge. Challenging ${b.name}...`]);
  forget(a, b, c);
  await option(c, a);
  ticks();
  assert.equal(dueling(a), false, "the first one's answer comes too late");

  // The line's red goes by the chatbox's background.
  b.player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("chatbox_transparency"), 1);
  await option(b, a);
  ticks();
  for (const [f, other, colour] of [[a, b, "e00a19"], [b, a, "ff3045"]]) {
    assert.ok(said(f).includes(line("legacyUnofficial", { colour })));
    assert.deepEqual(scripts(f, 209), [[other.name]]);
    assert.equal(f.player.getInterfaceId(), OPTIONS);
    assert.ok(got(f, "open").some(([target, group]) => target === SIDE && group === DUEL_SIDE), "the inventory beside it");
    assert.deepEqual(texts(f, OPTIONS, 6), [other.name]);
  }
});

test("the options screen: the opponent's levels against your own, in the captures' order and colours", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  levels(b.player, 70, ["ATTACK"]);
  levels(a.player, 80, ["MAGIC"]);
  b.player.getSkillManager().setCurrentLevels(core.Skill.STRENGTH, 118, false);
  await toOptions(t, pair);
  const level = (f, child) => texts(f, OPTIONS, child);
  assert.deepEqual(level(a, 10), ["<col=0dc10d>70</col><br><col=0dc10d>70</col>"], "Attack");
  assert.deepEqual(level(a, 13), ["<col=ff0000>118</col><br><col=ffffff>99</col>"], "Strength");
  for (const child of [16, 19, 22, 25]) assert.deepEqual(level(a, child), ["<col=ffffff>99</col><br><col=ffffff>99</col>"]);
  assert.deepEqual(level(a, 28), ["<col=ff0000>99</col><br><col=ff0000>99</col>"], "Magic");
  assert.deepEqual(level(b, 28), ["<col=0dc10d>80</col><br><col=0dc10d>80</col>"]);
  assert.match(level(b, 7)[0], /^Combat level: <col=(ff0000|0dc10d|ffffff)>\d+<\/col>$/);
});

for (const [how, off] of Object.entries({
  "Decline": (b) => click(b, OPTIONS, DECLINE),
  "another way of closing it": (b) => { b.player.getPacketSender().sendInterfaceRemoval(); },
  "walking off": (b) => { b.player.moveTo(new core.Location(3222, 3218, 0)); },
  "a lost connection": (b) => { b.channel.close(); },
})) {
  test(`cancelled before the fight by ${how}: each has their own line and the screens close`, async (t) => {
    const [a, b] = await toOptions(t);
    forget(a, b);
    await off(b);
    ticks(2);
    assert.equal(dueling(a), false);
    assert.deepEqual(chat(a), [`${b.name} has cancelled the challenge.`]);
    assert.deepEqual(scripts(a, 209), [[""]]);
    assert.equal(a.player.getInterfaceId(), -1);
    if (how !== "a lost connection") assert.deepEqual(chat(b), ["Cancelling challenge."]);
    // Neither is stuck: the menu is back and the next challenge goes out.
    const c = enter(t, "di", [DUEL[0], DUEL[1] + 1]);
    ticks(5);
    forget(a);
    await challenge(a, c);
    assert.deepEqual(chat(a), [`Challenging ${c.name}...`]);
  });
}

// ------------------------------------------------------------------ the options

test("an option changed: the other reads which, and the red warning; nobody can accept for three ticks", async (t) => {
  const [a, b] = await toOptions(t);
  forget(a, b);
  await press(a, DuelRule.NO_PRAYER);
  assert.deepEqual(chat(b), ["Duel Option change - No Prayer ON!"]);
  assert.deepEqual(texts(b, OPTIONS, STATUS), [LINES.optionWarning]);
  assert.deepEqual(scripts(b, 6176), [[DuelRule.NO_PRAYER.getButtonId()]]);
  assert.deepEqual(scripts(b, 6213), [[5, uid(OPTIONS, 84), uid(OPTIONS, 85)]]);
  assert.deepEqual([chat(a), texts(a, OPTIONS, STATUS), scripts(a, 6176)], [[], [], []], "the one who pressed it is told nothing");

  for (let i = 0; i < legacy.acceptDelay; i++) {
    forget(a);
    await click(a, OPTIONS, ACCEPT);
    assert.deepEqual(chat(a), [LINES.acceptTooSoon]);
    ticks();
  }
  assert.equal(session(a).accepted.size, 0);
  forget(a, b);
  await click(a, OPTIONS, ACCEPT);
  assert.deepEqual(texts(a, OPTIONS, STATUS), [`Waiting for ${b.name}...`]);
  assert.deepEqual(texts(b, OPTIONS, STATUS), [`${a.name} has accepted.`]);

  forget(a, b);
  await press(b, DuelRule.NO_PRAYER, DuelRule.NO_SHIELD);
  assert.equal(session(a).accepted.size, 0, "a change takes the accept back");
  assert.deepEqual(chat(a), ["Duel Option change - No Prayer OFF!", LINES.noTwoHanded, "Duel Option change - Disable Left hand Slot ON!"]);
  assert.deepEqual(chat(b), [LINES.noTwoHanded], "both are told about two-handed weapons");
});

test("option sets that are refused as they are pressed", async (t) => {
  const [a, b] = await toOptions(t);
  const { NO_RANGED, NO_MELEE, NO_MAGIC, LOCK_WEAPON, FUN_WEAPONS } = DuelRule;
  const refused = async (rules, last, lines) => {
    await press(a, ...rules);
    const before = session(a).mask;
    forget(a, b);
    await press(a, last);
    assert.deepEqual(chat(a), lines);
    assert.deepEqual([chat(b), texts(b, OPTIONS, STATUS)], [[], []]);
    assert.equal(session(a).mask, before);
    await press(a, ...rules);
    assert.equal(session(a).mask, 0);
  };
  await refused([NO_RANGED, NO_MELEE], NO_MAGIC, [LINES.noStyleLeft]);
  await refused([NO_RANGED], LOCK_WEAPON, [LINES.stylesWithoutSwitching]);
  await refused([LOCK_WEAPON], NO_MAGIC, [LINES.stylesWithoutSwitching]);
  await refused([FUN_WEAPONS], LOCK_WEAPON, [LINES.funWithoutSwitching]);
  await refused([FUN_WEAPONS, NO_MELEE], LOCK_WEAPON, [LINES.stylesWithoutSwitching, LINES.funWithoutSwitching]);
});

test("what the options can't be fought with is said once both have accepted, and both accept again", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  give(a, I.RUBBER_CHICKEN);
  await toOptions(t, pair);
  const { FUN_WEAPONS, NO_WEAPON, NO_FORFEIT, NO_MELEE, NO_HELM } = DuelRule;
  const refused = async (rules, mine, theirs) => {
    await press(a, ...rules);
    ticks(legacy.acceptDelay);
    await click(a, OPTIONS, ACCEPT);
    forget(a, b);
    await click(b, OPTIONS, ACCEPT);
    assert.equal(session(a).stage, "options");
    assert.equal(session(a).accepted.size, 0);
    assert.deepEqual([texts(a, OPTIONS, STATUS), texts(b, OPTIONS, STATUS)], [[LINES[mine]], [LINES[theirs]]]);
    await press(a, ...rules);
    ticks(legacy.acceptDelay);
  };
  await refused([FUN_WEAPONS, NO_FORFEIT], "noForfeitFun", "noForfeitFun");
  await refused([FUN_WEAPONS], "opponentNoFunWeapon", "noFunWeapon");
  await refused([FUN_WEAPONS, NO_WEAPON], "funNoRightHand", "funNoRightHand");
  await refused([NO_FORFEIT, NO_MELEE], "noForfeitNoMelee", "noForfeitNoMelee");
  // The options would take off b's helmet, and there is no room for it. (Changing what is carried reopens the screen.)
  wear(b, "HEAD_SLOT", I.RUNE_FULL_HELM);
  give(b, I.LOGS, 28);
  await click(a, OPTIONS, ACCEPT);
  ticks(legacy.acceptDelay);
  await refused([NO_HELM], "opponentNoSpace", "noSpace");
  // Free slots are no room either for arrows that belong on a full stack.
  b.player.getInventory().resetItems();
  give(b, I.RUNE_ARROW, 2147483647);
  wear(b, "AMMUNITION_SLOT", I.RUNE_ARROW, 10);
  await click(a, OPTIONS, ACCEPT);
  ticks(legacy.acceptDelay);
  await refused([DuelRule.NO_AMMUNITION], "opponentNoSpace", "noSpace");
});

test("the presets: the saved set, the last duel's, the two of the screen, and their marks", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  a.player.setAttribute(LAST, mask(DuelRule.NO_FOOD));
  await toOptions(t, pair);
  const [SAVE, LOAD, LOAD_LAST, WHIP, BOXING] = [89, 90, 92, 94, 96];
  const marks = (f) => Object.fromEntries(got(f, "hide").filter(([id]) => /^755:9[13]$/.test(id)));
  const ticked = (f, child) => scripts(f, 44).filter(([id]) => id === uid(OPTIONS, child)).at(-1)?.[1] === 699;
  assert.deepEqual(marks(a), { "755:91": false, "755:93": true }, "nothing is on: the same as saved, not as last time");

  await click(a, OPTIONS, WHIP);
  assert.equal(session(a).mask, legacy.whip);
  assert.ok(ticked(a, 95) && ticked(b, 95) && !ticked(a, 97));
  assert.deepEqual(texts(b, OPTIONS, STATUS).at(-1), LINES.optionWarning);
  await click(a, OPTIONS, BOXING);
  assert.equal(session(a).mask, legacy.boxing);
  assert.ok(ticked(a, 97) && !ticked(a, 95));
  await click(a, OPTIONS, SAVE);
  assert.deepEqual(marks(a), { "755:91": false, "755:93": true });
  assert.equal(marks(b)["755:91"], true, "b saved nothing");
  await click(a, OPTIONS, LOAD_LAST);
  assert.equal(session(a).mask, mask(DuelRule.NO_FOOD));
  assert.deepEqual(marks(a), { "755:91": true, "755:93": false });
  await click(b, OPTIONS, LOAD);
  assert.equal(session(a).mask, 0, "b's saved set is still the empty one");
  await click(a, OPTIONS, LOAD);
  assert.equal(session(a).mask, legacy.boxing);

  // Both sets are kept between visits.
  const kept = PlayerSave.fromPlayer(a.player);
  const later = enter(t, "eve");
  kept.applyToPlayer(later.player);
  assert.deepEqual([later.player.getAttribute(SAVED), later.player.getAttribute(LAST)], [legacy.boxing, mask(DuelRule.NO_FOOD)]);
});

// ------------------------------------------------------------------ the confirm screen

test("the confirm screen: who is fought, a pause before it can be accepted, and their things only with Show Inventories", async (t) => {
  for (const shown of [false, true]) {
    const pair = both(t);
    const [a, b] = pair;
    give(b, I.LOBSTER);
    wear(b, "HEAD_SLOT", I.RUNE_FULL_HELM);
    b.player.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 43, false);
    await toConfirm(t, shown ? [DuelRule.SHOW_INVENTORIES] : [], pair);
    assert.equal(a.player.getInterfaceId(), CONFIRM);
    assert.deepEqual(texts(a, CONFIRM, 49), [LINES.checkOptions]);
    const [[text, options, saved, last]] = scripts(a, 6193);
    assert.equal(text.replace(/<col=[0-9a-f]+>|<\/col>/g, ""), [b.name, "Combat level: 126", "Attack: 99/99", "Defence: 99/99", "Strength: 99/99",
      "Hitpoints: 99/99", "Prayer: 43/99", "Ranged: 99/99", "Magic: 99/99"].join("<br>"));
    assert.deepEqual([options, saved, last], [shown ? mask(DuelRule.SHOW_INVENTORIES) : 0, 0, 0]);
    const [[...carried]] = scripts(a, 6189), [[...wearing]] = scripts(a, 6190);
    assert.deepEqual([carried.length, wearing.length], [28, 14]);
    assert.deepEqual([carried[0], wearing[0]], shown ? [I.LOBSTER, I.RUNE_FULL_HELM] : [-1, -1]);
    assert.ok([...carried.slice(1), ...wearing.slice(1)].every((id) => id === -1));
    // rsprox 1592 t356 and t388: Examine for all 28 and 14 slots, and the answer to one on a worn slot's own component.
    assert.deepEqual(got(a, "events").filter(([id]) => id.startsWith(`${CONFIRM}:`)),
      shown ? [[`${CONFIRM}:13`, 0, 27, 0x400], [`${CONFIRM}:14`, 0, 13, 0x400]] : []);
    const examined = async (child, slot = -1) => {
      forget(a);
      await click(a, CONFIRM, child, { op: 10, slot });
      return said(a);
    };
    const examines = (id) => core.ItemDefinition.forId(id).getExamine();
    assert.equal((await examined(13, 0))[0], shown ? examines(I.LOBSTER) : undefined);
    assert.equal((await examined(20))[0], shown ? examines(I.RUNE_FULL_HELM) : undefined);
    for (const [child, slot] of [[13, 1], [13, -1], [13, 99], [23], [51]]) assert.deepEqual(await examined(child, slot), [], "nothing there");
    assert.equal(session(a).accepted.size, 0);

    forget(a, b);
    await click(a, CONFIRM, 51);
    assert.deepEqual(chat(a), [LINES.confirmTooSoon]);
    ticks(legacy.confirmDelay);
    await click(a, CONFIRM, 51);
    assert.deepEqual(texts(a, CONFIRM, 49), [`Waiting for ${b.name}...`]);
    assert.deepEqual(texts(b, CONFIRM, 49), [`${a.name} has accepted.`]);
    await click(b, CONFIRM, 50);
    ticks();
    assert.equal(dueling(a), false);
    assert.deepEqual(chat(a).at(-1), `${b.name} has cancelled the challenge.`);
    assert.deepEqual(chat(b).at(-1), "Cancelling challenge.");
  }
});

// ------------------------------------------------------------------ the fight

test("the arrival: a copy of the arena, one on each side, with their own levels and items", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  const home = new Map(pair.map((f) => [f, f.player.getLocation().clone()]));
  give(a, I.LOBSTER, 3);
  wear(a, "WEAPON_SLOT", I.ABYSSAL_WHIP);
  a.player.getSkillManager().setCurrentLevels(core.Skill.STRENGTH, 118, false);
  a.player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 40, false);
  await toArena(t, [], pair);
  const fight = Battle.fightFor(a.player);
  assert.equal(fight, Battle.fightFor(b.player));
  assert.ok(inCopy(a) && a.player.getPrivateArea() === b.player.getPrivateArea());
  assert.deepEqual([template(a), template(b)].sort(), arena.sides.map((side) => side.spawn).sort());
  assert.deepEqual([count(a, I.LOBSTER), worn(a, "WEAPON_SLOT")], [3, I.ABYSSAL_WHIP]);
  assert.equal(a.player.getSkillManager().getCurrentLevel(core.Skill.STRENGTH), 118, "a boost stays");
  assert.equal(a.player.getHitpoints(), 99, "what was below full is restored");
  assert.ok(got(a, "option").some(([slot, text]) => slot === 1 && text === "Fight"));
  assert.ok(!said(a).some((text) => /participation/.test(text)));
  assert.equal(a.player.getAttribute(LAST), 0);

  ticks(); // the client has its new map
  forget(a, b);
  await option(a, b);
  ticks();
  assert.deepEqual(said(a), [LINES.notBegun], "at the click, from across the arena");
  const stays = template(a);
  let waited = 2;
  while (!fight.begun) { ticks(); waited++; }
  assert.equal(waited, 21);
  assert.deepEqual(template(a), stays, "and they don't walk up");
  for (const f of pair) assert.ok(said(f).includes("<col=ef1020>Combat has begun!</col>"));

  // Out by the trapdoor: at once, with only their own record, within two tiles of where they stood.
  forget(a, b);
  fight.trapdoor(a.player);
  await choose(a, "Exit the Duel");
  await choose(a, "Yes");
  assert.equal(inCopy(a), false);
  const at = a.player.getLocation(), stood = home.get(a);
  assert.ok(Math.max(Math.abs(at.getX() - stood.getX()), Math.abs(at.getY() - stood.getY())) <= 2);
  assert.ok(!said(a).some((text) => /has won/.test(text)), "the quitter isn't told who won");
  assert.deepEqual(said(b), [`<col=ef1020>${b.name} has won!</col>`]);
  ticks(2);
  assert.deepEqual(chat(a), ["Legacy Duel wins: <col=ef1020>0</col> Legacy Duel losses: <col=ef1020>1</col>"]);
  assert.deepEqual(chat(b), ["Legacy Duel wins: <col=ef1020>1</col> Legacy Duel losses: <col=ef1020>0</col>"]);
  fight.trapdoor(b.player);
  assert.equal(inCopy(b), false);
});

test("who stands on which side is random", async (t) => {
  const first = new Set();
  const pair = both(t);
  for (let i = 0; i < 40 && first.size < 2; i++) {
    await toArena(t, [], pair);
    first.add(Battle.fightFor(pair[0].player).sides.get(pair[0].player));
    DuelArena._test.end(session(pair[0]));
    for (const [index, f] of pair.entries()) f.player.moveTo(new core.Location(DUEL[0] + index, DUEL[1], 0));
    ticks(2);
  }
  assert.equal(first.size, 2);
});

test("the gateway: walked up to, the question, and out", async (t) => {
  const [a, b] = await toArena(t);
  ticks();
  const from = template(a);
  await gateway(a);
  assert.equal(MultiChatboxPrompt.getPending(a.player) ?? null, null, "not from across the arena");
  for (let i = 0; i < 20 && !MultiChatboxPrompt.getPending(a.player); i++) ticks();
  assert.notDeepEqual(template(a), from);
  await choose(a, "Exit the Duel");
  await choose(a, "Yes");
  assert.equal(inCopy(a), false);
  assert.ok(said(b).includes(`<col=ef1020>${b.name} has won!</col>`));
  await gateway(b);
  for (let i = 0; i < 20 && b.player.getPrivateArea(); i++) ticks();
  assert.equal(inCopy(b), false);
});

test("No Movement: side by side in the middle, no step and no line for a click, and the gateway answers from there", async (t) => {
  const pair = await toArena(t, [DuelRule.NO_MOVEMENT]);
  const [a, b] = pair;
  assert.deepEqual(pair.map(template).sort(), [...legacy.still].sort());
  const fight = Battle.fightFor(a.player);
  while (!fight.begun) ticks();
  forget(a, b);
  const at = a.player.getLocation();
  await send(a, { type: "walk", worldX: at.getX() - 2, worldY: at.getY() + 2, modifierFlags: 0 });
  ticks(3);
  assert.deepEqual([a.player.getLocation().equals(at), said(a)], [true, []]);

  await gateway(a);
  assert.ok(a.player.getLocation().equals(at));
  await choose(a, "Exit the Duel");
  await choose(a, "Yes");
  assert.equal(inCopy(a), false);
  // The one who won is out at the click, not a walk later.
  await gateway(b);
  assert.equal(inCopy(b), false);
});

test("won before the count is done: it stops there, and the winner is still told they may leave", async (t) => {
  for (const lent of [false, true]) {
    for (const waited of [1, 9, 19]) { // the menu takes one more; FIGHT! would be on the 21st
      const pair = both(t);
      const [a, b] = pair;
      if (lent) Battle.start(pair.map((f) => f.player), 1);
      else await toArena(t, [DuelRule.NO_MOVEMENT], pair);
      const fight = Battle.fightFor(a.player);
      ticks(waited);
      assert.equal(fight.begun, false);
      const shouts = [];
      const shout = b.player.forceChat;
      b.player.forceChat = function (text) { shouts.push(text); return shout.call(this, text); };
      forget(b);
      if (lent) fight.trapdoor(a.player);
      else await gateway(a);
      await choose(a, "Exit the Duel");
      await choose(a, "Yes");
      assert.equal(inCopy(a), false);
      ticks(legacy.leaveHint * 2 + 3); // longer than the count and two reminders
      const when = `${lent ? "a lent build" : "a Legacy Duel"}, quit after ${waited} ticks`;
      assert.deepEqual(shouts, [], when);
      const heard = said(b);
      assert.equal(heard.filter((text) => text === `<col=ef1020>${b.name} has won!</col>`).length, 1, when);
      assert.ok(!heard.includes(LINES.begun), when);
      assert.equal(heard.filter((text) => text === LINES.winnerMayLeave).length, lent ? 0 : 2, when);
      assert.deepEqual([fight.over, fight.begun, fight.winner === b.player], [true, false, true], when);
      await gateway(b);
      for (let i = 0; i < 20 && b.player.getPrivateArea(); i++) ticks();
      assert.equal(inCopy(b), false, when);
    }
  }
});

test("No Movement and No Forfeit: the gateway says so from where they stand, and lets the winner out", async (t) => {
  const [a, b] = await toArena(t, [DuelRule.NO_MOVEMENT, DuelRule.NO_FORFEIT]);
  ticks();
  forget(a);
  await gateway(a);
  assert.deepEqual(said(a), ["Forfeiting is not permitted in this battle."]);
  assert.equal(MultiChatboxPrompt.getPending(a.player) ?? null, null);
  const fight = Battle.fightFor(a.player);
  while (!fight.begun) ticks();
  kill(b);
  await gateway(a);
  assert.equal(inCopy(a), false);
  while (b.player.getHitpoints() <= 0 || b.player.busy()) ticks();
  assert.ok(inCopy(b), "the loser gets up inside, and walks to the portal");
  fight.portal(b.player);
  assert.equal(inCopy(b), false);
});

test("mithril seeds: refused where nobody can move, elsewhere planted to look at", async (t) => {
  const pair = both(t);
  give(pair[0], I.MITHRIL_SEEDS, 3);
  const [a] = await toArena(t, [DuelRule.NO_MOVEMENT], pair);
  forget(a);
  await inventory(a, I.MITHRIL_SEEDS, "Plant");
  assert.deepEqual([said(a), count(a, I.MITHRIL_SEEDS)], [["You can't plant your flowers here."], 3]);

  // rsprox 1604 t190-t199, in the count of a duel without options.
  for (const [index, line] of [[1, ["Sometimes it's nice to just appreciate some pretty flowers."]], [2, []]]) {
    const others = both(t);
    const [c, d] = others;
    give(c, I.MITHRIL_SEEDS, 3);
    await toArena(t, [], others);
    ticks(2);
    const at = c.player.getLocation().clone();
    forget(c);
    await inventory(c, I.MITHRIL_SEEDS, "Plant");
    assert.deepEqual([said(c), count(c, I.MITHRIL_SEEDS)], [["You open the small mithril case.<br>You drop a seed by your feet."], 2]);
    assert.deepEqual(scripts(c, 58).at(-1), ["Select an option", "Appreciate the flowers.|Leave the flowers."]);
    ticks(2);
    assert.equal(c.player.getLocation().equals(at), false, "a step away from them");
    forget(c);
    await send(c, { type: "dialogue_continue", widgetId: uid(219, 1), childIndex: index });
    assert.deepEqual(said(c), line);
    assert.deepEqual(c.player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]), [[I.MITHRIL_SEEDS, 2]], "none is picked");
    Battle.fightFor(d.player).forfeit(d.player);
    Battle.fightFor(c.player).trapdoor(c.player);
    ticks(5);
  }
});

test("the options take off what they don't allow, and stop what the second screen lists", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  wear(a, "HEAD_SLOT", I.RUNE_FULL_HELM);
  wear(a, "WEAPON_SLOT", I.RUNE_2H_SWORD);
  wear(b, "SHIELD_SLOT", I.RUNE_KITESHIELD);
  const { PrayerHandler, Skill } = core;
  a.player.getSkillManager().setCurrentLevels(Skill.STRENGTH, 118, false);
  PrayerHandler.activatePrayerPrayerId(a.player, PrayerHandler.THICK_SKIN);
  await toArena(t, [DuelRule.NO_HELM, DuelRule.NO_SHIELD, DuelRule.NO_POTIONS, DuelRule.NO_PRAYER], pair);
  for (const [f, id] of [[a, I.RUNE_FULL_HELM], [a, I.RUNE_2H_SWORD], [b, I.RUNE_KITESHIELD]]) {
    assert.deepEqual([f.player.getInventory().getAmount(id), f.player.getEquipment().getAmount(id)], [1, 0]);
  }
  assert.equal(a.player.getSkillManager().getCurrentLevel(Skill.STRENGTH), 99, "No Drinks: boosted stats are restored");
  assert.equal(a.player.getPrayerActive().some(Boolean), false);
});

test("a death: the winner, the records, the loser's items, the reminders and the ways out", async (t) => {
  const pair = both(t);
  for (const f of pair) {
    give(f, I.LOBSTER, 2);
    wear(f, "HEAD_SLOT", I.RUNE_FULL_HELM);
  }
  const [a, b] = await toFight(t, [], pair);
  const fight = Battle.fightFor(a.player);
  const before = a.player.getSkillManager().getExperience(core.Skill.HITPOINTS);
  b.player.setHitpoints(99);
  await option(a, b);
  for (let i = 0; i < 60 && a.player.getSkillManager().getExperience(core.Skill.HITPOINTS) === before; i++) {
    ticks();
    a.player.setHitpoints(99);
  }
  assert.ok(a.player.getSkillManager().getExperience(core.Skill.HITPOINTS) > before, "hits give experience");

  // By a blow, as in the captures: Hitpoints 0 at t609, the winner at t610 and the records at t611 (1591).
  ticks(6);
  forget(a, b);
  const lastBlow = { attacker: a.player, target: b.player };
  b.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED).setSource(lastBlow.attacker)]);
  for (let i = 0; i < 3 && b.player.getHitpoints() > 0; i++) ticks();
  assert.equal(b.player.getHitpoints(), 0);
  assert.ok(![...said(a), ...said(b)].some((text) => /has won/.test(text)), "nobody is told in the tick of the blow");
  assert.equal(fight.over, true, "but it is decided");
  ticks();
  assert.deepEqual(said(a), [`<col=ef1020>${a.name} has won!</col>`, "The fight is over."]);
  assert.deepEqual(said(b).filter((text) => /won|over/.test(text)), [`<col=ef1020>${a.name} has won!</col>`]);
  assert.deepEqual([chat(a), chat(b)], [[], []], "the records come a tick later");
  ticks();
  assert.deepEqual(chat(a), ["Legacy Duel wins: <col=ef1020>1</col> Legacy Duel losses: <col=ef1020>0</col>"]);
  assert.deepEqual(chat(b), ["Legacy Duel wins: <col=ef1020>0</col> Legacy Duel losses: <col=ef1020>1</col>"]);
  assert.equal(got(a, "jingle").length, 1);
  assert.equal(got(b, "jingle").length, 0);
  while (b.player.getHitpoints() <= 0 || b.player.busy()) ticks();
  assert.ok(arena.sides[fight.sides.get(b.player)].dead.some((tile) => String(tile) === String(template(b))), String(template(b)));
  assert.deepEqual([count(b, I.LOBSTER), worn(b, "HEAD_SLOT")], [2, I.RUNE_FULL_HELM]);
  assert.equal(b.player.getHitpoints(), 99);

  // Nobody is told to leave more often than every 17 ticks.
  const hints = (f, name) => said(f).filter((text) => text === LINES[name]).length;
  while (hints(a, "winnerMayLeave") === 0) ticks();
  assert.equal(hints(b, "loserMayLeave"), 1);
  ticks(legacy.leaveHint - 1);
  assert.equal(hints(a, "winnerMayLeave"), 1);
  ticks();
  assert.deepEqual([hints(a, "winnerMayLeave"), hints(b, "loserMayLeave")], [2, 2]);

  fight.trapdoor(b.player);
  assert.equal(said(b).at(-1), LINES.cantReach);
  fight.portal(b.player);
  fight.trapdoor(a.player);
  ticks();
  for (const f of pair) {
    assert.equal(inCopy(f), false);
    assert.ok(got(f, "option").some(([slot, text]) => slot === 1 && text === "Challenge"));
  }
  assert.equal(core.ItemOnGroundManager.ownedBy(b.player.getUsername()).length, 0);
});

test("an arrow in the air when the duel ends hits nobody, whether the archer has won or lost", async (t) => {
  for (const quits of ["archer", "target"]) {
    const pair = both(t);
    const [archer, target] = pair;
    wear(archer, "WEAPON_SLOT", I.MAGIC_SHORTBOW);
    wear(archer, "AMMUNITION_SLOT", I.RUNE_ARROW, 100);
    await toArena(t, [], pair);
    const fight = Battle.fightFor(archer.player);
    while (!fight.begun) ticks();
    await option(archer, target);
    const incoming = () => target.player.getCombat().getHitQueue().hasIncomingPlayerHit();
    for (let i = 0; i < 20 && !incoming(); i++) ticks();
    assert.ok(incoming(), "an arrow is on its way");
    for (const f of pair) f.player.setHitpoints(99);
    const gone = quits === "archer" ? archer : target;
    fight.forfeit(gone.player);
    ticks(8);
    assert.deepEqual([archer.player.getHitpoints(), target.player.getHitpoints(), incoming()], [99, 99, false]);
    assert.deepEqual(pair.map((f) => f.player.getCombat().getTarget()), [null, null]);
    fight.trapdoor(quits === "archer" ? target.player : archer.player);
  }
});

test("arrows on the ground come back to their archer on the way out, whichever it is, and once", async (t) => {
  const arrows = (f) => count(f, I.RUNE_ARROW) + (f.player.getAttribute(WAITING) ?? []).reduce((sum, item) => sum + item.amount, 0);
  const lying = (f) => core.ItemOnGroundManager.ownedBy(f.player.getUsername()).reduce((sum, stack) => sum + stack.getItem().getAmount(), 0);
  const ways = {
    "the archer wins": (fight, archer, target) => { fight.forfeit(target.player); ticks(2); fight.trapdoor(archer.player); },
    "the archer quits": (fight, archer) => fight.forfeit(archer.player),
    "the archer dies": (fight, archer) => { kill(archer); ticks(8); fight.portal(archer.player); },
    "the time runs out": (fight) => { fight.timeLeft = 1; ticks(); },
    "the server stops": () => DuelArena._test.shutdown(),
    "the archer's line is cut": (fight, archer) => {
      archer.channel.close();
      for (let i = 0; i < 200 && !archer.player.hasLeftWorld(); i++) ticks();
      assert.ok(archer.player.hasLeftWorld());
    },
  };
  for (const [way, leave] of Object.entries(ways)) {
    for (const full of [false, true]) {
      const pair = both(t);
      const [archer, target] = pair;
      wear(archer, "WEAPON_SLOT", I.MAGIC_SHORTBOW);
      wear(archer, "AMMUNITION_SLOT", I.RUNE_ARROW, 100);
      if (full) give(archer, I.LOGS, 28);
      for (const f of pair) f.player.setAutoRetaliate(false); // only the shots counted below
      await toArena(t, [], pair);
      const fight = Battle.fightFor(archer.player);
      while (!fight.begun) ticks();
      await option(archer, target);
      for (let i = 0; i < 200 && lying(archer) < 5; i++) {
        for (const f of pair) f.player.setHitpoints(99);
        ticks();
      }
      await send(archer, { type: "walk", worldX: archer.player.getLocation().getX(), worldY: archer.player.getLocation().getY(), modifierFlags: 0 });
      archer.player.getCombat().reset();
      ticks(4); // the last one lands
      const [shot, kept] = [lying(archer), arrows(archer)];
      assert.ok(shot >= 5 && kept < 100, `${way}: ${shot} on the ground, ${kept} left`);
      leave(fight, archer, target);
      assert.equal(arrows(archer) + lying(archer), kept + shot, `${way}${full ? ", without room" : ""}`);
      if (way !== "the time runs out") assert.equal(lying(archer), 0, `${way}: nothing on the ground in a save`);
      const saved = PlayerSave.fromPlayer(archer.player);
      const back = enter(t, "eve");
      saved.applyToPlayer(back.player);
      assert.equal(arrows(back) + lying(archer), kept + shot, `${way}: saved`);
      for (const f of pair) Battle.fightFor(f.player)?.exit(f.player);
      ticks(4);
      if (archer.player.hasLeftWorld()) continue;
      // Outside, a tick later: what the inventory has no room for is on the ground there.
      assert.equal(archer.player.getAttribute(WAITING) ?? null, null, `${way}: nothing waits for a login`);
      assert.deepEqual([count(archer, I.RUNE_ARROW), lying(archer)], full ? [kept, shot] : [kept + shot, 0], `${way}${full ? ", without room" : ""}: outside`);
      for (const stack of core.ItemOnGroundManager.ownedBy(archer.player.getUsername())) {
        assert.deepEqual([stack.getPrivateArea() ?? null, stack.getPosition().getDistance(archer.player.getLocation()) <= 1], [null, true], `${way}: at their feet`);
        core.ItemOnGroundManager.deregister(stack);
      }
    }
  }
});

test("a bleed and a burn end with the fight, a Legacy Duel's and a lent one's", async (t) => {
  for (const lent of [false, true]) {
    const pair = both(t);
    const [a, b] = pair;
    if (lent) Battle.start(pair.map((f) => f.player), 1);
    else await toArena(t, [], pair);
    const fight = Battle.fightFor(a.player);
    while (!fight.begun) ticks();
    for (const name of ["combat:bleed", "combat:burn"]) PM.emitCustomEvent(name, { attacker: b.player, target: a.player, damage: 20 });
    const full = a.player.getHitpoints();
    ticks(8);
    assert.ok(a.player.getHitpoints() < full, "both are at work");
    fight.forfeit(b.player);
    const left = a.player.getHitpoints();
    ticks(12);
    assert.ok(a.player.getHitpoints() >= left, `${left} to ${a.player.getHitpoints()} in the arena`);
    fight.trapdoor(a.player);
    const home = a.player.getHitpoints();
    ticks(40);
    assert.ok(a.player.getHitpoints() >= home, `${home} to ${a.player.getHitpoints()} outside`);
  }
});

test("a Morrigan's javelin's bleed ends with the duel", async (t) => {
  const pair = both(t);
  const [archer, target] = pair;
  wear(archer, "WEAPON_SLOT", I.MORRIGANS_JAVELIN, 100);
  await toArena(t, [], pair);
  const fight = Battle.fightFor(archer.player);
  while (!fight.begun) ticks();
  const bleeding = () => said(target).some((text) => /bleed/.test(text));
  for (let i = 0; i < 200 && !bleeding(); i++) {
    archer.player.setSpecialPercentage(100);
    if (!archer.player.isSpecialActivated()) core.CombatSpecial.activate(archer.player);
    if (i % 5 === 0) await option(archer, target);
    ticks();
    target.player.setHitpoints(99);
  }
  assert.ok(bleeding(), "the special hit");
  fight.forfeit(archer.player);
  forget(target);
  target.player.setHitpoints(90);
  ticks(12);
  assert.equal(said(target).some((text) => /bleed/.test(text)), false);
  assert.ok(target.player.getHitpoints() >= 90);
});

test("a rematch starts afresh: no options, no accepts, and both records go on", async (t) => {
  const pair = await toArena(t, [DuelRule.NO_FOOD, DuelRule.NO_MOVEMENT]);
  const [a, b] = pair;
  Battle.fightFor(b.player).forfeit(b.player);
  ticks(2);
  Battle.fightFor(a.player).trapdoor(a.player);
  ticks(5);
  await toOptions(t, pair);
  assert.deepEqual([session(a).mask, session(a).accepted.size], [0, 0]);
  await toArena(t, [], await cancelled(pair));
  forget(a, b);
  Battle.fightFor(a.player).forfeit(a.player);
  ticks(2);
  assert.deepEqual([chat(a), chat(b)], Array(2).fill(["Legacy Duel wins: <col=ef1020>1</col> Legacy Duel losses: <col=ef1020>1</col>"]));
});

test("No Forfeit: the trapdoor stays shut until the end", async (t) => {
  const [a, b] = await toArena(t, [DuelRule.NO_FORFEIT]);
  Battle.fightFor(a.player).trapdoor(a.player);
  assert.equal(said(a).at(-1), "Forfeiting is not permitted in this battle.");
  assert.equal(MultiChatboxPrompt.getPending(a.player) ?? null, null);
  assert.ok(session(b));
});

test("what the options turn off is refused with their own line", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  give(a, I.LOBSTER);
  give(a, I.SUPER_STRENGTH_4_);
  give(a, I.ABYSSAL_WHIP);
  give(a, I.RUNE_FULL_HELM);
  const { NO_FOOD, NO_POTIONS, NO_HELM, NO_SPECIAL_ATTACKS, NO_MELEE, NO_SHIELD } = DuelRule;
  await toFight(t, [NO_FOOD, NO_POTIONS, NO_HELM, NO_SPECIAL_ATTACKS, NO_MELEE, NO_SHIELD], pair);
  const refused = async (act, expected) => {
    forget(a);
    await act();
    ticks(2);
    assert.deepEqual(said(a), [expected]);
  };
  await refused(() => inventory(a, I.LOBSTER, "Eat"), "Use of food has been turned off for this duel.");
  await refused(() => inventory(a, I.SUPER_STRENGTH_4_, "Drink"), "Use of potions has been turned off for this duel.");
  await refused(() => inventory(a, I.RUNE_FULL_HELM, "Wear"), "You can't equip that during this duel.");
  await inventory(a, I.ABYSSAL_WHIP, "Wield");
  ticks(2);
  assert.equal(worn(a, "WEAPON_SLOT"), I.ABYSSAL_WHIP);
  a.player.setSpecialPercentage(100);
  await refused(() => core.CombatSpecial.activate(a.player), "Use of special attacks has been turned off for this duel.");
  await refused(() => option(a, b), "Melee has been turned off for this duel.");
  assert.deepEqual([count(a, I.LOBSTER), count(a, I.SUPER_STRENGTH_4_), a.player.getSpecialPercentage()], [1, 1, 100]);
});

test("a tartare refused by No Food is only refused: it doesn't rot", async (t) => {
  const pair = both(t);
  const [a] = pair;
  for (let i = 0; i < 2; i++) give(a, I.STYMPHIKE_TARTARE);
  await toFight(t, [DuelRule.NO_FOOD], pair);
  forget(a);
  await inventory(a, I.STYMPHIKE_TARTARE, "Eat");
  assert.deepEqual(said(a), ["Use of food has been turned off for this duel."]);
  assert.deepEqual([count(a, I.STYMPHIKE_TARTARE), count(a, I.ROTTEN_STYMPHIKE_TARTARE)], [2, 0]);
});

test("No Weapon Switching: a weapon comes off, but none goes on", async (t) => {
  const pair = both(t);
  const [a] = pair;
  wear(a, "WEAPON_SLOT", I.ABYSSAL_WHIP);
  give(a, I.GRANITE_MAUL);
  give(a, I.RUNE_KITESHIELD);
  await toFight(t, [DuelRule.LOCK_WEAPON], pair);
  forget(a);
  await inventory(a, I.GRANITE_MAUL, "Wield");
  ticks(2);
  assert.deepEqual(said(a), [LINES.noSwitching]);
  await unequip(a, 18, I.ABYSSAL_WHIP);
  ticks(2);
  assert.equal(worn(a, "WEAPON_SLOT"), -1);
  await inventory(a, I.ABYSSAL_WHIP, "Wield");
  ticks(2);
  assert.deepEqual(said(a), [LINES.noSwitching, LINES.noSwitching]);
  await inventory(a, I.RUNE_KITESHIELD, "Wear");
  ticks(2);
  assert.equal(worn(a, "SHIELD_SLOT"), I.RUNE_KITESHIELD, "only weapons are locked");
});

test("Fun Weapons: anything can be wielded, but only a fun weapon swings", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  wear(a, "WEAPON_SLOT", I.RUBBER_CHICKEN);
  give(b, I.RUBBER_CHICKEN);
  for (const [id, amount] of [[I.ABYSSAL_WHIP, 1], [I.AIR_RUNE, 10], [I.MIND_RUNE, 10]]) give(b, id, amount);
  await toArena(t, [DuelRule.FUN_WEAPONS], pair);
  const fight = Battle.fightFor(a.player);
  while (!fight.begun) ticks();
  const FUN = "This is a 'fun weapon' duel. You can only use 'fun weapons' such as flowers or a rubber chicken.";
  const refusedAt = async (swings) => {
    forget(b);
    await option(b, a);
    const at = [];
    for (let tick = 1; at.length < swings && tick < 60; tick++) {
      const before = said(b).length;
      ticks();
      if (said(b).length > before) at.push(tick);
    }
    assert.deepEqual(said(b), Array(swings).fill(FUN));
    assert.equal(b.player.getCombat().getTarget(), a.player, "the attack goes on");
    return at;
  };
  // Bare hands: they walk up from across the arena first, and then every 4 ticks.
  const [first, second, third] = await refusedAt(3);
  assert.ok(first > 1, "not before they are there");
  assert.deepEqual([second - first, third - second], [4, 4]);
  assert.equal(b.player.getLocation().getDistance(a.player.getLocation()), 1);
  // Any other weapon goes on, and is refused the same way.
  await inventory(b, I.ABYSSAL_WHIP, "Wield");
  ticks(4);
  assert.equal(worn(b, "WEAPON_SLOT"), I.ABYSSAL_WHIP);
  await refusedAt(2);
  assert.equal(a.player.getHitpoints(), 99);
  // Magic is off.
  forget(b);
  await cast(b, a);
  ticks(2);
  assert.deepEqual(said(b), ["Magic has been turned off for this duel."]);
  assert.equal(b.player.getCombat().getTarget(), null);

  await inventory(b, I.RUBBER_CHICKEN, "Wield");
  ticks(4);
  forget(b);
  await option(b, a);
  ticks(6);
  assert.deepEqual(said(b), []);
  assert.equal(b.player.getCombat().getTarget(), a.player);
  assert.ok(b.player.getCombat().getAttackDelay() > 0, "it swung");
});

// ------------------------------------------------------------------ leaving the world

test("the logout button is refused until they are out, also once it is over", async (t) => {
  const [a, b] = await toArena(t);
  const { player } = a;
  const refusal = () => PM.emitCanLogout(player);
  assert.equal(refusal(), "You shouldn't log out in here. Use the gateways to leave first.");
  Battle.fightFor(b.player).forfeit(b.player);
  assert.equal(refusal(), LINES.noLogout);
  Battle.fightFor(player).trapdoor(player);
  assert.equal(refusal(), null);
});

test("a lost connection in the fight loses it; the save stands them where they come back to", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  give(b, I.LOBSTER, 5);
  await toFight(t, [], pair);
  const inside = PlayerSave.fromPlayer(b.player);
  assert.deepEqual([inside.getPosition().getX(), inside.getPosition().getY(), inside.getPosition().getZ()], [DUEL[0] + 1, DUEL[1], 0]);
  b.player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0, false);
  assert.equal(PlayerSave.fromPlayer(b.player).getSkills().level[core.Skill.HITPOINTS.getIndex()], 99, "a save as they fall isn't a dead player's");
  b.player.setHitpoints(80);
  forget(a);
  b.channel.close();
  for (let i = 0; i < 120 && !b.player.hasLeftWorld(); i++) ticks();
  assert.ok(b.player.hasLeftWorld());
  assert.ok(said(a).includes(`<col=ef1020>${a.name} has won!</col>`));
  assert.equal(count(b, I.LOBSTER), 5);
  assert.equal(b.player.getLocation().getY() < 4000, true, "not left on the copy");
  assert.equal(dueling(a), false);
  ticks();
  Battle.fightFor(a.player).trapdoor(a.player);
  assert.equal(inCopy(a), false);
});

test("a connection lost between blows: killed or held until they are taken out, it is one loss and costs no item", async (t) => {
  for (const killed of [true, false]) {
    const pair = both(t);
    const [a, b] = pair;
    give(b, I.LOBSTER, 5);
    wear(b, "HEAD_SLOT", I.RUNE_FULL_HELM);
    await toFight(t, [], pair);
    b.player.setHitpoints(99);
    await option(a, b);
    for (let i = 0; i < 40 && !b.player.inLogoutCombat(); i++) ticks();
    b.player.setHitpoints(99);
    forget(a);
    b.channel.close();
    ticks();
    assert.equal(b.player.hasLeftWorld(), false, "the fight holds them");
    if (killed) kill(b);
    for (let i = 0; i < 200 && !b.player.hasLeftWorld(); i++) {
      if (!killed) for (const f of pair) f.player.setHitpoints(99); // the one held hits back meanwhile
      ticks();
    }
    assert.ok(b.player.hasLeftWorld());
    ticks(2);
    assert.equal(said(a).filter((text) => text === `<col=ef1020>${a.name} has won!</col>`).length, 1);
    assert.deepEqual(chat(a), ["Legacy Duel wins: <col=ef1020>1</col> Legacy Duel losses: <col=ef1020>0</col>"]);
    assert.deepEqual([count(b, I.LOBSTER), worn(b, "HEAD_SLOT"), core.ItemOnGroundManager.ownedBy(b.player.getUsername()).length], [5, I.RUNE_FULL_HELM, 0]);
    assert.ok(b.player.getLocation().getY() < 4000, "not left on the copy");
    assert.equal(b.player.getHitpoints(), 99);
    Battle.fightFor(a.player).trapdoor(a.player);
  }
});

test("the time runs out, or the server stops: nobody wins and both are out", async (t) => {
  for (const stop of [(fight) => { fight.timeLeft = 1; ticks(); }, () => DuelArena._test.shutdown()]) {
    const [a, b] = await toFight(t);
    forget(a, b);
    stop(Battle.fightFor(a.player));
    for (const f of [a, b]) {
      assert.equal(inCopy(f), false);
      assert.equal(dueling(f), false);
      assert.ok(!said(f).some((text) => /has won/.test(text)));
      assert.equal(PM.emitCanLogout(f.player), null);
    }
    ticks(2);
    assert.deepEqual([chat(a), chat(b)], [[], []], "no record: nothing changed");
  }
});

test("in the fight there is no teleport, trade, bank, shop or preset, and two duels don't meet", async (t) => {
  const [a, b] = await toFight(t);
  const [c, d] = await toFight(t, [], [enter(t, "fay", [DUEL[0], DUEL[1] + 2]), enter(t, "gus", [DUEL[0] + 1, DUEL[1] + 2])]);
  assert.notEqual(Battle.fightFor(a.player), Battle.fightFor(c.player));
  assert.notEqual(a.player.getPrivateArea(), c.player.getPrivateArea());
  for (const f of [a, b, c, d]) {
    assert.equal(PM.emitCanTeleport(f.player), false);
    assert.equal(PM.emitCanBank(f.player), false);
    assert.equal(PM.emitCanShop(f.player), false);
  }
  kill(b);
  ticks(3);
  assert.equal(dueling(a), false);
  assert.equal(session(c)?.stage, "fight", "the other duel goes on");
});

// ------------------------------------------------------------------ this server's staking window (keep last)

test("with stakes: the window over the same options, the lines in the chat, and both stakes to the winner", async (t) => {
  require("../plugins/interface/DuelStaking.entry").register(PM.createApi("DuelStaking"));
  const WINDOW = 30011;
  const pair = both(t);
  const [a, b] = pair;
  give(a, I.COINS, 1000);
  give(b, I.COINS, 700);
  give(b, I.RUNE_FULL_HELM);
  await challenge(a, b);
  await option(b, a);
  ticks();
  assert.equal(a.player.getInterfaceId(), WINDOW);
  // #3387, 4: the inventory beside the window stakes, instead of the tab's own that wields.
  for (const f of pair) {
    assert.deepEqual(got(f, "open").filter(([target]) => target === SIDE).at(-1), [SIDE, 85]);
    assert.deepEqual(scripts(f, 149).filter(([target]) => target === uid(85, 0)).at(-1)?.slice(6), ["Stake-1", "Stake-5", "Stake-10", "Stake-All", "Stake-X"]);
  }
  await stake(a, I.COINS);
  await stake(b, I.COINS);
  assert.deepEqual(pair.map((f) => session(f).offers.get(f.player).size), [1, 1]);
  forget(a, b);
  await click(a, WINDOW, 36); // No Drinks, in the window's own order
  assert.equal(session(a).mask, mask(DuelRule.NO_POTIONS));
  assert.deepEqual(chat(b), ["Duel Option change - No Drinks ON!"]);
  await click(a, WINDOW, 41);
  assert.equal(session(a).mask, mask(DuelRule.NO_POTIONS, DuelRule.SHOW_INVENTORIES));
  await click(b, OPTIONS, ACCEPT);
  assert.deepEqual(chat(b).at(-1), LINES.acceptTooSoon);
  ticks(legacy.acceptDelay);
  forget(a, b);
  await click(b, OPTIONS, ACCEPT);
  assert.deepEqual([said(a), said(b)], [[`${b.name} has accepted.`], [`Waiting for ${a.name}...`]]);
  await click(a, OPTIONS, ACCEPT);
  assert.deepEqual(got(a, "open").filter(([target]) => target === SIDE).at(-1), [SIDE, DUEL_SIDE], "nothing to stake from on the second screen");
  const [[text]] = scripts(a, 6193);
  assert.match(text, /<br>Your stake: Coins x 1,000<br>Opponent stake: Coins x 700$/);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.deepEqual(pair.map((f) => count(f, I.COINS)), [0, 0], "the stakes are out of both inventories");
  assert.deepEqual(PlayerSave.fromPlayer(a.player).getInventory().filter((item) => item.getId() === I.COINS).map((item) => item.getAmount()), [1000]);
  Battle.fightFor(b.player).forfeit(b.player);
  assert.deepEqual(pair.map((f) => count(f, I.COINS)), [1700, 0]);
  assert.equal(count(b, I.RUNE_FULL_HELM), 1);
});

/** Both screens accepted but for the last press, with `stakes` [player, item, amount] put up. */
async function toLastPress(pair, stakes) {
  const [a, b] = pair;
  for (const [f, id, amount] of stakes) give(f, id, amount);
  await challenge(a, b);
  await option(b, a);
  ticks();
  for (const [f, id] of stakes) await stake(f, id);
  ticks(legacy.acceptDelay);
  for (const f of pair) await click(f, OPTIONS, ACCEPT);
  ticks(legacy.confirmDelay);
  await click(a, CONFIRM, 51);
  assert.equal(session(a)?.accepted.size, 1);
}

test("each amount is staked, and taken back, across the slots that hold the item, each with its own charges", async (t) => {
  const WINDOW = 30011;
  const pair = both(t);
  const [a, b] = pair;
  give(a, I.COINS, 1000);
  for (let i = 0; i < 12; i++) give(a, I.LOBSTER);
  await challenge(a, b);
  await option(b, a);
  ticks();
  const offered = (id) => [...session(a).offers.get(a.player).values()].filter((item) => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0);
  const slot = slotOf(a, I.LOBSTER) + 3;
  const put = (op) => click(a, 85, 0, { op, slot, id: I.LOBSTER });
  const back = (op, id = I.LOBSTER) => click(a, WINDOW, 12, { op, slot: 0, id });
  await put(1);
  assert.deepEqual([...session(a).offers.get(a.player).keys()], [slot], "the clicked one first");
  for (const [act, expected] of [[() => put(1), 2], [() => put(2), 7], [() => put(3), 12], [() => put(4), 12], [() => back(1), 11],
    [() => back(2), 6], [() => back(3), 0], [() => put(3), 10], [() => back(4), 0], [() => put(4), 12], [() => back(4), 0]]) {
    await act();
    assert.equal(offered(I.LOBSTER), expected);
  }
  const amount = async (open, value) => {
    await open();
    a.player.getEnteredAmountAction().execute(value);
  };
  await amount(() => put(5), 8);
  assert.equal(offered(I.LOBSTER), 8);
  await amount(() => back(5), 3);
  assert.equal(offered(I.LOBSTER), 5);
  // A slot that changed since the click: the answer does nothing.
  await put(5);
  a.player.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
  a.player.getEnteredAmountAction().execute(7);
  assert.equal(offered(I.LOBSTER), 5);
  a.player.getInventory().setItem(slot, new core.Item(I.LOBSTER, 1));
  // Its own data goes along with each, as in a trade.
  await back(4);
  assert.equal(offered(I.LOBSTER), 0);
  await cancelled(pair);
  a.player.getInventory().getItems()[slot + 1].setMetaValue("charges", 7);
  await challenge(a, b);
  await option(b, a);
  ticks();
  forget(a);
  await put(4);
  assert.equal(scripts(a, 149).filter(([target]) => target === uid(WINDOW, 12)).length, 1, "one change");
  assert.deepEqual([...session(a).offers.get(a.player)].filter(([, item]) => item.getMetaValue("charges") === 7).map(([at]) => at), [slot + 1]);
  await stake(a, I.COINS);
  assert.deepEqual([offered(I.LOBSTER), offered(I.COINS), count(a, I.LOBSTER)], [12, 1000, 12]);
  ticks(legacy.acceptDelay);
  for (const f of pair) await click(f, OPTIONS, ACCEPT);
  assert.match(scripts(a, 6193).at(-1)[0], /<br>Your stake: Lobster x 12, Coins x 1,000<br>/);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.deepEqual([count(a, I.LOBSTER), count(a, I.COINS)], [0, 0]);
  Battle.fightFor(a.player).forfeit(a.player);
  assert.deepEqual([count(b, I.LOBSTER), count(b, I.COINS)], [12, 1000]);
  assert.equal(b.player.getInventory().getItems().filter((item) => item.getMetaValue?.("charges") === 7).length, 1);
});

test("a staked fun weapon isn't one to fight with", async (t) => {
  const WINDOW = 30011;
  const pair = both(t);
  const [a, b] = pair;
  wear(b, "WEAPON_SLOT", I.RUBBER_CHICKEN);
  give(a, I.RED_FLOWERS);
  give(a, I.RED_FLOWERS);
  await challenge(a, b);
  await option(b, a);
  ticks();
  await click(a, WINDOW, 34); // Fun Weapons
  assert.equal(session(a).mask, mask(DuelRule.FUN_WEAPONS));
  const put = (op) => click(a, 85, 0, { op, slot: slotOf(a, I.RED_FLOWERS), id: I.RED_FLOWERS });
  const accept = async () => {
    ticks(legacy.acceptDelay);
    forget(a, b);
    for (const f of pair) await click(f, OPTIONS, ACCEPT);
  };
  await put(4);
  await accept();
  assert.equal(session(a).stage, "options");
  assert.deepEqual([said(a).at(-1), said(b).at(-1)], [LINES.noFunWeapon, LINES.opponentNoFunWeapon]);
  // One of the two back: one is left to fight with. The confirm screen can't stake it any more.
  await click(a, WINDOW, 12, { op: 1, slot: 0, id: I.RED_FLOWERS });
  await accept();
  assert.equal(session(a).stage, "confirm");
  await put(4);
  assert.equal(session(a).offers.get(a.player).size, 1);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.deepEqual([session(a).stage, count(a, I.RED_FLOWERS)], ["fight", 1]);
});

test("no room on the server for another arena copy: the stakes stay where they are, and the options are back", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  await toLastPress(pair, [[a, I.COINS, 1000], [b, I.COINS, 700]]);
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const taken = [];
  t.mock.method(console, "error", () => {});
  try {
    assert.throws(() => { while (taken.length < 1000) taken.push(new TemplatedInstanceArea(1, 1)); }, /allocation/);
    const [c, d] = both(t);
    give(c, I.LOBSTER);
    assert.equal(Battle.start([c.player, d.player], 1), null, "nor for a lent fight, and nothing of theirs is put aside");
    assert.equal(count(c, I.LOBSTER), 1);
    forget(a, b);
    await click(b, CONFIRM, 51);
  } finally {
    for (const area of taken) area.destroy();
  }
  assert.deepEqual([session(a)?.stage, session(a)?.accepted.size, inCopy(a)], ["options", 0, false]);
  for (const f of pair) assert.ok(said(f).includes("No space is currently available in the arena."));
  assert.deepEqual(pair.map((f) => count(f, I.COINS)), [1000, 700]);
  // With room again they go on from there, with the same stakes.
  ticks(legacy.acceptDelay);
  for (const f of pair) await click(f, OPTIONS, ACCEPT);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.equal(session(a)?.stage, "fight");
  Battle.fightFor(a.player).forfeit(a.player);
  assert.deepEqual(pair.map((f) => count(f, I.COINS)), [0, 1700]);
});

test("whoever accepts and loses their connection in the same tick is in no fight and keeps their stake", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  await toLastPress(pair, [[a, I.COINS, 1000]]);
  a.channel.close();
  await click(b, CONFIRM, 51);
  assert.deepEqual([dueling(b), inCopy(b), count(a, I.COINS), count(b, I.COINS)], [false, false, 1000, 0]);
  assert.equal(chat(b).at(-1), `${a.name} has cancelled the challenge.`);
});

test("a bond changes hands as in a trade; the owner's own stays as it was", async (t) => {
  const [BOND, TRADED] = [13190, 13192];
  for (const wins of [true, false]) {
    const pair = both(t);
    const [a, b] = pair;
    await toLastPress(pair, [[a, BOND, 1]]);
    await click(b, CONFIRM, 51);
    const loser = wins ? b : a;
    Battle.fightFor(loser.player).forfeit(loser.player);
    assert.deepEqual([count(a, BOND), count(b, BOND), count(b, TRADED)], wins ? [1, 0, 0] : [0, 0, 1]);
  }
});

test("winnings that don't fit wait beside the inventory, and come once the winner is out", async (t) => {
  const pair = both(t);
  const [a, b] = pair;
  give(b, I.COINS, 700);
  await challenge(a, b);
  await option(b, a);
  ticks();
  await stake(b, I.COINS);
  ticks(legacy.acceptDelay);
  for (const f of pair) await click(f, OPTIONS, ACCEPT);
  ticks(legacy.confirmDelay);
  for (const f of pair) await click(f, CONFIRM, 51);
  assert.equal(session(a)?.stage, "fight");
  give(a, I.LOGS, 28);
  Battle.fightFor(b.player).forfeit(b.player);
  assert.equal(count(a, I.COINS), 0);
  assert.deepEqual((a.player.getAttribute(WAITING) ?? []).map(({ id, amount }) => [id, amount]), [[I.COINS, 700]]);
  a.player.getInventory().deleteAtSlot(0, 1, false);
  ticks(3);
  Battle.fightFor(a.player).trapdoor(a.player);
  ticks(3);
  assert.equal(count(a, I.COINS), 700);
  assert.equal((a.player.getAttribute(WAITING) ?? []).length, 0);
});

test("a duel fought in the players' own gear keeps the quests that gear needs", async (t) => {
  const pair = await toFight(t);
  for (const f of pair) {
    const request = { player: f.player, itemId: I.DRAGON_DAGGER, waived: false };
    PM.emitCustomEvent("quest:equipment-waived", request);
    assert.equal(request.waived, false);
  }
});

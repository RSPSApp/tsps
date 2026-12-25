// Run after `yarn build`: node --test tests/blood-money-pvp-mode.test.cjs
// Wiki (Blood money): a Deadman Mode currency. Here it is the PvP world's (PvpMode) currency: the PK shops only
// price in it while Presets is on, so a regular world's Wilderness player and bot kills pay none (issue #3895). A bot is
// a player here: its kill pays what a player's does, through KillStreaks (there is no bot-only payout).
// Real Players and Inventories; only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");

let core, real, defeated;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  real = PluginManager.createApi("BloodMoneyPvpModeTest");
  const api = new Proxy({ core,
    onPlayerDefeated: (handler) => { defeated = handler; },
    emitCustomEvent: () => {},
  }, { get: (object, name) => object[name] ?? real[name] ?? (() => {}) });
  require("../plugins/combat/KillStreaks.plugin").register(api);
});

let next = 0;
function actor(t, { bot = false, host: hostAddress } = {}) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername(`bloodmoney${next++}`);
  p.setPlayerBot(bot);
  p.isRegistered = () => true;
  const host = hostAddress ?? `10.0.0.${next}`;
  p.getHostAddress = () => host;
  p.setLocation(new core.Location(3093, 3540 + next, 0));
  const messages = [];
  p.sendMessage = (text) => messages.push(text);
  p.getPacketSender().sendMessage = (text) => { messages.push(text); return p.getPacketSender(); };
  t.after(() => core.TaskManager.cancelTasks(p));
  return { p, messages };
}

const money = (p) => p.getInventory().getAmount(core.ItemIdentifiers.BLOOD_MONEY);

function killBot(t, killer) {
  const bot = actor(t, { bot: true }).p;
  defeated({ killer, victim: bot });
}

function killPlayer(t, killer) {
  const victim = actor(t).p;
  defeated({ killer, victim });
}

test("a regular world (PvpMode off) pays no blood money for Wilderness player or bot kills", (t) => {
  assert.equal(Presets.isEnabled(), false);
  const killer = actor(t);
  assert.equal(Wilderness.isIn(killer.p), true, "the kill happens in the Wilderness");
  killPlayer(t, killer.p);
  killBot(t, killer.p);
  assert.equal(money(killer.p), 0);
  assert.equal(killer.messages.some((m) => /blood money/i.test(m)), false, killer.messages.join("|"));
  assert.equal(killer.p.getAttribute("pvp:killstreak"), 2, "both kills count toward the streak: a bot is a player");
});

test("the repeat-kill guard keys a bot by its account, not by the host \"bot\" every bot shares", (t) => {
  const bot = (name) => { const b = actor(t, { bot: true, host: "bot" }).p; b.setUsername(name); return b; };
  const killer = actor(t);
  const first = bot("Bot 1001");
  defeated({ killer: killer.p, victim: first });
  defeated({ killer: killer.p, victim: bot("Bot 1002") });
  assert.equal(killer.p.getAttribute("pvp:killstreak"), 2, "two bots are two targets, though both have the host \"bot\"");
  defeated({ killer: killer.p, victim: first });
  assert.equal(killer.p.getAttribute("pvp:killstreak"), 2, "the same bot again is a repeated kill");

  const botKiller = bot("Bot 1003");
  defeated({ killer: botKiller, victim: bot("Bot 1004") });
  assert.equal(botKiller.getAttribute("pvp:killstreak"), 1, "a bot's kill on another bot is not a kill on its own host");
});

test("the repeat-kill guard knows one address however it is written (direct as ::ffff:, through a proxy plain)", (t) => {
  const direct = actor(t, { host: "::ffff:192.0.2.7" }).p;
  const proxied = actor(t, { host: "192.0.2.7" }).p;
  defeated({ killer: direct, victim: proxied });
  assert.ok(!direct.getAttribute("pvp:killstreak"), "an alt on the killer's own address");

  const killer = actor(t).p;
  defeated({ killer, victim: direct });
  defeated({ killer, victim: proxied });
  assert.equal(killer.getAttribute("pvp:killstreak"), 1, "two accounts on one address are one target");
  defeated({ killer, victim: actor(t, { host: "192.0.2.8" }).p });
  assert.equal(killer.getAttribute("pvp:killstreak"), 2, "another address is another target");
});

test("recent kills saved in the other address form, and those of bots, still count as repeated kills", (t) => {
  const killer = actor(t).p;
  // The list is saved with the character; a direct connection's entry used to keep its "::ffff:".
  killer.setAttribute("killstreaks:recent-kills", ["::ffff:192.0.2.9", "bot:bot 1005"]);
  defeated({ killer, victim: actor(t, { host: "::ffff:192.0.2.9" }).p });
  defeated({ killer, victim: actor(t, { host: "192.0.2.9" }).p });
  const bot = actor(t, { bot: true, host: "bot" }).p;
  bot.setUsername("Bot 1005");
  defeated({ killer, victim: bot });
  assert.ok(!killer.getAttribute("pvp:killstreak"));
  defeated({ killer, victim: actor(t, { host: "192.0.2.10" }).p });
  assert.equal(killer.getAttribute("pvp:killstreak"), 1, "a new address still counts");
});

test("a PvP world (PvpMode on) still pays its blood money rewards", (t) => {
  Presets.register(new Proxy({}, { get: (object, name) => real[name] ?? (() => {}) }));
  assert.equal(Presets.isEnabled(), true);
  const killer = actor(t);
  killPlayer(t, killer.p);
  assert.equal(money(killer.p), 150, "base player-kill reward");
  killBot(t, killer.p);
  assert.equal(money(killer.p), 300, "a bot's kill pays what a player's does");
  assert.ok(killer.messages.includes("You've received 150 blood money for that kill!"), killer.messages.join("|"));
});

test("the repeat-kill guard tells apart two bots spawned through Spawn.Bots (the host it keys on is the one Spawn.Bots sets)", (t) => {
  const { spawnBot } = require("../plugins/bots/Spawn.Bots");
  const queue = [];
  const world = Object.create(core, { World: { value: { getPlayerByName: () => null, getAddPlayerQueue: () => queue } } });
  const spawn = (name) => {
    const b = spawnBot(world, name, { x: 3093, y: 3560 }, { persistent: false });
    b.getSession = () => ({ sendClientPacket: () => true, write: () => true });
    b.isRegistered = () => true;
    b.sendMessage = () => {};
    t.after(() => core.TaskManager.cancelTasks(b));
    return b;
  };
  const first = spawn("pinbotone");
  const second = spawn("pinbottwo");
  assert.equal(first.getHostAddress(), second.getHostAddress(), "every spawned bot shares one host");
  const killer = actor(t);
  defeated({ killer: killer.p, victim: first });
  defeated({ killer: killer.p, victim: second });
  assert.equal(killer.p.getAttribute("pvp:killstreak"), 2, "two spawned bots are two targets");
  defeated({ killer: killer.p, victim: first });
  assert.equal(killer.p.getAttribute("pvp:killstreak"), 2, "the same spawned bot again is a repeated kill");
});

test("a bot kill pays blood money, and a bot's carried currency drops to a bot killer like any player's (no bot-vs-bot veto)", (t) => {
  require("./helpers/sdk-core.cjs");
  require("../plugins/bots/Bots.plugin").register(PluginManager.createApi("Bots"));
  const killer = actor(t, { bot: true }).p;
  const victim = actor(t, { bot: true }).p;
  t.mock.method(Presets, "isEnabled", () => true);
  killBot(t, killer);
  defeated({ killer, victim });
  assert.ok(money(killer) > 0, "a bot's kill pays as a player's does: the veto is gone");
  victim.setLocation(new core.Location(3446, 4005, 0));
  for (const id of [core.ItemIdentifiers.COINS, core.ItemIdentifiers.BLOOD_MONEY, core.ItemIdentifiers.SHARK]) {
    const event = { player: victim, killer, item: new core.Item(id, 1), dropEligible: true, handled: false };
    PluginManager.emitPlayerDeathItemDrop(event);
    assert.equal(event.handled, false, `item ${id}: the Bots plugin no longer handles currency between bots`);
  }
});

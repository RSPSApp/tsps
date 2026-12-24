// Run after `yarn build`: node --test tests/league-megarare-voucher.test.cjs
// Raging Echoes and Demonic Pacts: a raid's megarare drops as a voucher the tutor trades for any of the three
// (rsprox 227/01757 ticks 26310-26333). Real engine: the ToA roll, then the voucher used on the tutor.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 1900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("vch" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type !== null) { p.setProfile("league"); p.setAttribute("league:type", type); }
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  p.sendMessage = () => {};
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

const roll = (p, unique) => {
  const Rewards = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
  Rewards.rollRaidLoot({
    players: [p], raidLevel: 300, totalDeaths: 1, lootPoints: () => 0,
    settings: { isActive: () => false }, forcedLoot: { player: p, unique },
  });
  return Rewards.sealedUnique(p);
};
const id = (gameval) => core.CacheDefinitions.getObjId(gameval);

const useOn = (p, npc) => {
  const npcId = core.CacheDefinitions.getNpcId(npc);
  const itemId = id("leagues_megarare_voucher");
  const target = new core.NPC(npcId, new core.Location(3223, 3214, 0));
  return PM.emitItemOnNpc({ player: p, target, npcId, itemId, slot: 0, item: p.getInventory().getItems()[0], handled: false });
};
const current = (p) => p.getDialogueManager().getCurrent();
const choose = (p, n) => p.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, n);
const next_ = (p, times = 1) => { for (let i = 0; i < times; i++) p.getDialogueManager().advance(); };

test("a Raging Echoes or Demonic Pacts raid megarare is a voucher; a main character's is the weapon", (t) => {
  const shadow = id("tumekens_shadow_uncharged");
  assert.equal(roll(character(t, 5), shadow), id("leagues_megarare_voucher"));
  assert.equal(roll(character(t, 6), shadow), id("leagues_megarare_voucher"));
  assert.equal(roll(character(t, 4), shadow), shadow);
  assert.equal(roll(character(t, null), shadow), shadow);
});

for (const [type, npc] of [[5, "league_sage"], [6, "league_6_tutor"]]) {
  test(`league ${type}: the voucher on the tutor is traded for the chosen weapon`, (t) => {
    const p = character(t, type);
    p.getInventory().adds(id("leagues_megarare_voucher"), 1);
    assert.equal(useOn(p, npc), true);
    assert.equal(current(p).getText(), type === 5 ? "You present the Sage with a rare voucher" : "You present the Leagues Tutor with a rare voucher");
    next_(p, 3); // present, rare, trade
    assert.deepEqual(current(p).getOptions(), ["Twisted Bow", "Scythe of Vitur", "Tumeken's Shadow"]);
    choose(p, 2);
    assert.equal(current(p).getText(), "You picked <col=ff3045>Scythe of Vitur (uncharged)</col>. Are you sure? This is not reversible.");
    next_(p);
    choose(p, 1); // changed my mind
    assert.equal(p.getInventory().getAmount(id("leagues_megarare_voucher")), 1);

    useOn(p, npc); next_(p, 3); choose(p, 1); next_(p); choose(p, 2);
    assert.match(current(p).getText(), /takes your voucher and hands you a Twisted bow\./);
    next_(p);
    assert.equal(p.getInventory().getAmount(id("twisted_bow")), 1);
    assert.equal(p.getInventory().getAmount(id("leagues_megarare_voucher")), 0);
  });
}

// rsprox 227/01757 t26210, 227/910572 t6338: the log takes the weapon, not the voucher.
for (const [raid, weapon, open] of [
  ["Chambers of Xeric", "twisted_bow", (p, voucher) => {
    const Cox = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
    Cox.logRewards(p, { rewards: new Map([[p.getUsername(), [{ id: voucher, amount: 1 }]]]) });
  }],
  ["Theatre of Blood", "scythe_of_vitur_uncharged", (p, voucher) => {
    const Tob = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
    Tob.setLoot(p, [{ id: voucher, amount: 1 }]);
    Tob.logLoot(p);
  }],
  ["Tombs of Amascut", "tumekens_shadow_uncharged", (p, voucher) => {
    const Toa = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
    Toa.setLoot(p, [{ id: voucher, amount: 1 }]);
    Toa.logClaimed(p);
  }],
]) {
  test(`${raid}: an opened voucher logs the raid's weapon`, (t) => {
    const p = character(t, 5);
    const logged = [];
    const emit = PM.emitCustomEvent.bind(PM);
    t.mock.method(PM, "emitCustomEvent", (name, event) => {
      if (name === "collection-log:obtain") logged.push(event.itemId);
      return emit(name, event);
    });
    open(p, id("leagues_megarare_voucher"));
    assert.deepEqual(logged, [id(weapon)]);
  });
}

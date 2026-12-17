// Run after `yarn build`: node --test tests/league-grimoire-spellbooks.test.cjs
// Raging Echoes' Grimoire (Wiki: "access to all Prayers and spells regardless of area, quest, or diary requirements"; rsprox 1764 tick 413:
// the grimoire swaps a fresh character to Arceuus): the real SpellbookLocks open every book for its holder, only for a league 5 holder.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9690;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const data = require("../plugins/modes/data/league-relics.json");
const Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");

function leaguer(t, type, grimoire) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("grim" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setProfile("league"); p.setAttribute("league:type", type);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  PM.emitCustomEvent("league:award-task", { player: p, id: "grim", points: 1_000_000, name: "grim" });
  if (grimoire) {
    data.leagues[String(type)].tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => {
      if (relic.key === "grimoire") assert.equal(Unlock.unlock(p, ti, si + 1, { bankOpen: true }), true);
    }));
  }
  return p;
}
const refusal = (p, book) => core.SpellbookLocks.spellbookLockedRefusal(p, core.MagicSpellbook[book]);

test("a Raging Echoes Grimoire holder may swap to Arceuus, Ancient and Lunar with no Tyss or quest", (t) => {
  const p = leaguer(t, 5, true);
  for (const book of ["ARCEUUS", "ANCIENT", "LUNAR"]) assert.equal(refusal(p, book), null, book);
});

test("without the relic, or in another league or a main game, the books keep their locks", (t) => {
  for (const [type, grimoire] of [[5, false], [4, false]]) {
    const p = leaguer(t, type, grimoire);
    for (const book of ["ARCEUUS", "ANCIENT", "LUNAR"]) assert.notEqual(refusal(p, book), null, `${type} ${grimoire} ${book}`);
  }
});

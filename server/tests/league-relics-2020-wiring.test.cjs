// Run after `yarn build`: node --test tests/league-relics-2020-wiring.test.cjs
// Trailblazer League (2020): every one of the 17 relics, chosen through the real unlock path on a league 2 character, is active
// (`Common.effectActive`/`hasRelic`) and hands out exactly its Wiki items at a bank (the other relics hand out nothing); a
// main character's unlock of the same slot is refused.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9790;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const data = require("../plugins/modes/data/league-relics.json");
const Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");
const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");

function leaguer(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("wire" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type) { p.setProfile("league"); p.setAttribute("league:type", type); }
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  if (type) PM.emitCustomEvent("league:award-task", { player: p, id: "wire", points: 1_000_000, name: "wire" });
  return p;
}
const effectOf = (key) => Object.values(data.effects).find((e) => e && e.key === key && [].concat(e.league).includes(2));
const picks = [];
data.leagues["2"].tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => picks.push({ tier: ti, slot: si + 1, relic })));

/** What the Wiki's relic table says each relic gives (written out here, not read from the data). */
const WIKI_ITEMS = () => ({
  "fairys-flight": [core.ItemIdentifiers.FAIRY_MUSHROOM],
  // Ring of dueling, returning and wealth; games, skills necklace and necklace of passage.
  "eternal-jeweller": [2552, 21129, 11980, 3853, 11968, 21146],
  "last-recall": [50006], // Crystal of memories
  "infernal-gathering": [50003, 50004, 50005], // Trailblazer axe, pickaxe, harpoon
});
/** Every item id the character holds, inventory and all bank tabs. */
const heldItems = (p) => [p.getInventory(), ...Array.from({ length: 10 }, (_, tab) => p.getBank(tab))]
  .flatMap((container) => container?.getItems() ?? []).filter((item) => item && item.getId() > 0 && item.getAmount() > 0)
  .map((item) => item.getId()).sort((a, b) => a - b);

test("the catalog is the Wiki's six tiers and 17 relics", () => {
  assert.equal(data.leagues["2"].tiers.length, 6);
  assert.equal(picks.length, 17);
});

for (const { tier, slot, relic } of picks) {
  test(`${relic.name} (tier ${tier + 1}) unlocks on a league 2 character, is active, and grants what the Wiki says`, (t) => {
    const p = leaguer(t, 2);
    // Seed earlier choices without granting their items so this checks only the new reward.
    p.setAttribute("league:relics", Object.fromEntries(Array.from({ length: tier }, (_, i) => [i, 1])));
    assert.equal(Unlock.unlock(p, tier, slot, { bankOpen: true }), true, "unlock");
    assert.equal(Common.hasRelic(p, relic.key), true, "chosen");
    const effect = effectOf(relic.key);
    if (effect) assert.equal(Common.effectActive(p, effect), true, "effect active");
    else assert.equal(relic.key, "last-recall", "only Last Recall has no effect object (FragmentSage's crystal)");
    assert.deepEqual(heldItems(p), [...(WIKI_ITEMS()[relic.key] ?? [])].sort((x, y) => x - y), "exactly the Wiki's items");
    const main = leaguer(t, 0);
    assert.equal(Boolean(Unlock.unlock(main, tier, slot, { bankOpen: true })), false, "a main character cannot unlock");
    assert.deepEqual(heldItems(main), []);
  });
}

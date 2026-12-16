// Run after `yarn build`: node --test tests/league-tools-death.test.cjs
// Trailblazer League (2020) (Wiki, Trailblazer pickaxe "Past appearances"): the Trailblazer tools were destroyed on death and
// reclaimed from the Leagues Tutor in Lumbridge. Real engine: every plugin loaded, a real Player, the real PlayerDeathTask.dropItems.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

let core, next = 9890;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const data = require("../plugins/modes/data/league-relics.json");
const Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");
const TOOLS = [50003, 50004, 50005];
const TUTOR = 316;

function leaguer(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("tool" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setProfile("league");
  p.setAttribute("league:type", type);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  PM.emitCustomEvent("league:award-task", { player: p, id: "tools", points: 1_000_000, name: "tools" });
  data.leagues[String(type)].tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => {
    if (relic.key === "infernal-gathering") assert.equal(Unlock.unlock(p, ti, si + 1, { bankOpen: true }), true);
  }));
  return p;
}
const held = (p) => TOOLS.map((id) => p.getInventory().getAmount(id));
const die = (p) => PlayerDeathTask.dropItems(p, null, p.getLocation()).map((item) => item.getId());

test("a league 2 death destroys the Trailblazer tools", (t) => {
  const p = leaguer(t, 2);
  assert.deepEqual(held(p), [1, 1, 1]);
  const kept = die(p);
  for (const id of TOOLS) assert.ok(!kept.includes(id), `${id} not returned`);
});

test("a Trailblazer Reloaded death still returns them (the Wiki does not say they were lost)", (t) => {
  const p = leaguer(t, 4);
  const kept = die(p);
  for (const id of TOOLS) assert.ok(kept.includes(id), `${id} returned`);
});

test("the Leagues Tutor by the Lumbridge spawn gives a lost tool back to a league 2 character", (t) => {
  const p = leaguer(t, 2);
  p.getInventory().delete(50004, 1);
  const npc = new core.NPC(TUTOR, new core.Location(3225, 3212, 0));
  const event = { player: p, npc, npcId: TUTOR, action: "Talk-to", clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(event.handled, true);
  p.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  assert.deepEqual(held(p), [1, 1, 1]);
});

test("the Grand Exchange's Leagues Tutor gives a league 2 character nothing", (t) => {
  const p = leaguer(t, 2);
  p.getInventory().delete(50004, 1);
  const npc = new core.NPC(TUTOR, new core.Location(3155, 3512, 0));
  const event = { player: p, npc, npcId: TUTOR, action: "Talk-to", clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(p.getInventory().getAmount(50004), 0);
});

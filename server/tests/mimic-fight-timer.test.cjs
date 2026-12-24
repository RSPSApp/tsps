// Run after `yarn build`: node --test tests/mimic-fight-timer.test.cjs
// The Mimic's fight timer against a fake API: the clock runs from the challenge to the killing
// blow, the kill count comes before the fight duration and both before Combat Achievements'
// task line, the best is kept per player for the boss page, and an attempt that ends without the
// kill tells nothing. mimic-fight-timer-wiring.test.cjs runs the same kill with every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const Shared = require("../plugins/bosses/mimic/Shared.Mimic");
const State = require("../plugins/bosses/mimic/State.Mimic");
const Lair = require("../plugins/bosses/mimic/Lair.Mimic");
const Challenge = require("../plugins/bosses/mimic/Challenge.Mimic");
const Kills = require("../plugins/bosses/mimic/Kills.Mimic");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");

const PRECISE_TIMING_VARBIT = 11866;

class PrivateArea {
  enter(player) { player.area = this; }
  add(npc) { npc.area = this; }
  destroy() {}
  postLeave() {}
}

/**
 * A player with an elite Mimic, the clock at `clock.now`, and Combat Achievements' kill event
 * answered as the real one does (count, announce, then the task line) unless `withoutCa`.
 */
function fixture({ withoutCa = false } = {}) {
  const items = [new Item(23184)], attributes = new Map(), varbits = new Map(), messages = [];
  const events = new Map(), beforeDeaths = [], deaths = [], clock = { now: 1000 }, kills = { count: 0 };
  const player = {
    isRegistered: () => true, getHitpoints: () => 10, isPlayer: () => true, getAsPlayer() { return this; },
    getArea() { return this.area; }, getPrivateArea() { return this.area; },
    getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({ getVarbit: id => varbits.get(id) ?? 0, sendTypedMessage: (_type, text) => messages.push(text) }),
    getInventory: () => ({ getItems: () => items, getSlotForItemId: id => items.findIndex(item => item?.getId() === id) }),
    moveTo() {}, sendMessage: text => messages.push(text),
  };
  const core = {
    ItemIdentifiers: { MIMIC: 23184 }, NpcIdentifiers: { THE_MIMIC: 7979, THE_MIMIC_2: 8633 }, ObjectIdentifiers: {},
    PrivateArea, Boundary: class {}, Location, ChatType: { SPAM: 105 },
    World: { getProcessCycle: () => clock.now, getRemoveNPCQueue: () => [] },
    CacheDefinitions: { getVarbitId: name => (name === "option_precise_timing" ? PRECISE_TIMING_VARBIT : -1) },
  };
  const api = {
    core, registerArea() {}, onObjectInteraction() {}, onItemAction() {}, persistAttribute() {}, onPlayerLogin() {},
    onNpcBeforeDeath: handler => beforeDeaths.push(handler), onNpcDeath: handler => deaths.push(handler),
    onCustomEvent(name, handler) { if (!events.has(name)) events.set(name, []); events.get(name).push(handler); },
    emitCustomEvent(name, event) { for (const handler of events.get(name) ?? []) handler(event); },
    spawnNpc: definition => {
      const npc = { id: definition.id, hp: 100, getId() { return this.id; }, isRegistered: () => true,
        getHitpoints() { return this.hp; }, getPrivateArea() { return this.area; }, getArea() { return this.area; },
        setNpcTransformationId(id) { this.id = id; }, setFlag() {}, getCombat: () => ({ attack() {} }) };
      return npc;
    },
  };
  Shared.bind(api);
  Lair.attach(api);
  Kills.attach(api);
  const broadcasts = [];
  api.onCustomEvent("boss:personal-best", event => broadcasts.push(event));
  if (!withoutCa) {
    api.onCustomEvent("combat-achievements:kill", request => {
      if (request.monster !== "Mimic, The") return;
      kills.count++;
      request.announce?.(kills.count);
      if (kills.count === 1) messages.push("Congratulations, you've completed an easy combat task: Mimic Veteran (1 point).");
      request.total = kills.count;
    });
  }
  State.initialize(items[0], "elite", 5);
  State.ensure(player, items[0]);
  const fight = {
    /** Enters the arena and challenges the casket at `clock.now`: the Mimic, awake. */
    begin() {
      assert.equal(Lair.enterArena(player), true);
      const casket = Lair.sessionOf(player.area).casket;
      assert.equal(Challenge.challenge({ player, npc: casket }), true);
      return casket;
    },
    /** A Mimic woken by `owner` without the arena (the clock alone). */
    wake(owner = player) {
      const npc = api.spawnNpc({ id: 8633 });
      Kills.start(owner, npc);
      return npc;
    },
    /** The killing blow `ticks` after now, and the kill once its 4-tick death has played. */
    kill(npc, ticks, killer = player) {
      clock.now += ticks;
      for (const handler of beforeDeaths) handler({ npc, preventDeath: false });
      clock.now += 4;
      for (const handler of deaths) handler({ npc, killer, npcId: npc.getId() });
    },
  };
  return { player, attributes, varbits, messages, broadcasts, kills, clock, api, fight };
}

test("a kill tells the kill count, then the time from the challenge to the killing blow, then the task", () => {
  const f = fixture();
  const mimic = f.fight.begin();
  assert.equal(mimic.getId(), 8633, "the casket woke");
  f.fight.kill(mimic, 50);
  assert.deepEqual(f.messages, [
    "Your Mimic kill count is: <col=ff0000>1</col>.",
    "Fight duration: <col=ff0000>0:30</col> (new personal best)",
    "Congratulations, you've completed an easy combat task: Mimic Veteran (1 point).",
  ]);
  assert.equal(f.attributes.get(Kills.BEST_TICKS_ATTRIBUTE), 50, "the death animation is not timed");
  assert.deepEqual(f.broadcasts.map(({ boss, ticks }) => ({ boss, ticks })), [{ boss: "Mimic", ticks: 50 }]);
});

test("a slower kill keeps the best, a tie is no new best, and a faster kill replaces it", () => {
  const f = fixture();
  f.fight.kill(f.fight.wake(), 50);
  f.messages.length = 0;
  f.fight.kill(f.fight.wake(), 61);
  f.fight.kill(f.fight.wake(), 50);
  f.fight.kill(f.fight.wake(), 41);
  assert.deepEqual(f.messages, [
    "Your Mimic kill count is: <col=ff0000>2</col>.",
    "Fight duration: <col=ff0000>0:37</col>. Personal best: 0:30",
    "Your Mimic kill count is: <col=ff0000>3</col>.",
    "Fight duration: <col=ff0000>0:30</col>. Personal best: 0:30",
    "Your Mimic kill count is: <col=ff0000>4</col>.",
    "Fight duration: <col=ff0000>0:25</col> (new personal best)",
  ]);
  assert.equal(f.attributes.get(Kills.BEST_TICKS_ATTRIBUTE), 41);
  assert.deepEqual(f.broadcasts.map(({ ticks }) => ticks), [50, 41], "only new bests reach the clan");
});

test("precise timing prints hundredths, the best too", () => {
  const f = fixture();
  f.varbits.set(PRECISE_TIMING_VARBIT, 1);
  f.fight.kill(f.fight.wake(), 101);
  f.fight.kill(f.fight.wake(), 102);
  assert.deepEqual(f.messages.filter(line => line.startsWith("Fight duration")), [
    "Fight duration: <col=ff0000>1:00.60</col> (new personal best)",
    "Fight duration: <col=ff0000>1:01.20</col>. Personal best: 1:00.60",
  ]);
  assert.equal(Kills.formatTicks(51), "0:31", "to the nearest second without it");
  assert.equal(Kills.formatTicks(100), "1:00");
});

test("an attempt that ends without the kill tells nothing, and only the challenger is credited", () => {
  const f = fixture();
  // Left by the keyhole, or the player died: the session removes the Mimic unkilled.
  f.fight.wake();
  f.clock.now += 100;
  // Someone else's kill (the fight is private) and a Mimic nobody challenged.
  const other = { getAsPlayer() { return this; }, sendMessage() { throw new Error("not theirs"); } };
  f.fight.kill(f.fight.wake(), 30, other);
  f.fight.kill(f.api.spawnNpc({ id: 8633 }), 30);
  assert.deepEqual(f.messages, []);
  assert.equal(f.kills.count, 0);
  assert.equal(f.attributes.get(Kills.BEST_TICKS_ATTRIBUTE), undefined);
});

test("the boss page shows the best in ticks, and Reset time clears it", () => {
  const f = fixture();
  f.fight.kill(f.fight.wake(), 64);
  const ask = monster => { const request = { player: f.player, monster, best: null }; f.api.emitCustomEvent("combat-achievements:personal-best", request); return request.best; };
  assert.equal(ask("Mimic, The"), 64);
  assert.equal(ask("Vorkath"), null, "other bosses' bests are theirs");
  const reset = { player: f.player, monster: "Mimic, The", handled: false };
  f.api.emitCustomEvent("combat-achievements:reset-best", reset);
  assert.equal(reset.handled, true);
  assert.equal(ask("Mimic, The"), null, "N/A");
  f.messages.length = 0;
  f.fight.kill(f.fight.wake(), 70);
  assert.equal(f.messages[1], "Fight duration: <col=ff0000>0:42</col> (new personal best)");
});

test("without Combat Achievements the fight duration is still told", () => {
  const f = fixture({ withoutCa: true });
  f.fight.kill(f.fight.wake(), 50);
  assert.deepEqual(f.messages, ["Fight duration: <col=ff0000>0:30</col> (new personal best)"]);
});

test("Combat Achievements leaves the Mimic's kills to its plugin, so a kill counts once", () => {
  const monsters = require("../plugins/achievements/combatachievements/data/monsters.json");
  assert.ok(monsters.countedByEvent.includes(Kills.MONSTER));
});

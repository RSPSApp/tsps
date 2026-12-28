// Run after `yarn build`: node --test tests/sailing-ocean-man.test.cjs
// Ocean Man (Wiki: Ocean Man and its transcript, Ocean encounters; rsprox recordings rev 235-239): the talk, his way to
// the boat and the cocktail, against the recorded ticks.
const assert = require("node:assert/strict");
const { beforeEach, afterEach, test } = require("node:test");

const { createHarness, seeded } = require("./helpers/sailing-encounter-harness.cjs");
const man = require("../plugins/skills/sailing/OceanMan.Sailing");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");

const GREETING = ["Hello. Do you need any help?", "npc: Just soaking up the thirst of the land, man.", "Is that a no?",
  "npc: Let me show you what I mean."];
const HAND = "npc: Give me your hand.";
const DRINK = "The man in the ocean hands you a drink.";
const ROOM = "npc: You need to make some room, man.";

let h;
let random;
beforeEach(() => {
  man.men.clear();
  h = createHarness();
  random = Math.random;
  Math.random = seeded(11);
});
afterEach(() => {
  Math.random = random;
  h.dispose();
});

const meet = (ahead) => man.spawn(h.player, h.ahead(ahead));
const talk = (npc, who = h.player) => h.handlers["Ocean Man"]["Talk-to"]({ player: who, npc, handled: false });

/** Clicks through the greeting, a line a tick, from tick `h.now`; he starts over on the tick this returns. */
function greeted() {
  for (const line of GREETING) {
    assert.equal(h.player.line(), line);
    h.tick(() => h.player.continue());
  }
  return h.now - 1;
}

/** From the click to the tick he is asked over. */
function call(npc) {
  h.tick(() => talk(npc));
  while (!h.player.line()) h.tick();
  return greeted();
}

test("he crawls over, a tile every other tick, and speaks the tick after the last (rsprox 235/3467 t20066-20075)", () => {
  const npc = meet(6);
  assert.deepEqual(h.at("sound"), [[0, 10969]]);
  const start = call(npc);
  assert.deepEqual(h.events.map(([tick, name]) => [tick, name]), [[0, "sailing:leave-helm"]]);
  assert.equal(npc.crawling, true);
  assert.equal(h.player.line(), undefined, "the box is closed meanwhile");
  for (let i = 0; i < 9; i++) h.tick();
  assert.deepEqual(npc.steps.map((tick) => tick - start), [0, 2, 4, 6, 8]);
  assert.equal(h.player.line(), HAND);
  assert.equal(h.now - 1 - start, 9);
  assert.deepEqual(h.player.items, []);
  h.tick(() => h.player.continue());
  assert.equal(h.player.line(), DRINK);
  assert.equal(h.player.items.length, 1);
  h.tick(() => h.player.continue());
  assert.equal(h.player.line(), "I don't understand.");
  while (h.player.line()) h.tick(() => h.player.continue());
  assert.equal(npc.gone, undefined);
  const closed = h.now - 1;
  h.tick();
  assert.equal(npc.gone, closed + 1);
  assert.equal(man.men.size, 0);
  assert.deepEqual(h.at("experience"), [], "none is recorded");
});

test("under the edge of the deck already, he stays put", () => {
  const npc = meet(0);
  call(npc);
  assert.deepEqual(npc.steps, []);
  assert.equal(h.player.line(), HAND);
});

test("seven cocktails, each as likely, and the five endings", () => {
  const drinks = {};
  const endings = new Set();
  for (let i = 0; i < 350; i++) {
    const npc = meet(0);
    h.player.items.length = 0;
    call(npc);
    h.player.continue();
    h.player.continue();
    h.player.continue();
    const lines = [];
    for (; h.player.line(); h.player.continue()) lines.push(h.player.line());
    endings.add(lines.join(" / "));
    const [[item, amount]] = h.player.items;
    assert.equal(amount, 1);
    drinks[item] = (drinks[item] ?? 0) + 1;
    h.tick();
  }
  assert.deepEqual(Object.keys(drinks).map(Number).sort((a, b) => a - b), [2048, 2054, 2064, 2074, 2080, 2084, 2092]);
  assert.equal(ItemIdentifiers.DRUNK_DRAGON, 2092);
  assert.ok(Object.values(drinks).every((count) => count > 25 && count < 80), JSON.stringify(drinks));
  assert.deepEqual([...endings].sort(), [
    "npc: A holiday is better if you bring a couple of goofy friends along.",
    "npc: I once met a cyclops who sold some wonderful hand-made souvenirs. / That sounds lovely.",
    "npc: Nice boat. / It is, isn't it?",
    "npc: The gang's all here. / I can't stick around all day, I'm afraid.",
    "npc: We're going to party 'till we're purple.",
  ]);
});

test("without room for it he says so where he is, and can be asked again (235/940 t5389-5396)", () => {
  const npc = meet(4);
  h.slots = 0;
  call(npc);
  assert.equal(h.player.line(), ROOM);
  h.tick(() => h.player.continue());
  assert.equal(h.player.line(), undefined);
  assert.deepEqual(npc.steps, []);
  assert.equal(npc.gone, undefined);
  h.slots = 1;
  call(npc);
  while (h.player.line() !== HAND) h.tick();
  h.slots = 0; // filled meanwhile
  h.player.continue();
  assert.equal(h.player.line(), ROOM);
  assert.deepEqual(h.player.items, []);
});

test("he is gone after 100 ticks (235/3467 t15083-15183), but not in the middle of a talk", () => {
  const alone = meet(6);
  for (let i = 0; i < 99; i++) h.tick();
  assert.equal(alone.gone, undefined);
  h.tick();
  assert.equal(alone.gone, 99);
  const npc = meet(0);
  h.tick(() => talk(npc));
  for (let i = 0; i < 150; i++) h.tick();
  assert.equal(npc.gone, undefined);
  h.player.getDialogueManager().reset(); // walks off
  h.tick();
  assert.notEqual(npc.gone, undefined);
});

test("talked to again before his last line is closed, he hands out another (Wiki)", () => {
  const npc = meet(0);
  call(npc);
  h.tick(() => h.player.continue());
  assert.equal(h.player.items.length, 1);
  call(npc);
  h.tick(() => h.player.continue());
  assert.equal(h.player.items.length, 2);
});

test("one player at a time", () => {
  const npc = meet(0);
  call(npc);
  const friend = h.sailor(4, 2);
  h.tick(); // on his way
  talk(npc, friend);
  assert.deepEqual(friend.messages, ["He's busy with someone else."]);
  assert.equal(friend.line(), undefined);
  while (h.player.line() !== HAND) h.tick();
  h.player.getDialogueManager().reset();
  h.tick();
  talk(npc, friend);
  assert.equal(friend.line(), GREETING[0]);
});

test("a player who leaves while he crawls over gets nothing, and he can be talked to again", () => {
  const npc = meet(6);
  call(npc);
  h.player.aboard = false;
  for (let i = 0; i < 6; i++) h.tick();
  assert.equal(h.player.line(), undefined);
  assert.ok(npc.steps.length < 3);
  h.player.aboard = true;
  h.tick(() => talk(npc));
  while (!h.player.line()) h.tick();
  assert.equal(h.player.line(), GREETING[0]);
});

test("a single tile he crawls and speaks on the same tick (235/940 t9983)", () => {
  const npc = meet(2);
  const start = call(npc);
  assert.equal(h.now - 1, start);
  assert.deepEqual(npc.steps, [start]);
  assert.equal(h.player.line(), HAND);
});

for (const [how, leave] of [["put ashore", (who) => { who.aboard = false; }], ["dead", (who) => { who.hitpoints = 0; }], ["dying", (who) => { who.isDying = true; }]]) {
  test(`a player ${how} with a line open gets no drink, and he is free for another`, () => {
    for (const until of [HAND, GREETING.at(-1)]) {
      const npc = meet(0);
      const guest = h.sailor(4, 2);
      h.tick(() => talk(npc, guest));
      while (guest.line() !== until) {
        h.tick();
        if (guest.line() && guest.line() !== until) guest.continue();
      }
      leave(guest);
      guest.continue();
      assert.equal(guest.line(), undefined, "the line closes");
      assert.deepEqual(guest.items, []);
      assert.deepEqual(npc.steps, []);
      h.tick(() => talk(npc));
      while (!h.player.line()) h.tick();
      assert.equal(h.player.line(), GREETING[0]);
      h.player.getDialogueManager().reset();
    }
  });
}

for (const until of [HAND, GREETING.at(-1)]) test(`"${until}" left open ashore neither holds him nor speaks for whoever he deals with next`, () => {
  const npc = meet(0);
  const guest = h.sailor(4, 2);
  h.tick(() => talk(npc, guest));
  while (guest.line() !== until) {
    h.tick();
    if (guest.line() && guest.line() !== until) guest.continue();
  }
  guest.aboard = false;
  h.tick();
  h.tick(() => talk(npc));
  while (!h.player.line()) h.tick();
  assert.equal(h.player.line(), GREETING[0]);
  guest.aboard = true;
  guest.continue();
  assert.equal(guest.line(), undefined);
  assert.equal(h.player.line(), GREETING[0]);
  assert.equal(man.men.get(npc).crawling, false);
  assert.deepEqual(guest.items, []);
  assert.equal(man.men.get(npc).with, h.player);
  h.player.getDialogueManager().reset();
  for (let i = 0; i < 100; i++) h.tick();
  assert.notEqual(npc.gone, undefined);
});

test("Talk-to reaches 8 tiles from the deck; an encounter brings him, but not in a Barracuda Trial", () => {
  const npc = meet(5);
  const route = { npc, range: 1 };
  h.handlers.route(route);
  assert.equal(route.range, 8);
  assert.equal(talk({ getId: () => 15116 }), false, "one that isn't an encounter keeps the general handler");
  man.men.clear();
  h.sail(0.99); // the list's 98.7% to 99.9%
  assert.equal(man.men.size, 1);
  const [met] = man.men.keys();
  assert.equal(met.getId(), 15116);
  man.men.clear();
  h.inTrial(true);
  h.sail(0.99);
  assert.equal(man.men.size, 0);
});

test("with every plugin loaded, a real player's Talk-to on the real NPC starts his talk, not the dump's", async (t) => {
  const path = require("node:path");
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { Location } = require("../dist/game/model/Location");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  t.after(() => PM.emitServerShutdown({}));
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(h.player.getIndex());
  p.setUsername("oceanman");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  const { x, y, z } = h.ahead(0);
  const npc = new NPC(man.OCEAN_MAN, new Location(x, y, z));
  npc.setRegistered(true);
  p.setLocation(new Location(h.boat.deckBaseX + 4, h.boat.deckBaseY + 2, 1));
  p.setArea(BoatManager.getDeck(h.boat));
  man.men.set(npc, { left: 100, with: undefined, crawling: false });
  const event = { player: p, npc, npcId: npc.getId(), clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(event.handled, true);
  for (let i = 0; i < 3 && !p.getDialogueManager().isActive(); i++) TaskManager.process();
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), GREETING[0]);
  assert.equal(man.men.get(npc).with, p);
});

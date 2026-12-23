// Run after `yarn build`: node --test tests/sailing-castaway.test.cjs
// Castaways (Wiki: Castaway and its transcript, Ocean encounters; rsprox recording 948, rev 235): the rescue, the way on deck
// and the drop-off, against the recorded ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { beforeEach, afterEach, test } = require("node:test");

const { createHarness, seeded } = require("./helpers/sailing-encounter-harness.cjs");
const castaway = require("../plugins/skills/sailing/Castaway.Sailing");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

const [MAN, , , , , BALL, DOG] = castaway.KINDS;
const RESCUE = "npc: Oh, Saradomin's light! Rescue at last!";
const ABOARD = "Quick, climb aboard! We'll get you to solid ground.";
const THANKS = "npc: Thank you! And to think, this day could have been my last...";
const GONE = "The castaway hurries off, with a new appreciation for life.";
const HELPED = "You help the castaway climb aboard.";

let h;
let random;
beforeEach(() => {
  castaway.adrift.clear();
  castaway.passengers.clear();
  h = createHarness();
  h.level = 78;
  random = Math.random;
  Math.random = seeded(3);
});
afterEach(() => {
  Math.random = random;
  h.dispose();
});

const meet = (ahead, kind = MAN) => castaway.spawn(h.player, h.ahead(ahead), () => castaway.KINDS.indexOf(kind) / castaway.KINDS.length);
const click = (option, npc, who = h.player) => h.handlers.Castaway[option]({ player: who, npc, handled: false });
const emit = (name, event) => { for (const run of h.handlers.events[name] ?? []) run(event); };
/** From the click to the tick their second line is closed, which this returns. */
function rescued(npc, who = h.player) {
  h.tick(() => click("Rescue", npc, who));
  while (!who.line()) h.tick();
  who.continue();
  h.tick(() => who.continue());
  return h.now - 1;
}
/** A castaway aboard already. */
function carry(kind = MAN) {
  const npc = meet(2, kind);
  rescued(npc);
  for (let i = 0; i < 4; i++) h.tick();
  const aboard = castaway.passengers.get(h.boat)?.npc;
  assert.ok(aboard);
  h.log.length = 0;
  h.player.messages.length = 0;
  return aboard;
}

test("they come over a tile a tick and are aboard 3 ticks later (rsprox 235/948 t8183-8196)", () => {
  const npc = meet(3);
  assert.deepEqual(h.at("sound"), [[0, 10969]]);
  h.tick(() => click("Rescue", npc));
  while (!h.player.line()) h.tick();
  assert.equal(h.player.line(), RESCUE);
  h.player.continue();
  assert.equal(h.player.line(), ABOARD);
  const start = h.now;
  h.tick(() => h.player.continue());
  assert.equal(h.player.line(), undefined);
  for (let i = 0; i < 4; i++) h.tick();
  assert.deepEqual(npc.steps.map((tick) => tick - start), [0, 1]);
  assert.deepEqual(h.at("player"), [[start + 2, 827]]);
  assert.equal(npc.gone, start + 3);
  assert.deepEqual(h.at("experience"), [[start + 3, 390]]);
  assert.deepEqual(h.player.messages, [HELPED]);
  const { npc: aboard, kind } = castaway.passengers.get(h.boat);
  assert.equal(aboard.getId(), 15138);
  assert.equal(kind, MAN);
  assert.equal(aboard.born, start + 3);
  assert.deepEqual([aboard.getLocation().getX(), aboard.getLocation().getY()], [h.player.getLocation().getX(), h.player.getLocation().getY()]);
});

test("the seven castaways, as often as each other, with the cache's options and their own words", () => {
  const strip = (name) => String(name).replace(/<[^>]*>/g, "");
  const counts = {};
  for (let i = 0; i < 1400; i++) {
    const id = castaway.spawn(h.player, h.ahead(20)).getId();
    counts[id] = (counts[id] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(counts).map(Number), [15137, 15139, 15141, 15143, 15145, 15147, 15149]);
  assert.ok(Object.values(counts).every((count) => count > 150 && count < 250), JSON.stringify(counts));
  for (const { adrift, aboard } of castaway.KINDS) {
    assert.deepEqual([adrift, aboard].map((id) => [strip(CacheDefinitions.getNpc(id).name), CacheDefinitions.getNpc(id).actions[0]]),
      [["Castaway", "Rescue"], ["Castaway", "Talk-to"]]);
  }
  const words = {
    ball: [BALL, "npc: ...", "You bring the ball aboard.", "npc: ...", "Don't worry, friend. I can get you back to dry land."],
    dog: [DOG, "npc: Woof! Woof!", HELPED, "npc: Woof woof woof!", "There, there, buddy. We'll get you to a port!"],
    man: [MAN, RESCUE, HELPED, "npc: You've saved my life! I thought I was done for...",
      "Well, I wasn't just going to sail on by! When I get the chance, I'll drop you off at a port."],
  };
  for (const [kind, found, message, talk, answer] of Object.values(words)) {
    castaway.adrift.clear();
    castaway.passengers.clear();
    const npc = meet(2, kind);
    h.tick(() => click("Rescue", npc));
    while (!h.player.line()) h.tick();
    assert.equal(h.player.line(), found);
    h.player.continue();
    h.player.continue();
    for (let i = 0; i < 4; i++) h.tick();
    assert.equal(h.player.messages.pop(), message);
    click("Talk-to", castaway.passengers.get(h.boat).npc);
    assert.equal(h.player.line(), talk);
    h.player.continue();
    assert.equal(h.player.line(), answer);
    h.player.continue();
    assert.equal(h.player.line(), undefined);
  }
});

test("they drift for 100 ticks (235/3748 t814-914), longer only while talked to or coming over", () => {
  const alone = meet(8);
  for (let i = 0; i < 99; i++) h.tick();
  assert.equal(alone.gone, undefined);
  h.tick();
  assert.equal(alone.gone, 99);
  const npc = meet(2);
  h.tick(() => click("Rescue", npc));
  for (let i = 0; i < 150; i++) h.tick();
  assert.equal(npc.gone, undefined);
  h.player.getDialogueManager().reset(); // walks off
  h.tick();
  assert.notEqual(npc.gone, undefined);
  const last = meet(5);
  h.tick(() => click("Rescue", last));
  while (!h.player.line()) h.tick();
  castaway.adrift.get(last).left = 1;
  h.player.continue();
  h.tick(() => h.player.continue());
  for (let i = 0; i < 6; i++) h.tick();
  assert.ok(castaway.passengers.has(h.boat));
});

test("one aboard at a time: another is refused, and none is met meanwhile", () => {
  carry(BALL); // stays put, so the rolls below are the encounter's
  const npc = meet(2);
  h.tick(() => click("Rescue", npc));
  while (!h.player.messages.length) h.tick();
  assert.deepEqual(h.player.messages, ["You already have a castaway aboard."]);
  assert.equal(h.player.line(), undefined);
  assert.equal(castaway.adrift.get(npc).with, undefined, "no conversation is held up for them");
  castaway.adrift.clear();
  h.log.length = 0;
  h.sail(0.87); // the list's 84.2% to 90.2%
  assert.equal(castaway.adrift.size, 0);
  assert.deepEqual(h.at("sound"), []);
  castaway.passengers.clear();
  h.sail(0.87);
  assert.equal(castaway.adrift.size, 1);
  castaway.adrift.clear();
  h.inTrial(true);
  h.sail(0.87);
  assert.equal(castaway.adrift.size, 0);
});

test("a boat that moves off faster than they can follow leaves them adrift, and Rescue works again", () => {
  const npc = meet(5);
  rescued(npc);
  const far = h.ahead(40);
  npc.getLocation = () => new (require("../dist/game/model/Location").Location)(far.x, far.y, 0);
  for (let i = 0; i < 20; i++) h.tick();
  assert.equal(castaway.adrift.get(npc).rescuer, undefined);
  assert.equal(npc.steps.length, 12);
  assert.equal(castaway.passengers.size, 0);
});

test("two who both answer: the first takes them in", () => {
  const npc = meet(3);
  const friend = h.sailor(4, 2);
  h.tick(() => click("Rescue", npc));
  click("Rescue", npc, friend);
  while (!h.player.line() || !friend.line()) h.tick();
  for (const who of [friend, h.player, friend, h.player]) who.continue();
  for (let i = 0; i < 6; i++) h.tick();
  assert.deepEqual(friend.messages, [HELPED]);
  assert.deepEqual(h.player.messages, []);
  assert.equal(h.at("experience").length, 1);
  assert.equal(h.at("player").length, 1, "one reaches down");
});

test("a player who dies, or is put ashore with a line open, takes nobody in", () => {
  for (const leave of [(who) => { who.hitpoints = 0; }, (who) => { who.aboard = false; }]) {
    const guest = h.sailor(4, 2);
    const npc = meet(2);
    h.tick(() => click("Rescue", npc, guest));
    while (!guest.line()) h.tick();
    guest.continue();
    leave(guest);
    guest.continue();
    assert.equal(guest.line(), undefined);
    for (let i = 0; i < 5; i++) h.tick();
    assert.equal(castaway.adrift.get(npc).rescuer, undefined);
    for (const reached of [0, 1]) {
      h.log.length = 0;
      const other = h.sailor(4, 2);
      const last = meet(2);
      rescued(last, other);
      if (reached) h.tick(); // they are reaching down
      leave(other);
      for (let i = 0; i < 5; i++) h.tick();
      assert.equal(h.at("player").length, reached);
      assert.equal(last.gone, undefined);
    }
    assert.equal(castaway.passengers.size, 0);
    assert.deepEqual(h.at("experience"), []);
  }
});

test("a player who leaves the deck as they come over leaves them adrift", () => {
  const npc = meet(5);
  rescued(npc);
  h.player.aboard = false;
  for (let i = 0; i < 5; i++) h.tick();
  assert.equal(npc.gone, undefined);
  assert.equal(castaway.passengers.size, 0);
  assert.deepEqual(h.at("experience"), []);
  h.player.aboard = true;
  h.tick(() => click("Rescue", npc));
  while (!h.player.line()) h.tick();
  assert.equal(h.player.line(), RESCUE);
});

test("aboard they walk about the deck, but the ball stays put", () => {
  const deck = BoatManager.getSpec(h.boat).walkableDeck.map((tile) => `${h.boat.deckBaseX + tile.x},${h.boat.deckBaseY + tile.y}`);
  for (const [kind, walks] of [[DOG, true], [BALL, false]]) {
    castaway.passengers.clear();
    const npc = carry(kind);
    const homes = new Set();
    npc.walkTo = (x, y) => homes.add(`${x},${y}`);
    const chance = seeded(9);
    for (let i = 0; i < 300; i++) castaway.onTick(chance);
    assert.equal(homes.size > 3, walks);
    assert.ok([...homes].every((tile) => deck.includes(tile)));
  }
});

/** The port's gangplank with the real handler; `level` is Musa Point's requirement not met. */
function gangplank(t, { port = "pandemonium" } = {}) {
  const hooks = {};
  require("../plugins/skills/sailing/Gangplank.Sailing").register({
    onObjectInteraction: (name, actions) => { hooks[name] = actions; },
    setUsableFromDeck() {},
    emitCustomEvent: emit,
  });
  const ashore = [];
  t.mock.method(Sailing, "guestBoat", () => undefined);
  t.mock.method(Sailing, "boatNearDock", () => true);
  t.mock.method(Sailing, "lastPortOf", () => port);
  t.mock.method(Sailing, "disembark", (player) => {
    ashore.push(h.now);
    emit("sailing:left", { player, boat: h.boat, reason: "disembark" });
    return null;
  });
  return { ashore, disembark: (location) => hooks.Gangplank.Disembark({ player: h.player, location }) };
}
const MUSA_GANGPLANK = { x: 2961, y: 3146, z: 0 };

test("at a gangplank they go first, and the player follows 5 ticks later (235/948 t8886-8892)", (t) => {
  const port = gangplank(t);
  const npc = carry();
  let held = 0;
  const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
  const send = NpcDialogue.prototype.sendHeld;
  t.mock.method(NpcDialogue.prototype, "sendHeld", function sendHeld(player) {
    assert.equal(`npc: ${this.getText()}`, THANKS);
    held = h.now;
    return send.call(this, player);
  });
  const clicked = h.now;
  h.tick(() => port.disembark(MUSA_GANGPLANK));
  for (let i = 0; i < 8; i++) h.tick();
  assert.equal(held, clicked + 1);
  assert.equal(npc.gone, clicked + 1);
  assert.deepEqual(h.at("experience"), [[clicked + 1, 780]]);
  assert.ok(h.player.messages.includes(GONE));
  assert.deepEqual(port.ashore, [clicked + 6]);
  assert.deepEqual(h.at("closes the chat"), [[clicked + 6, 0]], "their thanks close as the player lands");
  assert.equal(castaway.passengers.size, 0);
  h.log.length = 0;
  const alone = h.now;
  h.tick(() => port.disembark(MUSA_GANGPLANK));
  for (let i = 0; i < 3; i++) h.tick();
  assert.deepEqual(port.ashore.slice(1), [alone + 1], "without one the player doesn't wait");
  assert.deepEqual(h.at("experience"), []);
});

test("while the player waits to land, other clicks do nothing, and only somebody still aboard near the dock lands", (t) => {
  const port = gangplank(t);
  carry();
  const clicked = h.now;
  for (let i = 0; i < 9; i++) {
    h.tick(i < 6 ? () => {
      port.disembark(MUSA_GANGPLANK);
      port.disembark(MUSA_GANGPLANK);
    } : undefined);
  }
  assert.deepEqual(port.ashore, [clicked + 6]);
  assert.equal(h.at("experience").length, 1);
  for (const [leave, back, line] of [
    [() => { h.player.aboard = false; }, () => { h.player.aboard = true; }],
    [() => { h.player.hitpoints = 0; }, () => { h.player.hitpoints = 99; }],
    [() => { Sailing.boatNearDock.mock.mockImplementation(() => false); }, () => { Sailing.boatNearDock.mock.mockImplementation(() => true); },
      "The boat isn't close enough for you to be able to disembark here."],
  ]) {
    port.ashore.length = 0;
    carry();
    h.tick(() => port.disembark(MUSA_GANGPLANK));
    h.tick();
    leave();
    for (let i = 0; i < 8; i++) h.tick();
    assert.deepEqual(port.ashore, []);
    assert.equal(h.player.line(), line);
    back();
    h.player.getDialogueManager().reset();
    h.tick(() => port.disembark(MUSA_GANGPLANK));
    h.tick();
    assert.equal(port.ashore.length, 1, "they can land after all");
  }
});

test("a boat that sails off, or a player who is gone, the tick after the click drops nobody off", (t) => {
  const port = gangplank(t);
  const npc = carry();
  for (const [leave, back, line] of [
    [() => { Sailing.boatNearDock.mock.mockImplementation(() => false); }, () => { Sailing.boatNearDock.mock.mockImplementation(() => true); },
      "The boat isn't close enough for you to be able to disembark here."],
    [() => { h.player.hitpoints = 0; }, () => { h.player.hitpoints = 99; }],
    [() => { h.player.aboard = false; }, () => { h.player.aboard = true; }],
  ]) {
    h.tick(() => {
      port.disembark(MUSA_GANGPLANK);
      leave();
    });
    for (let i = 0; i < 8; i++) h.tick();
    assert.equal(npc.gone, undefined);
    assert.equal(castaway.passengers.get(h.boat).npc, npc);
    assert.deepEqual(h.at("experience"), []);
    assert.deepEqual(port.ashore, []);
    assert.equal(h.player.line(), line);
    h.player.getDialogueManager().reset();
    back();
  }
  h.tick(() => port.disembark(MUSA_GANGPLANK));
  for (let i = 0; i < 8; i++) h.tick();
  assert.equal(h.at("experience").length, 1);
  assert.equal(port.ashore.length, 1);
});

test("the dog is worth 15 times the level, the ball 10", (t) => {
  const port = gangplank(t);
  for (const [kind, xp, message] of [[DOG, 1170, "The dog jumps at you, licks your face, and scampers away."],
    [BALL, 780, "The ball seems to be grateful at being returned to dry land."]]) {
    carry(kind);
    h.tick(() => port.disembark(MUSA_GANGPLANK));
    for (let i = 0; i < 8; i++) h.tick();
    assert.deepEqual(h.at("experience").map(([, amount]) => amount), [xp]);
    assert.ok(h.player.messages.includes(message));
  }
});

test("a port the player can't dock at takes the castaway, not the player (Wiki)", (t) => {
  const port = gangplank(t);
  carry();
  h.level = 1;
  h.tick(() => port.disembark(MUSA_GANGPLANK));
  for (let i = 0; i < 8; i++) h.tick();
  assert.deepEqual(h.at("experience").map(([, amount]) => amount), [10]);
  assert.equal(h.player.line(), THANKS);
  assert.deepEqual(port.ashore, []);
  h.player.continue();
  h.tick(() => port.disembark(MUSA_GANGPLANK));
  assert.match(h.player.line(), /You need a Sailing level of \d+ to disembark here\./);
});

test("leaving the boat any other way loses them", () => {
  const npc = carry();
  emit("sailing:left", { player: h.player, boat: {}, reason: "logout" });
  assert.equal(npc.gone, undefined, "another boat's");
  emit("sailing:left", { player: h.player, boat: h.boat, reason: "logout" });
  assert.notEqual(npc.gone, undefined);
  assert.equal(castaway.passengers.size, 0);
  assert.deepEqual(h.at("experience"), []);
});

test("Rescue reaches 8 tiles from the deck; one that isn't an encounter is left alone", () => {
  const route = { npc: meet(5), range: 1 };
  h.handlers.route(route);
  assert.equal(route.range, 8);
  assert.equal(click("Rescue", { getId: () => 15137 }), false);
  assert.equal(click("Talk-to", { getId: () => 15138 }), false);
});

test("with every plugin loaded, a real player rescues, talks to and loses a real castaway", async (t) => {
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { Location } = require("../dist/game/model/Location");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  t.after(() => PM.emitServerShutdown({}));
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(h.player.getIndex());
  p.setUsername("castaway");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  const { x, y, z } = h.ahead(2);
  const npc = new NPC(MAN.adrift, new Location(x, y, z));
  npc.setRegistered(true);
  p.setLocation(new Location(h.boat.deckBaseX + 4, h.boat.deckBaseY + 2, 1));
  const deck = BoatManager.getDeck(h.boat);
  deck.enter(p);
  castaway.adrift.set(npc, { kind: MAN, left: 100, with: undefined, rescuer: undefined });
  const option = (target) => {
    const event = { player: p, npc: target, npcId: target.getId(), clickType: 1, handled: false };
    PM.emitNpcInteraction(event);
    assert.equal(event.handled, true);
    for (let i = 0; i < 4 && !p.getDialogueManager().isActive(); i++) TaskManager.process();
    return p.getDialogueManager().getCurrent()?.getText?.();
  };
  assert.equal(option(npc), MAN.found);
  p.getDialogueManager().advance();
  p.getDialogueManager().advance();
  for (let i = 0; i < 5 && !castaway.passengers.has(h.boat); i++) TaskManager.process();
  const aboard = castaway.passengers.get(h.boat).npc;
  assert.equal(aboard.getId(), MAN.aboard);
  assert.equal(deck.hasMember(aboard), true);
  assert.equal(option(aboard), MAN.talk);
  p.getDialogueManager().reset();
  PM.emitCustomEvent("sailing:left", { player: p, boat: h.boat, reason: "logout" });
  assert.equal(castaway.passengers.size, 0);
  assert.equal(deck.hasMember(aboard), false);
});

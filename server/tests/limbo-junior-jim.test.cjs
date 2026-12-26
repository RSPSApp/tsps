// Run after `yarn build`: node --test tests/limbo-junior-jim.test.cjs
// Limbo: Junior Jim's own talk there and his trip to The Pandemonium by real clicks, and the island's animals where
// recordings have them (docs/npc-spawns.md, Limbo).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const spawns = require("../data/definitions/npc-spawns.json");

const LIMBO_JIM = 15238, DOCK_JIM = 14975;
const LIMBO = [2018, 2667, 0], DOCK = [3069, 2987, 0];
const SENT_TO_JIM = 24, CUP_GIVEN = 28;

before(async () => {
  h.key = "pandemonium";
  await h.setup([[2018, 2666], [3069, 2987]], { definitions: true });
  h.core.Sailing.initialize();
});
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
async function meet(t, stage, npcId = LIMBO_JIM, at = LIMBO) {
  const f = h.actor(t, { stage, at: [at[0] - 1, at[1], 0], done: [] });
  const npc = h.spawn(f, npcId, at);
  await h.talk(f, npc);
  return f;
}
async function choose(f, option) {
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.ok(h.shown(f).text.split("|").includes(option), h.shown(f).text);
  await h.choose(f, option);
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
}

test("he stands on Limbo", () => {
  const rows = spawns.filter(({ id }) => id === LIMBO_JIM);
  assert.deepEqual(rows.map(({ x, y, level }) => [x, y, level]), [LIMBO]);
  const { RegionManager, Location } = h.core;
  assert.equal(RegionManager.blocked(new Location(...LIMBO), null), false);
});

test("the duck and the three crabs reach every tile they were seen on, and the duck stays put", () => {
  const near = (id) => spawns.filter((row) => row.id === id && row.x >= 2010 && row.x <= 2040 && row.y >= 2655 && row.y <= 2680);
  const { RegionManager, Location } = h.core;
  for (const row of [...near(1553), ...near(7473)]) assert.equal(RegionManager.blocked(new Location(row.x, row.y, 0), null), false, `${row.x},${row.y}`);
  assert.deepEqual(near(7473).map(({ x, y, direction, wanderRadius }) => [x, y, direction, wanderRadius]), [[2023, 2667, 1, 0]]);
  assert.deepEqual(near(1839), []);
  // [west, south, east, north] of each crab, rsprox 229/00699, 231/911270, 235/00944 and 235/03863.
  const seen = [[2015, 2662, 2020, 2671], [2021, 2664, 2031, 2673], [2024, 2662, 2033, 2670]];
  assert.deepEqual(near(1553).map(({ x, y, wanderRadius: r }, i) => {
    const [x0, y0, x1, y1] = seen[i];
    return x - r <= x0 && y - r <= y0 && x + r >= x1 && y + r >= y1;
  }), [true, true, true]);
});

test("he takes the player to The Pandemonium, whatever their quest stage", async (t) => {
  for (const stage of [h.quest().completionValue, SENT_TO_JIM, CUP_GIVEN]) {
    const f = await meet(t, stage);
    assert.equal(h.shown(f).text, "Junior Jim! How's it going?");
    f.player.getSailing().guestHop = { world: 1, owner: "friend", boat: 3000, landed: true };
    await choose(f, "I want to get back to land.");
    assert.equal(h.core.Sailing.guestHop(f.player), undefined, "leaving for The Pandemonium ends the boat hop");
    h.ticks(f, 10);
    assert.deepEqual(place(f), DOCK, "stage " + stage);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(h.quest().getStage(f.player), stage);
  }
});

test("his menu keeps the option to get back on the boat, and his talk leaves the player there", async (t) => {
  const f = await meet(t, h.quest().completionValue);
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.deepEqual(h.shown(f).text.split("|"),
    ["What is this place?", "I want to get back on the boat.", "I want to get back to land.", "What are you doing here?"]);
  await choose(f, "What is this place?");
  h.ticks(f, 10);
  assert.deepEqual(place(f), [LIMBO[0] - 1, LIMBO[1], 0]);
});

test("getting back on the boat names the boat's world and opens the world switcher on yes", async (t) => {
  const f = await meet(t, h.quest().completionValue);
  const tabs = [];
  const sender = f.player.getPacketSender();
  const sendTab = sender.sendTab.bind(sender);
  t.mock.method(sender, "sendTab", (tab) => { tabs.push(tab); return sendTab(tab); });
  // The world the boat was on, as the guest hop remembers it (rsprox 229/00699 tick 209).
  f.player.getSailing().guestHop = { world: 7, owner: "friend", boat: 3000, landed: true };
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "I want to get back on the boat.");
  for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.ok(f.messages.some((m) => m.text === "If you wish to get back on board the boat you were on, please switch to world <col=ff0000>7</col>."),
    JSON.stringify(f.messages));
  assert.equal(h.shown(f).text, "Yes.|No.");
  assert.equal(h.shown(f).title, "Would you like to open the world switcher?");
  await h.choose(f, "Yes.");
  h.ticks(f, 3);
  assert.deepEqual(tabs, [10], "the logout tab is switched to");
  assert.ok(f.calls.some((call) => call.name === "sendSubInterface"
    && call.args[0] === ((161 << 16) | 86) && call.args[1] === 69), JSON.stringify(f.calls.filter((c) => c.name === "sendSubInterface")));
  assert.equal(h.shown(f), null, "the conversation has closed");
  // No ends without opening it.
  const other = await meet(t, h.quest().completionValue);
  const otherTabs = [];
  const otherSender = other.player.getPacketSender();
  const otherSendTab = otherSender.sendTab.bind(otherSender);
  t.mock.method(otherSender, "sendTab", (tab) => { otherTabs.push(tab); return otherSendTab(tab); });
  for (let i = 0; i < 6 && h.shown(other)?.who !== "menu"; i++) await h.continueLine(other);
  await h.choose(other, "I want to get back on the boat.");
  for (let i = 0; i < 8 && h.shown(other)?.who !== "menu"; i++) await h.continueLine(other);
  assert.ok(other.messages.some((m) => m.text.includes("please switch to world <col=ff0000>1</col>.")), JSON.stringify(other.messages));
  await h.choose(other, "No.");
  h.ticks(other, 3);
  assert.deepEqual(otherTabs, [], "No. leaves the tab alone");
  assert.equal(other.calls.some((call) => call.name === "sendSubInterface" && call.args[1] === 69), false);
});

test("old or malformed saves drop a guest hop cleanly", () => {
  const { normalizeSailingState } = require("../dist/game/content/sailing/SailingState");
  // An old save without the field loads with no hop.
  assert.equal(normalizeSailingState({ boats: [] }).guestHop, undefined);
  // Malformed hops are dropped; landed is optional and only true when saved true.
  for (const bad of [
    null, "hop", {}, { world: 0, owner: "friend", boat: 3000 }, { world: 1.5, owner: "friend", boat: 3000 },
    { world: 1, owner: "", boat: 3000 }, { world: 1, owner: "friend", boat: -1 }, { world: 1, owner: "friend", boat: "3000" },
  ]) {
    assert.equal(normalizeSailingState({ guestHop: bad }).guestHop, undefined, JSON.stringify(bad));
  }
  assert.deepEqual(normalizeSailingState({ guestHop: { world: 1, owner: "friend", boat: 3000, landed: "yes" } }).guestHop,
    { world: 1, owner: "friend", boat: 3000 });
});

test("a guest hop survives a real logout save and login, and the hop back returns to its deck", async (t) => {
  const { Sailing } = h.core;
  const { GameConstants } = require("../dist/game/GameConstants");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const channel = () => {
    const listeners = [];
    return {
      kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
      isOpen() { return this.readyState === 1; },
      send() { return true; },
      onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
      close() {
        if (this.readyState !== 1) return;
        this.readyState = 3;
        this.connected = false;
        for (const listener of listeners) listener(1006, "");
      },
      disconnect() { this.close(); },
    };
  };
  const login = (username) => {
    const save = persistence.load(username) ?? null;
    assert.ok(save, "the logout wrote a real save");
    const connection = new ClientConnection(channel());
    connection.pending = {
      username, credentialName: username, isNewLoginAccount: false, profile: "main",
      passwordHash: "x", save, loginTokens: null, reconnect: false,
    };
    connection.enterWorld(0, 0);
    const { player } = connection;
    assert.ok(player, "the login entered the world");
    player.needsPlacement = false;
    return player;
  };
  const leave = (player) => {
    player.onLogout();
    h.core.World.getPlayers().remove(player);
    player.setRegistered(false);
  };
  const owner = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  const guest = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  owner.player.setUsername("limbo-e2e-owner");
  guest.player.setUsername("limbo-e2e-guest");
  let secondLogin = null;
  try {
    Sailing.giveBoat(owner.player, "raft", "the_pandemonium");
    assert.equal(Sailing.board(owner.player, "the_pandemonium"), null);
    assert.equal(Sailing.boardAsGuest(guest.player, owner.player, "the_pandemonium", 2), null);
    const boat = Sailing.instanceAboard(owner.player);
    assert.ok(boat);
    // Hopping away reaches the server as a real logout: the saver and Sailing.onLogout run.
    guest.player.setAttribute("bot-skip-persistence", false);
    leave(guest.player);
    await persistence.flush();
    const firstSave = persistence.load("limbo-e2e-guest");
    assert.deepEqual(firstSave.sailing.guestHop, { world: 1, owner: "limbo-e2e-owner", boat: boat.entityIndex },
      "landed is only stored when true");

    // Real login loads that save and applies Sailing.onLogin: the guest lands on Limbo.
    const firstLogin = login("limbo-e2e-guest");
    assert.deepEqual(place({ player: firstLogin }), [2018, 2666, 0]);
    assert.equal(Sailing.guestHop(firstLogin)?.landed, true);
    assert.deepEqual(Sailing.guestBoat(firstLogin), undefined);

    // Hopping back on the boat's world: a real logout saves the landed hop, a real login rejoins the deck.
    leave(firstLogin);
    await persistence.flush();
    const secondSave = persistence.load("limbo-e2e-guest");
    assert.equal(secondSave.sailing.guestHop?.landed, true);
    secondLogin = login("limbo-e2e-guest");
    assert.equal(Sailing.guestHop(secondLogin), undefined);
    assert.equal(Sailing.guestBoat(secondLogin), boat);
    const at = place({ player: secondLogin });
    assert.equal(at[0], boat.deckBaseX + 3);
    assert.equal(at[1], boat.deckBaseY + 4);
    assert.ok(Sailing.guestsOf(boat).includes(secondLogin));
  } finally {
    if (secondLogin && !secondLogin.hasLeftWorld?.()) leave(secondLogin);
    await persistence.flush().catch(() => undefined);
    Sailing.onLogout(owner.player);
  }
});

test("a guest hopping worlds off another player's boat lands on Limbo, and hopping back returns to its deck", (t) => {
  const { Sailing } = h.core;
  const owner = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  const guest = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  owner.player.setUsername("limbo-owner");
  guest.player.setUsername("limbo-guest");
  try {
    Sailing.giveBoat(owner.player, "raft", "the_pandemonium");
    assert.equal(Sailing.board(owner.player, "the_pandemonium"), null);
    assert.equal(Sailing.boardAsGuest(guest.player, owner.player, "the_pandemonium", 2), null);
    const boat = Sailing.instanceAboard(owner.player);
    assert.ok(boat);
    // Hopping away reaches the server as a logout: the guest lands on Limbo.
    Sailing.onLogout(guest.player);
    assert.deepEqual(place(guest), [2018, 2666, 0]);
    assert.equal(Sailing.guestBoat(guest.player), undefined);
    assert.deepEqual(Sailing.guestHop(guest.player), { world: 1, owner: "limbo-owner", boat: boat.entityIndex, landed: false });
    Sailing.onLogin(guest.player);
    assert.deepEqual(place(guest), [2018, 2666, 0]);
    assert.equal(Sailing.guestHop(guest.player)?.landed, true);
    // Hopping back on the boat's world: its owner is still aboard, so the guest returns to the deck.
    Sailing.onLogout(guest.player);
    assert.equal(Sailing.guestHop(guest.player)?.landed, true);
    Sailing.onLogin(guest.player);
    assert.equal(Sailing.guestHop(guest.player), undefined);
    assert.equal(Sailing.guestBoat(guest.player), boat);
    const at = place(guest);
    assert.equal(at[0], boat.deckBaseX + 3);
    assert.equal(at[1], boat.deckBaseY + 4);
    assert.deepEqual(Sailing.guestsOf(boat), [guest.player]);
  } finally {
    Sailing.onLogout(guest.player);
    Sailing.onLogout(owner.player);
  }
});

test("a guest whose boat is gone stays on Limbo after hopping back", (t) => {
  const { Sailing } = h.core;
  const owner = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  const guest = h.actor(t, { stage: h.quest().completionValue, at: [3069, 2987, 0], done: [] });
  owner.player.setUsername("limbo-gone-owner");
  guest.player.setUsername("limbo-gone-guest");
  try {
    Sailing.giveBoat(owner.player, "raft", "the_pandemonium");
    assert.equal(Sailing.board(owner.player, "the_pandemonium"), null);
    assert.equal(Sailing.boardAsGuest(guest.player, owner.player, "the_pandemonium", 2), null);
    Sailing.onLogout(guest.player);
    Sailing.onLogin(guest.player);
    assert.deepEqual(place(guest), [2018, 2666, 0]);
    // The owner logs out, taking the boat with them, before the guest hops back.
    Sailing.onLogout(owner.player);
    Sailing.onLogout(guest.player);
    Sailing.onLogin(guest.player);
    assert.deepEqual(place(guest), [2018, 2666, 0]);
    assert.equal(Sailing.guestBoat(guest.player), undefined);
    assert.equal(Sailing.guestHop(guest.player)?.landed, true);
  } finally {
    Sailing.onLogout(guest.player);
    Sailing.onLogout(owner.player);
  }
});

test("on the docks he is the shipwright, as before", async (t) => {
  const f = await meet(t, h.quest().completionValue, DOCK_JIM, [3058, 2979, 0]);
  assert.equal(h.shown(f).text, "Alright, mate. What do you need?");
});

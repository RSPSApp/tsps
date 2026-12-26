// Run after `yarn build`: node --test tests/dt2-talks-open-again.test.cjs
// Desert Treasure II, the finale: a talk that Escape or a click closes doesn't leave the player with nobody to talk to. In a cutscene (Asgarnia
// Smith's betrayal, the horn room, Sliske's last words) nothing closes it; Hazeel and Azzanadra, who talk once the player has their own
// clicks back, go on when they are talked to. And Kasonde behind the temple's doors, whose talk something other than a click has closed.
// Clicks are packets through the harness's client and every tick is the whole World.process, on the real map and with every plugin loaded.
// A new login is one: the client's logout, the whole save written to the test's own store, and the login that reads it from there.
// Supplied, not played: the account, its quest progress and where it stands, and the last wight's hitpoints.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

const CHAPTERS = 7, FINALE = 11, COMPLETE = 12;
const OUTSIDE = [3510, 2971, 0], VAULT_DOOR = [46743, 3511, 2970], VAULT_STEPS = [48797, 3167, 6429], STATIC_VAULT = [3165, 6431, 1], STATIC_ROOM = [3296, 6442, 0];
const HAZEEL = 12406, AZZANADRA = 12407;
const dt2 = (name) => `desert-treasure-ii:${name}`;

let I;
before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[3510, 2971], [3168, 6431], [3296, 6442], [3936, 9630], [1174, 3427], [1183, 9812], [1183, 9840]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Whole server ticks, the client's queued packets first. */
function world(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
  }
}
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  world(f);
}
function until(f, test, limit, what) {
  for (let i = 0; i < limit && !test(); i++) world(f);
  assert.ok(test(), `${what} (within ${limit} ticks)`);
}
function login(t, tile, values, { stage = CHAPTERS, items = [] } = {}) {
  const attributes = Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));
  const f = h.actor(t, { stage, at: tile, done: [], items: [I.LOBSTER, ...items], attributes });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  world(f, 2);
  return f;
}
/** Logs the player out and in again from the save on disk. */
async function relog(t, { player }) {
  const { World } = h.core, name = player.getUsername(), store = GameConstants.PLAYER_PERSISTENCE;
  player.setAttribute("bot-skip-persistence", null); // the harness keeps its players out of the store
  player.requestLogout();
  for (let i = 0; i < 20 && World.getPlayerByName(name); i++) World.process();
  assert.ok(!World.getPlayerByName(name), "logged out");
  await store.flush();
  const save = store.load(name);
  assert.ok(save, "saved");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {} };
  const connection = new ClientConnection(channel);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: false, profile: "main", passwordHash: "x", save, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const f = { t, player: connection.player, connection, tick: 0, said: [], calls: [], messages: [] };
  t.after(() => World.removeNow(f.player));
  assert.notEqual(f.player, player);
  f.player.needsPlacement = false;
  world(f, 3);
  return f;
}
const quest = (f, key) => f.player.getAttribute(dt2(key));
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const amount = (f, item) => f.player.getInventory().getAmount(I[item]);
const said = (f) => h.shown(f)?.text ?? null;
const clickObject = (f, [id, x, y]) => send(f, { type: "object_option", id, x, y, clickType: 1 });
const actors = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getOwner() === f.player && npc.isRegistered());
async function talkTo(f, npc) {
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 12 && !h.shown(f); i++) world(f);
  return said(f);
}
/** Clicks through the talk until `done`; a wait of its own is a tick to wait. */
async function hearsOut(f, done, what) {
  for (let i = 0; i < 200 && !done(); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|").at(-1));
    else if (line?.text) await h.continueLine(f);
    world(f);
  }
  assert.ok(done(), what);
}

/** What closes a talk: Escape, a click on the ground, and one on something in the pack. */
const CLICKS = {
  "Escape": () => ({ type: "interface_close" }),
  "a step away": (f) => ({ type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0, run: false }),
  "a click on the pack": (f) => ({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, opId: 2, slot: f.player.getInventory().getSlotForItemId(I.LOBSTER), itemId: I.LOBSTER, option: "Eat" }),
};
/** None of them closes the talk, moves the player or uses anything. */
async function staysUp(f, what) {
  const line = said(f), tile = at(f), food = amount(f, "LOBSTER");
  assert.ok(line, `${what}: a line`);
  for (const [name, click] of Object.entries(CLICKS)) {
    await send(f, click(f));
    world(f, 2);
    assert.deepEqual([said(f), at(f), amount(f, "LOBSTER")], [line, tile, food], `${what}, ${name}`);
  }
}

const BLIMEY = "Blimey, kid. You don't half take your time, do you? That treasure of ours won't uncover itself!";
async function betrayal(t, stray = false) {
  const f = login(t, OUTSIDE, { "smith-intro": true, "medallions-placed": 7, "medallions-found": 15, "final-figure-defeated": true }, { items: [I.PERSERIYAS_MEDALLION] });
  await clickObject(f, VAULT_DOOR);
  if (stray) {
    until(f, () => f.player.getPrivateArea(), 8, "the vault");
    const landed = at(f);
    await send(f, CLICKS["a step away"](f));
    world(f, 2);
    assert.deepEqual(at(f), landed, "a step before he talks");
  }
  until(f, () => said(f), 14, "he talks");
  assert.equal(said(f), BLIMEY);
  return f;
}
test("nothing closes Asgarnia Smith's talk before his smoke bomb, or walks the player off", async (t) => {
  const f = await betrayal(t, true);
  await staysUp(f, "his first line");
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  await staysUp(f, "his fifth");
  await hearsOut(f, () => h.shown(f) === null && !f.player.getDialogueManager().isActive(), "his smoke bomb");
  const vault = at(f);
  await send(f, CLICKS["a step away"](f));
  world(f, 2);
  assert.deepEqual(at(f), vault, "a step in the smoke");
  until(f, () => h.stage(f) === FINALE, 16, "the medallion is his");
  until(f, () => at(f).join() === STATIC_VAULT.join(), 12, "the bomb takes them along");
  assert.equal(amount(f, "PERSERIYAS_MEDALLION"), 0);
  world(f, 8);
  await send(f, CLICKS["a step away"](f));
  world(f, 2);
  assert.notDeepEqual(at(f), STATIC_VAULT, "they walk again");
});

async function hornRoom(t, stray = false) {
  const f = login(t, OUTSIDE, { "smith-intro": true, "medallions-placed": 15 }, { stage: FINALE });
  f.player.moveTo(new h.core.Location(3166, 6430, 1));
  world(f);
  await clickObject(f, VAULT_STEPS);
  if (stray) {
    until(f, () => f.player.getPrivateArea(), 8, "the horn room");
    world(f, 6);
    await send(f, { type: "move", worldX: at(f)[0] + 3, worldY: at(f)[1], modifierFlags: 0, run: false });
  }
  until(f, () => said(f), 30, "they talk at the horn");
  return f;
}
const inRoom = (f) => { const area = f.player.getPrivateArea(), [x, y] = at(f); return [x - area.getBaseX(), y - area.getBaseY()]; };
test("nothing closes the talk at the horn, which goes on to the wights, or walks the player off", async (t) => {
  const undisturbed = await hornRoom(t), f = await hornRoom(t, true);
  assert.deepEqual(inRoom(f), inRoom(undisturbed), "a click on the way to the horn");
  await staysUp(f, "the player's line");
  for (let i = 0; i < 12; i++) await h.continueLine(f);
  await staysUp(f, "further on");
  await hearsOut(f, () => quest(f, "final-wights-started") === true, "the wights");
  world(f, 2);
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "A message.")));
  assert.equal(f.player.getDialogueManager().isActive(), true);
  await f.connection.dispatch([CLICKS["Escape"]()]);
  f.connection.processTurnPackets(); // without the rest of the tick, on which a wight's hit may close it
  assert.equal(f.player.getDialogueManager().isActive(), false, "in the fight Escape closes a message");
});

/** The horn room again with its reveal seen: straight to the wights, of whom the one that comes falls as the last. */
async function sliskeWins(t) {
  const f = login(t, OUTSIDE, { "smith-intro": true, "medallions-placed": 15, "final-cutscene-started": true, "final-horn-revealed": true }, { stage: FINALE });
  f.player.moveTo(new h.core.Location(3166, 6430, 1));
  world(f);
  await clickObject(f, VAULT_STEPS);
  world(f, 3);
  f.player.setAttribute(dt2("final-wight-index"), 3);
  const wight = [...h.core.World.getNpcs()].find((npc) => npc?.__dt2FinalWight === 0 && npc.getOwner() === f.player);
  assert.ok(wight, "a wight");
  wight.__dt2FinalWight = 3; // the first dodges what it can see coming
  h.core.CombatFactory.addPendingHit(new h.core.PendingHit(f.player, wight, h.core.CombatFactory.RANGED_COMBAT, { damage: wight.getHitpoints(), delay: 0, rollAccuracy: false, experience: false }));
  until(f, () => quest(f, "final-wights-complete") === true, 12, "the last wight falls");
  until(f, () => said(f), 8, "Sliske talks");
  assert.ok(said(f).startsWith("You fought well,"), said(f));
  return f;
}
test("nothing closes Sliske's last words, nor what comes between them and the static room", async (t) => {
  const f = await sliskeWins(t);
  await staysUp(f, "his first line");
  await h.continueLine(f);
  await h.continueLine(f);
  for (const [name, click] of Object.entries(CLICKS)) {
    assert.equal(said(f) || null, null, "he is leaving");
    await send(f, click(f));
    world(f);
    assert.ok(f.player.getDialogueManager().isActive(), `${name} while he leaves`);
  }
  until(f, () => said(f), 16, "the next line");
  assert.equal(said(f), "We have failed.");
  await hearsOut(f, () => at(f).join() === STATIC_ROOM.join(), "the static room");
});

const LEASH = "It seems your pet has broken free of his leash, Azzanadra.", APOLOGY = "Well, adventurer, it seems I owe you an apology.";
async function staticRoom(t) {
  const f = await sliskeWins(t);
  await hearsOut(f, () => said(f) === LEASH, "Hazeel talks in the static room");
  assert.deepEqual([at(f), quest(f, "final-aftermath-progress")], [STATIC_ROOM, 112]);
  assert.deepEqual([actors(f, HAZEEL).length, actors(f, AZZANADRA).length], [1, 1]);
  return f;
}
for (const name of ["Escape", "a step away"]) {
  test(`Hazeel and Azzanadra go on when they are talked to after ${name}`, async (t) => {
    const f = await staticRoom(t);
    for (const id of [HAZEEL, AZZANADRA]) {
      await h.continueLine(f);
      await send(f, CLICKS[name](f));
      world(f, 2);
      assert.equal(h.shown(f), null, "the talk is closed");
      assert.equal(await talkTo(f, actors(f, id)[0]), LEASH, `${id} goes on`);
    }
    await hearsOut(f, () => said(f) === APOLOGY, "Azzanadra's apology");
    for (let i = 0; i < 3; i++) await h.continueLine(f);
    await send(f, CLICKS[name](f));
    until(f, () => actors(f, HAZEEL).length === 0, 4, "Hazeel is gone");
    assert.equal(h.shown(f), null, "the talk is closed");
    assert.equal(await talkTo(f, actors(f, AZZANADRA)[0]), APOLOGY, "from his apology on");
    await hearsOut(f, () => h.stage(f) === COMPLETE, "the quest is done");
    assert.equal(amount(f, "ANCIENT_LAMP"), 3, "its reward, once");
    until(f, () => actors(f, AZZANADRA).length === 0, 4, "Azzanadra is gone");
  });
}

for (const way of ["is moved out", "logs out"]) {
  test(`Hazeel and Azzanadra leave the static room with a player who ${way}, and the next visit has one of each and one reward`, async (t) => {
    let f = await staticRoom(t);
    if (way === "logs out") {
      await send(f, CLICKS["Escape"]());
      const left = f;
      f = await relog(t, f);
      assert.deepEqual([actors(left, HAZEEL).length, actors(left, AZZANADRA).length], [0, 0], "gone with them");
      assert.deepEqual([at(f), h.stage(f), quest(f, "final-aftermath-progress")], [OUTSIDE, FINALE, 112]);
    } else {
      f.player.moveTo(new h.core.Location(...OUTSIDE));
      world(f, 3);
      assert.deepEqual([actors(f, HAZEEL).length, actors(f, AZZANADRA).length], [0, 0], "gone with them");
    }
    await clickObject(f, VAULT_DOOR);
    world(f, 8);
    await talkTo(f, quest(f, "vault-smith"));
    await hearsOut(f, () => said(f) === LEASH, "the static room again");
    assert.deepEqual([actors(f, HAZEEL).length, actors(f, AZZANADRA).length], [1, 1], "one of each");
    await hearsOut(f, () => h.stage(f) === COMPLETE, "the quest is done");
    assert.equal(amount(f, "ANCIENT_LAMP"), 3, "its reward, once");
  });
}

// ---------------------------------------------------------------- the Stranglewood's temple, with its key
const TEMPLE_ENTRY = [48723, 1174, 3428], KASONDE = { freed: 12258, scene: 12260, fight: 12262 }, CUTSCENE = 542, MINIMAP = 6719;
async function kasondeArgues(t) {
  const f = login(t, [1174, 3427, 0], { "vardorvis-progress": 18 }, { items: [I.TEMPLE_KEY_3] });
  await clickObject(f, TEMPLE_ENTRY);
  until(f, () => actors(f, KASONDE.freed).length === 1, 20, "Kasonde by the doors");
  world(f, 4);
  await backToTheArgument(f);
  return f;
}
async function backToTheArgument(f) {
  await talkTo(f, actors(f, KASONDE.freed)[0]);
  await hearsOut(f, () => actors(f, KASONDE.scene).length === 1 && said(f), "he comes out through the doors and talks");
}
test("Kasonde stands by the temple's doors again once something has closed his talk, and tells it anew", async (t) => {
  const f = await kasondeArgues(t), first = said(f), varbit = (id) => f.player.getPacketSender().getVarbit(id) ?? 0;
  await staysUp(f, "no click closes it");
  await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  world(f, 3);
  assert.deepEqual([actors(f, KASONDE.scene).length, actors(f, KASONDE.freed).length, varbit(CUTSCENE), varbit(MINIMAP)], [0, 1, 0, 0], "the cutscene lets go");
  assert.equal(h.shown(f), null);
  await fights(f, first);
});
test("Kasonde argues and fights after a new login, for a player who logged out in his talk", async (t) => {
  const inTalk = await kasondeArgues(t), first = said(inTalk);
  await h.continueLine(inTalk);
  const f = await relog(t, inTalk);
  assert.deepEqual([at(f).slice(0, 2), quest(f, "vardorvis-progress"), quest(f, "temple-key-given")], [[1174, 3427], 18, true]);
  await clickObject(f, TEMPLE_ENTRY);
  until(f, () => actors(f, KASONDE.freed).length === 1, 20, "Kasonde by the doors");
  world(f, 4);
  await fights(f, first);
});
async function fights(f, first) {
  const varbit = (id) => f.player.getPacketSender().getVarbit(id) ?? 0;
  await backToTheArgument(f);
  assert.equal(said(f), first, "from its first line");
  await hearsOut(f, () => actors(f, KASONDE.fight).length === 1, "the fight");
  world(f, 4);
  assert.deepEqual([quest(f, "vardorvis-progress"), actors(f, KASONDE.fight).length, actors(f, KASONDE.scene).length, actors(f, KASONDE.freed).length], [19, 1, 0, 0]);
  assert.deepEqual([varbit(CUTSCENE), varbit(MINIMAP), amount(f, "TEMPLE_KEY_3")], [0, 0, 0]);
}

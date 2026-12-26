// Run after `yarn build`: node --test tests/blood-moon-ways-back.test.cjs
//
// The Blood Moon Rises: a logout, a death, a teleport or a "not yet" must leave a way on. Real quest plugin, player,
// cache and map, real clicks and logins; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const FIGHT = "the-blood-moon-rises:gathering-fight";
const CELLAR = [3490, 9631, 0], GRAVEYARD = [3731, 3220, 0];
const IVAN = 15850, VELIAF = 15873, SUGADINTI = 15955;
/** The Veliaf who waits on in the cellar once the others are in the castle, and those two there. */
const VELIAF_LATER = 15880, CASTLE_IVAN = 15852, CASTLE_SUGADINTI = 15957;
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const varbit = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 15464).at(-1)?.args[1];
const own = (f, id) => { let found = null; for (const n of h.core.World.getNpcs()) if (n?.getId?.() === id && n.getOwner?.() === f.player && n.isRegistered()) found = n; return found; };
const seen = (f, id) => own(f, id)?.getCurrentDefinition(f.player)?.getName?.() ?? null;
const login = (f) => {
  const event = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogout(event);
  f.player.getPacketSender().sendInterfaceRemoval(); // a new login has no talk open
  h.PM.emitPlayerLogin(event);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
};
const boss = (f) => f.player.getAttribute(FIGHT)?.boss ?? null;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3490, 9631], [3570, 3351], [3731, 3220], [3505, 9857], [3222, 3218], [2846, 7391]], { definitions: true });
});
after(() => h.teardown());

const gathering = (t, native, tile = CELLAR) => {
  const f = h.actor(t, { at: tile, stage: 96, attributes: { [`${Q}wyrd-defeated`]: true, ...(native ? { [`${Q}final-native-stage`]: native } : {}) } });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 2);
  return f;
};

test("the party waits in the cellar after \"I'll be back shortly.\", and Sugadinti asks again", async (t) => {
  const f = gathering(t);
  assert.equal(varbit(f), 150);
  assert.deepEqual([IVAN, VELIAF, SUGADINTI].map((id) => seen(f, id)), ["Ivan Strom", "Veliaf Hurtz", "Sugadinti Vitur"]);
  const name = f.player.getUsername();
  assert.deepEqual(await h.converse(f, () => h.talk(f, own(f, IVAN))),
    [`Ivan Strom: Well, no point wasting time I suppose. Let's finish this, ${name}.`]);
  assert.deepEqual(await h.converse(f, () => h.talk(f, own(f, VELIAF))),
    ["Veliaf Hurtz: Go on, get going, before I go changing my mind about all this."]);
  const ask = "Sugadinti Vitur: Yes... Make sure you are well prepared, my child, then let me know when you are ready to depart.";
  const later = await h.converse(f, () => h.talk(f, own(f, SUGADINTI)), ["I'll be back shortly."]);
  assert.equal(later[0], ask);
  assert.equal(later.at(-1), "Sugadinti Vitur: Do not take too long, my child.");
  login(f);
  assert.equal(seen(f, SUGADINTI), "Sugadinti Vitur", "after a login as well");
  await h.talk(f, own(f, SUGADINTI));
  await h.continueLine(f);
  await h.choose(f, "I'm ready.");
  for (let i = 0; i < 80 && !boss(f); i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.ok(boss(f), "and the gathering begins");
  assert.equal(varbit(f), 154);
});

test("a logout on the way to the gathering leaves Sugadinti to ask again", async (t) => {
  const f = gathering(t, 152, [3570, 3351, 0]);
  login(f);
  assert.equal(at(f), CELLAR.join());
  assert.equal(varbit(f), 152);
  assert.equal(seen(f, SUGADINTI), "Sugadinti Vitur");
  await h.talk(f, own(f, SUGADINTI));
  await h.continueLine(f);
  await h.choose(f, "I'm ready.");
  for (let i = 0; i < 80 && !boss(f); i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.ok(boss(f));
});

/** In the fight, with Veliaf's question answered. */
async function fighting(t) {
  const f = gathering(t, 154);
  await h.talk(f, own(f, VELIAF));
  assert.equal(h.shown(f)?.title, "Return to Castle Drakan?");
  await h.choose(f, "I'll go now.");
  assert.equal(at(f), "3570,3351,0");
  assert.ok(boss(f)?.isRegistered(), "a new fight");
  return f;
}

test("a death, a logout or a teleport out of the gathering fight leads back through Veliaf (Wiki)", async (t) => {
  const { Item, ItemIdentifiers: I, Location } = h.core;
  const ways = {
    death(f) {
      f.player.getInventory().add(new Item(I.SHARK, 3), false);
      f.player.setHitpoints(0);
      f.player.appendDeath();
      h.ticks(f, 8);
      assert.equal(f.player.getInventory().getAmount(I.SHARK), 3, "the items are kept, as in the quest's other fights");
    },
    logout: login,
    teleport(f) {
      f.player.moveTo(new Location(3222, 3218, 0));
      h.PM.emitCustomEvent("teleport:landed", { player: f.player });
      assert.equal(f.player.getAttribute(FIGHT), null, "the fight stops");
      f.player.moveTo(new Location(...CELLAR));
      h.ticks(f, 1);
    },
  };
  for (const [name, leave] of Object.entries(ways)) {
    const f = await fighting(t);
    const first = boss(f);
    leave(f);
    assert.equal(at(f), CELLAR.join(), name);
    assert.equal(varbit(f), 154, name);
    assert.equal(first.isRegistered(), false, `${name}: the old Lowerniel is gone`);
    assert.deepEqual([IVAN, VELIAF, SUGADINTI].map((id) => seen(f, id)), [null, "Veliaf Hurtz", null], `${name}: only Veliaf stayed`);
    await h.talk(f, own(f, VELIAF));
    await h.choose(f, "I'll go now.");
    assert.ok(boss(f)?.isRegistered(), `${name}: and the fight is on again`);
  }
});

test("only the party in the cellar has these talks, not another Ivan or Veliaf", async (t) => {
  for (const [native, id, name] of [[150, 9630, "Ivan Strom"], [154, 9620, "Veliaf Hurtz"]]) {
    const f = gathering(t, native, [3222, 3218, 0]);
    const other = h.spawn(f, id, [3222, 3219, 0]);
    assert.equal(other.getCurrentDefinition(f.player)?.getName?.(), name);
    await h.talk(f, other);
    const said = JSON.stringify(h.shown(f) ?? "");
    assert.doesNotMatch(said, /Let's finish this|Return to Castle Drakan/, `${name} at ${native}`);
  }
});

test("the talk after the gathering fight can be taken up again, there and through Veliaf", async (t) => {
  const f = await fighting(t);
  h.PM.emitNpcBeforeDeath({ npc: boss(f), killer: f.player });
  assert.equal(varbit(f), 156, "Safalaan ends the fight");
  assert.match(h.shown(f)?.text ?? "", /What are you doing\?/);
  login(f);
  assert.equal(at(f), CELLAR.join());
  assert.equal(varbit(f), 156);
  await h.talk(f, own(f, VELIAF));
  await h.choose(f, "I'll go now.");
  assert.match(h.shown(f)?.text ?? "", /What are you doing\?/);
  await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval(); // what a walk click does; nobody stands here to ask
  assert.equal(h.shown(f), null);
  h.PM.emitPlayerProcess({ player: f.player });
  h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /What are you doing\?/, "it opens again by itself");
  for (let i = 0; i < 80 && varbit(f) !== 158; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.equal(varbit(f), 158, "the talk ends in the castle");
  assert.equal(at(f), "2846,7391,0");
  assert.deepEqual([IVAN, VELIAF, SUGADINTI].map((id) => seen(f, id)), [null, null, null]);
  assert.equal(seen(f, VELIAF_LATER), "Veliaf Hurtz", "only Veliaf is left in the cellar");
});

test("a player who leaves the castle after the gathering is taken back by Veliaf, at each step", async (t) => {
  for (const native of [158, 160, 162]) {
    const f = gathering(t, native, [2846, 7391, 0]);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.PM.emitCustomEvent("teleport:landed", { player: f.player });
    h.ticks(f, 1);
    for (const when of ["after the teleport", "after a login"]) {
      if (when === "after a login") login(f);
      assert.equal(varbit(f), native, when);
      assert.equal(seen(f, VELIAF_LATER), "Veliaf Hurtz", `${native}: he is there ${when}`);
    }
    assert.equal(at(f), "3222,3218,0", "the login moves nobody");
    f.player.moveTo(new h.core.Location(...CELLAR));
    h.ticks(f, 1);
    await h.talk(f, own(f, VELIAF_LATER));
    assert.equal(h.shown(f)?.title, "Return to Castle Drakan?");
    const beside = at(f);
    await h.choose(f, "I need more time to prepare.");
    assert.equal(at(f), beside, "a refusal moves nobody");
    await h.talk(f, own(f, VELIAF_LATER));
    await h.choose(f, "I'll go now.");
    assert.equal(at(f), "2846,7391,0", String(native));
    assert.equal(varbit(f), native);
    assert.equal(boss(f), null, "and there is no second fight");
    const [id, name] = native === 158 ? [CASTLE_IVAN, "Ivan Strom"] : [CASTLE_SUGADINTI, "Sugadinti Vitur"];
    assert.equal(seen(f, id), name, String(native));
    await h.converse(f, () => h.talk(f, own(f, id)));
    assert.equal(h.stage(f), 100, `${native}: the quest goes on`);
    assert.equal(at(f), "3700,3185,0");
    assert.equal(own(f, VELIAF_LATER), null, "and nobody is left in the cellar");
  }
});

test("a logout during the talk after Lowerniel's death ends the quest all the same", async (t) => {
  for (const [name, attributes] of [
    ["his body", { [`${Q}final-native-stage`]: 172 }],
    ["the graveyard", { [`${Q}final-native-stage`]: 174, [`${Q}drakan-defeated`]: true }],
    ["the coast", { [`${Q}final-native-stage`]: 176, [`${Q}drakan-defeated`]: true }],
  ]) {
    const f = h.actor(t, { at: GRAVEYARD, stage: 100, items: [h.core.ItemIdentifiers.SUNSPEAR],
      attributes: { [`${Q}drakan-death-confirmed`]: true, [`${Q}final-portal-used`]: true, ...attributes } });
    login(f);
    for (let i = 0; i < 120 && h.stage(f) !== 110; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
    assert.equal(h.stage(f), 110, name);
    if (name === "the graveyard") {
      assert.ok(f.said.some((s) => /We either let/.test(s.text)), "the graveyard's talk starts over");
      assert.ok(!f.said.some((s) => /last breath/.test(s.text)), "and not his death");
    }
  }
});

test("the talk after Lowerniel's death opens again whenever something closes it", async (t) => {
  const f = h.actor(t, { at: GRAVEYARD, stage: 100, items: [h.core.ItemIdentifiers.SUNSPEAR],
    attributes: { [`${Q}drakan-death-confirmed`]: true, [`${Q}final-portal-used`]: true, [`${Q}final-native-stage`]: 172 } });
  const cast = () => [...h.core.World.getNpcs()].filter((n) => n?.getOwner?.() === f.player && n.isRegistered() &&
    ["3706,3211", "3708,3211"].includes(`${n.getLocation().getX()},${n.getLocation().getY()}`)).length;
  login(f);
  const first = h.shown(f).text;
  assert.equal(cast(), 2, "Efaritay and the Wyrd");
  for (const line of [first, "Please... Kill me!", "Are you sure?"]) {
    for (let i = 0; i < 40 && h.shown(f)?.text !== line; i++) await h.continueLine(f);
    assert.equal(h.shown(f)?.text, line);
    f.player.getPacketSender().sendInterfaceRemoval(); // what eating does
    assert.equal(h.shown(f), null);
    h.PM.emitPlayerProcess({ player: f.player });
    h.tick(f);
    assert.equal(h.shown(f)?.text, first, `closed at "${line}"`);
    assert.equal(cast(), 2, "the two are not doubled");
  }
  for (let i = 0; i < 60 && h.stage(f) !== 110; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.equal(h.stage(f), 110);
});

test("the cave beside the hideout leads back to the refinery at every step", async (t) => {
  const progress = "the-blood-moon-rises:refinery-progress";
  for (const phase of ["mined", "tunnel", "fight", "cleared", "freed", "escaped"]) {
    const f = h.actor(t, { at: [3506, 9860, 0], stage: 30, attributes: { [progress]: { started: true, phase, killed: [] } } });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    f.player.moveTo(new h.core.Location(3506, 9860, 0));
    h.ticks(f, 1);
    const cave = h.core.MapObjects.getObjectsAt(new h.core.Location(3505, 9857, 0), null)
      .find((o) => h.core.ObjectDefinition.forPlayer(o.getId(), f.player)?.getName?.() === "Cave entrance");
    assert.ok(cave, `${phase}: the entrance is there`);
    await h.dispatch(f, { type: "object_option", id: cave.getId(), x: 3505, y: 9857, clickType: 1 });
    h.ticks(f, 6);
    assert.equal(f.player.getAttribute(progress).phase, phase === "mined" ? "tunnel" : phase);
    // rsprox 4288: the way through the tomb lands at the south end of the castle's mines.
    assert.equal(at(f), "3093,7453,2", phase);
  }
});

test("the mines' tunnel is entered from the floor the way in lands on, and a logout in the room comes back beside it", async (t) => {
  const progress = "the-blood-moon-rises:refinery-progress";
  const f = h.actor(t, { at: [3093, 7453, 2], stage: 30, attributes: { [progress]: { started: true, phase: "tunnel", killed: [] } } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 1);
  await h.dispatch(f, { type: "object_option", id: 61197, x: 3117, y: 7472, clickType: 1 });
  h.ticks(f, 40);
  assert.equal(f.player.getAttribute(progress).phase, "fight", "walked up and went in");
  const area = f.player.getPrivateArea();
  assert.ok(area, "in the processing room");
  // rsprox 4273: the room's tunnel leads to (3116, 7473), the floor in front of the mines' tunnel, not into the tunnel itself.
  area.postLeave(f.player, true);
  assert.equal(at(f), "3116,7473,2");
});

test("the processing room's own tunnel leads out to the mines, and in again, in the fight and after it", async (t) => {
  const progress = "the-blood-moon-rises:refinery-progress";
  for (const phase of ["fight", "cleared", "freed", "escaped"]) {
    const f = h.actor(t, { at: [3116, 7473, 2], stage: 30, attributes: { [progress]: { started: true, phase, killed: [0, 1] } } });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 1);
    const enter = async () => {
      await h.dispatch(f, { type: "object_option", id: 61197, x: 3117, y: 7472, clickType: 1 });
      h.ticks(f, 10);
      assert.ok(f.player.getPrivateArea(), `${phase}: in the room`);
    };
    await enter();
    const room = f.player.getPrivateArea();
    const here = f.player.getLocation();
    // The room's landing is 3169,7456 on the map, one tile east of the tunnel.
    await h.dispatch(f, { type: "object_option", id: 61201, x: here.getX() - 1, y: here.getY(), clickType: 1 });
    // The fade overlay, then the move two ticks on (4273: 1286 and 1288, at the tunnel on 1284). `dispatch` handles the click
    // at once, a tick before a full world tick does, so the recorded 2 and 4 are 1 and 3 here.
    const clicked = f.tick, calls = f.calls.length;
    let moved = null;
    for (let i = 0; i < 12; i++) {
      h.tick(f);
      if (moved === null && at(f) === "3116,7473,2") moved = f.tick - clicked;
    }
    const faded = f.calls.slice(calls).find((c) => c.name === "sendSubInterface" && c.args[1] === 174)?.tick - clicked;
    assert.deepEqual([faded, moved], [1, 3], `${phase}: the fade, then the move`);
    assert.equal(at(f), "3116,7473,2", phase);
    assert.notEqual(f.player.getPrivateArea(), room, `${phase}: out of the room`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.deepEqual([f.player.getAttribute(progress).phase, f.player.getAttribute(progress).killed], [phase, [0, 1]], "the quest stands where it stood");
    await enter();
  }
});

async function chooseTombRoute(t, answer) {
  const TEMPLE = [3415, 3488, 1];
  const story = `${Q}slepe-story`, progress = "the-blood-moon-rises:refinery-progress";
  const f = h.actor(t, { at: TEMPLE, stage: 30, attributes: { [story]: { manorComplete: true, journalGiven: true, journalRead: true,
    monksRequested: true, monksBattleStarted: true, monksCleared: true, upstairsTalked: true, booksPlaced: true, writingsGiven: true, writingsRead: true } } });
  h.PM.emitPlayerProcess({ player: f.player });
  h.ticks(f, 2);
  const ivan = own(f, h.core.NpcIdentifiers.IVAN_STROM_4);
  assert.ok(ivan, "Ivan is upstairs");
  assert.equal(varbit(f), 44);
  await h.talk(f, ivan);
  const greeting = "Veliaf! You've...";
  for (let i = 0; i < 80 && h.shown(f)?.text !== greeting; i++) {
    assert.equal(varbit(f), 44);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, greeting);
  assert.equal(varbit(f), 46);
  await h.converse(f, () => h.continueLine(f));
  assert.equal(varbit(f), 46, "still in the mausoleum when asked how to travel");
  assert.ok(!f.player.getAttribute(progress)?.phase);
  await h.choose(f, answer);
  assert.equal(varbit(f), 48, "the answer starts the refinery route");
  return f;
}

test("Ivan leads the way straight from the mausoleum", async (t) => {
  const f = await chooseTombRoute(t, "Lead the way.");
  await h.converse(f, () => h.continueLine(f));
  assert.equal(at(f), "3507,9860,0");
});

test("\"I'll make my own way there.\" opens Ivandis' tomb without moving the player, and Ivan still leads the way later", async (t) => {
  const { NpcIdentifiers: N, Location } = h.core;
  const TOMB = [3505, 9857], progress = "the-blood-moon-rises:refinery-progress";
  const f = await chooseTombRoute(t, "I'll make my own way there.");
  const blockage = () => {
    const object = h.core.MapObjects.getObjectsAt(new Location(...TOMB, 0), null).find((o) => o.getType() === 10);
    return h.core.ObjectDefinition.forPlayer(object.getId(), f.player)?.getInteractions?.()?.[0] ?? null;
  };
  const lines = await h.converse(f, () => h.continueLine(f));
  assert.equal(lines.at(-1), "Veliaf Hurtz: Fair enough. Just let us know if you change your mind.");
  assert.equal(at(f), "3416,3487,1", "nobody is moved: still beside Ivan");
  assert.equal(f.player.getAttribute(progress)?.phase, "route");

  await h.converse(f, () => h.talk(f, own(f, N.IVAN_STROM_4)), ["Lead the way."]);
  assert.equal(at(f), "3507,9860,0", "a change of mind is taken there");

  h.ticks(f, 2);
  assert.equal(f.player.getAttribute(progress).phase, "tomb");
  assert.equal(String(blockage()).toLowerCase(), "investigate");
});

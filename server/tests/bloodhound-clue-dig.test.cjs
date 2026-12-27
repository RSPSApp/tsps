// Run after `yarn build`: node --test tests/bloodhound-clue-dig.test.cjs
// Wiki (Bloodhound, 8 September 2026): its right-click Dig "can be used in place of a spade for clue scroll steps", and
// "Call follower" digs too. Transcript:Bloodhound gives the lines; live's adult dogs dig on their owner's tile
// (rsprox 241/911415 t1319, 241/900102 t607). A real Player with no spade and their own follower, the client's packets,
// every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BLOODHOUND = 7232, HUMAN_DIG = 830, DIG_SOUND = 1470, DOG_DIG = 14499;
const NOTHING_BURIED = "Your dog can only dig loose soil, often found on the trail of treasure.";
let core, I, Runtime, Beginner, master, medium;

before(async () => {
  await h.setup([[3222, 3218]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Beginner = require("../plugins/treasuretrails/beginner/Runtime.BeginnerTreasureTrails");
  ({ master, medium } = Object.fromEntries(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName));
});
after(() => h.teardown());

const at = (location, dx = 0, dy = 0, dz = 0) => new core.Location(location.getX() + dx, location.getY() + dy, location.getZ() + dz);
const spot = (location) => [location.getX(), location.getY(), location.getZ()];
const dog = (f) => f.player.getAttribute("pets:current");

/** What the dog is seen doing, with the tick and its tile. */
function watch(f, pet) {
  if (pet.watched) return;
  pet.watched = true;
  const animate = pet.performAnimation.bind(pet), say = pet.forceChat.bind(pet);
  pet.performAnimation = (animation) => { f.dog.push({ tick: f.tick, anim: animation.getId(), at: spot(pet.getLocation()) }); return animate(animation); };
  pet.forceChat = (text) => { f.dog.push({ tick: f.tick, text, at: spot(pet.getLocation()) }); return say(text); };
}

/** A tick as World.process has it: the NPCs' turn, then the player's. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    const pet = dog(f);
    if (pet?.isRegistered()) pet.process();
    h.worldTick(f);
    pet?.resetUpdating();
  }
}

/** A player at `location` with `clue` in the first slot and their Bloodhound at `offset` from them. */
function actor(t, location, clue, offset = [1, 0]) {
  core.RegionManager.loadMapFiles(location.getX?.() ?? location.x, location.getY?.() ?? location.y);
  const from = new core.Location(location.x ?? location.getX(), location.y ?? location.getY(), location.z ?? location.getZ());
  const f = h.actor(t, { at: spot(from) });
  f.player.getInventory().setItem(0, clue);
  const pet = h.spawn(f, BLOODHOUND, spot(at(from, ...offset)));
  pet.setPet(true);
  pet.setOwner(f.player);
  f.player.setAttribute("pets:current", pet);
  f.pet = pet;
  f.spot = from;
  f.dog = [];
  f.sounds = [];
  const sender = f.player.getPacketSender(), sound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (...args) => { f.sounds.push(args[0]); return sound(...args); };
  h.ticks(f, 3);
  for (const list of [f.animations, f.sounds, f.messages]) list.length = 0;
  watch(f, pet);
  assert.equal(f.player.getInventory().getAmount(I.SPADE), 0);
  return f;
}

const clickDig = async (f) => {
  const pet = dog(f);
  const clickType = pet.getCurrentDefinition(f.player).getActions().indexOf("Dig") + 1;
  assert.ok(clickType > 0, "the Bloodhound has a Dig option");
  await f.connection.dispatch([{ type: "npc_option", index: pet.getIndex(), clickType }]);
};
const dig = async (f) => { await clickDig(f); tick(f, 2); };
const pressCall = async (f) => {
  const widgetId = core.CacheDefinitions.getComponentId("wornitems:call_follower");
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
};
const call = async (f) => { await pressCall(f); tick(f); };

const texts = (f) => f.messages.map((message) => message.text ?? message);
/** The dog dug on `here`, its animation and line on one tick. */
const dogDug = (f, here) => {
  const [anim, say] = f.dog.slice(-2);
  assert.deepEqual([anim?.anim, say?.text], [DOG_DIG, "Ruff ruff!"]);
  assert.equal(say.tick, anim.tick);
  assert.deepEqual([anim.at, say.at], [spot(here), spot(here)], "on its owner's tile");
  assert.deepEqual(spot(f.player.getLocation()), spot(here), "the player has not moved");
};
const found = (f) => {
  dogDug(f, f.player.getLocation());
  assert.ok(f.sounds.includes(DIG_SOUND), "the dig sound");
  assert.equal(f.animations.some((animation) => animation.id === HUMAN_DIG), false, "the player swings no spade");
  assert.equal(texts(f).includes(NOTHING_BURIED), false);
  assert.equal(texts(f).includes("I can't reach that!"), false);
};

const clue = (tier, itemId, state) => new core.Item(itemId, 1).setMetaValue(Runtime.metaKey(tier),
  { version: 1, token: "hound", revision: 0, completed: 1, length: 6, ...state });
const held = (f, tier) => f.player.getInventory().getItems()[0]?.getMetaValue(Runtime.metaKey(tier));
const coordinate = (encounter = false) => Runtime.data(medium).steps.find((entry) =>
  entry.family === "coordinate" && entry.target === "coord" && Boolean(entry.encounter) === encounter);
const mediumActor = (t, step, offset) => actor(t, step.location, clue(medium, step.itemId, { row: step.row, length: 4 }), offset);

for (const [name, offset] of [["beside them", [1, 0]], ["diagonal", [1, 1]], ["under them", [0, 0]],
  ["two tiles off", [2, 0]], ["ten tiles behind", [-10, -3]]]) {
  test(`a coordinate step is dug up with the dog ${name}, on the player's own tile`, async (t) => {
    const step = coordinate();
    const f = mediumActor(t, step, offset);
    await dig(f);
    assert.equal(held(f, medium).completed, 2, "the step is done");
    found(f);
  });
}

test("a frozen player digs with the dog diagonal", async (t) => {
  const f = mediumActor(t, coordinate(), [1, 1]);
  core.CombatFactory.freeze(f.player, 30);
  assert.ok(f.player.getTimers().has(core.TimerKey.FREEZE));
  await dig(f);
  assert.equal(held(f, medium).completed, 2);
  found(f);
});

test("clicked on arriving at a run, the dog still catching up", async (t) => {
  // A coordinate step with a clear straight run of eight tiles that ends on its spot.
  let step, from, way;
  for (step of Runtime.data(medium).steps.filter((entry) => entry.family === "coordinate" && entry.target === "coord" && !entry.encounter)) {
    from = new core.Location(step.location.x, step.location.y, step.location.z);
    core.RegionManager.loadMapFiles(from.getX(), from.getY());
    way = [[-1, 0], [1, 0], [0, -1], [0, 1]].find(([dx, dy]) => [...Array(8).keys()].every((i) => {
      const a = at(from, dx * (i + 1), dy * (i + 1)), b = at(from, dx * i, dy * i);
      return !core.RegionManager.blocked(a, null) && core.RegionManager.canMovestart(a, b, 1, 1, null);
    }));
    if (way) break;
  }
  assert.ok(way, "a straight run up to a spot");
  const start = at(from, way[0] * 8, way[1] * 8);
  const f = actor(t, start, clue(medium, step.itemId, { row: step.row, length: 4 }), [way[0], way[1]]);
  f.pet.setFollowing(f.player);
  f.player.setRunning(true);
  await f.connection.dispatch([{ type: "move", worldX: from.getX(), worldY: from.getY(), modifierFlags: 0, run: true }]);
  for (let i = 0; i < 12 && !f.player.getLocation().equals(from); i++) tick(f);
  assert.deepEqual(spot(f.player.getLocation()), spot(from), "arrived");
  assert.ok(f.pet.getLocation().getDistance(from) > 1, "the dog is behind");
  await clickDig(f);
  tick(f);
  assert.equal(held(f, medium).completed, 2, "done on the click's tick");
  found(f);
  const dugAt = f.tick;
  tick(f, 2);
  assert.deepEqual(spot(f.player.getLocation()), spot(from));
  assert.equal(f.pet.getFollowing(), f.player);
  assert.equal(f.pet.getLocation().getDistance(from), 1, `the dog has stepped off and follows again after tick ${dugAt}`);
});

test("where nothing is buried the dog digs and the transcript's line says so", async (t) => {
  const step = coordinate();
  const f = mediumActor(t, step, [2, 0]);
  const off = at(f.spot, 0, 1);
  f.player.setLocation(off);
  await dig(f);
  assert.equal(held(f, medium).completed, 1);
  assert.deepEqual(texts(f), [NOTHING_BURIED]);
  dogDug(f, off);
  assert.equal(f.sounds.includes(DIG_SOUND), false);
});

test("two clicks on one tick at a fight step bring one wizard", async (t) => {
  const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
  const hard = byName.get("hard");
  const step = Runtime.data(hard).steps.find((entry) => entry.family === "coordinate" && entry.target === "coord" && entry.encounter);
  assert.ok(step, "a hard coordinate step with a fight");
  const f = actor(t, step.location, clue(hard, step.itemId, { row: step.row, length: 4 }), [1, 1]);
  t.after(() => { for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === f.player && npc !== f.pet) core.World.getNpcs().remove(npc); });
  const others = () => [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((npc) => npc && npc !== f.pet && npc.getOwner?.() === f.player);
  await clickDig(f);
  await clickDig(f);
  tick(f, 2);
  await dig(f);
  assert.equal(others().length, 1, "one wizard");
  assert.equal(held(f, hard).completed, 1, "not done until it is beaten");
});

test("a beginner map's spot", async (t) => {
  const step = Beginner.data().steps.find((entry) => entry.kind === "map");
  const scroll = new core.Item(23182, 1);
  scroll.setMetaValue(Beginner.TRAIL_META, { ...Beginner.stateOf(scroll), row: step.row, length: 1, completed: 0, task: null });
  const f = actor(t, step.location, scroll);
  await dig(f);
  assert.equal(f.player.getInventory().getItems()[0].getId(), 23245, "the last step gives the casket");
  found(f);
});

test("a master hot and cold target, once its fight is won", async (t) => {
  const row = Runtime.data(master).steps.find((entry) => entry.family === "anagram" || entry.target === "none").row;
  const target = Runtime.data(master).hotcold.find((entry) => !entry.encounter) ?? Runtime.data(master).hotcold[0];
  const f = actor(t, target.location, clue(master, I.CLUE_SCROLL_MASTER_, { row, hotcold: target.row, previous: null, defeated: true }));
  await dig(f);
  assert.equal(held(f, master).completed, 2);
  found(f);
});

test("a torn part buried on a three-part step, dug once by repeated clicks", async (t) => {
  const parts = Runtime.data(master).parts, buried = parts.find((entry) => entry.target === "coord" && !Runtime.MASTER_PARTS.conditions[entry.key]);
  assert.ok(buried);
  const others = parts.filter((entry) => entry !== buried && entry.target !== "coord").slice(0, 2);
  const row = Runtime.data(master).steps.find((entry) => entry.family === "skillchallenge" && entry.target === "none").row;
  const f = actor(t, buried.location, clue(master, I.CLUE_SCROLL_MASTER_, { row, parts: [buried, ...others].map((entry) => entry.row), found: [false, false, false] }));
  await dig(f);
  assert.deepEqual(held(f, master).found, [true, false, false]);
  found(f);
  const carried = () => f.player.getInventory().getValidItems().length;
  const count = carried();
  await dig(f);
  await dig(f);
  assert.equal(carried(), count, "no second part");
});

test("Call follower digs up a step under the player, the dog far off", async (t) => {
  const f = mediumActor(t, coordinate(), [6, 0]);
  await call(f);
  assert.equal(held(f, medium).completed, 2);
  assert.equal(dog(f), f.pet);
  found(f);
  assert.equal(texts(f).includes("Your follower is already close enough."), false);
});

test("Call follower brings a dog left on another floor to dig", async (t) => {
  const f = mediumActor(t, coordinate(), [1, 0]);
  f.pet.setLocation(at(f.spot, 1, 0, 1));
  const replaced = f.pet;
  const chat = core.NPC.prototype.forceChat, lines = [];
  t.mock.method(core.NPC.prototype, "forceChat", function (text) { lines.push({ npc: this, text }); return chat.call(this, text); });
  await call(f);
  t.after(() => core.World.getNpcs().remove(dog(f)));
  assert.equal(held(f, medium).completed, 2);
  assert.notEqual(dog(f), replaced);
  assert.deepEqual(spot(dog(f).getLocation()), spot(f.spot));
  assert.deepEqual(lines.map((line) => [line.npc === dog(f), line.text]), [[true, "Ruff ruff!"]]);
});

test("Call follower with nothing buried only calls, with no line about digging", async (t) => {
  const f = mediumActor(t, coordinate(), [1, 0]);
  f.player.setLocation(at(f.spot, 0, 1));
  f.pet.setLocation(at(f.spot, 0, 1));
  await call(f);
  assert.deepEqual(texts(f), ["Your follower is already close enough."]);
  assert.deepEqual(f.dog, []);
  assert.equal(held(f, medium).completed, 1);
  f.pet.setLocation(at(f.spot, 9, 1));
  f.messages.length = 0;
  await call(f);
  t.after(() => core.World.getNpcs().remove(dog(f)));
  assert.ok(dog(f).getLocation().isWithinDistance(f.player.getLocation(), 1), "recalled");
  assert.deepEqual(texts(f), []);
  assert.deepEqual(f.dog, []);
});

test("Call follower digs nothing with an interface open", async (t) => {
  const f = mediumActor(t, coordinate(), [1, 0]);
  f.player.getBank(0).open();
  assert.ok(f.player.busy());
  await call(f);
  assert.equal(held(f, medium).completed, 1);
  assert.deepEqual(f.dog, []);
});

test("another player's Bloodhound digs nothing", async (t) => {
  const step = coordinate();
  const f = mediumActor(t, step, [1, 0]);
  const other = h.actor(t, { at: spot(at(f.spot, 0, 2)) });
  f.pet.setOwner(other.player);
  other.player.setAttribute("pets:current", f.pet);
  f.player.setAttribute("pets:current", null);
  const clickType = f.pet.getCurrentDefinition(f.player).getActions().indexOf("Dig") + 1;
  await f.connection.dispatch([{ type: "npc_option", index: f.pet.getIndex(), clickType }]);
  h.ticks(f, 3);
  assert.equal(held(f, medium).completed, 1);
  assert.deepEqual(f.dog, []);
  assert.deepEqual(spot(f.player.getLocation()), spot(f.spot));
});

/**
 * The NPCs a player's client has, by index, read from the NPC_INFO packets their session is sent, with what the last
 * one did with each ("walk" covers a run) and that packet's bytes. The update blocks follow the list in it.
 */
function watchNpcs(player) {
  const view = { npcs: new Map(), packet: Buffer.alloc(0) };
  const session = player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => {
    if (packet[0] === 21) readNpcInfo(view, packet.subarray(3));
    return send(packet);
  };
  return view;
}

function readNpcInfo(view, payload) {
  const large = (payload[4] & 1) === 1, crossFloor = (payload[4] & 2) !== 0;
  const base = { x: payload.readUInt16BE(5), y: payload.readUInt16BE(7) };
  const data = payload.subarray(11);
  let bit = 0;
  const bits = (count) => {
    let value = 0;
    for (; count > 0; count--, bit++) value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
    return value;
  };
  const signed = (count) => { const value = bits(count); return value >= 1 << (count - 1) ? value - (1 << count) : value; };
  const had = view.npcs, order = [...had.keys()];
  assert.equal(bits(8), order.length, "the packet and the client agree on what is in view");
  view.npcs = new Map();
  view.packet = payload;
  for (const index of order) {
    const kind = bits(1) ? bits(2) : -1;
    if (kind === 3) continue; // gone, or put back below
    if (kind === 1) bits(4);
    if (kind === 2) bits(bits(1) ? 7 : 4);
    view.npcs.set(index, { ...had.get(index), how: kind > 0 ? "walk" : "still" });
  }
  for (let index = bits(16); index !== 0xffff; index = bits(16)) {
    bits(1);
    if (bits(1)) bits(32);
    const jump = bits(1);
    const dy = signed(large ? 8 : 5), dx = signed(large ? 8 : 5);
    bits(3);
    bits(16);
    if (crossFloor) bits(2);
    view.npcs.set(index, { x: base.x + dx, y: base.y + dy, how: jump ? "jump" : "add" });
  }
}

/** Whole World.process ticks, the clicking player's packets acting in their own turn as in the server. */
function live(t, offset) {
  const step = coordinate();
  const f = mediumActor(t, step, [1, 0]);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => false, () => []);
  const other = h.actor(t, { at: spot(at(f.spot, 0, 2)) });
  f.views = [watchNpcs(f.player), watchNpcs(other.player)];
  // The harness adds players straight to the world; a login wakes the map round them, which this stands in for.
  core.World.refreshActiveRegions();
  // The dog is put where the test wants it, by way of further off, so both clients are told its tile.
  for (const place of [at(f.spot, 5, 5), at(f.spot, ...offset)]) {
    f.pet.setLocation(place);
    core.World.process();
  }
  f.pet.setFollowing(f.player);
  return f;
}

/** On the click's tick both clients have the dog on the player's tile, not stepping, with its dig and its line. */
const seenDigging = (f) => {
  const pet = dog(f);
  for (const [who, view] of [["the owner", f.views[0]], ["another player", f.views[1]]]) {
    const shown = view.npcs.get(pet.getIndex());
    assert.ok(shown, `${who} has the dog`);
    assert.deepEqual([shown.x, shown.y], spot(f.spot).slice(0, 2), `${who} sees it on the player's tile`);
    assert.notEqual(shown.how, "walk", `${who} sees it stand there`);
    assert.ok(view.packet.includes("Ruff ruff!"), `${who} is sent its line`);
    assert.ok(view.packet.includes(Buffer.from([DOG_DIG >> 8, DOG_DIG & 255, 0])), `${who} is sent its dig`);
  }
};

for (const [name, press] of [["Dig", clickDig], ["Call follower", pressCall]]) {
  for (const [where, offset] of [["under the player", [0, 0]], ["one tile off", [1, 0]], ["two tiles off", [2, 0]], ["ten tiles off", [-10, -3]]]) {
    test(`${name} with the dog ${where}: both players are shown the dig on the click's tick`, async (t) => {
      const f = live(t, offset);
      await press(f);
      core.World.process();
      assert.equal(held(f, medium).completed, 2);
      seenDigging(f);
      assert.equal(f.pet.getFollowing(), f.player);
      core.World.process();
      assert.equal(f.views[0].npcs.get(f.pet.getIndex()).how, "walk", "it steps off the tick after, as live (rsprox 241/911415)");
      assert.equal(f.pet.getLocation().getDistance(f.player.getLocation()), 1);
    });
  }
}

for (const [where, leave] of [
  ["on another floor", (f) => f.pet.setLocation(at(f.spot, 1, 0, 1))],
  ["in another instance", (f) => new core.PrivateArea([new core.Boundary(f.spot.getX() - 8, f.spot.getX() + 8, f.spot.getY() - 8, f.spot.getY() + 8, 0)]).add(f.pet)],
]) {
  test(`Call follower with the dog left ${where}: both players are shown the dig`, async (t) => {
    const f = live(t, [1, 0]);
    f.pet.setFollowing(null);
    leave(f);
    core.World.process();
    await pressCall(f);
    core.World.process();
    t.after(() => core.World.getNpcs().remove(dog(f)));
    assert.equal(held(f, medium).completed, 2);
    assert.notEqual(dog(f), f.pet);
    seenDigging(f);
  });
}

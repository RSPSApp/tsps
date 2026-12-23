// Run after `yarn build`: node --test tests/shilo-village-rashiliyia.test.cjs
//
// Shilo Village's hidden doors, Rashiliyia's tomb and Nazastarool (quests/shilovillage/Rashiliyia.ShiloVillage.js)
// against the user's rev 242 capture (RSProx capture ShiloVillage; ticks in docs/quests/shilo-village/README.md):
// the palm trees and carved doors, the hillside entrance, the tomb exit, the ancient gate, the rocks, the bones in
// the tomb doors, the dolmen and the three forms, the curse and the remains. Real packets, plugins, cache and map
// (shilo-village-harness.cjs).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const PALM = [2916, 3092];
const CARVED = 34673;
const CARVED_TILE = [2916, 3090];
const TOMB_INSIDE = [2929, 9525];
const EXIT = [2243, 2928, 9527];
const GATE = [2256, 2929, 9516];
const ROCK_ABOVE = [2928, 9515];
const ROCK_BELOW = [2929, 9511];
const DOOR = [2246, 2892, 9480];
const DOLMEN = [2258, 2892, 9487];
const BONE_KEY = 605;
const BONES = 526;
const CORPSE = 609;
const VARBIT_DOORS = 8180;
const STAGE = { STARTED_BERVIRIUS: 9, UNLOCKED: 10, BEADS: 11, BONES: 12, CORPSE: 14 };

before(() => h.setup([PALM, TOMB_INSIDE, [2892, 9487]]));
after(() => h.teardown());

const lines = (f) => h.lines(f);
const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
const unit = () => h.unit("Rashiliyia");
const objectClick = (f, [id, x, y], clickType = 1) => h.dispatch(f, { type: "object_option", id, x, y, clickType });
const itemOn = (f, itemId, [objectId, x, y]) => h.dispatch(f, {
  type: "item_on_object", objectId, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16,
});

/** Records what NPCs and the player shout overhead. */
function overheads(t, f) {
  const said = [];
  const { NPC } = h.core;
  const npcChat = NPC.prototype.forceChat;
  t.mock.method(NPC.prototype, "forceChat", function (text) { said.push({ tick: f.tick, who: this.getId(), text }); return npcChat.call(this, text); });
  const own = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { said.push({ tick: f.tick, who: "player", text }); return own(text); };
  return said;
}

/** The recorded rises, from the dolmen's south-west tile 2892,9487 (docs/quests/shilo-village/README.md, Nazastarool). */
const RISES = [
  [2890, 9486], [2895, 9485], [2893, 9484], [2894, 9485], [2891, 9486], [2894, 9489], [2891, 9485], [2891, 9484],
  [2892, 9485], [2894, 9484], [2890, 9489], [2891, 9487], [2893, 9485],
].map(String);
const riseOffset = (npc) => RISES.includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`);

const SILENT = "The dolmen remains silent.";
const LUMBRIDGE = [3222, 3218];
const form = (f) => unit().forms.get(f.player)?.npc ?? null;
const cameraResets = (f) => f.cameraResets;
/** A player at the dolmen, bones placed, with `beaten` forms behind them. */
function atDolmen(t, beaten = 0) {
  const beatenBits = [0, 1 << 9, (1 << 9) | (1 << 10)][beaten];
  const f = h.actor(t, { at: [2892, 9486], stage: STAGE.BONES, beads: true, attributes: { "quest.shilo_village.mechanisms": beatenBits | (3 << 7) } });
  f.cameraResets = 0;
  const sender = f.player.getPacketSender();
  const reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraReset = (...args) => { f.cameraResets++; f.cameraResetAt = f.tick; return reset(...args); };
  f.spawned = [];
  const spawn = h.PM.spawnNpc.bind(h.PM);
  t.mock.method(h.PM, "spawnNpc", (definition, ...rest) => {
    const npc = spawn(definition, ...rest);
    if ([5353, 5354, 5355].includes(definition.id)) f.spawned.push(npc);
    return npc;
  });
  return f;
}
async function touchDolmen(f) {
  await objectClick(f, DOLMEN, 2);
  assert.match(h.shown(f)?.text ?? "", /^You touch the dolmen/);
  await h.continueLine(f);
}
/** Hits `target` for all its hitpoints through its own hit queue, which starts its real death. */
function strike(target, source = null) {
  const { HitDamage, HitMask, World } = h.core;
  const queue = target.getCombat().getHitQueue();
  if (source) target.getCombat().addDamage(source, target.getHitpoints()); // the credit, as an attack's hit gives it
  queue.addPendingDamage([new HitDamage(target.getHitpoints(), HitMask.RED).setSource(source)]);
  queue.process(World.getProcessCycle());
  assert.equal(target.getHitpoints(), 0, "control: struck dead");
}
/** The standing form killed by its player: real damage and its own death, up to its last tick. */
function killForm(f) {
  const npc = form(f);
  strike(npc, f.player);
  for (let i = 0; i < 12 && form(f) === npc; i++) h.tick(f);
  assert.notEqual(form(f), npc, "control: the kill counted");
}

test("palm trees: the two lines with seq 810 and varbit 8180 to 1; again, 'already pulled apart' (t3972, t3984)", async (t) => {
  const f = h.actor(t, { at: [2918, 3091], stage: STAGE.STARTED_BERVIRIUS });
  await objectClick(f, [2237, ...PALM], 2);
  h.ticks(f, 3);
  assert.ok(lines(f).includes("You search the palm trees..."));
  assert.ok(lines(f).includes("...and reveal an ancient doorway set into the side of the hill!"));
  assert.ok(f.animations.some((a) => a.id === 810));
  assert.equal(varbits(f, VARBIT_DOORS).at(-1), 1);
  await objectClick(f, [2237, ...PALM], 2);
  h.ticks(f, 3);
  assert.ok(lines(f).includes("The trees are already pulled apart revealing some doors."));
  assert.equal(f.animations.filter((a) => a.id === 810).length, 2);
});

test("carved doors: Search finds the bone lock; the bone key's first line, then a tick on stage 10, varbit 2, the second line and sound 2410, no teleport (t4000, t4021-4022)", async (t) => {
  const f = h.actor(t, { at: [2916, 3091], stage: STAGE.STARTED_BERVIRIUS, items: [BONE_KEY], attributes: { "quest.shilo_village.mechanisms": 1 << 3 } });
  await objectClick(f, [CARVED, ...CARVED_TILE], 2);
  assert.match(h.shown(f)?.text ?? "", /strange lock/);
  assert.equal(h.shown(f).who, "StatementDialogue");
  f.player.getDialogueManager().reset?.();
  await itemOn(f, BONE_KEY, [CARVED, ...CARVED_TILE]);
  const first = f.messages.find((m) => m.text === "You try the bone key with the lock.");
  assert.ok(first, JSON.stringify(lines(f)));
  assert.notEqual(h.stage(f), STAGE.UNLOCKED);
  h.ticks(f, 3);
  const second = f.messages.find((m) => m.text === "A shimmering light dances over the doors, before you can blink, the doors creak open.");
  assert.equal(second.tick - first.tick, 1);
  assert.equal(h.stage(f), STAGE.UNLOCKED);
  assert.equal(varbits(f, VARBIT_DOORS).at(-1), 2);
  assert.ok(sounds(f).includes(2410));
  assert.deepEqual(h.at(f), [2916, 3091], "no teleport");
  assert.ok(f.player.getInventory().contains?.(BONE_KEY) ?? f.player.getInventory().getAmount(BONE_KEY) === 1, "the key is kept");
});

test("hillside entrance: Enter is the line, the player inside with sound 68, and the 'doors close' box (t4025)", async (t) => {
  const f = h.actor(t, { at: [2916, 3091], stage: STAGE.UNLOCKED });
  await objectClick(f, [CARVED, ...CARVED_TILE], 1);
  h.ticks(f, 2);
  assert.ok(lines(f).includes("You walk into the darkness of the cavern."));
  assert.deepEqual(h.at(f), TOMB_INSIDE);
  assert.ok(sounds(f).includes(68));
  assert.match(h.shown(f)?.text ?? "", /^The doors close behind you/);
});

test("tomb exit: Open is locked even with the key, the line then three overhead lines two ticks apart; the key on it lets the player out (t4902-4911)", async (t) => {
  const f = h.actor(t, { at: [2928, 9526], stage: STAGE.BEADS, items: [BONE_KEY], beads: true });
  const said = overheads(t, f);
  await objectClick(f, EXIT, 1);
  h.ticks(f, 9);
  assert.ok(lines(f).includes("The door seems to be locked!"));
  assert.equal(lines(f).includes("The Beads of the Dead start to glow..."), false);
  const own = said.filter((s) => s.who === "player");
  assert.deepEqual(own.map((s) => s.text), ["Oh no, I'm going to be stuck in here forever!", "How will I ever get out!", "I'm too young to die!"]);
  assert.deepEqual(own.map((s) => s.tick - own[0].tick), [0, 2, 4]);
  assert.deepEqual(h.at(f), [2928, 9526], "still inside");
  await itemOn(f, BONE_KEY, EXIT);
  h.ticks(f, 8);
  assert.deepEqual(h.at(f), OUTSIDE);
});

const OUTSIDE = [2916, 3093];
const BUSY = 12393;
const KEY_OUT = [
  "You unlock the door with the key.",
  "The doors creak open revealing bright daylight.",
  "You walk outside into the warmth of the jungle heat.",
];
const keyOutTicks = (f) => KEY_OUT.map((text) => f.messages.filter((m) => m.text === text).map((m) => m.tick));
const keyActor = (t, at = [2928, 9526]) => h.actor(t, { at, stage: STAGE.BEADS, items: [BONE_KEY], beads: true });
const keyPacket = (f) => ({
  type: "item_on_object", objectId: EXIT[0], x: EXIT[1], y: EXIT[2], itemId: BONE_KEY,
  slot: f.player.getInventory().getSlotForItemId(BONE_KEY), widgetId: 149 << 16,
});
/** The key used on the exit from beside it, up to the unlock. */
async function unlockExit(f) {
  await itemOn(f, BONE_KEY, EXIT);
  for (let i = 0; i < 4 && !lines(f).includes(KEY_OUT[0]); i++) h.tick(f);
  assert.ok(lines(f).includes(KEY_OUT[0]), "control: unlocked");
}

for (const from of [[2928, 9518], [2928, 9524], [2928, 9521]]) {
  test(`tomb exit from ${from}: the key unlocks it the tick after arriving, then BUSY and the lines at 1, 2 and 4, and outside at 6 (be4024c7 t2497-2504)`, async (t) => {
    const f = keyActor(t, from);
    f.player.setRunning(true);
    h.ticks(f, 2);
    await f.connection.dispatch([keyPacket(f)]);
    let arrived = null;
    let outside = null;
    for (let i = 0; i < 24 && outside == null; i++) {
      h.turn(f);
      if (arrived == null && h.at(f)[1] === EXIT[2] - 1) arrived = f.tick;
      if (String(h.at(f)) === String(OUTSIDE)) outside = f.tick;
    }
    const unlock = arrived + 1;
    assert.deepEqual(keyOutTicks(f), [[unlock], [unlock + 2], [unlock + 4]], `arrived ${arrived}`);
    assert.equal(outside, unlock + 6);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === 2410).map((c) => c.tick), [unlock]);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY).map((c) => [c.tick, c.args[1]]),
      [[unlock + 1, 1], [unlock + 6, 0]]);
  });
}

// Pinning tests: all but the logout also pass on main, where the way out was instant.
for (const [name, between] of [
  ["the key dropped", (f) => h.drop(f, BONE_KEY)],
  ["a move elsewhere", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["a logout", (f) => f.player.onLogout()],
  ["a walk back", (f) => f.connection.dispatch([{ type: "move", worldX: 2928, worldY: 9519, modifierFlags: 0 }])],
]) {
  test(`tomb exit: ${name} on the walk there leaves it locked`, async (t) => {
    const f = keyActor(t, [2928, 9518]);
    h.ticks(f, 2);
    await f.connection.dispatch([keyPacket(f)]);
    h.ticks(f, 2);
    assert.notDeepEqual(h.at(f), [2928, 9518], "control: on the way");
    await between(f);
    if (name === "a logout") h.core.World.getPlayers().remove(f.player);
    h.ticks(f, 16);
    assert.equal(keyOutTicks(f)[0].length, 0);
    assert.notDeepEqual(h.at(f), OUTSIDE);
  });
}

test("tomb exit: once unlocked, a dropped key doesn't stop the way out, and a second use or an Open changes nothing", async (t) => {
  const f = keyActor(t);
  await unlockExit(f);
  await f.connection.dispatch([keyPacket(f)]);
  h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id: EXIT[0], x: EXIT[1], y: EXIT[2], clickType: 1 }]);
  h.tick(f);
  await h.drop(f, BONE_KEY);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), OUTSIDE);
  assert.deepEqual(keyOutTicks(f).map((ticks) => ticks.length), [1, 1, 1]);
  assert.equal(lines(f).includes("The door seems to be locked!"), false);
  assert.equal(varbits(f, BUSY).at(-1), 0);
});

// Pinning test: also passes on main.
test("tomb exit: two uses on one tick play one way out", async (t) => {
  const f = keyActor(t);
  h.ticks(f, 3);
  await f.connection.dispatch([keyPacket(f), keyPacket(f)]);
  h.ticks(f, 10);
  assert.deepEqual(keyOutTicks(f).map((ticks) => ticks.length), [1, 1, 1]);
  assert.deepEqual(h.at(f), OUTSIDE);
});

test("tomb exit: once unlocked, a move elsewhere ends it there with BUSY cleared; a teleport is refused; a logout is outside", async (t) => {
  const moved = keyActor(t);
  await unlockExit(moved);
  h.ticks(moved, 2);
  moved.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(moved, 8);
  assert.deepEqual(h.at(moved), [3222, 3218]);
  assert.equal(lines(moved).includes(KEY_OUT[2]), false);
  assert.equal(varbits(moved, BUSY).at(-1), 0);

  const cast = keyActor(t);
  await unlockExit(cast);
  h.tick(cast);
  assert.equal(h.core.TeleportHandler.checkReqs(cast.player, new h.core.Location(3222, 3218, 0)), false);

  const left = keyActor(t);
  await unlockExit(left);
  left.player.onLogout();
  assert.deepEqual(h.at(left), OUTSIDE);
  assert.equal(varbits(left, BUSY).at(-1), 0);
});

test("ancient gate: with the beads, the glow line, stage 11, the open gate for two ticks with sound 69, through to 2929,9515; Search doesn't open it (t4062-4069)", async (t) => {
  const f = h.actor(t, { at: [2929, 9517], stage: STAGE.UNLOCKED, beads: true });
  h.watchLocs(f);
  await objectClick(f, GATE, 2);
  h.ticks(f, 3);
  assert.deepEqual(h.at(f), [2929, 9517], "Search is only a look");
  f.player.getDialogueManager().reset?.();
  await objectClick(f, GATE, 1);
  h.ticks(f, 5);
  assert.ok(lines(f).includes("The Beads of the Dead start to glow..."));
  assert.equal(h.stage(f), STAGE.BEADS);
  assert.deepEqual(h.at(f), [2929, 9515]);
  assert.ok(sounds(f).includes(69));
  const added = f.locs.filter(([, kind]) => kind === "add").map(([, , id, x, y]) => `${id}@${x},${y}`);
  for (const leaf of ["38848@2928,9516", "38848@2929,9516", "1573@2928,9517", "1574@2929,9517"]) assert.ok(added.includes(leaf), `${leaf}: ${added}`);
  const open = f.locs.find(([, kind, id]) => kind === "add" && id === 1573)[0];
  const shut = f.locs.find(([, kind, id]) => kind === "add" && id === 2256)[0];
  assert.equal(shut - open, 2);
});

test("rocks: without the beads no way down; with them two moves and the lines (t4535-4542); up the other way with its lines (t4891-4897)", async (t) => {
  const bare = h.actor(t, { at: [2929, 9515], stage: STAGE.BEADS });
  await objectClick(bare, [2257, ...ROCK_ABOVE], 1);
  h.ticks(bare, 3);
  assert.deepEqual(h.at(bare), [2929, 9515]);

  const f = h.actor(t, { at: [2929, 9515], stage: STAGE.BEADS, beads: true });
  await objectClick(f, [2257, ...ROCK_ABOVE], 1);
  const seen = [];
  for (let i = 0; i < 10; i++) { h.tick(f); seen.push(h.at(f).join()); }
  assert.deepEqual(h.at(f), [2928, 9511]);
  assert.ok(!seen.includes("2928,9512"), `two-tile moves: ${seen}`);
  const down = ["You carefully try to pick your way down the rocks.", "You manage to carefully clamber down."]
    .map((text) => f.messages.find((m) => m.text === text));
  assert.ok(down.every(Boolean));
  assert.ok(down[1].tick - down[0].tick >= 5, `the second line a few ticks after the landing: ${down.map((m) => m.tick)}`);

  await objectClick(f, [2257, ...ROCK_BELOW], 1);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), [2929, 9515]);
  assert.ok(lines(f).includes("You carefully pick your way through the rocks."));
  assert.ok(lines(f).includes("You manage to carefully clamber up."));
});

test("rocks: 0.5 Agility XP with the last line, down and up (0 then 1 at be4024c7 t2036, t2485; 1 then 0 at 491323d8 t4453, t4957; Wiki)", async (t) => {
  const f = h.actor(t, { at: [2929, 9515], stage: STAGE.BEADS, beads: true });
  const before = h.xp(f, "AGILITY");
  await objectClick(f, [2257, ...ROCK_ABOVE], 1);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), [2928, 9511]);
  assert.equal(h.xp(f, "AGILITY") - before, 0.5);
  await objectClick(f, [2257, ...ROCK_BELOW], 1);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), [2929, 9515]);
  assert.equal(h.xp(f, "AGILITY") - before, 1);
});

test("rocks: moved away half-way, no XP and no pull back; a logout half-way lands below with the climb's XP", async (t) => {
  const moved = h.actor(t, { at: [2929, 9515], stage: STAGE.BEADS, beads: true });
  const before = h.xp(moved, "AGILITY");
  await objectClick(moved, [2257, ...ROCK_ABOVE], 1);
  assert.ok(lines(moved).includes("You carefully try to pick your way down the rocks."), "control: on the way down");
  h.leave(moved, true);
  h.ticks(moved, 10);
  assert.deepEqual(h.at(moved), [3222, 3218]);
  assert.equal(h.xp(moved, "AGILITY"), before);

  const left = h.actor(t, { at: [2929, 9515], stage: STAGE.BEADS, beads: true });
  const start = h.xp(left, "AGILITY");
  await objectClick(left, [2257, ...ROCK_ABOVE], 1);
  left.player.onLogout();
  assert.deepEqual(h.at(left), [2928, 9511]);
  assert.equal(h.xp(left, "AGILITY") - start, 0.5);
});

test("tomb doors: each bone seq 832, a tick on the bones box and this player's door look; the third opens them and walks the player in (t4574-4599)", async (t) => {
  const f = h.actor(t, { at: [2893, 9480], stage: STAGE.BEADS, beads: true });
  for (let i = 0; i < 3; i++) f.player.getInventory().add(new h.core.Item(BONES, 1), false);
  h.watchLocs(f);
  for (let bone = 1; bone <= 3; bone++) {
    await itemOn(f, BONES, DOOR);
    for (let i = 0; i < 6 && h.shown(f)?.who !== "ItemStatementDialogue"; i++) h.tick(f);
    assert.ok(f.animations.filter((a) => a.id === 832).length >= bone, `seq 832 for bone ${bone}: ${JSON.stringify(f.animations)} ${JSON.stringify(lines(f))} ${h.at(f)}`);
    assert.equal(h.shown(f)?.who, "ItemStatementDialogue", `bone ${bone}: ${JSON.stringify(h.shown(f))} ${JSON.stringify(lines(f))} bones=${f.player.getInventory().getAmount(BONES)} stage=${h.stage(f)}`);
    assert.equal(f.player.getInventory().getAmount(BONES), 3 - bone);
    await h.converse(f, async () => {});
  }
  const leaves = f.locs.filter(([, kind]) => kind === "add").map(([, , id]) => id);
  for (const id of [2248, 2249, 2250]) assert.ok(leaves.includes(id), `leaf ${id}: ${leaves}`);
  h.ticks(f, 6);
  assert.equal(h.stage(f), STAGE.BONES);
  assert.equal(h.at(f)[1], 9481, `walked in: ${h.at(f)}`);
  assert.ok(f.locs.some(([, kind, id]) => kind === "add" && id === 2251));
  assert.ok(sounds(f).includes(46));
});

test("Nazastarool: the dolmen box shakes the camera; six ticks after it the zombie by the dolmen with both shouts; the forms rise in turn; after the ghost the curse and the remains on the ground (t4605-4842)", async (t) => {
  const f = h.actor(t, { at: [2892, 9486], stage: STAGE.BONES, beads: true });
  const said = overheads(t, f);
  const shakes = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendCameraShake", (...args) => { shakes.push(args); return sender; });
  await objectClick(f, DOLMEN, 2);
  assert.match(h.shown(f)?.text ?? "", /^You touch the dolmen/);
  assert.deepEqual(shakes[0], [0, 10, 0, 0]);
  assert.ok(sounds(f).includes(1678));
  await h.continueLine(f);
  const continued = f.tick;
  h.ticks(f, 9);
  const forms = unit().forms;
  const first = forms.get(f.player);
  assert.ok(first, "the zombie rose");
  assert.equal(first.npc.getId(), 5353);
  assert.ok(riseOffset(first.npc), `${first.npc.getLocation()}`);
  const zombie = said.filter((s) => s.who === 5353);
  assert.deepEqual(zombie.map((s) => s.text), ["Who dares disturb Rashiliyia's rest?", "I am Nazastarool! Prepare to die!"]);
  assert.equal(zombie[0].tick - continued, 6);

  const expected = [5354, 5355];
  for (let index = 0; index < 2; index++) {
    const npc = forms.get(f.player).npc;
    h.PM.emitNpcDeath({ killer: f.player, npc, npcId: npc.getId() });
    h.ticks(f, 8);
    assert.match(h.shown(f)?.text ?? "", /^You defeat Nazastarool/);
    await h.continueLine(f);
    const next = forms.get(f.player);
    assert.equal(next?.npc.getId(), expected[index]);
    assert.ok(riseOffset(next.npc), `${next.npc.getLocation()}`);
  }
  const ghost = forms.get(f.player).npc;
  const before = f.messages.length;
  h.PM.emitNpcDeath({ killer: f.player, npc: ghost, npcId: ghost.getId() });
  h.ticks(f, 5);
  // The boxes' text also goes to the chat as mesbox lines, as live's message_game does: only the chat lines here.
  assert.deepEqual(f.messages.slice(before).map((m) => m.text).filter((text) => !/^You hear a disembodied/.test(text)).slice(0, 3), [
    "You see something appear on the dolmen.",
    "Nazastarool: May you perish in the fires of Zamorak's furnace!",
    "Nazastarool: Rashiliyia's curse is upon you!",
  ]);
  assert.match(h.shown(f)?.text ?? "", /^You hear a disembodied voice/);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You see something appear on the dolmen.");
  const { ItemOnGroundManager, Location } = h.core;
  const remains = ItemOnGroundManager.getGroundItem(f.player.getUsername(), CORPSE, new Location(2893, 9487, 0), null);
  assert.ok(remains, "the remains lie by the dolmen for this player");
});

test("Nazastarool: over many rises every form uses every recorded tile, and no other", (t) => {
  const f = atDolmen(t);
  for (let index = 0; index < 3; index++) {
    const seen = new Set();
    for (let n = 0; n < RISES.length; n++) {
      const random = t.mock.method(Math, "random", () => (n + 0.5) / RISES.length);
      unit().riseForm(f.player, index, DOLMEN.slice(1));
      random.mock.restore();
      const at = form(f).getLocation();
      seen.add(`${at.getX()},${at.getY()}`);
    }
    assert.deepEqual([...seen].sort(), [...RISES].sort(), `form ${index + 1}`);
  }
});

test("Nazastarool: the next form rises on the tick its death box closes, with its shout (be4024c7 t2265, t2326; 59a6ff70 t5465, t5512; 961aabd8 t756, t823; 491323d8 t4789)", async (t) => {
  for (const [beaten, id, shout] of [[0, 5354, "Quake in fear, for I am reborn!"], [1, 5355, "Nazastarool returns with vengeance!"]]) {
    const f = atDolmen(t, beaten);
    const said = overheads(t, f);
    await touchDolmen(f);
    h.ticks(f, 8);
    killForm(f);
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
    assert.match(h.shown(f)?.text ?? "", /^You defeat Nazastarool/, "control: the box");
    h.ticks(f, 3);
    assert.equal(f.spawned.length, 1, "control: none while the box is open");
    await h.continueLine(f);
    assert.equal(h.shown(f), null, "control: the box closed on this tick");
    assert.equal(form(f)?.getId(), id);
    assert.deepEqual(said.filter((s) => s.who === id), [{ tick: f.tick, who: id, text: shout }]);
    h.ticks(f, 8);
    assert.equal(f.spawned.length, 2);
  }
});

test("Nazastarool: as he rises the dolmen is silent, and one form comes", async (t) => {
  const f = atDolmen(t);
  await touchDolmen(f);
  h.tick(f);
  await objectClick(f, DOLMEN, 2);
  assert.equal(h.shown(f), null, "no second box");
  assert.ok(lines(f).includes(SILENT));
  h.ticks(f, 12);
  assert.equal(f.spawned.length, 1);
});

for (const [name, leave, tile] of [
  ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...LUMBRIDGE, 0), h.core.TeleportType.NORMAL, false), LUMBRIDGE],
  ["a move elsewhere", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0)), LUMBRIDGE],
  ["another plane", (f) => f.player.moveTo(new h.core.Location(2892, 9486, 1)), [2892, 9486]],
]) {
  test(`Nazastarool: ${name} before he rises: no form, the camera still again, and the dolmen works on the way back`, async (t) => {
    const f = atDolmen(t);
    await touchDolmen(f);
    leave(f);
    h.ticks(f, 14);
    assert.deepEqual(h.at(f), tile, "control: away");
    assert.equal(f.spawned.length, 0);
    assert.equal(cameraResets(f), 1);
    f.player.moveTo(new h.core.Location(2892, 9486, 0));
    h.ticks(f, 2);
    await touchDolmen(f);
    h.ticks(f, 8);
    assert.equal(f.spawned.length, 1);
    assert.equal(form(f).getId(), 5353);
  });

  test(`Nazastarool: ${name} before a form's death box: no box and no next form there; the dolmen raises it on the way back`, async (t) => {
    const f = atDolmen(t);
    await touchDolmen(f);
    h.ticks(f, 8);
    killForm(f);
    leave(f);
    h.ticks(f, 14);
    assert.deepEqual(h.at(f), tile, "control: away");
    assert.equal(h.shown(f), null);
    assert.equal(lines(f).some((line) => /^You defeat Nazastarool/.test(line)), false);
    assert.equal(f.spawned.length, 1);
    f.player.moveTo(new h.core.Location(2892, 9486, 0));
    h.ticks(f, 2);
    await touchDolmen(f);
    h.ticks(f, 8);
    assert.equal(form(f).getId(), 5354, "the skeleton next");
  });
}

/** Dies for real, and waits for the respawn. */
function dieAndRespawn(f) {
  strike(f.player);
  for (let i = 0; i < 12 && f.player.getHitpoints() <= 0; i++) h.tick(f);
  assert.ok(f.player.getHitpoints() > 0 && h.at(f)[1] < 9000, "control: respawned outside the tomb");
}
const backAtDolmen = (f) => { f.player.moveTo(new h.core.Location(2892, 9486, 0)); h.ticks(f, 2); };

for (const ticks of [3, 4, 5]) {
  test(`Nazastarool: the player's death ${ticks} ticks into his rise: no form for the dead, and the dolmen works on the way back`, async (t) => {
    const f = atDolmen(t);
    await touchDolmen(f);
    h.ticks(f, ticks);
    dieAndRespawn(f);
    h.ticks(f, 12);
    assert.equal(f.spawned.length, 0);
    backAtDolmen(f);
    await touchDolmen(f);
    h.ticks(f, 8);
    assert.equal(form(f)?.getId(), 5353);
  });
}

for (const [beaten, what, box, moments] of [
  [0, "a form's", /^You defeat Nazastarool/, [0, 1, 2, 3]],
  [2, "the ghost's", /^You hear a disembodied voice/, [0, 1]],
]) {
  // From the tick the form's death ends: a death box is due five ticks later, the curse two.
  for (const ticks of moments) {
    test(`Nazastarool: the player's death ${ticks} ticks after ${what}: no box follows them out, and the dolmen goes on from it`, async (t) => {
      const f = atDolmen(t, beaten);
      await touchDolmen(f);
      h.ticks(f, 8);
      killForm(f);
      h.ticks(f, ticks);
      assert.equal(h.shown(f), null, "control: before the box");
      dieAndRespawn(f);
      h.ticks(f, 12);
      assert.equal(h.shown(f), null, "no box in Lumbridge");
      assert.equal(f.said.some((line) => box.test(line.text)), false, JSON.stringify(f.said));
      assert.equal(f.spawned.length, 1);
      backAtDolmen(f);
      if (beaten === 0) {
        await touchDolmen(f);
        h.ticks(f, 8);
        assert.equal(form(f)?.getId(), 5354, "the skeleton next");
      } else {
        await objectClick(f, DOLMEN, 2);
        assert.equal(h.shown(f)?.text, "You see something appear on the dolmen.");
      }
    });
  }
}

/** The recorded clicks between a form's death animation and its box that open the dolmen's box: ticks since the rise, since the animation. */
const DOLMEN_CLICKS = [
  ["be4024c7 t2319", 1, 54, 5],
  ["be4024c7 t2410", 2, 84, 2],
  ["961aabd8 t746", 0, 98, 3],
  ["961aabd8 t814", 1, 58, 4],
];
for (const [tick, beaten, sinceRise, sinceFall] of DOLMEN_CLICKS) {
  test(`Nazastarool: the dolmen ${sinceFall} ticks after form ${beaten + 1} falls, ${sinceRise} after it rose, gives its box (${tick})`, async (t) => {
    const f = atDolmen(t, beaten);
    await touchDolmen(f);
    for (let i = 0; i < 10 && !form(f); i++) h.tick(f);
    const npc = form(f);
    const rose = f.tick;
    let fell = null;
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { fell ??= f.tick; return animate(animation); };
    h.ticks(f, sinceRise - sinceFall - 1);
    strike(npc, f.player);
    h.ticks(f, sinceFall);
    await objectClick(f, DOLMEN, 1);
    assert.deepEqual([f.tick - rose, f.tick - fell], [sinceRise, sinceFall], "control: the recorded ticks");
    assert.equal(lines(f).includes(SILENT), false);
    assert.match(h.shown(f)?.text ?? "", /^You touch the dolmen/);
    // Its own box comes all the same, at its tick, and one next form after it.
    h.ticks(f, (beaten === 2 ? 4 : 7) - sinceFall);
    assert.match(h.shown(f)?.text ?? "", beaten === 2 ? /^You hear a disembodied voice/ : /^You defeat Nazastarool/);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual(f.spawned.map((form) => form.getId()), [5353, 5354, 5355].slice(beaten, beaten + 2));
    h.ticks(f, 8);
    assert.equal(f.cameraResetAt - rose - sinceRise, 11, "the shake ends 11 ticks after the box (be4024c7 t2330, t2421; 961aabd8 t757, t825)");
  });
}

/** Opens the dolmen's box and returns its tick. */
async function openDolmen(f) {
  await objectClick(f, DOLMEN, 2);
  assert.match(h.shown(f)?.text ?? "", /^You touch the dolmen/);
  return f.tick;
}
// Ticks from the box to its continue. He rises six after it here and five or seven in the recordings, an open difference
// (docs/quests/shilo-village/README.md, Not covered), so these test the shake's rule and not a recording's ticks.
for (const wait of [2, 5, 8, 9, 11]) {
  test(`Nazastarool: the dolmen's box continued after ${wait} ticks: the shake ends as he rises, and not before eleven ticks`, async (t) => {
    const f = atDolmen(t);
    const box = await openDolmen(f);
    h.ticks(f, wait - 1);
    await h.continueLine(f);
    assert.equal(f.tick - box, wait, "control: the continue's tick");
    let rose = null;
    for (let i = 0; i < 16; i++) { h.tick(f); if (form(f)) rose ??= f.tick; }
    assert.equal(rose - box, wait + 6, "control: he rose");
    assert.deepEqual([f.cameraResets, f.cameraResetAt - box], [1, Math.max(11, wait + 6)]);
  });
}

test("Nazastarool: the dolmen's box left open: the camera is still again by itself, and a later continue raises him without a shake", async (t) => {
  const f = atDolmen(t);
  const box = await openDolmen(f);
  h.ticks(f, 14);
  assert.deepEqual([f.cameraResets, f.cameraResetAt - box], [1, 12]);
  await h.continueLine(f);
  h.ticks(f, 12);
  assert.equal(f.spawned.length, 1);
  assert.equal(f.cameraResets, 1);
});

test("Nazastarool: a second dolmen box six ticks after the first shakes for its own eleven ticks", async (t) => {
  const f = atDolmen(t);
  await openDolmen(f);
  h.ticks(f, 5);
  const box = await openDolmen(f);
  h.ticks(f, 3);
  await h.continueLine(f);
  h.ticks(f, 16);
  assert.deepEqual([f.cameraResets, f.cameraResetAt - box], [1, 11]);
});

// The ghost is struck dead, falls a tick later, and the curse comes four ticks after that: on the fifth tick.
for (const ticks of [1, 2, 3, 4, 5]) {
  test(`Nazastarool: the dolmen clicked ${ticks} ticks after the ghost is struck dead ${ticks < 5 ? "gives its box" : "(the curse's tick) gives nothing more"}, and the remains are laid once`, async (t) => {
    const f = atDolmen(t, 2);
    await touchDolmen(f);
    h.ticks(f, 8);
    const { ItemOnGroundManager } = h.core;
    const register = ItemOnGroundManager.registerLocation;
    const laid = [];
    t.mock.method(ItemOnGroundManager, "registerLocation", function (player, item, ...rest) {
      if (item.getId() === CORPSE) laid.push(f.tick);
      return register.call(this, player, item, ...rest);
    });
    strike(form(f), f.player);
    const struck = f.tick;
    h.ticks(f, ticks - 1);
    if (ticks < 5) {
      await openDolmen(f);
      assert.equal(f.tick - struck, ticks, "control: the click's tick");
      h.ticks(f, 5 - ticks);
      assert.match(h.shown(f)?.text ?? "", /^You hear a disembodied voice/);
    } else await objectClick(f, DOLMEN, 2);
    h.ticks(f, 8);
    assert.deepEqual(laid.map((tick) => tick - struck), [5]);
    assert.equal(f.spawned.length, 1);
  });
}

test("Nazastarool: the dolmen is silent while a form fights, and the fight goes on", async (t) => {
  for (const beaten of [0, 1, 2]) {
    const f = atDolmen(t, beaten);
    await touchDolmen(f);
    h.ticks(f, 8);
    const npc = form(f);
    await objectClick(f, DOLMEN, 2);
    assert.equal(h.shown(f), null);
    assert.ok(lines(f).includes(SILENT));
    h.ticks(f, 8);
    assert.equal(form(f), npc);
    assert.equal(f.spawned.length, 1);
  }
});

test("Nazastarool: a dead form lies there until its box (be4024c7 t2258, t2321, t2412)", async (t) => {
  for (const beaten of [0, 1, 2]) {
    const f = atDolmen(t, beaten);
    await touchDolmen(f);
    h.ticks(f, 8);
    const npc = form(f);
    const gone = () => h.core.World.getRemoveNPCQueue().includes(npc);
    killForm(f);
    for (let i = 0; i < 10 && !h.shown(f); i++) {
      assert.equal(gone(), false, `form ${beaten + 1}, before the box`);
      h.tick(f);
    }
    assert.ok(h.shown(f), "control: the box");
    assert.equal(gone(), true, `form ${beaten + 1}, with the box`);
  }
});

test("Nazastarool: the dolmen's box, opened as the ghost falls and continued before the curse, raises no fourth form", async (t) => {
  const f = atDolmen(t, 2);
  await touchDolmen(f);
  h.ticks(f, 8);
  strike(form(f), f.player);
  h.tick(f);
  await touchDolmen(f);
  h.ticks(f, 14);
  assert.equal(f.spawned.length, 1);
  assert.match(h.shown(f)?.text ?? "", /^You hear a disembodied voice/);
});

test("Nazastarool: the dolmen's box, opened as a form falls and continued before that death counts, raises the next form once", async (t) => {
  const f = atDolmen(t);
  await touchDolmen(f);
  h.ticks(f, 8);
  strike(form(f), f.player);
  h.tick(f);
  await touchDolmen(f);
  for (let i = 0; i < 14; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.deepEqual(f.spawned.map((npc) => npc.getId()), [5353, 5354]);
});

test("Nazastarool: moved away with the death box open, its continue raises nothing", async (t) => {
  const f = atDolmen(t);
  await touchDolmen(f);
  h.ticks(f, 8);
  killForm(f);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^You defeat Nazastarool/, "control: the box");
  f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.equal(f.spawned.length, 1);
});

test("Nazastarool: the dolmen touched between a death and its box raises one next form, not two", async (t) => {
  const f = atDolmen(t);
  await touchDolmen(f);
  h.ticks(f, 8);
  killForm(f);
  await touchDolmen(f);
  for (let i = 0; i < 14; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.deepEqual(f.spawned.map((npc) => npc.getId()), [5353, 5354]);
});

test("Nazastarool: left before the curse, no curse or remains there; the dolmen has them on the way back", async (t) => {
  const f = atDolmen(t, 2);
  await touchDolmen(f);
  h.ticks(f, 8);
  assert.equal(form(f).getId(), 5355, "control: the ghost");
  killForm(f);
  f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
  h.ticks(f, 8);
  assert.equal(lines(f).some((line) => /curse is upon you/.test(line)), false);
  const remains = () => h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), CORPSE, new h.core.Location(2893, 9487, 0), null);
  assert.equal(remains(), null);
  f.player.moveTo(new h.core.Location(2892, 9486, 0));
  h.ticks(f, 2);
  await objectClick(f, DOLMEN, 2);
  assert.equal(h.shown(f)?.text, "You see something appear on the dolmen.");
  assert.ok(remains());
});

test("Nazastarool: a logout before he rises, or before a death box, leaves nothing to come", async (t) => {
  const early = atDolmen(t);
  await touchDolmen(early);
  early.player.onLogout();
  h.core.World.getPlayers().remove(early.player);
  h.ticks(early, 12);
  assert.equal(early.spawned.length, 0);

  const f = atDolmen(t);
  await touchDolmen(f);
  h.ticks(f, 8);
  killForm(f);
  f.player.onLogout();
  h.core.World.getPlayers().remove(f.player);
  h.ticks(f, 14);
  assert.equal(f.spawned.length, 1);
  assert.equal(h.shown(f), null);
});

test("Nazastarool: no form drops the remains", (t) => {
  for (const npcId of [5353, 5354, 5355]) {
    const event = { npcId, drops: [{ itemId: CORPSE, amount: 1 }, { itemId: 526, amount: 1 }] };
    h.PM.emitCustomEvent("npc-drops:roll", event);
    assert.deepEqual(event.drops.map((d) => d.itemId), [526], `form ${npcId}`);
  }
});

test("the remains taken from the ground: stage 14 and the remains box two ticks on; the dolmen then has nothing new (t4845-4854)", async (t) => {
  const f = h.actor(t, { at: [2892, 9486], stage: STAGE.BONES, beads: true, attributes: { "quest.shilo_village.mechanisms": (1 << 9) | (1 << 10) | (1 << 11) | (3 << 7) } });
  f.player.getInventory().add(new h.core.Item(CORPSE, 1), false);
  h.PM.emitCustomEvent("ground-items:taken", { player: f.player, itemId: CORPSE, amount: 1, source: "pickup" });
  h.tick(f);
  assert.equal(h.stage(f), STAGE.BONES);
  h.ticks(f, 2);
  assert.equal(h.stage(f), STAGE.CORPSE);
  assert.match(h.shown(f)?.text ?? "", /^You take the mummified remains/);
  assert.equal(h.shown(f).who, "ItemStatementDialogue");
  await h.continueLine(f);
  await objectClick(f, DOLMEN, 2);
  h.ticks(f, 2);
  assert.ok(lines(f).includes("You find nothing new on the dolmen."));
});

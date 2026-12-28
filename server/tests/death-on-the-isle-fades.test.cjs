// Run after `yarn build`: node --test tests/death-on-the-isle-fades.test.cjs
//
// Death on the Isle's fades tick by tick, and every way out of them, as two full runs on normal worlds have them: rsprox.net 1695 (world 367) and
// rsprox.com f56c6e47712843e9a9e87cd26aec2db0 (world 310). Real packets, every plugin, the real transcripts.
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/death-on-the-isle.cjs");
const { h, assert, at, tick, actor, varbit } = X;

let core;
before(async () => { ({ core } = await X.setup()); });
after(h.teardown);

/** Ticks on until `done`, and says how many it took. */
function until(f, done, limit = 20) {
  for (let i = 0; i <= limit; i++) { if (done()) return i; tick(f); }
  assert.fail("it never comes");
}

/** Reads on until the `n`th fade out. */
async function toFade(f, open, picks, n = 1) {
  await open(f);
  const outs = () => f.fades.filter(({ out }) => out).length;
  for (let i = 0; i < 400 && outs() < n; i++) if (!await X.goOn(f, picks)) tick(f);
  assert.equal(outs(), n, "it fades out");
}
for (const wait of [0, 1, 3]) test(`a second cutscene keeps its overlay and controls at +${wait}`, async t => {
  const other = require("../plugins/quests/QuestScenes").createQuestScenes(h.PM.createApi("OtherScene"));
  const [who, open, picks] = X.TALKS["the head butler"];
  const f = actor(t, who), player = f.player;
  await toFade(f, open, [...picks]);
  tick(f, wait);
  const tile = at(f), stage = h.stage(f), mount = other.fade(player, true);
  other.controls(player, true, true);
  const count = f.fades.length;
  tick(f, 12);
  assert.ok(player.getPacketSender().getSubInterfaceAt(mount.targetUid) === mount);
  assert.equal(player.isUntargetable(), true);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual([varbit(f, 6719), varbit(f, 542), varbit(f, 12139)], [2, 1, 1]);
  assert.deepEqual([at(f), h.stage(f), f.fades.length], [tile, stage, count]);
  other.controls(player, false);
  other.closeFade(player);
});

for (const [who, open, flag] of [
  [{ stage: 38, at: [1478, 2926, 0] }, f => press(54715, [1477, 2927])(f), "backstage.intro"],
  [{ stage: 18, at: [1446, 9338, 0] }, f => press(X.LOC.STAIRS, [1447, 9338])(f), "wine"],
]) test(`a crossing that required ${flag} still needs it in the dark`, async t => {
  const f = actor(t, { ...who, flags: [flag] });
  await toFade(f, open, []);
  const tile = at(f);
  tick(f);
  f.player.setAttribute(X.flag(flag), false);
  tick(f, 6);
  assert.deepEqual(at(f), tile);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

for (const loss of ["admission", "sword"]) test(`the final fade rechecks ${loss} before returning gear and closing the case`, async t => {
  const f = actor(t, X.stageStep(3)), player = f.player, gear = player.getEquipment();
  const slot = core.Equipment.WEAPON_SLOT, sword = gear.getItems()[slot];
  await toFade(f, X.toActor("Naiatli"), []);
  const tile = at(f);
  tick(f, 2);
  if (loss === "admission") player.setAttribute(X.flag("on.stage"), false);
  else gear.setItem(slot, new core.Item(-1, 0));
  tick(f, 8);
  assert.equal(h.stage(f), 45);
  assert.deepEqual(at(f), tile);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined);
  assert.equal(varbit(f, 6719), 0);
  assert.equal(h.shown(f)?.text, undefined);
  player.setAttribute(X.flag("on.stage"), true);
  gear.setItem(slot, sword);
  f.fades.length = 0;
  await toFade(f, X.toActor("Naiatli"), []);
  tick(f, 4);
  assert.equal(h.stage(f), 49);
  assert.deepEqual(at(f), [1444, 2934, 0]);
});

const TALK = (name) => [X.TALKS[name][0], X.TALKS[name][1], X.TALKS[name][2]];
/** A click on a loc; its fade is read tick by tick. */
const press = (id, [x, y]) => (f) => X.send(f, { type: "object_option", id, x, y, clickType: 1 });
test("the staff exit still needs the held gear when it moves", async t => {
  const f = actor(t, X.TALKS["the head butler"][0]);
  await toFade(f, inVilla, ["Yes."]);
  const tile = at(f);
  tick(f, 2);
  f.player.setAttribute("death-on-the-isle:held-gear", null);
  tick(f, 6);
  assert.deepEqual(at(f), tile);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

// Start with a real Butler swap. Skip the intervening investigation for the exit matrix.
const withGear = (name) => async f => {
  const [who, open] = X.TALKS[name];
  await X.readThrough(f, X.TALKS["the head butler"][1], ["I am."]);
  assert.ok(f.player.getAttribute("death-on-the-isle:held-gear"));
  assert.equal(f.player.getEquipment().getAmount(core.ItemIdentifiers.BUTLERS_TRAY_3), 1);
  f.player.setAttribute(X.STAGE, who.stage);
  for (const key of who.flags) f.player.setAttribute(X.flag(key), true);
  if (who.stage === 45) {
    f.player.setAttribute(X.flag("fight.step"), 3);
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.PROP_SWORD_3, 1));
  }
  f.player.moveTo(new core.Location(...who.at));
  X.login(f);
  tick(f, 3);
  f.fades.length = 0;
  await open(f);
};

const inVilla = async (f) => {
  await X.readThrough(f, X.TALKS["the head butler"][1], ["I am."]);
  f.player.moveTo(new core.Location(1427, 2920, 0));
  f.fades.length = 0;
  tick(f, 2);
  await X.talkTo("HEAD_BUTLER")(f);
};
/** doti head butler, as placed at 1445,2940; shown there once the case is closed. */
const KITCHEN_BUTLER = 14088;
test("the Head Butler in the kitchen lets out a player whose own things are back already, and leaves those alone", async t => {
  const f = actor(t, { stage: 49, at: [1444, 2940, 0] });
  f.player.getInventory().setItem(3, new core.Item(core.ItemIdentifiers.COINS, 25));
  await toFade(f, X.talkTo(KITCHEN_BUTLER), ["Yes."]);
  tick(f, 6);
  assert.deepEqual(at(f), [1426, 2919, 0]);
  assert.equal(h.stage(f), 49);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 25);
  assert.equal(f.player.getAttribute("death-on-the-isle:held-gear") ?? null, null);
  assert.equal(f.player.getAttribute("death-on-the-isle:villa-gear") ?? null, null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

// Exercise the exit with both the staff and the kitchen forms at the stages of the investigation.
for (const stage of [...Array.from({ length: 37 }, (_, i) => i + 14)]) {
  test(`the kitchen Butler follows the available options at stage ${stage} without a hold`, async t => {
    const f = actor(t, { stage, at: [1444, 2940, 0] });
    await X.readThrough(f, X.talkTo(KITCHEN_BUTLER), ["Yes."]);
    tick(f, 6);
    assert.deepEqual(at(f), stage === 49 ? [1426, 2919, 0] : [1444, 2940, 0]);
    assert.equal(h.stage(f), stage);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("losing the uniform before the first entry choice never takes movement or the overlay", async t => {
  const [who, open] = X.TALKS["the head butler"], f = actor(t, who);
  await open(f);
  for (let i = 0; i < 30 && h.shown(f)?.who !== "menu"; i++) if (!await X.goOn(f, [])) tick(f);
  assert.equal(h.stage(f), 12);
  assert.ok(h.shown(f)?.text.includes("I am."));
  f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(-1, 0));
  await h.choose(f, "I am.");
  await X.readThrough(f, async () => {}, []);
  tick(f, 12);
  assert.deepEqual(at(f), [1425, 2919, 0]);
  assert.equal(h.stage(f), 12);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

/** Fade -> [the player, how it starts, the menus' picks, the stage after it, the tile after it, the ticks to the change, which fade of the talk]. */
const FADES = {
  "Adala heads inside": [{ stage: 6, items: X.UNIFORM }, X.talkTo("ADALA"), [], 8, X.PATZI, 3],
  "into the villa": [...TALK("the head butler"), 14, [1434, 2934, 0], 3],
  "out by the staff entrance": [TALK("the head butler")[0], inVilla, ["Yes."], 14, [1426, 2919, 0], 3],
  "the arrest": [TALK("the head butler")[0], withGear("the man on the floor"), [], 20, [1438, 2938, 0], 3],
  "out of the room": [...TALK("the man on the floor"), 22, [1438, 2940, 0], 3, 2],
  "everyone upstairs": [...TALK("the evidence"), 28, null, 3],
  "Adala escorted away": [{ stage: 32, at: X.TOP, flags: X.ASKED }, X.toActor("Hutza"), [], 33, null, 3],
  "the others leave": [{ stage: 32, at: X.TOP, flags: X.ASKED }, X.toActor("Hutza"), [], 34, null, 3, 2],
  "onto the stage": [...TALK("the killer named"), 42, X.ON_STAGE, 3],
  "off the stage": [TALK("the head butler")[0], withGear("Naiatli, the last stand"), [], 49, [1444, 2934, 0], 3],
  "into backstage": [{ stage: 38, at: [1478, 2926, 0], flags: ["backstage.intro"] }, press(54715, [1477, 2927]), [], 38, [1468, 9328, 0], 2],
  "backstage stairs": [{ stage: 40, at: X.BACKSTAGE, flags: ["backstage.intro"] }, press(54717, [1469, 9327]), [], 40, null, 2],
  "down to the cellar": [{ stage: 16, at: [1448, 2938, 0] }, press(X.LOC.CELLAR, [1447, 2938]), [], 18, [1446, 9338, 0], 2],
  "up from the cellar": [{ stage: 22, at: [1446, 9338, 0] }, press(X.LOC.STAIRS, [1447, 9338]), [], 22, [1450, 2938, 0], 2],
};

for (const [name, [who, open, picks, stage, tile, change, n]] of Object.entries(FADES)) {
  test(`${name}: opening a bank at fade-out keeps the bank and releases movement`, async t => {
    const f = actor(t, who);
    await toFade(f, open, [...picks], n);
    const was = [at(f), h.stage(f), X.items(f)];
    f.player.getBank(0).open();
    tick(f, 8);
    assert.deepEqual([at(f), h.stage(f), X.items(f)], was);
    assert.ok(X.WINDOWS["a bank"][1](f));
    assert.equal(f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });

  // 1695 and f56c6e47712843e9a9e87cd26aec2db0: out, the minimap off a tick later, the change, and in a tick after it.
  test(`${name}: out, the minimap off, the change, and in`, async (t) => {
    const f = actor(t, who);
    await toFade(f, open, [...picks], n);
    const from = f.fades.at(-1).tick, was = [h.stage(f), at(f)];
    while (f.tick < from + change + 1) {
      const moved = f.tick - from >= change;
      assert.equal(varbit(f, 6719), f.tick > from ? 2 : 0, `minimap at T+${f.tick - from}`);
      if (!moved) assert.deepEqual(at(f), was[1], `the tile at T+${f.tick - from}`);
      else if (tile) assert.deepEqual(at(f), tile, "the tile after the change");
      if (moved) assert.equal(h.stage(f), stage, "the stage after the change");
      tick(f);
    }
    assert.equal(varbit(f, 6719), 0);
    assert.deepEqual(X.fadesSince(f, from), [[0, "out"], [change + 1, "in"]]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    if (stage === 20 || stage === 49) {
      // Only Continue packets from here. Neither conversation needs another guard click.
      await X.readThrough(f, async () => {}, []);
      if (stage === 20) {
        assert.equal(h.stage(f), 22);
        assert.equal(X.pack(f, core.ItemIdentifiers.CASE_FILE), 1);
        assert.deepEqual(f.fades.map(fade => fade.out), [true, false, true, false]);
      } else {
        assert.equal(h.stage(f), 50);
        assert.equal(f.player.getAttribute("death-on-the-isle:held-gear"), null);
        for (const id of X.UNIFORM()) assert.equal(f.player.getEquipment().getAmount(id), 1);
      }
    }
  });

  test(`${name}: a shove releases the fade's hold but a later hold survives`, async () => {
    for (const wait of [0, 1]) for (const newer of [false, true]) await X.each(async t => {
      const f = actor(t, who), queue = f.player.getMovementQueue();
      await toFade(f, open, [...picks], n);
      tick(f, wait);
      const was = X.state(f);
      if (newer) {
        queue.setBlockMovement(true);
        f.player.getBank(0).open();
      } else X.force(f);
      tick(f, 24);
      assert.equal(f.player.getForceMovement() == null, true);
      assert.equal(queue.isMovementBlocked(), newer);
      assert.deepEqual(X.state(f), was);
      assert.equal(varbit(f, 6719), 0);
      if (newer) assert.ok(X.WINDOWS["a bank"][1](f));
    });
  });

  test(`${name}: another dialogue cancels the move, and a replacement mount survives`, async () => {
    for (const replace of [true, false]) await X.each(async t => {
      const f = actor(t, who), sender = f.player.getPacketSender(), slot = (161 << 16) | 1;
      await toFade(f, open, [...picks], n);
      const was = X.state(f), had = X.items(f), tile = at(f);
      const other = replace && X.replaceTalk(f, "another dialogue");
      if (!replace) {
        sender.mountSubInterface(slot, 134, 1);
        // Stay on the tile so the mount alone must stop the fade.
      }
      tick(f, 12);
      assert.deepEqual(X.state(f), was);
      assert.deepEqual(X.items(f), had);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      if (other) {
        assert.deepEqual(at(f), tile);
        X.stillUp(f, other, name);
      } else assert.equal(sender.getSubInterfaceAt(slot)?.groupId, 134);
    });
  });

  test(`${name}: a stage change or same-tile move cancels the pending move`, async () => {
    for (const stage of [true, false]) await X.each(async t => {
      const f = actor(t, who);
      await toFade(f, open, [...picks], n);
      tick(f, change - 1);
      const tile = at(f);
      if (stage) f.player.setAttribute(X.STAGE, 2);
      else f.player.moveTo(f.player.getLocation().clone());
      const before = h.stage(f);
      tick(f, 8);
      assert.deepEqual(at(f), tile);
      assert.equal(h.stage(f), before);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    });
  });

  // Ours: no public recording breaks off a fade.
  test(`${name}: taken away in the dark, nothing more of it comes`, async () => {
    for (const [index, [exit, leave]] of Object.entries({ ...X.AWAY, "a logout": X.logout }).entries()) for (let wait = index % 2; wait <= change; wait += 2) {
      await X.each(async (t) => {
        const f = actor(t, who), what = `${exit} at T+${wait}`;
        await toFade(f, open, [...picks], n);
        tick(f, wait);
        const was = X.state(f), fades = f.fades.length;
        await leave(f);
        tick(f, 14);
        assert.deepEqual(X.state(f), was, what);
        assert.equal(f.fades.length, fades, `${what}: no fade in`);
        if (exit === "a logout") return;
        assert.ok(X.near(f, X.LUMBRIDGE), `${what}: at ${at(f)}`);
        X.free(f, what);
      });
    }
  });

  test(`${name}: a walk, Escape, the run orb, an emote and a side tab do not break it`, async () => {
    for (const [index, [exit, leave]] of Object.entries(X.CLICKS).entries()) await X.each(async (t) => {
      const f = actor(t, who), what = `${exit} at T+${index % (change + 1)}`;
      await toFade(f, open, [...picks], n);
      const from = f.fades.at(-1).tick;
      tick(f, index % (change + 1));
      await leave(f);
      until(f, () => f.tick >= from + change + 1);
      assert.equal(h.stage(f), stage, what);
      if (tile) assert.deepEqual(at(f), tile, what);
      assert.deepEqual(X.fadesSince(f, from), [[0, "out"], [change + 1, "in"]], what);
    });
  });
}

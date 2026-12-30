// Shared by tests/underground-pass-scene-exits*.test.cjs: a timed scene or obstacle run of the quest taken through every
// exit (underground-pass-exits-harness.cjs) by real clicks, packets, plugins, cache and map.
//
// A scene: { stage, at, items, worn, bits, start(f) }; `random`: the roll it is given; `box`: it plays under a box of its own,
// so a window or another box over that ends it; `camera`: it moves the camera; `oneAtATime`: its loc serves one player at a time.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, ITEM, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");

const BUSY = 12393, MINIMAP = 6719, ATMOSPHERE = (161 << 16) | 1;
const VARROCK = [3212, 3424, 0];
let core;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");
const exits = require("./underground-pass-exits-harness.cjs")(() => core);
const { LEAVE, CLICKS, TELEPORTS, WINDOWS } = exits;

function setup(regions) {
  before(async () => {
    core = await H.boot();
    for (const [x, y] of [...regions, exits.LUMBRIDGE, VARROCK]) core.RegionManager.loadMapFiles(x, y);
  });
  after(() => H.shutdown());
}

const click = (id, tile, clickType = 1) => (f) => H.objectOption(f, id, tile, clickType);
const use = (item, id, tile) => (f) => H.useOnObject(f, item, id, tile);
const useNow = (item, objectId, [x, y]) => async (f) => {
  const slot = f.player.getInventory().getSlotForItemId(item);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId: item, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  H.tick(f);
};
const answered = (start, option) => async (f) => {
  await start(f);
  for (let i = 0; i < 6 && H.shown(f)?.who !== "menu"; i++) if (H.shown(f)) await H.continueLine(f); else H.tick(f);
  await H.choose(f, option);
};
const count = (f, id) => f.player.getInventory().getAmount(id);
const xyz = (f) => H.xy(f.player.getLocation());
const bits = (f) => Number(f.player.getAttribute(BITS_ATTRIBUTE)) | 0;
/** What the quest gave or took: the stage, varp 162 and the pack, less the fare for the teleports. */
const FARE_IDS = new Set([563, 554, 556, 8007]);
const state = (f) => JSON.stringify([upass().getStage(f.player), bits(f), f.player.getInventory().getItems()
  .filter((item) => item?.getId() > 0 && !FARE_IDS.has(item.getId())).map((item) => [item.getId(), item.getAmount()])]);
const progress = (f) => `${upass().getStage(f.player)} ${bits(f)}`;
const inPass = (f) => { const [x, y] = xyz(f); return (y > 9500 && y < 9960) || (x >= 2100 && x <= 2200 && y >= 4540 && y <= 4760); };
const said = (f) => f.messages.map(({ text }) => String(text)).filter((text) => !/new music track|you are dead|run energy/i.test(text));

/** The scene begun: up to the first busy, and `ticks` more. */
async function underway(t, scene, ticks = 0) {
  const f = H.actor(t, { at: scene.at, items: scene.items ?? [], worn: scene.worn ?? [] });
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [[core.Skill.HITPOINTS, 90], [core.Skill.AGILITY, 60], [core.Skill.THIEVING, 60], [core.Skill.RANGED, 60]]) {
    skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  }
  if (scene.arrows) f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  exits.fare(f);
  upass().setStage(f.player, scene.stage);
  f.player.setAttribute(BITS_ATTRIBUTE, scene.bits ?? 0);
  if (scene.regicide) QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "regicide").setStage(f.player, scene.regicide);
  f.varbits = new Map();
  f.camera = 0;
  const sender = f.player.getPacketSender(), varbit = sender.sendVarbit.bind(sender), reset = sender.sendCameraReset.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { f.varbits.set(id, value); return varbit(id, value, ...rest); };
  sender.sendCameraReset = (...args) => { f.camera++; return reset(...args); };
  const random = Math.random;
  if (scene.random !== undefined) {
    Math.random = () => scene.random;
    t.after(() => { Math.random = random; });
  }
  await scene.start(f);
  const has = () => f.varbits.get(BUSY) === 1 || f.player.getMovementQueue().isMovementBlocked();
  for (let i = 0; i < 8 && !has(); i++) H.tick(f);
  assert.ok(has(), "the scene has the player");
  H.ticks(f, ticks);
  return f;
}

/** Nothing of a scene is left on the player: movement, busy, its fade, the minimap, a box without a Continue. */
function free(f, what) {
  const sender = f.player.getPacketSender();
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, `${what}: they can walk`);
  assert.equal(f.varbits.get(BUSY) ?? 0, 0, `${what}: busy is down`);
  assert.equal(sender.getSubInterfaceAt(ATMOSPHERE), undefined, `${what}: the fade is down`);
  assert.notEqual(f.varbits.get(MINIMAP), 2, `${what}: the minimap is back`);
  assert.ok(!sender.isChatboxHeld?.(), `${what}: no box is held open`);
}

/** The scene left to itself: how long it is, and how it ends. */
const LONG = 32;
const alones = new Map();
async function whole(t, scene) {
  if (!alones.has(scene)) alones.set(scene, await play(t, scene));
  return alones.get(scene);
}
async function play(t, scene) {
  const f = await underway(t, scene);
  let length = 0;
  for (let i = 1; i <= LONG; i++) {
    if (f.player.getMovementQueue().isMovementBlocked() || (f.varbits.get(BUSY) === 1 && !H.shown(f))) length = i;
    H.tick(f);
  }
  const shown = H.shown(f)?.text ?? null;
  await H.finishChat(f);
  H.ticks(f, 2);
  free(f, "left to itself");
  length = Math.max(length, 1);
  return { length, after: length + 6, state: state(f), at: xyz(f), shown };
}

/** The tests of every scene of `SCENES`, by every exit. */
function takeThroughExits(SCENES) {
  for (const [name, scene] of Object.entries(SCENES)) {
    test(`${name}: nothing takes a player out of it and leaves a part of it running`, async (t) => {
      const { length, after } = await whole(t, scene);
      for (const [way, leave] of Object.entries(LEAVE)) for (let ticks = 0; ticks < length; ticks++) {
        const what = `${way}, ${ticks} ticks in`;
        const f = await underway(t, scene, ticks);
        const before = xyz(f);
        await leave(f);
        const had = state(f), progressed = progress(f), from = xyz(f), words = said(f).length;
        H.ticks(f, 3);
        assert.equal(state(f), had, `${what}: nothing is given or taken after it`);
        assert.equal(f.player.getPacketSender().getSubInterfaceAt(ATMOSPHERE), undefined, `${what}: the fade is down`);
        if (scene.camera) assert.ok(f.camera > 0 || ticks === 0, `${what}: the camera is given back`);
        H.ticks(f, Math.max(after, 10));
        if (way === "moved away" || way === "moved to their own tile" || way === "a forced move") {
          // The forced move is six ticks long and lands a tile south of where it began.
          assert.deepEqual(xyz(f), way === "a forced move" ? [from[0], from[1] - 1, from[2]] : from, `${what}: nothing moves them again`);
          assert.deepEqual(said(f).slice(words), [], `${what}: nothing more is said`);
        }
        if (/teleport|death/.test(way)) assert.ok(!inPass(f) && (before[1] < 9000 ? xyz(f)[0] > 2700 || way === "a death" : true), `${what}: they are where it takes them, not ${xyz(f)}`);
        if (way === "a death") {
          // The death's own: what is lost, and the words that follow.
          assert.equal(progress(f), progressed, `${what}: no progress`);
          f.player.getPacketSender().sendInterfaceRemoval();
        } else {
          assert.equal(state(f), had, `${what}: still nothing`);
          assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${what}: no box follows`);
        }
        H.tick(f);
        free(f, what);
      }
    });

    test(`${name}: a server stop at any tick of it, called off, leaves the player fit to play on`, async (t) => {
      const alone = await whole(t, scene);
      for (let ticks = 0; ticks < alone.length; ticks++) {
        const what = `stopped ${ticks} ticks in`, f = await underway(t, scene, ticks), had = state(f);
        H.PM.emitServerShutdown({});
        H.ticks(f, alone.after);
        await H.finishChat(f);
        H.ticks(f, 2);
        free(f, what);
        const now = state(f);
        if (now === alone.state || now !== had || scene.once) continue;
        // What it gives is still to be had.
        f.player.moveTo(new core.Location(...scene.at));
        f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 90, false);
        H.ticks(f, 2);
        await scene.start(f);
        H.ticks(f, alone.after + 4);
        await H.finishChat(f);
        H.ticks(f, 2);
        free(f, `${what}, and begun again`);
        assert.equal(state(f), alone.state, `${what}, and begun again`);
      }
    });

    test(`${name}: the player's own clicks change nothing in it`, async (t) => {
      const alone = await whole(t, scene);
      for (const [way, press] of Object.entries({ ...CLICKS, ...TELEPORTS })) for (const ticks of new Set([0, alone.length >> 1])) {
        if (ticks > alone.length - 2) continue; // it is over as the click is heard
        const f = await underway(t, scene, ticks), what = `${way}, ${ticks} ticks in`;
        await press(f);
        H.ticks(f, alone.after - ticks);
        assert.equal(H.shown(f)?.text ?? null, alone.shown, `${what}: it ends as it does`);
        await H.finishChat(f);
        H.ticks(f, 2);
        assert.deepEqual([state(f), xyz(f)], [alone.state, alone.at], what);
        free(f, what);
      }
    });

    test(`${name}: another feature's window or box stays up unless movement closes a make menu`, async (t) => {
      const alone = await whole(t, scene);
      for (const [way, [open, up]] of [...Object.entries(WINDOWS), ["another box", [exits.otherBox, exits.otherUp]]]) {
        const ticks = Math.min(1, alone.length - 1), what = `${way}, ${ticks} ticks in`;
        const f = await underway(t, scene, ticks), had = state(f);
        await open(f);
        assert.ok(up(f), `${what}: it opens`);
        const serial = f.player.getTeleportSerial();
        H.ticks(f, alone.after);
        // Mobile.moveTo closes unanswered creation menus (#11383), even on a scene's own move.
        if (way === "a make menu" && f.player.getTeleportSerial() !== serial) {
          assert.equal(f.player.getCreationMenu(), null, what);
          assert.equal(f.player.getPacketSender().isSubInterfaceOpen(270), false, what);
        } else assert.ok(up(f), `${what}: it is still up`);
        assert.equal(state(f), scene.box ? had : scene.camera ? had : alone.state, what);
        if (way === "another box") await H.continueLine(f);
        else await exits.send(f, { type: "interface_close" });
        f.player.getPacketSender().sendInterfaceRemoval();
        H.ticks(f, 2);
        if (way === "the bank" || way === "a modal") f.varbits.set(BUSY, f.varbits.get(BUSY) ?? 0);
        free(f, what);
      }
    });

    test(`${name}: a logout in the middle of it leaves nobody held and the world as it was`, async (t) => {
      const alone = await whole(t, scene), { length, after } = alone;
      const f = await underway(t, scene, length >> 1), other = H.actor(t, { at: scene.at });
      const had = state(f);
      H.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      core.TaskManager.cancelTasks(f.player);
      core.World.getPlayers().remove(f.player);
      H.ticks(other, after);
      // A crossing is finished for a player who logs out on it (ObstacleRunner), with all that comes with being across.
      assert.ok([had, alone.state].includes(state(f)), `${state(f)} after it`);
      const next = await underway(t, scene);
      H.ticks(next, after);
      await H.finishChat(next);
      H.tick(next);
      free(next, "the next player's go");
    });
  }

  test("two players in one scene: one leaving it does not touch the other", async (t) => {
    for (const [name, scene] of Object.entries(SCENES)) {
      if (scene.oneAtATime) continue;
      const alone = await whole(t, scene), a = await underway(t, scene), b = await underway(t, scene).catch((error) => assert.fail(`${name}: ${error.message}`));
      LEAVE["moved away"](a);
      H.ticks(b, alone.after);
      await H.finishChat(b);
      H.ticks(b, 2);
      assert.equal(state(b), alone.state, name);
      free(b, name);
    }
  });
}

module.exports = {
  H, STAGE, BIT, ITEM, exits, setup, upass, click, use, useNow, answered, count, xyz, state, underway, free, takeThroughExits,
  get core() { return core; },
};

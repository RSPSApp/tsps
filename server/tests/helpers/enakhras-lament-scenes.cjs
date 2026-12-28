// The scenes of Enakhra's Lament and every way to break into them, for the tests that leave one, click in one or open another
// chat over one, on every tick of it. Real players, packets, maps and every plugin.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { h, LUMBRIDGE, VARROCK, CLICKS, TELEPORTS, where, send, equip, die, logout } = require('./enakhras-lament-exits.cjs');
const temple = require('../enakhras-lament-temple.cjs');

const Q = 'quest.enakhras_lament.';
const QUEST = 1560, BUSY = 12393, FADE = 174, FREED = 1 << 29, WALL_PLACED = 1 << 17;
/** The quest's own value of varbit 1560 for the stages below. */
const QUEST_VALUE = { 9: 10, 10: 20, 12: 20, 14: 20, 15: 30, 16: 40, 17: 50, 18: 60, 19: 60, 20: 70 };
const I = new Proxy({}, { get: (_, name) => h.core.ItemIdentifiers[name] });

async function setup() {
  h.key = 'enakhras_lament';
  // These long files let a star land: the world's noticeboard save stays as it was.
  require('../../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925], [3128, 9326], [3079, 9335], [3079, 9297], [3128, 9287], [3104, 9312], [3104, 9292], LUMBRIDGE, VARROCK], { definitions: true });
  temple.spawnTemple();
}

const sent = (f, id) => f.player.getPacketSender().getVarbit(id) ?? 0;
const held = (f) => f.player.getMovementQueue().blockMovement;
const amount = (f, id) => f.player.getInventory().getAmount(id);
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();
const useOn = (f, objectId, [x, y], itemId) => h.dispatch(f, {
  type: 'item_on_object', objectId, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16,
});
async function continueUntilHeld(f) {
  for (let i = 0; i < 14 && !held(f); i++) await h.continueLine(f);
  assert.ok(held(f), 'the scene holds the player');
}
const door = (id, tile, at, item) => ({
  stage: 12, at, items: () => [I[item]], ends: 12, seen: (f) => amount(f, I[item]) === 0,
  async start(f) { await h.clickObject(f, id, tile); await continueUntilHeld(f); },
});
/** Casts Crumble Undead at the first boneguard. */
async function castCrumble(f) {
  const { CacheDefinitions, CombatSpells, Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  for (const rune of CombatSpells.getCombatSpellByName('Crumble Undead').itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  const widget = CacheDefinitions.getSpellByName('Crumble Undead');
  h.tick(f);
  await f.connection.dispatch([{ type: 'spell_on_npc', targetIndex: temple.shownAs(f, 3570).getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  f.connection.processTurnPackets();
}
async function crumble(f) {
  await castCrumble(f);
  for (let i = 0; i < 4 && !held(f); i++) h.tick(f);
  assert.ok(held(f), 'the scene holds the player');
}

/**
 * Each scene: how it starts, how many ticks it takes, the stage it starts and ends at, and `seen`: whether it has had its
 * outcome (`over`: it is over, its outcome to come). `takes`: the one whose first tick takes the head, so every way out of it goes on to the temple.
 */
const SCENES = {
  'the fall': {
    stage: 9, at: [3191, 2925, 0], items: () => [I.STONE_HEAD], attributes: { [`${Q}head-choice`]: 1, [`${Q}head-made`]: 1 }, ticks: 22, ends: 10, takes: true,
    seen: (f) => h.stage(f) === 10,
    async start(f) { await h.talk(f, [...h.core.World.getNpcs()].find((npc) => npc.getId() === 6150)); await continueUntilHeld(f); },
  },
  'the north door': { ticks: 20, ...door(11066, [3126, 9337], [3127, 9337, 0], 'STONE_RIGHT_ARM') },
  'the north-west door': { ticks: 42, ...door(11068, [3079, 9334], [3079, 9335, 0], 'STONE_LEFT_LEG') },
  'the south-west door': { ticks: 39, ...door(11064, [3082, 9287], [3081, 9287, 0], 'STONE_LEFT_ARM') },
  'the south-east door': { ticks: 28, ...door(11070, [3129, 9290], [3129, 9289, 0], 'STONE_RIGHT_LEG') },
  'the pedestal': {
    stage: 14, at: [3103, 9312, 1], items: () => [I.STONE_HEAD_5], ticks: 30, ends: 15, seen: (f) => amount(f, I.STONE_HEAD_5) === 0 || h.stage(f) === 15,
    async start(f) { await useOn(f, 10987, [3104, 9312], I.STONE_HEAD_5); await continueUntilHeld(f); },
  },
  'the last scene': {
    stage: 19, at: [3105, 9296, 1], attributes: { [`${Q}bits`]: FREED, [`${Q}wall-taken`]: 3 }, ticks: 62, ends: 20, seen: (f) => h.stage(f) === 20,
    over: (f) => !held(f), // the quest completes two ticks after its last one
    async start(f) { await h.talk(f, temple.shownAs(f, 3578)); await continueUntilHeld(f); },
  },
  'the first boneguard': { stage: 16, at: [3104, 9314, 2], ticks: 9, ends: 17, seen: (f) => h.stage(f) === 17, start: crumble },
  'the climb over its bones': {
    stage: 17, at: [3104, 9308, 2], ticks: 6, ends: 17, seen: () => true, // they are across from the click on
    async start(f) {
      h.ticks(f, 2);
      await f.connection.dispatch([{ type: 'npc_option', index: temple.shownAs(f, 3571).getIndex(), clickType: 1 }]);
      for (let i = 0; i < 6 && !held(f); i++) h.tick(f);
      assert.ok(held(f), 'the scene holds the player');
    },
  },
  'the change to Akthanakos': {
    stage: 19, at: [3103, 9296, 1], attributes: { [`${Q}wall-taken`]: 3, [`${Q}boneguard-heard`]: 1 }, ticks: 3, ends: 19, seen: (f) => sent(f, 1606) === 1,
    async start(f) { await h.talk(f, temple.shownAs(f, 3577)); await continueUntilHeld(f); },
  },
};

async function started(t, scene) {
  t.mock.method(h.core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => true); // the dice only
  const f = h.actor(t, { stage: scene.stage, at: scene.at, items: scene.items?.() ?? [], attributes: scene.attributes ?? {} });
  await scene.start(f);
  return f;
}
const walk = async (f) => {
  const from = where(f);
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    await f.connection.dispatch([{ type: 'move', worldX: from[0] + dx, worldY: from[1] + dy, modifierFlags: 0, run: false }]);
    h.ticks(f, 2);
    if (where(f).join() !== from.join()) return true;
  }
  return false;
};
/** The player has everything back that a scene takes. */
async function assertFree(f, label) {
  const sender = f.player.getPacketSender();
  assert.deepEqual([held(f), sent(f, BUSY), sent(f, 542), sent(f, 6719), f.player.getNpcTransformationId(), f.player.isUntargetable?.() ?? false],
    [false, 0, 0, 0, -1, false], label);
  assert.equal(sender.isSubInterfaceOpen?.(FADE) ?? false, false, `${label}: the screen`);
  assert.equal(sent(f, QUEST), QUEST_VALUE[h.stage(f)], `${label}: varbit 1560 at stage ${h.stage(f)}`);
  assert.ok(await walk(f), `${label}: can walk`);
}
const items = (f) => f.player.getInventory().getItems().map((item) => item?.getId()).filter((id) => id > 0).join();

/** Where the player is, whether they are held, run and have a line up, and what they carry and have done. */
const state = (f) => [where(f), held(f), f.player.isRunningReturn(), h.shown(f)?.text ?? null, chat(f), h.stage(f), items(f)];

/** Defines the tests that break into this scene on every tick of it, in every way. */
function interruptEveryTick(name) {
  const scene = SCENES[name];
  const plays = async (t, leave, check) => {
    for (let tick = 0; tick < scene.ticks; tick++) {
      const f = await started(t, scene);
      h.ticks(f, tick);
      const already = scene.seen(f) || (scene.over?.(f) ?? false), before = { stage: h.stage(f), items: items(f) };
      await leave(f);
      await check(f, `tick ${tick}`, already, before);
    }
  };

  test(`${name}: a death on any tick takes, gives and finishes nothing, and holds the player to its respawn`, async (t) => {
    await plays(t, die, async (f, label, already, before) => {
      for (let i = 0; i < 12 && (f.player.isDyingReturn() || i === 0); i++) {
        h.tick(f);
        if (!f.player.isDyingReturn()) break;
        assert.ok(held(f), `${label}: held while dying`);
        assert.equal(chat(f), -1, `${label}: no line on the dying`);
        assert.equal(items(f), before.items, `${label}: nothing taken or given`);
        if (!scene.takes) assert.equal(h.stage(f), before.stage, `${label}: nothing moves on`);
      }
      assert.equal(f.player.isDyingReturn(), false, label);
      h.ticks(f, 3);
      assert.notDeepEqual(where(f), scene.at, `${label}: respawned`);
      assert.equal(h.stage(f), scene.takes ? scene.ends : before.stage, label);
      if (!already && !scene.takes) assert.equal(scene.seen(f), false, label);
      await assertFree(f, label);
    });
  });

  test(`${name}: moved away on any tick, with whatever was open closed, the player is free there`, async (t) => {
    for (const to of [LUMBRIDGE, null]) {
      await plays(t, (f) => {
        const [x, y, z] = where(f);
        f.player.moveTo(new h.core.Location(...(to ?? [x, y + 1, z])));
        f.player.getPacketSender().sendInterfaceRemoval();
      }, async (f, label, already) => {
        h.ticks(f, 2);
        if (!to && f.player.getPrivateArea() !== null) {
          // One tile inside the scene's own copy does not leave it: it plays to its end, and lets them go.
          for (let i = 0; i < scene.ticks + 4 && held(f); i++) h.tick(f);
          h.ticks(f, 3);
          assert.ok(scene.seen(f), `${label}: seen to its end`);
          assert.equal(h.stage(f), scene.ends, label);
          return assertFree(f, label);
        }
        if (to) assert.deepEqual([where(f), f.player.getPrivateArea() === null], [to, true], label);
        assert.ok(await walk(f), `${label}: can walk at once`);
        if (!already && !scene.takes && to) assert.equal(scene.seen(f), false, label);
        h.ticks(f, 4);
        await assertFree(f, label);
      });
    }
  });

  test(`${name}: a logout on any tick leaves it to be played again`, async (t) => {
    await plays(t, (f) => {
      logout(f);
      f.online = f.player.isRegistered;
      f.player.isRegistered = () => false;
    }, async (f, label, already) => {
      h.ticks(f, 5);
      f.player.isRegistered = f.online;
      if (!already) assert.equal(h.stage(f), scene.stage, `${label}: nothing runs on`);
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      if (scene.takes) assert.equal(h.stage(f), scene.ends, label);
      else if (!already) assert.equal(scene.seen(f), false, label);
    });
  });

  /** All of the scene, tick by tick, as the player has it, with a click on each tick of it. */
  const watch = async (t, packet = null) => {
    const f = await started(t, { ...scene, async start(actor) { equip(actor); await scene.start(actor); } }), seen = [];
    const sender = f.player.getPacketSender(), close = sender.sendInterfaceRemoval;
    let closed = 0;
    sender.sendInterfaceRemoval = function (...args) { closed++; return close.apply(this, args); };
    for (let tick = 0; tick < scene.ticks; tick++) {
      if (packet && held(f)) await send(f, packet(f));
      seen.push([...state(f), closed]);
      h.tick(f);
      seen.push([...state(f), closed]);
    }
    for (let i = 0; i < 4 && h.shown(f); i++) await h.continueLine(f);
    h.ticks(f, 3);
    assert.ok(scene.seen(f), 'seen to its end');
    assert.equal(h.stage(f), scene.ends);
    return seen;
  };
  let undisturbed = null;
  for (const [click, packet] of Object.entries({ ...CLICKS, ...TELEPORTS })) {
    test(`${name}: ${click} on any tick changes nothing of it`, async (t) => {
      undisturbed ??= await watch(t);
      const seen = await watch(t, packet);
      for (const [i, expected] of undisturbed.entries()) assert.deepEqual(seen[i], expected, `tick ${i >> 1}`);
    });
  }
}

module.exports = { Q, FREED, BUSY, WALL_PLACED, I, SCENES, setup, started, castCrumble, interruptEveryTick, sent, held, amount, chat, items, state, useOn, assertFree };

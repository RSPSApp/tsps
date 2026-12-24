// Run after `yarn build`: node --test tests/enakhras-lament-interruptions.test.cjs
//
// Every scene of Enakhra's Lament, broken into on every tick of it: a real death, a move away, a logout, and the clicks a
// player held in a scene can still send. No public recording shows any of these; what must hold is that nothing is taken, given
// or finished by a scene that was not seen to its end, and that the player always gets their controls back.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { h, LUMBRIDGE, VARROCK, CLICKS, TELEPORTS, where, near, send, equip, die, logout } = require('./helpers/enakhras-lament-exits.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const Q = 'quest.enakhras_lament.';
const QUEST = 1560, BUSY = 12393, FADE = 174, FREED = 1 << 29, WALL_PLACED = 1 << 17;
/** The quest's own value of varbit 1560 for the stages below. */
const QUEST_VALUE = { 9: 10, 10: 20, 12: 20, 14: 20, 15: 30, 16: 40, 17: 50, 18: 60, 19: 60, 20: 70 };
let I;

before(async () => {
  h.key = 'enakhras_lament';
  await h.setup([[3190, 2925], [3128, 9326], [3079, 9335], [3079, 9297], [3128, 9287], [3104, 9312], [3104, 9292], LUMBRIDGE, VARROCK], { definitions: true });
  temple.spawnTemple();
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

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
async function crumble(f) {
  const { CacheDefinitions, CombatSpells, Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  for (const rune of CombatSpells.getCombatSpellByName('Crumble Undead').itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  const widget = CacheDefinitions.getSpellByName('Crumble Undead');
  h.tick(f);
  await f.connection.dispatch([{ type: 'spell_on_npc', targetIndex: temple.shownAs(f, 3570).getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  f.connection.processTurnPackets();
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
    stage: 17, at: [3104, 9308, 2], ticks: 6, ends: 17, seen: (f) => where(f)[1] === 9306,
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

for (const [name, scene] of Object.entries(SCENES)) {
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

/** Where the player is, whether they are held, run and have a line up, and what they carry and have done. */
const state = (f) => [where(f), held(f), f.player.isRunningReturn(), h.shown(f)?.text ?? null, chat(f), h.stage(f), items(f)];

test('outside a scene each of those clicks does what it says', async (t) => {
  const start = () => { const f = h.actor(t, { stage: 9, at: [3191, 2925, 0], attributes: { 'account:onboarded': true } }); equip(f); h.ticks(f, 2); return f; };
  for (const [label, packet] of Object.entries(TELEPORTS)) {
    const f = start();
    await send(f, packet(f));
    h.ticks(f, 9);
    assert.ok(near(f, VARROCK), `${label}: at ${where(f)}`);
  }
  const f = start(), was = state(f);
  await send(f, CLICKS['the run orb'](f));
  assert.equal(f.player.isRunningReturn(), !was[2], 'the run orb');
  await send(f, CLICKS['a walk'](f));
  h.ticks(f, 2);
  assert.notDeepEqual(where(f), was[0], 'a walk');
  for (const [label, slot] of [['an item to wear', I.LEATHER_BOOTS], ['a worn item', I.BLACK_CAPE]]) {
    const wears = () => f.player.getEquipment().getAmount(slot), before = wears();
    await send(f, CLICKS[label](f));
    h.tick(f);
    assert.notEqual(wears(), before, label);
  }
  const other = start();
  await send(other, CLICKS['an item dropped'](other));
  h.tick(other);
  assert.equal(amount(other, I.LEATHER_BOOTS), 0, 'an item dropped');
});

/**
 * What comes a tick after its click -> [where, how it starts, what has come, all of it, nothing, what comes to one whose
 * teleport has begun: they stand there a few ticks more].
 */
const TIMED = {
  'a stone from the rubble': [{ stage: 18, at: [3108, 9294, 1] }, (f) => h.dispatch(f, { type: 'object_option', id: 11040, x: 3108, y: 9295, clickType: 1 }),
    (f) => [amount(f, I.SANDSTONE_5KG_), Number(f.player.getAttribute(`${Q}rubble-taken`)) || 0], [1, 1], [0, 0], [1, 1]],
  "Enakhra's cry at the finished wall": [{ stage: 18, at: [3105, 9292, 1], items: () => [I.CHISEL], attributes: { [`${Q}bits`]: WALL_PLACED, [`${Q}wall-taken`]: 2 } },
    (f) => useOn(f, 11027, [3105, 9291], I.CHISEL), (f) => [f.said.filter(({ who }) => who === 'Enakhra').length], [1], [0], [0]],
};
for (const [name, [scene, start, come, all, none, casting]] of Object.entries(TIMED)) {
  test(`${name}: not for one who has left in the tick before it, and once for one who has not`, async (t) => {
    const LEAVING = { ...TELEPORTS, 'moved away': null, death: die, logout };
    for (const [label, exit] of Object.entries({ 'no click': null, ...CLICKS, ...LEAVING })) {
      const f = await started(t, { ...scene, async start(actor) {
        equip(actor);
        h.ticks(actor, 2);
        // The click is answered, and nothing has ticked since.
        await start(actor);
      } });
      const early = come(f);
      if (label === 'moved away') f.player.moveTo(new h.core.Location(...LUMBRIDGE));
      else if (exit === die || exit === logout) exit(f);
      else if (exit) await send(f, exit(f));
      if (label === 'logout') f.player.isRegistered = () => false;
      h.ticks(f, 9);
      assert.deepEqual(early, none, `${label}: it does not come with the click`);
      if (label in TELEPORTS) assert.deepEqual(come(f), casting, label);
      else if (label in LEAVING) assert.deepEqual(come(f), none, label);
      else assert.deepEqual(come(f), all, label);
      assert.equal(sent(f, BUSY) || 0, label === 'logout' ? sent(f, BUSY) || 0 : 0, `${label}: busy`);
      if (label === 'logout') delete f.player.isRegistered;
    }
  });
}

/** An item that is dropped, banked or destroyed while the words before its use are open: [stage, tile, item, opening click]. */
const HAND_INS = {
  'the limb at its door': { ...SCENES['the north door'], item: 'STONE_RIGHT_ARM', open: (f) => h.clickObject(f, 11066, [3126, 9337]) },
  'the head at the pedestal': { ...SCENES['the pedestal'], item: 'STONE_HEAD_5', open: (f) => useOn(f, 10987, [3104, 9312], I.STONE_HEAD_5) },
  "the statue's head for Lazim": {
    ...SCENES['the fall'], item: 'STONE_HEAD', open: (f) => h.talk(f, [...h.core.World.getNpcs()].find((npc) => npc.getId() === 6150)),
  },
};
for (const [name, scene] of Object.entries(HAND_INS)) {
  test(`${name}, gone before the last word, starts nothing`, async (t) => {
    for (const banked of [false, true]) {
      const f = h.actor(t, { stage: scene.stage, at: scene.at, items: [I[scene.item]], attributes: scene.attributes ?? {} });
      await scene.open(f);
      assert.ok(h.shown(f), 'the words before it');
      f.player.getInventory().deleteNumber(I[scene.item], 1);
      if (banked) f.player.getBank(0).add(new h.core.Item(I[scene.item], 1), false);
      for (let i = 0; i < 14 && h.shown(f); i++) { assert.equal(held(f), false); await h.continueLine(f); }
      h.ticks(f, 3);
      assert.equal(h.stage(f), scene.stage);
      await assertFree(f, banked ? 'banked' : 'dropped');
      assert.equal(f.player.getBank(0).getAmount(I[scene.item]), banked ? 1 : 0);
    }
  });
}

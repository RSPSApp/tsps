// Run after `yarn build`: node --test tests/giants-foundry.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
const Shared = require('../plugins/minigames/giantsfoundry/Shared.GiantsFoundry');
const Crucible = require('../plugins/minigames/giantsfoundry/Crucible.GiantsFoundry');
const Mould = require('../plugins/minigames/giantsfoundry/Mould.GiantsFoundry');
const Tools = require('../plugins/minigames/giantsfoundry/Tools.GiantsFoundry');
const Kovac = require('../plugins/minigames/giantsfoundry/Kovac.GiantsFoundry');
const Preform = require('../plugins/minigames/giantsfoundry/Preform.GiantsFoundry');
const Temperature = require('../plugins/minigames/giantsfoundry/Temperature.GiantsFoundry');

const temperatureOptions = new Map();

before(() => {
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent() {} });
  Temperature({ onObjectInteraction: (name, options) => temperatureOptions.set(name, options) });
});

/** Crucible counts, bronze to rune. */
function metals({ bronze = 0, iron = 0, steel = 0, mithril = 0, adamant = 0, rune = 0 }) {
  return [bronze, iron, steel, mithril, adamant, rune];
}

test('metal score matches the Wiki examples', () => {
  assert.equal(Crucible.metalScore(metals({ bronze: 28 })), 10);
  assert.equal(Crucible.metalScore(metals({ rune: 28 })), 60);
  assert.equal(Crucible.metalScore(metals({ bronze: 14, iron: 14 })), 20); // rsprox recording 565
  assert.equal(Crucible.metalScore(metals({ steel: 19, mithril: 9 })), 59);
  assert.equal(Crucible.metalScore(metals({ mithril: 18, adamant: 10 })), 89);
  assert.equal(Crucible.metalScore(metals({ adamant: 19, rune: 9 })), 118);
  assert.equal(Crucible.metalScore(metals({ adamant: 14, rune: 14 })), 130);
  // Only the two most common metals count.
  assert.equal(Crucible.metalScore(metals({ bronze: 2, adamant: 13, rune: 13 })), Crucible.metalScore(metals({ adamant: 13, rune: 13 })));
});

test('equipment is worth its smithing cost minus a bar', () => {
  assert.deepEqual(Crucible.metalValue(I.BRONZE_BAR), { metal: 0, bars: 1, bar: true });
  assert.deepEqual(Crucible.metalValue(I.IRON_PLATEBODY), { metal: 1, bars: 4, bar: false });
  assert.deepEqual(Crucible.metalValue(I.RUNE_PLATELEGS), { metal: 5, bars: 2, bar: false });
  assert.deepEqual(Crucible.metalValue(I.IRON_LONGSWORD), { metal: 1, bars: 1, bar: false });
  assert.equal(Crucible.metalValue(I.BRONZE_DAGGER), null); // one bar to smith, nothing to melt
  assert.equal(Crucible.metalValue(I.BLACK_PLATEBODY), null);
});

test('mould parts and scores come from the cache', () => {
  const forte = Mould.part(0, 1);
  assert.equal(forte.name, 'Spiker!');
  assert.equal(forte.level, 79);
  // rsprox recording 565: Spiker! + Choppa! + Serrated Tip for Light Spiked score 64.
  assert.equal(Mould.score([1, 1, 3], [Kovac.WORD.LIGHT, Kovac.WORD.SPIKED]), 64);
  // Wiki: Medusa Ricasso + Medusa Blade + Saw Tip is the best default mould for Broad Heavy, 44.
  const index = (tab, name) => [...Mould.allParts()[tab].values()].find((part) => part.name === name).index;
  const medusa = [index(0, 'Medusa Ricasso'), index(1, 'Medusa Blade'), index(2, 'Saw Tip')];
  assert.equal(Mould.score(medusa, [Kovac.WORD.BROAD, Kovac.WORD.HEAVY]), 44);
});

test('bought moulds unlock through the varbits script 6099 checks', () => {
  assert.equal(Mould.unlockVarbit(0, 4297), Shared.VARBIT.UNLOCK_FORTE_FIRST);
  assert.equal(Mould.unlockVarbit(1, 4312), Shared.VARBIT.UNLOCK_BLADE_FIRST + 4);
  assert.equal(Mould.unlockVarbit(2, 4319), Shared.VARBIT.UNLOCK_TIP_FIRST);
  assert.equal(Mould.unlockVarbit(0, 4291), null);
});

test('commissions never pair two words on one axis', () => {
  assert.equal(Kovac.PAIRS.length, 12);
  const axis = { 1: 0, 4: 0, 2: 1, 5: 1, 3: 2, 6: 2 };
  for (const [first, second] of Kovac.PAIRS) assert.notEqual(axis[first], axis[second]);
});

test('heat zones and stages follow the HUD scripts', () => {
  assert.deepEqual(Tools.heatZone(Tools.TOOL.HAMMER, 0), { start: 666, end: 999 });
  assert.deepEqual(Tools.heatZone(Tools.TOOL.POLISH, 130), { start: 83, end: 249 });
  assert.equal(Tools.stageCount(19), 3);
  assert.equal(Tools.stageCount(20), 4);
  assert.equal(Tools.stageCount(130), 7);
  assert.equal(Tools.stageOf(999, 4), 3);
  assert.equal(Tools.stageOf(1000, 4), 3);
  assert.equal(Tools.sweetSpotCount(5), 2);
  assert.equal(Tools.sweetSpotCount(6), 3);
});

test('stage tools never repeat back to back, starting after the hammer', () => {
  for (let run = 0; run < 200; run++) {
    const seeds = Preform.rollSeeds(7);
    let previous = Tools.TOOL.HAMMER;
    for (const seed of seeds) {
      assert.notEqual(seed, previous);
      previous = seed;
    }
  }
});

test('the trip hammer works on the room hammer cycle, not from the click', () => {
  assert.equal(Shared.HAMMER_PERIOD, 5);
  assert.equal(Tools.TOOLS[Tools.TOOL.HAMMER].cycle, Shared.HAMMER_PERIOD, 'the room and the hammer share the cycle');
  // recording 101: the hits land on 94, 99, 104, 109, 114, 209, 214, 354, 359, 364, all the same
  // tick of the cycle, whichever tick the player started swinging on.
  const hits = [94, 99, 104, 109, 114, 209, 214, 354, 359, 364];
  assert.equal(new Set(hits.map((tick) => tick % 5)).size, 1, 'one tick of the cycle');
  // So the hammer is due on the room's ticks and not on the ticks in between, whatever it has done.
  const hammer = { tool: Tools.TOOL.HAMMER, sinceAction: 0 };
  for (const now of [0, 5, 10, 95, 100, 1000]) assert.equal(Tools.due(hammer, now), true, `tick ${now}`);
  for (const now of [1, 2, 3, 4, 94, 99]) assert.equal(Tools.due(hammer, now), false, `tick ${now}`);
  hammer.sinceAction = 4;
  assert.equal(Tools.due(hammer, 11), false, 'the count from the click no longer decides');
  // the grindstone counts from the click instead: recording 101 has it on even ticks in one stretch
  // and odd ticks in the next.
  const grind = { tool: Tools.TOOL.GRIND, sinceAction: 0 };
  assert.equal(Tools.due(grind, 3), false);
  grind.sinceAction = 2;
  assert.equal(Tools.due(grind, 3), true);
});

test('hand-in XP follows the Wiki formula', () => {
  assert.equal(Kovac.swordXp(0), 30);
  assert.equal(Kovac.swordXp(188), 23010); // rsprox recording 101
  assert.equal(Kovac.swordXp(199), 25230);
  assert.equal(Kovac.duration(3130000), '52m 10s');
  assert.equal(Kovac.duration(3723000), '1h 2m 3s');
});

test('the worn preform is held in the giant two-handed stance', () => {
  const names = require('../data/definitions/sequence-names.json');
  assert.deepEqual(
    [Preform.STANCE[0], Preform.STANCE[2], Preform.STANCE[6]].map((id) => names[id]),
    // Every capture wearing the preform sends 7518/7520/7519 (rsprox recordings 96, 101, 565, 105403).
    ['HUMAN_ELDER_MAUL_READY', 'HUMAN_ELDER_MAUL_WALK', 'HUMAN_ELDER_MAUL_RUN'],
  );
  assert.equal(Preform.STANCE.length, 7);
});

const fastSteps = [27, 30, 33, 37, 41, 45, 49, 53, 57, 62, 67, 72, 77, 83, 89, 95];

function temperatureRun(t, initial, firstCycle = 1) {
  const { Equipment, Location } = Shared.core();
  const attributes = new Map();
  const varbits = new Map();
  const temperatures = [];
  const sequences = [];
  const sounds = [];
  const boxes = [];
  const temp = Shared.VARBIT.TEMPERATURE;
  let location = new Location(3370, 11497, 0);
  let cycle = firstCycle;
  const packets = {
    getVarbit: (id) => varbits.get(id) ?? 0,
    sendVarbit: (id, value) => {
      varbits.set(id, value);
      if (id === temp) temperatures.push(value);
    },
    sendSound: (id) => sounds.push(id),
  };
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getEquipment: () => ({ get: (slot) => slot === Equipment.WEAPON_SLOT ? { getId: () => Shared.ITEM.PREFORM } : null }),
    getLocation: () => location,
    getPacketSender: () => packets,
    performAnimation: (animation) => sequences.push(animation.getId()),
    getDialogueManager: () => ({ startDialogues: (builder) => boxes.push(...[...builder.getDialogues().values()].map((entry) => entry.getText?.())) }),
  };
  t.mock.method(Shared, 'questComplete', () => true);
  t.after(() => Shared.stopWork(player));
  const temperature = () => Shared.get(player, temp);
  const setTemperature = (value) => Shared.set(player, temp, value);
  setTemperature(initial);
  return {
    lava: (option) => assert.equal(temperatureOptions.get(Shared.OBJECT.LAVA_POOL)[option]({ player }), true),
    waterfall: (option) => assert.equal(temperatureOptions.get(Shared.OBJECT.WATERFALL)[option]({ player }), true),
    stop: () => Shared.stopWork(player),
    move: () => { location = new Location(3370, 11498, 0); },
    temperature,
    setTemperature,
    boxes,
    tick() {
      const before = temperature();
      const passive = cycle % 2 === 0 && before > 0 ? 1 : 0;
      temperatures.length = sequences.length = sounds.length = 0;
      Shared.runTick(player, cycle++);
      return {
        step: temperature() - before + passive,
        temperatures: [...temperatures],
        sequences: [...sequences],
        sounds: [...sounds],
      };
    },
  };
}

test('the fast temperature table includes the recorded sixteenth step', () => {
  assert.deepEqual(Temperature.FAST_STEPS, fastSteps);
});

test('Dunk-preform follows the recorded steps and repeats the last step', (t) => {
  const run = temperatureRun(t, 0);
  run.lava('Dunk-preform');
  for (const [i, step] of fastSteps.entries()) {
    const dip = run.tick();
    // The first fast dip has no recorded sequence; leave its existing animation unconstrained.
    if (i > 0) assert.deepEqual(dip.sequences, [827]);
    assert.deepEqual(dip.sounds, [1019]);
    assert.equal(dip.step, step, `dip ${i + 1}`);
  }
  // Give the estimated 17th step room to fit below the cap without starting another run.
  run.setTemperature(900);
  assert.equal(run.tick().step, 95);
});

test('Quench-preform follows the same fast steps with the opposite sign', (t) => {
  const run = temperatureRun(t, 1000);
  run.waterfall('Quench-preform');
  for (const [i, step] of fastSteps.entries()) {
    const dip = run.tick();
    if (i > 0) assert.deepEqual(dip.sequences, [832]);
    assert.deepEqual(dip.sounds, [1006]);
    assert.equal(dip.step, -step, `dip ${i + 1}`);
  }
});

const recordedSlowSteps = [0, 7, 8, 9, 11, 13, 15, 17, 19, 21, 24, 27, 30, 33, 37, 41, 45, 49, 53, 57, 62, 67, 72, 77, 83, 89];

for (const [option, station, direction] of [['Heat-preform', 'lava', 1], ['Cool-preform', 'waterfall', -1]]) {
  test(`${option} follows the shared ramp through 89 (Heat recorded; Cool parity after 41)`, (t) => {
    const run = temperatureRun(t, direction > 0 ? 0 : 1000);
    run[station](option);
    for (const [i, step] of recordedSlowSteps.entries()) {
      assert.equal(run.tick().step, step === 0 ? 0 : direction * step, `dip ${i + 1}`);
    }
    // Make room to check the inferred slow continuation from the matching fast ramp.
    run.setTemperature(500);
    assert.equal(run.tick().step, direction * 95);
    assert.equal(run.tick().step, direction * 95);
  });

  test(`${option} restarts at seven on a same-option re-click`, (t) => {
    const run = temperatureRun(t, 500);
    run[station](option);
    for (const step of [0, 7, 8, 9, 11]) assert.equal(run.tick().step, step === 0 ? 0 : direction * step);
    run[station](option);
    for (const step of [7, 8, 9, 11, 13]) assert.equal(run.tick().step, step === 0 ? 0 : direction * step);
  });

  test(`${option} re-click before the first dip retains the zero dip`, (t) => {
    const run = temperatureRun(t, 500);
    run[station](option);
    run[station](option);
    assert.equal(run.tick().step, 0);
    assert.equal(run.tick().step, direction * 7);
  });
}

for (const [option, station, direction] of [['Dunk-preform', 'lava', 1], ['Quench-preform', 'waterfall', -1]]) {
  test(`${option} restarts at 27 on a same-option re-click`, (t) => {
    const run = temperatureRun(t, 500);
    run[station](option);
    for (const step of [27, 30, 33, 37]) assert.equal(run.tick().step, step === 0 ? 0 : direction * step);
    run[station](option);
    assert.equal(run.tick().step, direction * 27);
  });
}

test('Dunk-preform starts at 27 after the previous run has stopped', (t) => {
  const run = temperatureRun(t, 500);
  run.lava('Dunk-preform');
  for (const step of [27, 30, 33]) assert.equal(run.tick().step, step);
  run.stop();
  run.lava('Dunk-preform');
  assert.equal(run.tick().step, 27);
});

test('Heat-preform starts at its first dip after movement stops a run', (t) => {
  const run = temperatureRun(t, 500);
  run.lava('Heat-preform');
  const initial = [run.tick(), run.tick()];
  assert.deepEqual(initial.map(({ sounds }) => sounds), [[1019], [1019]]);
  run.move();
  assert.deepEqual(run.tick().sounds, []);
  run.lava('Heat-preform');
  assert.deepEqual([run.tick().step, run.tick().step], initial.map(({ step }) => step));
});

test('Dunk-preform starts at 27 after two Heat-preform dips', (t) => {
  const run = temperatureRun(t, 500);
  run.lava('Heat-preform');
  assert.deepEqual(run.tick().sounds, [1019]);
  assert.deepEqual(run.tick().sounds, [1019]);
  run.lava('Dunk-preform');
  assert.equal(run.tick().step, 27);
});

test('the run ends after clamping to 1000, even if the next tick cools the preform', (t) => {
  const run = temperatureRun(t, 776);
  run.lava('Dunk-preform');
  for (const step of [27, 30, 33, 37, 41, 45]) assert.equal(run.tick().step, step);
  assert.equal(run.temperature(), 986);
  assert.equal(run.tick().step, 14);
  assert.equal(run.temperature(), 1000);
  assert.deepEqual(run.tick().sounds, []);
  assert.equal(run.temperature(), 999);
});

// rsprox 923357 (rev 243) ticks 2782 and 3056: the tick after a run reaches 1000 (or 0) dips once more without a sound
// or a change and opens the "already hot/cold enough" message box.
for (const [option, station, start, anim, text] of [
  ['Dunk-preform', 'lava', 900, 827, "The preform is already hot enough. You'll gain nothing from heating it further."],
  ['Quench-preform', 'waterfall', 100, 832, "The preform is already cold enough. You'll gain nothing from cooling it further."],
]) {
  test(`${option} reaching its limit opens the already-enough box on the next tick`, (t) => {
    const run = temperatureRun(t, start, 2);
    run[station](option);
    for (let i = 0; i < 10 && run.boxes.length === 0 && run.temperature() > 0 && run.temperature() < 1000; i++) run.tick();
    assert.equal(run.temperature(), station === 'lava' ? 1000 : 0);
    assert.deepEqual(run.boxes, []);
    const done = run.tick();
    assert.deepEqual(done.sounds, []);
    assert.deepEqual(done.sequences, [anim]);
    assert.deepEqual(run.boxes, [text]);
    assert.deepEqual(run.tick().sequences, [], 'the run has ended');
    assert.equal(run.boxes.length, 1);
  });
}

test('a same-option click on the clamp tick does not extend the run', (t) => {
  const run = temperatureRun(t, 808, 2);
  run.lava('Dunk-preform');
  for (const step of [27, 30, 33, 37, 41]) assert.equal(run.tick().step, step);
  assert.equal(run.temperature(), 973);

  run.lava('Dunk-preform');
  assert.equal(run.tick().step, 27);
  assert.equal(run.temperature(), 1000);
  assert.deepEqual(run.tick().sounds, []);
  assert.equal(run.temperature(), 999);
  run.lava('Dunk-preform');
  assert.equal(run.tick().step, 1);
  assert.equal(run.temperature(), 1000);
});

test('passive cooling is sent before a fast dip on an even tick', (t) => {
  const run = temperatureRun(t, 500, 2);
  run.lava('Dunk-preform');
  assert.deepEqual(run.tick(), { step: 27, temperatures: [499, 526], sequences: [827], sounds: [1019] });
});

// A prepared tools-repaired checkpoint, followed by real canonical dialogue and
// registered crate/crucible/widget handlers. Native evidence separately checks
// physical reach and the actual map's parent/child options; this is not a full quest run.
test('Sleeping Giants recovers the tutorial commission after taking the crate before the commission talk', async (t) => {
  const path = require('node:path');
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  const core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  PluginManager.emitServerStartup({});
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const runtime = require('../plugins/quests/QuestRuntime');
  const quest = runtime.getRegisteredQuests().find((q) => q.key === 'sleeping_giants');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername('mould-retry'); p.setIndex(9448); p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(3369, 11485, 0)); p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.SMITHING, 99);
  p.getSkillManager().setCurrentLevels(core.Skill.SMITHING, 99);
  const npc = core.NPC.create(core.NpcIdentifiers.KOVAC_3, new core.Location(3369, 11486, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => {
    p.closeInterruptibleInterfaces(); p.setRegistered(false);
    core.World.getNpcs().remove(npc); core.TaskManager.cancelTasks(p);
    PluginManager.emitServerShutdown({});
  });
  const widget = (child, slot = -1) => PluginManager.emitInterfaceActionClick({ player: p,
    buttonId: (718 << 16) | child, groupId: 718, childId: child, slot, action: 1, handled: false });
  const choose = (text) => {
    const menu = MultiChatboxPrompt.getPending(p);
    assert.ok(menu, `expected menu for ${text}`);
    const slot = menu.options.indexOf(text) + 1;
    assert.ok(slot > 0, `${text} in ${menu.options}`);
    PluginManager.emitInterfaceActionClick({ player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID,
      groupId: 219, childId: 1, slot, action: slot, handled: false });
  };
  const continueAll = () => {
    for (let i = 0; i < 100 && (p.getDialogueManager().isActive() || MultiChatboxPrompt.getPending(p)); i++) {
      if (MultiChatboxPrompt.getPending(p)) choose('Yes.');
      else p.getDialogueManager().advance();
    }
    assert.equal(p.getDialogueManager().isActive(), false);
  };
  const talk = () => {
    assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getContentId(p),
      clickType: 1, action: 'Talk-to', handled: false }), true);
    continueAll();
  };
  const object = (id, child, x, y) => ({ object: new core.GameObject(id, new core.Location(x, y, 0), 10, 0),
    objectId: id, location: { x, y, z: 0 }, definition: core.ObjectDefinition.forId(child), clickType: 1, handled: false, player: p });
  quest.setStage(p, 2); // setup only: every later stage is earned through registered handlers
  talk();
  assert.equal(quest.getStage(p), 3);
  assert.equal(Shared.get(p, Shared.VARBIT.COMMISSION_WORD_1), 0, 'between the two ordinary talks');
  // Skip the separate commission talk. The native crate's tutorial=0 child has Search.
  assert.equal(PluginManager.emitObjectInteraction(object(44779, 44637, 3370, 11483)), true);
  continueAll();
  assert.equal(quest.getStage(p), 4);
  assert.equal(p.getInventory().getItems().filter((item) => item.getId() > 0).length, 20);
  assert.equal(Shared.get(p, Shared.VARBIT.COMMISSION_WORD_1), 0, 'crate alone did not award a commission');
  for (const itemId of [I.BRONZE_BAR, I.IRON_BAR, I.BRONZE_BATTLEAXE, I.IRON_LONGSWORD, I.BRONZE_PLATEBODY, I.IRON_PLATEBODY]) {
    p.getDialogueManager().reset();
    const event = { ...object(44776, 44622, 3373, 11488), itemId };
    PluginManager.emitItemOnObject(event);
    if (MultiChatboxPrompt.getPending(p)) choose('All');
    for (let i = 0; i < 5; i++) core.TaskManager.process();
    continueAll();
  }
  assert.equal(quest.getStage(p), 5);
  assert.deepEqual(Crucible.counts(p), [16, 12, 0, 0, 0, 0]);
  const before = structuredClone(p.getAttribute(Shared.STATE_ATTRIBUTE));
  PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getContentId(p),
    clickType: 1, action: 'Talk-to', handled: false });
  p.closeInterruptibleInterfaces();
  assert.deepEqual(Kovac.words(p), [0, 0], 'cancelling before the reminder does not award it early');
  talk(); // canonical mould briefing must supply its own Flat/Broad commission
  assert.deepEqual(Kovac.words(p), [3, 4]);
  assert.deepEqual(Crucible.counts(p), [16, 12, 0, 0, 0, 0], 'recovery preserves the earned metal');
  assert.equal(quest.getStage(p), 5, 'recovery never rewinds progress');
  assert.equal(Shared.reputation(p), 0, 'no currency grant');
  assert.equal(PluginManager.emitObjectInteraction(object(44777, 44625, 3370, 11488)), true, JSON.stringify([core.ObjectDefinition.forId(44625).getName(), core.ObjectDefinition.forId(44625).getInteractions()]));
  for (let tab = 0; tab < 3; tab++) {
    widget(12, tab * 9); widget(9, 0);
    assert.equal(Mould.selectionOf(p)[tab], 0, 'first paid mould stays locked');
    widget(9, 5 * 17);
  }
  assert.deepEqual(Mould.selectionOf(p), [6, 6, 6], 'all three cache-backed default pieces work');
  const after = structuredClone(p.getAttribute(Shared.STATE_ATTRIBUTE));
  p.getPacketSender().sendInterfaceRemoval();
  widget(9, 6 * 17);
  assert.deepEqual(Mould.selectionOf(p), [6, 6, 6], 'a stale closed widget cannot change the selection');
  talk(); // repeat instructions preserve a valid commission and selected moulds
  assert.deepEqual(p.getAttribute(Shared.STATE_ATTRIBUTE), after);
  assert.equal(PluginManager.emitObjectInteraction(object(44777, 44625, 3370, 11488)), true, JSON.stringify([core.ObjectDefinition.forId(44625).getName(), core.ObjectDefinition.forId(44625).getInteractions()]));
  widget(6);
  assert.equal(Shared.get(p, Shared.VARBIT.MOULD_STATE), 1);
  assert.equal(quest.getStage(p), 6, 'real Set button advances the quest, not a synthetic mould-set event');
  assert.equal(before.vars[Shared.VARBIT.MOULD_STATE] || 0, 0);

  // Guard controls use supplied lifecycle states, separately from the ordinary producer route above.
  const reminder = (npcId = npc.getContentId(p), page = 'Sleeping Giants') => {
    const text = 'Look for ones that match Flat and Broad.';
    const event = { player: p, npc, npcId, definition: core.NpcDefinition.forId(npcId),
      pages: [{ page }], step: { type: 'line', speaker: 'Kovac', text }, text };
    PluginManager.emitCustomEvent('npc-dialogue:line', event);
    event.before?.();
  };
  Kovac.clearCommission(p);
  for (const stage of [6, 9, 12, 13]) {
    quest.setStage(p, stage); reminder();
    assert.deepEqual(Kovac.words(p), [0, 0], `no replacement commission during later stage ${stage}`);
  }
  quest.setStage(p, 5);
  reminder(core.NpcIdentifiers.HANS); reminder(npc.getContentId(p), 'Transcript:Kovac');
  assert.deepEqual(Kovac.words(p), [0, 0], 'wrong actor or source page cannot grant a commission');
  Kovac.giveCommission(p, [2, 6]);
  const existing = structuredClone(p.getAttribute(Shared.STATE_ATTRIBUTE));
  reminder();
  assert.deepEqual(p.getAttribute(Shared.STATE_ATTRIBUTE), existing, 'a valid existing commission is not replaced');
});

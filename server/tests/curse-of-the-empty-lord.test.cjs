const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const TRANSCRIPTS = require('../data/definitions/npc-dialogues.json');
const CHATHEADS = require('../plugins/quests/data/curse-of-the-empty-lord-chatheads.json');

const VARBIT_PROGRESS = 13713;
const VARBIT_SEQUENCE = 815;
const VARBIT_BACKSTORY = 816;
const VISIBILITY = 15152;
// Spawned secret_ghost ids (cache) and the Wiki NPC ids they resolve to.
const VALDEZ = 6104;
const RENNARD = [6105, 6106, 6107];
const DHALAK = [6108, 6109, 6110];
const KHARRIM = [6111, 6112, 6113];
const LENNISSA = [6114, 6115, 6116];
const VIGGORA = [6117, 6122, 6123];
const CONTENT = { Valdez: 3452, Rennard: 3450, Kharrim: 3453, Lennissa: 3454, Dhalak: 3451, Viggora: 3455 };
/** The line that hands over each ghost's robe (RSProx 20261113T055333, ticks 1552-3575). */
const GIFTS = {
  Valdez: 'I have nothing I may offer you save this piece of clothing, please take it as payment...',
  Rennard: "I tell ye what, you've given me much to think about so I'd like to offer yer a gift; Here, take these, they were the gloves I stole me first cake with, they might bring yer some luck.",
  Kharrim: 'You have given me much to think on adventurer. I would like to reward you with my sturdy messenger boots, may they aid you in your travels.',
  Lennissa: 'Please find him and discover why I am cursed like this!',
  Dhalak: 'it has served me well these centuries past, and may bring you luck.',
  Viggora: 'thousand foes, and may bring you luck in battle.',
};

/** Every step of a transcript variant, depth first. */
function stepsOf(variant) {
  const all = [];
  (function walk(list) {
    for (const step of list ?? []) {
      all.push(step);
      walk(step.steps);
      for (const option of step.options ?? []) walk(option.steps);
    }
  })(TRANSCRIPTS['Curse of the Empty Lord'].variants[variant]);
  return all;
}

function setup() {
  const core = PluginManager.getCoreApi();
  const I = core.ItemIdentifiers;
  const hooks = { custom: new Map(), conditions: [], npcs: new Map() };
  const transcripts = [];
  const real = runtime.startTranscript;
  runtime.startTranscript = (api, player, npcId, page, variant) => { transcripts.push({ npcId, page, variant }); return true; };
  const api = new Proxy({
    core: { ...core, TaskManager: { submit(task) { task.execute(); } } },
    persistAttribute() {},
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onNpcInteraction(name, actions) { hooks.npcs.set(name, actions); },
    onCustomEvent(name, fn) { hooks.custom.set(name, [...(hooks.custom.get(name) ?? []), fn]); },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  try {
    require('../plugins/quests/quests/CurseOfTheEmptyLord.Quest')(api);
  } finally {
    runtime.startTranscript = real;
  }
  const quest = runtime.getRegisteredQuests().filter((entry) => entry.key === 'curse_of_the_empty_lord').at(-1);

  const attrs = new Map(), varbits = new Map(), items = [], worn = new Map(), prompts = [];
  const announced = [];
  let magic = 1;
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    sendEnterAmountPrompt(text) { prompts.push(text); return sender; },
    sendCreationMenu(menu) { prompts.push(menu); return sender; },
    sendJingle(id) { announced.push(`jingle ${id}`); return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getUsername: () => 'cotel-test',
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getPacketSender: () => sender,
    sendMessage(text) { announced.push(text); },
    isRegistered: () => true,
    getSkillManager: () => ({ getMaxLevel: () => magic }),
    getEquipment: () => ({ get: (slot) => (worn.has(slot) ? { getId: () => worn.get(slot) } : undefined), getAmount: () => 0 }),
    getInventory: () => ({
      getFreeSlots: () => 28 - items.length,
      adds(id) { items.push(id); },
      forceAdd(p, item) { items.push(item.getId()); },
      full() {},
    }),
    setEnteredAmountAction(action) { player.amountAction = action; },
    getDialogueManager: () => ({ startDialogues() {}, getCurrent: () => null }),
    getFrameUpdater: () => undefined,
  };
  const talk = (spawn) => {
    transcripts.length = 0;
    hooks.npcs.get('Mysterious ghost')['Talk-To']({ player, npc: { getId: () => spawn } });
    return transcripts[0];
  };
  const answer = (name, text) => {
    for (const fn of hooks.conditions) {
      const value = fn({ player, npcId: CONTENT[name], text });
      if (value !== null && value !== undefined) return value;
    }
    return null;
  };
  /** One spoken line as NpcDialogues emits it; returns the request the handlers filled in. */
  const say = (name, step) => {
    const request = { player, npcId: CONTENT[name], step, text: step.player ?? step.text };
    api.emitCustomEvent('npc-dialogue:line', request);
    return request;
  };
  /**
   * Plays a first talk's gift: its line is spoken, the player continues past it, then the one
   * location branch for the player's sequence is chosen (Viggora has none).
   */
  const tellStory = (name, variant) => {
    const steps = stepsOf(variant);
    const gifts = steps.filter((step) => step.type === 'line' && step.text === GIFTS[name]);
    assert.equal(gifts.length, 1, `${name}: one gift line in ${variant}`);
    const stage = quest.getStage(player);
    const request = say(name, gifts[0]);
    assert.equal(quest.getStage(player), stage, `${name}: nothing lands before the player continues`);
    request.after();
    const located = steps.filter((step) => step.type === 'condition' && /^If \w+ is /.test(step.text));
    if (name === 'Viggora') return assert.equal(located.length, 0);
    assert.equal(located.filter((step) => answer(name, step.text) === true).length, 1, `${variant}: exactly one location branch is true`);
  };
  const wear = (slot, id) => { worn.set(slot, id); };
  return { api, core, I, quest, player, attrs, varbits, items, worn, wear, prompts, announced, talk, answer, say, tellStory, setMagic: (v) => { magic = v; } };
}

function readyToSee(f) {
  f.wear(f.core.Equipment.RING_SLOT, f.I.RING_OF_VISIBILITY);
  f.wear(f.core.Equipment.AMULET_SLOT, f.I.GHOSTSPEAK_AMULET);
}

test('without ghostspeak the ghosts only woo; Morytania legs 2+ do, except for Lennissa at Entrana', () => {
  const f = setup();
  assert.deepEqual(f.talk(VALDEZ), { npcId: CONTENT.Valdez, page: 'Valdez', variant: 'without-a-ghostspeak-amulet' });
  f.wear(f.core.Equipment.LEG_SLOT, f.I.MORYTANIA_LEGS_2);
  assert.equal(f.talk(VALDEZ).variant, 'talking-to-valdez');
  f.attrs.set('quest.curse_of_the_empty_lord.stage', 3);
  f.attrs.set('curse-of-the-empty-lord:sequence', 1);
  assert.equal(f.talk(LENNISSA[0]).variant, 'without-a-ghostspeak-amulet');
  f.attrs.set('curse-of-the-empty-lord:sequence', 2);
  assert.equal(f.talk(LENNISSA[1]).variant, 'talking-to-lennissa');
});

test('the whole miniquest in one sequence: robes, stages, backstory varbits, wrong spots and completion', () => {
  for (const sequence of [1, 2, 3]) {
    const f = setup();
    readyToSee(f);
    assert.equal(f.talk(KHARRIM[sequence - 1]).variant, 'talking-to-any-mysterious-ghost-in-the-wrong-location', 'not sent there yet');
    assert.equal(f.talk(VALDEZ).variant, 'talking-to-valdez');
    assert.equal(f.attrs.get('curse-of-the-empty-lord:sequence'), undefined, 'hearing the story out draws it, not the first talk');
    const realRandom = Math.random;
    Math.random = () => (sequence - 1) / 3 + 0.01;
    try {
      f.tellStory('Valdez', 'talking-to-valdez');
    } finally {
      Math.random = realRandom;
    }
    assert.equal(f.varbits.get(VARBIT_SEQUENCE), sequence);
    assert.equal(f.quest.getStage(f.player), 1);
    assert.equal(f.varbits.get(VARBIT_PROGRESS), 1);
    assert.equal(f.varbits.get(VARBIT_BACKSTORY), 1);
    assert.deepEqual(f.items, [f.I.GHOSTLY_ROBE]);
    assert.equal(f.talk(VALDEZ).variant, 'talking-to-valdez-talking-to-valdez-again');

    const order = [['Rennard', RENNARD, f.I.GHOSTLY_GLOVES], ['Kharrim', KHARRIM, f.I.GHOSTLY_BOOTS],
      ['Lennissa', LENNISSA, f.I.GHOSTLY_ROBE_2], ['Dhalak', DHALAK, f.I.GHOSTLY_HOOD]];
    order.forEach(([name, spawns, robe], index) => {
      const wrong = spawns[sequence % 3];
      assert.equal(f.talk(wrong).variant, `speaking-to-the-wrong-${name.toLowerCase()}`);
      const route = f.talk(spawns[sequence - 1]);
      assert.deepEqual(route, { npcId: CONTENT[name], page: 'Curse of the Empty Lord', variant: `talking-to-${name.toLowerCase()}` });
      f.tellStory(name, route.variant);
      assert.equal(f.quest.getStage(f.player), index + 2, name);
      assert.equal(f.items.at(-1), robe, name);
      assert.equal(f.varbits.get(VARBIT_BACKSTORY + index + 1), 1, name);
    });

    const viggora = { ready: false, here: false, npc: { getId: () => VIGGORA[sequence - 1] }, player: f.player };
    f.api.emitCustomEvent('curse-of-the-empty-lord:viggora', viggora);
    assert.deepEqual([viggora.ready, viggora.here], [true, true], 'Viggora\'s clue part can now be handed over at his spot');
    const elsewhere = { player: f.player, npc: { getId: () => VIGGORA[sequence % 3] } };
    f.api.emitCustomEvent('curse-of-the-empty-lord:viggora', elsewhere);
    assert.equal(elsewhere.here, false);

    assert.equal(f.talk(VIGGORA[sequence - 1]).variant, 'talking-to-viggora');
    assert.equal(f.say('Viggora', { type: 'line', text: 'He was Zaros.' }).after, undefined);
    f.tellStory('Viggora', 'talking-to-viggora');
    assert.equal(f.quest.isComplete(f.player), true);
    assert.deepEqual(f.announced, [], 'no jingle or completion message');
    assert.equal(f.varbits.get(VARBIT_PROGRESS), 6);
    assert.equal(f.varbits.get(VARBIT_BACKSTORY + 5), 1);
    assert.equal(f.items.at(-1), f.I.GHOSTLY_CLOAK);
    assert.equal(f.items.length, 6, 'one robe piece per ghost');
    assert.deepEqual(f.talk(VIGGORA[sequence - 1]), { npcId: CONTENT.Viggora, page: 'Viggora', variant: 'after-curse-of-the-empty-lord' });
    assert.equal(f.talk(RENNARD[sequence % 3]).variant, 'speaking-to-the-wrong-rennard');
  }
});

test('first talks send the captured chat heads, for this miniquest\'s ghosts only', () => {
  const f = setup();
  const spoken = new Set();
  for (const name of Object.keys(CONTENT)) {
    for (const step of stepsOf(`talking-to-${name.toLowerCase()}`)) spoken.add(step.player ?? step.text);
  }
  for (const branch of Object.values(TRANSCRIPTS['Curse of the Empty Lord'].branches)) {
    for (const step of branch) spoken.add(step.player ?? step.text);
  }
  const unused = [...Object.keys(CHATHEADS.npc), ...Object.keys(CHATHEADS.player)].filter((text) => !spoken.has(text));
  assert.deepEqual(unused, [], 'every captured head belongs to a line the transcript still has');

  assert.equal(f.say('Valdez', { type: 'line', text: 'H-hello!' }).expression, 571);
  assert.equal(f.say('Valdez', { player: 'Hello.' }).expression, 588);
  assert.equal(f.say('Viggora', { player: 'Really?' }).expression, 571);
  const sayViggora = (text) => f.say('Viggora', { type: 'line', text }).expression;
  sayViggora('General Zamorak would not face our lord alone, but we were outnumbered by many hundreds of warriors and demons, and could not reach him to assist him!');
  assert.equal(f.say('Viggora', { player: 'So what then?' }).expression, 571);
  sayViggora('Even with the weapon of a god embedded in his back, he fought on, and with each blow our victory seemed less and less certain...');
  assert.equal(f.say('Viggora', { player: 'So what then?' }).expression, 554);
  const elsewhere = { player: f.player, npcId: 1, step: { player: 'Hello.' }, text: 'Hello.' };
  f.api.emitCustomEvent('npc-dialogue:line', elsewhere);
  assert.equal(elsewhere.expression, undefined);
});

test('Dhalak hears about 99 Magic; robes are reclaimed after the miniquest', () => {
  const f = setup();
  readyToSee(f);
  assert.equal(f.answer('Dhalak', 'If the player has level 99 Magic:'), false);
  assert.equal(f.answer('Dhalak', 'If the player does not have level 99 Magic:'), true);
  f.setMagic(99);
  assert.equal(f.answer('Dhalak', 'If the player has level 99 Magic:'), true);

  f.attrs.set('quest.curse_of_the_empty_lord.stage', 6);
  const chooser = { player: f.player, npcId: CONTENT.Rennard, action: 'open_interface', target: 'Ghostly robes reclaim interface' };
  f.api.emitCustomEvent('npc-dialogue:action', chooser);
  assert.equal(chooser.handled, true);
  const menu = f.prompts.at(-1);
  menu.getAction().execute(f.I.GHOSTLY_HOOD, 2);
  assert.deepEqual(f.items, [f.I.GHOSTLY_HOOD, f.I.GHOSTLY_HOOD]);
  const tops = { player: f.player, npcId: CONTENT.Valdez, action: 'receive', text: 'requested amount of Ghostly robe (top)' };
  f.api.emitCustomEvent('npc-dialogue:action', tops);
  assert.equal(f.prompts.at(-1), 'How many robe tops do you want?');
  f.player.amountAction.execute(3);
  assert.equal(f.items.filter((id) => id === f.I.GHOSTLY_ROBE).length, 3);
});

test('the ring of visibility shows the shadow realm at 1, the ring of shadows at 2', () => {
  const ring = require('../plugins/items/RingOfVisibility.plugin');
  const core = PluginManager.getCoreApi();
  ring.register({ core, onCustomEvent() {} });
  const varbits = new Map();
  let worn = null;
  const player = {
    getEquipment: () => ({ get: (slot) => (slot === core.Equipment.RING_SLOT && worn ? { getId: () => worn } : undefined) }),
    getPacketSender: () => ({ getVarbit: (id) => varbits.get(id) ?? 0, sendVarbit: (id, value) => varbits.set(id, value) }),
  };
  for (const [id, value] of [[core.ItemIdentifiers.RING_OF_VISIBILITY, 1], [core.ItemIdentifiers.RING_OF_SHADOWS, 2],
    [core.ItemIdentifiers.RING_OF_SHADOWS_UNCHARGED_, 2], [null, 0]]) {
    worn = id;
    ring._test.sync({ player });
    assert.equal(varbits.get(VISIBILITY) ?? 0, value, String(id));
  }
});

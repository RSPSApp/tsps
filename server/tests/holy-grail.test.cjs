// Holy Grail route and mechanics contract.
// From server/: node --test tests/holy-grail.test.cjs
//
// Drives the plugin's registered handlers from stage 0 to completion along the
// OSRS Wiki / Quest Helper route. Dialogue playback is simulated by dispatching
// the choice texts and step ids exported in npc-dialogues.json ("Holy Grail"),
// not by running the dialogue UI. World pieces (ground items, the Titan, the
// whistle and bell, the feather) are exercised through the same handlers with
// small fakes.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
process.chdir(path.join(__dirname, '..'));
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const noop = () => {};

const I = core.ItemIdentifiers;
const N = core.NpcIdentifiers;
const VARP = 5;
/** The fisherman's last line: the bell lies there once it is continued. */
const BELL_LINE = "You must be blind then. There's ALWAYS bells there when I go to the castle.";

const transcripts = [];
runtime.startTranscript = (_api, _player, npcId, page, variant, select, npc) => {
  const raw = require('../data/definitions/npc-dialogues.json')[page]?.variants?.[variant] ?? [];
  transcripts.push({ npcId, page, variant, npc, steps: typeof select === 'function' ? select(raw) : raw });
  return true;
};

function makePlayer() {
  const items = new Map();
  const equipment = new Map();
  const attrs = new Map();
  const configs = new Map();
  const messages = [];
  const statements = [];
  const moves = [];
  let location = new core.Location(2763, 3513, 0);
  let full = false;
  let combatLevel = 90;

  const inventory = {
    getAmount: (id) => items.get(id) ?? 0,
    contains: (id) => inventory.getAmount(id) > 0,
    adds(id, amount = 1) {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) return inventory;
      items.set(id, inventory.getAmount(id) + amount);
      return inventory;
    },
    forceAdd(_player, item) {
      items.set(item.getId(), inventory.getAmount(item.getId()) + item.getAmount());
      return true;
    },
    deleteNumber(id, amount = 1) {
      const left = inventory.getAmount(id) - amount;
      if (left > 0) items.set(id, left);
      else items.delete(id);
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter((amount) => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    getItems: () => [...items].filter(([, amount]) => amount > 0).map(([id]) => ({ getId: () => id })),
  };
  const sender = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return sender; },
    sendVarbit(id, value) { configs.set(id, value); return sender; },
  }, { get: (target, key) => (key in target ? target[key] : () => sender) });

  return {
    items, equipment, attrs, configs, messages, statements, moves, inventory,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getBanks: () => [{ getAmount: () => 0, contains: () => false }],
    getEquipment: () => ({ get: (slot) => equipment.get(slot), getItems: () => [...equipment.values()], contains: () => false }),
    getSkillManager: () => ({ addExperiences: noop, getMaxLevel: () => 99, getCombatLevel: () => combatLevel }),
    getPacketSender: () => sender,
    getDialogueManager: () => ({
      isActive: () => false,
      getCurrent: () => null,
      startDialogues(chain) {
        const entries = chain.getDialogues();
        statements.push({ text: entries.get(0)?.getText?.(), after: () => entries.get(1)?.send?.() });
      },
    }),
    getCombat: () => ({ reset: noop }),
    getLocation: () => location,
    moveTo(next) { moves.push([next.getX(), next.getY(), next.getZ()]); location = next; },
    faced: [],
    setPositionToFace(tile) { this.faced.push([tile.getX(), tile.getY()]); },
    sendMessage: (message) => messages.push(message),
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    setFull(value) { full = value; },
    setCombatLevel(value) { combatLevel = value; },
    isPlayer: () => true,
    isRegistered: () => true,
    getUsername: () => 'holy-grail-test',
    getPrivateArea: () => null,
  };
}

/** Owner-only ground items, as ItemOnGroundManager keeps them. */
function fakeGroundItems() {
  const lying = [];
  return {
    lying,
    ownedBy: (username) => lying.filter((entry) => entry.owner === username),
    registerLocation(player, item, position, _area, options) {
      const entry = {
        owner: player.getUsername(), options,
        getItem: () => item,
        getPosition: () => position,
      };
      lying.push(entry);
      return entry;
    },
  };
}

function harness() {
  transcripts.length = 0;
  const custom = new Map();
  const variants = [];
  const conditions = [];
  const objects = new Map();
  const itemActions = new Map();
  const npcTalks = new Map();
  const zoneEnters = [];
  const pickups = [];
  const hitModifiers = [];
  const beforeDeaths = [];
  const spawned = [];
  const removed = [];
  const logouts = [];
  const ground = fakeGroundItems();

  const api = new Proxy({
    core: { ...core, ItemOnGroundManager: ground },
    persistAttribute: noop,
    onNpcDialogueVariant: (handler) => variants.push(handler),
    onNpcDialogueCondition: (handler) => conditions.push(handler),
    onCustomEvent(name, handler) { custom.set(name, [...(custom.get(name) ?? []), handler]); },
    emitCustomEvent(name, event) { for (const handler of custom.get(name) ?? []) handler(event); },
    onObjectInteraction(name, actions) { objects.set(name, actions); },
    onItemAction(name, actions) { itemActions.set(name, actions); },
    onNpcInteraction(name, actions) { npcTalks.set(name, actions); },
    onZoneEnter(zone, handler) { zoneEnters.push({ zone, handler }); },
    onGroundItemPickup: (handler) => pickups.push(handler),
    onNpcHitModify: (handler) => hitModifiers.push(handler),
    onNpcBeforeDeath: (handler) => beforeDeaths.push(handler),
    spawnNpc(definition) {
      const steps = [];
      const npc = {
        definition, steps, getId: () => definition.id, isRegistered: () => true, setMobileInteraction: noop,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z ?? 0),
        getMovementQueue: () => ({
          reset() { steps.length = 0; return this; },
          addSteps(tile) { steps.push([tile.getX(), tile.getY()]); },
        }),
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => removed.push(npc),
    onPlayerLogout: (handler) => logouts.push(handler),
  }, { get: (target, key) => (key in target ? target[key] : noop) });

  require('../plugins/quests/quests/HolyGrail.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'holy_grail');
  const player = makePlayer();

  const variant = (npcId, npc) => {
    for (const handler of variants) {
      const value = handler({ player, npcId, npc });
      if (value) return value;
    }
    return null;
  };
  const condition = (npcId, text) => {
    for (const handler of conditions) {
      const value = handler({ player, npcId, text });
      if (value !== null && value !== undefined) return value;
    }
    return null;
  };
  const emit = (name, event) => {
    const request = { player, handled: false, ...event };
    for (const handler of custom.get(name) ?? []) handler(request);
    return request;
  };
  const action = (npcId, stepId) => emit('npc-dialogue:action', { npcId, stepId });
  const message = (npcId, stepId) => emit('npc-dialogue:action', { npcId, stepId, kind: 'message' });
  const choice = (npcId, option, npc) => emit('npc-dialogue:choice', { npcId, option, npc });
  /** A line shown and continued past: its `after` runs. */
  const line = (npcId, text, step) => {
    const request = emit('npc-dialogue:line', { npcId, text, step });
    request.after?.();
    return request;
  };
  /** A menu as the runtime offers it: option nodes from the page, `chosen` the option asked before. */
  const page = require('../data/definitions/npc-dialogues.json')['Holy Grail'];
  const findOption = (text) => {
    const walk = (steps) => {
      for (const step of steps ?? []) {
        for (const option of step.options ?? []) {
          if (option.text === text && option.steps?.length) return option;
          const found = walk(option.steps);
          if (found) return found;
        }
        const found = walk(step.steps);
        if (found) return found;
      }
      return null;
    };
    for (const steps of Object.values(page.variants)) {
      const found = walk(steps);
      if (found) return found;
    }
    return { text, steps: [] };
  };
  const menu = (npcId, texts, chosen = null, history = []) => {
    const notice = emit('npc-dialogue:menu', { npcId, prompt: 'Select an option', options: texts.map(findOption), history, chosen });
    return { prompt: notice.prompt, texts: notice.options.map((option) => option.text), history };
  };
  const item = (name, option) => itemActions.get(name)[option]({ player });
  const talk = (name, npcId, npc) => npcTalks.get(name)["Talk-to"]({ player, npcId, npc });
  const object = (name, option, x, y, z = 0) => {
    const event = { player, location: { x, y, z }, handled: false };
    return { event, result: objects.get(name)[option](event) };
  };
  const enterZone = (x, y, z) => {
    for (const { zone, handler } of zoneEnters) {
      if (x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY && (zone.levels ?? [z]).includes(z)) handler({ player, zone });
    }
  };
  const pickUp = (groundItemId) => {
    const event = { player, groundItemId, handled: false };
    for (const handler of pickups) handler(event);
    return event;
  };
  const add = (id, amount = 1) => player.items.set(id, (player.items.get(id) ?? 0) + amount);
  const wield = (id) => player.equipment.set(core.Equipment.WEAPON_SLOT, { getId: () => id });

  function titan() {
    let hitpoints = 0;
    const attacked = [];
    const npc = {
      getId: () => N.BLACK_KNIGHT_TITAN,
      getDefinition: () => ({ getHitpoints: () => 142 }),
      setHitpoints: (value) => { hitpoints = value; },
      getCombat: () => ({ attack: (target) => attacked.push(target), reset: noop, getKiller: () => player }),
      hitpoints: () => hitpoints,
      attacked,
    };
    const hit = () => {
      for (const handler of hitModifiers) handler({ npc, hit: { getAttacker: () => ({ isPlayer: () => true, getAsPlayer: () => player }) } });
    };
    const die = () => {
      const event = { npc, preventDeath: false };
      for (const handler of beforeDeaths) handler(event);
      return event;
    };
    return { npc, hit, die };
  }

  return {
    player, quest, ground, spawned, removed, emit, variant,
    logout: () => logouts.forEach((handler) => handler({ player })), condition, action, message, choice, line, menu, item, talk, object,
    enterZone, pickUp, add, wield, titan, transcript: () => transcripts.at(-1),
    stage: () => quest.getStage(player),
    on: (name, handler) => custom.set(name, [...(custom.get(name) ?? []), handler]),
  };
}

test('every variant the plugin selects exists in the generated transcript data', () => {
  const dialogues = require('../data/definitions/npc-dialogues.json');
  const page = dialogues['Holy Grail'].variants;
  for (const name of [
    'starting-off',
    'starting-off-subsequent-dialogue-with-king-arthur',
    'talking-to-merlin',
    'talking-to-merlin-updating-king-arthur',
    'talking-to-the-high-priest-of-entrana',
    'talking-to-sir-galahad',
    'encountering-the-black-knight-titan',
    'talking-to-the-fisherman',
    'talking-to-the-fisherman-peasant',
    'ringing-the-grail-bell',
    'ringing-the-grail-bell-talking-to-a-grail-maiden',
    'talking-to-the-fisher-king',
    'talking-to-king-arthur',
    'talking-to-sir-percival',
    'talking-to-sir-percival-subsequent-dialogue-with-sir-percival',
    'talking-to-sir-percival-talking-to-sir-percival-at-the-fisher-realm',
    'talking-to-king-arthur-2',
  ]) {
    assert.ok(page[name], name);
  }
  assert.ok(dialogues['King Arthur'].variants['standard-dialogue-after-completing-holy-grail']);
  assert.ok(dialogues.Merlin.variants['after-holy-grail']);
  assert.ok(dialogues.Peasant.variants['standard-dialogue-after-holy-grail']);
  assert.ok(dialogues['Grail Maiden'].variants['talking-to-them-inside-the-castle']);
  assert.ok(dialogues['Sir Percival'].variants['standard-dialogue-after-holy-grail-in-the-goblin-village']);
});

test('stage 0 reaches completion along the wiki route', (ctx) => {
  // The teleport goes through TeleportHandler, whose checks need a real player: they pass, and it moves at once.
  ctx.mock.method(PluginManager.getCoreApi().TeleportHandler, 'checkReqs', () => true);
  ctx.mock.method(PluginManager.getCoreApi().TeleportHandler, 'teleport', (player, to, _type, _warn, onArrival) => { player.moveTo(to); onArrival?.(); });
  const h = harness();
  const p = h.player;

  // King Arthur starts it; Merlin, then the High Priest (and crone) on Entrana.
  assert.equal(h.variant(N.KING_ARTHUR), 'starting-off');
  assert.equal(h.menu(N.KING_ARTHUR, ['Yes.', 'No.']).prompt, 'Start the Holy Grail quest?');
  assert.equal(h.choice(N.KING_ARTHUR, 'Yes.').end, undefined);
  assert.equal(h.stage(), 0, 'not on the choice');
  h.line(N.KING_ARTHUR, "I'd enjoy trying that.");
  assert.equal(h.stage(), 2);
  assert.equal(p.configs.get(VARP), 2);
  assert.equal(h.talk('High Priest', N.HIGH_PRIEST), false, 'the High Priest is not the quest\'s before Merlin');
  assert.equal(h.variant(N.MERLIN), 'talking-to-merlin');
  assert.equal(h.stage(), 2, 'not on opening the talk');
  h.line(N.MERLIN, 'I believe there is a holy island somewhere not far away... I\'m not entirely sure... I spent too long inside that crystal! Anyway, go and talk to someone over there.');
  assert.equal(h.stage(), 3);
  assert.equal(h.variant(N.KING_ARTHUR), 'talking-to-merlin-updating-king-arthur');

  // Devious Minds' High Priest stages (6-8) speak first, as Desert Treasure I defers to them.
  let deviousMinds = 6;
  h.on('quest:get-stage', (request) => { if (request.key === 'devious_minds') request.stage = deviousMinds; });
  for (const stage of [6, 7, 8]) {
    deviousMinds = stage;
    assert.equal(h.talk('High Priest', N.HIGH_PRIEST), false, `Devious Minds at ${stage} keeps the High Priest`);
  }
  deviousMinds = 9;

  // The High Priest asks first; the Grail talk is behind "Ask about the Holy Grail Quest.".
  assert.equal(h.talk('High Priest', N.HIGH_PRIEST), true);
  const [greeting, priestMenu] = h.transcript().steps;
  assert.equal(greeting.text, 'Many greetings. Welcome to our fair island.');
  assert.deepEqual(priestMenu.options.map((option) => option.text), ['Ask about the Holy Grail Quest.', 'Make polite conversation.']);
  assert.equal(priestMenu.options[1].steps[0].text, 'Enjoy your stay here. May it be spiritually uplifting!');
  assert.equal(priestMenu.options[0].steps[0].player, 'Hello, I am in search of the Holy Grail.');
  assert.ok(!priestMenu.options[0].steps.some((step) => step.text === 'Wait!'), 'no "Wait!" the first time');
  // The crone's "initial" jumps lead back to her menu: the High Priest's question leaves the menu history.
  const shown = [{ step: priestMenu }];
  const croneMenu = h.menu(N.HIGH_PRIEST, ['What are the six heads?', "What's a Fisher King?", 'Ok, I will go searching.', 'What do you mean by the whistle?'], null, shown);
  assert.deepEqual(croneMenu.texts,
    ['What are the six heads?', "What's a Fisher King?", 'Ok, I will go searching.', 'What do you mean by the whistle?']);
  assert.deepEqual(shown, []);
  h.line(N.HIGH_PRIEST, 'Go to where the six heads face, blow the whistle and away you go!');
  assert.equal(h.stage(), 4);
  assert.deepEqual(h.menu(N.HIGH_PRIEST, ['What are the six heads?', "What's a Fisher King?", 'Ok, I will go searching.', 'What do you mean by the whistle?'], 'What are the six heads?').texts,
    ["What's a Fisher King?", 'Ok, I will go searching.', 'What do you mean by the whistle?', 'The point of realm crossing?']);
  h.talk('High Priest', N.HIGH_PRIEST);
  const ask = h.transcript().steps[1].options[0].steps;
  assert.equal(ask[ask.findIndex((step) => step.speaker === 'Crone')].text, 'Wait!', 'the crone stops the player the second time');
  assert.equal(h.variant(N.KING_ARTHUR), 'talking-to-merlin-updating-king-arthur', 'no "speak to Merlin" again');

  // Galahad lends the napkin, and only the napkin.
  assert.equal(h.variant(N.GALAHAD), 'talking-to-sir-galahad');
  assert.deepEqual(h.menu(N.GALAHAD, ['So how can I find it?', 'What are you talking about?', 'Why did you leave?', "Why didn't you bring the Grail with you?", "Well, I'd better be going then."], "I'm on a quest to find the Holy Grail!").texts,
    ['So how can I find it?', 'What are you talking about?', 'Why did you leave?', "Why didn't you bring the Grail with you?"]);
  assert.deepEqual(h.menu(N.GALAHAD, ['So how can I find it?', 'What are you talking about?', 'Why did you leave?', "Why didn't you bring the Grail with you?"], 'So how can I find it?').texts,
    ['What are you talking about?', 'Why did you leave?', "Why didn't you bring the Grail with you?", "Well, I'd better be going then."]);
  // "Why did you leave?" goes on to lend the cloth.
  h.line(N.GALAHAD, 'Leaving was tough for me, so I took this small cloth from the table as a keepsake.');
  assert.deepEqual(h.transcript().steps.map((step) => step.player ?? step.id), ["I don't suppose I could borrow that? It could come in useful on my quest.", 'TCOaoy', 'IWEKeT']);
  assert.equal(h.condition(N.GALAHAD, 'If the player talked to the High Priest of Entrana first:'), true);
  h.message(N.GALAHAD, 'TCOaoy');
  h.action(N.GALAHAD, 'IWEKeT');
  assert.equal(p.inventory.getAmount(I.HOLY_TABLE_NAPKIN), 1);
  assert.equal(p.inventory.getAmount(I.MAGIC_WHISTLE), 0, 'the whistles are in Draynor Manor');
  const galahadTop = ['Are you any relation to Sir Galahad?', "I'm on a quest to find the Holy Grail!", 'Do you get lonely here on your own?', 'I seek an item from the realm of the Fisher King.'];
  assert.deepEqual(h.menu(N.GALAHAD, galahadTop).texts, galahadTop.slice(0, 3), 'no napkin option once it is carried');

  // Draynor Manor: two whistles on the table, for the napkin holder.
  h.enterZone(3108, 3359, 2);
  const whistles = h.ground.lying.filter((entry) => entry.getItem().getId() === I.MAGIC_WHISTLE);
  assert.equal(whistles.length, 2);
  assert.deepEqual([whistles[0].getPosition().getX(), whistles[0].getPosition().getY(), whistles[0].getPosition().getZ()], [3107, 3359, 2]);
  assert.equal(whistles[0].options.goesGlobal, false, 'nobody else sees them');
  h.ground.lying.length = 0;
  h.add(I.MAGIC_WHISTLE, 2);

  // The tower north of the Brimhaven gold rocks.
  p.setLocation(2742, 3235);
  h.item('Magic whistle', 'Blow');
  assert.deepEqual(p.moves.at(-1), [2806, 4715, 0], 'the withered realm, east of the bridge');

  // The Titan: Excalibur for the killing blow, then over the bridge.
  const t = h.titan();
  assert.equal(h.talk('Black Knight Titan', N.BLACK_KNIGHT_TITAN, t.npc), true);
  assert.equal(h.transcript().variant, 'encountering-the-black-knight-titan', 'his page is not indexed, so Talk-to starts it');
  assert.equal(h.condition(N.BLACK_KNIGHT_TITAN, 'If the player uses the excalibur to defeat the Black Knight Titan:'), false);
  h.choice(N.BLACK_KNIGHT_TITAN, 'Okay, have at ye oh evil knight!', t.npc);
  assert.deepEqual(t.npc.attacked, [p], 'he attacks once challenged');
  p.setLocation(2792, 4722);
  h.wield(I.EXCALIBUR);
  t.hit();
  assert.equal(t.die().preventDeath, false);
  assert.ok(p.messages.includes('Well done! You have defeated the Black Knight Titan!'));
  assert.equal(h.stage(), 4, 'the Titan sets no stage');
  assert.deepEqual(p.moves.at(-1), [2790, 4722, 0], 'carried past him');

  // The fisherman leaves a bell; ringing it by the bricks takes the player in.
  h.line(N.FISHERMAN_2, BELL_LINE);
  const bell = h.ground.lying.find((entry) => entry.getItem().getId() === I.GRAIL_BELL);
  assert.ok(bell, 'a bell by the bricks');
  assert.deepEqual([bell.getPosition().getX(), bell.getPosition().getY()], [2762, 4694]);
  h.ground.lying.length = 0;
  h.add(I.GRAIL_BELL);
  p.setLocation(2762, 4694);
  h.item('Grail bell', 'Ring');
  assert.equal(h.transcript().variant, 'ringing-the-grail-bell');
  assert.equal(h.condition(N.GRAIL_MAIDEN, 'If the player rings the Grail bell and is at least four tiles by the dismantled bricks:'), true);
  assert.equal(h.condition(N.GRAIL_MAIDEN, 'If the player rings the Grail bell but is not by the dismantled bricks:'), false);
  const inside = h.message(N.GRAIL_MAIDEN, 'TXKuhf');
  assert.deepEqual(inside.box, { statement: true });
  assert.deepEqual(p.moves.at(-1), [2761, 4692, 0], 'inside as the box shows');

  // The Grail can't be moved yet.
  assert.equal(h.pickUp(I.HOLY_GRAIL).handled, true);
  assert.match(p.statements.at(-1).text, /shouldn't be moved/);

  // The Fisher King asks for his son.
  assert.equal(h.variant(N.THE_FISHER_KING), 'talking-to-the-fisher-king');
  assert.deepEqual(h.menu(N.THE_FISHER_KING, ['How did you know what I have been doing?', 'I seek the Holy Grail.', "You don't look too well."], 'How did you know what I have been doing?').texts,
    ['I seek the Holy Grail.', "You don't look too well.", 'Do you mind if I have a look around?']);
  h.choice(N.THE_FISHER_KING, "You don't look too well.");
  assert.equal(h.stage(), 4, 'not on the choice');
  h.line(N.THE_FISHER_KING, 'I shall go and see if I can find him.');
  assert.equal(h.stage(), 8);
  p.setLocation(2762, 4688, 1);
  h.item('Magic whistle', 'Blow');
  assert.deepEqual(p.moves.at(-1), [2741, 3235, 0], 'back under the Brimhaven tower');

  // King Arthur's feather.
  assert.equal(h.variant(N.KING_ARTHUR), 'talking-to-king-arthur');
  assert.equal(h.condition(N.KING_ARTHUR, 'If the player has one free inventory space:'), true);
  assert.deepEqual(h.message(N.KING_ARTHUR, 'Vfcrb6').box, { items: [I.MAGIC_GOLD_FEATHER] });
  assert.equal(p.inventory.getAmount(I.MAGIC_GOLD_FEATHER), 1, 'in the pack as the box shows');
  h.action(N.KING_ARTHUR, 'QFSQAR');
  assert.equal(p.inventory.getAmount(I.MAGIC_GOLD_FEATHER), 1);
  // Asked again with the feather: Arthur says so instead.
  assert.equal(h.condition(N.KING_ARTHUR, 'If the player does not have enough inventory space:'), false);
  assert.equal(h.condition(N.KING_ARTHUR, 'If the player has one free inventory space:'), true);
  assert.equal(h.message(N.KING_ARTHUR, 'Vfcrb6').steps[0].text, "You've got one of the feathers somewhere - off you go.");
  h.action(N.KING_ARTHUR, 'QFSQAR');
  assert.equal(p.inventory.getAmount(I.MAGIC_GOLD_FEATHER), 1);

  // The feather leads to the sacks; opening them frees Percival.
  p.setLocation(2964, 3420);
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), 'The feather points to the north.');
  p.setLocation(2960, 3506);
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), 'The feather points at the sacks.');
  const opened = h.object('Sacks', 'Open', 2962, 3506);
  assert.equal(opened.event.handled, true);
  assert.equal(h.spawned.some((npc) => npc.definition.id === N.SIR_PERCIVAL), false, 'not before the box is continued');
  assert.equal(h.transcript().variant, 'talking-to-sir-percival');
  assert.equal(h.condition(N.SIR_PERCIVAL, 'If the player prods at the sacks:'), false);
  assert.equal(h.condition(N.SIR_PERCIVAL, 'If the player attempts to open the sack:'), true);
  h.message(N.SIR_PERCIVAL, 'VHDHnK').after();
  assert.equal(h.spawned.at(-1).definition.id, N.SIR_PERCIVAL);
  assert.equal(h.condition(N.SIR_PERCIVAL, 'If the player attempts to open the sack:'), false);
  assert.deepEqual(h.menu(N.SIR_PERCIVAL, ['How did you end up in a sack?', 'Come with me, I shall make you a king.', 'Your father wishes to speak to you.'], 'How did you end up in a sack?').texts,
    ['Come with me, I shall make you a king.', 'Your father wishes to speak to you.']);
  assert.equal(h.action(N.SIR_PERCIVAL, 'qp35mx').steps[0].type, 'choice', 'the sack story goes back to his menu');
  assert.equal(h.condition(N.SIR_PERCIVAL, 'If the player has the magic whistle:'), true);
  h.message(N.SIR_PERCIVAL, 'xUC5cW');
  assert.equal(h.stage(), 8);
  assert.equal(p.inventory.getAmount(I.MAGIC_WHISTLE), 2, 'closing on the whistle box keeps both whistles and the stage');
  h.line(N.SIR_PERCIVAL, 'Ok, I will see you there then!');
  assert.equal(h.stage(), 9);
  assert.equal(p.inventory.getAmount(I.MAGIC_WHISTLE), 1, 'one whistle went to Percival');
  assert.equal(p.inventory.getAmount(I.HOLY_GRAIL), 0, 'the Grail is still in the castle');
  assert.equal(h.variant(N.SIR_PERCIVAL), 'talking-to-sir-percival-subsequent-dialogue-with-sir-percival');

  // Back to the restored realm, where the Grail may be taken.
  p.setLocation(2741, 3234);
  h.item('Magic whistle', 'Blow');
  assert.deepEqual(p.moves.at(-1), [2678, 4715, 0], 'the restored realm');
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), 'Nothing interesting happens.', 'the feather is done once Percival is found');
  assert.equal(h.talk('King Percival', N.KING_PERCIVAL), true);
  assert.equal(h.transcript().variant, 'talking-to-sir-percival-talking-to-sir-percival-at-the-fisher-realm');
  assert.equal(h.variant(N.KING_ARTHUR), 'talking-to-merlin-updating-king-arthur', 'Arthur waits for the Grail');
  assert.equal(h.pickUp(I.HOLY_GRAIL).handled, false);
  h.add(I.HOLY_GRAIL);
  assert.equal(h.pickUp(I.HOLY_GRAIL).handled, true);
  assert.match(p.statements.at(-1).text, /might be greedy/);

  // Merlin knows; then King Arthur takes the Grail.
  assert.equal(h.talk('Merlin', N.MERLIN), true);
  assert.equal(h.transcript().steps[0].text, 'My magic powers tell me that you have discovered the Grail! Take it to Arthur immediately!');
  assert.equal(h.variant(N.KING_ARTHUR), 'talking-to-king-arthur-2');
  h.action(N.KING_ARTHUR, 'MtgzHp');
  assert.equal(h.stage(), 10);
  assert.equal(p.configs.get(VARP), 10);
  assert.equal(p.inventory.getAmount(I.HOLY_GRAIL), 0, 'King Arthur keeps the Grail');
});

test('a Titan killed without Excalibur regenerates and keeps the bridge', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 4);
  p.setLocation(2792, 4722);
  h.wield(I.BRONZE_SHORTSWORD);
  const t = h.titan();
  t.hit();
  const death = t.die();
  assert.equal(death.preventDeath, true);
  assert.equal(t.npc.hitpoints(), 142);
  assert.deepEqual(h.transcript().steps.map((step) => [step.speaker, step.text.replace(/<[^>]*>/g, '')]),
    [['Black Knight Titan', 'Puny mortal... You cannot defeat me...'], ['Black Knight Titan', 'I... Am... INVINCIBLE!!!']]);
  assert.equal(p.messages.at(-1), 'Maybe you need something more to beat the titan?');
  assert.equal(p.moves.length, 0);
  assert.equal(h.stage(), 7, 'as recorded');

  // A Ranged or Magic blow still counts if Excalibur is wielded when it lands.
  h.wield(I.EXCALIBUR);
  t.hit();
  assert.equal(t.die().preventDeath, false);
});

test('the whistle only works under the Brimhaven tower or in the realm', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 4);
  p.setLocation(2743, 3175);
  h.item('Magic whistle', 'Blow');
  assert.equal(p.moves.length, 0, 'the old, wider area is not the realm crossing');
  assert.equal(p.statements.at(-1).text, 'The whistle makes no noise. It will not work in this location.');
});

test('each ask leaves a bell, and ringing away from the bricks does nothing', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 4);
  h.line(N.FISHERMAN_2, BELL_LINE);
  h.line(N.FISHERMAN_2, BELL_LINE);
  assert.equal(h.ground.lying.length, 2, 'one per ask, as captured');
  assert.equal(h.ground.lying[0].options.despawnDelay, 500);
  h.add(I.GRAIL_BELL);
  h.ground.lying.length = 0;
  h.line(N.FISHERMAN_2, BELL_LINE);
  assert.equal(h.ground.lying.length, 0, 'not while one is owned');
  p.setLocation(2780, 4700);
  assert.equal(h.condition(N.GRAIL_MAIDEN, 'If the player rings the Grail bell but is not by the dismantled bricks:'), true);
  assert.equal(h.condition(N.GRAIL_MAIDEN, 'If the player rings the Grail bell and is at least four tiles by the dismantled bricks:'), false);
});

test('the whistles need the napkin, and the sacks need the feather', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 4);
  h.enterZone(3108, 3359, 2);
  assert.equal(h.ground.lying.length, 0, 'unseen without the napkin');

  h.quest.setStage(p, 8);
  const prodded = h.object('Sacks', 'Open', 2962, 3506);
  assert.equal(prodded.event.handled, true);
  assert.equal(p.statements.at(-1).text, 'You hear a muffled groan. The sack wriggles slightly.');
  assert.equal(h.spawned.length, 0, 'no Percival without the feather');
  assert.equal(h.object('Sacks', 'Open', 2951, 3507).result, false, 'other sacks are not his');
});

test('feather directions near, far and underground', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 8);
  p.setLocation(2958, 3510);
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), 'The feather points to somewhere nearby.');
  p.setLocation(3000, 3506);
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), 'The feather points to the west.');
  p.setLocation(2900, 9800);
  h.item('Magic gold feather', 'Blow-on');
  assert.equal(p.messages.at(-1), "The feather doesn't seem to work here...");
});

test('quest NPCs keep their own pages outside the quest', () => {
  const h = harness();
  const p = h.player;
  assert.equal(h.variant(N.GALAHAD), null);
  assert.equal(h.talk('High Priest', N.HIGH_PRIEST), false);
  assert.equal(h.variant(N.SIR_GAWAIN), null);
  assert.equal(h.variant(N.PEASANT), 'talking-to-the-fisherman-peasant');
  assert.deepEqual(h.variant(N.PEASANT_2), { page: 'Peasant', variant: 'standard-dialogue-after-holy-grail' });
  const restoredMaiden = { getLocation: () => new core.Location(2631, 4677, 0) };
  assert.deepEqual(h.variant(N.GRAIL_MAIDEN, restoredMaiden), { page: 'Grail Maiden', variant: 'talking-to-them-inside-the-castle' });

  h.quest.setStage(p, 10);
  assert.deepEqual(h.variant(N.KING_ARTHUR), { page: 'King Arthur', variant: 'standard-dialogue-after-completing-holy-grail' });
  assert.deepEqual(h.variant(N.MERLIN), { page: 'Merlin', variant: 'after-holy-grail' });
  assert.equal(h.variant(N.GALAHAD), null);
  assert.equal(h.talk('High Priest', N.HIGH_PRIEST), false);
  assert.equal(h.talk('Merlin', N.MERLIN), false);
  assert.deepEqual(h.variant(N.SIR_PERCIVAL), { page: 'Sir Percival', variant: 'standard-dialogue-after-holy-grail-in-the-goblin-village' });
});

test('Galahad pours a cup of tea, once per line', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 3);
  const tea = h.message(N.GALAHAD, 'lIuD4R');
  assert.deepEqual(tea.box, { statement: true });
  assert.equal(p.inventory.getAmount(I.CUP_OF_TEA_2), 0, 'not before the box is continued');
  tea.after();
  assert.equal(p.inventory.getAmount(I.CUP_OF_TEA_2), 1);
  assert.equal(h.action(N.GALAHAD, '7SPxqF').handled, true);
  assert.equal(p.inventory.getAmount(I.CUP_OF_TEA_2), 1, 'the receive marker does not pour a second');
});

/** Runs the server's task queue for `ticks` ticks (the crone's walk and watch are tasks). */
function tick(ticks = 1) {
  for (let i = 0; i < ticks; i++) core.TaskManager.process();
}

test('the crone appears as her first line opens, walks to the player and stays one', () => {
  const h = harness();
  const p = h.player;
  h.quest.setStage(p, 3);
  p.setLocation(2850, 3347);
  const crone = { speaker: 'Crone' };
  const first = 'Did you say the Grail? You are a Grail knight, yes? Well you\'d better hurry. A Fisher King is in pain.';
  // The priest's own lines add nobody.
  h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: 'Nor do I really care.', step: { speaker: 'High Priest' } }).before?.();
  const request = h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: first, step: crone });
  assert.equal(h.spawned.length, 0, 'not when the option is picked: tick 740 adds her as her line opens');
  request.before();
  assert.equal(h.spawned.length, 1);
  const [npc] = h.spawned;
  assert.equal(npc.getId(), N.CRONE);
  assert.deepEqual([npc.definition.x, npc.definition.y, npc.definition.z], [2851, 3342, 0]);
  assert.equal(npc.definition.face, core.Direction.SOUTH.getId());
  assert.equal(npc.definition.owner, p);
  assert.equal(npc.definition.ownerOnly, true);
  assert.deepEqual(p.faced, [[2851, 3342]], 'the player turns to her (tick 740)');
  assert.deepEqual(npc.steps, [], 'she steps from the next tick');
  tick();
  // Ticks 741-745: north, north, north-west, north.
  assert.deepEqual(npc.steps, [[2851, 3344], [2850, 3346]]);

  // Her later lines, and the "Wait!" talk (tick 768), add no second crone; the player turns to her
  // where she stands now, and she to the player.
  let facedPlayer = null;
  npc.setPositionToFace = (tile) => { facedPlayer = [tile.getX(), tile.getY()]; };
  h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: 'Wait!', step: crone }).before();
  assert.equal(h.spawned.length, 1);
  assert.equal(p.faced.length, 2);
  assert.deepEqual(facedPlayer, [2850, 3347]);

  // Ours: she goes once the player is out of view of her.
  tick(10);
  assert.equal(h.removed.length, 0, 'she stays while the player is near');
  p.setLocation(2830, 3344);
  tick(5);
  assert.deepEqual(h.removed, [npc]);
  h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: first, step: crone }).before();
  assert.equal(h.spawned.length, 2, 'a new talk brings her back');
});

test('the crone walks beside the player, not onto the priest', () => {
  const h = harness();
  h.quest.setStage(h.player, 3);
  h.player.setLocation(2851, 3350);
  const priest = { getLocation: () => new core.Location(2851, 3349, 0) };
  h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: 'Wait!', step: { speaker: 'Crone' }, npc: priest }).before();
  tick();
  const target = h.spawned[0].steps.at(-1);
  assert.notDeepEqual(target, [2851, 3349], 'the priest stands there');
  assert.ok(Math.abs(target[0] - 2851) <= 1 && Math.abs(target[1] - 3350) <= 1, `beside the player: ${target}`);
});

test('the crone goes on logout', () => {
  const h = harness();
  h.quest.setStage(h.player, 3);
  h.player.setLocation(2850, 3347);
  h.emit('npc-dialogue:line', { npcId: N.HIGH_PRIEST, text: 'Wait!', step: { speaker: 'Crone' } }).before();
  assert.equal(h.spawned.length, 1);
  h.logout();
  assert.deepEqual(h.removed, h.spawned);
  // Her pending watch finds her gone and does nothing more.
  tick(5);
  assert.equal(h.removed.length, 1);
});

test('Talk-to on the crone plays her part of the Grail talk', () => {
  const h = harness();
  h.quest.setStage(h.player, 3);
  assert.equal(h.talk('Crone', N.CRONE), true);
  const first = h.transcript().steps[0];
  assert.equal(first.speaker, 'Crone');
  assert.match(first.text, /^Did you say the Grail\?/);
  h.quest.setStage(h.player, 4);
  h.talk('Crone', N.CRONE);
  assert.equal(h.transcript().steps[0].text, 'Wait!');
  h.quest.setStage(h.player, 10);
  assert.equal(h.talk('Crone', N.CRONE), false, 'not hers after the quest');
});

test('the Black Knight Titan never leaves his tile and is back 4 ticks after removal', () => {
  const h = harness();
  const titan = core.NPC.create(N.BLACK_KNIGHT_TITAN, new core.Location(2791, 4722, 0));
  assert.equal(titan.getMovementQueue().getMobility().canMove(), true);
  h.emit('npc:added', { npc: titan });
  assert.equal(titan.getMovementQueue().getMobility().canMove(), false, 'Wiki: he does not move from his tile');
  // A respawn is a fresh copy, added the same way.
  const respawned = titan.clone();
  h.emit('npc:added', { npc: respawned });
  assert.equal(respawned.getMovementQueue().getMobility().canMove(), false);
  // Other NPCs are left alone.
  const peasant = core.NPC.create(N.PEASANT, new core.Location(2787, 4722, 0));
  h.emit('npc:added', { npc: peasant });
  assert.equal(peasant.getMovementQueue().getMobility().canMove(), true);
  // The capture (243/930072): removed tick 2390, added 2394. It beats the Wiki's respawn 5.
  assert.equal(core.NpcDefinition.forId(N.BLACK_KNIGHT_TITAN).getRespawn(), 4);
});

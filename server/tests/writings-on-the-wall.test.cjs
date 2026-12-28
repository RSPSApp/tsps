// Run after `yarn build`: node --test tests/writings-on-the-wall.test.cjs
//
// Focused regression for The Writing's on the Wall (quest 219), from Land's End to the reward. It dispatches the
// plugin's real hooks through the engine's own dialogue manager and asserts the stage and clue varbits, the scenes, who
// stands where and the text. Stages, varbits, tiles and ticks are those of a live playthrough (RSProx, revision 243).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { Gamevals, GamevalKind } = require('../dist/game/cache/Gamevals');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const runtime = require('../plugins/quests/QuestRuntime');
const { questRowById } = require('../plugins/quests/QuestList.QuestRuntime');

const STAGE_VARBIT = 16800;
const BETTY = 16850;
const HUDSON = 16861;
const BREIMAN = 16866;
const CAMPTER = 16871;
const MONK = 16873;
const JOYCE = 16874;
const HUGOR = 7478;
const LAN = 16805; // the resolved child of the multi-NPC 7479

let api;
let quest;
let handlers;
let spawned;

let now = 0; // ticks run so far
function tick(player) {
  now += 1;
  TaskManager.process();
  player?.area?.process?.(player);
}

function createPlayer(levels = { agility: 22, thieving: 20 }) {
  const attributes = new Map([['writings-on-the-wall:stage-v2', true]]); // a save on the recorded stages
  const messages = [];
  const varbits = new Map();
  const sender = new Proxy(
    {
      getVarbit: (id) => varbits.get(id) ?? 0,
      closes: 0,
      // As the engine: closing the interfaces ends the conversation.
      sendInterfaceRemoval: () => { sender.closes += 1; player.dialogue.reset(); return sender; },
      sendVarbit: (id, value) => {
        if (id === STAGE_VARBIT && varbits.get(id) !== value) player.stages.push(value);
        varbits.set(id, value);
        return sender;
      },
      sendConfig: () => sender,
      // What the client last had drawn on a tile, by shape.
      sendObjectRemoval: (object) => { player.drawn.delete(locKey(object)); return sender; },
      sendObject: (object) => { player.drawn.set(locKey(object), object.getId()); return sender; },
      sendSoundEffect: (id) => { player.sounds.push(id); return sender; },
      sendString: (text, uid) => { player.strings.set(uid, text); return sender; },
      sendCameraMoveTo: (x, y, height) => { player.cameras.push([x, y, height]); return sender; },
      sendCameraLookAt: (x, y, height) => { player.cameras.push([x, y, height]); return sender; },
      sendJingle: () => sender,
      sendSong: (id) => { player.songs.push(id); return sender; },
      sendCameraReset: () => { player.cameraResets += 1; return sender; },
      sendInterface: (id) => { player.opened.push(id); return sender; },
      mountSubInterface: (uid, group, type, options) => { player.fades.push([options.postScripts[0].args[1] === 255 ? 'out' : 'in', now]); return uid; },
    },
    { get(target, property) { return property in target ? target[property] : () => sender; } },
  );
  const { Skill } = api.core;
  const player = {
    attributes, messages, varbits, lastDialogues: null, cameraResets: 0, opened: [], moved: [], xp: [], fades: [], walked: [],
    stages: [], sounds: [], songs: [], cameras: [], animations: [], strings: new Map(), drawn: new Map(),
    location: new api.core.Location(1519, 3438, 0),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => 'wotw-test',
    getDisplayName: () => 'wotw-test',
    getPacketSender: () => sender,
    sendMessage: (message) => messages.push(message),
    isRegistered: () => true,
    getSkillManager: () => ({
      getMaxLevel: (skill) => (skill === Skill.AGILITY ? levels.agility : skill === Skill.THIEVING ? levels.thieving : 1),
      addExperiences: (skill, amount) => player.xp.push([skill.getName(), amount]), addExperience() {}, getExperience: () => 0,
    }),
    getDialogueManager: () => player.dialogue,
    getLocation: () => player.location,
    getInventory: () => player.inventory,
    moveTo: (location) => { player.moved.push([location.getX(), location.getY(), now]); player.location = location; },
    performAnimation: (animation) => { player.animation = animation; player.animations.push(animation.getId()); },
    performGraphic() {},
    setPositionToFace: (location) => { player.facing = location; },
    forcePositionToFace: (location) => { player.facing = location; },
    getMovementQueue: () => {
      const queue = {
        didMovePreviousCycle: () => false,
        isMovementBlocked: () => player.blocked === true,
        setBlockMovement: (blocked) => { player.blocked = blocked; return queue; },
        reset: () => queue,
        // As the engine: a player whose movement is blocked takes no new checkpoint.
        addCheckpoint: (tile) => { if (player.blocked) return; player.walked.push([tile.getX(), tile.getY()]); player.location = tile; },
      };
      return queue;
    },
    getHitpoints: () => 10,
    getPrivateArea: () => null,
    setFlag() {},
    getIndex: () => 1,
    getAsPlayer: () => player,
    setUntargetable() {},
    isRunningReturn: () => player.running === true,
    setRunning: (running) => { player.running = running; player.ran ||= running; },
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getEquipment: () => ({ refreshItems() {} }),
    getArea: () => player.area ?? null,
    setArea: (area) => { player.area = area; },
    isPlayer: () => true,
  };
  player.dialogue = new DialogueManager(player);
  const start = player.dialogue.startDialogues.bind(player.dialogue);
  player.dialogue.startDialogues = (builder, owner) => { player.lastDialogues = builder; start(builder, owner); };
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  return player;
}

const locKey = (object) => `${object.getLocation().getX()},${object.getLocation().getY()},${object.getType()}`;
const entries = (player) => [...player.lastDialogues.getDialogues().values()];
const lines = (player) => entries(player).filter((entry) => typeof entry.getText === 'function').map((entry) => entry.getText());
const shown = (player) => player.dialogue.getCurrent();
const options = (player) => { read(player); return shown(player)?.getOptions() ?? []; };

/** Continues the conversation until it asks something, hands over to the next one, or is over. */
function read(player) {
  const chain = player.lastDialogues;
  while (player.lastDialogues === chain && shown(player) && !(shown(player) instanceof api.core.OptionDialogue)) player.dialogue.advance();
}

/** Reads up to the line starting with `text`, which is then on screen. */
function readTo(player, text) {
  while (!shown(player)?.getText?.().startsWith(text)) {
    assert.ok(shown(player) && !(shown(player) instanceof api.core.OptionDialogue), `"${text}" comes up`);
    player.dialogue.advance();
  }
}

/** Reads on to the menu and picks an option by its text. */
function choose(player, option) {
  read(player);
  const index = options(player).indexOf(option);
  assert.ok(index >= 0, `"${option}" is offered (${JSON.stringify(options(player))})`);
  player.dialogue.handleOption(index + 1);
}

/** Picks each option in turn and reads what follows. */
function ask(player, ...labels) {
  for (const label of labels) { choose(player, label); read(player); }
}

const talk = (player, name, npcId) => handlers.npc.get(name)['Talk-to']({ player, npcId });
const owned = (player, id) => spawned.filter((npc) => npc.owner === player && npc.id === id && !npc.removed);
const login = (player) => { for (const hook of handlers.login) hook({ player }); };
const flag = (player, name) => player.getAttribute('writings-on-the-wall:flags')?.[name] ?? 0;
const at = (player) => [player.location.getX(), player.location.getY()];
const moves = (player) => player.moved.map(([x, y]) => [x, y]);
const fades = (player) => player.fades.map(([way]) => way);
const UNCOVERED = "@mes_hl_pur@You feel like you've probably uncovered everything you can here.";

// One tick of a named area of the quest's, for a player standing wherever the test put them.
const areaTick = (name, player) => handlers.areas.find((area) => area.constructor.name === name)
  .process({ isPlayer: () => true, getAsPlayer: () => player });
const seed = (player, levels) => player.setAttribute('writings-on-the-wall:flags', { ...(player.getAttribute('writings-on-the-wall:flags') ?? {}), ...levels });

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  ObjectDefinition.init(); // the object-definition table the real dispatcher resolves against
  spawned = [];
  handlers = { npc: new Map(), login: [], events: [], areas: [], routes: [] };
  const realApi = PluginManager.createApi('WritingsOnTheWallTest');
  api = {
    core: { ...PluginManager.getCoreApi() },
    persistAttribute() {},
    spawnNpc(definition) {
      const npc = {
        id: definition.id, owner: definition.owner, removed: false, walked: [], animations: [],
        getMovementQueue: () => ({ addCheckpoint: (tile) => npc.walked.push([tile.getX(), tile.getY()]) }),
        performAnimation: (animation) => npc.animations.push(animation.getId()),
        setPositionToFace(location) { npc.facing = [location.getX(), location.getY()]; },
        setFaceAngle(angle) { npc.angle = angle; return npc; },
        holdFaceTile(location) { npc.facing = location && [location.getX(), location.getY()]; return npc; },
        setMovementSteps(steps) { npc.steps = steps; npc.ran ||= steps === 2; return npc; },
        setBaseAnimations(sequences) { npc.sequences = sequences; return npc; },
        setNpcTransformationId(shape) { npc.shape = shape; return npc; },
        forceChat(text) { npc.shouted = text; },
        setFlag() {},
        setArea() {},
        isRegistered: () => !npc.removed,
        isPlayer: () => false,
        isNpc: () => true,
        getAsNpc: () => npc,
        getIndex: () => 2,
        getId: () => definition.id,
        getOwner: () => definition.owner,
        at: { x: definition.x, y: definition.y },
        getLocation: () => ({ getX: () => npc.at.x, getY: () => npc.at.y, getZ: () => 0 }),
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) { npc.removed = true; },
    onNpcInteraction: (name, actions) => { handlers.npc.set(name, actions); realApi.onNpcInteraction(name, actions); },
    onObjectInteraction: (name, actions) => realApi.onObjectInteraction(name, actions),
    onObjectRoute: (handler) => handlers.routes.push(handler),
    onBeforeObjectInteraction: (handler) => realApi.onBeforeObjectInteraction(handler),
    onItemAction: (name, actions) => realApi.onItemAction(name, actions),
    onPlayerLogin: (handler) => handlers.login.push(handler),
    registerArea(area) { handlers.areas.push(area); },
    onCustomEvent(name, handler) {
      const custom = handlers.custom ??= {}, before = custom[name];
      custom[name] = before ? (event) => { before(event); handler(event); } : handler;
    },
    emitCustomEvent(name, event) { handlers.events.push({ name, event }); },
    onInterfaceActionButton() {},
    onPlayerLevelUp() {},
    onPlayerLogout() {},
  };
  // The route itself is the engine's; record where each scene walk is sent and arrive there.
  api.core.PathFinder = {
    calculateWalkRoute(mobile, x, y) {
      if (mobile.isNpc?.()) { mobile.walked.push([x, y]); mobile.at = { x, y }; return 1; }
      mobile.getMovementQueue().addCheckpoint(new api.core.Location(x, y, 0));
      return 1;
    },
  };
  require('../plugins/quests/quests/TheWritingsOnTheWall.Quest')(api);
  quest = runtime.getRegisteredQuests().find((entry) => entry.name === "The Writing's on the Wall");
  assert.ok(quest, "The Writing's on the Wall registers");
});

test('the quest is keyed on the cache: row 219, varbit wotw, completion 48, and the NPC ids by name', () => {
  const row = questRowById(219, CacheDefinitions);
  assert.equal(row.displayname[0], "The Writing's on the Wall");
  assert.equal(row.endstate[0], 48);
  assert.deepEqual(row.requirement_stats, [16, 22, 17, 20]);
  assert.equal(row.startnpc[0], 16845);
  const gamevals = new Gamevals();
  assert.equal(gamevals.namesOf(GamevalKind.VARBIT).get(STAGE_VARBIT), 'wotw');
  assert.equal(gamevals.namesOf(GamevalKind.VARP).get(6242), 'wotw_primary');
  const npcs = gamevals.namesOf(GamevalKind.NPC);
  assert.deepEqual([BETTY, HUDSON, BREIMAN, CAMPTER, MONK, JOYCE, HUGOR, LAN].map((id) => npcs.get(id)), [
    'wotw_betty_child', 'wotw_hudson_child', 'wotw_soldier_child_1', 'wotw_soldier_child_2', 'wotw_monk', 'wotw_farmer', 'kw_hugor', 'kw_butcher_lan_vis']);
  // Lan's placed NPC (7479) is a multi-NPC keyed on wotw; the server hands plugins the resolved child.
  const sender = (stage) => ({ getVarbit: (id) => (id === STAGE_VARBIT ? stage : 0), getVarp: () => 0 });
  for (const stage of [0, 2, 4, 6, 8, 48]) assert.equal(CacheDefinitions.resolveNpc(7479, sender(stage))?.id, LAN, `stage ${stage}`);
  for (const stage of [9, 12, 20]) assert.equal(CacheDefinitions.resolveNpc(7479, sender(stage)), undefined, `stage ${stage}`);
  // Every id a handler or spawn uses must be what the server passes to interactions: the id itself resolves to itself.
  for (const id of [BETTY, HUDSON, BREIMAN, CAMPTER, MONK, JOYCE, HUGOR, LAN]) assert.equal(CacheDefinitions.resolveNpc(id, sender(4))?.id, id, `npc ${id} is not a multi-NPC parent`);
  assert.equal(quest.varbitId, STAGE_VARBIT);
  assert.equal(quest.completionValue, 48);
  assert.equal(quest.questPoints, 1);
});

test('Betty will not start the quest without 22 Agility and 20 Thieving, and starts it on Yes', () => {
  const weak = createPlayer({ agility: 21, thieving: 20 });
  talk(weak, 'Betty', BETTY);
  assert.equal(lines(weak).at(-1), 'Nothing you can help me with.');
  assert.equal(quest.getStage(weak), 0);

  const player = createPlayer();
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], 'Hello there. Who are you?');
  assert.equal(lines(player).at(-1), "You... You'd do that?");
  choose(player, 'No.');
  assert.equal(quest.getStage(player), 0);
  talk(player, 'Betty', BETTY);
  choose(player, 'Yes.');
  assert.equal(quest.getStage(player), 0, 'the player answers first');
  readTo(player, 'Thank you. Talk to Sergeant Hudson.');
  assert.equal(quest.getStage(player), 2, 'started as her answer comes up');
  assert.equal(player.getPacketSender().getVarbit(STAGE_VARBIT), 2);
  assert.ok(player.messages.includes("You've started a new quest: <col=081190>The Writing's on the Wall</col>"), 'an opaque-chatbox (default) player gets the 081190 link');
  talk(player, 'Betty', BETTY);
  assert.deepEqual(lines(player), ['Have you spoken to Sergeant Hudson yet?', 'Not yet.', 'Please hurry.']);
});

test('the soldiers speak before and after the start, and Hudson grants permission', () => {
  const player = createPlayer();
  login(player);
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.deepEqual(lines(player), ["What's going on here?", "I'm afraid there's been a murder. Now please, move along. We need space to conduct our investigation."]);
  quest.setStage(player, 2);
  talk(player, 'Corporal Breiman', BREIMAN);
  assert.equal(lines(player)[3], "We have things under control. That said, if you think you can contribute, you might want to speak to Sergeant Hudson. He's in charge here.");
  talk(player, 'Sergeant Hudson', HUDSON);
  readTo(player, 'Perhaps you\'ll get to the bottom of it faster');
  assert.equal(quest.getStage(player), 2);
  readTo(player, 'Hmm... Well if it makes Betty feel better, then fine.');
  assert.equal(quest.getStage(player), 4, 'permitted as he says so');
  assert.deepEqual(player.songs, [], 'no song while his last line is up');
  player.dialogue.advance();
  assert.deepEqual(player.songs, [897], 'Elementary as it is continued (rsprox 243/923220 tick 215)');
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.equal(lines(player)[0], 'What do I need to be doing?');
  talk(player, 'Corporal Campter', CAMPTER);
  assert.equal(lines(player)[5], "That's right. He's the brains of the operation you see. I'm Corporal Sarah Campter. It's my job, along with my partner, to gather up any evidence and interview the witnesses.");
});

test('the cache windows decide who is spawned: soldiers and Betty at Land\'s End, then Betty at the house', () => {
  const player = createPlayer();
  quest.setStage(player, 4);
  login(player);
  for (const id of [HUDSON, BREIMAN, CAMPTER, BETTY]) assert.equal(owned(player, id).length, 1, `npc ${id} at Land's End`);
  assert.equal(owned(player, MONK).length, 0);
  quest.setStage(player, 12);
  login(player);
  assert.equal(owned(player, HUDSON).length, 0, 'Hudson and the corporals are gone from 9');
  assert.equal(owned(player, JOYCE).length, 1);
  assert.equal(owned(player, MONK).length, 1);
  assert.deepEqual(owned(player, BETTY).map((npc) => [npc.at.x, npc.at.y]).sort(), [[1518, 3437], [1784, 3519]], 'Betty is still at Land\'s End too');
  player.location = new api.core.Location(1519, 3437, 0);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], 'Thank you for agreeing to help. My uncle lives south of Hosidius, just north west of the Tithe Farm.');
  assert.equal(quest.getStage(player), 12);
});

test('the Land\'s End witnesses: a clue counts as its line comes up, the first moves the stage, and the last brings the message', () => {
  const player = createPlayer();
  quest.setStage(player, 4);
  talk(player, 'Hugor', HUGOR);
  assert.equal(lines(player)[0], 'Got any *hic* wine?');
  assert.deepEqual(options(player), ['What do you know about the victim?', 'Did you see or hear anything around the time of the murder?', 'Do you know why someone would want the victim dead?', "Actually, I'll be back later."]);
  ask(player, 'What do you know about the victim?');
  assert.equal(flag(player, 'hugorAlibi'), 0, 'only the witness question sets the flag');
  assert.equal(quest.getStage(player), 4);
  assert.deepEqual(options(player), ['Did you see or hear anything around the time of the murder?', 'Do you know why someone would want the victim dead?', "That's all for now."], 'the last question asked is left out');
  choose(player, "That's all for now.");
  assert.deepEqual(lines(player), ["That's all for now."]);
  talk(player, 'Lan the Butcher', LAN);
  assert.equal(lines(player)[0], "What d'ya want?");
  choose(player, 'What do you know about the victim?');
  readTo(player, 'What basement?');
  assert.equal(flag(player, 'butcherQuestioned'), 0);
  read(player);
  assert.equal(flag(player, 'butcherQuestioned'), 1);
  assert.equal(quest.getStage(player), 6, 'the first clue moves the stage');
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[1], "I've found a few things, but I think there's still more to uncover.");
  ask(player, 'Do you know why someone would want your father dead?', "Did you see or hear anything before your father's death?");
  assert.deepEqual([flag(player, 'history'), flag(player, 'bettyAlibi')], [1, 1]);
  seed(player, { letter: 2, news: 2, wall: 1, hands: 1, knife: 1 });
  talk(player, 'Hugor', HUGOR);
  choose(player, 'Did you see or hear anything around the time of the murder?');
  assert.equal(lines(player).at(-1), 'Hmm... Interesting...');
  read(player);
  assert.equal(player.getPacketSender().getVarbit(16809), 1);
  assert.equal(player.messages.includes(UNCOVERED), false, 'the message on the wall has only been looked towards');
  object(player, 50793, 'Inspect');
  assert.equal(player.messages.filter((message) => message === UNCOVERED).length, 1);
  assert.equal(player.getPacketSender().getVarbit(16904), 1);
  assert.equal(quest.getStage(player), 6, 'and the stage waits for Hudson');
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[2], 'I guess you should let Sergeant Hudson know.');
});

test('Hudson takes the report, the scene with Betty plays, and she then sends the player to her uncle\'s', () => {
  const player = createPlayer();
  quest.setStage(player, 6);
  seed(player, { landsEndNotify: 1 });
  for (const id of [ItemIdentifiers.LETTER_18, ItemIdentifiers.NEWSPAPER_CUTTING, ItemIdentifiers.BLOODY_KNIFE_2]) player.getInventory().adds(id, 1);
  login(player);
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.equal(lines(player)[0], "I've found some interesting things that you should know about.");
  const before = spawned.length;
  read(player);
  tick(player); tick(player); tick(player);
  assert.equal(quest.getStage(player), 8);
  assert.deepEqual(spawned.slice(before).map((npc) => npc.id), [16862, 16851], 'the scene has its own Hudson and Betty');
  assert.equal(owned(player, HUDSON).length + owned(player, BETTY).length + owned(player, CAMPTER).length, 0, 'and nobody else');
  playScene(player);
  assert.equal(quest.getStage(player), 10);
  assert.deepEqual(at(player), [1519, 3437]);
  assert.deepEqual(player.cameras, [[1524, 3444, 520], [1518, 3437, 320]]);
  assert.deepEqual(fades(player), ['out', 'in', 'out', 'in']);
  assert.equal(player.blocked, false);
  assert.deepEqual([ItemIdentifiers.LETTER_18, ItemIdentifiers.NEWSPAPER_CUTTING, ItemIdentifiers.BLOODY_KNIFE_2].map((id) => carries(player, id)), [true, false, false], 'only the letter is kept');
  assert.equal(owned(player, HUDSON).length, 0);
  assert.equal(owned(player, BETTY).length, 1, 'Betty waits to be spoken to');
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player).at(-1), "Thank you. My uncle lives south of the city itself, just north west of the Tithe Farm. I'll meet you there.");
  read(player);
  assert.equal(quest.getStage(player), 12);
});

test('Betty outside the uncle\'s house, then the Hosidius witnesses and Betty\'s questions in the basement', () => {
  const player = createPlayer();
  quest.setStage(player, 12);
  login(player);
  player.location = new api.core.Location(1785, 3518, 0);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], 'You made it.');
  read(player);
  assert.equal(quest.getStage(player), 14);
  talk(player, 'Betty', BETTY);
  assert.deepEqual(lines(player), ['Have you found a way inside yet?', 'Not yet. I\'ll keep working on it.', 'Thanks. This is very unusual...']);
  quest.setStage(player, 18);
  login(player);
  talk(player, 'Monk', MONK);
  ask(player, 'Do you know anything about the person who lives in this house?');
  assert.deepEqual([flag(player, 'confrontationInfo'), flag(player, 'strangerInfo')], [1, 0]);
  choose(player, "That's all for now.");
  assert.deepEqual(lines(player), ["That's all for now.", 'Saradomin be with you.']);
  talk(player, 'Joyce', JOYCE);
  ask(player, 'Do you know anything about the person who lives in that house?');
  assert.equal(flag(player, 'strangerInfo'), 0);
  ask(player, 'Have you seen anything odd around here lately?');
  assert.equal(flag(player, 'strangerInfo'), 1);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], 'Have you found anything yet?');
  assert.deepEqual(options(player), ['Do you know why someone would want your uncle dead?', "I'll get back to it."], 'the wine and the Lodge come up once they are found');
  ask(player, 'Do you know why someone would want your uncle dead?');
  assert.equal(flag(player, 'uncleJob'), 1);
  seed(player, { certificate: 2, unfinishedDrink: 1 });
  talk(player, 'Betty', BETTY);
  ask(player, 'Was your uncle a big drinker?', 'Have you heard of the Keystone Lodge?');
  assert.deepEqual([flag(player, 'drinkingHabits'), flag(player, 'certificate')], [1, 3]);
  assert.deepEqual([16816, 16817, 16818, 16819, 16813].map((id) => player.getPacketSender().getVarbit(id)), [1, 1, 1, 1, 3]);
});

const carries = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

/** Lets a timed climb or reach finish. */
function settle(player) {
  for (let count = 0; count < 4; count++) tick(player);
}

function climbOver(player) {
  const clicked = object(player, 50812, 'Climb-over');
  settle(player);
  return clicked;
}

/** Continues whatever is said and lets the ticks between run, until the player is free again or is asked something. */
function playScene(player, ...answers) {
  for (let step = 0, idle = 0; step < 400 && idle < 8; step++) {
    const line = shown(player);
    if (line instanceof api.core.OptionDialogue) {
      if (!answers.length) return;
      choose(player, answers.shift());
    } else if (line && !(line instanceof api.core.ActionDialogue)) player.dialogue.advance();
    else tick(player);
    idle = player.blocked || shown(player) ? 0 : idle + 1;
  }
}

/** Clicks a placed loc through the real object dispatcher, with the definition the player's varbits resolve (cache names and options). */
function object(player, baseId, optionName, tile = null) {
  const definition = ObjectDefinition.forPlayer(baseId, player);
  assert.ok(definition, `loc ${baseId} resolves for the player`);
  const clickType = definition.getInteractions().findIndex((option) => option?.toLowerCase() === optionName.toLowerCase()) + 1;
  assert.ok(clickType > 0, `loc ${baseId} offers ${optionName} at this stage (has ${JSON.stringify(definition.getInteractions())})`);
  const here = tile ? new api.core.Location(...tile, 0) : player.getLocation();
  const event = {
    player, definition, objectId: baseId, clickType, option: optionName.toLowerCase(), handled: false,
    object: { getId: () => baseId, getDefinition: () => definition, getLocation: () => here },
    location: { x: here.getX(), y: here.getY(), z: 0 },
  };
  return PluginManager.emitObjectInteraction(event);
}

/** Uses an inventory item through the real item-action dispatcher. */
function item(player, itemId, optionName) {
  const definition = CacheDefinitions.getItem(itemId);
  const clickType = definition.inventoryActions.indexOf(optionName) + 1;
  assert.ok(clickType > 0, `item ${itemId} has ${optionName}`);
  let slot = -1;
  for (let index = 0; index < 28; index++) if (player.getInventory().get(index)?.getId() === itemId) slot = index;
  assert.ok(slot >= 0, `item ${itemId} is carried`);
  return PluginManager.emitItemAction({ player, item: player.getInventory().get(slot), slot, itemId, clickType, handled: false });
}

test('loc, item and interface ids are the cache names the handlers expect', () => {
  const gamevals = new Gamevals();
  const locs = gamevals.namesOf(GamevalKind.LOC);
  const expectedLocs = { 50789: 'wotw_bed_lands_end', 50793: 'wotw_blood_lands_end', 50798: 'wotw_shelves_lands_end', 50799: 'wotw_butcher_bed_lands_end',
    50800: 'wotw_hosidius_front_door', 50801: 'wotw_hosidius_back_door', 50803: 'wotw_hosidius_window', 50804: 'wotw_table_hosidius',
    50808: 'wotw_compost_bin_hosidius', 50810: 'wotw_bookcase_hosidius' };
  for (const [id, name] of Object.entries(expectedLocs)) assert.equal(locs.get(Number(id)), name);
  const objs = gamevals.namesOf(GamevalKind.OBJ);
  assert.deepEqual([ItemIdentifiers.LETTER_18, ItemIdentifiers.NEWSPAPER_CUTTING, ItemIdentifiers.BLOODY_KNIFE_2, ItemIdentifiers.HUMAN_HEAD, ItemIdentifiers.LETTER_19, ItemIdentifiers.CERTIFICATE_11].map((id) => objs.get(id)),
    ['wotw_letter_lands_end', 'wotw_news_lands_end', 'wotw_knife_lands_end', 'wotw_head_hosidius', 'wotw_letter_hosidius', 'wotw_certificate_hosidius']);
  const interfaces = gamevals.allInterfaces();
  assert.deepEqual([984, 986, 987, 988, 990].map((id) => interfaces.get(id)?.name),
    ['wotw_certificate_hosidius', 'wotw_letter_hosidius', 'wotw_letter_lands_end', 'wotw_news_lands_end', 'wotw_wall_lands_end']);
  // The names and options the hooks key on, as the cache spells them for the stage that offers them.
  const player = createPlayer();
  quest.setStage(player, 4);
  const resolved = (id) => ObjectDefinition.forPlayer(id, player);
  assert.deepEqual([resolved(50789).getName(), resolved(50789).getInteractions().filter(Boolean)], ['Dead Body', ['Inspect']]);
  assert.deepEqual([resolved(50793).getName(), resolved(50793).getInteractions().filter(Boolean)], ['Blood', ['Inspect']]);
  for (const [id, name, option] of [[50798, 'Shelves', 'Search'], [50799, 'Bed', 'Search'], [50800, 'Door', 'Open'], [50801, 'Door', 'Open'],
    [50803, 'Window', 'Climb-through'], [50808, 'Compost Bin', 'Search'], [50810, 'Bookcase', 'Search'], [41428, 'Ladder', 'Climb-up'], [41427, 'Ladder', 'Climb-down']]) {
    assert.deepEqual([resolved(id).getName(), resolved(id).getInteractions().filter(Boolean)], [name, [option]], `loc ${id}`);
  }
  const itemName = (id, option) => [CacheDefinitions.getItem(id).name, CacheDefinitions.getItem(id).inventoryActions[0]];
  assert.deepEqual([ItemIdentifiers.LETTER_18, ItemIdentifiers.LETTER_19].map((id) => itemName(id)), [['Letter', 'Read'], ['Letter', 'Read']]);
  assert.deepEqual(itemName(ItemIdentifiers.NEWSPAPER_CUTTING), ['Newspaper cutting', 'Read']);
  assert.deepEqual(itemName(ItemIdentifiers.CERTIFICATE_11), ['Certificate', 'Read']);
  assert.deepEqual(itemName(ItemIdentifiers.BLOODY_KNIFE_2), ['Bloody knife', 'Inspect']);
  assert.deepEqual(itemName(ItemIdentifiers.HUMAN_HEAD), ['Human head', 'Inspect']);
});

test('Land\'s End through the real dispatcher: the body menu, the letter, the blood wall, the shelves and Lan\'s bed', () => {
  const player = createPlayer();
  assert.equal(object(player, 50789, 'Search'), true, 'before the investigation the body can only be searched');
  assert.equal(player.messages.at(-1), 'You search the body, but find nothing of note.');
  quest.setStage(player, 4);
  assert.equal(object(player, 50789, 'Inspect'), true);
  assert.deepEqual(options(player), ['Inspect the head.', 'Inspect the arms.', 'Inspect the torso.', 'Inspect the legs.', 'Nothing.']);
  choose(player, 'Inspect the arms.');
  assert.equal(lines(player)[0], 'You inspect the victim\'s arms. They are coated in blood and both hands have been removed.');
  assert.deepEqual([flag(player, 'hands'), quest.getStage(player)], [1, 6], 'found as the box comes up');
  assert.deepEqual(options(player), ['Inspect the head.', 'Inspect the torso.', 'Inspect the legs.', 'Nothing.'], 'the part just inspected is left out');
  ask(player, 'Inspect the head.');
  assert.equal(player.getPacketSender().getVarbit(16803), 1, 'his eyes lead to the wall');
  choose(player, 'Inspect the torso.');
  assert.match(lines(player)[0], /You also spot a letter, hidden under the victim\.$/);
  choose(player, 'No.');
  assert.equal(carries(player, ItemIdentifiers.LETTER_18), false);
  object(player, 50789, 'Inspect');
  ask(player, 'Inspect the torso.');
  choose(player, 'Yes.');
  assert.equal(carries(player, ItemIdentifiers.LETTER_18), true);
  assert.equal(player.sounds.at(-1), 2582);
  assert.equal(player.getPacketSender().getVarbit(16801), 1, 'taken, not read');
  choose(player, 'Inspect the legs.');
  ask(player, 'Inspect the torso.');
  assert.doesNotMatch(options(player).join(), /Yes/, 'there is one letter');
  assert.equal(item(player, ItemIdentifiers.LETTER_18, 'Read'), true);
  assert.equal(player.getPacketSender().getVarbit(16801), 2);
  assert.deepEqual(player.opened, [987]);
  assert.equal(object(player, 50793, 'Inspect'), true);
  assert.deepEqual(player.opened.slice(-1), [990]);
  assert.equal(flag(player, 'wall'), 2);
  assert.equal(object(player, 50798, 'Search'), true);
  assert.equal(carries(player, ItemIdentifiers.NEWSPAPER_CUTTING), true);
  assert.equal(flag(player, 'news'), 1);
  assert.equal(item(player, ItemIdentifiers.NEWSPAPER_CUTTING, 'Read'), true);
  assert.deepEqual(player.opened.slice(-1), [988]);
  assert.equal(flag(player, 'news'), 2);
  assert.match(player.strings.get((988 << 16) | 6), /^Cutter Meets Justice!/, 'its columns are blank until they are filled');
  assert.match(player.strings.get((988 << 16) | 8), /^Judge Holland, /);
  assert.equal(object(player, 50799, 'Search'), true);
  assert.equal(lines(player)[0], 'You search the bed and find a bloody knife under it.');
  assert.equal(carries(player, ItemIdentifiers.BLOODY_KNIFE_2), true);
  object(player, 50799, 'Search');
  assert.equal(player.messages.at(-1), 'You search the bed, but find nothing of note.');
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.BLOODY_KNIFE_2), 1);
  talk(player, 'Lan the Butcher', LAN);
  assert.ok(options(player).includes('I found this knife under your bed...'));
  assert.equal(quest.getStage(player), 6);
  quest.setStage(player, 8);
  assert.equal(object(player, 50789, 'Search'), true, 'from stage 8 the body is searchable again, as the cache shows');
});

test('an unread letter or cutting that is lost can be found again, a read one can not', () => {
  const player = createPlayer();
  quest.setStage(player, 4);
  for (const [loc, id, clue] of [[50798, ItemIdentifiers.NEWSPAPER_CUTTING, 'news'], [50808, ItemIdentifiers.HUMAN_HEAD, 'hosidiusHead'], [50810, ItemIdentifiers.CERTIFICATE_11, 'certificate']]) {
    if (loc !== 50798) quest.setStage(player, 18);
    object(player, loc, 'Search');
    object(player, loc, 'Search');
    assert.equal(player.getInventory().getAmount(id), 1, `one from ${loc}`);
    player.getInventory().deleteNumber(id, 1);
    object(player, loc, 'Search');
    assert.equal(carries(player, id), true, `${loc} again`);
    player.getInventory().deleteNumber(id, 1);
    seed(player, { [clue]: 3 });
    object(player, loc, 'Search');
    assert.equal(carries(player, id), false, `${loc} once read`);
  }
});

test('a find is refused by a full pack, and not given again while a copy lies on the floor', (t) => {
  const player = createPlayer();
  const finds = [[4, 50798, ItemIdentifiers.NEWSPAPER_CUTTING], [4, 50799, ItemIdentifiers.BLOODY_KNIFE_2], [18, 50808, ItemIdentifiers.HUMAN_HEAD], [18, 50810, ItemIdentifiers.CERTIFICATE_11]];
  const dropped = [];
  t.mock.method(api.core.ItemOnGroundManager, 'ownedBy', () => dropped.map((id) => ({ getItem: () => new api.core.Item(id, 1) })));
  for (const [stage, loc, id] of finds) {
    quest.setStage(player, stage);
    player.inventory.resetItems();
    player.inventory.add(new api.core.Item(ItemIdentifiers.LOGS, 28), false);
    player.messages.length = 0;
    object(player, loc, 'Search');
    assert.equal(carries(player, id), false, `${loc} with a full pack`);
    assert.deepEqual(player.messages, ["You don't have enough inventory space."]);
    player.inventory.resetItems();
    if (loc === 50799) continue; // the knife is found once
    dropped.push(id);
    object(player, loc, 'Search');
    assert.equal(carries(player, id), false, `${loc} with one on the floor`);
    dropped.length = 0;
    object(player, loc, 'Search');
    assert.equal(player.inventory.getAmount(id), 1, `${loc} once it is gone`);
  }
});

test('Hosidius through the real dispatcher: locked doors, the window, the front door scene, the basement, the way back up, the clues', () => {
  const player = createPlayer();
  quest.setStage(player, 12);
  login(player);
  player.location = new api.core.Location(1785, 3518, 0);
  assert.equal(object(player, 50800, 'Open'), true);
  assert.equal(lines(player)[0], 'The door is securely locked.');
  // The cache blanks the window's Climb-through outside wotw 13-15 (issue 7891), so talking to Betty must move the stage there.
  talk(player, 'Betty', BETTY);
  read(player);
  assert.equal(quest.getStage(player), 14);
  player.moved.length = 0;
  assert.equal(object(player, 50803, 'Climb-through'), true);
  assert.equal(player.location.getX(), 1785, 'still outside while the climb starts');
  assert.equal(player.facing.getX(), 1784, 'turned to the window');
  assert.equal(player.blocked, true, 'a walk click cannot cancel the climb');
  tick(player);
  assert.equal(player.animation.getId(), 828);
  assert.equal(player.sounds.at(-1), 9527);
  assert.equal(player.messages.at(-1), 'You climb through the window.');
  assert.equal(player.blocked, false, 'free to walk once through');
  assert.equal(player.getPacketSender().getVarbit(16811), 1);
  assert.equal(player.location.getX(), 1784, 'now inside the house');
  const outside = owned(player, BETTY).find((npc) => npc.at.x === 1784);
  const before = spawned.length;
  player.animations.length = 0;
  assert.equal(object(player, 50800, 'Open', [1785, 3520]), true);
  playScene(player);
  const actor = spawned.slice(before).find((npc) => npc.id === 16851);
  assert.equal(outside.removed, true, 'the standing Betty makes way for the scene');
  assert.deepEqual(actor.at && actor.walked, [[1785, 3520], [1785, 3521], [1788, 3521]], 'in through the front door, then to the ladder');
  assert.deepEqual(actor.animations, [827], 'bends down to climb down');
  assert.deepEqual(actor.facing, [1791, 3521], 'facing east, to the ladder');
  assert.equal(actor.removed, true);
  assert.deepEqual(player.animations, [827]);
  assert.deepEqual(player.walked, [[1785, 3523], [1788, 3521]], 'the player steps back for Betty, then follows to the ladder');
  assert.deepEqual([player.ran, player.running], [true, false], 'runs after her, then the run setting is put back');
  assert.deepEqual(player.cameras, [[1783, 3525, 220], [1788, 3519, 30]]);
  assert.ok(player.sounds.includes(2419), 'the lock');
  assert.deepEqual(fades(player), ['out', 'in', 'out', 'in']);
  assert.equal(player.blocked, false);
  assert.deepEqual(Object.fromEntries(player.drawn), { '1784,3523,10': 50810, '1783,3525,0': 50803, '1783,3524,0': 7410, '1783,3523,0': 7410, '1783,3522,0': 7411, '1785,3520,0': 50800 },
    'what stood before the camera is back, and the door is shut');
  assert.deepEqual(player.stages.slice(-3), [14, 16, 18]);
  assert.deepEqual(at(player), [1749, 9933], 'in the basement, behind Betty');
  assert.deepEqual([player.facing.getX(), player.facing.getY()], [1747, 9936], 'facing the body');
  const basementBetty = owned(player, BETTY).find((npc) => npc.at.y === 9934);
  assert.deepEqual(basementBetty.facing, [1747, 9936], 'as Betty does');
  const route = { player, objectId: 50804 };
  for (const handler of handlers.routes) handler(route);
  assert.deepEqual(route.destination, { x: 1749, y: 9935, z: 0 }, 'inspected from in front of Betty');
  player.location = new api.core.Location(1749, 9935, 0);
  assert.equal(object(player, 50804, 'Inspect'), true);
  choose(player, 'Inspect the head.');
  assert.equal(lines(player)[0], "You can't inspect the victim's head as it has been completely removed.");
  assert.equal(flag(player, 'hosidiusHead'), 1);
  ask(player, 'Inspect the arms.');
  assert.equal(player.getPacketSender().getVarbit(16814), 1);
  // The only way out is the basement ladder; it climbs to the house through the generic ladder event.
  // This test captures that event through a mock: it does not run the real Ladders plugin or a real player move.
  assert.equal(object(player, 41428, 'Climb-up'), true);
  const climb = handlers.events.filter((entry) => entry.name === 'ladders:climbUp').at(-1);
  assert.deepEqual([climb.event.destination.getX(), climb.event.destination.getY()], [1788, 3521]);
  player.location = climb.event.destination;
  assert.equal(object(player, 50809, 'Search'), true);
  assert.equal(lines(player)[0], 'You search the shelves and find a very large quantity of wine. There looks to be spaces that two bottles were recently taken from.');
  assert.equal(player.getPacketSender().getVarbit(16815), 1);
  assert.equal(object(player, 50810, 'Search'), true);
  assert.equal(carries(player, ItemIdentifiers.CERTIFICATE_11), true);
  assert.equal(player.getPacketSender().getVarbit(16813), 1);
  assert.equal(item(player, ItemIdentifiers.CERTIFICATE_11, 'Read'), true);
  assert.equal(player.getPacketSender().getVarbit(16813), 2);
  assert.deepEqual(player.opened.slice(-1), [984]);
  assert.equal(object(player, 50808, 'Search'), true);
  assert.equal(lines(player)[0], 'You search the compost bin and find a decapitated head hidden in it.');
  assert.equal(flag(player, 'hosidiusHead'), 2);
  seed(player, { uncleJob: 1, strangerInfo: 1, drinkingHabits: 1, confrontationInfo: 1 });
  assert.equal(item(player, ItemIdentifiers.HUMAN_HEAD, 'Inspect'), true);
  assert.deepEqual([ItemIdentifiers.HUMAN_HEAD, ItemIdentifiers.LETTER_19].map((id) => carries(player, id)), [false, true]);
  assert.equal(flag(player, 'hosidiusHead'), 2);
  assert.equal(item(player, ItemIdentifiers.LETTER_19, 'Read'), true);
  assert.deepEqual(player.opened.slice(-1), [986]);
  assert.equal(flag(player, 'hosidiusHead'), 3);
  assert.equal(player.messages.includes(UNCOVERED), false, 'Betty\'s Keystone Lodge answer is still missing');
  talk(player, 'Betty', BETTY);
  assert.equal(options(player).includes("I reckon I've learnt everything I can."), false);
  ask(player, 'Have you heard of the Keystone Lodge?');
  assert.equal(player.messages.at(-1), UNCOVERED);
  assert.equal(player.getPacketSender().getVarbit(16905), 1);
  assert.equal(quest.getStage(player), 18, 'the stage waits for Betty');
  ask(player, "I reckon I've learnt everything I can.");
  choose(player, 'Yes, I think so.');
  assert.deepEqual(options(player), ["Let's get going.", 'I need to do something else first.']);
  assert.equal(quest.getStage(player), 20);
});

test('the back door plays the same scene from its own side', () => {
  const player = createPlayer();
  quest.setStage(player, 14);
  seed(player, { foundWindow: 1 });
  login(player);
  player.location = new api.core.Location(1788, 3525, 0);
  const before = spawned.length;
  object(player, 50801, 'Open', [1788, 3527]);
  playScene(player);
  assert.deepEqual(spawned.slice(before).find((npc) => npc.id === 16851).walked, [[1788, 3527], [1788, 3526], [1788, 3521]]);
  assert.deepEqual(Object.fromEntries(player.drawn), { '1784,3523,10': 50810, '1788,3527,0': 50801 });
  assert.equal(quest.getStage(player), 18);
  assert.deepEqual(at(player), [1749, 9933]);
});

test('Betty and the player leave for Port Piscarilius, and Hudson has them put in the cell', () => {
  const player = createPlayer();
  quest.setStage(player, 20);
  player.getInventory().adds(ItemIdentifiers.CERTIFICATE_11, 1);
  login(player);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], 'Are you ready to go to Port Piscarilius?');
  assert.deepEqual(options(player), ["Let's get going.", 'I need to do something else first.']);
  choose(player, 'I need to do something else first.');
  assert.equal(quest.getStage(player), 20);
  // A box over the fade, the move three ticks on, and the picture back after it: two ticks for the journey, one for the cell.
  const journey = (backIn, stage, tile) => {
    player.fades.length = player.moved.length = 0;
    read(player);
    assert.equal(player.blocked, true, 'held for the journey');
    const click = { player, handled: false };
    handlers.custom['player:world-input'](click);
    assert.equal(click.handled, true);
    for (let count = 0; count < 6; count++) tick(player);
    const [[, out], [way, back]] = player.fades;
    assert.deepEqual([way, player.moved[0][2] - out, back - out], ['in', 3, 3 + backIn]);
    assert.deepEqual(at(player), tile);
    assert.equal(quest.getStage(player), stage);
    assert.equal(player.blocked, false);
  };
  talk(player, 'Betty', BETTY);
  choose(player, "Let's get going.");
  journey(2, 22, [1749, 3782]);
  assert.equal(lines(player)[0], 'You depart for Port Piscarilius with Betty.');
  assert.equal(carries(player, ItemIdentifiers.CERTIFICATE_11), false);
  read(player);
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.equal(lines(player)[0], 'So here you are.');
  journey(1, 24, [1787, 3780]);
  assert.equal(lines(player)[0], 'The corporal escorts you and Betty to a cell in the nearby guardhouse.');
  read(player);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], "No, no, no! This can't be happening...");
  readTo(player, "Hmm... Alright, I'll see if I can find a way out.");
  assert.equal(quest.getStage(player), 26, 'the plank can be found');
});

test('Port Piscarilius ids are the cache names the handlers expect, resolved per stage through the real path', () => {
  const gamevals = new Gamevals();
  const locs = gamevals.namesOf(GamevalKind.LOC);
  const expected = { 50812: 'wotw_piscarilius_cell_wall', 50815: 'wotw_armour_stand_piscarilius', 50819: 'wotw_drawers_piscarilius', 63314: 'wotw_wardrobe_piscarilius',
    63315: 'wotw_bed_piscarilius', 63309: 'wotw_blood_piscarilius', 63311: 'wotw_blood_wall_piscarilius' };
  for (const [id, name] of Object.entries(expected)) assert.equal(locs.get(Number(id)), name);
  const npcs = gamevals.namesOf(GamevalKind.NPC);
  assert.deepEqual([16867, 16872].map((id) => npcs.get(id)), ['wotw_soldier_cutscene_1', 'wotw_soldier_cutscene_2']);
  const interfaces = gamevals.allInterfaces();
  assert.deepEqual([985, 991].map((id) => interfaces.get(id)?.name), ['wotw_drawers_piscarilius', 'wotw_wall_piscarilius']);
  const player = createPlayer();
  const at = (stage) => { quest.setStage(player, stage); return (id) => { const d = ObjectDefinition.forPlayer(id, player); return d ? [d.getName(), (d.getInteractions() ?? []).filter(Boolean)] : null; }; };
  assert.deepEqual(at(26)(50815), ['Dead Body', ['Inspect']]);
  assert.deepEqual(at(26)(50819), ['Drawers', ['Inspect']]);
  assert.deepEqual(at(26)(63314), ['Wardrobe', ['Search']]);
  assert.deepEqual(at(26)(63315), ['Bed', ['Search']]);
  assert.deepEqual(at(24)(50812), ['Wall', ['Remove-plank']]);
  player.getPacketSender().sendVarbit(16834, 1);
  assert.deepEqual(at(26)(50812), ['Wall', ['Climb-over']]);
  assert.deepEqual(at(32)(63309), ['Blood', ['Inspect']]);
  assert.equal(at(20)(50815)?.[1].includes('Inspect'), false, 'Jensen\'s body is not inspectable before the quest reaches Piscarilius');
});

test('the cell wall is walked to from the player\'s own side, so inside clicks can remove the plank', () => {
  const player = createPlayer();
  const routeFrom = (x, y) => {
    player.location = new api.core.Location(x, y, 0);
    const event = { player, objectId: 50812, object: { getLocation: () => new api.core.Location(1787, 3782, 0) }, destination: null };
    for (const handler of handlers.routes) handler(event);
    return event.destination;
  };
  // The cache puts the wall on the cell's north edge; rsmod reaches shape-0/rotation-1 walls
  // only from the north, which is outside the cell. The walk must stay on the inside tile.
  assert.deepEqual(routeFrom(1787, 3780), { x: 1787, y: 3781, z: 0 }, 'inside');
  assert.deepEqual(routeFrom(1787, 3783), { x: 1787, y: 3783, z: 0 }, 'outside');
  const other = { player, objectId: 50813, object: { getLocation: () => new api.core.Location(1787, 3782, 0) }, destination: null };
  for (const handler of handlers.routes) handler(other);
  assert.equal(other.destination, null, 'other objects keep their normal route');
  // The window (issue 7891) is used from the tile square in front of it, on the player's side.
  const windowRoute = (x, y) => {
    player.location = new api.core.Location(x, y, 0);
    const event = { player, objectId: 50803, destination: null };
    for (const handler of handlers.routes) handler(event);
    return event.destination;
  };
  assert.deepEqual(windowRoute(1781, 3522), { x: 1783, y: 3525, z: 0 }, 'window from outside');
  assert.deepEqual(windowRoute(1786, 3523), { x: 1784, y: 3525, z: 0 }, 'window from inside');
});

test('a door scene whose conversation is closed hands control back, and the door plays it again', () => {
  const player = createPlayer();
  quest.setStage(player, 14);
  seed(player, { foundWindow: 1 });
  login(player);
  player.location = new api.core.Location(1785, 3521, 0);
  object(player, 50800, 'Open', [1785, 3520]);
  for (let count = 0; count < 20 && !(shown(player)?.getText?.() ?? '').startsWith("That's the door open."); count++) tick(player);
  const click = { player, handled: false };
  handlers.custom['interface:close'](click);
  assert.equal(click.handled, true, 'the close button does nothing');
  player.dialogue.reset(); // something else took the chatbox
  tick(player);
  assert.equal(player.blocked, false);
  assert.equal(quest.getStage(player), 14);
  assert.equal(owned(player, BETTY).length, 1, 'Betty waits outside again');
  assert.equal([...player.drawn.values()].some((id) => id === 6926 || id === 29733), false, 'nothing is left hidden');
  object(player, 50800, 'Open', [1785, 3520]);
  playScene(player);
  assert.equal(quest.getStage(player), 18);
});

test('Port Piscarilius: the cell, the plank, the guards, Jensen\'s house and the cell blood', () => {
  const player = createPlayer();
  quest.setStage(player, 26);
  login(player);
  player.location = new api.core.Location(1787, 3780, 0);
  talk(player, 'Betty', BETTY);
  assert.deepEqual(lines(player), ['Have you found a way out yet?', 'Not yet.', "Please hurry. We need to find out what's happened."]);
  const cell = handlers.areas.find((area) => area.constructor.name === 'CellArea');
  assert.equal(cell.canTeleport(player), false);
  assert.equal(player.messages.at(-1), "A teleport block has been placed on this cell. You'll need to find another way out.");
  assert.equal(object(player, 50812, 'Remove-plank'), true);
  settle(player);
  assert.equal(player.animation.getId(), 832, 'reaches for the plank');
  assert.equal(player.sounds.at(-1), 948);
  assert.deepEqual(options(player), ['Climb through the gap.', 'Leave it.']);
  assert.equal(quest.getStage(player), 26, 'still in the cell');
  assert.equal(player.getPacketSender().getVarbit(16834), 1);
  assert.equal(climbOver(player), true);
  assert.equal(player.messages.at(-1), 'You climb through the gap at the top of the wall.');
  assert.equal(player.location.getY(), 3783, 'outside the cell');
  assert.equal(quest.getStage(player), 28);
  talk(player, 'Betty', BETTY);
  assert.equal(lines(player)[0], "What are you doing back here? You need to get over to Captain Jensen's house and then investigate whatever has happened there! Hurry!");
  // The guards send the player back to the cell.
  // The south door and the west one: the tiles in front of the guard, and his own.
  const house = handlers.areas.find((area) => area.constructor.name === 'JensenHouseArea');
  for (const [x, y] of [[1755, 3773], [1756, 3773], [1757, 3773], [1756, 3774], [1751, 3780], [1751, 3781], [1751, 3782], [1752, 3781]]) {
    player.location = new api.core.Location(x, y, 0);
    assert.ok(house.getBoundaries().some((boundary) => boundary.inside(player.location)), `${x},${y} is in the guards' area`);
    areaTick('JensenHouseArea', player);
    assert.ok(spawned.some((npc) => npc.owner === player && npc.shouted === "Hey! You're meant to be in a cell!"));
    settle(player);
    assert.deepEqual(at(player), [1787, 3780], `caught at ${x},${y}`);
    settle(player);
    assert.equal(player.blocked, false);
  }
  // The recorded way in (rsprox.com 7fa7beef t1494 to t1499), past both guards' backs to the ladder, and the tiles round the ladder.
  for (const [x, y] of [[1759, 3776], [1758, 3775], [1757, 3775], [1756, 3776], [1756, 3780], [1753, 3781], [1755, 3782], [1754, 3781], [1754, 3783]]) {
    player.location = new api.core.Location(x, y, 0);
    areaTick('JensenHouseArea', player);
    assert.equal(player.blocked, false, `nobody is caught at ${x},${y}`);
  }
  // Jensen's house, floor by floor.
  assert.equal(object(player, 50815, 'Inspect'), true);
  assert.equal(quest.getStage(player), 30, 'as the menu opens');
  choose(player, 'Inspect the head.');
  assert.match(lines(player)[0], /^You inspect the victim's head\. Beneath the helmet, there is a bruise on her forehead/);
  ask(player, 'Inspect the torso.', 'Inspect the legs.');
  assert.deepEqual(['piscHead', 'piscTorso', 'piscFeet'].map((name) => flag(player, name)), [1, 1, 1]);
  assert.equal(object(player, 50819, 'Inspect'), true);
  choose(player, 'Inspect the blood.');
  assert.deepEqual(player.opened.slice(-1), [985]);
  assert.equal(player.getPacketSender().getVarbit(16822), 1);
  assert.equal(object(player, 50819, 'Inspect'), true);
  choose(player, 'Search the drawers.');
  assert.equal(lines(player)[0], 'You go to search the drawers and notice one is open. There is a dagger inside.');
  assert.equal(flag(player, 'piscDagger'), 1);
  assert.equal(object(player, 63314, 'Search'), true);
  assert.equal(shown(player).itemId, 13373, 'the old boots');
  assert.equal(quest.getStage(player), 30);
  assert.equal(object(player, 63315, 'Search'), true);
  assert.equal(quest.getStage(player), 32, 'every Jensen clue found');
  assert.equal(player.messages.at(-1), UNCOVERED);
  assert.equal(owned(player, BETTY).length, 0, 'Betty is gone');
  // Back into the cell: the east wall shows her message.
  player.location = new api.core.Location(1787, 3783, 0);
  assert.equal(climbOver(player), true);
  assert.equal(quest.getStage(player), 32);
  assert.equal(object(player, 63309, 'Inspect'), true);
  assert.deepEqual(player.opened.slice(-1), [991]);
  assert.equal(quest.getStage(player), 34);
  assert.equal(cell.canTeleport(player), null, 'the teleport block ends with the cell stages');
  // The cell message is read: the gap still climbs out at 34.
  player.location = new api.core.Location(1787, 3780, 0);
  assert.equal(climbOver(player), true, 'Climb-over works at stage 34');
  assert.equal(player.location.getY(), 3783, 'climbed out of the cell at stage 34');
  assert.equal(quest.getStage(player), 34);
});

test('quest.complete with experience:false (a league pack) pays no Agility or Thieving XP; the normal completion pays 2,500 each', () => {
  const league = createPlayer();
  quest.setStage(league, 44);
  quest.complete(league, { experience: false, scroll: false });
  assert.deepEqual(league.xp, [], 'no XP through a pack completion');
  const normal = createPlayer();
  quest.setStage(normal, 44);
  quest.complete(normal);
  assert.equal(normal.xp.filter(([, amount]) => amount === 2500).length, 2);
});

test('Shayzien ids are the cache names the handlers expect, resolved per stage', () => {
  const gamevals = new Gamevals();
  const locs = gamevals.namesOf(GamevalKind.LOC);
  for (const [id, name] of Object.entries({ 63316: 'wotw_bed_shayzien', 63320: 'wotw_blood_shayzien', 63322: 'wotw_drink_shelves_shayzien' })) assert.equal(locs.get(Number(id)), name);
  assert.equal(gamevals.namesOf(GamevalKind.NPC).get(16875), 'wotw_forester');
  assert.equal(gamevals.allInterfaces().get(992)?.name, 'wotw_wall_shayzien');
  const player = createPlayer();
  const at = (stage, id) => { quest.setStage(player, stage); const d = ObjectDefinition.forPlayer(id, player); return d ? [d.getName(), (d.getInteractions() ?? []).filter(Boolean)] : null; };
  assert.deepEqual(at(36, 63316), ['Dead Body', ['Inspect']]);
  assert.deepEqual(at(36, 63320), ['Blood', ['Inspect']]);
  assert.deepEqual(at(36, 63322), ['Shelves', ['Search']]);
  assert.equal(at(34, 63316)?.[1].includes('Inspect'), false, 'Edwards is not on the bed before Shayzien');
  assert.equal(at(41, 63316)?.[1].includes('Inspect'), false, 'nor after');
});

test('Shayzien: the war tent scene, Hudson, Kyle, Edwards\' body, the shelves and the blood, then the report to Hudson', () => {
  const player = createPlayer();
  player.running = true;
  quest.setStage(player, 34);
  login(player);
  player.location = new api.core.Location(1496, 3636, 0);
  const before = spawned.length;
  areaTick('WarTentArea', player);
  assert.equal(quest.getStage(player), 34, 'the stage moves on once the scene is over');
  playScene(player);
  assert.equal(quest.getStage(player), 36);
  assert.deepEqual(moves(player), [[1497, 3631], [1448, 3632]]);
  assert.deepEqual(at(player), [1448, 3637], 'walks up to the house');
  assert.equal(player.running, true, 'walked, and the run setting is put back');
  const [hudson, breiman] = [16862, 16867].map((id) => spawned.slice(before).find((npc) => npc.id === id));
  assert.deepEqual(hudson.walked, [[1497, 3638], [1497, 3643]]);
  assert.deepEqual(breiman.walked, [[1498, 3639], [1498, 3645]]);
  assert.deepEqual([breiman.ran, breiman.steps, breiman.sequences], [true, 1, null], 'he runs in and walks off');
  assert.deepEqual(player.cameras, [[1500, 3646, 580], [1496, 3634, 280]]);
  for (const id of [HUDSON, BREIMAN, CAMPTER, 16875]) assert.equal(owned(player, id).length, 1, `npc ${id} at the crime scene`);
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.deepEqual(options(player), ['What can you tell me about the victim?', 'Did anything come from questioning that butcher?', 'Did you learn anything of note at the other crime scenes?', 'Best I get to it then.']);
  ask(player, 'What can you tell me about the victim?');
  assert.equal(flag(player, 'shayzienVictimInfo'), 1);
  talk(player, 'Kyle', 16875);
  ask(player, 'Did you see or hear anything around the time of the murder?');
  assert.equal(flag(player, 'shayzienWitness'), 1);
  object(player, 63316, 'Inspect');
  assert.equal(quest.getStage(player), 38, 'as the menu opens');
  ask(player, 'Inspect the head.', 'Inspect the arms.');
  assert.deepEqual(['shayzienEyes', 'shayzienWall', 'shayzienHands'].map((name) => flag(player, name)), [1, 1, 1]);
  object(player, 63322, 'Search');
  object(player, 63320, 'Inspect');
  assert.deepEqual(player.opened.slice(-1), [992]);
  assert.equal(player.messages.at(-1), UNCOVERED);
  assert.equal(player.getPacketSender().getVarbit(16907), 1);
  assert.equal(quest.getStage(player), 38, 'the stage waits for Hudson');
  const reports = [
    ['I think I might have worked it out!', 'I think I might have worked it out!', "Well, don't stand here talking about it then. If you think you know where the killer is, go there and see if you're right."],
    ['There are a few potential things of note, but nothing obvious.', "I've found a few potential things of note, but nothing obvious.", "Well, you'd best start piecing it all together. We need to work out where the killer is."],
  ];
  for (const [answer, said, reply] of reports) {
    quest.setStage(player, 38);
    player.setAttribute('writings-on-the-wall:asked', {});
    talk(player, 'Sergeant Hudson', HUDSON);
    ask(player, "I reckon I've learnt everything I can.");
    assert.deepEqual(options(player), reports.map(([option]) => option));
    choose(player, answer);
    assert.deepEqual(lines(player).slice(0, 2), [said, reply]);
    read(player);
    assert.equal(quest.getStage(player), 40, answer);
  }
  talk(player, 'Sergeant Hudson', HUDSON);
  assert.deepEqual(lines(player).slice(0, 2), ['Yes?', "I've still not managed to piece things together yet."]);
});

const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');

/** Talks to an NPC through the real NPC dispatcher: the placed id resolves for the player's varbits, as NPC.getContentId does. */
function npc(player, placedId, option = 'Talk-to') {
  const contentId = CacheDefinitions.resolveNpc(placedId, player.getPacketSender())?.id;
  assert.ok(contentId !== undefined, `npc ${placedId} is visible to the player at this stage`);
  const definition = NpcDefinition.forId(contentId);
  const clickType = definition.getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `npc ${contentId} has ${option}`);
  const placed = { getId: () => placedId, getCurrentDefinition: () => definition };
  return PluginManager.emitNpcInteraction({ player, npc: placed, npcId: contentId, clickType, definition, handled: false });
}

test('Port Piscarilius, Shayzien and the island ids are the cache names the handlers expect', () => {
  const gamevals = new Gamevals();
  const locs = gamevals.namesOf(GamevalKind.LOC);
  for (const [id, name] of Object.entries({ 63323: 'wotw_hideout_trapdoor', 63325: 'wotw_hideout_trapdoor_bush', 63326: 'wotw_hideout_ladder', 63327: 'wotw_blood_hideout' })) assert.equal(locs.get(Number(id)), name);
  assert.equal(gamevals.namesOf(GamevalKind.OBJ).get(ItemIdentifiers.AMULET_OF_SIGHT), 'amulet_of_sight');
  assert.equal(gamevals.allInterfaces().get(989)?.name, 'wotw_wall_hideout');
  assert.equal(gamevals.namesOf(GamevalKind.NPC).get(16853), 'wotw_betty_cutscene_pre_reveal');
  const player = createPlayer();
  const at = (stage, id) => { quest.setStage(player, stage); const d = ObjectDefinition.forPlayer(id, player); return d ? [d.getName(), (d.getInteractions() ?? []).filter(Boolean)] : null; };
  assert.deepEqual(at(40, 63325), ['Plant', ['Inspect']]);
  assert.deepEqual(at(40, 63326), ['Ladder', ['Climb-up']]);
  assert.deepEqual(at(40, 63327), ['Blood', ['Inspect']]);
  assert.deepEqual(at(44, 63327), ['Blood', ['Inspect']]);
  assert.equal(at(36, 63327)?.[1].includes('Inspect') ?? false, false, 'the hideout wall is not readable before the Shayzien clues');
  assert.equal(at(48, 63327)?.[1].includes('Inspect') ?? false, false, 'nor after the quest');
});

test('every stage after a relog has its NPCs and a next action (no soft-lock), resolved through the real paths', () => {
  const landsEnd = [16861, 16866, 16871, 16850], uncles = [16850, 16874, 16873], cell = [16850, 16867, 16872], edwards = [16861, 16866, 16871, 16875];
  const npcsAt = {
    0: landsEnd, 2: landsEnd, 4: landsEnd, 6: landsEnd, 8: landsEnd, 10: [16850], 12: [16850, ...uncles], 14: uncles, 16: uncles, 18: uncles, 20: uncles,
    22: [16850, 16861, 16867, 16872], 24: cell, 26: cell, 28: cell, 30: cell, 32: [16867, 16872], 34: [],
    36: edwards, 38: edwards, 40: edwards, 42: [], 44: [16861], 48: [16861],
  };
  const nextActions = {
    4: [[50789, 'Inspect']], 6: [[50789, 'Inspect']], 14: [[50803, 'Climb-through']], 16: [[41428, 'Climb-up'], [41427, 'Climb-down']],
    18: [[41428, 'Climb-up'], [41427, 'Climb-down'], [50804, 'Inspect'], [50810, 'Search'], [50808, 'Search']],
    20: [[41427, 'Climb-down']],
    26: [[50812, 'Remove-plank']], 28: [[50812, 'Climb-over'], [50815, 'Inspect'], [50819, 'Inspect'], [63314, 'Search'], [63315, 'Search']],
    30: [[50812, 'Climb-over'], [50815, 'Inspect'], [50819, 'Inspect'], [63314, 'Search'], [63315, 'Search']], 32: [[50812, 'Climb-over'], [63309, 'Inspect']],
    36: [[63316, 'Inspect'], [63320, 'Inspect'], [63322, 'Search']], 38: [[63316, 'Inspect'], [63320, 'Inspect'], [63322, 'Search']],
    40: [[63325, 'Inspect'], [63327, 'Inspect'], [63326, 'Climb-up']], 42: [[63325, 'Inspect'], [63327, 'Inspect'], [63326, 'Climb-up']], 44: [[63326, 'Climb-up']],
  };
  for (const [stage, ids] of Object.entries(npcsAt)) {
    const player = createPlayer();
    quest.setStage(player, Number(stage));
    if (Number(stage) >= 28) seed(player, { plankRemoved: 1 }); // the login resends the saved flags
    login(player);
    login(player); // a second login (a relog) must not duplicate anything
    const present = spawned.filter((entry) => entry.owner === player && !entry.removed).map((entry) => entry.id).sort((a, b) => a - b);
    assert.deepEqual(present, [...ids].sort((a, b) => a - b), `stage ${stage} NPCs`);
    for (const [baseId, option] of nextActions[stage] ?? []) {
      const definition = ObjectDefinition.forPlayer(baseId, player);
      assert.ok(definition?.getInteractions()?.some((entry) => entry?.toLowerCase() === option.toLowerCase()), `stage ${stage}: loc ${baseId} offers ${option}`);
    }
  }
});

test('a save from before the recorded stages is moved onto them once, with its clues', () => {
  const relog = (stage, flags = {}, asked = {}, tile = [1519, 3438]) => {
    const player = createPlayer();
    quest.setStage(player, stage);
    player.location = new api.core.Location(...tile, 0);
    player.setAttribute('writings-on-the-wall:flags', flags);
    player.setAttribute('writings-on-the-wall:asked', asked);
    player.setAttribute('writings-on-the-wall:stage-v2', false);
    login(player);
    const moved = quest.getStage(player);
    login(player);
    assert.equal(quest.getStage(player), moved, `${stage} is only moved once`);
    return [moved, player];
  };
  const stage = (...args) => relog(...args)[0];
  assert.equal(stage(0), 0);
  assert.equal(stage(1), 2);
  assert.equal(stage(4), 4);
  assert.equal(stage(4, { knife: 1 }), 6);
  assert.equal(stage(12), 12, 'still has to talk to Betty, which moves the stage itself');
  assert.equal(stage(12, {}, { 'betty:outside': true }), 14);
  assert.equal(stage(26, {}, {}, [1787, 3780]), 26);
  assert.equal(stage(28, { plankRemoved: 1 }, {}, [1787, 3780]), 26, 'the plank is out, the player is not');
  assert.equal(stage(26, { plankRemoved: 1 }), 28);
  assert.equal(stage(28, { plankRemoved: 1, piscHead: 1 }), 30);
  assert.equal(stage(36), 36);
  assert.equal(stage(36, { shayzienEyes: 1 }), 38);
  assert.equal(stage(48), 48);
  // Every clue found, under the old numbers: the report is what comes next.
  for (const [old, now_, npcName, id, notify] of [[8, 6, 'Sergeant Hudson', HUDSON, 'landsEndNotify'], [20, 18, 'Betty', BETTY, 'hosidiusNotify'], [40, 40, 'Sergeant Hudson', HUDSON, 'shayzienNotify']]) {
    const [moved, player] = relog(old, { wall: 1 });
    assert.equal(moved, now_);
    assert.equal(flag(player, notify), 1);
    talk(player, npcName, id);
    if (old !== 8) assert.ok(options(player).includes("I reckon I've learnt everything I can."), `${old} can report`);
    else assert.equal(lines(player)[0], "I've found some interesting things that you should know about.");
  }
  assert.equal(stage(30), 32, 'and Jensen\'s house moves on by itself');
  // The clue varbits that meant something else.
  const [, player] = relog(18, { hosidiusHead: 2, certificate: 2, confrontationInfo: 1, strangerInfo: 1, uncleJob: 1, drinkingHabits: 1 });
  assert.deepEqual(['hosidiusHead', 'certificate', 'confrontationInfo', 'strangerInfo', 'uncleJob', 'drinkingHabits'].map((name) => flag(player, name)), [3, 3, 1, 0, 0, 1]);
});

test('a logout between Hudson leaving and the reward has him back to finish the quest', () => {
  const player = createPlayer();
  quest.setStage(player, 46);
  login(player);
  assert.equal(quest.getStage(player), 44);
  talk(player, 'Sergeant Hudson', HUDSON);
  playScene(player);
  assert.equal(quest.getStage(player), 48);
});

test('Quest start to completion through the real dispatchers, ending at value 48 with the rewards', () => {
  const player = createPlayer();
  login(player);
  const stage = () => quest.getStage(player);
  const REPORT = "I reckon I've learnt everything I can.";
  // Land's End
  npc(player, BETTY); ask(player, 'Yes.');
  assert.equal(stage(), 2);
  npc(player, HUDSON); read(player);
  assert.equal(stage(), 4);
  object(player, 50789, 'Inspect'); ask(player, 'Inspect the arms.', 'Inspect the torso.', 'Yes.');
  item(player, ItemIdentifiers.LETTER_18, 'Read');
  object(player, 50793, 'Inspect');
  object(player, 50798, 'Search'); item(player, ItemIdentifiers.NEWSPAPER_CUTTING, 'Read');
  object(player, 50799, 'Search');
  npc(player, 7479); ask(player, 'What do you know about the victim?'); // Lan, resolved from the placed parent
  npc(player, BETTY); ask(player, "Did you see or hear anything before your father's death?", 'Do you know why someone would want your father dead?');
  npc(player, HUGOR); ask(player, 'Did you see or hear anything around the time of the murder?');
  assert.equal(stage(), 6);
  npc(player, HUDSON); playScene(player);
  assert.equal(stage(), 10);
  npc(player, BETTY); read(player);
  assert.equal(stage(), 12);
  // Hosidius
  player.location = new api.core.Location(1785, 3518, 0);
  npc(player, BETTY); read(player);
  assert.equal(stage(), 14);
  object(player, 50803, 'Climb-through');
  settle(player);
  object(player, 50800, 'Open', [1785, 3520]); playScene(player);
  assert.equal(stage(), 18);
  object(player, 50804, 'Inspect'); ask(player, 'Inspect the arms.', 'Inspect the head.');
  object(player, 41428, 'Climb-up');
  player.location = handlers.events.filter((entry) => entry.name === 'ladders:climbUp').at(-1).event.destination;
  // Betty is still in the basement: the house ladder leads back down to her, and up again.
  object(player, 41427, 'Climb-down');
  assert.deepEqual([handlers.events.at(-1).name, handlers.events.at(-1).event.destination.getY()], ['ladders:climbDown', 9933]);
  object(player, 50809, 'Search');
  object(player, 50810, 'Search'); item(player, ItemIdentifiers.CERTIFICATE_11, 'Read');
  object(player, 50808, 'Search'); item(player, ItemIdentifiers.HUMAN_HEAD, 'Inspect'); item(player, ItemIdentifiers.LETTER_19, 'Read');
  npc(player, JOYCE); ask(player, 'Have you seen anything odd around here lately?');
  npc(player, MONK); ask(player, 'Do you know anything about the person who lives in this house?');
  npc(player, BETTY); ask(player, 'Do you know why someone would want your uncle dead?', 'Was your uncle a big drinker?', 'Have you heard of the Keystone Lodge?', REPORT, 'Yes, I think so.', "Let's get going.");
  playScene(player);
  assert.equal(stage(), 22);
  // Port Piscarilius
  npc(player, HUDSON); playScene(player);
  assert.equal(stage(), 24);
  npc(player, BETTY); read(player);
  assert.equal(stage(), 26);
  object(player, 50812, 'Remove-plank'); settle(player);
  choose(player, 'Climb through the gap.'); settle(player);
  assert.equal(stage(), 28);
  object(player, 50815, 'Inspect'); ask(player, 'Inspect the head.', 'Inspect the torso.', 'Inspect the legs.');
  object(player, 50819, 'Inspect'); ask(player, 'Search the drawers.'); choose(player, 'Inspect the blood on top of the drawers.');
  object(player, 63314, 'Search');
  object(player, 63315, 'Search');
  assert.equal(stage(), 32);
  player.location = new api.core.Location(1787, 3783, 0);
  climbOver(player);
  object(player, 63309, 'Inspect');
  assert.equal(stage(), 34);
  // Shayzien
  player.location = new api.core.Location(1496, 3635, 0);
  areaTick('WarTentArea', player);
  playScene(player);
  assert.equal(stage(), 36);
  npc(player, 16875); ask(player, 'Did you see or hear anything around the time of the murder?');
  object(player, 63316, 'Inspect'); ask(player, 'Inspect the head.', 'Inspect the arms.');
  object(player, 63322, 'Search');
  object(player, 63320, 'Inspect');
  npc(player, HUDSON); ask(player, 'What can you tell me about the victim?', REPORT, 'I think I might have worked it out!');
  assert.equal(stage(), 40);
  // The island
  object(player, 63325, 'Inspect'); choose(player, 'Go down it.'); settle(player);
  assert.deepEqual(at(player), [1623, 9933], 'in the hideout, north of the ladder');
  assert.equal(stage(), 42);
  assert.equal(carries(player, ItemIdentifiers.LETTER_18) || carries(player, ItemIdentifiers.LETTER_19), false);
  object(player, 63327, 'Inspect'); tick(player);
  assert.deepEqual(player.opened.slice(-1), [989]);
  assert.equal(stage(), 42, 'nothing moves until the message is closed');
  const before = spawned.length;
  handlers.custom['interface:closed']({ player, interfaceId: 989 });
  tick(player);
  const click = () => { const input = { player, handled: false }; handlers.custom['player:world-input'](input); return input.handled; };
  assert.equal(click(), true, 'a stray click does nothing during the scene');
  player.animations.length = player.cameras.length = 0;
  playScene(player); // to Betty's question
  assert.deepEqual(options(player), ['What is this?', 'It was you!', 'Just as I suspected!']);
  playScene(player, 'What is this?');
  const cast = Object.fromEntries(spawned.slice(before).map((entry) => [entry.id, entry]));
  assert.deepEqual(cast[16852].animations, [401], 'the hooded figure strikes');
  assert.deepEqual([cast[16854].animations, cast[16854].shape], [[15171], 16855]);
  assert.deepEqual([cast[16867].walked.at(-1), cast[16872].walked.at(-1)], [[1622, 9938], [1624, 9938]], 'the corporals come in either side');
  assert.deepEqual(player.animations.filter((id) => id >= 0), [836, 9433, 11131]);
  assert.deepEqual(player.cameras, [[1620, 9937, 450], [1625, 9943, 50], [1620, 9939, 280], [1623, 9942, 90], [1621, 9946, 250], [1624, 9936, 20]]);
  assert.equal([...player.drawn.values()].some((id) => id === 6926 || id === 29733), false, 'the walls are back');
  assert.deepEqual(player.stages.filter(Boolean), [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48], 'every recorded value, in order');
  assert.deepEqual(at(player), [1616, 3581], 'ends outside the hideout');
  assert.equal(click(), false, 'and clicks work again afterwards');
  assert.equal(player.messages.filter((message) => message === UNCOVERED).length, 4, 'once for each crime scene');
  assert.equal(player.getPacketSender().getVarbit(STAGE_VARBIT), 48);
  assert.equal(player.getAttribute(runtime.QUEST_POINTS_ATTRIBUTE), 1);
  assert.deepEqual(player.xp.slice(-2), [['Agility', 2500], ['Thieving', 2500]]);
  assert.equal(carries(player, ItemIdentifiers.AMULET_OF_SIGHT), true);
  assert.equal(owned(player, HUDSON).filter((entry) => entry.getLocation().getY() === 3567).length, 1, 'Hudson is at the Administration');
  // After the quest: Hudson sells another amulet for 1,500 coins.
  player.getInventory().adds(ItemIdentifiers.COINS, 1500);
  npc(player, HUDSON);
  assert.equal(lines(player)[0], 'Adventurer.');
  ask(player, 'Could I have another amulet?', 'Yes.');
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.AMULET_OF_SIGHT), 2);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 0);
});

test('a finale that is cut short can be watched again from the wall', () => {
  const player = createPlayer();
  quest.setStage(player, 42);
  login(player);
  player.location = new api.core.Location(1625, 9942, 0);
  handlers.custom['interface:closed']({ player, interfaceId: 989 });
  tick(player);
  playScene(player);
  player.dialogue.reset();
  tick(player);
  assert.equal(player.blocked, false);
  assert.equal(quest.getStage(player), 42);
  assert.equal([...player.drawn.values()].some((id) => id === 6926 || id === 29733), false);
  handlers.custom['interface:closed']({ player, interfaceId: 989 });
  tick(player);
  playScene(player, 'It was you!');
  playScene(player);
  assert.equal(quest.getStage(player), 48);
});

test('every tile the plugin moves a player to is walkable and has a free neighbour on the real map collision', () => {
  const { RegionManager } = api.core;
  RegionManager.init();
  const { Location } = api.core;
  const tiles = require('../plugins/quests/quests/TheWritingsOnTheWall.Quest').MOVE_TO_TILES;
  const bad = [];
  for (const [name, [x, y]] of Object.entries(tiles)) {
    RegionManager.loadMapFiles(x, y, false);
    const free = (px, py) => !RegionManager.blocked(new Location(px, py, 0), null);
    const here = free(x, y);
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => free(x + dx, y + dy) && RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null));
    if (!here || neighbours.length === 0) bad.push(`${name} ${x},${y} walkable=${here} exits=${neighbours.length}`);
  }
  assert.deepEqual(bad, [], 'blocked or enclosed destinations');
});

test("the Writing's on the Wall start link follows the chatbox: 0ab0ff on a transparent one (chatbox_transparency 4608 = 1)", () => {
  const player = createPlayer();
  player.getPacketSender().sendVarbit(4608, 1);
  talk(player, 'Betty', BETTY);
  ask(player, 'Yes.');
  assert.equal(quest.getStage(player), 2);
  assert.ok(player.messages.includes("You've started a new quest: <col=0ab0ff>The Writing's on the Wall</col>"), player.messages.join('|'));
});

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const plugin = require("../plugins/treasuretrails/TreasureTrails.plugin");
const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const Dialogue = require("../plugins/treasuretrails/trails/Dialogue.TreasureTrails");
const Puzzle = require("../plugins/treasuretrails/trails/Puzzle.TreasureTrails");
const Caskets = require("../plugins/treasuretrails/trails/Caskets.TreasureTrails");
const Stash = require("../plugins/treasuretrails/trails/Stash.TreasureTrails");
const Wizards = require("../plugins/treasuretrails/trails/Wizards.TreasureTrails");
const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
const TRANSCRIPTS = require("../data/definitions/npc-dialogues.json");
const HARD = byName.get("hard");
const I = core.ItemIdentifiers;
const C = core.CacheDefinitions;

const played = [];
const play = Dialogue.play;
Dialogue.play = (player, npcId, spoken, onEnd) => { played.push(...spoken); return play(player, npcId, spoken, onEnd); };

function fixture() {
  const actions = new Map(), events = new Map(), buttons = new Map(), attributes = new Map(), sent = [], ground = [], spawned = [], deaths = [];
  let position = new core.Location(3222, 3218, 0), chain, placed = 0;
  const items = Array(28).fill(null), worn = [];
  const inventory = {
    getItems: () => items, getAmount: id => items.reduce((sum, item) => sum + (item?.getId() === id ? item.getAmount() : 0), 0), refreshItems() {}, setItem(slot, item) { items[slot] = item; return inventory; },
    getFreeSlots: () => items.filter(i => !i).length, isFull() { return this.getFreeSlots() === 0; },
    delete(id, amount) { while (amount > 0) { const slot = items.findIndex(i => i?.getId() === id); if (slot < 0) return; const take = Math.min(amount, items[slot].getAmount()); this.deleteAtSlot(slot, take); amount -= take; } },
    deleteAtSlot(slot, amount) { const item = items[slot]; if (!item) return; if (item.getAmount() <= amount) items[slot] = null; else item.setAmount(item.getAmount() - amount); },
    adds(id, amount) { this.forceAdd(null, new core.Item(id, amount)); },
    forceAdd(player, item) { const slot = items.findIndex(i => !i); if (slot < 0) ground.push(item); else items[slot] = item; },
  };
  const sender = new Proxy({}, { get: (_, name) => (...args) => (sent.push([name, ...args]), sender) });
  const skills = { level: 1, xp: 0, getCurrentLevel() { return this.level; }, addExperiences(skill, xp) { this.xp += xp; } };
  const player = { getUsername: () => "Tester", getBanks: () => [], getInventory: () => inventory, getSkillManager: () => skills, getEquipment: () => ({ getItems: () => worn }),
    getPacketSender: () => sender, getLocation: () => position, getPrivateArea: () => null,
    getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: message => sent.push(["message", message]), performAnimation: value => sent.push(["animation", value]),
    setEnteredAmountAction() {}, getDialogueManager: () => ({ startDialogues: value => { chain = value; } }) };
  const api = { core, persistAttribute() {}, onItemAction: (name, handlers) => actions.set(name, { ...actions.get(name), ...handlers }),
    onBeforeNpcInteraction() {}, onItemOnNpc() {}, onBeforeObjectInteraction() {}, onObjectInteraction() {}, onCanUseItem() {},
    onInterfaceActionButton: (id, fn) => { if (!buttons.has(id)) buttons.set(id, []); buttons.get(id).push(fn); },
    onCustomEvent: (name, fn) => { if (!events.has(name)) events.set(name, []); events.get(name).push(fn); },
    emitCustomEvent: (name, request) => { for (const fn of events.get(name) ?? []) fn(request); },
    onPlayerLogout() {}, onPlayerDisconnect() {}, onPlayerLogin() {}, onPlayerDeath: fn => deaths.push(fn), onNpcDeath() {},
    spawnNpc: def => {
      const index = 40000 + spawned.length;
      const npc = { def, removed: false, hitpoints: 10, getId: () => def.id, getIndex: () => index, attacked: null, said: null, forceChat(text) { npc.said = text; }, getLocation: () => new core.Location(def.x, def.y, def.z),
        getHitpoints() { return this.hitpoints; }, isRegistered() { return !this.removed; }, getCombat() { return { attack: target => { npc.attacked = target; } }; } };
      spawned.push(npc);
      return npc;
    },
    removeNpc: npc => { npc.removed = true; }, getRegionManager: () => ({ blocked: () => false, canMovestart: () => true }) };
  plugin.register(api);
  api.onCustomEvent("treasure-trails:milestone-rewards", request => { request.handled = true; });
  api.onCustomEvent("npc-dialogue:start", request => {
    const steps = TRANSCRIPTS[C.getNpc(request.npcId)?.name]?.variants?.[request.variant];
    if (steps?.length && request.select) request.select(steps);
  });
  function place(step, { length = 5, completed = 1, slot = 0 } = {}) {
    items[slot] = new core.Item(step.itemId, 1).setMetaValue(Runtime.metaKey(HARD),
      { version: 1, token: `t${slot}-${++placed}`, revision: 0, completed, length, row: step.row });
    position = new core.Location(step.location.x, step.location.y, step.location.z);
  }
  const talk = (npcId, npc = { getLocation: () => position }) => {
    const event = { player, npcId, npc, clickType: 1, handled: false, definition: { getActions: () => ["Talk-to"] } };
    Runtime.talk(event);
    return event;
  };
  const digHere = () => { const event = { player, itemId: I.SPADE, option: "Dig", allow: true }; Runtime.dig(event); return event.allow; };
  /** A click on a piece of the sliding-puzzle interface: as in the plugin manager, the first handler that doesn't answer false ends it. */
  const press = slot => { for (const fn of buttons.get(C.getComponentId("trail_slidepuzzle:pieces")) ?? []) if (fn({ player, slot }) !== false) break; };
  return { api, press, player, items, worn, skills, attributes, actions, sent, spawned, place, talk, digHere,
    die: () => { for (const fn of deaths) fn({ player }); },
    event: (slot = 0) => ({ player, slot, item: items[slot], itemId: items[slot]?.getId() }),
    box: () => items.find(item => item && C.getItem(item.getId())?.name === "Puzzle box (hard)"),
    boxEvent: () => ({ player, slot: items.findIndex(item => item && C.getItem(item.getId())?.name === "Puzzle box (hard)") }),
    state: () => (items.find(item => item && C.getItem(item.getId())?.name === "Puzzle box (hard)") ?? items[0])?.getMetaValue(Runtime.metaKey(HARD)),
    finish: () => { const current = chain; chain = null; for (const d of current?.getDialogues().values() ?? []) if (d instanceof core.ActionDialogue) d.send(player); },
  };
}

const steps = () => Runtime.data(HARD).steps;
const GROUP_PARAM = require("../plugins/treasuretrails/trails/Catalogue.TreasureTrails").TRAIL_ITEM_GROUP_PARAM;
/** One worn item per requirement: the first listed item, or any item of the clue item group. */
const outfit = step => step.equipment.filter(requirement => requirement.emptySlot == null).map(requirement => new core.Item(requirement.anyOf?.[0] ??
  [...C.getObjNames().keys()].find(id => C.getItem(id)?.params?.get?.(GROUP_PARAM) === requirement.group), 1));
/** The cluehelper_npc_id varp and current_hint_arrow varbit writes, in order. */
const vars = f => f.sent.filter(([name, id]) => (name === "sendConfig" && id === C.getVarpId("cluehelper_npc_id")) ||
  (name === "sendVarbit" && id === C.getVarbitId("current_hint_arrow")));
const ofKind = (family, target) => steps().filter(step => step.family === family && (!target || step.target === target));

test("every hard step is a distinct cache clue item with its fight, puzzle box or challenge", () => {
  fixture();
  const data = Runtime.data(HARD);
  assert.equal(data.steps.length, 186);
  for (const [family, target, count] of [["anagram", "npc", 17], ["anagram", "loc", 1], ["cipher", "npc", 11], ["coordinate", "coord", 54],
    ["cryptic", "npc", 23], ["cryptic", "loc", 17], ["cryptic", "coord", 18], ["emote", "coord", 17], ["fairyring", "coord", 11],
    ["map", "coord", 4], ["map", "loc", 3], ["music", "npc", 10]])
    assert.equal(ofKind(family, target).length, count, `${family}/${target}`);
  const fights = {};
  for (const step of data.steps.filter(entry => entry.encounter)) fights[`${step.family}:${step.encounter.npcIds[0]}`] = (fights[`${step.family}:${step.encounter.npcIds[0]}`] ?? 0) + 1;
  assert.deepEqual(fights, { "coordinate:2955": 32, "coordinate:2954": 21, "emote:1778": 14, "emote:1777": 3 });
  const boxes = data.steps.filter(step => step.puzzle);
  const boxed = family => boxes.filter(step => step.family === family).length;
  assert.deepEqual([boxed("anagram"), boxed("cipher"), boxed("cryptic"), boxes.length], [5, 5, 13, 23]);
  assert.ok(boxes.every(step => !step.challenge));
  for (const step of boxes) {
    assert.equal(core.ItemDefinition.forId(step.puzzle.itemId).getName(), "Puzzle box (hard)", step.key);
    assert.equal(data.byItem.get(step.puzzle.itemId), step);
  }
  assert.equal(data.steps.filter(step => step.challenge).length, 22);
  for (const step of data.steps.filter(entry => entry.family === "map")) assert.ok(step.interfaceId != null, `${step.key} has no map interface`);
});

test("each hard image has 24 distinct cache pieces, and a scramble is a real, solvable board", () => {
  for (const image of HARD.puzzleImages) {
    const ids = Puzzle.pieces(image);
    assert.equal(new Set(ids).size, 24);
    assert.ok(ids.every(id => /^trail_slidingpuzzle/.test(C.getObjNames().get(id))), `image ${image}`);
  }
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 50; i++) {
    const board = Puzzle.scramble(random);
    assert.deepEqual([...board].sort((a, b) => a - b), [Puzzle.BLANK, ...Array(24).keys()]);
    assert.equal(Puzzle.isSolved(board), false);
    // Solvable 5x5 boards have an even number of inversions.
    const tiles = board.filter(piece => piece !== Puzzle.BLANK);
    let inversions = 0;
    for (let a = 0; a < tiles.length; a++) for (let b = a + 1; b < tiles.length; b++) if (tiles[a] > tiles[b]) inversions++;
    assert.equal(inversions % 2, 0);
  }
  const board = Puzzle.solvedBoard();
  assert.equal(Puzzle.slide(board, 0), false, "a piece away from the blank does not move");
  assert.equal(Puzzle.slide(board, 23), true);
  assert.equal(Puzzle.isSolved(board), false);
  assert.equal(Puzzle.slide(board, 24), true);
  assert.equal(Puzzle.isSolved(board), true);
});

/** Opens the held box, puts its board one slide from solved, then solves it by a piece click. */
function solveBox(f) {
  f.actions.get("Puzzle box (hard)").Open(f.boxEvent());
  const board = Puzzle.boards().get(f.player).board;
  board.splice(0, 25, ...Puzzle.solvedBoard());
  Puzzle.slide(board, 23);
  Puzzle.click({ player: f.player, slot: 9 });
  assert.notEqual(f.state().solved, true, "a piece away from the blank does not solve it");
  Puzzle.click({ player: f.player, slot: 24 });
}

test("every puzzle-box NPC hands over the box, refuses it unsolved and gives the next clue once it's solved", () => {
  const f = fixture();
  for (const step of steps().filter(entry => entry.puzzle)) {
    f.items.fill(null); f.sent.length = 0;
    f.place(step);
    f.talk(step.npcIds[0]); f.finish();
    assert.equal(f.items[0].getId(), step.itemId, step.key);
    assert.equal(f.box().getId(), step.puzzle.itemId, step.key);
    assert.ok(HARD.puzzleImages.includes(f.state().image), step.key);
    f.actions.get("Puzzle box (hard)").Open(f.boxEvent());
    assert.ok(f.sent.some(([name, varp, value]) => name === "sendConfig" && varp === C.getVarpId("if1") && value === f.state().image), step.key);
    assert.ok(f.sent.some(([name, inv, size]) => name === "sendInventory" && inv === C.getInventoryId("trail_puzzleinv") && size === 25), step.key);
    assert.ok(f.sent.some(([name, group]) => name === "sendInterface" && group === C.getInterfaceId("trail_slidepuzzle")), step.key);
    f.talk(step.npcIds[0]); f.finish();
    assert.equal(f.box().getId(), step.puzzle.itemId, `${step.key} keeps the unsolved box`);
    solveBox(f);
    assert.equal(f.state().solved, true, step.key);
    f.talk(step.npcIds[0]); f.finish();
    assert.equal(f.state().completed, 2, step.key);
    assert.equal(f.state().solved, undefined, `${step.key} the next step starts unsolved`);
  }
});

test("clicks solve the box on the interface, not the first box in the inventory (issue 8558)", () => {
  const f = fixture();
  const [first, second] = steps().filter(entry => entry.puzzle);
  f.place(first, { slot: 0 });
  f.talk(first.npcIds[0]); f.finish();
  f.place(second, { slot: 10 });
  f.talk(second.npcIds[0]); f.finish();
  const boxes = f.items.flatMap((item, slot) => item && C.getItem(item.getId())?.name === "Puzzle box (hard)" ? [slot] : []);
  assert.equal(boxes.length, 2);
  const [, later] = boxes;
  const key = Runtime.metaKey(HARD);
  f.actions.get("Puzzle box (hard)").Open({ player: f.player, slot: later });
  const session = Puzzle.boards().get(f.player);
  assert.equal(session.token, f.items[later].getMetaValue(key).token, "the opened box owns the board");
  session.board.splice(0, 25, ...Puzzle.solvedBoard());
  Puzzle.slide(session.board, 23);
  f.sent.length = 0;
  f.press(24);
  assert.equal(f.items[later].getMetaValue(key).solved, true, "the opened box is solved");
  assert.notEqual(f.items[boxes[0]].getMetaValue(key).solved, true, "the other box is untouched");
  assert.ok(f.sent.some(([name, inv]) => name === "sendInventory" && inv === C.getInventoryId("trail_puzzleinv")), "the board is resent");
});

test("Brambickle speaks his own puzzle-box transcript, with the player's name", () => {
  const f = fixture();
  const step = steps().find(entry => entry.key === "cluehelper_anagram_hard_brambickle");
  f.place(step);
  played.length = 0;
  f.talk(step.npcIds[0]); f.finish();
  assert.deepEqual(played, [{ npc: "I'm struggling with this, please help me solve it!" }]);
  played.length = 0;
  f.talk(step.npcIds[0]); f.finish();
  assert.deepEqual(played, [{ npc: "Sorry but you haven't solved the puzzle yet." }]);
  solveBox(f);
  played.length = 0;
  f.talk(step.npcIds[0]);
  assert.deepEqual(played, [{ npc: "Thanks [player name]!" }]);
  f.finish();
  assert.equal(f.state().completed, 2);
});

test("a coordinate dig summons the step's own wizard, who must die before the dig gives the clue", () => {
  const f = fixture();
  for (const step of ofKind("coordinate").filter(entry => entry.encounter).slice(0, 12)) {
    f.items.fill(null); f.spawned.length = 0;
    f.place(step);
    f.items[1] = new core.Item(I.SPADE, 1);
    assert.equal(f.digHere(), false);
    assert.equal(f.spawned.length, 1, step.key);
    const wizard = f.spawned[0];
    assert.equal(wizard.def.id, step.encounter.npcIds[0]);
    assert.equal(wizard.attacked, f.player, `${step.key} attacks straight away`);
    assert.equal(wizard.said, Wizards.shoutFor(wizard.def.id), `${step.key} calls out as it appears`);
    assert.ok(wizard.said, step.key);
    assert.equal(f.state().completed, 1, `${step.key} the first dig only summons`);
    f.digHere();
    assert.equal(f.spawned.length, 1, `${step.key} no second wizard while the first lives`);
    assert.equal(f.state().completed, 1);
    wizard.hitpoints = 0;
    Runtime.encounterDied({ npc: wizard });
    assert.equal(f.state().defeated, true, step.key);
    f.digHere();
    assert.equal(f.state().completed, 2, step.key);
    assert.equal(f.state().defeated, undefined, `${step.key} the next step needs its own fight`);
  }
});

test("a dug-up wizard appears in a smoke puff with the hint arrow on it, cleared when it dies (236/03930.txt ticks 180, 261)", () => {
  const f = fixture();
  const step = ofKind("coordinate").find(entry => entry.encounter);
  f.place(step);
  f.items[1] = new core.Item(I.SPADE, 1);
  f.sent.length = 0;
  f.digHere();
  const wizard = f.spawned[0];
  const puff = f.sent.find(([name]) => name === "sendGraphic");
  assert.ok(puff, "smoke puff sent");
  assert.equal(puff[1].id, C.getSpotanimId("smokepuff_large"));
  assert.equal(puff[1].height, 124);
  assert.deepEqual([puff[2].getX(), puff[2].getY(), puff[2].getZ()], [wizard.def.x, wizard.def.y, wizard.def.z]);
  const arrows = f.sent.filter(([name]) => name === "clearHintArrow" || name === "sendEntityHint");
  assert.deepEqual(arrows.map(([name]) => name), ["clearHintArrow", "sendEntityHint"]);
  assert.equal(arrows[1][1], wizard);
  const sound = f.sent.find(([name]) => name === "sendAreaSound");
  assert.deepEqual(sound, ["sendAreaSound", 1930, wizard.def.x, wizard.def.y, wizard.def.z, 1, 0, 4], "smokepuff area sound, range 4");
  assert.deepEqual(vars(f), [["sendConfig", C.getVarpId("cluehelper_npc_id"), (wizard.def.id << 16) | wizard.getIndex()],
    ["sendVarbit", C.getVarbitId("current_hint_arrow"), 3]]);
  f.sent.length = 0;
  wizard.hitpoints = 0;
  Runtime.encounterDied({ npc: wizard });
  assert.deepEqual(f.sent.filter(([name]) => name === "clearHintArrow").length, 1, "the arrow resets on death");
  assert.deepEqual(vars(f), [["sendVarbit", C.getVarbitId("current_hint_arrow"), 0], ["sendConfig", C.getVarpId("cluehelper_npc_id"), -1]]);
});

test("a dug-up wizard dismissed while alive (the player died to it) takes its hint arrow with it", () => {
  const f = fixture();
  const step = ofKind("coordinate").find(entry => entry.encounter);
  f.place(step);
  f.items[1] = new core.Item(I.SPADE, 1);
  f.digHere();
  f.sent.length = 0;
  f.die();
  assert.equal(f.spawned[0].removed, true);
  assert.equal(f.sent.filter(([name]) => name === "clearHintArrow").length, 1);
  assert.deepEqual(vars(f), [["sendVarbit", C.getVarbitId("current_hint_arrow"), 0], ["sendConfig", C.getVarpId("cluehelper_npc_id"), -1]]);
});

test("an emote's double agent appears in a smoke puff with no hint arrow (227/01768.txt tick 10782)", () => {
  const f = fixture();
  const step = ofKind("emote").find(entry => entry.encounter);
  f.place(step, { completed: 1 });
  f.worn.push(...outfit(step));
  f.sent.length = 0;
  Runtime.emote({ player: f.player, slot: step.emotes[0] });
  const agent = f.spawned[0];
  assert.equal(agent.def.id, step.encounter.npcIds[0]);
  const puff = f.sent.find(([name]) => name === "sendGraphic");
  assert.equal(puff?.[1].id, C.getSpotanimId("smokepuff_large"));
  assert.deepEqual([puff[2].getX(), puff[2].getY()], [agent.def.x, agent.def.y]);
  assert.equal(f.sent.filter(([name]) => name === "clearHintArrow" || name === "sendEntityHint").length, 0);
  assert.equal(f.sent.filter(([name]) => name === "sendAreaSound").length, 0, "no smokepuff sound for a double agent");
  assert.deepEqual(vars(f), [["sendConfig", C.getVarpId("cluehelper_npc_id"), (agent.def.id << 16) | agent.getIndex()]], "no hint-arrow varbit");
  f.sent.length = 0;
  agent.hitpoints = 0;
  Runtime.encounterDied({ npc: agent });
  assert.equal(f.sent.filter(([name]) => name === "clearHintArrow").length, 0);
  // Uri follows the agent here, and the varp goes straight to him (227/01768.txt tick 10821).
  const uri = f.spawned[1];
  assert.equal(uri?.def.id, Runtime.data(HARD).uri);
  assert.deepEqual(vars(f), [["sendConfig", C.getVarpId("cluehelper_npc_id"), (uri.def.id << 16) | uri.getIndex()]]);
});

test("a wizard who vanishes (logout, despawn) is summoned again by the next dig", () => {
  const f = fixture();
  const step = ofKind("coordinate").find(entry => entry.encounter);
  f.place(step);
  f.items[1] = new core.Item(I.SPADE, 1);
  f.digHere();
  f.spawned[0].removed = true;
  f.digHere();
  assert.equal(f.spawned.length, 2);
  assert.equal(f.state().completed, 1);
});

test("hard emotes send the double agent first, then Uri; a first-step emote brings Uri at once", () => {
  const f = fixture();
  for (const step of ofKind("emote")) {
    f.items.fill(null); f.worn.length = 0; f.spawned.length = 0;
    f.place(step);
    f.worn.push(...outfit(step));
    Runtime.emote({ player: f.player, slot: step.emotes[0] });
    assert.equal(f.spawned.length, 1, step.key);
    const agent = f.spawned[0];
    assert.equal(agent.def.id, step.encounter.npcIds[0], `${step.key} the agent comes first`);
    assert.equal(agent.attacked, f.player);
    assert.equal(agent.said, "I expect you to die!", step.key);
    agent.hitpoints = 0;
    Runtime.encounterDied({ npc: agent });
    assert.equal(f.spawned.length, 2, `${step.key} Uri appears when the agent dies`);
    const uri = f.spawned[1];
    assert.equal(uri.def.id, Runtime.data(HARD).uri);
    f.talk(uri.def.id, uri); f.finish();
    assert.equal(f.state().completed, 2, step.key);
  }
  const first = ofKind("emote")[0];
  f.items.fill(null); f.worn.length = 0; f.spawned.length = 0;
  f.place(first, { completed: 0 });
  f.worn.push(...outfit(first));
  Runtime.emote({ player: f.player, slot: first.emotes[0] });
  assert.equal(f.spawned[0].def.id, Runtime.data(HARD).uri, "no agent on a trail's first step");
});

test("fairy-ring steps read as a cryptic dig and dig on the exact tile", () => {
  const f = fixture();
  for (const step of ofKind("fairyring")) {
    f.items.fill(null);
    f.place(step);
    f.items[1] = new core.Item(I.SPADE, 1);
    assert.match(Runtime.clueText(step), /^The cryptic reveals where to dig:<br><br>[A-Z] [A-Z] [A-Z]( \d)+$/);
    assert.equal(f.digHere(), false, step.key);
    assert.equal(f.state().completed, 2, step.key);
  }
});

test("the hard casket rolls 4-6 and opens once; hard STASH units need Construction 55 and teak planks", () => {
  const f = fixture();
  assert.deepEqual(require("../data/definitions/clue-caskets.json").tables.hard.rolls, [4, 6]);
  f.items[0] = new core.Item(I.REWARD_CASKET_HARD_, 1);
  const event = f.event();
  assert.equal(Caskets.open(event), true);
  assert.equal(f.attributes.get(Runtime.completedAttribute(HARD)), 1);
  assert.equal(Caskets.open(event), false);
  const units = [...Stash.stashes().values()].filter(unit => unit.tier === HARD);
  assert.equal(units.length, 16);
  f.items.fill(null);
  [[I.HAMMER, 1], [I.SAW, 1], [I.TEAK_PLANK, 2], [I.STEEL_NAILS, 10]].forEach(([id, amount], slot) => { f.items[slot] = new core.Item(id, amount); });
  f.skills.level = 55;
  Stash.interact({ player: f.player, objectId: units[0].step.stash.locId, location: units[0].location, handled: false });
  core.TaskManager.process(); // the unit is built a tick after the click (227/01768.txt ticks 10836-10837)
  assert.deepEqual(f.attributes.get(Stash.BUILT_ATTRIBUTE), [units[0].step.stash.locId]);
  assert.equal(f.skills.xp, 400);
});

function realFixture(t) {
  const f = fixture(), { Player } = require('../dist/game/entity/impl/player/Player');
  const player = new Player(null), inventory = player.getInventory();
  player.getPacketSender = f.player.getPacketSender;
  player.sendMessage = f.player.sendMessage; player.performAnimation = f.player.performAnimation;
  t.mock.method(Dialogue, 'play', (_player, _npc, _lines, end) => end?.());
  t.mock.method(Dialogue, 'itemBox', () => {});
  const key = Runtime.metaKey(HARD);
  function place(step, completed = 1) {
    inventory.resetItems();
    player.moveTo(new core.Location(step.location.x, step.location.y, step.location.z));
    inventory.setItem(0, new core.Item(step.itemId).setMetaValue(key,
      { version: 1, token: 'real-hard-trail', revision: 0, completed, length: 6, row: step.row }));
  }
  function talk(step, npcId = step.npcIds[0], npc = { getLocation: () => player.getLocation() }) {
    Runtime.talk({ player, npcId, npc, clickType: 1, definition: { getActions: () => ['Talk-to'] } });
  }
  return { player, inventory, key, place, talk, spawned: f.spawned,
    box: () => inventory.getItems().find(item => C.getItem(item.getId())?.name === 'Puzzle box (hard)'),
    open: () => Puzzle.open({ player, slot: Runtime.puzzleSlot(player, Runtime.trails(player)[0]) }) };
}

test('later puzzle steps get new boards while the held clue and real inventory remain valid', t => {
  const f = realFixture(t), all = Runtime.data(HARD).steps, boxes = all.filter(step => step.puzzle);
  const Capacity = require('../plugins/treasuretrails/Capacity.ClueCapacity');
  // Capacity is initialized by its own plugin; its count uses the same cache-backed item names.
  Capacity(new Proxy({ core }, { get: (target, key) => target[key] ?? (() => {}) }));
  f.place(boxes[0]); f.talk(boxes[0]);
  assert.equal(f.inventory.getAmount(boxes[0].itemId), 1);
  assert.equal(Capacity.count(f.player, 'hard'), 1);
  assert.equal(f.inventory.getFreeSlots(), 26);
  assert.equal(f.open(), true);
  const first = Puzzle.boards().get(f.player).board;
  f.open(); assert.equal(Puzzle.boards().get(f.player).board, first, 'reopening keeps this box');
  first.splice(0, 25, ...Puzzle.solvedBoard()); Puzzle.slide(first, 23);
  Puzzle.click({ player: f.player, slot: 24 });
  assert.equal(f.box().getMetaValue(f.key).solved, true);
  const index = all.indexOf(boxes[1]);
  t.mock.method(Math, 'random', () => (index + 0.5) / all.length);
  f.talk(boxes[0]);
  assert.equal(f.inventory.getAmount(boxes[0].puzzle.itemId), 0);
  assert.equal(f.inventory.forSlot(0).getMetaValue(f.key).completed, 2);
  f.player.moveTo(new core.Location(boxes[1].location.x, boxes[1].location.y, boxes[1].location.z));
  f.talk(boxes[1]); f.open();
  const second = Puzzle.boards().get(f.player).board;
  assert.notEqual(second, first);
  assert.equal(Puzzle.isSolved(second), false);
  assert.ok(f.inventory.getItems().every(item => item instanceof core.Item));
});

test('hard question and puzzle handouts require space and preserve clue capacity', t => {
  const f = realFixture(t), Capacity = require('../plugins/treasuretrails/Capacity.ClueCapacity');
  Capacity(new Proxy({ core }, { get: (target, key) => target[key] ?? (() => {}) }));
  for (const kind of ['challenge', 'puzzle']) {
    const step = Runtime.data(HARD).steps.find(entry => entry[kind]);
    f.place(step);
    f.inventory.add(new core.Item(I.SPADE, 27), false);
    f.talk(step);
    assert.equal(f.inventory.getAmount(step.itemId), 1);
    assert.equal(f.inventory.getAmount(step[kind].itemId), 0);
    f.inventory.deleteNumber(I.SPADE, 1);
    f.talk(step); f.talk(step);
    assert.equal(f.inventory.getAmount(step.itemId), 1);
    assert.equal(f.inventory.getAmount(step[kind].itemId), 1, 'handout cannot duplicate');
    assert.equal(Capacity.count(f.player, 'hard'), 1);
    assert.equal(Runtime.trails(f.player).length, 1, 'auxiliary item is not another trail');
  }
});

test('Uri waits for the outfit and repeat emote after a double agent dies in combat gear', t => {
  const f = realFixture(t), step = Runtime.data(HARD).steps.find(entry => entry.family === 'emote');
  f.place(step);
  const equipment = f.player.getEquipment();
  const equip = () => { for (const item of outfit(step)) equipment.set(core.ItemDefinition.forId(item.getId()).getEquipmentType().getSlot(), item); };
  equip(); Runtime.emote({ player: f.player, slot: step.emotes[0] });
  assert.equal(f.spawned.length, 1);
  equipment.resetItems(); f.spawned[0].hitpoints = 0;
  Runtime.encounterDied({ npc: f.spawned[0] });
  assert.equal(f.spawned.length, 1, 'no Uri in the wrong outfit');
  assert.equal(f.inventory.forSlot(0).getMetaValue(f.key).defeated, true);
  equip();
  assert.equal(f.spawned.length, 1, 're-equipping alone does not summon Uri');
  Runtime.emote({ player: f.player, slot: step.emotes[0] });
  assert.equal(f.spawned.length, 2);
  assert.equal(f.spawned[1].def.id, Runtime.data(HARD).uri);
  f.talk(step, f.spawned[1].def.id, f.spawned[1]);
  assert.equal(f.inventory.forSlot(0).getMetaValue(f.key).completed, 2);
  assert.equal(f.inventory.getFreeSlots(), 27);
});

test("the puzzle box and Monkey Madness I's reinitialisation panel share the interface: the one opened last answers", () => {
  const f = fixture();
  const step = steps().find(entry => entry.puzzle);
  f.place(step); f.talk(step.npcIds[0]); f.finish();
  let finished = 0;
  const panel = require("../plugins/quests/quests/Puzzle.MonkeyMadnessI")(f.api, { onSolved: () => finished++, isActive: () => true });
  const reinit = C.getInventoryId("reinitialisation_inv");
  const pieces = ids => ids.map(item => item ? C.getObjNames().get(item.id) : null);
  const panelBoard = () => pieces(f.sent.filter(([name, inv]) => name === "sendInventory" && inv === reinit).at(-1)[3]);
  const panelSends = () => f.sent.filter(([name, inv]) => name === "sendInventory" && inv === reinit).length;

  f.actions.get("Puzzle box (hard)").Open(f.boxEvent());
  const box = [...Puzzle.boards().get(f.player).board];
  panel.operate(f.player);
  const opened = panelBoard();
  assert.ok(f.sent.some(([name, varp, value]) => name === "sendConfig" && varp === C.getVarpId("if1") && value === 7), "if1 7 selects inventory 221");
  assert.ok(f.sent.some(([name, inv]) => name === "sendInventoryStopTransmit" && inv === C.getInventoryId("trail_puzzleinv")), "the box's inventory is dropped on the client");

  f.press(Puzzle.neighbours(opened.indexOf(null))[0]);
  const moved = panelBoard();
  assert.notDeepEqual(moved, opened, "the panel board answered");
  assert.deepEqual(Puzzle.boards().get(f.player).board, box, "the box board did not");

  panel.operate(f.player);
  assert.deepEqual(panelBoard(), moved, "reopening keeps the panel board");

  f.actions.get("Puzzle box (hard)").Open(f.boxEvent());
  const sends = panelSends();
  assert.ok(f.sent.some(([name, inv]) => name === "sendInventoryStopTransmit" && inv === reinit), "the panel's inventory is dropped on the client");
  const boxBoard = Puzzle.boards().get(f.player).board;
  const slot = Puzzle.neighbours(boxBoard.indexOf(Puzzle.BLANK))[0];
  const before = [...boxBoard];
  f.press(slot);
  assert.notDeepEqual(boxBoard, before, "the box board answered");
  assert.equal(panelSends(), sends, "the panel board did not");
  assert.equal(finished, 0);

  solveBox(f);
  assert.equal(f.state().solved, true);
  assert.equal(finished, 0, "solving the box never finishes the panel puzzle");
  panel.operate(f.player);
  assert.deepEqual(panelBoard(), moved, "the panel puzzle is where it was left");
});

test("a dig that gives the next hard clue plays human_dig with the dig sound and says \"You've found another clue!\"", t => {
  const boxes = [];
  t.mock.method(Dialogue, "itemBox", (player, itemId, text) => boxes.push(text));
  const f = fixture();
  const step = ofKind("coordinate").find(entry => !entry.encounter) ?? ofKind("map", "coord")[0];
  f.place(step);
  f.items[1] = new core.Item(I.SPADE, 1);
  assert.equal(f.digHere(), false);
  assert.ok(f.sent.some(([kind, value]) => kind === "animation" && value.getId() === (C.getSeqId("human_dig") ?? 830)));
  assert.ok(f.sent.some(([kind, id]) => kind === "sendSoundEffect" && id === 1470), "dig sound 1470");
  assert.equal(f.state().completed, 2);
  assert.deepEqual(boxes, ["You've found another clue!"]);
});

test("Ranging Guild haystack search accepts the clue tile inside the real 2x2 cache object", () => {
  const f = fixture();
  const step = steps().find(s => s.key === "cluehelper_cryptic_hard_haystack3");
  assert.ok(step);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2671,3415);
  const object = (core.MapObjects.mapObjects.get(core.MapObjects.getHash(2671,3415,0)) ?? []).find(o => step.locIds.includes(o.getId()));
  assert.ok(object,"actual cache haystack origin");
  assert.deepEqual(step.location,{x:2672,y:3416,z:0});
  assert.equal(object.getDefinition().getSizeX(),2);
  assert.equal(object.getDefinition().getSizeY(),2);
  const at = object.getLocation();
  f.place(step,{completed:0});
  const event = { player:f.player,object,definition:object.getDefinition(),objectId:object.getId(),clickType:1,option:"Search",
    location:{x:at.getX(),y:at.getY(),z:at.getZ()},handled:false };
  Runtime.search(event);
  assert.equal(event.handled,true);
  assert.equal(f.state().completed,1,"one search solves exactly one step");
});

for (const [name,id,x,y,z] of [
  ["nearby same-kind haystack",300,2673,3415,0],
  ["other plane",300,2671,3415,1],
  ["wrong object on target",299,2672,3416,0],
]) test(`Ranging Guild clue rejects ${name}`, () => {
  const f = fixture(),step = steps().find(s=>s.key === "cluehelper_cryptic_hard_haystack3");
  f.place(step,{completed:0});
  const object = new core.GameObject(id,new core.Location(x,y,z),10,0,null);
  const event = {player:f.player,object,definition:object.getDefinition(),objectId:id,clickType:1,option:"Search",location:{x,y,z},handled:false};
  Runtime.search(event);
  assert.equal(event.handled,false);
  assert.equal(f.state().completed,0);
});

/** The event ObjectActionPacketListener emits for a first-option click: its option is the menu text lower-cased. */
function observatoryCrateEvent(f, object) {
  const at = object.getLocation(), definition = object.getDefinition();
  return { player:f.player,object,definition,objectId:object.getId(),clickType:1,option:definition.getInteractions()[0]?.toLowerCase(),
    location:{x:at.getX(),y:at.getY(),z:at.getZ()},handled:false };
}

test("Observatory map clue accepts the real cache crate variant at its exact target", () => {
  const f = fixture(),step = steps().find(s=>s.key === "cluehelper_map_hard_3");
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(step.location.x,step.location.y);
  const objects = core.MapObjects.mapObjects.get(core.MapObjects.getHash(step.location.x,step.location.y,step.location.z)) ?? [];
  const object = objects.find(o=>o.getDefinition().getName() === "Crate");
  assert.ok(object,"crate placed by the actual cache at the clue tile");
  assert.equal(step.locIds.includes(object.getId()),false,"reproduces stale helper loc id");
  f.place(step,{completed:0});
  const event = observatoryCrateEvent(f,object);
  assert.equal(event.option,"search","the option as the packet listener passes it");
  Runtime.search(event);
  assert.equal(event.handled,true);
  assert.equal(f.state().completed,1);
});

test("the Lumber Yard map clue accepts its real cache crate variant with the option the game sends", () => {
  const f = fixture(),step = steps().find(s=>s.key === "cluehelper_map_hard_0");
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(step.location.x,step.location.y);
  const objects = core.MapObjects.mapObjects.get(core.MapObjects.getHash(step.location.x,step.location.y,step.location.z)) ?? [];
  const object = objects.find(o=>o.getDefinition().getName() === "Crate");
  assert.ok(object,"crate placed by the actual cache at the clue tile");
  assert.equal(step.locIds.includes(object.getId()),false,"reproduces stale helper loc id");
  f.place(step,{completed:0});
  const event = observatoryCrateEvent(f,object);
  Runtime.search(event);
  assert.equal(event.handled,true);
  assert.equal(f.state().completed,1);
});

for(const [name,id,x,y,z,option,family] of [
  ["nearby crate",18506,2458,3182,0,"search","map"],
  ["crate on another plane",18506,2457,3182,1,"search","map"],
  ["unrelated object",299,2457,3182,0,"search","map"],
  ["non-search action",18506,2457,3182,0,"examine","map"],
  ["cryptic with a different required id",18506,2457,3182,0,"search","cryptic"],
]) test(`Observatory map fallback rejects ${name}`,()=>{
  const f=fixture(),step={...steps().find(s=>s.key === "cluehelper_map_hard_3"),family};
  // place retains the selected cache row; mutate the fixture's resolved step for this negative case.
  f.place(step,{completed:0});
  const trail=Runtime.trails(f.player)[0];
  const originalFamily=trail.step.family;
  trail.step.family=family;
  try {
    const event=observatoryCrateEvent(f,new core.GameObject(id,new core.Location(x,y,z),10,0,null));
    event.option=option;
    Runtime.search(event);
    assert.equal(event.handled,false);
    assert.equal(f.state().completed,0);
  } finally {trail.step.family=originalFamily;}
});

test("a hard clue is only given a step in an area the league player has unlocked", () => {
  const f = fixture();
  const OPEN_AREA = 1, LOCKED_AREA = 7;
  f.api.onCustomEvent("league:area-at", query => { query.area = query.x < 3200 ? LOCKED_AREA : OPEN_AREA; });
  f.api.onCustomEvent("league:areas", query => { query.unlocked = [OPEN_AREA]; });
  const eligible = Runtime.data(HARD).rollable.filter(step => step.location);
  assert.ok(eligible.some(step => step.location.x < 3200) && eligible.some(step => step.location.x >= 3200));
  for (let i = 0; i < 200; i++) {
    f.items[0] = new core.Item(eligible[0].itemId, 1);
    const { state } = Runtime.stateOf(f.player, 0);
    assert.ok(Runtime.data(HARD).byRow.get(state.row).location.x >= 3200, `step ${state.row} is in a locked area`);
  }
});

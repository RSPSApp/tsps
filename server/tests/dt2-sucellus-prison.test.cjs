const test = require("node:test");
const assert = require("node:assert/strict");

const register = require("../plugins/quests/dt2/Prison.DesertTreasureII");
const { tumblerHint, LOCKS } = require("../plugins/quests/dt2/Ghorrock.DesertTreasureII");
const transcripts = [];
require("../plugins/quests/QuestRuntime").startTranscript = (_api, _player, npcId, _page, variant) => {
  transcripts.push({ npcId, variant });
  return true;
};

const BASE_X = 10000, BASE_Y = 20000;

function setup(progress = 22) {
  const handlers = { custom: {}, npc: [], object: null, item: [] };
  const emitted = [];
  const messages = [];
  const sounds = [];
  const varbits = new Map();
  const subInterfaces = [];
  const interfaces = [];
  const scripts = [];
  const dialogues = [];
  const prompts = [];
  const createdNpcs = [];
  const cameras = [];
  const projectiles = [];
  const registered = [];
  const deregistered = [];
  const tasks = [];
  let cycle = 100;
  let stashRestored = true;
  transcripts.length = 0;

  class Location {
    constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; }
    getY() { return this.y; }
    getZ() { return this.z; }
    equals(other) { return other && other.getX() === this.x && other.getY() === this.y && other.getZ() === this.z; }
  }
  class Task {
    constructor(delay) { this.delay = delay; this.remaining = delay; this.running = true; }
    stop() { this.running = false; }
  }
  class GameObject {
    constructor(id, location, type = 0, face = 0) { this.id = id; this.location = location; this.type = type; this.face = face; }
    getId() { return this.id; }
    getLocation() { return this.location; }
    getType() { return this.type; }
    getFace() { return this.face; }
  }
  const npc = (id, location) => ({
    id, location, hitpoints: 1, animations: [], graphics: [], chats: [], checkpoints: [],
    getId() { return this.id; },
    moveTo(value) { this.location = value; },
    getLocation() { return this.location; },
    isRegistered: () => true,
    setOwner(value) { this.owner = value; },
    setOwnerOnly() {},
    getCombat() { return { attack: (target) => { this.target = target; } }; },
    getMovementQueue() { return { addCheckpoint: (tile) => { this.checkpoints.push(tile); } }; },
    setPositionToFace(tile) { this.facing = tile; },
    setScriptedMovement() {},
    setHitpointsLocked(value) { this.locked = value; },
    setMaxHitpoints(value) { this.maxHitpoints = value; },
    setHitpoints(value) { this.hitpoints = value; },
    getHitpoints() { return this.hitpoints; },
    performAnimation(value) { this.animations.push(value.id); },
    performGraphic(value) { this.graphics.push(value.id); },
    forceChat(text) { this.chats.push(text); },
  });
  const area = {
    entities: [],
    tile: (x, y, z) => new Location(BASE_X + x, BASE_Y + y, z),
    getBaseX: () => BASE_X,
    getBaseY: () => BASE_Y,
    add(value) { this.entities.push(value); },
    remove(value) { this.entities = this.entities.filter((entry) => entry !== value); },
  };
  const inventory = {
    contents: new Map(),
    getAmount(id) { return this.contents.get(id) ?? 0; },
    adds(id, amount) { this.contents.set(id, this.getAmount(id) + amount); return true; },
    deleteNumber(id, amount) { this.contents.set(id, Math.max(0, this.getAmount(id) - amount)); return true; },
    refreshItems() {},
  };
  const sender = {
    sendSoundEffect: (id, _loops, delay) => sounds.push({ id, delay }),
    sendVarbit: (id, value) => varbits.set(id, value),
    sendSubInterface: (...args) => subInterfaces.push(args),
    mountSubInterface: (...args) => subInterfaces.push(args),
    closeSubInterface: () => {},
    closeSubInterfaceMount: () => {},
    sendInterface: (id) => interfaces.push(id),
    sendInterfaceScript: (id, args) => scripts.push({ id, args }),
    sendClientScript: (id, ...args) => scripts.push({ id, args }),
    sendInterfaceRemoval: () => {},
    sendHideNpcOps: () => {},
    sendHideObjOps: () => {},
    sendTabInterface: () => sender,
    sendGameframeTabSetup: () => sender,
    sendCameraMoveTo: (x, y, height, rates) => cameras.push(["move", x, y, height, rates]),
    sendCameraLookAt: (x, y, height, rates) => cameras.push(["look", x, y, height, rates]),
    sendCameraReset: () => cameras.push(["reset"]),
    sendProjectile: (...args) => projectiles.push(args),
    sendGraphic: () => {},
  };
  const player = {
    attrs: new Map([
      ["desert-treasure-ii:sucellus-cell-escaped", true],
      ["desert-treasure-ii:sucellus-prison-progress", progress],
    ]),
    location: new Location(BASE_X, BASE_Y, 2),
    getAttribute(key) { return this.attrs.get(key); },
    setAttribute(key, value) { this.attrs.set(key, value); },
    getInventory: () => inventory,
    getPrivateArea: () => area,
    moveTo(value) { this.location = value; },
    getLocation() { return this.location; },
    getPacketSender: () => sender,
    getMovementQueue: () => ({ reset() {}, setBlockMovement(value) { player.blocked = value; }, addSteps(value) { player.location = value; }, addCheckpoint(value) { player.location = value; } }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    getEquipment: () => ({ refreshItems() {} }),
    setPositionToFace(tile) { this.facing = tile; },
    getCombat: () => ({ getHitQueue: () => ({ clear() {} }), reset() {} }),
    getSkillManager: () => ({ getMaxLevel: () => 99 }),
    setHitpoints(value) { this.hitpoints = value; },
    getDialogueManager: () => ({
      isActive: () => false,
      startDialogues(builder) { dialogues.push(builder.entries); },
      reset() {},
    }),
    setEnteredAmountAction(action) { this.amount = action; },
    performAnimation() {},
    performGraphic() {},
    isRegistered: () => true,
    sendMessage(message) { messages.push(message); },
    flags: new Set(),
    setFlag(flag) { this.flags.add(flag); },
    removeFlag(flag) { this.flags.delete(flag); },
  };
  player.setAttribute("desert-treasure-ii:sucellus-area", area);
  const dialogue = (kind) => class { constructor(...args) { this.kind = kind; this.args = args; } };
  const api = {
    core: {
      Skill: { HITPOINTS: 3 },
      ItemIdentifiers: { PRISONERS_LETTER: 28412, KNIFE_5: 28413, CHISEL_5: 28414, LOCKPICK_4: 28415,
        SAPPHIRE_KEY_3: 28416, EMERALD_KEY_3: 28417, RUBY_KEY_3: 28418, DIAMOND_KEY: 28419, WARNING_LETTER: 28429,
        REQUISITION_NOTE: 28423, GRID_NOTE: 28424, CODE_CONVERTER: 28425, MAGIC_LANTERN: 28426, STRANGE_SLIDER: 28427,
        LIBRARY_NOTE: 28428, RATIONS: 28422, TINDERBOX: 590, STRANGE_OBJECT: 3713 },
      NpcIdentifiers: { ASSASSIN_7: 12348, ASSASSIN_8: 12349, JHALLAN_3: 12353, JHALLAN_4: 12354, JHALLAN_5: 12355 },
      NPC: { create(id, location) { const value = npc(id, location); createdNpcs.push(value); return value; } },
      World: { getAddNPCQueue: () => [], getRemoveNPCQueue: () => [], getProcessCycle: () => cycle },
      ObjectManager: {
        register(object) { registered.push(object); },
        deregister(object) { deregistered.push(object); },
        replaceInPlace(outgoing, incoming) { deregistered.push(outgoing); registered.push(incoming); },
      },
      Location, Task, GameObject,
      TaskManager: { submit(task) { tasks.push(task); } },
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class { constructor(id) { this.id = id; } },
      DialogueChainBuilder: class { constructor() { this.entries = []; } add(entry) { this.entries.push(entry); return this; } },
      ItemStatementDialogue: dialogue("objectbox"),
      DoubleItemStatementDialogue: dialogue("objectbox_double"),
      StatementDialogue: dialogue("mesbox"),
      ActionDialogue: dialogue("action"),
    },
    persistAttribute() {},
    onCustomEvent(name, handler) { handlers.custom[name] = handler; },
    emitCustomEvent(name, payload) {
      emitted.push({ name, payload });
      if (name === "dt2:sucellus-prison-return-stash") payload.restored = stashRestored;
    },
    onNpcInteraction(...args) { handlers.npc.push(args); },
    onPlayerBeforeDeath(handler) { handlers.beforeDeath = handler; },
    onObjectInteraction(handler) { handlers.object = handler; },
    onItemAction(...args) { handlers.item.push(args); },
    sendMultiChatboxPrompt(_player, title, ...pairs) { prompts.push({ title, pairs }); return true; },
  };
  register(api);

  const at = (x, y, z = 2) => new Location(x - 2872 + BASE_X, y - 6336 + BASE_Y, z);
  const source = (location) => [location.getX() - BASE_X + 2872, location.getY() - BASE_Y + 6336, location.getZ()];
  const click = (id, x, y, option = "Open", extra = {}) => {
    const object = new GameObject(id, at(x, y), 0, 0);
    const event = { player, objectId: id, option, location: object.getLocation(), object, ...extra };
    return { result: handlers.object(event), event, object };
  };
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      cycle++;
      for (const task of tasks.slice()) {
        if (!task.running) continue;
        if (--task.remaining > 0) continue;
        task.remaining = task.delay;
        task.execute();
      }
      for (let j = tasks.length - 1; j >= 0; j--) if (!tasks[j].running) tasks.splice(j, 1);
    }
  };
  const state = () => player.getAttribute("desert-treasure-ii:sucellus-prison-progress");
  const answer = (count) => player.amount.execute(count);
  const choose = (option) => {
    const prompt = prompts.at(-1);
    prompt.pairs[prompt.pairs.indexOf(option) + 1]();
  };
  return {
    api, handlers, emitted, messages, sounds, varbits, subInterfaces, interfaces, scripts, dialogues, prompts,
    createdNpcs, registered, deregistered, player, area, inventory, at, source, click, tick, state, answer, choose, cameras, projectiles,
    setCycle: (value) => { cycle = value; }, getCycle: () => cycle, setStashRestored: (value) => { stashRestored = value; },
  };
}

test("lock_tumbler's hint marks each right tumbler with 2, least significant first", () => {
  assert.equal(tumblerHint(LOCKS.padlock.answer, LOCKS.padlock.answer), 728, "all six right is 222222 in base 3");
  assert.equal(tumblerHint(0, 1), 2 * (3 + 9 + 27 + 81 + 243), "only the lowest tumbler differs");
  assert.deepEqual([LOCKS.padlock.answer, LOCKS.sapphire.answer, LOCKS.emerald.answer, LOCKS.ruby.answer, LOCKS.diamond.answer],
    [36131, 214013, 41500, 4366, 235950]);
});

test("the padlock is interface 811 and a lockpick, and opens for one crossing", () => {
  const t = setup(22);
  assert.equal(t.click(49120, 2945, 6389).result, false, "no lockpick, no lock");
  t.inventory.adds(28415, 1);
  t.click(49120, 2945, 6389);
  assert.equal(t.interfaces.at(-1), 811);
  assert.deepEqual(t.scripts.at(-1), { id: 6994, args: [...LOCKS.padlock.args({ attempts: 0, last: 0, hint: 0 })] });

  t.answer(1);
  assert.equal(t.messages.at(-1), "That didn't seem to work.");
  assert.ok(t.sounds.some(({ id }) => id === 2402));
  const reopened = t.scripts.at(-1).args;
  assert.deepEqual(reopened.slice(6), [6, 1, 1, tumblerHint(1, 36131)], "the attempt and its hint are passed back");
  assert.equal(t.state(), 22);

  t.answer(36131);
  assert.equal(t.messages.at(-1), "You manage to pick the lock on the gate.");
  assert.equal(t.inventory.getAmount(28415), 0, "the lockpick is used up");
  assert.equal(t.state(), 24);
  assert.equal(t.sounds.filter(({ id }) => id === 2419).length, 2);
  assert.equal(t.registered.at(-1).getId(), 49121, "the open leaf replaces the gate");
  assert.ok(t.sounds.some(({ id }) => id === 71));
  t.tick(2);
  assert.equal(t.registered.at(-1).getId(), 49120, "the gate closes again");
  assert.ok(t.emitted.some(({ name }) => name === "dt2:sucellus-progress"), "the quest resends dt2_ghorrock");
});

test("the sapphire chest is lock 809 and gives its key in an objectbox", () => {
  const t = setup(24);
  t.click(50000, 2980, 6346);
  assert.equal(t.interfaces.at(-1), 809);
  assert.deepEqual(t.scripts.at(-1).args, [(809 << 16) | 1, (809 << 16) | 4, 6, 3413, 1]);
  t.answer(214013);
  assert.equal(t.state(), 26);
  assert.equal(t.inventory.getAmount(28416), 1, "the key comes with the step, so a logout can't lose it");
  t.tick();
  assert.equal(t.inventory.getAmount(28416), 1);
  const box = t.dialogues.at(-1)[0];
  assert.equal(box.kind, "objectbox");
  assert.deepEqual(box.args, [0, 28416, "You unlock the chest and find a sapphire key inside."]);
  assert.ok(t.sounds.some(({ id, delay }) => id === 51 && delay === 45));
});

test("a full inventory keeps the sapphire lock shut rather than losing its key", () => {
  const t = setup(24);
  t.inventory.getFreeSlots = () => 0;
  t.click(50000, 2980, 6346);
  assert.equal(t.messages.at(-1), "You need an empty inventory slot to take the key.");
  assert.notEqual(t.interfaces.at(-1), 809, "the lock doesn't open without room");
  assert.equal(t.inventory.getAmount(28416), 0);
  assert.equal(t.state(), 24);
});

test("a lost sapphire key is still in its chest until the gear chest", () => {
  const t = setup(28);
  t.click(50000, 2980, 6346);
  assert.equal(t.inventory.getAmount(28416), 1, "the chest gives the missing key back");
  assert.equal(t.state(), 28);
  t.click(50000, 2980, 6346);
  assert.equal(t.inventory.getAmount(28416), 1, "only one");
});

test("the emerald chest asks first, then the ruby lock is 810", () => {
  const t = setup(28);
  t.click(50000, 2902, 6445);
  assert.equal(t.prompts.at(-1).title, "A note on the chest reads 'Vials'.");
  t.choose("Attempt to open the chest.");
  assert.deepEqual(t.scripts.at(-1).args, [(809 << 16) | 1, (809 << 16) | 4, 4, 2340, 1]);
  t.answer(41500);
  assert.equal(t.state(), 30);

  const ruby = setup(34);
  ruby.click(50000, 2968, 6414);
  assert.equal(ruby.interfaces.at(-1), 810);
  assert.deepEqual(ruby.scripts.at(-1), { id: 1799, args: [4949] });
  ruby.answer(4366);
  ruby.tick();
  assert.equal(ruby.inventory.getAmount(28418), 1);
  assert.equal(ruby.state(), 36);
  assert.ok(ruby.createdNpcs.some((value) => value.getId() === 12348), "the Assassin waits in the diamond cell");
});

test("key gates keep the key, say so, and raise the recorded milestones", () => {
  const t = setup(26);
  assert.equal(t.click(49122, 2912, 6418).result, false, "no key");
  t.inventory.adds(28416, 1);
  t.click(49122, 2912, 6418);
  assert.equal(t.messages.at(-1), "You use the sapphire key to unlock the gate.");
  assert.equal(t.inventory.getAmount(28416), 1);
  assert.equal(t.state(), 28);
  t.click(49122, 2954, 6406);
  assert.equal(t.state(), 28, "other sapphire gates are only crossings");

  const plain = setup(30);
  plain.click(49118, 2913, 6444);
  assert.equal(plain.state(), 32);
});

test("the blocked crevice is unblocked, then entered after a confirm", () => {
  const t = setup(30);
  t.click(49517, 2960, 6427, "Unblock");
  assert.equal(t.varbits.get(15178), 1);
  assert.ok(t.sounds.some(({ id }) => id === 1470));
  const [box, then] = t.dialogues.at(-1);
  assert.equal(box.kind, "mesbox");
  // 1703 (9483 -> 9486): continuing the mesbox opens the squeeze prompt.
  then.args[1].execute();
  assert.equal(t.prompts.at(-1).title, "Squeeze through the crevice?");
  t.prompts.length = 0;
  t.click(49517, 2960, 6427, "Enter");
  assert.equal(t.prompts.at(-1).title, "Squeeze through the crevice?");
  t.choose("Yes.");
  assert.equal(t.messages.at(-1), "You squeeze through the crevice...");
  t.tick(2);
  assert.deepEqual(t.source(t.player.getLocation()), [2966, 6428, 2]);
});

test("the long tunnel crevice takes four ticks under a fade", () => {
  const t = setup(30);
  t.click(49108, 2983, 6399, "Enter");
  assert.equal(t.messages.at(-1), "You squeeze through the crevice and into a very long tunnel...");
  assert.equal(t.subInterfaces.at(-1)[3].postScripts[0].scriptId, 948);
  assert.deepEqual(t.subInterfaces.at(-1)[3].postScripts[0].args, [0, 200, 0, 0, 50], "1703 187211: the prison's 200");
  t.tick(3);
  assert.notDeepEqual(t.source(t.player.getLocation()), [2899, 6361, 2]);
  t.tick();
  assert.deepEqual(t.source(t.player.getLocation()), [2899, 6361, 2]);
});

test("the diamond gate plays the Assassin's plan, and its last line opens the way", () => {
  const t = setup(40);
  t.inventory.adds(28419, 1);
  t.click(49128, 2903, 6375);
  assert.equal(transcripts.at(-1).variant, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-after-getting-the-diamond-key");
  const line = { player: t.player, npcId: 12348, text: "Now, once again, let's get this cell open." };
  t.handlers.custom["npc-dialogue:line"](line);
  line.after();
  assert.equal(t.state(), 46);
  t.click(49128, 2903, 6375);
  assert.equal(t.state(), 48);
});

test("the gear chest waits for the stash, then says so in a mesbox", () => {
  const t = setup(48);
  t.setStashRestored(false);
  t.click(49115, 2899, 6376);
  assert.equal(t.state(), 48);
  t.setStashRestored(true);
  t.click(49115, 2899, 6376);
  assert.equal(t.state(), 50);
  assert.equal(t.varbits.get(15177), 1);
  assert.deepEqual(t.dialogues.at(-1)[0].args, [0, "You find your items in the chest."]);
});

test("the firecrackers bring Jhallan's defence, its freezes and copies, then the frozen scene", () => {
  const t = setup(52);
  t.click(49515, 2972, 6367);
  const box = t.dialogues.at(-1)[0];
  assert.equal(box.kind, "objectbox_double");
  assert.deepEqual(box.args.slice(1, 3), [590, 3713]);
  t.dialogues.at(-1)[1].args[1].execute();
  assert.equal(t.prompts.at(-1).title, "Light the firecrackers?");
  t.choose("Yes.");
  assert.deepEqual(t.subInterfaces.at(-1)[3].postScripts[0].args, [0, 200, 0, 0, 50], "1703 193797");
  t.tick(2);
  assert.equal(t.state(), 54);
  assert.deepEqual(t.subInterfaces.at(-1)[3].postScripts[0].args, [0, 0, 0, 200, 50], "1703 194014");
  const jhallan = t.createdNpcs.find((value) => value.getId() === 12354);
  assert.ok(jhallan);
  assert.deepEqual(jhallan.chats, ["I have you now!"]);
  assert.equal(t.varbits.get(6099), 1500);

  t.player.moveTo(t.at(2975, 6370));
  const process = () => t.handlers.custom["dt2:sucellus-prison-process"]({ player: t.player, area: t.area, cycle: t.getCycle() });
  process();
  const start = t.getCycle();
  t.setCycle(start + 19);
  process();
  assert.equal(t.messages.filter((m) => m === "<col=e00a19>You have been frozen!</col>").length, 1);
  t.setCycle(start + 106);
  process();
  assert.equal(t.createdNpcs.filter((value) => value.getId() === 12354).length, 5, "four copies join him");
  // The area process runs every tick, through the ending as well: it must not start it again
  // (the defence record is gone from the ending's second tick, eleven ticks before 56).
  const tickProcess = (elapsed) => { t.setCycle(start + elapsed); process(); t.tick(1); };
  const frozenCount = () => t.messages.filter((m) => m === "<col=e00a19>You have been frozen!</col>").length;
  tickProcess(200);
  tickProcess(201);
  assert.equal(t.state(), 54, "1703 10130: the cutscene opens before 56");
  assert.equal(t.varbits.get(542), 1, "cutscene_status on");
  assert.deepEqual(t.source(t.player.getLocation()), [2985, 6358, 2]);
  const frozen = t.createdNpcs.find((value) => value.getId() === 12355);
  assert.ok(frozen, "the frozen Jhallan of the cutscene");
  assert.deepEqual(t.source(frozen.getLocation()), [2977, 6368, 2]);
  assert.equal(frozenCount(), 7, "seven freezes, once");
  assert.equal(t.createdNpcs.filter((value) => value.getId() === 12354).length, 5, "Jhallan and his four copies, once");
  tickProcess(202);
  const moveTile = t.at(2985, 6362), lookTile = t.at(2976, 6365);
  assert.deepEqual(t.cameras, [
    ["move", moveTile.getX(), moveTile.getY(), 470, { rate: 232, rate2: 100 }],
    ["look", lookTile.getX(), lookTile.getY(), 370, { rate: 232, rate2: 100 }],
  ], "1703 10131: the frozen ending camera");
  tickProcess(203);
  assert.equal(frozen.checkpoints.length, 1, "1703 10132: Jhallan walks south");
  assert.deepEqual(t.source(frozen.checkpoints[0]), [2978, 6364, 2]);
  tickProcess(204);
  assert.ok(t.projectiles.some((args) => args[4] === 368), "projectile 368 at 10133");
  for (let elapsed = 205; elapsed <= 214; elapsed++) tickProcess(elapsed);
  assert.equal(t.state(), 56, "1703 10141: 56 with the second fade");
  assert.equal(t.varbits.get(542), 0, "the cutscene releases at 10143");
  assert.ok(t.cameras.some((entry) => entry[0] === "reset"), "camera reset");
  assert.deepEqual(t.source(t.player.getLocation()), [2978, 6370, 2]);
  assert.equal(frozenCount(), 7, "the process ticks through the ending replayed nothing");
  assert.equal(t.createdNpcs.filter((value) => value.getId() === 12354).length, 5, "no second set of copies");
  assert.equal(t.createdNpcs.filter((value) => value.getId() === 12355).length, 1, "one frozen Jhallan");
  const assassin = t.createdNpcs.find((value) => value.getId() === 12413);
  assert.deepEqual(t.source(assassin.getLocation()), [2978, 6371, 2]);

  const action = { player: t.player, npcId: 12413, stepId: "IME-83" };
  t.handlers.custom["npc-dialogue:action"](action);
  assert.equal(t.state(), 58);
  assert.ok(t.emitted.some(({ name }) => name === "dt2:sucellus-prison-complete"));
  assert.deepEqual(assassin.animations, [9854, 9960]);
});

test("dying during the frozen ending stops it: 52 as today, the interface back, no Assassin", () => {
  const t = setup(52);
  t.click(49515, 2972, 6367);
  t.dialogues.at(-1)[1].args[1].execute();
  t.choose("Yes.");
  t.tick(2);
  t.player.moveTo(t.at(2975, 6370));
  const process = () => t.handlers.custom["dt2:sucellus-prison-process"]({ player: t.player, area: t.area, cycle: t.getCycle() });
  process();
  t.setCycle(t.getCycle() + 200);
  process();
  t.tick(4);
  assert.equal(t.varbits.get(542), 1, "the ending cutscene is playing");
  const event = { player: t.player };
  t.handlers.beforeDeath(event);
  assert.equal(event.preventDeath, true);
  assert.equal(t.state(), 52, "a death before 56 leaves the defence to restart, as today");
  t.tick(20);
  assert.equal(t.varbits.get(542), 0, "cutscene_status given back");
  assert.ok(t.cameras.some((entry) => entry[0] === "reset"), "camera reset");
  assert.equal(t.player.blocked, false, "movement given back");
  assert.ok(!t.createdNpcs.some((value) => value.getId() === 12413), "no Assassin follows them to the emerald room");
  assert.deepEqual(t.source(t.player.getLocation()), [2907, 6444, 2], "they stay where the death left them");
});

test("the stairs to the asylum are a fade and 3039,6417 with 60", () => {
  const t = setup(58);
  t.player.setAttribute("desert-treasure-ii:sucellus-prison-complete", true);
  t.click(49100, 2973, 6440, "Climb");
  const fade = () => t.subInterfaces.at(-1)[3].postScripts[0].args;
  assert.deepEqual(fade(), [0, 200, 0, 0, 50], "1703 205747: out from the prison's 200");
  t.tick(3);
  assert.deepEqual(t.source(t.player.getLocation()), [3039, 6417, 0]);
  assert.equal(t.state(), 60);
  assert.deepEqual(fade(), [0, 200, 0, 0, 50], "still faded on the move tick");
  t.tick(2);
  assert.deepEqual(fade(), [0, 0, 0, 255, 50], "1703 205857: in to the asylum's 255 two ticks later");
  assert.ok(!t.messages.length, "no message is sent");
});

test("Jhallan hunts outside the safe rooms from the ruby gate and teleports away inside them", () => {
  const t = setup(38);
  const process = () => t.handlers.custom["dt2:sucellus-prison-process"]({ player: t.player, area: t.area, cycle: t.getCycle() });
  t.player.moveTo(t.at(2930, 6400));
  process();
  const pursuer = t.createdNpcs.find((value) => value.getId() === 12353);
  assert.ok(pursuer);
  assert.deepEqual(pursuer.chats, ["There you are!"]);
  assert.deepEqual(pursuer.animations, [9889]);
  assert.ok(t.sounds.some(({ id }) => id === 6767));
  t.player.moveTo(t.at(2905, 6445));
  process();
  assert.equal(t.messages.at(-1), "Jhallan teleports away.");
  assert.ok(pursuer.animations.includes(9890));
});

test("dying to Jhallan wakes the player in the emerald room", () => {
  const t = setup(40);
  const event = { player: t.player };
  t.handlers.beforeDeath(event);
  assert.equal(event.preventDeath, true);
  assert.deepEqual(t.source(t.player.getLocation()), [2907, 6444, 2]);
  assert.ok(!t.messages.length, "live sends no wake-up message");
});

test("firecrackers lit before a logout or a server stop can be lit again, on any tick of it", () => {
  const ATTRS = ["progress", "fireworks"].map((name) => `desert-treasure-ii:sucellus-prison-${name}`);
  const light = (t) => {
    const asked = t.prompts.length;
    t.click(49515, 2972, 6367);
    t.dialogues.at(-1)[1].args[1].execute();
    assert.equal(t.prompts.length, asked + 1);
    t.choose("Yes.");
  };
  for (const ticks of [0, 1, 2, 3]) {
    const before = setup(52);
    light(before);
    before.tick(ticks);
    const saved = ATTRS.map((key) => before.player.getAttribute(key));
    assert.deepEqual(saved, [ticks < 2 ? 52 : 54, true], `after ${ticks} ticks`);

    const t = setup(52);
    ATTRS.forEach((key, i) => t.player.setAttribute(key, saved[i]));
    t.handlers.custom["dt2:sucellus-prison-resume"]({ player: t.player, area: t.area });
    assert.equal(t.state(), 52);
    light(t);
    t.tick(2);
    assert.equal(t.state(), 54, `lit again after ${ticks} ticks`);
    assert.equal(t.createdNpcs.filter((value) => value.getId() === 12354).length, 1);
  }
});

test("frozen-scene progress restores the Assassin beside Jhallan after relog", () => {
  const t = setup(56);
  t.handlers.custom["dt2:sucellus-prison-resume"]({ player: t.player, area: t.area });
  const assassin = t.createdNpcs.find((value) => value.getId() === 12413);
  assert.deepEqual(t.source(assassin.getLocation()), [2978, 6371, 2]);
});

test("a gate crossing leaves an inviswall in the gate's place until it shuts", () => {
  const t = setup(30);
  t.click(49118, 2913, 6444);
  const wall = t.registered.find((object) => object.getId() === 38848);
  assert.ok(wall, "1703 176630: inviswall 38848 on the closed gate's tile");
  assert.deepEqual(t.source(wall.getLocation()), [2913, 6444, 2]);
  assert.equal(t.deregistered.at(-1).getId(), 49118, "the gate itself is swapped in place");
  assert.ok(t.player.flags.has("movement:ignore-clipping"), "the crossing walks through it");
  t.tick(2);
  assert.ok(!t.player.flags.has("movement:ignore-clipping"));
  assert.ok(t.deregistered.includes(wall), "the inviswall goes as the gate shuts");
  assert.equal(t.registered.at(-1).getId(), 49118);
});

test("key and gear chests show 49117 while their box is up, then shut", () => {
  const t = setup(24);
  const { object } = t.click(49111, 2980, 6346);
  t.answer(214013);
  assert.ok(!t.registered.some((value) => value.getId() === 49117), "not before the box");
  t.tick();
  const open = t.registered.at(-1);
  assert.equal(open.getId(), 49117, "1703 179994: the open chest with the key's objectbox");
  assert.equal(t.deregistered.at(-1), object);
  t.tick(2);
  assert.equal(t.registered.at(-1).getId(), 49111, "1703 180020: shut two ticks later");
  assert.equal(t.deregistered.at(-1), open);

  const gear = setup(48);
  gear.click(49115, 2899, 6376);
  assert.equal(gear.registered.at(-1).getId(), 49117, "1703 191323: the gear chest too");
  gear.tick(2);
  assert.equal(gear.registered.at(-1).getId(), 49115);
});

test("the Assassin's departure box holds without a continue under the fade, then 52", () => {
  const t = setup(50);
  const assassin = t.createdNpcs.length;
  const action = { player: t.player, stepId: "FyTltG", npcId: 12348 };
  assert.equal(t.handlers.custom["npc-dialogue:action"](action), true);
  assert.deepEqual(action.box, { statement: true, holdTicks: 4 }, "1703 9793: no continue until 9797");
  assert.equal(action.after, undefined);
  const fades = () => t.subInterfaces.filter((args) => args[3]?.postScripts?.[0]?.scriptId === 948).length;
  assert.equal(fades(), 1, "the fade starts with the box");
  assert.deepEqual(t.subInterfaces.at(-1)[3].postScripts[0].args, [0, 200, 0, 0, 50], "1703 191940");
  t.tick(2);
  assert.equal(t.state(), 50);
  t.tick();
  assert.equal(t.state(), 52, "1703 9796: 52 three ticks in");
  assert.equal(fades(), 1, "no fade-in before 9797");
  t.tick();
  assert.equal(fades(), 2, "1703 9797: the fade lifts");
  assert.deepEqual(t.subInterfaces.at(-1)[3].postScripts[0].args, [0, 0, 0, 200, 50], "1703 191979");
  assert.equal(t.createdNpcs.length, assassin);
});

test("the clues open their cache interfaces and the Wiki's letters", () => {
  const t = setup(34);
  const read = (name, option, itemId) => {
    t.inventory.adds(itemId, 1);
    const [, options] = t.handlers.item.find(([item]) => item === name);
    const event = { player: t.player };
    assert.equal(options[option](event), true);
    return event;
  };
  read("Code converter", "Read", 28425);
  assert.equal(t.interfaces.at(-1), 826, "morse_code_converter");
  read("Requisition note", "Read", 28423);
  assert.equal(t.interfaces.at(-1), 840);
  read("Grid note", "Read", 28424);
  assert.equal(t.interfaces.at(-1), 841);
  read("Strange slider", "Inspect", 28427);
  assert.equal(t.interfaces.at(-1), 827, "sliding_cipher");
  read("Warning letter", "Read", 28429);
  assert.equal(t.interfaces.at(-1), 625);
  assert.match(t.scripts.at(-1).args[1], /look to that which gives light/);
  read("Library note", "Read", 28428);
  assert.match(t.scripts.at(-1).args[1], /Various people emerged near us\.$/);
  assert.ok(!t.messages.length, "no invented chat summaries");
});

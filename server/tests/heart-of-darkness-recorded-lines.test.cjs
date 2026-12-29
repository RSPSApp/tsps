// Run after `yarn build`: node --test tests/heart-of-darkness-recorded-lines.test.cjs
// The murals, statue touches, gate pick-lock, bandage refusal, chain pull, blockage and medical box as RSProx 1695 ticks
// 3274-3277, 3523, 3728-3729, 4228-4236, 4568 and 4589-4746 (RSProx 1140 ticks 7392-7523) record them. The mural riddles name their element and
// only the number word differs between players, so every touch order reads out of the four murals.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const MURALS = [55361, 55362, 55363, 55364], STATUES = [54459, 54465, 54471, 54477];
const RIDDLES = [
  "You may well perish from the warmth you so desire.", "Your hands must be cleansed or they will freeze in the darkness.",
  "You dare to catch a chill from the song without words.", "You face a future of sorrow in the deep underground.",
];
const WORDS = ["Zema", "Oma", "Yeya", "Naui"];
const GLOW = "You touch the statue and it begins to glow with power.";
const SHAKE = "The room shakes as the statues unleash their power on the locked door.";
const STATUE_VARBITS = [11124, 11127, 11125, 11126];

let core, createRuins, createTower;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  createRuins = require("../plugins/quests/hod/Ruins.TheHeartOfDarkness");
  createTower = require("../plugins/quests/hod/Tower.TheHeartOfDarkness");
});

/** The two units over one fake player: every later() lands after its tick count, the packets are kept. */
function units({ stage = 64, scene = { name: "ruins" }, order = null, touches = [], holding = {}, freeSlots = 28 } = {}) {
  const sent = { varbits: [], sounds: [], shakes: [], projectiles: [], objectAnimations: [], messages: [], animations: [], xp: [], boxes: [], held: [], plays: [], damage: [], locs: [] };
  let pickaxe = { id: 1265 };
  const attrs = new Map(), items = new Map(), tasks = [];
  if (order) attrs.set("the-heart-of-darkness:ruins", { order, intact: 0, repaired: 15, levers: 15, touches });
  for (const [id, amount] of Object.entries(holding)) items.set(Number(id), amount);
  let current = stage, now = 0;
  const player = {
    attrs, items,
    getAttribute: (key) => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getLocation: () => new core.Location(1606, 9631, 0), isRegistered: () => true,
    getInventory: () => ({ getAmount: (id) => items.get(id) ?? 0, getFreeSlots: () => freeSlots, deleteNumber(id, amount) { items.set(id, items.get(id) - amount); }, adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); } }),
    sendMessage: (text) => sent.messages.push({ tick: now, text }),
    performAnimation: (animation) => sent.animations.push({ tick: now, id: animation.getId() }),
    getPacketSender: () => ({
      sendVarbit: (id, value) => sent.varbits.push({ tick: now, id, value }),
      sendSound: (id, volume, delay) => sent.sounds.push({ tick: now, id, delay }),
      sendProjectile: (...args) => sent.projectiles.push({ tick: now, args }),
      sendObjectAnimation: (object, animation) => sent.objectAnimations.push({ tick: now, id: object.getId(), animation: animation.getId() }),
      sendObject: (object) => {
        (sent.objects ??= []).push({ tick: now, id: object.getId() });
        const at = object.getLocation();
        sent.locs.push({ tick: now, id: object.getId(), x: at.getX(), y: at.getY(), z: at.getZ(), shape: object.getType(), rotation: object.getFace() });
      },
      sendCameraReset: () => sent.shakes.push({ tick: now, reset: true }),
      sendCameraShake: (slot, random) => sent.shakes.push({ tick: now, slot, random }),
    }),
    getSkillManager: () => ({ getMaxLevel: () => 99, addExperiences: (skill, amount) => sent.xp.push([skill === core.Skill.THIEVING, amount]) }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => sent.damage.push(hits[0].getDamage()) }) }),
  };
  const Scenes = {
    get: () => scene,
    later: (_key, ticks, run) => tasks.push({ at: now + ticks, run }),
    actor: () => null, hold: () => {}, controls: () => {}, fade: () => {}, open: () => ({}),
  };
  const objects = {}, npcs = {}, custom = {};
  const api = new Proxy({
    core, persistAttribute: () => {},
    onObjectInteraction: (name, actions) => { objects[name] = actions; },
    onNpcsInteraction: (_names, actions) => { npcs.actions = actions; },
    onItemOnNpc: (fn) => { npcs.itemOnNpc = fn; },
    onItemOnObject: () => {}, onCustomEvent: (name, fn) => { (custom[name] ??= []).push(fn); }, onObjectRoute: () => {},
    emitCustomEvent: (name, request) => { if (name === "mining:best-pickaxe") request.pickaxe = pickaxe; }, sendMultiChatboxPrompt: () => {},
  }, { get: (known, key) => known[key] ?? (() => {}) });
  const shared = {
    api, PAGE: "The Heart of Darkness",
    S: { RUINS: 58, MINED: 60, CHASM: 62, LEVERS: 64, DOOR_OPEN: 68, AMOXLIATL: 70, FIGHT: 72, BANISHED: 74, BELOW: 56,
      TRIALS_EXPLAINED: 30, TRIAL_1: 32, PASSPHRASE: 34, TRIAL_2: 36, SURVIVED: 38, TRIAL_3: 40, TRAITOR: 42, TRIAL_4: 44, YIELDED: 46 },
    NPC: { ITZLA: 13690, ITZLA_ROBED: 13691, ITZLA_CULTIST_ACTOR: 13693, METZLI_ACTOR: 13717, ENNIUS_ACTOR: 13719, FURIA_ACTOR: 13718 },
    Scenes, held: (_player, id) => (items.get(id) ?? 0) > 0, stage: () => current,
    advance: (_player, value) => { if (current < value) current = value; },
    play: (_player, npcId, variant, transform) => { sent.plays.push({ tick: now, variant }); if (transform) sent.boxes.push(...transform([])); },
    after: (id) => (steps) => steps, heldStatement: (_player, text) => sent.held.push({ tick: now, text }),
    stopFollowing: () => {},
    locate: () => null, variantSteps: () => [], syncSideVarbits: () => {},
  };
  const ruins = createRuins(shared), tower = createTower({ ...shared, PAGE: "The Heart of Darkness" });
  ruins.register(); tower.register();
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      now++;
      for (let index = tasks.findIndex((task) => task.at === now); index >= 0; index = tasks.findIndex((task) => task.at === now)) tasks.splice(index, 1)[0].run();
    }
  };
  return { player, sent, tick, ruins, tower, handlers: objects, npcs, setScene: (value) => { scene = value; }, stage: () => current, losePickaxe: () => { pickaxe = null; },
    emitAction: (stepId) => (custom["npc-dialogue:action"] ?? []).forEach((fn) => fn({ player, stepId })) };
}

test("each mural gives its riddle and its number word, and every order reads out to the door", () => {
  const permutations = [];
  const build = (prefix, rest) => rest.length ? rest.forEach((value, i) => build([...prefix, value], rest.filter((_, j) => j !== i))) : permutations.push(prefix);
  build([], [0, 1, 2, 3]);
  for (const order of permutations) {
    const f = units({ order });
    // What a player can know: each riddle's element (the recordings), and the number word read off the wall.
    const solved = [];
    for (const [mural, id] of MURALS.entries()) {
      f.handlers.Markings.Inspect({ player: f.player, objectId: id, definition: { id } });
      const text = f.sent.boxes.at(-1).text;
      assert.equal(text, `Some words are carved into the wall:<br>'<col=0000b2>${WORDS[order.indexOf(mural)]} - ${RIDDLES[mural]}'</col>`, `mural ${id}, order ${order}`);
      const [, word, riddle] = text.match(/<col=0000b2>(\w+) - (.+)'<\/col>$/);
      solved[WORDS.indexOf(word)] = RIDDLES.indexOf(riddle);
    }
    for (const index of solved) { f.handlers.Statue.Touch({ player: f.player, objectId: STATUES[index], definition: { id: STATUES[index] } }); f.tick(); }
    f.tick(9);
    assert.equal(f.stage(), 68, `order ${order}: the murals' reading opens the door`);
    assert.deepEqual(f.sent.damage, [], `order ${order}: no wrong touch`);
  }
});

test("the chain gives its recorded box on the pull, and is a climb after", () => {
  const f = units({ stage: 62, order: [0, 1, 2, 3] });
  const object = new core.GameObject(55375, new core.Location(1670, 9631, 0), 10, 0);
  f.handlers.Chain.Pull({ player: f.player, objectId: 55375, object, definition: { id: 55375 } });
  assert.equal(f.sent.boxes.at(-1).text, "You pull on the chain and hear a gate opening above. You should be able to use this to get back to the top of the ruins now.");
  assert.deepEqual(f.sent.animations, [{ tick: 0, id: 832 }]);
  assert.deepEqual(f.sent.sounds, [{ tick: 0, id: 9763, delay: 20 }]);
  assert.ok(f.sent.varbits.some(({ id, value }) => id === 11174 && value === 1));
});

test("the first touches glow a tick on, and the fourth unleashes the recorded sequence", () => {
  const f = units({ order: [1, 0, 3, 2] }); // the 1695 order: water, fire, earth, air
  const statue = (index) => f.handlers.Statue.Touch({ player: f.player, objectId: STATUES[index], definition: { id: STATUES[index] } });
  statue(1);
  assert.deepEqual(f.sent.animations, [{ tick: 0, id: 543 }]);
  assert.deepEqual(f.sent.messages, [], "nothing sounds until the statue answers");
  f.tick();
  assert.deepEqual(f.sent.messages, [{ tick: 1, text: GLOW }]);
  assert.deepEqual(f.sent.sounds, [{ tick: 1, id: 9740, delay: 0 }]);
  assert.ok(f.sent.varbits.some(({ tick, id, value }) => tick === 1 && id === 11127 && value === 3), "the water statue glows");
  // What was touched first to fourth, as the client is told it (1695 ticks 4720-4737): earth 1, fire 2, water 3, air 4.
  const touched = () => [11161, 11162, 11163, 11164].map((id) => f.sent.varbits.filter((sent) => sent.id === id).at(-1)?.value);
  assert.deepEqual(touched(), [3, 0, 0, 0]);
  statue(0); f.tick();
  assert.deepEqual(touched(), [3, 2, 0, 0]);
  statue(3); f.tick();
  assert.deepEqual(touched(), [3, 2, 1, 0]);
  statue(2);
  f.tick();
  assert.deepEqual(touched(), [3, 2, 1, 4]);
  assert.deepEqual(f.sent.held, [{ tick: 4, text: SHAKE }]);
  // From the box (1695 tick 4737): the surges at +3, the door's unlock at +6, the stage at +8, the box to continue at +9.
  f.tick(3);
  assert.ok(STATUE_VARBITS.every((id) => f.sent.varbits.some(({ tick, id: sent, value }) => sent === id && tick === 7 && value === 1)), "the statues spend themselves three ticks on");
  assert.deepEqual(touched(), [0, 0, 0, 0], "and the order goes with them (1695 tick 4740)");
  assert.equal(f.sent.projectiles.length, 4);
  assert.ok(f.sent.projectiles.every(({ tick }) => tick === 7));
  assert.ok(f.sent.sounds.some(({ tick, id, delay }) => tick === 7 && id === 9708 && delay === 90));
  f.tick(3);
  assert.deepEqual(f.sent.objectAnimations, [{ tick: 10, id: 55355, animation: 11560 }]);
  f.tick();
  assert.equal(f.stage(), 64, "the door is not open before its tick");
  f.tick();
  assert.equal(f.stage(), 68);
  f.tick();
  assert.ok(f.sent.plays.some(({ tick, variant }) => tick === 13 && variant === "initiation-after-opening-the-door"));
  assert.ok(f.sent.shakes.some(({ tick, reset }) => tick === 13 && reset));
});

test("a wrong fourth touch hurts and the glows go out", () => {
  const f = units({ order: [0, 1, 2, 3] });
  for (const index of [1, 0, 3, 2]) {
    f.handlers.Statue.Touch({ player: f.player, objectId: STATUES[index], definition: { id: STATUES[index] } });
    f.tick();
  }
  assert.deepEqual(f.sent.damage, [10]);
  assert.equal(f.stage(), 64);
  assert.deepEqual(f.player.attrs.get("the-heart-of-darkness:ruins").touches, []);
  assert.deepEqual([11161, 11162, 11163, 11164].map((id) => f.sent.varbits.filter((sent) => sent.id === id).at(-1)?.value), [0, 0, 0, 0]);
});

test("the gate's pick-lock tries at once and fails three ticks on", () => {
  const scene = { name: "tower" };
  const f = units({ stage: 32, scene });
  const player = f.player;
  player.getLocation = () => new core.Location(1644, 3220, 1);
  f.handlers.Gate["Pick-lock"]({ player, objectId: 55354, definition: { id: 55354 } });
  assert.deepEqual(f.sent.messages, [{ tick: 0, text: "The lock looks too challenging to pick, but you attempt to do so all the same..." }]);
  assert.deepEqual(f.sent.animations, [{ tick: 0, id: 10095 }]);
  assert.deepEqual(f.sent.sounds, [{ tick: 0, id: 2407, delay: 5 }]);
  f.tick(3);
  assert.deepEqual(f.sent.messages.at(-1), { tick: 3, text: "Unsurprisingly, you fail to pick the lock on the gate." });
  assert.ok(f.sent.sounds.some(({ tick, id }) => tick === 3 && id === 2402));
});

test("Heal with no bandages says so, instead of touching anything", () => {
  const heals = [];
  const itzla = { heal: (amount) => heals.push(amount) };
  const f = units({ stage: 36, scene: { name: "tower", itzla } });
  const event = { player: f.player, npc: itzla };
  f.npcs.actions.Heal(event);
  assert.equal(event.handled, true);
  assert.deepEqual(f.sent.messages, [{ tick: 0, text: "You need some bandages in order to heal Itzla." }]);
  assert.deepEqual(heals, []);
});

test("searching an urn finds its icon and shows the empty urn for 49 ticks", () => {
  // RSProx 1140 tick 7408-7410 (air urn), fire 7452-7501, water 7458-7507: the box line, the empty loc, then back.
  const f = units({ stage: 64, order: [0, 1, 2, 3] });
  f.player.attrs.set("the-heart-of-darkness:ruins", { order: [0, 1, 2, 3], intact: 0, repaired: 0, levers: 15, touches: [] });
  const object = new core.GameObject(55358, new core.Location(1647, 9622, 0), 10, 2, null);
  assert.equal(f.handlers.Urn.Search({ player: f.player, objectId: 55358, object }), true);
  assert.equal(f.player.items.get(29887), 1);
  assert.ok(f.sent.boxes.some((box) => box.text === "You find an icon inside the urn."));
  assert.deepEqual(f.sent.objects, [{ tick: 0, id: 54486 }]);
  // RSProx 1695 ticks 4616, 4676 and 4683: the sound and 5 Thieving XP come with the box.
  assert.deepEqual(f.sent.sounds, [{ tick: 0, id: 5581, delay: 0 }]);
  assert.deepEqual(f.sent.xp, [[true, 5]]);
  f.handlers.Urn.Search({ player: f.player, objectId: 55358, object });
  assert.equal(f.sent.sounds.length, 1, "nothing left to find: no sound");
  assert.equal(f.sent.xp.length, 1, "and no XP");
  f.tick(48);
  assert.equal(f.sent.objects.length, 1);
  f.tick(1);
  assert.deepEqual(f.sent.objects.at(-1), { tick: 49, id: 55358 });
});

test("mining the blockage swings with its line and clears the rocks eight ticks on with the second", () => {
  // RSProx 1695 ticks 4228 (seq 625 and the first line) and 4236 (varbit 11117 58 -> 60, the second line, seq -1, loc 29733
  // on the rocks' tile and sound 3600; RSProx 1140 tick 7114 the same).
  const f = units({ stage: 58 });
  assert.equal(f.handlers.Rocks.Mine({ player: f.player, objectId: 54501, definition: { id: 54501 } }), true);
  assert.deepEqual(f.sent.messages, [{ tick: 0, text: "You swing your pickaxe at the rocks..." }]);
  assert.deepEqual(f.sent.animations, [{ tick: 0, id: 625 }]);
  f.tick(7);
  assert.equal(f.stage(), 58, "the rocks still stand a tick before");
  assert.equal(f.sent.messages.length, 1);
  f.tick();
  assert.equal(f.stage(), 60);
  assert.deepEqual(f.sent.messages.at(-1), { tick: 8, text: "...and successfully mine them away." });
  assert.deepEqual(f.sent.animations, [{ tick: 0, id: 625 }, { tick: 8, id: -1 }], "the swing stops with the second line");
  assert.deepEqual(f.sent.locs, [{ tick: 8, id: 29733, x: 1689, y: 9633, z: 2, shape: 10, rotation: 0 }], "the rocks' tile turns to invisible_type8_nonblocking");
  assert.deepEqual(f.sent.sounds, [{ tick: 8, id: 3600, delay: 0 }]);
});

test("the eight ticks come to nothing for a player who walks off, teleports, dies or loses the pickaxe", () => {
  const leaves = {
    "walks off": (player) => { player.getLocation = () => new core.Location(1691, 9637, 2); },
    "teleported away": (player) => { player.getTeleportSerial = () => 1; player.getLocation = () => new core.Location(3213, 3424, 0); },
    "is mid-teleport": (player) => { player.isTeleportingReturn = () => true; },
    "dies": (player) => { player.isDyingReturn = () => true; },
    "loses the pickaxe": (_player, f) => f.losePickaxe(),
  };
  for (const [name, leave] of Object.entries(leaves)) {
    const f = units({ stage: 58 });
    f.player.getTeleportSerial = () => 0;
    f.handlers.Rocks.Mine({ player: f.player, objectId: 54501, definition: { id: 54501 } });
    f.tick(5);
    leave(f.player, f);
    f.tick(5);
    assert.equal(f.stage(), 58, `${name}: the stage stays`);
    assert.deepEqual(f.sent.messages.map(({ text }) => text), ["You swing your pickaxe at the rocks..."], `${name}: no second line`);
    assert.deepEqual(f.sent.locs, [], `${name}: the rocks stay`);
    assert.deepEqual(f.sent.sounds, [], `${name}: no sound`);
    f.tick(5);
    assert.deepEqual(f.sent.plays, [], `${name}: no Nagua scene`);
  }
  // Back on the tile with a pickaxe, the rocks can be mined again.
  const f = units({ stage: 58 });
  const at = f.player.getLocation;
  f.handlers.Rocks.Mine({ player: f.player, objectId: 54501, definition: { id: 54501 } });
  f.player.getLocation = () => new core.Location(1691, 9637, 2);
  f.tick(8);
  f.player.getLocation = at;
  f.handlers.Rocks.Mine({ player: f.player, objectId: 54501, definition: { id: 54501 } });
  f.tick(8);
  assert.equal(f.stage(), 60, "a second try after leaving mines them");
});

test("after the second trial the medical box says the bandages are no longer needed, for both options", () => {
  // RSProx 1695 ticks 3728 (Take-from) and 3729 (Take-many) at stage 38: a box each, no bandages and no amount prompt.
  const f = units({ stage: 38, scene: { name: "tower", bandages: new Map() } });
  const object = new core.GameObject(54378, new core.Location(1645, 3224, 2), 10, 0);
  const prompts = [];
  f.player.setEnteredAmountAction = (action) => prompts.push(action);
  assert.equal(f.handlers["Medical box"]["Take-from"]({ player: f.player, objectId: 54378, object }), true);
  assert.equal(f.handlers["Medical box"]["Take-many"]({ player: f.player, objectId: 54378, object }), true);
  assert.deepEqual(f.sent.boxes.map((box) => box.text), ["You no longer have any need for these bandages.", "You no longer have any need for these bandages."]);
  assert.equal(f.player.items.get(29884) ?? 0, 0);
  assert.deepEqual(prompts, []);
});

// RSProx 1695 tick 57930 (main game) and 1140 tick 177388: the first barrel click without a
// pickaxe plays Itzla's remark, then the take box; a full pack gets the refusal mesbox instead.
test("the pickaxe barrel: Itzla remarks first, then takes; full pack refuses with a mesbox", () => {
  const take = (f) => f.handlers.Barrel["Take-pickaxe"]({ player: f.player, objectId: 54517, definition: { id: 54517 } });
  const f = units({ stage: 58 });
  assert.equal(take(f), true);
  assert.deepEqual(f.sent.boxes, [
    { type: "line", speaker: "Prince Itzla Arkan", text: "How are you with a pickaxe, iknami? I must confess, my own skills with one are rather poor." },
    { type: "message", id: "hod-barrel-take", text: "You take a pickaxe from the barrel.", items: [1265] },
  ]);
  assert.equal(f.player.items.get(1265) ?? 0, 0, "the pickaxe arrives with the box (1695 t4222), not at the click");
  f.emitAction("hod-barrel-take");
  assert.equal(f.player.items.get(1265), 1, "reaching the take box hands it over");
  f.sent.boxes.length = 0;
  assert.equal(take(f), true);
  assert.deepEqual(f.sent.boxes.map((box) => box.text), ["You search the barrel, but find nothing of interest."],
    "holding a pickaxe, no remark repeats");

  const escaped = units({ stage: 58 });
  assert.equal(take(escaped), true);
  escaped.sent.boxes.length = 0;
  assert.equal(take(escaped), true);
  assert.deepEqual(escaped.sent.boxes.map((box) => box.text), [
    "How are you with a pickaxe, iknami? I must confess, my own skills with one are rather poor.",
    "You take a pickaxe from the barrel.",
  ], "Escape on the remark: no pickaxe, and the remark is not lost");
  assert.equal(escaped.player.items.get(1265) ?? 0, 0);

  const full = units({ stage: 58, freeSlots: 0 });
  assert.equal(take(full), true);
  assert.deepEqual(full.sent.boxes.map((box) => box.text), [
    "How are you with a pickaxe, iknami? I must confess, my own skills with one are rather poor.",
    "You don't have enough room to take a pickaxe.",
  ]);
  full.emitAction("hod-barrel-full");
  assert.equal(full.player.items.get(1265) ?? 0, 0, "a full pack takes nothing");
  assert.deepEqual(full.sent.messages, [], "no plain free-space message");
  full.sent.boxes.length = 0;
  assert.equal(take(full), true);
  assert.deepEqual(full.sent.boxes.map((box) => box.text), ["You don't have enough room to take a pickaxe."],
    "the refusal box spends the remark");
});

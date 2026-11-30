// Run after `yarn build`: node --test tests/hopespears-will.test.cjs
// Hopespear's Will (rsprox capture 1702, rev 226; OSRS Wiki reward table): every plugin loaded, a real Player.
// Burying a high priest's bone in Yu'biusk digs, then a tick later thanks that priest, sets its varbit and pays its
// Prayer XP; the fifth bone completes the miniquest (varbit 13619 -> 2) with no scroll. The bone is withheld from a
// priest's drop unless the miniquest is started and the player fought unarmed, and after Land of the Goblins the
// graves open the name menu instead of the quest's sealed-gate line.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let next = 9700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const BONES = [26589, 26590, 26591, 26592, 26593];
const XP = [1250, 2500, 5000, 10000, 20000];
const NAMES = ["Snothead", "Snailfeet", "Mosschin", "Redeyes", "Strongbones"];
const PRIEST_VARBITS = [13620, 13621, 13622, 13623, 13624];
const YUBIUSK = [3571, 4374, 0];

function actor(t, { stage = 1, at = YUBIUSK } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("hopespear" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  p.setAttribute("quest.hopespears_will.stage", stage);
  const messages = [];
  const varbits = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, messages, varbits };
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.sequence?.() ?? core.TaskManager.process?.();
}

function bury(f, itemId) {
  const slot = f.p.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  PM.emitItemAction({
    player: f.p, item: f.p.getInventory().getItems()[slot], itemId, slot,
    interfaceId: core.CacheDefinitions.getComponentId("inventory:items"), option: "Bury", clickType: 1, handled: false,
  });
}

const prayerXp = (p) => p.getSkillManager().getExperience(core.Skill.PRAYER);

test("each bone buried in Yu'biusk thanks its priest and pays its XP; the fifth completes the miniquest", (t) => {
  const f = actor(t);
  BONES.forEach((id, slot) => f.p.getInventory().setItem(slot, new core.Item(id, 1)));
  BONES.forEach((id, index) => {
    const before = prayerXp(f.p);
    bury(f, id);
    assert.equal(f.messages.at(-1), "You dig a hole in the ground...");
    assert.equal(f.p.getInventory().getAmount(id), 1, "the bone stays until the next tick");
    ticks(1);
    assert.ok(f.messages.includes(`You bury the bones and feel a wave of gratitude from the spirit of ${NAMES[index]}.`));
    assert.equal(f.p.getInventory().getAmount(id), 0);
    assert.equal(prayerXp(f.p) - before, XP[index]);
    assert.ok(f.varbits.some(([varbit, value]) => varbit === PRIEST_VARBITS[index] && value === 1));
  });
  assert.equal(f.p.getAttribute("quest.hopespears_will.stage"), 2);
  assert.ok(f.varbits.some(([varbit, value]) => varbit === 13619 && value === 2));
  assert.ok(!f.messages.some((m) => /completed a quest/.test(m)), "no completion chat line");
});

test("a bone outside Yu'biusk is not buried", (t) => {
  const f = actor(t, { at: [3742, 4385, 0] });
  f.p.getInventory().setItem(0, new core.Item(BONES[0], 1));
  const before = prayerXp(f.p);
  bury(f, BONES[0]);
  ticks(2);
  assert.equal(f.p.getInventory().getAmount(BONES[0]), 1);
  assert.equal(prayerXp(f.p), before);
});

function dropContext(f, index) {
  const context = { handledItemIds: new Set() };
  PM.emitCustomEvent("npc-drops:context", { player: f.p, npcId: 11269 + index, context });
  assert.ok(context.handledItemIds.has(core.ItemIdentifiers.BONES), "plain bones never drop (rsprox 1702)");
  return context.handledItemIds.has(BONES[index]);
}

test("the bone drops only during the miniquest, for an unarmed player who hasn't buried it", (t) => {
  assert.equal(dropContext(actor(t, { stage: 1 }), 0), false, "started, unarmed: the bone drops");
  assert.equal(dropContext(actor(t, { stage: 0 }), 0), true, "not started: withheld");
  const armed = actor(t, { stage: 1 });
  armed.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ABYSSAL_WHIP, 1));
  assert.equal(dropContext(armed, 0), true, "armed: withheld");
  const remembered = actor(t, { stage: 1 });
  const spell = core.CombatSpells.WIND_STRIKE.getSpell();
  remembered.p.getCombat().setAutocastSpell(spell);
  assert.equal(dropContext(remembered, 0), false, "a default spell remembered without a staff isn't a spell");
  const recoil = actor(t, { stage: 1 });
  recoil.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL, 1));
  assert.equal(dropContext(recoil, 0), true, "ring of recoil: withheld");
  const ham = actor(t, { stage: 1 });
  ham.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.HAM_JOINT, 1));
  assert.equal(dropContext(ham, 0), true, "stat-less Ham joint: withheld (Wiki)");
  const legs = actor(t, { stage: 1 });
  legs.p.getEquipment().setItem(core.Equipment.LEG_SLOT, new core.Item(core.ItemIdentifiers.MORYTANIA_LEGS_2, 1));
  assert.equal(dropContext(legs, 0), true, "Morytania legs cannot be worn (Wiki)");
  const ritual = actor(t, { stage: 1 });
  ritual.p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.GHOSTSPEAK_AMULET, 1));
  ritual.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_SHADOWS, 1));
  assert.equal(dropContext(ritual, 0), false, "ghostspeak amulet + ring of shadows (stat bonuses): the bone drops");
  const done = actor(t, { stage: 1 });
  done.p.setAttribute("quest.hopespears_will.buried", 1);
  assert.equal(dropContext(done, 0), true, "already buried: withheld");
});

test("a summoned priest goes when its owner logs out", (t) => {
  const f = actor(t, { at: [3740, 4385, 0] }); // the tile Snothead's grave steps its caller back to
  f.p.setAttribute("quest.land_of_the_goblins.stage", 56);
  const event = {
    player: f.p, objectId: 43122, clickType: 1, location: { x: 3738, y: 4385, z: 0 },
    object: { getId: () => 43122, getLocation: () => new core.Location(3738, 4385, 0) },
    definition: core.ObjectDefinition.forId(43122), handled: false,
  };
  PM.emitObjectInteraction(event);
  ticks(6);
  f.p.getDialogueManager().handleOption(1); // the chat menu answers 1-based, as the live packet does: "Snothead."
  const npcs = () => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === 11269 && npc.getOwner?.() === f.p);
  for (let i = 0; i < 4 && npcs().length === 0 && f.p.getDialogueManager().isActive(); i++) {
    f.p.getDialogueManager().advance();
    ticks(1);
  }
  assert.equal(npcs().length, 1, "the priest rose");
  const priest = npcs()[0];
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  ticks(1);
  const queue = core.World.getRemoveNPCQueue?.() ?? [];
  assert.ok(!npcs().includes(priest) || queue.includes(priest), "removed on logout");
});

test("after Land of the Goblins a grave opens the five-name menu", (t) => {
  const f = actor(t, { at: [3740, 4385, 0] });
  f.p.setAttribute("quest.land_of_the_goblins.stage", 56);
  const event = {
    player: f.p, objectId: 43122, clickType: 1, location: { x: 3738, y: 4385, z: 0 },
    object: { getId: () => 43122, getLocation: () => new core.Location(3738, 4385, 0) },
    definition: core.ObjectDefinition.forId(43122), handled: false,
  };
  PM.emitObjectInteraction(event);
  assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null, "the caller steps back first");
  ticks(6);
  assert.ok(!f.messages.includes("The crypt gate is sealed."));
  const current = f.p.getDialogueManager().getCurrent();
  assert.ok(current, "a dialogue is open");
  assert.equal(current.constructor.name, "OptionDialogue");
});

// The high priests' fights (captures 1702 and 1694) and the Wiki's rules around them.
const CRYPT = [3740, 4385, 0];
const START_LINE = "You must defeat high priests without using any weapons, armour or spells.";

/** A priest beside the player, as a grave raises one. */
function priest(t, f, id, [x, y] = [3739, 4385]) {
  const npc = PM.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: f.p, ownerOnly: true });
  t.after(() => PM.removeNpc(npc));
  return npc;
}

/** One attack, with every random choice forced by `roll`. */
function attack(t, npc, target, roll) {
  const animations = [];
  const animate = t.mock.method(npc, "performAnimation", (animation) => animations.push(animation.getId()));
  const random = t.mock.method(Math, "random", () => roll);
  const method = core.CombatFactory.getMethod(npc);
  method.start(npc, target);
  const hits = method.hits(npc, target);
  random.mock.restore();
  animate.mock.restore();
  return { method, animations, hits };
}

const skoblins = (p) => [...core.World.getNpcs()]
  .filter((npc) => npc?.getId?.() === 11268 && npc.getOwner?.() === p);

test("each priest attacks as captured: claw, bone shard, bolt", (t) => {
  const f = actor(t, { at: CRYPT });
  const claw = attack(t, priest(t, f, 11269), f.p, 0.99);
  assert.deepEqual(claw.animations, [9300]);
  assert.equal(claw.method.type(), core.CombatType.MELEE);
  assert.equal(claw.method.playsOwnAttackSound(), true);

  const shard = attack(t, priest(t, f, 11270), f.p, 0.99);
  assert.deepEqual(shard.animations, [9299]);
  assert.equal(shard.method.type(), core.CombatType.RANGED);
  assert.equal(shard.hits.length, 1);

  const bolt = attack(t, priest(t, f, 11271), f.p, 0.99);
  assert.deepEqual(bolt.animations, [9306]);
  assert.equal(bolt.method.type(), core.CombatType.MAGIC);
  assert.equal(bolt.hits.length, 1);
});

test("a priest out of claw's reach doesn't claw", (t) => {
  const f = actor(t, { at: [3743, 4385, 0] });
  assert.deepEqual(attack(t, priest(t, f, 11270), f.p, 0.2).animations, [9299]);
});

test("Redeyes' curse lowers Attack, Strength and Defence by 1 + 5% of the current level", (t) => {
  const f = actor(t, { at: CRYPT });
  const skills = f.p.getSkillManager();
  const melee = [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE];
  for (const skill of melee) {
    skills.setMaxLevels(skill, 99);
    skills.setCurrentLevels(skill, 115);
  }
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const curse = attack(t, priest(t, f, 11272), f.p, 0);
  assert.deepEqual(curse.animations, [9301]);
  assert.deepEqual(curse.hits, []);
  assert.ok(!f.messages.includes("You feel weakened."), "it takes hold a tick later");
  ticks(1);
  assert.ok(f.messages.includes("You feel weakened."));
  for (const skill of melee) assert.equal(skills.getCurrentLevel(skill), 109);
});

test("Strongbones keeps no more than four skoblins, and they die with him", (t) => {
  const f = actor(t, { at: [3742, 4391, 0] });
  const strongbones = priest(t, f, 11273, [3742, 4392]);
  for (let i = 0; i < 4; i++) assert.deepEqual(attack(t, strongbones, f.p, 0).animations, [9304]);
  assert.equal(skoblins(f.p).length, 4);
  assert.notDeepEqual(attack(t, strongbones, f.p, 0).animations, [9304], "four are up: no fifth");
  const raised = skoblins(f.p);
  assert.equal(raised.length, 4);
  assert.ok(raised.every((npc) => npc.getArea()?.isMulti()), "in multi-combat as they rise");
  PM.emitNpcBeforeDeath({ npc: strongbones, preventDeath: false });
  assert.ok(raised.every((npc) => npc.isDyingFunction()), "the skoblins fall with him");
});

test("skoblins go when their player logs out", (t) => {
  const f = actor(t, { at: [3742, 4391, 0] });
  attack(t, priest(t, f, 11273, [3742, 4392]), f.p, 0);
  const raised = skoblins(f.p);
  assert.equal(raised.length, 1);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  const queue = core.World.getRemoveNPCQueue();
  assert.ok(raised.every((npc) => queue.includes(npc) || !npc.isRegistered()));
});

test("the crypt is multi-combat, so the skoblins fight beside Strongbones", () => {
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const inCrypt = AreaManager.get(new core.Location(3742, 4391, 0));
  assert.equal(inCrypt?.getName(), "Goblin Temple crypt");
  assert.equal(inCrypt.isMulti(), true);
});

test("Hopespear's request starts the miniquest only for a player who meets the requirements", (t) => {
  const say = (p) => PM.emitCustomEvent("npc-dialogue:line", { player: p, npcId: 11391, step: { npc: START_LINE }, text: START_LINE });
  const unready = actor(t, { stage: 0 });
  say(unready.p);
  assert.equal(unready.p.getAttribute("quest.hopespears_will.stage"), 0);
  assert.ok(unready.messages.includes("You do not meet all of the requirements to start Hopespear's Will."));

  const ready = actor(t, { stage: 0 });
  ready.p.getSkillManager().setMaxLevels(core.Skill.PRAYER, 50);
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, payload) {
    if (name === "quest:is-complete") payload.complete = true;
    else emit.call(this, name, payload);
  });
  say(ready.p);
  assert.equal(ready.p.getAttribute("quest.hopespears_will.stage"), 1);
});

/** Snothead, raised through the real name menu of the first grave. */
function raiseFromGrave(t, f) {
  f.p.setAttribute("quest.land_of_the_goblins.stage", 56);
  PM.emitObjectInteraction({
    player: f.p, objectId: 43122, clickType: 1, location: { x: 3738, y: 4385, z: 0 },
    object: { getId: () => 43122, getLocation: () => new core.Location(3738, 4385, 0) },
    definition: core.ObjectDefinition.forId(43122), handled: false,
  });
  ticks(6);
  f.p.getDialogueManager().handleOption(1);
  const mine = () => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === 11269 && npc.getOwner?.() === f.p);
  for (let i = 0; i < 4 && !mine() && f.p.getDialogueManager().isActive(); i++) {
    f.p.getDialogueManager().advance();
    ticks(1);
  }
  const npc = mine();
  assert.ok(npc, "the priest rose");
  t.after(() => PM.removeNpc(npc));
  return npc;
}

test("a priest rises already after its caller, and waits before its first attack", (t) => {
  const f = actor(t, { at: CRYPT });
  const npc = raiseFromGrave(t, f);
  assert.equal(npc.getCombat().getTarget(), f.p);
  assert.equal(npc.getCombat().getAttackDelay(), 10, "the captured ten ticks");
});

test("a new priest's death despawns the bones the last one left", (t) => {
  const f = actor(t, { at: CRYPT });
  const { ItemOnGroundManager } = core;
  const tile = new core.Location(3740, 4386, 0);
  const bone = ItemOnGroundManager.registerLocation(f.p, new core.Item(BONES[1], 1), tile);
  const other = ItemOnGroundManager.registerLocation(f.p, new core.Item(core.ItemIdentifiers.BONES, 1), tile);
  t.after(() => ItemOnGroundManager.deregister(other));
  const npc = raiseFromGrave(t, f);
  PM.emitNpcBeforeDeath({ npc, preventDeath: false });
  assert.ok(bone.isPendingRemoval(), "the old priest's bone goes");
  assert.ok(!other.isPendingRemoval(), "other drops stay");
});

test("dying to a priest loses the carried bones; dying elsewhere doesn't", (t) => {
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  /** Everything the death still accounts for: kept, handed to a grave or left on the floor. */
  const die = (f) => {
    f.p.getInventory().setItem(0, new core.Item(BONES[1], 1));
    const seen = [];
    const grave = PM.emitPlayerDeathDrops;
    const spy = t.mock.method(PM, "emitPlayerDeathDrops", function (event) {
      seen.push(...event.items, ...event.untradeables);
      event.items.length = 0;
      event.untradeables.length = 0;
    });
    seen.push(...PlayerDeathTask.dropItems(f.p, null, f.p.getLocation()));
    spy.mock.restore();
    assert.equal(PM.emitPlayerDeathDrops, grave);
    assert.equal(f.p.getInventory().getAmount(BONES[1]), 0, "the inventory is emptied");
    return seen.some((item) => item.getId() === BONES[1]);
  };
  assert.equal(die(actor(t, { at: CRYPT })), true, "away from a fight the death still has the bone");
  const fighting = actor(t, { at: CRYPT });
  raiseFromGrave(t, fighting);
  assert.equal(die(fighting), false, "dying to the priest loses it");
});

test("a spell or an armed swing at any point in the fight keeps the bone from dropping", (t) => {
  const attackWith = (f, npc, type) => PM.emitCustomEvent("combat:attack-started",
    { attacker: f.p, target: npc, method: { type: () => type } });
  const dropped = (f, npc) => {
    const context = { handledItemIds: new Set() };
    PM.emitCustomEvent("npc-drops:context", { player: f.p, npc, npcId: npc.getId(), context });
    return !context.handledItemIds.has(BONES[0]);
  };
  const punched = actor(t, { at: CRYPT });
  const first = priest(t, punched, 11269);
  attackWith(punched, first, core.CombatType.MELEE);
  assert.equal(dropped(punched, first), true, "bare hands");
  const caster = actor(t, { at: CRYPT });
  const second = priest(t, caster, 11269);
  attackWith(caster, second, core.CombatType.MAGIC);
  attackWith(caster, second, core.CombatType.MELEE);
  assert.equal(dropped(caster, second), false, "a spell, then bare hands");
  const swapped = actor(t, { at: CRYPT });
  const third = priest(t, swapped, 11269);
  swapped.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ABYSSAL_WHIP, 1));
  attackWith(swapped, third, core.CombatType.MELEE);
  swapped.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  assert.equal(dropped(swapped, third), false, "unequipped before the kill");
});

test("a bone buried outside Yu'biusk says where to bury it", (t) => {
  const f = actor(t, { at: CRYPT });
  f.p.getInventory().setItem(0, new core.Item(BONES[0], 1));
  bury(f, BONES[0]);
  assert.equal(f.messages.at(-1), "You should go to Yu'biusk before you bury this bone.");
});

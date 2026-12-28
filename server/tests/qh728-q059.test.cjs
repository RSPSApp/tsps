const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CombatSpells } = require('../dist/game/content/combat/magic/CombatSpells');
const runtime = require('../plugins/quests/QuestRuntime');

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
});

// Horror from the Deep regression checks for issue 728.
//
// The wire contract: cache quest DB row 74 (completion 10) and script 4024 case
// 74 read varbit 34, which is bits 0-10 of varp 351 ("deephorror"). The plugin
// must write the varbit, not the whole varp, so the sibling key/bridge bits
// (varbits 35-38) survive.
//
// Fixtures set stage and inventory only where the check is explicitly a handler
// contract; no fixture sets the expected postcondition or calls plugin helpers.

function setup({ barcrawl = true } = {}) {
  const hooks = {
    custom: new Map(), variants: [], conditions: [], login: [], logout: [], npcDeaths: [],
    objects: [], itemOnObject: [], npcs: [], process: [],
  };
  const spawned = [];
  const skills = new Map();
  const attrs = new Map();
  const inventory = new Map();
  const varbits = new Map();
  const configs = new Map();
  const varps = new Map();
  const messages = [];
  /** Every packet-sender call the fixture does not model itself, in order: [name, ...args]. */
  const calls = [];
  const queue = { blocked: false, reset() { return queue; }, setBlockMovement(value) { queue.blocked = value; return queue; } };
  const life = { hitpoints: 99, registered: true };
  const tasks = [];
  const taskManager = {
    submit(task) { task.setRunning(true); tasks.push(task); },
    cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
  };
  let free = 28;
  let location = { x: 2500, y: 3640, z: 0 };

  const inventoryApi = {
    getAmount: (id) => inventory.get(id) ?? 0,
    getFreeSlots: () => free,
    isFull: () => free === 0,
    deleteNumber(id, count) {
      inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - count));
    },
    adds(id, count) {
      if (free === 0 && !(inventory.get(id) > 0)) return inventoryApi;
      inventory.set(id, (inventory.get(id) ?? 0) + count);
      return true;
    },
    forceAdd(player, item) {
      const id = item.getId?.() ?? item.id;
      inventory.set(id, (inventory.get(id) ?? 0) + 1);
      return true;
    },
  };

  const sender = new Proxy({
    sendVarbit(id, value) {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      const mask = (2 ** (endBit - startBit + 1) - 1) << startBit;
      varps.set(baseVar, ((varps.get(baseVar) ?? 0) & ~mask) | ((value << startBit) & mask));
      varbits.set(id, value); return sender;
    },
    sendConfig(id, value) { configs.set(id, value); return sender; },
    getVarbit: (id) => varbits.get(id) ?? 0,
    getVarp: (id) => varps.get(id) ?? 0,
  }, { get(target, key) { return target[key] ?? ((...args) => { calls.push([key, ...args]); return sender; }); } });

  const player = {
    getUsername: () => 'qh728-q059',
    getAttribute: (key) => attrs.get(key),
    setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender,
    sendMessage(message) { messages.push(message); },
    dialogues: [],
    getDialogueManager() { return { startDialogues: (chain) => player.dialogues.push(chain), isActive: () => false }; },
    getInventory: () => inventoryApi,
    getEquipment: () => ({ getItems: () => [], getAmount: () => 0 }),
    getBanks: () => [],
    getSkillManager: () => ({
      getMaxLevel: (skill) => skills.get(skill) ?? 99,
      addExperiences(skill, amount) {
        skills.set(skill, (skills.get(skill) ?? 0) + amount);
      },
    }),
    getLocation: () => ({ getX: () => location.x, getY: () => location.y, getZ: () => location.z }),
    moveTo(value) { location = { x: value.getX(), y: value.getY(), z: value.getZ() }; },
    getPrivateArea: () => null,
    getMovementQueue: () => queue,
    getHitpoints: () => life.hitpoints,
    isRegistered: () => life.registered,
    isPlayer: () => true,
  };

  const core = {
    ...PluginManager.getCoreApi(),
    TaskManager: taskManager,
    // ItemDefinition isn't usable without a full cache init; the wall dispatch
    // only asks for the item's name, so name the two fixture weapons directly.
    ItemDefinition: {
      forId: (id) => ({ getName: () => ({ 1277: 'Bronze sword', 882: 'Bronze arrow' }[id] ?? '') }),
    },
    World: { getNpcsNear: () => [] },
  };

  const api = new Proxy({
    core,
    persistAttribute() {},
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onNpcInteraction(fn) { hooks.npcs.push(fn); },
    onObjectInteraction(fn) { hooks.objects.push(fn); },
    onItemOnObject(fn) { hooks.itemOnObject.push(fn); },
    onNpcDeath(fn) { hooks.npcDeaths.push(fn); },
    onNpcImmune: PluginManager.createApi('qh728-q059').onNpcImmune, // for real: hit() asks PluginManager, as combat does
    onPlayerProcess(fn) { hooks.process.push(fn); },
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onPlayerLogout(fn) { hooks.logout.push(fn); },
    onPlayerDeath() {},
    onCustomEvent(name, fn) {
      const list = hooks.custom.get(name) ?? [];
      list.push(fn);
      hooks.custom.set(name, list);
    },
    emitCustomEvent(name, event) {
      for (const fn of hooks.custom.get(name) ?? []) fn(event);
    },
    spawnNpc(def) {
      const npc = {
        def,
        getId: () => def.id,
        getOwner: () => def.owner,
        getLocation() { const [x, y, z] = this.movedTo ?? [def.x, def.y, def.z]; return new core.Location(x, y, z); },
        setNpcTransformationId(id) { this.transformationId = id; },
        moveTo(at) { this.movedTo = [at.getX(), at.getY(), at.getZ()]; },
        forceChat(text) { (this.overheads ??= []).push(text); },
        setFlag(flag) { (this.flags ??= new Set()).add(flag); },
        removeFlag(flag) { this.flags?.delete(flag); },
        setVisible(value) { this.visible = value; },
        getSize: () => 1,
        isRegistered: () => true,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) { npc.removed = true; },
    getItemOnGroundManager: () => ({ ownedBy: () => [] }),
  }, { get(target, key) { return target[key] ?? (() => {}); } });

  hooks.custom.set('quest:is-complete', [(request) => {
    if (request?.name === "Alfred Grimhand's Barcrawl") request.complete = barcrawl;
  }]);
  require('../plugins/quests/quests/HorrorFromTheDeep.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);

  const emit = (name, event) => {
    const payload = event.player ? event : { player, ...event };
    api.emitCustomEvent(name, payload);
    return payload;
  };
  return {
    core, quest, player, sender, attrs, inventory, skills, varbits, configs, varps, messages, hooks, spawned, emit,
    calls, queue, life,
    setFree(value) { free = value; },
    setLocation(x, y, z = 0) { location = { x, y, z }; },
    position() { return [location.x, location.y, location.z]; },
    variant(npcId) { return hooks.variants[0]({ player, npcId }); },
    condition(npcId, text) { return hooks.conditions[0]({ player, npcId, text }); },
    object(objectId, x = 2515, y = 3627) {
      const event = { player, objectId, location: new core.Location(x, y, 0), handled: false };
      hooks.objects[0](event);
      return event;
    },
    itemOnObject(objectId, itemId) {
      hooks.itemOnObject[0]({ player, objectId, itemId });
    },
    process() { for (const task of tasks) if (task.isRunning()) task.tick(); },
    tasks,
    /** What a hit of `damage` does to the NPC: nothing while it is immune, as PendingHit rolls it. */
    hit(npc, attacker, combatType, spellId, damage = 12) {
      const hit = { getSpell: () => spellId === undefined ? null : { spellId: () => spellId } };
      return PluginManager.isNpcImmune(npc, hit, combatType, attacker) ? 0 : damage;
    },
    action(npcId, stepId) { emit('npc-dialogue:action', { npcId, stepId }); },
    /** Jossik's last line: the camera moves, and she rises a tick later (rsprox.com bddf4815 ticks 2157-2158). */
    summonMother() { this.action(core.NpcIdentifiers.JOSSIK_2, 'yh8sGI'); this.process(); },
    death(npcId) { hooks.npcDeaths[0]({ killer: player, npcId, npc: spawned.at(-1) }); },
    deathContent(npc, npcId, killer = player) { hooks.npcDeaths[0]({ killer, npcId, npc }); },
  };
}

test('q059 cache contract: varbit 34 is the wire, not whole varp 351', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;

  h.quest.setStage(h.player, 5);
  assert.equal(h.varbits.get(34), 5, 'setStage writes varbit 34');
  assert.equal(h.configs.has(351), false, 'setStage must not write whole varp 351');

  // Existing durable saves keep their stage and replay through varbit 34 on login.
  h.attrs.set('quest.horror_from_the_deep.stage', 5);
  h.varbits.clear();
  h.configs.clear();
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.quest.getStage(h.player), 5);
  assert.equal(h.varbits.get(34), 5, 'login replays the saved stage as varbit 34');
  assert.equal(h.configs.has(351), false, 'login must not clobber sibling bits 11-14');

  // The canonical completion is at or above the cache threshold (10).
  h.quest.complete(h.player);
  assert.equal(h.quest.getStage(h.player), 10);
  // A completed account's login sends horrordoor (35) as 1 (rsprox_transcripts/224/01512.txt),
  // so completion, played through or not, opens the strange wall (#3851).
  assert.equal(h.varbits.get(35), 1, 'completion opens the strange wall');
  assert.ok(h.varbits.get(34) >= 10);
  assert.equal(h.inventory.get(I.RUSTY_CASKET), 1, 'completion hands over the casket');
});

test('q059 does not claim unrelated Iron Ladders globally', () => {
  const h = setup();
  const O = h.core.ObjectIdentifiers;
  const unrelated = h.object(O.IRON_LADDER, 3200, 3200);
  assert.equal(unrelated.handled, false);
  assert.deepEqual(h.messages, [], 'an unrelated Iron Ladder should not show quest text');

  h.quest.setStage(h.player, 2);
  const request = {
    player: h.player,
    object: {
      getId: () => O.IRON_LADDER,
      getLocation: () => new h.core.Location(2508, 3644, 0),
    },
    handled: false,
  };
  h.emit('ladders:climb', request);
  assert.equal(request.handled, true, 'the actual lighthouse ladder remains quest-gated');
  assert.match(h.messages.at(-1), /must fix the lighthouse/i);
});

test('q059 mandatory handler route: start gate, bridge, key, door, light, wall, bosses', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;
  const SKILL = h.core.Skill;

  // Fresh stage 0: Wiki {{Questreqstart|no}} for 35 Agility (boostable, needed at the Barbarian Outpost pipe).
  h.skills.set(SKILL.AGILITY, 1);
  const lowAgility = setup();
  lowAgility.skills.set(SKILL.AGILITY, 1);
  const started = lowAgility.emit('npc-dialogue:hook', {
    npcId: N.LARRISSA, hook: 'quest:horror-from-the-deep:start',
  });
  assert.notEqual(started.end, true, 'a low Agility level does not stop the transcript');
  assert.equal(lowAgility.quest.getStage(lowAgility.player), 1, 'a start below 35 Agility works');
  assert.ok(!lowAgility.messages.some((text) => /Agility level of at least 35/.test(text)));

  h.skills.set(SKILL.AGILITY, 35);
  const noBarcrawl = setup({ barcrawl: false });
  noBarcrawl.skills.set(SKILL.AGILITY, 35);
  const missingBarcrawl = noBarcrawl.emit('npc-dialogue:hook', {
    npcId: N.LARRISSA, hook: 'quest:horror-from-the-deep:start',
  });
  assert.equal(missingBarcrawl.end, true, 'missing Barcrawl stops the transcript');
  assert.equal(noBarcrawl.quest.getStage(noBarcrawl.player), 0, 'missing Barcrawl stays at stage 0');
  assert.ok(noBarcrawl.messages.some((text) => /Alfred Grimhand's Barcrawl/.test(text)));

  h.emit('npc-dialogue:hook', {
    npcId: N.LARRISSA, hook: 'quest:horror-from-the-deep:start',
  });
  assert.equal(h.quest.getStage(h.player), 1);

  // Two bridge halves: one plank + 30 steel nails + a hammer each.
  h.inventory.set(I.PLANK, 2);
  h.inventory.set(I.STEEL_NAILS, 60);
  h.inventory.set(I.HAMMER, 1);
  h.itemOnObject(4615, I.PLANK);
  assert.equal(h.inventory.get(I.PLANK), 1);
  assert.equal(h.inventory.get(I.STEEL_NAILS), 30);
  h.itemOnObject(4616, I.PLANK);
  assert.equal(h.inventory.get(I.PLANK), 0);
  assert.equal(h.inventory.get(I.STEEL_NAILS), 0);
  assert.equal(h.inventory.get(I.HAMMER), 1, 'hammer is not consumed');

  // Gunnjorn's hand-out, then unlock and enter the lighthouse.
  assert.equal(h.variant(N.GUNNJORN), 'getting-the-key');
  h.action(N.GUNNJORN, 'Wh6Z8x');
  assert.equal(h.inventory.get(I.LIGHTHOUSE_KEY), 1);
  h.setLocation(2509, 3635);
  h.object(4577, 2509, 3636);
  assert.ok(h.messages.includes('You unlock the Lighthouse front door.'));
  assert.equal(h.inventory.get(I.LIGHTHOUSE_KEY), 0, 'the key is used up (rsprox.com 1a591ab3 tick 907)');
  assert.equal(h.quest.getStage(h.player), 2, 'with the bridge fixed, stage 2 comes with it');
  h.object(4577, 2509, 3636);
  assert.equal(h.quest.getStage(h.player), 2);
  // Into the lighthouse copy: its matching tile outside its doorway, then through it a tick later.
  assert.deepEqual(h.position(), [2445, 4595, 0]);
  h.process();
  assert.deepEqual(h.position(), [2445, 4596, 0]);

  // Larrissa inside: stage 3 as her talk opens.
  assert.equal(h.variant(N.LARRISSA_2), 'talking-to-larrissa-inside-the-lighthouse');
  h.emit('npc-dialogue:line', { npcId: N.LARRISSA_2, text: 'This is terrible...' });
  assert.equal(h.quest.getStage(h.player), 3);
  assert.equal(h.variant(N.LARRISSA_2), 'talking-to-larrissa-inside-the-lighthouse-talking-to-larrissa-again');

  // Lighting mechanism (2443,4599,2 in the copy): tar, tinderbox, molten glass.
  h.setLocation(2447, 4600, 2);
  h.inventory.set(I.SWAMP_TAR, 1);
  h.inventory.set(I.MOLTEN_GLASS, 1);
  h.inventory.set(I.TINDERBOX, 1);
  h.itemOnObject(4588, I.SWAMP_TAR);
  h.itemOnObject(4588, I.TINDERBOX);
  h.itemOnObject(4588, I.MOLTEN_GLASS);
  assert.equal(h.quest.getStage(h.player), 4);
  assert.ok(h.messages.includes('You light the torch with your tinderbox.'));
  assert.ok(h.messages.includes('You use the molten glass to repair the lens.'));
  assert.deepEqual(h.position(), [2511, 3640, 2], 'the repair leaves the player on the real top floor');
  assert.equal(h.inventory.get(I.SWAMP_TAR), 0);
  assert.equal(h.inventory.get(I.MOLTEN_GLASS), 0);
  assert.equal(h.inventory.get(I.TINDERBOX), 1, 'tinderbox is not consumed');

  // Strange wall (cave copy, y 4627): four runes, an arrow and a sword, each consumed once on Yes.
  h.setLocation(2516, 4626);
  h.object(4545, 2516, 4627);
  assert.ok(h.messages.includes('You cannot see any way to move this part of the wall...'));
  for (const id of [I.AIR_RUNE, I.WATER_RUNE, I.EARTH_RUNE, I.FIRE_RUNE, 882, 1277]) {
    h.inventory.set(id, 1);
    h.itemOnObject(4544, id);
    const asked = JSON.stringify([...(h.player.dialogues.at(-1)?.getDialogues?.().values() ?? [])]);
    assert.ok(asked.includes("I don't think I'll get that back if I put it in there."), 'the player says so first');
    assert.equal(h.inventory.get(id), 1, 'nothing is taken before Yes');
    h.action(N.JOSSIK_2, 'quest:horror-from-the-deep:place-in-wall');
    assert.equal(h.inventory.get(id), 0, `wall consumes ${id}`);
  }
  assert.ok(h.messages.includes('You place an air rune into the slot in the wall.'));
  assert.ok(h.messages.includes('You place a sword into the slot in the wall.'));
  assert.ok(h.messages.includes('You hear the sound of something moving within the wall.'));
  h.object(4545, 2516, 4627);
  assert.deepEqual(h.position(), [2516, 4627, 0], 'the far right door opens from the south');
  h.object(4545, 2516, 4627);
  assert.ok(h.messages.includes('This door cannot be opened from this side.'));
  h.object(4546, 2513, 4627);
  assert.deepEqual(h.position(), [2513, 4626, 0], 'the far left door opens from the north');

  // Jossik's two spawn actions, then the dagannoth deaths.
  // Capture ticks 922-930: the player stood on 2517,4633.
  h.setLocation(2517, 4633);
  h.action(N.JOSSIK_2, 'fhKQH9');
  const junior = h.spawned.at(-1);
  assert.equal(junior.getId(), 979);
  assert.equal(junior.transformationId, 976, 'it appears as horror_dagannoth_jr1');
  // #7645: one of the four recorded tiles (local 1002632 and 1003149, 1002955, 1003193, rsprox.com bddf4815).
  assert.ok(['2509,4637', '2506,4643', '2507,4646', '2508,4636'].includes(`${junior.def.x},${junior.def.y}`), `it rises on ${junior.def.x},${junior.def.y}`);
  const forms = [];
  for (let tick = 0; tick < 8; tick++) {
    h.process();
    forms.push(junior.transformationId);
  }
  assert.deepEqual(forms, [976, 977, 977, 978, 978, 979, 979, 979], 'jr2 at 2 ticks, jr3 at 4, jr4 at 6');
  const [lx, ly] = junior.movedTo;
  assert.ok(Math.max(Math.abs(lx - 2517), Math.abs(ly - 4633)) >= 2 && Math.max(Math.abs(lx - 2517), Math.abs(ly - 4633)) <= 4,
    `it lands 2-4 tiles from the player (recorded 2518,4636 and 2513,4634), on ${junior.movedTo}`);
  h.deathContent({ getOwner: () => h.player }, 979);
  assert.equal(h.quest.getStage(h.player), 4, 'an untracked same-ID junior cannot advance the quest');
  h.death(979);
  assert.equal(h.quest.getStage(h.player), 5);
  const jossik = JSON.stringify([...(h.player.dialogues.at(-1)?.getDialogues?.().values() ?? [])]);
  assert.ok(jossik.includes("Okay, now that the creature's dead we can get you out of here."), 'Jossik\'s talk opens');
  assert.ok(!jossik.includes("NO! No, you can't leave me now!"), 'from the player\'s line');
  h.summonMother();
  const mother = h.spawned.at(-1);
  assert.equal(mother.getId(), 983, 'tick 1584: she is spawned with the scene');
  // #7645: she climbs out of the water in front of the camera, in her emerge forms (980-982), as jr1-jr3.
  assert.notEqual(mother.visible, false, 'she is shown from the start of her scene');
  assert.equal(mother.transformationId, 980, 'as horror_dagganoth_aira');
  assert.deepEqual([mother.def.x, mother.def.y], [2506, 4642], 'where her scene\'s chittering sounds from');
  const motherForms = [];
  for (let tick = 0; tick < 8; tick++) {
    assert.equal(mother.movedTo, undefined, 'she stays in the water until she lands');
    h.process();
    motherForms.push(mother.transformationId);
  }
  assert.deepEqual(motherForms, [980, 981, 981, 982, 982, 983, 983, 983], 'airb at 2 ticks, airc at 4, the white form at 6');
  // Capture tick 1592 and rsprox.com bddf4815 tick 2166.
  assert.ok(['2517,4653,0', '2516,4643,0'].includes(mother.movedTo.join()), `she lands 8 ticks in, on ${mother.movedTo}`);
  assert.equal(mother.transformationId, 983, 'white');
  assert.ok(mother.flags?.has('combat:keep-target'), 'she hunts her owner across the cave');
  h.deathContent({ getOwner: () => h.player }, 983);
  assert.equal(h.quest.getStage(h.player), 5, 'an untracked base-ID mother cannot complete the quest');
  h.death(983);
  assert.equal(h.quest.getStage(h.player), 10);
  // Wiki: 4,662.5 XP each.
  for (const skill of [SKILL.STRENGTH, SKILL.RANGED, SKILL.MAGIC]) assert.equal(h.skills.get(skill), 4662.5);
  // Transcript: "(The player is teleported to outside the strange wall.)"; capture tick 2396: 2515,10001.
  assert.deepEqual(h.position(), [2515, 10001, 0]);
  const said = JSON.stringify([...(h.player.dialogues.at(-1)?.getDialogues?.().values() ?? [])]);
  // The talk outside the wall waits for the completion scroll (quest-completion-endings.test.cjs plays it).
  assert.ok(!said.includes("Okay, it's dead! Let's get out of here!"), 'not over the scroll: ' + said.slice(0, 200));
  for (const id of [35,36,37,38,40,41,42,43,44,45,46,47,48]) assert.equal(h.varbits.get(id), 1, `earned helper flag ${id}`);
  assert.ok(h.varbits.get(34) >= 10);
});

test('q059 post-quest casket exchange and recovery branches', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;

  h.quest.setStage(h.player, 10);
  h.inventory.set(I.RUSTY_CASKET, 1);
  assert.equal(h.variant(N.JOSSIK), 'initial-dialogue-after-horror-from-the-deep');
  assert.equal(h.variant(N.JOSSIK_2), 'initial-dialogue-after-horror-from-the-deep');
  assert.equal(h.condition(N.JOSSIK, 'If the player has the rusty casket:'), true);
  assert.equal(h.condition(N.JOSSIK, 'If the player does not have the rusty casket:'), false);

  h.action(N.JOSSIK, 'wZLOyL'); // Saradomin
  assert.equal(h.inventory.get(I.RUSTY_CASKET), 0, 'the casket is handed over');
  assert.equal(h.inventory.get(I.DAMAGED_BOOK), 1);
  assert.equal(h.variant(N.JOSSIK), 'subsequent-dialogue', 'after the exchange Jossik uses his default shop page');

  // Second claim is refused, so the reward is once-only.
  h.action(N.JOSSIK, 'UDtF8K');
  assert.equal(h.inventory.get(I.DAMAGED_BOOK_2) ?? 0, 0);
});

test('q059 lost-casket recovery offers the book once without consuming one', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;

  h.quest.setStage(h.player, 10);
  assert.equal(h.condition(N.JOSSIK, 'If the player has the rusty casket:'), false);
  assert.equal(h.condition(N.JOSSIK, 'If the player does not have the rusty casket:'), true);
  assert.equal(h.condition(N.JOSSIK, 'If the player dropped it after obtaining it:'), true);
  assert.equal(h.condition(N.JOSSIK, 'If the player has a full inventory:'), false);

  h.action(N.JOSSIK, 'frpSFr'); // Guthix
  assert.equal(h.inventory.get(I.DAMAGED_BOOK_3), 1);
  assert.equal(h.variant(N.JOSSIK), 'subsequent-dialogue');

  // With no casket and no free slot the dialogue's full-inventory guard wins.
  const full = setup();
  full.quest.setStage(full.player, 10);
  full.setFree(0);
  assert.equal(full.condition(N.JOSSIK, 'If the player has a full inventory:'), true);
});

test('q059 mother cycles canonical weaknesses and blocks damage from the wrong style', () => {
  const h = setup();
  const N = h.core.NpcIdentifiers;
  const C = h.core.CombatType;
  h.quest.setStage(h.player, 5);
  h.setLocation(2517, 4633);
  h.summonMother();
  // She appears 8 ticks after Jossik's last line; the camera is given back a tick later.
  for (let tick = 0; tick < 9; tick++) h.process();
  const mother = h.spawned.at(-1);
  assert.equal(h.tasks.filter((task) => task.isRunning()).length, 1, 'mother encounter owns one active phase task');

  const phases = [
    { name: 'white', id: N.DAGANNOTH_MOTHER_4, type: C.MAGIC, spells: ['WIND_STRIKE', 'WIND_BOLT', 'WIND_BLAST', 'WIND_WAVE', 'WIND_SURGE'] },
    { name: 'blue', id: N.DAGANNOTH_MOTHER_5, type: C.MAGIC, spells: ['WATER_STRIKE', 'WATER_BOLT', 'WATER_BLAST', 'WATER_WAVE', 'WATER_SURGE'] },
    { name: 'orange', id: N.DAGANNOTH_MOTHER_9, type: C.MELEE },
    { name: 'brown', id: N.DAGANNOTH_MOTHER_7, type: C.MAGIC, spells: ['EARTH_STRIKE', 'EARTH_BOLT', 'EARTH_BLAST', 'EARTH_WAVE', 'EARTH_SURGE'] },
    { name: 'red', id: N.DAGANNOTH_MOTHER_6, type: C.MAGIC, spells: ['FIRE_STRIKE', 'FIRE_BOLT', 'FIRE_BLAST', 'FIRE_WAVE', 'FIRE_SURGE'] },
    { name: 'green', id: N.DAGANNOTH_MOTHER_8, type: C.RANGED },
  ];
  assert.equal(mother.transformationId, N.DAGANNOTH_MOTHER_4, 'cache palette starts on white form 983');
  assert.equal(h.hit(mother, h.player, C.MAGIC, CombatSpells.WIND_BOLT.spellId()), 12, 'canonical air bolt is accepted');
  assert.equal(h.hit(mother, h.player, C.MAGIC, CombatSpells.CURSE.spellId()), 0, 'non-elemental Curse is not misclassified as air');
  for (let index = 0; index < phases.length; index++) {
    const phase = phases[index];
    assert.equal(mother.transformationId, phase.id, `${phase.name} phase uses its cache form`);
    for (const spellName of phase.spells ?? []) {
      assert.equal(h.hit(mother, h.player, phase.type, CombatSpells[spellName].spellId()), 12,
        `${phase.name} phase accepts ${spellName}`);
    }
    if (!phase.spells) assert.equal(h.hit(mother, h.player, phase.type), 12, `${phase.name} phase accepts its weakness`);
    assert.equal(h.hit(mother, h.player, phase.type === C.MELEE ? C.RANGED : C.MELEE), 0, `${phase.name} phase blocks a wrong style`);
    if (index === phases.length - 1) break;
    // Capture ticks 1592-2190: the first change 28 ticks after she appears (the fixture's task list ran her
    // phase task on her arrival tick and the one after, above), then every 30.
    for (let tick = 0; tick < (index === 0 ? 25 : 29); tick++) h.process();
    assert.equal(h.messages.includes(`The Dagannoth changes to ${phases[index + 1].name}...`), false);
    h.process();
    assert.ok(h.messages.includes(`The Dagannoth changes to ${phases[index + 1].name}...`));
    // Tick 1620 on: dagganoth_changes (1617) from her tile, radius 10, on every change.
    assert.deepEqual(h.calls.at(-1), ['sendAreaSound', 1617, ...mother.movedTo, 1, 0, 10]);
    assert.equal(mother.transformationId, phases[index + 1].id, `${phases[index + 1].name} transition changes cache form`);
  }
  // Transcript:Horror_from_the_Deep: each change has its overhead (blue "Krrrrrrk" ... green "Krkrkrkrkrkrkrkr").
  assert.deepEqual(mother.overheads, ['Krrrrrrk', 'Chkhkhkhkhk', 'Krrrrrrssssssss', 'Sssssrrrkkkkkk', 'Krkrkrkrkrkrkrkr']);

  assert.equal(CombatSpells.WIND_BOLT.spellId(), 1160, 'air bolt is the canonical spell ID, not Curse 1161');

  // Logging out removes the encounter; a new one starts at the initial phase.
  for (const logout of h.hooks.logout) logout({ player: h.player });
  assert.equal(h.tasks.some((task) => task.isRunning()), false, 'logout stops the owner-attached phase task');
  h.summonMother();
  for (let tick = 0; tick < 9; tick++) h.process();
  assert.equal(h.tasks.filter((task) => task.isRunning()).length, 1, 'a new encounter starts its own phase task');
  assert.equal(h.hit(h.spawned.at(-1), h.player, C.MELEE), 0, 'a fresh mother starts in white');
});

test('q059 completes from each transformed mother content ID and rejects a non-owner killer', () => {
  const N = PluginManager.getCoreApi().NpcIdentifiers;
  const phases = [
    N.DAGANNOTH_MOTHER_4, N.DAGANNOTH_MOTHER_5, N.DAGANNOTH_MOTHER_9,
    N.DAGANNOTH_MOTHER_7, N.DAGANNOTH_MOTHER_6, N.DAGANNOTH_MOTHER_8,
  ];
  for (let index = 0; index < phases.length; index++) {
    const h = setup();
    h.quest.setStage(h.player, 5);
    h.setLocation(2517, 4633);
    h.summonMother();
    for (let tick = 0; tick < 8; tick++) h.process();
    const mother = h.spawned.at(-1);
    for (let tick = 0; tick < (index === 0 ? 0 : 28 + (index - 1) * 30); tick++) h.process();
    assert.equal(mother.transformationId, phases[index]);

    const otherPlayer = { isPlayer: () => true };
    h.deathContent(mother, phases[index], otherPlayer);
    assert.equal(h.quest.getStage(h.player), 5, 'a non-owner kill cannot finish this encounter');

    h.deathContent(mother, phases[index]);
    assert.equal(h.quest.getStage(h.player), 10, `transformed content ${phases[index]} completes the quest`);
  }
});


const cameraResets = (h) => h.calls.filter(([name]) => name === 'sendCameraReset').length;

test('q059 both arrival scenes hold the player until the boss arrives, then give the camera back', () => {
  const N = PluginManager.getCoreApi().NpcIdentifiers;
  for (const [stage, action, name] of [[4, 'fhKQH9', 'dagannoth'], [5, 'yh8sGI', 'mother']]) {
    const h = setup();
    h.quest.setStage(h.player, stage);
    h.setLocation(2517, 4633);
    h.action(N.JOSSIK_2, action);
    // Varbit busy 12393 is 1 from the last chat box until the boss arrives (ticks 921-930, 1583-1592).
    assert.equal(h.varbits.get(12393), 1, `${name}: busy`);
    // The mother rises a tick after the camera has moved, so hers is a tick longer.
    if (stage === 5) h.process();
    assert.equal(h.queue.blocked, true, `${name}: no walking or teleports`);
    const climb = { player: h.player, object: { getId: () => 4413, getLocation: () => new h.core.Location(2510, 4636, 0) }, handled: false };
    h.emit('ladders:climb', climb);
    assert.equal(climb.handled, true, `${name}: the ladder is claimed`);
    assert.ok(!h.hooks.custom.has('ladders:climbUp'), `${name}: and not climbed`);
    for (let tick = 0; tick < 7; tick++) h.process();
    assert.equal(h.queue.blocked, true, `${name}: still held on tick 7`);
    h.process();
    assert.equal(h.varbits.get(12393), 0, `${name}: busy clears as the boss arrives`);
    assert.equal(h.queue.blocked, false);
    assert.equal(cameraResets(h), 0, `${name}: the camera is given back a tick later`);
    h.process();
    assert.equal(cameraResets(h), 1);
  }
});

test('q059 the mother scene starts with the chittering and the hint arrow on her (tick 1584)', () => {
  const h = setup();
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 5);
  h.setLocation(2517, 4633);
  h.summonMother();
  const mother = h.spawned.at(-1);
  assert.ok(h.calls.some(([name, npc]) => name === 'sendEntityHint' && npc === mother), 'the hint arrow marks her at once');
  assert.ok(h.calls.some((call) => JSON.stringify(call) === JSON.stringify(['sendAreaSound', 1618, 2506, 4642, 0, 1, 0, 10])),
    'dagganoth_chitters from 2506,4642');
});

test('q059 a scene the player leaves ends at once: teleport, death and logout cancel the arrival', () => {
  const N = PluginManager.getCoreApi().NpcIdentifiers;
  const leaves = {
    'a teleport out of the cave': (h) => h.setLocation(3222, 3218),
    'a death handled elsewhere first': (h) => { h.life.hitpoints = 0; },
    'logging out': (h) => { h.life.registered = false; },
  };
  for (const [stage, action] of [[4, 'fhKQH9'], [5, 'yh8sGI']]) {
    for (const [how, leave] of Object.entries(leaves)) {
      const h = setup();
      h.quest.setStage(h.player, stage);
      h.setLocation(2517, 4633);
      h.action(N.JOSSIK_2, action);
      if (stage === 5) h.process();
      const boss = h.spawned.at(-1);
      h.process();
      leave(h);
      h.process();
      assert.equal(boss.removed, true, `${how} (${action}): the boss goes`);
      assert.equal(h.queue.blocked, false, `${how} (${action}): the hold is released`);
      assert.equal(h.varbits.get(12393), 0);
      assert.equal(cameraResets(h), 1, `${how} (${action}): the camera is given back`);
      for (let tick = 0; tick < 10; tick++) h.process();
      assert.equal(boss.movedTo, undefined, `${how} (${action}): nothing moves beside the departed player`);
      assert.notEqual(boss.visible, true, `${how} (${action}): no mother shows`);
      assert.equal(h.tasks.some((task) => task.isRunning()), false, `${how} (${action}): no task is left`);
    }
  }
});

test('q059 talking to Jossik again mid-scene replaces it without the old scene resetting the new camera', () => {
  const h = setup();
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 5);
  h.setLocation(2517, 4633);
  h.summonMother();
  const first = h.spawned.at(-1);
  for (let tick = 0; tick < 3; tick++) h.process();
  h.summonMother();
  const second = h.spawned.at(-1);
  assert.notEqual(second, first);
  assert.equal(first.removed, true, 'the first mother goes');
  const pan = h.calls.findLastIndex(([name]) => name === 'sendCameraLookAt');
  assert.ok(h.calls.slice(pan).every(([name]) => name !== 'sendCameraReset'), 'nothing resets the new pan');
  for (let tick = 0; tick < 8; tick++) h.process();
  assert.equal(h.calls.slice(pan).filter(([name]) => name === 'sendCameraReset').length, 0, 'no stale reset while the new scene runs');
  assert.ok(second.movedTo, 'the new mother lands on her own clock');
  h.process();
  assert.equal(h.calls.slice(pan).filter(([name]) => name === 'sendCameraReset').length, 1, 'one reset, the new scene\'s own');
  assert.equal(h.tasks.filter((task) => task.isRunning()).length, 1, 'only the new mother\'s phase task runs');
});

test('q059 up the cave ladder the mother keeps her health and colour; the first dagannoth does not stay (Wiki, tick 976)', () => {
  const N = PluginManager.getCoreApi().NpcIdentifiers;
  const climbUp = (h) => {
    let arrival = null;
    h.hooks.custom.set('ladders:climbUp', [(event) => { arrival = event.onArrival; h.player.moveTo(event.destination); }]);
    h.emit('ladders:climb', { player: h.player, object: { getId: () => 4413, getLocation: () => new h.core.Location(2517, 4634, 0) }, handled: false });
    arrival?.();
  };
  const h = setup();
  h.quest.setStage(h.player, 5);
  h.setLocation(2517, 4633);
  h.summonMother();
  for (let tick = 0; tick < 9; tick++) h.process();
  const mother = h.spawned.at(-1);
  for (let tick = 0; tick < 10; tick++) h.process();
  climbUp(h);
  assert.notEqual(mother.removed, true, 'the mother stays while the player waits above');
  for (let tick = 0; tick < 20; tick++) h.process();
  assert.ok(h.messages.includes('The Dagannoth changes to blue...'), 'and her colours keep changing');
  h.deathContent(mother, N.DAGANNOTH_MOTHER_5);
  assert.equal(h.quest.getStage(h.player), 10, 'killing her still completes the quest');

  const junior = setup();
  junior.quest.setStage(junior.player, 4);
  junior.setLocation(2517, 4633);
  junior.action(N.JOSSIK_2, 'fhKQH9');
  for (let tick = 0; tick < 9; tick++) junior.process();
  climbUp(junior);
  assert.equal(junior.spawned.at(-1).removed, true, 'the first dagannoth goes with the climb');
});

test('q059 auxiliary flags are earned individually and replay after bootstrap with sibling preservation', () => {
  const h = setup(), I = h.core.ItemIdentifiers, N = h.core.NpcIdentifiers;
  const names = { horrorbridgeleft:36, horrorbridgeright:37, horroragilitykey:38, horrordoor:35,
    horrortar:46, horrorglass:47, horrorlight:48, horrorair:43, horrorwater:41,
    horrorearth:42, horrorfire:40, horrorsword:44, horrorarrow:45 };
  for (const [name,id] of Object.entries(names)) assert.equal(CacheDefinitions.getVarbitId(name), id);
  h.quest.setStage(h.player, 1);
  h.setFree(0); h.action(N.GUNNJORN, 'Wh6Z8x');
  assert.equal(h.varbits.get(38) ?? 0, 0, 'failed handout cannot earn the key flag');
  h.setFree(1); h.action(N.GUNNJORN, 'Wh6Z8x');
  assert.equal(h.varbits.get(38), 1);
  h.inventory.set(I.PLANK,1); h.inventory.set(I.STEEL_NAILS,30); h.inventory.set(I.HAMMER,1);
  h.itemOnObject(4615,I.PLANK);
  // Persisted partial state is authoritative, regardless of later item loss/completion.
  const flags = h.attrs.get('quest.horror_from_the_deep.flags');
  assert.ok(flags > 0);
  assert.equal(h.varbits.get(36),1);
  assert.equal(h.varbits.get(37),0);
  const parent = CacheDefinitions.getVarbit(38).baseVar;
  const owned = [34,...Object.values(names)].filter(id=>CacheDefinitions.getVarbit(id).baseVar===parent)
    .reduce((mask,id)=>{ const d=CacheDefinitions.getVarbit(id); return mask | ((2**(d.endBit-d.startBit+1)-1)<<d.startBit); },0);
  const siblings=0x5a5a5a5a & ~owned;
  h.varps.set(parent,siblings); h.varbits.clear();
  const stage=h.quest.getStage(h.player), beforeItems=[...h.inventory];
  h.emit('player:bootstrap-complete',{});
  assert.equal(h.varbits.get(38),1);
  assert.equal(h.varbits.get(35),0, 'exterior key is not basement puzzle completion');
  assert.equal(h.varbits.get(40),0, 'unoffered fire rune stays unearned');
  assert.equal(h.varps.get(parent)&~owned,siblings);
  assert.equal(h.quest.getStage(h.player),stage);
  assert.deepEqual([...h.inventory],beforeItems);
});

test('real Doors-first dispatch: the keyed doorway stays shut until stage 2, then leads into the copy', () => {
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2509, 3636, false);
  const anchor = new core.Location(2509, 3636, 0);
  const door = core.MapObjects.get(4577, anchor, null);
  assert.ok(door);
  assert.deepEqual([door.getType(), door.getFace(), door.getDefinition().getInteractions()[0]], [0, 3, 'Walk-through']);
  const crossing = () => core.RegionManager.canMove(2509, 3635, 2509, 3636, 0, 1, 1, null);
  assert.equal(crossing(), false);
  const h = setup();
  const saved = {
    objectInteractionHooks: PluginManager.objectInteractionHooks,
    objectHooksByName: PluginManager.objectHooksByName,
    nextObjectHookOrder: PluginManager.nextObjectHookOrder,
    customEventHooks: PluginManager.customEventHooks,
    objectRouteHooks: PluginManager.objectRouteHooks,
  };
  PluginManager.objectInteractionHooks = [];
  PluginManager.objectHooksByName = new Map();
  PluginManager.nextObjectHookOrder = 0;
  PluginManager.customEventHooks = new Map();
  PluginManager.objectRouteHooks = [];
  try {
    const api = PluginManager.createApi('q059-lighthouse-dispatch');
    delete require.cache[require.resolve('../plugins/objects/Doors.plugin')];
    require('../plugins/objects/Doors.plugin').register({ ...api, onRegionLoaded() {}, onServerStartup(handler) { handler(); } });
    for (const [name, handlers] of h.hooks.custom) for (const handler of handlers) api.onCustomEvent(name, handler);
    for (const handler of h.hooks.objects) api.onObjectInteraction(handler);
    const click = () => {
      const event = { player: h.player, object: door, objectId: 4577, definition: door.getDefinition(),
        location: { x: 2509, y: 3636, z: 0 }, option: 'walk-through', clickType: 1, handled: false };
      PluginManager.emitObjectInteraction(event);
      return event;
    };
    h.setLocation(2509, 3635);
    assert.equal(click().handled, true, 'the quest takes the doorway, not Doors');
    assert.deepEqual(h.position(), [2509, 3635, 0], 'a locked doorway never crosses');
    assert.ok(h.messages.includes('This door is locked securely shut.'));
    h.quest.setStage(h.player, 1);
    h.action(h.core.NpcIdentifiers.GUNNJORN, 'Wh6Z8x');
    click();
    assert.equal(h.inventory.get(h.core.ItemIdentifiers.LIGHTHOUSE_KEY), 0, 'the key is used up');
    assert.deepEqual(h.position(), [2509, 3635, 0], 'unlocking alone does not skip the bridge gate');
    click();
    assert.equal(h.quest.getStage(h.player), 1);
    assert.deepEqual(h.position(), [2509, 3635, 0]);
    h.inventory.set(h.core.ItemIdentifiers.PLANK, 2);
    h.inventory.set(h.core.ItemIdentifiers.STEEL_NAILS, 60);
    h.inventory.set(h.core.ItemIdentifiers.HAMMER, 1);
    h.itemOnObject(4615, h.core.ItemIdentifiers.PLANK);
    h.itemOnObject(4616, h.core.ItemIdentifiers.PLANK);
    click();
    assert.equal(h.quest.getStage(h.player), 2);
    assert.deepEqual(h.position(), [2445, 4595, 0], 'into the lighthouse copy, outside its doorway');
    assert.equal(crossing(), false, 'global collision remains intact for every other player');
    assert.equal(core.MapObjects.get(4577, anchor, null), door, 'no shared object is replaced');
  } finally { Object.assign(PluginManager, saved); }
});

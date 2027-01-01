// Run after `yarn build`: node --test tests/thieving-pickpocket.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
const { Dialogue } = require('../dist/game/model/dialogues/entries/Dialogue');
Server.installProductionPathResolver();

const { Sounds } = require('../dist/game/Sounds');
const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
const { NpcIdentifiers: N } = require('../dist/util/NpcIdentifiers');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { World } = require('../dist/game/World');
const Thieving = require('../plugins/skills/Thieving.plugin');
const Pickpocket = require('../plugins/skills/thieving/Pickpocket.Thieving');
const CoinPouch = require('../plugins/skills/thieving/CoinPouch.Thieving');
const HamTrapdoor = require('../plugins/skills/thieving/HamTrapdoor.Thieving');
const DATA = require('../plugins/skills/data/pickpocketing.json');

/**
 * Each target's own Wiki page charts its pickpocket chance as `low`/`high` out of 256
 * ({{Skilling success chart}}, "Normal": low1/high1). Transcribed here, not read from the
 * data file, so a wrong or stale chart in the data file fails this test instead of agreeing
 * with itself. Pages: Thieving#Thievable NPCs links them.
 */
const WIKI_CHART = {
    man: [180, 240], farmer: [150, 240], ham: [135, 239], warrior: [100, 240], rogue: [75, 240],
    master_farmer: [90, 240], guard: [50, 240], wealthy_citizen: [35, 200], desert_bandit: [50, 240],
    knight: [50, 240], menaphite_thug: [50, 160], watchman: [15, 160],
    // The charts both pages render (Normal: low1/high1). Each page also keeps a commented-out
    // chart citing Mod Ash ("LOW: 35 HIGH: 160", "LOW: 33 HIGH: 140"), which the Wiki doesn't show.
    paladin: [40, 170], gnome: [43, 175], hero: [39, 160], vyre: [8, 128],
    elf_lletya: [6, 100], elf_prifddinas: [6, 100], tzhaar_hur: [-200, 200],
    // The builders' pages ('Black-eye' and the others): 180/240.
    builder: [180, 240],
    // Student: the female student's chart (labelled "Katarina pickpocket chance").
    student: [100, 240],
    // Wiki (Movario 15360514).
    movario: [88, 240],
};
/** The Wiki has no chart for these: each uses the one its `estimatedFrom` names. */
const ESTIMATED_CHART = {
    digsite_workman: 'warrior', cave_goblin: 'rogue', fremennik_citizen: 'guard',
    knight_of_varlamore: 'knight', pirate: 'knight',
    // The Desert Phoenix page is in Category:Needs skilling success chart; level 25 like the warrior.
    desert_phoenix: 'warrior',
    pollnivnian_bearded_bandit: 'menaphite_thug', pollnivnian_bandit: 'menaphite_thug',
    // The H.A.M. storeroom guard's page is in Category:Needs skilling success chart; its table holds the H.A.M.
    // member's items, with keys added.
    ham_storeroom_guard: 'ham',
};

const log = [];
const submitted = [];
/** Whether content asks for another pickpocket ("thieving:done", a league relic's repeat). */
let repeatAgain = false;
/** What content (the Ardougne Diary's rewards) answers "thieving:pickpocket-target" with. */
let pickpocketTargetAnswer = null;
const interactions = [];
const combat = {
    inCombat: () => false,
    stunTicks: (_player, ticks, _force, options) => log.push(`stun ${ticks} ticks, graphic ${options?.graphic?.id}/${options?.graphic?.height}, message ${options?.message}`),
};
const { PluginManager } = require("../dist/plugins/PluginManager");
let runePouchAnswer = null;
/** The client loot tracker entries content asked for ("loot-tracker:add-npc"). */
const tracked = [];
const failures = [];
/** The real Fremennik Trials name lookup, for a player whose Trials are done. */
const nameHandlers = new Map();
require('../plugins/quests/fremenniktrials/Name.FremennikTrials')({
    core: PluginManager.getCoreApi(), persistAttribute() {}, onNpcDialogueCondition() {},
    onCustomEvent: (name, handler) => nameHandlers.set(name, handler),
}, { quest: { isComplete: () => true }, readAttribute: (who, key) => who.getAttribute(key) });
Thieving.register({
    core: { ...PluginManager.getCoreApi(), CombatFactory: combat, TaskManager: { submit: (task) => { task.setRunning(true); if (!task.clickMarker) submitted.push(task); } } },
    onCustomEvent: () => {},
    persistAttribute() {}, onPlayerLogin() {}, onPlayerLogout() {}, onServerStartup() {}, onZoneEnter() {}, onZoneExit() {},
    onNpcDialogueVariant() {}, onNpcDialogueCondition() {}, onItemOnNpc() {},
    onNpcsInteraction: (names, actions) => names.forEach((name) => Object.keys(actions).forEach((action) => interactions.push([name, action]))),
    onNpcInteraction: (name, actions) => interactions.push([name, Object.keys(actions)[0]]),
    onObjectInteraction: () => {},
    onBeforeObjectInteraction: () => {},
    onItemAction: () => {},
    emitCustomEvent: (name, request) => {
        nameHandlers.get(name)?.(request);
        if (name === 'thieving:success') log.push(name);
        if (name === 'thieving:failure') failures.push(request);
        if (name === 'loot-tracker:add-npc') tracked.push({ npcId: request.npcId, items: request.items, at: log.length });
        if (name === 'thieving:done' && repeatAgain) request.again = true;
        if (name === 'thieving:pickpocket-target') pickpocketTargetAnswer?.(request);
        if (name === 'rune-pouch:gather') runePouchAnswer?.(request);
        // The Skillcapes plugin answers this; a worn Thieving cape is all these tests need.
        if (name === 'skillcape:has-perk' && request.skill === 'THIEVING') {
            request.result = request.player.getEquipment().get(Equipment.CAPE_SLOT)?.getId() === I.THIEVING_CAPE;
        }
    },
    log: () => {},
});
Sounds.sendSound = () => {};

test('a failed H.A.M. trapdoor pick numbs the fingers: the recorded line and 1 Thieving off (Wiki: Trapdoor (H.A.M. Hideout))', () => {
    const core = PluginManager.getCoreApi();
    const typed = [];
    let level = 16;
    const player = {
        getPacketSender: () => ({ sendTypedMessage: (type, text) => typed.push([type, text]) }),
        getSkillManager: () => ({
            getCurrentLevel: () => level,
            setCurrentLevels: (skill, value) => { assert.equal(skill, core.Skill.THIEVING); level = value; },
            addExperiences() {},
            getSkills: () => ({ experience: [] }),
            updateSkill() {},
        }),
    };
    HamTrapdoor._test.fumbled(player);
    // rsprox 227/01723.txt:186365-186387: spam line, then Thieving 16 -> 15.
    assert.deepEqual(typed, [[core.ChatType.SPAM, 'You fail to pick the lock - your fingers get numb from fumbling with the lock.']]);
    assert.equal(level, 15);
    level = 1;
    HamTrapdoor._test.fumbled(player);
    assert.equal(level, 1, 'never below 1, so picking can go on');
});

/** Three failed H.A.M. trapdoor picks through the trapdoor's own task; `setup` runs on the player first. */
function failThreeTrapdoorPicks(t, setup = () => {}) {
    const core = PluginManager.getCoreApi();
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const player = new Player(null);
    t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
    t.mock.method(player, 'isRegistered', () => true);
    // The trapdoor's open varbit, which this file's cache-free setup cannot read.
    t.mock.method(player.getPacketSender(), 'getVarbit', () => 0);
    const skills = player.getSkillManager();
    skills.setCurrentLevels(core.Skill.THIEVING, 16, false);
    setup(player);
    const before = skills.getExperience(core.Skill.THIEVING);
    const updates = [];
    t.mock.method(skills, 'updateSkill', (skill) => { updates.push(skill); return skills; });
    // The whole pick through the trapdoor's own task, with every roll failing.
    t.mock.method(Math, 'random', () => 0.999999);
    const at = submitted.length;
    HamTrapdoor._test.pickLock(player);
    const task = submitted[at];
    assert.ok(task, 'the pick runs as a task');
    const perTick = [];
    for (let tick = 0; tick < 3 * 7; tick++) {
        const sent = updates.length;
        task.execute();
        perTick.push(updates.length - sent);
    }
    task.stop();
    assert.equal(skills.getCurrentLevel(core.Skill.THIEVING), 13, 'three failures, 1 off each');
    assert.ok(perTick.every((count) => count <= 1), `at most one stat send a tick: ${perTick}`);
    assert.equal(perTick.filter((count) => count === 1).length, 3, 'one for each failure');
    return { gained: skills.getExperience(core.Skill.THIEVING) - before };
}

test('a H.A.M. trapdoor roll: the attempt line first, human_openchest each roll; a pick sends 2402, then 52 and the XP a tick later (rsprox 1723, 3199, 3275), every seven ticks (rsprox 1723)', (t) => {
    const core = PluginManager.getCoreApi();
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const player = new Player(null);
    t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
    t.mock.method(player, 'isRegistered', () => true);
    const sender = player.getPacketSender();
    t.mock.method(sender, 'getVarbit', () => 0);
    let clock = 0;
    const log = [];
    t.mock.method(sender, 'sendTypedMessage', (_type, text) => { log.push(`${clock} ${text}`); return sender; });
    t.mock.method(sender, 'sendSound', (id) => { log.push(`${clock} sound ${id}`); return sender; });
    t.mock.method(sender, 'sendVarbit', (id, value) => { log.push(`${clock} varbit ${id}=${value}`); return sender; });
    t.mock.method(player, 'performAnimation', (animation) => { log.push(`${clock} anim ${animation.getId()}`); });
    const skills = player.getSkillManager();
    skills.setCurrentLevels(core.Skill.THIEVING, 16, false);
    t.mock.method(skills, 'addExperiences', (_skill, xp) => { log.push(`${clock} xp ${xp}`); return skills; });
    // The first roll fails, the second picks the lock.
    const rolls = [0.999999, 0];
    t.mock.method(Math, 'random', () => rolls.shift() ?? 0);
    const at = submitted.length;
    HamTrapdoor._test.pickLock(player);
    for (clock = 1; clock <= 22; clock++) {
        for (const task of submitted.slice(at)) if (task.isRunning()) task.execute();
    }
    const attempt = 'You attempt to pick the lock on the trap door.';
    assert.deepEqual(log.filter((line) => !/ xp 0\.5$/.test(line)), [
        `0 ${attempt}`, '0 sound 2402',
        '1 anim 537', '1 sound 2402',
        `7 ${attempt}`, '7 anim 536', '7 sound 2581', `7 ${HamTrapdoor._test.NUMB_MESSAGE}`,
        '8 anim 537', '8 sound 2402',
        `14 ${attempt}`, '14 anim 536', '14 You pick the lock on the trapdoor.', '14 varbit 235=1', '14 sound 2402',
        '15 sound 52', '15 xp 3.8',
    ]);
});

test('a failed H.A.M. trapdoor pick sends the Thieving stat once a failed tick, drain and XP together (rsprox 227/01723.txt tick 8605)', (t) => {
    const { gained } = failThreeTrapdoorPicks(t);
    assert.ok(gained > 0, 'the failure XP still lands');
});

test('a failed H.A.M. trapdoor pick still sends the drain when the failure XP does not land', async (t) => {
    const core = PluginManager.getCoreApi();
    await t.test('XP locked', (t) => {
        const { gained } = failThreeTrapdoorPicks(t, (player) => player.setAttribute('skills:xp-locked', true));
        assert.equal(gained, 0);
    });
    await t.test('Thieving at the 200M cap', (t) => {
        const { gained } = failThreeTrapdoorPicks(t, (player) => {
            const skills = player.getSkillManager();
            skills.setExperiences(core.Skill.THIEVING, 200_000_000, false);
            skills.setCurrentLevels(core.Skill.THIEVING, 16, false);
        });
        assert.equal(gained, 0);
    });
});

test('the H.A.M. entrance uses its own published curve without repeat-failure scaling', () => {
    const chance = HamTrapdoor._test.successChance;
    assert.equal(chance(1, false), 11 / 256);
    assert.equal(chance(99, false), 251 / 256);
    assert.equal(chance(1, true), 61 / 256);
    assert.equal(chance(99, true), 255 / 256);
    assert.equal(chance(50, false), 131 / 256);
    assert.equal(chance(50, true), 158 / 256);
    assert.equal(chance(200, false), 1);
});

// Item names for the fake definitions: the data file's items plus the gear the plugin checks.
const NAMES = new Map([
    [I.COINS, 'Coins'], [I.GLOVES_OF_SILENCE, 'Gloves of silence'], [I.DODGY_NECKLACE, 'Dodgy necklace'],
    [I.THIEVING_CAPE, 'Thieving cape'], [I.FIRE_CAPE, 'Fire cape'], [I.ROGUE_MASK, 'Rogue mask'], [I.ROGUE_TOP, 'Rogue top'],
    [I.ROGUE_TROUSERS, 'Rogue trousers'], [I.ROGUE_GLOVES, 'Rogue gloves'], [I.ROGUE_BOOTS, 'Rogue boots'],
    [I.CLUE_SCROLL_EASY_, 'Clue scroll (easy)'],
]);
for (const t of DATA.targets) for (const e of [...(t.always ?? []), ...(t.first ?? []), ...(t.table ?? [])]) if (e.id) NAMES.set(e.id, e.name);
for (const t of DATA.targets) if (t.coinPouch) NAMES.set(t.coinPouch.id, 'Coin pouch');
ItemDefinition.forId = (id) => ({ getName: () => NAMES.get(id) ?? '' });

function container(entries = {}, full = false) {
    const amounts = new Map(Object.entries(entries).map(([id, n]) => [Number(id), n]));
    return {
        amounts,
        isFull: () => full,
        full: () => log.push('inventory full'),
        getAmount: (id) => amounts.get(id) ?? 0,
        adds: (id, n) => { amounts.set(id, (amounts.get(id) ?? 0) + n); log.push(`add ${NAMES.get(id) ?? id} x${n}`); },
        // This stand-in never runs out of room, so a forced add is an add.
        forceAdd: (player, item) => { const id = item.getId(), n = item.getAmount(); amounts.set(id, (amounts.get(id) ?? 0) + n); log.push(`add ${NAMES.get(id) ?? id} x${n}`); },
        delete: (id, n) => amounts.set(id, (amounts.get(id) ?? 0) - n),
        getItems: () => [...amounts].filter(([, n]) => n > 0).map(([id, n]) => ({ getId: () => id, getAmount: () => n })),
        // Room for anything, unless `full`: then only onto a stack already held.
        getAddableAmount: (item) => (!full || (amounts.get(item.getId()) ?? 0) > 0 ? item.getAmount() : 0),
    };
}

function player({ level = 99, farming = 99, stunLeft = 0, worn = {}, inventory = {}, full = false, attributes = {} } = {}) {
    const slots = new Map(Object.entries(worn).map(([slot, id]) => [Number(slot), id]));
    const attrs = new Map(Object.entries(attributes));
    const inv = container(inventory, full);
    return {
        inv, slots, attrs,
        getClickDelay: () => ({ elapsedTime: () => true, reset: () => {} }),
        getSkillManager: () => ({
            getCurrentLevel: () => level,
            getMaxLevel: () => farming,
            addExperiences: (_skill, xp) => log.push(`xp ${xp}`),
        }),
        getTimers: () => ({ getTicks: () => stunLeft }),
        getInventory: () => inv,
        getBank: () => container(),
        getEquipment: () => ({
            get: (slot) => (slots.has(slot) ? { getId: () => slots.get(slot) } : null),
            set: (slot, item) => slots.set(slot, item.getId()),
            refreshItems: () => {},
        }),
        getMovementQueue: () => ({ reset: () => {} }),
        setPositionToFace: () => {},
        interacting: null,
        getInteractingMobile() { return this.interacting; },
        setMobileInteraction(mobile) { this.interacting = mobile; },
        performAnimation: (animation) => log.push(`anim ${animation.getId()}`),
        getBlockAnim: () => 420,
        sendMessage: (message) => log.push(message),
        // The box logs its own chat line as it opens, as the real one does.
        getDialogueManager() { const self = this; return { startDialogues: (chain) => { Dialogue.sendBoxChatLine(self, chain.dialogues.get(0).getText()); log.push(`statement: ${chain.dialogues.get(0).getText()}`); } }; },
        getPacketSender: () => ({
            sendTypedMessage: (type, message) => log.push(`${type === PluginManager.getCoreApi().ChatType.MESBOX ? 'mesbox' : 'spam'}: ${message}`),
            sendSound: (id) => log.push(`sound ${id}`),
            sendSoundEffect: (id) => log.push(`sound ${id}`),
        }),
        getAttribute: (key) => attrs.get(key),
        setAttribute: (key, value) => attrs.set(key, value),
        getIndex: () => 1,
        isRegistered: () => true,
        getHitpoints: () => 10,
        getLocation: () => ({}),
        getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => log.push(`hit ${hit.getDamage()}`) }) }),
    };
}

function npc() {
    return {
        getTimers: () => ({ registers: () => {} }),
        isRegistered: () => true,
        getLocation: () => ({}),
        setPositionToFace: () => {},
        forceChat: (line) => log.push(`npc: ${line}`),
        performAnimation: (animation) => log.push(`npc anim ${animation.getId()}`),
        getAttackAnim: () => 422,
    };
}

/** One pickpocket: what the click tick logs, then what each following tick logs (`next` is the first). */
function attempt(t, { name = 'Man', npcId = 0, random = 0, who = player({ level: 1 }) } = {}) {
    const original = Math.random;
    Math.random = () => random;
    t.after(() => { Math.random = original; });
    log.length = 0;
    submitted.length = 0;
    tracked.length = 0;
    const event = { player: who, npc: npc(), npcId, definition: { getName: () => name } };
    const result = Thieving._test.pickpocket(event);
    const click = [...log];
    const ticks = [];
    for (let tick = 0; tick < 3; tick++) {
        log.length = 0;
        for (const task of [...submitted]) if (task.isRunning()) task.execute();
        ticks.push([...log]);
    }
    return { click, next: ticks[0], ticks, handled: event.handled, result };
}

// Wiki (Rocky): "1 in B - (Lvl * 25), where B is the base chance and Lvl is the player's Thieving level"; every common
// target 257,211, Watchman 134,625, Paladin 127,056, Gnome 108,718, Hero/Elf/Vyre 99,175, TzHaar-Hur 176,743. The
// base is the table's own: the player's level comes off once, in Pets.
test("Rocky: each target's petBase is the Wiki's base, with no NPC level taken off it", () => {
    const special = { watchman: 134625, paladin: 127056, gnome: 108718, hero: 99175, vyre: 99175, elf_lletya: 99175, elf_prifddinas: 99175, tzhaar_hur: 176743 };
    // Wiki (Rocky 15352783): Movario isn't on his list.
    const none = new Set(['movario']);
    for (const t of DATA.targets) assert.equal(t.petBase, none.has(t.key) ? undefined : special[t.key] ?? 257211, t.key);
});

test('the data file: every target is complete, its rates add up, and no NPC is claimed twice', () => {
    const { rateOf } = Pickpocket._test;
    const claimed = new Set();
    for (const t of DATA.targets) {
        // Wiki (Student, Movario): the female student and Movario give no xp; rsprox 3228 and 1843 send no Thieving stat.
        assert.ok(t.level >= 1 && (t.xp > 0 || (['student', 'movario'].includes(t.key) && t.xp === 0)) && t.low <= t.high && t.high <= 256, t.key);
        assert.ok(t.petBase > 0 || t.key === 'movario', `${t.key} pet rate`);
        for (const farming of [1, 99]) {
            const rate = (e) => (e.farmingRate ? e.farmingRate.base + e.farmingRate.perLevel * Math.min(85, farming) : rateOf(e.rate));
            const sum = (t.table ?? []).reduce((total, e) => total + rate(e), 0);
            assert.ok(sum <= 1.01, `${t.key} table adds up to ${sum}`);
        }
        for (const name of t.npcs) {
            const key = `${name}|${t.option ?? 'Pickpocket'}|${t.ids ?? ''}`;
            assert.ok(!claimed.has(key), `${name} is claimed twice`);
            claimed.add(key);
        }
    }
    assert.equal(new Set(interactions.map(([name, option]) => `${name}|${option}`)).size, interactions.length, 'each name and option is registered once');
    assert.ok(interactions.some(([name, option]) => name === 'Digsite workman' && option === 'Steal-from'));
});

test('the data file names items as the cache does', async () => {
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    for (const t of DATA.targets) {
        for (const e of [...(t.always ?? []), ...(t.first ?? []), ...(t.table ?? [])].filter((e) => e.id)) {
            assert.equal(CacheDefinitions.getItem(e.id).name, e.name, `${t.key}: ${e.id}`);
        }
        if (t.coinPouch) assert.equal(CacheDefinitions.getItem(t.coinPouch.id).name, 'Coin pouch', `${t.key} pouch`);
    }
});

test('success follows the Wiki chart; gloves of silence and the Thieving cape scale it', () => {
    const { successChance } = Pickpocket._test;
    const man = DATA.targets.find((t) => t.key === 'man');
    assert.equal(successChance(player({ level: 1 }), man), 181 / 256, 'Man at 1: 180/256 + 1');
    assert.equal(successChance(player({ level: 99 }), man), 241 / 256);
    assert.equal(successChance(player({ level: 1, worn: { [Equipment.HANDS_SLOT]: I.GLOVES_OF_SILENCE } }), man), 190 / 256, 'Wiki: 189');
    const both = player({ level: 1, worn: { [Equipment.HANDS_SLOT]: I.GLOVES_OF_SILENCE, [Equipment.CAPE_SLOT]: I.THIEVING_CAPE } });
    assert.equal(successChance(both, man), 208 / 256, '189 * 1.1, rounded down');
    const tzhaar = DATA.targets.find((t) => t.key === 'tzhaar_hur');
    assert.equal(successChance(player({ level: 1 }), tzhaar), 0, 'a negative low stays at 0');
});

test("each target's chart is the Wiki's, so the success rate is the game's", () => {
    for (const t of DATA.targets) {
        const chart = WIKI_CHART[t.key] ?? WIKI_CHART[ESTIMATED_CHART[t.key]];
        assert.ok(chart, `${t.key}: no Wiki chart recorded for it`);
        assert.deepEqual([t.low, t.high], chart, `${t.key} (${t.wiki})`);
        if (ESTIMATED_CHART[t.key]) assert.ok(t.estimatedFrom, `${t.key} says which chart it borrows`);
    }
    assert.equal(Object.keys(WIKI_CHART).length + Object.keys(ESTIMATED_CHART).length, DATA.targets.length,
        'every target is checked, and no entry is left over');
});

test('the interpolation rounds as the Wiki module does, at a level where the sum is fractional', () => {
    const { successChance } = Pickpocket._test;
    // Warrior 100/240 at level 40: 100*59/98 + 240*39/98 = 155.71 -> floor(156.21) + 1 = 157.
    // Flooring without the module's +0.5 would give 156/256 (61.0% instead of 61.3%).
    const warrior = DATA.targets.find((t) => t.key === 'warrior');
    assert.equal(successChance(player({ level: 40 }), warrior), 157 / 256);
    // Paladin and Gnome: the charts the Wiki pages render (see WIKI_CHART above).
    const at = (key, level) => successChance(player({ level }), DATA.targets.find((t) => t.key === key));
    assert.equal(at('paladin', 70), 133 / 256, '51.9%, the rendered 40/170 chart');
    assert.equal(at('paladin', 99), 171 / 256);
    assert.equal(at('gnome', 75), 144 / 256, '56.3%, the rendered 43/175 chart');
    assert.equal(at('gnome', 99), 176 / 256);
});

test('a success announces the pickpocket before adding loot so RuneLite can snapshot the old inventory', (t) => {
    const { click, ticks } = attempt(t);
    assert.deepEqual(click, ["spam: You attempt to pick the man's pocket."]);
    assert.deepEqual(ticks, [['anim 881', "spam: You pick the man's pocket.", 'add Coin pouch x1', 'xp 8', 'thieving:success'], [], []]);
});

test('a success reports its loot to the client loot tracker after the loot lands, before the xp', (t) => {
    const { ticks } = attempt(t, { npcId: N.MAN });
    assert.deepEqual(ticks[0], ['anim 881', "spam: You pick the man's pocket.", 'add Coin pouch x1', 'xp 8', 'thieving:success']);
    const pouch = DATA.targets.find((target) => target.key === 'man').coinPouch.id;
    assert.deepEqual(tracked, [{ npcId: N.MAN, items: [[pouch, 1]], at: 3 }], 'the coin pouch, as it landed');
});

test('a Master Farmer success reports each seed it gave; a failure reports nothing', (t) => {
    attempt(t, { name: 'Master Farmer', npcId: N.MASTER_FARMER, who: player() });
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].npcId, N.MASTER_FARMER);
    assert.ok(tracked[0].items.length >= 1 && tracked[0].items.every(([id, amount]) => NAMES.get(id)?.endsWith('seed') && amount >= 1), JSON.stringify(tracked[0].items));
    attempt(t, { random: 0.99 });
    assert.deepEqual(tracked, []);
});

test('too low a Thieving level opens a message box naming the target, with its mesbox chat line', (t) => {
    const { click, ticks } = attempt(t, { name: 'Guard', who: player({ level: 39 }) });
    const line = "You need level 40 thieving to pick the guard's pocket.";
    assert.deepEqual(click, [`mesbox: ${line}`, `statement: ${line}`]);
    assert.deepEqual(ticks, [[], [], []], 'no attempt');
});

test("the Varlamore and Kastori Master Farmers shout the default catch line; the others keep theirs", (t) => {
    const farmer = DATA.targets.find((target) => target.key === 'master_farmer');
    for (const npcId of [N.MASTER_FARMER_11, N.MASTER_FARMER_15]) {
        const { next } = attempt(t, { name: 'Master Farmer', npcId, random: 0.99, who: player() });
        assert.equal(next[1], "npc: What do you think you're doing?", `npc ${npcId}`);
    }
    const { next } = attempt(t, { name: 'Master Farmer', npcId: N.MASTER_FARMER, random: 0.99, who: player() });
    assert.equal(next[1], `npc: ${farmer.catchLine}`);
});

test('a failed Fremennik pickpocket shouts a heritage line with the player\'s Fremennik name', (t) => {
    // The quest saves the name as a 1-based index into its prefixes and suffixes: 20 is Bar + kal.
    const who = player({ attributes: { 'quest.fremennik_trials.stage': 2, 'quest.fremennik_trials.name': 20 } });
    const { next } = attempt(t, { name: 'Borrokar', npcId: 3939, random: 0.99, who });
    assert.equal(next[1], "npc: Why would you try to steal from me, Barkal?");
});

test('Master Farmer loot also follows the success message', (t) => {
    const { next } = attempt(t, { name: 'Master Farmer', who: player() });
    assert.equal(next[1], "spam: You pick the Master Farmer's pocket.");
    assert.match(next[2], /^add .* seed x[0-9]+$/);
});

test('a failure, as captured on a hero: the message and line, then the strike and stun, then the stun message and damage', (t) => {
    failures.length = 0;
    const { click, ticks } = attempt(t, { random: 0.99 });
    assert.deepEqual(failures.map((event) => [event.method, event.target]), [['pickpocket', 'man']], 'thieving:failure, for a league streak');
    assert.deepEqual(click, ["spam: You attempt to pick the man's pocket."]);
    assert.deepEqual(ticks, [
        ["spam: You fail to pick the man's pocket.", "npc: What do you think you're doing?"],
        ['npc anim 422', 'anim 420', 'stun 9 ticks, graphic 245/124, message false'],
        ["spam: You've been stunned!", 'hit 1'],
    ]);
});

test('with the outcome the player stops tracking the NPC, so it is not followed round as it walks', (t) => {
    const who = player({ level: 1 });
    const target = npc();
    who.setMobileInteraction(target);
    const original = Math.random;
    Math.random = () => 0;
    t.after(() => { Math.random = original; });
    submitted.length = 0;
    Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Man' } });
    assert.equal(who.getInteractingMobile(), target, 'still facing it while the attempt is pending');
    submitted[0].execute();
    assert.equal(who.getInteractingMobile(), null);
});

test('a caught player cannot start another pickpocket before the stun lands', (t) => {
    const who = player({ level: 1 });
    const original = Math.random;
    Math.random = () => 0.99;
    t.after(() => { Math.random = original; });
    submitted.length = 0;
    Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
    submitted[0].execute();
    log.length = 0;
    Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
    assert.deepEqual(log, [], 'no attempt between the failure and the stun');
});

test("a new click can't cancel a pending outcome or stun, and a lost stun never locks pickpocketing", (t) => {
    const who = player({ level: 1 });
    const original = Math.random;
    const originalCycle = World.getProcessCycle;
    let cycle = World.getProcessCycle();
    Math.random = () => 0.99;
    World.getProcessCycle = () => cycle;
    t.after(() => { Math.random = original; World.getProcessCycle = originalCycle; });
    submitted.length = 0;
    Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
    submitted[0].execute();
    assert.ok(submitted.every((task) => task.key !== who.getIndex()), "not keyed to the player, whose tasks a click cancels (walkToReset)");
    // The stun task lost anyway: once the hold has passed, pickpocketing goes ahead.
    cycle += 3;
    log.length = 0;
    Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
    assert.deepEqual(log, ["spam: You attempt to pick the man's pocket."]);
});

// rsprox.com 3bff7d1d321e45c3ad668aed1297a52e, ticks 2202-2272: a game message, once a click, and no attempt.
test('in combat a pickpocket is refused with the recorded line and never starts', (t) => {
    const who = player({ level: 99 });
    const said = [];
    who.sendMessage = (text) => said.push(text);
    t.mock.method(combat, 'inCombat', (mobile) => mobile === who);
    submitted.length = 0;
    log.length = 0;
    for (let click = 1; click <= 2; click++) {
        Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
        assert.deepEqual(said, Array(click).fill("You can't pickpocket during combat."));
    }
    assert.deepEqual([log, submitted], [[], []]);
});

// rsprox 241/911456 ticks 2199-2202 and 241/900064 ticks 246-250: no line and no attempt until the first hit on the player.
test('for three ticks after their own attack a pickpocket does nothing, until something hits the player', (t) => {
    const who = player({ level: 99 });
    let since = 1;
    let attacked = false;
    who.getCombat = () => ({ ticksSinceSwing: () => since });
    t.mock.method(combat, 'inCombat', (mobile) => mobile === who && attacked);
    combat.isBeingAttacked = (mobile) => mobile === who && attacked;
    t.after(() => { delete combat.isBeingAttacked; });
    const said = [];
    who.sendMessage = (text) => said.push(text);
    const click = () => {
        submitted.length = log.length = said.length = 0;
        Thieving._test.pickpocket({ player: who, npc: npc(), npcId: 0, definition: { getName: () => 'Man' } });
        return [...log, ...said];
    };
    for (since = 1; since <= 3; since++) assert.deepEqual([click(), submitted], [[], []], `${since} ticks after the attack`);
    since = 3;
    attacked = true;
    assert.deepEqual(click(), ["You can't pickpocket during combat."]);
    since = 4;
    attacked = false;
    assert.deepEqual(click(), ["spam: You attempt to pick the man's pocket."]);
});

test('a stun blocks pickpocketing for 8 of its 9 ticks', (t) => {
    const blocked = attempt(t, { who: player({ level: 1, stunLeft: 2 }) });
    assert.deepEqual([blocked.click, blocked.next], [[], []], 'two ticks of the stun left: no attempt');
    assert.ok(attempt(t, { who: player({ level: 1, stunLeft: 1 }) }).next.includes('anim 881'), 'its last tick: the attempt goes ahead');
});

test('a quest requirement blocks the target until the quest is complete', (t) => {
    const blocked = attempt(t, { name: 'Agnar', who: player() });
    // Wiki (every citizen before the Trials): the overhead, then the suspicious message.
    assert.deepEqual([blocked.click, blocked.next], [['npc: You stay away from me outerlander!', 'They are too suspicious of you for you to get close enough to steal from them.'], []]);
    const done = attempt(t, { name: 'Agnar', who: player({ attributes: { 'quest.fremennik_trials.stage': 2 } }) });
    assert.deepEqual(done.click, ["spam: You attempt to pick Agnar's pocket."], 'a named citizen keeps its name');
    const elf = attempt(t, { name: 'Arvel', who: player() });
    assert.deepEqual(elf.click, ["You need to complete Mourning's End Part I before you can do that."], 'a quest not in the game yet stays locked');
});

test('coin pouches: 28 of a kind block pickpocketing; a full inventory only allows a coins-only target with a stack', (t) => {
    const capped = attempt(t, { who: player({ inventory: { [I.COIN_POUCH]: 28 } }) });
    assert.deepEqual(capped.click, ['You need to empty your coin pouches before you can continue pickpocketing.', 'sound 2277']);
    const stacked = attempt(t, { who: player({ inventory: { [I.COIN_POUCH]: 5 }, full: true }) });
    assert.deepEqual(stacked.click, ["spam: You attempt to pick the man's pocket."]);
    const empty = attempt(t, { who: player({ full: true }) });
    assert.deepEqual(empty.click, ['inventory full']);
    const farmer = attempt(t, { name: 'Farmer', who: player({ inventory: { [I.COIN_POUCH_2]: 5 }, full: true }) });
    assert.deepEqual(farmer.click, ['inventory full'], 'a farmer can also give seeds');
});

test("content's pouch limit lifts the 28-pouch block, and its chance bonus scales the chart like the gloves (Ardougne Diary)", (t) => {
    pickpocketTargetAnswer = (request) => { request.pouchLimit = 56; request.chanceBonus = 10; };
    t.after(() => { pickpocketTargetAnswer = null; });
    const lifted = attempt(t, { who: player({ inventory: { [I.COIN_POUCH]: 28 } }) });
    assert.deepEqual(lifted.click, ["spam: You attempt to pick the man's pocket."], '28 pouches no longer block at a limit of 56');
    const full = attempt(t, { who: player({ inventory: { [I.COIN_POUCH]: 56 } }) });
    assert.deepEqual(full.click, ['You need to empty your coin pouches before you can continue pickpocketing.', 'sound 2277']);
    const man = DATA.targets.find((target) => target.key === 'man');
    const { successChance } = Pickpocket._test;
    assert.equal(successChance(player({ level: 1 }), { ...man, chanceBonus: 10 }), 199 / 256, 'Man at 1: 180 * 1.1 = 198, +1');
});

test('opening coin pouches pays their coins', () => {
    const who = player({ inventory: { [I.COIN_POUCH]: 3 } });
    log.length = 0;
    const opened = CoinPouch._test.open(who, I.COIN_POUCH, 3, true);
    assert.equal(opened, true, "a completed open says so");
    assert.equal(who.inv.getAmount(I.COIN_POUCH), 0);
    assert.equal(who.inv.getAmount(I.COINS), 9);
    assert.deepEqual(log.slice(-2), ['spam: You open all of the pouches and receive a total of 9 coins.', 'sound 2115']);
});

test('one pouch opened on its own says it opened, so the item action is handled', () => {
    // The right-click Open answers the click only when the pouch really opened: a successful single
    // open must say so, or the item action is left unhandled and the client plays nothing.
    const who = player({ inventory: { [I.COIN_POUCH]: 3 } });
    log.length = 0;
    const opened = CoinPouch._test.open(who, I.COIN_POUCH, 1);
    assert.equal(opened, true, "a completed single open says so");
    assert.equal(who.inv.getAmount(I.COIN_POUCH), 2);
    assert.equal(who.inv.getAmount(I.COINS), 3);
    assert.deepEqual(log, ['add Coins x3', 'You open the pouch and find 3 coins.']);
});

test('a refused open (no room for the coins) opens nothing and says so', () => {
    // A full pack, twenty-eight pouches still in the stack, and no coin stack: opening one cannot free
    // the slot, so the coins would vanish and the open is refused (it emits nothing).
    const who = player({ inventory: { [I.COIN_POUCH]: 28 }, full: true });
    log.length = 0;
    const opened = CoinPouch._test.open(who, I.COIN_POUCH, 1);
    assert.equal(opened, false, "a refusal is no open");
    assert.equal(who.inv.getAmount(I.COIN_POUCH), 28, "the stack stays");
    assert.equal(who.inv.getAmount(I.COINS), 0);
    assert.ok(log.includes("You don't have enough inventory space."), log.join(' | '));
    assert.ok(!log.some((line) => line.startsWith('spam:')), "nothing is said to have opened");
});

test('an Open-all on a full pack opens (its own slot is the one the coins go in)', () => {
    const who = player({ inventory: { [I.COIN_POUCH]: 28 }, full: true });
    log.length = 0;
    const opened = CoinPouch._test.open(who, I.COIN_POUCH, 28, true);
    assert.equal(opened, true);
    assert.equal(who.inv.getAmount(I.COIN_POUCH), 0);
    assert.equal(who.inv.getAmount(I.COINS), 84);
});

test('the rogue outfit: the full set doubles loot; a doubled coin pouch adds its coins', () => {
    const { giveLoot } = Pickpocket._test;
    const rogueSet = { [Equipment.HEAD_SLOT]: I.ROGUE_MASK, [Equipment.BODY_SLOT]: I.ROGUE_TOP, [Equipment.LEG_SLOT]: I.ROGUE_TROUSERS,
        [Equipment.HANDS_SLOT]: I.ROGUE_GLOVES, [Equipment.FEET_SLOT]: I.ROGUE_BOOTS };
    const rogue = DATA.targets.find((t) => t.key === 'rogue');
    const who = player({ worn: rogueSet });
    giveLoot(who, rogue, [{ id: I.AIR_RUNE, amount: 8 }], () => 0.999);
    assert.equal(who.inv.getAmount(I.AIR_RUNE), 16);
    giveLoot(who, rogue, [{ id: I.COINS, amount: 30 }], () => 0.999);
    assert.equal(who.inv.getAmount(rogue.coinPouch.id), 1);
    // Wiki (Coin pouch): the other half is the pouch's normal amount, rolled over its 25-40 range like an opened pouch.
    assert.equal(who.inv.getAmount(I.COINS), 40, "one pouch, plus a pouch's coins (the top of the range at roll 0.999)");
    const low = player({ worn: rogueSet });
    giveLoot(low, rogue, [{ id: I.COINS, amount: 30 }], () => 0);
    assert.equal(low.inv.getAmount(I.COINS), 25, "the bottom of the range at roll 0");
    const noSet = player();
    giveLoot(noSet, rogue, [{ id: I.AIR_RUNE, amount: 8 }], () => 0);
    assert.equal(noSet.inv.getAmount(I.AIR_RUNE), 8);
});

test("the rogue outfit's doubling says so (rsprox 669231df t7031); no other doubling does", () => {
    const { giveLoot } = Pickpocket._test;
    const line = 'spam: Your rogue clothing allows you to steal twice as much loot!';
    const rogue = DATA.targets.find((t) => t.key === 'rogue');
    const runes = () => [{ id: I.AIR_RUNE, amount: 8 }];
    const said = (who, target, roll, multiplier) => { log.length = 0; giveLoot(who, target, runes(), () => roll, multiplier); return log.filter((entry) => entry === line).length; };
    const mask = { [Equipment.HEAD_SLOT]: I.ROGUE_MASK };
    assert.equal(said(player({ worn: mask }), rogue, 0), 1, 'one piece, a lucky roll');
    assert.equal(said(player({ worn: mask }), rogue, 0.999), 0, 'one piece, no luck');
    assert.equal(said(player(), rogue, 0, 2), 0, 'a league multiplier alone');
    assert.equal(said(player({ worn: mask }), { ...rogue, single: true }, 0), 0, 'loot that is never doubled');
    log.length = 0;
    giveLoot(player({ worn: mask }), rogue, [{ id: I.AIR_RUNE, amount: 1, clue: true }], () => 0);
    assert.ok(!log.includes(line), 'a clue alone');
});

test('the dodgy necklace prevents a stun and uses a charge; the tenth crumbles it', () => {
    const { dodgyNecklaceProtects } = Pickpocket._test;
    const who = player({ worn: { [Equipment.AMULET_SLOT]: I.DODGY_NECKLACE } });
    assert.equal(dodgyNecklaceProtects(who, () => 0.5), false, '75% of the time it does nothing');
    log.length = 0;
    assert.equal(dodgyNecklaceProtects(who, () => 0), true);
    assert.deepEqual(log, ['Your dodgy necklace protects you. It has 9 charges left.']);
    who.attrs.set('thieving.dodgy-necklace-charges', 1);
    dodgyNecklaceProtects(who, () => 0);
    assert.equal(who.slots.get(Equipment.AMULET_SLOT), -1);
    assert.equal(log.at(-1), 'Your dodgy necklace protects you. It then crumbles to dust.');
});

test('the dodgy necklace breaks from the inventory only, after asking, and the next one starts with 10 charges (issue 8081)', () => {
    const { breakDodgyNecklace } = Pickpocket._test;
    const necklace = { getId: () => I.DODGY_NECKLACE };
    const items = new Array(28).fill(null);
    items[5] = necklace;
    const chains = [];
    const who = player({ attributes: { 'thieving.dodgy-necklace-charges': 3 } });
    who.getInventory = () => ({ getItems: () => items, deleteAtSlot: (slot) => { items[slot] = null; } });
    who.getDialogueManager = () => ({ startDialogues: (chain) => chains.push(chain) });
    who.getPacketSender = () => ({ sendInterfaceRemoval() {} });
    const entries = (chain) => [...chain.getDialogues().values()];
    assert.equal(breakDodgyNecklace({ player: who, item: necklace, interfaceId: Equipment.INVENTORY_INTERFACE_ID }), false, 'worn: no Break');
    assert.equal(chains.length, 0);
    breakDodgyNecklace({ player: who, item: necklace, interfaceId: 149 });
    const [question] = entries(chains[0]);
    assert.equal(question.getTitle(), 'Status: 3 charges left.');
    assert.deepEqual(question.getOptions(), ['Break the necklace.', 'Cancel.']);
    question.execute(2);
    assert.equal(items[5], necklace, 'Cancel keeps it');
    question.execute(1);
    assert.equal(items[5], null);
    assert.equal(who.attrs.get('thieving.dodgy-necklace-charges'), 10);
    assert.equal(entries(chains[1])[0].getText(), 'The necklace shatters. Your next dodgy necklace will start afresh from 10 charges.');
    items[5] = necklace;
    breakDodgyNecklace({ player: who, item: necklace, interfaceId: 149 });
    assert.equal(entries(chains[2])[0].getText(), 'The necklace is fully charged. There would be no point in breaking it.');
    assert.equal(items[5], necklace, 'a full necklace is kept');
});

test('gloves of silence wear out after 62 failed pickpockets', () => {
    const { wearOutGloves } = Pickpocket._test;
    const who = player({ worn: { [Equipment.HANDS_SLOT]: I.GLOVES_OF_SILENCE } });
    for (let i = 0; i < 61; i++) wearOutGloves(who);
    assert.equal(who.slots.get(Equipment.HANDS_SLOT), I.GLOVES_OF_SILENCE);
    wearOutGloves(who);
    assert.equal(who.slots.get(Equipment.HANDS_SLOT), -1);
});

test('NPC ids pick between targets that share a name; anything else falls through', (t) => {
    const { targetFor } = Pickpocket._test;
    assert.equal(targetFor('Bandit', 695).key, 'desert_bandit');
    assert.equal(targetFor('Bandit', N.BANDIT_8).key, 'pollnivnian_bandit');
    assert.equal(targetFor('Bandit', N.BANDIT_10).key, 'pollnivnian_bearded_bandit');
    const result = attempt(t, { name: 'Bandit', npcId: N.BANDIT_10 });
    assert.equal(result.handled, true);
    assert.ok(result.click.some((line) => line.startsWith('mesbox: You need level 45 thieving to pick ')), result.click.join(' | '));
});

test('loot: Master Farmer herb seeds follow Farming level; the workman pays coins after The Dig Site', () => {
    const { rollLoot } = Pickpocket._test;
    const farmer = DATA.targets.find((t) => t.key === 'master_farmer');
    const guam = farmer.table.find((e) => e.name === 'Guam seed').farmingRate;
    const ranarr = farmer.table.find((e) => e.name === 'Ranarr seed').farmingRate;
    assert.ok(guam.base + guam.perLevel * 85 < guam.base + guam.perLevel * 1, 'fewer guam seeds at higher Farming');
    assert.ok(Math.abs(1 / (ranarr.base + ranarr.perLevel * 75) - 1 / ((69 / 81) * (81 / 1000) * (48 / 1000))) < 1, 'Wiki calculator at 75');
    const workman = DATA.targets.find((t) => t.key === 'digsite_workman');
    const pick = (who, value) => rollLoot(who, workman, () => value);
    assert.equal(pick(player(), 0.2)[0].id, I.SPECIMEN_BRUSH, 'before the quest coins are 1/11');
    assert.equal(pick(player({ attributes: { 'quest.the_dig_site.stage': 2 } }), 0.2)[0].id, I.COINS, 'after it, 4/11');
});

test('loot: H.A.M. members hand over a piece of the robes one time in five during Death to the Dorgeshuun, after the clue roll', () => {
    // Wiki (H.A.M. Member, note on the robes' rarity): 49/50 * (1/5 * 1/7 + 4/5 * 1/100) for each piece.
    const { rollLoot } = Pickpocket._test;
    const ham = DATA.targets.find((t) => t.key === 'ham');
    const robes = [I.HAM_BOOTS, I.HAM_CLOAK, I.HAM_GLOVES, I.HAM_HOOD, I.HAM_LOGO, I.HAM_ROBE, I.HAM_SHIRT];
    const draws = (...values) => () => values.shift();
    const at = (stage) => player({ attributes: { 'quest.death_to_the_dorgeshuun.stage': stage } });
    const piece = (who, value) => rollLoot(who, ham, draws(0.5, 0.19, value, 0))[0]?.id;
    assert.deepEqual(new Set(robes.map((_, i) => piece(at(1), (i + 0.5) / robes.length))), new Set(robes), 'each piece as likely as another');
    assert.equal(rollLoot(at(1), ham, draws(0.5, 0.21, 0.999))[0], undefined, 'four times in five the main table, whose last slot is nothing');
    // Not started or over: the second draw is the main table's own.
    for (const stage of [0, 2]) assert.equal(rollLoot(at(stage), ham, draws(0.5, 0.19, 0))[0].id, I.IRON_AXE, `stage ${stage}`);
});

test('stunTicks lasts exactly its ticks; stun in seconds is unchanged', () => {
    const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
    const { TimerRepository } = require('../dist/util/timers/TimerRepository');
    const { TimerKey } = require('../dist/util/timers/TimerKey');
    const stunned = (stun) => {
        const timers = new TimerRepository();
        const mobile = {
            getTimers: () => timers,
            getCombat: () => ({ reset: () => {} }),
            getMovementQueue: () => ({ reset: () => {} }),
            performGraphic: () => {},
            isPlayer: () => false,
        };
        stun(mobile);
        let ticks = 0;
        while (timers.has(TimerKey.STUN)) {
            timers.process();
            ticks++;
        }
        return ticks;
    };
    assert.equal(stunned((mobile) => CombatFactory.stunTicks(mobile, 9, true)), 9);
    assert.equal(stunned((mobile) => CombatFactory.stun(mobile, 4, true)), 7, "Callisto's 4 s, as before");
    assert.equal(stunned((mobile) => CombatFactory.stun(mobile, 5.4, true)), 10, '5.4 s overshoots: why ticks');
    const { Graphic } = require('../dist/game/model/Graphic');
    const shown = [];
    const playerMobile = {
        getTimers: () => new TimerRepository(),
        getCombat: () => ({ reset: () => {} }),
        getMovementQueue: () => ({ reset: () => {} }),
        performGraphic: (graphic) => shown.push(`graphic ${graphic.id}/${graphic.height}`),
        isPlayer: () => true,
        getAsPlayer: () => ({ sendMessage: (message) => shown.push(message) }),
    };
    CombatFactory.stunTicks(playerMobile, 9, true);
    CombatFactory.stunTicks(playerMobile, 9, true, { graphic: new Graphic(245, 0, 124), message: false });
    assert.deepEqual(shown, ['graphic 348/100', "You've been stunned!", 'graphic 245/124'], 'defaults unchanged; options replace them');
});

test("a relic's repeat follows the NPC as it wanders: the player walks up to it and tries again, every 2 ticks", (t) => {
    const original = Math.random;
    Math.random = () => 0;
    repeatAgain = true;
    t.after(() => { Math.random = original; repeatAgain = false; });
    const who = player({ level: 1 });
    const walks = [];
    who.getMovementQueue = () => ({ reset: () => {}, walkToEntity: (entity, runnable) => walks.push({ entity, runnable }) });
    const target = npc();
    who.setMobileInteraction(target);
    submitted.length = 0;
    log.length = 0;
    Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Man' } });
    submitted[0].execute();
    assert.equal(who.getInteractingMobile(), target, 'it keeps facing the NPC for the next attempt (recs 1104-1106)');
    const repeat = submitted[1];
    assert.ok(repeat, 'the repeat waits a tick');
    assert.equal(repeat.key, who.getIndex(), "keyed by the player's index, which any click (MovementQueue.walkToReset) cancels");
    // The NPC stepped away meanwhile: no same-tile check, the player walks to it.
    repeat.execute();
    assert.equal(walks.length, 1);
    assert.equal(walks[0].entity, target, 'walks to the NPC wherever it is now');
    log.length = 0;
    submitted.length = 0;
    walks[0].runnable();
    assert.deepEqual(log, ["spam: You attempt to pick the man's pocket."], 'tries again on arrival');
    assert.equal(submitted.length, 1, 'and its outcome follows a tick later');
    // The pouch limit ends the chain with its message.
    submitted[0].execute();
    const limit = player({ level: 1, inventory: { [DATA.targets.find((x) => x.key === 'man').coinPouch.id]: 28 } });
    log.length = 0;
    submitted.length = 0;
    Thieving._test.pickpocket({ player: limit, npc: target, npcId: 0, definition: { getName: () => 'Man' }, repeat: true });
    assert.deepEqual(log, ['You need to empty your coin pouches before you can continue pickpocketing.', 'sound 2277']);
    assert.equal(submitted.length, 0);
});

test("a click between a relic's attempt and its outcome ends the chain: no repeat pulls the player back", (t) => {
    const original = Math.random;
    Math.random = () => 0;
    repeatAgain = true;
    t.after(() => { Math.random = original; repeatAgain = false; });
    const who = player({ level: 1 });
    const target = npc();
    who.setMobileInteraction(target);
    submitted.length = 0;
    Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Man' } });
    // Walk clicked meanwhile: walkToReset cancels the player's keyed tasks and clears the interaction.
    who.setMobileInteraction(null);
    submitted[0].execute();
    assert.equal(submitted.length, 1, 'the pending attempt resolves, but no repeat is scheduled');
});

test('names as the rsprox captures show them: the Master Farmer, Martin, the H.A.M. man and woman, the Menaphite, the Bandit', (t) => {
    const name = (npcName, npcId = 0) => attempt(t, { name: npcName, npcId, who: player() }).click.at(-1);
    assert.equal(name('Master Farmer'), "spam: You attempt to pick the Master Farmer's pocket.");
    assert.equal(name('Martin the Master Gardener'), "spam: You attempt to pick Martin's pocket.");
    assert.equal(name('H.A.M. Member', 2540), "spam: You attempt to pick the man's pocket.");
    assert.equal(name('H.A.M. Member', 2541), "spam: You attempt to pick the woman's pocket.");
    assert.equal(name('Menaphite Thug', N.MENAPHITE_THUG), "spam: You attempt to pick the Menaphite's pocket.");
    assert.equal(name('Bandit', 690), "spam: You attempt to pick the Bandit's pocket.");
    assert.equal(name('Bandit', N.BANDIT_8), "spam: You attempt to pick the bandit's pocket.");
});

// rsprox captures 237/1098 (varlamore_citizen_rich_m_4, _rich_f_2, varlamore_tourist_m_1) and 237/1102
// (varlamore_citizen_normal_f_4, aldarin_citizen_normal_m_2): Varlamore's citizens and tourists are "the man" / "the
// woman", never "the citizen". Wiki (Tourist, Salvager): both pickpocket as a man, level 1, 8 xp, 3 coins.
test('Varlamore citizens, tourists and salvagers: pickpocketed as a man, named the man or the woman', async (t) => {
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
    const id = (gameval) => CacheDefinitions.getNpcId(gameval);
    for (const npcName of ['Tourist', 'Salvager']) assert.ok(interactions.some(([n, o]) => n === npcName && o === 'Pickpocket'), npcName);
    const name = (npcName, gameval) => attempt(t, { name: npcName, npcId: id(gameval), who: player() }).click.at(-1);
    assert.equal(name('Citizen', 'varlamore_citizen_rich_m_4'), "spam: You attempt to pick the man's pocket.");
    assert.equal(name('Citizen', 'varlamore_citizen_rich_f_2'), "spam: You attempt to pick the woman's pocket.");
    assert.equal(name('Citizen', 'aldarin_citizen_normal_m_2'), "spam: You attempt to pick the man's pocket.");
    assert.equal(name('Tourist', 'varlamore_tourist_m_1'), "spam: You attempt to pick the man's pocket.");
    assert.equal(name('Tourist', 'varlamore_tourist_f_3'), "spam: You attempt to pick the woman's pocket.");
    assert.equal(name('Salvager', 'varlamore_salvager_m_1'), "spam: You attempt to pick the man's pocket.");
    assert.equal(name('Salvager', 'varlamore_salvager_f_1'), "spam: You attempt to pick the woman's pocket.");
    assert.equal(name('Man', 'man3'), "spam: You attempt to pick the man's pocket.", 'a man keeps his own name');
    for (const [npcName, gameval] of [['Tourist', 'varlamore_tourist_f_2'], ['Salvager', 'varlamore_salvager_m_3']]) {
        const { ticks } = attempt(t, { name: npcName, npcId: id(gameval) });
        assert.deepEqual(ticks[0], ['anim 881', "spam: You pick the " + (gameval.includes('_f_') ? 'woman' : 'man') + "'s pocket.",
            'add Coin pouch x1', 'xp 8', 'thieving:success'], npcName);
    }
});

// Wiki (Hengel 15406018, Anja 15406020, Drunken man 15374714, Cuffs 15374713, Narf 15374718, Rusty 15374724, Jeff
// 15374717): level 1, 8 xp, 3 coins each. No capture names them; the cache files Anja in the
// Woman NPC category (492) and the others in the Man category (266), so the lines say "the woman" and "the man" (Ours).
test('Hengel, Anja, the Drunken man, Cuffs, Narf, Rusty and Jeff: pickpocketed as a man, named the man or the woman', async (t) => {
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
    const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
    const named = [
        ['rimmington_hengel', 'Hengel', 'man'], ['rimmington_anja', 'Anja', 'woman'], ['falador_man1', 'Drunken man', 'man'],
        ['falador_doric_area_man1', 'Cuffs', 'man'], ['falador_doric_area_man2', 'Narf', 'man'],
        ['falador_doric_area_man3', 'Rusty', 'man'], ['falador_doric_area_man4', 'Jeff', 'man'],
    ];
    for (const [gameval, npcName, who] of named) {
        const npcId = CacheDefinitions.getNpcId(gameval);
        const definition = NpcDefinition.forId(npcId);
        assert.equal(definition.getName(), npcName, gameval);
        assert.ok(definition.getActions().includes('Pickpocket'), `${npcName} has Pickpocket in the cache`);
        assert.ok(interactions.some(([n, o]) => n === npcName && o === 'Pickpocket'), `${npcName} is registered`);
        assert.equal(Pickpocket._test.targetFor(npcName, npcId).key, 'man', npcName);
        const { click, ticks } = attempt(t, { name: npcName, npcId });
        assert.equal(click.at(-1), `spam: You attempt to pick the ${who}'s pocket.`, npcName);
        assert.deepEqual(ticks[0], ['anim 881', `spam: You pick the ${who}'s pocket.`, 'add Coin pouch x1', 'xp 8', 'thieving:success'], npcName);
    }
});

test('loot lines: seeds are counted, H.A.M. items named, a clue announced; the workman keeps the game channel', () => {
    const { lootLine } = Pickpocket._test;
    const target = (key) => DATA.targets.find((t) => t.key === key);
    const entry = (key, id) => [...(target(key).always ?? []), ...(target(key).table ?? [])].find((e) => e.id === id);
    const farmer = target('master_farmer');
    const line = (key, id, amount) => lootLine(target(key), { ...entry(key, id), amount });
    assert.equal(line('master_farmer', I.POTATO_SEED, 3), 'You steal 3 potato seeds.');
    assert.equal(line('master_farmer', I.TOMATO_SEED, 1), 'You steal 1 tomato seed.');
    assert.equal(line('master_farmer', I.REDBERRY_SEED, 1), 'You steal 1 redberry bush seed.');
    assert.equal(line('master_farmer', I.KRANDORIAN_SEED, 6), 'You steal 6 Krandorian hop seeds.');
    assert.equal(line('ham', I.BRONZE_ARROW, 1), 'You steal a bronze arrow.');
    assert.equal(line('ham', I.BRONZE_ARROW, 7), 'You steal some bronze arrows.');
    assert.equal(line('ham', I.COWHIDE, 1), 'You steal a piece of cow hide.');
    assert.equal(line('ham', I.COINS, 1), 'You steal a coin pouch.');
    // The H.A.M. storeroom guard's recorded coal line, the same item (YouTube, 2021, 10:21).
    assert.equal(line('ham', I.COAL, 1), 'You steal some coal.');
    assert.equal(line('ham_storeroom_guard', I.COAL, 1), 'You steal some coal.');
    assert.equal(line('man', I.COINS, 1) ?? null, null, "a man's coin pouch has no line");
    assert.equal(lootLine(farmer, { id: I.CLUE_SCROLL_EASY_, amount: 1, clue: true }), 'You steal a clue scroll.');
    assert.equal(line('digsite_workman', I.SPECIMEN_BRUSH, 1), 'You find a specimen brush.');
});

test('a workman, as captured: game-channel lines that trail off, and the brush found', (t) => {
    const workman = DATA.targets.find((t) => t.key === 'digsite_workman');
    const brush = workman.table.findIndex((e) => e.id === I.SPECIMEN_BRUSH);
    const before = workman.table.slice(0, brush).reduce((sum, e) => sum + Pickpocket._test.rateOf(e.rate), 0);
    const { click, ticks } = attempt(t, { name: 'Digsite workman', random: before + 0.01, who: player() });
    assert.deepEqual(click, ["You attempt to pick the workman's pocket..."]);
    assert.deepEqual(ticks.slice(0, 2), [[], []]);
    assert.ok(ticks[2].includes("You pick the workman's pocket..."), ticks[2].join(' | '));
    assert.ok(ticks[2].includes('You find a specimen brush.'), ticks[2].join(' | '));
});

test('a delayed workman success retains its roll and stops if either actor becomes unavailable', (t) => {
    const original = Math.random;
    t.after(() => { Math.random = original; });
    for (const unavailable of ['player', 'dead', 'npc', 'none']) {
        submitted.length = 0;
        log.length = 0;
        const who = player();
        const target = npc();
        Math.random = () => 0.5;
        Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Digsite workman' } });
        const task = submitted[0];
        task.execute();
        if (unavailable === 'player') who.isRegistered = () => false;
        if (unavailable === 'dead') who.getHitpoints = () => 0;
        if (unavailable === 'npc') target.isRegistered = () => false;
        // A later failure roll must not replace the successful first roll.
        Math.random = () => 0.999999;
        const skillManager = who.getSkillManager();
        who.getSkillManager = () => ({ ...skillManager, getCurrentLevel: () => 1 });
        task.execute();
        if (task.isRunning()) task.execute();
        assert.equal(task.isRunning(), false, unavailable);
        assert.equal(log.includes('xp 10.4'), unavailable === 'none', unavailable);
    }
});

test('an older workman completion cannot clear or repeat a newer accepted interaction', (t) => {
    const original = Math.random;
    t.after(() => { Math.random = original; repeatAgain = false; });
    Math.random = () => 0.5;
    repeatAgain = true;
    for (const sameTarget of [true, false]) {
        submitted.length = 0;
        const who = player();
        const olderNpc = npc();
        const newerNpc = sameTarget ? olderNpc : npc();
        const event = (target) => ({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Digsite workman' } });
        Thieving._test.pickpocket(event(olderNpc));
        const older = submitted[0];
        older.execute();
        who.interacting = newerNpc;
        Thieving._test.pickpocket(event(newerNpc));
        older.execute();
        older.execute();
        assert.equal(who.interacting, newerNpc);
        assert.equal(submitted.length, 2, 'old outcome does not schedule a repeat');
        repeatAgain = false;
        const newer = submitted[1];
        newer.execute(); newer.execute(); newer.execute();
        assert.equal(who.interacting, null);
        repeatAgain = true;
    }
});

test('a delayed workman repeat respects a changed interaction', (t) => {
    const original = Math.random;
    t.after(() => { Math.random = original; repeatAgain = false; });
    Math.random = () => 0.5;
    repeatAgain = true;
    submitted.length = 0;
    const who = player();
    const target = npc();
    who.interacting = target;
    Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Digsite workman' } });
    who.interacting = null;
    const task = submitted[0];
    task.execute(); task.execute(); task.execute();
    assert.equal(submitted.length, 1, 'cancelled interaction does not schedule a repeat');
    submitted.length = 0;
    who.interacting = target;
    Thieving._test.pickpocket({ player: who, npc: target, npcId: 0, definition: { getName: () => 'Digsite workman' } });
    const repeated = submitted[0];
    repeated.execute(); repeated.execute(); repeated.execute();
    assert.equal(submitted.length, 2, 'unchanged interaction schedules the requested repeat');
});

test('stolen runes go to the rune pouch first; what it does not take goes to the inventory (Wiki: Rune pouch)', () => {
    const { giveLoot } = Pickpocket._test;
    const rogue = DATA.targets.find((t) => t.key === 'rogue');
    const asked = [];
    runePouchAnswer = (request) => { asked.push({ ...request }); if (request.itemId === I.AIR_RUNE) request.stored = request.amount; };
    try {
        const who = player();
        giveLoot(who, rogue, [{ id: I.AIR_RUNE, amount: 8 }], () => 0);
        assert.equal(who.inv.getAmount(I.AIR_RUNE), 0, 'all eight in the pouch');
        assert.deepEqual(asked.map(({ itemId, amount, runePicking }) => [itemId, amount, runePicking]), [[I.AIR_RUNE, 8, undefined]],
            'asked for the whole stack, whatever the Rune-picking setting');
        runePouchAnswer = () => {};
        giveLoot(who, rogue, [{ id: I.AIR_RUNE, amount: 8 }], () => 0);
        assert.equal(who.inv.getAmount(I.AIR_RUNE), 8, 'no pouch room: the inventory');
    } finally {
        runePouchAnswer = null;
    }
});

const PHOENIX_FEATHER = 4621;

test('the Desert Phoenix is a pickpocket under Grab-feather (Wiki: Desert Phoenix)', () => {
    assert.ok(interactions.some(([name, option]) => name === 'Desert Phoenix' && option === 'Grab-feather'));
    const phoenix = DATA.targets.find((t) => t.key === 'desert_phoenix');
    assert.equal(phoenix.level, 25);
    assert.equal(phoenix.xp, 26);
});

test('a Desert Phoenix grab, as captured (rsprox rec 1001607 tick 16731, rec 3168 tick 212): game lines, the feather and 26 XP, no loot tracker', (t) => {
    const { click, ticks } = attempt(t, { name: 'Desert Phoenix', npcId: 5137, who: player({ level: 25 }) });
    assert.deepEqual(click, ["You attempt to grab the phoenix's tail-feather."]);
    assert.deepEqual(ticks, [['anim 881', 'You grab a tail-feather.', 'add Phoenix feather x1', 'xp 26', 'thieving:success'], [], []]);
    assert.deepEqual(tracked, [], 'no script 7192 in either capture');
});

test('a failed Desert Phoenix grab, as captured (rsprox rec 3168 tick 524): line, sound and Squawk!, then strike, stun, message and damage together', (t) => {
    const sounds = [];
    const original = Sounds.sendSound;
    Sounds.sendSound = (_player, sound) => { sounds.push([log.length, sound.getId?.() ?? sound.id]); };
    t.after(() => { Sounds.sendSound = original; });
    const { click, ticks } = attempt(t, { name: 'Desert Phoenix', npcId: 5137, random: 0.99, who: player() });
    assert.deepEqual(click, ["You attempt to grab the phoenix's tail-feather."]);
    assert.deepEqual(ticks, [
        ['You fail to grab the feather.', 'npc: Squawk!'],
        ['npc anim 6811', 'anim 420', 'stun 9 ticks, graphic 245/124, message false', "spam: You've been stunned!", 'hit 1'],
        [],
    ]);
    assert.ok(sounds.some(([, id]) => id === 832), `the catch sound: ${JSON.stringify(sounds)}`);
});

test('one phoenix feather at a time: carried or banked, the grab is refused with the captured line (rsprox rec 3168 tick 435)', (t) => {
    const carried = attempt(t, { name: 'Desert Phoenix', npcId: 5137, who: player({ inventory: { [PHOENIX_FEATHER]: 1 } }) });
    assert.deepEqual(carried.click, ['You already have a phoenix tail-feather.']);
    assert.deepEqual(carried.ticks, [[], [], []]);
    const who = player();
    who.getBank = () => container({ [PHOENIX_FEATHER]: 1 });
    const banked = attempt(t, { name: 'Desert Phoenix', npcId: 5137, who });
    assert.deepEqual(banked.click, ['You already have a phoenix tail-feather.']);
});

test('the rogue outfit never doubles the phoenix feather', () => {
    const phoenix = DATA.targets.find((t) => t.key === 'desert_phoenix');
    const who = player({ worn: { [Equipment.HEAD_SLOT]: I.ROGUE_MASK, [Equipment.BODY_SLOT]: I.ROGUE_TOP, [Equipment.LEG_SLOT]: I.ROGUE_TROUSERS, [Equipment.HANDS_SLOT]: I.ROGUE_GLOVES, [Equipment.FEET_SLOT]: I.ROGUE_BOOTS } });
    const given = Pickpocket._test.giveLoot(who, phoenix, [{ id: PHOENIX_FEATHER, amount: 1 }], () => 0, 2);
    assert.deepEqual(given.map((g) => g.amount), [1]);
    assert.equal(who.inv.getAmount(PHOENIX_FEATHER), 1);
});

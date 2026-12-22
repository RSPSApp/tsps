// Run after `yarn build`: node --test tests/barbarian-training-farming-miniquest.test.cjs
// brut_miniquest (9613) across both plugins: Otto's Farming lessons live in skills/farming, the
// count in BarbarianTraining. Normal-world rsprox 243/923998 (world 532): 9613 rises 4 to 5 as
// brut_farming_planting goes 2 to 3, and 5 to 6 as brut_farming_smashing goes 2 to 3.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');

let core, Patches, Services, Training;
before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    core = PluginManager.getCoreApi();
    require('../plugins/skills/farming/Core.Farming').init({ core });
    require('../plugins/skills/farming/Data.Farming').initializeFarmingData();
    Patches = require('../plugins/skills/farming/Patches.Farming');
    Services = require('../plugins/skills/farming/Services.Farming');
    Training = require('../plugins/npcs/BarbarianTraining.plugin');
    Training.register(PluginManager.createApi('BarbarianTraining'));
});

function prepare() {
    const player = new Player(null);
    player.setUsername('brutminiquest');
    player.getSession = () => ({ sendClientPacket: () => true });
    player.sendMessage = () => {};
    player.moveTo(new core.Location(2500, 3488, 0));
    player.setNeedsPlacement(false);
    player.getSkillManager().setMaxLevel(core.Skill.FARMING, 15);
    return player;
}

/** Otto's Farming Talk-to, choosing "Learn barbarian Farming" from the menu it offers. */
function learn(t, player) {
    let options;
    t.mock.method(Patches, 'choose', (_player, entries) => { options = entries; });
    Services.farmingNpc({ player, npc: { getLocation: () => player.getLocation() },
        definition: { getName: () => 'Otto Godblessed', getActions: () => ['Talk-to'] }, clickType: 1 });
    t.mock.restoreAll();
    options.find(([text]) => text === 'Learn barbarian Farming')[1]();
}

test("Otto's Farming lessons move brut_miniquest: begun at 1, then one more per section told", (t) => {
    const player = prepare();
    const miniquest = () => player.getPacketSender().getVarbit(9613);
    player.setAttribute(Training._test.STATE_ATTRIBUTE, { fishingRod: 3, herblore: 3, harpoon: 3 });
    PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
    assert.equal(miniquest(), 4, 'three sections told at login');

    learn(t, player);
    assert.equal(Patches.farmFor(player).barbarian.planting, 1);
    assert.equal(player.getPacketSender().getVarbit(9609), 1, 'asked to plant (243/970002 tick 1317)');
    assert.equal(miniquest(), 4, 'tasked only');
    Patches.farmFor(player).barbarian.planting = 2;
    learn(t, player);
    assert.equal(player.getPacketSender().getVarbit(9609), 3);
    assert.equal(miniquest(), 5, 'planting told');
    assert.equal(Patches.farmFor(player).barbarian.smashing, 1);
    assert.equal(player.getPacketSender().getVarbit(9614), 0, 'pots are smashed from the first one on, not from the task');
    Patches.farmFor(player).barbarian.smashing = 2;
    learn(t, player);
    assert.equal(player.getPacketSender().getVarbit(9610), 3);
    assert.equal(miniquest(), 6, 'smashing told');

    const farmingFirst = prepare();
    learn(t, farmingFirst);
    assert.equal(farmingFirst.getPacketSender().getVarbit(9613), 1, 'training begun with Farming');
});

test("Otto's two Farming sections are sent again at login", () => {
    const player = prepare();
    Patches.farmFor(player).barbarian = { planting: 3, smashing: 3, autoSmash: false };
    Services.settingsLogin({ player });
    assert.deepEqual([9609, 9610].map((id) => player.getPacketSender().getVarbit(id)), [3, 3]);
    const fresh = prepare();
    Services.settingsLogin({ player: fresh });
    assert.deepEqual([9609, 9610].map((id) => fresh.getPacketSender().getVarbit(id)), [0, 0]);
});

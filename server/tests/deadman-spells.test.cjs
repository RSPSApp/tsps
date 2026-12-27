// Run after `yarn build`: node --test tests/deadman-spells.test.cjs
// Teleother, Tele Group and the Lunar player spells in single-way areas on a Deadman world (DeadmanMode:enabled).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { LunarSpells } = require("../dist/game/content/combat/magic/LunarSpells");
const { Location } = require("../dist/game/model/Location");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
});
after(() => PM.emitServerShutdown({}));

const restricted = (player) => {
  const request = { player, restricted: false };
  PM.emitCustomEvent("magic:single-way-restricted", request);
  return request.restricted;
};
const at = (profile, x, y) => ({ getProfile: () => profile, getLocation: () => new Location(x, y, 0), getArea: () => null, getPrivateArea: () => null });

test("a Deadman character is restricted on single-way ground outside the Wilderness; an ordinary one is not", () => {
  assert.equal(restricted(at("deadman", 3222, 3218)), true, "Lumbridge");
  assert.equal(restricted(at("main", 3222, 3218)), false);
  assert.equal(restricted(at("deadman", 3300, 3900)), false, "multicombat");
});

test("Energy Transfer is refused to or from a Deadman character in a single-way area", () => {
  const caster = (profile) => Object.assign(at(profile, 3222, 3218), {
    getAttribute: () => null, getDueling: () => ({ inDuel: () => false }),
    getLocation: () => Object.assign(new Location(3222, 3218, 0), { isWithinDistance: () => true }),
  });
  assert.equal(LunarSpells.handlePlayerTarget(caster("deadman"), caster("deadman"), "Energy Transfer"), false);
});

// Wiki, Deadman Mode: "Energy Transfer cannot be cast on players who have recently been in combat". Real characters in
// multicombat, where the single-way rule above does not apply.
test("Energy Transfer is refused for 25 ticks on a Deadman character who fought, in multicombat too", (t) => {
  const { World } = require("../dist/game/World");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
  const { Spell } = require("../dist/game/content/combat/magic/Spell");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { Skill } = require("../dist/game/model/Skill");
  let cycle = 5000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  t.mock.method(Spell.prototype, "canCast", () => true); // level, runes and book are other tests'
  PM.createApi("DreamMentorDone").onCustomEvent("quest:is-complete", (q) => { if (q.key === "dream_mentor") q.complete = true; });
  const real = (profile, x) => {
    const player = new Player(new PlayerSession({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
    player.setUsername("energytest");
    player.setProfile(profile);
    player.setLocation(new Location(x, 3900, 0));
    player.setSpellbook(MagicSpellbook.LUNAR);
    player.sent = [];
    player.sendMessage = (text) => player.sent.push(text);
    t.after(() => World.unregisterPlayerPosition(player));
    return player;
  };
  const cast = (target, profile) => {
    const caster = real(profile, 3300);
    caster.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 99, false);
    caster.getSkillManager().setMaxLevel(Skill.DEFENCE, 40); // Lunar spells need it
    caster.setSpecialPercentage(100);
    target.setSpecialPercentage(0);
    LunarSpells.handlePlayerTarget(caster, target, "Energy Transfer");
    return { state: [caster.getSpecialPercentage(), target.getSpecialPercentage()], sent: caster.sent };
  };
  const given = [0, 100], refused = [100, 0];
  for (const [profile, first] of [["deadman", refused], ["main", given]]) {
    const attacked = real(profile, 3301), attacker = real(profile, 3302);
    assert.equal(restricted(attacked), false, "not single-way ground");
    cycle = 5000;
    assert.deepEqual(cast(attacked, profile).state, given, `${profile}: never in combat`);
    attacked.getCombat().setUnderAttack(attacker);
    attacker.getCombat().lastSwingCycle = cycle; // what a swing notes
    for (const target of [attacked, attacker]) {
      for (const [ticks, expected] of [[0, first], [24, first], [25, given]]) {
        cycle = 5000 + ticks;
        const now = cast(target, profile);
        assert.deepEqual(now.state, expected, `${profile}, ${target === attacked ? "attacked" : "attacker"}: tick ${ticks}`);
        if (expected === refused) assert.deepEqual(now.sent, ["You can't cast that on someone who has recently been in combat on this world."]);
      }
    }
  }
});

test("an ordinary world attaches nothing", () => {
  let attached = 0;
  require("../plugins/modes/deadman/Spells.DeadmanMode")({ getPluginConfig: () => false, onCustomEvent: () => attached++ });
  assert.equal(attached, 0);
});

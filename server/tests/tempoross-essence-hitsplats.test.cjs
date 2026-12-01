// Run after `npm run build`: node --test tests/tempoross-essence-hitsplats.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");
const SkillActions = require("../plugins/skills/SkillActions");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const { scatter } = require("../plugins/minigames/tempoross/Spots.Tempoross");

const core = PluginManager.getCoreApi();
const DATA = Shared.DATA;
const fisher = new Player(null);
fisher.setUsername("tempoross-fisher");
fisher.getSession = () => ({ sendClientPacket() {}, write() {} });
fisher.sendMessage = () => {};
let packetSender;
packetSender = new Proxy({}, {
  get(_target, key) { return key === "getVarbit" ? () => 0 : () => packetSender; },
});
fisher.getPacketSender = () => packetSender;
for (const skill of [core.Skill.FISHING, core.Skill.AGILITY]) {
  fisher.getSkillManager().setMaxLevel(skill, 99, false).setCurrentLevel(skill, 99, false);
}

before(async () => {
  await CachePipeline.initialize();
  Shared.bind({ core });
});

function viewerHit(viewer, hit) {
  const session = Object.create(PlayerSession.prototype);
  session.player = viewer;
  return PlayerSession.prototype.hitView.call(session, hit, false);
}

function submergedFight(boss) {
  return {
    phase: "submerged",
    essence: 2000,
    maxEssence: 2000,
    points: 0,
    boss,
    addPoints(_player, amount) { this.points += amount; },
    damageEssence(amount) { this.essence = Math.max(0, this.essence - amount); },
  };
}

test("pool scatters deal 8-12 essence, show source and max hitsplats, and update headbar 19", () => {
  const realRandom = Math.random;
  try {
    for (const damage of [8, 9, 10, 11, 12]) {
      Math.random = () => (damage - 8) / 5;
      const boss = new NPC(Shared.NPC.BOSS_SUBMERGED, new core.Location(3047, 2849, 0));
      const fight = submergedFight(boss);

      scatter(fisher, fight, { getLocation: () => new core.Location(3046, 2843, 0) });

      const hit = boss.getTickHits().at(-1);
      assert.equal(hit.getDamage(), damage);
      assert.equal(fight.essence, 2000 - damage * 10, "stored essence falls by ten times the hitsplat");
      assert.equal(hit.getSource(), fisher);
      assert.equal(hit.getRolledMaximum(), 12);
      assert.equal(hit.isMaxHit(), damage === 12);
      assert.equal(viewerHit(fisher, hit).type, damage === 12 ? 43 : 16);
      assert.equal(viewerHit({ name: "bystander" }, hit).type, 17);
      assert.deepEqual(boss.getDisplayedHealth(), {
        current: fight.essence,
        max: 2000,
        bar: { id: 19, width: 100 },
      });
    }
  } finally {
    Math.random = realRandom;
  }
});

test("normal-world pool pace stays at four ticks without relic modifiers", () => {
  assert.equal(DATA.ticks.pool, 4);
  assert.equal(SkillActions.actionInterval(null, fisher, core.Skill.FISHING, "tempoross", DATA.ticks.pool), 4);
});

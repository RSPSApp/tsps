// Run after `yarn build`: node --test tests/pvp-npc-retaliation.test.cjs
// A PvP bot that a monster attacks answers it, as a player would with an Attack click.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { asTurn, playerServer } = require("../plugins/player-sdk/Queries.PlayerSdk");

let core;
let nextIndex = 1900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => PM.emitServerShutdown({}));

// Level 20 Wilderness, open ground north of the Edgeville ditch.
const AT = { x: 3094, y: 3660 };
const I = () => core.ItemIdentifiers;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fighter(name, dx = 0) {
  const p = new Player(new BotPlayerSession(), new core.Location(AT.x + dx, AT.y, 0));
  p.setUsername(`${name}${nextIndex}`);
  p.setPlayerBot(true);
  p.setAttribute("bot-skip-persistence", true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.RANGED, core.Skill.PRAYER, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setHitpoints?.(99);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let tick = 0; tick < 4 && p.isNeedsPlacement(); tick++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  WeaponInterfaceManager.assign(p);
  p.setArea(AreaManager.get(p.getLocation()));
  const said = [];
  const send = p.getPacketSender().sendMessage.bind(p.getPacketSender());
  p.getPacketSender().sendMessage = (message, ...rest) => { said.push(message); return send(message, ...rest); };
  p.said = said;
  return p;
}

function cleanup(players) {
  for (const p of players) {
    TaskManager.cancelTasks(p.getIndex());
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
  }
}


test("a PvP bot hit by a monster attacks it back instead of standing still", (tc) => {
  const { PvpValidateEngagementNode } = require("../plugins/bots/bot-scripts/pvp/PvpValidateEngagementNode.BotScripts");
  const { server } = require("../plugins/bots/bot-scripts/pvp/Game.BotScripts");
  const bot = fighter("npcfoe");
  bot.setAutoRetaliate(false); // bots log in with it off (Spawn.Bots.js)
  const npc = core.NPC.create(1, new core.Location(AT.x + 1, AT.y, 0)); // a Man
  core.World.getNpcs().add(npc, true);
  try {
    const node = new PvpValidateEngagementNode({});
    asTurn(playerServer(bot), () => {
      const S = server();
      // The scene mirror does not carry a test-spawned NPC's face block; the read answers as it does in game.
      const { ClientQueries } = require("../plugins/player-sdk/Queries.PlayerSdk");
      const monster = ClientQueries.handleOf(npc);
      tc.mock.method(ClientQueries.prototype, "attacker", () => monster);
      const realRatio = ClientQueries.prototype.healthRatio;
      tc.mock.method(ClientQueries.prototype, "healthRatio", function (h) { return h === monster ? 1 : realRatio.call(this, h); });
      assert.equal(S.read.isPlayer(monster), false, "setup: the attacker is a monster");
      const Effects = require("../plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts");
      Effects.startTrace();
      try { node.retaliate({ player: bot, state: { pvp: {} }, nowMs: Date.now() }); } catch (e) { /* the click itself needs the monster in the client scene */ }
      const clicks = Effects.stopTrace();
      assert.ok(clicks.some((c) => c.effect === "attack" && String(c.target ?? c.targetKey ?? "").startsWith("npc:")), JSON.stringify(clicks));
    });
  } finally {
    core.World.getNpcs().remove(npc);
    cleanup([bot]);
  }
});

// Run after `yarn build`: node --test tests/entering-during-combat.test.cjs
// Entering an activity that puts the player's belongings aside or keeps them on death, during combat with another player: refused until the
// fight is over, or at the free-for-all portal until the hit on its way has landed. The Corporeal Beast's cave is refused during any combat, as recorded (rsprox 234/00837). Every plugin,
// real players, hits and World.process ticks; each entrance is used the way its click reaches it.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Entering = require("../plugins/combat/EnteringInCombat");
const FreeForAll = require("../plugins/areas/ferox/FreeForAll.FeroxEnclave");
const CastleWars = require("../plugins/minigames/castlewars/Lobby.CastleWars")._test;
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");
const LmsStash = require("../plugins/minigames/lms/Stash.LastManStanding");
const LmsProfile = require("../plugins/minigames/lms/Profile.LastManStanding");
const Pete = require("../plugins/minigames/petekayer/Session.PeteKayer");
const PeteMenu = require("../plugins/minigames/petekayer/Menu.PeteKayer");
const PeteCommon = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Unranked = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
const Battle = require("../plugins/minigames/duelarena/Battle.DuelArena");
const Matchmaking = require("../plugins/minigames/duelarena/Matchmaking.DuelArena");
const Legacy = require("../plugins/minigames/DuelArena.plugin")._test;
const SoulWars = require("../plugins/minigames/soulwars/Match.SoulWars");
const { FriendsChatManager: FriendsChat } = require("../plugins/interface/FriendsChatManager");
const ClanWars = require("../plugins/minigames/clanwars/Match.ClanWars");
const ClanCommon = require("../plugins/minigames/clanwars/Common.ClanWars");
const ClanRules = require("../plugins/minigames/clanwars/Rules.ClanWars");
const { ObjectIdentifiers } = require("../dist/util/ObjectIdentifiers");
const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");

before(() => new InterfaceLayoutDefinitionLoader().load()); // the Legacy Duel's screens

const FIGHT_TICKS = 16;
const DAMAGE = 5;
const CAVE = 678;

const press = (core, player, name, slot = -1) => {
  const uid = core.CacheDefinitions.getComponentId(name);
  return PM.emitInterfaceActionClick({ player, buttonId: uid, groupId: uid >>> 16, childId: uid & 0xffff, slot, option: "", opId: 1, action: 1 });
};
function object(core, player, objectId, [x, y, z = 0]) {
  const loc = new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null);
  return PM.emitObjectInteraction({ player, object: loc, objectId, location: loc.getLocation(), sourceLocation: player.getLocation(),
    definition: core.ObjectDefinition.forPlayer(objectId, player), clickType: 1, handled: false });
}

/** Each entrance: where the player stands, what the click before it leaves ready, the click, and whether they are in. */
const ENTRANCES = {
  "Last Man Standing's waiting area": {
    at: [3141, 3637, 1],
    ready: ({ player }) => LmsProfile.finishTutorial(player),
    enter: ({ core, player }) => object(core, player, Lms.locId("br_casual_entrance"), [3141, 3638, 1]),
    inside: ({ player }) => LmsStash.stashed(player) != null,
  },
  "Pete Kayer's challenges": {
    at: [3139, 3629],
    ready: ({ player }) => PeteMenu.open(player),
    enter: ({ core, player }) => press(core, player, PeteMenu.START_BUTTON, PeteCommon.menuRows().findIndex((name) =>
      PeteMenu.starters.has(name) && !PeteMenu.locked(player, PeteCommon.row(name)))),
    inside: ({ player }) => Pete.sessionOf(player) != null,
  },
  "the Castle Wars waiting room": {
    at: [2440, 3089],
    ready() {},
    enter: ({ player }) => CastleWars.recruit(player, null),
    inside: ({ player }) => player.getLocation().getY() > 9000,
  },
  "an unranked duel": {
    at: [3366, 3270],
    ready: (s) => {
      const { invites, accept } = Unranked._test;
      invites.set(s.other, { target: s.player, expires: Infinity });
      accept(s.player, s.other);
      for (const p of [s.player, s.other]) press(s.core, p, "pvp_arena_unrankedduel:build_confirm");
      press(s.core, s.other, "pvp_arena_unrankedduel:opponent_confirm");
    },
    enter: ({ core, player }) => press(core, player, "pvp_arena_unrankedduel:opponent_confirm"),
    inside: ({ player }) => Battle.fightFor(player) != null,
  },
  "a ranked duel's staging area": {
    at: [3366, 3270],
    ready: (s) => {
      s.match = new Matchmaking.Match([s.player, s.other]);
      for (const p of s.match.players) Matchmaking.matchOf.set(p, s.match);
    },
    enter: ({ core, player }) => object(core, player, core.CacheDefinitions.getLocId("pvpa_stagingarea_entry"), [3366, 3271]),
    inside: ({ player, match }) => match.arrived.has(player),
  },
  "a Legacy Duel": {
    at: [3366, 3270],
    line: "That player is currently busy.",
    ready: ({ player, other }) => Legacy.legacyChallenge(other, player),
    enter: ({ player, other }) => Legacy.legacyChallenge(player, other),
    inside: ({ player }) => Legacy.sessions.has(player),
  },
  "the Nomad's camp through a Soul Wars Portal": {
    at: [3082, 3476],
    ready() {},
    enter: ({ core, player }) => object(core, player, core.CacheDefinitions.getLocId("soul_wars_edgeville_portal"), [3081, 3476]),
    inside: ({ player }) => player.getLocation().getX() < 2300,
  },
};

/** A player at an entrance, someone to duel, and a fighter of the hits: all in the world, with 99 Hitpoints. */
async function visit(t, at) {
  const [mine, other, foe] = [await scenario(t, { at }), await scenario(t, { at }), await scenario(t, { at })];
  const { core, player } = mine;
  const lines = [];
  t.mock.method(player, "sendMessage", (line) => { lines.push(line); });
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setAutoRetaliate(false);
  return { core, player, other: other.player, foe: foe.player, lines, ticks: mine.ticks };
}
const hit = ({ core, player, foe }, delay = 3) => core.CombatFactory.addPendingHit(new core.PendingHit(foe, player,
  core.CombatFactory.MELEE_COMBAT, { delay, damage: DAMAGE, rollAccuracy: false, experience: false }));

for (const [name, entrance] of Object.entries(ENTRANCES)) {
  test(`entering ${name} is refused during combat with another player, and the hit lands`, async (t) => {
    const s = await visit(t, entrance.at);
    entrance.ready(s);
    hit(s);
    entrance.enter(s);
    await s.ticks(1);
    assert.equal(entrance.inside(s), false);
    assert.ok(s.lines.includes(entrance.line ?? Entering.UNDER_ATTACK), s.lines.join(" | "));
    await s.ticks(4);
    assert.equal(99 - s.player.getHitpoints(), DAMAGE);
    await s.ticks(10);
    entrance.ready(s);
    entrance.enter(s);
    assert.equal(entrance.inside(s), false, "some ticks after the hit");
  });

  test(`entering ${name} is open to everyone else`, async (t) => {
    const s = await visit(t, entrance.at);
    hit(s, 1);
    await s.ticks(FIGHT_TICKS + 2);
    entrance.ready(s);
    entrance.enter(s);
    if (!entrance.inside(s)) await s.ticks(1); // A move of a tick later.
    assert.equal(entrance.inside(s), true, s.lines.join(" | "));
  });
}

test("the free-for-all portal waits for a hit on its way, and no longer", async (t) => {
  const s = await visit(t, [3128, 3631]);
  hit(s, 3);
  FreeForAll.enter(s);
  await s.ticks(1);
  assert.deepEqual([FreeForAll.inArena(s.player.getLocation()), s.lines], [false, [Entering.UNDER_ATTACK]]);
  await s.ticks(3);
  assert.equal(99 - s.player.getHitpoints(), DAMAGE);
  FreeForAll.enter(s);
  await s.ticks(1);
  assert.equal(FreeForAll.inArena(s.player.getLocation()), true);
});

test("the Corporeal Beast's cave: sixteen ticks after the last hit, whoever dealt it, and not while Tele Blocked", async (t) => {
  const s = await visit(t, [3206, 3682]);
  const { core, player } = s;
  const enter = () => { s.lines.length = 0; object(core, player, CAVE, [3201, 3679]); return player.getLocation().getZ() === 2; };
  player.getCombat().setUnderAttack(core.NPC.create(6594, new core.Location(3205, 3682, 0)));
  await s.ticks(FIGHT_TICKS - 1);
  assert.equal(enter(), false);
  assert.deepEqual(s.lines, ["You cannot enter the cave whilst in combat."]);
  await s.ticks(1);
  core.TeleBlock.apply(player, "mage");
  assert.equal(enter(), false, "Tele Blocked");
  assert.match(s.lines[0], /^A teleport block has been cast on you/);
  core.TeleBlock.remove(player);
  hit(s);
  assert.equal(enter(), false, "a hit on its way");
  player.getCombat().getHitQueue().clear();
  assert.equal(enter(), true);
});

test("a fight that is over leaves no wait: a death or the end of a duel", async (t) => {
  const s = await visit(t, [3366, 3270]);
  s.player.getCombat().setUnderAttack(s.foe);
  assert.equal(Entering.inPlayerFight(s.player), true);
  s.player.getCombat().setUnderAttack(null);
  assert.equal(Entering.inPlayerFight(s.player), false);

  const players = [s.player, s.other];
  const fight = Battle.start(players, 0);
  s.player.getCombat().setUnderAttack(s.other);
  assert.equal(Entering.inPlayerFight(s.player), true);
  fight.area.leave(s.player, false);
  fight.area.leave(s.other, false);
  assert.equal(Entering.inPlayerFight(s.player), false);
});

test("leaving Castle Wars or a Soul Wars game that is over leaves no wait and no hit", async (t) => {
  const castle = await visit(t, [2440, 3089]);
  CastleWars.recruit(castle.player, null);
  await castle.ticks(1);
  const waiting = castle.player.getLocation();
  assert.ok(waiting.getY() > 9000);
  hit(castle);
  castle.player.getCombat().setUnderAttack(castle.foe);
  object(castle.core, castle.player, ObjectIdentifiers.PORTAL_8, [waiting.getX(), waiting.getY(), waiting.getZ()]);
  await castle.ticks(4);
  assert.deepEqual([castle.player.getLocation().getY() < 9000, castle.player.getHitpoints()], [true, 99]);
  CastleWars.recruit(castle.player, null);
  await castle.ticks(1);
  assert.ok(castle.player.getLocation().getY() > 9000, castle.lines.join(" | "));

  const soul = await visit(t, [3082, 3476]);
  const game = new SoulWars.Game([soul.player, soul.other]);
  game.start();
  await soul.ticks(1);
  hit(soul);
  soul.player.getCombat().setUnderAttack(soul.other);
  game.finish(null);
  assert.equal(Entering.inPlayerFight(soul.player), false);
  await soul.ticks(4);
  assert.equal(soul.player.getHitpoints(), 99);
});

test("a Clan Wars battle: its entrance follows the same rule, and leaving it ends its fight", async (t) => {
  const s = await visit(t, [3130, 3627]);
  const { core, player, other, foe } = s;
  const teams = [player, other];
  for (const someone of [...teams, foe]) {
    someone.setLongUsername(core.Misc.stringToLongBigInt(someone.getUsername()));
    FriendsChat.onLogin(someone);
  }
  for (const owner of teams) {
    owner.getRelations().setFriendsChatChannelName(owner.getUsername());
    owner.getRelations().setFriendsChatRanks(-1, -1, 2);
    assert.equal(FriendsChat.join(owner, owner.getUsername(), false), true);
  }
  const agree = () => ClanWars.start({ players: teams, channelKeys: teams.map((owner) => ClanCommon.channel(owner).key),
    rules: Object.freeze(ClanRules.create()) });
  const join = (entrant) => {
    object(core, entrant, ObjectIdentifiers.CHALLENGE_PORTAL, [3131, 3627]);
    press(core, entrant, "clanwars_confirm:button");
  };
  const inside = (game) => teams.map((entrant) => game.members.has(entrant));

  const first = agree();
  hit(s);
  join(player);
  join(other);
  assert.deepEqual([inside(first), s.lines.at(-1)], [[false, true], Entering.UNDER_ATTACK]);
  await s.ticks(4);
  assert.equal(99 - player.getHitpoints(), DAMAGE, "the hit lands");
  await s.ticks(FIGHT_TICKS);
  join(player);
  assert.deepEqual(inside(first), [true, true], "the team gets its fighter once the fight is over");

  // The same teams fight, and agree the next battle straight after.
  await s.ticks(Math.max(0, first.starts - core.World.getProcessCycle()) + 1);
  assert.equal(first.phase, "combat");
  const hitpoints = player.getHitpoints();
  hit({ ...s, foe: other });
  player.getCombat().setUnderAttack(other);
  first.finish(0);
  assert.equal(Entering.inPlayerFight(player), false);
  const second = agree();
  await s.ticks(1);
  join(player);
  join(other);
  assert.deepEqual(inside(second), [true, true]);
  await s.ticks(4);
  assert.ok(player.getHitpoints() >= hitpoints);

  // Watching a battle that is on follows the rule too.
  await s.ticks(Math.max(0, second.starts - core.World.getProcessCycle()) + 1);
  assert.equal(second.phase, "combat");
  assert.equal(FriendsChat.join(foe, player.getUsername(), false), true);
  foe.getCombat().setUnderAttack(player);
  join(foe);
  assert.equal(second.members.has(foe), false);
  await s.ticks(FIGHT_TICKS);
  join(foe);
  assert.deepEqual([second.members.has(foe), second.observers.has(foe)], [true, true]);
  second.finish(null);
});
test("a monster's attack keeps nobody out of a game or a duel", async (t) => {
  const s = await visit(t, [3141, 3637, 1]);
  s.player.getCombat().setUnderAttack(s.core.NPC.create(6594, new s.core.Location(3141, 3636, 1)));
  assert.deepEqual([Entering.underAttack(s.player), Entering.inPlayerFight(s.player)], [true, false]);
});
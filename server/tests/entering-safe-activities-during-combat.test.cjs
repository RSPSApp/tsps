// Run after `yarn build`: node --test tests/entering-safe-activities-during-combat.test.cjs
// The activities whose deaths are safe, entered during combat with another player: each entrance asks the shared question
// (plugins/combat/EnteringInCombat.js) and opens once the fight is over. Every plugin, real players and hits.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ObjectIdentifiers } = require("../dist/util/ObjectIdentifiers");
const Entering = require("../plugins/combat/EnteringInCombat");

const minigame = (file) => require(`../plugins/minigames/${file}`);
const Assault = minigame("barbarianassault/Lobby.BarbarianAssault");
const Inferno = minigame("inferno/Entry.Inferno");
const KetRak = minigame("tzhaarketrak/Challenge.TzHaarKetRak");
const Waves = minigame("knightwaves/Room.KnightWaves");
const WavesCommon = minigame("knightwaves/Common.KnightWaves");
const Dream = minigame("nightmarezone/Dream.NightmareZone");
const DreamCommon = minigame("nightmarezone/Common.NightmareZone");
const Arena = minigame("magetrainingarena/Common.MageTrainingArena");
const Toa = minigame("toa/Parties.TombsOfAmascut");
const Tfa = minigame("tfa/Parties.FracturedArchive");
const TfaRaid = minigame("tfa/Raid.FracturedArchive");
const Tob = minigame("tob/Parties.TheatreOfBlood");
const TobLobby = minigame("tob/Lobby.TheatreOfBlood");
const TobShared = minigame("tob/Shared.TheatreOfBlood");
const Cox = minigame("cox/Parties.ChambersOfXeric");
const CoxLobby = minigame("cox/Lobby.ChambersOfXeric");
const CoxShared = minigame("cox/Shared.ChambersOfXeric");
const Gauntlet = minigame("gauntlet/Lobby.Gauntlet");
const GauntletRun = minigame("gauntlet/RunState.Gauntlet");

function object({ core, player }, objectId, [x, y, z = 0], definition = core.ObjectDefinition.forPlayer(objectId, player)) {
  const loc = new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null);
  return PM.emitObjectInteraction({ player, object: loc, objectId, location: loc.getLocation(), sourceLocation: player.getLocation(),
    definition, clickType: 1, handled: false });
}
const moved = ({ core, player, at }) => !player.getLocation().equals(new core.Location(...at));
const teleport = (portal) => ({ at: [3363, 3318], enter: (s) => object(s, Arena.ids.locs[portal], [3363, 3320]) });

/** Each entrance: where the player stands, what they need first, the click, and whether they are in (else: they moved). */
const ENTRANCES = {
  "a Barbarian Assault team": {
    at: [2520, 3571], enter: ({ player }) => Assault.join(player, "attacker"), inside: ({ player }) => Assault.inQueue(player), leave: ({ player }) => Assault.leave(player),
  },
  "a Pest Control lander": { at: [2657, 2639], enter: (s) => object(s, ObjectIdentifiers.GANGPLANK_27, [2658, 2639]) },
  "the Fight Cave": { at: [2438, 5168], enter: (s) => object(s, ObjectIdentifiers.CAVE_ENTRANCE_44, [2437, 5166]) },
  "the Fight Pit's waiting room": { at: [2399, 5177], enter: (s) => object(s, ObjectIdentifiers.HOT_VENT_DOOR_3, [2399, 5176]) },
  "the Inferno": {
    at: [2496, 5115], ready: ({ player }) => player.setAttribute(Inferno.ATTR_SACRIFICED, true), enter: Inferno.jumpIn,
  },
  "TzHaar-Ket-Rak's challenges": { at: [2452, 5145], enter: ({ player }) => KetRak.start(player, 1), inside: ({ player }) => KetRak.challengeOf(player) != null },
  "the Knight Waves": {
    at: [2751, 3507, 2], ready: (s, t) => t.mock.method(WavesCommon, "kingsRansomComplete", () => true),
    enter: ({ player }) => Waves.enterRoom(player), inside: ({ player }) => Waves.sessionOf(player) != null,
  },
  "a Nightmare Zone dream": {
    at: [2605, 3115],
    ready: ({ player }, t) => {
      t.mock.method(DreamCommon, "preparedDream", () => ({ mode: "practice", difficulty: "normal" }));
      t.mock.method(DreamCommon, "unlockedBosses", () => [0, 1, 2, 3, 4]);
    },
    enter: ({ player }) => Dream.start(player), inside: ({ player }) => Dream.dreams.has(player),
  },
  "the Alchemists' Playground": teleport("alchemistsPortal"),
  "the Creature Graveyard": teleport("graveyardPortal"),
  "the Enchanting Chamber": teleport("enchantPortal"),
  "the Telekinetic Theatre": teleport("telekineticPortal"),
  "the Tombs of Amascut": {
    at: [3355, 9120], ready: ({ player }) => { player.setAttribute("toa:entry-warned", true); Toa.createParty(player); }, enter: (s) => object(s, 1, [3355, 9118], { getName: () => "Entry", getInteractions: () => ["Enter"] }),
  },
  "the Chambers of Xeric": {
    at: [1234, 3567],
    ready: ({ player }, t) => {
      const channel = { key: "safe", rankOf: () => 9, ranks: { General: 5 } };
      t.mock.method(CoxShared, "channelOf", () => channel);
      player.setAttribute(CoxShared.ATTR.WARNED, true);
      Cox.create(player, channel);
    },
    enter: ({ player }) => CoxLobby.enterChambers({ player }),
  },
  "the Theatre of Blood": {
    at: [3677, 3219],
    ready: ({ player }, t) => {
      t.mock.method(TobShared, "options", (_player, _title, _yes, answer) => answer());
      for (const attribute of Object.values(TobLobby.ATTR)) player.setAttribute(attribute, true);
      Tob.create(player);
    },
    enter: ({ player }) => TobLobby.useEntrance({ player }),
  },
  "the Gauntlet": {
    at: [3036, 6124, 1], quests: { "Song of the Elves": "complete" },
    ready: ({ player }) => player.setAttribute(Gauntlet.ATTR_SPOKEN_TO_BRYN, true),
    enter: (s) => object(s, 1, [3036, 6125, 1], { getName: () => "The Gauntlet", getInteractions: () => ["Enter"] }),
    inside: ({ player }) => GauntletRun.runOf(player) != null,
  },
  "the Fractured Archive": { at: [4127, 5508], ready: ({ player }) => Tfa.create(player), enter: ({ player }) => TfaRaid.goIn(player) },
};

/** A player at an entrance and someone who fights them, both in the world. */
async function visit(t, at, quests) {
  const skills = { magic: 99, attack: 80, strength: 80, defence: 80 };
  const [mine, foe] = [await scenario(t, { at, skills, ...(quests && { quests }) }), await scenario(t, { at })];
  const lines = [];
  t.mock.method(mine.player, "sendMessage", (line) => { lines.push(line); });
  mine.player.setAutoRetaliate(false);
  return { core: mine.core, player: mine.player, foe: foe.player, lines, at, ticks: mine.ticks };
}

for (const [name, entrance] of Object.entries(ENTRANCES)) {
  test(`entering ${name}: refused during combat with another player, open once it is over`, async (t) => {
    const s = await visit(t, entrance.at, entrance.quests);
    const inside = () => (entrance.inside ?? moved)(s);
    entrance.ready?.(s, t);
    s.player.getCombat().setUnderAttack(s.foe);
    await s.ticks(Entering.FIGHT_TICKS - 1);
    entrance.enter(s);
    assert.deepEqual([s.lines.at(-1), inside()], [Entering.UNDER_ATTACK, false]);
    s.lines.length = 0;
    await s.ticks(1);
    entrance.enter(s);
    for (let i = 0; i < 12 && !inside(); i++) await s.ticks(1);
    assert.equal(inside(), true, s.lines.join(" | "));
    assert.equal(s.lines.includes(Entering.UNDER_ATTACK), false);
    entrance.leave?.(s);
  });
}

test("a Barbarian Assault team doesn't start with a member who is fighting another player", async (t) => {
  const s = await visit(t, [2520, 3571]);
  const others = [];
  for (let i = 0; i < 4; i++) others.push((await scenario(t, { at: s.at })).player);
  const roles = ["attacker", "collector", "defender", "healer", "healer"];
  [s.player, ...others].forEach((player, i) => assert.equal(Assault.join(player, roles[i]), true));
  t.after(() => { for (const player of [s.player, ...others]) if (Assault.inQueue(player)) Assault.leave(player); });
  s.player.getCombat().setUnderAttack(s.foe);
  for (let i = 0; i < 100 && Assault.inQueue(s.player); i++) {
    s.player.getCombat().setUnderAttack(s.foe);
    await s.ticks(1);
  }
  assert.ok(s.lines.includes(Entering.UNDER_ATTACK), s.lines.join(" | "));
  assert.deepEqual([Assault.inQueue(s.player), moved(s), others.every(Assault.inQueue)], [false, false, true]);
});

test("the Fight Pit: its inner door waits for the next fight, and a fight that is over leaves no wait", async (t) => {
  const s = await visit(t, [2399, 5172]);
  const { HOT_VENT_DOOR_2: inner } = ObjectIdentifiers;
  object(s, inner, [2399, 5168]);
  await s.ticks(4);
  assert.deepEqual([s.lines, moved(s)], [["You'll have to wait for the next fight to begin."], false]);

  s.player.moveTo(new s.core.Location(2399, 5160, 0));
  await s.ticks(1);
  s.player.getCombat().setUnderAttack(s.foe);
  object(s, inner, [2399, 5168]); // No fight is on: they may leave.
  s.player.moveTo(new s.core.Location(2399, 5170, 0));
  await s.ticks(1);
  assert.equal(Entering.inPlayerFight(s.player), false);
});

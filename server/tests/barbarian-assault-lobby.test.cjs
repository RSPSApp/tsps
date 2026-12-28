// Run after `yarn build`: node --test tests/barbarian-assault-lobby.test.cjs
// Barbarian Assault's lobby in the whole headless world: a team holds only players who are at the Outpost, and several
// teams play at once, each in its own copy of the arena (Wiki, Barbarian Assault, oldid 15404822: "in an instanced area").
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const data = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
const Lobby = require("../plugins/minigames/barbarianassault/Lobby.BarbarianAssault");
const Match = require("../plugins/minigames/barbarianassault/Match.BarbarianAssault");

const { ATTACKER, COLLECTOR, DEFENDER, HEALER } = data.ROLE;
const ROLES = [ATTACKER, COLLECTOR, DEFENDER, HEALER, ATTACKER];
const OUTPOST = [2534, 3570];
const LUMBRIDGE = [3222, 3218];
const COUNTDOWN = Math.ceil(data.START_COUNTDOWN_SECONDS / 0.6);
const START_TICKS = COUNTDOWN + 2;
const STARTS = `Your team is ready. The game starts in ${data.START_COUNTDOWN_SECONDS} seconds.`;
const WAITS = "A player has left your team. The game waits for another.";
const EQUIPMENT_STATS = 84;

/** `count` players at the ladder, in the world, with the lines they are told. */
async function visitors(t, count) {
  const people = [];
  for (let i = 0; i < count; i++) {
    const s = await scenario(t, { at: OUTPOST });
    s.player.setBotRules({ fullSpeed: true }); // A turn every tick, as a real player gets.
    const lines = [];
    t.mock.method(s.player, "sendMessage", (line) => { lines.push(line); });
    people.push({ ...s, lines });
  }
  t.after(() => {
    for (const { player } of people) {
      if (Lobby.inQueue(player)) Lobby.leave(player);
      Match.matchFor(player)?.finish(false, "");
    }
    Lobby.cancelCountdown();
  });
  await people[0].ticks(1);
  return people;
}

const joinAll = (people, roles = ROLES) => people.map(({ player }, i) => Lobby.join(player, roles[i]));
const playing = ({ player }) => Match.matchFor(player) != null;
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const goTo = ({ core, player }, [x, y]) => player.moveTo(new core.Location(x, y, 0));
/** Steps the world until `held` does, at most `most` ticks. */
async function until({ ticks }, held, most) {
  for (let i = 0; i < most && !held(); i++) await ticks(1);
  return held();
}

test("leaving the Outpost takes a player off the team: the place is free and the team starts without them", async (t) => {
  const people = await visitors(t, 6);
  const [first, gone, third, fourth, fifth, substitute] = people;
  assert.deepEqual(joinAll([first, gone, third, fourth]), [true, true, true, true]);
  goTo(gone, LUMBRIDGE);
  await first.ticks(1);
  assert.equal(Lobby.inQueue(gone.player), false, "off the team");
  assert.equal(gone.lines.at(-1), "You leave the team.");

  assert.equal(Lobby.join(fifth.player, ATTACKER), true);
  await first.ticks(START_TICKS);
  assert.deepEqual([people.some(playing), at(gone)], [false, LUMBRIDGE], "four at the Outpost are no team, and nobody is fetched");

  assert.equal(Lobby.join(substitute.player, COLLECTOR), true, "the free place can be taken");
  await first.ticks(START_TICKS);
  assert.deepEqual(people.map(playing), [true, false, true, true, true, true]);
  assert.deepEqual(at(gone), LUMBRIDGE);
});

test("a player who leaves during the countdown stops it, and the others are told", async (t) => {
  const people = await visitors(t, 5);
  joinAll(people);
  await people[0].ticks(4);
  goTo(people[1], LUMBRIDGE);
  await people[0].ticks(START_TICKS);
  assert.deepEqual([people.some(playing), at(people[1])], [false, LUMBRIDGE]);
  for (const other of [people[0], people[2], people[3], people[4]]) {
    assert.deepEqual([Lobby.inQueue(other.player), other.lines.at(-1)], [true, WAITS]);
  }
});

/** Every way a player leaves, done as their client does it or as the server hears of it. */
const WAYS_OUT = {
  "has landed elsewhere": (s) => goTo(s, LUMBRIDGE),
  "teleports": ({ core, player }) => core.TeleportHandler.teleport(player, new core.Location(...LUMBRIDGE, 0), core.TeleportType.NORMAL, false),
  "clicks the logout button": ({ core, player }) => core.World.queueLogoutRequest(player),
  "loses the connection": ({ core, player }) => core.World.getRemovePlayerQueue().push(player),
  "dies": ({ player }) => player.setHitpoints(0),
};
for (const [how, leaves] of Object.entries(WAYS_OUT)) for (const left of [2, 1]) {
  test(`a player who ${how} ${left === 1 ? "on the tick the game starts" : "the tick before"} keeps the game from starting`, async (t) => {
    const people = await visitors(t, 5);
    const [first, gone] = people;
    joinAll(people);
    await first.ticks(COUNTDOWN - left);
    assert.equal(people.some(playing), false);
    leaves(gone);
    for (let i = 0; i < 6; i++) {
      await first.ticks(1);
      assert.equal(people.some(playing), false, `nobody is moved in, not even for a tick (${i + 1})`);
    }
    assert.equal(Lobby.inQueue(gone.player), false);
    for (const other of people.filter((s) => s !== gone)) {
      assert.deepEqual([Lobby.inQueue(other.player), other.lines.slice(1)], [true, [STARTS, WAITS]], "told once");
    }
  });
}

test("a pet that turns up after joining keeps its owner out, not the rest of the team", async (t) => {
  const people = await visitors(t, 5);
  const [first, gone] = people, { core, player } = gone;
  joinAll(people);
  await first.ticks(COUNTDOWN - 2);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.OLMLET, 1), false);
  await first.ticks(6);
  assert.deepEqual([people.some(playing), Lobby.inQueue(player), player.getInventory().getAmount(core.ItemIdentifiers.OLMLET)], [false, false, 1]);
  assert.ok(gone.lines.includes("The barbarians don't want you to take your follower in."));
  assert.ok(people.filter((s) => s !== gone).every((s) => Lobby.inQueue(s.player)), "the others wait on");
});
test("a player whose connection is gone leaves the team, although a fight keeps them in the world", async (t) => {
  const people = await visitors(t, 5);
  const [first, gone] = people;
  const { core, player } = gone;
  joinAll(people);
  await first.ticks(COUNTDOWN - 12);
  player.getCombat().setUnderAttack(core.NPC.create(core.NpcIdentifiers.BARBARIAN, player.getLocation().clone()));
  assert.ok(player.inLogoutCombat(), "they have just been hit");
  core.World.getRemovePlayerQueue().push(player);
  await first.ticks(12);
  assert.equal(core.World.getPlayers().get(player.getIndex()), player, "still in the world as the game would start");
  assert.deepEqual([people.some(playing), Lobby.inQueue(player), first.lines.at(-1)], [false, false, WAITS]);
});

test("a role taken at the ladder is given up by walking away", async (t) => {
  const [s] = await visitors(t, 1);
  const joined = await s.run(async (sdk) => {
    await sdk.client.actions.interactLoc(/ladder/i, "Climb-down", { timeoutTicks: 20 });
    await sdk.client.actions.navigateDialog([/Attacker/], { timeoutTicks: 20 });
  }, { maxTicks: 80 });
  assert.equal(joined.reached, true, joined.why);
  assert.deepEqual([Lobby.inQueue(s.player), s.lines.at(-1)], [true, "You join the team as Attacker (1/5)."]);

  const { maxY } = data.LOBBY_BOUNDS;
  let last = null; // the last tile they were still on the team
  await s.run((sdk) => sdk.client.actions.walkTo(2518, maxY + 6, 1, { timeoutTicks: 100 }), {
    maxTicks: 160, until: () => { if (Lobby.inQueue(s.player)) last = at(s); return !Lobby.inQueue(s.player); },
  });
  assert.deepEqual([last[1] <= maxY, at(s)[1] > maxY, s.lines.at(-1)], [true, true, "You leave the team."]);
});

test("the start closes any window that is still open", async (t) => {
  const people = await visitors(t, 5);
  const { player } = people[0];
  joinAll(people);
  await people[0].ticks(COUNTDOWN - 1);
  player.getPacketSender().sendInterface(EQUIPMENT_STATS);
  assert.equal(player.getInterfaceId(), EQUIPMENT_STATS);
  await people[0].ticks(2);
  assert.deepEqual([people.every(playing), player.getInterfaceId()], [true, -1]);
});

test("the Outpost stays an ordinary place: standing there is being in no area", async (t) => {
  const [s] = await visitors(t, 1);
  assert.equal(s.player.getArea(), null);
});

test("nobody joins a team from elsewhere, with a role prompt left open", async (t) => {
  const [s] = await visitors(t, 1);
  goTo(s, LUMBRIDGE);
  await s.ticks(1);
  assert.deepEqual([Lobby.join(s.player, ATTACKER), Lobby.inQueue(s.player)], [false, false]);
});

test("a second team plays while the first does, each in its own copy of the arena", async (t) => {
  const people = await visitors(t, 10);
  const [one, two] = [people.slice(0, 5), people.slice(5)];
  joinAll(one);
  await one[0].ticks(START_TICKS);
  assert.ok(one.every(playing));
  assert.deepEqual(joinAll(two), [true, true, true, true, true]);
  await one[0].ticks(START_TICKS);
  assert.ok(two.every(playing));

  const [first, second] = [Match.matchFor(one[0].player), Match.matchFor(two[0].player)];
  assert.notEqual(first, second);
  for (const [team, match] of [[one, first], [two, second]]) {
    for (const { player } of team) assert.deepEqual([Match.matchFor(player) === match, player.getPrivateArea() === match.area], [true, true]);
    for (const npc of match.npcs) assert.equal(npc.getPrivateArea(), match.area);
    const targets = () => [...match.npcs].map((npc) => npc.getCombat().getTarget()).filter(Boolean);
    assert.ok(await until(one[0], () => targets().length > 0, 60), "its Penance fight");
    assert.ok(targets().every((player) => Match.matchFor(player) === match), "only their own team");
  }
  const traps = (match) => match.traps.map((trap) => one[0].core.World.getObjects().includes(trap.object));
  assert.deepEqual([traps(first), traps(second)], [[true, true], [true, true]], "both arenas have their traps");

  goTo(one[0], LUMBRIDGE); // One of the first team leaves: their game is lost.
  await one[0].ticks(1);
  assert.deepEqual([first.ended, one.some(playing), two.every(playing), second.ended], [true, false, true, false]);
  assert.deepEqual(traps(second), [true, true], "the first game's end leaves the second's traps");
  assert.deepEqual(one.slice(1).map((s) => at(s)), one.slice(1).map(() => [data.SURFACE_RETURN.x, data.SURFACE_RETURN.y]));
});

test("two games on different waves keep their own Penance's strength", async (t) => {
  const people = await visitors(t, 10);
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const id = data.PENANCE_IDS.fighter[8]; // Waves 9 and 10 share their monsters' ids.
  const before = JSON.stringify([NpcDefinition.forId(id).getHitpoints(), NpcDefinition.forId(id).getStats(), NpcDefinition.forId(id).getCombatLevel()]);
  const api = { core: people[0].core, emitCustomEvent() {} };
  const matches = [9, 10].map((wave, i) => {
    const match = new Match.BarbarianAssaultMatch(api, people.slice(i * 5, i * 5 + 5).map(({ player }, role) => [player, ROLES[role]]), () => {});
    match.wave = wave;
    match.start();
    return match;
  });
  const fighters = matches.map((match) => [...match.npcs].find((npc) => match.npcMeta.get(npc).type === "fighter"));
  assert.deepEqual(fighters.map((npc) => npc.getId()), [id, id]);
  assert.deepEqual(fighters.map((npc) => npc.getMaxHitpoints()), [9, 10].map((wave) => data.WAVES[wave].fighter.hp));
  assert.deepEqual(fighters.map((npc) => npc.getCurrentDefinition().getStats().slice(0, 3)), [[69, 69, 69], [75, 75, 75]]);
  assert.equal(JSON.stringify([NpcDefinition.forId(id).getHitpoints(), NpcDefinition.forId(id).getStats(), NpcDefinition.forId(id).getCombatLevel()]), before,
    "the monster's own definition is untouched");

  const last = matches[1]; // The Queen's own spawn: a fighter turned into one, with the spawn's levels.
  last.spawnQueen();
  last.queenNextSpawn = last.elapsedTicks;
  last.processQueen();
  const spawn = [...last.npcs].find((npc) => last.npcMeta.get(npc).type === "queenspawn");
  assert.deepEqual([spawn.getCurrentDefinition().getStats(), spawn.getHitpoints(), spawn.getMaxHitpoints()],
    [NpcDefinition.forId(data.NPC.QUEEN_SPAWN).getStats(), 30, 30]);
});

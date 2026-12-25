// Run after `yarn build`: node --test tests/cox-bosses-walk.test.cjs
// Tekton gets back to his anvil and Vasa Nistirio to his crystals and the middle while raiders keep hitting them, in a
// real raid with real clicks: a hit used to give them a combat target, and the combat cleared their walk on every tick
// that target was in reach. Ticks from rsprox 234/00820 and 235/03389.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const unit = (name) => require(`../plugins/minigames/cox/${name}.ChambersOfXeric`);

const WHIP = 4151;
const TURNS = ["NORTH", "EAST", "SOUTH", "WEST"];
const TEKTON = { WALKING: 7541, FIGHTING: 7542, ENRAGED_WALKING: 7543, ENRAGED_FIGHTING: 7544, ANVIL: 7545 };

before(() => cox.start());

/** `size` raiders in a raid that has this room, in this version and turn if given. */
async function raidWith(t, key, size, { challenge = false, variant, entry } = {}) {
  const Layout = unit("Layout");
  let layout;
  let chunk;
  while (!chunk) {
    layout = challenge ? Layout.challengeLayout() : Layout.normalLayout();
    chunk = layout.floors.flat().find((each) => each.room === key);
  }
  if (entry) Object.assign(chunk, { variant, entry });
  const picked = t.mock.method(Layout, "forPool", () => layout);
  const made = await cox.party(t, size, { challenge });
  picked.mock.restore();
  return { ...made, room: cox.room(made.raid, key) };
}

function wear({ player }, id) {
  player.getEquipment().setItem(cox.core.Equipment.WEAPON_SLOT, new cox.core.Item(id));
  WeaponInterfaceManager.assign(player);
}

/** Every tile one can walk to from this one, inside the raid, by its text. */
function joined(raid, from) {
  const { RegionManager } = cox.core;
  const found = new Map([[from.toString(), from]]);
  for (const tile of found.values()) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const next = tile.transform(x, y);
    if (!found.has(next.toString()) && next.getDistance(from) < 40 && RegionManager.canMovestart(tile, next, 1, 1, raid.map)) found.set(next.toString(), next);
  }
  return found;
}

/** Tiles of Tekton's room 8 to 14 tiles from his anvil that one can walk to from there. */
function inTheOpen(raid, room) {
  return [...joined(raid, sides(raid, room.tekton)[0]).values()].filter((tile) => {
    const distance = tile.getDistance(room.home.transform(1, 1));
    return distance >= 8 && distance <= 14 && raid.roomAt(tile) === room && tile.getDistance(room.safeTile) > 3;
  });
}

/** Of those the most open first, and none near another. */
function away(raid, room) {
  const tiles = inTheOpen(raid, room);
  const open = (tile) => tiles.filter((other) => other.getDistance(tile) <= 5).length;
  const far = [...tiles].sort((a, b) => open(b) - open(a));
  const picked = [];
  for (const tile of far) if (picked.every((other) => other.getDistance(tile) > 6)) picked.push(tile);
  assert.ok(picked.length >= 2, `${picked.length} open places`);
  return picked;
}

/** The Attack option on it, as the client sends it. */
function attack(client, npc) {
  const clickType = npc.getCurrentDefinition(client.player).getActions().indexOf("Attack") + 1;
  if (clickType > 0) client.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
}

/** Free tiles along the sides of an NPC. */
function sides(raid, npc, away = 1) {
  const { Location, RegionManager } = cox.core;
  const at = npc.getLocation();
  const size = npc.getSize();
  const tiles = [];
  for (let along = 0; along < size; along++) for (const [x, y] of [[-away, along], [size - 1 + away, along], [along, -away], [along, size - 1 + away]]) {
    const tile = new Location(at.getX() + x, at.getY() + y, at.getZ());
    if (!RegionManager.blocked(tile, raid.map)) tiles.push(tile);
  }
  return tiles;
}

/** Counts the hits that land on an NPC, the 0s too. */
function countHits(npc) {
  const count = { hits: 0 };
  const take = npc.decrementHealth.bind(npc);
  npc.decrementHealth = (hit) => {
    count.hits++;
    return take(hit);
  };
  return count;
}

/**
 * `n` ticks in which every raider, healed after each, attacks `target()` whenever they are not at it already. One entry
 * for each stage the room went through: its state, how many ticks it took, where the boss was, whether he stepped on each
 * tick and how many hits he took.
 */
function play(room, npc, clients, n, target = () => npc, each = () => {}) {
  const stages = [];
  const count = countHits(npc);
  for (let i = 0; i < n; i++) {
    const from = npc.getLocation().clone();
    const before = count.hits;
    cox.ticks(1);
    if (stages.at(-1)?.state !== room.state) stages.push({ state: room.state, ticks: 0, steps: [], hits: 0 });
    const stage = stages.at(-1);
    stage.ticks++;
    stage.at = npc.getLocation().clone();
    stage.steps.push(!npc.getLocation().equals(from));
    stage.hits += count.hits - before;
    for (const { player } of clients) player.setHitpoints(99);
    each(i);
    const wanted = target();
    if (wanted) for (const client of clients) if (client.player.getCombat().getTarget() !== wanted) attack(client, wanted);
  }
  return stages;
}

/** The raiders wait in the open while Tekton mends, and go for him from when he reaches them. */
function lure(raid, room, clients, spot) {
  // 3 tiles apart: his sparks burn everyone within a tile, and six on one raider can kill.
  const spots = [];
  const open = inTheOpen(raid, room).sort((a, b) => a.getDistance(spot) - b.getDistance(spot));
  for (const tile of open) if (spots.every((other) => other.getDistance(tile) >= 3)) spots.push(tile);
  assert.ok(spots.length >= clients.length, `${spots.length} places`);
  return () => {
    if (!["anvil", "rising"].includes(room.state)) return;
    clients.forEach(({ player }, i) => {
      if (player.getLocation().equals(spots[i])) return;
      player.getCombat().reset();
      player.moveTo(spots[i]);
    });
  };
}
const upAndAbout = (room, npc) => () => (["fighting", "returning"].includes(room.state) ? npc : null);

for (const challenge of [false, true]) {
  const mode = challenge ? "Challenge Mode" : "a normal raid";

  test(`Tekton goes back to his anvil and comes out enraged, hit all the way, in ${mode}`, async (t) => {
    const { raid, room, clients } = await raidWith(t, "TEKTON", 3, { challenge });
    const npc = room.tekton;
    const anvil = npc.getLocation().clone();
    const [spot] = away(raid, room);
    clients.forEach((client) => wear(client, WHIP));
    cox.place(clients[0], sides(raid, npc)[0]); // wakes him
    cox.until(() => room.state === "rising");
    const swings = t.mock.method(room, "swing");
    const forms = [];
    const healed = [];
    const heal = npc.heal.bind(npc);
    npc.heal = (amount) => { healed.push(amount); return heal(amount); };
    const waiting = lure(raid, room, clients, spot);
    const stages = play(room, npc, clients, 600, upAndAbout(room, npc), () => {
      waiting();
      npc.setHitpoints(Math.floor(npc.getMaxHitpoints() * 0.8)); // room to be healed in
      if (forms.at(-1) !== npc.getNpcTransformationId()) forms.push(npc.getNpcTransformationId());
    });
    const walks = stages.filter(({ state }, i) => state === "returning" && stages[i + 1]);
    assert.ok(walks.length >= 4, `${walks.length} walks home in 600 ticks: ${stages.map(({ state, ticks }) => `${state} ${ticks}`)}`);
    assert.ok(walks.filter(({ hits }) => hits > 0).length >= 3, `hit on his way: ${walks.map(({ hits }) => hits)}`);
    for (const { steps, at } of walks) {
      assert.ok(at.equals(anvil), "at his anvil");
      // Turned away on the tick of his last swing, his first step 2 ticks later, then one a tick; at the anvil the tick after.
      assert.match(steps.map(Number).join(""), /^001{5,}$/);
    }
    assert.ok(healed.length > 0, "and mends");
    const repairs = stages.filter(({ state }, i) => state === "anvil" && stages[i + 1]);
    assert.ok(repairs.length >= 4 && repairs.every(({ ticks }) => [12, 15, 18, 21].includes(ticks)), `repairs of ${repairs.map(({ ticks }) => ticks)} ticks`);
    assert.ok(room.anvilVisits >= repairs.length);
    // Walking, fighting, walking, at his anvil, then enraged until his sixth swing.
    assert.deepEqual(forms.slice(forms.indexOf(TEKTON.WALKING), forms.indexOf(TEKTON.WALKING) + 8),
      [TEKTON.WALKING, TEKTON.FIGHTING, TEKTON.WALKING, TEKTON.ANVIL, TEKTON.ENRAGED_WALKING, TEKTON.ENRAGED_FIGHTING, TEKTON.FIGHTING, TEKTON.WALKING]);
    assert.ok(swings.mock.callCount() > 9 + 16 * 2, `${swings.mock.callCount()} swings`);
  });

  test(`Vasa reaches his crystals and the middle again, hit all the way, in ${mode}`, async (t) => {
    const { raid, room, clients } = await raidWith(t, "VASA_NISTIRIO", 3, { challenge });
    const npc = room.vasa;
    const middle = npc.getLocation().clone();
    const spots = sides(raid, npc);
    clients.forEach((client, i) => { wear(client, WHIP); cox.place(client, spots[(i * 5) % spots.length]); });
    const healed = [];
    const heal = npc.heal.bind(npc);
    npc.heal = (amount) => { if (amount > 1) healed.push(amount); return heal(amount); };
    let before;
    // They leave the crystal alone, so he is done with it when its timer is.
    const stages = play(room, npc, clients, 620, () => (["walking", "returning"].includes(room.state) ? npc : null), () => {
      if (room.state === "siphoning") {
        before ??= npc.getHitpoints();
        assert.ok(npc.getHitpoints() >= before, "nothing hurts him at a crystal");
      } else {
        before = undefined;
        npc.setHitpoints(Math.floor(npc.getMaxHitpoints() / 4));
      }
    });
    const of = (state) => stages.filter((stage, i) => stage.state === state && stages[i + 1]);
    assert.ok(of("siphoning").length >= 4, `${of("siphoning").length} crystals in 620 ticks: ${stages.map(({ state, ticks }) => `${state} ${ticks}`)}`);
    assert.ok(of("walking").some(({ hits }) => hits > 0) && of("returning").some(({ hits }) => hits > 0), "hit on his way");
    for (const { ticks } of of("siphoning")) assert.ok(ticks === 66 || ticks === 67, `${ticks} ticks at a crystal`);
    for (const { at, steps } of of("returning")) {
      assert.ok(at.equals(middle), "in the middle again");
      assert.ok(steps.indexOf(true) <= 2, `first step after ${steps.indexOf(true)} ticks`);
    }
    for (const { ticks } of of("walking")) assert.ok(ticks < 30, `${ticks} ticks to a crystal`);
    assert.ok(room.teleports >= 5, `${room.teleports} specials`);
    // 1% of his hitpoints every 2 ticks, all of it back when the timer ends.
    const share = Math.floor(npc.getMaxHitpoints() * 0.01);
    assert.ok(healed.length >= 4 && healed.every((amount) => amount === share * 33 || amount === share * 34), `healed ${healed} at ${share} a time`);
  });
}

test("a crystal felled while Vasa siphons it heals him nothing, and he goes for the next one", async (t) => {
  const { raid, room, clients } = await raidWith(t, "VASA_NISTIRIO", 3);
  const npc = room.vasa;
  const spots = sides(raid, npc);
  clients.forEach((client, i) => { wear(client, WHIP); cox.place(client, spots[i * 5]); });
  const felled = [];
  const stages = play(room, npc, clients, 400, () => {
    if (room.state === "siphoning") return room.crystals[room.current];
    return ["walking", "returning"].includes(room.state) ? npc : null;
  }, () => {
    const crystal = room.crystals[room.current];
    npc.setHitpoints(1000);
    if (room.state !== "siphoning" || !crystal?.isRegistered() || crystal.getHitpoints() <= 0) return;
    if (crystal.getHitpoints() < crystal.getMaxHitpoints() && felled.at(-1) !== crystal) { felled.push(crystal); crystal.setHitpoints(1); }
  });
  assert.ok(felled.length >= 3, `${felled.length} crystals felled`);
  assert.ok(npc.getHitpoints() <= 1000);
  const after = stages.filter(({ state }, i) => stages[i - 1]?.state === "siphoning" && state === "returning");
  assert.ok(after.length >= 3);
  assert.ok(stages.filter(({ state }) => state === "siphoning").length >= 3, "on to the next");
});

test("raiders in their way or under them do not hold them up", async (t) => {
  for (const key of ["TEKTON", "VASA_NISTIRIO"]) {
    const { raid, room, clients } = await raidWith(t, key, 3);
    const npc = room.tekton ?? room.vasa;
    const spots = sides(raid, npc);
    clients.forEach((client, i) => { client.player.setAutoRetaliate(false); cox.place(client, spots[i * 4]); });
    const walking = key === "TEKTON" ? ["returning"] : ["walking", "returning"];
    const waiting = key === "TEKTON" ? lure(raid, room, clients, away(raid, room)[0]) : () => {};
    let under = 0;
    const stages = play(room, npc, clients, 400, () => null, () => {
      waiting();
      if (!walking.includes(room.state)) {
        // Tekton only swings at whoever is beside him.
        if (room.state === "fighting" && !room.reachable().length) clients[0].player.moveTo(sides(raid, npc)[0]);
        return;
      }
      // One right in front of him, one under him, one where he is going.
      const goal = room.state === "returning" ? room.home : room.crystals[room.current].getLocation();
      const at = npc.getLocation();
      const step = [Math.sign(goal.getX() - at.getX()), Math.sign(goal.getY() - at.getY())];
      const ahead = at.transform(step[0] > 0 ? npc.getSize() : step[0], step[1] > 0 ? npc.getSize() : step[1]);
      if (!cox.core.RegionManager.blocked(ahead, raid.map)) clients[0].player.moveTo(ahead);
      clients[1].player.moveTo(at.transform(1, 1));
      if (room.state === "returning") clients[2].player.moveTo(room.home.transform(1, 1));
      under++;
    });
    const walks = stages.filter(({ state }, i) => walking.includes(state) && stages[i + 1]);
    assert.ok(walks.length >= 3 && under > 20, `${key}: ${walks.length} walks, ${under} ticks`);
    for (const { ticks, state } of walks) assert.ok(ticks < 32, `${key} ${state} for ${ticks} ticks`);
  }
});

test("Tekton follows a raider who keeps moving, and gets to one who stands under him", async (t) => {
  const { raid, room, clients: [client] } = await raidWith(t, "TEKTON", 1);
  const { player } = client;
  const npc = room.tekton;
  const [first, second] = away(raid, room);
  cox.place(client, sides(raid, npc)[0]);
  cox.until(() => room.state === "rising");
  player.moveTo(first);
  cox.until(() => room.state === "engaging");
  // Walking to and fro between two places in the open: he comes after them, never still for long, and does not give up.
  let stood = 0;
  let goal = second;
  for (let i = 0; i < 60 && room.state !== "fighting"; i++) {
    player.setHitpoints(99);
    if (player.getLocation().getDistance(goal) <= 1) goal = goal === first ? second : first;
    cox.core.PathFinder.calculateWalkRoute(player, goal.getX(), goal.getY());
    const at = npc.getLocation().clone();
    cox.ticks(1);
    assert.notEqual(room.state, "returning", `gave up after ${i} ticks`);
    stood = npc.getLocation().equals(at) ? stood + 1 : 0;
    assert.ok(stood <= 2 || room.state === "fighting", `stood still for ${stood} ticks`);
  }
  player.getMovementQueue().reset();
  const until = (state, most) => {
    for (let i = 0; i < most && room.state !== state; i++) { player.setHitpoints(99); cox.ticks(1); }
    assert.equal(room.state, state);
  };
  until("fighting", 40);

  // Under him as he walks, then still: he stops beside them.
  room.retreat();
  until("anvil", 60);
  player.moveTo(first);
  until("engaging", 40);
  for (let i = 0; i < 5; i++) {
    player.moveTo(npc.getLocation().transform(1, 1));
    player.setHitpoints(99);
    cox.ticks(1);
  }
  until("fighting", 20);
  assert.ok(room.reachable().includes(player));
});

test("Anvil No More is for a Tekton felled before his second visit to the anvil", async (t) => {
  for (const visits of [1, 2]) {
    const { raid, room, clients } = await raidWith(t, "TEKTON", 3);
    const npc = room.tekton;
    const done = t.mock.method(unit("CombatAchievements"), "complete", () => {});
    const waiting = lure(raid, room, clients, away(raid, room)[0]);
    clients.forEach((client) => wear(client, WHIP));
    cox.place(clients[0], sides(raid, npc)[0]);
    cox.until(() => room.state === "rising");
    let felling = false;
    play(room, npc, clients, 600, upAndAbout(room, npc), () => {
      waiting();
      felling ||= room.anvilVisits === visits && room.state === "fighting";
      if (npc.getHitpoints() <= 0 || !npc.isRegistered()) return;
      npc.setHitpoints(felling ? 1 : npc.getMaxHitpoints());
      if (felling) npc.setCurrentLevels(cox.core.Skill.DEFENCE, 1);
    });
    assert.ok(!npc.isRegistered(), "he fell");
    assert.equal(room.anvilVisits, visits, "visits");
    assert.equal(done.mock.calls.some(({ arguments: [, task] }) => task === "Anvil No More"), visits < 2, `${visits} visits`);
    done.mock.restore();
  }
});

test("Vasa's special puts nobody on a tile shut in by walls nor a far one beside him, in any version and turn of the room", async (t) => {
  const wrong = new Set();
  for (const variant of [0, 1, 2]) for (const entry of TURNS) {
    const { raid, room, clients, party } = await raidWith(t, "VASA_NISTIRIO", 2, { variant, entry });
    const middle = room.centre();
    const tiles = joined(raid, middle);
    const [near, far] = [new Set(), new Set()];
    clients.forEach((client, i) => cox.place(client, sides(raid, room.vasa)[i]));
    for (let i = 0; i < 400; i++) {
      for (const { player } of clients) player.setHitpoints(99);
      room.teleport();
      for (const [[player], seen, least, most] of [[room.near, near, 3, 3], [room.far, far, 10, 14]]) {
        const tile = player.getLocation();
        const distance = tile.getDistance(middle);
        seen.add(tile.toString());
        if (!tiles.has(tile.toString())) wrong.add(`version ${variant} heading ${entry}: shut in, ${tile.getX() - middle.getX()},${tile.getY() - middle.getY()} from the middle`);
        if (distance < least || distance > most) wrong.add(`version ${variant} heading ${entry}: ${distance} from the middle, not ${least} to ${most}`);
      }
    }
    assert.ok(near.size > 15 && far.size > 50, `${near.size} and ${far.size} tiles`);
    cox.Parties.disband(party);
    for (const { player } of clients) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    cox.ticks(6);
  }
  assert.deepEqual([...wrong], []);
});

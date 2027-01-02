// Run after `yarn build`: node --test tests/cox-bosses-walk.test.cjs
// Tekton gets back to his anvil and Vasa Nistirio to his crystals and the middle while raiders keep hitting them, in a
// real raid with real clicks: a hit used to give them a combat target, and the combat cleared their walk on every tick
// that target was in reach. Ticks from rsprox 234/00820 and 235/03389.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const unit = (name) => require(`../plugins/minigames/cox/${name}.ChambersOfXeric`);

const WHIP = 4151;
const BONES = 526; // a raider who dies leaves them
const OVERLOAD = 20996; // one in every lot of Vasa's supplies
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
    let swings = 0;
    const play1 = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => {
      if ([7482, 7483, 7484, 7492, 7493, 7494].includes(animation.getId())) swings++;
      return play1(animation);
    };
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
    assert.ok(swings > 9 + 16 * 2, `${swings} swings`);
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

/** A walk click on this tile. */
function walkTo(client, tile) {
  client.connection.dispatch([{ type: "move", worldX: tile.getX(), worldY: tile.getY(), modifierFlags: 0, run: false }]);
}

test("whoever is under Tekton as he plants himself walks out from any of his tiles, while he fights on", async (t) => {
  const { raid, room, clients: [beside, under] } = await raidWith(t, "TEKTON", 2);
  const npc = room.tekton;
  for (const client of [beside, under]) client.player.setAutoRetaliate(false);
  cox.place(beside, sides(raid, npc)[0]);
  cox.until(() => room.state === "rising");
  const outcome = [];
  const beneath = () => {
    const [at, his] = [under.player.getLocation(), npc.getLocation()];
    return at.getX() >= his.getX() && at.getX() < his.getX() + 4 && at.getY() >= his.getY() && at.getY() < his.getY() + 4;
  };
  // In the open, and at his anvil, where some of his sides are walls.
  for (const place of [away(raid, room)[0], room.home.clone()]) for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
    room.solid(false);
    npc.getMovementQueue().reset();
    npc.moveTo(place.clone());
    const [spot] = sides(raid, npc);
    const open = sides(raid, npc).some((tile) => Math.abs(tile.getX() - place.getX() - x) + Math.abs(tile.getY() - place.getY() - y) === 1);
    beside.player.moveTo(spot);
    under.player.moveTo(place.transform(x, y));
    Object.assign(room, { state: "engaging", target: beside.player, searching: 0, enraged: false, repaired: true });
    cox.ticks(1);
    assert.equal(room.state, "fighting");
    // One at his edge doesn't keep his block away (rsprox 234/00820 t2790).
    if (open !== Boolean(room.block)) outcome.push(`${x},${y}: his block ${room.block ? "is there" : "waits"}`);
    walkTo(under, spot);
    let ticks = 0;
    for (; ticks < 40 && beneath(); ticks++) {
      for (const { player } of [beside, under]) player.setHitpoints(99);
      cox.ticks(1);
    }
    if (ticks > 8) outcome.push(`${x},${y}: under him for ${ticks} ticks`);
    cox.ticks(1);
    assert.equal(room.state, "fighting", "the other raider keeps him");
    assert.ok(room.block, "his block stands once they are out");
  }
  assert.deepEqual(outcome, []);
});

test("Vasa's blast takes all but 5 of more than 99 hitpoints, and Vengeance and a ring of recoil answer it", async (t) => {
  for (const [hitpoints, vengeance, ring] of [[99, false, false], [118, false, false], [118, true, false], [118, false, true], [118, true, true]]) {
    const { raid, room, clients: [client] } = await raidWith(t, "VASA_NISTIRIO", 1);
    const { player } = client;
    const { vasa } = room;
    player.setAutoRetaliate(false);
    cox.place(client, sides(raid, vasa)[0]);
    cox.until(() => room.state === "special" && room.teleports === 1, 60);
    // They ate on the way: the blast's sum is taken as he teleports them (rsprox 234/03285 t15761-15770: 118, then 21 after a hit cut by 15%).
    player.setHitpoints(hitpoints);
    room.blast = 0;
    room.teleport();
    if (vengeance) player.setHasVengeance(true);
    if (ring) player.getEquipment().setItem(cox.core.Equipment.RING_SLOT, new cox.core.Item(2550));
    vasa.setFlag("combat:no-regen"); // his own hitpoint back, every 100 ticks, is not the rebounds'
    const full = vasa.getHitpoints();
    cox.until(() => player.getHitpoints() < hitpoints, 20);
    assert.equal(player.getHitpoints(), 5, `${hitpoints} hitpoints`);
    cox.ticks(2);
    const took = hitpoints - 5;
    const back = (vengeance ? Math.floor(took * 0.75) : 0) + (ring ? Math.floor(took / 10) + 1 : 0);
    assert.equal(full - vasa.getHitpoints(), back, `Vengeance ${vengeance}, ring ${ring}`);
    assert.equal(player.hasVengeanceReturn(), false, "spent");
  }
});

// rsprox capture (solo): at the teleport a raider a tile outside the fire stayed where they were.
test("Vasa's special leaves a raider outside the fire alone, in any version and turn of the room", async (t) => {
  for (const variant of [0, 1, 2]) for (const entry of TURNS) {
    const { raid, room, clients: [inside, outside], party } = await raidWith(t, "VASA_NISTIRIO", 2, { variant, entry });
    const middle = room.centre();
    cox.place(inside, sides(raid, room.vasa)[0]);
    cox.until(() => room.fire, 60);
    const doorstep = sides(raid, { getLocation: () => room.fire.getLocation(), getSize: () => 2 }).sort((a, b) => b.getDistance(middle) - a.getDistance(middle))[0];
    outside.player.moveTo(doorstep);
    assert.ok(!joined(raid, middle).has(doorstep.toString()), "on the fire's far side");
    cox.until(() => room.teleports === 1, 20);
    assert.ok(![...room.near, ...room.far].includes(outside.player), `version ${variant} heading ${entry}`);
    assert.ok([...room.near, ...room.far].includes(inside.player));
    cox.Parties.disband(party);
    for (const { player } of [inside, outside]) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    cox.ticks(6);
  }
});

// rsprox captures: beside the crystal on the side of the next corner clockwise (STAND in the plugin).
test("Vasa gets to his place at every crystal by a clear way, in any version and turn of the room", async (t) => {
  const wrong = [];
  for (const variant of [0, 1, 2]) for (const entry of TURNS) {
    const { raid, room, clients: [client], party } = await raidWith(t, "VASA_NISTIRIO", 1, { variant, entry });
    cox.place(client, sides(raid, room.vasa)[0]);
    cox.until(() => room.state === "aiming", 60);
    for (const corner of [0, 1, 2, 3]) {
      room.state = "idle"; // nothing of the room's while he is put back
      room.vasa.moveTo(room.home.clone());
      room.vasa.getMovementQueue().reset();
      client.player.setHitpoints(99);
      cox.ticks(2);
      if (!room.crystals[corner]) room.lightCrystal(corner);
      room.current = null;
      const straight = t.mock.method(unit("Shared"), "walkStraight");
      const live = [0, 1, 2, 3].filter((index) => room.crystals[index]);
      for (const index of live) if (index !== corner) { room.removeNpc(room.crystals[index]); room.crystals[index] = null; }
      // Chosen from the room's own tick, on its next pulse.
      Object.assign(room, { state: "aiming", pulse: 3 });
      for (let i = 0; i < 40 && room.state !== "siphoning"; i++) { client.player.setHitpoints(99); cox.ticks(1); }
      const stand = room.standAt(corner);
      const off = [room.vasa.getLocation().getX() - stand.getX(), room.vasa.getLocation().getY() - stand.getY()];
      const forced = straight.mock.calls.filter(({ arguments: [npc] }) => npc === room.vasa).length;
      straight.mock.restore();
      if (room.current !== corner || room.state !== "siphoning" || Math.abs(off[0]) > 1 || Math.abs(off[1]) > 1 || forced) {
        wrong.push(`version ${variant} heading ${entry} corner ${corner}: ${room.state}, ${off} off, ${forced} steps through walls`);
      }
      room.vasa.setTakesNoDamage(false);
      room.vasa.setNpcTransformationId(7566);
    }
    cox.Parties.disband(party);
    client.player.getForcedLogoutTimer().start(0);
    client.player.requestLogout();
    cox.ticks(6);
  }
  assert.deepEqual(wrong, []);
});

test("Vasa's boulders can do the 40 of rsprox 234/00820 t2241 at that party's scale", async (t) => {
  const { raid, room, clients: [client] } = await raidWith(t, "VASA_NISTIRIO", 1);
  const strikes = t.mock.method(cox.Shared, "strike", () => ({ getTotalDamage: () => 0 }));
  cox.place(client, sides(raid, room.vasa)[0]);
  cox.until(() => { client.player.setHitpoints(99); return strikes.mock.callCount() > 0; }, 80);
  const [npc, , style, most] = strikes.mock.calls[0].arguments;
  assert.deepEqual([npc, style], [room.vasa, "ranged"]);
  // Its Tekton had 8,400 hitpoints: 54 raiders. A solo raid's boulder is at its base.
  const Monsters = unit("Monsters");
  const scaled = Monsters.scale(npc.getId(), { size: 54, challenge: false, maxCombat: 126, maxHitpoints: 99, averageMining: 99 });
  const big = { getId: () => npc.getId(), getDefinition: () => ({ getStats: () => scaled.stats }) };
  assert.ok(Monsters.maxHitFor(big, most, Monsters.LEVELS.RANGED) >= 40, `${most} alone`);
});

// A boss felled by what a rebound returned, with no raider's own hit on record, is nobody's kill and leaves nothing (Wiki,
// Ring of recoil), but his room is done all the same.

/** `each()` before every tick, until `done()`. */
function tickUntil(done, each, most) {
  for (let i = 0; i < most && !done(); i++) {
    each();
    cox.ticks(1);
  }
  assert.ok(done(), "in time");
}

const dead = (npc) => npc.getHitpoints() <= 0;
const heal = (clients) => { for (const { player } of clients) if (!dead(player)) player.setHitpoints(99); };
/** Vasa chooses no crystal: he goes on throwing from the middle. */
const holdVasa = (room) => { room.pulse = 0; };
const wearRecoil = ({ player }) => player.getEquipment().setItem(cox.core.Equipment.RING_SLOT, new cox.core.Item(2550));

/** Vasa's boulder at the last of these raiders, kept at `hitpoints`, and what their ring of recoil returns fells him. */
function boulder({ raid, room, clients }, hitpoints = 99) {
  const client = clients.at(-1);
  const { player } = client;
  tickUntil(() => room.state === "aiming", () => heal(clients), 80);
  tickUntil(() => dead(room.vasa), () => {
    holdVasa(room);
    heal(clients);
    player.setHitpoints(hitpoints);
    wearRecoil(client);
    if (player.getLocation().getDistance(room.centre()) > 6) player.moveTo(sides(raid, room.vasa, 2)[0]);
    room.vasa.setHitpoints(1);
  }, 80);
}

/** The last of these raiders fells him with a whip. */
function whip({ room, clients }) {
  const client = clients.at(-1);
  wear(client, WHIP);
  tickUntil(() => room.state === "aiming", () => heal(clients), 80);
  tickUntil(() => dead(room.vasa), () => {
    holdVasa(room);
    heal(clients);
    room.vasa.setHitpoints(1);
    room.vasa.setCurrentLevels(cox.core.Skill.DEFENCE, 1);
    if (client.player.getCombat().getTarget() !== room.vasa) attack(client, room.vasa);
  }, 80);
}

/** What fells Vasa; `credited` where it is the last raider's kill. */
const LAST_HITS = {
  "Vengeance on his blast": { fell({ room, clients: [{ player }] }) {
    cox.until(() => room.teleports === 1, 60);
    room.vasa.setHitpoints(45);
    player.setHasVengeance(true);
    cox.until(() => dead(room.vasa), 20);
  } },
  "a ring of recoil": { fell: (made) => boulder(made) },
  "a ring of recoil as its wearer dies": { size: 2, fell(made) {
    boulder(made, 1);
    cox.until(() => made.raid.deaths.length === 1, 10);
  } },
  "a ring of recoil as its wearer logs out": { size: 2, async fell(made) {
    boulder(made);
    await cox.logout(made.clients[1]);
  } },
  "a raider": { credited: true, fell: whip },
  "a raider who logs out": { size: 2, credited: true, async fell(made) {
    whip(made);
    await cox.logout(made.clients[1]);
  } },
  "a raider and a ring of recoil on one tick": { size: 2, credited: true, fell({ room, clients }) {
    const { CombatFactory, PendingHit } = cox.core;
    tickUntil(() => room.state === "aiming", () => heal(clients), 80);
    const count = countHits(room.vasa);
    room.vasa.setHitpoints(5);
    CombatFactory.handleRecoil(clients[0].player, room.vasa, 50);
    CombatFactory.addPendingHit(new PendingHit(clients[1].player, room.vasa, cox.Shared.styleMethod("melee"), { damage: 5, delay: 0, rollAccuracy: false }));
    cox.until(() => count.hits > 0, 3);
    assert.ok(dead(room.vasa) && count.hits === 2, "both on that tick");
  } },
};

for (const [what, { size = 1, credited = false, fell }] of Object.entries(LAST_HITS)) {
  test(`Vasa felled by ${what}: his room is done once and the way on opens`, async (t) => {
    const { ItemOnGroundManager, RegionManager } = cox.core;
    const made = await raidWith(t, "VASA_NISTIRIO", size);
    const { raid, room, clients } = made;
    const { vasa } = room;
    const killer = credited ? clients.at(-1).player : null;
    const told = t.mock.method(room, "onNpcDeath");
    const achieved = t.mock.method(unit("CombatAchievements"), "complete", () => {});
    const announced = t.mock.method(cox.Shared, "raidMessage");
    const dropped = t.mock.method(ItemOnGroundManager, "register");
    clients.forEach((client, i) => {
      client.player.setAutoRetaliate(false);
      cox.place(client, sides(raid, vasa)[i * 5]);
    });
    cox.until(() => room.fire, 60);
    const shut = [room.fire, ...room.exits].map((object) => object.getLocation());
    assert.ok(shut.length === 3 && shut.every((tile) => RegionManager.blocked(tile, raid.map)), "the fire and both exits");
    await fell(made);
    tickUntil(() => !vasa.isRegistered(), () => heal(clients), 20);
    const points = raid.totalPoints;
    for (let i = 0; i < 20; i++) { heal(clients); cox.ticks(1); }
    const deaths = told.mock.calls.filter(({ arguments: [npc] }) => npc === vasa);
    assert.deepEqual(deaths.map(({ arguments: [, by] }) => by), [killer], "told once");
    assert.equal(room.completed, true);
    assert.deepEqual(shut.filter((tile) => RegionManager.blocked(tile, raid.map)), [], "nothing in the way");
    assert.equal(achieved.mock.calls.filter(({ arguments: [, task] }) => task === "Stop Drop and Roll").length, 1);
    assert.equal(raid.totalPoints, points, "no points for the death itself");
    const slain = announced.mock.calls.filter(({ arguments: [player, line] }) => player === clients[0].player && line.includes("Vasa Nistirio is slain by"));
    assert.equal(slain.length, credited ? 1 : 0);
    const supplies = dropped.mock.calls.map(({ arguments: [item] }) => item.getItem().getId()).filter((id) => id !== BONES);
    assert.equal(supplies.length > 0, credited, "supplies only from somebody's kill");
    assert.equal(supplies.filter((id) => id === OVERLOAD).length, credited ? 1 : 0, "one lot of them");
  });
}

/** The raid's other rooms with something a rebound can fell: how it is woken, what has to fall and what shuts the way on. */
const ROOMS = {
  TEKTON: { bosses: (room) => [room.tekton], shut: (room) => [room.fire, room.exitCrystal] },
  VANGUARD: { bosses: (room) => room.vanguards, shut: (room) => [room.exitCrystal] },
  DARK_ALTAR_ROOM: { bosses: (room) => room.mystics },
  LIZARDMEN_SHAMAN: { bosses: (room) => room.shamans, shut: (room) => room.blockers },
  MUTTADILES: { bosses: (room) => [room.small, room.large], shut: (room) => [room.exitCrystal] },
  VESPULA: { wake: (room, { player }) => room.enter(player), bosses: (room) => [room.portal], shut: (room) => room.tendrils },
  ICE_DEMON: { wake: (room) => room.defreeze(), bosses: (room) => [room.demon], shut: (room) => [room.storm] },
  OLM: { bosses: (room) => [room.leftClaw, room.rightClaw, room.head], wake(room, client) {
    Object.assign(room, { risen: true, phase: room.totalPhases });
    cox.place(client, room.raid.map.landing(room.raid.map.olmCentre));
    room.rise();
  } },
};

for (const [key, { wake = () => {}, bosses, shut = () => [] }] of Object.entries(ROOMS)) {
  test(`${key}: the room is done once when a rebound fells the last of it`, async (t) => {
    const { CombatFactory, RegionManager } = cox.core;
    // One version of the rooms: in another the Vanguards' crystal stands partly on tiles that are shut without it.
    const made = await raidWith(t, key === "OLM" ? "TEKTON" : key, 1, { variant: 1, entry: "NORTH" });
    const { raid, clients: [client] } = made;
    const room = key === "OLM" ? raid.olmRoom : made.room;
    const { player } = client;
    const told = t.mock.method(room, "onNpcDeath");
    const standing = () => bosses(room).filter((npc) => npc?.isRegistered() && !dead(npc));
    const beside = () => {
      const [npc] = standing();
      if (!npc || ["OLM", "VESPULA"].includes(key) || player.getLocation().getDistance(npc.getLocation()) <= 6) return;
      player.moveTo(sides(raid, npc)[0]);
    };
    player.setAutoRetaliate(false);
    wake(room, client);
    tickUntil(() => standing().length > 0 && shut(room).every(Boolean), () => { heal([client]); beside(); }, 60);
    const inTheWay = shut(room).map((object) => object.getLocation());
    assert.ok(inTheWay.every((tile) => RegionManager.blocked(tile, raid.map)), "shut");
    const fallen = new Set();
    tickUntil(() => (key === "OLM" ? raid : room).completed, () => {
      heal([client]);
      beside();
      wearRecoil(client);
      for (const npc of standing()) {
        npc.setHitpoints(1);
        CombatFactory.handleRecoil(player, npc, 50);
        fallen.add(npc);
      }
    }, 200);
    cox.ticks(12);
    assert.deepEqual(inTheWay.filter((tile) => RegionManager.blocked(tile, raid.map)), [], "nothing in the way");
    const deaths = told.mock.calls.map(({ arguments: [npc] }) => npc).filter((npc) => fallen.has(npc));
    assert.ok(deaths.length > 0 && new Set(deaths).size === deaths.length, "told once of each");
    assert.ok(told.mock.calls.every(({ arguments: [, killer] }) => !killer), "nobody's kill");
  });
}

// Two claws that nobody gets the kill for are heard of in one batch, and each finds the other gone: the Olm went on by two
// phases at once and rose twice. What falls together moves a room on once.

const rebound = (client, npc) => {
  wearRecoil(client);
  cox.core.CombatFactory.handleRecoil(client.player, npc, 50);
};
const hit = ({ player }, npc) => {
  const { CombatFactory, PendingHit } = cox.core;
  CombatFactory.addPendingHit(new PendingHit(player, npc, cox.Shared.styleMethod("melee"), { damage: 5, delay: 0, rollAccuracy: false }));
};

/** What fells the left claw and the right one, and how many ticks lie between; `scaling` is the party's. */
const CLAWS = {
  "two rebounds on one tick": { by: [rebound, rebound] },
  "two rebounds on one tick, in a raid scaled to eight": { by: [rebound, rebound], scaling: 8 },
  "two rebounds a tick apart": { by: [rebound, rebound], apart: 1 },
  "a rebound and a raider on one tick": { by: [rebound, hit] },
  "a raider and a rebound on one tick": { by: [hit, rebound] },
  "a rebound and a raider a tick apart": { by: [rebound, hit], apart: 1 },
  "a raider, both on one tick": { by: [hit, hit] },
  "a raider, five ticks apart": { by: [hit, hit], apart: 5 },
};

for (const [what, { by, apart = 0, scaling = 1 }] of Object.entries(CLAWS)) {
  test(`the Olm's claws felled by ${what}: one phase at a time, to one final stand`, async (t) => {
    const { raid, party, clients: [client] } = await cox.party(t, 1, { begin: false });
    party.scaling = scaling;
    raid.start();
    const room = raid.olmRoom;
    const rises = t.mock.method(room, "rise");
    const completed = t.mock.method(raid, "complete");
    // It attacks nobody: its infinity sign would have the left claw heal from what is to fell it.
    const calm = () => {
      room.attackWait = 9;
      heal([client]);
    };
    const pass = (ticks) => { for (let i = 0; i < ticks; i++) { calm(); cox.ticks(1); } };
    const fell = (npc, how) => {
      npc.setHitpoints(3);
      how(client, npc);
    };
    const fellClaws = () => {
      const claws = [room.leftClaw, room.rightClaw];
      fell(claws[0], by[0]);
      pass(apart);
      fell(claws[1], by[1]);
    };
    client.player.setAutoRetaliate(false);
    room.risen = true;
    cox.place(client, raid.map.landing(raid.map.olmCentre));
    room.rise();
    assert.equal(room.totalPhases, scaling === 8 ? 4 : 3);
    for (let phase = 1, side = null; phase <= room.totalPhases; phase++) {
      tickUntil(() => rises.mock.callCount() >= phase && !room.rising, calm, 60);
      pass(5);
      assert.deepEqual([room.phase, rises.mock.callCount()], [phase, phase], "one phase on, risen once for each");
      assert.notEqual(room.side, side, "across the chamber");
      side = room.side;
      const parts = [...World.getNpcs()].filter((npc) => npc?.__coxOlm && npc.__coxRoom === room && npc.isRegistered());
      assert.deepEqual(new Set(parts), new Set([room.head, room.leftClaw, room.rightClaw]), "one head and one pair of claws");
      assert.equal(parts.length, 3);
      if (phase === room.totalPhases) {
        // Here a claw felled alone comes back, and the two felled after that still count.
        fell(room.leftClaw, by[0]);
        const fallen = room.leftClaw;
        tickUntil(() => room.leftClaw !== fallen, calm, 60);
        pass(10);
      }
      fellClaws();
    }
    tickUntil(() => room.finalStand(), calm, 30);
    pass(50);
    assert.deepEqual([room.phase, rises.mock.callCount()], [room.totalPhases, room.totalPhases], "it stays up");
    assert.equal(client.lines.filter((line) => line.includes("This is its final stand")).length, 1);
    fell(room.head, by[0]);
    pass(20);
    assert.equal(completed.mock.callCount(), 1);
    assert.equal(raid.completed, true);
  });
}

for (const [who, how] of [["rebounds", rebound], ["a raider", hit]]) {
  test(`shamans felled on one tick by ${who}: each spawn in the way bursts once`, async (t) => {
    const { raid, room, clients: [client] } = await raidWith(t, "LIZARDMEN_SHAMAN", 1, { variant: 1, entry: "NORTH" });
    const { shamans, blockers } = room;
    const sounds = t.mock.method(cox.Shared, "areaSound");
    client.player.setAutoRetaliate(false);
    client.player.moveTo(sides(raid, shamans[0])[0]);
    cox.ticks(1);
    assert.ok(shamans.length > 1 && blockers.length > 0);
    const at = blockers.map((blocker) => blocker.getLocation().toString());
    for (const npc of shamans) {
      npc.setHitpoints(1);
      how(client, npc);
    }
    tickUntil(() => blockers.every((blocker) => !blocker.isRegistered()), () => heal([client]), 40);
    cox.ticks(5);
    const burst = sounds.mock.calls.filter(({ arguments: [, id, tile] }) => id === 665 && at.includes(tile.toString()));
    assert.equal(burst.length, blockers.length);
  });
}

test("Vespula's tendrils plug the way in, and are crossed both ways in each version and turn", async (t) => {
  for (const variant of [0, 1, 2]) {
    for (const entry of ["NORTH", "WEST", "SOUTH", "EAST"]) {
      const { clients: [{ player }], room } = await raidWith(t, "VESPULA", 1, { variant, entry });
      room.enter(player);
      room.closeTendrils();
      assert.equal(room.tendrils.length, variant === 2 ? 2 : 1);
      const base = { 0: [3280, 5281], 1: [3311, 5282], 2: [3343, 5281] }[variant];
      const [tendril] = room.tendrils;
      assert.ok(tendril.getLocation().equals(room.tile(...base)));
      const outside = room.tile(base[0], base[1] - 1);
      const inside = variant === 1 ? room.tile(3310, 5282) : room.tile(base[0], base[1] + 1);
      assert.ok(room.tendrilLanding(outside, tendril).equals(inside), `${variant} ${entry}: in`);
      assert.ok(room.tendrilLanding(inside, tendril).equals(outside), `${variant} ${entry}: out`);
      // No way round: nothing outside reaches the room but over a tendril.
      const shut = room.tendrils.map((object) => object.getLocation());
      const open = (tile) => !cox.core.RegionManager.blocked(tile, room.map) && !shut.some((other) => other.equals(tile));
      const around = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y])).filter(([x, y]) => x || y);
      const reached = [outside];
      for (const at of reached) {
        for (const [x, y] of around) {
          const next = at.transform(x, y);
          if (!open(next) || reached.some((tile) => tile.equals(next))) continue;
          if (x && y && !(open(at.transform(x, 0)) && open(at.transform(0, y)))) continue;
          if (reached.length < 200) reached.push(next);
        }
      }
      assert.ok(!reached.some((tile) => tile.equals(inside)), `${variant} ${entry}: no way round`);
    }
  }
});

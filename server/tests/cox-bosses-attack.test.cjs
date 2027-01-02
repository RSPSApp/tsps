// Run after `yarn build`: node --test tests/cox-bosses-attack.test.cjs
// The Guardians and all three Vanguards attack, in a real raid with real clicks: their combat methods refused to pursue
// anyone, which the combat asks before every attack, so the Guardians and the ranged and magic Vanguards never did.
// Ticks from rsprox 234/00820, 234/03285, 235/03389 and 234/00843.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const unit = (name) => require(`../plugins/minigames/cox/${name}.ChambersOfXeric`);

const DRAGON_PICKAXE = 11920;
const [MELEE, STOMP] = [1203, 4278];
const FORM = { SHELL: 7526, MELEE: 7527, RANGED: 7528, MAGIC: 7529 };
const VANGUARD_ATTACK = { [FORM.MELEE]: 7441, [FORM.RANGED]: 7446, [FORM.MAGIC]: 7436 };

before(() => cox.start());

/** `size` raiders in a raid that has this room (a normal raid has only some of them), in this version if given. */
async function raidWith(t, key, size, challenge, variant) {
  const Layout = unit("Layout");
  let layout;
  while (!layout?.floors.flat().some((chunk) => chunk.room === key)) layout = challenge ? Layout.challengeLayout() : Layout.normalLayout();
  if (variant !== undefined) layout.floors.flat().find((chunk) => chunk.room === key).variant = variant;
  const picked = t.mock.method(Layout, "forPool", () => layout);
  const made = await cox.party(t, size, { challenge });
  picked.mock.restore();
  return { ...made, room: cox.room(made.raid, key) };
}

function wear({ player }, id) {
  player.getEquipment().setItem(cox.core.Equipment.WEAPON_SLOT, new cox.core.Item(id));
  WeaponInterfaceManager.assign(player);
}

/** The Attack option on it, as the client sends it. */
function attack(client, npc) {
  const clickType = npc.getCurrentDefinition(client.player).getActions().indexOf("Attack") + 1;
  assert.ok(clickType > 0, "it offers Attack");
  return client.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
}

/** Its animations as they play: { tick, id }. */
function animations(npc) {
  const played = [];
  const play = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => {
    played.push({ tick: World.getProcessCycle(), id: animation.getId() });
    return play(animation);
  };
  return played;
}

/** The ticks on which `npc`'s hits land on these raiders. */
function landings(clients, npc) {
  const ticks = [];
  for (const { player } of clients) {
    const take = player.decrementHealth.bind(player);
    player.decrementHealth = (hit) => {
      if (hit.getSource?.() === npc) ticks.push(World.getProcessCycle());
      return take(hit);
    };
  }
  return ticks;
}

/** `n` ticks with everyone healed after each; what the raiders lost by tick. */
function fight(clients, npcs, n, each = () => {}) {
  const lost = new Map();
  for (let i = 0; i < n; i++) {
    cox.ticks(1);
    const loss = clients.map(({ player }) => 99 - player.getHitpoints());
    if (loss.some((amount) => amount > 0)) lost.set(World.getProcessCycle(), loss);
    for (const { player } of clients) player.setHitpoints(99);
    for (const npc of npcs) if (npc.isRegistered()) npc.setHitpoints(npc.getMaxHitpoints());
    each();
  }
  return lost;
}

/** Rows of free tiles straight off a guardian's sides, the one beside it first, but the gap's. */
function rowsOff(raid, room, npc, length) {
  const { RegionManager } = cox.core;
  const at = npc.getLocation();
  const rows = [];
  for (const along of [0, 1]) for (const off of [(n) => [-n, along], (n) => [1 + n, along], (n) => [along, -n], (n) => [along, 1 + n]]) {
    const row = Array.from({ length }, (_, n) => at.transform(...off(n + 1)));
    if (row.every((tile) => !RegionManager.blocked(tile, raid.map) && raid.roomAt(tile) === room && !room.behind.some((far) => far.equals(tile)))) rows.push(row);
  }
  assert.ok(rows.length > 0, `${length} free tiles off a side`);
  return rows;
}

const beside = (raid, room, npc) => rowsOff(raid, room, npc, 1).map(([tile]) => tile);

const gaps = (ticks) => ticks.slice(1).map((tick, i) => tick - ticks[i]);

for (const challenge of [false, true]) {
  const mode = challenge ? "Challenge Mode" : "a normal raid";

  test(`a Guardian strikes whoever mines it every 4 or 5 ticks and never moves, in ${mode}`, async (t) => {
    const { raid, room, clients } = await raidWith(t, "GUARDIANS", 3, challenge);
    const [mined, left] = room.guardians;
    const spots = beside(raid, room, mined);
    clients.forEach((client, i) => { wear(client, DRAGON_PICKAXE); cox.place(client, spots[i % spots.length]); });
    const [struck, idle] = [animations(mined), animations(left)];
    const [at, leftAt] = [mined.getLocation().clone(), left.getLocation().clone()];
    for (const client of clients) await attack(client, mined);
    // They swing at a raider beside them unprovoked: what that did before the count isn't part of it.
    cox.ticks(1); // a swing already under way lands before the count starts
    for (const { player } of clients) player.setHitpoints(99);
    const lost = fight(clients, room.guardians, 200);

    const attacks = struck.filter(({ id }) => id === MELEE || id === STOMP);
    assert.ok(attacks.length >= 35, `${attacks.length} attacks in 200 ticks`);
    assert.deepEqual([...new Set(gaps(attacks.map(({ tick }) => tick)))].sort(), [4, 5], "4 or 5 ticks apart");
    assert.ok(attacks.some(({ id }) => id === MELEE) && attacks.some(({ id }) => id === STOMP), "swings and stomps");
    // A swing lands on its own tick, a stomp's rock on the next.
    const due = new Set(attacks.map(({ tick, id }) => (id === MELEE ? tick : tick + 1)));
    assert.ok(lost.size > 10, "they hurt");
    assert.deepEqual([...lost.keys()].filter((tick) => !due.has(tick)), [], "on those ticks only");
    assert.ok(mined.getLocation().equals(at) && left.getLocation().equals(leftAt), "rooted");
    assert.equal(idle.length, 0, "the other one leaves them alone");
  });

  test(`the three Vanguards attack every 4 ticks from the 5th on, in ${mode}`, async (t) => {
    const { raid, room, clients } = await raidWith(t, "VANGUARD", 3, challenge);
    const strikes = t.mock.method(cox.Shared, "strike");
    const played = room.vanguards.map(animations);
    const landed = room.vanguards.map((npc) => landings(clients, npc));
    clients.forEach((client, i) => { wear(client, 4151); cox.place(client, room.vanguards[i].getLocation().transform(-1, 1)); });
    const stands = [];
    let stage = room.stage;
    const lost = fight(clients, room.vanguards, 260, () => {
      if (room.stage === "fighting" && stage !== "fighting") {
        stands.push({ from: World.getProcessCycle(), at: room.vanguards.map((npc) => npc.getLocation().clone()) });
        for (const npc of room.vanguards) assert.ok(npc.getLocation().equals(room.spots[npc.__coxSpot]), `${npc.__coxForm} walked its shell to its next spot`);
      }
      if (room.stage !== "fighting" && stage === "fighting") stands.at(-1).to = World.getProcessCycle();
      stage = room.stage;
      if (stage === "fighting") {
        for (const [i, npc] of room.vanguards.entries()) if (npc.__coxForm !== FORM.MELEE) assert.ok(npc.getLocation().equals(stands.at(-1).at[i]), "the ranged and magic ones keep to their spots");
        // Whoever has nothing to do attacks the one before them.
        for (const [i, client] of clients.entries()) if (!client.player.getCombat().getTarget()) attack(client, room.vanguards[i]);
      }
    });
    const whole = stands.filter(({ to }) => to);
    assert.ok(whole.length >= 4, `${whole.length} stands`);
    for (const [i, npc] of room.vanguards.entries()) {
      const form = npc.__coxForm;
      for (const { from, to } of whole) {
        const ticks = played[i].filter(({ tick, id }) => id === VANGUARD_ATTACK[form] && tick >= from && tick <= to).map(({ tick }) => tick);
        if (form === FORM.MELEE) continue; // it walks to its target first
        // They wait for someone to come near (4 tiles, 6 for the ranged and magic ones), and the raiders here walk up after each shuffle.
        assert.ok(ticks[0] - from <= 15, `${form}'s first attack ${ticks[0] - from} ticks after it stood up`);
        assert.ok(gaps(ticks).every((gap) => gap === 4), `${form}: ${gaps(ticks)}`);
        assert.ok(ticks.length >= Math.floor((to - from - 15) / 4), `${form}: ${ticks.length} attacks in ${to - from} ticks`);
      }
      assert.ok(played[i].filter(({ id }) => id === VANGUARD_ATTACK[form]).length >= 15, `${form} attacks`);
    }
    // Three hits each: all of the melee one's at its target, one of the others' and two elsewhere.
    const byAttack = new Map();
    for (const { arguments: [npc, player, style] } of strikes.mock.calls) {
      if (!room.vanguards.includes(npc)) continue;
      byAttack.set(style, [...(byAttack.get(style) ?? []), player]);
    }
    for (const [i, npc] of room.vanguards.entries()) {
      const form = npc.__coxForm;
      const attacks = played[i].filter(({ id }) => id === VANGUARD_ATTACK[form]).length;
      const style = { [FORM.MELEE]: "melee", [FORM.RANGED]: "ranged", [FORM.MAGIC]: "magic" }[form];
      const hits = byAttack.get(style).length;
      if (form === FORM.MELEE) {
        const swings = played[i].filter(({ id }) => id === VANGUARD_ATTACK[form]).map(({ tick }) => tick);
        assert.equal(hits, attacks * 3, "three on its target");
        assert.deepEqual([...new Set(landed[i])], swings, "with the swing");
      }
      else assert.ok(hits >= attacks && hits <= attacks * 9, `${hits} hits of ${attacks} volleys`);
    }
    assert.ok(lost.size > 20, "they hurt");
    assert.ok(raid.players.size === 3);
  });
}

// Shot on her way to a post, she still gets there: the raid's grubs are stung whoever is attacking her.
for (const distance of [6, 9]) test(`Vespula shot from ${distance} tiles still stings all four grubs`, async (t) => {
  const { room, clients: [client] } = await raidWith(t, "VESPULA", 1, false);
  room.enter(client.player);
  const vespula = room.vespula;
  wear(client, 20997); // twisted bow
  client.player.getEquipment().setItem(cox.core.Equipment.AMMUNITION_SLOT, new cox.core.Item(11212, 1000)); // dragon arrows
  cox.place(client, vespula.getLocation().transform(-distance, 2));
  client.player.setAutoRetaliate(false);
  const played = animations(vespula);
  for (let i = 0; i < 200; i++) { // past the last sting, so she has time for the raider
    if (!client.player.getCombat().getTarget()) await attack(client, vespula);
    fight([client], [vespula], 1);
    for (const soldier of room.liveSoldiers()) World.getRemoveNPCQueue().push(soldier);
  }
  assert.equal(room.grubs.filter((grub) => grub.__coxStung || grub.__coxBurstUntil != null).length, 4);
  // From 9 tiles some rooms' walls leave no line to her home, so only the near raider is sure to be attacked.
  if (distance === 6) assert.ok(played.some(({ id }) => id !== 7454), "she does more than sting");
});

test("a Guardian's swing strikes everyone beside it, each by their own roll and prayer, and nobody 2 tiles off", async (t) => {
  const { raid, room, clients } = await raidWith(t, "GUARDIANS", 4, false);
  const { PrayerHandler } = cox.core;
  const [npc, other] = room.guardians;
  other.__coxLooksAt = Infinity; // two tiles off one may be beside the other, which would strike there
  const [row] = rowsOff(raid, room, npc, 2);
  const others = beside(raid, room, npc).filter((tile) => !tile.equals(row[0]));
  const [target, second, praying, off] = clients;
  [row[0], others[0], others[1] ?? others[0], row[1]].forEach((tile, i) => { clients[i].player.setAutoRetaliate(false); cox.place(clients[i], tile); });
  wear(target, DRAGON_PICKAXE);
  const swung = animations(npc);
  const struck = clients.map((client) => landings([client], npc));
  await attack(target, npc);
  const damage = clients.map(() => []);
  for (let i = 0; i < 240; i++) {
    const { player } = praying;
    if (!PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE)) PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MELEE);
    player.getSkillManager().setCurrentLevel(cox.core.Skill.PRAYER, 99, false);
    const [loss] = [...fight(clients, [npc], 1).values(), [0, 0, 0, 0]];
    if (swung.at(-1)?.tick === World.getProcessCycle() && swung.at(-1).id === MELEE) loss.forEach((amount, k) => damage[k].push(amount));
  }
  const swings = swung.filter(({ id }) => id === MELEE).map(({ tick }) => tick);
  assert.ok(swings.length >= 10, `${swings.length} swings`);
  assert.deepEqual(struck, [swings, swings, swings, []], "each swing once on each of the three beside it");
  const hurt = damage.map((amounts) => amounts.filter((amount) => amount > 0).length);
  assert.ok(hurt[0] > 0 && hurt[1] > 0 && damage[0].some((amount, i) => amount !== damage[1][i]), `rolls of their own: ${damage[0]} and ${damage[1]}`);
  assert.deepEqual(hurt.slice(2), [0, 0], "none through the prayer, none 2 tiles off");
  assert.ok(second.player.getHitpoints() === 99 && off.player.getHitpoints() === 99);
});

test("a melee Vanguard lured far away stands up on its spot all the same, and never walks through walls after it", async (t) => {
  const { RegionManager } = cox.core;
  let latest = 0;
  for (const variant of [0, 1, 2]) {
    const { raid, room, clients: [client], party } = await raidWith(t, "VANGUARD", 1, false, variant);
    const { player } = client;
    player.setAutoRetaliate(false);
    cox.place(client, room.vanguards[0].getLocation().transform(-1, 1));
    cox.until(() => room.stage === "fighting", 60);
    const melee = room.vanguards.find((npc) => npc.__coxForm === FORM.MELEE);
    // One spot of version 0 has a corner on blocked ground: standing there is no walk through a wall.
    const inWalls = () => !melee.getLocation().equals(room.spots[melee.__coxSpot]) && [0, 1, 2].some((x) => [0, 1, 2].some((y) => RegionManager.blocked(melee.getLocation().transform(x, y), raid.map)));
    const reached = new Map([[player.getLocation().toString(), player.getLocation().clone()]]);
    for (const tile of reached.values()) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = tile.transform(x, y);
      if (!reached.has(next.toString()) && raid.roomAt(next) === room && RegionManager.canMovestart(tile, next, 1, 1, raid.map)) reached.set(next.toString(), next);
    }
    const wrong = [];
    // Which spot comes next is chance.
    for (let shuffles = 0; shuffles < 12; shuffles++) {
      // As far from the melee one's spots as the room goes, it after them; they shuffle when it is there or has had the time.
      const away = (tile) => Math.min(...room.spots.map((spot) => spot.getDistance(tile)));
      const far = [...reached.values()].sort((a, b) => away(b) - away(a)).slice(0, 12);
      // It only starts after someone close, so go up to it first, then away.
      player.moveTo(melee.getLocation().transform(-1, 1));
      for (let i = 0; i < 8; i++) {
        room.nextShuffle = Infinity;
        fight([client], room.vanguards, 1);
      }
      player.moveTo(far[shuffles % far.length]);
      // It only starts after someone close: here it is set on them, as if they had come up and gone off.
      for (let i = 0; i < 30; i++) {
        if (i === 2 || i === 10) melee.getCombat().attack(player);
        room.nextShuffle = Infinity;
        fight([client], room.vanguards, 1);
        if (inWalls()) wrong.push(`shuffle ${shuffles}: in a wall at ${melee.getLocation()}`);
      }
      // It goes no further than 10 tiles from its first tile after a raider, so the last two times it is put as far off as
      // it fits: the walk back takes longer than the usual 10 ticks, and the others are seen to wait for it.
      if (shuffles >= 10) {
        const fits = (at) => [0, 1, 2].every((x) => [0, 1, 2].every((y) => reached.has(at.transform(x, y).toString())));
        const back = (at, turn) => room.spots[(melee.__coxSpot + turn) % 3].getDistance(at);
        const walks = [...reached.values()].filter(fits).flatMap((at) => [1, 2].map((turn) => ({ at, turn })));
        const longest = walks.sort((a, b) => back(b.at, b.turn) - back(a.at, a.turn))[0];
        melee.getCombat().reset();
        melee.moveTo(longest.at.clone());
        // The way round is chance too: here it is the one with that walk.
        t.mock.method(Math, "random", () => (longest.turn === 1 ? 0 : 0.99));
      }
      room.nextShuffle = 0;
      fight([client], room.vanguards, 1);
      t.mock.restoreAll();
      assert.equal(room.stage, "shuffling");
      let ticks = 0;
      for (; room.stage === "shuffling" && ticks < 60; ticks++) fight([client], room.vanguards, 1);
      latest = Math.max(latest, ticks);
      for (const npc of room.vanguards) if (!npc.getLocation().equals(room.spots[npc.__coxSpot])) wrong.push(`shuffle ${shuffles}: ${npc.__coxForm} ${npc.getLocation().getDistance(room.spots[npc.__coxSpot])} tiles off after ${ticks}`);
    }
    assert.deepEqual(wrong, [], `version ${variant}`);
    cox.Parties.disband(party);
    player.getForcedLogoutTimer().start(0);
    player.requestLogout();
    cox.ticks(6);
  }
  assert.ok(latest > 10 && latest < 40, `the longest took ${latest} ticks`);
});

test("Tekton leaves a raider in the doorway behind the fire alone", async (t) => {
  const { RegionManager } = cox.core;
  for (const variant of [0, 1, 2]) {
    const { raid, room, clients: [client], party } = await raidWith(t, "TEKTON", 1, false, variant);
    const { player } = client;
    player.setAutoRetaliate(false);
    const { tekton, safeTile } = room;
    cox.place(client, [[-1, 1], [1, -1], [4, 1], [1, 4]].map(([x, y]) => tekton.getLocation().transform(x, y)).find((tile) => !RegionManager.blocked(tile, raid.map)));
    assert.ok(cox.until(() => room.state === "engaging" || room.state === "fighting", 30) !== false && room.fire, "the fire is lit");
    // Every free tile by the safe one that isn't it.
    const doorway = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => safeTile.transform(x, y)))
      .filter((tile) => !tile.equals(safeTile) && !RegionManager.blocked(tile, raid.map) && raid.roomAt(tile) === room);
    assert.ok(doorway.length > 0, `version ${variant}: a tile beside the safe one`);
    for (const tile of [safeTile, ...doorway]) {
      cox.place(client, tile);
      fight([client], [tekton], 3); // what was under way lands
      const swings = room.swings;
      const lost = fight([client], [tekton], 60);
      assert.equal(lost.size, 0, `version ${variant}: unhurt at ${tile}`);
      assert.ok(room.state === "idle" && tekton.getLocation().equals(room.home), `version ${variant}: back at his anvil, ${room.state} at ${tekton.getLocation()}`);
      assert.ok(room.swings === swings, "and never swung");
      room.wake(); // the next one finds him setting off
    }
    cox.Parties.disband(party);
    player.getForcedLogoutTimer().start(0);
    player.requestLogout();
    cox.ticks(6);
  }
});

test("a Guardian's stomp goes through Protect from Melee, and it attacks only a raider along its sides", async (t) => {
  const { raid, room, clients: [client] } = await raidWith(t, "GUARDIANS", 1, false);
  const { player } = client;
  const { PrayerHandler } = cox.core;
  const [npc] = room.guardians;
  const struck = animations(npc);
  wear(client, DRAGON_PICKAXE);
  const [row] = rowsOff(raid, room, npc, 2);
  cox.place(client, row[0]);
  await attack(client, npc);
  const lost = fight([client], [npc], 240, () => {
    if (!PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE)) PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MELEE);
    player.getSkillManager().setCurrentLevel(cox.core.Skill.PRAYER, 99, false);
  });
  const stomps = new Set(struck.filter(({ id }) => id === STOMP).map(({ tick }) => tick + 1));
  assert.ok(struck.some(({ id }) => id === MELEE) && lost.size > 0, "swings, and stomps that hurt");
  assert.deepEqual([...lost.keys()].slice(1).filter((tick) => !stomps.has(tick)), [], "only the stomps do");

  PrayerHandler.deactivatePrayers(player);
  player.setAutoRetaliate(false);
  // Stepped off its sides they leave the raider be, rock or swing (every recorded attack whose raider is seen had one beside it).
  player.getCombat().reset();
  const tile = row[1];
  cox.core.PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY());
  fight([client], [npc], 6);
  assert.ok(player.getLocation().equals(tile), "walked off");
  struck.length = 0;
  fight([client], [npc], 80);
  assert.equal(struck.length, 0, "2 off");
});

test("Dancing with Statues goes to whoever fells a Guardian unhurt by its rocks, not to one they hit", async (t) => {
  const { raid, room, clients: [client] } = await raidWith(t, "GUARDIANS", 1, true);
  const done = t.mock.method(unit("CombatAchievements"), "complete", () => {});
  const tasks = () => done.mock.calls.map(({ arguments: [, task] }) => task);
  wear(client, DRAGON_PICKAXE);
  const [first, second] = room.guardians;
  cox.place(client, beside(raid, room, first)[0]);
  await attack(client, first);
  for (let i = 0; i < 400 && !room.hitByRocks.has(client.player); i++) fight([client], [first], 1);
  assert.ok(room.hitByRocks.has(client.player), "a rock hit them");
  const fell = (npc) => {
    // About one swing in seven hurts it.
    for (let i = 0; i < 2000 && !npc.__coxCrumbled; i++) {
      npc.setHitpoints(1);
      fight([client], [], 1);
    }
    assert.ok(npc.__coxCrumbled, "it crumbled");
  };
  fell(first);
  assert.deepEqual(tasks(), []);

  room.hitByRocks.clear(); // as one who dodged every rock
  t.mock.method(room, "stomp", () => {});
  client.player.setHitpoints(99);
  cox.place(client, beside(raid, room, second)[0]);
  await attack(client, second);
  fell(second);
  assert.deepEqual(tasks(), ["Dancing with Statues"]);
});

test("the Vanguards' max hits for a maxed raider are the Wiki's, in both modes", () => {
  const { scale } = unit("Monsters");
  const solo = { size: 1, maxCombat: 126, maxHitpoints: 99, averageMining: 99 };
  const of = (challenge) => [FORM.MELEE, FORM.RANGED, FORM.MAGIC].map((id) => scale(id, { ...solo, challenge }).maxHit);
  assert.deepEqual(of(false), [18, 22, 22]);
  assert.deepEqual(of(true), [27, 33, 33]);
});

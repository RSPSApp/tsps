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

/** `size` raiders in a raid that has this room (a normal raid has only some of them). */
async function raidWith(t, key, size, challenge) {
  const Layout = unit("Layout");
  let layout;
  while (!layout?.floors.flat().some((chunk) => chunk.room === key)) layout = challenge ? Layout.challengeLayout() : Layout.normalLayout();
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

  test(`a Guardian strikes whoever mines it every 4 ticks and never moves, in ${mode}`, async (t) => {
    const { raid, room, clients } = await raidWith(t, "GUARDIANS", 3, challenge);
    const [mined, left] = room.guardians;
    const spots = beside(raid, room, mined);
    clients.forEach((client, i) => { wear(client, DRAGON_PICKAXE); cox.place(client, spots[i % spots.length]); });
    const [struck, idle] = [animations(mined), animations(left)];
    const [at, leftAt] = [mined.getLocation().clone(), left.getLocation().clone()];
    for (const client of clients) await attack(client, mined);
    const lost = fight(clients, room.guardians, 200);

    const attacks = struck.filter(({ id }) => id === MELEE || id === STOMP);
    assert.ok(attacks.length >= 45, `${attacks.length} attacks in 200 ticks`);
    assert.deepEqual([...new Set(gaps(attacks.map(({ tick }) => tick)))], [4], "every 4 ticks");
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
        // The melee one may have wandered too far off to be back in 13 ticks.
        for (const npc of room.vanguards) if (npc.__coxForm !== FORM.MELEE) assert.ok(npc.getLocation().equals(room.spots[npc.__coxSpot]), `${npc.__coxForm} walked its shell to its next spot`);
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
        assert.ok(ticks[0] - from <= 7, `${form}'s first attack ${ticks[0] - from} ticks after it stood up`);
        assert.ok(gaps(ticks).every((gap) => gap === 4), `${form}: ${gaps(ticks)}`);
        assert.ok(ticks.length >= Math.floor((to - from - 7) / 4), `${form}: ${ticks.length} attacks in ${to - from} ticks`);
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

test("a Guardian's stomp reaches 2 tiles off, not 3, and goes through Protect from Melee, which stops its swings", async (t) => {
  const { raid, room, clients: [client] } = await raidWith(t, "GUARDIANS", 1, false);
  const { player } = client;
  const { PrayerHandler } = cox.core;
  const [npc] = room.guardians;
  const struck = animations(npc);
  wear(client, DRAGON_PICKAXE);
  const [row] = rowsOff(raid, room, npc, 3);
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
  for (const [away, hurts] of [[2, true], [3, false]]) {
    player.getCombat().reset();
    const tile = row[away - 1];
    cox.core.PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY());
    fight([client], [npc], 6);
    assert.ok(player.getLocation().equals(tile), "walked off");
    struck.length = 0;
    const taken = fight([client], [npc], 80);
    assert.ok(struck.length >= 18 && struck.every(({ id }) => id === STOMP), `${away} off: only stomps, ${struck.length}`);
    assert.equal(taken.size > 0, hurts, `${away} tiles off`);
    assert.ok(player.getLocation().equals(tile), "standing still");
  }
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
    for (let i = 0; i < 200 && !npc.__coxCrumbled; i++) {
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

// From server/, after `yarn build`: node --test tests/curse-of-arrav-arrav-fight.test.cjs
//
// The Curse of Arrav, in the vault: Zemouregal at the pedestal and Arrav's fight (plugins/quests/coa/Heart, Fight).
// Every plugin, the real map, real packets and World.process.
//
// Source: RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11133-11766, one fight; the caught axe, the rematch and
// the grave from the Wiki (Arrav, Strategies).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Fight = require("../plugins/quests/coa/Fight.CurseOfArrav")._test;
const Heart = require("../plugins/quests/coa/Heart.CurseOfArrav")._test;

const DONE = ["defender_of_varrock", "troll_romance"];
const VARBIT = { COA: 11479, HUD_HP: 6099, HUD_MAX: 6100 };
const ARRAV = Fight.NPC.ARRAV, ZOMBIES = Fight.NPC.ZOMBIES, POOL = Fight.POOL.loc;
const PEDESTAL = [50538, [3638, 4582]], DOORS = [50517, [3612, 4582]];
const SWORD = 1291, SHARK = 385;
const AXE = 11785, CATCH = 11786, STRUCK = 11787, SWING = 395;

before(async () => {
  await h.setup([[3609, 4599], [3609, 4572], [3625, 4582], [3505, 3036]], { definitions: true });
  h.key = "curse_of_arrav";
  h.tick = function tick(f) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
    const line = h.shown(f), last = f.said.at(-1);
    if (line && last?.text !== line.text) f.said.push({ tick: f.tick, ...line });
  };
});
after(() => h.teardown());

const area = (f) => f.player.getPrivateArea();
const source = (f, location) => { const at = area(f)?.toSource?.(location) ?? location; return [at.getX(), at.getY()]; };
const where = (f) => source(f, f.player.getLocation());
const coa = (f) => f.player.getPacketSender().getVarbit(VARBIT.COA);
const click = (f, [id, [x, y]]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const random = (t, value) => t.mock.method(Math, "random", () => value);
const inScene = (f, ids) => [...h.core.World.getNpcs()].filter((npc) => npc && area(f) && npc.getPrivateArea?.() === area(f) && ids.includes(npc.getId()));
const arravOf = (f) => inScene(f, [ARRAV])[0];
const hurt = (mobile, amount) => mobile.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(amount, h.core.HitMask.RED)]);
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick);

function until(f, what, done, limit = 60) {
  for (let i = 0; i < limit; i++) {
    if (done()) return f.tick;
    h.tick(f);
  }
  assert.fail(`${what}: not in ${limit} ticks; at ${where(f)}, stage ${h.stage(f)}, said ${JSON.stringify(f.said.slice(-2))}`);
}

function actor(t, { stage = 50, at = [3637, 4583], items = [], weapon = null, attributes = {} } = {}) {
  const f = h.actor(t, { at: [...at, 0], stage, items, done: DONE, attributes });
  const skills = f.player.getSkillManager();
  for (const skill of [h.core.Skill.HITPOINTS, h.core.Skill.PRAYER, h.core.Skill.DEFENCE]) skills.setMaxLevels(skill, 99);
  f.player.setHitpoints(99);
  skills.setCurrentLevel(h.core.Skill.PRAYER, 99, false);
  f.player.setAutoRetaliate(false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  if (weapon) f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(weapon, 1));
  f.hits = [];
  const addTickHit = f.player.addTickHit.bind(f.player);
  f.player.addTickHit = (hit) => { f.hits.push({ tick: f.tick, damage: hit.getDamage() }); addTickHit(hit); };
  return f;
}

/** Records what Arrav plays, by tick. */
function watch(f, npc) {
  const seen = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { seen.push([f.tick, animation.getId()]); animate(animation); };
  return seen;
}

/** Into the rematch from the vault's doors, up to the tick the fight starts on. */
async function fight(t, options = {}) {
  const f = actor(t, { stage: 53, at: [3610, 4582], ...options });
  await click(f, DOORS);
  until(f, "the fight", () => arravOf(f));
  f.arrav = arravOf(f);
  f.seen = watch(f, f.arrav);
  f.start = until(f, "his run", () => source(f, f.arrav.getLocation())[0] > 3629);
  return f;
}
const played = (f, id) => f.seen.filter(([, seq]) => seq === id).map(([tick]) => tick);
const step = (f, [x, y]) => f.player.moveTo(area(f).sourceTile(x, y, 0));

// ------------------------------------------------------------------ the pedestal

test("Zemouregal comes in at the pedestal, and after his last line Arrav attacks", async (t) => {
  const f = actor(t);
  await click(f, PEDESTAL);
  const opened = until(f, "the vault's copy", () => area(f));
  assert.deepEqual(where(f), [3637, 4582]);
  assert.deepEqual([14127, 14130, 14128].map((id) => inScene(f, [id]).map((npc) => source(f, npc.getLocation()))), [[[3622, 4582]], [[3627, 4580]], [[3627, 4584]]]);
  const line = until(f, "the first line", () => h.shown(f));
  assert.equal(line - opened, 5);
  assert.deepEqual(h.shown(f), { who: "Zemouregal", text: "Well, look what we have here...", npcId: 14127 });
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "he walks up first");
  const next = until(f, "the second line", () => h.shown(f));
  assert.equal(next - line, 10);
  assert.deepEqual([source(f, inScene(f, [14127])[0].getLocation()), where(f)], [[3626, 4582], [3636, 4582]]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Arrav, kill him.");
  assert.deepEqual([h.stage(f), coa(f)], [50, 52]);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), coa(f)], [53, 54]);
  until(f, "Arrav", () => arravOf(f), 5);
  assert.deepEqual([where(f), source(f, arravOf(f).getLocation())], [[3636, 4582], [3629, 4582]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held until the screen is back");
  until(f, "the way he runs", () => source(f, arravOf(f).getLocation())[0] === 3631, 5);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "the cutscene is over");
});

test("the pedestal does nothing for a finished player, and one capture plays at a time", async (t) => {
  const done = actor(t, { stage: 58 });
  await click(done, PEDESTAL);
  h.ticks(done, 5);
  assert.deepEqual([area(done) ?? null, h.stage(done)], [null, 58]);

  const f = actor(t);
  await click(f, PEDESTAL);
  await f.connection.dispatch([{ type: "object_option", id: PEDESTAL[0], x: 3638, y: 4582, clickType: 1 }]);
  until(f, "the first line", () => h.shown(f));
  h.ticks(f, 6);
  assert.equal(inScene(f, [14127]).length, 1);
});

// ------------------------------------------------------------------ Arrav

test("he runs up two tiles a tick, swings every five ticks, and his bar shows his 600 hitpoints", async (t) => {
  random(t, 0.99); // four swings before the axe
  const f = await fight(t);
  assert.deepEqual(source(f, f.arrav.getLocation()), [3631, 4582]);
  h.tick(f);
  assert.deepEqual(source(f, f.arrav.getLocation()), [3633, 4582]);
  h.tick(f);
  assert.deepEqual(source(f, f.arrav.getLocation()), [3635, 4582]);
  h.ticks(f, 12);
  f.player.setHitpoints(99);
  h.ticks(f, 12);
  assert.deepEqual(played(f, SWING).slice(0, 4).map((tick) => tick - f.start), [3, 8, 13, 18]);
  assert.deepEqual(f.hits.slice(0, 4).map((hit) => hit.tick - f.start), [3, 8, 13, 18], "the hit lands with the swing");
  assert.ok(f.hits.slice(0, 4).every((hit) => hit.damage <= 30));
  assert.deepEqual(played(f, AXE).map((tick) => tick - f.start), [23], "then the axe");
  assert.deepEqual([VARBIT.HUD_HP, VARBIT.HUD_MAX].map((id) => f.player.getPacketSender().getVarbit(id)), [600, 600]);
});

test("Protect from Melee leaves a fifth of a swing, 0 to 6", async (t) => {
  const f = await fight(t);
  h.core.PrayerHandler.activatePrayerPrayerId(f.player, h.core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.ok(h.core.PrayerHandler.isActivated(f.player, h.core.PrayerHandler.PROTECT_FROM_MELEE));
  step(f, [3634, 4580]);
  for (let i = 0; i < 150; i++) {
    h.tick(f);
    f.player.setHitpoints(99);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.PRAYER, 99, false);
    if (played(f, AXE).at(-1) === f.tick) step(f, [where(f)[0], where(f)[1] === 4580 ? 4583 : 4580]); // away from the axe
  }
  const swings = new Set(played(f, SWING));
  const hits = f.hits.filter((hit) => swings.has(hit.tick));
  assert.ok(hits.length >= 10, `${hits.length} swings`);
  assert.ok(hits.every((hit) => hit.damage <= 6), JSON.stringify(hits));
});

test("the axe flies up to three tiles to the player's side and is back in his hand after two, three or five ticks", async (t) => {
  random(t, 0); // one swing, then the axe
  // The player's side of him, and how far the arena goes there.
  for (const [at, ticks] of [[[3636, 4582], null], [[3632, 4582], 5]]) {
    const f = await fight(t, { weapon: SWORD });
    step(f, at);
    const thrown = until(f, "the throw", () => played(f, AXE).length > 0);
    const from = source(f, f.arrav.getLocation());
    assert.equal(Math.abs(from[0] - at[0]) + Math.abs(from[1] - at[1]), 1);
    const before = f.hits.length;
    f.player.setHitpoints(99);
    step(f, [from[0], from[1] === 4582 ? 4584 : 4582]); // out of the line
    const back = until(f, "the catch", () => played(f, CATCH).length > 0);
    assert.ok([5, 6, 8].includes(back - thrown), `${back - thrown} ticks from ${from}`);
    if (ticks) assert.equal(back - thrown, 3 + ticks, "the full three tiles");
    assert.equal(f.hits.length, before, "nobody was in its way");
    assert.deepEqual(source(f, f.arrav.getLocation()), from, "he stays where he threw it");
    const next = until(f, "the next swing", () => played(f, SWING).some((tick) => tick > thrown));
    assert.ok(next - back >= 4 && next - back <= 6, `${next - back}`);
  }
});

test("whoever stays in its way is hit there and back, through the prayer", async (t) => {
  random(t, 0);
  const f = await fight(t, { weapon: SWORD });
  h.core.PrayerHandler.activatePrayerPrayerId(f.player, h.core.PrayerHandler.PROTECT_FROM_MELEE);
  const thrown = until(f, "the throw", () => played(f, AXE).length > 0);
  const before = f.hits.length;
  const back = until(f, "the catch", () => played(f, CATCH).length > 0);
  h.tick(f);
  assert.deepEqual(f.hits.slice(before).map((hit) => hit.tick), [thrown + 3, back]);
  assert.ok(f.hits.slice(before).every((hit) => hit.damage >= 1 && hit.damage <= 26));
});

test("with nothing in hand the axe is caught on its way back and goes into his chest", async (t) => {
  random(t, 0.5);
  const f = await fight(t);
  until(f, "the throw", () => played(f, AXE).length > 0);
  const left = f.arrav.getHitpoints(), hits = f.hits.length;
  until(f, "the catch", () => played(f, STRUCK).length > 0);
  h.tick(f);
  assert.equal(f.arrav.getHitpoints(), left - 14);
  assert.equal(f.hits.length, hits + 1, "it only hit on its way out");
  assert.ok(f.messages.some((m) => String(m.text).includes("You catch the flying axe and embed it in Arrav's chest!")));
  assert.deepEqual(played(f, CATCH), []);
});

test("he plays nothing when he is hit", async (t) => {
  random(t, 0.99);
  const f = await fight(t, { weapon: SWORD });
  f.player.setAutoRetaliate(true);
  until(f, "a hit on him", () => sounds(f, 7805).length > 0);
  assert.ok(!f.seen.some(([, id]) => ![SWING, AXE, CATCH].includes(id)), JSON.stringify(f.seen));
});

// ------------------------------------------------------------------ the zombies

test("below 480 hitpoints a zombie rises, walks off after four ticks and never attacks", async (t) => {
  const f = await fight(t);
  hurt(f.arrav, 120);
  h.ticks(f, 4);
  assert.deepEqual([f.arrav.getHitpoints(), inScene(f, ZOMBIES).length], [480, 0], "not at 480");
  hurt(f.arrav, 1);
  const risen = until(f, "a zombie", () => inScene(f, ZOMBIES).length > 0, 5);
  const [zombie] = inScene(f, ZOMBIES), corner = source(f, zombie.getLocation());
  assert.ok(Fight.ZOMBIES.corners.some(([x, y]) => x === corner[0] && y === corner[1]), `${corner}`);
  h.ticks(f, 3);
  assert.deepEqual(source(f, zombie.getLocation()), corner, "it stands first");
  const more = [];
  let walked = 0, last = corner;
  while (more.length < 2 && f.tick < risen + 100) {
    h.tick(f);
    f.player.setHitpoints(99);
    const at = source(f, zombie.getLocation());
    if (at[0] !== last[0] || at[1] !== last[1]) walked++;
    last = at;
    assert.ok(at[0] >= 3628 && at[0] <= 3638 && at[1] >= 4579 && at[1] <= 4586, `${at}`);
    const count = inScene(f, ZOMBIES).length;
    if (count > 1 + more.length) more.push(f.tick);
  }
  assert.ok(walked > 25, `${walked} tiles`);
  for (const gap of [more[0] - risen, more[1] - more[0]]) assert.ok(gap >= 35 && gap <= 44, `the next after ${gap} ticks`);
  assert.ok(inScene(f, ZOMBIES).every((npc) => npc.getCombat().getTarget() === null));
});

test("from 240 hitpoints on they come in twos, one of each kind", async (t) => {
  const f = await fight(t);
  hurt(f.arrav, 360);
  until(f, "the zombies", () => inScene(f, ZOMBIES).length > 0, 6);
  assert.deepEqual(inScene(f, ZOMBIES).map((npc) => npc.getId()).sort(), ZOMBIES);
  const [a, b] = inScene(f, ZOMBIES).map((npc) => String(source(f, npc.getLocation())));
  assert.notEqual(a, b, "in two corners");
});

test("a zombie leaves venom on the tiles it leaves, which dries after 20 ticks, and it goes five ticks after it falls", async (t) => {
  random(t, 0); // the corner 3630,4579, then to 3628,4579
  const f = await fight(t);
  hurt(f.arrav, 121);
  until(f, "the zombie", () => inScene(f, ZOMBIES).length > 0, 5);
  const [zombie] = inScene(f, ZOMBIES);
  const pool = ([x, y]) => Boolean(h.core.MapObjects.get(POOL, area(f).sourceTile(x, y, 0), area(f)));
  assert.equal(pool([3630, 4579]), false);
  const poured = until(f, "the first pool", () => pool([3630, 4579]), 8);
  until(f, "the second", () => pool([3629, 4579]), 4);
  const dried = until(f, "the first to dry", () => !pool([3630, 4579]), 25);
  assert.equal(dried - poured, 20);

  const seen = watch(f, zombie);
  hurt(zombie, 10);
  const falls = until(f, "its fall", () => seen.some(([, id]) => id === 5569), 8);
  assert.equal(until(f, "it to go", () => !zombie.isRegistered(), 8) - falls, 5);
});

test("a pool under the player hits for 3 or 4 a tick, one more from the fifth on, and envenoms", async (t) => {
  random(t, 0);
  const f = await fight(t);
  hurt(f.arrav, 121);
  until(f, "Arrav beside the player", () => source(f, f.arrav.getLocation())[0] === 3635);
  until(f, "the first pool", () => h.core.MapObjects.get(POOL, area(f).sourceTile(3630, 4579, 0), area(f)), 14);
  until(f, "his axe back in his hand", () => played(f, AXE).length === played(f, STRUCK).length);
  h.ticks(f, 2);
  f.arrav.getMovementQueue().setBlockMovement(true); // he stays out of reach
  const pool = [...Array(10).keys()].map((x) => [3628 + x, 4579]).find(([x, y]) => h.core.MapObjects.get(POOL, area(f).sourceTile(x, y, 0), area(f)));
  assert.ok(pool);
  assert.equal(f.player.isVenomed(), false);
  step(f, pool);
  const from = f.hits.length;
  h.ticks(f, 6);
  assert.deepEqual(f.hits.slice(from).map((hit) => hit.damage), [3, 3, 3, 3, 4, 5]);
  assert.equal(f.player.isVenomed(), true);
  // Dinh's bulwark on Block takes nothing off a pool of venom.
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(h.core.ItemIdentifiers.DINHS_BULWARK, 1));
  f.player.setFightType(h.core.FightType.BULWARK_BLOCK);
  h.ticks(f, 2);
  assert.deepEqual(f.hits.slice(from + 6).map((hit) => hit.damage), [6, 7]);
  // Nor does one set off a ring of life; another hit does.
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_LIFE, 1));
  f.player.setHitpoints(10);
  h.ticks(f, 1);
  assert.deepEqual([f.hits.at(-1).damage, f.player.getHitpoints(), f.player.isTeleportingReturn()], [8, 2, false]);
  step(f, [3637, 4585]);
  const left = f.hits.length;
  h.ticks(f, 3);
  assert.equal(f.hits.length, left, "nothing beside it");
  assert.equal(f.player.isTeleportingReturn(), false);
  hurt(f.player, 1);
  h.ticks(f, 1);
  assert.equal(f.player.isTeleportingReturn(), true);
});

// ------------------------------------------------------------------ the ways out of the fight

test("beaten, he falls: the stage is saved and the rescue follows", async (t) => {
  const f = await fight(t);
  hurt(f.arrav, 400);
  until(f, "zombies", () => inScene(f, ZOMBIES).length === 2, 6);
  hurt(f.arrav, 200);
  const down = until(f, "his fall", () => inScene(f, [Fight.NPC.FALLEN]).length === 1, 5);
  assert.deepEqual(f.seen.at(-1), [down, 10394]);
  assert.equal(h.stage(f), 53);
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), coa(f)], [54, 56]);
  const line = until(f, "the rescue", () => h.shown(f), 12);
  assert.equal(h.shown(f).text, "Hmph!");
  assert.ok(line - down <= 10, `${line - down}`);
  assert.deepEqual(where(f), [3634, 4583]);
  assert.deepEqual([inScene(f, ZOMBIES).length, inScene(f, [ARRAV, 14133]).length], [0, 0]);
});

test("whoever dies in the fight has their grave in the kitchen, and fights again from the vault's doors", async (t) => {
  const f = await fight(t, { items: Array(5).fill(SHARK) });
  f.player.setSkullTimer?.(100);
  hurt(f.player, 99);
  until(f, "the death", () => !area(f), 15);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 53);
  const grave = f.player.getAttribute("gravestones:grave");
  assert.ok(grave, "a grave");
  assert.deepEqual([grave.x ?? grave.position?.x ?? grave.location?.x, grave.y ?? grave.position?.y ?? grave.location?.y], Heart.EXIT.slice(0, 2), JSON.stringify(grave));
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal([...h.core.World.getNpcs()].some((npc) => npc === f.arrav), false, "Arrav went with the copy");
  f.player.setHitpoints(99);
  f.player.moveTo(new h.core.Location(3610, 4582, 0));
  h.tick(f);
  await click(f, DOORS);
  until(f, "the rematch", () => arravOf(f), 10);
  assert.equal(arravOf(f).getHitpoints(), 600);
  assert.ok(!f.said.some((line) => /look what we have here/.test(line.text)), "without the cutscene");
});

test("whoever dies as he falls does not fight him again", async (t) => {
  const f = await fight(t);
  hurt(f.arrav, 600);
  until(f, "his fall", () => inScene(f, [Fight.NPC.FALLEN]).length === 1, 5);
  hurt(f.player, 99);
  until(f, "the death", () => !area(f), 15);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), h.shown(f)], [54, null]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a teleport leaves the fight, and no other scene of the vault", async (t) => {
  const f = await fight(t);
  assert.equal(h.core.TeleportHandler.checkReqs(f.player, new h.core.Location(3222, 3218, 0)), true);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual([area(f) ?? null, h.stage(f)], [null, 53]);
  assert.equal([...h.core.World.getNpcs()].some((npc) => npc === f.arrav), false);

  const caught = actor(t);
  await click(caught, PEDESTAL);
  until(caught, "the first line", () => h.shown(caught));
  assert.equal(h.core.TeleportHandler.checkReqs(caught.player, new h.core.Location(3222, 3218, 0)), false);
});

test("a logout in the capture or the fight comes back to the kitchen, with nothing of it left", async (t) => {
  for (const [stage, go, saved] of [
    [50, async (f) => { await click(f, PEDESTAL); until(f, "the first line", () => h.shown(f)); }, 50],
    [53, null, 53],
  ]) {
    const f = go ? actor(t, { stage }) : await fight(t);
    if (go) await go(f);
    const copy = area(f);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.core.AreaManager?.logout?.(f.player);
    if (f.player.getPrivateArea()) f.player.getPrivateArea().leave(f.player, true);
    const at = f.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], Heart.EXIT, `stage ${stage}`);
    assert.equal(h.stage(f), saved);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 8);
    assert.equal([...h.core.World.getNpcs()].some((npc) => npc && npc.getPrivateArea?.() === copy), false);
    assert.deepEqual([f.player.getPrivateArea() ?? null, h.shown(f), f.player.getMovementQueue().isMovementBlocked()], [null, null, false]);
  }
});

test("a save from before the fight, with the heart taken, has only the rescue left: at the pedestal and at the doors", async (t) => {
  for (const [spot, at] of [[PEDESTAL, undefined], [DOORS, [3610, 4582]]]) {
    const f = actor(t, { stage: 52, ...(at && { at }) });
    await click(f, spot);
    until(f, "the rescue", () => h.shown(f), 12);
    assert.deepEqual([h.shown(f).text, where(f), inScene(f, [ARRAV]).length, h.stage(f)], ["Hmph!", [3634, 4583], 0, 52]);
  }
});

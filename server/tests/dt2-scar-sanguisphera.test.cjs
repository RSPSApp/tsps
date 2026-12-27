// Run after `yarn build`: node --test tests/dt2-scar-sanguisphera.test.cjs
// Desert Treasure II's sanguispheras cast their blood spell as rsprox 1703 shows (lines 95093-96760, revision 226,
// ordinary world): every accurate cast sends "The Sanguisphera leeches some of your life using blood magic." (type 105)
// once, on the cast's own tick, with graphic 375 on the player; the splash (graphic 85) sends nothing; the life the spell
// takes heals the sphere by as much. Every plugin is loaded and the world ticks. Supplied, not played: where the sphere
// and the player stand (open ground, not the Scar's copy), the player's low Magic and Defence (so casts land often), the
// sphere's lowered hitpoints and the seed.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const CRIMSON = 12369, RADIANT = 12370;
const LINE = "<col=e00a19>The Sanguisphera leeches some of your life using blood magic.";
const CAST = 1789, IMPACT = 375, SPLASH = 85;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** A sphere of `id` attacking a fresh player, with every leech line, player graphic, cast and heal recorded. */
async function watch(t, id) {
  const v = await bossVisit(t, { at: [3220, 3220], seed: 1703, skills: { magic: 1, defence: 1 } });
  const { core, player } = v;
  const sphere = core.NPC.create(id, new core.Location(3220, 3225, 0));
  core.World.getNpcs().add(sphere);
  t.after(() => core.World.getNpcs().remove(sphere));
  sphere.setHitpoints(5);

  const spam = [], graphics = [], casts = [], heals = [];
  const tick = () => core.World.getProcessCycle();
  const sender = player.getPacketSender();
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text) => {
    if (String(text).includes("Sanguisphera")) spam.push({ tick: tick(), type, text });
    return sendTyped(type, text);
  };
  const perform = player.performGraphic.bind(player);
  player.performGraphic = (graphic) => {
    graphics.push({ tick: tick(), id: graphic.getId() });
    return perform(graphic);
  };
  const animate = sphere.performAnimation.bind(sphere);
  sphere.performAnimation = (animation) => {
    if (animation.getId() === CAST) casts.push(tick());
    return animate(animation);
  };
  const heal = sphere.heal.bind(sphere);
  sphere.heal = (amount) => {
    heals.push(amount);
    return heal(amount);
  };
  const attack = () => {
    sphere.getCombat().attack(player);
    v.hurt = 0;
  };
  const accurate = () => graphics.filter((graphic) => graphic.id === IMPACT);
  const splashed = () => graphics.filter((graphic) => graphic.id === SPLASH);
  return { v, core, sphere, spam, casts, heals, attack, accurate, splashed };
}

for (const [name, id] of [["crimson", CRIMSON], ["radiant", RADIANT]]) {
  test(`a ${name} sanguisphera's accurate casts each send the leech line once, and heal it by the damage`, async (t) => {
    const { v, core, spam, casts, heals, attack, accurate, splashed } = await watch(t, id);
    attack();
    v.until(() => accurate().length >= 3 && splashed().length >= 1 && heals.length >= 1, 300, "accurate, splashed and damaging casts");
    v.ticks(4); // the last cast's damage lands

    assert.ok(casts.length >= accurate().length + splashed().length, "every impact or splash follows a cast");
    assert.deepEqual(spam.map(({ text }) => text), accurate().map(() => LINE), "one line for each accurate cast");
    assert.ok(spam.every(({ type }) => type === core.ChatType.SPAM), "on the filterable channel");
    assert.deepEqual(spam.map(({ tick: at }) => at), accurate().map(({ tick: at }) => at), "on the cast's tick");
    assert.ok(splashed().every(({ tick: at }) => !spam.some((line) => line.tick === at)), "a splash sends none");
    assert.ok(heals.every((amount) => amount > 0), "only damage heals");
    assert.equal(heals.reduce((sum, amount) => sum + amount, 0), v.hurt, "the sphere heals what the player lost");
  });
}

test("the blood spell hits up to 6, the highest of 1703's casts, not the definition's 1", async (t) => {
  const { v, sphere, heals, attack } = await watch(t, CRIMSON);
  attack();
  v.until(() => heals.length >= 8, 600, "eight damaging casts");
  assert.equal(sphere.getDefinition().getMaxHit(), 6, "the spell's maximum");
  assert.ok(heals.every((amount) => amount >= 1 && amount <= 6), `every hit 1 to 6: ${heals}`);
  assert.ok(heals.some((amount) => amount > 1), `more than 1 at least once: ${heals}`);
});

test("with Protect from Magic on, every cast splashes: no leech line, no blood graphic, no heal", async (t) => {
  const { v, core, spam, casts, heals, attack, accurate, splashed } = await watch(t, CRIMSON);
  v.pray(core.PrayerHandler.PROTECT_FROM_MAGIC, true);
  assert.equal(core.PrayerHandler.isActivated(v.player, core.PrayerHandler.PROTECT_FROM_MAGIC), true, "the prayer is on");
  attack();
  v.until(() => casts.length >= 10, 600, "ten casts");
  v.ticks(4);
  assert.deepEqual(spam, [], "no leech line");
  assert.deepEqual(accurate(), [], "no blood graphic (375)");
  assert.ok(splashed().length >= 9, `the splash (85) for each cast: ${splashed().length} of ${casts.length}`);
  assert.deepEqual(heals, [], "nothing healed");
  assert.equal(v.hurt, 0, "nothing taken");
});

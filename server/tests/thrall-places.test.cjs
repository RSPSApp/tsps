// Where thralls can't be resurrected (Wiki, Thrall: Restrictions; plugins/combat/data/thrall-places.json). Run with
// node --test tests/thrall-places.test.cjs after a build. A real player casts the real spell, with every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const REFUSAL = "You can't resurrect a thrall here.";
const BOOK_OF_THE_DEAD = 25818;
const RUNES = [[565, 100], [554, 100], [564, 100]]; // blood, fire, cosmic
const OUTSIDE = [3222, 3218, 0];
let ArceuusSpells, PrivateArea;

before(async () => {
  await h.setup([OUTSIDE, [3165, 3490], [1249, 3737], [1430, 10070], [2272, 4064], [2400, 9510]], { definitions: true });
  ({ ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells"));
  ({ PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea"));
});
after(() => h.teardown());

function caster(t, at) {
  const f = h.actor(t, { at, done: ["a_kingdom_divided"], items: [BOOK_OF_THE_DEAD] });
  const { Skill, Item, MagicSpellbook } = h.core;
  for (const skill of [Skill.MAGIC, Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  for (const [id, amount] of RUNES) f.player.getInventory().addItem(new Item(id, amount));
  f.player.setSpellbook(MagicSpellbook.ARCEUUS);
  return f;
}

/** "raised", or what the cast was answered with. */
function cast(f) {
  f.messages.length = 0;
  ArceuusSpells.handleSpell(f.player, "resurrect greater ghost");
  return f.player.getAttribute("arceuus:thrall") ? "raised" : f.messages.map((message) => message.text).join("|");
}

/** An instance as the content makes it, by the name or plugin the place goes by. */
function enter(f, { name = null, plugin = null }) {
  const area = new (class extends PrivateArea { getName() { return name; } })([]);
  if (plugin) area.pluginName = plugin;
  area.enter(f.player);
  f.player.setArea(area);
  f.t.after(() => { f.player.setArea(null); });
  return area;
}

const REFUSED = {
  "Castle Wars, the castle": [2400, 3100, 0],
  "Castle Wars, a waiting room": [2381, 9489, 0],
  "Chasm of Fire": [1430, 10070, 2],
  "Farming Guild": [1249, 3737, 0],
  "Farming Guild, east wing": [1265, 3743, 0],
  "Grand Exchange": [3165, 3490, 0],
  "Jormungand's Prison, basilisks": [2415, 10390, 0],
  "Jormungand's Prison, eastern basilisks": [2480, 10405, 0],
  "Ungael crater": [2272, 4061, 0],
  "Tombs of Amascut lobby": [3358, 9113, 0],
  "Theatre of Blood bank area": [3650, 3209, 0],
  "Guardians of the Rift": [3615, 9500, 0],
};
const ALLOWED = {
  "Lumbridge": OUTSIDE,
  "Castle Wars, the lobby": [2440, 3090, 0],
  "outside the Farming Guild": [1249, 3715, 0],
  "outside the Grand Exchange": [3165, 3460, 0],
  "Jormungand's Prison, dagannoths": [2446, 10437, 0],
  "Ungael, the shore": [2272, 4050, 0],
  "Tombs of Amascut, a room as recorded": [3935, 5160, 1],
  "Theatre of Blood, a room as recorded": [3295, 4249, 0],
  "Ver Sinhaza, by the entrance": [3672, 3220, 0],
};

for (const [name, at] of Object.entries(REFUSED)) test(`no thrall: ${name}`, (t) => {
  const f = caster(t, at);
  h.core.AreaManager.process(f.player);
  const prayer = f.player.getSkillManager().getCurrentLevel(h.core.Skill.PRAYER);
  assert.equal(cast(f), REFUSAL);
  assert.deepEqual(RUNES.map(([id]) => f.player.getInventory().getAmount(id)), RUNES.map(([, amount]) => amount), "the runes stay");
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.PRAYER), prayer);
  f.player.setLocation(new h.core.Location(...OUTSIDE));
  h.core.AreaManager.process(f.player);
  assert.equal(cast(f), "raised", "no cooldown started");
});

for (const [name, at] of Object.entries(ALLOWED)) test(`a thrall rises: ${name}`, (t) => {
  const f = caster(t, at);
  h.core.AreaManager.process(f.player);
  assert.equal(cast(f), "raised");
});

test("instances: by their own name, or the plugin they belong to", (t) => {
  for (const [area, answer] of [
    [{ name: "Nightmare Zone" }, REFUSAL], [{ name: "Soul Wars" }, REFUSAL], [{ name: "Clan Wars" }, REFUSAL],
    [{ plugin: "Construction" }, REFUSAL], [{ name: "Yama's Domain" }, "raised"], [{ name: "Theatre of Blood" }, "raised"],
    [{ name: "Tombs of Amascut" }, "raised"],
  ]) {
    const f = caster(t, OUTSIDE);
    enter(f, area);
    assert.equal(cast(f), answer, JSON.stringify(area));
  }
});

test("a sailing boat", (t) => {
  const f = caster(t, OUTSIDE);
  const aboard = t.mock.method(h.core.BoatManager, "getBoatAboard", (mobile) => (mobile === f.player ? {} : undefined));
  assert.equal(cast(f), REFUSAL);
  aboard.mock.restore();
  assert.equal(cast(f), "raised");
});

const BOSSES = { Galvek: 8095, "Robert the Strong": 8057, "Vanstrom Klause": 9569, "Fragment of Seren": 8917, "Lowerniel Drakan": 16204 };
for (const [name, id] of Object.entries(BOSSES)) test(`during the fight against ${name}, in the player's own instance`, (t) => {
  const within = (area) => {
    const f = caster(t, OUTSIDE);
    area.enter(f.player);
    f.player.setArea(area);
    return f;
  };
  const first = caster(t, OUTSIDE);
  const area = enter(first, { name: "quest" });
  assert.equal(cast(first), "raised", "before the fight");
  const boss = h.spawn(first, id, [OUTSIDE[0] + 5, OUTSIDE[1], 0]);
  assert.equal(cast(within(area)), "raised", "a boss outside the instance");
  area.add(boss);
  assert.equal(cast(within(area)), REFUSAL);
  assert.equal(cast(caster(t, OUTSIDE)), "raised", "a player outside the instance");
});

test("a thrall already up does nothing while its owner is in one of the places", (t) => {
  const f = caster(t, OUTSIDE);
  const target = h.spawn(f, 3029, [OUTSIDE[0] + 1, OUTSIDE[1], 0]); // a goblin
  assert.equal(cast(f), "raised");
  const attack = () => {
    const event = { player: f.player, thrall: f.player.getAttribute("arceuus:thrall"), target, cancelled: false };
    h.PM.emitCustomEvent("magic:thrall-attack", event);
    return event.cancelled;
  };
  assert.equal(attack(), false);
  f.player.setLocation(new h.core.Location(3165, 3490, 0));
  assert.equal(attack(), true);
});

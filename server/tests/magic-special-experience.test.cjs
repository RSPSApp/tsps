// Run after `yarn build`: node --test tests/magic-special-experience.test.cjs
// The experience of special attacks that deal magic damage, in play (Wiki, Combat, revision 15419318, Voidwaker, revision
// 15434118, and Eldritch Nightmare staff, revision 15373601). Every plugin loaded, a player who logged in, the special orb
// and the Attack option clicked as the client sends them, and real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("magic-special-experience");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

let core, I, S;
let next = 0;
/** Each player's hits, as they are queued. */
const queued = new WeakMap();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  S = core.Skill;
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  const api = PM.createApi("MagicSpecialExperienceTest");
  api.onCustomEvent("combat:hit-queued", ({ player, hit }) => { queued.get(player)?.push(hit); });
  // The Dawnbringer is Verzik's room's alone; where it works isn't what is tested.
  api.onCustomEvent("combat-special:can-use", (request) => { if (request.specialId === "dawnbringer") request.allow = true; });
});

const channel = () => ({
  kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
  send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
});
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const LAWN = [3205, 3225]; // Lumbridge, with room to the east

/** A player who has just logged in, wielding `weapon` (with `charges` under that key) and `worn`, on the `style`th combat style. */
async function enter(t, { weapon = I.ELDRITCH_NIGHTMARE_STAFF, charges = null, worn = {}, style = 0 } = {}) {
  const name = `special${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  const skills = [S.ATTACK, S.STRENGTH, S.DEFENCE, S.RANGED, S.MAGIC, S.HITPOINTS, S.PRAYER];
  for (const skill of skills) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  core.RegionManager.loadMapFiles(...LAWN, true);
  player.moveTo(new core.Location(...LAWN, 0));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  for (const [slot, id] of Object.entries(worn)) player.getEquipment().setItem(core.Equipment[`${slot}_SLOT`], new core.Item(id, 1));
  const item = new core.Item(weapon, 1);
  if (charges) item.setMetaValue(charges, 5000);
  player.getInventory().setItem(0, item);
  await connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: weapon, option: "Wield", optionIndex: 2 }]);
  ticks(1);
  assert.equal(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(), weapon, "wielded");
  player.setFightType(Object.values(item.getDefinition().getWeaponInterface().getFightType())[style]);
  ticks(3);
  const lines = [], hits = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  queued.set(player, hits);
  const experience = () => skills.map((skill) => player.getSkillManager().getExperience(skill));
  const start = experience();
  const c = {
    player, lines, hits,
    /** Each skill's experience since the login, those that got any. */
    gained: () => Object.fromEntries(experience().map((now, i) => [skills[i].getName().toLowerCase(), now - start[i]]).filter(([, gain]) => gain > 0)),
    attack: (npc) => connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]),
    orb: () => {
      const orb = core.CacheDefinitions.getComponentId("orbs:specbutton");
      return connection.dispatch([{ type: "widget_action", widgetId: orb, groupId: orb >>> 16, childId: orb & 0xffff, slot: -1, buttonNum: 1 }]);
    },
    /** A spell of the book cast by hand, with its runes. */
    cast: (name) => {
      const spell = core.CacheDefinitions.getSpellByName(name);
      for (const rune of core.CombatSpells.getCombatSpellByName(name).itemsRequired(player)) player.getInventory().add(rune.clone(), false);
      return connection.dispatch([{ type: "spell_on_npc", targetIndex: c.npc.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId }]);
    },
    /** The dragonfire shield's Activate, then Attack: a blast that hits, by a Defence level no dummy's Magic defence holds against. */
    blast: async () => {
      player.getSkillManager().setCurrentLevels(S.DEFENCE, 5000, false);
      const shield = (387 << 16) | 20; // wornitems:slot5
      await connection.dispatch([{ type: "widget_action", widgetId: shield, groupId: 387, childId: 20, buttonNum: 2, slot: -1, itemId: I.DRAGONFIRE_SHIELD }]);
      ticks(1);
      assert.equal(player.getPacketSender().getVarp(301), 2, "the blast is armed");
      await c.attack(c.npc);
    },
    /** The special orb, then Attack. */
    special: async () => {
      player.setSpecialPercentage(100);
      await c.orb();
      await c.attack(c.npc);
    },
  };
  return c;
}

/** As `enter`, with a monster `distance` tiles to the east. */
async function facing(t, npcId, { distance = 7, ...player } = {}) {
  const c = await enter(t, player);
  c.npc = core.NPC.create(npcId, new core.Location(LAWN[0] + distance, LAWN[1], 0));
  c.npc.setHitpoints(500);
  c.npc.getMovementQueue().setBlockMovement?.(true);
  World.getNpcs().add(c.npc);
  t.after(() => World.getNpcs().remove(c.npc));
  return c;
}

/** `gained` is exactly these skills, each to the rounding of a single experience drop. */
function pays(gained, expected, what) {
  const due = Object.fromEntries(Object.entries(expected).filter(([, amount]) => amount > 0));
  assert.deepEqual(Object.keys(gained).sort(), Object.keys(due).sort(), `${what}: ${JSON.stringify(gained)}`);
  for (const [skill, amount] of Object.entries(due)) assert.ok(Math.abs(gained[skill] - amount) < 1, `${what}: ${gained[skill]} ${skill}, not ${amount}`);
}

/** The first special of a login, over and over until `hits` have hit and `misses` missed: what each pays for its damage. */
async function firstSpecials(t, setup, due, { hits = 2, misses = 0, energy = 45 } = {}) {
  let hit = 0, missed = 0;
  for (let run = 0; hit < hits || missed < misses; run++) {
    assert.ok(run < 60, `only ${hit} hits and ${missed} misses`);
    const c = await facing(t, core.NpcIdentifiers.HILL_GIANT, setup);
    if (hit >= hits) c.player.getSkillManager().setCurrentLevels(S.MAGIC, 1, false); // to see a miss
    await c.special();
    for (let tick = 0; tick < 12 && !c.hits.length; tick++) ticks(1);
    assert.deepEqual([c.hits.length, c.player.getSpecialPercentage()], [1, energy], c.lines.join(" | "));
    const damage = c.hits[0].getTotalDamage();
    pays(c.gained(), due(damage), `${damage} damage`);
    if (damage > 0) hit++; else missed++;
  }
}
/** Wiki, Combat: "2 experience per damage dealt" in Magic, and 4 to 3 in Hitpoints. */
const magic = (damage) => ({ magic: damage * 2, hitpoints: (damage * 4) / 3 });

test("Invocate pays 10 Magic experience for the cast and 2 a damage, also before any spell since the login", (t) =>
  firstSpecials(t, {}, (damage) => ({ ...magic(damage), magic: 10 + damage * 2 }), { hits: 3, misses: 1 }));

for (const [name, setup, options] of [
  ["the volatile nightmare staff's", () => ({ weapon: I.VOLATILE_NIGHTMARE_STAFF })],
  ["the volatile nightmare staff (Deadman)'s", () => ({ weapon: I.VOLATILE_NIGHTMARE_STAFF_DEADMAN_ })],
  ["the Voidwaker (Deadman)'s", () => ({ weapon: I.VOIDWAKER_DEADMAN_, distance: 1 }), { energy: 50 }],
  ["the accursed sceptre's", () => ({ weapon: I.ACCURSED_SCEPTRE, charges: "accursed-sceptre-charges" }), { energy: 50 }],
  ["the Eye of Ayak's", () => ({ weapon: I.EYE_OF_AYAK, charges: "eye-of-ayak-charges" }), { energy: 50 }],
  ["the Dawnbringer's", () => ({ weapon: I.DAWNBRINGER }), { energy: 65 }],
  ["the eclipse atlatl's", () => ({
    weapon: I.ECLIPSE_ATLATL, worn: { HEAD: I.ECLIPSE_MOON_HELM, BODY: I.ECLIPSE_MOON_CHESTPLATE, LEG: I.ECLIPSE_MOON_TASSETS }, distance: 1,
  }), { energy: 50 }],
]) {
  test(`${name} special pays 2 Magic experience a damage before any spell too`, (t) => firstSpecials(t, setup(), magic, options));
}

test("the Deadman Volatile Nightmare staff shows the staff special's max hit", async (t) => {
  for (const weapon of [I.VOLATILE_NIGHTMARE_STAFF, I.VOLATILE_NIGHTMARE_STAFF_DEADMAN_]) {
    const c = await facing(t, core.NpcIdentifiers.HILL_GIANT, { weapon });
    assert.equal(c.player.getCombatSpecial()?.getId(), "volatile_nightmare_staff");
    const base = core.DamageFormulas.getVolatileNightmareStaffBaseMaxHit(c.player);
    assert.equal(
      core.DamageFormulas.calculateMaxMagicHit(c.player, undefined, true),
      core.DamageFormulas.applyMagicDamageBonus(c.player, base),
      `weapon ${weapon} special max hit`
    );
  }
});

test("the lithic sceptre's Explosive Shatter pays 2 Magic experience for each damage of its magic hit before any spell too", async (t) => {
  for (let run = 0, seen = 0; seen < 2; run++) {
    assert.ok(run < 40, "it never hit");
    const c = await facing(t, core.NpcIdentifiers.HILL_GIANT, { weapon: I.LITHIC_SCEPTRE, charges: "lithic-sceptre-charges" });
    c.player.setAttribute("lithic-sceptre:shatter-stacks", 5);
    c.player.getCombat().setTarget(c.npc);
    c.player.getCombat().setAttackDelay(20); // no ordinary attack with it
    await c.orb(); // it goes off without an attack
    ticks(4);
    assert.equal(c.hits.length, 2, "a magic and a typeless hit");
    const damage = c.hits.find((hit) => !hit.isStatusDamage()).getTotalDamage();
    pays(c.gained(), magic(damage), `${damage} damage`);
    if (damage > 0) seen++;
  }
});

test("in a defensive style a magic special pays 1.33 Magic and 1 Defence a damage", async (t) => {
  const style = Object.values(new core.Item(I.VOLATILE_NIGHTMARE_STAFF, 1).getDefinition().getWeaponInterface().getFightType())
    .findIndex((each) => each.getStyle() === core.FightStyle.DEFENSIVE);
  assert.ok(style >= 0);
  const split = (damage) => ({ magic: (damage * 4) / 3, defence: damage, hitpoints: (damage * 4) / 3 });
  await firstSpecials(t, { weapon: I.VOLATILE_NIGHTMARE_STAFF, style }, split);
});

// Wiki: it "will provide 2 Magic experience per damage dealt". Live: rsprox 1637, 1694, 1698, 1702 and 1703.
test("the Voidwaker's special pays 2 Magic experience a damage in every style, its other blows the style's", async (t) => {
  const styles = Object.values(new core.Item(I.VOIDWAKER, 1).getDefinition().getWeaponInterface().getFightType());
  assert.equal(styles.length, 4);
  for (const style of styles.keys()) await firstSpecials(t, { weapon: I.VOIDWAKER, distance: 1, style }, magic, { energy: 50 });
  const c = await facing(t, core.NpcIdentifiers.HILL_GIANT, { weapon: I.VOIDWAKER, distance: 1 });
  await c.attack(c.npc);
  for (let i = 0; i < 200 && !c.hits.some((hit) => hit.getTotalDamage() > 0); i++) ticks(1);
  const damage = c.hits.reduce((sum, hit) => sum + hit.getTotalDamage(), 0);
  assert.ok(damage > 0);
  pays(c.gained(), { attack: damage * 4, hitpoints: (damage * 4) / 3 }, `${damage} damage without the special`);
});

// Wiki, Combat dummy, revision 14913427: "no experience will be granted for hitting it".
for (const [name, { spell, ordinary, blast, ...setup }, blows] of [
  ["Invocate", {}, 1],
  ["Immolate", { weapon: "VOLATILE_NIGHTMARE_STAFF" }, 1],
  ["the Voidwaker's special", { weapon: "VOIDWAKER", distance: 1 }, 1],
  ["the Saradomin sword's special and its lightning", { weapon: "SARADOMIN_SWORD", distance: 1 }, 2],
  ["the dragonfire shield's blast", { weapon: "VOIDWAKER", distance: 1, blast: true }, 1],
  ["a cast spell", { weapon: "STAFF_OF_FIRE", spell: "Wind Strike" }, 1],
  ["an ordinary blow", { weapon: "VOIDWAKER", distance: 1, ordinary: true }, 1],
]) {
  test(`${name} pays no experience at a house's combat dummies, for the cast or the damage`, async (t) => {
    for (const dummy of ["poh_combat_dummy_npc", "poh_combat_dummy_undeadslayer_npc"]) {
      for (let run = 0, hit = false; !hit; run++) {
        assert.ok(run < 60, `${dummy}: it never hit`);
        const c = await facing(t, core.CacheDefinitions.getNpcId(dummy), { distance: 3, ...setup, weapon: setup.weapon && I[setup.weapon], worn: blast ? { SHIELD: I.DRAGONFIRE_SHIELD } : {} });
        if (spell) await c.cast(spell);
        else if (blast) await c.blast();
        else if (ordinary) await c.attack(c.npc);
        else await c.special();
        for (let tick = 0; tick < 12 && !c.hits.length; tick++) ticks(1);
        c.player.getCombat().reset(); // one attack a login
        ticks(5);
        assert.equal(c.hits.length >= 1 && c.hits.length <= blows, true, `${dummy}: ${c.hits.length} hits; ${c.lines.join(" | ")}`);
        if (!spell && !ordinary && !blast) assert.ok(c.player.getSpecialPercentage() < 100, `${dummy}: the special went off`);
        if (blast) assert.equal(c.player.getPacketSender().getVarp(301), 0, `${dummy}: the blast went off`);
        assert.deepEqual(c.gained(), {}, dummy);
        hit = c.hits.length === blows && c.hits.every((each) => each.getTotalDamage() > 0);
      }
    }
  });
}

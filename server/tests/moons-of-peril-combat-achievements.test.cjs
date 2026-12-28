// Run after `yarn build`: node --test tests/moons-of-peril-combat-achievements.test.cjs
// The Moons of Peril's Combat Achievements (docs/moons-of-peril.md), earned and failed by playing: a real
// login, the statue's click, real attacks that land on the Moon or its clones, the arenas' own loop, food
// and potions used from the inventory, the Lunar Chest's Claim, and a real logout and save. Every plugin is
// loaded and World.process runs every tick; only the socket is fake. What the developer commands do stands in
// for time: ::moonphase's jump picks the glyph or special, ::moonhp's wears a Moon down before its last hit.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
const { THRALL_DAMAGE_ATTRIBUTE } = require("../plugins/achievements/combatachievements/tasks/Thralls.CombatAchievements");

const RUN = Math.random().toString(36).slice(2, 6);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "moons-tasks-"));
const names = [];
let core, Items, Common, Cycle, Progress, Data;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Items = core.ItemIdentifiers;
  core.RegionManager.init();
  // The visible Moons' stats and immunities, which the startup gives the Moons that fight.
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
  Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
  require("../plugins/bosses/moonsofperil/Scoreboard.MoonsOfPeril")._useFile(path.join(scratch, "scoreboard.json"));
  const api = PM.createApi("moons-tasks-test");
  api.onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
  // Every hit is accurate, the players' and the Moons', so no test waits on luck.
  api.onCombatHitRoll((event) => { event.forceAccurate = true; });
  PM.emitServerStartup({});
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (names.includes(player?.getUsername())) World.getPlayers().remove(player);
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  await persistence.flush();
  for (const name of names) await persistence.delete(name).catch(() => {});
  PM.emitServerShutdown({});
  fs.rmSync(scratch, { recursive: true, force: true });
});

// ------------------------------------------------------------------ playing

function channel() {
  return { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {} };
}

const REFAILURE_SETTING_VARBIT = 12457; // ca_refailure_notifications_enabled
const NEYPOTZLI = [1351, 9582, 0]; // the Ancient Prison's camp

/** Into the world on the saved character (a maxed new one in Neypotzli the first time). */
function login(t, name = `mp${RUN}${names.length}`) {
  const isNew = !names.includes(name);
  if (isNew) names.push(name);
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const client = { name, player, lines: [] };
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  const plain = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { client.lines.push({ tick: World.getProcessCycle(), text }); return typed(type, text, ...rest); });
  t.mock.method(sender, "sendMessage", (text, ...rest) => { client.lines.push({ tick: World.getProcessCycle(), text }); return plain(text, ...rest); });
  t.after(() => { if (World.getPlayerByName(name) === player) World.getPlayers().remove(player); });
  if (isNew) {
    player.setAttribute("tutorial-island:progress", 1000);
    for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "RANGED", "MAGIC"]) {
      player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false)
        .setExperience(core.Skill[skill], core.SkillManager.getExperienceForLevel(99));
    }
    player.setAttribute(Common.NO_WARNING_ATTRIBUTE, true);
    player.moveTo(new core.Location(...NEYPOTZLI));
  }
  tick(client, 3);
  assert.equal(player.busy(), false, "free to act");
  return client;
}

/** World ticks, the player kept standing through them. */
function tick({ player }, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    player.setHitpoints(99);
    World.process();
  }
}

/** Time in which nothing happens: only the world's clock moves. */
const wait = (ticks) => { World.processCycle += ticks; };

/** Out of the world and back, through the save. */
async function relog(t, client) {
  World.getPlayers().remove(client.player);
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return login(t, client.name);
}

/** What ::moonreset does: the Moons stand again, as after the chest, but no chest was opened. */
const reset = ({ player }) => { for (const moon of Common.MOONS) Common.setDead(player, moon, false); };
const fightOf = ({ player }, moon) => Cycle.arenaOf(moon).fights.get(player);
/** A glyph whose Moon can be hit from its first tick (Blue's first follows Frost Storm, which it sits out). */
const FIRST_GLYPH = { blood: 1, blue: 2, eclipse: 1 };

/** Steps onto one of the Moon's glyphs. */
const stand = ({ player }, moon, glyph) => player.moveTo(Common.tileAt(moon, Common.data.glyphs[glyph]));

/** Moves the Moon's loop (::moonphase): the segment starts on the next tick. */
function phase(moon, focus) {
  const arena = Cycle.arenaOf(moon);
  assert.equal(arena.jumpTo(arena.segments.findIndex((segment) => segment.focus === focus)), true);
}

const statues = new Map();
function statueOf(moon) {
  if (statues.has(moon)) return statues.get(moon);
  const { statue: id, area: [x1, x2, y1, y2] } = Common.data.moons[moon];
  for (const x of [x1 - 16, x2 + 16]) for (const y of [y1 - 16, y2 + 16]) core.RegionManager.loadMapFiles(x, y);
  for (let x = x1 - 20; x <= x2 + 20; x++) for (let y = y1 - 20; y <= y2 + 20; y++) {
    const found = (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? []).find((object) => object.getId() === id);
    if (found) { statues.set(moon, found); return found; }
  }
  throw new Error(`no statue for ${moon}`);
}

/** Uses the Moon's statue from beside it and arrives in its arena. */
function enter(client, moon, { focus = FIRST_GLYPH[moon], early = 0 } = {}) {
  const { player } = client;
  const statue = statueOf(moon);
  const at = statue.getLocation();
  const beside = [[0, -1], [-1, 0], [0, 3], [3, 0], [1, -1], [-1, 1], [1, 3], [3, 1]].map(([dx, dy]) => at.clone().add(dx, dy))
    .find((tile) => !core.RegionManager.blocked(tile, null));
  player.moveTo(beside);
  tick(client);
  if (early > 0) { phase(moon, focus); tick(client, early); }
  new ObjectActionPacketListener().executeAction(player, statue.getId(), at.getX(), at.getY(), 1);
  if (early === 0) phase(moon, focus);
  for (let i = 0; i < 20 && !fightOf(client, moon); i++) tick(client);
  const fight = fightOf(client, moon);
  assert.ok(fight, `in the ${moon} arena`);
  return fight;
}

function wield(client, item, ammo = null) {
  const { player } = client;
  if (ammo) player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ammo, 1000));
  player.getInventory().setItem(0, new core.Item(item, 1));
  EquipPacketListener.equip(player, item, 0, core.Inventory.INTERFACE_ID);
  assert.equal(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), item, `wielded: ${client.lines.slice(-3).map(({ text }) => text)}`);
}

/** One swing at the Moon that lands on it. */
function hitOnce(client, moon) {
  const fight = fightOf(client, moon);
  const before = client.lines.length;
  let landed = 0;
  const watching = PM.createApi("moons-tasks-swing");
  let on = true;
  watching.onCombatHitResolved(({ attacker, target }) => { if (on && attacker === client.player && target === fight.arena.npc) landed++; });
  client.player.getCombat().attack(fight.arena.npc);
  for (let i = 0; i < 15 && landed === 0; i++) tick(client);
  on = false;
  client.player.getCombat().reset();
  assert.ok(landed > 0, "the swing landed");
  return client.lines.slice(before);
}

/** Beats the Moon with real hits, worn down first; returns the tick it fell on. */
function finish(client, moon) {
  const fight = fightOf(client, moon);
  phase(moon, FIRST_GLYPH[moon]);
  stand(client, moon, FIRST_GLYPH[moon]);
  tick(client);
  client.player.getCombat().attack(fight.arena.npc);
  // Kept at its last hitpoint: the Blood Moon heals off what it deals.
  for (let i = 0; i < 40 && !fight.killed; i++) { fight.setHp(1); tick(client); }
  assert.equal(fight.killed, true, `the ${moon} moon is subdued`);
  return World.getProcessCycle();
}

/** The kill's landing and its tasks. */
const land = (client) => tick(client, 10);

function kill(client, moon) {
  enter(client, moon);
  const at = finish(client, moon);
  land(client);
  return at;
}

function claim(client) {
  const { player } = client;
  player.moveTo(new core.Location(1513, 9582, 0));
  tick(client);
  const chest = [[1512, 9579]].map(([x, y]) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
    .find((object) => object.getId() === Common.data.chest.loc)).find(Boolean);
  assert.ok(chest, "the Lunar Chest");
  new ObjectActionPacketListener().executeAction(player, chest.getId(), 1512, 9579, 1);
  tick(client, 5);
  player.closeInterruptibleInterfaces();
  player.setAttribute("moons-of-peril:chest", null);
  player.moveTo(new core.Location(...NEYPOTZLI));
  tick(client);
}

function useItem(client, item, option) {
  client.player.getInventory().setItem(0, new core.Item(item, 1));
  const clickType = core.CacheDefinitions.getItem(item).inventoryActions.indexOf(option) + 1;
  assert.ok(clickType > 0, option);
  ItemActionPacketListener.handleAction(client.player, core.Inventory.INTERFACE_ID, item, 0, clickType);
}

// ------------------------------------------------------------------ what the player was told

const plainText = (text) => String(text).replace(/<[^>]*>/g, "");
const done = ({ player }, task) => Progress.isComplete(player, Data.taskNamed(task).id);
/** Ticks at which the player was told a task is complete. */
const completedAt = ({ lines }, task) => lines.filter(({ text }) => plainText(text).includes("Congratulations, you've completed") && plainText(text).includes(`: ${task} (`)).map((line) => line.tick);
const failures = ({ lines }, task) => lines.filter(({ text }) => plainText(text).startsWith(`You have failed ${task}: `));
const reason = (line) => plainText(line.text).replace(/^You have failed [^:]*: /, "");
const RUN_TASKS = ["Back to Our Roots", "Perilous Dancer", "Moons of Peril Speed-Trialist", "Moons of Peril Speed-Chaser"];

// ------------------------------------------------------------------ one run

test("a quick, clean run with a dragon scimitar earns the run's tasks when the third Moon falls, and the chest Lunar Triplet", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  // The Moon's own attacks do not count against Perilous Dancer: stand on the glyph through one.
  const fight = enter(client, "blood");
  const { message } = fight.arena.spec.attack;
  let struck = false;
  for (let i = 0; i < 60 && !struck; i++) {
    if (i % 12 === 0) phase("blood", 1);
    tick(client);
    struck = client.player.getHitpoints() < 99 && client.lines.some(({ text }) => text === message);
  }
  assert.ok(struck, "a regular attack hurt");
  finish(client, "blood");
  land(client);
  wield(client, Items.DRAGON_SCIMITAR_OR_);
  kill(client, "blue");
  for (const task of RUN_TASKS) assert.equal(done(client, task), false, `${task} waits for the third Moon`);
  wield(client, Items.DRAGON_SCIMITAR);
  enter(client, "eclipse");
  const at = finish(client, "eclipse");
  land(client);
  for (const task of RUN_TASKS) assert.deepEqual(completedAt(client, task), [at + 8], `${task}, eight ticks after the kill`);
  for (const task of ["Back to Our Roots", "Perilous Dancer"]) assert.equal(failures(client, task).length, 0, task);

  assert.equal(done(client, "Lunar Triplet"), false);
  claim(client);
  assert.equal(done(client, "Lunar Triplet"), true);
  const told = client.lines.findIndex(({ text }) => plainText(text).includes("Lunar Triplet"));
  assert.match(plainText(client.lines[told - 1].text), /^Your Lunar Chest count is: 1\.$/, "right after the count");
});

test("another weapon fails Back to Our Roots once a run, and a swap before the hit lands does not hide it", (t) => {
  const client = login(t);
  wield(client, Items.ABYSSAL_WHIP);
  enter(client, "blood");
  phase("blood", 1);
  tick(client);
  const fight = fightOf(client, "blood");
  client.player.getCombat().attack(fight.arena.npc);
  let swung = false;
  const animate = client.player.performAnimation.bind(client.player);
  t.mock.method(client.player, "performAnimation", (...args) => { swung = true; return animate(...args); });
  for (let i = 0; i < 10 && !swung; i++) tick(client);
  wield(client, Items.DRAGON_SCIMITAR);
  tick(client, 2);
  assert.deepEqual(failures(client, "Back to Our Roots").map(reason), ["You attacked a Moon with something other than a Dragon Scimitar."]);
  finish(client, "blood");
  land(client);
  wield(client, Items.ABYSSAL_WHIP);
  kill(client, "blue");
  kill(client, "eclipse");
  assert.equal(failures(client, "Back to Our Roots").length, 1, "told once");
  assert.equal(done(client, "Back to Our Roots"), false);
  assert.equal(done(client, "Perilous Dancer"), true, "the other tasks go on");
});

test("leaving Neypotzli in mid-run fails Back to Our Roots without a line, and only that task of the run", (t) => {
  const client = login(t);
  const out = () => {
    client.player.moveTo(new core.Location(3222, 3218, 0));
    tick(client, 2);
    client.player.moveTo(new core.Location(...NEYPOTZLI));
    tick(client, 2);
  };
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blood");
  kill(client, "blue");
  out();
  kill(client, "eclipse");
  assert.equal(done(client, "Back to Our Roots"), false);
  assert.equal(failures(client, "Back to Our Roots").length, 0, "no line of its own was recorded");
  assert.equal(done(client, "Perilous Dancer"), true, "the run itself goes on");
  assert.equal(done(client, "Moons of Peril Speed-Chaser"), true);
  // The next run is judged afresh, and leaving once its third Moon is down costs nothing.
  claim(client);
  kill(client, "blood");
  kill(client, "blue");
  enter(client, "eclipse");
  finish(client, "eclipse");
  out();
  land(client);
  assert.equal(done(client, "Back to Our Roots"), true);
});

test("a spell cast with the scimitar in hand is not an attack with it, and only the caster fails", (t) => {
  const caster = login(t);
  const other = login(t);
  wield(caster, Items.DRAGON_SCIMITAR);
  wield(other, Items.DRAGON_SCIMITAR);
  enter(caster, "blood");
  enter(other, "blood");
  for (const rune of [Items.AIR_RUNE, Items.MIND_RUNE]) caster.player.getInventory().adds(rune, 100);
  stand(caster, "blood", 1);
  stand(other, "blood", 1);
  phase("blood", 1);
  tick(caster);
  caster.player.getCombat().setCastSpell(CombatSpells.WIND_STRIKE);
  hitOnce(caster, "blood");
  hitOnce(other, "blood");
  assert.deepEqual(failures(caster, "Back to Our Roots").map(reason), ["You attacked a Moon with something other than a Dragon Scimitar."]);
  assert.equal(failures(other, "Back to Our Roots").length, 0);
});

test("special damage and the burn off the glyph fail Perilous Dancer a tick later, the jaguars' first drain does not", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  const { player } = client;
  const fight = enter(client, "blood", { focus: 7 });
  const hurts = [];
  const hurt = fight.hurt.bind(fight);
  t.mock.method(fight, "hurt", (...args) => { const dealt = hurt(...args); hurts.push({ tick: World.getProcessCycle(), dealt }); return dealt; });
  phase("blood", 0);
  tick(client, 6);
  assert.equal(hurts.length, 1, "drained");
  assert.ok(hurts[0].dealt > 0);
  assert.equal(failures(client, "Perilous Dancer").length, 0, "the drain is spared");
  // Under a jaguar's paws for its first strike.
  player.moveTo(Common.tileAt("blood", Common.data.specials.jaguars.jaguars[0].front[0]));
  for (let i = 0; i < 12 && hurts.length === 1; i++) tick(client);
  assert.ok(hurts.length > 1 && hurts.at(-1).dealt > 0, "clawed");
  const at = World.getProcessCycle();
  tick(client);
  assert.deepEqual(failures(client, "Perilous Dancer").map((line) => [line.tick, reason(line)]), [[at + 1, "You took damage from the Moon's special attack."]]);
  finish(client, "blood");
  land(client);
  kill(client, "blue");
  kill(client, "eclipse");
  assert.equal(done(client, "Perilous Dancer"), false);
  assert.equal(done(client, "Back to Our Roots"), true, "the other tasks go on");

  // The next run is judged afresh; off the glyph it fails again.
  claim(client);
  client.lines.length = 0;
  enter(client, "blood", { focus: 1 });
  phase("blood", 1);
  player.moveTo(Common.tileAt("blood", [-6, -6]));
  tick(client, 20);
  assert.equal(failures(client, "Perilous Dancer").length, 1, "burnt");
});

test("eight and six minutes from walking into the first arena", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  // The time by the statue, before the arena, is not the run's (rsprox 1104).
  wait(300);
  enter(client, "blood");
  const start = World.getProcessCycle();
  finish(client, "blood");
  land(client);
  kill(client, "blue");
  enter(client, "eclipse");
  wait(640 - (World.getProcessCycle() - start));
  finish(client, "eclipse");
  land(client);
  assert.equal(done(client, "Moons of Peril Speed-Chaser"), false, "over six minutes");
  assert.equal(done(client, "Moons of Peril Speed-Trialist"), true, "under eight");
  assert.deepEqual(failures(client, "Moons of Peril Speed-Chaser"), []);

  const slow = login(t);
  wield(slow, Items.DRAGON_SCIMITAR);
  kill(slow, "blood");
  kill(slow, "blue");
  wait(800);
  kill(slow, "eclipse");
  assert.equal(done(slow, "Moons of Peril Speed-Trialist"), false, "over eight minutes");
});

test("walking out before any Moon is down starts the run again", (t) => {
  const client = login(t);
  wield(client, Items.ABYSSAL_WHIP);
  enter(client, "blood");
  phase("blood", 1);
  tick(client);
  hitOnce(client, "blood");
  assert.equal(failures(client, "Back to Our Roots").length, 1);
  wait(600);
  client.player.moveTo(new core.Location(...NEYPOTZLI));
  tick(client);
  wield(client, Items.DRAGON_SCIMITAR);
  for (const moon of Common.MOONS) kill(client, moon);
  assert.equal(done(client, "Back to Our Roots"), true);
  assert.equal(done(client, "Moons of Peril Speed-Chaser"), true);
});

test("a chest opened on two Moons is no Lunar Triplet, and Moons from before the run was kept earn no run task", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blood");
  kill(client, "blue");
  claim(client);
  assert.ok(client.lines.some(({ text }) => plainText(text) === "Your Lunar Chest count is: 1."));
  assert.equal(done(client, "Lunar Triplet"), false);

  const older = login(t);
  wield(older, Items.DRAGON_SCIMITAR);
  // A save from before these tasks: two Moons subdued, and nothing known of how.
  Common.setDead(older.player, "blood", true);
  Common.setDead(older.player, "blue", true);
  kill(older, "eclipse");
  for (const task of RUN_TASKS) assert.equal(done(older, task), false, task);
});

test("a run goes on through a logout: its failures, its clock and the tasks not told yet", async (t) => {
  let client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  enter(client, "blood", { focus: 1 });
  phase("blood", 1);
  client.player.moveTo(Common.tileAt("blood", [-6, -6]));
  tick(client, 20);
  assert.equal(failures(client, "Perilous Dancer").length, 1, "burnt");
  finish(client, "blood");
  // Out before the kill's tasks are told.
  tick(client, 2);
  assert.equal(done(client, "Fortified"), false);
  client = await relog(t, client);
  assert.equal(completedAt(client, "Fortified").length, 1, "told on the way back in");
  assert.equal(completedAt(client, "High Hitter").length, 1);
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blue");
  kill(client, "eclipse");
  assert.equal(done(client, "Perilous Dancer"), false, "still failed");
  assert.equal(done(client, "Back to Our Roots"), true);
  assert.equal(done(client, "Moons of Peril Speed-Chaser"), true);
});

test("a run's clock is not read across a server restart, and the rest of it is", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blood");
  kill(client, "blue");
  // As saved by a server that started at another time: its ticks are not this one's.
  const run = client.player.getAttribute("moons-of-peril:run");
  client.player.setAttribute("moons-of-peril:run", { ...run, world: run.world - 1 });
  kill(client, "eclipse");
  assert.equal(done(client, "Moons of Peril Speed-Trialist"), false);
  assert.equal(done(client, "Moons of Peril Speed-Chaser"), false);
  assert.equal(done(client, "Back to Our Roots"), true);
  assert.equal(done(client, "Perilous Dancer"), true);
});

// ------------------------------------------------------------------ one Moon

test("Fortified: food or a potion used in the fight fails it on the spot, before the fight is fine", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  client.player.setHitpoints(50);
  useItem(client, Items.SHARK, "Eat");
  enter(client, "blood");
  assert.equal(failures(client, "Fortified").length, 0);
  useItem(client, Items.MOONLIGHT_POTION_4_, "Drink");
  const drunk = World.getProcessCycle();
  assert.deepEqual(failures(client, "Fortified").map((line) => [line.tick, reason(line)]), [[drunk, "You consumed supplies during the fight."]]);
  tick(client, 4);
  useItem(client, Items.SHARK, "Eat");
  assert.equal(failures(client, "Fortified").length, 1, "once a fight");
  finish(client, "blood");
  land(client);
  assert.equal(done(client, "Fortified"), false);

  enter(client, "blue");
  tick(client, 4);
  useItem(client, Items.SHARK, "Eat");
  assert.equal(failures(client, "Fortified").length, 2, "food too");
  finish(client, "blue");
  land(client);
  assert.equal(done(client, "Fortified"), false);

  enter(client, "eclipse");
  const at = finish(client, "eclipse");
  land(client);
  assert.deepEqual(completedAt(client, "Fortified"), [at + 5], "a Moon without any, five ticks after it");
});

test("Betrayal: the Moon's own weapon worn as it falls", (t) => {
  const own = [
    ["blood", "DUAL_MACUAHUITL", "Dual macuahuitl"],
    ["blue", "BLUE_MOON_SPEAR", "Frostmoon spear"],
    ["eclipse", "ECLIPSE_ATLATL", "Eclipse atlatl"],
  ];
  for (const [moon, weapon, told] of own) {
    const client = login(t);
    // Another Moon's weapon will not do.
    wield(client, moon === "blood" ? Items.BLUE_MOON_SPEAR : Items.DUAL_MACUAHUITL);
    enter(client, moon);
    const failedAt = finish(client, moon);
    assert.deepEqual(failures(client, "Betrayal").map((line) => [line.tick, reason(line)]), [[failedAt, `You weren't using the ${told}.`]]);
    land(client);
    assert.equal(done(client, "Betrayal"), false);
    reset(client);
    // Fought with a scimitar, finished with the Moon's own.
    wield(client, Items.DRAGON_SCIMITAR);
    enter(client, moon);
    tick(client);
    hitOnce(client, moon);
    wield(client, Items[weapon], moon === "eclipse" ? Items.ATLATL_DART : null);
    const at = finish(client, moon);
    land(client);
    assert.deepEqual(completedAt(client, "Betrayal"), [at + 5], moon);
    assert.equal(failures(client, "Betrayal").length, 1);
  }
});

test("High Hitter: down before a second special starts, one already running on arrival not counted", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  // Two specials met in the fight.
  enter(client, "blood", { focus: 7 });
  phase("blood", 0);
  tick(client, 2);
  phase("blood", 4);
  tick(client, 2);
  finish(client, "blood");
  land(client);
  assert.equal(done(client, "High Hitter"), false);
  // In during Frost Storm, then through Weapon Freeze (rsprox 1693).
  enter(client, "blue", { focus: 0, early: 10 });
  assert.equal(fightOf(client, "blue").special?.name, "storm", "walked in on it");
  phase("blue", 4);
  tick(client, 2);
  const at = finish(client, "blue");
  land(client);
  assert.deepEqual(completedAt(client, "High Hitter"), [at + 5]);
  assert.equal(failures(client, "High Hitter").length, 0, "no line of its own was recorded");
});

test("The Clone Zone: only the clones attacked", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blood");
  assert.equal(done(client, "The Clone Zone"), false, "the Eclipse Moon's alone");
  enter(client, "eclipse");
  phase("eclipse", 1);
  tick(client);
  hitOnce(client, "eclipse");
  assert.deepEqual(failures(client, "The Clone Zone").map(reason), ["You attacked the main Eclipse Moon."]);
  hitOnce(client, "eclipse");
  assert.equal(failures(client, "The Clone Zone").length, 1, "once a fight");
  killByClones(client);
  assert.equal(done(client, "The Clone Zone"), false);

  reset(client);
  enter(client, "eclipse", { focus: 3 });
  const at = killByClones(client);
  assert.deepEqual(completedAt(client, "The Clone Zone"), [at + 5]);
  assert.equal(failures(client, "Back to Our Roots").length, 0, "a scimitar's parry is a scimitar's attack");

  // Another weapon on a clone is another weapon on a Moon.
  reset(client);
  wield(client, Items.ABYSSAL_WHIP);
  enter(client, "eclipse", { focus: 3 });
  killByClones(client);
  assert.equal(failures(client, "Back to Our Roots").length, 1);
});

/** Parries clones, by attacking each as it rises, until one of the hits subdues the Moon. */
function killByClones(client) {
  const fight = fightOf(client, "eclipse");
  phase("eclipse", 4);
  tick(client, 5);
  fight.setHp(1);
  for (let i = 0; i < 50 && !fight.killed; i++) {
    const clone = fight.state.clones?.find(({ npc, age }) => age <= 2 && npc?.isRegistered?.());
    if (clone) client.player.getCombat().attack(clone.npc);
    tick(client);
  }
  assert.equal(fight.killed, true, "subdued through its clones");
  const at = World.getProcessCycle();
  land(client);
  return at;
}

test("punching the ice blocks and hitting the jaguars is no attack on a Moon", (t) => {
  const client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  const { player } = client;
  const blue = enter(client, "blue", { focus: 3 });
  phase("blue", 4);
  tick(client, 8);
  assert.equal(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), -1, "the weapon is frozen");
  const block = blue.state.blocks[blue.state.target];
  player.getCombat().attack(block);
  for (let i = 0; i < 45 && !blue.state.retrieved; i++) tick(client);
  assert.equal(blue.state.retrieved, true, "punched free");
  finish(client, "blue");
  land(client);
  const blood = enter(client, "blood", { focus: 7 });
  phase("blood", 0);
  tick(client, 5);
  wield(client, Items.ABYSSAL_WHIP);
  const jaguar = blood.state.jaguars.find(({ focus }) => focus !== blood.state.safe);
  player.getCombat().attack(jaguar.npc);
  for (let i = 0; i < 15 && !client.lines.some(({ text }) => /doesn't possess any of your blood/.test(text)); i++) tick(client);
  assert.ok(client.lines.some(({ text }) => /doesn't possess any of your blood/.test(text)), "the jaguar was hit");
  assert.equal(failures(client, "Back to Our Roots").length, 0);
});

test("Fat of the Land: thirty Moons in one stay, through a logout but not past the way out", async (t) => {
  let client = login(t);
  wield(client, Items.DRAGON_SCIMITAR);
  kill(client, "blood");
  kill(client, "blue");
  client.player.moveTo(new core.Location(3222, 3218, 0));
  tick(client, 2);
  assert.deepEqual(failures(client, "Fat of the Land").map(reason), ["You left the dungeon before defeating 30 Moons of Peril."]);
  client.player.moveTo(new core.Location(...NEYPOTZLI));
  tick(client, 2);
  reset(client);
  for (let count = 1; count <= 29; count++) {
    kill(client, Common.MOONS[count % 3]);
    if (count % 3 === 0) reset(client);
    if (count === 14) { client = await relog(t, client); wield(client, Items.DRAGON_SCIMITAR); }
  }
  assert.equal(done(client, "Fat of the Land"), false, "the two from before are not counted");
  reset(client);
  enter(client, "blood");
  const at = finish(client, "blood");
  land(client);
  assert.deepEqual(completedAt(client, "Fat of the Land"), [at + 5]);
  // "Combat Achievement Tasks - Repeat failure" on, or a task already done never sends its failure line.
  client.player.getPacketSender().sendVarbit(REFAILURE_SETTING_VARBIT, 1);
  assert.equal(client.player.getPacketSender().getVarbit(REFAILURE_SETTING_VARBIT), 1);
  client.player.moveTo(new core.Location(3222, 3218, 0));
  tick(client, 2);
  assert.equal(failures(client, "Fat of the Land").length, 0, "leaving after thirty is no failure");
});

// ------------------------------------------------------------------ damage that is no attack

/** A player who attacks nothing of their own accord. */
function bystander(t) {
  const client = login(t);
  client.player.setAutoRetaliate(false);
  return client;
}
const wear = ({ player }, slot, item) => { player.getEquipment().setItem(core.Equipment[slot], item); core.BonusManager.update(player); };
const suffering = (charges) => { const ring = new core.Item(Items.RING_OF_SUFFERING_R_, 1); ring.setMetaValue("ring-of-suffering:charges", charges); return ring; };
/** What a ring of recoil or of suffering gives back of a hit. */
const recoilOf = (damage) => Math.floor(damage / 10) + 1;

/** What comes off the player's own Moon from here on, hit by hit (not what it does to itself). */
function watchMoon(t, client, moon) {
  const fight = fightOf(client, moon);
  const lost = [];
  const { damage } = fight;
  t.mock.method(fight, "damage", function (amount) { lost.push(amount); damage.call(this, amount); });
  return lost;
}

/** The hits that hurt of the Moon's next attack that does, taken on its glyph; every recoil has landed when this returns. */
function struckBy(client, moon, { by = [client], each = () => {} } = {}) {
  const { arena } = fightOf(client, moon);
  const hits = [];
  let quiet = 0, on = true;
  PM.createApi("moons-tasks-struck").onCombatHitResolved(({ attacker, target, hit }) => {
    if (on && attacker === arena.npc && target === client.player && hit.getTotalDamage() > 0) { hits.push(hit.getTotalDamage()); quiet = 0; }
  });
  for (let i = 0; i < 120 && (hits.length === 0 || quiet < 3); i++) {
    if (hits.length === 0 && i % 12 === 0) {
      phase(moon, FIRST_GLYPH[moon]);
      for (const each of by) stand(each, moon, FIRST_GLYPH[moon]);
    }
    for (const { player } of by) player.setHitpoints(99);
    quiet++;
    each();
    World.process();
  }
  on = false;
  assert.ok(hits.length > 0, "the Moon's attack hurt");
  return hits;
}

test("recoil and Vengeance come off the player's own Moon, once each", (t) => {
  for (const [name, arm, back] of [
    ["ring of recoil", (client) => wear(client, "RING_SLOT", new core.Item(Items.RING_OF_RECOIL, 1)), (hits) => hits.map(recoilOf)],
    ["ring of suffering (r)", (client) => wear(client, "RING_SLOT", suffering(1000)), (hits) => hits.map(recoilOf)],
    ["Vengeance", ({ player }) => player.setHasVengeance(true), ([first]) => [Math.max(1, Math.floor(first * 0.75))]],
    ["neither", () => {}, () => []],
  ]) {
    const client = bystander(t);
    enter(client, "eclipse");
    arm(client);
    const lost = watchMoon(t, client, "eclipse");
    const hits = struckBy(client, "eclipse");
    assert.deepEqual(lost, back(hits), `${name}: hits of ${hits}`);
    World.getPlayers().remove(client.player);
  }
});

test("a thrall's hits come off the player's own Moon", (t) => {
  const client = bystander(t);
  wield(client, Items.DRAGON_SCIMITAR);
  const fight = enter(client, "eclipse");
  phase("eclipse", 1);
  stand(client, "eclipse", 1);
  tick(client);
  const { player } = client;
  const applied = [];
  PM.createApi("moons-tasks-thrall").onCustomEvent("combat:locked-damage", ({ target, hit }) => {
    if (target === fight.arena.npc && hit.getOrigin() === "thrall") applied.push(hit.getDamage());
  });
  t.mock.method(core.Misc ?? require("../dist/util/Misc").Misc, "getRandom", (range) => range);
  ArceuusThralls.summon(player, 10878, 6, 3, 8);
  const lost = watchMoon(t, client, "eclipse");
  let swings = 0;
  for (let i = 0; i < 40 && applied.length < 2; i++) {
    if (i % 12 === 0) phase("eclipse", 1);
    if (i % 6 === 0) { hitOnce(client, "eclipse"); swings++; }
    tick(client);
  }
  assert.ok(applied.length >= 2, "the thrall hit");
  assert.deepEqual(applied.slice(0, 2), [3, 3]);
  assert.equal(lost.length, swings + applied.length, "the player's hits and the thrall's, once each");
  const counted = () => Number(player.getAttribute(THRALL_DAMAGE_ATTRIBUTE)) || 0;
  assert.equal(counted(), applied.reduce((sum, damage) => sum + damage, 0), "and only the thrall's count for Sit Back and Relax");

  // What a hit takes off, not what it rolled; nothing while the Moon is away.
  const { HitDamage, HitMask } = core;
  const land = () => {
    const before = counted();
    fight.arena.npc.decrementHealth(new HitDamage(3, HitMask.RED).setOrigin("thrall").setSource(player));
    return counted() - before;
  };
  const away = t.mock.method(fight, "canHit", () => false);
  assert.equal(land(), 0, "away for a special");
  away.mock.restore();
  phase("eclipse", 1);
  fight.setHp(2);
  assert.equal(land(), 2, "the last two hitpoints");
});

test("an attack comes off the player's own Moon once", (t) => {
  const client = bystander(t);
  wield(client, Items.DRAGON_SCIMITAR);
  const fight = enter(client, "eclipse");
  phase("eclipse", 1);
  stand(client, "eclipse", 1);
  tick(client);
  const dealt = [];
  PM.createApi("moons-tasks-once").onCombatHitResolved(({ attacker, hit }) => { if (attacker === client.player) dealt.push(hit.getTotalDamage()); });
  while (dealt.reduce((sum, damage) => sum + damage, 0) === 0) { phase("eclipse", 1); hitOnce(client, "eclipse"); }
  assert.equal(fight.hp, 500 - dealt.reduce((sum, damage) => sum + damage, 0));
});

test("each player's recoil comes off their own Moon alone, and nothing off one that a special has taken away", (t) => {
  const ringed = bystander(t);
  const other = bystander(t);
  wear(ringed, "RING_SLOT", suffering(1000));
  enter(other, "eclipse");
  enter(ringed, "eclipse");
  const [lost, others] = [ringed, other].map((client) => watchMoon(t, client, "eclipse"));
  const hits = struckBy(ringed, "eclipse", { by: [ringed, other] });
  assert.deepEqual([lost, others], [hits.map(recoilOf), []]);

  const fight = fightOf(ringed, "eclipse");
  t.mock.method(fight, "canHit", () => false);
  const { HitDamage, HitMask } = core;
  const hit = new HitDamage(9, HitMask.RED).markReflected().setOrigin("recoil").setSource(ringed.player);
  fight.arena.npc.getCombat().getHitQueue().addPendingDamage([hit]);
  tick(ringed);
  assert.equal(lost.length, hits.length);
  assert.equal(hit.getDamage(), 0, "and it shows a 0");
});

test("a Moon can't be poisoned or envenomed (Wiki infobox)", (t) => {
  const client = bystander(t);
  for (const moon of Common.MOONS) {
    const { npc } = enter(client, moon).arena;
    for (const venom of [false, true]) assert.equal(core.CombatFactory.poisonEntity(npc, 30, venom ? 2 : 1), false, `${moon}, ${venom ? "venom" : "poison"}`);
    assert.equal(npc.isPoisoned(), false);
  }
});

test("a run on recoil alone earns Back to Our Roots, and The Clone Zone at the Eclipse Moon", (t) => {
  const client = bystander(t);
  wield(client, Items.ABYSSAL_WHIP);
  wear(client, "RING_SLOT", suffering(10000));
  for (const moon of ["blood", "blue", "eclipse"]) {
    const fight = enter(client, moon);
    // Kept at its last hitpoint: the Blood Moon heals off what it deals.
    struckBy(client, moon, { each: () => { if (!fight.killed) fight.setHp(1); } });
    assert.equal(fight.killed, true, `the ${moon} moon is subdued`);
    land(client);
  }
  for (const task of ["Back to Our Roots", "The Clone Zone"]) {
    assert.equal(done(client, task), true, task);
    assert.equal(failures(client, task).length, 0, task);
  }
});

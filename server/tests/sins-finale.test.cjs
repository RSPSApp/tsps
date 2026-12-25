// Run after a build: node --test --test-concurrency=1 tests/sins-finale.test.cjs
//
// Sins of the Father, stages 102 to 138: the Arboretum, the new weapons, Safalaan's walk, the Castle
// Drakan arrival, the Vanstrom fight, a death in it, the escape, the hideout ending and the
// completion. Real Player, plugins, cache and map (quest-capture-harness); tiles and tick offsets are
// those of RSProx captures local 1140 and 101499 (source tiles; the scenes run in copies of them).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");

const PREREQUISITES = ["priest_in_peril", "in_search_of_the_myreque", "in_aid_of_the_myreque",
  "darkness_of_hallowvale", "vampyre_slayer", "taste_of_hope"];
const BITS = "quest.sins_of_the_father.bits";
const HELD = "sins-of-the-father:veliaf-items";
const FLAIL = 24699, LOGS = 24691, NOTE = 24682, SICKLE = 2963, RUBY_SICKLE = 24693, ENCHANTED = 24695;
const BLISTER_SICKLE = 24697, IVANDIS = 22398, EMERALD = 22435, KNIFE = 946, COINS = 995, TOME = 24690;
const BUCKET = 1929, DRAGON_AXE = 6739, COSMIC = 564, FIRE = 554, SHARK = 385;
const VANSTROM = 9569, VANSTROM_BETWEEN = 9570, VANSTROM_ENRAGE = 9571, BLOODVELD = 9573;
const GRAVEYARD = [3706, 3187, 0];

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3719, 3214], [3706, 3187], [3587, 3358], [3570, 3358], [3600, 9614], [3597, 9615], [3606, 3215],
    [3633, 3359], [3624, 3357], [3621, 3361], [3699, 3180]]);
  core = h.core;
});
after(() => h.teardown());

const give = (f, ...ids) => { for (const id of ids) f.player.getInventory().add(new core.Item(id, 1), false); };
const has = (f, id) => f.player.getInventory().getAmount(id);
const wield = (f, id) => f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));

function actor(t, { stage = 0, at = [3707, 3187, 0], items = [], skills = {}, ...options } = {}) {
  const f = h.actor(t, { done: PREREQUISITES, stage, at, ...options });
  for (const [name, level] of Object.entries({ HITPOINTS: 99, ATTACK: 99, MAGIC: 99, WOODCUTTING: 99, ...skills })) {
    f.player.getSkillManager().setMaxLevels(core.Skill[name], level);
    f.player.getSkillManager().setCurrentLevel(core.Skill[name], level, false);
  }
  give(f, ...items);
  const sender = f.player.getPacketSender();
  for (const name of ["sendSong", "sendJingle", "sendCameraMoveTo", "sendSound", "sendClientScript", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.calls.push({ tick: f.tick, name, args });
      return original(...args);
    };
  }
  return f;
}

const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === f.player
  && (id === undefined ? ![8220, 8230].includes(npc.getId()) : npc.getId() === id));
const one = (f, id) => owned(f, id)[0];
const area = (f) => (typeof f.player.getArea()?.toSource === "function" ? f.player.getArea() : null);
const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
const where = (f, mobile = f.player) => xyz(area(f)?.contains(mobile.getLocation())
  ? area(f).toSource(mobile.getLocation()) : mobile.getLocation());
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cinematic = (f) => varbit(f, 542) === 1;
const calls = (f, name) => f.calls.filter((call) => call.name === name);
const songs = (f) => calls(f, "sendSong").map((call) => call.args[0]);
const line = (f) => h.shown(f)?.text ?? "";
const messages = (f) => f.messages.map((message) => message.text);
const drawn = (f, text) => f.calls.some((call) => call.name === "sendString"
  && call.args.some((arg) => String(arg).replace(/<br>/g, " ").includes(text)));
const objectAt = (f, id, [x, y, z]) => core.MapObjects.get(id, area(f).sourceTile(x, y, z), area(f));
const place = (f, [x, y, z = 0]) => f.player.moveTo(area(f) ? area(f).sourceTile(x, y, z) : new core.Location(x, y, z));
const keepAlive = (f) => f.player.setHitpoints(99);

/** The player's actors move and fight, their hits land, and update flags clear, as World.process has them. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of owned(f)) {
      npc.process();
      npc.setNeedsPlacement(false);
      npc.getUpdateFlag().reset();
    }
    core.HitQueue.processAll(core.World.processCycle);
  }
}

function until(f, done, limit = 60, what = "condition", each = null) {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    each?.();
    tick(f);
  }
  assert.fail(`${what} never happened; at ${where(f)}, stage ${h.stage(f)}, chat ${JSON.stringify(h.shown(f))}, said ${JSON.stringify(f.said.slice(-4))}`);
}

async function next(f) {
  const at = f.tick;
  await h.continueLine(f);
  return at;
}

/** Continues (and waits through scenes) until a line matches; it is left on screen. */
async function readTo(f, pattern, picks = [], limit = 600) {
  for (let i = 0; i < limit; i++) {
    const shown = h.shown(f);
    if (shown?.text && pattern.test(shown.text)) return;
    if (!shown?.text) tick(f);
    else if (shown.who === "menu") await h.choose(f, picks.shift());
    else await next(f);
  }
  assert.fail(`never said ${pattern}; ${JSON.stringify(f.said.slice(-6))}`);
}

/** Continues the line matching `pattern` and waits for the next line: returns the ticks between. */
async function beatAfter(f, pattern, nextPattern, limit = 60) {
  await readTo(f, pattern);
  const at = await next(f);
  until(f, () => nextPattern.test(line(f)), limit, `${nextPattern}`);
  return f.tick - at;
}

const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) <= 1, `${what}: +${actual}, live +${expected}`);

function beside(f, id, [x, y, z], from = [x, y - 1, z]) {
  const npc = h.spawn(f, id, [x, y, z]);
  f.player.moveTo(new core.Location(...from));
  h.ticks(f, 2);
  return npc;
}

function shut(f) {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f);
}

function interact(f, id, option, tile, at = null) {
  const location = at ?? new core.Location(...tile);
  const object = new core.GameObject(id, location, 10, 0, f.player.getPrivateArea());
  const definition = core.ObjectDefinition.forPlayer(id, f.player);
  const clickType = definition.getInteractions().indexOf(option) + 1;
  const event = { player: f.player, object, objectId: id, definition, option, clickType,
    location: { x: location.getX(), y: location.getY(), z: location.getZ() }, handled: false };
  h.PM.emitObjectInteraction(event);
  return event;
}

const useItem = (f, used, usedWith) => {
  const items = f.player.getInventory().getItems();
  const usedSlot = items.findIndex((item) => item?.getId() === used);
  const usedWithSlot = items.findIndex((item) => item?.getId() === usedWith);
  h.PM.emitItemOnItem({ player: f.player, usedItemId: used, usedWithItemId: usedWith, usedSlot, usedWithSlot,
    usedItem: items[usedSlot], usedWithItem: items[usedWithSlot], handled: false });
};

// ---------------------------------------------------------------------------
// The Arboretum
// ---------------------------------------------------------------------------

test("the shelves give the note in an item box (106 and 108) and the note is a long scroll", (t) => {
  const f = actor(t, { stage: 104, at: [3624, 3360, 0] });
  const stages = [];
  const set = f.player.setAttribute.bind(f.player);
  f.player.setAttribute = (key, value) => {
    if (key === "quest.sins_of_the_father.stage") stages.push(value);
    return set(key, value);
  };
  interact(f, 37999, "Search", [3624, 3357, 0]);
  assert.deepEqual(stages, [106, 108]);
  assert.equal(has(f, NOTE), 1);
  assert.ok(drawn(f, "You find an old note on the shelves."));
  shut(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === NOTE);
  ItemActionPacketListener.handleAction(f.player, 149 << 16, NOTE, slot, 1, "Read");
  tick(f);
  const scroll = calls(f, "sendClientScript").find((call) => String(call.args[2] ?? "").startsWith("Sentinel Gortstein"));
  assert.ok(scroll, "the captured scroll text");
  const gallons = Number(/requires (\d+) gallons/.exec(scroll.args[2])[1]);
  const totals = [];
  for (let north = 2; north <= 5; north++) for (let south = 2; south <= 4; south++) totals.push(7 * north + 4 * south);
  assert.ok(totals.includes(gallons), `${gallons} gallons is in the captured range`);
});

test("the valve says its setting in a message box with its sound, and the tree waits for the right water", async (t) => {
  const f = actor(t, { stage: 108, at: [3621, 3363, 0], items: [DRAGON_AXE], attributes: { [BITS]: (29 << 26) } });
  interact(f, 37997, "Turn", [3621, 3364, 0]);
  assert.equal(h.stage(f), 110);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (187 << 16) | 3, groupId: 187, childId: 3, action: 3, handled: false });
  assert.match(line(f), /^You set the valve to 3\./);
  assert.ok(calls(f, "sendSound").some((call) => call.args[0] === 2372));
  shut(f);
  // 3 north (21) is not 29 yet: the tree cannot be cut and nothing is written.
  place(f, [3632, 3359]);
  await h.clickObject(f, 37989, [3633, 3359]);
  assert.equal(h.stage(f), 110);
  assert.ok(messages(f).some((text) => /too dry/.test(text)));
  interact(f, 37998, "Turn", [3621, 3359, 0]);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (187 << 16) | 3, groupId: 187, childId: 3, action: 2, handled: false });
  shut(f);
  assert.ok(!messages(f).some((text) => /Water begins/.test(text)), "live says nothing more");
  place(f, [3632, 3359]);
  await h.clickObject(f, 37989, [3633, 3359]);
  tick(f, 20);
  assert.equal(h.stage(f), 112, "the weakened tree is 112, before any log");
  assert.ok(messages(f).some((text) => /You swing your axe/.test(text)), "Woodcutting's own chopping");
  assert.ok(has(f, LOGS) >= 1, "Woodcutting gives the logs");
});

test("water poured on the tree does nothing", async (t) => {
  const f = actor(t, { stage: 110, items: [BUCKET] });
  place(f, [3632, 3359]);
  tick(f, 1);
  const slot = f.player.getInventory().getItems().findIndex((item) => item.getId() === BUCKET);
  await h.dispatch(f, { type: "item_on_object", itemId: BUCKET, slot, widgetId: 149 << 16, objectId: 37989, x: 3633, y: 3359 });
  tick(f, 3);
  assert.ok(messages(f).includes("You pour water onto the tree. It doesn't do anything though."));
});

// ---------------------------------------------------------------------------
// The weapons
// ---------------------------------------------------------------------------

test("crate, Lvl-3 Enchant, blisterwood sickle and flail: item boxes, Yes/No menus, 120", async (t) => {
  const f = actor(t, { stage: 118, at: [3597, 9614, 0], items: [LOGS, KNIFE, IVANDIS, RUBY_SICKLE, COSMIC] });
  for (let i = 0; i < 5; i++) give(f, FIRE);
  interact(f, 32575, "Search", [3597, 9615, 0]);
  assert.equal(has(f, SICKLE), 1);
  assert.ok(drawn(f, "You take a blessed silver sickle from the crate."));
  shut(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === RUBY_SICKLE);
  h.PM.emitSpellOnItem({ player: f.player, spellName: "Lvl-3 Enchant", itemId: RUBY_SICKLE, slot, handled: false });
  assert.equal(has(f, ENCHANTED), 1);
  assert.equal(has(f, RUBY_SICKLE), 0);
  assert.equal(has(f, COSMIC), 0, "the spell's runes");
  assert.equal(has(f, FIRE), 0);
  assert.ok(messages(f).includes("You enchant the ruby sickle."));
  assert.ok(!messages(f).some((text) => /cannot be cast/.test(text)));
  assert.ok(f.animations.some((animation) => animation.id === 931));

  useItem(f, LOGS, ENCHANTED);
  assert.equal(h.shown(f).title, "Craft a blisterwood sickle?");
  assert.equal(has(f, BLISTER_SICKLE), 0, "nothing before Yes");
  await h.choose(f, "Yes.");
  assert.equal(has(f, BLISTER_SICKLE), 1);
  assert.ok(drawn(f, "You combine the components into a blisterwood sickle."));
  shut(f);
  useItem(f, BLISTER_SICKLE, IVANDIS);
  assert.equal(h.shown(f).title, "Create a blisterwood flail?");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 120);
  assert.deepEqual([has(f, FLAIL), has(f, EMERALD), has(f, IVANDIS)], [1, 1, 0]);
  assert.ok(drawn(f, "You combine the components into a blisterwood flail."));
});

test("seven logs go to Vertida in an item box (116)", async (t) => {
  const f = actor(t, { stage: 114, at: [3599, 9611, 0] });
  for (let i = 0; i < 8; i++) give(f, LOGS);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 8220, stepId: "sM_w-r", kind: "message" });
  assert.equal(has(f, LOGS), 1);
  assert.equal(h.stage(f), 116);
  const event = { player: f.player, npcId: 8220, stepId: "sM_w-r", kind: "message" };
  give(f, LOGS, LOGS, LOGS, LOGS, LOGS, LOGS);
  h.PM.emitCustomEvent("npc-dialogue:action", event);
  assert.deepEqual(event.box, { items: [LOGS] });
});

// ---------------------------------------------------------------------------
// Safalaan's walk
// ---------------------------------------------------------------------------

test("Safalaan's walk: a held box over the fade, 124 at the graveyard three ticks in, 126, then four lines", async (t) => {
  const f = actor(t, { stage: 122, at: [3719, 3214, 0], items: [FLAIL] });
  const safalaan = h.spawn(f, 8272, [3719, 3215, 0]);
  await h.talk(f, safalaan);
  await readTo(f, /^Come\. Let us return/);
  const start = await next(f);
  assert.ok(drawn(f, "You and Safalaan return to the graveyard."));
  assert.equal(h.stage(f), 122);
  until(f, () => h.stage(f) === 124, 6, "124");
  near(f.tick - start, 3, "124");
  assert.deepEqual(where(f), GRAVEYARD);
  until(f, () => /Well it looks like everything is ready/.test(line(f)), 8, "Vanescula");
  near(f.tick - start, 6, "Vanescula");
  await readTo(f, /^I understand\./);
  await next(f);
  assert.equal(h.stage(f), 126);
  shut(f);

  const vanescula = h.spawn(f, 8292, [3708, 3187, 0]);
  f.player.moveTo(new core.Location(3707, 3187, 0));
  tick(f, 2);
  await h.talk(f, vanescula);
  await h.continueLine(f);
  await h.choose(f, "I'm ready.");
  const said = [];
  for (let i = 0; i < 4; i++) {
    said.push(`${h.shown(f).who}: ${line(f)}`);
    await next(f);
  }
  assert.match(said[0], /^PLAYER: I'm ready\./);
  assert.match(said[1], /^Safalaan Hallow: This is it\./);
  assert.match(said[2], /^Veliaf Hurtz: Myreque prevail\./);
  assert.match(said[3], /^PLAYER: Myreque prevail\./);
  assert.equal(h.shown(f), null, "the fade follows");
  until(f, () => h.stage(f) === 128, 6, "the castle");
});

// ---------------------------------------------------------------------------
// Castle Drakan
// ---------------------------------------------------------------------------

/** From "Myreque prevail." to the first line in the copy. */
function startArrival(t, options = {}) {
  const f = actor(t, { stage: 126, items: [], ...options });
  wield(f, FLAIL);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 8216, stepId: "HgxSdS", handled: false });
  return f;
}

test("the arrival: 128 at the rebuild, the cast four ticks later, each beat on a Continue, 130 and the fight", async (t) => {
  const f = startArrival(t);
  const start = f.tick;
  until(f, () => h.stage(f) === 128, 6, "128");
  near(f.tick - start, 3, "rebuild");
  assert.deepEqual(where(f), [3587, 3358, 0]);
  assert.ok(area(f), "a private copy");
  assert.ok(cinematic(f));
  assert.ok(songs(f).includes(147));
  until(f, () => one(f, 9575), 8, "the cast");
  near(f.tick - start, 7, "the cast");
  for (const [id, tile] of [[9600, [3585, 3356, 0]], [9601, [3588, 3356, 0]], [9555, [3586, 3356, 0]],
    [9525, [3587, 3357, 0]], [9539, [3587, 3359, 0]], [9534, [3588, 3358, 0]]]) {
    assert.deepEqual(where(f, one(f, id)), tile, `actor ${id}`);
  }
  until(f, () => /Vanescula\? What's going on here/.test(line(f)), 40, "the first line");
  near(f.tick - start, 38, "first line");
  assert.ok(songs(f).includes(673));
  assert.deepEqual(where(f, one(f, 9575)), [3572, 3358, 0], "walked 13 west");
  assert.deepEqual(where(f, one(f, 9525)), [3574, 3357, 0]);
  assert.deepEqual(where(f), [3574, 3358, 0]);
  assert.equal(h.shown(f).npcId, 9566);

  near(await beatAfter(f, /What's going on here/, /gift for my brother/), 8, "Vanstrom comes down");
  assert.deepEqual(where(f, one(f, 9566)), [3569, 3355, 0]);
  near(await beatAfter(f, /^But\.\.\.$/, /when I was young/), 21, "Lowerniel appears");
  assert.deepEqual(where(f, one(f, 9579)), [3561, 3358, 0]);
  near(await beatAfter(f, /But lying, Vanescula/, /Lying was never/), 20, "he walks down");
  assert.deepEqual(where(f, one(f, 9579)), [3567, 3358, 0]);
  near(await beatAfter(f, /cross the Lord of Vampyrium|cross the lord of Vampyrium/, /^No!$/i), 10, "sentinels");
  assert.equal(owned(f, 9600).length + owned(f, 9601).length + owned(f, 9599).length + owned(f, 9602).length, 0);
  assert.ok(songs(f).includes(668));
  near(await beatAfter(f, /^No!$/, /Let's get him/), 16, "Vanescula caught");
  assert.ok(one(f, 9577), "trapped");
  assert.ok(one(f, 9526) && one(f, 9553) && one(f, 9546), "armed");
  near(await beatAfter(f, /^No! Wait!/, /Kael! Vertida!/), 4, "burnt");
  await next(f);
  tick(f, 2);
  assert.equal(owned(f, 9553).length + owned(f, 9556).length + owned(f, 9550).length + owned(f, 9546).length, 0);
  near(await beatAfter(f, /Deal with the rest of this/, /waited a long time/), 14, "Lowerniel leaves");
  assert.equal(owned(f, 9579).length + owned(f, 9577).length, 0);
  assert.deepEqual(where(f, one(f, 9566)), [3571, 3358, 0]);
  near(await beatAfter(f, /This time\.\.\./, /deal with you myself/), 6, "transform");
  assert.equal(h.shown(f).npcId, 9567);
  near(await beatAfter(f, /deal with you myself/, /^Wait!/), 11, "barrier");
  assert.deepEqual(where(f, one(f, 9526)), [3576, 3357, 0]);
  near(await beatAfter(f, /Safalaan don't/, /Well, well/), 3, "Safalaan walks");
  near(await beatAfter(f, /You talk too much/, /Shall we begin/), 7, "punched");
  assert.ok(one(f, 9541), "Safalaan is down");
  await readTo(f, /Shall we begin/);
  const begin = await next(f);
  until(f, () => h.stage(f) === 130, 6, "130");
  near(f.tick - begin, 3, "130");
  assert.ok(!cinematic(f));
  assert.deepEqual(where(f), [3574, 3357, 0]);
  const vanstrom = one(f, VANSTROM);
  assert.deepEqual(where(f, vanstrom), [3571, 3358, 0]);
  for (const [id, x, y] of [[38000, 3575, 3357], [38001, 3575, 3353], [38001, 3575, 3360]]) {
    assert.ok(objectAt(f, id, [x, y, 0]), `barrier ${id} at ${x},${y}`);
  }
  assert.ok(songs(f).includes(672));
  until(f, () => calls(f, "sendSound").some((call) => call.args[0] === 106 || call.args[0] === 178), 8, "his first attack");
});

test("an arrival talk shut early comes back to the graveyard at 128, and Veliaf plays it again", async (t) => {
  const f = startArrival(t);
  until(f, () => /What's going on here/.test(line(f)), 45, "the first line");
  shut(f);
  until(f, () => !area(f), 12, "back");
  assert.deepEqual(where(f), GRAVEYARD);
  assert.equal(h.stage(f), 128);
  assert.ok(!cinematic(f));
  const veliaf = beside(f, 9520, [3707, 3188, 0], [3706, 3188, 0]);
  await h.talk(f, veliaf);
  assert.match(line(f), /We need to get back to Darkmeyer/);
  await h.continueLine(f);
  await h.choose(f, "Let's go.");
  await readTo(f, /What's going on here/, [], 80);
  assert.deepEqual(where(f), [3574, 3358, 0]);
});

// ---------------------------------------------------------------------------
// The fight
// ---------------------------------------------------------------------------

/** Veliaf's "Let's go." at 130: straight into the fight. */
async function enterFight(t, options = {}) {
  const f = actor(t, { stage: 130, ...options });
  wield(f, FLAIL);
  const veliaf = beside(f, 9520, [3707, 3188, 0], [3706, 3188, 0]);
  await h.talk(f, veliaf);
  await h.continueLine(f);
  await h.choose(f, "Let's go.");
  await h.continueLine(f);
  until(f, () => one(f, VANSTROM), 12, "the fight copy");
  until(f, () => !cinematic(f), 12, "play handed back");
  f.vanstrom = one(f, VANSTROM);
  return f;
}

const hit = (f, damage, target = f.vanstrom) => {
  const damageObject = new core.HitDamage(damage, core.HitMask.RED);
  h.PM.emitCombatHitDamage({ attacker: f.player, target, damage: damageObject, accurate: true,
    combatType: core.CombatType.MELEE, hit: { getDelay: () => 0 } });
  return damageObject.getDamage();
};
const beforeDeath = (npc) => {
  const event = { npc, preventDeath: false };
  h.PM.emitNpcBeforeDeath(event);
  return event.preventDeath;
};

test("re-entry puts the player straight back at 3572,3358 with Vanstrom at the stairs side", async (t) => {
  const f = await enterFight(t);
  assert.deepEqual(where(f), [3572, 3358, 0]);
  assert.ok(songs(f).includes(672));
  assert.ok(one(f, 9541), "Safalaan lies there");
  assert.equal(h.stage(f), 130);
});

test("a blood blow heals Vanstrom a third of what it deals, not its roll before the prayer", async (t) => {
  const f = await enterFight(t);
  f.vanstrom.getCombat().reset();
  tick(f, 4); // a blow already thrown lands first
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  const method = core.CombatFactory.getMethod(f.vanstrom);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.999; // a blood blow, the most it can roll
  const heals = [];
  f.vanstrom.heal = (amount) => heals.push(amount);
  method.start(f.vanstrom, f.player);
  const [blow] = method.hits(f.vanstrom, f.player);
  const dealt = blow.getTotalDamage();
  assert.ok(dealt > 0 && dealt <= 12, `prayed: ${dealt}`);
  tick(f, 4);
  assert.equal(heals[0], Math.floor(dealt / 3), JSON.stringify(heals));
});

test("his shadow blow lowers Attack once and never stacks", async (t) => {
  const f = await enterFight(t);
  f.vanstrom.getCombat().reset();
  tick(f, 4);
  const method = core.CombatFactory.getMethod(f.vanstrom);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const skills = f.player.getSkillManager();
  const base = skills.getMaxLevel(core.Skill.ATTACK);
  skills.setCurrentLevel(core.Skill.ATTACK, base);
  const shadow = () => {
    Math.random = () => 0.999;
    method.blow = "shadow";
    method.start(f.vanstrom, f.player);
    method.blow = "shadow";
    method.hits(f.vanstrom, f.player);
    tick(f, 4);
    keepAlive(f);
  };
  shadow();
  const lowered = skills.getCurrentLevel(core.Skill.ATTACK);
  assert.ok(lowered < base, `lowered to ${lowered}`);
  shadow();
  shadow();
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), lowered);
});

test("only the Blisterwood flail hurts Vanstrom", async (t) => {
  const f = await enterFight(t);
  assert.equal(hit(f, 30), 30);
  wield(f, 29796); // a halberd
  assert.equal(hit(f, 30), 0);
});

test("a real flail attack lands on Vanstrom, and lethal damage takes him through both phases", async (t) => {
  const f = await enterFight(t, { skills: { STRENGTH: 99, DEFENCE: 99 } });
  const start = f.vanstrom.getHitpoints();
  await f.connection.dispatch([{ type: "npc_option", index: f.vanstrom.getIndex(), clickType: 2 }]);
  // The player's own turn, as Player.process runs combat around its movement.
  until(f, () => f.vanstrom.getHitpoints() < start, 60, "a hit", () => {
    keepAlive(f);
    const combat = f.player.getCombat();
    if (!combat.hasPendingWork()) return;
    combat.preMovementProcess();
    f.player.getMovementQueue().processEntityPursuit();
    combat.postMovementProcess();
  });
  // The engine's own death path: lethal damage through the hit queue.
  const lethal = () => f.vanstrom.getCombat().getHitQueue()
    .addPendingDamage([new core.HitDamage(1000, core.HitMask.RED)]);
  f.player.getCombat().reset();
  lethal();
  until(f, () => f.vanstrom.getNpcTransformationId() === VANSTROM_BETWEEN, 4, "phase one over");
  until(f, () => f.vanstrom.getNpcTransformationId() === VANSTROM_ENRAGE, 20, "phase two", () => keepAlive(f));
  tick(f, 4);
  assert.equal(h.stage(f), 130);
  lethal();
  until(f, () => h.stage(f) === 132, 4, "the kill", () => keepAlive(f));
  until(f, () => one(f, 9568), 8, "the escape");
});

test("the specials come in turn, never the same twice running, with their messages and effects", async (t) => {
  const f = await enterFight(t);
  const specials = [];
  const seen = () => {
    for (const message of f.messages) {
      if (message.counted || message.type) continue;
      const name = /summons a bloodveld/.test(message.text) ? "bloodveld"
        : /Darkness emanates/.test(message.text) ? "darkness" : /summons a magical blood orb/.test(message.text) ? "orb" : null;
      if (name) specials.push({ name, tick: message.tick });
      message.counted = true;
    }
  };
  for (let i = 0; i < 700 && new Set(specials.map((s) => s.name)).size < 3; i++) {
    keepAlive(f);
    f.vanstrom.setHitpoints(700);
    tick(f);
    seen();
  }
  assert.equal(new Set(specials.map((s) => s.name)).size, 3, JSON.stringify(specials));
  // His shouts reach the chatbox as MSG(116) "name|line" (all five captures).
  assert.ok(messages(f).includes("Vanstrom Klause|My pets will feast on your corpse!"));
  for (let i = 1; i < specials.length; i++) {
    assert.notEqual(specials[i].name, specials[i - 1].name);
    const gap = specials[i].tick - specials[i - 1].tick;
    assert.ok(gap >= 40 && gap <= 62, `${gap} ticks between specials (live 45-60)`);
  }
  for (const text of ["You are consumed by the darkness", "You manage to avoid the darkness"]) {
    if (messages(f).some((message) => message.includes(text))) return;
  }
  tick(f, 3);
  assert.ok(messages(f).some((message) => /darkness/i.test(message)));
});

test("the bloodveld bursts beside the player; shot down first it leaves acid", async (t) => {
  const f = await enterFight(t);
  // The special's own draw: 0 is the bloodveld, the first listed.
  const random = Math.random;
  let forced = true;
  Math.random = () => (forced ? 0 : random());
  t.after(() => { Math.random = random; });
  until(f, () => one(f, BLOODVELD), 60, "the bloodveld", () => keepAlive(f));
  forced = false;
  const veld = one(f, BLOODVELD);
  assert.ok([3351, 3365].includes(where(f, veld)[1]) && where(f, veld)[0] === 3572, JSON.stringify(where(f, veld)));
  assert.ok(messages(f).some((text) => text.includes("Vanstrom summons a bloodveld!")));
  until(f, () => messages(f).some((text) => text.includes("The bloodveld explodes")), 30, "the burst", () => keepAlive(f));
  assert.equal(owned(f, BLOODVELD).length, 0);
  until(f, () => messages(f).some((text) => text.includes("acid wear off")), 35, "the acid", () => keepAlive(f));

  forced = true;
  until(f, () => one(f, BLOODVELD), 200, "another", () => {
    keepAlive(f);
    // Its draw follows whatever special came between.
    forced = true;
  });
  forced = false;
  const second = one(f, BLOODVELD);
  const tile = where(f, second);
  assert.ok(beforeDeath(second), "it dies without drops");
  tick(f, 3);
  assert.equal(owned(f, BLOODVELD).length, 0);
  assert.ok(objectAt(f, 37991, tile), "an acid pool where it lay");
});

test("phase one cannot kill him: he returns at the stairs with 200 and the storm begins", async (t) => {
  const f = await enterFight(t);
  const start = f.tick;
  assert.ok(beforeDeath(f.vanstrom), "no death");
  assert.equal(f.vanstrom.getNpcTransformationId(), VANSTROM_BETWEEN);
  assert.equal(hit(f, 30), 0, "untouchable while he changes");
  assert.equal(h.stage(f), 130);
  until(f, () => f.vanstrom.getNpcTransformationId() === VANSTROM_ENRAGE, 20, "phase two", () => keepAlive(f));
  near(f.tick - start, 13, "enrage");
  assert.deepEqual(where(f, f.vanstrom), [3568, 3358, 0]);
  assert.equal(f.vanstrom.getHitpoints(), 200);
  assert.ok(!messages(f).some((text) => /storm|healed to 200/.test(text)), "no invented messages");
  const before = calls(f, "sendSound").length;
  tick(f, 6);
  assert.ok(calls(f, "sendSound").length > before);
  assert.ok(calls(f, "sendSound").some((call) => call.args[0] === 4402), "his enraged attack");
});

test("the kill is 132 at once; the escape, the hideout and completion at 138", async (t) => {
  const f = await enterFight(t);
  beforeDeath(f.vanstrom);
  tick(f, 17);
  const kill = f.tick;
  assert.ok(beforeDeath(f.vanstrom), "no death animation");
  assert.equal(h.stage(f), 132, "on the killing tick");
  until(f, () => one(f, 9568), 6, "the escape copy");
  near(f.tick - kill, 3, "escape rebuild");
  assert.deepEqual(where(f), [3571, 3356, 0]);
  assert.deepEqual(where(f, one(f, 9539)), [3574, 3358, 0]);
  assert.ok(cinematic(f));
  until(f, () => /Enough! Stop this/.test(line(f)), 12, "Safalaan");
  near(f.tick - kill, 8, "first line");

  near(await beatAfter(f, /^No! No! No!/, /^Safalaan!/), 11, "the blast");
  assert.equal(owned(f, 9568).length, 0, "Vanstrom is gone");
  assert.ok(one(f, 9603) && one(f, 9604));
  assert.ok(songs(f).includes(665));
  near(await beatAfter(f, /^What have I done\?$/, /^Damn you Safalaan/), 12, "a vyrewatch lands");
  assert.ok(one(f, 9605));

  await readTo(f, /We need to go\. Now!/);
  const out = await next(f);
  until(f, () => h.stage(f) === 134, 24, "134");
  near(f.tick - out, 18, "134");
  until(f, () => one(f, 9535) && where(f)[1] > 9000, 14, "the hideout");
  near(f.tick - out, 28, "hideout rebuild");
  assert.equal(f.player.heldPose, null, "no longer folded away by Ivan's teleport");
  assert.deepEqual(where(f), [3598, 9613, 0]);
  assert.deepEqual(where(f, one(f, 9535)), [3600, 9614, 0]);
  assert.deepEqual(where(f, one(f, 9526)), [3600, 9612, 0]);
  until(f, () => /He\.\.\. He killed them/.test(line(f)), 14, "Ivan");

  await readTo(f, /^The Myreque are dead/);
  await next(f);
  near(await beatAfter(f, /^Veliaf\?$/, /He's gone/), 6, "Veliaf leaves");
  assert.equal(owned(f, 9526).length, 0);
  await readTo(f, /I'd like to be alone/);
  assert.equal(h.stage(f), 136, "as the line opens");
  const leave = await next(f);
  until(f, () => where(f)[1] < 9000, 8, "the surface");
  near(f.tick - leave, 5, "surface");
  assert.deepEqual(where(f), [3606, 3215, 0]);
  until(f, () => h.stage(f) === 138, 8, "138");
  near(f.tick - leave, 10, "138");
  tick(f, 2);
  assert.equal(has(f, TOME), 1);
  assert.ok(songs(f).includes(646));
  assert.ok(calls(f, "sendJingle").some((call) => call.args[0] === 278));
  assert.ok(calls(f, "sendInterfacePosition").some((call) => call.args[1] === 78 && call.args[2] === 128));
  for (const text of ["Access to Darkmeyer", "A Tome of Experience", "Access to Blisterwood",
    "Drakan's Medallion Darkmeyer"]) assert.ok(drawn(f, text), text);
  assert.ok(!cinematic(f));
});

test("an ending left half way is played again by whoever is in the hideout", async (t) => {
  for (const [stage, parent] of [[134, 1034], [136, null]]) {
    const f = actor(t, { stage, at: [3599, 9614, 0] });
    if (parent) beside(f, parent, [3600, 9614, 0], [3599, 9614, 0]);
    else h.PM.emitPlayerLogin({ player: f.player });
    tick(f, 2);
    const speaker = parent ? [...core.World.getNpcs()].find((npc) => npc.getId() === parent) : one(f, 4440);
    assert.ok(speaker, `stage ${stage}: someone to talk to`);
    await f.connection.dispatch([{ type: "npc_option", index: speaker.getIndex(), clickType: 1 }]);
    until(f, () => /He\.\.\. He killed them/.test(line(f)), 20, `stage ${stage}: the ending`);
    assert.deepEqual(where(f), [3598, 9613, 0]);
    shut(f);
    until(f, () => !area(f), 12, "back");
    assert.deepEqual(where(f), [3598, 9613, 0]);
    assert.equal(h.stage(f), stage);
    if (parent) core.World.getNpcs().remove(speaker);
  }
});

test("an escape shut early waits at 132 for Veliaf, who plays it again with no flail", async (t) => {
  const f = await enterFight(t);
  beforeDeath(f.vanstrom);
  tick(f, 17);
  beforeDeath(f.vanstrom);
  until(f, () => /Enough! Stop this/.test(line(f)), 16, "the escape");
  shut(f);
  until(f, () => !area(f), 12, "back");
  assert.equal(h.stage(f), 132);
  assert.deepEqual(where(f), GRAVEYARD);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  const veliaf = beside(f, 9520, [3707, 3188, 0], [3706, 3188, 0]);
  await h.talk(f, veliaf);
  await h.continueLine(f);
  await h.choose(f, "Let's go.");
  await h.continueLine(f);
  until(f, () => /Enough! Stop this/.test(line(f)), 20, "the escape again");
});

// ---------------------------------------------------------------------------
// Dying
// ---------------------------------------------------------------------------

test("a death on the killing tick keeps the kill at 132, and Veliaf holds the items", async (t) => {
  const f = await enterFight(t, { items: [DRAGON_AXE, DRAGON_AXE, DRAGON_AXE, SHARK] });
  beforeDeath(f.vanstrom);
  tick(f, 17);
  f.player.setHitpoints(0); // submits the death itself
  beforeDeath(f.vanstrom);
  assert.equal(h.stage(f), 132);
  until(f, () => !area(f), 12, "respawn");
  assert.ok(f.player.getAttribute(HELD)?.items.some((item) => item.id === SHARK), "with Veliaf, not on the ground");
});

test("a death in the fight leaves the items with Veliaf for 50,000", async (t) => {
  // A death keeps the three most valuable: the rest, sharks among them, goes to Veliaf.
  const f = await enterFight(t, { items: [DRAGON_AXE, DRAGON_AXE, DRAGON_AXE, SHARK, SHARK, SHARK] });
  core.TaskManager.submit(new core.PlayerDeathTask(f.player));
  until(f, () => !area(f), 12, "respawn");
  tick(f, 2);
  assert.equal(h.stage(f), 130);
  assert.equal(has(f, SHARK), 0);
  const lot = f.player.getAttribute(HELD);
  assert.ok(lot.items.some((item) => item.id === SHARK && item.amount === 3), JSON.stringify(lot));
  assert.ok(messages(f).includes("Veliaf has retrieved some of your items. You can collect them from him in the Icyene Graveyard."));

  const veliaf = beside(f, 9520, [3707, 3188, 0], [3706, 3188, 0]);
  await h.talk(f, veliaf);
  assert.match(line(f), /managed to retrieve some of your things/);
  await h.continueLine(f);
  tick(f);
  assert.ok(f.player.getPacketSender().isSubInterfaceOpen(602), "the retrieval interface");
  const items = core.CacheDefinitions.getComponentId("gravestone_retrieval:items");
  const before = messages(f).length;
  await f.connection.dispatch([{ type: "widget_action", widgetId: items, groupId: items >>> 16, childId: items & 0xffff, slot: 0, buttonNum: 10 }]);
  tick(f);
  assert.ok(messages(f).length > before, "Examine answers");
  give(f, COINS);
  f.player.getInventory().add(new core.Item(COINS, 99999), false);
  const button = core.CacheDefinitions.getComponentId("gravestone_retrieval:button");
  const click = () => h.PM.emitInterfaceActionButton?.({ player: f.player, buttonId: button, opId: 1, action: 1, slot: -1 })
    ?? f.connection.dispatch([{ type: "widget_action", widgetId: button, slot: -1, itemId: -1, option: 1 }]);
  await click();
  tick(f);
  assert.equal(has(f, COINS), 100000, "nothing taken before the answer");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  tick(f);
  assert.ok(f.player.getAttribute(HELD).paid, "paid");
  assert.equal(has(f, COINS), 50000, "50,000 taken");
  await click();
  tick(f);
  assert.equal(f.player.getAttribute(HELD), null, "everything taken back");
  assert.equal(has(f, SHARK), 3);

  shut(f);
  await h.talk(f, veliaf, 3); // Collect
  assert.match(line(f), /don't have anything for you/);
});

test("a death in the manor copy is ordinary: the grave goes outside the instance", async (t) => {
  // The Wiki's quick guide: "all unprotected items will be moved to a grave outside the instance".
  const f = actor(t, { stage: 82, at: [3729, 3317, 0] });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 9489, stepId: "OieoC2", handled: false });
  until(f, () => area(f), 6, "the manor copy");
  const request = { player: f.player, tile: null };
  h.PM.emitCustomEvent("gravestones:grave-location", request);
  assert.deepEqual(request.tile, { x: 3729, y: 3317, z: 0 });
  const drops = { player: f.player, killer: null, location: f.player.getLocation(), items: [new core.Item(SHARK, 1)],
    untradeables: [], layout: { inventory: [], equipment: [] } };
  h.PM.emitPlayerDeathDrops(drops);
  assert.ok(!f.player.getAttribute(HELD), "Veliaf takes nothing outside the Vanstrom fight");
});

test("after the quest the hideout Ivan gives a lost tome back", async (t) => {
  const f = actor(t, { stage: 138, at: [3599, 9613, 0] });
  const ivan = h.spawn(f, 5049, [3598, 9613, 0]);
  h.ticks(f, 2);
  assert.equal(ivan.getContentId(f.player), 9532);
  await h.converse(f, () => h.talk(f, ivan));
  assert.equal(has(f, TOME), 1);
});

test("Ivan gives no new tome once all six chapters are read", async (t) => {
  const f = actor(t, { stage: 138, at: [3599, 9613, 0] });
  f.player.setAttribute("quest.sins_of_the_father.tome-chapters", 6);
  const ivan = h.spawn(f, 5049, [3598, 9613, 0]);
  h.ticks(f, 2);
  await h.converse(f, () => h.talk(f, ivan));
  assert.equal(has(f, TOME), 0);
});

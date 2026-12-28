// Run after `yarn build`: node --test tests/curse-of-arrav-fort-plan.test.cjs
//
// The Curse of Arrav from Arrav at Zemouregal's Fort to Elias' plan: his talk and his leaving, the door, the tapestry and
// the views of the base. Real plugins, map and packets.
//
// Sources: a rev 243 recording (ticks 10434-10756); the Wiki's transcript for the door before Arrav has been spoken to and
// for a pack without room.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COA = 11479, ELIAS_VIS = 9658, CUTSCENE = 542, MINIMAP = 6719;
const DONE = ["defender_of_varrock", "troll_romance"];
const PLANS = 30310, KEY = 30311, JAR_FULL = 30314, SHARK = 385;
const DOOR = 50514, DOOR_OPEN = 50515, INVISWALL = 38848, DOOR_AT = [2859, 3870];
const TAPESTRY = 50516, TAPESTRY_AT = [2861, 3865];
const ARRAV = 12105, ELIAS = 14123, GENERATOR = 14134;
const BY_ARRAV = [2856, 3868, 0], OASIS = [3505, 3036, 0];
const FOUND = "You find some plans and a key behind the tapestry.";
const BEFORE_THE_VIEWS = "However, reaching it is going to pose some significant problems...";
const FIRST_VIEW = /^It seems that the inner section/, LAST_VIEW = /^Finally, at the back of the vault/;
const AFTER_THE_VIEWS = /^Well, that sounds an awful lot/, DEPARTS = "Elias departs.";

before(async () => {
  h.key = "curse_of_arrav";
  h.tick = h.worldTick;
  await h.setup([[2850, 3871], [3505, 3037], [3222, 3222]], { definitions: true });
});
after(h.teardown);

const varbit = (f, id = COA) => f.player.getPacketSender().getVarbit(id);
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const inCopy = (f) => f.player.getPrivateArea() != null;
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const npc = (id) => [...h.core.World.getNpcs()].find((one) => one?.getId() === id);
const loc = (id, [x, y]) => h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null) != null;
const actor = (t, stage, at, items = [], attributes = {}) => h.actor(t, { stage, at, items, attributes, done: DONE });
/** Continues line after line until `text` is up. */
async function until(f, text) {
  const matches = (line) => line && (text instanceof RegExp ? text.test(line.text) : line.text === text);
  for (let i = 0; i < 120 && !matches(h.shown(f)); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(matches(h.shown(f)), `${text}, not ${JSON.stringify(h.shown(f))}`);
}
const click = (f, id, [x, y]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });

test("Arrav tells it all, is called away, and only then the varbit moves on", async (t) => {
  const f = actor(t, 30, BY_ARRAV);
  const effects = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendNpcAnimationSpecific", (one, animation) => { effects.push(["animation", one.getId(), animation.getId(), animation.getDelay(), f.tick]); return sender; });
  t.mock.method(sender, "sendNpcSpotAnimationSpecific", (one, graphic) => { effects.push(["spotanim", one.getId(), graphic.getId(), graphic.getDelay()]); return sender; });
  assert.equal(varbit(f), 32, "he shows at 32 only");
  await h.talk(f, npc(ARRAV));
  assert.equal(h.shown(f).text, "Arrav?");
  await until(f, /and I will save you Arrav, I promise\.$/);
  assert.deepEqual([varbit(f), effects.length], [32, 0]);
  await h.continueLine(f);
  const told = f.tick;
  assert.deepEqual(effects.map((one) => one.slice(0, 4)), [["animation", ARRAV, 714, 18], ["spotanim", ARRAV, 3018, 19]]);
  h.ticks(f, 1);
  assert.deepEqual([varbit(f), h.stage(f)], [32, 30], "still there");
  while (varbit(f) === 32 && f.tick < told + 10) h.tick(f);
  assert.deepEqual([varbit(f), h.stage(f), f.tick - effects[0][4], blocked(f)], [34, 32, 3, false], "10459 to 10462");
});

test("leaving in the middle of his talk, or while he is called away, loses nothing", async (t) => {
  const f = actor(t, 30, [2856, 3870, 0]);
  await h.talk(f, npc(ARRAV));
  await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 5);
  assert.equal(h.stage(f), 30, "he can be asked again");
  await h.talk(f, npc(ARRAV));
  await until(f, /I promise\.$/);
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(f, 5);
  assert.deepEqual([h.stage(f), blocked(f)], [32, false]);
});

test("at the door before he has been spoken to, he stops the player", async (t) => {
  const f = actor(t, 30, [2858, 3870, 0]);
  await click(f, DOOR, DOOR_AT);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.deepEqual([h.shown(f).text, where(f), loc(DOOR, DOOR_AT)], ["You...", [2858, 3870, 0], true]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Arrav?");
  await until(f, /I promise\.$/);
  await h.continueLine(f);
  h.ticks(f, 5);
  assert.equal(h.stage(f), 32);

  // An older save let the player by at once: from the room behind it the door is a way out.
  const inside = actor(t, 30, [2859, 3870, 0]);
  await click(inside, DOOR, DOOR_AT);
  h.ticks(inside, 4);
  assert.deepEqual([where(inside), h.shown(inside)], [[2858, 3870, 0], null]);
});

test("the door lets the player through and shuts two ticks later, both ways, and for a finished player", async (t) => {
  for (const [stage, from, to] of [[32, 2858, 2859], [34, 2859, 2858], [58, 2858, 2859], [58, 2859, 2858]]) {
    const f = actor(t, stage, [from, 3870, 0]);
    await click(f, DOOR, DOOR_AT);
    for (let i = 0; i < 4 && !loc(DOOR_OPEN, [2858, 3870]); i++) h.tick(f);
    const opened = f.tick;
    assert.deepEqual([loc(DOOR_OPEN, [2858, 3870]), loc(INVISWALL, DOOR_AT), loc(DOOR, DOOR_AT)], [true, true, false]);
    while (!loc(DOOR, DOOR_AT) && f.tick < opened + 6) h.tick(f);
    assert.deepEqual([f.tick - opened, loc(DOOR_OPEN, [2858, 3870]), where(f)], [2, false, [to, 3870, 0]], `${stage} from ${from}`);
  }
});

test("the tapestry: both items in one box, or nothing without room for two", async (t) => {
  const f = actor(t, 32, [2860, 3866, 0]);
  await h.clickObject(f, TAPESTRY, TAPESTRY_AT);
  assert.equal(h.shown(f).text, FOUND);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 11, "objectbox_double");
  assert.deepEqual([has(f, PLANS), has(f, KEY), varbit(f), h.stage(f)], [1, 1, 36, 34]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);

  for (const free of [0, 1]) {
    const full = actor(t, 32, [2860, 3866, 0], Array(28 - free).fill(SHARK));
    await h.clickObject(full, TAPESTRY, TAPESTRY_AT);
    h.ticks(full, 3);
    const heard = [...full.messages.map((one) => String(one.text)), ...full.said.map((one) => one.text)].join("|");
    assert.match(heard, /However, you don't have enough room to take them\./);
    assert.deepEqual([has(full, PLANS), has(full, KEY), varbit(full), h.stage(full)], [0, 0, 34, 32]);
  }
});

test("Elias reads the plans over five views of the base, then departs", async (t) => {
  const f = actor(t, 34, OASIS, [PLANS, KEY, JAR_FULL]);
  const views = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraMoveArc"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { views.push([name, ...args]); return original(...args); };
  }
  await h.talk(f, npc(ELIAS));
  await until(f, "You give the plans to Elias.");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193, "objectbox");
  assert.deepEqual([has(f, PLANS), has(f, KEY), varbit(f), h.stage(f)], [0, 1, 38, 38]);

  await until(f, BEFORE_THE_VIEWS);
  await h.continueLine(f);
  const faded = f.tick;
  await h.dispatch(f, { type: "move", worldX: 3503, worldY: 3034, modifierFlags: 0 });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", FIRST_VIEW, "a walk click doesn't end it");
  assert.ok(f.tick - faded >= 5 && f.tick - faded <= 6, `10722 to 10728, not ${f.tick - faded}`);
  assert.equal(h.shown(f).npcId, 12611);
  const copy = f.player.getPrivateArea();
  assert.deepEqual([inCopy(f), varbit(f, CUTSCENE), blocked(f), varbit(f)], [true, 1, true, 38]);
  assert.equal(copy.entities.filter((one) => one.isNpc?.() && one.getId() === GENERATOR).length, 6);
  const base = [copy.getBaseX() - 3584, copy.getBaseY() - 4544], sewer = [copy.getBaseX() - 3712, copy.getBaseY() + 64 - 4544];
  const stands = ([dx, dy]) => [where(f)[0] - dx, where(f)[1] - dy];
  assert.deepEqual(stands(base), [3605, 4598]);
  assert.ok(copy.resolveObject(50526, new h.core.Location(3606 + base[0], 4579 + base[1], 0)), "the corridor's pipe is on the copy");
  await until(f, /^These sewers could/);
  assert.deepEqual(stands(sewer), [3752, 4575]);
  await until(f, /^On the other side/);
  assert.deepEqual(stands(base), [3608, 4580]);
  await until(f, /^The vault door is/);
  assert.deepEqual(stands(base), [3615, 4583]);
  await until(f, LAST_VIEW);
  assert.deepEqual([stands(base), varbit(f)], [[3635, 4583], 38]);
  // Where each motion ends. The sewer's square lies above the base's in the copy.
  const inBase = (x, y, height) => [x + base[0], y + base[1], height], inSewer = (x, y, height) => [x + sewer[0], y + sewer[1], height];
  assert.deepEqual(views.map(([name, ...at]) => name === "sendCameraMoveArc" ? at.slice(2, 5) : at.slice(0, 3)), [
    inBase(3600, 4605, 500), inSewer(3753, 4583, 400), inSewer(3753, 4573, 400), inBase(3607, 4589, 500), inBase(3608, 4583, 380),
    inBase(3613, 4583, 300), inBase(3617, 4583, 300), inBase(3632, 4583, 470),
  ]);

  await h.continueLine(f);
  assert.equal(varbit(f), 40);
  await until(f, AFTER_THE_VIEWS);
  assert.deepEqual([where(f), inCopy(f), varbit(f, CUTSCENE), varbit(f, MINIMAP), blocked(f)], [OASIS, false, 0, 0, false], "back at the oasis");
  assert.equal(copy.isDestroyed(), true);

  // The box is up without its continue at first; the tick it opens is the one that holds the player.
  for (let i = 0; i < 30 && !blocked(f); i++) await h.continueLine(f);
  const box = f.tick;
  assert.deepEqual([h.shown(f)?.text ?? "", varbit(f), varbit(f, ELIAS_VIS)], ["", 40, 5]);
  while (varbit(f) === 40 && f.tick < box + 8) h.tick(f);
  assert.deepEqual([varbit(f), h.stage(f), varbit(f, ELIAS_VIS), f.tick - box], [42, 42, 6, 3], "10750 to 10753");
  h.ticks(f, 2);
  assert.deepEqual([h.shown(f)?.text, blocked(f), varbit(f, MINIMAP)], [DEPARTS, false, 0]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

test("leaving the views: logging out, dying and being taken elsewhere", async (t) => {
  const watching = async (stage = 34) => {
    const f = actor(t, stage, OASIS, [PLANS, KEY]);
    await h.talk(f, npc(ELIAS));
    await until(f, FIRST_VIEW);
    return f;
  };
  const out = await watching();
  const copy = out.player.getPrivateArea();
  out.player.onLogout();
  assert.deepEqual([where(out), copy.isDestroyed(), h.stage(out)], [OASIS, true, 38], "saved at the oasis");

  const dead = await watching();
  dead.player.setHitpoints(0);
  for (let i = 0; i < 30 && inCopy(dead); i++) h.tick(dead);
  h.ticks(dead, 8);
  assert.deepEqual([inCopy(dead), varbit(dead, CUTSCENE), blocked(dead), h.stage(dead)], [false, 0, false, 38]);

  const taken = actor(t, 34, OASIS, [PLANS, KEY]);
  await h.talk(taken, npc(ELIAS));
  await until(taken, BEFORE_THE_VIEWS);
  await h.continueLine(taken);
  taken.player.getPacketSender().sendInterfaceRemoval();
  taken.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(taken, 10);
  assert.deepEqual([where(taken), inCopy(taken), blocked(taken), h.shown(taken)], [[3222, 3222, 0], false, false, null]);

  // While Elias goes.
  for (const [way, leave] of [["logout", (f) => f.player.onLogout()], ["teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3222, 0))],
    ["death", (f) => f.player.setHitpoints(0)]]) {
    const parting = await watching();
    await until(parting, AFTER_THE_VIEWS);
    for (let i = 0; i < 30 && !blocked(parting); i++) await h.continueLine(parting);
    assert.equal(h.stage(parting), 40);
    leave(parting);
    if (way === "logout") {
      assert.deepEqual([h.stage(parting), where(parting)], [40, OASIS], "he is asked again");
      continue;
    }
    h.ticks(parting, 12);
    assert.deepEqual([blocked(parting), varbit(parting, MINIMAP), h.stage(parting)], [false, 0, 42], way);
  }

  // Saved in a copy as the server stopped.
  const stopped = actor(t, 38, [8200, 1610, 0], [], { "curse-of-arrav:plan-exit": OASIS });
  h.PM.emitPlayerLogin({ player: stopped.player, username: stopped.player.getUsername() });
  assert.deepEqual(where(stopped), OASIS);

  // Whoever has not heard it all hears it again, with the plans long handed over.
  for (const stage of [38, 40]) {
    const again = actor(t, stage, OASIS, [KEY]);
    assert.equal(varbit(again), stage);
    await h.talk(again, npc(ELIAS));
    await until(again, DEPARTS);
    h.ticks(again, 6);
    await h.continueLine(again);
    assert.deepEqual([h.stage(again), varbit(again)], [42, 42], String(stage));
  }
});

test("a bookcase below the fort holds the first Mahjarrat notes once, and says so when the pack is full (Wiki)", async (t) => {
  const NOTES = 30318, BOOKCASE = 50507, BOOKCASE_AT = [2812, 10263];
  h.core.RegionManager.loadMapFiles(...BOOKCASE_AT);
  // Beside it, wherever the map leaves room.
  const beside = [[1, 0], [-1, 0], [0, -1], [0, 1]].map(([x, y]) => [BOOKCASE_AT[0] + x, BOOKCASE_AT[1] + y, 0])
    .find(([x, y, z]) => !h.core.RegionManager.blocked(new h.core.Location(x, y, z), null));
  const f = actor(t, 58, beside);
  await h.clickObject(f, BOOKCASE, BOOKCASE_AT);
  assert.equal(h.shown(f)?.text, "You search the bookcase and find some interesting-looking notes.");
  assert.equal(has(f, NOTES), 1);
  await h.continueLine(f);
  await h.clickObject(f, BOOKCASE, BOOKCASE_AT);
  assert.equal(has(f, NOTES), 1, "one copy");

  const full = actor(t, 58, beside, Array(28).fill(SHARK));
  await h.clickObject(full, BOOKCASE, BOOKCASE_AT);
  assert.match(h.shown(full)?.text, /but you don't have enough room to take them\.$/);
  assert.equal(has(full, NOTES), 0);
});

test("Read opens Zemouregal's notes in the long scroll, with what the player's own quests add", async (t) => {
  const read = (f, itemId) => {
    const scripts = [];
    const sender = f.player.getPacketSender();
    const send = sender.sendClientScript;
    sender.sendClientScript = (...args) => { scripts.push(args); return send.apply(sender, args); };
    const slot = f.player.getInventory().getSlotForItemId(itemId);
    h.PM.emitItemAction({ player: f.player, item: f.player.getInventory().getItems()[slot], itemId, slot, clickType: 1, option: "Read", handled: false });
    sender.sendClientScript = send;
    assert.equal(f.player.getInterfaceId(), 625);
    sender.sendInterfaceRemoval();
    const [, title, text] = scripts.find(([script]) => script === 418);
    return { title, text };
  };
  const f = actor(t, 58, BY_ARRAV, [30318, 30319]);
  const first = read(f, 30318), second = read(f, 30319);
  assert.equal(first.title, "Zemouregal's Notes - Part I");
  assert.ok(first.text.startsWith("<col=000080>Notes on my fellow Mahjarrat</col><br><br><col=800000>Akthanakos</col><br><br>This is an individual"));
  assert.ok(first.text.endsWith("I'm ashamed to even call him a Mahjarrat."));
  assert.doesNotMatch(first.text, /has re-emerged|champion is free|Hazeel is back in play/);
  assert.equal(second.title, "Zemouregal's Notes - Part II");
  assert.ok(second.text.includes("<col=800000><str>Ralvash</str></col><br><br><str>An individual of average power."));
  assert.ok(second.text.endsWith("This is me. I am amazing."));
  assert.doesNotMatch(second.text, /found the Stone|Sliske has reappeared/);

  const finished = (key, attributes = {}) => {
    const g = h.actor(t, { stage: 58, at: BY_ARRAV, items: [30318, 30319], attributes, done: [...DONE, key] });
    return read(g, 30318).text + read(g, 30319).text;
  };
  assert.match(finished("enakhras_lament"), /Akthanakos has re-emerged.*Enakhra has re-emerged at last/s);
  assert.match(finished("desert_treasure_i"), /Zaros's champion is free/);
  assert.match(finished("while_guthix_sleeps"), /found the Stone/);
  assert.match(finished("desert_treasure_ii"), /Sliske has reappeared/);
  assert.match(finished("hazeel_cult", { "quest.hazeel_cult.side": 1 }), /Hazeel is back in play/);
  assert.doesNotMatch(finished("hazeel_cult", { "quest.hazeel_cult.side": 0 }), /Hazeel is back in play/);
  assert.match(finished("secrets_of_the_north"), /Hazeel is back in play/);
});

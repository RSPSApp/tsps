// Run after `yarn build`: node --test tests/dig-site-leaves.test.cjs
// The Dig Site's hand-outs, hand-ins and timed steps, each cut short on every tick: a real death (0 hitpoints), a
// teleport, a logout, a step aside, Escape, the run orb, a second click, an item gone, a full pack. Real packets,
// plugins, cache and map; the rules are ours where no recording shows the case.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";
h.tick = h.worldTick;

const EXAMINER = 3636, CURATOR = 5214, GREEN = 3632, ORANGE = 3633, PURPLE = 3634, GUIDE = 3640, TERRY = 3639, DOUG = 3629, WORKMAN = 3631;
const I = { SEALED: 683, UNSTAMPED: 682, TEDDY: 673, SKULL: 671, CUP: 672, OPAL: 1609, TEA: 1978, TROWEL: 676, TALISMAN: 681, INVITATION: 696,
  TABLET: 699, KEY: 709, POWDER: 700, LIQUID: 702, COMPOUND: 707, TINDERBOX: 590, MIXTURE: 706, ROOT: 708, ROPE: 954, TRAY: 677, FULL_TRAY: 679,
  JAR: 669, BRUSH: 670, CERTIFICATE_1: 691, CERTIFICATE_2: 692, CERTIFICATE_3: 693, GOLD_BAR: 2357, JUNK: 1205, VIAL: 229, SWORD: 1277, GLOVES: 1059 };
const CENTRE = [3362, 3341, 0], SIDE = [3364, 3342];
const STAMPED = { "quest.the_dig_site.letter_stamped": true };
const lost = (item) => ({ [`quest.the_dig_site.student.${item}`]: 1 });
const learnt = (level) => ({ "dig-site:learnt-green": level, "dig-site:learnt-purple": level, "dig-site:learnt-orange": level });
const LUMBRIDGE = [3222, 3218, 0];

before(() => h.setup([[3362, 3341], [3376, 3380], [3352, 3417], [3370, 3428], [3369, 9827], [3352, 9817], [3354, 3332], [3374, 3438], [3378, 9825],
  [3366, 9767], [3369, 9763], [3222, 3218], [3353, 3386]], { definitions: true }));
after(() => h.teardown());

function actor(t, options = {}) {
  const f = h.actor(t, { done: [], at: CENTRE, ...options });
  const { Skill } = h.core, skills = f.player.getSkillManager();
  for (const [skill, level] of Object.entries({ THIEVING: 99, HERBLORE: 10, AGILITY: 10, ...options.levels })) {
    skills.setMaxLevels(Skill[skill], level);
    skills.setCurrentLevel(Skill[skill], level, false);
  }
  const sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  f.sounds = [];
  sender.sendSound = (id, ...rest) => { f.sounds.push(id); return sound(id, ...rest); };
  h.tick(f);
  f.messages.length = f.animations.length = f.calls.length = 0;
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => { const place = f.player.getLocation(); return [place.getX(), place.getY(), place.getZ()]; };
const pack = (f) => f.player.getInventory().getItems().map((item) => item.getId()).filter((id) => id > 0).sort((a, b) => a - b);
const xp = (f) => f.player.getSkillManager().getTotalExp?.() ?? h.core.Skill.values().reduce((sum, skill) => sum + f.player.getSkillManager().getExperience(skill), 0);
const texts = (f) => f.messages.map(({ text }) => String(text));
const flags = (f) => ["letter_stamped", "student.teddy", "student.special-cup", "student.animal-skull"].map((key) => f.player.getAttribute(`quest.the_dig_site.${key}`) ?? null)
  .concat(["panning-permission", "expert-letter", "learnt-purple", "barrel-open"].map((key) => f.player.getAttribute(`dig-site:${key}`) ?? null));
const state = (f) => JSON.stringify([h.stage(f), pack(f), flags(f), xp(f)]);
const itemOn = (itemId, id, [x, y]) => (f) => f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: id, itemId,
  slot: f.player.getInventory().getSlotForItemId(itemId), x, y }]);
const click = (id, [x, y], clickType = 1) => (f) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const itemOnNpc = (itemId) => async (f, npc) => {
  const target = h.spawn(f, npc, [CENTRE[0] + 1, CENTRE[1], 0]);
  await f.connection.dispatch([{ type: "item_on_npc", widgetId: 149 << 16, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), targetIndex: target.getIndex() }]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
};

function die(f) {
  f.player.setHitpoints(0);
  f.player.appendDeath();
  assert.equal(f.player.isDyingReturn(), true);
}
function logOut(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.core.World.getPlayers().remove(f.player);
  f.gone = true;
}
const packet = (message) => (f) => f.connection.dispatch([message]);
const escape = packet({ type: "interface_close" });
const runOrb = (f) => packet({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 })(f);
const widget = (groupId, childId, extra = {}) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...extra });
const itemOption = (itemId, buttonNum) => (f) => packet(widget(149, 0, { buttonNum, itemId, slot: f.player.getInventory().getSlotForItemId(itemId) }))(f);
/** What a player can do without a step: the run orb and the side tabs. `kit` puts what they need on them. */
const DOINGS = [["the run orb", runOrb], ["an emote", packet(widget(216, 2, { slot: 0 }))], ["a prayer", packet(widget(541, 9))],
  ["a sword wielded", itemOption(I.SWORD, 3)], ["an item dropped", itemOption(I.JUNK, 7)], ["the gloves off", packet(widget(387, 22))]];
function kit(f) {
  const { Equipment, Item } = h.core;
  f.player.getInventory().adds(I.SWORD, 1);
  if (!count(f, I.JUNK)) f.player.getInventory().adds(I.JUNK, 1);
  f.player.getEquipment().setItem(Equipment.HANDS_SLOT, new Item(I.GLOVES, 1));
}
/** What those change. */
const doing = (f) => JSON.stringify([f.player.isRunningReturn(), f.player.getEquipment().getItems().map((item) => item.getId()).filter((id) => id > 0),
  count(f, I.SWORD), count(f, I.JUNK), f.player.getPrayerActive().filter(Boolean).length, f.animations.filter(({ id }) => id === 855).length]);
const teleport = (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...LUMBRIDGE), h.core.TeleportType.NORMAL, false);
/** A teleport as its spell or tablet asks for it. */
const teleportSpell = (f) => { if (h.core.TeleportHandler.checkReqs(f.player, new h.core.Location(...LUMBRIDGE))) teleport(f); };
/** A step to the first free tile beside the player, by a walk click. */
async function stepAside(f) {
  const [x, y, z] = at(f), { RegionManager, Location } = h.core;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    if (!RegionManager.canMove(new Location(x, y, z), new Location(x + dx, y + dy, z), 1, 1, null)) continue;
    return f.connection.dispatch([{ type: "move", worldX: x + dx, worldY: y + dy, modifierFlags: 0, run: false }]);
  }
  assert.fail(`no way off ${at(f)}`);
}

/** The client's answer to what was on screen, sent whatever has happened since. */
function answerTo(f, row) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (row.menu) {
    const { MultiChatboxPrompt } = h, index = MultiChatboxPrompt.getPending(f.player).options.indexOf(row.menu);
    return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 };
  }
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 };
}

/* ---------------------------------------------------------------- low skills */

test("levels of 1 start the quest and are stopped at each step that needs more, never past it", async (t) => {
  const levels = { THIEVING: 1, HERBLORE: 1, AGILITY: 1 };
  const thief = actor(t, { stage: 2, levels });
  const workman = h.spawn(thief, WORKMAN, [CENTRE[0] + 1, CENTRE[1], 0]);
  const clickType = workman.getCurrentDefinition(thief.player).getActions().indexOf("Steal-from") + 1;
  h.tick(thief);
  await thief.connection.dispatch([{ type: "npc_option", index: workman.getIndex(), clickType }]);
  h.ticks(thief, 12);
  assert.deepEqual([pack(thief), thief.animations], [[], []]);
  assert.match([...texts(thief), h.shown(thief)?.text ?? ""].join("\n"), /You need level 25 thieving to pick the workman's pocket\./);
  for (const name of ["the west winch", "the north-east winch"]) {
    const f = actor(t, { ...scene(STEPS[name]), levels });
    await STEPS[name].start(f);
    h.ticks(f, 6);
    assert.deepEqual([at(f), texts(f)], [STEPS[name].at, ["You need an Agility level of 10 to squeeze down the shaft."]]);
  }
  const up = actor(t, { ...scene(STEPS["the rope up from the temple"]), levels });
  await STEPS["the rope up from the temple"].start(up);
  h.ticks(up, 3);
  assert.ok(at(up)[1] < 4000, "a boost that ran out below does not keep them there");
  for (const [a, b, level] of [[703, 701, 6], [705, 704, 8], [706, 708, 10]]) {
    const f = actor(t, { stage: 6, items: [a, b], levels: { ...levels, HERBLORE: level - 1 } });
    await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: a, widgetId: 149 << 16, target: { kind: "inventory", slot: 1, itemId: b, widgetId: 149 << 16 } });
    h.tick(f);
    assert.deepEqual([pack(f), texts(f), h.shown(f)], [[a, b].sort((x, y) => x - y), [`You need a Herblore level of ${level} to mix these.`], null]);
  }
});

/* ---------------------------------------------------------------- talks */

const RIGHT = ["The study of the earth, its contents and history.", "All that have passed the appropriate Earth Sciences exam.",
  "Gloves and boots to be worn at all times; proper tools must be used."];
/** Each exchange: who is spoken to, the last line before it, the item it takes and the one it gives. */
const EXCHANGES = {
  "the start": { npc: EXAMINER, picks: ["Can I take an exam?", "Yes."], line: "Of course.", gives: I.UNSTAMPED },
  "the stamp": { npc: CURATOR, stage: 1, items: [I.UNSTAMPED], line: /don't see why not/, takes: I.UNSTAMPED },
  "the letter handed in": { npc: EXAMINER, stage: 1, items: [I.SEALED], attributes: STAMPED, line: "Good good, we will begin the exam", takes: I.SEALED },
  "the examiner's letter again": { npc: EXAMINER, stage: 1, picks: ["I have lost the letter you gave me."], line: "I have lost the letter", gives: I.UNSTAMPED },
  "the curator's letter again": { npc: CURATOR, stage: 1, attributes: STAMPED, line: "I seem to have lost the letter", gives: I.SEALED },
  "a second letter stamped": { npc: CURATOR, stage: 1, items: [I.UNSTAMPED], attributes: STAMPED, line: "I have another letter here", takes: I.UNSTAMPED },
  "the teddy": { npc: PURPLE, stage: 2, items: [I.TEDDY], attributes: lost("teddy"), line: "Guess what I found.", takes: I.TEDDY },
  "the cup": { npc: ORANGE, stage: 2, items: [I.CUP], attributes: lost("special-cup"), line: "Hello there.", takes: I.CUP },
  "the skull": { npc: GREEN, stage: 2, items: [I.SKULL], attributes: lost("animal-skull"), line: "Is this your animal skull?", takes: I.SKULL },
  "the opal": { npc: PURPLE, stage: 4, items: [I.OPAL], attributes: { "dig-site:opal-asked": true }, line: "Wow, great, you've found one.", takes: I.OPAL },
  "the tea": { npc: GUIDE, stage: 2, items: [I.TEA], line: "I've some here that you can have.", takes: I.TEA },
  "the first certificate": { npc: EXAMINER, stage: 2, attributes: learnt(1), picks: ["Yes, I certainly am.", ...RIGHT], line: "Let's see how you did", floor: [I.TROWEL, I.CERTIFICATE_1] },
  "the trowel again": { npc: EXAMINER, stage: 3, picks: ["I have lost my trowel."], line: "I have lost my trowel.", gives: I.TROWEL },
  "the trowel after the exams": { npc: EXAMINER, stage: 5, picks: ["I have lost my trowel."], line: "I have lost my trowel.", gives: I.TROWEL },
  "the talisman": { npc: TERRY, stage: 5, items: [I.TALISMAN], line: "You obviously have a keen eye.", takes: I.TALISMAN },
  "Terry's letter again": { npc: TERRY, stage: 5, attributes: { "dig-site:expert-letter": true }, picks: ["I lost the letter you gave me."], line: "I lost the letter you gave me.", gives: I.INVITATION },
  "Doug's key": { npc: DOUG, stage: 6, picks: ["How could I move a large pile of rocks?"], line: /chest key he gave me/, gives: I.KEY },
  "the powder named": { npc: TERRY, use: I.POWDER, stage: 6, items: [I.POWDER], line: "Really, you do find", takes: I.POWDER, silent: true },
  "the liquid named": { npc: TERRY, use: I.LIQUID, stage: 6, items: [I.LIQUID], line: "This is a VERY dangerous liquid", takes: I.LIQUID, silent: true },
  "the compound": { stage: 6, items: [I.MIXTURE, I.ROOT], line: "Excellent! This looks just right!", takes: I.ROOT, silent: true,
    start: (f) => h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: I.MIXTURE, widgetId: 149 << 16, target: { kind: "inventory", slot: 1, itemId: I.ROOT, widgetId: 149 << 16 } }) },
  "the barrel opened": { stage: 6, at: [3364, 3379, 0], items: [I.TROWEL], line: "Great! It's opened", start: itemOn(I.TROWEL, 2359, [3364, 3378]) },
  "the gold bars": { npc: TERRY, use: I.TABLET, stage: 8, items: [I.TABLET], line: "The expert gives you 2 gold bars", takes: I.TABLET, silent: true },
  "the gold bars' box": { npc: TERRY, use: I.TABLET, stage: 8, items: [I.TABLET], line: "Thanks for your help; your sharp eyes", takes: I.TABLET, talkOnly: true },
  "the first certificate shown": { npc: CURATOR, use: I.CERTIFICATE_1, stage: 3, items: [I.CERTIFICATE_1], line: "Look what I have been awarded.", takes: I.CERTIFICATE_1 },
  "the cake": { npc: CURATOR, use: I.CERTIFICATE_3, stage: 5, items: [I.CERTIFICATE_3], line: "What would you prefer", takes: I.CERTIFICATE_3, menu: "Something to eat please." },
};

/** Plays an exchange up to the line whose Continue makes it. */
async function upTo(t, row, extra = []) {
  const f = actor(t, { ...row, items: [...(row.items ?? []), ...extra] }), picks = [...(row.picks ?? [])];
  if (row.start) { await row.start(f); for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f); }
  else if (row.use) await itemOnNpc(row.use)(f, row.npc);
  else await h.talk(f, h.spawn(f, row.npc, [CENTRE[0] + 1, CENTRE[1], 0]));
  for (let i = 0; i < 80; i++) {
    const shown = h.shown(f);
    assert.ok(shown, "the talk closed too soon");
    if (shown.who !== "menu" && (typeof row.line === "string" ? shown.text.startsWith(row.line) : row.line.test(shown.text))) {
      if (row.menu) await h.continueLine(f);
      return f;
    }
    if (shown.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.fail("never got there");
}

for (const [name, row] of Object.entries(EXCHANGES)) {
  test(`${name}: nothing changes hands once the talk is cut short`, async (t) => {
    const control = await upTo(t, row), start = state(control);
    await control.connection.dispatch([answerTo(control, row)]);
    h.tick(control);
    if (row.talkOnly) assert.match(h.shown(control).text, /^The expert gives you 2 gold bars/);
    else assert.notEqual(state(control), start, "the control: the Continue does it");
    for (const [way, leave] of [["a real death", die], ["a teleport", teleport], ["a logout", logOut], ["a step aside", stepAside], ["Escape", escape], ["the run orb", runOrb]]) {
      const f = await upTo(t, row), had = state(f), answer = answerTo(f, row);
      await leave(f);
      await f.connection.dispatch([answer]);
      if (f.gone) f.connection.processTurnPackets();
      else h.tick(f);
      assert.equal(state(f), had, way);
      assert.equal(h.shown(f), null, `${way}: no talk left`);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${way}: no box left`);
    }
  });

  if (row.takes) test(`${name}: ends without a word once its item is gone`, async (t) => {
    const f = await upTo(t, row);
    f.player.getInventory().deleteNumber(row.takes, 1);
    const had = state(f), heard = f.said.length;
    await f.connection.dispatch([answerTo(f, row)]);
    h.tick(f);
    assert.equal(state(f), had);
    assert.equal(h.shown(f), null);
    if (!row.silent) assert.equal(f.said.length, heard, JSON.stringify(f.said.slice(heard)));
  });

  if (row.gives) test(`${name}: nothing starts, shows or drops with a full pack, and the item comes once there is room`, async (t) => {
    const f = await upTo(t, row, Array(28).fill(I.JUNK).slice((row.items ?? []).length)), had = state(f);
    await h.continueLine(f);
    assert.equal(state(f), had);
    assert.equal(h.shown(f), null);
    assert.ok(!f.calls.some(({ name: call }) => call === "sendItemOnInterfaces"), "no item box");
    assert.match(texts(f).filter((text) => !text.includes("|")).at(-1), /space/);
    const ground = h.core.ItemOnGroundManager.getGroundItem?.(f.player.getUsername(), row.gives, f.player.getLocation());
    assert.ok(!ground, "none on the ground");
    f.player.getInventory().deleteNumber(I.JUNK, 1);
    for (let i = 0; i < 3; i++) {
      await h.talk(f, h.spawn(f, row.npc, [CENTRE[0] + 1, CENTRE[1], 0]));
      const picks = [...(row.picks ?? [])];
      for (let n = 0; n < 60 && h.shown(f); n++) {
        const shown = h.shown(f);
        if (shown.who !== "menu") { await h.continueLine(f); continue; }
        const pick = shown.text.split("|").find((option) => option === picks[0]);
        if (!pick) { f.player.closeInterruptibleInterfaces(); break; }
        await h.choose(f, picks.shift());
      }
      // Banked, it is still not lost.
      if (i === 0 && name !== "the start") {
        assert.equal(count(f, row.gives), 1);
        f.player.getInventory().deleteNumber(row.gives, 1);
        f.player.getBank(0).adds(row.gives, 1);
      }
    }
    const banked = f.player.getBank(0).getAmount(row.gives);
    assert.equal(count(f, row.gives) + banked, 1, "one, however often it is asked for");
  });
}

test("the first certificate and trowel lie at the feet of a player with a full pack", async (t) => {
  const f = await upTo(t, EXCHANGES["the first certificate"], Array(28).fill(I.JUNK));
  const dropped = [];
  t.mock.method(h.core.ItemOnGroundManager, "registers", (player, item) => { dropped.push(item.getId()); });
  await h.continueLine(f);
  assert.equal(h.stage(f), 3);
  assert.deepEqual([count(f, I.TROWEL), count(f, I.CERTIFICATE_1)], [0, 0]);
  assert.deepEqual(dropped, [I.TROWEL, I.CERTIFICATE_1]);
});

/* The box stays on screen when something other than the talk moves its player, and a Continue still comes for it. */
const LEFT_BEHIND = [["moved by a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))],
  ["set down elsewhere", (f) => f.player.setLocation(new h.core.Location(...LUMBRIDGE))],
  ["moved away and back", (f) => { const back = at(f); for (const tile of [LUMBRIDGE, back]) f.player.moveTo(new h.core.Location(...tile)); }],
  ["setting off on a teleport", teleport]];
for (const [name, row] of Object.entries(EXCHANGES)) {
  test(`${name}: nothing happens on a stale line`, async (t) => {
    for (const [way, leave] of LEFT_BEHIND) for (const wait of [0, 2]) {
      const f = await upTo(t, row), had = state(f), answer = answerTo(f, row), heard = f.said.length;
      await leave(f);
      h.ticks(f, wait);
      for (let i = 0; i < 2; i++) {
        await f.connection.dispatch([answer]);
        h.tick(f);
      }
      const label = `${way}, ${wait} ticks later`;
      assert.equal(state(f), had, label);
      assert.deepEqual([h.shown(f), f.said.length], [null, heard], label);
    }
  });

  test(`${name}: made once at the most for a player busy with the side tabs`, async (t) => {
    for (const [way, act] of DOINGS) {
      const f = await upTo(t, row), answer = answerTo(f, row);
      kit(f);
      await act(f);
      h.tick(f);
      const open = h.shown(f) != null, had = state(f);
      await f.connection.dispatch([answer]);
      h.tick(f);
      if (!open) assert.equal(state(f), had, `${way}: the talk is over`);
      else if (!row.talkOnly) assert.notEqual(state(f), had, `${way}: the talk goes on`);
      if (row.menu) continue;
      const once = state(f);
      f.player.closeInterruptibleInterfaces();
      await f.connection.dispatch([answer]);
      h.tick(f);
      assert.equal(state(f), once, `${way}: once`);
    }
  });
}

/* An item put by is not lost: dropped from its slot, banked, or left in the grave of a real death. */
const PUT_BY = {
  dropped: async (f, id) => { await itemOption(id, 7)(f); h.tick(f); },
  banked: (f, id) => { f.player.getInventory().deleteNumber(id, 1); f.player.getBank(0).adds(id, 1); },
  "in a grave": (f, id) => {
    f.player.getInventory().adds(I.GOLD_BAR, 5); // worth more: the three a death keeps
    die(f);
    for (let i = 0; i < 20 && (f.player.isDyingReturn() || count(f, id)); i++) h.tick(f);
    const stored = { player: f.player, grave: null, office: [] };
    h.PM.emitCustomEvent("gravestones:state", stored);
    assert.ok(stored.grave?.items.some((entry) => entry?.id === id), `${id} is in the grave`);
    f.player.moveTo(new h.core.Location(...CENTRE));
    h.tick(f);
  },
};
/** Talks to `npc` to the end, choosing each of `picks` where it is offered; whether all were. */
async function ask(f, npc, picks = []) {
  await h.talk(f, h.spawn(f, npc, [CENTRE[0] + 1, CENTRE[1], 0]));
  const left = [...picks];
  for (let i = 0; i < 60 && h.shown(f); i++) {
    const shown = h.shown(f);
    if (shown.who !== "menu") await h.continueLine(f);
    else if (left.length && shown.text.split("|").includes(left[0])) await h.choose(f, left.shift());
    else f.player.closeInterruptibleInterfaces();
  }
  return !left.length;
}

for (const name of ["the examiner's letter again", "the curator's letter again", "the trowel again", "the trowel after the exams", "Terry's letter again", "Doug's key"]) {
  const row = EXCHANGES[name];
  test(`${name}: none for a player whose own lies on the ground, in the bank or in a grave`, async (t) => {
    for (const [where, putBy] of Object.entries(PUT_BY)) {
      const f = actor(t, { ...row, items: [row.gives] });
      await putBy(f, row.gives);
      assert.equal(count(f, row.gives), 0, where);
      const had = state(f);
      f.messages.length = 0;
      await ask(f, row.npc, row.picks);
      assert.equal(state(f), had, where);
      if (name === "Terry's letter again" && where !== "banked") assert.ok(texts(f).includes("Your letter is still where you left it."), where);
    }
  });
  test(`${name}: none once it turns up during the talk`, async (t) => {
    const f = await upTo(t, row);
    f.player.getBank(0).adds(row.gives, 1);
    const had = state(f);
    for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    assert.equal(state(f), had);
  });
}

test("the first exam's trowel, left on the ground by a full pack, is not given again", async (t) => {
  const f = await upTo(t, EXCHANGES["the first certificate"], Array(28).fill(I.JUNK));
  await h.continueLine(f);
  assert.equal(h.stage(f), 3);
  f.player.closeInterruptibleInterfaces();
  f.player.getInventory().deleteNumber(I.JUNK, 10);
  await ask(f, EXAMINER, ["I have lost my trowel."]);
  assert.equal(count(f, I.TROWEL), 0);
});

const LATER_EXAMS = {
  second: { stage: 3, level: 2, ready: "I am ready for the next exam.", certificate: I.CERTIFICATE_2,
    picks: ["Samples taken in rough form; kept only in sealed containers.", "Finds must be carefully handled, and gloves worn.", "Always handle with care; strike cleanly on its cleaving point."] },
  third: { stage: 4, level: 3, ready: "I am ready for the last exam...", certificate: I.CERTIFICATE_3,
    picks: ["Samples cleaned, and carried only in specimen jars.", "Brush carefully and slowly using short strokes.", "Handle bones very carefully and keep them away from other samples."] },
};
/** What the quest leaves on the ground from here on. */
function onTheFloor(t) {
  const dropped = [];
  t.mock.method(h.core.ItemOnGroundManager, "registers", (player, item) => { dropped.push([item.getId(), item.getAmount()]); });
  return dropped;
}
for (const [name, exam] of Object.entries(LATER_EXAMS)) test(`the ${name} exam is passed with a full pack, its certificate on the ground`, async (t) => {
  for (const full of [false, true]) {
    const f = actor(t, { stage: exam.stage, attributes: learnt(exam.level), items: full ? Array(28).fill(I.JUNK) : [] }), dropped = onTheFloor(t);
    assert.ok(await ask(f, EXAMINER, [exam.ready, ...exam.picks]));
    assert.equal(h.stage(f), exam.stage + 1);
    assert.deepEqual([count(f, exam.certificate), dropped], full ? [0, [[exam.certificate, 1]]] : [1, []]);
    t.mock.restoreAll();
  }
});

test("the second gold bar lies on the ground when the tablet leaves the only free slot", async (t) => {
  const f = await upTo(t, EXCHANGES["the gold bars"], Array(27).fill(I.JUNK)), dropped = onTheFloor(t);
  await h.continueLine(f);
  assert.equal(h.stage(f), 9);
  assert.deepEqual([count(f, I.TABLET), count(f, I.GOLD_BAR), dropped], [0, 1, [[I.GOLD_BAR, 1]]]);
});

test("the clicks on the side tabs and the run orb do what they say for a player at no step", async (t) => {
  for (const [name, act] of DOINGS) {
    const f = actor(t);
    kit(f);
    const had = doing(f);
    await act(f);
    h.tick(f);
    assert.notEqual(doing(f), had, name);
  }
});

/* ---------------------------------------------------------------- timed steps */

const loc = (id, [x, y]) => h.core.MapObjects.get(id, new h.core.Location(x, y, 0)) != null;
const TIES = { "dig-site:west-winch-rope": true, "dig-site:east-winch-rope": true };
/** "Close" on an open cupboard. */
const shut = (id, tile) => (f) => click(id, tile, h.core.ObjectDefinition.forId(id).getInteractions().indexOf("Close") + 1)(f);
/**
 * Each timed step: how it starts, how long it takes, and what it has done when it is through. `paid`: the experience the
 * click gives (f363cd11 ticks 3563 and 2659), at a step the player is held at.
 */
const STEPS = {
  "the west winch": { stage: 6, at: [3352, 3416, 0], attributes: TIES, start: click(2350, [3352, 3417]), ticks: 3, paid: 2, done: (f) => at(f)[1] > 9000 },
  "the north-east winch": { stage: 6, at: [3370, 3427, 0], attributes: TIES, start: click(2351, [3370, 3428]), ticks: 3, paid: 2, done: (f) => at(f)[1] > 9000 },
  "the rope up from the temple": { stage: 6, at: [3369, 9827, 0], start: click(2353, [3369, 9826]), ticks: 1, done: (f) => at(f)[1] > 3400 && at(f)[1] < 3440 },
  "panning": { stage: 2, at: [3378, 3377, 0], items: [I.TRAY], attributes: { "dig-site:panning-permission": true }, start: click(2363, [3379, 3377]), ticks: 4, done: (f) => count(f, I.FULL_TRAY) === 1 },
  "the specimen tray": { stage: 2, at: [3353, 3385, 0], items: [I.JAR], start: click(2375, [3353, 3386], 2), ticks: 4, done: (f) => texts(f).some((text) => /^You find/.test(text)) },
  "a level 3 dig": { stage: 5, at: [3374, 3437, 0], items: [I.TROWEL, I.JAR, I.BRUSH], start: itemOn(I.TROWEL, 2377, [3374, 3438]), ticks: 6, paid: 8,
    done: (f) => texts(f).some((text) => /^You find|strange talisman/.test(text)) || h.shown(f) != null },
  "the south cupboard": { at: [3354, 3333, 0], start: click(17302, [3354, 3332]), ticks: 1, done: () => loc(17303, [3354, 3332]), swaps: true },
  "the north cupboard, walking up": { at: [3357, 3336, 0], start: click(17300, [3355, 3337]), ticks: 2, done: () => loc(17301, [3355, 3337]), swaps: true },
  "the south cupboard shut": { at: [3354, 3333, 0], first: click(17302, [3354, 3332]), start: shut(17303, [3354, 3332]), ticks: 1, done: () => loc(17302, [3354, 3332]), swaps: true },
  "the north cupboard shut": { at: [3355, 3336, 0], first: click(17300, [3355, 3337]), start: shut(17301, [3355, 3337]), ticks: 1, done: () => loc(17300, [3355, 3337]), swaps: true },
  "the chest": { stage: 6, at: [3373, 3378, 0], items: [I.KEY], start: itemOn(I.KEY, 2361, [3374, 3378]), ticks: 1, done: () => loc(2360, [3374, 3378]), swaps: true },
  "the chest, walking up": { stage: 6, at: [3371, 3378, 0], items: [I.KEY], start: itemOn(I.KEY, 2361, [3374, 3378]), ticks: 2, done: () => loc(2360, [3374, 3378]), swaps: true },
};
const scene = ({ stage, at: tile, items, attributes }) => Object.fromEntries(Object.entries({ stage, at: tile, items, attributes }).filter(([, value]) => value !== undefined));
/** Puts the map's own cupboards and chest back. The NPC slots freed meanwhile come free with it, as at the end of a world tick. */
function settle(step) {
  if (!step.swaps) return;
  for (let i = 0; i < 301; i++) h.core.TaskManager.process();
  h.core.World.getNpcs().releaseHeldSlots();
}
/** A player about to start the step. */
async function ready(t, step) {
  const f = actor(t, scene(step));
  if (!step.first) return f;
  await step.first(f);
  h.ticks(f, 4);
  assert.ok(!step.done(f), "the cupboard is open");
  f.messages.length = f.animations.length = f.calls.length = f.sounds.length = 0;
  return f;
}

for (const [name, step] of Object.entries(STEPS)) test(`${name}: lets go of a player who leaves, on every tick`, async (t) => {
  t.after(() => settle(step));
  const control = await ready(t, step);
  await step.start(control);
  let shows = 0;
  while (!control.messages.length && !control.animations.length && !step.done(control) && shows < 12) { h.tick(control); shows++; }
  let length = 0;
  while (!step.done(control) && length < 12) { h.tick(control); length++; }
  assert.ok(step.done(control), "the control finishes");
  if (name !== "the rope up from the temple") assert.equal(length, step.ticks);
  settle(step);
  const quit = [["a real death", die], ["a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))], ["a teleport setting off", teleport],
    ["a teleport by its spell or tablet", teleportSpell], ["a logout", logOut], ["a step aside", stepAside],
    ["a tile moved", (f) => { const [x, y] = at(f); f.player.setLocation(new h.core.Location(x + 1, y, 0)); }]];
  const rope = name === "the rope up from the temple";
  for (let tick = 0; tick < (rope ? 1 : step.ticks); tick++) for (const [way, leave] of quit) {
    const f = await ready(t, step), points = xp(f) + (step.paid ?? 0);
    await step.start(f);
    for (let i = 0; i < shows - (rope ? 1 : 0) + tick; i++) h.tick(f);
    assert.ok(!step.done(f), `${way} at +${tick}: not through yet`);
    const held = pack(f), spot = at(f);
    await leave(f);
    f.messages.length = f.animations.length = f.sounds.length = 0;
    let through = false;
    for (let i = 0; i < 12 && !f.gone || i < 1; i++) {
      if (f.gone) { h.core.TaskManager.process(); break; }
      h.tick(f);
      if (!f.player.isDyingReturn() && at(f)[0] === LUMBRIDGE[0]) through ||= at(f)[1] !== LUMBRIDGE[1];
      if (!step.paid) assert.equal(h.shown(f), null, `${way} at +${tick}: no box`);
      if (way === "a real death" && f.player.isDyingReturn()) assert.deepEqual(pack(f), held, `${way} at +${tick}: nothing made`);
    }
    if (f.gone) for (let i = 0; i < 8; i++) h.core.TaskManager.process();
    if (!["a step aside", "a teleport by its spell or tablet"].includes(way)) assert.equal(h.shown(f), null, `${way} at +${tick}: no box`);
    // Held on the way down and at the dig: no step and no teleport of the player's own.
    if (step.paid && (way === "a step aside" || way === "a teleport by its spell or tablet")) {
      assert.ok(step.done(f), `${way} at +${tick}: held till it is through`);
      assert.equal(xp(f), points, `${way} at +${tick}: paid once`);
      continue;
    }
    // A click acts after the tick's tasks: on the last tick the step is through first. The arrival delay takes no click (objects/ArriveDelay.js).
    if (way === "a step aside" && (tick === step.ticks - 1 || at(f).join() === spot.join())) {
      assert.ok(step.done(f), `${way} at +${tick}: through before the click`);
      settle(step);
      continue;
    }
    assert.ok(!step.done(f), `${way} at +${tick}: not done`);
    assert.equal(xp(f), points, `${way} at +${tick}: no experience`);
    assert.equal(through, false);
    if (way.startsWith("a teleport")) assert.deepEqual(at(f), LUMBRIDGE, way);
    assert.deepEqual(f.sounds.filter((id) => [58, 52, 2402, 2376].includes(id)), [], `${way} at +${tick}: no sound`);
    assert.equal(f.player.getPacketSender().getVarbit(12393) || 0, 0, `${way} at +${tick}: not left busy`);
    settle(step);
  }
});

for (const name of ["the west winch", "the north-east winch", "panning", "the specimen tray", "a level 3 dig", "the south cupboard", "the south cupboard shut", "the chest"]) test(`${name}: clicked on every tick, it runs once; Escape and the run orb leave it be`, async (t) => {
  const step = STEPS[name];
  t.after(() => settle(step));
  t.mock.method(Math, "random", () => 0.5);
  const once = await ready(t, step);
  await step.start(once);
  for (let i = 0; i < step.ticks + 1; i++) h.tick(once);
  settle(step);
  for (const [way, again] of [["the same click, twice", async (f) => { await step.start(f); await step.start(f); }], ["Escape", escape], ["the run orb", runOrb]]) {
    const f = await ready(t, step);
    await step.start(f);
    h.tick(f);
    for (let i = 0; i < step.ticks; i++) { if (i < step.ticks - 1) await again(f); h.tick(f); }
    assert.ok(step.done(f), way);
    assert.equal(xp(f), xp(once), `${way}: the experience of one`);
    assert.deepEqual(texts(f), texts(once), way);
    settle(step);
  }
});

for (const name of ["the west winch", "the north-east winch", "a level 3 dig"]) test(`${name}: the player is held, so the side tabs and the run orb do nothing on any tick`, async (t) => {
  const step = STEPS[name];
  t.mock.method(Math, "random", () => 0.5);
  // These clicks act on the next turn, after the tick's tasks: on the last tick the step is through first.
  for (let tick = 0; tick < step.ticks - 1; tick++) for (const [way, act] of DOINGS) {
    const f = await ready(t, step);
    kit(f);
    const had = doing(f);
    await step.start(f);
    h.ticks(f, tick + 1);
    await act(f);
    assert.equal(doing(f), had, `${way} at +${tick}`);
    h.ticks(f, step.ticks - tick);
    assert.ok(step.done(f), `${way} at +${tick}: through`);
    assert.equal(doing(f), had, `${way} at +${tick}: nor afterwards`);
    await act(f);
    h.tick(f);
    assert.notEqual(doing(f), had, `${way}: free again`);
  }
});

for (const name of ["the west winch", "the north-east winch", "a level 3 dig"]) test(`${name}: one cut short is not paid for twice`, async (t) => {
  const step = STEPS[name], f = await ready(t, step), points = xp(f);
  t.mock.method(Math, "random", () => 0.5);
  const back = () => { f.player.moveTo(new h.core.Location(...step.at)); h.tick(f); f.messages.length = 0; };
  const run = async (ticks) => { await step.start(f); h.ticks(f, ticks); };
  for (let i = 0; i < 3; i++) {
    await run(2);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    h.ticks(f, 8);
    back();
  }
  assert.equal(xp(f), points + step.paid);
  await run(step.ticks + 1);
  assert.ok(step.done(f));
  assert.equal(xp(f), points + step.paid, "the climb it was for");
  back();
  await run(step.ticks + 1);
  assert.equal(xp(f), points + 2 * step.paid, "the next one pays");
});

for (const [name, tools] of [["the specimen tray", [I.JAR]], ["a level 3 dig", [I.TROWEL, I.JAR, I.BRUSH]], ["panning", [I.TRAY]], ["the chest", [I.KEY]]]) test(`${name}: finds nothing once its tool is gone`, async (t) => {
  const step = STEPS[name];
  t.after(() => settle(step));
  for (const tool of tools) for (let tick = 0; tick < step.ticks; tick++) {
    const f = await ready(t, step), points = xp(f) + (step.paid ?? 0);
    await step.start(f);
    h.ticks(f, tick + (step.swaps ? 0 : 1));
    f.player.getInventory().deleteNumber(tool, 1);
    const had = pack(f);
    h.ticks(f, 9);
    assert.ok(!step.done(f), `${tool} at +${tick}`);
    assert.deepEqual([pack(f), xp(f)], [had, points]);
    settle(step);
  }
});

for (const name of ["the specimen tray", "a level 3 dig"]) test(`${name}: a pack filled meanwhile drops nothing on the ground`, async (t) => {
  const step = STEPS[name], f = await ready(t, step), dropped = [];
  t.mock.method(h.core.ItemOnGroundManager, "registers", (player, item) => { dropped.push(item.getId()); });
  t.mock.method(Math, "random", () => 0.45);
  await step.start(f);
  h.ticks(f, 2);
  f.player.getInventory().adds(I.JUNK, f.player.getInventory().getFreeSlots());
  const had = pack(f);
  h.ticks(f, 8);
  assert.deepEqual([pack(f), dropped, texts(f).at(-1)], [had, [], "You don't have enough space in your inventory to do that."]);
});

/* ---------------------------------------------------------------- another chat */

const UNRELATED = "Another matter altogether.";
/** Every kind of box, opened as other content does: a talk's line, a lone message box (229), a menu (219), an item box (193). */
const OTHER_CHATS = {
  "a line of another talk": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, UNRELATED))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, UNRELATED),
  "a menu": (f) => h.PM.createApi("DigSiteLeaves").sendMultiChatboxPrompt(f.player, UNRELATED, "Yes.", () => {}, "No.", () => {}),
  "an item box": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.ItemStatementDialogue(0, I.JUNK, UNRELATED))),
};
/** What is on screen. */
const chat = (f) => [f.player.getPacketSender().getChatboxGroupId(), f.player.getDialogueManager().getCurrent(), JSON.stringify(h.MultiChatboxPrompt.getPending(f.player)?.options), f.player.getPacketSender().getInterruptibleInterfaceOpens()];
/** Closes the player's chat, opens `kind` in the same breath, and gives what is then on screen. */
function changeSubject(f, kind) {
  f.player.getPacketSender().sendInterfaceRemoval();
  OTHER_CHATS[kind](f);
  const open = chat(f);
  assert.ok(open[0] >= 0, kind);
  return open;
}
const sameChat = (f, open, label) => chat(f).forEach((part, i) => assert.ok(part === open[i], `${label}: the other chat is left alone (${i})`));
const digState = () => require("../plugins/quests/digsite/State.DigSite");
/** Nothing holds the player any more. */
function free(f, label) {
  const { player } = f, State = digState();
  assert.deepEqual([State.isWorking(player), State.isHeld(player), player.isDelayed(), player.getPacketSender().getVarbit(12393) || 0], [false, false, false, 0], label);
}
/** What the quest itself has said: a box of another chat is repeated in the chat too. */
const own = (f) => texts(f).filter((text) => !text.includes(UNRELATED));
/** The step's own doing: an item, experience, a line about a find, a place, a cupboard. */
const outcome = (f) => JSON.stringify([pack(f), xp(f), at(f), own(f), [17302, 17303].map((id) => loc(id, [3354, 3332])), [17300, 17301].map((id) => loc(id, [3355, 3337])), loc(2360, [3374, 3378])]);
/** Starts the step and plays it until it is under way. */
async function begun(f, step) {
  await step.start(f);
  for (let i = 0; i < 12 && !digState().isWorking(f.player); i++) h.tick(f);
}

for (const [name, step] of Object.entries(STEPS)) test(`${name}: another chat ends it on every tick, and is left alone`, async (t) => {
  t.after(() => settle(step));
  t.mock.method(Math, "random", () => 0); // the talisman of a level 3 dig, whose box would take the other chat's place
  for (let tick = 0; tick < step.ticks; tick++) for (const kind of Object.keys(OTHER_CHATS)) {
    const f = await ready(t, step), label = `${kind} at +${tick}`;
    await begun(f, step);
    h.ticks(f, tick);
    assert.ok(digState().isWorking(f.player), label);
    f.animations.length = 0;
    const had = outcome(f), open = changeSubject(f, kind);
    h.tick(f);
    free(f, label);
    assert.deepEqual(f.animations.map(({ id }) => id), [-1], `${label}: its animation stops`);
    h.ticks(f, 24);
    assert.equal(outcome(f), had, label);
    sameChat(f, open, label);
    f.player.closeInterruptibleInterfaces();
    if (step.swaps) { settle(step); continue; }
    f.messages.length = f.animations.length = 0;
    await step.start(f);
    h.ticks(f, step.ticks + 1);
    assert.ok(step.done(f), `${label}: the next try goes through`);
  }
});

/** The tiles four steps from the step's own, to walk up from. */
function waysUp(step) {
  const { RegionManager, Location } = h.core, sides = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const next = ([x, y, z]) => sides.filter(([dx, dy]) => RegionManager.canMove(new Location(x, y, z), new Location(x + dx, y + dy, z), 1, 1, null)).map(([dx, dy]) => [x + dx, y + dy, z]);
  const far = ([x, y]) => Math.abs(x - step.at[0]) + Math.abs(y - step.at[1]);
  let tiles = [step.at];
  for (let i = 1; i <= 4; i++) tiles = tiles.flatMap(next).filter((tile, place, all) => far(tile) === i && all.findIndex((other) => other.join() === tile.join()) === place);
  return tiles;
}
for (const [name, step] of Object.entries(STEPS)) test(`${name}: does not start behind a chat that opened on the walk up`, async (t) => {
  t.after(() => settle(step));
  t.mock.method(Math, "random", () => 0);
  const walking = async (tile) => {
    const f = await ready(t, step);
    f.player.moveTo(new h.core.Location(...tile));
    h.tick(f);
    f.messages.length = f.animations.length = 0;
    await step.start(f);
    h.tick(f);
    return f;
  };
  let way = null;
  for (const tile of waysUp(step)) {
    const control = await walking(tile);
    if (own(control).length || control.animations.length || digState().isWorking(control.player)) continue; // no way round, or there already
    h.ticks(control, 24);
    if (step.done(control)) { way = tile; break; }
  }
  assert.ok(way, "the control walks up and does it");
  settle(step);
  for (const kind of Object.keys(OTHER_CHATS)) {
    const f = await walking(way), points = xp(f), had = pack(f);
    OTHER_CHATS[kind](f);
    const open = chat(f);
    h.ticks(f, 25);
    assert.deepEqual([pack(f), xp(f), own(f), f.animations.filter(({ id }) => id >= 0)], [had, points, [], []], kind);
    sameChat(f, open, kind);
    free(f, kind);
    settle(step);
  }
});

test("a chat that opens as a cupboard's swing is due stops the swing", async (t) => {
  for (const name of ["the north cupboard, walking up", "the chest, walking up"]) {
    const step = STEPS[name], f = await ready(t, step);
    await begun(f, step);
    assert.deepEqual(f.animations, [], `${name}: said, not yet swung`);
    const open = changeSubject(f, "a line of another talk");
    h.ticks(f, 25);
    assert.ok(!step.done(f), name);
    assert.deepEqual(f.animations.filter(({ id }) => id >= 0), [], name);
    sameChat(f, open, name);
    settle(step);
  }
});

test("a level gained on the climb's own click does not end the climb", async (t) => {
  const step = STEPS["the west winch"], f = await ready(t, step), { Skill } = h.core, skills = f.player.getSkillManager();
  skills.setExperience(Skill.AGILITY, require("../dist/game/content/skill/SkillManager").SkillManager.getExperienceForLevel(11) - 1);
  await step.start(f);
  h.tick(f);
  assert.equal(skills.getMaxLevel(Skill.AGILITY), 11);
  assert.ok(chat(f)[0] >= 0, "the level's own box is up");
  h.ticks(f, step.ticks);
  assert.ok(step.done(f));
});

/* ---------------------------------------------------------------- let go at once */

const realLogout = (f) => { f.player.onLogout(); f.gone = true; };
for (const name of ["the west winch", "the north-east winch", "a level 3 dig", "panning", "the specimen tray"]) test(`${name}: whoever leaves on its first tick is free on the next, and can start again`, async (t) => {
  const step = STEPS[name];
  for (const [way, leave] of [["a real death", die], ["a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))], ["set down elsewhere", (f) => f.player.setLocation(new h.core.Location(...LUMBRIDGE))],
    ["a teleport setting off", teleport], ["a real logout", realLogout]]) {
    const f = await ready(t, step), State = digState();
    await step.start(f);
    h.ticks(f, 1);
    assert.ok(State.isWorking(f.player), way);
    if (step.paid) assert.deepEqual([State.isHeld(f.player), f.player.isDelayed()], [true, true], way);
    if (name === "a level 3 dig") { h.tick(f); assert.equal(f.player.getPacketSender().getVarbit(12393), 1, "busy a tick after the click"); }
    await leave(f);
    if (f.gone) { free(f, way); continue; }
    h.tick(f);
    // A teleport that has set off is busy itself until it lands.
    if (way === "a teleport setting off") {
      assert.deepEqual([State.isWorking(f.player), State.isHeld(f.player), f.player.isDelayed(), f.player.getPacketSender().getVarbit(12393)], [false, false, false, 1], way);
      h.ticks(f, 4);
    }
    free(f, way);
    if (way === "a real death") continue;
    f.player.moveTo(new h.core.Location(...step.at));
    h.tick(f);
    f.messages.length = f.animations.length = 0;
    const points = xp(f);
    await step.start(f);
    h.ticks(f, step.ticks + 1);
    assert.ok(step.done(f), `${way}: the next one goes through`);
    if (step.paid) assert.equal(xp(f), points, `${way}: paid for already`);
  }
});

test("a dig that a pack filled meanwhile kept from its find is not paid for again", async (t) => {
  const step = STEPS["a level 3 dig"], f = await ready(t, step), points = xp(f);
  t.mock.method(Math, "random", () => 0.5);
  await step.start(f);
  h.ticks(f, 1);
  f.player.getInventory().adds(I.JUNK, f.player.getInventory().getFreeSlots());
  h.ticks(f, step.ticks);
  assert.equal(texts(f).at(-1), "You don't have enough space in your inventory to do that.");
  f.player.getInventory().deleteNumber(I.JUNK, 2);
  f.messages.length = 0;
  await step.start(f);
  h.ticks(f, step.ticks + 1);
  assert.ok(step.done(f));
  assert.equal(xp(f), points + step.paid);
});

/* ---------------------------------------------------------------- the workman's skull */

/** Steals a skull from a workman, for a thief who hardly fails. Returns a tick after the attempt's line. */
async function steal(t) {
  const f = actor(t, { stage: 2 }), npc = h.spawn(f, WORKMAN, [CENTRE[0] + 1, CENTRE[1], 0]);
  h.tick(f);
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf("Steal-from") + 1;
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  for (let i = 0; i < 8 && !texts(f).some((text) => /^You attempt/.test(text)); i++) h.tick(f);
  assert.deepEqual(texts(f), ["You attempt to pick the workman's pocket..."]);
  return f;
}

test("the workman's skull comes in its box, also after a walk, and not to a player who has gone or is in another chat", async (t) => {
  // The attempt itself is the Thieving plugin's, and resolves by its rules.
  t.mock.method(Math, "random", () => 0.9); // a success, and the skull
  for (let tick = 0; tick < 3; tick++) {
    const stays = await steal(t);
    h.ticks(stays, 3);
    assert.deepEqual([count(stays, I.SKULL), h.shown(stays)?.text], [1, "You steal an animal skull."], "f363cd11 ticks 1166-1297");
    const walks = await steal(t);
    h.ticks(walks, tick);
    await stepAside(walks);
    h.ticks(walks, 4);
    assert.equal(count(walks, I.SKULL), 1, "28086fb8 ticks 11526-11530: a walk stops nothing");
    for (const [way, leave] of [["a real death", die], ["a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))], ["a teleport setting off", teleport], ["a logout", logOut]]) {
      const f = await steal(t), label = `${way} at +${tick}`;
      h.ticks(f, tick);
      await leave(f);
      if (f.gone) for (let i = 0; i < 8; i++) h.core.TaskManager.process();
      else h.ticks(f, 8);
      assert.deepEqual([count(f, I.SKULL), h.shown(f)], [0, null], label);
    }
    for (const kind of Object.keys(OTHER_CHATS)) {
      const f = await steal(t), label = `${kind} at +${tick}`;
      h.ticks(f, tick);
      const open = changeSubject(f, kind);
      h.ticks(f, 25);
      assert.equal(count(f, I.SKULL), 0, label);
      sameChat(f, open, label);
    }
  }
});

/* ---------------------------------------------------------------- the bricks' blast */

async function fuse(t, dress = () => {}) {
  const f = actor(t, { stage: 7, at: [3378, 9825, 0], items: [I.TINDERBOX] });
  dress(f);
  f.shakes = f.resets = 0;
  const sender = f.player.getPacketSender(), shake = sender.sendCameraShake?.bind(sender), reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraReset = () => { f.resets++; return reset(); };
  if (shake) sender.sendCameraShake = (...args) => { f.shakes++; return shake(...args); };
  await itemOn(I.TINDERBOX, 2362, [3378, 9824])(f);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f).text, /^Whoa! This is going to blow!/);
  return f;
}

test("the blast: a real death, a move and a logout end it on every tick, for good", async (t) => {
  const control = await fuse(t);
  await h.continueLine(control);
  h.ticks(control, 11);
  assert.deepEqual(at(control), [3366, 9767, 0]);
  assert.equal(control.shakes, 5);
  for (let tick = 0; tick <= 10; tick++) for (const [way, leave] of [["a real death", die], ["a move", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))],
    ["a teleport setting off", teleport], ["a logout", logOut]]) {
    const f = await fuse(t);
    const answer = answerTo(f, {});
    if (tick === 0) {
      await leave(f); // on the tick of the Continue, before it
      await f.connection.dispatch([answer]);
    } else {
      await h.continueLine(f);
      h.ticks(f, tick - 1);
      await leave(f);
    }
    const label = `${way} at +${tick}`, queue = f.player.getMovementQueue();
    f.sounds.length = f.shakes = 0;
    if (f.gone) for (let i = 0; i < 16; i++) h.core.TaskManager.process();
    else for (let i = 0; i < 16; i++) {
      h.tick(f);
      assert.equal(h.shown(f), null, `${label}: no talk`);
    }
    if (!f.gone) assert.deepEqual(at(f), LUMBRIDGE, label);
    else assert.notDeepEqual(at(f), [3366, 9767, 0], label);
    assert.deepEqual([f.sounds.filter((id) => id === 1487 || id === 1687), f.shakes], [[], 0], label);
    assert.deepEqual([queue.isScriptedRun(), queue.isMovementBlocked(), f.player.isDelayed(), f.player.isUntargetable()], [false, false, false, false], label);
    assert.equal(h.stage(f), 8, "the bricks stay blown");
  }
});

test("the blast: clicks, Escape, the run orb and the side tabs change nothing on any tick", async (t) => {
  for (let tick = 0; tick <= 9; tick++) for (const [way, act] of [["a walk click", packet({ type: "move", worldX: 3377, worldY: 9828, modifierFlags: 0, run: false })],
    ["Escape", escape], ["a teleport", teleportSpell], ...DOINGS]) {
    const f = await fuse(t, kit);
    await h.continueLine(f);
    h.ticks(f, tick);
    const had = doing(f);
    await act(f);
    assert.equal(doing(f), had, `${way} at +${tick}`);
    h.ticks(f, 11 - tick);
    assert.deepEqual([at(f), f.shakes, f.sounds.filter((id) => id === 1687).length], [[3366, 9767, 0], 5, 1], `${way} at +${tick}`);
    assert.match(h.shown(f)?.text ?? "", /^Wow, that was a big explosion!/, `${way} at +${tick}`);
  }
});

test("a player who died in the blast finds the temple open", async (t) => {
  const f = await fuse(t);
  await h.continueLine(f);
  die(f);
  h.ticks(f, 12);
  f.player.setAttribute("dig-site:west-winch-rope", true);
  f.player.moveTo(new h.core.Location(3352, 3416, 0));
  h.tick(f);
  await h.dispatch(f, { type: "object_option", id: 2350, x: 3352, y: 3417, clickType: 1 });
  h.ticks(f, 5);
  assert.deepEqual(at(f), [3369, 9763, 0]);
});

test("the blast: another chat, or its own talk closed, ends it on every tick, for good", async (t) => {
  for (let tick = 0; tick <= 10; tick++) for (const kind of [...Object.keys(OTHER_CHATS), null]) {
    const f = await fuse(t), label = `${kind ?? "closed"} at +${tick}`, queue = f.player.getMovementQueue();
    await h.continueLine(f);
    h.ticks(f, tick);
    f.sounds.length = f.shakes = f.resets = 0;
    if (!kind) f.player.getPacketSender().sendInterfaceRemoval();
    const open = kind ? changeSubject(f, kind) : chat(f);
    h.tick(f);
    free(f, label);
    assert.deepEqual([queue.isScriptedRun(), queue.isMovementBlocked(), f.player.isUntargetable()], [false, false, false], label);
    assert.equal(f.resets, 1, `${label}: the shaking stops`);
    const stopped = at(f);
    h.ticks(f, 24);
    assert.deepEqual([at(f), f.sounds.filter((id) => id === 1487 || id === 1687), f.shakes], [stopped, [], 0], label);
    assert.ok(stopped[1] > 9800, `${label}: not in the opened temple`);
    sameChat(f, open, label);
    assert.equal(h.stage(f), 8, "the bricks stay blown");
  }
});

test("a talk goes on for a player who stays when its NPC has gone", async (t) => {
  for (const [name, row] of Object.entries(EXCHANGES)) {
    if (!row.npc) continue;
    const f = await upTo(t, row), had = state(f), answer = answerTo(f, row);
    for (const npc of f.npcs) h.core.World.getNpcs().remove(npc);
    await f.connection.dispatch([answer]);
    h.tick(f);
    if (row.talkOnly) assert.match(h.shown(f).text, /^The expert gives you 2 gold bars/);
    else assert.notEqual(state(f), had, name);
  }
});

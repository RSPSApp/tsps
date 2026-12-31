// Run after `yarn build`: node --test tests/birds-and-the-wasps-parity.test.cjs
// The Birds and the Wasps against the public recording rsprox.com 40b873ba36644ef7809271e7f50db530 (rev 243, world 520;
// ticks in brackets are its own). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BEA_AT = [3313, 3376, 0], DEALER_AT = [3188, 3494, 0], FAR = [3222, 3218, 0], BESIDE_SWARM = [3316, 3366, 0], SWARM_AT = [3315, 3366, 0];
const NPC = { BEA: 3216, DEALER: 3219, SWARM: 16475, KILLER_SWARM: 16478 };
const ITEM = { BROWN_FEATHER: 34783, DART: 34787, BEE_BOX: 34775, HAT: 34777, STING: 34779, KILLER_STING: 34781, NET: 10010, REPELLENT: 28 };
const VAR = { WASP_1: 16841, KILLER_1: 16844 };
const SOUND = { FLY: [818, 819], ENRAGE: 12856, SPRAY: 1277 };
/** The model on the completion scroll (153:5). */
const SCROLL_ITEM = (153 << 16) | 5;
const NET_THROW = 6606, MESBOX = 115;
let core, Skill, CreationMenu;

/** Every hook the plugin manager reports as failed: it goes on with the next one, so nothing else would show it. */
const hookErrors = [];
const { error } = console;
before(async () => {
  console.error = (...args) => {
    if (/hook failed|failed \(/.test(String(args[0]))) hookErrors.push(args.map(String).join(" "));
    error(...args);
  };
  h.key = "the_birds_and_the_wasps";
  await h.setup([BEA_AT.slice(0, 2), DEALER_AT.slice(0, 2), FAR.slice(0, 2)]);
  core = h.core;
  Skill = core.Skill;
  ({ CreationMenu } = require("../dist/game/model/menu/CreationMenu"));
});
after(() => {
  h.teardown();
  console.error = error;
  assert.deepEqual(hookErrors, []);
});

function actor(t, stage, { items = [], vars = {}, at = BESIDE_SWARM, hunter = 1 } = {}) {
  const f = h.actor(t, { stage, at, done: [], items: [], attributes: { "baw:vars": vars } });
  f.player.getSkillManager().setMaxLevels(Skill.HUNTER, hunter);
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, hunter, false);
  for (const [id, amount = 1] of items) f.player.getInventory().adds(id, amount);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
/** A hunter with the net and the hat on, beside a swarm that stands still. */
function catcher(t, { stage = 25, id = NPC.SWARM, form = VAR.WASP_1, ...rest } = {}) {
  const f = actor(t, stage, { vars: { [form]: 1 }, ...rest });
  const { Equipment, Item } = core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ITEM.NET, 1));
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(ITEM.HAT, 1));
  f.swarm = h.spawn(f, id, SWARM_AT);
  f.swarm.setBlockMovement?.(true);
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
const throws = (f) => f.animations.filter((entry) => entry.id === NET_THROW).length;
const click = (f, npc) => h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });

/** Math.random answers `value(call)` until the test is over. */
function rolls(t, value) {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  let call = 0;
  Math.random = () => value(call++);
}
/** The same numbers every run, spread as a roll's are. */
function seeded(t, seed = 7) {
  let state = seed;
  rolls(t, () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; });
}
/** As `rolls`, one after the other, for the quest file `name` alone; everything else rolls 0.9. */
function rollsOf(t, name, values) {
  const left = [...values];
  rolls(t, () => (left.length && new Error().stack.includes(name) ? left.shift() : 0.9));
}
const boxLines = (f, text) => f.messages.filter((message) => message.text === text && message.type === MESBOX).length;

// --- The swarms -----------------------------------------------------------------------------------------

test("each message box of the swarms writes its line in the chat once (t2851, t2856)", async (t) => {
  const f = catcher(t, { items: [[ITEM.REPELLENT]] });
  rolls(t, () => 0); // the first throw catches and enrages
  await h.talk(f, f.swarm);
  const enraged = "The wasps become enraged with you!", calmed = "You calm the wasps down a bit by spraying them with insect repellent.";
  assert.equal(h.shown(f)?.text, enraged);
  assert.equal(boxLines(f, enraged), 1);
  await h.continueLine(f);
  await h.talk(f, f.swarm);
  assert.equal(h.shown(f)?.text, calmed);
  assert.equal(boxLines(f, calmed), 1);
  await h.continueLine(f);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1));
  await h.talk(f, f.swarm);
  assert.equal(boxLines(f, "You need to be holding an insect net to catch these wasps."), 1);
});

test("a throw does not always catch: about half do at Hunter 1 (50 of 100, t2845-2987)", async (t) => {
  // The roll of every throw: just under and just over one in two.
  for (const [roll, hunter, caught] of [[0.49, 1, true], [0.51, 1, false], [0.51, 99, true], [0.99, 99, true]]) {
    const f = catcher(t, { hunter });
    rolls(t, () => roll);
    await click(f, f.swarm);
    h.ticks(f, 6);
    const thrown = throws(f);
    assert.ok(thrown >= 5, `${thrown} throws at Hunter ${hunter}`);
    assert.equal(count(f, ITEM.STING), caught ? thrown : 0, `a roll of ${roll} at Hunter ${hunter}`);
  }
});

test("killer wasps stop when a Hunter boost expires and need a new Catch after boosting again", async (t) => {
  const f = catcher(t, { stage: 55, id: NPC.KILLER_SWARM, form: VAR.KILLER_1, hunter: 11 });
  const skills = f.player.getSkillManager();
  skills.setCurrentLevel(Skill.HUNTER, 12, false);
  let roll = 0.4;
  rolls(t, () => roll);
  await click(f, f.swarm);
  assert.equal(count(f, ITEM.KILLER_STING), 1);
  const had = xp(f, Skill.HUNTER);
  f.player.setAttribute("potions:drain-timer", 25);
  require("../plugins/items/Potions.plugin")._test.sendBoostDrainTimer({ player: f.player });
  assert.equal(skills.getCurrentLevel(Skill.HUNTER), 11);
  h.tick(f);
  assert.ok(f.messages.some(({ text }) => text.includes("Hunter level of at least 12")));
  skills.setCurrentLevel(Skill.HUNTER, 12, false);
  h.ticks(f, 2);
  assert.deepEqual([throws(f), count(f, ITEM.KILLER_STING), xp(f, Skill.HUNTER)], [1, 1, had]);
  roll = 0.9;
  await click(f, f.swarm);
  assert.equal(count(f, ITEM.KILLER_STING), 1, "the retry can miss");
  roll = 0.4;
  h.tick(f);
  assert.equal(count(f, ITEM.KILLER_STING), 2);
});

test("a throw that misses gives no sting, no XP and no sound (t2845, t2964)", async (t) => {
  const f = catcher(t);
  rolls(t, () => 0.9);
  const had = xp(f, Skill.HUNTER);
  await click(f, f.swarm);
  assert.equal(throws(f), 1);
  assert.equal(count(f, ITEM.STING), 0);
  assert.equal(xp(f, Skill.HUNTER), had);
  assert.ok(!sounds(f).some((id) => id === SOUND.ENRAGE || SOUND.FLY.includes(id)), "no swarm sound");
  assert.equal(h.shown(f), null);
});

test("a catch is 1.5 Hunter XP, so the whole points shown go 1, 2, 1, 2 from one Catch to the next (t2847-2866, t2948-2982)", async (t) => {
  const f = catcher(t);
  const shown = [];
  let whole = Math.floor(xp(f, Skill.HUNTER));
  rolls(t, () => 0.4); // caught, not enraged
  for (let i = 0; i < 6; i++) {
    // Two Catches of three throws each.
    if (i % 3 === 0) await click(f, f.swarm);
    else h.tick(f);
    const now = Math.floor(xp(f, Skill.HUNTER));
    shown.push(now - whole);
    whole = now;
    if (i % 3 === 2) f.player.setMobileInteraction(null);
  }
  assert.deepEqual(shown, [1, 2, 1, 2, 1, 2]);
  assert.equal(count(f, ITEM.STING), 6);
  const killers = catcher(t, { stage: 55, id: NPC.KILLER_SWARM, form: VAR.KILLER_1, hunter: 12 });
  const had = xp(killers, Skill.HUNTER);
  for (let i = 0; i < 2; i++) {
    // One throw each.
    await click(killers, killers.swarm);
    killers.player.setMobileInteraction(null);
  }
  assert.equal(count(killers, ITEM.KILLER_STING), 2);
  assert.equal(xp(killers, Skill.HUNTER) - had, 5, "2.5 each");
});

test("the swarm sounds with a Catch's first sting and then with the first at least 11 throws after its last sound (t2866-2941)", async (t) => {
  const f = catcher(t, { hunter: 99 });
  let catching = true, sound = 0.4;
  // Caught without enraging; the same number picks which of the two sounds.
  rolls(t, () => (catching ? sound : 0.9));
  await click(f, f.swarm);
  h.ticks(f, 10);
  assert.equal(throws(f), 11);
  assert.deepEqual(sounds(f), [818], "ten throws after the sound: none");
  h.tick(f);
  assert.deepEqual(sounds(f), [818, 818], "the eleventh throw after it, the swarm still where it was");
  sound = 0.6;
  h.ticks(f, 10);
  assert.equal(sounds(f).length, 2);
  // At 11 throws the swarm slips away: its sound waits for the next sting.
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, 1, false);
  catching = false;
  h.ticks(f, 3);
  assert.equal(sounds(f).length, 2, "no sound with a miss");
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, 99, false);
  catching = true;
  h.tick(f);
  assert.deepEqual(sounds(f), [818, 818, 819]);
  // A new Catch: its first sting sounds again at once (t2866, six throws after t2847).
  f.player.setMobileInteraction(null);
  h.ticks(f, 2);
  await click(f, f.swarm);
  assert.equal(sounds(f).length, 4);
});

// --- Bea's scenes ---------------------------------------------------------------------------------------

const AREA_SOUND = { OWN: 872, OVERRIDE: 5589, OVERRIDDEN: 5588 };
const FADE_SCRIPT = 948;
/** The line each scene starts from, the scene's last line, and Bea's first line after it. */
const SCENES = [
  { name: "wasps", stage: 20, vars: {}, items: [], start: "I'd be delighted!", first: "Right, lets get these lil' fuzzy bumblers moved in.", last: "Every farmer fer 'emself!", next: "Wot kind o' bees turn inta wasps on transit!" },
  { name: "birds", stage: 30, vars: {}, items: [], start: "We should probably go and find out what's going on...", first: "See anythin'?", last: "Well, this won' do at all.", next: "Birds really wasn't wot I was 'opin' to farm." },
  { name: "killers", stage: 40, vars: {}, items: [], start: "Let's go get them set up then.", first: "You head over to the new hives, excited to finally introduce some bees to their new homes...", last: "Yeah, I reckon they are...", next: "This bee dealer is leaving a lot to be desired." },
];

/** A player beside Bea, talking, with `scene`'s first line up. Camera, fade and interface calls go to f.sent. */
async function atScene(t, scene) {
  const f = actor(t, scene.stage, { at: [BEA_AT[0] + 1, BEA_AT[1], 0], vars: scene.vars, items: scene.items });
  f.bea = h.spawn(f, NPC.BEA, BEA_AT);
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["mountSubInterface", "sendCameraReset", "sendCameraMoveTo"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  await h.talk(f, f.bea);
  await reach(f, scene.start);
  return f;
}
/** Continues every line, and waits through the held chatboxes, until `text` shows. */
async function reach(f, text, limit = 200) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text === text) return;
    if (line?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never reached "${text}": ${JSON.stringify(f.said.slice(-4))}`);
}
const lastTick = (f, name, match = () => true) => f.sent.findLast((call) => call.name === name && match(call.args))?.tick;
/** The fades sent, out and in, each by its tick. */
const fades = (f) => f.sent.filter((call) => call.args[3]?.postScripts?.[0]?.scriptId === FADE_SCRIPT).map((call) => call.tick);

for (const scene of SCENES) {
  test(`after the ${scene.name} scene the farm fades back in two ticks after the way back, and Bea goes on two after that (t2738-2742, t3093-3097, t3590-3594)`, async (t) => {
    const f = await atScene(t, scene);
    await reach(f, scene.last);
    f.sent.length = 0;
    await reach(f, scene.next);
    const back = lastTick(f, "sendCameraReset");
    const [, fadeIn, more] = fades(f);
    assert.deepEqual([fadeIn - back, f.tick - back, more], [2, 4, undefined]);
  });
}

test("the wasps' scene fades out as 'I'd be delighted!' is continued and opens two ticks later (t2700-2706)", async (t) => {
  const f = await atScene(t, SCENES[0]);
  f.sent.length = 0;
  const from = f.tick + 1; // the tick that answers the continue
  await reach(f, "Right, lets get these lil' fuzzy bumblers moved in.");
  assert.deepEqual(fades(f).map((tick) => tick - from), [0, 4]);
  assert.equal(lastTick(f, "sendCameraMoveTo") - from, 3);
  assert.equal(f.tick - from, 6);
});

test("a scene holds the area sounds at the player's own volume (t2702, t2738)", async (t) => {
  for (const volume of [25, 0]) {
    const f = await atScene(t, SCENES[0]);
    f.player.getPacketSender().sendConfig(AREA_SOUND.OWN, volume);
    const from = f.calls.length;
    await reach(f, SCENES[0].next);
    const sent = (id) => f.calls.slice(from).filter((call) => call.name === "sendConfig" && call.args[0] === id).map((call) => call.args[1]);
    assert.deepEqual([sent(AREA_SOUND.OVERRIDE), sent(AREA_SOUND.OVERRIDDEN)], [[volume, 0], [1, 0]]);
  }
});

// --- The end --------------------------------------------------------------------------------------------

test("the completion scroll shows the insect net at zoom 400 on 78,128 (t3665)", async (t) => {
  const f = actor(t, 50, { at: [BEA_AT[0] + 1, BEA_AT[1], 0] });
  const bea = h.spawn(f, NPC.BEA, BEA_AT), placed = [];
  const sender = f.player.getPacketSender(), place = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { placed.push(args); return place(...args); };
  await h.talk(f, bea);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Happy to be a part of it!");
  await h.continueLine(f);
  assert.equal(h.stage(f), 55);
  const item = f.calls.findLast((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_ITEM);
  assert.deepEqual(item?.args, [SCROLL_ITEM, ITEM.NET, 400]);
  assert.deepEqual(placed, [[SCROLL_ITEM, 78, 128]]);
});

// --- The bee box ----------------------------------------------------------------------------------------

test("a cycle of the bee box that agitates nothing can still move it, with no line and no sound (t2628)", async (t) => {
  const slotAfter = (quietRoll) => {
    const f = actor(t, 15, { items: [[ITEM.BEE_BOX]] });
    rollsOf(t, "Items.BirdsAndTheWasps", [0.9, quietRoll, 0.5]); // not agitated; the quiet move; the slot, 14 of 28
    h.ticks(f, 34);
    assert.equal(f.player.getInventory().getSlotForItemId(ITEM.BEE_BOX), 0);
    h.tick(f);
    assert.deepEqual([f.messages.filter((message) => /insects/.test(message.text)), sounds(f)], [[], []]);
    return f.player.getInventory().getSlotForItemId(ITEM.BEE_BOX);
  };
  assert.equal(slotAfter(0.3), 14);
  assert.equal(slotAfter(0.4), 0);
});

// --- A chatbox its player has left ----------------------------------------------------------------------

const CRATE_AT = [3315, 3376, 0], CRATE = 26249;
const BESIDE_BEA = [BEA_AT[0] + 1, BEA_AT[1], 0], BESIDE_DEALER = [DEALER_AT[0] + 1, DEALER_AT[1], 0], BESIDE_CRATE = [CRATE_AT[0] + 1, CRATE_AT[1], 0];
const FIFTY = [[ITEM.STING, 50]], ALL_VARS = [16841, 16842, 16843, 16844, 16845, 16846, 16847, 16848, 16849, 16850, 16851, 16852, 16853];
const talkTo = (id, at) => async (f) => { f.npc = h.spawn(f, id, at); await h.talk(f, f.npc); };
const toBea = talkTo(NPC.BEA, BEA_AT), toDealer = talkTo(NPC.DEALER, DEALER_AT);
const itemOption = async (f, id, option) => {
  await h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 3214, option });
};
/**
 * Every line, menu and box of the quest that changes something when it is continued, and one of each other kind: how the
 * player stands, what brings it up, its text, and the option picked from a menu on the way or on it.
 */
const BOXES = {
  "the start": { stage: 0, open: toBea, shows: "Yes.|No.", pick: "Yes." },
  "'I'm sure I can help with that!'": { stage: 5, open: toBea, shows: "I'm sure I can help with that!" },
  "the cider's menu": { stage: 5, open: toBea, shows: "I'd love one.|No thank you.", pick: "I'd love one." },
  "the dealer's box": { stage: 10, at: BESIDE_DEALER, open: toDealer, shows: "That's it." },
  "the dealer's lost box": { stage: 15, at: BESIDE_DEALER, open: toDealer, shows: "Plenty more where they came from." },
  "the box handed over": { stage: 15, items: [[ITEM.BEE_BOX]], open: toBea, shows: "Here are your bees!" },
  "the wasps' scene": { stage: 20, open: toBea, shows: "I'd be delighted!" },
  "'Catch 50 o' the blighters'": { stage: 25, open: toBea, shows: "Catch 50 o' the blighters to thin 'em out, then bring me some proof ya done it, right?" },
  "the stings shown": { stage: 25, vars: { 16849: 1 }, items: FIFTY, open: toBea, shows: "Reckon the wasps ain't gonna be 'appy 'bout that. They're still all o'er the shop tho'." },
  "the birds' scene": { stage: 30, open: toBea, shows: "We should probably go and find out what's going on..." },
  "Bea's snares": { stage: 35, open: toBea, shows: "Catch us five birds at least, and bring 50 o' their feathers to prove it." },
  "the feathers shown": { stage: 35, vars: { 16851: 1, 16847: 5 }, items: [[ITEM.BROWN_FEATHER, 50]], open: toBea, shows: "I've culled some birds and collected 50 of their feathers." },
  "the killers' scene": { stage: 40, open: toBea, shows: "Let's go get them set up then." },
  "'Doesn't look like it...'": { stage: 45, open: toBea, shows: "Doesn't look like it..." },
  "the darts shown": { stage: 45, vars: { 16853: 1 }, items: [[ITEM.DART, 50]], open: toBea, shows: "It's certainly a unique farm we've created here." },
  "the quest's end": { stage: 50, open: toBea, shows: "Happy to be a part of it!" },
  "the darts traded": { stage: 55, items: [[ITEM.DART, 35]], open: async (f) => { f.npc = h.spawn(f, NPC.BEA, BEA_AT); await h.talk(f, f.npc, 4); }, shows: "Yes.|No.", pick: "Yes." },
  "the crate's menu": { stage: 25, at: BESIDE_CRATE, open: (f) => h.clickObject(f, CRATE, CRATE_AT), shows: "Insect net.|Bee hunter's hat.|Insect repellent.|Take everything.|Take nothing.", pick: "Take everything." },
  "the crate's item box": { stage: 25, at: BESIDE_CRATE, open: async (f) => { await h.clickObject(f, CRATE, CRATE_AT); await h.choose(f, "Insect net."); }, shows: "You take an insect net from the crate." },
  "a shaken bee box": { stage: 15, items: [[ITEM.BEE_BOX]], open: (f) => itemOption(f, ITEM.BEE_BOX, "Shake"), shows: "Seems the insects weren't agitated" , loose: true },
  "a dart inspected": { stage: 55, items: [[ITEM.DART, 1]], open: (f) => itemOption(f, ITEM.DART, "Inspect"), shows: "dart", loose: true },
};
/** The box of `ours` up for a new player. */
async function up(t, ours) {
  const f = actor(t, ours.stage, { at: ours.at ?? BESIDE_BEA, vars: ours.vars, items: ours.items });
  await ours.open(f);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before "${ours.shows}"`);
    if (line.text === ours.shows || (ours.loose && line.who !== "menu")) return f;
    if (line.who === "menu") await h.choose(f, ours.on ?? line.text.split("|")[0]);
    else await h.continueLine(f);
  }
  return assert.fail(`never reached "${ours.shows}": ${JSON.stringify(f.said.slice(-3))}`);
}
/** What the quest keeps for the player, and all they carry. */
const kept = (f) => JSON.stringify([
  h.stage(f), ALL_VARS.map((id) => f.player.getAttribute("baw:vars")?.[id] ?? 0), xp(f, Skill.HUNTER), xp(f, Skill.FLETCHING),
  f.player.getInventory().getItems().map((item) => [item?.getId() ?? -1, item?.getAmount() ?? 0]),
]);
const goOn = (f, ours) => (ours.pick ? h.choose(f, ours.pick) : h.continueLine(f));
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();

/** What takes a player out of a talk. */
const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new core.Location(...FAR)),
  "moved onto their own tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
  "in a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...FAR), core.TeleportType.NORMAL, false),
  "in a forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 5,
    new core.ForceMovement(f.player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819))),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
for (const [name, ours] of Object.entries(BOXES)) {
  test(`${name}: continued by a player taken out of it, nothing goes on`, async (t) => {
    for (const [how, leave] of Object.entries(WAYS_OUT)) for (const wait of [0, 2]) {
      const f = await up(t, ours);
      const was = kept(f), what = `${how}, ${wait ? "two ticks later" : "in the same tick"}`;
      leave(f);
      if (wait) h.ticks(f, wait);
      if (h.shown(f)) await goOn(f, ours);
      h.ticks(f, 1);
      assert.equal(h.shown(f), null, `${what}: no line, box or menu follows`);
      assert.ok(!f.player.getDialogueManager().isActive(), `${what}: no talk is left`);
      assert.equal(kept(f), was, what);
      assert.ok(!f.player.getPrivateArea(), `${what}: no scene`);
    }
  });
}
test("every one of those goes on for a player who stays", async (t) => {
  for (const [name, ours] of Object.entries(BOXES)) {
    if (/item box|shaken|inspected/.test(name)) continue;
    const f = await up(t, ours), was = kept(f);
    await goOn(f, ours);
    for (let i = 0; i < 8 && kept(f) === was && !f.player.getPrivateArea(); i++) await (h.shown(f) && h.shown(f).who !== "menu" ? h.continueLine(f) : h.tick(f));
    assert.ok(kept(f) !== was || f.player.getPrivateArea(), `${name}: something changes`);
  }
});

const MAIN_TARGET = (161 << 16) | 16, MODAL_GROUP = 94, MAKE_MENU = 270, BANK = 12;
/** The windows other features open over a chatbox, by their own calls, and whether each is still up. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getPacketSender().isSubInterfaceOpen(BANK)],
  "a type-3 modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_TARGET, MODAL_GROUP, 3), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_TARGET)?.groupId === MODAL_GROUP],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_TARGET, MODAL_GROUP, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_TARGET)?.groupId === MODAL_GROUP],
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [ITEM.DART], { execute() {} })), (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(MAKE_MENU)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); f.player.getPacketSender().sendEnterInputPrompt("Name?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
};
for (const [name, ours] of Object.entries(BOXES)) {
  test(`${name}: a window opened over it ends it and stays open`, async (t) => {
    for (const [window, [open, isUp]] of Object.entries(WINDOWS)) {
      const f = await up(t, ours), was = kept(f), menus = [];
      const listener = (event) => { if (event.player === f.player && event.groupId === MAKE_MENU) menus.push(event); };
      h.PM.createApi("BirdsAndTheWaspsTest").onCustomEvent("interface:opened", listener);
      open(f);
      h.ticks(f, 2);
      assert.deepEqual([isUp(f), h.shown(f), f.player.getDialogueManager().isActive()], [true, null, false], `${window} stays and the talk is over`);
      if (window === "a make menu") {
        assert.equal(menus.length, 1);
        const sender = f.player.getPacketSender();
        sender.closeCreationMenu();
        h.ticks(f, 2);
        assert.deepEqual([chatbox(f), sender.getChatboxOwner(), sender.hasModalInterface()], [-1, undefined, false]);
      }
      assert.equal(kept(f), was, window);
    }
  });
}
for (const via of ["closeCreationMenu", "270:15"]) {
  test(`the fifth buzzard notice opens in the same turn as ${via}`, async (t) => {
    const f = await up(t, { ...BOXES["the crate's item box"], stage: 35, vars: { 16847: 4 }, items: [[ITEM.BROWN_FEATHER, 50]] });
    const sender = f.player.getPacketSender();
    assert.equal(chatbox(f), 193);
    WINDOWS["a make menu"][0](f);
    assert.ok(sender.isSubInterfaceOpen(MAKE_MENU));
    if (via === "closeCreationMenu") sender.closeCreationMenu();
    else {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (MAKE_MENU << 16) | 15, childIndex: 1 }]);
      f.connection.processTurnPackets();
    }
    assert.ok(!sender.isSubInterfaceOpen(MAKE_MENU));
    require("../plugins/skills/hunter/Context.Hunter").xp(f.player, 34, "bird", 16879);
    assert.equal(h.shown(f)?.text, "Looks like I've caught enough. I'd best let Bea know.");
    h.tick(f);
    assert.equal(chatbox(f), 217);
    await h.continueLine(f);
    assert.deepEqual([chatbox(f), sender.getChatboxOwner(), sender.hasModalInterface()], [-1, undefined, false]);
  });
}

test("closing a creation menu frees the next fiftieth-sting notice", async (t) => {
  const f = catcher(t, { hunter: 99, items: [[ITEM.STING, 49], [ITEM.DART]] });
  await itemOption(f, ITEM.DART, "Inspect");
  assert.equal(chatbox(f), 193);
  WINDOWS["a make menu"][0](f);
  f.player.getPacketSender().closeCreationMenu();
  h.tick(f);
  assert.equal(chatbox(f), -1);
  rolls(t, () => 0.4);
  await click(f, f.swarm);
  assert.equal(h.shown(f)?.text, "Looks like I've caught enough. I'd best let Bea know.");
});

for (const [prompt, answer] of [["an amount prompt", { type: "dialogue_amount", amount: 5 }], ["a text prompt", { type: "dialogue_input", value: "foo" }]]) {
  test(`answering ${prompt} before Continue in the same turn ends the talk`, async (t) => {
    for (const name of ["'I'm sure I can help with that!'", "the crate's item box", "a dart inspected", "the crate's menu"]) {
      const ours = BOXES[name], f = await up(t, ours), was = kept(f);
      WINDOWS[prompt][0](f);
      await f.connection.dispatch([answer]);
      f.connection.processTurnPackets();
      assert.equal(f.player.getPacketSender().hasInputPrompt(), false);
      await goOn(f, ours);
      assert.deepEqual([kept(f), chatbox(f), h.shown(f)], [was, -1, null], name);
    }
  });
}

for (const [name, stage, last] of [
  ["dealer full pack", 10, "But you'll need to make some more space to carry them."],
  ["Bea full pack", 35, "You'll need a bit more space to 'elp. Got some bird snares for ya here."],
  ["Swap-darts", 55, "Actually, I'll keep them."],
]) {
  test(`${name} ends by closing only the talk's own chatbox`, async (t) => {
    const f = stage === 55 ? await up(t, BOXES["the darts traded"]) : await up(t, {
      stage, at: stage === 10 ? BESIDE_DEALER : BESIDE_BEA, open: stage === 10 ? toDealer : toBea,
      vars: { 16851: 1 }, items: Array.from({ length: 28 }, () => [1511]), shows: last,
    });
    if (stage === 55) await h.choose(f, "No.");
    assert.equal(h.shown(f).text, last);
    const sender = f.player.getPacketSender(), owner = sender.getChatboxOwner();
    const bare = t.mock.method(sender, "sendInterfaceRemoval"), scoped = t.mock.method(sender, "closeChatboxFor");
    await h.continueLine(f);
    assert.equal(bare.mock.callCount(), 0);
    assert.ok(owner && scoped.mock.calls.some(({ arguments: args }) => args[0] === owner));
    assert.equal(chatbox(f), -1);
  });
}

test("another box in a talk's place stays, and its Continue is its own", async (t) => {
  for (const [name, ours] of Object.entries(BOXES)) {
    const f = await up(t, ours), was = kept(f);
    let went = 0;
    f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.StatementDialogue(0, "Another box.")).add(new core.ActionDialogue(1, { execute() { went++; f.player.getPacketSender().sendInterfaceRemoval(); } })));
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, "Another box.", name);
    await h.continueLine(f);
    h.tick(f);
    assert.deepEqual([went, h.shown(f), kept(f)], [1, null, was], name);
  }
});

// --- Catching, left -------------------------------------------------------------------------------------

test("catching ends with its player: no net is thrown by one dead, moved, teleporting or in a forced move", async (t) => {
  for (const [how, leave] of Object.entries(WAYS_OUT)) {
    const f = catcher(t, { hunter: 99 });
    rolls(t, () => 0.5);
    await click(f, f.swarm);
    assert.equal(throws(f), 1, how);
    const was = kept(f);
    leave(f);
    h.ticks(f, 3);
    assert.deepEqual([throws(f), kept(f)], [1, was], how);
  }
});

test("catching stops behind a window, a lone box or a menu", async (t) => {
  rolls(t, () => 0.4);
  for (const [name, [open, isUp]] of Object.entries({
    ...WINDOWS,
    box: [(f) => core.StatementDialogue.send(f.player, "Another box."), (f) => chatbox(f) === 229],
    menu: [(f) => h.PM.createApi("BirdsTest").sendMultiChatboxPrompt(f.player, "Choose", "One", () => {}, "Two", () => {}), (f) => chatbox(f) === 219],
  })) {
    const f = catcher(t, { hunter: 99, items: [[ITEM.STING, 48]] });
    await click(f, f.swarm);
    const had = xp(f, Skill.HUNTER);
    open(f);
    h.ticks(f, 3);
    assert.deepEqual([isUp(f), throws(f), count(f, ITEM.STING), xp(f, Skill.HUNTER)], [true, 1, 49, had], name);
  }
});

test("a prompt opened by the sting's XP keeps the chatbox on the fiftieth or enraging catch", async (t) => {
  for (const roll of [0.4, 0]) {
    const f = catcher(t, { hunter: 99, items: [[ITEM.STING, 49]] });
    rolls(t, () => roll);
    const skills = f.player.getSkillManager(), give = skills.addExperiences.bind(skills);
    t.mock.method(skills, "addExperiences", (...args) => {
      const result = give(...args);
      WINDOWS["an amount prompt"][0](f);
      return result;
    });
    await click(f, f.swarm);
    assert.equal(count(f, ITEM.STING), 50);
    assert.ok(f.player.getPacketSender().hasInputPrompt());
    assert.equal(chatbox(f), -1);
    assert.equal(f.player.getAttribute("baw:vars")?.[16850] ?? 0, 0);
    assert.equal(boxLines(f, "The wasps become enraged with you!"), roll ? 0 : 1);
  }
});

// --- The dealer's box, kept elsewhere -------------------------------------------------------------------

const WHIP = 4151;
const graves = (f) => { const held = { player: f.player, grave: null, office: [] }; h.PM.emitCustomEvent("gravestones:state", held); return held; };
/** Ticks until `done()`, 60 at the most. */
function waitFor(f, done, what) {
  for (let i = 0; i < 60; i++) {
    if (done()) return;
    h.tick(f);
  }
  assert.fail(`${what} never came`);
}
/** A real death that leaves the box in a gravestone: the three whips are worth more, and a death keeps three. */
function dieWithBox(f) {
  for (let i = 0; i < 3; i++) f.player.getInventory().add(new core.Item(WHIP, 1), false);
  f.player.getInventory().add(new core.Item(ITEM.BEE_BOX, 1), false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player }); // not the first death, whose grave waits for Death's talk
  WAYS_OUT.dead(f);
  waitFor(f, () => !f.player.isDyingReturn(), "the respawn");
  assert.deepEqual([count(f, ITEM.BEE_BOX), graves(f).grave?.items.map((item) => item.id)], [0, [ITEM.BEE_BOX]], "in the grave");
}
const KEPT = {
  "in the bank": (f) => { f.player.getBank(0).add(new core.Item(ITEM.BEE_BOX, 1), false); },
  "in a gravestone": dieWithBox,
  "at Death's Office": (f) => {
    dieWithBox(f);
    f.player.getAttribute("gravestones:grave").duration = 1; // its 15 minutes are over
    waitFor(f, () => !graves(f).grave, "the grave's end");
    assert.deepEqual(graves(f).office.map((item) => item.id), [ITEM.BEE_BOX]);
  },
};
for (const [where, keep] of Object.entries(KEPT)) {
  test(`the dealer has no second box for a player with one ${where}`, async (t) => {
    const f = actor(t, 15, { at: BESIDE_DEALER });
    keep(f);
    f.player.moveTo(new core.Location(...BESIDE_DEALER));
    h.ticks(f, 2);
    await toDealer(f);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Thanks, but I'm already at my stinging insect quota right now.");
    await h.continueLine(f);
    assert.deepEqual([h.shown(f), count(f, ITEM.BEE_BOX)], [null, 0]);
  });
}

// --- Every way out of a scene ---------------------------------------------------------------------------

const VARROCK_TABLET = 8007, RUN_VARP = 173, RESPAWN = [3222, 3218, 0], SCENE_EXIT = [3314, 3376, 0];
const FADE_TARGET = (161 << 16) | 1;
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const widget = (f, groupId, childId) => f.connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1 }]);
/** The clicks of a player who tries to leave. */
const CLICKS = {
  "a one-tile walk": (f) => { const [x, y] = where(f); return f.connection.dispatch([{ type: "move", worldX: x + 1, worldY: y, modifierFlags: 0, run: false }]); },
  Escape: (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "the run orb": (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: RUN_VARP, value: 1 }]),
  "an emote": (f) => widget(f, 216, 2),
  "a teleport spell": (f) => widget(f, 218, 26),
  "a teleport tablet": (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(VARROCK_TABLET), itemId: VARROCK_TABLET, option: "Break" }]),
};
/** How far each scene is: from the line that starts it, before its copy opens, between two lines, on a line and on the way back. */
const PHASES = {
  "before the copy opens": async (f) => { await h.continueLine(f); },
  "between its lines": async (f, scene) => { await reach(f, scene.first); while (h.shown(f)?.text) await h.continueLine(f); },
  "on a line": async (f, scene) => { await reach(f, scene.first); },
  "on the way back": async (f, scene) => { await reach(f, scene.last); await h.continueLine(f); for (let i = 0; i < 20 && f.player.getPrivateArea(); i++) h.tick(f); },
};
const RUNES = [[563, 1], [556, 3], [554, 1]];
/** `scene` as far as `phase`, with what the clicks need in the pack. */
async function inScene(t, scene, phase) {
  const f = await atScene(t, { ...scene, items: [...scene.items, [VARROCK_TABLET, 1], ...RUNES] });
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 60);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 60, false);
  await PHASES[phase](f, scene);
  return f;
}
/** Nothing of a scene is left on the player: no copy, no lock, no black screen. */
function freed(f, what) {
  assert.ok(!f.player.getPrivateArea(), `${what}: out of the copy`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: movement`);
  assert.ok(!f.player.getPacketSender().getSubInterfaceAt(FADE_TARGET), `${what}: no fade left`);
}
for (const scene of SCENES) for (const phase of Object.keys(PHASES)) {
  const back = phase === "on the way back", onLine = phase === "on a line";
  test(`the ${scene.name} scene, ${phase}: ${onLine ? "a click ends it at the crate" : "a click does nothing"}`, async (t) => {
    for (const [how, press] of Object.entries(CLICKS)) {
      const f = await inScene(t, scene, phase), was = kept(f);
      await press(f);
      h.tick(f);
      if (onLine) {
        // A side tab is shut: neither spell nor tablet can be reached, and one sent all the same casts nothing.
        h.ticks(f, 9);
        assert.deepEqual([where(f), h.shown(f)], [SCENE_EXIT, null], how);
        freed(f, how);
        assert.equal(kept(f), was, how);
        continue;
      }
      if (back) {
        await reach(f, scene.next, 12);
        assert.deepEqual(where(f), SCENE_EXIT, how);
        h.ticks(f, 3);
        freed(f, how);
      } else await reach(f, scene.last);
      assert.equal(count(f, VARROCK_TABLET), 1, `${how}: no tablet broken`);
      assert.equal(f.player.isTeleportingReturn(), false, how);
    }
  });
  test(`the ${scene.name} scene, ${phase}: a real death ends it at the respawn, one moved away stays there`, async (t) => {
    const dead = await inScene(t, scene, phase), stage = h.stage(dead);
    h.PM.emitCustomEvent("gravestones:met-death", { player: dead.player }); // not the first death, which ends at Death's
    WAYS_OUT.dead(dead);
    waitFor(dead, () => !dead.player.isDyingReturn(), "the respawn");
    h.ticks(dead, 12);
    assert.deepEqual([where(dead), h.shown(dead), h.stage(dead)], [RESPAWN, null, stage]);
    freed(dead, "dead");
    const moved = await inScene(t, scene, phase);
    WAYS_OUT["moved away"](moved);
    h.ticks(moved, 12);
    assert.deepEqual([where(moved), h.shown(moved), h.stage(moved)], [FAR, null, stage]);
    freed(moved, "moved away");
  });
  test(`the ${scene.name} scene, ${phase}: a logout saves the player on the farm`, async (t) => {
    const f = await inScene(t, scene, phase), stage = h.stage(f);
    f.player.onLogout();
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 12);
    assert.deepEqual([where(f), h.stage(f), !!f.player.getPrivateArea()], [phase === "before the copy opens" ? BESIDE_BEA : SCENE_EXIT, stage, false]);
  });
}
test("a sting used on a feather on the way back from the killers' scene does nothing, and the player goes on (t3592-3594)", async (t) => {
  const f = await atScene(t, { ...SCENES[2], items: [[ITEM.STING, 5], [ITEM.BROWN_FEATHER, 5]] });
  await PHASES["on the way back"](f, SCENES[2]);
  const slot = (id) => f.player.getInventory().getSlotForItemId(id), was = kept(f);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slot(ITEM.STING), itemId: ITEM.STING, target: { kind: "inventory", slot: slot(ITEM.BROWN_FEATHER), id: ITEM.BROWN_FEATHER } }]);
  h.tick(f);
  assert.ok(!h.shown(f)?.text, "no box");
  await reach(f, SCENES[2].next, 12);
  assert.equal(kept(f), was);
});

const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === 12393).map(({ args }) => args[1]);
for (const scene of SCENES) {
  test(`the ${scene.name} scene sets busy until Bea resumes`, async (t) => {
    const f = await inScene(t, scene, "before the copy opens");
    assert.equal(busy(f).at(-1), 1);
    await reach(f, scene.next);
    assert.deepEqual(busy(f).slice(-2), [1, 0]);
  });
  for (const phase of ["on a line", "between its lines"]) {
    test(`the ${scene.name} scene, ${phase}: forced movement and same-tile placement release the copy`, async (t) => {
      for (const force of [true, false]) {
        const f = await inScene(t, scene, phase), p = f.player;
        assert.ok(p.getPrivateArea());
        WAYS_OUT[force ? "in a forced move" : "moved onto their own tile"](f);
        h.ticks(f, 10);
        freed(f, phase);
        assert.deepEqual(where(f), SCENE_EXIT);
        assert.equal(h.stage(f), scene.stage);
        assert.equal(chatbox(f), -1);
        await f.connection.dispatch([{ type: "move", worldX: 3314, worldY: 3377, modifierFlags: 0, run: false }]);
        h.ticks(f, 3);
        assert.deepEqual(where(f), [3314, 3377, 0]);
      }
    });
  }
  for (const phase of Object.keys(PHASES)) {
    test(`the ${scene.name} scene, ${phase}: a window ends the scene and stays open, but for a make menu that was up when they are moved out`, async (t) => {
      for (const [name, [open, isUp]] of Object.entries(WINDOWS)) {
        const f = await inScene(t, scene, phase), stage = h.stage(f);
        f.sent.length = 0;
        const start = f.player.getTeleportSerial();
        open(f);
        // Opening it can end the scene, and so move them out, at once.
        const opened = f.player.getTeleportSerial(), up = isUp(f);
        assert.equal(up || opened !== start, true, name);
        h.ticks(f, 12);
        freed(f, name);
        const stays = name !== "a make menu" || (up && f.player.getTeleportSerial() === opened);
        assert.deepEqual([isUp(f), h.shown(f), h.stage(f), fades(f)], [stays, null, stage, []], name);
        if (name === "a make menu") {
          // A closed one is off the screen too, not left up with its selection dropped.
          assert.equal(f.player.getPacketSender().isSubInterfaceOpen(MAKE_MENU), stays, name);
          f.player.getPacketSender().closeCreationMenu();
          h.ticks(f, 2);
          assert.equal(chatbox(f), -1);
        }
        if (name !== "the bank") assert.equal(f.player.getPacketSender().getVarbit(12393), 0, name);
      }
    });
  }
  for (const abort of [false, true]) {
    test(`the ${scene.name} scene after ${abort ? "abort" : "return"}: no fade on death or relocation`, async (t) => {
      for (const leave of [WAYS_OUT.dead, WAYS_OUT["moved away"]]) {
        const f = await inScene(t, scene, abort ? "on a line" : "on the way back");
        if (abort) {
          await CLICKS.Escape(f);
          waitFor(f, () => !f.player.getPrivateArea(), "exit");
        }
        f.sent.length = 0;
        h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
        leave(f);
        h.ticks(f, 12);
        assert.deepEqual(fades(f), []);
        freed(f, "exit");
      }
    });
  }
}

for (const scene of SCENES) {
  // The scene the menu ends moves them out of its copy, and a move closes a make menu (dialogue-click-close.md). The
  // stale Continue itself leaves it.
  test(`a stale ${scene.name} scene Continue leaves the creation menu open until the move out`, async (t) => {
    const f = await inScene(t, scene, "on a line");
    const group = chatbox(f), [open, isUp] = WINDOWS["a make menu"];
    assert.ok(group === 231 || group === 229);
    const serial = f.player.getTeleportSerial();
    open(f);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 }]);
    if (f.player.getTeleportSerial() === serial) assert.ok(isUp(f), "the Continue leaves it");
    h.tick(f);
    const moved = f.player.getTeleportSerial() !== serial;
    assert.deepEqual([isUp(f), f.player.getPacketSender().isSubInterfaceOpen(MAKE_MENU)], [!moved, !moved]);
    f.player.getPacketSender().closeCreationMenu();
    h.tick(f);
    assert.equal(chatbox(f), -1);
  });

  for (const holder of ["bank", "busy modal", "NORMAL", "TELE_TAB"]) {
    test(`the ${scene.name} scene leaves busy with the ${holder}`, async (t) => {
      for (const phase of Object.keys(PHASES)) {
        const f = await inScene(t, scene, phase), sender = f.player.getPacketSender();
        // The harness records only top-level calls. Include writes nested inside the bank open.
        const writes = t.mock.method(sender, "sendVarbit");
        if (holder === "bank") f.player.getBank(0).open();
        else if (holder === "busy modal") {
          sender.setBusyModal(true);
          sender.sendSubInterface(MAIN_TARGET, 84, 0);
        } else core.TeleportHandler.teleport(f.player, new core.Location(...FAR), core.TeleportType[holder], false);
        h.tick(f);
        if (holder === "bank") assert.ok(sender.isSubInterfaceOpen(BANK));
        else if (holder === "busy modal") assert.ok(sender.isBusyModal());
        else assert.ok(f.player.isTeleportingReturn());
        assert.equal(sender.getVarbit(12393), 1, phase);
        assert.ok(!writes.mock.calls.some(({ arguments: [id, value] }) => id === 12393 && value === 0), phase);
        h.ticks(f, 12);
        assert.ok(!f.player.getPrivateArea());
        if (holder === "NORMAL" || holder === "TELE_TAB") assert.deepEqual(where(f), FAR);
      }
    });
  }
}

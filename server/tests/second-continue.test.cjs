// Run after `yarn build`: node --test tests/second-continue.test.cjs
/**
 * Two Continues in one tick, as client bytes, in every talk that checks the box a Continue was clicked on. Both are queued on the
 * line that is up. The second passes the next line too if that is up at once and in the same kind of box; the other speaker's
 * line, an item box and a menu stay (rsprox.com cb49e38e67da4cf9895ab29063b09a3d t716, t1350-1354, t1857, t2058, t2061).
 *
 * Each talk is played with one Continue a tick, which gives its lines, and then with two and three.
 */
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const COINS = 995, MENU = 219, CONTINUE = { 217: 5, 231: 5, 229: 4, 193: 0, 11: 4 };
const int = (value) => (value >>> 0).toString(16).padStart(8, "0");
/** RESUME_PAUSEBUTTON, as the client writes it: the slot, then the component. */
const resume = (group, child, slot) => `3e${((slot >> 8) & 255).toString(16).padStart(2, "0")}${((slot + 128) & 255).toString(16).padStart(2, "0")}${int((group << 16) | child)}`;
const proceed = (group) => resume(group, CONTINUE[group], 0xffff);
const send = async (f, hex) => {
  await f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  f.connection.processTurnPackets();
};
const box = (f) => f.player.getPacketSender().getChatboxGroupId();

const levels = (f, ...names) => {
  for (const name of names) f.player.getSkillManager().setMaxLevels(h.core.Skill[name], 90, false).setCurrentLevel(h.core.Skill[name], 90, false);
};
const coins = (amount) => (f) => f.player.getInventory().adds(COINS, amount);

/** A player beside the NPC `id` at `at`, who has clicked its option `op`. */
const npc = (id, at, { stand = [1, 0], op = "Talk-to", before: ready, ...actor } = {}) => async (t) => {
  const [x, y, z = 0] = at, f = h.actor(t, { at: [x + stand[0], y + stand[1], z], done: [], ...actor });
  ready?.(f);
  const target = h.spawn(f, id, [x, y, z]);
  target.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  const option = target.getCurrentDefinition(f.player).getActions().indexOf(op) + 1;
  assert.ok(option > 0, op);
  await h.talk(f, target, option);
  return f;
};
const object = (id, xy, at, op, { before: ready, ...actor }) => async (t) => {
  const f = h.actor(t, { at, done: [], ...actor });
  ready?.(f);
  h.ticks(f, 3);
  await h.clickObject(f, id, xy, op);
  return f;
};

const FURNACE = () => ({ "blast-furnace": { coffer: 0, ores: { 440: 3, 444: 5, 447: 2, 449: 1, 451: 1, 453: 10 }, bars: {}, conveyor: [] } });
const PLACES = {
  "Creature Creation, a primed altar": { key: "tower_of_life", at: [3038, 4376], start: object(21893, [3034, 4361], [3033, 4362, 0], 2, { stage: 18,
    attributes: { "quest.tower_of_life.stage-scale": 1 },
    before: (f) => { f.player.setAttribute("creature-creation:swordchick", 371); f.player.setAttribute("creature-creation:swordchick-second", 2138); } }) },
  "TzHaar-Mej-Jal": { at: [2438, 5168], start: npc(2180, [2439, 5168], { stand: [-1, 0] }) },
  Dondakan: { key: "between_a_rock", at: [2824, 10168], start: npc(6262, [2824, 10168]), picks: ["Why are you firing"] },
  "the Wanderer": { key: "ictlharins_little_helper", at: [3315, 2850], start: npc(4194, [3315, 2850], { stand: [0, -1], done: ["gertrudes_cat"] }) },
  "a carpet merchant": { at: [3311, 3108], start: npc(17, [3311, 3109], { stand: [0, -1], before: coins(500) }), picks: ["Yes please.", "Pollnivneach"], gives: true },
  Jarvald: { at: [2621, 3683], start: npc(6535, [2621, 3683]) },
  Magoro: { at: [1504, 3401], start: npc(7471, [1504, 3401]) },
  "Captain Khaled": { at: [1847, 3755], start: npc(6971, [1847, 3755], { stand: [-1, 0], before: (f) => levels(f, "THIEVING") }), picks: ["Looking for any help?", "I have what it takes."], gives: true },
  Bob: { key: "a_tail_of_two_cats", at: [2919, 3557], start: npc(4113, [2920, 3557], { stand: [-1, 0], stage: 2, done: ["gertrudes_cat", "ictlharins_little_helper"],
    before: (f) => { f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(6544, 1)); h.PM.emitCustomEvent("pets:summon", { player: f.player, itemId: 7583 }); } }) },
  Elnock: { at: [2586, 4314], start: npc(5734, [2586, 4314]) },
  "Regulus Cento": { at: [3281, 3413], start: npc(12884, [3281, 3413], { done: ["children_of_the_sun"] }), picks: ["No"] },
  "Rum-dashed Ralph": { at: [3060, 2976], start: npc(15096, [3060, 2976], { done: ["pandemonium"], before: (f) => levels(f, "SAILING") }) },
  "Captain Klemfoodle, with rum": { at: [2970, 2972], start: npc(6092, [2970, 2973], { done: ["grand_tree"], items: [431], op: "Glider" }), gives: true },
  Auguste: { key: "enlightened_journey", at: [2809, 3354], start: npc(4715, [2809, 3355], { stand: [0, -1], stage: 200, items: [1511, 1511], attributes: { "account:onboarded": true }, before: (f) => levels(f, "FIREMAKING") }) },
  "Osman, after Contact!": { key: "contact", at: [3286, 3180], start: npc(6165, [3286, 3180], { stage: 130, done: ["ictlharins_little_helper", "prince_ali_rescue"], attributes: { "account:onboarded": true } }), picks: ["Sophanem"] },
  "Cap'n Izzy, no fee": { at: [2809, 3193], start: async (t) => {
    const f = h.actor(t, { at: [2809, 3192, 0], done: [] }), objectId = h.core.ObjectIdentifiers.LADDER_21;
    const { OBJECTS } = require("../plugins/minigames/brimhavenagilityarena/Shared.BrimhavenAgilityArena");
    const ladder = new h.core.GameObject(OBJECTS.ENTRANCE_LADDER ?? objectId, f.player.getLocation().clone(), 10, 0, null);
    h.PM.emitCustomEvent("ladders:climb", { player: f.player, object: ladder, objectId: ladder.getId(), clickType: 1, handled: false });
    return f;
  } },
  Murcaily: { key: "jungle_potion", at: [2815, 3083], start: npc(6430, [2815, 3083], { done: ["jungle_potion"] }) },
  "the Blast Furnace foreman": { at: [1940, 4963], start: npc(2923, [1944, 4957], { attributes: FURNACE() }), picks: ["What?", "What's the blast", "How can I help", "So what do I get", "Okay."] },
  "the Blast Furnace foreman, paid": { at: [1940, 4963], start: npc(2923, [1944, 4957], { before: coins(50000), attributes: FURNACE() }), picks: ["What?", "Can I use the furnace", "I don't have level 60.", "Okay."], gives: true, alternates: true },
  "the Blast Furnace's list of ores": { at: [1940, 4963], start: object(9098, [1942, 4963], [1943, 4961, 0], 1, { attributes: FURNACE() }) },
  "Gianne jnr.'s order": { at: [2439, 3502, 1], start: async (t) => {
    const f = h.actor(t, { at: [2439, 3501, 1], attributes: { "gnome-restaurant:tutorial-aluft": 6, "gnome-restaurant:tutorial-blurberry": 6 } });
    levels(f, "COOKING");
    h.spawn(f, h.core.NpcIdentifiers.GIANNE_JNR_, [2439, 3502, 1]);
    h.ticks(f, 2);
    const Orders = require("../plugins/minigames/gnomerestaurant/Orders.GnomeRestaurant");
    t.after(() => Orders._test.abandon({ player: f.player }));
    Orders._test.offerOrder(f.player, "easy", () => 0.3);
    return f;
  } },
};

before(async () => {
  h.key = "giant_dwarf";
  await h.setup(Object.values(PLACES).map(({ at }) => at), { definitions: true });
  h.tick = h.worldTick;
});
after(() => h.teardown());

/** The talk's lines as [group, text, whether the next one was up at once], with `clicks` Continues a tick; what was carried at its end. */
async function play(t, { key = "giant_dwarf", start, picks = [] }, clicks) {
  h.key = key;
  let seed = 7;
  const random = t.mock.method(Math, "random", () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const f = await start(t), lines = [], picked = new Set();
  for (let idle = 0; lines.length < 80 && idle < 4;) {
    const shown = h.shown(f);
    if (!shown) {
      idle++;
      h.tick(f);
      continue;
    }
    idle = 0;
    const group = box(f), line = [group, shown.text.replaceAll(f.player.getUsername(), "NAME"), false];
    lines.push(line);
    if (group !== MENU) await send(f, proceed(group).repeat(clicks));
    else {
      const options = shown.text.split("|");
      const option = picks.map((pick) => options.find((text) => text.includes(pick) && !picked.has(text))).find(Boolean) ?? options.find((text) => !picked.has(text));
      if (!option) break;
      picked.add(option);
      await send(f, resume(MENU, 1, options.indexOf(option) + 1));
    }
    line[2] = !!h.shown(f);
    h.tick(f);
  }
  h.ticks(f, 3);
  random.mock.restore();
  const location = f.player.getLocation();
  const end = { coins: f.player.getInventory().getAmount(COINS), at: [location.getX(), location.getY(), location.getZ()],
    items: f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]) };
  return { lines: lines.map(([group, text]) => `${group} ${text}`), raw: lines, end };
}

/** The lines left to see of `raw` with `clicks` Continues a tick. */
function expected(raw, clicks) {
  const seen = [];
  for (let at = 0; at < raw.length;) {
    const [group, text] = raw[at];
    seen.push(`${group} ${text}`);
    let next = at + 1;
    if (group !== MENU) {
      for (let click = 1; click < clicks && raw[next - 1][2] && raw[next]?.[0] === group; click++) next++;
    }
    at = next;
  }
  return seen;
}

for (const [name, place] of Object.entries(PLACES)) {
  test(`${name}: each further Continue in one tick passes one more line of the same speaker`, async (t) => {
    const one = await play(t, place, 1);
    if (!place.alternates) assert.notDeepEqual(expected(one.raw, 2), one.lines, "it has two lines in a row");
    for (const clicks of [2, 3]) {
      const many = await play(t, place, clicks);
      assert.deepEqual(many.lines, expected(one.raw, clicks), `${clicks} Continues`);
      if (place.gives) assert.deepEqual(many.end, one.end, `${clicks} Continues: coins, items and place`);
    }
  });
}

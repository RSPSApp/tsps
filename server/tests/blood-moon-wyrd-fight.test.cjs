// Run after `yarn build`: node --test tests/blood-moon-wyrd-fight.test.cjs
//
// The Blood Moon Rises: the Wyrd fight with the real quest plugin, Player, Npc, cache and map, in the server's order:
// tasks, then NPCs, then the player. No client ran. Live: rsprox 239/4288 ticks 27784-28016 (normal world).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const PAGE = "The Blood Moon Rises";
let api;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3541, 3257], [2972, 7455]], { definitions: true });
  api = h.PM.createApi("BloodMoonWyrdFight");
});
after(() => h.teardown());

const text = (f) => h.shown(f)?.text ?? null;
const mine = (f) => [...h.core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player);

/** One server tick: the tasks, the NPCs, then the player. The player is kept alive: only the Wyrd is watched. */
function turn(f, count = 1) {
  const { TaskManager } = h.core;
  for (let i = 0; i < count; i++) {
    TaskManager.process();
    for (const npc of mine(f)) npc.process(); // the NPC's own tick: its steps, then its area
    h.PM.emitPlayerProcess({ player: f.player });
    const process = TaskManager.process;
    TaskManager.process = () => {};
    try { h.tick(f); } finally { TaskManager.process = process; }
    f.player.setNeedsPlacement(false);
    f.player.setHitpoints(99);
    f.turns = (f.turns ?? 0) + 1;
  }
}

/** The fight, started the way the quest starts it, with every page of the Wyrd breaking free read. */
async function fight(t) {
  const f = h.actor(t, { at: [3541, 3257, 0], stage: 80, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL],
    attributes: { [`${Q}theatre-native-stage`]: 142, [`${Q}tob-challenge`]: { started: true, completed: true } } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(99);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  turn(f, 2);
  h.QuestRuntime.startTranscript(api, f.player, h.core.NpcIdentifiers.VELIAF_HURTZ, PAGE, "fighting-wyrds-talking-to-veliaf-outside-the-ruins");
  for (let i = 0; i < 300 && (h.stage(f) !== 90 || text(f)); i++) { if (text(f)) await h.continueLine(f); else turn(f); }
  assert.equal(h.stage(f), 90);
  const wyrd = mine(f).find((n) => n.getId() === h.core.NpcIdentifiers.WYRD_8);
  assert.ok(wyrd, "the Wyrd is spawned");
  const animations = [];
  const perform = wyrd.performAnimation.bind(wyrd);
  wyrd.performAnimation = (animation) => { animations.push([f.turns, animation.getId()]); return perform(animation); };
  return { f, wyrd, animations };
}

const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
/** Tiles between the player and the Wyrd's 3x3; 1 is in reach. */
const reach = (f, wyrd) => {
  const [px, py] = tile(f.player), [bx, by] = tile(wyrd);
  return Math.max(0, bx - px, px - (bx + 2), by - py, py - (by + 2));
};
const put = (f, x, y) => { f.player.moveTo(new h.core.Location(x, y, 0)); f.player.getMovementQueue().reset(); };

test("the Wyrd starts on live's tiles and walks round the block in the middle of the room to reach the player", async (t) => {
  const { f, wyrd } = await fight(t);
  // rsprox 239/4288 tick 27784: the Wyrd at (2972, 7455), the player at (2968, 7455).
  assert.deepEqual(tile(wyrd), [2972, 7455]);
  assert.deepEqual(tile(f.player), [2968, 7455]);

  // East of the block (2976-2979, 7455-7457): the Wyrd has to go round it.
  for (const [x, y] of [[2982, 7456], [2972, 7450], [2982, 7456]]) {
    put(f, x, y);
    let i = 0;
    for (; i < 40 && reach(f, wyrd) > 1; i++) { put(f, x, y); turn(f); }
    assert.ok(reach(f, wyrd) <= 1, `reaches the player at (${x}, ${y}) from (${tile(wyrd)}) in ${i} ticks`);
    turn(f, 3);
  }
});

test("the Wyrd stands for 7 ticks after its 14024 screech, then walks after the player again", async (t) => {
  const { f, wyrd, animations } = await fight(t);
  for (let i = 0; i < 80 && !animations.some(([, id]) => id === 14024); i++) turn(f);
  const screech = animations.find(([, id]) => id === 14024);
  assert.ok(screech, `14024 seen: ${animations.map(([, id]) => id)}`);
  const from = tile(wyrd).join();
  // Across the room from it: the Wyrd's first step is 7 ticks after the screech (rsprox 239/4288 ticks 27801-27808).
  const [bx] = tile(wyrd);
  const away = bx < 2975 ? [2984, 7452] : [2966, 7452];
  const steps = [];
  while (f.turns - 1 - screech[0] < 9) {
    put(f, ...away);
    turn(f);
    steps.push([f.turns - 1 - screech[0], tile(wyrd).join() !== from]); // ticks after the screech
  }
  assert.deepEqual(steps.filter(([, moved]) => moved).map(([after]) => after)[0], 7, `first step: ${JSON.stringify(steps)}`);
});

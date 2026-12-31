// Run after `yarn build`: node --test tests/porcine-of-interest-item-boxes.test.cjs
//
// The item boxes of A Porcine of Interest, as five public rsprox.com recordings on normal worlds show
// them (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BOX_ITEM = (193 << 16) | 1;
const BOX_ZOOM = 400;
const [NOT_STARTED, ATTACKED, HAS_GOGGLES, HAS_FOOT, BOUNTY_COLLECTED, COMPLETE] = [0, 4, 5, 7, 8, 9];
const HOLE = 40341, HOLE_AT = [3150, 3347], BESIDE_HOLE = [3150, 3349, 0];
const EYEWEAR = "This area is extremely dangerous without protective eyewear!";
const [SCRIBBLED_NOTE, GOGGLES, FOOT, COINS, LOGS] = [21664, 24942, 24944, 995, 1511];
const [SARAH, SPRIA] = [501, 10434];
const NOTICE_BOARD = 40307, BOARD = [3086, 3251];
const FARM = [3038, 3292, 0], BY_SARAH = [3038, 3291, 0], HOUSE = [3091, 3265, 0], BY_SPRIA = [3091, 3266, 0];
const NOTICE = "'Keen fighter sought to deal with troublesome monster. Reward offered. Speak to Sarah at the South Falador Farm for details.'";
const HANDED = "Spria hands you a pair of Reinforced Goggles.";
const SHOWN = "You pull the foot out of your backpack and show it to Sarah.";
const PAID = "Sarah hands you a heavy pouch of 5,000 coins.";
const BOUNTY = "Talk about the bounty.";

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3086, 3251], [3038, 3292], [3150, 3347]], { definitions: true });
});
after(h.teardown);

const held = (f, id) => f.player.getInventory().getAmount(id);
const boxes = (f) => f.calls.filter(({ name, args }) => /^sendItemOnInterface/.test(name) && args[0] === BOX_ITEM).map(({ args }) => args.slice(1, 3));

/** Continues lines and answers menus until `text` is on screen. */
async function until(f, text, picks = []) {
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (line?.text === text) return;
    f.calls.length = 0;
    if (line?.who === "menu") await h.choose(f, picks.shift());
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never shown: ${JSON.stringify(f.said)}`);
}

// f63dde9689ae49f994b8686b3d13c38a t6612, 657b862185944d3ca694360fa98f96e1 t311, 554f05c8cb2a47e583ba6ae4fca47675 t575
test("the notice is shown with a note", async (t) => {
  const f = h.actor(t, { stage: NOT_STARTED, at: [3086, 3250, 0], done: [] });
  await h.clickObject(f, NOTICE_BOARD, BOARD);
  await until(f, NOTICE);
  assert.deepEqual(boxes(f), [[SCRIBBLED_NOTE, BOX_ZOOM]]);
});

async function goggles(t, items = []) {
  const f = h.actor(t, { stage: ATTACKED, at: BY_SPRIA, done: [], items });
  const spria = h.spawn(f, SPRIA, HOUSE);
  await h.talk(f, spria);
  return { f, spria };
}

// f63dde9689ae49f994b8686b3d13c38a t7050, 657b862185944d3ca694360fa98f96e1 t803, 554f05c8cb2a47e583ba6ae4fca47675 t939
test("the goggles and the stage come with their box", async (t) => {
  const { f } = await goggles(t);
  await until(f, "In the case of our Sourhog, you'll be needing these.");
  assert.deepEqual([held(f, GOGGLES), h.stage(f)], [0, ATTACKED]);
  await until(f, HANDED);
  assert.deepEqual(boxes(f), [[GOGGLES, BOX_ZOOM]]);
  assert.deepEqual([held(f, GOGGLES), h.stage(f)], [1, HAS_GOGGLES]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "This eyewear will protect you from the spitting attack, allowing you to fight the monster on equal terms.");
  assert.equal(held(f, GOGGLES), 1, "one pair");
});

test("closing the box keeps the goggles, and Spria does not hand them over again", async (t) => {
  const { f, spria } = await goggles(t);
  await until(f, HANDED);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.deepEqual([held(f, GOGGLES), h.stage(f)], [1, HAS_GOGGLES]);
  await h.talk(f, spria);
  assert.equal(h.shown(f).text, "How goes it?");
  assert.equal(held(f, GOGGLES), 1);
});

test("a pack that fills up during her talk gets no goggles and no stage", async (t) => {
  const { f, spria } = await goggles(t);
  await until(f, "In the case of our Sourhog, you'll be needing these.");
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(LOGS, 1), false);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no box says they were handed over");
  assert.deepEqual([held(f, GOGGLES), h.stage(f)], [0, ATTACKED]);
  f.player.getInventory().deleteNumber(LOGS, 1);
  await h.talk(f, spria);
  await until(f, HANDED);
  assert.deepEqual([held(f, GOGGLES), h.stage(f)], [1, HAS_GOGGLES]);
});

// rsprox 3209 (normal world 367) t36691 and t44020-44118: after the quest, climbing down with the
// goggles carried but not worn shows the eyewear box, then asks; "don't ask again" sets 10587.
test("after the quest, climbing down without the goggles worn warns first", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: BESIDE_HOLE, done: [], items: [GOGGLES] });
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, EYEWEAR);
  assert.deepEqual(boxes(f), [[GOGGLES, BOX_ZOOM]]);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  await h.choose(f, "Yes, and don't ask again.");
  h.ticks(f, 10);
  assert.ok(f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === 10587 && args[1] === 1), "the stop warning is set");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3158, 9713], "down in the cave");
});

test("the blockage crossing's once-only mark does not silence the hole warning, only don't-ask-again sends 10587", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: BESIDE_HOLE, done: [], items: [GOGGLES] });
  f.player.setAttribute("quest.a_porcine_of_interest.bits", 8); // BIT_STOP_WARNING, set by the cave blockage crossing in the quest
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, EYEWEAR, "the warning still shows after the quest");
  await h.continueLine(f);
  await h.choose(f, "Yes, and don't ask again.");
  assert.ok(f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === 10587 && args[1] === 1), "don't ask again sends 10587");
  h.ticks(f, 10);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3158, 9713], "down in the cave");
});

test("a Slayer helmet worn after the quest counts as protection and climbs unwarned", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: BESIDE_HOLE, done: [], items: [] });
  f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(11864, 1)); // Slayer helmet
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f), null, "no eyewear box");
  h.ticks(f, 10);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3158, 9713], "down in the cave");
});

test("an answer given after being moved away from the hole does not climb", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: BESIDE_HOLE, done: [], items: [GOGGLES] });
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, EYEWEAR);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  f.player.moveTo(new h.core.Location(3200, 3400, 0));
  await h.choose(f, "Yes.");
  h.ticks(f, 6);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3200, 3400, 0], "still where the move left them");
});

test("answering No. to the eyewear prompt stays out, sets no stop warning, and warns again on the next click", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: BESIDE_HOLE, done: [], items: [GOGGLES] });
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, EYEWEAR);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  await h.choose(f, "No.");
  h.ticks(f, 6);
  const at = f.player.getLocation();
  assert.deepEqual([at.getZ(), at.getX() === 3158 && at.getY() === 9713], [0, false], "still on the surface beside the hole");
  assert.ok(!f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === 10587 && args[1] === 1), "the stop warning is not set");
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, EYEWEAR, "the warning shows again");
});

// f63dde9689ae49f994b8686b3d13c38a t7334, t7355; 657b862185944d3ca694360fa98f96e1 t1064, t1089; 554f05c8cb2a47e583ba6ae4fca47675 t1343, t1348
test("Sarah is shown the foot, and hands over the coins with their box", async (t) => {
  const f = h.actor(t, { stage: HAS_FOOT, at: BY_SARAH, done: [], items: [FOOT] });
  await h.talk(f, h.spawn(f, SARAH, FARM));
  await until(f, SHOWN, [BOUNTY]);
  assert.deepEqual(boxes(f), [[FOOT, BOX_ZOOM]]);
  assert.deepEqual([held(f, FOOT), held(f, COINS)], [1, 0]);
  await until(f, PAID);
  assert.deepEqual(boxes(f), [[COINS, BOX_ZOOM]]);
  assert.deepEqual([held(f, FOOT), held(f, COINS), h.stage(f)], [0, 5000, BOUNTY_COLLECTED]);
});

// The cave asks for the goggles until the bounty is paid, so a lost pair is replaced until then.
for (const stage of [6, HAS_FOOT]) {
  test(`goggles lost at stage ${stage} are replaced by Spria`, async (t) => {
    const f = h.actor(t, { stage, at: BY_SPRIA, done: [] });
    await h.talk(f, h.spawn(f, SPRIA, HOUSE));
    for (let i = 0; i < 40 && !held(f, GOGGLES); i++) {
      const line = h.shown(f);
      if (line?.who === "menu") await h.choose(f, "Can I have another pair of Reinforced Goggles?");
      else if (line) await h.continueLine(f);
      else h.tick(f);
    }
    assert.equal(held(f, GOGGLES), 1);
    assert.equal(h.stage(f), stage);
  });
}

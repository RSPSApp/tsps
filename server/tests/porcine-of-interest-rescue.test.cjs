// Run after `yarn build`: node --test tests/porcine-of-interest-rescue.test.cjs
//
// The Pig Thing's attack and Spria's rescue, as five public rsprox.com recordings on normal worlds show them
// (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [FOUND_CAVE, ATTACKED] = [3, 4];
const SKELETON = 40350, SKELETON_AT = [3163, 9676], BESIDE = [3165, 9676, 0];
const [PIG_THING, SPRIA] = [10437, 10433];
const NOTE_GROUP = 222, SNORT_SOUND = 694, HOUSE = [3095, 3267, 0];
const [ACID, HURT, CLIMB] = [8770, 836, 840];
const GNOME_GOGGLES = 9472, RUNE_KITESHIELD = 1201;
let core;

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([BESIDE, [3163, 9699], HOUSE], { definitions: true });
  core = h.core;
});
after(h.teardown);

const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const actors = (f, id) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);

/** One tick, the scene's actors included, with what they and the player do recorded. */
function tick(f) {
  h.tick(f);
  for (const id of [PIG_THING, SPRIA]) for (const npc of actors(f, id)) {
    if (!f.watched.has(npc)) {
      f.watched.add(npc);
      watch(f, npc, id);
    }
    npc.getMovementQueue().process();
  }
}

function watch(f, mobile, who) {
  const chat = mobile.forceChat.bind(mobile), pose = mobile.performAnimation.bind(mobile), face = mobile.setPositionToFace.bind(mobile);
  mobile.forceChat = (text) => { f.log.push([f.tick, who, "says", text]); return chat(text); };
  mobile.performAnimation = (a) => { f.log.push([f.tick, who, "plays", a.getId(), a.getDelay()]); return pose(a); };
  mobile.setPositionToFace = (to, ...rest) => { if (to) f.log.push([f.tick, who, "faces", to.getX(), to.getY()]); return face(to, ...rest); };
  if (!mobile.exactMove) return;
  const slide = mobile.exactMove.bind(mobile);
  mobile.exactMove = (to, options) => {
    const from = at(mobile);
    const result = slide(to, options), move = mobile.getExactMove();
    f.log.push([f.tick, who, "slides", from, at(mobile), move.startCycles, move.endCycles, move.angle]);
    return result;
  };
}

const did = (f, who, what) => f.log.filter((entry) => entry[1] === who && entry[2] === what).map(([when, , , ...rest]) => [when, ...rest]);

async function until(f, done, ticks = 80) {
  for (let i = 0; i < ticks && !done(); i++) tick(f);
  assert.ok(done(), `in time; at ${h.shown(f)?.text}`);
}

const shows = (f, words) => h.shown(f)?.text.startsWith(words) === true;
const resume = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }]);
};

/** From the skeleton to the continue of "Uhh... Nice piggy?"; returns the tick of that continue. */
async function attacked(t, equip = []) {
  const f = h.actor(t, { stage: FOUND_CAVE, at: BESIDE, done: [] });
  f.log = []; f.watched = new Set();
  for (const [slot, id] of equip) f.player.getEquipment().setItem(slot, new core.Item(id, 1));
  watch(f, f.player, "player");
  for (let i = 0; i < 10 && f.player.busy(); i++) tick(f);
  await f.connection.dispatch([{ type: "object_option", id: SKELETON, x: SKELETON_AT[0], y: SKELETON_AT[1], clickType: 1 }]);
  await until(f, () => shows(f, "The skeleton seems fresh"));
  await resume(f);
  await until(f, () => shows(f, "There's also a scrawled note"));
  await resume(f);
  await until(f, () => f.player.getInterfaceId() === NOTE_GROUP);
  await f.connection.dispatch([{ type: "interface_close" }]);
  await until(f, () => shows(f, "Well, that's not exactly reassuring."));
  await resume(f);
  await until(f, () => shows(f, "Uhh... Nice piggy?"));
  await resume(f);
  await until(f, () => did(f, PIG_THING, "plays").some(([, id]) => id === ACID), 3);
  return { f, T: did(f, PIG_THING, "plays").find(([, id]) => id === ACID)[0] };
}

// Counted from the acid's own tick: f63dde9689ae49f994b8686b3d13c38a t6900, 554f05c8cb2a47e583ba6ae4fca47675 t830,
// 657b862185944d3ca694360fa98f96e1 t637, 1c2f1fe142bd49ffa18ac4313701507b t5291; c5626bac1a624b5ba2c357712bce254c t5814
test("the cries over the heads, on their recorded ticks", async (t) => {
  const { f, T } = await attacked(t);
  await until(f, () => shows(f, "..."));
  assert.deepEqual(did(f, "player", "says"), [[T + 4, "Argh! My eyes!"]]);
  assert.ok(did(f, "player", "plays").some(([when, id]) => when === T + 4 && id === HURT));
  assert.deepEqual(did(f, PIG_THING, "says"), [[T + 32, "*Sniff* *Sniff*"], [T + 44, "*Snort*"]]);
  assert.ok(did(f, PIG_THING, "faces").some(([when, x, y]) => when === T + 43 && x === 3163 && y === 9699));
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === SNORT_SOUND).map(({ tick: when }) => when), [T + 44]);
});

// The transcript's own condition (wiki page "A Porcine of Interest"); no public recording wears them.
test("gnome goggles do nothing, and the player says so", async (t) => {
  const { f, T } = await attacked(t, [[core.Equipment.HEAD_SLOT, GNOME_GOGGLES]]);
  for (let i = 0; i < 6; i++) tick(f);
  assert.deepEqual(did(f, "player", "says"), [[T + 4, "Argh! My eyes! The goggles do nothing!"]]);
});

// The five recordings flinch with 1156, 4177, 420, 424 and 424, all delayed 66 cycles.
test("the player flinches with their own block sequence", async (t) => {
  const seen = [];
  for (const equip of [[], [[core.Equipment.SHIELD_SLOT, RUNE_KITESHIELD]]]) {
    const { f, T } = await attacked(t, equip);
    const flinch = did(f, "player", "plays").find(([when, , delay]) => when === T && delay === 66);
    assert.equal(flinch?.[1], f.player.getBlockAnim());
    seen.push(flinch[1]);
  }
  assert.notEqual(seen[0], seen[1], "two kinds of gear, two sequences");
});

// f63dde96 t6965, 554f05c8 t895, 657b8621 t703, 1c2f1fe1 t5358, c5626bac t5880
test("Spria slides over the blockage, and the rescue still ends in Spria's house", async (t) => {
  const { f } = await attacked(t);
  await until(f, () => shows(f, "..."));
  await resume(f);
  await until(f, () => shows(f, "Well then, what do we have here?"));
  const slides = did(f, SPRIA, "slides");
  assert.deepEqual(slides.map(([, ...rest]) => rest), [[[3157, 9705, 0], [3157, 9703, 0], 30, 100, 0]]);
  assert.deepEqual(did(f, SPRIA, "plays").filter(([, id]) => id === CLIMB), [[slides[0][0], CLIMB, 30]]);
  for (const words of ["Still breathing", "Seems I came", "We'd better get you", "W-what happened?"]) {
    await resume(f);
    await until(f, () => shows(f, words));
  }
  assert.deepEqual([at(f.player), h.stage(f)], [HOUSE, ATTACKED]);
});

test("a logout in the scene says nothing more and leaves no actor", async (t) => {
  const { f } = await attacked(t);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 50; i++) tick(f);
  assert.deepEqual([did(f, "player", "says"), did(f, PIG_THING, "says"), h.stage(f)], [[], [], FOUND_CAVE]);
});

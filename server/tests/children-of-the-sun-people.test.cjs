// Run after `yarn build`: node --test tests/children-of-the-sun-people.test.cjs
//
// Who stands where during Children of the Sun: public recordings, listed in docs/quests/children-of-the-sun/README.md, and the
// cache's own transforms on the quest's varbit. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const SQUARE = [3224, 3426, 0], ROOF = [3203, 3474, 2];
const STAGE_VARBIT = 9632;
// The cache's NPCs for the square's Alina, Noah and Tobyn, and the roof's Tobyn, Itzla and bandit.
const PLACES = {
  6770: [3225, 3426, 0], 6772: [3224, 3427, 0], 6780: [3211, 3437, 0],
  6781: [3202, 3473, 2], 6782: [3204, 3473, 2], 6791: [3201, 3470, 2],
};
let core, N, CacheDefinitions;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([SQUARE, ROOF, [3259, 3398]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
  ({ CacheDefinitions } = require("../dist/game/cache/CacheDefinitions"));
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);
const at = (npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()];

/** Logs in at `stage` with the save's stage already set. */
function login(t, stage, where = SQUARE) {
  const f = h.actor(t, { stage, at: where, done: [], attributes: { "children-of-the-sun:schema": 2 } });
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}

test("each stage has the people the cache shows at it, where the recordings have them", (t) => {
  for (const stage of [0, 2, 4, 8, 10, 12, 14, 16, 20, 22, 24]) {
    const f = login(t, stage);
    const people = own(f);
    for (const [base, tile] of Object.entries(PLACES)) {
      const definition = CacheDefinitions.getNpc(Number(base));
      assert.equal(definition.transformVarbit, STAGE_VARBIT);
      const { transforms } = definition;
      const shown = stage < transforms.length - 1 ? transforms[stage] : transforms.at(-1);
      const here = people.filter((npc) => at(npc).join() === tile.join()).map((npc) => npc.getId());
      assert.deepEqual(here, shown === -1 ? [] : [shown], `stage ${stage}, npc ${base}`);
    }
  }
});

// The ten guards by the cache's NPC, with the south-west and north-east tile each was seen on in the five recordings
// (fd0123f7 t431-600 and the same part of the others).
const GUARDS = {
  6923: [3208, 3422, 3208, 3422], 6924: [3220, 3428, 3224, 3432], 6925: [3242, 3427, 3246, 3431], 7083: [3237, 3427, 3237, 3427],
  7084: [3225, 3424, 3229, 3428], 7085: [3216, 3423, 3220, 3427], 7086: [3230, 3428, 3234, 3432], 7087: [3205, 3430, 3209, 3434],
  7217: [3237, 3431, 3241, 3435], 7218: [3215, 3431, 3219, 3435],
};

test("each guard keeps to the tiles the recordings have him on, and the two who stand still face east and north", (t) => {
  const f = login(t, 12);
  for (const [base, [west, south, east, north]] of Object.entries(GUARDS)) {
    const [, markable] = CacheDefinitions.getNpc(Number(base)).transforms;
    const npc = own(f).find((one) => one.getId() === markable);
    const radius = npc.getMovementCoordinator().getRadius(), [x, y] = at(npc);
    assert.deepEqual([x - radius, y - radius, x + radius, y + radius], [west, south, east, north], `npc ${base}`);
    assert.equal(core.RegionManager.blocked(npc.getLocation(), null), false, `npc ${base}`);
  }
  const face = (id) => own(f).find((npc) => npc.getId() === id).getFace().getDirection().getId();
  assert.deepEqual([face(N.GUARD_187), face(N.GUARD_196)], [4, 1]);
});

test("a failed tail keeps Tobyn in the square, and he sends the player along", async (t) => {
  const f = login(t, 2);
  assert.equal(own(f).some((npc) => npc.getId() === N.SERGEANT_TOBYN), false);
  f.player.setAttribute("quest.children_of_the_sun.tail-fail", 2);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const tobyn = own(f).find((npc) => npc.getId() === N.SERGEANT_TOBYN);
  f.player.moveTo(new core.Location(3211, 3436, 0));
  assert.deepEqual(await h.converse(f, () => h.talk(f, tobyn)), ["Sergeant Tobyn: Move along, citizen."]);
});

test("after the quest Tobyn is on the roof with his own talk", async (t) => {
  const f = login(t, 24, ROOF);
  const tobyn = own(f).find((npc) => npc.getId() === N.SERGEANT_TOBYN);
  const said = await h.converse(f, () => h.talk(f, tobyn));
  assert.equal(said[0], "Sergeant Tobyn: Good to see you, adventurer. Hope everything is going well for you out there.");
  assert.equal(h.stage(f), 24);
});

test("to one who has been to Varlamore Tobyn only says he is glad (rsprox.net 3220 t11691-11695)", async (t) => {
  const f = login(t, 24, ROOF);
  f.player.getPacketSender().sendVarbit(9650, 1); // varlamore_visited
  const heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads.push(animation); return animate(uid, animation); };
  const tobyn = own(f).find((npc) => npc.getId() === N.SERGEANT_TOBYN);
  assert.deepEqual(await h.converse(f, () => h.talk(f, tobyn)), [
    "Sergeant Tobyn: Good to see you, adventurer. Hope everything is going well for you out there.",
    "PLAYER: Not bad, thanks.", "Sergeant Tobyn: Glad to hear it.",
  ]);
  assert.deepEqual(heads, [568, 567, 567]);
});

test("the delegation is met by King Roald's party, and Tobyn comes for the bag guard's scene only", async (t) => {
  const f = login(t, 2);
  const alina = own(f).find((npc) => npc.getId() === N.ALINA);
  await h.talk(f, alina);
  while (h.shown(f)?.who !== "menu") await h.continueLine(f);
  await h.choose(f, "When will this delegation arrive?");
  const party = () => own(f).filter((npc) => at(npc)[0] === 3217).map((npc) => [npc.getId(), ...at(npc)].join()).sort();
  const expected = [[N.GUARD_216, 3217, 3428, 0], [N.AEONISIG_RAISPHER_4, 3217, 3429, 0], [N.KING_ROALD_8, 3217, 3430, 0], [N.GUARD_207, 3217, 3431, 0]].map(String).sort();
  const tobyns = () => own(f).filter((npc) => at(npc).join() === "3211,3437,0").map((npc) => npc.getId());
  let seen = false, guardScene = false;
  for (let i = 0; i < 200 && h.stage(f) < 6; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith("There they are")) { seen = true; assert.deepEqual(party(), expected); assert.deepEqual(tobyns(), []); }
    if (line?.text === "What are you doing with that bag?") { guardScene = true; assert.deepEqual(tobyns(), [N.SERGEANT_TOBYN_2]); }
    if (line && line.text !== "") await h.continueLine(f); else h.tick(f);
  }
  assert.ok(seen && guardScene);
  h.ticks(f, 5);
  assert.deepEqual(party(), []);
  assert.deepEqual(tobyns(), [N.SERGEANT_TOBYN]);
});

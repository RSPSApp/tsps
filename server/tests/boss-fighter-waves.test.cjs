// Run after `yarn build`: node --test tests/boss-fighter-waves.test.cjs
//
// The rules the boss_fighter plays waves of mixed monsters by (Waves.BotScripts), over plain data. The Fight Cave itself, all 63
// waves, is in boss-fighter-bosses.test.cjs; here is the trip after it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossScenario } = require("./helpers/seeded-fights.cjs");
const { worst, pick, stepBack, waitOf } = require("../plugins/bots/bot-scripts/boss-fighter/Waves.BotScripts");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");

const { horde, animations } = DataServer.bossFight("TzTok-Jad");
const KIH = 3116, XIL = 3121, MEJKOT = 3123, ZEK = 3125, JAD = 3127, HURKOT = 3128;
let index = 0;
const foe = (id, tiles, rest = {}) => ({ npc: { id, index: ++index }, monster: horde.monsters[id], tiles, onMe: true, sees: true, waits: 0, hits: { [KIH]: 4, [XIL]: 13, [MEJKOT]: 25, [ZEK]: 52, [HURKOT]: 14, [JAD]: 97 }[id], ...rest });

test("it prays against the hardest hitter that can reach it", () => {
  assert.equal(worst([]), null);
  assert.equal(worst([foe(XIL, 10), foe(ZEK, 12)]), "magic");
  assert.equal(worst([foe(XIL, 10), foe(ZEK, 12, { sees: false })]), "ranged", "a rock hides the mage");
  assert.equal(worst([foe(MEJKOT, 9), foe(XIL, 10)]), "ranged", "what has to come close is still on its way");
  assert.equal(worst([foe(ZEK, 1)]), "melee", "beside it the mage bites");
  assert.equal(worst([foe(XIL, 10, { onMe: false })]), null);
});

test("a player who flicks goes by whose turn is next, and takes the hardest when two strike at once", () => {
  const foes = (mage, melee) => [foe(ZEK, 12, { waits: mage }), foe(MEJKOT, 1, { waits: melee })];
  assert.equal(worst(foes(2, 0), true), "melee");
  assert.equal(worst(foes(0, 3), true), "magic");
  assert.equal(worst(foes(0, 0), true), "magic");
  assert.equal(worst(foes(2, 0), false), "magic", "one who does not flick keeps the hardest up");
});

test("between Jad's blows one who flicks is free to pray against his healers", () => {
  const foes = [foe(JAD, 8), foe(HURKOT, 1)];
  assert.equal(worst(foes, true), "melee", "what he does from afar his wind-up tells");
  assert.equal(worst(foes, false), "magic");
  assert.equal(worst([foe(JAD, 1), foe(HURKOT, 1)], true), "melee");
});

test("a monster's turn is counted from the last blow it was seen to strike, not from a flinch", () => {
  const visit = {};
  const zek = (animation, animationTick) => ({ index: 7, animation, animationTick });
  const monster = horde.monsters[ZEK];
  assert.equal(waitOf(visit, zek(-1, 0), monster, 100), 0, "it may strike at any time");
  assert.equal(waitOf(visit, zek(monster.blows[1], 100), monster, 100), 3);
  assert.equal(waitOf(visit, zek(2645, 102), monster, 102), 1, "the flinch changes nothing");
  assert.equal(waitOf(visit, zek(2645, 102), monster, 103), 0);
});

test("it kills them in their order, stays on one, and draws each healer off Jad once", () => {
  const xil = foe(XIL, 9), far = foe(KIH, 20);
  assert.equal(pick([xil, far], null), far);
  const [near, begun] = [foe(ZEK, 3), foe(ZEK, 12)];
  assert.equal(pick([near, begun], begun.npc.index), begun);
  const jad = foe(JAD, 8), healing = foe(HURKOT, 8, { onMe: false }), drawn = foe(HURKOT, 1);
  assert.equal(pick([jad, healing, drawn], null), healing);
  assert.equal(pick([jad, drawn], null), jad, "the one on the player heals him no more");
});

test("it steps off a mage that would bite, onto a free tile", () => {
  const at = { x: 10, y: 10, z: 0 };
  const zek = foe(ZEK, 1); Object.assign(zek.npc, { x: 11, y: 8, size: 5 });
  const to = stepBack([zek], at, ({ x, y }) => x === 8 && y !== 12);
  assert.ok(to.x < 9 || to.y > 13 || to.x === 9, JSON.stringify(to));
  assert.ok(!(to.x === 8 && to.y !== 12), "not into the rock");
  assert.equal(stepBack([foe(MEJKOT, 1)], at, () => false), null, "what only fights up close is not run from");
});

test("the turn that decides the cave: his wind-ups are watched for", () => {
  assert.deepEqual(Object.values(animations).map(({ style, watched }) => [style, watched]).sort(), [["magic", true], ["ranged", true]]);
});

test("one challenge of TzHaar-Ket-Rak after another, each the hardest it may enter, up to six Jads at once", async (t) => {
  const params = { boss: "jaltok-jad", skill: "expert", kills: 6 };
  const s = await bossScenario(t, { at: [2544, 5111], seed: 1, params, passes: [[2545, 5110]], respawns: false });
  let most = 0;
  let rewarded = 0;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 12000,
    until: ({ client: { read } }) => {
      most = Math.max(most, read.getNearbyNpcs({ radius: 64 }).filter(({ name }) => name === "JalTok-Jad").length);
      rewarded = Math.max(rewarded, read.countInventoryItems(/^tokkul$/i));
      return false;
    },
  });
  s.clear();
  assert.equal(run.status, "finished", run.logs.join("\n"));
  assert.equal(most, 6);
  assert.ok(rewarded > 0, "it was paid in TokKul");
  for (let n = 1; n <= 6; n++) assert.ok(s.player.getAttribute(`tzhaar-ket-rak:challenge-${n}-completions`) >= 1, `challenge ${n}`);
});

/** Into the Fight Caves, and on until it is back in them after its first cape. */
async function caveTrip(t, seed) {
  const s = await bossScenario(t, { at: [2440, 5170], seed, params: { boss: "tztok-jad", skill: "expert", kills: 2 }, respawns: false });
  const { read } = s.sdk.client;
  let banked = false;
  const sharks = () => read.getInventory().filter(({ name }) => name === "Shark").length;
  const capes = () => read.getInventory().filter(({ name }) => name === "Fire cape").length;
  let earned = 0;
  const run = await s.runScript("boss_fighter", { boss: "tztok-jad", skill: "expert", kills: 2 }, {
    maxTicks: 7000,
    until: () => {
      // It comes out with six sharks left, which is no trip for another 63 waves.
      if (!banked && read.getPlayer().y < 5120) for (let have = sharks(); have < 6; have++) s.player.getInventory().add(new s.core.Item(385, 1));
      earned = Math.max(earned, capes());
      if (read.isBankOpen()) banked = true;
      const me = read.getPlayer();
      return earned > 0 && me.y < 5120 && read.getChat({ limit: 5 }).some(({ text }) => text.includes("Wave: 1<"));
    },
  });
  s.clear();
  return { run, read, earned, banked };
}

test("after the cape it packs again at the bank outside and goes back in", async (t) => {
  // The caves may still kill it (how often is boss-fighter-bosses' to say): what comes after the cape is asked of the first run that earns it.
  let trip = null;
  for (let seed = 1; seed <= 3 && !(trip?.earned > 0); seed++) trip = await caveTrip(t, seed);
  const { run, read, earned, banked } = trip;
  assert.equal(earned, 1, run.logs.join("\n"));
  assert.ok(run.logs.includes("Kill 1: TzTok-Jad"), run.logs.join("\n"));
  assert.ok(banked, "it went back in without a visit to the bank");
  assert.ok(sharks() >= 15, "the whole trip packed again");
});

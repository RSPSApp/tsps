// Run after `yarn build`: node --test tests/troll-stronghold-scroll.test.cjs
//
// Troll Stronghold's reward as live sends it, on every public recording of the quest: rsprox.com
// ddea51bff7a64971af5b0ad9cd810bb4 t1282, eccb0e8991794333b2b680e655c7bfc1 t1504, 13e499ba511e42998cd4ae7c54da083c t8286
// and 6246aaf50a0b49e09046af97d38ae021 t22975. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DUNSTAN_TILE = [2918, 3572, 0];
const SCROLL = 153;
const MODEL = (SCROLL << 16) | 5;
const FIRST_LINE = 9;
const REWARD_LINE = "I have very little to offer you in way of thanks, but perhaps you will accept this family heirloom. It was found by my great-great-grandfather, but we still don't have any idea what it does.";
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([DUNSTAN_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

test("Dunstan's heirloom: the jingle, the scroll's talisman and its three lines", async (t) => {
  const f = h.actor(t, { stage: 45, at: [2919, 3572, 0], done: ["death_plateau"] });
  const sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  await h.talk(f, h.spawn(f, core.NpcIdentifiers.DUNSTAN, DUNSTAN_TILE));
  for (let i = 0; i < 10 && h.shown(f)?.text !== REWARD_LINE; i++) await h.continueLine(f);
  assert.equal(h.shown(f).text, REWARD_LINE);
  assert.equal(h.quest().isComplete(f.player), false, "not before the line is continued");
  assert.deepEqual(sent, []);
  await h.continueLine(f);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LAW_TALISMAN), 1);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle"), [["sendJingle", 152, 6325]]);
  assert.deepEqual(sent.filter(([name, uid]) => name === "sendInterfacePosition" && uid === MODEL).map(([, , ...at]) => at), [[78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL)
    .map(({ args }) => args.slice(1)), [[core.ItemIdentifiers.LAW_TALISMAN, 400]]);
  const lines = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === SCROLL
    && (args[1] & 0xffff) >= FIRST_LINE && (args[1] & 0xffff) < FIRST_LINE + 7).map(({ args }) => args[0]);
  assert.deepEqual(lines, ["1 Quest Point", "2,000 Agility XP", "A Law Talisman", "", "", "", ""]);
});

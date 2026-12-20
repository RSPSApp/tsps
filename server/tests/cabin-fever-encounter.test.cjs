// From server/: node --test tests/cabin-fever-encounter.test.cjs (after yarn build).
// Cabin Fever's encounter at sea (issue #7145) against recording 930052 (rev 242.1, ticks 601-765):
// a real Player talks to Bill Teach on the Adventurous at Port Phasmatys with native packets,
// picks "Let's go Cap'n!" and the cutscene plays in a copy of the ship's hold, on the capture's
// timeline, before the player is left in the real hold for the cannon.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BILL_PORT_SHIP = 4013;
const BILL_CUTSCENE = 4012;
const HULL = 11250, LEAK = 11317, HOLE = 11222;
const EXPLOSION = 547;

before(async () => {
  h.key = "cabin_fever";
  await h.setup([[3713, 3497], [1816, 4830]]);
});
after(() => h.teardown());

const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
/** The last chat line sent (a held line is an ActionDialogue, so h.shown cannot read it). */
const lastLine = (f) => {
  const strings = f.calls.filter((c) => c.name === "sendString" && typeof c.args[0] === "string" && c.args[0].length > 1
    && c.args[0] !== "Click here to continue");
  return String(strings.at(-1)?.args[0] ?? "").replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
};
const sceneNpcs = (p) => [...h.core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === p);

/** Talks to Bill on the port ship and continues to "Let's go Cap'n!"; returns at the continue (live 602). */
async function setSail(t) {
  const f = h.actor(t, { stage: 1, at: [3713, 3498, 1], done: [] });
  const bill = h.spawn(f, BILL_PORT_SHIP, [3713, 3497, 1]);
  await h.talk(f, bill);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.who === "menu" && line.text.includes("Let's go Cap'n!")) break;
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
  await h.choose(f, "Let's go Cap'n!");
  assert.deepEqual(h.shown(f), { who: "PLAYER", text: "Let's go Cap'n!", npcId: undefined }, "601");
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "602: the chat closes");
  return f;
}

test("Let's go Cap'n! plays the encounter at sea in a copy of the hold, as live does", async (t) => {
  const f = await setSail(t);
  const { player: p } = f;
  const start = f.tick; // live 602
  const at = (live) => { while (f.tick - start < live - 602) h.tick(f); };
  const graphics = [];
  const sender = p.getPacketSender();
  const sendGraphic = sender.sendGraphic.bind(sender);
  t.mock.method(sender, "sendGraphic", (graphic, location) => {
    graphics.push({ tick: f.tick - start + 602, id: graphic.getId?.() ?? graphic.id, at: xyz(location) });
    return sendGraphic(graphic, location);
  });

  at(607);
  const area = p.getArea();
  assert.ok(area instanceof h.core.TemplatedInstanceArea, "607: the hold's copy");
  assert.deepEqual(xyz(area.toSource(p.getLocation())), [1815, 4833, 0]);
  assert.equal(sender.getVarbit(542), 1, "cutscene_status");
  assert.equal(h.stage(f), 3, "varp 655 is 30 by then");
  assert.equal(sender.getVarbit(1741), 1, "fever_cannon: the cannon is out");

  at(610);
  const bill = sceneNpcs(p).find((npc) => npc.getId() === BILL_CUTSCENE);
  assert.ok(bill, "610: the cutscene Bill");
  assert.deepEqual(xyz(area.toSource(bill.getLocation())), [1815, 4831, 0]);
  const locsAt = (x, y) => h.core.ObjectManager.objectsAt(area.sourceTile(x, y, 0)).map((o) => o.getId());
  for (const y of [4830, 4832, 4834]) assert.ok(locsAt(1816, y).includes(HULL), `hull on 1816,${y}`);
  const said = [];
  t.mock.method(bill, "forceChat", (text) => { said.push(text); return bill; });

  at(617);
  assert.equal(lastLine(f), "Well, it looks like they've found us Cap'n.", "617");
  // Held: a native continue changes nothing.
  await h.continueLine(f);
  assert.equal(lastLine(f), "Well, it looks like they've found us Cap'n.", "held, no continue");
  at(623);
  assert.ok(locsAt(1816, 4832).includes(LEAK), "623: the first shot holes the hull");
  assert.ok(graphics.some((g) => g.tick === 623 && g.id === EXPLOSION), "623: the explosion");
  at(626);
  assert.match(lastLine(f), /^Ye don't say (lad|lass)\.$/, "626");
  at(641);
  assert.deepEqual(said.slice(1), ["Well, without anyone else", "te help ye'll have te do",
    "some hard work if we don't", "want to end up walkin'", "home on the sea bed."], "629-641: overhead in five parts");
  at(722);
  assert.ok(locsAt(1816, 4834).includes(LEAK), "717: the third shot");
  assert.ok(locsAt(1816, 4832).includes(HOLE), "722: the hole");
  at(747);
  assert.equal(lastLine(f), "I'll be on deck if ye need me.", "747");

  at(758);
  assert.equal(p.getArea() instanceof h.core.TemplatedInstanceArea, false, "758: the real map");
  assert.deepEqual(xyz(p.getLocation()), [1815, 4833, 0], "in the real hold");
  assert.equal(sceneNpcs(p).length, 0);
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, "held behind the fade");
  at(762);
  assert.equal(sender.getVarbit(542), 0, "762: the cutscene ends");
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(h.shown(f), { who: "PLAYER", text: "Now to take care of that cannon!", npcId: undefined });
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "765: clicked away");
});

test("a logout during the encounter comes back in the hold, on the cannon objective", async (t) => {
  const f = await setSail(t);
  h.ticks(f, 40);
  assert.ok(f.player.getArea() instanceof h.core.TemplatedInstanceArea);
  f.player.requestLogout();
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false, "logged out");
  assert.deepEqual(xyz(f.player.getLocation()), [1815, 4833, 0], "saved on the scene's exit");
  assert.equal(h.stage(f), 3);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene_status cleared");
});

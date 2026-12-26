// Run after `yarn build`: node --test tests/meat-and-greet-scenes.test.cjs
// Every way out of Meat and Greet's scenes: the crawls, the den, the advert, the minotaur's fight and the way back from it. Whatever takes
// the player away, the scene ends with them, they are free, the picture is back and nothing pulls them in again. Ours: no public
// recording shows a player leave one of them any other way than its own.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const m = require("./helpers/meat-and-greet.cjs");
const { h, rows, MINOTAUR, ALPHA } = m;

const LELIA = 13806, KEBAB = 29899, TABLET = 8007, RUNES = [556, 557, 554, 563];
const MINIMAP = 6719, CUTSCENE = 542, FADE_UID = (161 << 16) | 1;
const LUMBRIDGE = [3222, 3218, 0], IN_LOBBY = [1820, 9485, 0];
let varrock;

before(async () => {
  await m.setup();
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === "Varrock Teleport") varrock = child;
});
after(h.teardown);

const send = async (f, ...packets) => { await f.connection.dispatch(packets); f.connection.processTurnPackets(); };
const widget = (groupId, childId, extra = {}) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const cast = () => widget(218, varrock, { option: "Cast" });
const tablet = (f) => ({ type: "inventory_action", itemId: TABLET, slot: slotOf(f, TABLET), widgetId: 149 << 16, option: "Break" });
const action = (f, stepId) => h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: LELIA, stepId });

function pack(f) {
  for (const id of [...RUNES, TABLET]) f.player.getInventory().add(new h.core.Item(id, id === TABLET ? 1 : 100), false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player }); // so a first death goes to Lumbridge, not to Death's Office
  return f;
}
/** Each scene: into it (then `ticks` on), and the stage it leaves the player at. */
const SCENES = {
  "crawling in": { ticks: [0, 1, 2, 3], stage: 4, held: true, open: (t) => m.enterDen(t) },
  "the den's fight": { ticks: [16], stage: 4, open: (t) => m.enterDen(t) },
  "crawling out": {
    ticks: [0, 1, 2, 3], stage: 4, held: true,
    async open(t) {
      const f = await m.enterDen(t);
      m.tick(f, 6);
      await m.click(f, m.DEN_EXIT, 2);
      const crawls = () => rows(f, "performAnimation", (id, { who }) => who === "player" && id === 11580).length;
      m.until(f, () => crawls() === 2, "the crawl out");
      return f;
    },
  },
  "the advert's fade": { ticks: [0, 1], stage: 18, held: true, open: async (t) => advert(t) },
  "the advert": { ticks: [2, 3, 5, 9, 14], stage: 18, open: async (t) => advert(t), held: true },
  "the turn of the minotaur": { ticks: [0, 1, 2, 3], stage: 20, held: true, open: async (t) => turn(t) },
  "the fight's fade": { ticks: [0, 1, 2, 3], stage: 20, held: true, open: async (t) => fight(t) },
  "the minotaur's fight": { ticks: [16], stage: 20, open: async (t) => fight(t) },
  "the way back": {
    ticks: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], stage: 22,
    async open(t) {
      const f = await fight(t);
      m.tick(f, 10);
      m.reflect(m.npcOf(f, MINOTAUR), 240);
      m.until(f, () => m.npcOf(f, MINOTAUR).getHitpoints() <= 0, "the minotaur dead");
      return f;
    },
  },
};
async function advert(t) {
  const f = pack(m.join(t, { stage: 18, at: IN_LOBBY, items: [KEBAB] }));
  action(f, "8544ms");
  return f;
}
/** The advert up to the continue of its last line, as the minotaur turns on the player. */
async function turn(t) {
  const f = await advert(t);
  for (let i = 0; i < 60 && h.shown(f)?.text !== "Oh boy..."; i++) {
    if (h.shown(f)) await cont(f);
    m.tick(f);
  }
  assert.equal(h.shown(f)?.text, "Oh boy...");
  await cont(f);
  assert.equal(h.stage(f), 20);
  return f;
}
const cont = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return send(f, { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
};
async function fight(t) {
  const f = pack(m.join(t, { stage: 20, at: IN_LOBBY }));
  action(f, "mag:fight-again");
  return f;
}
const LOBBY = m.LOBBY;
/** Where a death on each tick of a scene respawns: in the arena it is a Colosseum death, elsewhere an ordinary one. */
const inArena = (f) => { const [x, y] = m.where(f); return x > 1800 && x < 1850 && y > 3080 && y < 3135; };
const EXITS = {
  "a real death": (f) => { f.player.setUntargetable(false); f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport spell": (f) => send(f, cast()),
  "a teleport tablet": (f) => send(f, tablet(f)),
  "a move": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};

const lastVarbit = (f, id) => rows(f, "sendVarbit", (varbit) => varbit === id).at(-1)?.args[1] ?? 0;
/** Whether the last fade was one back in. */
const lit = (f) => (rows(f, "mountSubInterface", (uid, group) => uid === FADE_UID && group === 174).at(-1)?.args[3].postScripts[0].args[0] ?? 0) === 0;
/** By their ids: a failed check of the NPCs themselves prints half the world. */
const npcIds = (f) => m.sceneNpcs(f).map((npc) => npc.getId());
const inScene = (f) => { const [x, y, z] = m.where(f); return (z === 1 && y > 9480) || (x > 1800 && x < 1850 && y > 3080 && y < 3135); };

for (const [name, scene] of Object.entries(SCENES)) for (const [way, leave] of Object.entries(EXITS)) for (const ticks of scene.ticks) {
  const spells = ["a teleport spell", "a teleport tablet"].includes(way);
  if (scene.held && spells) continue; // its clicks do nothing: the tests below
  test(`${name}, ${ticks} ticks in: ${way}`, async (t) => {
    const f = await scene.open(t);
    if (slotOf(f, TABLET) < 0) pack(f);
    m.tick(f, ticks);
    const vars = Number(f.player.getAttribute(m.VARS)), respawn = inArena(f) ? LOBBY : LUMBRIDGE;
    await leave(f);
    const left = f.log.length;
    let away = null;
    for (let tick = 0; tick < 30; tick++) {
      m.tick(f);
      if (!inScene(f)) away ??= f.tick;
      else assert.equal(away, null, `pulled back in to ${m.where(f)}`);
    }
    assert.notEqual(away, null, `still in at ${m.where(f)}`);
    assert.deepEqual(npcIds(f), [], "its NPCs are gone");
    assert.equal(h.stage(f), scene.stage);
    assert.equal(Number(f.player.getAttribute(m.VARS)), vars);
    if (way === "a logout") {
      const late = f.log.slice(left).filter(({ what, args }) => (what === "sendVarbit" && args[0] === MINIMAP && args[1] === 2) || (what === "mountSubInterface" && args[0] === FADE_UID));
      assert.deepEqual(late.map(({ tick, what }) => [tick, what]), [], "nothing more of it for a player who has gone");
      return;
    }
    if (way === "a real death") assert.deepEqual(m.where(f), respawn);
    assert.equal(f.player.getMovementQueue().getMobility().canMove(), true, "free");
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(lastVarbit(f, MINIMAP), 0, "the minimap is back");
    assert.equal(lastVarbit(f, CUTSCENE), 0);
    assert.ok(lit(f), "the picture is back");
    const spoke = name === "the way back" && way !== "a move" && /^You put on/.test(h.shown(f)?.text ?? "");
    if (!spoke) assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive()], [null, false], "no line left up");
  });
}

for (const [name, scene] of Object.entries(SCENES)) if (scene.held && name !== "the advert") for (const ticks of scene.ticks) {
  test(`${name}, ${ticks} ticks in: held, a teleport is not cast and nothing is used up`, async (t) => {
    const f = await scene.open(t);
    if (slotOf(f, TABLET) < 0) pack(f);
    m.tick(f, ticks);
    await send(f, cast(), tablet(f));
    assert.equal(f.player.isTeleportingReturn(), false);
    assert.ok(slotOf(f, TABLET) >= 0);
    assert.equal(f.player.getInventory().getAmount(RUNES[0]), 100);
  });
}

/** Everything a player can click while held, as packets. */
const CLICKS = {
  "a walk": (f) => ({ type: "move", worldX: m.where(f)[0] + 2, worldY: m.where(f)[1], modifierFlags: 0 }),
  Escape: () => ({ type: "interface_close" }),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "a prayer": () => widget(541, 9),
  "a worn item": () => widget(387, 15),
  "an emote": () => widget(216, 2, { slot: 0 }),
  "the quest list": () => widget(399, 7, { slot: 182, buttonNum: 2, option: "Read journal" }),
  "a teleport spell": cast,
  "a teleport tablet": tablet,
};
test("during the advert no click does anything: the line stays up and the walk goes on", async (t) => {
  const f = await advert(t);
  m.tick(f, 2);
  assert.equal(inScene(f), true);
  for (const tick of [3, 5, 7, 9, 11, 13]) {
    m.tick(f, 2);
    const state = () => ({ line: h.shown(f)?.text ?? null, at: m.where(f), running: f.player.isRunningReturn(), teleporting: f.player.isTeleportingReturn(), window: f.player.getInterfaceId(), tablets: slotOf(f, TABLET) });
    const was = state(), moves = rows(f, "performAnimation", (id, { who }) => who === "player").length;
    for (const [name, packet] of Object.entries(CLICKS)) {
      await send(f, packet(f));
      assert.deepEqual(state(), was, `${name}, tick ${tick}`);
    }
    assert.equal(rows(f, "performAnimation", (id, { who }) => who === "player").length, moves);
  }
  assert.match(h.shown(f).text, /^Welcome, one and all/);
  assert.deepEqual(m.where(f), [1824, 3105, 0]);
});

test("a second click on the den's mouth, its exit or Lelia's menu opens no second scene", async (t) => {
  const f = await m.enterDen(t);
  await send(f, { type: "object_option", id: m.DEN.id, x: m.DEN.at[0], y: m.DEN.at[1], clickType: 1 });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: LELIA, stepId: "mag:fight-again" });
  m.tick(f, 8);
  assert.equal(m.sceneNpcs(f, ALPHA).length, 1);
  assert.equal(rows(f, "performAnimation", (id, { who }) => who === "player" && id === 11580).length, 1);
  const g = await fight(t);
  action(g, "mag:fight-again");
  m.tick(g, 8);
  assert.equal(m.sceneNpcs(g, MINOTAUR).length, 1);
});

for (const [name, tile, out] of [["the den", [1486, 9502, 1], [1499, 3130, 0]], ["the arena", [1824, 3105, 0], [1804, 9508]]]) {
  // The arena is the Colosseum's own: Arena.Colosseum.js.
  test(`a login in ${name} without its scene is back outside`, async (t) => {
    const f = m.join(t, { stage: 20, at: tile });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    m.tick(f, 2);
    assert.deepEqual(m.where(f).slice(0, out.length), out);
  });
}

const push = (f, [dx, dy] = [0, 0], ticks = 2) => {
  const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, ticks, new ForceMovement(f.player.getLocation().clone(), new Location(dx, dy), 0, 30, 0, -1)));
};
const free = (f, name) => {
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true, `${name}: free`);
  assert.equal(f.player.isUntargetable(), false);
  assert.deepEqual([lastVarbit(f, MINIMAP), lastVarbit(f, CUTSCENE), lit(f)], [0, 0, true]);
};
for (const [name, scene] of Object.entries(SCENES)) for (const ticks of scene.ticks) {
  for (const [how, step, wait] of [["in place", [0, 0], 1], ["a tile on", [0, 1], 3]]) test(`${name}, ${ticks} ticks in: a forced movement ${how} leaves the player free, in the light and with a way on`, async (t) => {
    const f = await scene.open(t);
    m.tick(f, ticks);
    push(f, step, wait);
    m.tick(f, 30);
    free(f, name);
    assert.equal(h.stage(f), scene.stage);
    const [id] = npcIds(f).filter((npc) => [ALPHA, MINOTAUR].includes(npc));
    if (inArena(f)) assert.equal(id, MINOTAUR, "a fight, not an empty arena");
    if (inScene(f) && !inArena(f)) {
      assert.equal(id, ALPHA);
      const crawls = rows(f, "performAnimation", (anim, { who }) => who === "player" && anim === 11580).length;
      await m.click(f, m.DEN_EXIT, 2);
      m.until(f, () => rows(f, "performAnimation", (anim, { who }) => who === "player" && anim === 11580).length > crawls, "its exit works");
    }
  });
  if (!scene.held) continue;
  test(`${name}, ${ticks} ticks in: what holds the player where they are moved to is left alone`, async (t) => {
    const f = await scene.open(t);
    m.tick(f, ticks);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    f.player.getMovementQueue().setBlockMovement(true);
    m.tick(f, 12);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    assert.deepEqual([lastVarbit(f, MINIMAP), lit(f)], [0, true]);
  });
}

test("the minimap does not go off for a player who has died or been moved on the first tick", async (t) => {
  for (const name of ["crawling in", "the fight's fade"]) for (const way of ["a real death", "a move"]) {
    const f = await SCENES[name].open(t);
    await EXITS[way](f);
    m.tick(f, 3);
    assert.deepEqual(rows(f, "sendVarbit", (id, value) => id === MINIMAP && value === 2), [], `${name}, ${way}`);
  }
});

/** What another feature can open over a scene, and whether it is all there still. */
const OPENED = {
  "a lone message box": [(f) => h.core.StatementDialogue.send(f.player, "Something else."), (f) => f.player.getPacketSender().getChatboxGroupId() === 229 && f.player.getPacketSender().getChatboxOwner() === undefined],
  "a dialogue with an owner": [(f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else.")), f.theirs = {}),
    (f) => f.player.getDialogueManager().getOwner() === f.theirs && f.player.getPacketSender().getChatboxOwner() === f.theirs],
  "a creation menu": [(f) => f.player.getPacketSender().sendCreationMenu(f.menu = new h.core.CreationMenu("How many?", [KEBAB], { execute() {} })),
    (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId === 270],
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
};
for (const [kind, [open, stays]] of Object.entries(OPENED)) {
  for (const ticks of [6, 9, 14]) test(`${kind} opened over the advert's line ends the advert, and stays: ${ticks} ticks in`, async (t) => {
    const f = await advert(t);
    m.tick(f, ticks);
    assert.ok(h.shown(f), "a line is up");
    open(f);
    m.tick(f, 12);
    assert.ok(stays(f));
    assert.deepEqual([m.where(f), npcIds(f), h.stage(f)], [LOBBY, [], 18]);
    free(f, kind);
  });
  test(`${kind} opened as the player is taken from the advert's fade stays`, async (t) => {
    const f = await advert(t);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    open(f);
    m.tick(f, 8);
    assert.ok(stays(f));
    free(f, kind);
  });
  for (const ticks of [10, 11]) test(`${kind} opened back in the lobby before Lelia speaks stays, and she does not: ${ticks} ticks in`, async (t) => {
    const f = await SCENES["the way back"].open(t);
    m.until(f, () => m.where(f)[1] > 9000, "the lobby");
    m.tick(f, ticks - 8);
    open(f);
    m.tick(f, 8);
    assert.ok(stays(f));
    assert.ok(!/^You put on/.test(h.shown(f)?.text ?? ""));
  });
}

/** Continue the last line through the connection, without ticking past the start of the fade. */
async function fightFade(t, fromAdvert) {
  const f = pack(m.join(t, { stage: fromAdvert ? 18 : 20, at: LOBBY, items: fromAdvert ? [KEBAB] : [] }));
  await h.talk(f, h.spawn(f, LELIA, IN_LOBBY));
  const last = fromAdvert ? "Oh boy..." : "I think so.";
  for (let i = 0; i < 60 && h.shown(f)?.text !== last; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "I think so.");
    else if (h.shown(f)) await cont(f);
    m.tick(f);
  }
  assert.equal(h.shown(f)?.text, last);
  await cont(f);
  assert.equal(h.stage(f), 20);
  assert.equal(rows(f, "mountSubInterface", (uid) => uid === FADE_UID).at(-1)?.args[3].postScripts[0].args[1], 255);
  return f;
}

const PROMPTS = {
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction(f.action = { execute: (value) => { f.answer = value; } });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() === f.action, { type: "dialogue_amount", amount: 7 }, 7],
  "a text prompt": [(f) => {
    f.player.setEnteredSyntaxAction(f.action = { execute: (value) => { f.answer = value; } });
    f.player.getPacketSender().sendEnterInputPrompt("Whose?");
  }, (f) => f.player.getEnteredSyntaxAction() === f.action, { type: "dialogue_input", value: "Mine" }, "Mine"],
};

for (const [kind, [open, stays, packet, value]] of Object.entries(PROMPTS)) for (const ticks of [0, 1, 2, 3]) {
  test(`Lelia waits for ${kind} opened ${ticks} ticks after lobby arrival`, async (t) => {
    const f = await fightFade(t, false);
    m.tick(f, 10);
    m.reflect(m.npcOf(f, MINOTAUR), 240);
    m.until(f, () => m.where(f)[1] > 9000, "the lobby");
    m.tick(f, ticks);
    open(f);
    for (let i = 0; i < 10; i++) {
      m.tick(f);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    }
    assert.ok(stays(f));
    await send(f, packet);
    assert.equal(f.answer, value);
  });
}

for (const [kind, [open, stays, packet, value]] of Object.entries({ ...OPENED, ...PROMPTS })) {
  for (const fromAdvert of [false, true]) for (const ticks of [0, 1]) {
    const name = fromAdvert ? "the turn of the minotaur" : "the fight's fade";
    test(`${name}, ${ticks} ticks in: ${kind} stays and combat never starts`, async (t) => {
      const f = await fightFade(t, fromAdvert);
      m.tick(f, ticks);
      const start = f.log.length;
      open(f);
      m.tick(f, 10);
      assert.deepEqual([m.where(f), npcIds(f), h.stage(f)], [LOBBY, [], 20]);
      assert.ok(!f.moves.some(({ id }) => id === MINOTAUR));
      assert.ok(!f.log.slice(start).some(({ what, args }) => what === "sendVarbit" && args[0] === MINIMAP && args[1] === 2));
      free(f, kind);
      assert.ok(stays(f));
      if (packet) {
        await send(f, packet);
        assert.equal(f.answer, value);
      }
    });
  }
}

test("a player who has walked off by then is not called back by Lelia", async (t) => {
  const f = await SCENES["the way back"].open(t);
  m.until(f, () => m.where(f)[1] > 9000, "the lobby");
  m.until(f, () => f.player.getMovementQueue().getMobility().canMove(), "free");
  await send(f, { type: "move", worldX: LOBBY[0] - 1, worldY: LOBBY[1], modifierFlags: 0 });
  m.tick(f, 8);
  assert.notDeepEqual(m.where(f), LOBBY);
  assert.equal(h.shown(f), null);
});

test("Yes to leaving the den, from a player who is dying, starts no crawl", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f, 8);
  await m.click(f, m.DEN_EXIT, 1);
  m.until(f, () => h.shown(f)?.who === "menu", "the question");
  const { MultiChatboxPrompt } = h.core;
  f.player.setHitpoints(0);
  f.player.appendDeath();
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1 });
  m.tick(f, 12);
  assert.equal(rows(f, "performAnimation", (id, { who }) => who === "player" && id === 11580).length, 1);
  assert.deepEqual(m.where(f), LUMBRIDGE);
});

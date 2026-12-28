// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-interrupts.test.cjs
//
// Every held scene and timed step of In Aid of the Myreque broken off on each of its ticks: by a real death, a teleport
// spell, a tablet, a move, a logout, and another box in place of the scene's own (a statement, a lone 229, a 219, a 193, a
// talk). A walk, Escape, the run orb, an emote and a prayer do nothing in them. Broken off, a scene leaves the quest where
// it was or where the scene was taking it, never between, and the player free. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, at, home, send, widget, spellWidget, answer, AWAY, CLICKS, OTHER_BOXES, WINDOWS, forcedMove, box, logout, each, free, STAGE, VARBIT, VARS } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const STORE = [3514, 3240, 0];
const TITHE = { [VARBIT.BLOOD_TITHE]: 1 };

const click = (f, id, x, y, clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const useOn = (f, itemId, objectId, x, y) => send(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId, x, y });
async function until(f, done, what, limit = 40) {
  for (let i = 0; i < limit && !done(f); i++) h.tick(f);
  assert.ok(done(f), `${what}: ${h.shown(f)?.text ?? JSON.stringify(f.messages.slice(-2))}`);
}
/** Continues lines and picks the menus' answers until the scene is under way. */
async function talkUntil(f, begun, picks = []) {
  for (let i = 0; i < 60 && !begun(f); i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who === "menu") await send(f, answer(f, picks.shift()));
    else await send(f, answer(f));
    if (!begun(f)) h.tick(f);
  }
  assert.ok(begun(f), `begun: ${h.shown(f)?.text ?? JSON.stringify(f.messages.slice(-2))}`);
}
async function talk(f, id, begun, picks) {
  const here = f.player.getLocation();
  f.talker = h.spawn(f, id, [here.getX() + 1, here.getY(), here.getZ()]);
  f.talker.getMovementQueue().setBlockMovement?.(true);
  await send(f, { type: "npc_option", index: f.talker.getIndex(), clickType: 1 });
  await until(f, () => h.shown(f), "the talk");
  await talkUntil(f, begun, picks);
}
const animated = (id) => (f) => f.animations.some((entry) => entry.id === id);
const shows = (pattern) => (f) => f.calls.some(({ name, args }) => name === "sendString" && pattern.test(String(args[0]).replace(/<br>/g, " ")));
const own = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === f.player && npc.getId() === id);

async function lastVampyre(f) {
  await talk(f, 9630, () => f.player.getInterfaceId() === 53);
  await send(f, widget(53, 23));
  await send(f, widget(53, 38));
  await until(f, () => own(f, 4442).length === 2, "the ambush");
  h.ticks(f, 2);
  for (const juvinate of own(f, 4442)) { juvinate.setHitpoints(0); juvinate.appendDeath(); }
  await until(f, shows(/^You manage to slay the last/), "won");
}

/** Lvl-1 Enchant on the silvthrill rod, as the client sends it. */
const enchant = (f) => send(f, { type: "widget_target", sourceWidgetId: spellWidget("lvl-1 enchant"), sourceSlot: -1, sourceItemId: -1,
  targetWidgetId: 149 << 16, targetSlot: slotOf(f, I.SILVTHRILL_ROD_2), targetItemId: I.SILVTHRILL_ROD_2 });

/**
 * Scene -> the player, how it starts, how many ticks it lasts (to where the player is free again), whether a click starts it (`clicked`) and what goes on without a
 * box of the scene's own (`boxless`: another box then breaks nothing). `out`: where a broken-off scene may leave its player
 * besides Lumbridge. `shows`: it changes nothing that is saved. `alone`: it has the screen to
 * itself all the same, so another box or window ends it. `undone`: what it changes at its start goes back when it is broken off.
 */
const SCENES = {
  "Florin's thanks": { stage: 30, at: [3483, 3247, 0], items: () => [I.SALMON], ticks: 11, start: async (f) => {
    await useOn(f, I.SALMON, 12736, 3483, 3246);
    await until(f, () => h.shown(f), "the chest's box");
    await talkUntil(f, shows(/^Blimey/));
  } },
  "the roof": { stage: 140, at: [3515, 3239, 2], items: () => [I.HAMMER, [I.PLANK, 3], [I.STEEL_NAILS, 12]], ticks: 2, boxless: true, start: async (f) => {
    await click(f, 12751, 3515, 3240);
    await until(f, () => h.shown(f), "the roof's box");
    await talkUntil(f, animated(3931), ["Yes."]);
  } },
  "the chimney": { stage: 205, at: [3526, 3210, 0], items: () => [I.HAMMER, [I.STEEL_BAR, 2]], ticks: 6, boxless: true, start: async (f) => {
    await click(f, 12805, 3527, 3209);
    await until(f, () => h.shown(f), "the furnace's box");
    await talkUntil(f, () => f.answered, ["Yes."]);
  } },
  "the coal": { stage: 210, at: [3526, 3210, 0], items: () => [I.COAL], ticks: 5, boxless: true, vars: { [VARBIT.FURNACE]: 1 }, start: async (f) => {
    await click(f, 12805, 3527, 3209);
    await until(f, () => h.shown(f), "the furnace's box");
    await talkUntil(f, () => f.answered, ["Yes."]);
  } },
  "Cornelius' new clothes": { stage: 190, at: [3496, 3211, 0], ticks: 3, start: (f) => talk(f, 6214, shows(/^Cornelius gets changed/), ["What should I do now?"]) },
  "the fire and the way to the castle": { stage: 210, at: [3526, 3209, 0], items: () => [I.TINDERBOX], vars: { [VARBIT.FURNACE]: 2 }, ticks: 14, start: async (f) => {
    await useOn(f, I.TINDERBOX, 12805, 3527, 3209);
    await until(f, () => animated(733)(f), "the fire");
  } },
  "the challenge": { stage: 230, at: STORE, vars: { ...TITHE, [VARBIT.GADDERANKS_CHAT]: 1, [VARBIT.JUVINATE_CHAT]: 1 }, ticks: 5, start: (f) => talk(f, 4479, shows(/^I've had enough of you/)) },
  "Veliaf's leave": { stage: 280, at: STORE, vars: { [VARBIT.BLOOD_TITHE]: 2 }, ticks: 3, start: (f) => talk(f, 4479, shows(/^Veliaf heads back/)) },
  "the boards": { stage: 375, at: [3483, 9832, 0], items: () => [I.HAMMER], ticks: 3, boxless: true, start: async (f) => {
    await useOn(f, I.HAMMER, 12772, 3483, 9832);
    await until(f, () => animated(3676)(f), "the boards");
  } },
  "the crawl": { stage: 375, at: [3483, 9832, 0], vars: { [VARBIT.TOMB_BOARDS]: 1 }, ticks: 3, boxless: true, start: async (f) => {
    await click(f, 12770, 3484, 9832);
    await until(f, () => animated(2796)(f), "the crawl");
  } },
  "the plaque": { stage: 100, at: [3491, 3232, 0], items: () => [I.RUNE_PICKAXE, I.SPADE, I.BUCKET], vars: { [VARBIT.INN_WALL]: 1, [VARBIT.INN_TRAPDOOR]: 1, [VARBIT.INN_RUBBLE]: 14, [VARBIT.RUBBLE_MESSAGE]: 1 },
    ticks: 7, shows: true, start: async (f) => {
      await click(f, 12743, 3490, 3232);
      const heap = () => f.player.getPrivateArea?.()?.getObjects?.().find((object) => object.getId() >= 12812 && object.getId() <= 12815);
      await until(f, heap, "the last heap");
      const { x, y } = { x: heap().getLocation().getX(), y: heap().getLocation().getY() };
      await click(f, 12812, x, y);
      await until(f, () => heap()?.getId() === 12815, "mined", 60);
      await click(f, 12815, x, y);
      await until(f, () => h.stage(f) === STAGE.CELLAR_CLEARED, "cleared", 60);
      f.from = [saved(f), saved(f, true)];
      await talkUntil(f, shows(/^As you clear away the last/));
    } },
  "Gadderanks' death": { stage: 260, at: STORE, vars: TITHE, ticks: 5, start: async (f) => {
    f.talker = h.spawn(f, 6218, [STORE[0] + 1, STORE[1], 0]);
    await send(f, { type: "npc_option", index: f.talker.getIndex(), clickType: 1 });
    await until(f, () => own(f, 4485)[0], "back in the copy");
    h.ticks(f, 5);
    await send(f, { type: "npc_option", index: own(f, 4485)[0].getIndex(), clickType: 1 });
    await until(f, () => h.shown(f), "the talk");
    await talkUntil(f, shows(/^Gadderanks passes away/));
  } },
  "the box after the last vampyre": { stage: 310, at: [3512, 9842, 0], ticks: 3, clicked: false, start: lastVampyre },
  "the way out of the swamp": { stage: 310, at: [3512, 9842, 0], ticks: 11, boxless: true, alone: true, clicked: false, start: async (f) => {
    await lastVampyre(f);
    await send(f, answer(f));
  } },
  "the enchantment": { stage: 400, at: [3493, 9630, 0], items: () => [I.SILVTHRILL_ROD_2, I.WATER_RUNE, I.COSMIC_RUNE], ticks: 9, boxless: true, undone: true, start: async (f) => {
    await enchant(f);
    await until(f, () => h.stage(f) === STAGE.ROD_ENCHANTED, "the cast", 2);
  } },
  "the well": { stage: 410, at: [3423, 9891, 0], items: () => [I.SILVTHRILL_ROD_3, I.ROPE], ticks: 4, boxless: true, start: async (f) => {
    await useOn(f, I.SILVTHRILL_ROD_3, 3485, 3423, 9890);
    await until(f, () => animated(832)(f), "the well");
  } },
};

const kept = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && ![I.LAW_RUNE, I.AIR_RUNE, I.EARTH_RUNE, I.LUMBRIDGE_TELEPORT, I.BRONZE_SWORD].includes(item.getId()))
  .map((item) => `${item.getId()}x${item.getAmount()}`).sort().join(",");
const saved = (f, bare = false) => JSON.stringify({ stage: h.stage(f), vars: Object.entries(f.player.getAttribute(VARS)).filter(([, value]) => value).sort(), ...(bare ? {} : { kept: kept(f) }) });
const camera = (f) => f.cameras.at(-1);

/** The scene under way, just begun. `f.from`: what was saved before it. `late`: `first` runs before the start's click number `at`. */
async function begin(t, scene, before = null, late = null) {
  const f = actor(t, { ...scene, items: scene.items?.() ?? [] }), sender = f.player.getPacketSender();
  f.cameras = [];
  for (const name of ["sendCameraMoveTo", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.cameras.push(name); return original(...args); };
  }
  const dispatch = f.connection.dispatch.bind(f.connection);
  f.sent = 0;
  let own = true;
  f.connection.dispatch = async (packets, ...turn) => {
    if (own && !turn.length && ++f.sent === late?.at) {
      own = false;
      await late.first(f);
    }
    if (packets[0].widgetId === h.MultiChatboxPrompt.OPTIONS_WIDGET_ID) f.answered = true;
    return dispatch(packets, ...turn);
  };
  f.from = [saved(f), saved(f, true)];
  before?.(f);
  if (!late) await scene.start(f);
  else await scene.start(f).catch((error) => { if (own || error.code !== "ERR_ASSERTION") throw error; });
  return f;
}

/** Clicks a held player can make besides those of the talks. */
const HELD_CLICKS = {
  ...CLICKS,
  "a walk across the map": (f) => send(f, { type: "move", worldX: at(f)[0] + 5, worldY: at(f)[1] + 5, modifierFlags: 0 }),
  "an equip": (f) => {
    f.player.getInventory().add(new h.core.Item(I.BRONZE_SWORD, 1), false);
    return send(f, { type: "inventory_action", itemId: I.BRONZE_SWORD, slot: slotOf(f, I.BRONZE_SWORD), widgetId: 149 << 16, option: "Wield" });
  },
};

/** Lines and boxes that follow by themselves, continued to their end. */
async function finish(f, ticks) {
  h.ticks(f, ticks);
  for (let i = 0, quiet = 0; i < 60 && quiet < 15; i++) {
    if (h.shown(f)?.who === "menu") return;
    if (h.shown(f)) { quiet = 0; await h.continueLine(f); } else { quiet++; h.tick(f); }
  }
}

/** The states the scene is allowed to end in: what was there before it, as it was when it began, and what it leads to. */
const ENDS = new Map();
/** Where the player stands from the tile they began on (the last heap lies anywhere), or in the copy they were taken to: each lies elsewhere, on whole squares of eight tiles. */
const tile = (f) => {
  const [x, y] = at(f), [fromX, fromY] = (f.began ??= [x, y]);
  return Math.abs(x - fromX) < 64 ? `${x - fromX},${y - fromY}` : `copy ${x % 8},${y % 8}`;
};
async function ends(name, scene) {
  if (!ENDS.has(name)) await each(async (t) => {
    const f = await begin(t, scene), { sent } = f, begun = [saved(f), saved(f, true)], path = [tile(f)];
    for (let tick = 0; tick < scene.ticks + 3; tick++) { h.tick(f); path.push(tile(f)); }
    const over = [saved(f), saved(f, true)];
    await finish(f, 0);
    ENDS.set(name, { full: [f.from[0], ...(scene.undone ? [] : [begun[0]]), over[0], saved(f)], bare: [f.from[1], ...(scene.undone ? [] : [begun[1]]), over[1], saved(f, true)], over: over[0], sent, path });
  });
  return ENDS.get(name);
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}: goes on to its end`, async () => {
    const { full } = await ends(name, scene);
    if (!scene.shows) assert.notEqual(full[3], full[0], "it changes something");
  });

  for (const [exit, leave] of Object.entries(AWAY)) test(`${name}: ${exit} on every tick`, async () => {
    const allowed = await ends(name, scene);
    let refused = 0;
    for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `${exit}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      await leave(f);
      // A player the scene holds can't cast or break a tablet: it goes on as if they had not clicked.
      if (/teleport/.test(exit) && !f.player.isTeleportingReturn()) {
        refused++;
        h.ticks(f, scene.ticks + 3 - ticks);
        assert.equal(saved(f), allowed.over, what);
        assert.equal(home(f), false, what);
        return;
      }
      const shown = f.said.length;
      h.ticks(f, 24);
      assert.ok(home(f), `${what}: at ${f.player.getLocation()}`);
      assert.deepEqual(f.said.slice(shown).map(({ text }) => text), [], what);
      assert.equal(h.shown(f), null, what);
      const dead = exit === "a death";
      assert.ok((dead ? allowed.bare : allowed.full).includes(saved(f, dead)), `${what}: ${saved(f)}\nnot one of\n${allowed.full.join("\n")}`);
      assert.notEqual(camera(f), "sendCameraMoveTo", `${what}: the camera is kept`);
      free(f, what);
    });
    if (process.env.EXITS && /teleport/.test(exit)) console.log(`EXIT ${name}: ${exit}: ${refused} of ${scene.ticks} ticks refused`);
  });

  test(`${name}: a forced move on every tick`, async () => {
    const allowed = await ends(name, scene);
    for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `a forced move, ${ticks} ticks on`;
      h.ticks(f, ticks);
      forcedMove(f);
      const shown = f.said.length;
      if (h.shown(f)) await send(f, answer(f));
      h.ticks(f, 24);
      assert.deepEqual(f.said.slice(shown).map(({ text }) => text), [], what);
      assert.equal(h.shown(f), null, what);
      assert.ok(allowed.full.includes(saved(f)), `${what}: ${saved(f)}\nnot one of\n${allowed.full.join("\n")}`);
      assert.notEqual(camera(f), "sendCameraMoveTo", `${what}: the camera is kept`);
      free(f, what);
    });
  });

  // The click that starts the scene, made while a teleport winds up or a death has the player: it never starts.
  if (scene.clicked !== false) for (const exit of ["a teleport spell", "a teleport tablet", "a death"]) test(`${name}: clicked during ${exit}, it never starts`, async () => {
    const { sent } = await ends(name, scene);
    for (let ticks = 0; ticks < 3; ticks++) await each(async (t) => {
      const what = `${ticks} ticks into ${exit}`, dead = exit === "a death";
      let now = null;
      const f = await begin(t, scene, null, { at: sent, first: async (g) => {
        await AWAY[exit](g);
        h.ticks(g, ticks);
        assert.ok(dead || g.player.isTeleportingReturn(), what);
        now = saved(g, dead);
      } });
      h.ticks(f, 24);
      assert.ok(now, `${what}: the click was made`);
      assert.ok(home(f), `${what}: at ${f.player.getLocation()}`);
      assert.equal(saved(f, dead), now, what);
      assert.equal(h.shown(f), null, what);
      free(f, what);
    });
  });

  test(`${name}: a logout on every tick`, async () => {
    const allowed = await ends(name, scene);
    for (const [exit, first] of Object.entries({ "a logout": () => {}, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] })) {
      for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
        const f = await begin(t, scene), what = `${exit}, ${ticks} ticks on`;
        h.ticks(f, ticks);
        await first(f);
        logout(f);
        const now = saved(f), bare = saved(f, true), where = at(f);
        const dead = exit === "a logout while dying";
        assert.ok((dead ? allowed.bare : allowed.full).includes(saved(f, dead)), `${what}: ${now}\nnot one of\n${allowed.full.join("\n")}`);
        assert.ok(where[0] < 6400, `${what}: saved in a copy at ${where}`);
        f.player.setRegistered(false);
        h.ticks(f, 20);
        assert.equal(saved(f, dead), dead ? bare : now, `${what}: changed once out of the world`);
      });
    }
  });

  for (const [exit, press] of Object.entries(HELD_CLICKS)) test(`${name}: ${exit} on every tick does nothing`, async () => {
    const { over, path } = await ends(name, scene);
    for (let ticks = 0; ticks < scene.ticks - 1; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `${exit}, ${ticks} ticks on`;
      tile(f);
      h.ticks(f, ticks);
      const running = f.player.isRunningReturn(), own = box(f);
      assert.equal(tile(f), path[ticks], what);
      await press(f);
      assert.equal(f.player.isRunningReturn(), running, what);
      if (!scene.boxless) assert.deepEqual(box(f), own, `${what}: the scene's box stays`);
      for (let tick = ticks + 1; tick < scene.ticks + 4; tick++) {
        h.tick(f);
        if (tick < scene.ticks) assert.equal(tile(f), path[tick], `${what}: the player's own way at ${tick}`);
      }
      assert.equal(saved(f), over, what);
    });
  });

  for (const [exit, open] of Object.entries(OTHER_BOXES)) test(`${name}: replaced by ${exit} on every tick`, async () => {
    const allowed = await ends(name, scene);
    for (const closed of [false, true]) for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `${exit}${closed ? " after a close" : ""}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      if (closed) f.player.getPacketSender().sendInterfaceRemoval();
      open(f);
      const other = box(f);
      h.ticks(f, 20);
      assert.ok(allowed.full.includes(saved(f)), `${what}: ${saved(f)}\nnot one of\n${allowed.full.join("\n")}`);
      if (scene.alone || (!scene.boxless && saved(f) !== allowed.over)) assert.deepEqual(box(f), other, `${what}: the other box is gone`);
      assert.notEqual(camera(f), "sendCameraMoveTo", `${what}: the camera is kept`);
      free(f, what);
    });
  });

  // A box of the scene's own gives way to a window or a prompt; one without any goes on under it. `stale`: its box is continued on the same tick.
  for (const [exit, open] of Object.entries(WINDOWS)) test(`${name}: ${exit} on every tick stays open`, async () => {
    const allowed = await ends(name, scene);
    for (const stale of scene.boxless ? [false] : [false, true]) for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `${exit}${stale ? ", answered at once" : ""}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      const packet = stale && h.shown(f) ? answer(f) : null, there = open(f);
      if (packet) await send(f, packet);
      await there(false);
      h.ticks(f, 20);
      assert.ok(allowed.full.includes(saved(f)), `${what}: ${saved(f)}\nnot one of\n${allowed.full.join("\n")}`);
      if (scene.alone || saved(f) !== allowed.over) await there(true);
      // The bank sets busy itself after the scene lets go. Check the release after closing it.
      if (exit === "the bank") await CLICKS.Escape(f);
      assert.notEqual(camera(f), "sendCameraMoveTo", `${what}: the camera is kept`);
      free(f, what);
    });
  });

  test(`${name}: a logout on every tick, and back again`, async () => {
    const allowed = await ends(name, scene);
    for (let ticks = 0; ticks < scene.ticks; ticks++) await each(async (t) => {
      const f = await begin(t, scene), what = `${ticks} ticks on`;
      h.ticks(f, ticks);
      logout(f);
      f.player.setRegistered(false);
      h.ticks(f, 3);
      f.player.setRegistered(true);
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      h.ticks(f, 6);
      assert.ok(allowed.full.includes(saved(f)), `${what}: ${saved(f)}\nnot one of\n${allowed.full.join("\n")}`);
      free(f, what);
      const [x, y] = at(f);
      h.ticks(f, 2);
      assert.deepEqual(at(f), [x, y], `${what}: moved after the login`);
    });
  });

  test(`${name}: begun with a chat already open, it still ends`, async () => {
    const { over } = await ends(name, scene);
    for (const open of Object.values(OTHER_BOXES)) await each(async (t) => {
      const f = await begin(t, scene, open);
      h.ticks(f, scene.ticks + 3);
      assert.equal(saved(f), over);
    });
  });
}

const creations = new WeakMap();
before(() => {
  h.PM.createApi("InAidWindows").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (groupId === 270) creations.set(player, (creations.get(player) ?? 0) + 1);
  });
});

const cornelius = (t) => begin(t, SCENES["Cornelius' new clothes"]);
const ivan = async (t) => {
  const { open, TALKS } = require("./helpers/in-aid-of-the-myreque-talks.cjs");
  return open(t, TALKS["Ivan ready"]);
};
for (const [name, start] of Object.entries({ ivan, cornelius })) {
  test(`handoff: ${name} yields to one creation menu`, async (t) => {
    const f = await start(t), old = answer(f);
    const check = WINDOWS["a creation menu"](f);
    await send(f, old);
    h.ticks(f, 4);
    assert.equal(creations.get(f.player), 1);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    await check(true);
  });

  for (const kind of ["amount", "text"]) test(`handoff: ${name} ends on a same-tick ${kind} answer`, async (t) => {
    const f = await start(t), stage = h.stage(f);
    if (kind === "text") await WINDOWS["a prompt"](f)(true);
    else {
      let amount;
      f.player.setEnteredAmountAction({ execute: (value) => { amount = value; } });
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
      await send(f, { type: "dialogue_amount", amount: 7 });
      assert.equal(amount, 7);
    }
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.equal(box(f)[0], -1);
    h.ticks(f, 5);
    assert.equal(h.stage(f), stage);
    assert.notEqual(f.player.getInterfaceId(), 53);
    free(f, name);
  });
}

test("handoff: Escape closes the bank on the tick it replaces Cornelius", async (t) => {
  const f = await cornelius(t);
  WINDOWS["the bank"](f)();
  await CLICKS.Escape(f);
  assert.equal(f.player.getInterfaceId(), -1);
  h.ticks(f, 5);
  assert.equal(h.stage(f), 190);
  free(f, "bank");
});

const journal = (f) => require("../plugins/quests/QuestRuntime").openJournal(f.player, h.quest());
const mounted = (f, group) => f.player.getPacketSender().getOpenSubInterfaces().some(({ groupId }) => groupId === group);
for (const [group, open] of [[12, WINDOWS["the bank"]], [119, journal]]) {
  test(`handoff: the last well box leaves window ${group} up`, async (t) => {
    const f = actor(t, { stage: 410, at: [3423, 9891, 0], items: [I.SILVTHRILL_ROD_3, I.ROPE] });
    await useOn(f, I.SILVTHRILL_ROD_3, 3485, 3423, 9890);
    await until(f, animated(832), "the well");
    open(f);
    await until(f, () => box(f)[0] === 193, "rod");
    assert.ok(mounted(f, group));
    await send(f, answer(f));
    assert.equal(box(f)[0], -1);
    assert.ok(mounted(f, group));
  });
}

test("handoff: the last transcript line leaves the journal up", async (t) => {
  const f = actor(t, { stage: 20, at: [3512, 9841, 0] });
  const npc = h.spawn(f, 9626, [3512, 9843, 0]);
  npc.getMovementQueue().setBlockMovement(true);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  journal(f);
  await until(f, () => box(f)[0] >= 0, "Radigad");
  assert.ok(mounted(f, 119));
  for (let n = 0; n < 20 && box(f)[0] >= 0; n++) await send(f, answer(f));
  assert.equal(box(f)[0], -1);
  assert.ok(mounted(f, 119));
});

for (const [exit, leave] of [["death", AWAY["a death"]], ["forced move", forcedMove]]) {
  test(`handoff: furnace tabs after ${exit} on every tick`, async () => {
    const scene = SCENES["the fire and the way to the castle"];
    for (let tick = 0; tick < scene.ticks; tick++) await each(async (t) => {
      const f = await begin(t, scene), session = f.player.getSession();
      const { encodeWidgetCloseSub, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
      const tabs = [[76, 593], [77, 320], [78, 629], [79, 149], [80, 387], [81, 541], [82, 218], [87, 116], [88, 216]];
      const packets = [], sendPacket = session.sendClientPacket.bind(session);
      session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return sendPacket(packet); };
      h.ticks(f, tick);
      const before = packets.splice(0);
      leave(f);
      h.ticks(f, 24);
      for (const [slot, group] of tabs) {
        const uid = (161 << 16) | slot, what = `tick ${tick}, tab ${slot}`;
        assert.equal(before.some((p) => p.equals(encodeWidgetCloseSub(uid))), tick >= 7, what);
        const opened = packets.some((p) => p.equals(encodeWidgetOpenSub(uid, group)));
        if (tick >= 7 || exit === "forced move") assert.equal(opened, tick >= 7, what);
      }
      free(f, `tick ${tick}`);
    });
  });
}

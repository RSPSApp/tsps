// Run after `yarn build`: node --test tests/ethically-acquired-antiquities-scene.test.cjs
// Curator Haig's interrogation and his story, tick by tick as rsprox.com caac6192 has them (t26440 on; 8904ca58 and 1695 agree but for
// the fade back in), and every way out of them. Ours: no public recording leaves them early or fails the interrogation.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const E = require("./helpers/ethically-acquired.cjs");
const LINES = require("./helpers/ethically-acquired-lines.cjs");
const { h, talkTo, until, says, varbit, chat, clear, VB, ATTR, OTHERS, ELSE } = E;

const HAIG = 13816, THIEF = 13817, FADE = (161 << 16) | 1, METER = 881, EXIT = [3258, 3447, 0], TABLET = 8007;
let varrock;
before(async () => {
  await E.setup();
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === "Varrock Teleport") varrock = child;
});
after(() => h.teardown());

// The harness's tick leaves the NPCs out.
const tick = h.tick;
h.tick = (f) => {
  tick(f);
  for (const npc of actors(f)) npc.process();
};

const tile = (mobile, area) => {
  const at = area ? area.toSource(mobile.getLocation()) : mobile.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
};
const words = (f) => h.shown(f)?.text ?? "";
const packets = (f, name) => f.calls.filter((c) => c.name === name).map((c) => [c.tick, ...c.args]);
const actors = (f) => [...h.core.World.getNpcs()].filter((npc) => npc && [HAIG, THIEF].includes(npc.getId()) && npc.getOwner?.() === f.player);
const one = (f, id) => actors(f).find((npc) => npc.getId() === id);

/** A player at the curator's "Ah...", continued: `f.from` is the tick of that continue. */
async function begin(t, stage = 28, attributes = {}) {
  const f = E.actor(t, { stage, at: E.at(E.HAIG), attributes });
  const sender = f.player.getPacketSender();
  f.fades = [];
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (uid === FADE && options?.postScripts) f.fades.push([f.tick, options.postScripts[0].args[1] === 255 ? "out" : "in"]);
    return mount(uid, group, type, options);
  };
  await talkTo(f, E.HAIG);
  await until(f, (line) => line.text === "Ah...", ["I found Xerna's Diadem..."]);
  clear(f);
  await h.continueLine(f);
  f.from = f.tick;
  return f;
}
/** To the first menu. */
async function toMenu(f) {
  for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await onward(f);
  assert.equal(h.shown(f)?.who, "menu");
}
async function onward(f) {
  const line = h.shown(f);
  if (line?.text && line.who !== "menu") await h.continueLine(f);
  else h.tick(f);
}
/** Answers every menu with the first option that moves the meter the way asked, until `stop`. */
async function argue(f, up, stop) {
  const moved = [];
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (line && stop(line)) return moved;
    if (line?.who === "menu") {
      const options = line.text.split("|"), was = varbit(f, VB.SHAME);
      assert.equal(options.length, 3);
      const wanted = options.find((option) => LOWERS.has(option) !== up) ?? options[0];
      await h.choose(f, wanted);
      await h.continueLine(f);
      moved.push([!LOWERS.has(wanted), varbit(f, VB.SHAME) - was, was]);
    } else await onward(f);
  }
  return assert.fail(`never came: ${words(f)}`);
}
/** The Wiki's options that lower the meter; no recording picks one. */
const LOWERS = new Set([
  "You've ruined Varlamore's museum.", "What if Varlamore finds out what you've done?", "How do you sleep at night?", "You should be ashamed of yourself.", "Do you even have room to display this artefact?",
  "Don't you have enough artefacts of your own?", "What if I came into your house and stole your stuff?", "You should return all these artefacts. It's the only right thing to do.",
  "How do you explain the other stolen artefacts you have in storage?", "Why don't you just cooperate with Varlamore?", "Why should you decide who gets to keep their artefacts?", "I'm sick of your excuses!",
  "What makes you think you know better?", "What if it's cursed?! It could be dangerous!", "Is the artefact really safer here?", "You've stolen from several other museums, too!",
  "This artefact doesn't belong to you! It belongs to Varlamore!", "Have you no respect for your colleagues in Varlamore?", "You're nothing but a common thief!",
  "This could destroy your reputation! Everyone will think you're a thief!", "You don't even have room to display it! It's just sitting in storage!", "You're not preserving anything. You're just a thief.",
]);
const row = (f) => { const line = h.shown(f); return [f.calls.findLast((c) => c.name === "sendInterfaceAnimation")?.args[1], line.who === "PLAYER" ? "player" : line.who, line.text]; };

test("caac6192 t26440-26479: into the copy of the museum, its camera, meter, stage, music and words", async (t) => {
  const f = await begin(t), T = f.from;
  assert.deepEqual([f.fades, words(f), chat(f)], [[[T, "out"]], "", 229]);
  h.tick(f);
  assert.equal(f.player.getArea()?.toSource, undefined, "still outside for a tick");
  h.tick(f);
  const area = f.player.getArea();
  assert.deepEqual([tile(f.player, area), tile(one(f, HAIG), area), area.getMusicTrack(f.player)], [[3258, 3449, 0], [3256, 3449, 0], 537]);
  assert.deepEqual([varbit(f, 542), varbit(f, 12139), varbit(f, 6719)], [1, 1, 2]);
  assert.deepEqual([packets(f, "sendHideNpcOps").at(-1), packets(f, "sendHideObjOps").at(-1)], [[T + 2, true], [T + 2, true]]);
  assert.ok(packets(f, "closeSubInterface").some(([tick, uid]) => tick === T + 2 && uid === ((161 << 16) | 79)), "the inventory tab");
  h.ticks(f, 2);
  const place = (x, y) => { const at = area.sourceTile(x, y); return [at.getX(), at.getY()]; };
  assert.deepEqual(packets(f, "sendCameraMoveTo"), [[T + 3, ...place(3257, 3449), 221, { rate: 232, rate2: 100 }]]);
  assert.deepEqual(packets(f, "sendCameraLookAt"), [[T + 3, ...place(3256, 3449), 220, { rate: 232, rate2: 100 }]]);
  assert.deepEqual(f.fades.at(-1), [T + 4, "in"]);
  h.tick(f);
  assert.equal(words(f), "");
  h.tick(f);
  assert.deepEqual([f.tick, varbit(f, VB.SHAME)], [T + 6, 50]);
  const meter = [], heard = [];
  for (const [index] of LINES.opening.entries()) {
    heard.push(row(f));
    meter.push([h.stage(f), varbit(f, VB.SHAME), f.player.getPacketSender().getSubInterfaceAt(FADE)?.groupId ?? f.player.getPacketSender().getSubInterfaceAt(FADE) ?? null]);
    if (index < LINES.opening.length - 1) await h.continueLine(f);
  }
  assert.deepEqual(heard, LINES.opening.map(([, ...line]) => line));
  assert.deepEqual(meter.map(([stage]) => stage), [28, 28, 28, 28, 28, 28, 30, 30, 30, 30]);
  assert.deepEqual(meter.map(([, shame]) => shame), [50, 50, 50, 50, 50, 50, 50, 46, 46, 50]);
  assert.deepEqual(packets(f, "sendCameraRotateBy").map(([, ...turn]) => turn), [[0, 1024, 5, "linear"], [0, -1024, 5, "linear"], [0, 1024, 5, "linear"]]);
  clear(f);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  assert.deepEqual(packets(f, "sendCameraRotateBy").map(([, ...turn]) => turn), [[0, -1024, 5, "linear"]]);
});

test("caac6192 t26533-26615: the full meter, the story in the Grand Museum and the way back, tick by tick", async (t) => {
  const f = await begin(t);
  await toMenu(f);
  const moved = await argue(f, true, (line) => line.text === LINES.closing[0][3]);
  assert.ok(moved.filter(([raises]) => raises).every(([, by, was]) => by >= Math.min(4, 100 - was) && by <= Math.min(14, 100 - was)), JSON.stringify(moved));
  assert.deepEqual([h.stage(f), varbit(f, VB.SHAME)], [32, 100]);
  const heard = [];
  for (let i = 0; i < LINES.closing.length; i++) {
    heard.push(row(f));
    await h.continueLine(f);
  }
  assert.deepEqual(heard, LINES.closing.map(([, ...line]) => line));
  let T = f.tick;
  assert.deepEqual([f.fades.at(-1), words(f)], [[T, "out"], ""]);
  h.ticks(f, 2);
  const area = f.player.getArea(), haig = one(f, HAIG), thief = one(f, THIEF);
  assert.deepEqual([tile(f.player, area), tile(haig, area), tile(thief, area), area.getMusicTrack(f.player)], [[1712, 3167, 0], [1704, 3165, 0], [1720, 3164, 0], 787]);
  clear(f);
  h.ticks(f, 4);
  const place = (x, y) => { const at = area.sourceTile(x, y); return [at.getX(), at.getY()]; };
  assert.deepEqual(packets(f, "sendCameraMoveTo"), [[T + 3, ...place(1712, 3160), 500, { rate: 232, rate2: 100 }]]);
  assert.deepEqual(packets(f, "sendCameraLookAt"), [[T + 3, ...place(1702, 3166), 499, { rate: 232, rate2: 100 }]]);
  assert.deepEqual(f.fades.at(-1), [T + 4, "in"]);
  const story = LINES.story.map(([, ...line]) => line);
  assert.deepEqual(row(f), story[0]);
  await h.continueLine(f);
  assert.deepEqual(row(f), story[1]);
  clear(f);
  await h.continueLine(f);
  assert.deepEqual([row(f), E.sounds(f)], [story[2], [[1243, 0]]]);
  await h.continueLine(f);
  T = f.tick;
  clear(f);
  h.ticks(f, 6);
  assert.deepEqual([tile(haig, area), tile(thief, area), words(f)], [[1710, 3164, 0], [1714, 3164, 0], ""]);
  assert.deepEqual(packets(f, "sendCameraMoveTo"), [[T + 1, ...place(1712, 3160), 300, { cycles: 210, easing: "ease_out_sine", ignoreTerrain: true }]]);
  assert.deepEqual(packets(f, "sendCameraLookAt"), [[T + 1, ...place(1712, 3168), 499, { cycles: 210, easing: "ease_out_sine" }]]);
  h.tick(f);
  assert.deepEqual(row(f), story[3]);
  await h.continueLine(f);
  assert.deepEqual(row(f), story[4]);
  const danced = [];
  for (const [who, npc] of [["haig", haig], ["thief", thief]]) {
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { danced.push([f.tick, who, animation.getId()]); return animate(animation); };
  }
  await h.continueLine(f);
  T = f.tick;
  clear(f);
  h.ticks(f, 4);
  assert.deepEqual(danced.map(([tick, ...what]) => [tick - T, ...what]), [[1, "haig", 11736], [1, "thief", 11738], [2, "haig", 11737], [3, "haig", 11736], [4, "thief", 9101]]);
  assert.deepEqual(packets(f, "sendSound").map(([tick, id]) => [tick - T, id]), [[1, 2566], [2, 513], [2, 2565], [3, 2566], [4, 512]]);
  assert.deepEqual([tile(haig, area), tile(thief, area)], [[1712, 3164, 0], [1713, 3164, 0]]);
  h.tick(f);
  assert.deepEqual(row(f), story[5]);
  await h.continueLine(f);
  assert.deepEqual(row(f), story[6]);
  danced.length = 0;
  await h.continueLine(f);
  T = f.tick;
  clear(f);
  h.ticks(f, 3);
  assert.deepEqual([danced, packets(f, "sendSound").map(([tick, id]) => [tick - T, id]), h.stage(f)], [[[T, "haig", 827]], [[1, 2582]], 32]);
  h.tick(f);
  assert.deepEqual([h.stage(f), f.fades.at(-1)], [34, [T + 4, "out"]]);
  h.ticks(f, 2);
  assert.deepEqual([tile(f.player), f.player.getArea()?.toSource, actors(f).length], [EXIT, undefined, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  h.ticks(f, 2);
  assert.deepEqual([f.fades.at(-1), words(f)], [[T + 8, "in"], ""]);
  h.tick(f);
  assert.equal(words(f), "");
  h.tick(f);
  assert.deepEqual(row(f), LINES.after[0].slice(1));
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([varbit(f, 542), varbit(f, 12139), varbit(f, 6719)], [0, 0, 0]);
  assert.ok(packets(f, "sendCameraReset").length > 0);
  assert.ok(packets(f, "sendTabInterface").some(([, tab]) => tab === 79), "the inventory tab");
});

test("an empty meter fades back to the museum with nothing told, and the curator can be faced again", async (t) => {
  const f = await begin(t);
  await toMenu(f);
  await argue(f, false, () => varbit(f, VB.SHAME) === 0 && h.shown(f)?.who !== "menu");
  for (let i = 0; i < 40 && (f.player.getArea()?.toSource || f.fades.at(-1)[1] === "out" || h.shown(f)?.text); i++) await onward(f);
  h.ticks(f, 5);
  free(f, "failed");
  assert.deepEqual([tile(f.player), h.stage(f), h.shown(f)], [EXIT, 30, null]);
  await talkTo(f, E.HAIG);
  await until(f, (line) => line.text === "Ah...", ["I found Xerna's Diadem..."]);
});

// ------------------------------------------------------------------ the ways out

/** Nothing of the scene is left on the player. */
function free(f, what) {
  const sender = f.player.getPacketSender();
  assert.deepEqual([varbit(f, 542), varbit(f, 12139), varbit(f, 6719)], [0, 0, 0], `${what}: varbits`);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.player.isUntargetable(), actors(f).length], [false, false, 0], `${what}: held`);
  assert.equal(f.player.getArea()?.toSource, undefined, `${what}: the copy`);
  assert.equal(sender.getSubInterfaceAt(FADE), undefined, `${what}: the dark or the meter`);
}
/** Where in the scene it happens, each as a player continuing (and arguing) that far. */
const MOMENTS = {
  "the first dark tick": async () => {},
  "the dark, moved": async (f) => { h.ticks(f, 2); },
  "the curator's first line": async (f) => { h.ticks(f, 6); assert.ok(says("So you found the diadem?")(h.shown(f))); },
  "a menu": toMenu,
  "the closing line": async (f) => { await toMenu(f); await argue(f, true, (line) => line.text === LINES.closing[0][3]); },
  "the second dark": async (f) => { await toMenu(f); await argue(f, true, (line) => line.text === "Well..."); await h.continueLine(f); },
  "the thief's walk": async (f) => { await toMenu(f); await argue(f, true, says("All of a sudden, I heard")); await h.continueLine(f); h.ticks(f, 2); },
  "the fight": async (f) => { await toMenu(f); await argue(f, true, says("I had to act quick.")); await h.continueLine(f); h.ticks(f, 2); },
  "the last dark": async (f) => { await toMenu(f); await argue(f, true, says("This was a priceless artefact")); await h.continueLine(f); h.ticks(f, 5); },
};
const send = (f, packet) => f.connection.dispatch([packet]);
const button = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  f.player.onLogout();
}
const OUT = {
  "a real death": (f) => {
    for (const id of [4151, 4151, 4151, E.SAILS]) f.player.getInventory().add(new h.core.Item(id, 1), false);
    f.player.setHitpoints(0);
    f.player.appendDeath();
  },
  "a move by the server": (f) => E.place(f, E.LUMBRIDGE),
  "a logout": logout,
  "the bank": (f) => { f.player.getBank(0).open(); },
  "its box closed and another opened": (f) => {
    f.player.getPacketSender().sendInterfaceRemoval();
    OTHERS["a dialogue"][1](f.player);
  },
  ...Object.fromEntries(Object.entries(OTHERS).map(([kind, [, open]]) => [kind, (f) => open(f.player)])),
};
for (const [moment, reach] of Object.entries(MOMENTS)) test(`every way out at ${moment} lets go of the player, and nothing of the scene follows`, async (t) => {
  for (const [way, leave] of Object.entries(OUT)) {
    const f = await begin(t), what = `${way} at ${moment}`;
    await reach(f);
    const stage = h.stage(f), said = f.said.length, shame = varbit(f, VB.SHAME);
    const before = tile(f.player), expected = moment === "the first dark tick" ? E.at(E.HAIG) : EXIT;
    leave(f);
    if (way === "a real death") {
      h.tick(f);
      assert.deepEqual([f.player.isDyingReturn(), tile(f.player), f.player.getMovementQueue().isMovementBlocked(), f.player.isUntargetable()],
        [true, before, true, true], what);
    }
    if (way === "a logout") {
      assert.deepEqual(tile(f.player), expected, what);
      h.ticks(f, 12);
      assert.deepEqual([h.stage(f), f.said.length], [stage, said], what);
      continue;
    }
    h.ticks(f, 25);
    free(f, what);
    assert.deepEqual([h.stage(f), varbit(f, VB.SHAME)], [stage, shame], what);
    assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== ELSE && text !== "One|Two"), [], what);
    if (way === "the bank") assert.equal(f.player.getInterfaceId(), 12, what);
    // The way out is a teleport, which closes an unanswered menu; where the scene does not move them it stays, as do lines.
    const closed = (way === "a menu" || way === "a creation menu") && before.join() !== expected.join();
    if (OTHERS[way]) assert.deepEqual([chat(f), f.player.getPacketSender().hasInputPrompt()], [closed ? -1 : OTHERS[way][0], way === "an amount prompt"], `${what}: ${closed ? "the move closes it" : "it stays"}`);
    if (way === "a move by the server") assert.deepEqual(tile(f.player), E.LUMBRIDGE, what);
    else if (way === "a real death") {
      const grave = f.player.getAttribute("gravestones:grave");
      assert.deepEqual(tile(f.player), E.LUMBRIDGE, what);
      assert.deepEqual([grave?.x, grave?.y, grave?.z], expected, what);
      continue;
    } else assert.deepEqual(tile(f.player), expected, what);
    // The curator's talk is there again, from the stage they left at.
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().reset();
    E.place(f, E.at(E.HAIG));
    h.ticks(f, 3);
    await talkTo(f, E.HAIG);
    assert.ok(words(f), what);
  }
});

const CLICKS = {
  "a one-tile walk": (f) => { const at = f.player.getLocation(); return send(f, { type: "move", worldX: at.getX(), worldY: at.getY() - 1, modifierFlags: 0, run: false }); },
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, button(216, 2, { slot: 0 })),
  "an item": (f) => send(f, button(149, 0, { buttonNum: 2, slot: 0, itemId: TABLET })),
  "a teleport tab": (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: 0, widgetId: 149 << 16, option: "Break" }),
  "a teleport spell": (f) => send(f, button(218, varrock, { option: "Cast" })),
};
for (const [moment, reach] of Object.entries(MOMENTS)) test(`the player's own clicks at ${moment} change nothing, and the scene goes on to its end`, async (t) => {
  for (const [click, press] of Object.entries(CLICKS)) {
    const f = await begin(t), what = `${click} at ${moment}`;
    f.player.getInventory().add(new h.core.Item(TABLET, 1), false);
    for (const rune of [556, 557, 554, 563]) f.player.getInventory().add(new h.core.Item(rune, 100), false);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99).setCurrentLevel(h.core.Skill.MAGIC, 99, false);
    await reach(f);
    const was = [tile(f.player), words(f), h.stage(f), !!f.player.getArea()?.toSource];
    await press(f);
    f.connection.processTurnPackets();
    assert.deepEqual([tile(f.player), words(f), h.stage(f), !!f.player.getArea()?.toSource], was, what);
    if (!["a menu", "the first dark tick"].includes(moment)) continue;
    await toMenu(f);
    await argue(f, true, (line) => line.text === "Now I don't know what to do...");
    h.ticks(f, 4); // the fade in
    free(f, what);
  }
});

test("saved inside a copy by a server that stopped, the player comes back beside the curator", async (t) => {
  const f = E.actor(t, { stage: 30, at: [3258, 3449, 0], attributes: { [ATTR("scene-exit")]: EXIT } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.deepEqual([tile(f.player), f.player.getAttribute(ATTR("scene-exit"))], [EXIT, null]);
});

test("scene windows and same-turn answers leave no scene behind", async (t) => {
  for (const target of E.MODALS) for (const type of [0, 3]) {
    const f = await begin(t);
    h.ticks(f, 6);
    const sender = f.player.getPacketSender();
    sender.sendSubInterface(target, 383, type);
    h.ticks(f, 5);
    assert.equal(sender.getSubInterfaceAt(target)?.groupId, 383);
    free(f, "modal");
  }
  for (const amount of [true, false]) {
    const f = await begin(t);
    h.ticks(f, 6);
    await E.answerPrompt(f, amount);
    await E.continueNow(f, 231);
    h.ticks(f, 5);
    free(f, "prompt");
    assert.equal(words(f), "");
  }
});

for (const group of [231, 219]) for (const type of [null, 0, 3]) {
  // A make menu over the scene's chat ends the scene, whose teleport out of its copy closes the menu at once.
  const replacement = type === null ? -1 : 383;
  test(`stale scene reply ${group} ${type === null ? "after a make menu the scene's teleport closed does nothing" : "leaves 383 usable"} (type ${type ?? "make"})`, async (t) => {
    const f = await begin(t), sender = f.player.getPacketSender();
    if (group === 219) await toMenu(f);
    else h.ticks(f, 6);
    assert.equal(chat(f), group);
    const target = (162 << 16) | 568, was = E.progress(f);
    let made;
    if (type === null) E.make(f, (item, amount) => { made = [item, amount]; }, replacement);
    else sender.sendSubInterface(target, 383, type);
    const mount = sender.getSubInterfaceAt(target);
    if (group === 231) await E.continueNow(f, group);
    else {
      await send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
      f.connection.processTurnPackets();
    }
    h.ticks(f, 5);
    free(f, "stale reply");
    assert.deepEqual(E.progress(f), was);
    if (type === null) {
      // A late click on the closed menu makes nothing.
      assert.equal(chat(f), replacement);
      await h.dispatch(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 });
      assert.equal(made, undefined);
    } else {
      assert.equal(chat(f), replacement);
      assert.equal(sender.getSubInterfaceAt(target), mount);
      sender.closeSubInterfaceMount(mount);
      assert.equal(chat(f), -1);
    }
  });
}

test("a real forced move stops the scene before the landing", async (t) => {
  const f = await begin(t);
  h.ticks(f, 6);
  E.force(f);
  h.tick(f);
  free(f, "forced");
});

test("a make menu closes with the scene's teleport out of its copy, and stays over the black return", async (t) => {
  for (const returning of [false, true]) {
    const f = await begin(t);
    if (returning) {
      await MOMENTS["the last dark"](f);
      h.tick(f);
      assert.deepEqual(tile(f.player), EXIT);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
      await CLICKS.Escape(f);
      f.connection.processTurnPackets();
      assert.equal(chat(f), 229);
    } else h.ticks(f, 6);
    E.make(f, undefined, returning ? 270 : -1);
    h.ticks(f, 8);
    free(f, "make");
    assert.equal(chat(f), returning ? 270 : -1);
  }
});

test("a teleport during the return cannot fade another scene in", async (t) => {
  const f = await begin(t);
  await MOMENTS["the last dark"](f);
  h.tick(f);
  E.place(f, E.LUMBRIDGE);
  const sender = f.player.getPacketSender(), replacement = sender.mountSubInterface(FADE, 174, 1);
  h.ticks(f, 8);
  assert.equal(sender.getSubInterfaceAt(FADE), replacement);
  assert.deepEqual([tile(f.player), words(f)], [E.LUMBRIDGE, ""]);
});

// [player animation, argument, Haig animation, reply] across A, B and N.
const ARGUMENTS = [
  [589, "How would you feel if someone came in here and stole all your stuff?", 610, "Well, I'd feel terrible! Wait..."],
  [588, "Just give it back already!", 610, "No! You have no idea what you're asking me!"],
  [589, "I thought archaeology was cool. I didn't realise it was just thieving!", 611, "Archaeology is cool! This was just an exceptional circumstance..."],
  [588, "A real historian would never steal!", 610, "Believe me, 'real' historians have done far worse."],
  [589, "Do your colleagues know what you've done? What do they think?", 611, "I... haven't had time to inform them yet. But I will! I just have to get my story straight..."],
  [588, "You're supposed to protect history, not steal it!", 611, "Sometimes protecting history means taking... unconventional measures."],
  [588, "Nobody wants to see stolen goods on display!", 611, "That's why I put it in storage! No, wait, that's not what I meant!"],
  [588, "Do you really think you did the right thing?", 610, "I had no other choice. I couldn't just stand by!"],
  [589, "Did you know Varlamore sends thieves to the Colosseum?", 610, "But I'm no thief! Give me a chance to explain..."],
  [588, "You've committed a crime.", 610, "I have not! Just give me a chance to explain!"],
  [588, "How will Varlamorians learn their history now?", 611, "Well, they can always come visit. Or perhaps we can arrange a loan?"],
  [588, "Varlamore might close their lands again after this.", 611, "Better that than the loss of a priceless artefact! It's not my fault they didn't look after it."],
  [588, "You're setting a terrible example.", 611, "Oh dear... Children! Pay no attention to this loud, dramatic argument!"],
  [588, "You're not above the law! You stole this stuff!", 610, "It's more complicated than that!"],
  [588, "I guess you were just in it for the glory, were you?", 611, "That's not true! I mean, I am better than this. I mean... oh, I'm all mixed up."],
  [588, "Stealing is against the law!", 610, "Well, sometimes the law is wrong!"],
  [588, "Are you even a real historian, or just a petty criminal?", 611, "Of course I'm a real historian! This just isn't my finest moment..."],
  [589, "Think of the Varlamorian children who won't get to see this artefact.", 611, "Now that's not true! They can see it any time they visit Varrock, for free!"],
];

test("all recorded argument and reply heads, including the +14 rise at caac6192 t26521", async (t) => {
  const random = Math.random, remaining = new Map(ARGUMENTS.map((entry) => [entry[1], entry]));
  t.after(() => { Math.random = random; });
  const { headOf } = require("../plugins/quests/ethicallyacquired/ChatHeads.EthicallyAcquired");
  for (const lines of [LINES.opening, LINES.closing, LINES.story]) {
    for (const [, head, who, text] of lines) assert.equal(headOf(who, text), head, text);
  }
  for (let pass = 0; pass < 4 && remaining.size; pass++) {
    const f = await begin(t);
    Math.random = () => 0.5; // keep the Wiki's group order
    await toMenu(f);
    for (let i = 0; i < 19 && remaining.size && h.shown(f)?.who === "menu"; i++) {
      const menu = words(f).split("|"), was = varbit(f, VB.SHAME);
      const wanted = menu.find((option) => remaining.has(option));
      const pick = wanted ?? menu.find((option) => LOWERS.has(option) === (was > 50)) ?? menu[0];
      const glory = pick.startsWith("I guess you were");
      Math.random = () => glory ? 0.999 : 0;
      await h.choose(f, pick);
      const said = row(f);
      await h.continueLine(f);
      if (wanted) {
        const [head, text, replyHead, reply] = remaining.get(wanted);
        assert.deepEqual(said, [head, "player", text]);
        assert.deepEqual(row(f), [replyHead, "Curator Haig Halen", reply]);
        assert.deepEqual([headOf("player", text), headOf("Curator Haig Halen", reply)], [head, replyHead]);
        assert.equal(varbit(f, VB.SHAME) - was, Math.min(100 - was, glory ? 14 : 4));
        if (!glory || was <= 86) remaining.delete(wanted);
      }
      await h.continueLine(f);
    }
    f.player.getBank(0).open();
  }
  assert.deepEqual([...remaining.keys()], []);
});

// Run after `yarn build`: node --test tests/blood-moon-closed-talks.test.cjs
//
// The Blood Moon Rises: seven of its talks open by themselves and are the only way on. Escape, a click on an object or a
// step away closes any of them, on any page, and the player must be able to go on without a new login. Real quest plugin,
// player, cache, map and packets, in the server's order: tasks, then NPCs, then the player. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const Q = "quest.the_blood_moon_rises.";
const PAGE = "The Blood Moon Rises";
const VARROCK = (f) => { const l = f.player.getLocation(); return l.getX() > 3200 && l.getX() < 3230 && l.getY() > 3410 && l.getY() < 3440; };
const PREPARED = { introStarted: true, introComplete: true, gatherStarted: true, stewFed: true, safalaanAnswered: true,
  preparationsDiscussed: true, flail: true, stakes: true, stakesConversationComplete: true, veliafFirstTalkComplete: true,
  vanesculaTalkComplete: true, veliafFollowupComplete: true, sugadintiReady: true, ivanSareiIntroComplete: true };
const IVAN_HIDEOUT = 5049; // myq5_ivan_hideout, the multi on varbit 15467
let api;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3599, 9615], [3570, 3351], [2633, 7827], [2991, 7828], [2987, 7699], [3168, 7830], [3168, 7855], [2975, 7687],
    [3605, 3416], [3541, 3257], [2976, 7452], [3490, 9631], [3213, 3424], [3161, 7710]], { definitions: true });
  api = h.PM.createApi("BloodMoonClosedTalks");
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const native = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 15464).at(-1)?.args[1];
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const text = (f) => h.shown(f)?.text ?? null;
const mine = (f) => [...h.core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player);
const named = (f, name) => mine(f).find((n) => n.getCurrentDefinition(f.player)?.getName?.() === name);

/** One server tick: the tasks, the NPCs' areas, then the player. */
function turn(f, count = 1) {
  const { TaskManager } = h.core;
  for (let i = 0; i < count; i++) {
    TaskManager.process();
    for (const npc of mine(f)) AreaManager.process(npc);
    h.PM.emitPlayerProcess({ player: f.player });
    const process = TaskManager.process;
    TaskManager.process = () => {};
    try { h.tick(f); } finally { TaskManager.process = process; }
    f.player.setNeedsPlacement(false); // the player update's
  }
}
const until = (f, done, limit = 160) => { for (let i = 0; i < limit && !done(); i++) turn(f); assert.ok(done(), `not reached; ${at(f)}, "${text(f)}"`); };
const start = (f, npcId, variant) => h.QuestRuntime.startTranscript(api, f.player, npcId, PAGE, variant);

function hero(t, options) {
  const f = h.actor(t, options);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(99);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  turn(f, 2);
  return f;
}
function login(f) {
  const event = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogout(event);
  f.player.getPrivateArea?.()?.leave(f.player, true);
  f.player.getPacketSender().sendInterfaceRemoval(); // a new login has no talk open
  h.PM.emitPlayerLogin(event);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  turn(f, 2);
}
const besieged = (t, phase, tile) => hero(t, { at: tile, stage: 70, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL, h.core.ItemIdentifiers.BLISTERWOOD_STAKE],
  attributes: { [`${Q}preparations`]: PREPARED, [`${Q}preparations-complete`]: true, [`${Q}siege-defence`]: { phase, integrity: 0, qualified: true } } });
const preparing = (t, prep, tile) => hero(t, { at: tile, stage: 60, attributes: { [`${Q}preparations`]: prep } });

/** The ways a player closes a talk: Escape, the nearest object with an option, a step. */
const CLOSE = {
  escape: () => ({ type: "interface_close" }),
  object(f) {
    const l = f.player.getLocation();
    let best = null;
    for (let dx = -12; dx <= 12; dx++) for (let dy = -12; dy <= 12; dy++) {
      const far = Math.max(Math.abs(dx), Math.abs(dy));
      if (best && best.far <= far) continue;
      for (const object of h.core.MapObjects.getObjectsAt(new h.core.Location(l.getX() + dx, l.getY() + dy, l.getZ()), f.player.getPrivateArea?.() ?? null) ?? []) {
        if (h.core.ObjectDefinition.forPlayer(object.getId(), f.player)?.getInteractions?.()?.[0]) best = { object, far };
      }
    }
    const tile = best?.object.getLocation() ?? l;
    return { type: "object_option", id: best?.object.getId() ?? 1, x: tile.getX(), y: tile.getY(), clickType: 1 };
  },
  step: (f) => ({ type: "move", worldX: f.player.getLocation().getX() + 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false }),
};

/** Each talk: how it opens, its first line and, if its second half opens on its own, that one's; where it leads. */
const TALKS = {
  "Lowerniel's speech in Darkmeyer's courtyard": {
    async open(t) {
      const f = h.actor(t, { at: [3599, 9615, 0], stage: 20, attributes: { [`${Q}hideout-shrine-inspected`]: true, [`${Q}hideout-ivan-packed`]: true } });
      const { Equipment: E, Item, ItemIdentifiers: I } = h.core, worn = f.player.getEquipment();
      for (const [slot, id] of [[E.BODY_SLOT, I.VYRE_NOBLE_TOP], [E.LEG_SLOT, I.VYRE_NOBLE_LEGS], [E.FEET_SLOT, I.VYRE_NOBLE_SHOES]]) worn.setItem(slot, new Item(id));
      const line = { player: f.player, text: "Alright... To Darkmeyer then.", step: { speaker: "Ivan Strom" }, pages: [] };
      h.PM.emitCustomEvent("npc-dialogue:line", line);
      line.after();
      until(f, () => text(f));
      return f;
    },
    first: "It has been a long time since I last stood", held: true,
    leads: (f) => native(f) === 12 && !held(f),
  },
  "the ambush after the forest": {
    async open(t) {
      const f = hero(t, { at: [2991, 7828, 0], stage: 50, attributes: { [`${Q}first-blood-defeated`]: true,
        [`${Q}blood-hunt`]: { drawbridgeRepaired: true, cogHandedIn: true, nativeStage: 96, firstBloodThresholdReached: true, firstBloodDefeated: true } } });
      return f;
    },
    first: "I must confess human, you fight well.", then: "And so we properly meet at last.", held: true, // the ambush cutscene holds the player (p2 ticks 835-1027)
    leads: (f) => h.stage(f) === 60,
  },
  "the mysterious woman outside the hideout": {
    open: async (t) => preparing(t, { introStarted: true }, [2987, 7699, 0]),
    first: "Are you alright?", then: "And so we properly meet at last.",
    leads: (f) => native(f) === 100 && at(f) === "3168,7830,1",
  },
  "Sarei's order to fall back from the bridge": {
    async open(t) {
      const f = besieged(t, "bridge", [3168, 7855, 1]);
      f.player.setAttribute(`${Q}siege-defence`, null);
      await h.dispatch(f, { type: "object_option", id: h.core.ObjectIdentifiers.DOORS_46, x: 3167, y: 7860, clickType: 1 });
      until(f, () => at(f) === "2975,7682,0");
      f.player.setAttribute(`${Q}siege-defence`, { ...f.player.getAttribute(`${Q}siege-defence`), shots: 3, qualified: true, hp: Array(8).fill(0) });
      until(f, () => text(f));
      return f;
    },
    first: "It's no use!", last: 1, held: true, // the fall-back cutscene holds the player (p2 ticks 2296-2451)
    leads: (f) => native(f) === 120 && at(f) === "3168,7855,1",
  },
  "the same order after a login, inside the palace": {
    async open(t) { const f = besieged(t, "fall-back", [3168, 7855, 1]); login(f); return f; },
    first: "It's no use!", last: 1, held: true,
    leads: (f) => native(f) === 120 && at(f) === "3168,7855,1",
  },
  "Lowerniel at 58% in the palace hall": {
    async open(t) {
      const f = besieged(t, "breach", [3168, 7853, 1]);
      h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "Xz7d4O" });
      turn(f);
      named(f, "Lowerniel Drakan").setHitpoints(1740);
      until(f, () => text(f));
      return f;
    },
    first: "The portal is ready, my lady!", held: true, // the portal-ready shot holds the hall (p3 ticks 1668-1732)
    leads: (f) => h.stage(f) === 80,
  },
  "the Wyrd breaking free": {
    async open(t) {
      const f = hero(t, { at: [3541, 3257, 0], stage: 80, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL],
        attributes: { [`${Q}theatre-native-stage`]: 142, [`${Q}tob-challenge`]: { started: true, completed: true } } });
      start(f, h.core.NpcIdentifiers.VELIAF_HURTZ, "fighting-wyrds-talking-to-veliaf-outside-the-ruins");
      for (let i = 0; i < 60 && h.stage(f) !== 90; i++) { if (text(f)) await h.continueLine(f); else turn(f); }
      until(f, () => text(f));
      return f;
    },
    first: "Veliaf!", // not held: the lab-reveal shot stops at the fight's start step (4G5OZg)
    leads(f) { turn(f, 6); return !text(f) && wyrdAttacks(f); },
  },
  "Lowerniel's words at the gathering": {
    async open(t) {
      const f = hero(t, { at: [3490, 9631, 0], stage: 96, attributes: { [`${Q}wyrd-defeated`]: true, [`${Q}final-native-stage`]: 152 } });
      await toGathering(f);
      return f;
    },
    first: "And so the time has finally arrived.", held: true,
    leads: (f) => native(f) === 154 && !held(f),
  },
};

/** Sugadinti leads the player from the cellar to the courtyard. */
async function toGathering(f) {
  until(f, () => named(f, "Sugadinti Vitur"));
  await h.talk(f, named(f, "Sugadinti Vitur"));
  await h.continueLine(f);
  await h.choose(f, "I'm ready.");
  for (let i = 0; i < 60 && at(f) !== "3570,3351,0"; i++) { if (text(f)) await h.continueLine(f); else turn(f); }
  until(f, () => text(f));
}

/**
 * The fight is on: the Wyrd has broken free and come after the player. It sends no message (live sends none), and its
 * attacks are its area's own, so it has no combat target. Until the fight runs it stands on its spawn tile, (2972, 7455), with no
 * route; once it runs it routes after the player (this file's turns run the NPCs' areas, not their steps).
 */
function wyrdAttacks(f) {
  const area = f.player.getArea?.();
  const wyrd = area && mine(f).find((n) => n.getId() === h.core.NpcIdentifiers.WYRD_8 && n.getArea?.() === area);
  if (!wyrd) return false;
  const l = wyrd.getLocation();
  return l.getX() !== 2972 || l.getY() !== 7455 || wyrd.getMovementQueue().size() > 0;
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: closed on its first or last page, the talk opens again and leads on`, async (t) => {
    const f = await talk.open(t);
    const opens = async (how, line) => {
      await f.connection.dispatch([CLOSE[how](f)]);
      turn(f, 3);
      assert.ok(text(f)?.startsWith(line), `${how}: "${line}" is open, not "${text(f)}"`);
      assert.equal(held(f), Boolean(talk.held), how);
    };
    assert.ok(text(f)?.startsWith(talk.first), text(f));
    for (const how of Object.keys(CLOSE)) await opens(how, talk.first);

    // Its pages, counted on another player who goes straight through.
    const other = await talk.open(t);
    let pages = 0;
    for (let idle = 0; idle < 12 && pages < 120 && h.shown(other)?.who !== "menu";) {
      if (!text(other)) { idle++; turn(other); continue; }
      idle = 0; pages++;
      await h.continueLine(other);
    }
    assert.ok(pages > 1, `${pages} pages`);

    const page = talk.last ?? pages - 1;
    for (const how of Object.keys(CLOSE)) {
      const g = await talk.open(t);
      for (let n = 0, i = 0; n < page && i < 200; i++) { if (text(g)) { await h.continueLine(g); n++; } else turn(g); }
      until(g, () => text(g), 12);
      const line = text(g), area = g.player.getArea(), tiles = [], moveTo = g.player.moveTo;
      g.player.moveTo = (to) => { tiles.push(to.getX()); return moveTo.call(g.player, to); };
      await g.connection.dispatch([CLOSE[how](g)]);
      turn(g, 3);
      const again = talk.then ?? talk.first;
      // A step the hold refuses leaves the page as it is.
      assert.ok(text(g)?.startsWith(again) || (talk.held && how === "step" && text(g) === line), `${how} on the last page: "${text(g)}"`);
      assert.equal(g.player.getArea(), area, `${how} on the last page: still in the same area`);
      assert.ok(tiles.every((x) => Math.abs(x - g.player.getLocation().getX()) < 20), `${how} on the last page: not sent out and back, ${tiles}`);
    }

    for (let i = 0; i < 200 && (text(f) || i < 1); i++) { if (h.shown(f).who === "menu") break; await h.continueLine(f); for (let j = 0; j < 8 && !text(f); j++) turn(f); }
    assert.ok(talk.leads(f), `leads on: ${at(f)}, stage ${h.stage(f)}/${native(f)}, "${text(f)}"`);
  });
}

/** A real teleport tablet, tick by tick; the pages that were open on the way. */
async function teleport(f) {
  const tab = h.core.ItemIdentifiers.VARROCK_TELEPORT, inventory = f.player.getInventory();
  inventory.adds(tab, 1);
  await f.connection.dispatch([{ type: "item_action", itemId: tab, slot: inventory.getItems().findIndex((i) => i?.getId() === tab), clickType: 1 },
    { type: "widget_action", groupId: 149, widgetId: 149 << 16, slot: inventory.getItems().findIndex((i) => i?.getId() === tab), itemId: tab, buttonNum: 2 }]);
  const open = [];
  for (let i = 0; i < 12; i++) { turn(f); if (text(f)) open.push(text(f)); }
  return open;
}

test("a teleport out of a held talk is refused while the cutscene holds, works after it lets go, and the fight can be had again", async (t) => {
  const siege = await TALKS["Lowerniel at 58% in the palace hall"].open(t);
  await teleport(siege); // the portal-ready shot holds the player: the tablet is refused
  assert.equal(at(siege), "3168,7853,1", "still in the hall");
  while (held(siege)) turn(siege);
  assert.deepEqual(await teleport(siege), []);
  assert.ok(VARROCK(siege), at(siege));
  assert.equal(h.stage(siege), 70);

  const wyrd = await TALKS["the Wyrd breaking free"].open(t);
  // The lab-reveal shot stopped when the fight began, so the tablet is not refused:
  // the player is in the live fight, not frozen under the shot.
  assert.equal(held(wyrd), false, "the shot does not hold the player through the fight");
  assert.deepEqual(await teleport(wyrd), []);
  assert.ok(VARROCK(wyrd), at(wyrd));
  assert.equal(h.stage(wyrd), 90);
  assert.ok(!wyrdAttacks(wyrd));
  wyrd.player.moveTo(new h.core.Location(3541, 3257, 0));
  turn(wyrd, 2);
  await h.dispatch(wyrd, { type: "object_option", id: 61254, x: 3543, y: 3257, clickType: 1 });
  until(wyrd, () => wyrdAttacks(wyrd), 20); // the old lab's entrance leads back in
  turn(wyrd, 5);
  assert.equal(held(wyrd), false);

  const woods = await TALKS["the ambush after the forest"].open(t);
  await teleport(woods); // the ambush scene holds the player: the tablet is refused
  assert.equal(at(woods), "2991,7822,0", "still at the ambush, where its walk ends");
  login(woods); // a logout ends the scene, and the ambush opens again on the way back in
  assert.ok(text(woods)?.startsWith("I must confess human"), "the ambush opens again after the login");
  woods.player.setAttribute(`${Q}slepe-story`, { refineryComplete: true });
  woods.player.moveTo(new h.core.Location(3161, 7712, 0));
  turn(woods);
  await h.dispatch(woods, { type: "object_option", id: 61216, x: 3161, y: 7710, clickType: 1 });
  until(woods, () => text(woods), 20);
  assert.ok(text(woods).startsWith("I must confess human"), "back through the portal it goes on");
});

test("a player taken out of the gathering before the fight is let go, and Sugadinti leads there again", async (t) => {
  const f = await TALKS["Lowerniel's words at the gathering"].open(t);
  f.player.moveTo(new h.core.Location(3490, 9631, 0));
  f.player.getPacketSender().sendInterfaceRemoval();
  turn(f, 2);
  assert.equal(held(f), false);
  assert.equal(text(f), null);
  await toGathering(f);
  assert.ok(text(f).startsWith("And so the time has finally arrived."));
});

test("Safalaan, once fed, stays the one Safalaan in the palace", async (t) => {
  const f = preparing(t, { introStarted: true, introComplete: true, gatherStarted: true }, [3158, 7841, 1]);
  const count = () => mine(f).filter((n) => n.getCurrentDefinition(f.player)?.getName?.() === "Safalaan Hallow").length;
  assert.equal(count(), 1);
  f.player.setAttribute(`${Q}preparations`, { ...f.player.getAttribute(`${Q}preparations`), stewFed: true });
  turn(f, 10);
  assert.equal(count(), 1);
});

test("back from Darkmeyer Ivan is in the hideout to talk to, until they meet in Slepe (rsprox 239/4288 ticks 1068-1341)", async (t) => {
  const { NpcIdentifiers: N } = h.core;
  const f = h.actor(t, { at: [3599, 9615, 0], stage: 25 });
  const sent = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 15467).at(-1)?.args[1];
  const ivan = h.spawn(f, IVAN_HIDEOUT, [3598, 9613, 0]);
  const shown = () => ivan.getCurrentDefinition(f.player)?.getId?.();
  assert.equal(sent(), 3);
  assert.equal(shown(), N.IVAN_STROM_12);
  await h.talk(f, ivan);
  assert.equal(text(f), "Are you okay, Ivan?");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.quest().setStage(f.player, 30);
  assert.equal(sent(), 4);
  assert.equal(shown(), N.IVAN_STROM_12);
  const said = await h.converse(f, () => h.talk(f, ivan));
  assert.ok(said.some((line) => line.endsWith("I'll be heading over to Slepe soon. I'll meet you outside the church there.")), said.join(" / "));
  f.player.setAttribute(`${Q}slepe-story`, { ivanMet: true });
  turn(f, 2);
  assert.equal(native(f), 18);
  assert.equal(sent(), 0);
});

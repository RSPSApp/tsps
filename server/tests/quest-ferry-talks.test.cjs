// Run after `yarn build`: node --test tests/quest-ferry-talks.test.cjs
// The last click of the talks that set off a quest's own crossing (`ferries:travel`, `ferries:beside`): one on the
// ferryman's travel option, as ferry-talk-last-click.test.cjs has it for the ferries' own talks. Real plugins, players
// and clicks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const UNREACHED = "I can't reach that!";
const EXILES = "the_fremennik_exiles", LUNAR = "lunar_diplomacy", DIVIDED = "a_kingdom_divided";
const FREMENNIK = ["fremennik_trials", "the_fremennik_isles"];
/**
 * talk: quest, stage, NPC id, his tile, the player's; `picks` in the menus on the way; `last`: the line or option clicked
 * last; `to`: where it lands; `scene`: the sail has a scene of its own, timed from the click, so nobody walks up first.
 */
const TALKS = {
  "Lokar, first": { key: LUNAR, stage: 20, npc: [3855, 2620, 3691, 0], at: [2620, 3690, 0], items: [9083], picks: ["Arrr! Yar! Let's be on our way, yar!"], last: "I suppose that will have to do.", to: [2213, 3794, 0], landed: 30, scene: true },
  "Lokar, out": { key: LUNAR, stage: 190, npc: [3855, 2620, 3691, 0], at: [2620, 3690, 0], picks: ["That's fine, I'm just going to Pirates' Cove."], to: [2213, 3794, 0] },
  "Lokar, back": { key: LUNAR, stage: 190, npc: [3855, 2213, 3793, 0], at: [2213, 3794, 0], picks: ["Can you take me back to Rellekka?"], to: [2621, 3686, 0] },
  "Bentley, round the island": { key: LUNAR, stage: 30, npc: [3857, 2222, 3796, 2], at: [2223, 3796, 2], items: [9083], picks: ["Can we sail to Lunar Isle now?"], last: "She's blowing a storm, cap'n! *Brarrrrrk*", circle: true, to: [2223, 3796, 2], landed: 40, scene: true },
  "Bentley, first": { key: LUNAR, stage: 120, npc: [3857, 2222, 3796, 2], at: [2223, 3796, 2], items: [9083], picks: ["Can we sail to Lunar Isle now?"], last: "Very well. It's off we go!", to: [2130, 3899, 2], landed: 125, scene: true },
  "Bentley, out": { key: LUNAR, stage: 190, npc: [3857, 2222, 3796, 2], at: [2223, 3796, 2], last: "Sure matey!", to: [2130, 3899, 2] },
  "Bentley, back": { key: LUNAR, stage: 190, npc: [3857, 2138, 3899, 2], at: [2137, 3899, 2], picks: ["Can you take me back to Rellekka please?"], last: "I'll take you as far as Pirates' Cove. You'll have to find the rest of the way back yourself.", to: [2224, 3796, 2] },
  "Jarvald, out": { key: EXILES, stage: 40, npc: [5937, 2621, 3683, 0], at: [2621, 3684, 0], picks: ["Please Jarvald, it's really important!"] },
  "Jarvald, back": { key: EXILES, stage: 40, npc: [10407, 2544, 3761, 0], at: [2544, 3760, 0], picks: ["Yes please."] },
  "Sailor, out": { key: EXILES, stage: 40, npc: [3936, 2629, 3693, 0], at: [2629, 3692, 0], picks: ["Please, I must get to Miscellania."] },
  "Sailor, back": { key: EXILES, stage: 40, npc: [3680, 2581, 3847, 0], at: [2581, 3846, 0], picks: ["Let's go!"] },
  "Haskell, out": { key: EXILES, stage: 130, npc: [9271, 2625, 3693, 0], at: [2625, 3692, 0], picks: ["Yes please."], to: [2472, 3994, 0] },
  "Haskell, back": { key: EXILES, stage: 130, npc: [9272, 2471, 3995, 0], at: [2472, 3995, 0], picks: ["Yes please."], to: [2625, 3692, 0] },
  "Torfinn, out": { key: EXILES, stage: 0, npc: [7504, 2640, 3697, 0], at: [2640, 3696, 0], done: [...FREMENNIK, "dragon_slayer_ii"], last: "Yes please." },
  "Torfinn, back": { key: EXILES, stage: 0, npc: [7505, 2278, 4034, 0], at: [2278, 4035, 0], done: [...FREMENNIK, "dragon_slayer_ii"], last: "Yes please." },
  Herbert: { key: DIVIDED, stage: 12, npc: [10933, 3053, 3247, 0], at: [3053, 3246, 0], done: [], picks: ["Can you take me somewhere?", "Travel to Port Piscarilius."], last: "As you wish." },
};

/** The player no port is open to just now (TeleportHandler.destinationAllowed). */
let closedTo = null;

before(async () => {
  h.key = EXILES;
  await h.setup(["2655,2964", ...new Set(Object.values(TALKS).flatMap(({ npc, to }) => [`${npc[1]},${npc[2]}`, ...(to ? [`${to[0]},${to[1]}`] : [])]))].map((at) => at.split(",").map(Number)), { definitions: true });
  h.PM.createApi("ClosedPortStandIn").onCanTeleport((event) => {
    if (event.player === closedTo) event.allow = false;
  });
});
after(() => h.teardown());

const tileOf = (npc) => { const l = npc.getLocation(); return { x: l.getX(), y: l.getY(), z: l.getZ() }; };
const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/** Up to the last click: the line it continues, or the option it picks. */
async function lastClick(t, talk) {
  h.key = talk.key;
  const f = h.actor(t, { stage: talk.stage, at: talk.at, done: talk.done ?? (talk.key === EXILES ? FREMENNIK : []), items: talk.items ?? [] });
  const [id, ...tile] = talk.npc;
  f.npc = h.spawn(f, id, tile);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  f.messages.length = 0;
  await h.talk(f, f.npc);
  const picks = talk.picks ?? [];
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    assert.ok(line, `${talk.key} ${talk.stage} ${id}: still talking; said ${JSON.stringify(f.said.map((s) => s.text))}`);
    if (line.who === "menu") {
      const pick = [...picks, talk.last].find((option) => line.text.split("|").includes(option));
      assert.ok(pick, `${talk.key} ${talk.stage} ${id}: one of ${JSON.stringify(picks)} in ${line.text}`);
      if (pick === picks.at(-1) && !talk.last) return Object.assign(f, { go: () => h.choose(f, pick) });
      await h.choose(f, pick);
      continue;
    }
    if (line.text === talk.last) return Object.assign(f, { go: () => h.continueLine(f) });
    await h.continueLine(f);
  }
  assert.fail("the last click never came");
}

/** Some ferries play their trip in an instance, from this x on. */
const INSTANCES = 6400;

/** The last click and what follows; true when the player set off. */
async function go(f, ticks = 30) {
  const from = String(place(f));
  let away = false;
  f.seen = new Set([from]);
  await f.go();
  for (let i = 0; i < ticks; i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
    else h.tick(f);
    if (place(f)[0] < INSTANCES) f.seen.add(String(place(f)));
    const [x, y, z] = place(f), [fx, fy, fz] = from.split(",").map(Number);
    if (Math.max(Math.abs(x - fx), Math.abs(y - fy)) > 8 || z !== fz) away = true;
  }
  return away;
}

const heard = (f, text) => f.messages.some((message) => message.text === text);

test("beside the ferryman the last click sails", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    const f = await lastClick(t, talk);
    const away = await go(f);
    if (!talk.circle) assert.ok(away, `${name}: under way`);
    if (talk.to) assert.deepEqual(place(f), talk.to, name);
    if (!talk.scene) assert.equal(f.seen.size, 2, `${name}: from the dock to the landing, once: ${[...f.seen].join(" ")}`);
    assert.equal(h.stage(f), talk.landed ?? talk.stage, name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
  }
});

test("a trip that doesn't go leaves the player and the quest where they are", async (t) => {
  const { TimerKey, Location } = h.core;
  const states = {
    moved: (f) => { const { x, y, z } = tileOf(f.npc); f.player.moveTo(new Location(x + 5, y, z)); h.ticks(f, 2); },
    held: (f) => f.player.getMovementQueue().setBlockMovement(true),
    closed: (f) => { closedTo = f.player; },
    stunned: (f) => f.player.getTimers().registers(TimerKey.STUN, 60),
  };
  for (const [name, talk] of Object.entries(TALKS)) {
    for (const [state, set] of Object.entries(states)) {
      // Haskell's boat and Bentley's own scenes aren't routes of the ferries, so no port is asked for.
      if (state === "closed" && (/Haskell/.test(name) || (talk.scene && /Bentley/.test(name)))) continue;
      const f = await lastClick(t, talk);
      const menu = state === "moved" ? h.MultiChatboxPrompt.getPending(f.player) : null;
      if (state === "moved") assert.equal(!!menu, !talk.last, `${name}: expected final click`);
      set(f);
      const at = place(f);
      if (menu) {
        // Moving closes an unanswered menu (235/03897 t78). A late answer must do nothing.
        const childIndex = menu.options.indexOf(talk.picks.at(-1)) + 1;
        assert.ok(childIndex > 0, name);
        assert.equal(h.shown(f), null, `${name}: movement closed the menu`);
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex }]);
        for (let i = 0; i < 30; i++) {
          h.tick(f);
          assert.deepEqual(place(f), at, `${name}: late answer at tick ${i + 1}`);
        }
        assert.equal(heard(f, UNREACHED), false, name);
      } else if (h.shown(f)) await go(f);
      closedTo = null;
      assert.deepEqual(place(f), at, `${name}, ${state}`);
      assert.equal(h.stage(f), talk.stage, `${name}, ${state}`);
      assert.equal(h.shown(f), null, `${name}, ${state}: the talk is over`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), state === "held", `${name}, ${state}`);
      if (state === "moved" && !menu) assert.ok(heard(f, UNREACHED), name);
      if (state === "stunned") assert.ok(heard(f, "You're stunned!"), name);
    }
  }
});

test("a ferryman a step away is walked up to, or sails at once where the sail has its own scene", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    let walked = 0;
    for (const [dx, dy] of [[0, 2], [2, 0], [0, -2], [-2, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const [x, y, z] = talk.at, tile = new h.core.Location(x + dx, y + dy, z);
      if (h.core.RegionManager.blocked(tile, null)) continue;
      const f = await lastClick(t, talk);
      f.npc.moveTo(tile);
      h.tick(f);
      if (h.core.PathFinder.reachedEntity(f.player, f.npc) || (await go(f, 40)) !== true) continue;
      walked++;
      if (talk.to) assert.deepEqual(place(f), talk.to, name);
      assert.equal(h.stage(f), talk.landed ?? talk.stage, name);
      break;
    }
    if (!talk.circle) assert.ok(walked, `${name}: sails`);
  }
});

/** Further off than a talk reaches. */
const FAR = [4, 5, 6].flatMap((n) => [[n, 0], [-n, 0], [0, n], [0, -n], [n, 1], [n, -1], [-n, 1], [-n, -1], [1, n], [-1, n], [1, -n], [-1, -n], [n, n], [-n, n], [n, -n], [-n, -n]]);

test("a ferryman who has wandered off still sails for a player who stayed where the talk began", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    if (name === "Lokar, back") continue; // his bit of deck is too small to wander off on
    let sailed = false;
    for (const [dx, dy] of FAR) {
      const [x, y, z] = talk.at, tile = new h.core.Location(x + dx, y + dy, z);
      if (h.core.RegionManager.blocked(tile, null)) continue;
      const f = await lastClick(t, talk);
      f.npc.moveTo(tile);
      h.tick(f);
      if (!(sailed = (await go(f, 40)) || talk.circle)) continue;
      if (talk.to) assert.deepEqual(place(f), talk.to, name);
      assert.equal(h.stage(f), talk.landed ?? talk.stage, name);
      break;
    }
    assert.ok(sailed, `${name}: sails`);
  }
});

test("beside a ferry of 5x5 tiles, the ogre boat, is beside any of them", (t) => {
  h.key = EXILES;
  for (const [at, goes] of [[[2659, 2963, 0], true], [[2660, 2966, 0], true], [[2652, 2964, 0], true], [[2663, 2963, 0], false], [[2651, 2964, 0], false]]) {
    const f = h.actor(t, { at, done: [] });
    const npc = h.spawn(f, 6260, [2655, 2964, 0]);
    h.ticks(f, 1);
    const request = { player: f.player, npc, stay: true, action: () => {} };
    h.PM.emitCustomEvent("ferries:beside", request);
    assert.equal(request.handled, goes, String(at));
    assert.equal(heard(f, UNREACHED), !goes, String(at));
  }
});

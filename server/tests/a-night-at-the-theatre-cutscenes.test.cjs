// Run after a build: node --test --test-concurrency=1 tests/a-night-at-the-theatre-cutscenes.test.cjs
//
// A Night at the Theatre: Ranis' five memories and the final Verzik memory, as captured in
// RSProx leagues-v/rsprox-101-rev227 (ticks 23870-23936, 24380-24447 and its sequel, 24776-24847
// and its sequel, 27348-27453). Real Player, plugins, cache and map (quest-capture-harness): each
// hand-in is talked through from the Mysterious Stranger at Ver Sinhaza, the memory plays with the
// captured cameras in a copy of its Theatre room, and the player comes back beside her with the
// stage the hand-in always ended at. One memory is interrupted mid-scene and must leave the stage
// where the hand-in left it, camera and controls released.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STRANGER = 10875; // at Ver Sinhaza (3673,3223)
const AT = [3672, 3223, 0];
let core, I;

before(async () => {
  h.key = "a_night_at_the_theatre";
  await h.setup([[3672, 3223], [3170, 4447], [3290, 4438], [3296, 4246], [3273, 4326], [3170, 4384], [3168, 4321], [3295, 5914]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
const SLOT_161_1 = (161 << 16) | 1;

function actor(t, options) {
  const f = h.actor(t, { done: ["taste_of_hope"], at: AT, ...options });
  const sender = f.player.getPacketSender();
  f.cameras = [];
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendSong"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.cameras.push({ tick: f.tick, name, args }); return original(...args); };
  }
  // Interface slot 161:1 carries both the memory fades (174) and the ToB lobby party panel:
  // record every mount and close on it, in tick order.
  f.slot = [];
  for (const name of ["mountSubInterface", "closeSubInterface", "closeSubInterfaceMount", "sendSubInterface"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.slot.push({ tick: f.tick, name, args }); return original(...args); };
  }
  h.spawn(f, STRANGER, [3673, 3223, 0]);
  return f;
}

const xyz = (loc) => [loc.getX(), loc.getY(), loc.getZ()];
/** Where the player stands, as the capture's source tile inside the copy. */
const sourceTile = (f) => {
  const area = f.player.getArea();
  return xyz(typeof area?.toSource === "function" && area.contains?.(f.player.getLocation())
    ? area.toSource(f.player.getLocation()) : f.player.getLocation());
};
const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && (id === undefined || npc.getId() === id));
const moves = (f) => f.cameras.filter((c) => c.name === "sendCameraMoveTo").map((c) => c.args);
const looks = (f) => f.cameras.filter((c) => c.name === "sendCameraLookAt").map((c) => c.args);
const away = (f) => f.player.getPacketSender().getVarbit(542) === 0 && f.cameras.some((c) => c.name === "sendCameraReset");

/**
 * Talks through one conversation: continues every line (the memory lines included), answers menus
 * from `picks`, and ticks through the held moments between lines. `watch(shown)` may assert or
 * return "stop" to end the drive early (the interruption).
 */
async function converse(f, picks = [], watch = null) {
  const queue = [...picks];
  // No line shows while a memory holds the chat (the longest held moment is the first
  // memory's 22-tick intro), and none shows ever again once the chat has closed.
  let idle = 0;
  for (let i = 0; i < 900; i++) {
    const shown = h.shown(f);
    if (watch && watch(shown) === "stop") return;
    if (!shown) { if (++idle > 60) return; h.tick(f); continue; }
    idle = 0;
    if (shown.who === "menu") {
      const pick = queue.shift();
      if (!pick) return;
      await h.choose(f, pick);
    } else {
      await h.continueLine(f);
    }
  }
  assert.fail(`conversation never ended; stage ${h.stage(f)}, said ${JSON.stringify(f.said.slice(-4))}`);
}

async function talkHead(f, watch) {
  const npc = f.npcs[0];
  await h.talk(f, npc);
  await converse(f, ["I managed to recover Ranis' head.", "Nothing, thanks."], watch);
}

test("first memory: the Maiden's chamber (101 ticks 23870-23936), stage 14 -> 20", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  let staged = false;
  await talkHead(f, (shown) => {
    if (shown?.text?.startsWith("Do you have them?")) {
      staged = true;
      assert.deepEqual(sourceTile(f), [3170, 4447, 0], "the player watches from the Maiden's chamber");
      assert.ok(owned(f, 11177).length, "Ranis is in the room");
      assert.ok(owned(f, 11173).length, "the Vyrewatch is in the room");
      assert.ok(owned(f, 11183).length, "the Maiden is in the room");
      assert.equal(f.player.getPacketSender().getVarbit(542), 1, "cutscene_status is on");
    }
  });
  assert.ok(staged, "the first memory played");
  assert.equal(h.stage(f), 20);
  assert.equal(f.player.getInventory().getAmount(I.RANIS_HEAD), 0, "the head was handed over");
  assert.deepEqual(xyz(f.player.getLocation()), AT, "back beside the Stranger");
  // The captured opening shot: move (3182,4449) look (3162,4446), heights 1200/1100 at 232/100.
  const first = moves(f).findIndex((args) => args[2] === 1200);
  assert.ok(first >= 0, `opening camera sent: ${JSON.stringify(moves(f))}`);
  assert.deepEqual([moves(f)[first][3].rate, moves(f)[first][3].rate2], [232, 100]);
  const look = looks(f)[first];
  assert.equal(look[2], 1100);
  assert.deepEqual([moves(f)[first][0] - look[0], moves(f)[first][1] - look[1]], [20, 3], "the captured offset from the Maiden");
  assert.ok(moves(f).some((args) => args[2] === 1290), "the close shot on Ranis and the Vyrewatch (3184,4449 -> 3184,4462 h390)");
  assert.ok(away(f), "camera reset and cutscene_status off on the way out");
});

test("second and third memories: Bloat's and the nylocas chamber, stage 30 -> 35", async (t) => {
  const f = actor(t, { stage: 30, items: [I.STRANGE_SPIDER_EGGS] });
  let second = false, third = false;
  await h.talk(f, f.npcs[0]);
  await converse(f, ["I found some of those eggs.", "Nothing, thanks."], (shown) => {
    if (shown?.text?.startsWith("Bloat?")) {
      second = true;
      assert.deepEqual(sourceTile(f), [3290, 4438, 0]);
      assert.ok(owned(f, 11184).length, "Pestilent Bloat is lumbering");
      assert.ok(owned(f, 11188).length, "the Athanatos waits at the east wall");
    }
    if (shown?.text?.startsWith("My my")) {
      third = true;
      assert.deepEqual(sourceTile(f), [3296, 4246, 0]);
      assert.ok(owned(f, 11185).length, "the Vasilias has risen");
    }
  });
  assert.ok(second && third, "both egg memories played");
  assert.equal(h.stage(f), 35);
  assert.deepEqual(xyz(f.player.getLocation()), AT);
  assert.ok(moves(f).some((args) => args[2] === 1010), "Bloat's chamber opening height (3290,4457 -> 3290,4432 h10)");
  assert.ok(moves(f).some((args) => args[2] === 740), "the nylocas chamber camera (3283,4248 -> 3298,4248 h440)");
  assert.equal(looks(f).find((args) => args[2] === 10)?.[2], 10);
  assert.ok(away(f));
});

test("fourth and fifth memories: Sotetseg's and Xarpus' chambers, stage 44 -> 56", async (t) => {
  const f = actor(t, { stage: 44, items: [I.HESPORI_BARK] });
  let fourth = false, fifth = false, bitten = false;
  await h.talk(f, f.npcs[0]);
  await converse(f, ["I found a hespori.", "Nothing, thanks."], (shown) => {
    if (shown?.text?.startsWith("Power over the Shadow Realm")) {
      fourth = true;
      assert.deepEqual(sourceTile(f), [3273, 4326, 0]);
      assert.ok(owned(f, 11186).length, "Sotetseg stalks the chamber");
    }
    if (shown?.text?.startsWith("The last King of the yarasa")) {
      fifth = true;
      assert.deepEqual(sourceTile(f), [3170, 4384, 1]);
      assert.ok(owned(f, 11187).length, "Xarpus presides");
    }
    if (shown?.text?.startsWith("Ouch!")) bitten = true;
  });
  assert.ok(fourth && fifth && bitten, "both bark memories played, bite included");
  assert.equal(h.stage(f), 56);
  assert.deepEqual(xyz(f.player.getLocation()), AT);
  assert.ok(moves(f).some((args) => args[2] === 610), "Sotetseg's chamber opening (3276,4318 -> 3282,4329 h430)");
  assert.ok(moves(f).some((args) => args[2] === 780), "Xarpus' chamber opening (3170,4385 -> 3170,4396 h560)");
  assert.ok(away(f));
});

test("final memory: Verzik explodes, the threshold, completion at stage 80", async (t) => {
  const f = actor(t, { stage: 78 });
  let chamber = false, exploded = false, threshold = false;
  await h.talk(f, f.npcs[0]);
  await converse(f, ["Did you manage to get any useful memories from Verzik?", "Nothing, thanks."], (shown) => {
    if (shown?.text?.startsWith("Doctor... are you still there?")) {
      chamber = true;
      assert.deepEqual(sourceTile(f), [3168, 4321, 0]);
      assert.ok(owned(f, 11179).length, "Verzik hangs from the ceiling");
      assert.ok(owned(f, 11180).length, "Vulcan Orvoros is with her");
    }
    if (shown?.text?.startsWith("What...")) {
      exploded = true;
      assert.ok(owned(f, 11181).length, "the Nylocas Queen stands in her place");
      assert.equal(owned(f, 11179).length, 0, "Verzik is gone");
    }
    if (shown?.text?.startsWith("Well this is weird.")) {
      threshold = true;
      assert.deepEqual(sourceTile(f), [3295, 5914, 1], "the mind threshold");
      assert.ok(owned(f, 10877).length, "the Stranger is with the player");
    }
  });
  // Completion can outrun the threshold's fade back by a tick or two; let it land.
  for (let i = 0; i < 20 && xyz(f.player.getLocation()).join() !== AT.join(); i++) h.tick(f);
  assert.ok(chamber && exploded && threshold, "the chamber, the explosion and the threshold all played");
  assert.equal(h.stage(f), 80, "the quest completed");
  assert.deepEqual(xyz(f.player.getLocation()), AT, "returned to Ver Sinhaza");
  assert.ok(moves(f).some((args) => args[2] === 870), "the chamber opening (3168,4304 -> 3168,4318 h470)");
  assert.ok(moves(f).some((args) => args[2] === 560), "the threshold camera (3286,5916 -> 3304,5916 h260)");
  assert.ok(f.cameras.some((c) => c.name === "sendSong" && c.args[0] === 702), "Verzik's chamber music");
  assert.ok(away(f));
  assert.ok(f.player.getInventory().getAmount(I.ANTIQUE_LAMP_23) >= 1, "the reward lamps were claimed");
});

test("an interrupted memory releases the player at the hand-in stage", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  await talkHead(f, (shown) => {
    if (!shown?.text?.startsWith("Do you have them?")) return;
    // The chat goes away under the playing memory: the scene must end, the camera and controls
    // come back, and the stage stays where the hand-in left it (14), ready to talk again.
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    for (let i = 0; i < 20 && sourceTile(f)[0] !== AT[0]; i++) h.tick(f);
    // Controls release a tick after the move back, so the lobby's zone hook still sees the scene.
    for (let i = 0; i < 3; i++) h.tick(f);
    assert.deepEqual(xyz(f.player.getLocation()), AT, "let out beside the Stranger");
    assert.equal(h.stage(f), 14, "the memory's closing step never ran");
    assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene_status restored");
    assert.ok(f.cameras.some((c) => c.name === "sendCameraReset"), "camera reset");
    // Other quests keep their own per-player NPCs (the Myreque hideout's); only the scene's cast must be gone.
    assert.equal(owned(f).filter((npc) => npc.__questSceneOwner === f.player).length, 0, "the scene's actors are gone");
    return "stop";
  });
});

test("a memory keeps the lobby party and its fades survive leaving and re-entering Ver Sinhaza", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  const party = Parties.create(f.player);
  t.after(() => party.dispose());
  const slot = () => f.slot.filter((e) => e.args[0] === SLOT_161_1);
  const fades = () => slot().filter((e) => e.name === "mountSubInterface" && e.args[1] === 174);
  await talkHead(f, (shown) => {
    if (!shown?.text?.startsWith("Do you have them?")) return;
    assert.equal(Parties.partyOf(f.player), party, "still in the party while the memory plays");
  });
  // Let the return fade finish and the lobby panel come back.
  for (let i = 0; i < 15; i++) h.tick(f);
  assert.equal(h.stage(f), 20);
  assert.equal(Parties.partyOf(f.player), party, "the party survives the memory");
  assert.ok(!f.messages.some((m) => String(m.text).includes("removed from your party")), "no lobby-leave removal line");
  const fadeOut = fades().find((e) => e.args[3]?.postScripts?.[0]?.args?.[1] === 200);
  const fadeIn = fades().find((e) => e.args[3]?.postScripts?.[0]?.args?.[3] === 170);
  assert.ok(fadeOut && fadeIn, `both fades mounted: ${JSON.stringify(fades())}`);
  const closedUnderFade = slot().filter((e) =>
    e.name === "closeSubInterface" && e.tick >= fadeOut.tick && e.tick <= fadeIn.tick);
  assert.deepEqual(closedUnderFade, [], "the lobby never closes the fade slot under a memory fade");
  const hudAfterFadeIn = slot().filter((e) =>
    e.name === "sendSubInterface" && e.args[1] === 28 && e.tick >= fadeIn.tick);
  assert.ok(hudAfterFadeIn.length, "the party panel is restored after the return fade");
  assert.ok(hudAfterFadeIn[0].tick >= fadeIn.tick + 3,
    `the panel waits for the fade-in to close (mounted tick ${hudAfterFadeIn[0].tick}, fade-in tick ${fadeIn.tick})`);
});

/** Talks into the first memory and stops there, the scene playing. */
async function intoFirstMemory(f) {
  await talkHead(f, (shown) => {
    if (shown?.text?.startsWith("Do you have them?")) return "stop";
  });
  assert.deepEqual(sourceTile(f), [3170, 4447, 0], "inside the first memory");
}

test("death in a memory applies the deferred lobby exit at respawn", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  const party = Parties.create(f.player);
  t.after(() => party.dispose());
  await intoFirstMemory(f);
  assert.equal(Parties.partyOf(f.player), party, "still in the party while the memory plays");
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40; i++) h.tick(f);
  assert.deepEqual(xyz(f.player.getLocation()), [3222, 3218, 0], "respawned outside Ver Sinhaza");
  assert.equal(Parties.partyOf(f.player) === null, true, "the deferred exit removed the player from the party");
  assert.ok(f.messages.some((m) => String(m.text).includes("You have left the lobby, so you have been removed from your party.")),
    `the normal lobby-leave line was sent: ${JSON.stringify(f.messages)}`);
  assert.equal(h.stage(f), 14, "the memory's closing step never ran");
});

test("death in a memory withdraws a lobby application at respawn", async (t) => {
  const leader = actor(t, { stage: 10 });
  const party = Parties.create(leader.player);
  t.after(() => party.dispose());
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  party.apply(f.player);
  await intoFirstMemory(f);
  assert.equal(Parties.applicationOf(f.player), party, "still applied while the memory plays");
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40; i++) h.tick(f);
  assert.deepEqual(xyz(f.player.getLocation()), [3222, 3218, 0], "respawned outside Ver Sinhaza");
  assert.equal(Parties.applicationOf(f.player) === null, true, "the deferred exit withdrew the application");
});

test("logout in a memory leaves the party, and logging back in does not restore it", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  const party = Parties.create(f.player);
  t.after(() => party.dispose());
  await intoFirstMemory(f);
  assert.equal(Parties.partyOf(f.player), party, "still in the party while the memory plays");
  f.player.onLogout();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 10; i++) h.tick(f);
  assert.equal(Parties.partyOf(f.player) === null, true, "the logout left the party");
  assert.ok(!f.messages.some((m) => String(m.text).includes("removed from your party")),
    "no lobby-leave line is sent to a logged-out player");
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const back = actor(t, { stage: 0, at: AT });
  PlayerSave.fromPlayer(f.player).applyToPlayer(back.player);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
  for (let i = 0; i < 10; i++) h.tick(back);
  assert.deepEqual(xyz(back.player.getLocation()), AT, "back beside the Stranger, where the logout saved them");
  assert.equal(Parties.partyOf(back.player) === null, true, "the party is not restored on login");
  assert.equal(h.stage(back), 14, "the memory's closing step never ran");
});

test("a server move out of a memory returns the player to Ver Sinhaza and keeps the party", async (t) => {
  const f = actor(t, { stage: 10, items: [I.RANIS_HEAD] });
  const party = Parties.create(f.player);
  t.after(() => party.dispose());
  await intoFirstMemory(f);
  // The server lifts the player out of the copy entirely (an admin move, not a walk).
  f.player.moveTo(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 20; i++) h.tick(f);
  assert.deepEqual(xyz(f.player.getLocation()), AT, "the ended memory puts them back beside the Stranger");
  assert.equal(Parties.partyOf(f.player), party, "back in Ver Sinhaza, the party survives");
  assert.ok(!f.messages.some((m) => String(m.text).includes("removed from your party")), "no lobby-leave removal line");
});

test("an interrupted fourth memory (stage 48) replays from the bark hand-in", async (t) => {
  const f = actor(t, { stage: 48 });
  let fourth = false, fifth = false;
  await h.talk(f, f.npcs[0]);
  await converse(f, ["I found a hespori.", "Nothing, thanks."], (shown) => {
    if (shown?.text?.startsWith("Power over the Shadow Realm")) {
      fourth = true;
      assert.deepEqual(sourceTile(f), [3273, 4326, 0]);
    }
    if (shown?.text?.startsWith("The last King of the yarasa")) fifth = true;
  });
  assert.ok(fourth && fifth, "both bark memories replay");
  assert.equal(h.stage(f), 56);
  assert.deepEqual(xyz(f.player.getLocation()), AT);
});

test("an interrupted fifth memory (stage 50) replays the fifth memory", async (t) => {
  const f = actor(t, { stage: 50 });
  let fifth = false;
  await h.talk(f, f.npcs[0]);
  await converse(f, ["I found a hespori.", "Nothing, thanks."], (shown) => {
    if (shown?.text?.startsWith("The last King of the yarasa")) {
      fifth = true;
      assert.deepEqual(sourceTile(f), [3170, 4384, 1]);
    }
  });
  assert.ok(fifth, "the fifth memory replays");
  assert.equal(h.stage(f), 56);
  assert.deepEqual(xyz(f.player.getLocation()), AT);
});

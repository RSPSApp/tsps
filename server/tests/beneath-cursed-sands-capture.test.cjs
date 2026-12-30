// Run after `yarn build`: node --test tests/beneath-cursed-sands-capture.test.cjs
// Beneath Cursed Sands (plugins/quests/beneathcursedsands) against the user's capture "BeneathCursedSands" (rev 243,
// the whole quest, t120-t9600): what each talk, click and scene shows and when its stage, bits and items change.
// Real Player, packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");

const AT = {
  jamila: [3311, 2779, 0], camp: [3378, 2792, 0], outer: [3326, 2741, 0], entry: [3348, 2759, 0], ruins: [3411, 2786, 0],
  pillar: [3417, 2847, 0], nardah: [3425, 2908, 0], river: [3353, 2921, 0], sophanem: [3280, 2772, 0],
};
let core, C;

before(async () => {
  h.key = "beneath_cursed_sands";
  await h.setup([...Object.values(AT).map(([x, y]) => [x, y]), [3340, 2725], [3357, 2711], [3437, 9245], [3400, 9248]]);
  core = h.core;
  C = require("../plugins/quests/beneathcursedsands/Common.BeneathCursedSands");
  // NPC stats and animations, as the server loads them.
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
after(() => h.teardown());

// The end of a world tick: queued hits land, deaths start from them, the player's own NPCs process and are local.
const baseTick = h.tick;
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
h.tick = (f) => {
  baseTick(f);
  HitQueue.processAll(h.core.World.processCycle);
  const owned = [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
  h.core.World.updateLocalNpcs(f.player, owned);
  for (const npc of owned) npc.setNeedsPlacement(false);
  // The player's own NPCs act as the world's NPC pass would: scene walks, fights.
  for (const npc of owned) if (npc.isRegistered?.()) npc.process();
  if (f.trail) { const l = f.player.getLocation(); f.trail.push({ tick: f.tick, x: l.getX(), y: l.getY(), z: l.getZ() }); }
};
function landHit(attacker, target, damage) {
  const hit = new h.core.PendingHit(attacker, target, h.core.CombatFactory.MELEE_COMBAT,
    { delay: 0, damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  target.getCombat().getHitQueue().addPendingHit(hit, 0);
}
const npcsNear = (f, id, range = 20) => [...h.core.World.getNpcs()].filter((npc) => npc && npc.isRegistered?.() && npc.getId() === id
  && npc.getLocation().getZ() === f.player.getLocation().getZ() && npc.getLocation().getDistance(f.player.getLocation()) <= range);
const tile = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** A scene ended clean (QuestScenes.end): minimap on, camera reset, the player free to walk. */
function endedClean(f, from = 0) {
  const later = f.calls.slice(from);
  const minimap = later.filter((c) => c.name === "sendVarbit" && c.args[0] === 6719).at(-1);
  assert.equal(minimap?.args[1] ?? 0, 0, "minimap restored");
  assert.ok(later.some((c) => c.name === "sendCameraReset"), "camera reset");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "movement free");
}

/** varp 3421's flag bits for `fields` ({ INVESTIGATED_CITIZENS: 1, ... }). */
const bits = (fields = {}) => Object.entries(fields).reduce((value, [name, v]) => (value | (v << C.FIELD[name][0])) >>> 0, 0);
function actor(t, where, { stage = 0, items = [], fields = {}, attributes = {}, spawn, spawnAt, levels = 75, offset = [1, 0] } = {}) {
  const at = Array.isArray(where) ? where : AT[where];
  const f = h.actor(t, { stage, at: [at[0] + offset[0], at[1] + offset[1], at[2]], items, done: ["contact"],
    attributes: { [C.STATE_ATTRIBUTE]: bits(fields), ...attributes } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.AGILITY, core.Skill.CRAFTING, core.Skill.FIREMAKING, core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE]) {
    skills.setMaxLevels(skill, levels);
    skills.setCurrentLevel(skill, levels, false);
  }
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  if (spawn) f.npc = h.spawn(f, spawn, spawnAt ?? at);
  // The scene packets the harness doesn't record: fades, minimap, camera, scripts.
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraReset", "closeSubInterfaceMount", "mountSubInterface", "sendClientScript", "sendInterfaceScript", "sendCamMoveTo", "sendCamLookAt", "sendCameraMoveTo", "sendCameraLookAt", "sendSong", "sendObject", "sendInterface"]) {
    if (typeof sender[name] !== "function") continue;
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => {
  const calls = f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id);
  return calls.length ? calls.at(-1).args[1] : undefined;
};
const opened = (f, id) => f.calls.some((c) => (c.name === "sendSubInterface" || c.name === "mountSubInterface" || c.name === "sendInterface") && c.args.includes(id));
const texts = (f, from = 0) => f.messages.slice(from).map((m) => m.text).filter((text) => !/music track/.test(text));
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item && item.getId() === id);
const itemOption = (f, id, option) => h.dispatch(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, option });
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

/** Continues lines until one starting with `text` is shown, answering menus from `picks`. */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    // The spirit's lines come styled (<col=000080>, split where the client breaks them): compare the plain text.
    if (line.who !== "menu" && line.text.replace(/<\/?col[^>]*>/g, "").replace(/ {2,}/g, " ").startsWith(text)) return line;
    if (line.who === "menu" && line.text.split("|").some((option) => option.startsWith(text))) return line;
    if (line.who === "menu") {
      assert.ok(queue.length, `menu "${line.text}" before "${text}"`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-4))}`);
}
/** Continues everything to the end (a scene's waits included). */
async function finish(f, picks = [], idleTicks = 8) {
  const queue = [...picks];
  for (let i = 0, idle = 0; i < 1500 && idle < idleTicks; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") { if (!queue.length) return; await h.choose(f, queue.shift()); } else await h.continueLine(f);
  }
}

// ---- the start (t143-t180) --------------------------------------------------------------------------------------

test("Jamila starts it: the ring is shown, the message slipped, stages 2 then 4 (t125, t132)", async (t) => {
  const f = actor(t, "jamila", { spawn: C.NPC.JAMILA });
  f.player.getPacketSender().sendVarbit(3275, 1);
  await h.talk(f, f.npc);
  await until(f, "Okay, let's have a look.", ["What's this special item?", "Yes."]);
  assert.equal(h.stage(f), C.STAGE.STARTED);
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.MESSAGE);
  assert.equal(count(f, C.ITEM.MESSAGE), 1);
  assert.ok(texts(f).some((text) => /started a new quest/.test(text)));
});

test("No. to the start prompt leaves the quest unstarted", async (t) => {
  const f = actor(t, "jamila", { spawn: C.NPC.JAMILA });
  f.player.getPacketSender().sendVarbit(3275, 1);
  await h.talk(f, f.npc);
  await finish(f, ["What's this special item?", "No."]);
  assert.equal(h.stage(f), C.STAGE.NOT_STARTED);
  assert.equal(count(f, C.ITEM.MESSAGE), 0);
});

test("a lost message is slipped again by Jamila (t170-t177: About that special item...)", async (t) => {
  const f = actor(t, "jamila", { stage: C.STAGE.READ, spawn: C.NPC.JAMILA });
  f.player.getPacketSender().sendVarbit(3275, 1);
  await h.talk(f, f.npc);
  await finish(f, ["About that special item..."]);
  assert.equal(count(f, C.ITEM.MESSAGE), 1);
  assert.equal(h.stage(f), C.STAGE.READ, "no stage change");
});

test("reading the message opens the note (291) and sets stage 6 (t153-t154)", async (t) => {
  const f = actor(t, "jamila", { stage: C.STAGE.MESSAGE, items: [C.ITEM.MESSAGE] });
  await itemOption(f, C.ITEM.MESSAGE, "Read");
  assert.ok(opened(f, 291), "note interface");
  assert.equal(h.stage(f), C.STAGE.READ);
});

// ---- Maisa at the camp (t300-t435) ------------------------------------------------------------------------------

test("Maisa at the camp: stage 8 then 10, and Let's go. opens the necropolis scene (t352, t381, t384-t435)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.READ, spawn: C.NPC.MAISA_CAMP });
  await h.talk(f, f.npc);
  await finish(f, ["I need to do something first."]);
  assert.equal(h.stage(f), C.STAGE.CAMP, `said ${JSON.stringify(f.said.slice(-3))}`);
  await h.talk(f, f.npc);
  await until(f, "Let's go.");
  await h.choose(f, "Let's go.");
  assert.equal(h.shown(f)?.text, "Let's go.", "t397: the player says it");
  await h.continueLine(f);
  for (let i = 0; i < 3; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.NECROPOLIS_SCENE, "t400, two ticks after the fade");
  assert.ok(opened(f, 174), "the fade overlay");
  await finish(f, [], 20);
  assert.equal(h.stage(f), C.STAGE.NECROPOLIS, JSON.stringify(f.said.slice(-6)));
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3326, 2740, 0], "t431 lands outside the necropolis");
  endedClean(f);
});

// ---- the necropolis and the head guard (t450-t1015) ----------------------------------------------------------------

test("a citizen's talk sets bcs_investigated_citizens (t503-t505)", async (t) => {
  const f = actor(t, [3333, 2730, 0], { stage: C.STAGE.NECROPOLIS, fields: { EXCAVATION: 1 }, spawn: 6193, offset: [0, 1] });
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(13845), 1, JSON.stringify([f.said, f.npc.getContentId(f.player), h.core.NpcDefinition.forId(f.npc.getContentId(f.player))?.getActions?.()]));
});

test("the blocked entry: its box, bcs_investigated_entry, and with the citizens done the guard scene (t530-t551)", async (t) => {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, fields: { INVESTIGATED_CITIZENS: 1 }, offset: [0, 0] });
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  assert.match(h.shown(f)?.text ?? "", /^The entrance is completely blocked\./);
  assert.equal(f.player.getPacketSender().getVarbit(13844), 1);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^Interesting\. I'd better report back to Maisa\./);
  await h.continueLine(f);
  for (let i = 0; i < 6; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.GUARD_SCENE, "t551");
  assert.ok(npcsNear(f, C.NPC.HEADGUARD_SCENE).length, "the head guard walks up (t551)");
});

test("the blocked entry without the citizens talked gives only its box", async (t) => {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, offset: [0, 0] });
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.NECROPOLIS);
  assert.equal(f.player.getPacketSender().getVarbit(13844), 1);
});

async function guardScene(t) {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, fields: { INVESTIGATED_CITIZENS: 1 }, offset: [0, 0] });
  f.player.setAttribute("admin:infinite-health", true);
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await finish(f, [], 12);
  return f;
}

test("Escape and a world click on a scene's line keep it: the arrival still ends at 14 (Ours)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.READ, spawn: C.NPC.MAISA_CAMP });
  await h.talk(f, f.npc);
  await finish(f, ["I need to do something first."]);
  f.trail = [];
  await h.talk(f, f.npc);
  await until(f, "Let's go.");
  await h.choose(f, "Let's go.");
  await drive(f, 60, () => inCopy(tile(f.player).reduce((p, v, i) => (p[["x", "y", "z"][i]] = v, p), {})) && !!h.shown(f));
  assert.ok(h.shown(f), "a line of the scene up");
  const [x, y] = tile(f.player);
  await f.connection.dispatch([{ type: "interface_close" }]);
  await f.connection.dispatch([{ type: "move", worldX: x + 3, worldY: y, modifierFlags: 0, run: false }]);
  h.tick(f);
  assert.ok(h.shown(f), "the line is still up");
  await finish(f, [], 20);
  assert.equal(h.stage(f), C.STAGE.NECROPOLIS, JSON.stringify(f.said.slice(-3)));
});

test("an NPC click during the guard scene's walk is refused: the walk ends on its tile (Ours)", async (t) => {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, fields: { INVESTIGATED_CITIZENS: 1 }, offset: [0, 0] });
  f.player.setAttribute("admin:infinite-health", true);
  f.trail = [];
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await drive(f, 60, () => f.trail.some(inCopy));
  h.tick(f);
  const citizen = C.NPC.CITIZEN_NOOP.flatMap((id) => npcsNear(f, id, 15))[0];
  assert.ok(citizen, "a citizen in reach");
  await f.connection.dispatch([{ type: "npc_option", index: citizen.getIndex(), clickType: 1 }]);
  h.ticks(f, 8);
  const start = f.trail.find(inCopy);
  // From the scene's 3346,2723 to its 3342,2727: four tiles NW.
  assert.deepEqual([tile(f.player)[0] - start.x, tile(f.player)[1] - start.y], [-4, 4], "on the scene's tile");
});

test("the guard scene plays to the fight: stage 18, the head guard to fight, camera and minimap back (t551-t583)", async (t) => {
  const f = await guardScene(t);
  assert.equal(h.stage(f), C.STAGE.GUARD_FIGHT, JSON.stringify(f.said.slice(-3)));
  const [guard] = npcsNear(f, C.NPC.HEADGUARD);
  assert.ok(guard, "bcs_necropolis_headguard_combat");
  assert.equal(guard.hasFlag("combat:smart-pathing"), true, "the Wiki: he routefinds (#7895's route-finder chase)");
  endedClean(f);
});

test("the head guard down: stage 20, and the aftermath ends at stage 22 (t932-t1015)", async (t) => {
  const f = await guardScene(t);
  const [guard] = npcsNear(f, C.NPC.HEADGUARD);
  landHit(f.player, guard, guard.getHitpoints());
  for (let i = 0; i < 12 && h.stage(f) < C.STAGE.GUARD_DEFEATED; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.GUARD_DEFEATED);
  await finish(f, [], 20);
  assert.equal(h.stage(f), C.STAGE.GUARD_TALKED, JSON.stringify(f.said.slice(-3)));
  endedClean(f);
});

// ---- the leads and the ruins (t1053-t1886) ------------------------------------------------------------------------

test("the necropolis entry: a two-tile crossing either way (t1139, t1592: seq 839, climbing_loop x3)", async (t) => {
  const f = actor(t, [3349, 2759, 0], { stage: C.STAGE.GUARD_TALKED, offset: [0, 0] });
  const from = f.calls.length;
  await h.clickObject(f, C.LOC.NECROPOLIS_ENTRY, [3348, 2759]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f.player), [3347, 2759, 0], JSON.stringify([f.animations, f.messages, f.calls.slice(from).map(c=>c.name)]));
  assert.ok(f.animations.some((a) => a.id === 839));
  assert.ok(f.calls.slice(from).some((c) => c.name === "sendSoundEffect" && c.args[0] === 2454));
  await h.clickObject(f, C.LOC.NECROPOLIS_ENTRY, [3348, 2759]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f.player), [3349, 2759, 0]);
});

test("Maisa's leads at the camp: stage 24, then she leaves the camp at stage 26 (t1483-t1544)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.GUARD_TALKED, spawn: C.NPC.MAISA_CAMP });
  await h.talk(f, f.npc);
  await until(f, "Maisa leaves the camp.");
  assert.equal(h.stage(f), C.STAGE.LEADS);
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.RUINS);
});

test("the camping equipment gives a tinderbox (t1551-t1554)", async (t) => {
  const f = actor(t, [3379, 2792, 0], { stage: C.STAGE.RUINS, offset: [0, 0] });
  await h.clickObject(f, C.LOC.CAMP_EQUIPMENT, [3379, 2791]);
  assert.match(h.shown(f)?.text ?? "", /^You find a tinderbox among the camping equipment\./);
  assert.equal(count(f, C.ITEM.TINDERBOX), 1);
});

test("the furnace: inspected (28), refuelled with coal (30), lit with the tinderbox (32) (t1692-t1724)", async (t) => {
  const f = actor(t, [3404, 2825, 0], { stage: C.STAGE.RUINS, items: [C.ITEM.COAL, C.ITEM.TINDERBOX], offset: [0, 0] });
  await h.clickObject(f, C.LOC.FURNACE, [3404, 2823]);
  assert.match(h.shown(f)?.text ?? "", /^It's an ancient furnace/);
  assert.equal(h.stage(f), C.STAGE.FURNACE_INSPECTED);
  await until(f, "Yes.");
  await h.choose(f, "No.");
  h.ticks(f, 2);
  await h.clickObject(f, C.LOC.FURNACE, [3404, 2823]);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), C.STAGE.FURNACE_FUELLED, "t1712");
  assert.equal(count(f, C.ITEM.COAL), 0);
  assert.match(h.shown(f)?.text ?? "", /^You refuel the furnace with coal\./);
  await h.continueLine(f);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  for (let i = 0; i < 8 && h.stage(f) < C.STAGE.FURNACE_LIT; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.FURNACE_LIT, "t1724");
  assert.ok(f.animations.some((a) => a.id === 733), "human_createfire");
});

test("the well's tablet (13847 1), reading it (2, stoneplaque 748), the dig (3) and the chest code 1118513 (4) (t1728-t1791)", async (t) => {
  const f = actor(t, [3402, 2828, 0], { stage: C.STAGE.FURNACE_LIT, items: [C.ITEM.SPADE], offset: [0, 0] });
  await h.clickObject(f, C.LOC.WELL, [3400, 2828]);
  await finish(f);
  assert.equal(count(f, C.ITEM.TABLET), 1, JSON.stringify([f.said, texts(f)]));
  assert.equal(f.player.getPacketSender().getVarbit(13847), 1);
  await itemOption(f, C.ITEM.TABLET, "Read");
  assert.ok(opened(f, 748));
  assert.equal(f.player.getPacketSender().getVarbit(13847), 2);
  f.player.moveTo(new core.Location(3411, 2786, 0));
  h.ticks(f, 2);
  await itemOption(f, C.ITEM.SPADE, "Dig");
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^You dig up an old chest\./);
  assert.equal(count(f, C.ITEM.CHEST), 1);
  await finish(f);
  // A wrong code first.
  await itemOption(f, C.ITEM.CHEST, "Open");
  f.player.getEnteredAmountAction?.()?.execute?.(1234567);
  await finish(f);
  assert.equal(count(f, C.ITEM.MOULD), 0, "a wrong code keeps it locked");
  await itemOption(f, C.ITEM.CHEST, "Open");
  const action = f.player.getEnteredAmountAction?.();
  assert.ok(action, "the count dialog");
  action.execute(1118513);
  for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^You unlock the chest and recover a scarab mould/);
  assert.equal(count(f, C.ITEM.MOULD), 1);
  assert.equal(count(f, C.ITEM.CHEST), 0);
  assert.equal(f.player.getPacketSender().getVarbit(13847), 4);
});

test("the mould on the lit furnace without an iron bar refuses, with one crafts the emblem (34) (t1809-t1831)", async (t) => {
  const f = actor(t, [3404, 2825, 0], { stage: C.STAGE.FURNACE_LIT, fields: { FOUND_MOULD: 4 }, items: [C.ITEM.MOULD], offset: [0, 0] });
  await h.clickObject(f, C.LOC.FURNACE, [3404, 2823], 2);
  await finish(f, ["Yes."]);
  assert.ok(f.said.some((s) => /^You need an iron bar to use the scarab mould\./.test(s.text)), JSON.stringify(f.said.slice(-3)));
  f.player.getInventory().add(new core.Item(C.ITEM.IRON_BAR, 1), true);
  await h.clickObject(f, C.LOC.FURNACE, [3404, 2823], 2);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  for (let i = 0; i < 8 && h.stage(f) < C.STAGE.EMBLEM; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.EMBLEM, "t1831");
  assert.equal(count(f, C.ITEM.EMBLEM), 1);
  assert.equal(count(f, C.ITEM.IRON_BAR), 0);
  assert.ok(f.animations.some((a) => a.id === 899), "human_furnace");
});

test("the pillar: found (13846), the emblem placed (36), turned to 15 and confirmed (38) (t1847-t1886)", async (t) => {
  const f = actor(t, [3417, 2848, 0], { stage: C.STAGE.EMBLEM, fields: { FOUND_MOULD: 4 }, items: [C.ITEM.EMBLEM], offset: [0, 0] });
  await h.clickObject(f, C.LOC.PILLAR, [3417, 2847]);
  assert.match(h.shown(f)?.text ?? "", /^It's an old pillar with a disc shaped gap/);
  assert.equal(f.player.getPacketSender().getVarbit(13846), 1);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  for (let i = 0; i < 10 && !opened(f, 750); i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.EMBLEM_PLACED);
  assert.equal(count(f, C.ITEM.EMBLEM), 0);
  assert.ok(opened(f, 750), "bcs_pillar");
  const button = (child) => f.connection.dispatch([{ type: "widget_action", widgetId: (750 << 16) | child, groupId: 750, childId: child, buttonNum: 1 }]);
  assert.equal(f.player.getPacketSender().getVarbit(13849), 3, "t1861: the emblem goes in at 3");
  for (let i = 0; i < 13; i++) await button(7);
  await button(8);
  h.tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(13849), 15);
  await button(9);
  for (let i = 0; i < 4; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.ENTRY_OPEN, "t1886");
});

test("using the scarab emblem on the pillar: first use sets 13846 and opens with the disc-gap mesbox, repeat goes straight to the choice (t9452-t9465)", async (t) => {
  const f = actor(t, [3417, 2848, 0], { stage: C.STAGE.EMBLEM, fields: { FOUND_MOULD: 4 }, items: [C.ITEM.EMBLEM], offset: [0, 0] });
  const useEmblem = async () => {
    await h.dispatch(f, { type: "item_on_object", objectId: C.LOC.PILLAR, x: 3417, y: 2847, itemId: C.ITEM.EMBLEM, slot: slotOf(f, C.ITEM.EMBLEM), widgetId: 149 << 16 });
    for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  };
  await useEmblem();
  assert.equal(h.shown(f)?.text, "There's a disc shaped gap on one side of the pillar.");
  assert.equal(f.player.getPacketSender().getVarbit(13846), 1, "t9456: discovery recorded as the box opens");
  await h.continueLine(f);
  await until(f, "Yes.");
  await h.choose(f, "No.");
  for (let i = 0; i < 5; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.EMBLEM, "declining keeps the emblem for another use");
  assert.equal(count(f, C.ITEM.EMBLEM), 1);

  await useEmblem();
  assert.notEqual(h.shown(f)?.text, "There's a disc shaped gap on one side of the pillar.",
    "t9463: a repeat use goes straight to the placement choice");
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  for (let i = 0; i < 10 && !opened(f, 750); i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.EMBLEM_PLACED);
  assert.equal(count(f, C.ITEM.EMBLEM), 0);
});

// ---- the tomb (t1886-t2739) ---------------------------------------------------------------------------------------

/** Into the tomb from the ruins; returns the copy's offset from the real tiles. */
async function intoTomb(t, opts) {
  const f = actor(t, [3412, 2848, 0], { offset: [0, 0], ...opts });
  f.player.setAttribute("admin:infinite-health", true);
  await h.clickObject(f, C.LOC.TOMB_ENTRANCE, [3408, 2847]);
  for (let i = 0; i < 8 && f.player.getLocation().getX() < 6400; i++) h.tick(f);
  const at = f.player.getLocation();
  f.off = [at.getX() - 3445, at.getY() - 9248];
  f.copy = ([x, y, z]) => [x + f.off[0], y + f.off[1], z];
  return f;
}

test("into the tomb: a copy at 3445,9248,2, bcs_found_tomb, stage 40 and the player's line (t1931-t1946)", async (t) => {
  const f = await intoTomb(t, { stage: C.STAGE.ENTRY_OPEN, items: [C.ITEM.TABLET, C.ITEM.MOULD] });
  assert.equal(f.player.getLocation().getZ(), 2);
  assert.equal(count(f, C.ITEM.TABLET) + count(f, C.ITEM.MOULD), 0, "the tablet and the mould go on the way in (t1942)");
  assert.ok(f.player.getLocation().getX() >= 6400, "an instance copy");
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.TOMB);
  assert.equal(f.player.getPacketSender().getVarbit(13848), 1);
  assert.equal(f.player.getPacketSender().getVarbit(4605), 1, "multiway (t1944)");
  assert.match(h.shown(f)?.text ?? "", /^Hello! You must be the scabarites/);
  assert.equal(npcsNear(f, C.NPC.SCARAB_MAGE).length, 2, "two scarab mages");
});

test("the tomb exit goes back to 3412,2848 (t1950-t1955)", async (t) => {
  const f = await intoTomb(t, { stage: C.STAGE.TOMB });
  await finish(f);
  await h.clickObject(f, C.LOC.TOMB_EXIT, f.copy([3446, 9248, 2]));
  for (let i = 0; i < 8 && f.player.getLocation().getX() > 6400; i++) h.tick(f);
  assert.deepEqual(tile(f.player), [3412, 2848, 0]);
  endedClean(f);
});

test("both mages dead: stage 42; the stairs down: 44 (t2092, t2168)", async (t) => {
  const f = await intoTomb(t, { stage: C.STAGE.TOMB });
  await finish(f);
  for (const mage of npcsNear(f, C.NPC.SCARAB_MAGE)) landHit(f.player, mage, mage.getHitpoints());
  for (let i = 0; i < 12 && h.stage(f) < C.STAGE.MAGES_DEAD; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.MAGES_DEAD);
  await h.clickObject(f, C.LOC.STAIRS_DOWN, f.copy([3437, 9242, 2]));
  h.ticks(f, 3);
  assert.equal(h.stage(f), C.STAGE.LOWER_FLOOR);
  assert.deepEqual(tile(f.player), f.copy([3438, 9242, 0]), "t2168");
  await h.clickObject(f, C.LOC.STAIRS_UP, f.copy([3438, 9243, 0]));
  h.ticks(f, 3);
  assert.deepEqual(tile(f.player), f.copy([3437, 9245, 2]));
});

test("the levers: the first starts the ticking, the second in time opens the way (46); too late resets (t2290-t2476)", async (t) => {
  const f = await intoTomb(t, { stage: C.STAGE.LOWER_FLOOR });
  await finish(f);
  f.player.moveTo(new core.Location(...f.copy([3438, 9225, 0])));
  h.ticks(f, 2);
  await h.clickObject(f, C.LOC.LEVER_OFF, f.copy([3439, 9225, 0]));
  assert.match(h.shown(f)?.text ?? "", /^As you pull the lever, you hear a strange ticking sound\./);
  await finish(f);
  const from = f.messages.length;
  h.ticks(f, 105);
  assert.ok(texts(f, from).some((text) => /^The ticking stops and you hear a rumbling sound/.test(text)), "t2391: 101 ticks");
  await h.clickObject(f, C.LOC.LEVER_OFF, f.copy([3439, 9225, 0]));
  await finish(f);
  f.player.moveTo(new core.Location(...f.copy([3438, 9271, 0])));
  h.ticks(f, 2);
  await h.clickObject(f, C.LOC.LEVER_OFF, f.copy([3439, 9271, 0]));
  assert.match(h.shown(f)?.text ?? "", /^As you pull the lever, the ticking stops and you hear a loud click\./);
  assert.equal(h.stage(f), C.STAGE.LEVERS);
});

// ---- the urns, Mehhar and the key (t2536-t3648) -------------------------------------------------------------------

const RIDDLE = "quest.beneath_cursed_sands.riddle";
const MultiChatboxPrompt = () => h.MultiChatboxPrompt.getPending(currentPlayer);
let currentPlayer = null;
async function lowerTomb(t, stage, opts = {}) {
  const f = await intoTomb(t, { stage, attributes: { [RIDDLE]: [1, 2, 3, 4] }, ...opts });
  currentPlayer = f.player;
  await finish(f);
  return f;
}
const goTo = (f, xyz) => { f.player.moveTo(new core.Location(...f.copy(xyz))); h.tick(f); };

test("the lower doors pass at 46 and 48 (t2536, t2742); shut before, the door's box (Wiki)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.LEVERS);
  goTo(f, [3406, 9248, 0]);
  await h.clickObject(f, C.LOC.DOOR_LOWER_OUTER, f.copy([3405, 9248, 0]));
  h.ticks(f, 3);
  assert.deepEqual(tile(f.player), f.copy([3405, 9248, 0]), "through the outer door (its wall is on the tile's east edge)");
  // Live stands on the door tile as it shuts behind, then walks on west (t2540-t2546).
  const [wx, wy] = f.copy([3396, 9248, 0]);
  await h.dispatch(f, { type: "move", worldX: wx, worldY: wy, modifierFlags: 0, run: false });
  h.ticks(f, 12);
  assert.deepEqual(tile(f.player), f.copy([3396, 9248, 0]), "walks on west from the door tile");
  goTo(f, [3390, 9248, 0]);
  await h.clickObject(f, C.LOC.DOOR_LOWER_INNER, f.copy([3389, 9248, 0]));
  h.ticks(f, 3);
  assert.deepEqual(tile(f.player), f.copy([3390, 9248, 0]), "the inner door stays shut at 46");
  await finish(f);
});

test("the plaques: the riddle (749), four emblems taken then 'four empty slots', the gods' plaques (t2547-t2589)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.LEVERS);
  goTo(f, [3392, 9251, 0]);
  await h.clickObject(f, C.LOC.RIDDLE_PLAQUE, f.copy([3391, 9251, 0]));
  assert.ok(opened(f, 749), "woodplaque");
  goTo(f, [3392, 9245, 0]);
  await h.clickObject(f, C.LOC.EMBLEM_PLAQUE, f.copy([3391, 9245, 0]));
  assert.match(h.shown(f)?.text ?? "", /^There are four emblems slotted into the plaque\. You take them\./);
  await finish(f);
  for (const id of [C.ITEM.RIDDLE_SCARAB, C.ITEM.RIDDLE_HUMAN, C.ITEM.RIDDLE_BABOON, C.ITEM.RIDDLE_CROCODILE]) assert.equal(count(f, id), 1, `emblem ${id}`);
  await h.clickObject(f, C.LOC.EMBLEM_PLAQUE, f.copy([3391, 9245, 0]));
  assert.match(h.shown(f)?.text ?? "", /^The plaque has four empty slots on it\./);
  await finish(f);
  goTo(f, [3396, 9244, 0]);
  const before = f.calls.filter((c) => (c.name === "sendSubInterface" || c.name === "mountSubInterface") && c.args.includes(749)).length;
  await h.clickObject(f, C.LOC.GOD_PLAQUES[3], f.copy([3397, 9244, 0]));
  const after = f.calls.filter((c) => (c.name === "sendSubInterface" || c.name === "mountSubInterface") && c.args.includes(749)).length;
  assert.ok(after > before, "Scabaras's plaque opens woodplaque");
});

// rsprox 227/00101 t9699 (a Leagues V world): the riddle plaque's eleven lines (749:3-13) for the gods north to south
// scarab, human, baboon, crocodile, with the opening and closing sentences around the riddle.
test("the riddle plaque reads as recorded, its opening and closing included, on the recorded eleven lines", async (t) => {
  const f = await lowerTomb(t, C.STAGE.LEVERS, { attributes: { [RIDDLE]: [4, 2, 1, 3] } });
  goTo(f, [3392, 9251, 0]);
  const from = f.calls.length;
  await h.clickObject(f, C.LOC.RIDDLE_PLAQUE, f.copy([3391, 9251, 0]));
  const lines = new Map(f.calls.slice(from).filter((c) => c.name === "sendString" && c.args[1] >> 16 === 749)
    .map((c) => [c.args[1] & 0xffff, c.args[0]]));
  assert.deepEqual(Array.from({ length: 11 }, (_, i) => lines.get(3 + i)), [
    "In the days that followed the great sacrifice, Osmumten was faced",
    "with the task of ruling without the guidance of his lord. From north and",
    "south the four avatars came, offering their support. To the one that",
    "arrived first, he offered some linen. The one that was offered a",
    "necklace came from just south of the goddess of companionship. The",
    "god of isolation arrived just before the god of health and was",
    "offered a carving. The one who arrived third came from north of the",
    "goddess of resourcefulness but south of another. The one from the",
    "far south arrived last, just after the one offered some wine. After",
    "receiving their gifts and offering their guidance, the avatars",
    "returned from whence they came. But where did they come from?",
  ]);
});

// Live's width is 396-398 (the Scabaras plaque's line 6 is 396 wide, the recorded riddle's shortest overflow 399); at
// 396 every one of the 24 orders must still fit the plaque's eleven lines, nothing cut.
test("every order of the four gods fits the riddle plaque's eleven lines, from the opening to the closing", async (t) => {
  const f = await lowerTomb(t, C.STAGE.LEVERS, { attributes: { [RIDDLE]: [4, 2, 1, 3] } });
  goTo(f, [3392, 9251, 0]);
  const orders = [];
  const build = (prefix, rest) => (rest.length ? rest.forEach((v, i) => build([...prefix, v], rest.filter((_, j) => j !== i)))
    : orders.push(prefix));
  build([], [1, 2, 3, 4]);
  const whole = new RegExp("^In the days that followed the great sacrifice, .+ offering their support\\. To the one that arrived first,"
    + " he offered .+\\. The one that was offered .+ came from just south of the .+\\. The .+ arrived just before the .+ and was"
    + " offered .+\\. The one who arrived third came from north of the .+ but south of another\\. The one from the far south"
    + " arrived last, just after the one offered .+\\. After receiving their gifts and offering their guidance, the avatars"
    + " returned from whence they came\\. But where did they come from\\?$");
  for (const order of orders) {
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.setAttribute(RIDDLE, order);
    const from = f.calls.length;
    await h.clickObject(f, C.LOC.RIDDLE_PLAQUE, f.copy([3391, 9251, 0]));
    const lines = new Map(f.calls.slice(from).filter((c) => c.name === "sendString" && c.args[1] >> 16 === 749)
      .map((c) => [c.args[1] & 0xffff, c.args[0]]));
    const text = Array.from({ length: 11 }, (_, i) => lines.get(3 + i)).filter(Boolean).join(" ");
    assert.match(text, whole, `order ${order}: the whole text on the eleven lines`);
  }
});

test("the urns: put by use and by menu, removed, the wall lever refuses until they match the riddle, then 48 (t2604-t2739)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.LEVERS, {
    items: [C.ITEM.RIDDLE_SCARAB, C.ITEM.RIDDLE_HUMAN, C.ITEM.RIDDLE_BABOON, C.ITEM.RIDDLE_CROCODILE] });
  const use = async (item, urn) => {
    goTo(f, [3395, urn.tile[1], 0]);
    await h.dispatch(f, { type: "item_on_object", objectId: urn.loc, x: f.copy(urn.tile)[0], y: f.copy(urn.tile)[1], itemId: item, slot: slotOf(f, item), widgetId: 149 << 16 });
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  };
  const urn = (index) => C.URNS[index];
  await use(C.ITEM.RIDDLE_BABOON, urn(3));
  assert.match(h.shown(f)?.text ?? "", /^You put the baboon emblem in the northernmost urn\./);
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(13862), 1, "t2604");
  goTo(f, [3395, urn(2).tile[1], 0]);
  await h.clickObject(f, urn(2).loc, f.copy(urn(2).tile));
  await until(f, "Put the human emblem in the urn.");
  assert.equal(MultiChatboxPrompt().title, "The centre-north urn is empty.");
  await h.choose(f, "Put the human emblem in the urn.");
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(13861), 2);
  await use(C.ITEM.RIDDLE_SCARAB, urn(1));
  await finish(f);
  await use(C.ITEM.RIDDLE_CROCODILE, urn(0));
  await finish(f);
  goTo(f, [3391, 9247, 0]);
  await h.clickObject(f, C.LOC.WALL_LEVER, f.copy([3390, 9247, 0]));
  assert.match(h.shown(f)?.text ?? "", /^You pull the lever, but nothing happens\./);
  await finish(f);
  // Swap the two southern ones: remove both and put them back the right way.
  for (const index of [1, 0]) {
    goTo(f, [3395, urn(index).tile[1], 0]);
    await h.clickObject(f, urn(index).loc, f.copy(urn(index).tile));
    await until(f, "Remove it.");
    await h.choose(f, "Remove it.");
    await finish(f);
  }
  await use(C.ITEM.RIDDLE_CROCODILE, urn(1));
  await finish(f);
  await use(C.ITEM.RIDDLE_SCARAB, urn(0));
  await finish(f);
  assert.deepEqual([13859, 13860, 13861, 13862].map((id) => f.player.getPacketSender().getVarbit(id)), [4, 3, 2, 1], "t2633-t2668");
  goTo(f, [3391, 9247, 0]);
  await h.clickObject(f, C.LOC.WALL_LEVER, f.copy([3390, 9247, 0]));
  for (let i = 0; i < 4 && h.stage(f) < C.STAGE.URNS; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.URNS, "t2739");
  assert.match(h.shown(f)?.text ?? "", /^As you pull the lever, you hear a loud click from the door\./);
});

test("Mehhar: 50, 52, 54 through his talk; the key urn gives the rusty key (56) (t3275-t3559)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.URNS);
  goTo(f, [3378, 9248, 0]);
  const [mehhar] = npcsNear(f, C.NPC.MEHHAR);
  assert.ok(mehhar, "Mehhar in the tomb");
  await h.talk(f, mehhar);
  assert.equal(h.shown(f)?.text, "Hello?", "t3277");
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^The spirit looks at you for a moment/, "t3281");
  await h.continueLine(f);
  const spirit = h.shown(f);
  assert.equal(spirit?.who, "Spirit", "t3283: named Spirit until he gives his name");
  assert.match(spirit?.text ?? "", /^<col=000080>Curious\.\.\./, "his words in blue (t3283)");
  await finish(f, [], 8);
  for (let i = 0; i < 4 && h.stage(f) < C.STAGE.MEHHAR_INCANTATION; i++) {
    await h.talk(f, mehhar);
    await finish(f, ["I'd better get going."], 8);
  }
  assert.equal(h.stage(f), C.STAGE.MEHHAR_INCANTATION, JSON.stringify(f.said.slice(-3)));
  goTo(f, [3368, 9247, 0]);
  await h.clickObject(f, C.LOC.KEY_URN, f.copy([3368, 9248, 0]));
  assert.match(h.shown(f)?.text ?? "", /^You search the urn and find a rusty key\./);
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.KEY);
  assert.equal(count(f, C.ITEM.KEY), 1);
});

test("the key in the upper door (58), the champion's scene to 60 (t3623-t3648)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.KEY, { items: [] });
  f.player.getInventory().add(new core.Item(C.ITEM.KEY, 1), true);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  assert.match(h.shown(f)?.text ?? "", /^You use the key to unlock the door\./);
  assert.equal(h.stage(f), C.STAGE.UPPER_DOOR);
  await h.continueLine(f);
  assert.equal(count(f, C.ITEM.KEY), 0, "the key is used up as the box is continued (t3625)");
  await finish(f, [], 15);
  assert.equal(h.stage(f), C.STAGE.CHAMPION, JSON.stringify(f.said.slice(-3)));
});

// ---- the champion and the High Priest (t5090-t5817) ---------------------------------------------------------------

test("at 60 the upper door goes straight to the champion; dead, stage 62 and the freed priest (t5090-t5757)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.CHAMPION);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  for (let i = 0; i < 12 && !npcsNear(f, C.NPC.CHAMPION, 30).length; i++) h.tick(f);
  const [champion] = npcsNear(f, C.NPC.CHAMPION, 30);
  assert.ok(champion, "bcs_champion_combat");
  landHit(f.player, champion, champion.getHitpoints());
  for (let i = 0; i < 15 && h.stage(f) < C.STAGE.CHAMPION_DEAD; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.CHAMPION_DEAD, "t5757");
  h.ticks(f, 3);
  const [priest] = npcsNear(f, C.NPC.PRIEST, 30);
  assert.ok(priest, "bcs_scabaras_high_priest");
  assert.deepEqual(tile(priest), f.copy([3407, 9248, 2]), "t5773");
});

test("the freed High Priest: the incantation (64), his news (66), done (68) (t5773-t5817)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.CHAMPION_DEAD);
  goTo(f, [3408, 9248, 2]);
  const [priest] = npcsNear(f, C.NPC.PRIEST, 30);
  assert.ok(priest);
  await h.talk(f, priest);
  assert.equal(h.shown(f)?.text, "Stay back!", "t5773");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Majaan, Manand, Almuk.", "t5775");
  await h.continueLine(f);
  assert.equal(h.stage(f), C.STAGE.PRIEST_FREED, "t5777");
  await finish(f, [], 8);
  assert.equal(h.stage(f), C.STAGE.PRIEST_DONE, JSON.stringify(f.said.slice(-3)));
});

// ---- Nardah: Roger, the lily and the burner (t6876-t7524) ----------------------------------------------------------

test("Maisa in Nardah: Zahur met (70), then 'Maisa departs.' and 72 (t6876-t7091)", async (t) => {
  const f = actor(t, "nardah", { stage: C.STAGE.PRIEST_DONE, spawn: C.NPC.MAISA_NARDAH });
  await h.talk(f, f.npc);
  await until(f, "Maisa departs.");
  assert.equal(h.stage(f), C.STAGE.NARDAH);
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.MAISA_LEFT);
});

test("Zahur's 'Where can I get a Lily of the Elid?' sets bcs_lily_type 1 (t7106)", async (t) => {
  const f = actor(t, [3424, 2906, 0], { stage: C.STAGE.MAISA_LEFT, spawn: C.NPC.ZAHUR });
  await h.talk(f, f.npc);
  await finish(f, ["Where can I get a Lily of the Elid?"]);
  assert.ok(f.said.some((s) => s.text === "Where can I get a Lily of the Elid?"), JSON.stringify(f.said.slice(0, 4)));
  assert.equal(f.player.getPacketSender().getVarbit(13850), 1);
});

test("the stepping stone works before asking Zahur where the lily is: Roger, then across (Wiki; t7373-t7416 without t7106)", async (t) => {
  const f = actor(t, [3353, 2921, 0], { stage: C.STAGE.MAISA_LEFT, items: [C.ITEM.COOKED_MEAT], offset: [0, 0] });
  await h.clickObject(f, C.LOC.STEPPING_STONE, [3353, 2923]);
  assert.match(h.shown(f)?.text ?? "", /^Hello there crocodile\. I think I'll call you Roger\./, "t7373");
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^Roger stares at you\./, "t7376");
  await h.continueLine(f);
  assert.equal(h.stage(f), C.STAGE.ROGER, "t7377");
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  assert.match(h.shown(f)?.text ?? "", /^You give Roger some meat\./, "t7384");
  await finish(f, [], 12);
  for (let i = 0; i < 10 && tile(f.player)[1] !== 2925; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.ROGER_FED, "t7387");
  assert.deepEqual(tile(f.player), [3353, 2925, 0], "across on the island (t7394)");
});

test("the stepping stone: Roger stares (74); No. and Yes. with meat (76), then across; the lily (78) and back (t7373-t7416)", async (t) => {
  const f = actor(t, [3353, 2921, 0], { stage: C.STAGE.MAISA_LEFT, fields: { LILY_TYPE: 1 }, items: [C.ITEM.COOKED_MEAT], offset: [0, 0] });
  await h.clickObject(f, C.LOC.STEPPING_STONE, [3353, 2923]);
  assert.match(h.shown(f)?.text ?? "", /^Hello there crocodile\. I think I'll call you Roger\./, "t7373");
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^Roger stares at you\./, "t7376");
  await h.continueLine(f);
  assert.equal(h.stage(f), C.STAGE.ROGER, "t7377, as the box is continued");
  await until(f, "Yes.");
  await h.choose(f, "No.");
  h.ticks(f, 2);
  await h.clickObject(f, C.LOC.STEPPING_STONE, [3353, 2923]);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  assert.match(h.shown(f)?.text ?? "", /^You give Roger some meat\./, "t7384");
  assert.equal(count(f, C.ITEM.COOKED_MEAT), 0);
  await finish(f, [], 12);
  for (let i = 0; i < 10 && tile(f.player)[1] !== 2925; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.ROGER_FED, "t7387");
  assert.deepEqual(tile(f.player), [3353, 2925, 0], "across on the island (t7394)");
  assert.ok(texts(f).includes("You successfully make it to the other side."));
  await h.clickObject(f, C.LOC.LILY, [3353, 2927]);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^You pick the lily\./);
  assert.equal(h.stage(f), C.STAGE.LILY, "t7406");
  assert.equal(f.player.getPacketSender().getVarbit(13850), 2);
  assert.equal(count(f, C.ITEM.LILY), 1);
  await finish(f);
  await h.clickObject(f, C.LOC.STEPPING_STONE, [3353, 2923]);
  for (let i = 0; i < 10 && tile(f.player)[1] !== 2921; i++) h.tick(f);
  assert.deepEqual(tile(f.player), [3353, 2921, 0], "back (t7414) " + JSON.stringify([texts(f).slice(-4), h.shown(f), f.player.busy?.()]));
});

test("Zahur takes the lily (80) and explains (82); the burner at 12/39/45 makes the cure (84) (t7451-t7524)", async (t) => {
  const f = actor(t, [3424, 2906, 0], { stage: C.STAGE.LILY, fields: { LILY_TYPE: 2 }, items: [C.ITEM.LILY], spawn: C.NPC.ZAHUR });
  await h.talk(f, f.npc);
  await until(f, "You give the Lily of the Elid to Zahur.");
  assert.equal(count(f, C.ITEM.LILY), 0);
  await finish(f, [], 8);
  assert.equal(h.stage(f), C.STAGE.BURNER, JSON.stringify(f.said.slice(-3)));
  f.player.moveTo(new core.Location(3423, 2906, 0));
  h.tick(f);
  await h.clickObject(f, C.LOC.CHEMISTRY_TABLE, [3423, 2905]);
  assert.ok(opened(f, 751), "bcs_burner");
  // The shortest presses to the recorded target, through the unit's own rule.
  const { turnBurner, BURNER } = require("../plugins/quests/beneathcursedsands/Nardah.BeneathCursedSands");
  const key = (v) => v.join(",");
  const seen = new Map([[key([0, 0, 0]), []]]);
  const queue = [[0, 0, 0]];
  while (queue.length && !seen.has(key(BURNER.TARGET))) {
    const v = queue.shift();
    for (const button of BURNER.BUTTONS) {
      const next = turnBurner(v, button);
      if (!seen.has(key(next))) { seen.set(key(next), [...seen.get(key(v)), button]); queue.push(next); }
    }
  }
  const presses = seen.get(key(BURNER.TARGET));
  assert.ok(presses, "the target is reachable");
  for (const child of presses) await f.connection.dispatch([{ type: "widget_action", widgetId: (751 << 16) | child, groupId: 751, childId: child, buttonNum: 1 }]);
  for (let i = 0; i < 6 && h.stage(f) < C.STAGE.CURE_MADE; i++) h.tick(f);
  assert.deepEqual([13863, 13864, 13865].map((id) => f.player.getPacketSender().getVarbit(id)), [12, 39, 45]);
  assert.equal(h.stage(f), C.STAGE.CURE_MADE, "t7524");
  await until(f, "Maisa departs for the necropolis.");
  await finish(f, [], 8);
  assert.equal(h.stage(f), C.STAGE.CRATE, "t7540 86, t7547 88");
  assert.equal(count(f, C.ITEM.CRATE), 1);
});

test("a lost crate: Zahur gives the next batch (t7567-t7575)", async (t) => {
  const f = actor(t, [3424, 2906, 0], { stage: C.STAGE.CRATE, spawn: C.NPC.ZAHUR });
  await h.talk(f, f.npc);
  await finish(f, ["I lost that crate you gave me."]);
  assert.equal(count(f, C.ITEM.CRATE), 1);
  assert.equal(h.stage(f), C.STAGE.CRATE);
});

test("the High Priest in Sophanem takes the crate (90) and talks on to 92 (t7761-t7800)", async (t) => {
  const f = actor(t, [3281, 2772, 0], { stage: C.STAGE.CRATE, items: [C.ITEM.CRATE], spawn: C.NPC.TOWN_PRIEST, offset: [0, 1] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f)?.text, "Hello again.", "t7761: " + JSON.stringify(f.said));
  await until(f, "You give the crate to the High Priest.");
  assert.equal(h.stage(f), C.STAGE.CRATE_DELIVERED);
  assert.equal(count(f, C.ITEM.CRATE), 0);
  await finish(f, [], 8);
  assert.equal(h.stage(f), C.STAGE.PRIEST_TALKED);
});

// ---- the finale, the Akh and the ending (t8434-t9447) --------------------------------------------------------------

/** Maisa at the necropolis at 92, the finale scene played through to the Akh fight (98). */
async function toAkh(t, ready = () => {}) {
  const f = actor(t, [3325, 2741, 0], { stage: C.STAGE.PRIEST_TALKED, spawn: C.NPC.MAISA_OUTER, levels: 99, offset: [1, 0] });
  ready(f);
  f.player.setAttribute("admin:infinite-health", true);
  await h.talk(f, f.npc);
  await finish(f, [], 30);
  return f;
}

test("the finale: 94 at Maisa's 'Let's not waste any more time then.', the camp at 96, the Akh fight at 98 (t8449-t8745)", async (t) => {
  const f = await toAkh(t);
  assert.ok(h.stage(f) >= C.STAGE.FINALE_SCENE, "t8449");
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.AKH_FIGHT, JSON.stringify(f.said.slice(-3)));
  assert.equal(f.player.getPacketSender().getVarbit(13843), 2, "bcs_excavation_status 2 (t8534)");
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  assert.ok(akh, "bcs_menaphite_akh_combat");
  endedClean(f);
});

for (const mode of MODES) {
  test(`the finale, the camp and the Akh leave the player's own song on in ${mode} mode`, async (t) => {
    let check;
    const f = await toAkh(t, ({ player }) => { check = ownSong(player, mode); });
    for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
    const [akh] = npcsNear(f, C.NPC.AKH, 30);
    landHit(f.player, akh, akh.getHitpoints());
    for (let i = 0; i < 20 && h.stage(f) < C.STAGE.AKH_DEAD; i++) h.tick(f);
    assert.equal(h.stage(f), C.STAGE.AKH_DEAD);
    h.ticks(f, 4);
    check();
  });
}

test("the Akh dead: 100, Osman after the fight, 'Osman departs.' and 102 (t9105-t9172)", async (t) => {
  const f = await toAkh(t);
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  landHit(f.player, akh, akh.getHitpoints());
  for (let i = 0; i < 20 && h.stage(f) < C.STAGE.AKH_DEAD; i++) h.tick(f);
  assert.equal(h.stage(f), C.STAGE.AKH_DEAD, "t9105");
  h.ticks(f, 4);
  const [osman] = [...npcsNear(f, C.NPC.OSMAN, 30), ...npcsNear(f, C.NPC.OSMAN_SCENE, 30)];
  assert.ok(osman, "Osman after the fight (t9108)");
  await h.talk(f, osman);
  await until(f, "Osman departs.");
  await finish(f, [], 10);
  assert.equal(h.stage(f), C.STAGE.OSMAN_LEFT, JSON.stringify(f.said.slice(-3)));
});

test("Maisa in Sophanem: the ending (104), the keris partisan and circlet shown, 106, completion at 108 with both (t9280-t9447)", async (t) => {
  const f = actor(t, [3279, 2771, 0], { stage: C.STAGE.OSMAN_LEFT, spawn: C.NPC.MAISA_SOPHANEM, offset: [0, -1] });
  await h.talk(f, f.npc);
  await until(f, "Maisa shows you a spear with a keris on the end.");
  assert.equal(h.stage(f), C.STAGE.ENDING_SCENE);
  assert.equal(count(f, C.ITEM.KERIS_PARTISAN), 0, "shown, not given (t9358)");
  for (let i = 0; i < 30 && h.stage(f) < C.STAGE.COMPLETE; i++) { await finish(f, [], 12); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.COMPLETE, JSON.stringify(f.said.slice(-3)));
  assert.equal(count(f, C.ITEM.KERIS_PARTISAN), 1, "t9447");
  assert.equal(count(f, C.ITEM.CIRCLET), 1, "t9447");
  assert.equal(f.player.getPacketSender().getVarbit(13843), 0);
  assert.equal(f.player.getPacketSender().getVarbit(13851), 2);
  assert.ok(texts(f).some((text) => /completed a quest/.test(text)));
  for (let i = 0; i < 6 && !opened(f, 153); i++) h.tick(f);
  assert.ok(opened(f, 153), "the quest scroll (t9447)");
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.AGILITY) >= 50000, true);
  endedClean(f);
});

test("a full inventory at the ending: the spear waits in Maisa's tent, the circlet with the High Priest (Wiki)", async (t) => {
  const f = actor(t, [3279, 2771, 0], { stage: C.STAGE.OSMAN_LEFT, spawn: C.NPC.MAISA_SOPHANEM, offset: [0, -1] });
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new core.Item(1511, 1), false);
  await h.talk(f, f.npc);
  for (let i = 0; i < 30 && h.stage(f) < C.STAGE.COMPLETE; i++) { await finish(f, [], 12); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.COMPLETE);
  assert.ok(f.said.some((s) => /I'll leave it in the tent at my camp/.test(s.text)));
  assert.ok(f.said.some((s) => /You can pick it up from him once we're done here\./.test(s.text)));
  assert.equal(f.player.getPacketSender().getVarbit(13853), 1, "owed partisan");
  assert.equal(f.player.getPacketSender().getVarbit(13854), 1, "owed circlet");
  assert.equal(count(f, C.ITEM.KERIS_PARTISAN) + count(f, C.ITEM.CIRCLET), 0);
});

test("owed after the quest: the spear from the camp's tent, the circlet from the High Priest, once each (Wiki)", async (t) => {
  const f = actor(t, [3379, 2790, 0], { stage: C.STAGE.COMPLETE, fields: { OWED_PARTISAN: 1, OWED_CIRCLET: 1 } });
  await h.clickObject(f, C.LOC.CAMP_EQUIPMENT, [3379, 2791]);
  assert.equal(h.shown(f)?.text, "You find a Keris partisan in the tent.");
  await finish(f);
  assert.equal(count(f, C.ITEM.KERIS_PARTISAN), 1);
  assert.equal(f.player.getPacketSender().getVarbit(13853), 0);
  const p = actor(t, [3281, 2772, 0], { stage: C.STAGE.COMPLETE, fields: { OWED_CIRCLET: 1 }, spawn: C.NPC.TOWN_PRIEST, offset: [0, 1] });
  while (p.player.getInventory().getFreeSlots() > 0) p.player.getInventory().add(new core.Item(1511, 1), false);
  await h.talk(p, p.npc);
  await until(p, "The High Priest tries to hand you a Circlet of Water, but you don't have enough room for it.");
  await finish(p);
  assert.equal(p.player.getPacketSender().getVarbit(13854), 1, "still owed");
  p.player.getInventory().setItem(27, new core.Item(-1, 0)).refreshItems();
  assert.equal(p.player.getInventory().getFreeSlots(), 1);
  await h.talk(p, p.npc);
  await until(p, "The High Priest hands you a Circlet of Water.");
  await finish(p);
  assert.equal(count(p, C.ITEM.CIRCLET), 1);
  assert.equal(p.player.getPacketSender().getVarbit(13854), 0);
});

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");

test("a disk-format save and reload keeps the stage, varp 3421's fields, the urns and the riddle; completion keeps the ToA entry open", async (t) => {
  let codec;
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  const roundTrip = (f) => {
    const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
    const g = actor(t, "camp", {});
    codec.hydratePlayerSave(raw).applyToPlayer(g.player);
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
    return g;
  };
  const f = actor(t, "camp", { stage: C.STAGE.URNS, fields: { FOUND_TOMB: 1, EMBLEM_ROTATION: 15, OWED_CIRCLET: 1 } });
  f.player.setAttribute(C.URNS_ATTRIBUTE, [1, 2, 3, 4]);
  f.player.setAttribute(C.RIDDLE_ATTRIBUTE, [4, 3, 2, 1]);
  const g = roundTrip(f);
  assert.equal(h.stage(g), C.STAGE.URNS);
  const varbit = (id) => g.player.getPacketSender().getVarbit(id);
  assert.equal(varbit(13848), 1, "bcs_found_tomb");
  assert.equal(varbit(13849), 15, "the emblem rotation");
  assert.equal(varbit(13854), 1, "bit 31, the owed circlet, survives the signed save");
  assert.deepEqual([13859, 13860, 13861, 13862].map(varbit), [1, 2, 3, 4], "the urns (varp 3423)");
  assert.deepEqual(g.player.getAttribute(C.RIDDLE_ATTRIBUTE), [4, 3, 2, 1]);
  assert.equal(varbit(13837) ?? 0, 0, "the ToA entry stays shut before completion");
  const done = roundTrip(actor(t, "camp", { stage: C.STAGE.COMPLETE }));
  assert.equal(done.player.getPacketSender().getVarbit(13837), 1, "and opens for a completed save");
});

test("the High Priest also starts the ending at 102 (the Wiki's 'Maisa or the High Priest')", async (t) => {
  const f = actor(t, [3281, 2772, 0], { stage: C.STAGE.OSMAN_LEFT, spawn: C.NPC.TOWN_PRIEST, offset: [0, 1] });
  await h.talk(f, f.npc);
  for (let i = 0; i < 30 && h.stage(f) < C.STAGE.COMPLETE; i++) { await finish(f, [], 12); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.COMPLETE, JSON.stringify(f.said.slice(0, 3)));
  assert.equal(count(f, C.ITEM.KERIS_PARTISAN) + count(f, C.ITEM.CIRCLET), 2);
  endedClean(f);
});

test("after the quest the rubble still crosses both ways and the stage stays 108 (rec 227/00101 t9141-t9143)", async (t) => {
  const f = actor(t, [3349, 2759, 0], { stage: C.STAGE.COMPLETE });
  await h.clickObject(f, C.LOC.NECROPOLIS_ENTRY, [3348, 2759]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f.player), [3347, 2759, 0]);
  await h.clickObject(f, C.LOC.NECROPOLIS_ENTRY, [3348, 2759]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f.player), [3349, 2759, 0]);
  assert.equal(h.stage(f), C.STAGE.COMPLETE);
});

test("the spade finds the chest only once the tablet is read, on 3411,2786,0, with room, and not while one is owned", async (t) => {
  const f = actor(t, [3411, 2786, 0], { stage: C.STAGE.FURNACE_LIT, items: [C.ITEM.SPADE], fields: { FOUND_MOULD: 1 }, offset: [0, 0] });
  const dig = async () => { await itemOption(f, C.ITEM.SPADE, "Dig"); h.ticks(f, 3); await finish(f); };
  await dig();
  assert.equal(count(f, C.ITEM.CHEST), 0, "the tablet unread");
  f.player.setAttribute(C.STATE_ATTRIBUTE, bits({ FOUND_MOULD: 2, EXCAVATION: 1 }));
  for (const [x, y, z, why] of [[3410, 2786, 0, "the next tile"], [3411, 2786, 1, "another plane"]]) {
    f.player.moveTo(new core.Location(x, y, z));
    h.tick(f);
    await dig();
    assert.equal(count(f, C.ITEM.CHEST), 0, why);
  }
  f.player.moveTo(new core.Location(3411, 2786, 0));
  h.tick(f);
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new core.Item(1511, 1), false);
  await itemOption(f, C.ITEM.SPADE, "Dig");
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Your spade hits an old chest, but you don't have enough room to take it.");
  await finish(f);
  assert.equal(count(f, C.ITEM.CHEST), 0);
  f.player.getInventory().setItem(27, new core.Item(-1, 0)).refreshItems();
  await dig();
  assert.equal(count(f, C.ITEM.CHEST), 1, "with room");
  await dig();
  assert.equal(count(f, C.ITEM.CHEST), 1, "not a second while one is held");
});

test("npc-spawns.json: the quest's world NPCs on the captured tiles, and no other content on its multinpc ids", () => {
  const rows = require("../data/definitions/npc-spawns.json");
  const at = (id) => rows.filter((r) => r.id === id && (r.level ?? 0) === 0).map((r) => [r.x, r.y]);
  const expected = [
    [C.NPC.MAISA_CAMP, [3378, 2792]], [C.NPC.MAISA_OUTER, [3326, 2741]], [C.NPC.MAISA_NARDAH, [3425, 2909]],
    [C.NPC.MAISA_SOPHANEM, [3280, 2772]], [C.NPC.CROCODILE, [3354, 2923]], [C.NPC.SELIM, [3287, 3180]],
    ...C.NPC.CITIZENS.map((id, i) => [id, [[3337, 2723], [3348, 2730], [3343, 2741], [3342, 2718], [3347, 2718], [3333, 2730], [3333, 2741], [3344, 2735]][i]]),
    ...C.NPC.GUARDS.map((id, i) => [id, [[3342, 2729], [3337, 2734], [3331, 2736], [3344, 2723]][i]]),
  ];
  for (const [id, tile] of expected) {
    // Two citizens share 5289 (the capture's indices 28438 and 28447).
    const tiles = id === 5289 ? [tile, [3351, 2722]] : [tile];
    assert.deepEqual(at(id), tiles, `npc ${id}`);
  }
  // The citizens stand at their work (no walk in the capture); the guards patrol two tiles about these centres
  // (indices 28435-28443 walk 3340-3344,2727-2731 and so on).
  const radius = (id) => rows.filter((r) => r.id === id).map((r) => r.wanderRadius);
  for (const id of C.NPC.CITIZENS) assert.ok(radius(id).every((r) => r === 0), `citizen ${id} stays put`);
  for (const id of C.NPC.GUARDS) assert.deepEqual(radius(id), [2], `guard ${id} patrols`);
  // A Wiki "Citizen" (11540) on 3340,2724 that live never sends, shown at every stage.
  assert.deepEqual(rows.filter((r) => r.id === 11540), []);
  // The old dump's Menaphite guards, plague cows, slaves and priests on ids rev 242 gave to this quest's multinpcs.
  assert.deepEqual(at(C.NPC.MEHHAR), []);
  // The shown Maisa (11474) is the multinpcs' child, never a spawn of its own: a Wiki row of it at the camp stood next
  // to 3885 for the whole quest and played her post-raid talk (playthrough).
  assert.deepEqual(rows.filter((r) => r.id === 11474), []);
});

test("Zahur's own options stay his during the quest: herb cleaning answers from his plugin at 72", async (t) => {
  const f = actor(t, [3424, 2906, 0], { stage: C.STAGE.MAISA_LEFT, spawn: C.NPC.ZAHUR });
  await h.talk(f, f.npc);
  await finish(f, ["Please clean all my herbs."]);
  assert.ok(f.said.some((s) => /coins to clean each herb|I didn't find anything that I could clean/.test(s.text)), JSON.stringify(f.said.slice(-3)));
});

const fightTick = (f) => h.tick(f);

test("the champion's specials come in its attack cycle, as recorded: burst, swarm, burst, rift", async (t) => {
  // Rev 243 (normal world): burst t5113, swarm t5121, rift t5157, then swarm and rift alternate to t5723. The
  // recording wins over the Wiki's "Shadow Burst -> Shadow Rift -> Shadow Burst -> Shadow Flames".
  const f = await lowerTomb(t, C.STAGE.CHAMPION);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  for (let i = 0; i < 12 && !npcsNear(f, C.NPC.CHAMPION, 30).length; i++) h.tick(f);
  const [champion] = npcsNear(f, C.NPC.CHAMPION, 30);
  assert.equal(champion.hasFlag("combat:close-in"), true, "it keeps walking in as it casts (t5092-t5773)");
  assert.deepEqual(champion.getHealthBar(), { id: 12, width: 70 }, "the wide bar 12");
  {
    // Cast from five tiles off, it still walks in to the player's side (live's steps end 1-6 tiles off).
    champion.moveTo(new core.Location(...f.copy([3409, 9246, 2])));
    f.player.moveTo(new core.Location(...f.copy([3416, 9250, 2])));
    h.tick(f);
    champion.getCombat().attack(f.player);
    const d = () => Math.max(Math.abs(tile(champion)[0] - tile(f.player)[0]), Math.abs(tile(champion)[1] - tile(f.player)[1]));
    for (let i = 0; i < 10 && d() > 1; i++) h.tick(f);
    assert.equal(d(), 1, "walked in");
  }
  champion.getCombat().attack(f.player);
  for (let i = 0; i < 120 && !texts(f).some((m) => /A swarm of scarabs appears!/.test(m)); i++) {
    f.player.setHitpoints?.(99);
    fightTick(f);
  }
  assert.ok(texts(f).some((m) => /A swarm of scarabs appears!/.test(m)), "the swarm");
  assert.ok(!texts(f).some((m) => /A strange rift appears!/.test(m)), "the swarm comes before the rift");
  for (let i = 0; i < 150 && !texts(f).some((m) => /strange rift/.test(m)); i++) {
    f.player.setHitpoints?.(99);
    fightTick(f);
  }
  assert.ok(texts(f).some((m) => /A strange rift appears!/.test(m)), "then the rift");
  for (let i = 0; i < 4 && !npcsNear(f, C.NPC.CHAMPION_RIFT, 30).length; i++) h.tick(f);
  const [rift] = npcsNear(f, C.NPC.CHAMPION_RIFT, 30);
  const RIFT_TILES = [[3416, 9250, 2], [3416, 9246, 2], [3409, 9246, 2]].map((xyz) => f.copy(xyz).join(","));
  assert.ok(RIFT_TILES.includes(tile(rift).join(",")), `the rift on a captured tile (t5159-t5723): ${tile(rift)}`);
  assert.equal(rift.getMovementQueue().isMovementBlocked(), true, "rooted where it opens");
});

test("the swarm's fire burns 5 through the tomb's own tick, and is forgotten when the tomb is left by a logout", async (t) => {
  const { swarmFires } = require("../plugins/quests/beneathcursedsands/Combat.BeneathCursedSands");
  const f = await lowerTomb(t, C.STAGE.CHAMPION);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  for (let i = 0; i < 12 && !npcsNear(f, C.NPC.CHAMPION, 30).length; i++) h.tick(f);
  const [champion] = npcsNear(f, C.NPC.CHAMPION, 30);
  champion.getCombat().attack(f.player);
  for (let i = 0; i < 400 && !swarmFires.get(f.player)?.size; i++) { f.player.setHitpoints?.(99); fightTick(f); }
  const fires = swarmFires.get(f.player);
  assert.ok(fires?.size, "a fire laid by the swarm");
  const hits = [];
  const queue = f.player.getCombat().getHitQueue(), add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (list) => { hits.push(...list.map((hit) => hit.getDamage?.() ?? hit.damage)); return add(list); };
  const [x, y, z] = [...fires][0].split(",").map(Number);
  f.player.moveTo(new core.Location(x, y, z));
  f.player.setHitpoints?.(99);
  fightTick(f);
  assert.ok(hits.includes(5), `burnt on the fire: ${hits}`);
  const old = f.player;
  // Player.onLogout leaves the area first (callArea "leave", logout true); the harness's relog doesn't.
  require("../dist/plugins/PluginManager").PluginManager.callArea(old.getArea(), "leave", old, true);
  relog(t, f);
  assert.equal(swarmFires.get(old), undefined, "the logged-out player's fires are dropped");
});

test("the Akh's darkness: 'Darkness begins to surround you!' with the shadow up, and the fade over the screen (t8852)", async (t) => {
  const f = await toAkh(t);
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  await finish(f, [], 10);
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  // The scene walks the player to 3369,2803 and the Akh out of the fire (t8733, t8737).
  const [px, py] = tile(f.player), [ax, ay] = tile(akh);
  // 3369,2805 as the scene ends (t8737), 3369,2804 once it steps in (t8747).
  assert.ok(ax === px && (ay - py === 1 || ay - py === 2), JSON.stringify([tile(f.player), tile(akh)]));
  assert.equal(akh.getMovementSteps(), 2, "the Wiki: running speed");
  assert.deepEqual(akh.getHealthBar(), { id: 17, width: 60 }, "the wide bar 17 (t8746)");
  akh.getCombat().attack(f.player);
  const from = f.calls.length;
  for (let i = 0; i < 200 && !texts(f).some((m) => /Darkness begins/.test(m)); i++) fightTick(f);
  assert.ok(texts(f).some((m) => /Darkness begins to surround you!/.test(m)), JSON.stringify([texts(f).slice(-3), h.shown(f), tile(akh), tile(f.player), akh.isRegistered(), npcsNear(f, C.NPC.AKH_SHADOW, 30).length]));
  assert.ok(npcsNear(f, C.NPC.AKH_SHADOW, 30).length > 0, "the shadow (11462)");
  h.ticks(f, 3);
  assert.ok(f.calls.slice(from).some((c) => c.name === "mountSubInterface" && c.args[1] === 752), "bcs_akh_combat over the screen");
  assert.ok(f.calls.slice(from).some((c) => c.name === "sendClientScript" && c.args[0] === 6039), "bcs_akh_set_fade, 30 less a tick");
});

test("the start warns under combat 85 (t106) and not at 85 or more", async (t) => {
  for (const [combat, warned] of [[30, true], [99, false]]) {
    const f = actor(t, "jamila", { spawn: C.NPC.JAMILA, levels: 99 });
    const skills = f.player.getSkillManager();
    for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "RANGED", "MAGIC", "PRAYER"]) {
      skills.setMaxLevel?.(core.Skill[skill], combat);
      skills.setMaxLevels?.(core.Skill[skill], combat);
      skills.setCurrentLevel(core.Skill[skill], combat, false);
    }
    f.player.getPacketSender().sendVarbit(3275, 1);
    await h.talk(f, f.npc);
    await until(f, "Yes.", ["What's this special item?"]);
    const warning = f.said.some((s) => /lower than the recommended level of 85\./.test(s.text));
    assert.equal(warning, warned, `combat ${f.player.getSkillManager().getCombatLevel()}`);
  }
});

test("completed, the necropolis entry is the way into the Tombs of Amascut lobby (t9587, the ToA plugin's)", async (t) => {
  const f = actor(t, [3356, 2712, 0], { stage: C.STAGE.COMPLETE, offset: [0, 0] });
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  for (let i = 0; i < 10 && f.player.getLocation().getY() < 9000; i++) h.tick(f);
  assert.deepEqual(tile(f.player), [3359, 9128, 0]);
});

test("Mehhar after the priest is freed: his farewell sets bcs_mehhar_returned, and his talk after that is the short one (t6151-t6171)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.PRIEST_DONE);
  goTo(f, [3378, 9248, 0]);
  const [mehhar] = npcsNear(f, C.NPC.MEHHAR);
  assert.ok(mehhar, "Mehhar still in the tomb");
  await h.talk(f, mehhar);
  await until(f, "Continue your fight against the Devourer. Only with her defeat, will we finally find freedom.");
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(13842), 1);
  const before = f.said.length;
  await h.talk(f, mehhar);
  await finish(f);
  assert.ok(!f.said.slice(before).some((s) => /^Continue your fight against the Devourer/.test(s.text)), "the variant for a return");
});

test("the requirements (Wiki: 62 Agility, 55 Crafting, 55 Firemaking, Contact!): each one missing refuses the start", async (t) => {
  for (const skill of ["AGILITY", "CRAFTING", "FIREMAKING"]) {
    const f = actor(t, "jamila", { spawn: C.NPC.JAMILA, levels: 99 });
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], 54);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], 54, false);
    f.player.getPacketSender().sendVarbit(3275, 1);
    await h.talk(f, f.npc);
    await finish(f, ["What's this special item?"]);
    assert.equal(h.stage(f), C.STAGE.NOT_STARTED, skill);
    assert.ok(f.said.some((s) => /do not meet all of the requirements/.test(s.text)), skill);
  }
});

test("the Akh fight left by the fire (Yes.) keeps the stage; Osman at the camp starts it again (Wiki)", async (t) => {
  const f = await toAkh(t);
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.AKH_FIGHT);
  const area = f.player.getPrivateArea();
  assert.ok(area?.sourceTile, "in the fight's copy");
  const fire = area.sourceTile(3370, 2796, 0); // the escape loc (t8745)
  // A hit closes the menu (CombatFactory), and the shadow's throws reach the fire: start beside it, shadow down.
  for (const shadow of npcsNear(f, C.NPC.AKH_SHADOW, 30)) require("../dist/plugins/PluginManager").PluginManager.removeNpc(shadow);
  f.player.moveTo(new core.Location(fire.getX(), fire.getY() + 1, 0));
  h.tick(f);
  await h.clickObject(f, C.LOC.FIRE_ESCAPE, [fire.getX(), fire.getY()]);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  h.ticks(f, 3);
  assert.deepEqual(tile(f.player), [3369, 2801, 0]);
  assert.equal(h.stage(f), C.STAGE.AKH_FIGHT);
  const osman = h.spawn(f, C.NPC.OSMAN_CAMP, [3370, 2801, 0]);
  await h.talk(f, osman);
  for (let i = 0; i < 40 && !npcsNear(f, C.NPC.AKH, 30).length; i++) { await finish(f, [], 10); h.tick(f); }
  assert.ok(npcsNear(f, C.NPC.AKH, 30).length, "the Akh again");
  // Ours: placed where the scene leaves them (3369,2803 and 3369,2805), so Osman (3370,2801) comes up beside the player.
  const off = (a, b) => [b.getLocation().getX() - a.getLocation().getX(), b.getLocation().getY() - a.getLocation().getY()];
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  assert.ok(Math.max(...off(f.player, akh).map(Math.abs)) <= 2, `the Akh close, as the scene leaves her: ${off(f.player, akh)}`);
  landHit(f.player, akh, akh.getHitpoints());
  for (let i = 0; i < 20 && h.stage(f) < C.STAGE.AKH_DEAD; i++) h.tick(f);
  h.ticks(f, 4);
  const [after] = npcsNear(f, C.NPC.OSMAN, 30);
  assert.deepEqual(off(f.player, after), [1, -2], "Osman beside the player after the fight (t9108)");
});

test("Jamila's other options answer (shop, business, goodbye), none silent", async (t) => {
  for (const option of ["Show me what you have.", "How's business?", "I'm good, thanks."]) {
    const f = actor(t, "jamila", { spawn: C.NPC.JAMILA });
    await h.talk(f, f.npc);
    await until(f, option);
    const before = f.said.length + f.calls.length;
    await h.choose(f, option);
    await finish(f, [], 5);
    assert.ok(f.said.length + f.calls.length > before + 1, option);
    assert.equal(h.stage(f), C.STAGE.NOT_STARTED);
  }
});

test("an earlier implementation's save: its attributes fold into varp 3421's flags once, at login", async (t) => {
  const { LEGACY } = require("../plugins/quests/quests/BeneathCursedSands.Quest");
  const f = actor(t, "jamila", { stage: C.STAGE.COMPLETE, attributes: {
    [LEGACY.ENTRY_INSPECTED]: true, [LEGACY.TALKED_CITIZEN]: true, [LEGACY.TABLET_READ]: true,
    [LEGACY.OWED_CIRCLET]: true, [LEGACY.PARTISAN_GIVEN]: true } });
  const field = (name) => (Number(f.player.getAttribute(C.STATE_ATTRIBUTE)) >>> C.FIELD[name][0]) & ((1 << C.FIELD[name][1]) - 1);
  assert.equal(field("INVESTIGATED_ENTRY"), 1);
  assert.equal(field("INVESTIGATED_CITIZENS"), 1);
  assert.equal(field("FOUND_MOULD"), 2);
  assert.equal(field("OWED_CIRCLET"), 1);
  assert.equal(field("OWED_PARTISAN"), 0);
  assert.deepEqual(f.player.getAttribute("quest.beneath_cursed_sands.rewarded"), ["partisan"]);
  for (const name of Object.values(LEGACY)) assert.equal(f.player.getAttribute(name) ?? null, null, name);
});

// ---- interruption probes: a logout inside each copy saves on a real tile, keeps the stage, and the quest goes on ----
const place = (f, xyz) => { f.player.moveTo(new core.Location(...xyz)); h.tick(f); };
let relogCodec;
function relog(t, f) {
  if (!relogCodec) JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { relogCodec = backend; }, log() {},
  });
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), relogCodec.replacer.bind(relogCodec)), relogCodec.reviver.bind(relogCodec));
  const g = actor(t, [3200, 3200, 0], {});
  relogCodec.hydratePlayerSave(raw).applyToPlayer(g.player);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  return { g, saved: [raw.position?.x ?? raw.location?.x ?? raw.x, raw.position?.y ?? raw.location?.y ?? raw.y] , raw };
}
const realTile = (x, y) => x < 6400 && y < 10000;

test("probe: a logout inside the necropolis scene saves on a real tile; Maisa outside plays it again (12 to 14)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.CAMP, spawn: C.NPC.MAISA_CAMP });
  await h.talk(f, f.npc);
  await until(f, "Let's go.");
  await h.choose(f, "Let's go.");
  await h.continueLine(f);
  h.ticks(f, 6);
  const { g } = relog(t, f);
  const at = g.player.getLocation();
  assert.ok(realTile(at.getX(), at.getY()), `saved at ${tile(g.player)}`);
  assert.equal(h.stage(g), C.STAGE.NECROPOLIS_SCENE);
  // At 12 the cache shows only the Maisa outside the necropolis (3886; the camp's 3885 is hidden): she plays it again.
  const maisa = h.spawn(g, C.NPC.MAISA_OUTER, [3326, 2741, 0]);
  place(g, [3327, 2741, 0]);
  await h.talk(g, maisa);
  for (let i = 0; i < 30 && h.stage(g) < C.STAGE.NECROPOLIS; i++) { await finish(g, [], 12); h.tick(g); }
  assert.equal(h.stage(g), C.STAGE.NECROPOLIS, JSON.stringify(g.said.slice(-3)));
  await finish(g, [], 12);
  endedClean(g);
});

test("probe: a logout in the head guard fight saves on a real tile; the stage is kept", async (t) => {
  const f = await guardScene(t);
  const { g } = relog(t, f);
  const at = g.player.getLocation();
  assert.ok(realTile(at.getX(), at.getY()), `saved at ${tile(g.player)}`);
  assert.equal(h.stage(g), C.STAGE.GUARD_FIGHT);
  // Maisa outside the necropolis takes the fled fight up again (her MAISA_FLED talk).
  const maisa = h.spawn(g, C.NPC.MAISA_OUTER, [3326, 2741, 0]);
  place(g, [3327, 2741, 0]);
  await h.talk(g, maisa);
  // Continue only lines with text: the fight's chatbox must be clear by itself (t583).
  for (let i = 0; i < 60 && !npcsNear(g, C.NPC.HEADGUARD, 30).length; i++) {
    if (h.shown(g)?.text) await h.continueLine(g); else h.tick(g);
  }
  assert.ok(npcsNear(g, C.NPC.HEADGUARD, 30).length, "the fight again");
  h.ticks(g, 3);
  // Scenes.hold's blank box is an ActionDialogue (no text for h.shown): the manager must be empty.
  assert.ok(g.player.getDialogueManager().getCurrent?.() == null, "the restart's blank hold box is closed for the fight");
  assert.ok(g.said.some((s) => s.who === "Maisa"), JSON.stringify(g.said.slice(-3)));
});

test("probe: a logout in the tomb saves at the exit; going back in works", async (t) => {
  const f = await lowerTomb(t, C.STAGE.URNS);
  const { g } = relog(t, f);
  const at = g.player.getLocation();
  assert.ok(realTile(at.getX(), at.getY()), `saved at ${tile(g.player)}`);
  assert.equal(h.stage(g), C.STAGE.URNS);
});

test("probe: a logout in the Akh fight saves outside, the stage is kept, and Osman starts it again", async (t) => {
  const f = await toAkh(t);
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  const { g } = relog(t, f);
  const at = g.player.getLocation();
  assert.ok(realTile(at.getX(), at.getY()), `saved at ${tile(g.player)}`);
  assert.equal(h.stage(g), C.STAGE.AKH_FIGHT);
  assert.equal(g.player.getPacketSender().getVarbit(4605) ?? 0, 0, "multiway off outside");
  const osman = h.spawn(g, C.NPC.OSMAN_CAMP, [3370, 2801, 0]);
  place(g, [3369, 2801, 0]);
  await h.talk(g, osman);
  for (let i = 0; i < 40 && !npcsNear(g, C.NPC.AKH, 30).length; i++) { await finish(g, [], 10); h.tick(g); }
  assert.ok(npcsNear(g, C.NPC.AKH, 30).length, "the Akh again after the relog");
});

test("probe: a logout in the guard scene (16) before the fight; the blocked entry or Maisa takes it up again", async (t) => {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, fields: { INVESTIGATED_CITIZENS: 1 }, offset: [0, 0] });
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await h.continueLine(f); await h.continueLine(f);
  h.ticks(f, 6);
  assert.equal(h.stage(f), C.STAGE.GUARD_SCENE);
  const { g } = relog(t, f);
  assert.equal(h.stage(g), C.STAGE.GUARD_SCENE);
  assert.deepEqual(tile(g.player), [3344, 2726, 0], "the guard scene's exit");
  place(g, [3357, 2713, 0]);
  await h.clickObject(g, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await finish(g, [], 12);
  assert.equal(h.stage(g), C.STAGE.GUARD_FIGHT, "the blocked entry plays the guard scene again");
});

test("probe: a logout in the champion's scene (58); back in, the upper door", async (t) => {
  const f = await lowerTomb(t, C.STAGE.KEY, { items: [] });
  f.player.getInventory().add(new core.Item(C.ITEM.KEY, 1), true);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  h.ticks(f, 4);
  const { g } = relog(t, f);
  assert.equal(h.stage(g), C.STAGE.UPPER_DOOR);
  assert.deepEqual(tile(g.player), [3412, 2848, 0], "the tomb's exit");
  assert.equal(g.player.getInventory().getAmount(C.ITEM.KEY), 0, "the key is used up on the unlock (t3625)");
});

test("probe: a logout in the Sophanem ending (104/106)", async (t) => {
  const f = actor(t, [3279, 2771, 0], { stage: C.STAGE.OSMAN_LEFT, spawn: C.NPC.MAISA_SOPHANEM, offset: [0, -1] });
  await h.talk(f, f.npc);
  await until(f, "Maisa shows you a spear with a keris on the end.");
  const { g } = relog(t, f);
  assert.equal(h.stage(g), C.STAGE.ENDING_SCENE);
  assert.equal(g.player.getInventory().getAmount(C.ITEM.KERIS_PARTISAN), 0);
  const maisa = h.spawn(g, C.NPC.MAISA_SOPHANEM, [3279, 2771, 0]);
  place(g, [3279, 2770, 0]);
  await h.talk(g, maisa);
  for (let i = 0; i < 30 && h.stage(g) < C.STAGE.COMPLETE; i++) { await finish(g, [], 12); h.tick(g); }
  assert.equal(h.stage(g), C.STAGE.COMPLETE, "Maisa finishes it after the relog");
  assert.equal(g.player.getInventory().getAmount(C.ITEM.KERIS_PARTISAN), 1, "once");
});

test("probe: a lost emblem at 34 is crafted again with the mould and an iron bar; a lost mould at 32 is dug up again", async (t) => {
  const f = actor(t, [3404, 2825, 0], { stage: C.STAGE.EMBLEM, fields: { FOUND_MOULD: 4 }, items: [C.ITEM.MOULD, C.ITEM.IRON_BAR], offset: [0, 0] });
  await h.clickObject(f, C.LOC.FURNACE, [3404, 2823], 2);
  await finish(f, ["Yes."]);
  assert.equal(count(f, C.ITEM.EMBLEM), 1);
  assert.equal(count(f, C.ITEM.IRON_BAR), 0);
  assert.equal(h.stage(f), C.STAGE.EMBLEM);
  const g = actor(t, [3411, 2786, 0], { stage: C.STAGE.FURNACE_LIT, fields: { FOUND_MOULD: 4, EXCAVATION: 1 }, items: [C.ITEM.SPADE], offset: [0, 0] });
  await itemOption(g, C.ITEM.SPADE, "Dig"); h.ticks(g, 3); await finish(g);
  assert.equal(count(g, C.ITEM.CHEST), 1, "the chest again, its code opens the mould");
});

test("gating: before the start, mid-quest out of order, and after completion, the quest's locs move no stage and give nothing", async (t) => {
  const LOCS = [
    ["CAMP_EQUIPMENT", [3379, 2791], [3379, 2790]], ["CHEMISTRY_TABLE", [3423, 2905], [3423, 2904]],
    ["FURNACE", [3404, 2823], [3404, 2825]], ["LILY", [3353, 2927], [3353, 2926]],
    ["PILLAR", [3417, 2847], [3417, 2846]], ["STEPPING_STONE", [3353, 2923], [3353, 2921]],
    ["TOA_ENTRANCE", [3357, 2711], [3357, 2713]], ["TOMB_ENTRANCE", [3408, 2847], [3408, 2846]],
    ["WELL", [3400, 2828], [3400, 2827]],
  ];
  for (const stage of [C.STAGE.NOT_STARTED, C.STAGE.MESSAGE, C.STAGE.COMPLETE]) {
    for (const [name, at, from] of LOCS) {
      const f = actor(t, [...from, 0], { stage, offset: [0, 0], items: [C.ITEM.SPADE, C.ITEM.IRON_BAR, 2142], fields: stage === C.STAGE.COMPLETE ? { QUESTCOMPLETE_TYPE: 2 } : {} });
      const before = f.player.getInventory().getItems().map((i) => i?.getId?.() ?? -1).join(",");
      await h.clickObject(f, C.LOC[name], at);
      await finish(f, [], 6);
      h.ticks(f, 4);
      assert.equal(h.stage(f), stage, `${name} at ${stage}`);
      const after = f.player.getInventory().getItems().map((i) => i?.getId?.() ?? -1).join(",");
      if (!(stage === C.STAGE.COMPLETE && name === "CAMP_EQUIPMENT")) assert.equal(after, before, `${name} at ${stage}: inventory`);
      assert.ok(realTile(f.player.getLocation().getX(), f.player.getLocation().getY()) || (stage === C.STAGE.COMPLETE && name === "TOA_ENTRANCE"), `${name} at ${stage}: ${tile(f.player)}`);
    }
  }
});

test("probe: at 20 after a logout (the aftermath cut off), Maisa outside the necropolis plays the aftermath again to 22", async (t) => {
  const f = actor(t, [3344, 2726, 0], { stage: C.STAGE.GUARD_DEFEATED, offset: [0, 0] });
  const maisa = h.spawn(f, C.NPC.MAISA_OUTER, [3326, 2741, 0]);
  place(f, [3327, 2741, 0]);
  await h.talk(f, maisa);
  for (let i = 0; i < 30 && h.stage(f) < C.STAGE.GUARD_TALKED; i++) { await finish(f, [], 12); h.tick(f); }
  assert.equal(h.stage(f), C.STAGE.GUARD_TALKED, JSON.stringify(f.said.slice(-3)));
  assert.ok(f.said.some((s) => s.who === "Head Menaphite Guard" && s.npcId === C.NPC.HEADGUARD_INJURED), "the guard speaks with his own head");
  h.ticks(f, 4);
  assert.deepEqual(tile(f.player), [3344, 2726, 0], "the aftermath's exit");
  endedClean(f);
});

test("the north stairs (43958 down, 43956 up) work too: stage 44 and the mirrored landings (ours, playthrough)", async (t) => {
  const f = await intoTomb(t, { stage: C.STAGE.MAGES_DEAD });
  await finish(f);
  goTo(f, [3436, 9251, 2]);
  await h.clickObject(f, C.LOC.STAIRS_DOWN_NORTH, f.copy([3437, 9252, 2]));
  h.ticks(f, 3);
  assert.equal(h.stage(f), C.STAGE.LOWER_FLOOR);
  assert.deepEqual(tile(f.player), f.copy([3438, 9254, 0]));
  await h.clickObject(f, C.LOC.STAIRS_UP_NORTH, f.copy([3438, 9251, 0]));
  h.ticks(f, 3);
  assert.deepEqual(tile(f.player), f.copy([3437, 9251, 2]));
});

test("Maisa takes her message as the player asks about the happenings (t352: stage 8, the slot empties)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.READ, spawn: C.NPC.MAISA_CAMP, items: [C.ITEM.MESSAGE] });
  await h.talk(f, f.npc);
  await until(f, "Right... so what are these strange happenings?");
  assert.equal(h.stage(f), C.STAGE.MAISA_MET);
  assert.equal(count(f, C.ITEM.MESSAGE), 0);
});

test("Mehhar's menu after an answer leaves out only the option just asked (t3458-t3535)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.MEHHAR_INCANTATION);
  goTo(f, [3378, 9248, 0]);
  const [mehhar] = npcsNear(f, C.NPC.MEHHAR);
  await h.talk(f, mehhar);
  const menu = async () => (await until(f, "I'd better get going.")).text;
  const ALL = ["Tell me more about yourself.", "What do you know about Amascut?", "Tell me more about the war you mentioned.", "I'd better get going."];
  assert.equal(await menu(), ALL.join("|"), "t3458");
  await h.choose(f, ALL[0]);
  assert.equal(await menu(), [ALL[1], ALL[2], ALL[3]].join("|"), "t3480");
  await h.choose(f, ALL[1]);
  assert.equal(await menu(), [ALL[0], ALL[2], ALL[3]].join("|"), "t3497");
  await h.choose(f, ALL[2]);
  assert.equal(await menu(), [ALL[0], ALL[1], ALL[3]].join("|"), "t3535");
  await finish(f, [ALL[3]], 12);
});

test("the Akh's shadow throws while she is above half her hitpoints and casts below (the Wiki; seq 7617 t8762, 9144 t8966)", async (t) => {
  const f = await toAkh(t);
  for (let i = 0; i < 40 && h.stage(f) < C.STAGE.AKH_FIGHT; i++) { await finish(f, [], 10); h.tick(f); }
  await finish(f, [], 10);
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  akh.getCombat().attack(f.player);
  for (let i = 0; i < 60 && !npcsNear(f, C.NPC.AKH_SHADOW, 30).length; i++) fightTick(f);
  const [shadow] = npcsNear(f, C.NPC.AKH_SHADOW, 30);
  assert.ok(shadow, "the shadow rises");
  const seqs = [];
  const perform = shadow.performAnimation.bind(shadow);
  shadow.performAnimation = (a) => { seqs.push(a.getId?.() ?? a.id); return perform(a); };
  for (let i = 0; i < 12 && !seqs.includes(7617); i++) fightTick(f);
  assert.ok(seqs.includes(7617) && !seqs.includes(9144), `throws above half: ${seqs}`);
  akh.setHitpoints(Math.floor(akh.getMaxHitpoints() / 2) - 1);
  seqs.length = 0;
  for (let i = 0; i < 12 && !seqs.includes(9144); i++) fightTick(f);
  assert.ok(seqs.includes(9144), `casts below half: ${seqs} ${JSON.stringify([shadow.isRegistered(), shadow.getCombat().getTarget()?.getUsername?.(), texts(f).slice(-3), tile(shadow), tile(f.player), akh.getHitpoints()])}`);
});

// ---- scene and fight timing against the capture (rev 243; ticks relative to the capture's) ------------------------

const inCopy = (p) => p.x > 6000;
/** The fade overlay's fade in (script 948 from black). */
const isFadeIn = (c) => c.name === "mountSubInterface" && c.args[1] === 174 && c.args[3]?.postScripts?.[0]?.args?.[1] === 0
  && c.args[3]?.postScripts?.[0]?.args?.[3] === 255;
const firstCall = (f, test, from = 0) => f.calls.find((c) => c.tick >= from && test(c))?.tick;
const stageTick = (f, stage) => firstCall(f, (c) => c.name === "sendVarbit" && c.args[0] === 13841 && c.args[1] === stage);
/** Each tick's step of the player inside a copy (teleports left out). */
function copySteps(f, from = 0, to = Infinity) {
  const trail = f.trail.filter((p) => p.tick >= from && p.tick <= to);
  const steps = [];
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i];
    if (!inCopy(a) || !inCopy(b)) continue;
    const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    if (d < 20) steps.push({ tick: b.tick, d });
  }
  return steps;
}
/** Records every animation of the player's NPCs (scene actors and fights) with its tick. */
function watchNpcs(f) {
  f.npcAnims ??= [];
  f.seen ??= new Map();
  // An NPC's first animation can come on the tick it is added (the shadow's rise): watch it as it is added.
  const list = h.core.World.getNpcs();
  if (!list.__bcsAdd) {
    const add = list.add.bind(list);
    list.__bcsAdd = true;
    list.add = (npc) => { const result = add(npc); list.__bcsOnAdd?.(npc); return result; };
  }
  list.__bcsOnAdd = (npc) => { if (npc.getOwner?.() === f.player || npc.getLocation().getX() > 6000) watchNpc(f, npc); };
  f.t?.after?.(() => { if (list.__bcsOnAdd?.owner === f) list.__bcsOnAdd = null; });
  list.__bcsOnAdd.owner = f;
  for (const npc of h.core.World.getNpcs()) {
    if (!npc?.isRegistered?.() || (npc.getOwner?.() !== f.player && npc.getLocation().getX() < 6000)) continue;
    watchNpc(f, npc);
  }
}
function watchNpc(f, npc) {
  if (!f.seen.has(npc)) f.seen.set(npc, f.tick);
  npc.__bcsF = f; // the test watching it now (one added in an earlier test's hook comes over to this one)
  if (npc.__bcsWatched) return;
  npc.__bcsWatched = true;
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => {
    const by = npc.__bcsF;
    by?.npcAnims.push({ tick: by.tick, npc: npc.getId(), id: a.getId?.() ?? a.id, ref: npc });
    return perform(a);
  };
}
/** Continues every line as it shows (noting its tick) and ticks, until `stop()`; `onLine` sees each line first. */
async function drive(f, max, stop = () => false, { picks = [], onLine = () => {} } = {}) {
  f.lines ??= [];
  for (let i = 0; i < max && !stop(); i++) {
    watchNpcs(f);
    const line = h.shown(f);
    if (line?.who === "menu") { await h.choose(f, picks.shift() ?? line.text.split("|")[0]); continue; }
    if (line && !(f.lines.at(-1)?.text === line.text && f.lines.at(-1)?.tick === f.tick)) {
      f.lines.push({ tick: f.tick, text: line.text });
      onLine(line);
      await h.continueLine(f);
      if (h.shown(f)?.text !== line.text) continue;
    }
    h.tick(f);
  }
}
const lineTick = (f, re) => f.lines.find((l) => re.test(l.text))?.tick;

test("the necropolis arrival: camera a tick after the copy, walked steps, the fade in four ticks after the exit and the player's line two after (t400-t437)", async (t) => {
  const f = actor(t, "camp", { stage: C.STAGE.READ, spawn: C.NPC.MAISA_CAMP });
  await h.talk(f, f.npc);
  await finish(f, ["I need to do something first."]);
  f.player.setRunning(true);
  f.trail = [];
  await h.talk(f, f.npc);
  await until(f, "Let's go.");
  await h.choose(f, "Let's go.");
  await drive(f, 150, () => lineTick(f, /^I'm going to have a look around/) !== undefined);
  const copy = f.trail.find(inCopy).tick;
  const exit = f.trail.find((p) => p.tick > copy && !inCopy(p)).tick;
  assert.equal(firstCall(f, (c) => c.name === "sendCameraMoveTo", copy) - copy, 1, "the copy t400, its camera t401");
  const steps = copySteps(f, copy, exit);
  assert.ok(steps.every((s) => s.d <= 1), `walked, not run: ${JSON.stringify(steps)}`);
  // Live takes three diagonals SE to 3327,2740 (t402-t404); our map's loc block on 3324,2742 makes ours four.
  const end = f.trail.filter((p) => p.tick < exit).at(-1);
  assert.deepEqual([end.x - f.trail.find(inCopy).x, end.y - f.trail.find(inCopy).y], [3, -3], "from 3324,2743 to 3327,2740");
  assert.equal(firstCall(f, isFadeIn, exit) - exit, 4, "out at t431, the fade in t435");
  assert.equal(lineTick(f, /^I'm going to have a look around/) - exit, 6, "t437");
});

test("the guard scene: four walked steps and the camera a tick after the copy; Maisa throws on the continue, the guard falls three ticks on, the camera four, her line seven (t551-t579)", async (t) => {
  const f = actor(t, [3357, 2713, 0], { stage: C.STAGE.NECROPOLIS, fields: { INVESTIGATED_CITIZENS: 1 }, offset: [0, 0] });
  f.player.setAttribute("admin:infinite-health", true);
  f.player.setRunning(true);
  f.trail = [];
  await h.clickObject(f, C.LOC.TOA_ENTRANCE, [3357, 2711]);
  await drive(f, 150, () => /^You know too much/.test(h.shown(f)?.text ?? ""));
  const copy = f.trail.find(inCopy).tick;
  assert.equal(firstCall(f, (c) => c.name === "sendCameraMoveTo", copy) - copy, 1, "t551 copy, t552 camera");
  const walk = copySteps(f, copy, copy + 10);
  assert.ok(walk.every((s) => s.d <= 1), `walked: ${JSON.stringify(walk)}`);
  assert.equal(walk.reduce((sum, s) => sum + s.d, 0), 4, "four steps NW (t552-t555)");
  const continued = f.tick + 1; // the continue is read with the next tick's packets
  const cameras = f.calls.filter((c) => c.name === "sendCameraMoveTo").length;
  await drive(f, 30, () => lineTick(f, /^Looks like you need a hand/) !== undefined);
  const thrown = f.npcAnims.find((a) => a.npc === C.NPC.MAISA_ARMED && a.id === C.SEQ.STAKE)?.tick;
  const fell = f.npcAnims.find((a) => a.id === C.SEQ.DEATH)?.tick;
  const camera = f.calls.filter((c) => c.name === "sendCameraMoveTo")[cameras]?.tick;
  assert.equal(thrown, continued, "seq 929 as the line is continued (t572)");
  assert.equal(fell - thrown, 3, "seq 836 t575");
  assert.equal(camera - thrown, 4, "t576");
  assert.equal(lineTick(f, /^Looks like you need a hand/) - thrown, 7, "t579");
});

test("the head guard down: stage 20 three ticks after his fall, the aftermath's copy five, its camera two on, the fade in three (t929-t939)", async (t) => {
  const f = await guardScene(t);
  f.trail = [];
  watchNpcs(f);
  const [guard] = npcsNear(f, C.NPC.HEADGUARD);
  landHit(f.player, guard, guard.getHitpoints());
  await drive(f, 80, () => lineTick(f, /^Nice job keeping things low profile/) !== undefined);
  const fell = f.npcAnims.find((a) => a.npc === C.NPC.HEADGUARD && a.id === 9101)?.tick;
  assert.ok(fell, "he falls with human_death_loop (rsprox 227/00101 t9015)");
  assert.ok(!f.npcAnims.some((a) => a.npc === C.NPC.HEADGUARD && a.id === C.SEQ.DEATH), "not with the ordinary death");
  assert.equal(firstCall(f, (c) => c.name === "sendSoundEffect" && c.args[0] === 512, fell), fell, "with sound 512");
  const stage = stageTick(f, C.STAGE.GUARD_DEFEATED);
  assert.equal(stage - fell, 3, "t929 fall, t932 stage 20");
  const jumps = f.trail.filter((p, i) => i > 0 && p.tick > stage
    && Math.max(Math.abs(p.x - f.trail[i - 1].x), Math.abs(p.y - f.trail[i - 1].y)) >= 2);
  assert.ok(jumps.length, JSON.stringify(f.trail.filter((p) => p.tick >= stage - 2 && p.tick <= stage + 8)));
  const copy = jumps[0].tick;
  assert.equal(copy - fell, 5, "t934");
  assert.equal(firstCall(f, (c) => c.name === "sendCameraMoveTo", copy) - copy, 2, "t936");
  assert.equal(firstCall(f, isFadeIn, copy) - copy, 3, "t937");
});

/** The fight won: ticks until the head guard's fall. */
async function fellGuard(t) {
  const f = await guardScene(t);
  watchNpcs(f);
  const [guard] = npcsNear(f, C.NPC.HEADGUARD);
  landHit(f.player, guard, guard.getHitpoints());
  const fall = () => f.npcAnims.find((a) => a.ref === guard && a.id === 9101);
  for (let i = 0; i < 20 && !fall(); i++) h.tick(f);
  assert.ok(fall(), "he falls");
  return { f, guard, fell: fall().tick };
}
const queued = (npc) => core.World.getRemoveNPCQueue().includes(npc);
const headGuards = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === f.player && npc.getId() === C.NPC.HEADGUARD);

test("the head guard lies until the aftermath's copy takes him, five ticks after his fall; the other guard's fall is heard (rsprox 227/00101 t9015-t9020)", async (t) => {
  const { f, guard, fell } = await fellGuard(t);
  const [other] = npcsNear(f, C.NPC.GUARD_2_COMBAT);
  const heard = [];
  const sender = f.player.getPacketSender();
  const areaSound = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (...args) => { heard.push({ tick: f.tick, args }); return areaSound(...args); };
  const at = [other.getLocation().getX(), other.getLocation().getY(), other.getLocation().getZ()];
  const lying = () => {
    assert.ok(guard.isRegistered() && !queued(guard), `lying ${f.tick - fell} ticks after the fall`);
    assert.ok(guard.hasFlag("movement:walk-through-entities"), "he blocks no tile");
    assert.equal(guard.getHitpoints(), 0);
  };
  const tick = h.tick;
  t.after(() => { h.tick = tick; });
  let taken;
  h.tick = (g) => {
    tick(g);
    if (g !== f) return;
    if (f.tick - fell < 5) lying();
    else taken ??= { tick: f.tick, registered: guard.isRegistered(), queued: queued(guard) };
  };
  lying();
  // Attacked as he lies: no swing of the player's, no second death.
  h.tick(f);
  h.tick(f);
  h.tick(f);
  const swings = f.animations.length;
  await f.connection.dispatch([{ type: "npc_option", index: guard.getIndex(), clickType: 2 }]);
  landHit(f.player, guard, 10);
  await drive(f, 80, () => lineTick(f, /^Nice job keeping things low profile/) !== undefined);
  assert.equal(f.animations.length, swings, "not attacked");
  assert.equal(f.npcAnims.filter((a) => a.ref === guard && a.id === 9101).length, 1, "one death");
  assert.deepEqual(taken, { tick: fell + 5, registered: false, queued: false }, "the copy takes him");
  const otherFell = f.npcAnims.find((a) => a.ref === other && a.id === C.SEQ.DEATH).tick;
  assert.equal(otherFell - fell, 3);
  // sendAreaSound(id, x, y, z, loops, delay, range).
  assert.deepEqual(heard.filter((s) => s.args[0] === 512), [{ tick: otherFell, args: [512, ...at, 1, 0, 10] }]);
  h.ticks(f, 40);
  assert.equal(headGuards(f).length, 0, "gone, and not respawned");
});

// `by`: the most ticks until he is gone. A logout and a teleport end the scene before the aftermath's copy is due; a
// death takes long enough that the copy comes first.
const CUT_OFF = {
  "a logout": { by: 1, cut: (f) => {
    // Player.onLogout leaves the area first (callArea "leave", logout true); the event alone doesn't.
    require("../dist/plugins/PluginManager").PluginManager.callArea(f.player.getArea(), "leave", f.player, true);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  } },
  "a teleport": { by: 1, cut: (f) => f.player.moveTo(new core.Location(...AT.camp)) },
  "the player's death": { by: 5, cut: (f) => { f.player.setAttribute("admin:infinite-health", false); f.player.setHitpoints(0); } },
};
for (const [name, { by, cut }] of Object.entries(CUT_OFF)) {
  // 0: with his fall, before his death is settled; 3: as he lies.
  for (const after of [0, 3]) {
    test(`${name} ${after} ticks after the head guard's fall: he goes with the scene and does not come back`, async (t) => {
      const { f, guard } = await fellGuard(t);
      h.ticks(f, after);
      assert.ok(guard.isRegistered(), "lying");
      cut(f);
      h.ticks(f, by);
      assert.ok(!guard.isRegistered(), "gone");
      h.ticks(f, 40);
      assert.equal(headGuards(f).length, 0, "not respawned");
    });
  }
}
test("a server stop called off as the head guard lies: the copy still takes him, and the scene goes on to 22", async (t) => {
  const { f, guard } = await fellGuard(t);
  h.ticks(f, 3);
  h.PM.emitServerShutdown({ timestamp: Date.now() });
  await drive(f, 200, () => h.stage(f) >= C.STAGE.GUARD_TALKED);
  assert.equal(h.stage(f), C.STAGE.GUARD_TALKED, JSON.stringify(f.said.slice(-3)));
  assert.ok(!guard.isRegistered());
  assert.equal(headGuards(f).length, 0);
});

test("the finale and the camp: every scripted step a walk; the pan walks from three ticks on; 'Excuse me...' before the two come back; Maisa's 'still going' line once (t8449-t8745)", async (t) => {
  const f = actor(t, [3325, 2741, 0], { stage: C.STAGE.PRIEST_TALKED, spawn: C.NPC.MAISA_OUTER, levels: 99, offset: [1, 0] });
  f.player.setAttribute("admin:infinite-health", true);
  f.player.setRunning(true);
  f.trail = [];
  let helpersAtExcuse = null;
  await h.talk(f, f.npc);
  await drive(f, 900, () => h.stage(f) >= C.STAGE.AKH_FIGHT, {
    onLine: (line) => {
      if (/^Excuse me\.\.\./.test(line.text)) helpersAtExcuse = npcsNear(f, 11554, 30).length + npcsNear(f, 11550, 30).length;
    },
  });
  assert.equal(h.stage(f), C.STAGE.AKH_FIGHT);
  const steps = copySteps(f);
  assert.ok(steps.every((s) => s.d <= 1), `walked, not run: ${JSON.stringify(steps.filter((s) => s.d > 1))}`);
  const thanks = lineTick(f, /^Thank you!$/);
  const pan = copySteps(f, thanks, thanks + 14).filter((s) => s.d > 0);
  // Ticks from the tick a continue is read (the line's tick + 1 here; live's response to it, t8487).
  assert.equal(pan[0]?.tick - (thanks + 1), 2, `walks from t8489: ${JSON.stringify(pan)}`);
  assert.equal(pan.reduce((sum, s) => sum + s.d, 0), 7, "seven steps to 3347,2723 (t8489-t8495)");
  assert.equal(helpersAtExcuse, 0, "the two come back on its continue (t8509-t8511)");
  assert.equal(f.lines.filter((l) => /^It's still going to be a bit longer/.test(l.text)).length, 1, "shown once (t8531)");
  assert.equal(lineTick(f, /^Sorry to interrupt/) - (lineTick(f, /^Excuse me\.\.\./) + 1), 4, "t8511-t8515");
  assert.equal(lineTick(f, /^Well\.\.\. that's quite the blockage/) - (thanks + 1), 13, "t8487-t8500");
});

test("the champion's scene to the fight: Thrall of the Devourer at stage 60, its first cast four ticks later, it and the priest facing the player (t3648-t3652)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.KEY, { items: [] });
  f.player.getInventory().add(new core.Item(C.ITEM.KEY, 1), true);
  goTo(f, [3433, 9248, 2]);
  f.player.setRunning(true);
  f.trail = [];
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  await drive(f, 120, () => f.npcAnims?.some((a) => a.npc === C.NPC.CHAMPION));
  const walk = copySteps(f).filter((s) => s.d > 0 && s.d < 5); // the placement in the arena left out
  assert.ok(walk.length >= 4 && walk.every((s) => s.d === 1), `four walked steps W (t3630-t3633): ${JSON.stringify(walk)}`);
  const stage = stageTick(f, C.STAGE.CHAMPION);
  assert.equal(f.npcAnims.find((a) => a.npc === C.NPC.CHAMPION).tick - stage, 4, "t3652");
  assert.ok(f.calls.some((c) => c.name === "sendSong" && c.args[0] === 726 && c.tick === stage), "bcs_combat 726 (t3648)");
  const [champion] = npcsNear(f, C.NPC.CHAMPION, 30);
  const [priest] = npcsNear(f, C.NPC.PRIEST_SCENE, 30);
  // Booleans: a failed equal on a Player prints the whole world.
  assert.ok(champion.getInteractingMobile() === f.player, "it faces the player (t3650)");
  assert.ok(priest?.getInteractingMobile() === f.player, `the priest watches the player (t3650-t5755): ${JSON.stringify([!!priest, npcsNear(f, C.NPC.PRIEST, 30).length, priest && tile(priest), priest?.getInteractingMobile?.()?.getIndex?.()])}`);
});

test("a walk click during the champion scene's walk is turned away: the scripted walk ends on 3416,9248 (Ours)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.KEY, { items: [] });
  f.player.getInventory().add(new core.Item(C.ITEM.KEY, 1), true);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  const at = f.copy([3420, 9248, 2]);
  await drive(f, 120, () => tile(f.player)[0] === at[0] && tile(f.player)[1] === at[1]);
  for (let i = 0; i < 6 && tile(f.player)[0] === at[0]; i++) h.tick(f);
  h.tick(f);
  const [wx, wy] = f.copy([3418, 9252, 2]);
  await h.dispatch(f, { type: "move", worldX: wx, worldY: wy, modifierFlags: 0, run: false });
  await drive(f, 8);
  assert.deepEqual(tile(f.player), f.copy([3416, 9248, 2]), "the scene's tile, not the click's");
});

test("an object click during the champion scene's walk doesn't cut it short: the scene's tile all the same (Ours)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.KEY, { items: [] });
  f.player.getInventory().add(new core.Item(C.ITEM.KEY, 1), true);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  const at = f.copy([3420, 9248, 2]);
  await drive(f, 120, () => tile(f.player)[0] === at[0] && tile(f.player)[1] === at[1]);
  for (let i = 0; i < 6 && tile(f.player)[0] === at[0]; i++) h.tick(f);
  h.tick(f);
  const [x, y] = f.copy([3432, 9248, 2]);
  await f.connection.dispatch([{ type: "object_option", id: C.LOC.DOOR_UPPER_OUTER, x, y, clickType: 1 }]);
  await drive(f, 10);
  assert.deepEqual(tile(f.player), f.copy([3416, 9248, 2]), "the scene's tile, not short of it");
  assert.equal(h.stage(f), C.STAGE.CHAMPION, "the scene played on to the fight");
});

test("back to the champion at 60: minimap off a tick after the click, the copy two, the fade in four, the first cast five after the copy (t5090-t5097)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.CHAMPION);
  goTo(f, [3433, 9248, 2]);
  f.trail = [];
  const clicked = f.tick;
  await h.dispatch(f, { type: "object_option", id: C.LOC.DOOR_UPPER_OUTER, x: f.copy([3432, 9248, 2])[0], y: f.copy([3432, 9248, 2])[1], clickType: 1 });
  await drive(f, 20, () => f.npcAnims?.some((a) => a.npc === C.NPC.CHAMPION));
  const placed = f.trail.find((p) => p.tick > clicked && p.x === f.copy([3420, 9248, 2])[0])?.tick;
  const fade = firstCall(f, (c) => c.name === "mountSubInterface" && c.args[1] === 174, clicked);
  assert.equal(firstCall(f, (c) => c.name === "sendVarbit" && c.args[0] === 6719 && c.args[1] === 2, clicked) - fade, 1, "t5091");
  assert.equal(placed - fade, 2, "t5092");
  assert.ok(f.calls.some((c) => c.name === "sendSong" && c.args[0] === 726 && c.tick === placed), "726 with the copy (t5092)");
  assert.equal(firstCall(f, isFadeIn, placed) - placed, 2, "t5094");
  assert.equal(f.npcAnims.find((a) => a.npc === C.NPC.CHAMPION).tick - placed, 5, "t5097");
});

test("the champion's rift: it closes (9431) a tick after it engulfs and goes the tick after (t5186-t5188)", async (t) => {
  const f = await lowerTomb(t, C.STAGE.CHAMPION);
  goTo(f, [3433, 9248, 2]);
  await h.clickObject(f, C.LOC.DOOR_UPPER_OUTER, f.copy([3432, 9248, 2]));
  for (let i = 0; i < 12 && !npcsNear(f, C.NPC.CHAMPION, 30).length; i++) h.tick(f);
  const [champion] = npcsNear(f, C.NPC.CHAMPION, 30);
  champion.getCombat().attack(f.player);
  for (let i = 0; i < 150 && !npcsNear(f, C.NPC.CHAMPION_RIFT, 30).length; i++) h.tick(f);
  const [rift] = npcsNear(f, C.NPC.CHAMPION_RIFT, 30);
  assert.ok(rift, "a rift");
  const seqs = [];
  const perform = rift.performAnimation.bind(rift);
  rift.performAnimation = (a) => { seqs.push({ tick: f.tick, id: a.getId?.() ?? a.id }); return perform(a); };
  let gone;
  for (let i = 0; i < 40 && gone === undefined; i++) { h.tick(f); if (!rift.isRegistered()) gone = f.tick; }
  const engulfed = f.messages.find((m) => /The shadows engulf you!/.test(m.text))?.tick;
  assert.ok(engulfed, "it engulfs");
  assert.equal(seqs.find((s) => s.id === 9431)?.tick - engulfed, 1, "t5187");
  assert.equal(gone - engulfed, 2, "t5188");
});

test("the Akh's lightning covers live's eight rows: 1, 1, 3, 3, 5, 5, 5 and 1 tiles (t8868)", () => {
  const { coneTiles } = require("../plugins/quests/beneathcursedsands/Combat.BeneathCursedSands");
  const tiles = coneTiles([0, 0], [0, 1]);
  const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((y) => tiles.filter((tile) => tile.y === y).length);
  assert.deepEqual(rows, [1, 1, 3, 3, 5, 5, 5, 1]);
  assert.deepEqual(tiles.find((tile) => tile.x === 2 && tile.y === 5).distance, 7, "three cycles a Manhattan tile");
});

async function akhFight(t) {
  const f = actor(t, [3325, 2741, 0], { stage: C.STAGE.PRIEST_TALKED, spawn: C.NPC.MAISA_OUTER, levels: 99, offset: [1, 0] });
  f.player.setAttribute("admin:infinite-health", true);
  // PacketSender.sendSoundEffect returns nothing when the session doesn't take the packet: no chaining off it.
  const sender = f.player.getPacketSender(), sound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (...args) => { sound(...args); return undefined; };
  await h.talk(f, f.npc);
  await drive(f, 900, () => h.stage(f) >= C.STAGE.AKH_FIGHT);
  return f;
}

test("the Akh's cycle: her first slash three ticks in; the shadow on her third action (8970 on both), its first throw six on; lightning (8977) on the seventh; the darkness ten actions after the rise; her next action four after it clears (t8745-t8861)", async (t) => {
  const f = await akhFight(t);
  const start = stageTick(f, C.STAGE.AKH_FIGHT);
  let cleared;
  for (let i = 0; i < 160 && cleared === undefined; i++) {
    watchNpcs(f);
    fightTick(f);
    cleared = firstCall(f, (c) => c.name === "sendClientScript" && c.args[0] === 6039 && c.args[1] === 255);
  }
  for (let i = 0; i < 8; i++) { watchNpcs(f); fightTick(f); }
  const dark = f.messages.find((m) => /Darkness begins to surround you!/.test(m.text))?.tick;
  assert.ok(dark && cleared, "a darkness, cleared");
  const akhSeqs = f.npcAnims.filter((a) => a.npc === C.NPC.AKH && [390, 8970, 8977].includes(a.id));
  const actions = [...akhSeqs.map((a) => ({ tick: a.tick, id: a.id })), { tick: dark, id: "darkness" }].sort((a, b) => a.tick - b.tick);
  assert.equal(actions[0].tick - start, 3, "t8745 stage 98, t8748 her first slash");
  assert.equal(actions[2].id, 8970, `the shadow on her third action (t8756): ${JSON.stringify(actions.slice(0, 4))}`);
  const shadowRise = f.npcAnims.find((a) => a.npc === C.NPC.AKH_SHADOW && a.id === 8970)?.tick;
  assert.equal(shadowRise, actions[2].tick, "it rises with her (8970)");
  assert.equal(f.npcAnims.find((a) => a.npc === C.NPC.AKH_SHADOW && a.id === 7617).tick - shadowRise, 6, "t8762");
  assert.equal(actions[6].id, 8977, "lightning on the seventh (t8772)");
  assert.equal(actions[12].id, "darkness", `the tenth action after the rise: ${JSON.stringify(actions.slice(0, 14))}`);
  assert.equal(actions.find((a) => a.tick > cleared)?.tick - cleared, 4, "t8857-t8861");
  const darkSounds = f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick === dark).map((c) => c.args[0]);
  assert.ok(darkSounds.includes(198) && darkSounds.includes(5587), `sounds 198 and 5587 (t8852): ${darkSounds}`);
});

test("the Akh dead: the shadow falls with her (836), the fire's Leave (44027) and the Sphinx (387) (t9103-t9106)", async (t) => {
  const f = await akhFight(t);
  for (let i = 0; i < 40 && !npcsNear(f, C.NPC.AKH_SHADOW, 30).length; i++) { watchNpcs(f); fightTick(f); }
  watchNpcs(f);
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  landHit(f.player, akh, akh.getHitpoints());
  for (let i = 0; i < 12 && h.stage(f) < C.STAGE.AKH_DEAD; i++) fightTick(f);
  fightTick(f);
  const stage = stageTick(f, C.STAGE.AKH_DEAD);
  assert.equal(f.npcAnims.find((a) => a.npc === C.NPC.AKH_SHADOW && a.id === C.SEQ.DEATH)?.tick, stage, "t9105");
  assert.ok(f.calls.some((c) => c.name === "sendSong" && c.args[0] === 387 && c.tick === stage + 1), "t9106");
  const leave = f.player.getPrivateArea().sourceTile(3370, 2796, 0);
  const ids = core.ObjectManager.objectsAt(leave).map((object) => object.getId());
  assert.ok(ids.includes(C.LOC.FIRE_LEAVE), `bcs_magic_fire_leave in the copy (t9105): ${ids}`);
  assert.ok(!ids.includes(C.LOC.FIRE_ESCAPE) && !ids.includes(C.LOC.FIRE_ESCAPE_NOOP), `in place of the escape: ${ids}`);
  // Ours: Leave takes the player out; Osman at the camp has the talk the copy's Osman had.
  f.player.moveTo(new core.Location(leave.getX(), leave.getY() + 1, 0));
  h.tick(f);
  await h.clickObject(f, C.LOC.FIRE_LEAVE, [leave.getX(), leave.getY()]);
  for (let i = 0; i < 20 && f.player.getLocation().getX() > 6000; i++) h.tick(f);
  assert.ok(f.player.getLocation().getX() < 6000, "out of the copy");
  const osman = h.spawn(f, C.NPC.OSMAN_CAMP, [f.player.getLocation().getX() + 1, f.player.getLocation().getY(), 0]);
  await h.talk(f, osman);
  await until(f, "Osman departs.");
  await finish(f, [], 10);
  assert.equal(h.stage(f), C.STAGE.OSMAN_LEFT);
});

test("'Osman departs.' stays up through the fade; stage 102 and the camp three ticks on, the fade in on the next (t9169-t9173)", async (t) => {
  const f = await akhFight(t);
  const [akh] = npcsNear(f, C.NPC.AKH, 30);
  landHit(f.player, akh, akh.getHitpoints());
  await drive(f, 120, () => /^Osman departs\./.test(h.shown(f)?.text ?? "") || h.stage(f) >= C.STAGE.OSMAN_LEFT);
  assert.match(h.shown(f)?.text ?? "", /^Osman departs\./);
  const shown = f.tick;
  for (let i = 0; i < 6 && h.stage(f) < C.STAGE.OSMAN_LEFT; i++) h.tick(f);
  h.ticks(f, 2);
  const stage = stageTick(f, C.STAGE.OSMAN_LEFT);
  assert.equal(stage - shown, 3, "t9169-t9172");
  assert.equal(firstCall(f, isFadeIn, stage) - stage, 1, "t9173");
  assert.match(h.shown(f)?.text ?? "", /^Osman departs\./, "the box stays up (t9172-t9176)");
  assert.ok(f.player.getLocation().getX() < 6000, "at the real camp");
});

// Thirteen darts in two recordings (one is rsprox 227/00101, t9552-t9635): hits of 5 to 10, held three ticks in all but one.
for (const [roll, damage] of [[0, 5], [0.999, 10]]) {
  test(`a tomb dart hits ${damage} on a roll of ${roll} and holds the player three ticks`, async (t) => {
    const f = await lowerTomb(t, C.STAGE.LOWER_FLOOR);
    goTo(f, [3411, 9236, 0]);
    const queue = f.player.getMovementQueue();
    const hits = [];
    const hitQueue = f.player.getCombat().getHitQueue(), add = hitQueue.addPendingDamage.bind(hitQueue);
    t.mock.method(hitQueue, "addPendingDamage", (list) => { hits.push(...list.map((hit) => hit.getDamage())); return add(list); });
    t.mock.method(Math, "random", () => roll);
    let waited = 0;
    while (!hits.length && waited++ < 40) h.tick(f);
    assert.deepEqual(hits, [damage]);
    assert.equal(queue.isMovementBlocked(), true);
    let held = 0;
    while (queue.isMovementBlocked() && held < 10) { h.tick(f); held++; }
    assert.equal(held, 3);
  });
}
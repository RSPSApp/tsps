// From server/: node --test tests/legends-quest-demon.test.cjs (after yarn build).
//
// Legends' Quest: Nezikchened's three fights and the attack on Ungadulu against the user's capture
// "Legends' Quest" (rev 243) and the Wiki: where he appears, his lines and their ticks, the Prayer
// drain, his swings and casts, each fight's end tick by tick, the stage, and that a fight cut short
// leaves the step repeatable. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { createCommon, STAGE, NPC, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Demon = require("../plugins/quests/legendsquest/Demon.LegendsQuest");

const { TEXT, ANIM, SOUND, GFX, FIGHT, HEROES_ATTRIBUTE } = Demon;
const BUSY = 12393;
const OCTAGRAM = { player: [2791, 9328, 0], ungadulu: [2791, 9327, 0] };
const SPRING = { player: [2390, 4690, 0], boulder: [2386, 4689, 0] };
const TOTEM = { player: [2852, 2918, 0], pole: [2852, 2917, 0] };
let core;
let common;
const legends = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2791, 9328], [2390, 4690], [2852, 2918]]) core.RegionManager.loadMapFiles(x, y);
  // The entry file registers the unit once it is rebuilt; until then the test registers it itself.
  if (!Demon.common()) {
    const api = H.PM.createApi("LegendsQuest");
    const shared = createCommon(api);
    shared.setQuest(legends());
    Demon.register(api, shared);
  }
  common = Demon.common();
});
after(() => H.shutdown());

/** One game tick, then the world's NPC pass for the player's own NPCs (their walks and fights). */
function tick(f) {
  H.tick(f);
  HitQueue.processAll(core.World.processCycle);
  for (const npc of core.NPC.ownedBy(f.player)) npc.process();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };

function player(t, { stage, at, prayer = 55, hitpoints = 70, agility = 60, attributes = {} } = {}) {
  const f = H.actor(t, { at });
  f.says = [];
  f.projectiles = [];
  f.npcAnims = [];
  f.npcSays = [];
  const sender = f.player.getPacketSender();
  const projectile = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (...args) => { f.projectiles.push({ tick: f.tick, args }); return projectile(...args); };
  f.sounds = [];
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay, ...rest) => { f.sounds.push({ tick: f.tick, id, loops, delay }); return effect(id, loops, delay, ...rest); };
  // Entering a music area is not the fight's.
  const push = f.messages.push.bind(f.messages);
  f.messages.push = (entry) => (String(entry.text).startsWith("You have unlocked a new music track") ? f.messages.length : push(entry));
  f.player.gfx = [];
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g, ...rest) => { f.player.gfx.push({ tick: f.tick, id: g?.getId?.(), delay: g?.getDelay?.(), height: g?.getHeight?.() }); return graphic(g, ...rest); };
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, text }); return force(text, ...rest); };
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [[core.Skill.HITPOINTS, hitpoints], [core.Skill.PRAYER, prayer], [core.Skill.AGILITY, agility]]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  legends().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  t.after(() => { f.restoreSpawn?.(); common.units.demon.reset(f.player); });
  tick(f);
  return f;
}

/** Records an NPC's animations, graphics and overheads with the tick. */
function watch(f, npc) {
  const anim = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation, ...rest) => { f.npcAnims.push({ tick: f.tick, npc, id: animation?.getId?.() }); return anim(animation, ...rest); };
  const say = npc.forceChat.bind(npc);
  npc.forceChat = (text, ...rest) => { f.npcSays.push({ tick: f.tick, npc, text }); return say(text, ...rest); };
  npc.gfx = [];
  const graphic = npc.performGraphic.bind(npc);
  npc.performGraphic = (g, ...rest) => { npc.gfx.push({ tick: f.tick, id: g?.getId?.() }); return graphic(g, ...rest); };
  return npc;
}

/** Summons him, recording every NPC the unit spawns from its first tick. */
function summon(f, fight, tile, options) {
  const spawn = common.spawn;
  common.spawn = (...args) => {
    const npc = spawn(...args);
    return npc ? watch(f, npc) : npc;
  };
  f.restoreSpawn = () => { common.spawn = spawn; };
  f.start = f.tick;
  try {
    return common.units.demon.summon(f.player, fight, tile, options);
  } finally {
    if (fight !== FIGHT.TOTEM) f.restoreSpawn();
  }
}

const texts = (f, from = 0) => f.messages.filter((entry) => entry.tick >= from).map((entry) => entry.text);
const tickOf = (f, text) => f.messages.find((entry) => entry.text === text)?.tick - f.start;
const sayTick = (f, text) => f.npcSays.find((entry) => entry.text === text)?.tick - f.start;
const prayer = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const hp = (f) => f.player.getHitpoints();
const sounds = (f, id) => f.sounds.filter((sound) => sound.id === id);
const busyValues = (f, from = 0) => H.callsNamed(f, "sendVarbit", from).filter((c) => c.args[0] === BUSY).map((c) => c.args[1]);
const boxes = (f) => H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((229 << 16) | 3)).map((call) => String(call.args[0]).replace(/<br>/g, " "));
const stage = (f) => legends().getStage(f.player);
function withRandom(t, value) {
  const original = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  t.after(() => { Math.random = original; });
}
/** Brings him to 0 HP on this tick, as a last hit does, and makes that tick the reference. */
function finish(f, npc) {
  npc.setHitpoints(0);
  f.start = f.tick;
}

// ---- the combat definition ------------------------------------------------------------------------------

test("his definition: block 65, death 67, his hit and death sounds, no respawn; 150 HP, max hit 18, speed 5 (capture; Wiki: Nezikchened)", () => {
  // The harness boots without the NPC definition loader, so the data is read as the loader reads it.
  const defs = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/npc-combat-defs.json"), "utf8")).npcs;
  assert.deepEqual(defs[NPC.NEZIKCHENED], { name: "Nezikchened", anims: { attack: 64, block: 65, death: 67 }, sounds: { death: 403, hit: 404 }, respawn: 0 });
  const monster = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/monsters-complete.json"), "utf8"))[NPC.NEZIKCHENED];
  assert.deepEqual([monster.hitpoints, monster.max_hit, monster.attack_speed, monster.size], [150, 18, 5, 3]);
  assert.equal(Demon.ATTACK_SPEED, 5);
  assert.equal(Demon.MAX_HIT, 18);
});

// ---- octagram ---------------------------------------------------------------------------------------------

test("octagram: he rises one tile west of Ungadulu, speaks, drains Prayer to 1 and swings with 64 and sound 400 (t3393-3397)", (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player });
  const ungadulu = watch(f, H.spawn(f, NPC.UNGADULU, OCTAGRAM.ungadulu));
  const npc = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu, { npc: ungadulu });
  assert.deepEqual(H.xy(npc.getLocation()), [2790, 9327, 0]);
  assert.equal(npc.getOwner(), f.player);
  assert.equal(npc.isOwnerOnly(), true);
  assert.deepEqual(texts(f, f.start), [`Nezikchened: ${TEXT.FAITH}`, TEXT.HOPELESS]);
  assert.equal(sayTick(f, TEXT.FAITH), 0);
  assert.equal(prayer(f), 1, "55 -> 1");
  assert.ok(f.npcAnims.some((a) => a.npc === ungadulu && a.id === ANIM.UNGADULU_FALLS && a.tick === f.start));
  assert.equal(common.units.demon.active(f.player), true);
  assert.equal(common.units.demon.summon(f.player, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu), npc, "a second call returns the one there");
  // He rises over the player, who steps out from under him as the capture's did (t3395-3396).
  f.player.moveTo(new core.Location(2794, 9328, 0));
  ticks(f, 12);
  assert.ok(f.npcAnims.some((a) => a.npc === ungadulu && a.id === ANIM.RESET && a.tick === f.start + 11), "Ungadulu is up 11 ticks on (t3404)");
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.ATTACK), "he swings");
  assert.ok(sounds(f, SOUND.ATTACK).length >= 1);
  assert.equal(stage(f), STAGE.BOOK_USED);
});

test("octagram: the Prayer drain is 90% and five points of what the player has (Wiki; capture 55 -> 1)", (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player, prayer: 99 });
  summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  assert.equal(prayer(f), 99 - 89 - 5);
  const low = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player, prayer: 3 });
  summon(low, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  assert.equal(prayer(low), 0);
});

test("octagram: soaked in holy water first, the demon's skin smokes (Wiki transcript)", (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player, attributes: { [ATTR.SOAKED]: 1 } });
  summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  assert.deepEqual(texts(f, f.start).slice(2), [TEXT.SMOKING, `Nezikchened: ${TEXT.BURNS}`]);
});

test("octagram: at 0 HP he stays up; stage 12, the chant, the bolt, the hit and his death tick by tick (t3582-3599)", (t) => {
  withRandom(t, 0.6); // the bolt: 1 + floor(0.6 * 20) = 13, the capture's
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player });
  const npc = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  let freed = 0;
  const talk = common.units.talk;
  common.units.talk = { ...talk, ungaduluFreed: () => { freed++; } };
  t.after(() => { common.units.talk = talk; });
  ticks(f, 3);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 70, false);
  const sent = f.messages.length;
  finish(f, npc);
  assert.equal(npc.isRegistered(), true, "no death at 0 HP");
  assert.equal(stage(f), STAGE.BOOK_USED);
  ticks(f, 1);
  assert.equal(stage(f), STAGE.DEMON_FIRE, "stage 12 a tick after the last hit (t3583)");
  assert.deepEqual(f.messages.slice(sent).map((m) => m.text), [`Nezikchened: ${TEXT.RETURN}`, TEXT.CHANT]);
  assert.equal(common.isBusy(f.player), true);
  const before = hp(f);
  ticks(f, 9);
  assert.equal(tickOf(f, `Nezikchened: ${TEXT.TASTE}`), 4);
  assert.equal(tickOf(f, TEXT.BOLT), 7);
  assert.ok(npc.gfx.some((g) => g.id === GFX.BOLT_IMPACT && g.tick === f.start + 7), "128 on him (t3589)");
  assert.ok(sounds(f, SOUND.BOLT).some((call) => call.tick === f.start + 7 && call.loops === 3), "fire_bolt_all three times");
  assert.equal(tickOf(f, TEXT.LAUGH), 8);
  assert.equal(sayTick(f, TEXT.LAUGH), 8, "the overhead carries his name too (t3590)");
  assert.equal(hp(f), before, "no hit before the hold ends");
  assert.equal(common.isBusy(f.player), true);
  ticks(f, 2);
  assert.equal(common.isBusy(f.player), false, "let go at +11 (t3593)");
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.DEATH && a.tick === f.start + 11));
  assert.ok(sounds(f, SOUND.DEATH).some((call) => call.tick === f.start + 11));
  assert.equal(hp(f), before - 13, "the bolt's hit, whatever is prayed");
  assert.equal(npc.isRegistered(), true);
  ticks(f, 6);
  assert.equal(tickOf(f, TEXT.VANISHES), 17);
  assert.equal(npc.isRegistered(), false, "gone six ticks after his death animation (t3599)");
  assert.equal(common.units.demon.active(f.player), false);
  assert.equal(freed, 1);
  assert.equal(common.units.demon.summon(f.player, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu), null, "not again once beaten");
  const bolt = f.projectiles.find((p) => p.args[4] === GFX.BOLT);
  assert.equal(bolt?.tick, f.start + 7, "projectile 127 from him (t3589)");
  assert.deepEqual(bolt.args.slice(5, 7).concat(bolt.args.slice(8, 11)), [43, 31, 51, 16, 64], "172 -> 124 on the wire, launched at 51, angle 16, progress 64");
});

test("a fight cut short removes him and leaves the stage: logout, walking off, death; the step summons him again", (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player });
  const first = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  ticks(f, 3);
  first.setHitpoints(40);
  f.player.moveTo(new core.Location(2760, 9300, 0));
  ticks(f, 2);
  assert.equal(first.isRegistered(), false, "he goes when the player is far off");
  assert.equal(stage(f), STAGE.BOOK_USED);
  f.player.moveTo(new core.Location(...OCTAGRAM.player));
  ticks(f, 1);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 40, false);
  const second = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  assert.notEqual(second, first);
  assert.equal(second.getHitpoints(), 150, "each fight starts fresh");
  assert.equal(prayer(f), 0, "drained again: 40 - 36 - 5 is below nothing");
  H.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(second.isRegistered(), false, "gone on logout");
  const third = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
  ticks(f, 2);
  assert.equal(third.isRegistered(), false, "gone when the player dies");
  assert.equal(stage(f), STAGE.BOOK_USED);
});

test("no fight for a stage that has none: before the book's stage, after completion, an unknown name", (t) => {
  const f = player(t, { stage: STAGE.MET_UNGADULU, at: OCTAGRAM.player });
  assert.equal(summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu), null);
  assert.equal(summon(f, FIGHT.SPRING, SPRING.boulder), null);
  assert.equal(summon(f, FIGHT.TOTEM, TOTEM.pole), null);
  assert.equal(summon(f, "nowhere", TOTEM.pole), null);
  const done = player(t, { stage: STAGE.COMPLETE, at: TOTEM.player });
  assert.equal(summon(done, FIGHT.TOTEM, TOTEM.pole), null);
  assert.equal(prayer(done), 55);
});

test("out of reach for 20 ticks he casts every 5: 69, projectile 195, area sound 132; Protect from Magic splashes (t3429-3579, t8062)", (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: OCTAGRAM.player, prayer: 99 });
  const npc = summon(f, FIGHT.OCTAGRAM, OCTAGRAM.ungadulu);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
  // He is held where he rose and the player stands off, as behind the capture's desk and pole.
  npc.getMovementQueue().setBlockMovement(true);
  f.player.moveTo(new core.Location(2795, 9328, 0));
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  const from = f.tick;
  ticks(f, 18);
  assert.ok(!f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.CAST), "not yet");
  const before = hp(f);
  ticks(f, 16);
  const casts = f.npcAnims.filter((a) => a.npc === npc && a.id === ANIM.CAST && a.tick > from);
  assert.ok(casts.length >= 2, `casts: ${casts.length}`);
  assert.equal(casts[1].tick - casts[0].tick, 5);
  assert.ok(sounds(f, SOUND.SPLASH).length >= 1, "spellfail");
  assert.equal(hp(f), before, "nothing through Protect from Magic");
  const flames = f.projectiles.filter((p) => p.args[4] === GFX.FLAMESTRIKE);
  assert.equal(flames.length, casts.length, "projectile 195 with every cast");
  // From his south-west tile (2790,9327) to (2795,9328) is 5 tiles: landing at 46 + 10 a tile (66 at the capture's 2).
  assert.deepEqual([H.xy(flames[0].args[0]), flames[0].args[3], flames[0].args[8]], [[2790, 9327, 0], 96, 51]);
  assert.ok(f.player.gfx.some((g) => g.id === GFX.SPLASH && g.delay === 96 && g.height === 124), "failedspell_impact as it lands");
  assert.ok(sounds(f, SOUND.SPLASH).every((sound) => sound.delay === 96));
  // Beside him again, he swings.
  npc.getMovementQueue().setBlockMovement(false);
  f.player.moveTo(new core.Location(2793, 9328, 0));
  const back = f.tick;
  ticks(f, 12);
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.ATTACK && a.tick > back), "melee once in reach");
});

// ---- spring -----------------------------------------------------------------------------------------------

test("spring: three west and one north of the Boulder; the Holy Force's messages and half the Prayer (t6872)", (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: SPRING.player, prayer: 53 });
  const npc = summon(f, FIGHT.SPRING, SPRING.boulder, { holyForce: true });
  assert.deepEqual(H.xy(npc.getLocation()), [2383, 4690, 0]);
  assert.deepEqual(texts(f, f.start), [TEXT.LOSS, TEXT.WEAKENED, `Nezikchened: ${TEXT.PERISH}`, TEXT.DREAD]);
  assert.equal(sayTick(f, TEXT.PERISH), 0);
  assert.equal(prayer(f), 27, "53 -> 27");
});

test("spring without the Holy Force: no weakening line, and three quarters of the Prayer (Wiki; Ours)", (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: SPRING.player, prayer: 53 });
  summon(f, FIGHT.SPRING, SPRING.boulder);
  assert.deepEqual(texts(f, f.start), [TEXT.LOSS, `Nezikchened: ${TEXT.PERISH}`, TEXT.DREAD]);
  assert.equal(prayer(f), 53 - 39);
});

test("spring: at 0 HP stage 22 and his three steps three ticks apart, gone six ticks later (t7109-7122)", (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: SPRING.player });
  const npc = summon(f, FIGHT.SPRING, SPRING.boulder, { holyForce: true });
  let told = null;
  const lower = common.units.lower;
  common.units.lower = { ...lower, demonDefeated: (who, fight) => { told = fight; } };
  t.after(() => { common.units.lower = lower; });
  ticks(f, 2);
  const sent = f.messages.length;
  finish(f, npc);
  ticks(f, 1);
  assert.equal(stage(f), STAGE.DEMON_SPRING);
  assert.deepEqual(f.messages.slice(sent).map((m) => m.text), [TEXT.ANGRY], "the first line is an overhead only (t7110)");
  assert.equal(sayTick(f, TEXT.FOUL), 1);
  ticks(f, 6);
  assert.deepEqual(f.messages.slice(sent).map((m) => [m.tick - f.start, m.text]), [
    [1, TEXT.ANGRY], [4, `Nezikchened: ${TEXT.CHALLENGE}`], [4, TEXT.FINAL_BLOW], [7, TEXT.NOT_OVER], [7, TEXT.CRUMBLES],
  ]);
  assert.equal(sayTick(f, TEXT.CHALLENGE), 4);
  assert.equal(sayTick(f, TEXT.NOT_OVER), 7);
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.DEATH && a.tick === f.start + 7));
  assert.ok(sounds(f, SOUND.DEATH).some((call) => call.tick === f.start + 7));
  assert.equal(common.isBusy(f.player), false, "free as he crumbles (t7116)");
  assert.deepEqual(busyValues(f, f.start), [1, 0]);
  ticks(f, 5);
  assert.equal(npc.isRegistered(), true);
  ticks(f, 1);
  assert.equal(npc.isRegistered(), false);
  assert.equal(told, FIGHT.SPRING);
});

test("spring: a swing can be the thrown dagger: dodged (t6957), or a quarter of the player's Hitpoints (Wiki)", (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: [2387, 4691, 0], agility: 99 });
  let roll = 0; // the throw is rolled, then the dodge
  withRandom(t, () => roll);
  const npc = summon(f, FIGHT.SPRING, SPRING.boulder, { holyForce: true });
  for (let i = 0; i < 25 && !texts(f).includes(TEXT.DAGGER); i++) tick(f);
  const thrown = f.messages.findIndex((m) => m.text === TEXT.DAGGER);
  assert.ok(thrown >= 0, "he throws");
  assert.equal(f.messages[thrown + 1].text, TEXT.DAGGER_DODGED);
  assert.equal(f.messages[thrown + 1].tick, f.messages[thrown].tick);
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.ATTACK && a.tick === f.messages[thrown].tick), "with his swing");
  assert.equal(hp(f), 70);
  common.units.demon.reset(f.player);

  const low = player(t, { stage: STAGE.DAGGER, at: [2387, 4691, 0], agility: 1, hitpoints: 80 });
  roll = 0.01; // under the throw's chance, over a level 1 dodge's 1 in 256
  summon(low, FIGHT.SPRING, SPRING.boulder, { holyForce: true });
  for (let i = 0; i < 25 && !texts(low).includes(TEXT.DAGGER); i++) tick(low);
  const at = low.messages.findIndex((m) => m.text === TEXT.DAGGER);
  assert.equal(low.messages[at + 1].text, TEXT.DAGGER_HIT);
  ticks(low, 1);
  assert.equal(hp(low), 60, "25% of 80");
});

// ---- totem ------------------------------------------------------------------------------------------------

test("totem: three north of the pole, stage 32, the held speech, the drain at +12 and the hold's end at +16 (t8014-8030)", (t) => {
  const f = player(t, { stage: STAGE.TOTEM, at: TOTEM.player, prayer: 46 });
  const from = f.tick;
  const npc = summon(f, FIGHT.TOTEM, TOTEM.pole);
  assert.deepEqual(H.xy(npc.getLocation()), [2852, 2920, 0]);
  assert.equal(stage(f), STAGE.DEMON_TOTEM);
  assert.equal(common.isBusy(f.player), true);
  assert.equal(f.player.getCombat().isHeldStall(), true, "his hits wait for the end of the speech");
  ticks(f, 11);
  assert.equal(prayer(f), 46);
  ticks(f, 4);
  assert.equal(common.isBusy(f.player), true);
  assert.equal(hp(f), 70, "nothing lands while the player is held");
  ticks(f, 1);
  assert.deepEqual(f.messages.filter((m) => m.tick >= from).map((m) => [m.tick - f.start, m.text]), [
    [0, `Nezikchened: ${TEXT.DEFILE}`], [3, `Nezikchened: ${TEXT.LESSON}`], [6, TEXT.RAGE], [8, `Nezikchened: ${TEXT.GRAAARGH}`],
    [10, `Nezikchened: ${TEXT.KILL_THEE}`], [12, TEXT.GREAT_LOSS], [14, `Nezikchened: ${TEXT.FAITH}`],
  ]);
  assert.equal(prayer(f), 12, "46 -> 12");
  assert.equal(common.isBusy(f.player), false);
  assert.equal(f.player.getCombat().isHeldStall(), false);
  assert.deepEqual(busyValues(f, from), [1, 0]);
  const swings = f.npcAnims.filter((a) => a.npc === npc && a.id === ANIM.ATTACK && a.tick <= f.start + 16);
  assert.ok(swings.length >= 2, `he swings while he speaks: ${swings.length}`);
});

test("totem: the killing blow, stage 35, his three lines, the player's two replies, then the jungle is told (t8135-8154)", (t) => {
  const f = player(t, { stage: STAGE.TOTEM, at: TOTEM.player });
  const npc = summon(f, FIGHT.TOTEM, TOTEM.pole);
  let told = null;
  const jungle = common.units.jungle;
  common.units.jungle = { ...jungle, demonDefeated: (who, fight) => { told = fight; } };
  t.after(() => { common.units.jungle = jungle; });
  ticks(f, 18);
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  const sent = f.messages.length;
  finish(f, npc);
  ticks(f, 1);
  assert.equal(stage(f), STAGE.DEMON_FINAL);
  assert.equal(common.isBusy(f.player), true);
  ticks(f, 12);
  assert.deepEqual(f.messages.slice(sent).map((m) => [m.tick - f.start, m.text]), [
    [1, TEXT.KILLING_BLOW], [4, `Nezikchened: ${TEXT.NOOO}`], [7, `Nezikchened: ${TEXT.MORTAL}`], [10, `Nezikchened: ${TEXT.REVENGE}`],
  ]);
  assert.deepEqual(f.says.map((s) => [s.tick - f.start, s.text]), [[13, TEXT.WHATEVER]]);
  assert.ok(f.npcAnims.some((a) => a.npc === npc && a.id === ANIM.DEATH && a.tick === f.start + 13));
  assert.equal(common.isBusy(f.player), false);
  assert.equal(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC), true, "the game leaves the prayers alone");
  assert.equal(told, null);
  ticks(f, 6);
  assert.deepEqual(f.says.map((s) => [s.tick - f.start, s.text]), [[13, TEXT.WHATEVER], [19, TEXT.HEARD_IT]]);
  assert.equal(npc.isRegistered(), false);
  assert.equal(told, FIGHT.TOTEM);
  assert.ok(!texts(f).includes(TEXT.CRUMBLES));
});

test("totem with Viyeldi slain: he chants a hero up, strongest first, and each beaten hero stays beaten (Wiki)", (t) => {
  const f = player(t, { stage: STAGE.TOTEM, at: TOTEM.player, hitpoints: 99, attributes: { [ATTR.VIYELDI]: 1 } });
  const npc = summon(f, FIGHT.TOTEM, TOTEM.pole);
  const heroes = () => core.NPC.ownedBy(f.player).filter((n) => n !== npc);
  ticks(f, 12);
  assert.deepEqual(texts(f, f.start).slice(0, 7), [
    `Nezikchened: ${TEXT.DEFILE}`, `Nezikchened: ${TEXT.LESSON}`, TEXT.HERO_CHANT, `Nezikchened: ${TEXT.PROTECTORS}`,
    `Nezikchened: ${TEXT.DO_NOT_REST}`, `San Tojalon: ${TEXT.HERO_CORRUPTED}`, `San Tojalon: ${TEXT.HERO_SLAVES}`,
  ]);
  assert.equal(heroes().length, 1);
  assert.equal(heroes()[0].getId(), NPC.SAN_TOJALON);
  assert.equal(common.isBusy(f.player), false);
  assert.equal(npc.getCombat().getTarget(), null, "he stands by");
  const order = [];
  for (const [id, name] of [[NPC.SAN_TOJALON, "San Tojalon"], [NPC.IRVIG_SENAY, "Irvig Senay"], [NPC.RANALPH_DEVERE, "Ranalph Devere"]]) {
    f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    const [hero] = heroes();
    assert.equal(hero?.getId(), id);
    order.push(name);
    const sent = f.messages.length;
    hero.setHitpoints(0);
    assert.ok(f.messages.slice(sent).map((m) => m.text).join(" ").includes(`as you slay ${name}.`));
    assert.ok(f.messages.slice(sent).some((m) => m.text.endsWith(": Argh!")));
    ticks(f, 4 + 7);
    core.World.getNpcs().remove(hero);
  }
  assert.equal(Number(f.player.getAttribute(HEROES_ATTRIBUTE)), 7);
  assert.ok(texts(f).includes("Ranalph Deverey: ...until the beast is slain!"));
  ticks(f, 6);
  assert.ok(texts(f).includes(TEXT.RAGE), "then his own scream");
  assert.ok(texts(f).includes(`Nezikchened: ${TEXT.FAITH}`));
  assert.equal(heroes().length, 0);
  assert.equal(common.isBusy(f.player), false);
  // Back after leaving: the heroes are not called again.
  common.units.demon.reset(f.player);
  const again = f.messages.length;
  summon(f, FIGHT.TOTEM, TOTEM.pole);
  ticks(f, 16);
  assert.ok(!f.messages.slice(again).some((m) => m.text === TEXT.HERO_CHANT));
  assert.ok(f.messages.slice(again).some((m) => m.text === TEXT.RAGE));
});

test("he cannot be fought while he speaks his end, and a hit then does not start it twice", (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: [2387, 4691, 0] });
  const npc = summon(f, FIGHT.SPRING, SPRING.boulder, { holyForce: true });
  ticks(f, 2);
  finish(f, npc);
  npc.setHitpoints(0);
  ticks(f, 2);
  const decision = H.PM.emitCanAttackDecision(f.player, npc);
  assert.equal(decision.allow, false);
  ticks(f, 12);
  assert.equal(texts(f).filter((x) => x === TEXT.ANGRY).length, 1);
  assert.equal(texts(f).filter((x) => x === TEXT.CRUMBLES).length, 1);
});

// ---- attacking Ungadulu -----------------------------------------------------------------------------------

async function attack(f, npc) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
  tick(f); // the click is read on this tick
  f.start = f.tick;
}

test("attacking Ungadulu in the octagram: the spell, thrown out to (2797,9323), the box and 9 damage (t3602-3610)", async (t) => {
  const f = player(t, { stage: STAGE.DEMON_FIRE, at: [2795, 9326, 0] });
  const ungadulu = watch(f, H.spawn(f, NPC.UNGADULU, OCTAGRAM.ungadulu));
  await attack(f, ungadulu);
  ticks(f, 2);
  assert.equal(f.player.getCombat().getTarget(), null, "no fight with him");
  assert.equal(tickOf(f, TEXT.UNGADULU_SPELL), 2);
  assert.equal(sayTick(f, TEXT.UNGADULU_SHAMAN), 2);
  assert.ok(f.npcAnims.some((a) => a.npc === ungadulu && a.id === ANIM.UNGADULU_CASTS && a.tick === f.start + 2));
  assert.ok(ungadulu.gfx.some((g) => g.id === GFX.ZAP));
  assert.equal(common.isBusy(f.player), true);
  ticks(f, 1);
  assert.ok(f.animations.some((a) => a.id === ANIM.BLOWN_BACK && a.tick === f.start + 3));
  assert.equal(boxes(f).length, 0);
  ticks(f, 4);
  assert.deepEqual(H.xy(f.player.getLocation()), [2797, 9323, 0]);
  assert.deepEqual(boxes(f), [TEXT.UNGADULU_BOLT]);
  ticks(f, 1);
  assert.equal(hp(f), 61);
  assert.equal(common.isBusy(f.player), false);
  assert.deepEqual(busyValues(f, f.start), [1, 0]);
  await H.continueLine(f);
  assert.equal(H.shown(f)?.text, TEXT.UNGADULU_ELDERS);
  assert.equal(stage(f), STAGE.DEMON_FIRE);
});

test("attacking the possessed Ungadulu: his other words; from the north-west he throws the player north-west (Wiki; Ours)", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: [2790, 9331, 0] });
  const ungadulu = watch(f, H.spawn(f, NPC.UNGADULU, OCTAGRAM.ungadulu));
  await attack(f, ungadulu);
  ticks(f, 8);
  assert.equal(sayTick(f, TEXT.UNGADULU_DIE), 2);
  assert.deepEqual(H.xy(f.player.getLocation()), [2788, 9334, 0]);
  assert.deepEqual(boxes(f), [TEXT.UNGADULU_BOLT]);
  await H.continueLine(f);
  assert.equal(H.shown(f)?.text, TEXT.UNGADULU_FOOLISH);
});

test("attacking Ungadulu from outside the fire wall: the flames box and nothing else (Wiki transcript)", async (t) => {
  const f = player(t, { stage: STAGE.MET_UNGADULU, at: [2795, 9322, 0] });
  const ungadulu = watch(f, H.spawn(f, NPC.UNGADULU, OCTAGRAM.ungadulu));
  await attack(f, ungadulu);
  ticks(f, 6);
  assert.deepEqual(boxes(f), [TEXT.UNGADULU_FLAMES]);
  assert.deepEqual(H.xy(f.player.getLocation()), [2795, 9322, 0]);
  assert.equal(hp(f), 70);
  assert.equal(f.player.getCombat().getTarget(), null);
});

test("the four landing tiles outside the octagram are open ground", () => {
  for (const x of [Demon.BLOWN_TO.west, Demon.BLOWN_TO.east]) {
    for (const y of [Demon.BLOWN_TO.south, Demon.BLOWN_TO.north]) {
      assert.notEqual(core.RegionManager.blocked(new core.Location(x, y, 0), null), true, `${x},${y}`);
    }
  }
});

/**
 * Combo Eating (pvptut_combo_eating). Wiki: four stages, each "require eating combo foods in one tick to survive a series
 * of attacks", which "will always play out exactly the same way". Every hit is therefore fixed, and each stage is a list
 * of what happens on which tick (`combo.stages` in data/pete-kayers-challenges.json; stage 4 is the Wiki's own table).
 * The player walks up to Blink to begin a stage, and one that kills them starts over. After the fourth, the extended
 * challenge counts attacks survived (the scoreboard's "Score" and "Best").
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");

const { data } = Common;
const { combo } = data;
const NAME = "pvptut_combo_eating";
const STAGE = "pvptut_score_combo_eating_stage";
const SCORE = "pvptut_score_combo_eating";
const BEST = "pvptut_combo_eating_highest_count";
/** The stage the scoreboard shows the extended challenge for: any above the fourth. */
const EXTENDED = combo.stages.length + 1;
const MAX_SCORE = 1023;
const MAX_HITPOINTS = 99;
const SOUTH = 6;
const OPEN = "Open";
const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

const objId = (name) => Common.core.CacheDefinitions.getObjId(name);
const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const comboSession = (player) => {
  const session = Session.sessionOf(player);
  return session?.row.name === NAME ? session : null;
};

/** The client's own starting kit: a slot's item, by slot. */
const kit = () => [...Common.core.CacheDefinitions.getEnumValues(combo.kitEnum)].map(([slot, id]) => [Number(slot), Number(id)]);

/** Everything the kit is or can become: its brews pour together into fuller ones, and leave a vial. */
const handsOut = () => new Set([...kit().map(([, id]) => id), ...[...combo.brew.doses, combo.brew.emptyVial].map(objId)]);

function begin(session) {
  Object.assign(session, {
    round: null,
    rest: 0,
    handsOut: handsOut(),
    process,
    onEnd: ({ player }) => Completion.claim(player),
  });
  setStage(session, 1);
  session.partner = Session.spawn(session, npcId(combo.partner), data.arena.opponent, SOUTH);
  Session.spawn(session, npcId(data.arenaPete), data.arena.pete, SOUTH);
  supply(session.player);
}

function setStage(session, stage) {
  session.stage = stage;
  Common.varbit(session.player, STAGE, stage);
  setScore(session, 0);
}

function setScore(session, score) {
  session.score = Math.min(MAX_SCORE, score);
  Common.varbit(session.player, SCORE, session.score);
}

/** Wiki (Supply crate): more food "in the same spots in your inventory". Anything that isn't the challenge's stays put. */
function supply(player) {
  const { Item } = Common.core;
  const session = comboSession(player);
  const inventory = player.getInventory();
  for (const [slot, id] of kit()) {
    const held = inventory.getItems()[slot]?.getId() ?? -1;
    if (held <= 0 || session.handsOut.has(held)) inventory.setItem(slot, new Item(id, 1));
  }
  inventory.refreshItems();
}

function process(session) {
  if (session.fallen) return startOver(session);
  if (!session.round) {
    if (session.rest > 0) session.rest--;
    else if (Session.beside(session.player, session.partner)) session.round = { tick: 0, cast: new Map() };
    return;
  }
  session.round.tick++;
  if (session.stage === EXTENDED) extended(session);
  else scripted(session, combo.stages[session.stage - 1]);
}

/** A stage's own tick: what the list has for it, then the pairs of attacks survived, then the end. */
function scripted(session, stage) {
  const { round } = session;
  for (const event of stage.events) if (event.at === round.tick) play(session, event);
  if (stage.survivedAt?.includes(round.tick)) setScore(session, session.score + 1);
  if (round.tick < stage.ends) return;
  finishRound(session);
  if (session.stage === combo.stages.length) Completion.complete(session.player, NAME);
  setStage(session, session.stage + 1);
  recover(session);
  session.rest = combo.restTicks;
}

/** Ours: a new stage, or another go at one, begins with full hitpoints and a full kit. */
function recover({ player }) {
  player.getSkillManager().setCurrentLevel(Common.core.Skill.HITPOINTS, MAX_HITPOINTS, true);
  supply(player);
}

/** Wiki: Walter Blue holds the player, Kinetic Katara casts Fire Surge over and over, and Combo Cameron joins in. */
function extended(session) {
  const { round } = session;
  const { opening, everyTicks, attack, extra, extraEvery } = combo.extended;
  for (const event of opening) if (event.at === round.tick) play(session, event);
  const since = round.tick - combo.extended.firstAt;
  if (since < 0) return;
  // An attack lands in the tick it is made, so the one before it was survived if the player is still here.
  if (since > 0 && since % everyTicks === 1) survived(session);
  if (since % everyTicks !== 0) return;
  play(session, attack);
  if ((since / everyTicks + 1) % extraEvery === 0) extra.forEach((event) => play(session, event));
}

function survived(session) {
  setScore(session, session.score + 1);
  if (session.score > Common.saved(session.player, BEST)) Common.saveVarbit(session.player, BEST, session.score);
}

/** One thing an opponent does: appears, holds the player, or attacks for its fixed hits. */
function play(session, event) {
  const { player } = session;
  const { Animation, Graphic, HitDamage, HitMask, Projectile, TimerKey } = Common.core;
  const npc = opponent(session, event.npc);
  if (npc) {
    npc.setPositionToFace(player.getLocation());
    if (event.anim) npc.performAnimation(new Animation(event.anim));
    if (event.spot) npc.performGraphic(Graphic.atHeight(event.spot, event.spotHeight ?? 0));
    if (event.projectile) Projectile.createProjectile(npc, player, event.projectile, 41, 60, 43, 36).sendProjectile();
  }
  if (event.impact) player.performGraphic(new Graphic(event.impact));
  if (event.holds) {
    player.getMovementQueue().reset();
    player.getTimers().registers(TimerKey.FREEZE, event.holds);
  }
  if (event.hits) player.getCombat().getHitQueue().addPendingDamage(event.hits.map((damage) => new HitDamage(damage, HitMask.RED)));
}

/** Who does it, if anyone: brought in the first time they are named and kept until the round is over. */
function opponent(session, name) {
  if (!name) return null;
  if (name === combo.partner) return session.partner;
  const { cast } = session.round;
  if (!cast.has(name)) cast.set(name, Session.spawn(session, npcId(name), combo.cast[name] ?? besidePlayer(session), SOUTH));
  return cast.get(name);
}

/** A free tile next to the player for an opponent who fights hand to hand. */
function besidePlayer(session) {
  const { player, partner, round } = session;
  const { RegionManager, Location } = Common.core;
  const at = player.getLocation();
  const taken = [partner, ...round.cast.values()].filter(Boolean).map((npc) => npc.getLocation());
  return NEIGHBOURS.map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .find((tile) => !taken.some((other) => other.equals(tile)) && !RegionManager.blocked(tile, session.area)) ?? at;
}

function finishRound(session) {
  const { player, round } = session;
  for (const npc of round?.cast.values() ?? []) Session.despawn(session, npc);
  session.round = null;
  player.getTimers().cancel(Common.core.TimerKey.FREEZE);
}

/** Wiki: failing sends the player back to the start of the stage (of the count, in the extended challenge). */
function startOver(session) {
  const { player } = session;
  session.fallen = false;
  finishRound(session);
  player.getCombat().getHitQueue().clear();
  player.moveTo(session.area.at(data.arena.player));
  recover(session);
  setScore(session, 0);
  player.sendMessage(combo.fallenMessage);
}

/** The client's page: no raising hitpoints over 99 with brews in this challenge. */
function capBrew({ player }) {
  if (!comboSession(player) || player.getHitpoints() <= MAX_HITPOINTS) return;
  player.getSkillManager().setCurrentLevel(Common.core.Skill.HITPOINTS, MAX_HITPOINTS, true);
}

function openCrate({ player, itemId }) {
  if (itemId !== objId(combo.crate) || !comboSession(player)) return false;
  supply(player);
  return true;
}

/** The kit's brew is a copy the Potions plugin has to know; Last Man Standing registers it too, and may be off. */
function registerBrew() {
  const { name, doses, emptyVial } = combo.brew;
  Common.api.emitCustomEvent("potions:register-copy", { name, chain: doses.map(objId), emptyItemId: objId(emptyVial) });
}

function attachCombo(api) {
  api.onServerStartup(registerBrew);
  api.onCustomEvent("potions:drunk", capBrew);
  api.onItemAction("Supply crate", { [OPEN]: openCrate });
}

module.exports = { NAME, attachCombo, begin, _test: { EXTENDED, kit, handsOut, registerBrew } };

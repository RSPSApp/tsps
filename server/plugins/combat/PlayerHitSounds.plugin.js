const { blockSoundIdsFor } = require("./BlockSounds.PlayerHitSounds");
const IMPACT_SOUNDS = new Map(require("./data/impact-sounds.json").impacts.flatMap((row) => row.npcs.map((id) => [id, row])));

// Body0: Raw4014/4025/4028/4029/4031; body1: Raw2530 and Soul Wars Raw3277.
// Paired Duel Arena captures 1591/1592 show both participants hear a separate variant.
// The recordings do not establish native random weights.
const HURT_IDS = {
  body0: [518, 519, 520, 521],
  body1: [509, 510],
};
const HURT_DELAY = 20;
// A 0 sounds like the struck player's armour: at delay 20 for them, whether a player or an npc missed (a recorder's
// own zeros), and at once for the player who dealt it (rsprox 241/900122, 242/900253).
const BLOCK_DELAY = { target: 20, attacker: 0 };
// Retain the existing range boundary for the attacking participant.
const HURT_LISTENER_RANGE = 15;
// All Settings > Audio > "Hit sounds" (varbit 10731 settings_hit_sounds): Type A is body0's
// voices, Type B body1's. Ours: until the player chooses, the voice follows the body type, as
// it did before the setting.
const HIT_SOUNDS_SETTING = 382;
const HIT_SOUNDS_VARBIT = 10731;
const HIT_SOUNDS_ATTRIBUTE = "hit-sounds:type";
const TYPE_A = 0;
const TYPE_B = 1;
let core;
/** Player to the impact sound due on a tick: { tick, sound, played }. */
const impacts = new WeakMap();

/** The player's hit sounds type: their choice, else their body type's. */
function hitSoundsType(player) {
  const chosen = player.getAttribute(HIT_SOUNDS_ATTRIBUTE);
  if (chosen === TYPE_A || chosen === TYPE_B) return chosen;
  return player.getAppearance().isMale() ? TYPE_A : TYPE_B;
}

function chooseHitSounds(request) {
  if (request.handled || request.settingId !== HIT_SOUNDS_SETTING) return;
  if (request.option !== TYPE_A && request.option !== TYPE_B) return;
  request.handled = true;
  request.player.setAttribute(HIT_SOUNDS_ATTRIBUTE, request.option);
  request.player.getPacketSender().sendVarbit(HIT_SOUNDS_VARBIT, request.option);
}

/** Login: the client starts at Type A, so send Type B when that is the player's. */
function sendHitSounds({ player }) {
  const type = hitSoundsType(player);
  if (type !== TYPE_A) player.getPacketSender().sendVarbit(HIT_SOUNDS_VARBIT, type);
}

function playOneOf(listener, ids, delay) {
  // Uniform selection is an inference; the captures do not establish native weights.
  const id = ids[core.Misc.getRandom(ids.length - 1)];
  core.Sounds.sendSound(listener, new core.Sound(id, 1, delay, 1));
}

function playHurtSound(listener, hurtIds) {
  playOneOf(listener, hurtIds, HURT_DELAY);
}

function playHurtSoundForListeners(attacker, target, hurtIds, except) {
  forEachListener(attacker, target, (listener) => { if (listener !== except) playHurtSound(listener, hurtIds); });
}

/** One 0 landing on a player: a block sound for them, and one for the player who dealt it. */
function playBlockSound(attacker, target, except) {
  const ids = blockSoundIdsFor(core, target);
  forEachListener(attacker, target, (listener) => {
    if (listener !== except) playOneOf(listener, ids, listener === target ? BLOCK_DELAY.target : BLOCK_DELAY.attacker);
  });
}

/**
 * The sound an npc's attack brings in place of the struck player's own (a spectre's goo, a troll's rock), if it has one:
 * data/impact-sounds.json's, or the `impactSound` the attack's own plugin put on the hit.
 */
function impactSoundOf(attacker, hit) {
  if (hit.impactSound !== undefined) return hit.impactSound;
  const row = attacker.isNpc() ? IMPACT_SOUNDS.get(attacker.getAsNpc().getId()) : undefined;
  return row && (!row.style || hit.getCombatType() === core.CombatType[row.style]) ? row.sound : undefined;
}

/**
 * Live plays one impact sound a tick, in place of the sound of the first splat that lands, whoever dealt that one; the
 * tick's other splats keep theirs. A mage's 0 landing before a spine's 11 is silent, and the 11 has its hurt voice
 * (rsprox 227/00083 tick 5940; docs/block-sounds.md). A tick's hits all resolve before their splats land, so an impact
 * noted here is known by the first of them.
 */
function noteImpact(player, sound) {
  const tick = core.World.getProcessCycle();
  if (impacts.get(player)?.tick !== tick) impacts.set(player, { tick, sound, played: false });
}

/** Plays this tick's impact sound if one is due. True when it took the place of the landing splat's own sound. */
function playImpact(player) {
  const impact = impacts.get(player);
  if (!impact || impact.played || impact.tick !== core.World.getProcessCycle()) return false;
  impact.played = true;
  if (player.isRegistered()) core.Sounds.sendSound(player, new core.Sound(impact.sound, 1, 0, 1));
  return true;
}

/** Who hears a hit on a player, each once: them, and the player who dealt it. Nobody else does on live. */
function forEachListener(attacker, target, play) {
  if (attacker.isNpc()) {
    // Pest Control4014/4025/4028/4029/4031: NPC-inflicted voices accompany
    // local HP loss, not the many nearby players' fights. This is a private synth.
    if (target.isRegistered()) play(target);
    return;
  }
  const location = target.getLocation();
  const privateArea = target.getPrivateArea();
  const listeners = [target];
  if (attacker !== target) listeners.push(attacker.getAsPlayer());
  for (const listener of listeners) {
    if (!listener.isRegistered() || listener.getPrivateArea() !== privateArea
      || !listener.getLocation().isWithinDistance(location, HURT_LISTENER_RANGE)) continue;
    // Paired Duel Arena1591/1592 confirms independent private participant variants.
    // Limit ordinary hit voices to that demonstrated audience: unpositioned
    // synths cannot fade with distance and drowned out nearby fights when broadcast.
    play(listener);
  }
}

/**
 * Damage the player takes on itself (a divine potion's shock): only they hear it, in their own voice.
 * Ours: Type B's voices here follow combat's; only Type A's were recorded for it.
 */
function playOwnHurtSound(player) {
  if (!core || !player?.isRegistered?.() || player.getNpcTransformationId() >= 0) return;
  playHurtSound(player, hitSoundsType(player) === TYPE_A ? HURT_IDS.body0 : HURT_IDS.body1);
}

/** A 0 the player takes from themselves (a locator orb at 1 Hitpoint): their armour's block sound, for them alone. */
function playOwnBlockSound(player) {
  if (!core || !player?.isRegistered?.() || player.getNpcTransformationId() >= 0) return;
  playOneOf(player, blockSoundIdsFor(core, player), BLOCK_DELAY.target);
}

function initialize(coreApi) {
  core = coreApi;
}

function playResolvedHitSound({ attacker, target, hit }) {
  if (!target.isPlayer()) return;
  // A hit a plugin marks `silentImpact` makes no hit sound: live plays one only together with a splat, and the Maggot King's
  // blows that miss their tile have none (48 block sounds in one tick at a carrion impact here, none on live). The same
  // for an attack whose plugin plays its impact sound itself (the Whisperer's missiles).
  if (hit.silentImpact === true) return;
  const player = target.getAsPlayer();
  const impact = impactSoundOf(attacker, hit);
  const capturedBody = (attacker.isNpc() || attacker.isPlayer())
    && player.getNpcTransformationId() < 0;
  if (!capturedBody && impact === undefined) {
    // Preserve the fallback for unsupported attacker sources and NPC-morphed players.
    core.Sounds.sendSound(player, hit.isAccurate() && hit.getTotalDamage() > 0
      ? core.Sound.PLAYER_GETTING_HIT : core.Sound.DEFENCE_BLOCK);
    return;
  }
  for (const [index, part] of hit.getHits().entries()) {
    const mask = part.getHitmask();
    if (part.isReflected() || (mask !== core.HitMask.RED && mask !== core.HitMask.BLUE)) continue;
    // Live plays one block sound for each 0 shown, also beside damage in the same hit, and none without a splat.
    const zero = part.getDamage() <= 0;
    if (impact !== undefined && index === 0) noteImpact(player, impact);
    part.onApplied(taken => {
      if (impact !== undefined && index === 0) noteImpact(player, impact); // a hit held past the tick it resolved on
      // The player who dealt this splat still hears it; only the struck player has the impact instead.
      const except = playImpact(player) ? player : undefined;
      if (player.getNpcTransformationId() >= 0) return;
      // A splat made 0 as it landed blocks like any other; one 0 only because an earlier splat killed them stays silent.
      if (part.getDamage() <= 0 && (zero || player.getHitpoints() > 0)) return playBlockSound(attacker, player, except);
      if (!(taken > 0)) return;
      const hurtIds = hitSoundsType(player) === TYPE_A ? HURT_IDS.body0 : HURT_IDS.body1;
      playHurtSoundForListeners(attacker, player, hurtIds, except);
    });
  }
}

/**
 * A rebound that hurt a player (Vengeance, recoil, Retribution) is ordinary red damage, so it gets the
 * struck player's hurt voice like any hit, heard by the same participants: in rsprox_transcripts/242/900257.txt
 * tick 102 the recorder takes 32, says "Taste vengeance!", and hears both their own voice (518) and the
 * opponent's (521) as the rebound lands, before their own next attack has reached them. Poison and venom have
 * their own hitsplats and stay silent: in every recording only 1 of 3,393 poison-only ticks and none of
 * 5,848 venom-only ticks carry a hurt voice, against 55,613 of 56,044 for ordinary damage.
 */
function playReflectedHurtSound({ target, source, taken }) {
  if (!(taken > 0) || !target?.isPlayer?.() || !source) return;
  if (!source.isPlayer?.() && !source.isNpc?.()) return;
  playHurtSoundFrom(source, target.getAsPlayer());
}

/** The struck player's hurt voice for damage outside an ordinary attack, heard by them and by the player it is from. */
function playHurtSoundFrom(source, player) {
  if (!core || player.getNpcTransformationId() >= 0) return;
  playHurtSoundForListeners(source, player, hitSoundsType(player) === TYPE_A ? HURT_IDS.body0 : HURT_IDS.body1);
}

module.exports = {
  name: "PlayerHitSounds",
  description: "Plays the hurt sound to players struck in combat, in the voice their Hit sounds setting chooses, and their armour's block sound for a 0.",
  hitSoundsType,
  playOwnHurtSound,
  playOwnBlockSound,
  playHurtSoundFrom,
  register(api) {
    api.persistAttribute(HIT_SOUNDS_ATTRIBUTE, null);
    api.onCustomEvent("settings:option-chosen", chooseHitSounds);
    api.onPlayerLogin(sendHitSounds);
    api.onServerStartup(initialize.bind(null, api.core));
    api.onCombatHitResolved(playResolvedHitSound);
    api.onCustomEvent("combat:reflected-damage", playReflectedHurtSound);
  },
};

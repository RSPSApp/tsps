"use strict";

// What the fighter says in public chat (sdk.client.write.say), from what it sees of its own fight: a
// greeting when a fight starts, a jibe when its opponent prays against it or eats at high health, its
// banter every 15 to 30 seconds, and a line when it wins or dies. All of it is this bot's own memory
// (`state.chat`); it never says a `::` command.

const MELEE_QUESTIONS = Object.freeze(["Str lvl?", "Strength level?"]);
const RANGED_QUESTIONS = Object.freeze(["Range lvl?", "Range level?"]);
const LINES = Object.freeze({
  chatter: Object.freeze([
    ...MELEE_QUESTIONS, ...RANGED_QUESTIONS, "Prayer lvl?",
    "Pray lvl?", "Prayer Level?", "Noob", "Nice", "Don't tele", "Don't be a noob",
    "Don't run", "Stop", "Wow", "Nice hits", "You call those hits?", "Can you even hit?",
    "You're easy", "Ez", "Easy",
    "Nice spec", "???", "Not even close", "My nan hits harder", "You're shaking",
    "Is this your first time in Wildy?", "My nan clicks faster", "GF bank", "Watch this switch", "Misclick?",
    "Tank test lol", "Free kit", "I'm sleeping", "Waste of my supply", "You are clicking all over the place",
    "1-tick incoming", "Outplayed", "Fake out", "Bad pathing",
  ]),
  start: Object.freeze([
    "Good luck", "GL", "Ready?", "Kk", "Okay", "Ok", "Oh you again?", "Not you again", "Off", "Stop",
    "Risk?", "Free loot lol", "Don't spec and run",
  ]),
  prayer: Object.freeze([
    "Pray off", "Prayer off", "Why u gotta pray?", "Stop praying", "Plz no pray", "Please no pray", "Turn pray off",
    "Nice camping overheads", "Are you hitting through my prayer??",
  ]),
  safing: Object.freeze([
    "Safer", "Stop safing", "Why are you safing?", "Don't safe", "Safer noob",
    "Are you out of brews already?", "Panic eating",
  ]),
  kill: Object.freeze([
    "Ez", "Rekt", "GG", "Gf", "Good fight", "Get dropped", "K0", "koed", "Dropped", "Easy",
    "Ty for bank", "Sit kid", "Back to lumby", "Easiest fight of my life", "Cya", "Don't come back",
  ]),
  death: Object.freeze([
    "Nooo", "Nooo!", "Aww", "Dang gg", "What really?", "Lucky hits", "Lucky rng", "You got lucky", "I'll be back",
    "Reported for macro", "Enjoy the 50k", "whatever", "sure",
    "My mouse disconnected", "Nice team...",
  ]),
});
const COOLDOWN_MS = [15000, 30000];
const GRACE_MS = 6000;
const OPENING_PRAYER_DELAY_MS = 1800;
const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
const choose = (lines) => lines[Math.floor(Math.random() * lines.length)];

/** What the opponent's weapon shows it fights with: "ranged", "melee", or null (magic, unarmed). */
function styleSeen(sdk, foe) {
  const weapon = String(sdk.client.queries.weaponInterface(foe) ?? "");
  if (!weapon || /STAFF|WAND|UNARMED/.test(weapon)) return null;
  if (/BOW|THROWN|CHINCHOMPA|BLOWPIPE|DART|KNIFE|JAVELIN|OBBY/.test(weapon)) return "ranged";
  return "melee";
}

function protects(sdk, foe) {
  const on = sdk.client.read.overheadPrayers(foe) ?? [];
  return sdk.data.server.protectionPrayers.some((id) => on[id] === true);
}

function say(sdk, chat, line, nowMs) {
  if (!line || line.startsWith("::")) return false;
  sdk.client.write.say(line);
  chat.lastSaidAt = nowMs;
  return true;
}

/** Says one line now from a category, at the given chance; true when it spoke. */
function react(sdk, chat, category, nowMs, chance = 0.5) {
  if (nowMs - (chat.lastSaidAt ?? 0) < 1000 || Math.random() >= chance) return false;
  return say(sdk, chat, choose(LINES[category]), nowMs);
}

/**
 * One look per turn. `foe` is whom it fights (or null); `dead` when it is dying itself. A kill is seen as
 * the opponent's health bar emptying while they fought.
 */
function tick(sdk, state, foe, { nowMs, dead = false }) {
  const chat = (state.chat ??= { fight: null, lastSaidAt: 0, deathSaid: false });
  if (dead) {
    if (!chat.deathSaid) {
      chat.deathSaid = true;
      react(sdk, chat, "death", nowMs);
    }
    chat.fight = null;
    return;
  }
  chat.deathSaid = false;
  const fight = chat.fight;
  const name = foe ? sdk.client.read.name(foe) : null;
  if (fight && fight.name !== name) {
    // The old opponent: did it die?
    const old = fight.foe;
    if (old && sdk.client.read.online(old) && (sdk.client.read.healthRatio(old) <= 0 || sdk.client.read.dying(old))) {
      react(sdk, chat, "kill", nowMs);
      chat.fight = null;
    } else if (nowMs - fight.lastSeenAt > GRACE_MS) chat.fight = null;
  }
  if (!foe) return;
  if (sdk.client.read.healthRatio(foe) <= 0 || sdk.client.read.dying(foe)) {
    if (chat.fight?.name === name && !chat.fight.killSaid) {
      chat.fight.killSaid = true;
      react(sdk, chat, "kill", nowMs);
    }
    return;
  }
  if (chat.fight?.name !== name) {
    // A new fight: a greeting at a coin toss, and a prayer jibe if it opens with an overhead.
    const greeted = react(sdk, chat, "start", nowMs);
    chat.fight = {
      foe, name, lastSeenAt: nowMs, killSaid: false,
      protecting: protects(sdk, foe), health: sdk.client.read.healthRatio(foe),
      nextChatAt: nowMs + between(COOLDOWN_MS),
      openingPrayer: protects(sdk, foe) && Math.random() < 0.5 ? (greeted ? nowMs + OPENING_PRAYER_DELAY_MS : nowMs) : null,
    };
    return;
  }
  const current = chat.fight;
  current.lastSeenAt = nowMs;
  if (current.openingPrayer != null && nowMs >= current.openingPrayer) {
    current.openingPrayer = null;
    if (protects(sdk, foe) && say(sdk, chat, choose(LINES.prayer), nowMs)) return;
  }
  const protecting = protects(sdk, foe);
  if (protecting && !current.protecting) {
    current.protecting = true;
    if (react(sdk, chat, "prayer", nowMs)) return;
  }
  current.protecting = protecting;
  const health = sdk.client.read.healthRatio(foe);
  const ate = health > current.health && current.health >= 0.75;
  current.health = health;
  if (ate && react(sdk, chat, "safing", nowMs)) return;
  if (nowMs < current.nextChatAt) return;
  current.nextChatAt = nowMs + between(COOLDOWN_MS);
  const style = styleSeen(sdk, foe);
  const lines = LINES.chatter.filter((line) => (!MELEE_QUESTIONS.includes(line) || style === "melee") && (!RANGED_QUESTIONS.includes(line) || style === "ranged"));
  say(sdk, chat, choose(lines), nowMs);
}

module.exports = { tick, LINES, styleSeen };

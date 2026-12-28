"use strict";

/**
 * Iteration: permanent Deadman (world 345) only (the Wiki notes Nightmare Zone is "unintentionally completely
 * disabled" there). The minigames permanent Deadman closes (Wiki: Deadman Mode#Minigames: "The following minigames and their reward
 * shops (if any) are not available to players in Deadman Mode": Castle Wars, Clan Wars, Fight Pits, Last Man
 * Standing, Nightmare Zone, Soul Wars, Trouble Brewing, Volcanic Mine; Emir's Arena, PvM Arena and Rat Pits: see
 * below), refused at the way in, before the minigame hears the click. Built for the entrances found in
 * the plugins: the Castle Wars portals, Clan Wars' challenge portal, the Soul Wars waiting barrier, Nightmare Zone's Dominic Onion, Last Man Standing's Lisa and Trouble Brewing's three
 * helpers, Fight Pits' city door (HOT_VENT_DOOR_3: the only way to the waiting area, so the zone is never entered), and
 * the Volcanic Mine entrance hole (loc 31031) and Petrified Pete (npc 7776), both from plugins/minigames/data/volcanic-mine.json.
 * Soul Wars: the Wiki leaves its tutorial open ("tutorial still accessible"), so the portal stays and the lobby's
 * waiting-area barrier (the way into a game) is refused. Castle Wars' recruiters (Join Castle Wars) and Last Man
 * Standing's three entrance barriers are refused as well as Lisa.
 * Emir's Arena and Rat Pits: the places stay open (the Ratcatchers quest needs the pits), their matches don't. Both ask
 * "minigame:closed", which takes Challenge off the menu and refuses the ranked group; the arena's load-out chest is
 * refused here. PvM Arena: its challenge area isn't built, so the Clan Cup portal that leads there only gets the line.
 * Reward shops: Castle Wars (Lanthus' Trade), Last Man Standing (Justine, vouchers used on her included), Nightmare Zone's
 * rewards chest, Soul Wars (the Nomad), Volcanic Mine and Emir's Arena (Mubariz), from Trade or from the dialogue. The coins
 * in Dominic's coffer can still be taken out.
 * Refusal lines are the engine's own, recorded when other worlds switch the content off (not on a Deadman world, none
 * exists): "Last Man Standing is not available on this world." (rsprox_transcripts/241/900123.txt, ticks 9 and 13, the
 * LMS entrance barrier), "This minigame is unavailable on this world." (234/03279.txt, ticks 19588-19723, the NMZ lobby)
 * and "This portal is unavailable on this world." (232/00430.txt tick 3728, 241/900076.txt tick 365, a Deadman
 * All Stars portal). The portal and minigame lines are message boxes there (type=mesbox), the LMS line a game
 * message. The Wiki gives none.
 * Pete Kayer, menu and all (Wiki, Pete Kayer's Challenges: "The challenges are not accessible on Deadman Mode worlds").
 * What he says and the message box after it are his own (Wiki, Transcript:Pete Kayer).
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const LMS = "Last Man Standing is not available on this world.";
const MINIGAME = "This minigame is unavailable on this world.";
const PORTAL = "This portal is unavailable on this world.";
const PETE_KAYER = "You can only talk to Pete Kayer on a non-Deadman world.";
const PETE_KAYER_SAYS = "It's a little too dangerous for us to have a chat right now. Come find me another time.";
const OBJECT_NAMES = new Map([["Challenge portal", PORTAL]]);
const NPC_LINES = new Map([
  ["Dominic Onion", MINIGAME], ["Lisa", LMS], ["San Fan", MINIGAME], ["Fancy Dan", MINIGAME], ["Honest Jimmy", MINIGAME],
  ["Saradominist recruiter", MINIGAME], ["Zamorakian recruiter", MINIGAME],
  ["Pete Kayer", PETE_KAYER],
]);
const LMS_ENTRANCES = ["br_casual_entrance", "br_competitive_entrance", "br_highstake_entrance"];
const SOUL_WARS_BARRIER = "soul_wars_main_waiting_area_barrier";
const VOLCANIC_ENTRANCE = 31031;
/** The Yanille house portal (Construction's house-locations.json), closed on Deadman (Wiki: "Yanille POH Portal"). */
const YANILLE_PORTAL = 15482;
const PETE = 7776;
/** The closed minigames whose matches start from a player option or a side panel. */
const MATCHES = new Set(["pvp-arena", "rat-pits"]);
/** Their reward shops (shops.json): Castle Wars, Trouble Brewing, Last Man Standing, Volcanic Mine, Emir's Arena, Soul Wars. */
const LMS_SHOP = 1449;
const SHOPS = new Set([1432, 1448, LMS_SHOP, 1457, 1459, 1464]);
const shopLine = (shopId) => shopId === LMS_SHOP ? LMS : MINIGAME;
let lines = null;

const GUARDED_PICKPOCKET = "You can't pickpocket whilst in a guarded area, it's guarded!";
/** What each `closed` key of data/iterations.json refuses (Wiki: Deadman: Annihilation#Disabled content): npc ids and object ids. */
const EXTRA = {
  "pest-control": (O) => ({ objects: [O.GANGPLANK_27, O.GANGPLANK_48, O.GANGPLANK_49] }),
  "temple-trekking": () => ({ npcIds: require("../../minigames/data/temple-trekking.json").followers.map((f) => f.id) }),
  // Villia, Professor Gracklebone, Sam (ids as ArceuusLibrary.plugin.js; other NPCs are also called Sam).
  "arceuus-library": () => ({ npcIds: [7047, 7048, 7049] }),
};
const extraNpcs = new Set();

function objectLine(event) {
  const name = event.definition?.getName?.();
  return OBJECT_NAMES.get(name) ?? lines.get(event.objectId);
}

function npcLine(event) {
  const name = event.definition?.getName?.() ?? event.npc?.getDefinition?.()?.getName?.();
  if (event.npcId === PETE || extraNpcs.has(event.npcId)) return MINIGAME;
  // Castle Wars' shop is the client's own (an omnishop), so it is refused at the click; his talk and XP switch stay.
  if (name === "Lanthus" && event.definition?.getActions?.()?.[event.clickType - 1] === "Trade") return MINIGAME;
  return NPC_LINES.get(name);
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  // Wiki (Deadman Mode#Other disabled content and restrictions): the bolt pouch is disabled. The line is ours.
  api.onCustomEvent("bolt-pouch:disabled", (request) => {
    if (Common.participant(request.player)) request.disabled = true;
  });
  const O = api.core.ObjectIdentifiers;
  const ids = api.core.CacheDefinitions;
  lines = new Map([[O.ZAMORAK_PORTAL, PORTAL], [O.SARADOMIN_PORTAL, PORTAL], [O.GUTHIX_PORTAL, PORTAL],
    [O.HOT_VENT_DOOR_3, MINIGAME], [VOLCANIC_ENTRANCE, MINIGAME], [YANILLE_PORTAL, PORTAL], [ids.getLocId(SOUL_WARS_BARRIER), MINIGAME]]);
  for (const name of LMS_ENTRANCES) lines.set(ids.getLocId(name), LMS);
  lines.set(O.CLAN_CUP_PORTAL, PORTAL);
  for (const name of ["pvpa_lobby_supplies_chest", "nzone_lobby_chest"]) lines.set(ids.getLocId(name), MINIGAME);
  /** The portal and minigame lines are recorded as one-line message boxes (type=mesbox, 229:3); only the LMS line is a game message. */
  const messageBox = (api2, player, text, npcId) => {
    const { DialogueChainBuilder, NpcDialogue, StatementDialogue } = api2.core;
    const chain = new DialogueChainBuilder();
    if (text === PETE_KAYER) chain.add(new NpcDialogue(0, npcId, PETE_KAYER_SAYS), new StatementDialogue(1, text));
    else chain.add(new StatementDialogue(0, text));
    player.getDialogueManager().startDialogues(chain);
  };
  const say = (player, line, npcId) => {
    if (line === LMS) player.sendMessage(line);
    else messageBox(api, player, line, npcId);
  };
  const refuse = (lineOf) => (event) => {
    if (!Common.participant(event.player)) return;
    const line = lineOf(event);
    if (!line) return;
    say(event.player, line, event.npcId);
    event.handled = true;
  };
  api.onCustomEvent("minigame:closed", (request) => {
    if (!MATCHES.has(request.minigame) || !Common.participant(request.player)) return;
    request.closed = true;
    request.line = MINIGAME;
  });
  api.onCanShop((event) => {
    if (!SHOPS.has(event.shopId) || !Common.participant(event.player)) return;
    event.allow = false;
    say(event.player, shopLine(event.shopId));
  });
  const { closed = [], pickpocketClosedInGuardedZones } = require("./Common.DeadmanMode").iteration(api);
  extraNpcs.clear();
  for (const key of closed) {
    const { objects = [], npcIds = [] } = EXTRA[key](O);
    for (const id of objects) lines.set(id, MINIGAME);
    for (const id of npcIds) extraNpcs.add(id);
  }
  // Using an item on a closed NPC (the library hand-in, the followers' food) and a shop with its own window ask first.
  api.onCustomEvent("content:closed", (request) => {
    if (!Common.participant(request.player)) return;
    if (extraNpcs.has(request.npcId)) request.closed = true;
    if (SHOPS.has(request.shopId)) {
      request.closed = true;
      request.line = shopLine(request.shopId);
    }
  });
  if (pickpocketClosedInGuardedZones) api.onBeforeNpcInteraction((event) => {
    const { player } = event;
    if (event.handled || !Common.participant(player) || !require("./Safezones.DeadmanMode").zoneAt(player.getLocation())) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Pickpocket") return;
    player.sendMessage(GUARDED_PICKPOCKET);
    // Wiki (11 February 2026): the refused attempt on an Ardougne Hero with 80 Thieving still completes the diary task.
    if (event.definition.getName?.() === "Hero" && player.getSkillManager().getCurrentLevel(api.core.Skill.THIEVING) >= 80) {
      api.emitCustomEvent("diary:task", { player, diary: "ardougne", task: "pickpocket-a-hero" });
    }
    event.handled = true;
  });
  api.onBeforeObjectInteraction(refuse(objectLine));
  api.onBeforeNpcInteraction(refuse(npcLine));
};
module.exports._test = { LMS, MINIGAME, PORTAL, PETE_KAYER, PETE_KAYER_SAYS };

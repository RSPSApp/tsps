const WELCOME_SCREEN_GROUP_ID = 378;
const PLAY_BUTTON_UID = (WELCOME_SCREEN_GROUP_ID << 16) | 72;
const FIRST_OPTION_FLAG = 1 << 1;
// welcome_screen:motw (378:6) is empty in the cache; live sends its text every login (226/01637).
const MOTW_UID = (WELCOME_SCREEN_GROUP_ID << 16) | 6;
const ESC_KEY_COMPONENT = "welcome_screen:esckey";
/**
 * welcome_screen:banner (378:76), the large box at the top. welcome_screen_init puts a loading
 * spinner in it (script1188 with struct 781). Live then runs clientscript 1189, which asks Jagex's
 * content service and, when that has nothing, falls back to script1207 with graphic 1104 and op
 * "Play" (rsprox_transcripts/232/03212.txt, the same call in 223-242). script1207 hides the spinner,
 * shows the graphic in banner_artcanvas and gives the banner op1; clicking live's fallback enters the
 * game as Play does. The rsps.app banner and its link are tsps's own: tsps runs script1207 straight
 * away with sprite 30000 (data/sprites, see CustomSprites) and "Visit rsps.app", and answers a click
 * with url_open, which live never sends here.
 */
const BANNER_UID = (WELCOME_SCREEN_GROUP_ID << 16) | 76;
const BANNER_STRUCT = 781;
const BANNER_FALLBACK_SCRIPT = 1207;
const BANNER_SPRITE = 30000;
const BANNER_OPTION = "Visit rsps.app";
const BANNER_URL = "https://rsps.app";
/** world.json pluginConfig: the scroll's text; league worlds replace it with their own. */
const MOTW_CONFIG = "WelcomeScreen:messageOfTheWeek";
const pending = new WeakMap();
const visible = new WeakSet();
let api;

function inWilderness(player) {
  return api.core.Wilderness.isInLocation(player?.getLocation?.());
}

/**
 * The chatbox greeting, sent as the welcome chat type as live does (rsprox `type=108`). A game mode
 * with worlds of its own rewrites it through `welcome-screen:greeting` { player, worldName, text }
 * (a Hardcore world: "Welcome to Hardcore Old School RuneScape.").
 */
function greet(player) {
  const worldName = api.core.WorldDefinition.getWorldDefinition().name;
  const greeting = { player, worldName, text: `Welcome to ${worldName}.` };
  api.emitCustomEvent("welcome-screen:greeting", greeting);
  player.getPacketSender().sendTypedMessage(api.core.ChatType.WELCOME, String(greeting.text));
  // Live's next line is the "Did you know?" tip (LoginTips).
  api.emitCustomEvent("welcome-screen:greeted", { player });
}

function login({ player, isNewAccount, reconnect }) {
  // Live sends neither the greeting nor the tip after a [reconnect] (rsprox 230/02957, 230/02875).
  if (reconnect !== true) greet(player);
  // Mobile, new accounts and Wilderness logins enter the world directly.
  if (isNewAccount || inWilderness(player)
      || player.getAttribute(api.core.MOBILE_CLIENT_ATTRIBUTE) === true) return;
  // So does a login a plugin answers without it (`welcome-screen:skip` { player, skip }), such as a Fight Cave run
  // resumed: live greets it with the cave's own line.
  // An account the plan set up as onboarded (`onboarded` in an account setup) has been through it already.
  if (player.getAttribute("account:onboarded") === true) return;
  const request = { player, skip: false };
  api.emitCustomEvent("welcome-screen:skip", request);
  if (request.skip) return;
  pending.set(player, reconnect === true);
  resumeWelcomeScreen({ player });
}

function resumeWelcomeScreen({ player }) {
  if (!pending.has(player)) return;
  // The synchronous login bootstrap initializes camera, chat and account varcs first.
  queueMicrotask(() => showWelcomeScreen(player));
}

function resume(player) {
  if (inWilderness(player)) return;
  visible.add(player);
  api.core.dispatchClientMessages(player, [{
    type: "widget_action", widgetId: PLAY_BUTTON_UID, groupId: WELCOME_SCREEN_GROUP_ID, childId: PLAY_BUTTON_UID & 0xffff,
    buttonNum: 1, slot: -1, itemId: -1,
  }]);
}

function showWelcomeScreen(player) {
  const reconnect = pending.get(player);
  if (reconnect === undefined) return;
  if (inWilderness(player)) {
    pending.delete(player);
    return;
  }
  const creation = { player, pending: false };
  api.emitCustomEvent("account:creation-pending", creation);
  if (creation.pending || !pending.delete(player)) return;
  // A resumed connection goes through Play once setup is clear, restoring its interfaces.
  if (reconnect) {
    resume(player);
    return;
  }
  visible.add(player);
  const sender = player.getPacketSender();
  sender.sendRootInterface(WELCOME_SCREEN_GROUP_ID);
  sender.sendInterfaceFlags(PLAY_BUTTON_UID, FIRST_OPTION_FLAG);
  sender.sendString(String(api.getPluginConfig(MOTW_CONFIG, `Welcome to ${api.core.WorldDefinition.getWorldDefinition().name}!`)), MOTW_UID);
  // script1207(struct, graphic, op1, coord, coord): struct 781 has no close button, so the coords go unused.
  sender.sendInterfaceFlags(BANNER_UID, FIRST_OPTION_FLAG);
  sender.sendClientScript(BANNER_FALLBACK_SCRIPT, BANNER_STRUCT, BANNER_SPRITE, BANNER_OPTION, 0, 0);
  api.emitCustomEvent("welcome-screen:shown", { player });
}

function openBanner({ player }) {
  if (!visible.has(player)) return false;
  player.getPacketSender().sendUrlOpen(BANNER_URL);
}

function play({ player }) {
  if (!visible.delete(player)) return false;
  const root = api.core.resolveGameframeRoot(player);
  for (const packet of api.core.encodeGameframeBootstrap(player.getUsername(), root,
      player.getAttribute(api.core.XPDROPS_ENABLED_ATTRIBUTE) === true, api.core.GameConstants.WORLD_TYPE.label,
      !api.core.dataOrbsHidden(player), api.core.World.getProcessCycle())) {
    player.getSession().sendClientPacket(packet);
  }
  player.getPacketSender().forgetClosedSubInterfaces?.();
  // The saved spellbook selector and quest varps were sent at login and survive a root swap.
  // The bootstrap replaces chat group 162, including a dialogue opened while welcome was up.
  // Redraw before other ready listeners can install a newer pane; never restart scene actions.
  player.getDialogueManager().refreshCurrent();
  api.emitCustomEvent("gameframe:ready", { player });
  return false;
}

/**
 * "player:widget-action": Esc on the welcome screen (welcome_screen_init binds it to esckey's op1,
 * "Close") enters the game as Play does: live answers it exactly as it answers Play
 * (rsprox_transcripts/233/00747.txt, 235/03353.txt). It goes on as a Play click, so every
 * plugin waiting for Play (music, emotes, settings, Barrows, quests) sees it too.
 */
function escape(event) {
  const { player, packet } = event;
  if (event.handled || !visible.has(player) || packet.buttonNum !== 1) return;
  if (packet.widgetId !== api.core.CacheDefinitions.getComponentId(ESC_KEY_COMPONENT)) return;
  packet.widgetId = PLAY_BUTTON_UID;
  packet.childId = PLAY_BUTTON_UID & 0xffff;
}

function clear({ player }) {
  pending.delete(player);
  visible.delete(player);
}

module.exports = {
  name: "WelcomeScreen",
  description: "Welcome screen at login with the message of the week, an rsps.app banner and a Play button, with the text set by the world's plugin config.",
  config: {
    "WelcomeScreen:messageOfTheWeek": {
      type: "string", label: "Message of the week", defaultText: "Welcome to <world name>!",
      help: "Text on the scroll at the bottom of the welcome screen. Takes <col=rrggbb> and <br> tags. League worlds show their own message instead.",
    },
  },
  dependsOn: ["Wilderness"],
  register(pluginApi) {
    api = pluginApi;
    api.onPlayerLogin(login);
    api.onInterfaceActionButton(PLAY_BUTTON_UID, play);
    api.onInterfaceActionButton(BANNER_UID, openBanner);
    api.onCustomEvent("player:widget-action", escape);
    api.onCustomEvent("account:creation-complete", resumeWelcomeScreen);
    api.onPlayerDisconnect(clear);
    api.onPlayerLogout(clear);
    api.log("registered");
  },
};

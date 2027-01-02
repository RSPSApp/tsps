const MAKEOVER_INTERFACE_ID = 679;
// The designer's arrows, A/B and Confirm: cache components with an op ("*") whose script the
// interface's onload attaches. The official client only runs an op the server has enabled.
const MAKEOVER_BUTTONS = [15, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 36, 39, 40, 46, 47, 50, 51, 54, 55, 58, 59, 62, 63, 68, 69, 74];
const MAKEOVER_BUTTON_UIDS = MAKEOVER_BUTTONS.map((component) => (MAKEOVER_INTERFACE_ID << 16) | component);
const OP1 = 1 << 1;
const NO_SLOT = -1;

// The designer works on the server in OSRS: the official client sends each click and draws the
// player as the server's appearance updates show them. (The browser client designs locally and
// sends the result as APPEARANCE_SET.) Its rules, as the browser's PlayerDesignController has them:
// a kit row cycles the selectable identity kits of its body part (0-6, female + 7), a colour row
// its palette, and A/B switch body type to the first selectable kit of each part.
const DESIGN_KIT_SLOTS = [1, 7, 2, 3, 4, 5, 6]; // Appearance HEAD, BEARD, CHEST, ARMS, HANDS, LEGS, FEET
const DESIGN_COLOUR_SLOTS = [8, 9, 10, 11, 12]; // Appearance HAIR, TORSO, LEG, FEET, SKIN colours
// The palettes (client PLAYER_BODY_RECOLOR_TO_1). Skin has 14; the Halloween colours (8-11) and
// red (13) are offered only once unlocked (core Appearance, the cache's makeover_unlockedcolour).
const DESIGN_COLOUR_COUNTS = [30, 29, 29, 6, 14];
const DESIGN_SKIN_ROW = 4;
const DESIGN_GENDER_SLOT = 0;
const FEMALE_BODY_PARTS = 7;
const DESIGN_BODY_TYPE_VARBIT = 14021; // player_design_bodytype, which the A/B buttons show
const DESIGN_KIT_ARROWS = [[15, 16], [19, 20], [23, 24], [27, 28], [31, 32], [35, 36], [39, 40]];
const DESIGN_COLOUR_ARROWS = [[46, 47], [50, 51], [54, 55], [58, 59], [62, 63]];
const DESIGN_BODY_TYPE_A = 68;
const DESIGN_BODY_TYPE_B = 69;
const DESIGN_CONFIRM = 74;
const PRONOUN_DROPDOWN_UID = (MAKEOVER_INTERFACE_ID << 16) | 78;
const PRONOUN_SETTING_ID = 387;
const PRONOUN_VARBIT = 10988; // settings_transmit_pronouns, varp 2855 bits 24..25
const PRONOUN_TRANSMIT_VARP = 2855;

let core;
let pluginApi;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const MAKEOVER_COMMANDS = ["mm", "makeover", "makeovermage"];


const MAKEOVER_OPEN_ACTION = "lWVTBy";
/** The demonic-skin-contract variant's unlock step, which the dump leaves unavailable. */
const DEMONIC_SKIN_UNLOCK_ACTION = "GmXjZ2";
const DEMONIC_SKIN_VARIANT = "demonic-skin-contract";
/** Wiki {{mes|...|colour=green}}: the closing stop after the template is not part of the line. */
const DEMONIC_SKIN_UNLOCK_MESSAGE = "You've unlocked Demonic Skin! You can now choose red skin whenever you visit the makeover mage.";
const CONTRACT_READ_LINES = [
  "Hmmm... Let me see what this contract says.",
  "Demonic skin, sounds good!",
  "Terms of the contract blah blah blah... Pain and suffering... Yeah yeah, the usual.",
  "How do I actually use this?",
  "Oh, it says that I need to take it to the Makeover Mage!",
];
/** Wiki item box: the contract's picture, and "Makeover Mage" in the transcript's dark blue. */
const CONTRACT_READ_END = "To unlock demonic skin, give this contract to the <col=000080>Makeover Mage</col> southwest of Falador.";
/** The hand-in question is an item box of the contract (Transcript:Makeover Mage, step k3nAlp). */
const CONTRACT_HAND_IN_BOX = "k3nAlp";
const TALK_ABOUT_MAKEOVERS = "Talk about makeovers.";
/** Land of the Goblins owns the mage's Talk-to at these stages (LandOfTheGoblins.Quest.js). */
const LAND_OF_THE_GOBLINS = "land_of_the_goblins";
const LAND_OF_THE_GOBLINS_MAGE_STAGES = new Set([12, 14]);
/** Confirming the designer plays the transcript's remarks. A Makeover click does not. */
const afterMakeover = new WeakMap();
/** Saved while a new account still has its character to design, so a logout there brings the designer back. */
const DESIGN_PENDING_ATTRIBUTE = "makeover-mage:first-design-pending";
/**
 * Why the designer is open: "makeover" for a Makeover Mage session, "creation" for a new
 * account's first design. Only a makeover confirm answers "Your changes have been applied!"
 * (rsprox 1552, rev 224: Mage Apply at t51; account-creation confirms are silent, Grid
 * Master rsprox 3275 t36). Recorded on open, persisted across a logout in the designer,
 * and reset when the design finishes.
 */
const DESIGN_PURPOSE_ATTRIBUTE = "makeover-mage:design-purpose";
const APPLIED_LINE = "Your changes have been applied!";
/** Set while the account still sets its first name; that screen opens the designer itself (TutorialScreen.DisplayName). */
const NAME_PENDING_ATTRIBUTE = "display-names:first-name-pending";
/** Logging back in to the designer, until it is up. */
const resuming = new WeakSet();
/** Test accounts past "account:skip-onboarding", which may come before the designer is up. */
const skipped = new WeakSet();

/** Talk-to is the transcript. Agreeing opens the designer, and confirming it plays one recorded remark. */
function openFromTranscript(event) {
  if (event.stepId !== MAKEOVER_OPEN_ACTION || !event.player) return;
  event.handled = true;
  event.wait = (resume) => {
    afterMakeover.set(event.player, resume);
    event.player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, "makeover");
    openMakeoverInterface(event.player);
  };
}

function talkToMakeoverMage() {
  return false;
}

function carryingContract(player) {
  return player?.getInventory?.()?.containsNumber?.(core.ItemIdentifiers.DEMONIC_SKIN_CONTRACT) === true;
}

/** Members worlds only: the contract is a members item. Land of the Goblins keeps its own Talk-to. */
function selectDemonicSkinVariant({ player, definition }) {
  if (definition?.getName?.() !== "Makeover Mage") return null;
  if (core.WorldDefinition?.isMembersWorld?.() === false) return null;
  if (!carryingContract(player)) return null;
  const stage = { player, key: LAND_OF_THE_GOBLINS, stage: null };
  pluginApi.emitCustomEvent?.("quest:get-stage", stage);
  if (LAND_OF_THE_GOBLINS_MAGE_STAGES.has(stage.stage)) return null;
  return DEMONIC_SKIN_VARIANT;
}

/**
 * The dump leaves "Talk about makeovers." as a jump to the option above it, so that choice
 * would replay the Demonic Skin talk. The Wiki's {{tact|above}} here is the standard dialogue.
 */
function talkAboutMakeovers(choice) {
  if (choice.playing?.variant !== DEMONIC_SKIN_VARIANT || choice.option !== TALK_ABOUT_MAKEOVERS || !choice.player) return;
  choice.end = true;
  pluginApi.emitCustomEvent("npc-dialogue:start", {
    player: choice.player, npc: choice.npc, npcId: choice.npcId,
    variant: "standard-dialogue", exact: true, handled: false,
  });
}

/** Wiki transcript: Read plays the player's lines, then the contract's item box. */
function readContract({ player }) {
  if (!player || core.WorldDefinition?.isMembersWorld?.() === false) return;
  const { DialogueChainBuilder, PlayerDialogue, ItemStatementDialogue } = core;
  const chain = new DialogueChainBuilder();
  CONTRACT_READ_LINES.forEach((text, index) => chain.add(new PlayerDialogue(index, text)));
  chain.add(new ItemStatementDialogue(CONTRACT_READ_LINES.length, core.ItemIdentifiers.DEMONIC_SKIN_CONTRACT, CONTRACT_READ_END));
  player.getDialogueManager().startDialogues(chain);
}

/** The hand-in question shows the contract beside the words, as the mage's amulet box does. */
function showContractHandInBox(event) {
  if (event.kind !== "message" || event.stepId !== CONTRACT_HAND_IN_BOX || !event.player) return;
  event.box = { items: [core.ItemIdentifiers.DEMONIC_SKIN_CONTRACT] };
}

/**
 * Confirming consumes one unnoted contract and unlocks red, even if it was already unlocked:
 * the transcript's confirm says the contract is consumed, and no recording shows a refusal.
 * Without the contract, nothing is unlocked.
 */
function unlockDemonicSkin(event) {
  if (event.stepId !== DEMONIC_SKIN_UNLOCK_ACTION || !event.player) return;
  event.handled = true;
  const player = event.player;
  if (!carryingContract(player)) return;
  player.getInventory().delete(core.ItemIdentifiers.DEMONIC_SKIN_CONTRACT, 1);
  const unlock = core.Appearance.RED_SKIN_UNLOCK;
  player.setAttribute(unlock.attribute, true);
  const varbit = core.CacheDefinitions.getVarbitId(unlock.varbit);
  if (varbit !== null) player.getPacketSender().sendVarbit(varbit, 1);
  player.sendMessage(DEMONIC_SKIN_UNLOCK_MESSAGE);
}

/** The Wiki's "farmer's outfit" condition (zhRRWx, his own page and Land of the Goblins'). */
const FARMER_OUTFIT_CONDITION = "zhRRWx";

/** "If the player is wearing any piece of the farmer's outfit:": a worn item named Farmer's ... (strawhat, jacket, shirt, boro trousers, boots). */
function wearingFarmersOutfit(player) {
  return (player.getEquipment?.().getItems?.() ?? []).some((item) => {
    const id = item?.getId?.() ?? -1;
    return id > 0 && /^Farmer's /.test(String(core.CacheDefinitions?.getItem?.(id)?.name ?? ""));
  });
}

function answerCondition({ player, stepId }) {
  if (stepId !== FARMER_OUTFIT_CONDITION || !player) return null;
  return wearingFarmersOutfit(player);
}

/**
 * "account:skip-onboarding": a test account (the agent MCP's login) keeps its default look instead of
 * designing one, so the first-login designer doesn't hold its world clicks.
 */
function skipInitialDesign({ player }) {
  if (player) {
    skipped.add(player);
    designDone({ player });
  }
  if (player?.getInterfaceId?.() !== MAKEOVER_INTERFACE_ID) return;
  player.getPacketSender().sendInterfaceRemoval();
  player.getAppearance?.().setCanChangeAppearance?.(false);
}

function openMakeoverInterface(player) {
  if (!player || typeof player.getPacketSender !== "function") {
    return false;
  }
  player.getPacketSender().sendInterfaceRemoval();
  player.setInterfaceId?.(MAKEOVER_INTERFACE_ID);
  player.getAppearance?.().setCanChangeAppearance?.(true);
  // Freeze a legacy body-derived default before either client starts editing the body.
  const appearance = player.getAppearance();
  appearance.setPronouns(appearance.getPronouns());
  syncPronouns({ player });
  player.getPacketSender().sendSubInterface(MAIN_MODAL_TARGET_UID, MAKEOVER_INTERFACE_ID, 0);
  player.getPacketSender().sendInterfaceFlagsRange(PRONOUN_DROPDOWN_UID, 1, 3, OP1);
  for (const component of MAKEOVER_BUTTONS) {
    player.getPacketSender().sendInterfaceFlagsRange((MAKEOVER_INTERFACE_ID << 16) | component, NO_SLOT, NO_SLOT, OP1);
  }
  return true;
}

/** Selectable identity kit ids by body part (0-13), in id order; the cache's kits don't change. */
let selectableKitsByPart = null;

/** Selectable identity kits for a body part (0-13), in id order. */
function selectableKits(bodyPart) {
  if (!selectableKitsByPart) {
    selectableKitsByPart = new Map();
    for (const kit of core.CacheDefinitions.getIdentKits()) {
      if (kit.nonSelectable) continue;
      if (!selectableKitsByPart.has(kit.bodyPartId)) selectableKitsByPart.set(kit.bodyPartId, []);
      selectableKitsByPart.get(kit.bodyPartId).push(kit.id);
    }
  }
  return selectableKitsByPart.get(bodyPart) ?? [];
}

function step(values, current, direction) {
  const at = values.indexOf(current);
  if (at < 0) return values[direction > 0 ? 0 : values.length - 1];
  return values[(at + direction + values.length) % values.length];
}

function designLook(player, change) {
  const look = [...player.getAppearance().getLook()];
  change(look);
  player.getAppearance().setLookArray(look);
}

function cycleKit(player, part, direction) {
  designLook(player, (look) => {
    const kits = selectableKits(part + (look[DESIGN_GENDER_SLOT] === 1 ? FEMALE_BODY_PARTS : 0));
    if (kits.length > 0) look[DESIGN_KIT_SLOTS[part]] = step(kits, look[DESIGN_KIT_SLOTS[part]], direction);
  });
}

function cycleColour(player, slot, direction) {
  designLook(player, (look) => {
    const current = look[DESIGN_COLOUR_SLOTS[slot]];
    look[DESIGN_COLOUR_SLOTS[slot]] = slot === DESIGN_SKIN_ROW
      ? core.Appearance.stepSkinColour(current, direction, player.getAppearance().unlockedSkinColours())
      : step(Array.from({ length: DESIGN_COLOUR_COUNTS[slot] }, (_, colour) => colour), current, direction);
  });
}

/** Body type B's clean-shaven jaw, as live sends it on the switch (rsprox.com f31903ebe79747f59829d457af41bf24 t202). */
const TYPE_B_JAW = 296;

/** Switching body type gives that type's default kits; the colours stay. */
function setBodyType(player, gender) {
  player.getPacketSender().sendVarbit(DESIGN_BODY_TYPE_VARBIT, gender);
  if (player.getAppearance().getLook()[DESIGN_GENDER_SLOT] === gender) return;
  designLook(player, (look) => {
    look[DESIGN_GENDER_SLOT] = gender;
    const { DEFAULT_MALE_LOOK, DEFAULT_FEMALE_LOOK, BEARD } = core.Appearance;
    for (const slot of DESIGN_KIT_SLOTS) look[slot] = (gender === 1 ? DEFAULT_FEMALE_LOOK : DEFAULT_MALE_LOOK)[slot];
    if (gender === 1) look[BEARD] = TYPE_B_JAW;
  });
}

// Confirming answers "Your changes have been applied!" (rsprox 1552, rev 224, t51; the
// packet path in ChangeAppearancePacketListener sends the same line).
function confirmDesign(player) {
  const resume = afterMakeover.get(player);
  afterMakeover.delete(player);
  if (player.getAttribute(DESIGN_PURPOSE_ATTRIBUTE) === "makeover") player.sendMessage(APPLIED_LINE);
  player.getPacketSender().sendInterfaceRemoval();
  player.getAppearance().setCanChangeAppearance(false);
  pluginApi.emitCustomEvent?.("appearance:confirmed", { player });
  resume?.();
}

/**
 * Modes may put their own welcome before the ordinary first-login designer. Before it, as captured,
 * a new account sets its display name: "account:initial-name" { player, login, then, handled } (`login`
 * is the login event) lets the name screen (DisplayName) open first and call `then` for the designer.
 */
function initialDesign(login) {
  const { player, isNewAccount } = login;
  if (!isNewAccount) return;
  queueMicrotask(() => {
    const request = { player, handled: false };
    pluginApi.emitCustomEvent?.("account:initial-design", request);
    if (request.handled) return;
    player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, "creation");
    if (!skipped.has(player)) player.setAttribute(DESIGN_PENDING_ATTRIBUTE, true);
    const naming = { player, login, handled: false, then: () => openMakeoverInterface(player) };
    pluginApi.emitCustomEvent?.("account:initial-name", naming);
    if (!naming.handled) openMakeoverInterface(player);
  });
}

/** An account that logged out in its first design goes back to it (rsprox 241/911401 tick 0 opens the designer with no name screen). */
function resumeDesign({ player, isNewAccount }) {
  if (isNewAccount || !player || player.getAttribute(DESIGN_PENDING_ATTRIBUTE) !== true
      || player.getAttribute(NAME_PENDING_ATTRIBUTE) === true) return;
  resuming.add(player);
  queueMicrotask(() => {
    if (!resuming.delete(player)) return;
    openMakeoverInterface(player);
    pluginApi.emitCustomEvent("account:creation-complete", { player });
  });
}

function designDone({ player }) {
  resuming.delete(player);
  player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, "");
  if (player.getAttribute(DESIGN_PENDING_ATTRIBUTE) === true) player.setAttribute(DESIGN_PENDING_ATTRIBUTE, false);
}

/** Closed while playing it is done with; a logout closes it too, and is gone before the next tick. */
function designClosed({ player, interfaceId }) {
  if (interfaceId !== MAKEOVER_INTERFACE_ID || player.getAttribute(DESIGN_PENDING_ATTRIBUTE) !== true) return;
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    if (player.isRegistered() && player.getInterfaceId() !== MAKEOVER_INTERFACE_ID) designDone({ player });
  }));
}

/** "account:creation-pending": what follows the design waits until it is up again. */
function creationPending(query) {
  if (resuming.has(query.player)) query.pending = true;
}

/** "welcome-screen:skip": straight to the designer, as a new account. */
function skipWelcome(request) {
  if (request.player.getAttribute(DESIGN_PENDING_ATTRIBUTE) === true) request.skip = true;
}

/** A click in the designer; the official client sends them, the browser designs locally. */
function clickDesign({ player, buttonId }) {
  if (player.getInterfaceId?.() !== MAKEOVER_INTERFACE_ID || !player.getAppearance().getCanChangeAppearance()) return false;
  const component = buttonId & 0xffff;
  const kit = DESIGN_KIT_ARROWS.findIndex((arrows) => arrows.includes(component));
  const colour = DESIGN_COLOUR_ARROWS.findIndex((arrows) => arrows.includes(component));
  if (kit >= 0) cycleKit(player, kit, component === DESIGN_KIT_ARROWS[kit][0] ? -1 : 1);
  else if (colour >= 0) cycleColour(player, colour, component === DESIGN_COLOUR_ARROWS[colour][0] ? -1 : 1);
  else if (component === DESIGN_BODY_TYPE_A || component === DESIGN_BODY_TYPE_B) setBodyType(player, component === DESIGN_BODY_TYPE_B ? 1 : 0);
  else if (component === DESIGN_CONFIRM) confirmDesign(player);
  else return false;
  return true;
}

/** Shows the client which skin colours are unlocked (the browser designer reads the varbits). */
function syncSkinUnlocks({ player }) {
  for (const unlock of [...core.Appearance.SKIN_UNLOCKS, core.Appearance.RED_SKIN_UNLOCK]) {
    const varbit = core.CacheDefinitions.getVarbitId(unlock.varbit);
    if (varbit !== null) player.getPacketSender().sendVarbit(varbit, player.getAttribute(unlock.attribute) === true ? 1 : 0);
  }
}

/** A completed Halloween event unlocks every Halloween skin colour released before it (Wiki, Makeover). */
/** Sets `unlocked` on the request when any of them was still locked. */
function unlockHalloweenSkins(request) {
  const { player } = request;
  request.unlocked = core.Appearance.SKIN_UNLOCKS.some((unlock) => player.getAttribute(unlock.attribute) !== true);
  for (const unlock of core.Appearance.SKIN_UNLOCKS) player.setAttribute(unlock.attribute, true);
  syncSkinUnlocks({ player });
}

function persistSkinUnlocks(api) {
  for (const unlock of [...core.Appearance.SKIN_UNLOCKS, core.Appearance.RED_SKIN_UNLOCK]) api.persistAttribute(unlock.attribute, false);
}

function syncPronouns({ player }) {
  player.getPacketSender().sendVarbit(PRONOUN_VARBIT, player.getAppearance().getPronouns());
}

function choosePronouns(player, value) {
  if (!Number.isInteger(value) || value < 0 || value > 2) return false;
  player.getAppearance().setPronouns(value);
  syncPronouns({ player });
  return true;
}

function chooseDesignerPronouns({ player, slot }) {
  if (player.getInterfaceId() !== MAKEOVER_INTERFACE_ID || !player.getAppearance().getCanChangeAppearance()) return false;
  return choosePronouns(player, slot - 1);
}

function chooseSettingPronouns(request) {
  if (request.settingId === PRONOUN_SETTING_ID) request.handled = choosePronouns(request.player, request.option);
}

/** The browser runs settings_pronouns locally and transmits this varp. */
function transmitPronouns(request) {
  if (request.varpId !== PRONOUN_TRANSMIT_VARP) return;
  request.handled = choosePronouns(request.player, (request.value >>> 24) & 3);
}

function canOpenMakeover(player, combatFactory) {
  return !player.busy?.() &&
    !combatFactory.inCombat(player) &&
    !player.getDialogueManager?.()?.isActive?.() &&
    !player.getPacketSender?.().hasInterruptibleInterface?.();
}

function openMakeover({ player }) {
  afterMakeover.delete(player);
  player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, "makeover");
  return openMakeoverInterface(player);
}

/** The makeover interface's "Body types" category (plugins/npcs/Makeover.plugin.js). */
function openFromMakeover({ player, purpose }) {
  afterMakeover.delete(player);
  // Onboarding callers (Grid Master, display-name recovery) pass "creation" explicitly;
  // the Body-types handoff passes "makeover", which is also the default for older emitters.
  player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, purpose === "creation" ? "creation" : "makeover");
  openMakeoverInterface(player);
}

module.exports = {
  name: "MakeOverMage",
  description: "Makeover Mage and the ::makeover command: change body kits and colours, pick pronouns, unlock Halloween skins and demonic red skin; new accounts see it at creation.",
  _test: { canOpenMakeover, clickDesign, unlockHalloweenSkins },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onInterfaceActionButton(MAKEOVER_BUTTON_UIDS, clickDesign);
    api.persistAttribute(core.Appearance.PRONOUNS_ATTRIBUTE, -1);
    api.onPlayerLogin(syncPronouns);
    persistSkinUnlocks(api);
    api.onPlayerLogin(syncSkinUnlocks);
    api.onCustomEvent("makeover-mage:unlock-halloween-skins", unlockHalloweenSkins);
    api.onInterfaceActionButton(PRONOUN_DROPDOWN_UID, chooseDesignerPronouns);
    api.onCustomEvent("settings:option-chosen", chooseSettingPronouns);
    api.onCustomEvent("player:varp-transmit", transmitPronouns);
    const CombatFactory = api.getCombatFactory();
    // A new account designs its character first, as in OSRS (there is no welcome screen for it).
    // The login hook runs just before the gameframe is sent: mount the modal after it.
    api.persistAttribute(DESIGN_PENDING_ATTRIBUTE, false);
    api.persistAttribute(DESIGN_PURPOSE_ATTRIBUTE, "");
    api.onPlayerLogin(initialDesign);
    api.onPlayerLogin(resumeDesign);
    api.onCustomEvent("appearance:confirmed", designDone);
    api.onCustomEvent("interface:closed", designClosed);
    api.onCustomEvent("account:creation-pending", creationPending);
    api.onCustomEvent("welcome-screen:skip", skipWelcome);

    api.onCustomEvent("account:skip-onboarding", skipInitialDesign);

    for (const command of MAKEOVER_COMMANDS) {
      api.registerCommand(command, ({ player }) => {
        if (!canOpenMakeover(player, CombatFactory)) {
          player.sendMessage("You cannot change your appearance right now.");
          return true;
        }
        afterMakeover.delete(player);
        player.setAttribute(DESIGN_PURPOSE_ATTRIBUTE, "makeover");
        return openMakeoverInterface(player);
      }, undefined, "Change your appearance");
    }

    api.onCustomEvent("npc-dialogue:action", openFromTranscript);
    api.onCustomEvent("npc-dialogue:action", unlockDemonicSkin);
    api.onCustomEvent("npc-dialogue:action", showContractHandInBox);
    api.onCustomEvent("npc-dialogue:choice", talkAboutMakeovers);
    api.onNpcDialogueVariant(selectDemonicSkinVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onItemAction("Demonic skin contract", { Read: readContract });
    api.onNpcInteraction("Makeover Mage", {
      "Talk-to": talkToMakeoverMage,
      Makeover: openMakeover,
    });

    api.onCustomEvent("makeover-mage:open", openFromMakeover);

    api.log("registered", {
      interfaceId: MAKEOVER_INTERFACE_ID,
    });
  },
};

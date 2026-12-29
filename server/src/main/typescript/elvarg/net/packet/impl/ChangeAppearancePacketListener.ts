import { Appearance } from "../../../game/model/Appearance";

const DESIGNER_GROUP = 679;

export class ChangeAppearancePacketListener {
  public static apply(player: any, gender: number, kits: number[], colors: number[]): void {
    if (!player?.getAppearance?.().getCanChangeAppearance() || player.getInterfaceId() !== DESIGNER_GROUP) return;
    if ((gender !== 0 && gender !== 1) || kits.length !== 7 || colors.length !== 5) return;
    // Identity kit ids and colour palette lengths are defined by the cache's configs and move
    // between cache revisions, so the server has no fixed range to validate either against. A
    // negative kit is "no kit" for this slot (e.g. no female beard); everything else is passed
    // through for the client's identikit loader, which ignores colour indices it can't resolve.
    // The old fixed clamps existed only to snap modern kits and colours back to defaults.
    const appliedKits = kits.map((value) => (value < 0 ? -1 : value));
    const appliedColors = colors.map((value) => value & 0xff);
    const look = [...player.getAppearance().getLook()];
    // Skin is the exception: its Halloween colours are unlocks (Appearance.SKIN_UNLOCKS). A locked
    // or out-of-palette skin keeps the current one, which a save may hold from before the gate.
    const skin = appliedColors[4];
    if (skin !== look[Appearance.SKIN_COLOUR] && !player.getAppearance().isSkinColourUnlocked(skin)) {
      appliedColors[4] = look[Appearance.SKIN_COLOUR];
    }
    look[Appearance.GENDER] = gender;
    [Appearance.HEAD, Appearance.BEARD, Appearance.CHEST, Appearance.ARMS,
      Appearance.HANDS, Appearance.LEGS, Appearance.FEET]
      .forEach((index, i) => look[index] = appliedKits[i]);
    [Appearance.HAIR_COLOUR, Appearance.TORSO_COLOUR, Appearance.LEG_COLOUR,
      Appearance.FEET_COLOUR, Appearance.SKIN_COLOUR]
      .forEach((index, i) => look[index] = appliedColors[i]);
    player.getAppearance().setLookArray(look);
    // A makeover session's confirm answers with the applied line (rsprox 1552, rev 224,
    // Mage Apply t51); an account-creation confirm is silent (Grid Master rsprox 3275 t36).
    // The purpose is recorded by MakeOverMage when the designer opens.
    if (player.getAttribute?.("makeover-mage:design-purpose") === "makeover") {
        player.sendMessage("Your changes have been applied!");
    }
    player.getPacketSender().sendInterfaceRemoval();
    player.getAppearance().setCanChangeAppearance(false);
    const { PluginManager } = require("../../../plugins/PluginManager") as typeof import("../../../plugins/PluginManager");
    PluginManager.emitCustomEvent("appearance:confirmed", { player });
  }
}

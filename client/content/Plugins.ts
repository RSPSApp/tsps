import type { OsrsClient } from "../game/OsrsClient";
import type { FocusChanged } from "../runelite/api/events/FocusChanged";
import { Plugin } from "../runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "../runelite/client/plugins/PluginInjector";
import { getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { requestServerSprite } from "../custom/sprites/ServerSprites";
import { getSpriteOverride } from "../widgets/gl/spriteOverrides";
import { buttons } from "./Buttons";
import { client } from "./Game";
import { hints } from "./Hints";
import { pluginOrbs } from "./Orb";
import { fromRows, rowsOf } from "./PluginContent";
import { skillsTab } from "./SkillsTab";
import { windows } from "./Windows";

// Everything here waits for rows of installed plugins (PluginContent.ts) and does nothing without them.

/** The pictures of the rows are asked for at once, and everything is drawn again when they are there. */
const images = fromRows(() => [
    ...rowsOf("skill").map(({ icon }) => icon),
    ...rowsOf("orb").flatMap(({ ball, empty, icon }) => [ball, empty, icon]),
    ...rowsOf("sideTab").flatMap(({ icon, groups }) => [icon, ...groups.flatMap((group) => (getCustomInterface(group)?.widgets ?? []).flatMap((widget: any) => [widget.spriteId, widget.aimedSprite]))]),
].filter((sprite) => sprite >= 30000));
let ready = 0;
function loadImages(): string {
    const manager = client()?.widgetManager, wanted = images();
    if (!manager || !wanted.length) return "";
    const now = wanted.filter((sprite) => getSpriteOverride(sprite)).length;
    if (now < wanted.length) for (const sprite of wanted) requestServerSprite(sprite);
    if (now !== ready) {
        ready = now;
        manager.invalidateAll();
    }
    return "";
}

export class ServerContentPlugin extends Plugin {
    static descriptor = { name: "Server content", hidden: true, toggleable: false, configKey: "servercontent" };
    private readonly game = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly overlays = [{ signature: loadImages, draw: () => [] }, skillsTab.widgetOverlay!, windows.widgetOverlay!, hints.widgetOverlay];

    protected async startUp() { buttons.start(this.game.inputManager); }
    protected async shutDown() { buttons.stop(); }
    onFocusChanged(event: FocusChanged) { if (!event.isFocused()) buttons.reset(); }
    widgetOverlays() { return this.overlays.concat(pluginOrbs.widgetOverlays!()); }
    screenButtons() { return pluginOrbs.screenButtons!(); }
}

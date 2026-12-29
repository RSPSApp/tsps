import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import { getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { requestServerSprite } from "../custom/sprites/ServerSprites";
import { getSpriteOverride } from "../widgets/gl/spriteOverrides";
import { buttons } from "./Buttons";
import { client, ClientState, sendChat, type SimpleMenuEntry } from "./Game";
import { hints } from "./Hints";
import { Orb, ORBS } from "./Orb";
import { fromRows, rowsOf } from "./PluginContent";
import { skillsTab } from "./SkillsTab";
import { windows } from "./Windows";

// Everything here waits for rows of installed plugins (PluginContent.ts) and does nothing without them.

const orbs = Array.from({ length: ORBS }, (_, index) => new Orb(index));
for (const { button } of orbs) buttons.add(button);

/** "Interact" on your own follower can open at once. */
function changeMenu(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
    const says = rowsOf("orb").find(({ interact }) => interact)?.interact;
    if (!says) return entries;
    return entries.map((entry) => (entry.option === "Interact" && entry.npcServerId !== undefined && entry.npcServerId === ClientState.followerIndex ? { ...entry, onClick: () => sendChat(says) } : entry));
}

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

export const contentPlugins: ClientPlugin[] = [
    { widgetOverlay: { signature: loadImages, draw: () => [] } },
    { transformMenuEntries: changeMenu },
    skillsTab, windows, buttons, hints, ...orbs,
];

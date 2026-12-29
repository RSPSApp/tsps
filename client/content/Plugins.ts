import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import { getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { requestServerSprite } from "../custom/sprites/ServerSprites";
import { getSpriteOverride } from "../widgets/gl/spriteOverrides";
import { cameras, flyers, seats, shots } from "./Air";
import { buttons } from "./Buttons";
import { CommandView } from "./command/CommandView";
import { SummonList } from "./command/SummonList";
import { followFlight } from "./flight/camera";
import { allFlights, flightOf, isClimb, isFlying, isMount, isRiding, isTumble, rider, updateFlights } from "./flight/Flight";
import { changeShot } from "./flight/shots";
import { client, ClientState, MenuTargetType, sendChat, type SimpleMenuEntry } from "./Game";
import { hints } from "./Hints";
import { Orb, ORBS } from "./Orb";
import { fromRows, rowsOf } from "./PluginContent";
import { skillsTab } from "./SkillsTab";
import { windows } from "./Windows";

// Everything here waits for rows of installed plugins (PluginContent.ts) and does nothing without them.

/** The white arrow around what flies is drawn half of this many tiles from the rider, clear of the wings and the head. */
const ARROW = 13;
/** How a player dies: that is also with their legs, on the way down. */
const DIES = 836;

flyers.push({ owns: isMount, update: updateFlights, at: flightOf, all: allFlights, rider, arrow: ARROW });
seats.push({ is: isRiding, whole: (action) => isClimb(action) || isTumble(action) || action === DIES });
shots.push(changeShot);
cameras.push(followFlight);

const view = new CommandView(), list = new SummonList(() => view.summons());
const orbs = Array.from({ length: ORBS }, (_, index) => new Orb(index, (name) => (rowsOf("commandView")[0]?.orb === name ? list : undefined)));
buttons.rows.push(view.button, ...orbs.map(({ button }) => button), list.button);
hints.rows.push(view.hint);

/** You sit on what you fly, so it is under the mouse all the time: the left click flies on. "Interact" on your own follower can open at once. */
function changeMenu(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
    const says = rowsOf("orb").find(({ interact }) => interact)?.interact;
    return entries.map((entry) => {
        if (entry.targetType === MenuTargetType.NPC && isFlying(Number(entry.targetId ?? -1))) return { ...entry, deprioritized: true };
        if (says && entry.option === "Interact" && entry.npcServerId !== undefined && entry.npcServerId === ClientState.followerIndex) return { ...entry, onClick: () => sendChat(says) };
        return entry;
    });
}

/** The pictures of the rows are asked for at once, and everything is drawn again when they are there. */
const images = fromRows(() => [
    ...rowsOf("skill").map(({ icon }) => icon),
    ...rowsOf("orb").flatMap(({ ball, empty, icon }) => [ball, empty, icon]),
    ...rowsOf("sideTab").flatMap(({ icon, groups }) => [icon, ...groups.flatMap((group) => (getCustomInterface(group)?.widgets ?? []).flatMap((widget: any) => [widget.spriteId, widget.aimedSprite]))]),
    ...rowsOf("commandView").flatMap((row) => row.images.flat()),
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
    skillsTab, windows, buttons, hints, ...orbs, view, list,
];

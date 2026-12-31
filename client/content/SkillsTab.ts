import { tooltipManager } from "@runelite/client/ui/overlay/tooltip/TooltipManager";
import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import { XP_TABLE } from "../rs/skill/skills";
import { createChild, setAction, WidgetPositionMode, WidgetTextAlignment, WidgetType } from "../widgets/custom/dynamicWidgets";
import type { WidgetManager } from "../widgets/WidgetManager";
import type { WidgetNode } from "../widgets/WidgetNode";
import { client, sendChat } from "./Game";
import { rowsOf, type SkillRow } from "./PluginContent";
import { put } from "./widgets";

// Plugins' skills in the skills tab: under the game's 24, three in a row, with the total level in what is left of the last row.

const GROUP = 320, CELLS = 24, ROWS_OF_GAME = 8, COLUMNS = 3, TOTAL = 25, TOTAL_TEXT = 32, YELLOW = 0xffff00;
/** The images in the total's middle; two of them fill it next to one skill, and none fits next to two. */
const TOTAL_MIDDLE = [29, 26, 27, 28];
const COLUMN = 62, WIDTH = 190, CELL_HEIGHT = 32, HEIGHT = 263, GAME_STEP = 28.75;

type Cell = { layer: WidgetNode; level: WidgetNode; base: WidgetNode; row: SkillRow };
/** By the skill's number. */
const cells = new Map<number, Cell>();

/** All skills together. The game writes the total of its own skills at any moment, so the sum never starts from what a text says. */
function sum(skills: SkillRow[], value: (level: { baseLevel: number; xp: number } | undefined) => number): number {
    const levels = client().skillsMap, ids = [...Array(CELLS).keys(), ...skills.map(({ clientId }) => clientId)];
    return ids.reduce((total, id) => total + value(levels.get(id)), 0);
}
const levelOf = (level?: { baseLevel: number }) => level?.baseLevel ?? 1;

/** What a new cell is made of: the same images and texts as the game's cells. */
function build(manager: WidgetManager, root: WidgetNode, row: SkillRow): Cell {
    const child = (parent: WidgetNode, type: number, values: Record<string, unknown>) => {
        const widget = createChild(manager, parent, type);
        put(manager, widget, values);
        return widget;
    };
    const layer = child(root, WidgetType.LAYER, { width: COLUMN, height: CELL_HEIGHT });
    const image = (spriteId: number, x: number, y: number, size: number) => child(layer, WidgetType.GRAPHIC, { spriteId, x, y, width: size, height: size });
    const { guide, name } = row;
    if (guide) {
        setAction(layer, 0, `View ${name} guide`);
        (layer as any).jsListeners = { onOp: () => sendChat(guide) };
    }
    image(187, 0, 0, 36);
    image(188, 31, 0, 36);
    image(row.icon, 3, 4, 25);
    const text = (x: number, y: number) => child(layer, WidgetType.TEXT, { x, y, width: 15, height: 12, fontId: 494, textColor: YELLOW, color: YELLOW, textShadowed: true, xTextAlignment: WidgetTextAlignment.CENTER, yPositionMode: WidgetPositionMode.ABSOLUTE_TOP });
    return { layer, level: text(32, 4), base: text(44, 16), row };
}

function update(manager: WidgetManager, skills: SkillRow[]): void {
    const part = (component: number) => manager.getWidgetByUid((GROUP << 16) | component);
    const root = part(0), levels = client().skillsMap;
    if (!root || !levels || manager.isEffectivelyHidden(root.uid)) return;
    const rows = Math.ceil((CELLS + skills.length + 1) / COLUMNS), step = Math.min(GAME_STEP, (HEIGHT - CELL_HEIGHT) / (rows - 1));
    const top = (row: number) => 1 + Math.round(row * step);
    for (let i = 0; i < CELLS; i++) put(manager, part(1 + i), { y: top(i % ROWS_OF_GAME) });
    skills.forEach((row, i) => {
        let cell = cells.get(row.clientId);
        if (!cell || !(root.children as WidgetNode[] | null)?.includes(cell.layer)) cells.set(row.clientId, cell = build(manager, root, row));
        cell.row = row;
        const level = levels.get(row.clientId);
        put(manager, cell.layer, { x: 1 + (i % COLUMNS) * COLUMN, y: top(ROWS_OF_GAME + Math.floor(i / COLUMNS)) });
        put(manager, cell.level, { text: String(level?.currentLevel ?? 1) });
        put(manager, cell.base, { text: String(level?.baseLevel ?? 1) });
    });
    const beside = skills.length % COLUMNS, x = 1 + beside * COLUMN;
    put(manager, part(TOTAL), { x, y: top(rows - 1) + 6, width: WIDTH - x });
    if (beside) TOTAL_MIDDLE.forEach((component, i) => put(manager, part(component), beside === 1 && i < 2 ? { x: 36 + i * 36 } : { hidden: true, isHidden: true }));
    // The game writes the total of its own skills again after each level.
    const total = part(TOTAL_TEXT), text = String((total as any)?.text ?? "");
    if (/^Total level:(<br>| )\d+$/.test(text)) put(manager, total, { text: `Total level:${beside === 2 ? "<br>" : " "}${sum(skills, levelOf)}` });
}

/** The Character Summary: its layer, whose texts the game writes again after each level. */
const SUMMARY = (712 << 16) | 2;

/** Adds plugins' skills to the total level and the total experience in the Character Summary. */
function updateSummary(manager: WidgetManager, skills: SkillRow[]): void {
    const texts = manager.getWidgetByUid(SUMMARY)?.children as WidgetNode[] | null | undefined, levels = client().skillsMap;
    if (!texts || !levels || manager.isEffectivelyHidden(SUMMARY)) return;
    const write = (widget: WidgetNode | undefined, number: RegExp, value: number) => {
        const text = String((widget as any)?.text ?? "");
        if (widget && number.test(text)) put(manager, widget, { text: text.replace(number, (_, before) => before + value) });
    };
    texts.forEach((widget, i) => {
        const text = String((widget as any)?.text ?? "");
        if (text === "Total Level:") write(texts[i + 1], /^(<col=\w+>)\d+/, sum(skills, levelOf));
        else if (text.includes("Total XP:")) write(widget, /^(<long_0=)\d+/, sum(skills, (level) => Math.floor(level?.xp ?? 0)));
    });
}

/** The experience, while the mouse is on a skill. */
tooltipManager.add(() => {
    const manager: WidgetManager | undefined = cells.size ? client()?.widgetManager : undefined;
    if (!manager || client().menuOpen || !client().inputManager) return undefined;
    const { mouseX, mouseY } = client().inputManager;
    const cell = [...cells.values()].find(({ layer }) => {
        const at = layer as any;
        return !manager.isEffectivelyHidden(at.uid) && mouseX >= at._absX && mouseY >= at._absY && mouseX < at._absX + at._absWidth && mouseY < at._absY + at._absHeight;
    });
    const level = cell && client().skillsMap?.get(cell.row.clientId);
    if (!level) return undefined;
    const count = (value: number) => value.toLocaleString("en-US"), xp = Math.floor(level.xp), next = level.baseLevel < 99 ? XP_TABLE[level.baseLevel + 1] : 0;
    const lines = [`${cell.row.name} XP: ${count(xp)}`];
    if (next) lines.push(`Next level at: ${count(next)}`, `Remaining XP: ${count(Math.max(0, next - xp))}`);
    return { text: lines.join("</br>") };
});

/** It draws nothing itself: it is asked for its signature every frame. */
export const skillsTab: ClientPlugin = {
    widgetOverlay: {
        signature: () => {
            const manager: WidgetManager | undefined = client()?.widgetManager, skills = rowsOf("skill");
            if (manager && skills.length) {
                update(manager, skills);
                updateSummary(manager, skills);
            }
            return "";
        },
        draw: () => [],
    },
};

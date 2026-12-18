import type { ContextMenuPaint, OverlayPanelPaint, WidgetAppearance, WidgetPaint } from "../../../../widgets/WidgetAppearance";
import type { WidgetNode } from "../../../../widgets/WidgetNode";
import { pushSpriteOverride } from "../../../../widgets/gl/spriteOverrides";
import type { HdpsAppearance } from "./HdpsConfig";
import type { HdpsUiAssets, HdpsUiSprite, HdpsUiThemeData, HdpsUiWidgetRule } from "./HdpsUiThemeData";

export function selectHdpsUiTheme(bundle: HdpsUiAssets | undefined, appearance: HdpsAppearance): HdpsUiThemeData | undefined {
    return appearance === "2010" ? bundle?.uiThemes?.find(theme => theme.id === appearance) : undefined;
}

const highDetailMenu: ContextMenuPaint = {
    border: 0x6d6a5b,
    insetBorder: 0x524a3d,
    padding: 0x2b2622,
    background: 0x2b271c,
    header: [0x322e22, 0x090a04],
    text: 0xc6b895,
    hoverOverlay: { color: 0xffffff, opacity: 80 / 256 },
    scrollbar: 0x8b826d,
};

type Rule = { native: HdpsUiWidgetRule; paint: WidgetPaint };
type WidgetLookup = (uid: number) => WidgetNode | undefined;

function addRule<K>(map: Map<K, Rule[]>, key: K, rule: Rule): void {
    const rows = map.get(key);
    if (rows) rows.push(rule);
    else map.set(key, [rule]);
}

function samePaint(a: WidgetPaint, b: WidgetPaint): boolean {
    return a.color === b.color && a.transparency === b.transparency && a.type === b.type && a.fill === b.fill;
}

/** Tracks the native script selectors while styling only the rendered widget. */
export class HdpsWidgetAppearance implements WidgetAppearance {
    readonly overlayPanel?: OverlayPanelPaint;
    readonly contextMenu?: ContextMenuPaint;
    private readonly byWidget = new Map<number, Rule[]>();
    private readonly byScript = new Map<number, Rule[]>();
    private readonly applied = new WeakMap<WidgetNode, Rule>();

    constructor(theme: HdpsUiThemeData, private readonly getVarbit: (id: number) => number | undefined) {
        if (theme.id === "2010") this.contextMenu = highDetailMenu;
        if (theme.colors) this.overlayPanel = { background: theme.colors.overlay, border: theme.colors.overlayBorder };
        for (const native of theme.widgets) {
            const rule = { native, paint: { color: native.color, transparency: native.opacity, type: native.newType,
                ...(native.newType === 3 ? { fill: true } : {}) } };
            for (const child of native.children) addRule(this.byWidget, (native.group << 16) | child, rule);
            for (const script of native.scripts) addRule(this.byScript, script, rule);
        }
    }

    private matches(rule: HdpsUiWidgetRule, widget: WidgetNode): boolean {
        const baseColor = widget.textColor ?? widget.color;
        return (rule.type === undefined || widget.type === rule.type) &&
            (!rule.explicit || rule.baseColor === baseColor) &&
            (!rule.varbits || rule.varbits.every(row => this.getVarbit(row.id) === row.value));
    }

    private matchesChild(rule: HdpsUiWidgetRule, widget: WidgetNode, parent?: WidgetNode): boolean {
        const index = widget.childIndex ?? -1;
        if (index < 0) return rule.dynamicChildren === undefined;
        const slots = rule.dynamicChildren;
        return slots === true || !!slots?.some(slot => (slot < 0 ? (parent?.children?.length ?? 0) + slot : slot) === index);
    }

    onScriptFinished(script: number, widgetByUid: WidgetLookup, active?: WidgetNode | null): boolean {
        const indexed = this.byScript.get(script);
        if (!indexed) return false;
        let changed = false;
        const apply = (widget: WidgetNode, rule: Rule): void => {
            if (!this.matches(rule.native, widget) || this.applied.get(widget) === rule) return;
            this.applied.set(widget, rule);
            changed = true;
        };
        for (const rule of indexed) {
            const native = rule.native;
            if (native.activeWidget) {
                if (active && native.group === active.groupId && native.baseColor === (active.textColor ?? active.color) &&
                    native.children.includes((active.childIndex ?? -1) < 0 ? active.fileId : active.parentUid & 0xffff)) {
                    apply(active, rule);
                }
                continue;
            }
            for (const file of native.children) {
                const widget = widgetByUid((native.group << 16) | file);
                if (!widget) continue;
                if (native.dynamicChildren === undefined) apply(widget, rule);
                else for (const child of widget.children ?? []) {
                    if (child && this.matchesChild(native, child, widget)) apply(child, rule);
                }
            }
        }
        return changed;
    }

    paint(widget: WidgetNode, parent?: WidgetNode): WidgetPaint | undefined {
        const applied = this.applied.get(widget);
        if (applied && this.matches(applied.native, widget) &&
            (applied.native.activeWidget || this.matchesChild(applied.native, widget, parent))) return applied.paint;
        // A theme can be selected after this interface's on-load scripts ran. Only
        // infer a match from the native selectors if the available paints agree.
        const key = (widget.childIndex ?? -1) < 0 ? widget.uid : widget.parentUid;
        const candidates = this.byWidget.get(key);
        if (!candidates) return undefined;
        let paint: WidgetPaint | undefined;
        for (const rule of candidates) {
            if (rule.native.activeWidget || !this.matches(rule.native, widget) || !this.matchesChild(rule.native, widget, parent)) continue;
            if (paint && !samePaint(paint, rule.paint)) return undefined;
            paint = rule.paint;
        }
        return paint;
    }
}

export class HdpsUiTheme {
    private selected?: HdpsUiThemeData;
    private readonly installed = new Map<string, { source: HdpsUiSprite; release: () => void }>();
    appearance?: HdpsWidgetAppearance;

    constructor(private readonly getVarbit: (id: number) => number | undefined) {}

    apply(theme?: HdpsUiThemeData): void {
        if (theme === this.selected) return;
        this.selected = theme;
        this.appearance = theme ? new HdpsWidgetAppearance(theme, this.getVarbit) : undefined;
        const sprites = new Map<string, { row: HdpsUiSprite; id: number; frame?: number; healthBarPadding?: number }>();
        for (const row of theme?.sprites ?? []) sprites.set(`sprite:${row.id}`, { row, id: row.id });
        for (const row of theme?.healthBars ?? []) sprites.set(`bar:${row.id}`, { row, id: row.id, healthBarPadding: 1 });
        for (const row of theme?.clickCrossSprites ?? []) sprites.set(`cross:${row.id}`, { row, id: 299, frame: row.id });
        for (const [key, entry] of this.installed) {
            if (sprites.get(key)?.row.data === entry.source.data) sprites.delete(key);
            else {
                entry.release();
                this.installed.delete(key);
            }
        }
        for (const [key, { row, id, frame, healthBarPadding }] of sprites) {
            const release = pushSpriteOverride(id, `data:image/png;base64,${row.data}`, {
                preserveMask: true, frame, healthBarPadding,
            });
            this.installed.set(key, { source: row, release });
        }
    }

    clear(): void { this.apply(); }
}

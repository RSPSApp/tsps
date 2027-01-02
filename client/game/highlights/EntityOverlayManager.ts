/**
 * Entity overlays the cache creates with entityoverlay_create_* (7200+). Tagged NPC names
 * are text children of these overlays, built by cache scripts 6695/6698.
 */
export type EntityOverlayKind = "npc" | "loc" | "player" | "coord";

export type EntityOverlayChild = {
    uid: number;
    childIndex: number;
    type: number;
    text: string;
    color: number;
    fontId: number;
    width: number;
    height: number;
};

export type EntityOverlay = {
    id: number;
    kind: EntityOverlayKind;
    target: number;
    overlayType: number;
    widget: any;
    children: Map<number, any>;
};

const OVERLAY_UID_BASE = 0x6f000000;

export class EntityOverlayManager {
    private nextId = 1;
    private nextChildUid = OVERLAY_UID_BASE + 0x10000;
    private readonly overlays = new Map<number, EntityOverlay>();
    private readonly npcByUid = new Map<number, number>();
    private readonly playerByIndex = new Map<number, number>();

    createNpc(npcUid: number, overlayType: number, widgets?: { registerWidget?(widget: any): void }): number {
        return this.create("npc", this.npcByUid, npcUid, overlayType, widgets);
    }

    createPlayer(index: number, overlayType: number, widgets?: { registerWidget?(widget: any): void }): number {
        return this.create("player", this.playerByIndex, index, overlayType, widgets);
    }

    private create(
        kind: EntityOverlayKind,
        byTarget: Map<number, number>,
        target: number,
        overlayType: number,
        widgets?: { registerWidget?(widget: any): void },
    ): number {
        const existing = byTarget.get(target | 0);
        if (existing !== undefined && this.overlays.has(existing)) return existing;
        const id = this.nextId++;
        const widget = this.makeRoot(id);
        this.overlays.set(id, {
            id,
            kind,
            target: target | 0,
            overlayType: overlayType | 0,
            widget,
            children: new Map(),
        });
        byTarget.set(target | 0, id);
        widgets?.registerWidget?.(widget);
        return id;
    }

    getNpc(npcUid: number): number {
        return this.npcByUid.get(npcUid | 0) ?? -1;
    }

    deleteNpc(npcUid: number, widgets?: { unregisterWidget?(uid: number): void }): void {
        this.delete(this.npcByUid, npcUid, widgets);
    }

    deletePlayer(index: number, widgets?: { unregisterWidget?(uid: number): void }): void {
        this.delete(this.playerByIndex, index, widgets);
    }

    private delete(byTarget: Map<number, number>, target: number, widgets?: { unregisterWidget?(uid: number): void }): void {
        const id = byTarget.get(target | 0);
        if (id === undefined) return;
        this.deleteAll(id, widgets);
        const overlay = this.overlays.get(id);
        if (overlay && typeof overlay.widget?.uid === "number") {
            widgets?.unregisterWidget?.(overlay.widget.uid);
        }
        this.overlays.delete(id);
        byTarget.delete(target | 0);
    }

    get(id: number): EntityOverlay | undefined {
        return this.overlays.get(id | 0);
    }

    findWidget(id: number): any | undefined {
        return this.overlays.get(id | 0)?.widget;
    }

    widgets(): any[] {
        return [...this.overlays.values()].map((overlay) => overlay.widget);
    }

    deleteAll(id: number, widgets?: { unregisterWidget?(uid: number): void }): void {
        const overlay = this.overlays.get(id | 0);
        if (!overlay) return;
        for (const child of overlay.children.values()) {
            if (typeof child?.uid === "number") widgets?.unregisterWidget?.(child.uid);
        }
        overlay.children.clear();
        overlay.widget.children = [];
    }

    createChild(
        id: number,
        type: number,
        childIndex: number,
        widgets?: { registerWidget?(widget: any): void },
    ): any | undefined {
        const overlay = this.overlays.get(id | 0);
        if (!overlay) return undefined;
        const child = {
            uid: this.nextChildUid++,
            id: overlay.widget.uid,
            parentUid: overlay.widget.uid,
            groupId: 0,
            fileId: -1,
            type: type | 0,
            contentType: 0,
            childIndex: childIndex | 0,
            isIf3: true,
            hidden: false,
            isHidden: false,
            children: null,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            text: "",
            textColor: 0,
            color: 0,
            fontId: -1,
            entityOverlayId: overlay.id,
        };
        overlay.children.set(child.childIndex, child);
        overlay.widget.children[child.childIndex] = child;
        widgets?.registerWidget?.(child);
        return child;
    }

    setNpcName(npcUid: number, text: string): void {
        const overlay = this.get(this.getNpc(npcUid));
        if (!overlay) return;
        for (const child of overlay.children.values()) {
            if (child) child.text = String(text ?? "");
        }
    }

    npcNameLabels(): Array<{ npcUid: number; text: string; color: number; fontId: number }> {
        const out: Array<{ npcUid: number; text: string; color: number; fontId: number }> = [];
        for (const overlay of this.overlays.values()) {
            if (overlay.kind !== "npc") continue;
            for (const child of overlay.children.values()) {
                const text = String(child?.text ?? "");
                if (!text) continue;
                out.push({
                    npcUid: overlay.target,
                    text,
                    color: (child.textColor ?? child.color ?? 0) & 0xffffff,
                    fontId: (child.fontId ?? -1) | 0,
                });
            }
        }
        return out;
    }

    reset(): void {
        this.overlays.clear();
        this.npcByUid.clear();
        this.playerByIndex.clear();
        this.nextId = 1;
    }

    private makeRoot(id: number): any {
        return {
            uid: OVERLAY_UID_BASE | (id & 0xffff),
            id: OVERLAY_UID_BASE | (id & 0xffff),
            parentUid: -1,
            groupId: 0,
            fileId: -1,
            type: 0,
            contentType: 0,
            childIndex: -1,
            isIf3: true,
            hidden: false,
            isHidden: false,
            children: [],
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            entityOverlayId: id,
        };
    }
}

import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { MenuTargetType } from "../../../rs/MenuEntry";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";

const QUICK_OBJECTS = new Set([
    ObjectID.TOA_NEXUS_CRONDIS_DOOR, ObjectID.TOA_NEXUS_SCABARAS_DOOR, ObjectID.TOA_NEXUS_HET_DOOR,
    ObjectID.TOA_NEXUS_APMEKEN_DOOR, ObjectID.TOA_PATH_BARRIER, ObjectID.KEPHRI_TELEPORT,
    ObjectID.ZEBAK_TELEPORT, ObjectID.AKKHA_TELEPORT, ObjectID.BABA_TELEPORT, ObjectID.TOA_DOOR_CONTINUE,
    ObjectID.TOA_SCABARAS_CONTINUE, ObjectID.TOA_PATH_CRONDIS_CONTINUE, ObjectID.TOA_PATH_APMEKEN_CONTINUE,
    ObjectID.TOA_NEXUS_WARDENS_DOOR_OPEN,
]);
const QUICK_NPCS = new Set([NpcID.TOA_OSMUMTEN_VIS, NpcID.TOA_OSMUMTEN_WARDENS_VIS, NpcID.TOA_OSMUMTEN_VAULT_VIS_2]);
const PROCEED_OPTIONS = new Map([["Enter", "Quick-Enter"], ["Use", "Quick-Use"], ["Pass", "Quick-Pass"]]);
export const CRONDIS = 4;
export const APMEKEN = 3;

export function prioritizeQuickProceed(entries: SimpleMenuEntry[], excludeCrondis: boolean): SimpleMenuEntry[] {
    const first = entries.find((entry) => entry.actionIndex === 0 &&
        (entry.targetType === MenuTargetType.LOC || entry.targetType === MenuTargetType.NPC));
    if (!first || first.targetId === undefined) return entries;
    const isObject = first.targetType === MenuTargetType.LOC;
    if (isObject && (!QUICK_OBJECTS.has(first.targetId) ||
        (excludeCrondis && (first.targetId === ObjectID.TOA_PATH_BARRIER || first.targetId === ObjectID.TOA_NEXUS_CRONDIS_DOOR)))) {
        return entries;
    }
    if (!isObject && (!QUICK_NPCS.has(first.targetId) || first.option !== "Talk-to")) return entries;

    const quick = entries.find((entry) => entry.targetType === first.targetType && entry.targetId === first.targetId &&
        entry.mapX === first.mapX && entry.mapY === first.mapY && entry.npcServerId === first.npcServerId &&
        !entry.deprioritized && (isObject ? entry.option === PROCEED_OPTIONS.get(first.option)
            : entry.option === "Quick-Proceed" || entry.option === "Quick-Continue" || entry.option === "Quick-Leave"));
    if (!quick) return entries;
    return entries.map((entry) => entry === first ? { ...entry, deprioritized: true }
        : entry === quick ? { ...entry, swapPinned: true } : entry);
}

export class KephriWaves {
    private wave = 0;
    private active = false;
    readonly visible = new Map<number, number>();

    update(shielded: boolean, sawShieldStart: boolean, liveSwarms: readonly number[]): void {
        if (!shielded) {
            this.active = false;
            this.wave = 0;
            this.visible.clear();
            return;
        }
        if (sawShieldStart) this.active = true;
        if (!this.active) return;
        const live = new Set(liveSwarms);
        for (const id of this.visible.keys()) {
            if (!live.has(id)) this.visible.delete(id);
        }
        const incoming = liveSwarms.filter((id) => !this.visible.has(id));
        if (incoming.length) {
            this.wave++;
            for (const id of incoming) this.visible.set(id, this.wave);
        }
    }
}

export function apmekenWarning(message: string): string | undefined {
    const text = message.replace(/<[^>]*>/g, "").trim();
    if (text === "You sense some strange fumes coming from holes in the floor.") return "Neutralise the fumes";
    if (text === "You sense an issue with the roof supports.") return "Repair the roof supports";
    if (text === "You sense Amascut's corruption beginning to take hold.") return "Cleanse the corruption";
    if (text === "You sense an issue somewhere in the room.") return "Wait for Apmeken’s Sight";
}

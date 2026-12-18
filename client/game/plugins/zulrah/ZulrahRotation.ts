import type { WorldPoint } from "../../scene/worldPoint";

const POSITIONS = {
    middle: [2266, 3073],
    south: [2266, 3062],
    west: [2256, 3071],
    east: [2276, 3071],
} as const;

export const FORMS = { 2042: "Serpentine", 2043: "Magma", 2044: "Tanzanite" } as const;
type Form = (typeof FORMS)[keyof typeof FORMS];
type Position = keyof typeof POSITIONS;
type PhaseKey = `${Form} · ${Position}`;
type Prayer = "Ranged" | "Magic";
type Phase = { key: PhaseKey; prayer?: Prayer; jad?: Prayer };

const green = (position: Position, prayer?: Prayer, jad?: Prayer): Phase => ({
    key: `Serpentine · ${position}`, prayer, jad,
});
const red = (position: Position): Phase => ({ key: `Magma · ${position}` });
const blue = (position: Position, prayer?: Prayer): Phase => ({ key: `Tanzanite · ${position}`, prayer });
const OPENING = green("middle");
const CLOSING = green("middle", "Ranged");

// Forms, positions, and Jad opening styles from the TSPS encounter's rotation table.
const ROTATIONS = [
    { name: "Crimson A", phases: [
        red("middle"), blue("middle", "Magic"), green("south", "Ranged"), red("middle"), blue("west", "Magic"),
        green("south"), blue("south", "Magic"), green("west", undefined, "Ranged"), red("middle"),
    ] },
    { name: "Crimson B", phases: [
        red("middle"), blue("middle", "Magic"), green("west"), blue("south", "Magic"), red("middle"),
        green("east", "Ranged"), blue("south", "Magic"), green("west", undefined, "Ranged"), red("middle"),
    ] },
    { name: "Serp", phases: [
        green("east", "Ranged"), red("middle"), blue("west", "Magic"), green("south", "Ranged"),
        blue("east", "Magic"), green("middle"), green("west", "Ranged"), blue("middle", "Magic"),
        green("east", undefined, "Magic"), blue("middle"),
    ] },
    { name: "Tanz", phases: [
        blue("east", "Magic"), green("south", "Ranged"), blue("west", "Magic"), red("middle"),
        green("east", "Ranged"), green("south"), blue("west", "Magic"), green("middle", "Ranged"),
        blue("middle", "Magic"), green("east", undefined, "Magic"), blue("middle"),
    ] },
] as const;

export function zulrahPhaseKey(npcId: number, tile: WorldPoint): PhaseKey | undefined {
    const form = FORMS[npcId as keyof typeof FORMS];
    if (!form || tile.plane !== 0) return;
    for (const position of Object.keys(POSITIONS) as Position[]) {
        const [x, y] = POSITIONS[position];
        if (tile.x === x && tile.y === y) return `${form} · ${position}`;
    }
}

export class ZulrahRotation {
    phaseNumber?: number;
    current?: PhaseKey;
    prayer?: Prayer;
    diving = false;
    private candidates: ReadonlyArray<(typeof ROTATIONS)[number]> = [];
    private nextJadPrayer?: Prayer;

    start(key: PhaseKey, sawOpening = true): void {
        this.current = key;
        this.phaseNumber = sawOpening && key === OPENING.key ? 1 : undefined;
        this.candidates = this.phaseNumber ? ROTATIONS : [];
        this.prayer = undefined;
        this.nextJadPrayer = undefined;
        this.diving = false;
    }

    dive(): void {
        this.diving = true;
    }

    rise(key: PhaseKey): void {
        this.current = key;
        this.diving = false;
        this.prayer = undefined;
        this.nextJadPrayer = undefined;
        if (!this.phaseNumber) return;

        const index = this.phaseNumber - 1;
        const matches = this.candidates.filter(({ phases }) => (phases[index] ?? CLOSING).key === key);
        if (!matches.length) {
            this.phaseNumber = undefined;
            this.candidates = [];
        } else if (matches.every(({ phases }) => index === phases.length)) {
            this.start(key);
            this.prayer = CLOSING.prayer;
        } else {
            this.phaseNumber++;
            this.candidates = matches;
            const phase = matches[0].phases[index];
            if (matches.every(({ phases }) => phases[index]?.prayer === phase?.prayer)) this.prayer = phase?.prayer;
            if (matches.every(({ phases }) => phases[index]?.jad === phase?.jad)) this.nextJadPrayer = phase?.jad;
        }
    }

    projectile(prayer: Prayer): void {
        if (this.diving || !this.nextJadPrayer) return;
        this.nextJadPrayer = prayer === "Magic" ? "Ranged" : "Magic";
    }

    guidance(): string | undefined {
        if (this.diving) return;
        if (this.nextJadPrayer) return `Next: Protect from ${this.nextJadPrayer}`;
        if (this.prayer) return `Protect from ${this.prayer}`;
    }

    names(): string[] {
        return this.candidates.map(({ name }) => name);
    }

    next(): PhaseKey[] {
        const phaseNumber = this.phaseNumber;
        return phaseNumber === undefined ? [] : [...new Set(this.candidates.map(({ phases }) =>
            (phases[phaseNumber - 1] ?? CLOSING).key))];
    }
}

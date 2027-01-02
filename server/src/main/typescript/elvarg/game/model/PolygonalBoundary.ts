import { Boundary } from './Boundary';
import { Location } from "./Location";

// X where the edge crosses a horizontal scan line. Include its lower endpoint only.
function crossing(xi: number, yi: number, xj: number, yj: number, y: number): number {
    return (yi > y) !== (yj > y) ? (xj - xi) * (y - yi) / (yj - yi) + xi : NaN;
}

export class PolygonalBoundary extends Boundary {
    private readonly points: Array<[number, number]>;
    private readonly rows: Map<number, [number, number][]>;

    // Existing area outlines test integer positions on every plane. World zones instead
    // use tile corners and an explicit plane, with one scan-line index per polygon.
    constructor(points: number[][], z?: number) {
        if (z === undefined) super(0, 0, 0, 0);
        else {
            const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
            super(Math.min(...xs), Math.max(...xs) - 1, Math.min(...ys), Math.max(...ys) - 1, z);
        }
        this.rows = new Map();
        this.points = points.map((p) => [p[0], p[1]]);
    }

    // Basic ray-casting point-in-polygon
    inside(p: Location) {
        if (this.height !== undefined) return p.getZ() === this.height && this.containsTile(p.getX(), p.getY());
        let inside = false;
        const x = p.getX();
        const y = p.getY();
        for (let i = 0, j = this.points.length - 1; i < this.points.length; j = i++) {
            const xi = this.points[i][0], yi = this.points[i][1];
            const xj = this.points[j][0], yj = this.points[j][1];
            if (x < crossing(xi, yi, xj, yj, y)) inside = !inside;
        }
        return inside;
    }

    containsTile(x: number, y: number): boolean {
        if (x < this.getX() || x > this.getX2() || y < this.getY() || y > this.getY2()) return false;
        return this.runs(y).some(([left, right]) => left <= x && x <= right);
    }

    /** Inclusive tile runs whose centres are inside this outline on row y. */
    runs(y: number): [number, number][] {
        const cached = this.rows.get(y);
        if (cached) return cached;
        const cuts: number[] = [];
        for (let i = 0, j = this.points.length - 1; i < this.points.length; j = i++) {
            const [xi, yi] = this.points[i], [xj, yj] = this.points[j];
            const x = crossing(xi, yi, xj, yj, y + 0.5);
            if (Number.isFinite(x)) cuts.push(Math.ceil(x - 0.5));
        }
        cuts.sort((a, b) => a - b);
        const runs: [number, number][] = [];
        for (let i = 0; i < cuts.length; i += 2) {
            if (cuts[i] < cuts[i + 1]) runs.push([cuts[i], cuts[i + 1] - 1]);
        }
        this.rows.set(y, runs);
        return runs;
    }
}

import { Boundary } from './Boundary';
import { Location } from "./Location";

// X where the edge crosses a horizontal scan line. Include its lower endpoint only.
function crossing(xi: number, yi: number, xj: number, yj: number, y: number): number {
    return (yi > y) !== (yj > y) ? (xj - xi) * (y - yi) / (yj - yi) + xi : NaN;
}

export class PolygonalBoundary extends Boundary {
    private readonly points: Array<[number, number]> = [];

    constructor(points: number[][]) {
        super(0, 0, 0, 0);
        this.points = points.map((p) => [p[0], p[1]]);
    }

    // Basic ray-casting point-in-polygon
    inside(p: Location) {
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

    /** Inclusive tile runs whose centres are inside this outline on row y. */
    runs(y: number): [number, number][] {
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
        return runs;
    }
}

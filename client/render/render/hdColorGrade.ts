import type { DrawCall } from "picogl";
import { HdColorGrade } from "../../game/plugins/hd/HdColorGrade";
import type { WebGLOsrsRendererHost } from "./hostInterface";

const grades = new WeakMap<WebGLOsrsRendererHost, HdColorGrade>();
const emptyViewport = new Float32Array(4);

export function prepareHdColorGrade(
    host: WebGLOsrsRendererHost,
    call: DrawCall,
    viewport: { x: number; y: number; width: number; height: number },
    now: number,
): boolean {
    const options = host.osrsClient.clientPlugins.hdColorGrade();
    const existing = grades.get(host);
    if (options) {
        const grade = existing ?? new HdColorGrade();
        if (!existing) grades.set(host, grade);
        if (grade.update(options, now)) {
            call.uniform("u_hdColorAdjustments", grade.adjustments);
            call.uniform("u_hdColorFilters", grade.filters);
            call.uniform("u_hdColorViewport", [
                viewport.x, host.app.height - viewport.y - viewport.height,
                viewport.x + viewport.width, host.app.height - viewport.y,
            ]);
            return true;
        }
    } else if (existing) {
        grades.delete(host);
    }
    call.uniform("u_hdColorViewport", emptyViewport);
    return false;
}

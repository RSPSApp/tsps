import { type RefObject, useEffect, useRef, useState } from "react";

/** Swing's ToolTipManager: a tooltip shows after the pointer rests 750 ms. */
export const TOOLTIP_DELAY_MS = 750;
/** Below and right of the pointer, clear of the cursor. */
const OFFSET_X = 4;
const OFFSET_Y = 20;
const EDGE = 2;

/**
 * The element whose tooltip shows once the pointer is over `eventTarget`: the innermost one with a
 * title, as in Swing. "keep" while the pointer stays on the current one (its title is blank while
 * it is the target). A titled control inside it, such as a settings row's alpha slider,
 * takes over, so the browser's own tooltip for that control never shows beside ours.
 */
export function nextTooltipTarget(eventTarget: Element | null, current: HTMLElement | null): HTMLElement | null | "keep" {
    const next = eventTarget?.closest?.<HTMLElement>("[title]") ?? null;
    if (current && eventTarget && current.contains(eventTarget) && (!next || next === current || !current.contains(next))) {
        return "keep";
    }
    return next;
}

/** Where a tooltip of `width` x `height` goes for a pointer at (x, y): kept inside the window, above the pointer when there is no room below. */
export function tooltipPosition(
    x: number,
    y: number,
    width: number,
    height: number,
    viewportWidth: number,
    viewportHeight: number,
): { left: number; top: number } {
    let left = x + OFFSET_X;
    if (left + width > viewportWidth - EDGE) left = viewportWidth - EDGE - width;
    let top = y + OFFSET_Y;
    if (top + height > viewportHeight - EDGE) top = y - height - OFFSET_X;
    return { left: Math.max(EDGE, left), top: Math.max(EDGE, top) };
}

export interface Shown {
    text: string;
    x: number;
    y: number;
}

/**
 * Listens on `element` and calls `show` with the tooltip to draw, or null for none. Returns the
 * function that stops it.
 */
export function attachSidebarTooltips(element: HTMLElement, show: (shown: Shown | null) => void): () => void {
    let target: HTMLElement | null = null;
    let text = "";
    let timer: number | undefined;
    let x = 0;
    let y = 0;
    const leave = (): void => {
        window.clearTimeout(timer);
        // Put the title back, unless a redraw has given the element a new one meanwhile.
        if (target && target.getAttribute("title") === "") target.setAttribute("title", text);
        target = null;
        show(null);
    };
    const onOver = (event: MouseEvent): void => {
        const next = nextTooltipTarget(event.target as Element | null, target);
        if (next === "keep") return;
        leave();
        if (!next || !element.contains(next)) return;
        const title = next.getAttribute("title") ?? "";
        if (!title) return;
        target = next;
        text = title;
        // Blank, not removed: an element without a title takes its nearest titled ancestor's as
        // the browser's tooltip, and a blank one stops that walk.
        next.setAttribute("title", "");
        x = event.clientX;
        y = event.clientY;
        timer = window.setTimeout(() => show({ text, x, y }), TOOLTIP_DELAY_MS);
    };
    const onMove = (event: MouseEvent): void => {
        x = event.clientX;
        y = event.clientY;
    };
    const onOut = (event: MouseEvent): void => {
        if (target && !target.contains(event.relatedTarget as Node | null)) leave();
    };
    element.addEventListener("mouseover", onOver);
    element.addEventListener("mousemove", onMove);
    element.addEventListener("mouseout", onOut);
    element.addEventListener("mousedown", leave);
    element.addEventListener("wheel", leave, { passive: true });
    return () => {
        leave();
        element.removeEventListener("mouseover", onOver);
        element.removeEventListener("mousemove", onMove);
        element.removeEventListener("mouseout", onOut);
        element.removeEventListener("mousedown", leave);
        element.removeEventListener("wheel", leave);
    };
}

/**
 * RuneLite's tooltips for everything in the sidebar that has a `title`: the browser's own is
 * held back while the pointer is on the element (its title is put back on leaving), and the
 * text shows in the sidebar's look, one line per line of the title.
 */
export function SidebarTooltip({ root }: { root: RefObject<HTMLElement | null> }): JSX.Element | null {
    const [shown, setShown] = useState<Shown | null>(null);
    const box = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

    useEffect(() => {
        const element = root.current;
        return element ? attachSidebarTooltips(element, setShown) : undefined;
    }, [root]);

    // Measured once drawn, then moved inside the window.
    useEffect(() => {
        if (!shown || !box.current) {
            setPosition(null);
            return;
        }
        const rect = box.current.getBoundingClientRect();
        setPosition(tooltipPosition(shown.x, shown.y, rect.width, rect.height, window.innerWidth, window.innerHeight));
    }, [shown]);

    if (!shown) return null;
    return (
        <div
            ref={box}
            className="rl-tooltip"
            role="tooltip"
            style={position ? { left: position.left, top: position.top } : { left: 0, top: 0, visibility: "hidden" }}
        >
            {shown.text}
        </div>
    );
}

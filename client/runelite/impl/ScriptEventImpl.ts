import type { ScriptEvent } from "@runelite/api/ScriptEvent";
import type { ScriptEventBuilder } from "@runelite/api/ScriptEventBuilder";
import type { Widget } from "@runelite/api/widgets/Widget";
import type { JavaScriptCallback } from "@runelite/api/widgets/JavaScriptCallback";
import { createScriptEvent, type Cs2Vm, type ScriptEvent as VmScriptEvent, type ScriptEventCallback } from "../../rs/cs2/Cs2Vm";
import type { WidgetNode } from "../../widgets/WidgetNode";
import { WidgetImpl, wrapWidget, type WidgetSource } from "./WidgetImpl";

type Vm = Pick<Cs2Vm, "isRunning" | "runScriptEvent" | "context">;

/** A plugin's listener as the VM calls it, with the function the plugin passed. */
type PluginCallback = ScriptEventCallback & { callback: JavaScriptCallback };

/** RuneLite's ScriptEvent over what the script VM knows of one. */
export class ScriptEventImpl implements ScriptEvent {
    constructor(
        private readonly vm: Vm,
        private readonly widgets: () => WidgetSource,
        private readonly event: VmScriptEvent | null,
        private readonly args: readonly unknown[],
    ) {}

    private widget(node: WidgetNode | null | undefined): Widget | null {
        return node ? wrapWidget(this.widgets(), node) : null;
    }

    getSource(): Widget | null {
        return this.widget(this.event?.widget);
    }

    getTarget(): Widget | null {
        return this.widget(this.event?.dragTarget);
    }

    getArguments(): readonly unknown[] {
        return this.args;
    }

    getOp(): number {
        return this.event?.opIndex ?? 0;
    }

    getOpbase(): string {
        return this.event?.targetName ?? "";
    }

    getMouseX(): number {
        return this.event?.mouseX ?? 0;
    }

    getMouseY(): number {
        return this.event?.mouseY ?? 0;
    }

    getTypedKeyCode(): number {
        return this.event?.keyTyped ?? 0;
    }

    getTypedKeyChar(): number {
        return this.event?.keyPressed ?? 0;
    }

    setCanSendPackets(): ScriptEvent {
        return this;
    }

    run(): void {
        const [script] = this.args;
        const event = createScriptEvent({ ...this.event, args: toVmListener(this.widgets(), this.args) });
        if (typeof script !== "function") {
            if (this.vm.isRunning()) throw new Error(`Client script ${script} can't run now`);
            if (!this.vm.context?.loadScript?.(Number(script))) throw new Error(`Client script ${script} is not in the cache`);
        }
        this.vm.runScriptEvent(event);
    }
}

/** A listener's arguments as the engine takes them: a function there is called with RuneLite's event. */
export function toVmListener(widgets: WidgetSource, args: readonly unknown[]): unknown[] {
    const [callback, ...rest] = args;
    if (typeof callback !== "function") return [...args];
    const call: ScriptEventCallback = (event, vm) =>
        (callback as JavaScriptCallback)(new ScriptEventImpl(vm, () => widgets, event, fromVmListener(event.args)!));
    return [Object.assign(call, { callback }), ...rest];
}

/** The arguments a plugin passed to toVmListener, or a script's own. */
export function fromVmListener(args: readonly unknown[] | null | undefined): unknown[] | null {
    if (!args) return null;
    const [first, ...rest] = args;
    return [(first as PluginCallback | undefined)?.callback ?? first, ...rest];
}

export class ScriptEventBuilderImpl implements ScriptEventBuilder {
    private source: Widget | null = null;
    private target: Widget | null = null;
    private op = 0;

    constructor(
        private readonly vm: Vm,
        private readonly widgets: () => WidgetSource,
        private args: readonly unknown[],
    ) {}

    getArguments(): readonly unknown[] {
        return this.args;
    }

    setArguments(args: readonly unknown[]): ScriptEventBuilder {
        this.args = args;
        return this;
    }

    getSource(): Widget | null {
        return this.source;
    }

    setSource(widget: Widget | null): ScriptEventBuilder {
        this.source = widget;
        return this;
    }

    getTarget(): Widget | null {
        return this.target;
    }

    setTarget(widget: Widget | null): ScriptEventBuilder {
        this.target = widget;
        return this;
    }

    getOp(): number {
        return this.op;
    }

    setOp(op: number): ScriptEventBuilder {
        this.op = op;
        return this;
    }

    build(): ScriptEvent {
        const node = (widget: Widget | null) => (widget as WidgetImpl | null)?.node ?? null;
        const event = createScriptEvent({ widget: node(this.source), dragTarget: node(this.target), opIndex: this.op });
        return new ScriptEventImpl(this.vm, this.widgets, event, [...this.args]);
    }
}

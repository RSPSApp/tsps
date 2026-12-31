import { FakeXpDrop, ScriptCallbackEvent, ScriptPostFired, ScriptPreFired } from "@runelite/api/events";
import type { ScriptEvent } from "@runelite/api/ScriptEvent";
import type { Cs2Vm, ScriptEvent as VmScriptEvent } from "../../rs/cs2/Cs2Vm";
import type { Script } from "../../rs/cs2/Script";
import type { SkillId } from "../../rs/skill/skills";
import type { WidgetNode } from "../../widgets/WidgetNode";
import type { EventBus } from "../client/eventbus/EventBus";
import { WidgetImpl, type WidgetSource } from "./WidgetImpl";

/** The cache's script that shows an XP drop without the XP: `(skill, xp)`. The server runs it. */
const FAKE_XP_DROP = 2091;

/** RuneLite's view of what started a top-level script. */
function scriptEvent(widgets: () => WidgetSource, event: VmScriptEvent | null, args: readonly unknown[]): ScriptEvent {
    const widget = (node: WidgetNode | null | undefined) => (node ? new WidgetImpl(widgets(), node) : null);
    return {
        getSource: () => widget(event?.widget),
        getTarget: () => widget(event?.dragTarget),
        getArguments: () => args,
        getOp: () => event?.opIndex ?? 0,
        getOpbase: () => event?.targetName ?? "",
        getMouseX: () => event?.mouseX ?? 0,
        getMouseY: () => event?.mouseY ?? 0,
        getTypedKeyCode: () => event?.keyTyped ?? 0,
        getTypedKeyChar: () => event?.keyPressed ?? 0,
    };
}

/** Posts ScriptPreFired, ScriptPostFired, ScriptCallbackEvent and FakeXpDrop from the script VM. Returns the unbind. */
export function bindScriptEvents(
    vm: Pick<Cs2Vm, "scriptPreListeners" | "scriptPostListeners" | "scriptCallbackListeners">,
    widgets: () => WidgetSource,
    bus: Pick<EventBus, "hasSubscribers" | "post">,
): () => void {
    const pre = (id: number, event: VmScriptEvent | null, getArgs?: () => readonly unknown[]) => {
        if (bus.hasSubscribers(ScriptPreFired)) bus.post(new ScriptPreFired(id, getArgs ? scriptEvent(widgets, event, getArgs()) : null));
        if (id === FAKE_XP_DROP && getArgs && bus.hasSubscribers(FakeXpDrop)) {
            const [, skill, xp] = getArgs();
            bus.post(new FakeXpDrop(Number(skill) as SkillId, Number(xp)));
        }
    };
    const post = (id: number, failed?: boolean) => {
        if (!failed && bus.hasSubscribers(ScriptPostFired)) bus.post(new ScriptPostFired(id));
    };
    const callback = (script: Script, name: string) => {
        if (bus.hasSubscribers(ScriptCallbackEvent)) bus.post(new ScriptCallbackEvent(script, name));
    };
    vm.scriptPreListeners.add(pre);
    vm.scriptPostListeners.add(post);
    vm.scriptCallbackListeners.add(callback);
    return () => {
        vm.scriptPreListeners.delete(pre);
        vm.scriptPostListeners.delete(post);
        vm.scriptCallbackListeners.delete(callback);
    };
}

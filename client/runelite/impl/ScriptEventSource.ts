import { FakeXpDrop, GrandExchangeSearched, ScriptCallbackEvent, ScriptPostFired, ScriptPreFired } from "@runelite/api/events";
import type { Cs2Vm, ScriptEvent as VmScriptEvent } from "../../rs/cs2/Cs2Vm";
import type { Script } from "../../rs/cs2/Script";
import type { SkillId } from "../../rs/skill/skills";
import type { EventBus } from "../client/eventbus/EventBus";
import { ScriptEventImpl } from "./ScriptEventImpl";
import type { WidgetSource } from "./WidgetImpl";

/** The cache's script that shows an XP drop without the XP: `(skill, xp)`. The server runs it. */
const FAKE_XP_DROP = 2091;

/** Posts ScriptPreFired, ScriptPostFired, ScriptCallbackEvent, FakeXpDrop and GrandExchangeSearched from the script VM. Returns the unbind. */
export function bindScriptEvents(
    vm: Pick<Cs2Vm, "scriptPreListeners" | "scriptPostListeners" | "scriptCallbackListeners" | "itemSearchListeners" | "isRunning" | "runScriptEvent" | "context">,
    widgets: () => WidgetSource,
    bus: Pick<EventBus, "hasSubscribers" | "post">,
): () => void {
    const pre = (id: number, event: VmScriptEvent | null, getArgs?: () => readonly unknown[]) => {
        if (bus.hasSubscribers(ScriptPreFired)) bus.post(new ScriptPreFired(id, getArgs ? new ScriptEventImpl(vm, widgets, event, getArgs()) : null));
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
    const itemSearch = () => {
        if (!bus.hasSubscribers(GrandExchangeSearched)) return false;
        const event = new GrandExchangeSearched();
        bus.post(event);
        return event.isConsumed();
    };
    vm.scriptPreListeners.add(pre);
    vm.scriptPostListeners.add(post);
    vm.scriptCallbackListeners.add(callback);
    vm.itemSearchListeners.add(itemSearch);
    return () => {
        vm.scriptPreListeners.delete(pre);
        vm.scriptPostListeners.delete(post);
        vm.scriptCallbackListeners.delete(callback);
        vm.itemSearchListeners.delete(itemSearch);
    };
}

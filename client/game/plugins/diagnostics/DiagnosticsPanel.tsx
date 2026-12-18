import { useCallback, useSyncExternalStore } from "react";

import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { DiagnosticsReport } from "../../../components/DiagnosticsDebugOverlay/DiagnosticsReport";
import { getDiagnosticsStore } from "../../diagnostics/mobileDiagnostics";

function DiagnosticsIcon({ label }: { label: string }): JSX.Element {
    const store = getDiagnosticsStore();
    const subscribe = useCallback(
        (listener: () => void) => (store ? store.subscribe(listener) : () => {}),
        [store],
    );
    const getSnapshot = useCallback(() => (store ? store.getVersion() : 0), [store]);
    useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const crash = store?.getLastCrash() !== undefined;
    return (
        <svg className="rl-sidebar-icon-svg" viewBox="0 0 24 24" role="img" aria-label={label}>
            <path d="M2 12h4l2.4-6 3.6 12 2.6-6H22" />
            {crash ? <circle cx="19.5" cy="5" r="2.5" fill="#ef5350" stroke="none" /> : null}
        </svg>
    );
}

/** The Diagnostics sidebar panel: the same persistent viewer as the debug-mode overlay. */
export function DiagnosticsPanel(): JSX.Element {
    const store = getDiagnosticsStore();
    if (!store) {
        return (
            <div className="rl-sidebar-panel-content">
                <p className="rl-sidebar-panel-copy">Diagnostics are not available.</p>
            </div>
        );
    }
    return (
        <div className="rl-sidebar-panel-content rl-sidebar-scrollable">
            <DiagnosticsReport store={store} />
        </div>
    );
}

export function createDiagnosticsNavigationButton(): NavigationButton {
    return NavigationButton.builder()
        .tooltip("Diagnostics")
        .icon(DiagnosticsIcon)
        .priority(99)
        .panel(() => <DiagnosticsPanel />)
        .build();
}

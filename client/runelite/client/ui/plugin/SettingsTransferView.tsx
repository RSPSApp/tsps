import { useRef, useState } from "react";
import { GameState } from "../../../../game/login/GameState";
import type { GameStateMachine } from "../../../../game/state/GameStateMachine";
import { useSubscribedGameState } from "../../../../game/useSubscribedGameState";

import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { exportSettings, importSettings, serializeSettings } from "@runelite/client/config/ConfigTransfer";

/**
 * Moves `rl.config.*` settings between browser origins and devices as a JSON file or text.
 * This is the manual alternative to an account-wide sync: the user chooses when to move the
 * file, and importing merges it over the local settings.
 */
export function SettingsTransferView({
    configManager,
    stateMachine,
    onBack,
    onImported,
}: {
    configManager: ConfigManager;
    stateMachine: GameStateMachine;
    onBack: () => void;
    /** Reloads the client so imported plugin data is read from storage, not a stale instance. */
    onImported?: () => void;
}): JSX.Element {
    const canImport = useSubscribedGameState(stateMachine) === GameState.LOGIN_SCREEN;
    const [text, setText] = useState("");
    const [status, setStatus] = useState("");
    const fileInput = useRef<HTMLInputElement>(null);

    const prepare = (): string => {
        const file = exportSettings(configManager, new Date(), window.localStorage);
        const json = serializeSettings(file);
        setText(json);
        setStatus(`Prepared ${file.entries.length} settings. Copy or download the text.`);
        return json;
    };

    const copy = async (): Promise<void> => {
        const json = text || prepare();
        try {
            await navigator.clipboard.writeText(json);
            setStatus("Copied to the clipboard.");
        } catch {
            setStatus("Copy failed. Select the text below and copy it manually.");
        }
    };

    const download = (): void => {
        const json = text || prepare();
        try {
            const blob = new Blob([json], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `tsps-settings-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            setStatus("Downloaded the settings file.");
        } catch {
            setStatus("Download failed. Copy the text instead.");
        }
    };

    const load = async (file: File | undefined): Promise<void> => {
        if (!file) return;
        try {
            setText(await file.text());
            setStatus(`Loaded ${file.name}. Choose Import to apply it.`);
        } catch {
            setStatus("Could not read that file.");
        }
    };

    const apply = (): void => {
        const requireLogout = (): boolean => {
            if (stateMachine.getState() === GameState.LOGIN_SCREEN) return true;
            setStatus("Log out to import settings.");
            return false;
        };
        if (!requireLogout()) return;
        if (!window.confirm(
            "Import these settings? Values in the file replace matching local settings; " +
            "other local settings are kept. The client will reload after import.",
        )) return;
        if (!requireLogout()) return;
        try {
            const result = importSettings(configManager, text, window.localStorage);
            setStatus(
                `Imported ${result.applied} settings` +
                (result.skipped > 0 ? `; skipped ${result.skipped} local-only or secret entries.` : ".") +
                " Reloading to load the imported plugin data.",
            );
            // Some plugins parse their data once in their constructor (Inventory Setups, Loot
            // Tracker, tile packs, Menu Entry Swapper); a reload before they can save avoids
            // the imported values being replaced by a stale in-memory copy.
            (onImported ?? (() => window.location.reload()))();
        } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
        }
    };

    return (
        <div className="rl-plugin-config">
            <div className="rl-plugin-config-header">
                <button
                    type="button"
                    className="rl-plugin-config-back"
                    onClick={onBack}
                    aria-label="Back to plugins"
                    title="Back"
                >
                    <svg viewBox="0 0 12 20" aria-hidden="true">
                        <path d="M8.4 3.1 3.9 10l4.5 6.9" />
                    </svg>
                </button>
                <span className="rl-plugin-config-title">Settings transfer</span>
            </div>
            <div className="rl-sidebar-scrollable rl-plugin-config-body">
                <div className="rl-settings-transfer">
                    <p className="rl-sidebar-panel-copy">
                        Move plugin and client settings to another browser origin or device.
                        The file includes display and quality settings, and may include personal
                        plugin text such as notes. Treat it like a settings backup.
                    </p>
                    {!canImport && <p className="rl-sidebar-panel-copy">Log out to import settings.</p>}
                    <div className="rl-settings-transfer-actions">
                        <button type="button" className="rl-sidebar-text-button" onClick={prepare}>
                            Prepare export
                        </button>
                        <button type="button" className="rl-sidebar-text-button" onClick={() => void copy()}>
                            Copy
                        </button>
                        <button type="button" className="rl-sidebar-text-button" onClick={download}>
                            Download
                        </button>
                        <button
                            type="button"
                            className="rl-sidebar-text-button"
                            onClick={() => fileInput.current?.click()}
                        >
                            Load file
                        </button>
                        <button
                            type="button"
                            className="rl-sidebar-text-button"
                            onClick={apply}
                            disabled={!text || !canImport}
                        >
                            Import
                        </button>
                    </div>
                    <input
                        ref={fileInput}
                        type="file"
                        accept="application/json,.json,text/plain"
                        hidden
                        onChange={(event) => {
                            void load(event.target.files?.[0]);
                            event.target.value = "";
                        }}
                    />
                    <textarea
                        className="rl-settings-transfer-text"
                        aria-label="Settings JSON"
                        spellCheck={false}
                        placeholder="Prepare an export, or load/paste a settings file here."
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                    />
                    {status ? <p className="rl-settings-transfer-status" role="status">{status}</p> : null}
                </div>
            </div>
        </div>
    );
}

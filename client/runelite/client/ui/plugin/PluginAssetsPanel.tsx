import { useEffect, useRef, useState } from "react";
import { openClientUrl } from "../../../../common/openUrl";
import type { PluginAssetOffer } from "../../../../common/plugins/PluginAssets";
import { pluginAssetStore, type ResolvedPluginAssets, type PluginAssetProgress } from "../../../../game/plugins/assets/PluginAssetStore";

const size = (bytes: number): string => (bytes / 1048576).toFixed(1) + " MiB";

/** Downloading plugin data always starts with an explicit player action. */
export function PluginAssetsPanel({
    pluginId, offer, appliesLive = false, onDownloaded, onRemoved,
}: {
    pluginId: string;
    offer?: PluginAssetOffer;
    appliesLive?: boolean;
    onDownloaded?: () => Promise<void>;
    onRemoved?: () => Promise<void>;
}): JSX.Element {
    const [assets, setAssets] = useState<ResolvedPluginAssets>();
    const [installed, setInstalled] = useState(false);
    const [downloaded, setDownloaded] = useState(false);
    const [checking, setChecking] = useState(true);
    const [progress, setProgress] = useState<PluginAssetProgress>();
    const fileInput = useRef<HTMLInputElement>(null);
    const checkRevision = useRef(0);
    const downloadUrl = offer?.archive.downloadUrl;
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [error, setError] = useState("");
    const running = useRef<AbortController | undefined>(undefined);
    useEffect(() => {
        const controller = new AbortController();
        let active = true;
        const revision = ++checkRevision.current;
        setAssets(undefined); setInstalled(false); setDownloaded(false); setProgress(undefined); setError(""); setChecking(true);
        void (async () => {
            try {
                const current = await pluginAssetStore.current(pluginId);
                if (active && revision === checkRevision.current) {
                    setAssets(current);
                    setDownloaded(!!current);
                    setInstalled(!!current && current.sha256 === offer?.manifestSha256);
                }
            } catch (e) { if (active && revision === checkRevision.current && !controller.signal.aborted) setError(String(e instanceof Error ? e.message : e)); }
            finally { if (active && revision === checkRevision.current) setChecking(false); }
        })();
        return () => { active = false; controller.abort(); running.current?.abort(); };
    }, [pluginId, offer?.manifestSha256]);
    const importZip = async (file: File): Promise<void> => {
        if (!offer || running.current || removing) return;
        const controller = new AbortController();
        running.current = controller;
        setBusy(true); setError(""); setProgress(undefined);
        try {
            const pack = await pluginAssetStore.importZip(offer, file, controller.signal, setProgress);
            // A successful commit owns this installation even if cancel arrived during the marker write.
            checkRevision.current++;
            setChecking(false);
            setAssets(pack); setInstalled(true); setDownloaded(true);
            await onDownloaded?.();
        } catch (e) {
            if (!controller.signal.aborted) setError(String(e instanceof Error ? e.message : e));
        } finally {
            if (running.current === controller) {
                running.current = undefined;
                setBusy(false);
            }
        }
    };
    const remove = async (): Promise<void> => {
        if (removing || running.current) return;
        setRemoving(true);
        setError("");
        try {
            await pluginAssetStore.remove(pluginId);
            setInstalled(false);
            setDownloaded(false);
            setProgress(undefined);
            await onRemoved?.();
        }
        catch (e) { setError(String(e instanceof Error ? e.message : e)); }
        finally { setRemoving(false); }
    };
    return <section className="rl-plugin-assets" aria-label="Plugin assets">
        <div>{assets?.manifest.label ?? "Plugin assets"}</div>
        {!checking && <p>{installed ? (appliesLive ? "Assets are available to the plugin." : "Reload the client to apply.") : downloadUrl
            ? "Download the cache ZIP, then click Import cache to select it."
            : "If you have a compatible cache ZIP, click Import cache to select it."}</p>}
        {busy && progress && <><progress aria-label="Cache import progress" value={progress.received} max={progress.total} />
            <p>{size(progress.received)} / {size(progress.total)}</p></>}
        <div className="rl-plugin-assets-actions">
            <button type="button" className="rl-sidebar-text-button" disabled={!downloadUrl || busy || removing}
                title={!downloadUrl ? "The server has not configured a cache download." : undefined}
                onClick={() => { if (downloadUrl) openClientUrl(downloadUrl); }}>Download cache</button>
            <input ref={fileInput} type="file" accept=".zip,application/zip" hidden aria-label="Cache ZIP file"
                onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void importZip(file);
                }} />
            <button type="button" className="rl-sidebar-text-button" disabled={!offer || busy || removing}
                onClick={() => fileInput.current?.click()}>{busy ? "Importing cache…" : "Import cache"}</button>
            {busy && <button type="button" className="rl-sidebar-text-button" onClick={() => running.current?.abort()}>Cancel</button>}
            {downloaded && <button type="button" className="rl-sidebar-text-button" disabled={removing || busy}
                onClick={() => void remove()}>{removing ? "Removing…" : "Uninstall Cache"}</button>}
        </div>
        {error && <p role="alert">{error}</p>}
    </section>;
}

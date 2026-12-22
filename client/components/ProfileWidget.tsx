import { useEffect, useState } from "react";
import type { FrameRecorder, Trace } from "../common/debug/FrameRecorder";
import "./ProfileWidget.css";

async function makeFile(trace: Trace) {
    const name = (trace.tsps.crashed ? "tsps-crash-" : "tsps-") + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
    const json = new Blob([JSON.stringify(trace)], { type: "application/json" });
    if (typeof CompressionStream !== "undefined") {
        try {
            const stream = json.stream().pipeThrough(new CompressionStream("gzip"));
            return new File([await new Response(stream).blob()], name + ".gz", { type: "application/gzip" });
        } catch { /* Older browsers can still save the JSON. */ }
    }
    return new File([json], name, { type: json.type });
}

function download(file: File) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export function ProfileWidget({ recorder }: { recorder: FrameRecorder }) {
    const [expanded, expand] = useState(false);
    const [samples, update] = useState<number[]>([]);
    const [file, prepare] = useState<File>();
    const [busy, setBusy] = useState(false);
    const [error, report] = useState("");
    useEffect(() => {
        const timer = setInterval(() => update(recorder.recent()), 500);
        return () => clearInterval(timer);
    }, [recorder]);

    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    const incident = recorder.incident;
    const crashed = recorder.crashed;
    async function save(trace?: () => Trace, done?: () => void) {
        setBusy(true);
        recorder.saving = true;
        report("");
        try {
            const data = trace?.() ?? recorder.snapshot();
            if (!data.traceEvents.length) {
                report("Waiting for frames");
                return;
            }
            prepare(await makeFile(data));
            (done ?? (() => { if (trace) recorder.incident = undefined; }))();
        } catch {
            report("Could not prepare recording. Try again.");
        } finally {
            recorder.saving = false;
            recorder.interrupt();
            setBusy(false);
        }
    }

    return <aside className="profile-widget" aria-label="Frame recorder"
        onPointerDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
        <button className="profile-meter" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <span className="profile-light" />
            {avg ? Math.round(1000 / avg) : "–"} FPS
            <svg width="60" height="24" aria-hidden="true">
                <polyline fill="none" stroke="currentColor" strokeWidth="1.5"
                    points={samples.map((n, i) => (60 - samples.length + i) + "," + Math.max(1, 23 - n / 5)).join(" ")} />
            </svg>
            {crashed ? "Crash kept" : incident ? "Spike saved" : recorder.triggered ? "Capturing…" : expanded ? "−" : "+"}
        </button>
        {expanded && <div className="profile-controls">
            {file ? <>
                <small>{Math.ceil(file.size / 1024)} KB · {file.name.endsWith(".gz") ? "Gzip" : "JSON"}</small>
                {navigator.canShare?.({ files: [file] }) &&
                    <button onClick={async () => {
                        try { await navigator.share({ files: [file] }); }
                        catch { report("Sharing cancelled. You can still download."); }
                    }}>Share recording</button>}
                <button onClick={() => download(file)}>Download</button>
                <button onClick={() => { prepare(undefined); report(""); }}>Done</button>
            </> : <>
                <small>{avg ? avg.toFixed(1) + " ms average" : "Waiting for frames"} · Includes game location</small>
                {crashed && <>
                    <small>The last visit ended without closing{crashed.hidden ? ", in the background" : ""}.
                        Kept up to {new Date(crashed.savedAt).toLocaleTimeString()}</small>
                    <button disabled={busy} onClick={() => save(crashed.trace, () => { recorder.crashed = undefined; })}>
                        Save before the crash</button>
                    <button disabled={busy} onClick={() => { recorder.crashed = undefined; update(recorder.recent()); }}>
                        Discard</button>
                </>}
                {incident && <button disabled={busy} onClick={() => save(incident)}>Save spike</button>}
                <button disabled={busy} onClick={() => save()}>{busy ? "Preparing…" : "Save last 30 seconds"}</button>
                <label><input type="checkbox" checked={recorder.auto} onChange={e => {
                    recorder.auto = e.target.checked;
                    update(recorder.recent());
                }} /> Auto-capture spikes</label>
            </>}
            {error && <small role="alert">{error}</small>}
        </div>}
    </aside>;
}

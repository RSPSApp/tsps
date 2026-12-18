import { subscribeProtocolNotice, type ProtocolNotice } from "../network/serverConnection/protocolCompatibility";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { registerSerializer } from "threads";
import WebFont from "webfontloader";

import {
    getSessionLoginFlags,
    sendHandshake,
    setAutoSendHandshake,
    subscribeHandshake,
    subscribeLoginResponse,
} from "../network/ServerConnection";
import { pruneCacheStorage, resolveCacheKey } from "../rs/cache/CacheFiles";
import { IndexType } from "../rs/cache/IndexType";
import {
    getCacheManifestEntry,
    isCacheManifestComplete,
    removeCacheManifestEntry,
    writeCacheManifestEntry,
} from "../common/utils/CacheManifest";
import {
    checkMobile,
    isDebugMode,
    isIos,
    isStandaloneDisplayMode,
    isTouchDevice,
    getAppSafeAreaInsets,
} from "../common/utils/DeviceUtil";
import { DiagnosticsDebugOverlay } from "../components/DiagnosticsDebugOverlay";
import { getPerformancePolicy } from "./performance/PerformancePolicy";
import {
    describeStorageShortfall,
    ensurePersistentStorage,
    getStorageBudget,
    hasEnoughStorage,
} from "../common/utils/StorageUtil";
import { fetchCacheList, loadCacheFilesAuto } from "./Caches";
import { GameContainer } from "./GameContainer";
import { pickRendererType } from "./GameRenderers";
import { OsrsClient } from "./OsrsClient";
import { diagEnv, diagFlush, diagMark, diagPhase } from "./diagnostics/mobileDiagnostics";
import { GameState } from "./login/GameState";
import {
    getClientPreference,
    setClientPreference,
} from "./preferences/ClientPreferences";
import { useSafariLandscapeLock } from "./useSafariLandscapeLock";
import { useViewportCssVars } from "./useViewportCssVars";
import { renderDataLoaderSerializer } from "./worker/RenderDataLoader";
import { RenderDataWorkerPool } from "./worker/RenderDataWorkerPool";

// A tool page, loaded only when the URL asks for it (?cache=1), so the game bundle is untouched.
const CacheEditor = lazy(() => import("../custom/cache-editor/CacheEditor").then((module) => ({ default: module.CacheEditor })));

registerSerializer(renderDataLoaderSerializer);

WebFont.load({
    custom: {
        families: ["OSRS Bold", "OSRS Small"],
    },
});

const cachesPromise = fetchCacheList();

// --- HMR-aware nonce to force worker pool re-creation on Fast Refresh ---
declare const module: any;

type LoginUnsubscriber = () => void;
function readWorkerPoolNonce(): number {
    if (typeof window === "undefined") return 0;
    const value = window.__rsWorkerPoolNonce;
    return typeof value === "number" && Number.isFinite(value) ? value | 0 : 0;
}

function incrementWorkerPoolNonce(): void {
    if (typeof window === "undefined") return;
    const current = readWorkerPoolNonce();
    window.__rsWorkerPoolNonce = (current + 1) | 0;
}

function hasCacheStorage(): boolean {
    return typeof globalThis.caches !== "undefined";
}

// Initialize and capture a stable nonce for this module evaluation
if (typeof window !== "undefined" && window.__rsWorkerPoolNonce === undefined) {
    window.__rsWorkerPoolNonce = 0;
}
// On hot-reload, dispose the existing OsrsClient and increment the nonce
if (typeof module !== "undefined" && module.hot) {
    module.hot.dispose(() => {
        if (typeof window !== "undefined") {
            // Dispose existing OsrsClient to stop audio and free resources
            const existingClient = window.osrsClient;
            if (existingClient) {
                existingClient.dispose();
                window.osrsClient = undefined;
            }
            // Increment nonce so useMemo re-creates the worker pool
            incrementWorkerPoolNonce();
        }
    });
}

// Worker pool is created inside the component so we can tune thread count


/** How long the iOS install hint stays on the login screen before it leaves by itself. */
const IOS_INSTALL_HINT_MS = 15000;
const IOS_INSTALL_HINT_POLL_MS = 500;

function OsrsClientApp() {
    const [errorMessage, setErrorMessage] = useState<string>();
    const [protocolNotice, setProtocolNotice] = useState<ProtocolNotice>();
    useEffect(() => subscribeProtocolNotice(setProtocolNotice), []);
    const [osrsClient, setOsrsClient] = useState<OsrsClient>();
    const [storageWarnings, setStorageWarnings] = useState<string[]>([]);
    const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent>();
    const [showInstallPrompt, setShowInstallPrompt] = useState(false);
    const [showIosInstallHint, setShowIosInstallHint] = useState(false);
    const [graphicsLost, setGraphicsLost] = useState(false);
    const loginUnsubscribers = useMemo<Array<LoginUnsubscriber>>(() => [], []);
    useViewportCssVars();
    // Phones only (not iPad): CSS-rotate when portrait + try orientation.lock, unless the
    // Portrait Mode plugin is on, which lays the game out upright instead.
    const safariLandscapeLock = useSafariLandscapeLock(checkMobile());

    // A lost WebGL context is never rebuilt, so the canvas goes blank while the game keeps
    // running. Say what happened instead (#559: the GPU ran out of memory).
    useEffect(() => {
        const onContextLost = (event: Event) => {
            if (event.target instanceof HTMLCanvasElement) setGraphicsLost(true);
        };
        document.addEventListener("webglcontextlost", onContextLost, true);
        return () => document.removeEventListener("webglcontextlost", onContextLost, true);
    }, []);

    const addStorageWarning = useCallback((message: string) => {
        setStorageWarnings((prev) => {
            if (prev.includes(message)) {
                return prev;
            }
            return [...prev, message];
        });
    }, []);

    useEffect(() => {
        diagMark("app-mount", "OsrsClientApp mounted", {
            mobile: checkMobile(),
            ios: isIos,
            touch: isTouchDevice,
            standalone: isStandaloneDisplayMode(),
        }, "info");
    }, []);

    useEffect(() => {
        if (!(isTouchDevice || isIos)) return;

        const isStandalone = isStandaloneDisplayMode();

        if (
            isIos &&
            !isStandalone &&
            !getClientPreference("iosInstallHintDismissed")
        ) {
            setShowIosInstallHint(true);
        }

        const handleBeforeInstallPrompt = (event: Event) => {
            event.preventDefault();
            if (!isTouchDevice) return;
            if (getClientPreference("installPromptDismissed")) return;
            const promptEvent = event as BeforeInstallPromptEvent;
            setDeferredInstallPrompt(promptEvent);
            setShowInstallPrompt(true);
        };

        const handleAppInstalled = () => {
            setDeferredInstallPrompt(undefined);
            setShowInstallPrompt(false);
            setShowIosInstallHint(false);
            setClientPreference("installPromptDismissed", true);
            setClientPreference("iosInstallHintDismissed", true);
        };

        window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
        window.addEventListener("appinstalled", handleAppInstalled);

        return () => {
            window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
            window.removeEventListener("appinstalled", handleAppInstalled);
        };
    }, []);

    const handleInstallClick = useCallback(async () => {
        const promptEvent = deferredInstallPrompt;
        if (!promptEvent) return;
        try {
            promptEvent.prompt();
            await promptEvent.userChoice.catch(() => {});
        } finally {
            setDeferredInstallPrompt(undefined);
            setShowInstallPrompt(false);
            setClientPreference("installPromptDismissed", true);
        }
    }, [deferredInstallPrompt]);

    const dismissInstallPrompt = useCallback(() => {
        setShowInstallPrompt(false);
        setClientPreference("installPromptDismissed", true);
    }, []);

    const dismissIosHint = useCallback(() => {
        setShowIosInstallHint(false);
        setClientPreference("iosInstallHintDismissed", true);
    }, []);

    // The hint is for the login screen only and never needs an answer. It waits for the login
    // screen (a first visit downloads the cache first), leaves by itself after a while, and is
    // gone once the player is past that screen. Only its close button keeps it away for good.
    const [iosHintOnScreen, setIosHintOnScreen] = useState(false);
    useEffect(() => {
        if (!showIosInstallHint || !osrsClient) return;
        let shownFor = 0;
        const timer = window.setInterval(() => {
            const state = osrsClient.gameState;
            if (state === GameState.LOGIN_SCREEN) {
                shownFor += IOS_INSTALL_HINT_POLL_MS;
                setIosHintOnScreen(shownFor <= IOS_INSTALL_HINT_MS);
            } else if (state !== GameState.DOWNLOADING && state !== GameState.LOADING) {
                setIosHintOnScreen(false);
            }
            if (shownFor > IOS_INSTALL_HINT_MS || state >= GameState.LOADING_GAME) {
                window.clearInterval(timer);
                setIosHintOnScreen(false);
            }
        }, IOS_INSTALL_HINT_POLL_MS);
        return () => window.clearInterval(timer);
    }, [showIosInstallHint, osrsClient]);

    const dismissStorageWarnings = useCallback(() => {
        setStorageWarnings([]);
        // Avoid revealing a near-duplicate "add to home screen" banner underneath.
        setShowIosInstallHint(false);
        setClientPreference("iosInstallHintDismissed", true);
    }, []);

    // A normal scene spans up to four map squares, so desktop can build one
    // complete scene window in a single worker wave without taking every core.
    const workerPoolNonce = readWorkerPoolNonce();
    const workerCount = useMemo(() => {
        // The Performance preset decides the worker budget; handheld memory caps are already
        // folded into it. A 2-core PC therefore gets one worker on Low.
        return getPerformancePolicy().workerCount;
    }, []);

    const workerPool = useMemo(() => {
        void workerPoolNonce;
        return RenderDataWorkerPool.create(workerCount);
    }, [workerCount, workerPoolNonce]);

    useEffect(() => {
        return () => {
            // Terminate workers on unmount or when workerCount changes
            workerPool.terminate().catch(() => {});
        };
    }, [workerPool]);

    useEffect(() => {
        const abortController = new AbortController();
        let disposed = false;
        let clientToDispose: OsrsClient | undefined;
        let rendererCheckFrame: number | undefined;
        let rendererCheckTimer: ReturnType<typeof setTimeout> | undefined;

        const load = async () => {
            const appLoadPhase = diagPhase("client-app-load");
            try {
            const cacheListPhase = diagPhase("cache-list-wait");
            const cacheList = await cachesPromise;
            if (!cacheList) {
                cacheListPhase("missing");
                setErrorMessage("Failed to load cache list");
                throw new Error("No caches found");
            }
            cacheListPhase(`${cacheList.caches.length} worlds`);

            // No URL params supported: always use latest cache
            let cacheInfo = cacheList.latest;
            diagEnv({
                cache: `${cacheInfo.name} rev ${cacheInfo.revision}`,
                cacheSizeMb: typeof cacheInfo.size === "number" ? Math.round(cacheInfo.size / 1048576) : undefined,
            });

            const isStandalone = isStandaloneDisplayMode();
            const storagePhase = diagPhase("storage-check");
            const persisted = await ensurePersistentStorage();

            // On iOS PWA, storage is automatically persistent even if the API says otherwise
            const effectivelyPersistent = persisted === true || (isStandalone && isIos);

            if (!effectivelyPersistent) {
                if (persisted === false) {
                    console.warn(
                        "[storage] Browser denied persistent storage; cached RuneScape data may be evicted",
                    );
                    // Notification removed - user is likely on iOS PWA where storage is persistent anyway
                } else if (persisted === "unsupported") {
                    console.warn(
                        "[storage] Persistent storage API not available; browser may evict cached data",
                    );
                    // Skip on iOS Safari-in-tab: the dedicated home-screen hint already covers this.
                    if (!(isIos && !isStandalone)) {
                        addStorageWarning(
                            "Persistent storage not supported in this browser. Cached assets may be cleared. Install as PWA or use a modern browser.",
                        );
                    }
                }

                // iOS Safari (not installed): do not also push a storage banner about
                // Add to Home Screen — showIosInstallHint already shows that once.
            }

            const cacheSize = typeof cacheInfo.size === "number" ? cacheInfo.size : 0;
            const expectedBytes = Math.max(cacheSize, 256 * 1024 * 1024);
            const budget = await getStorageBudget();
            const enoughStorage = await hasEnoughStorage(expectedBytes);
            storagePhase(
                `persisted=${persisted}, enough=${enoughStorage}` +
                    (budget ? `, free=${Math.round(budget.available / 1048576)}MB` : ""),
            );
            if (!enoughStorage) {
                setErrorMessage(
                    `Not enough storage available to keep the RuneScape cache. ${describeStorageShortfall(
                        expectedBytes,
                        budget,
                    )}`,
                );
                return;
            }

            const manifestPhase = diagPhase("cache-manifest");
            await pruneCacheStorage([cacheInfo.name]);

            const manifestEntry = await getCacheManifestEntry(cacheInfo.name);
            let cacheInvalidated = false;
            if (manifestEntry) {
                const complete = await isCacheManifestComplete(manifestEntry);
                if (!complete) {
                    cacheInvalidated = true;
                    await removeCacheManifestEntry(cacheInfo.name);
                    if (!new URLSearchParams(window.location.search).has("edit")) {
                        addStorageWarning(
                            "Cached RuneScape data was cleared by the browser; assets will be re-downloaded.",
                        );
                    }
                }
            }
            manifestPhase(manifestEntry ? (cacheInvalidated ? "invalidated" : "complete") : "none");

            if (cacheInvalidated && hasCacheStorage()) {
                try {
                    await globalThis.caches.delete(resolveCacheKey(cacheInfo.name));
                } catch {}
            }

            // ========== Create OsrsClient BEFORE cache download ==========
            // This allows the LoginRenderer to display download progress via the state machine
            const rendererType = await pickRendererType();
            if (!rendererType) {
                setErrorMessage("No renderers available");
                return;
            }
            console.log(`[renderer] using ${rendererType}`);
            diagEnv({ renderer: rendererType });

            // Create OsrsClient without cache - starts in DOWNLOADING state
            const createPhase = diagPhase("client-create");
            const client = new OsrsClient(
                workerPool,
                cacheList,
                rendererType,
                // No cache yet - will be initialized after download
            );
            createPhase(`${rendererType}, ${workerCount} workers`);
            clientToDispose = client;
            if (new URLSearchParams(window.location.search).get("cache") === "1") client.loginState.titleMusicDisabled = true;
            const preparePhase = diagPhase("login-screen-prepare");
            void client.prepareLoginScreen()
                .then(() => preparePhase("ready"))
                .catch((error) => {
                    preparePhase("failed");
                    diagMark("login-screen-prepare", error instanceof Error ? error.message : String(error), {}, "warn");
                });

            // Set OsrsClient immediately so GameContainer can render the login overlay
            setOsrsClient(client);
            window.osrsClient = client;

            // ========== Download cache with progress routed through OsrsClient ==========
            // Load all cache files during DOWNLOADING phase
            // Extra indices needed for full functionality
            const extraIndexIds = [
                IndexType.DAT2.interfaces,
                IndexType.DAT2.fonts,
                IndexType.DAT2.clientScript,
                IndexType.DAT2.musicTracks,
                IndexType.DAT2.musicSamples,
                IndexType.DAT2.musicPatches,
            ];

            // Sparse (on-demand) loading when supported; legacy full download otherwise.
            let lastProgressLabel = "\0";
            let lastProgressBucket = -1;
            const cache = await loadCacheFilesAuto(
                cacheInfo,
                abortController.signal,
                (progress) => {
                    // Route download progress through OsrsClient to LoginState
                    client.setDownloadProgress(progress.current, progress.total, progress.label);
                    const bucket = Math.floor((progress.current / Math.max(1, progress.total)) * 4);
                    if ((progress.label ?? "") !== lastProgressLabel || bucket !== lastProgressBucket) {
                        lastProgressLabel = progress.label ?? "";
                        lastProgressBucket = bucket;
                        diagMark("cache-progress", progress.label, {
                            current: progress.current,
                            total: progress.total,
                            percent: Math.round((progress.current / Math.max(1, progress.total)) * 100),
                        }, "info");
                    }
                },
                extraIndexIds,
            );

            // ========== Ensure renderer is ready before loading ==========
            // Wait for React to render GameContainer/Canvas and for renderer to initialize
            // This is needed because if cache is already cached, loadCacheFiles returns instantly
            // and we'd call initCache before the render loop is running
            const readyPhase = diagPhase("renderer-ready-wait");
            await new Promise<void>((resolve) => {
                const checkRenderer = () => {
                    if (disposed) {
                        resolve();
                        return;
                    }
                    if (client.renderer?.running) {
                        resolve();
                    } else {
                        rendererCheckFrame = requestAnimationFrame(checkRenderer);
                    }
                };
                // Give React time to render (state updates are async)
                rendererCheckTimer = setTimeout(checkRenderer, 100);
            });
            readyPhase(client.renderer?.running ? "running" : "disposed");

            if (disposed) return;

            // ========== Initialize cache and finalize OsrsClient ==========
            const initPhase = diagPhase("client-init");
            client.initCache(cache);
            client.init();
            client.clientPlugins.clientReady(abortController.signal);
            initPhase("cache init + client init + plugins ready");

            // ========== Login Screen Flow ==========
            setAutoSendHandshake(false);

            const unsubLogin = subscribeLoginResponse((response) => {
                if (response.success) {
                    diagMark("login", "login accepted", { displayName: response.displayName }, "info");
                    diagMark("login-response", "login response accepted", { displayName: response.displayName }, "info");
                    diagFlush();
                    console.log("[OsrsClientApp] Login successful");
                    client.onLoginAccepted(response.loginToken, response.displayName, getSessionLoginFlags());
                    const username =
                        client.loginState?.username || response.displayName || "Player";
                    const handshake = () => sendHandshake(username);
                    if (!client.clientPlugins.beforeLoginHandshake(handshake)) handshake();
                } else {
                    diagMark("login", `login failed: ${response.errorCode ?? response.error ?? "unknown"}`, {
                        errorCode: response.errorCode,
                        error: response.error,
                    }, "warn");
                    console.log(
                        "[OsrsClientApp] Login failed:",
                        response.errorCode,
                        response.error,
                    );
                    if (response.errorCode !== undefined) {
                        client.handleLoginError(response.errorCode);
                    } else {
                        client.onLoginFailed(response.error || "Login failed");
                    }
                }
            });

            const unsubHandshake = subscribeHandshake((info) => {
                diagMark("login", "handshake received", { name: info.name }, "info");
                diagMark("handshake-received", "handshake received", { name: info.name }, "info");
                diagFlush();
                console.log("[OsrsClientApp] Handshake received, player logged in:", info.name);
                client.onLoginSuccess();
            });
            loginUnsubscribers.push(unsubLogin, unsubHandshake);

            const manifestWritePhase = diagPhase("cache-manifest-write");
            try {
                const fileNames = cache.files.getFileNames();
                await writeCacheManifestEntry({
                    cacheName: cacheInfo.name,
                    files: fileNames,
                    updatedAt: new Date().toISOString(),
                    size: cacheInfo.size,
                    revision: cacheInfo.revision,
                });
                manifestWritePhase(`${fileNames.length} files`);
            } catch {
                manifestWritePhase("failed");
            }
            appLoadPhase("ready");
            diagFlush();
            } catch (error) {
                appLoadPhase("failed");
                diagMark(
                    "startup-error",
                    error instanceof Error ? error.message : String(error),
                    { stack: error instanceof Error ? error.stack?.slice(0, 4000) : undefined },
                    "error",
                );
                diagFlush();
                throw error;
            }
        };

        // Attempt to load regardless of platform; rely on feature detection
        // to determine available renderers at runtime.
        load().catch((err) => {
            if (disposed) return;
            console.error(err);
            try {
                const msg = err && typeof err.message === "string" ? err.message : String(err);
                setErrorMessage(msg || "Failed to initialize");
            } catch {
                setErrorMessage("Failed to initialize");
            }
        });

        return () => {
            disposed = true;
            if (rendererCheckTimer !== undefined) clearTimeout(rendererCheckTimer);
            if (rendererCheckFrame !== undefined) cancelAnimationFrame(rendererCheckFrame);
            while (loginUnsubscribers.length > 0) {
                const unsub = loginUnsubscribers.pop();
                if (!unsub) continue;
                try {
                    unsub();
                } catch {}
            }
            abortController.abort();
            clientToDispose?.dispose();
            if (window.osrsClient === clientToDispose) window.osrsClient = undefined;
        };
    }, [addStorageWarning, loginUnsubscribers, workerPool]);

    let content: JSX.Element | undefined;

    if (errorMessage) {
        content = <div className="center-container max-height content-text">{errorMessage}</div>;
    } else if (osrsClient) {
        // Show GameContainer - LoginRenderer handles all loading states (DOWNLOADING and LOADING)
        content = <GameContainer osrsClient={osrsClient} protocolNotice={protocolNotice} />;
    } else {
        // Brief loading state before OsrsClient is created (checking storage, opening caches, etc.)
        content = (
            <div
                style={{
                    position: "fixed",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    background: "black",
                }}
            />
        );
    }

    let bannerContent: JSX.Element | undefined;
    if (graphicsLost) {
        bannerContent = (
            <div
                style={{
                    background: "#2a0f12",
                    color: "#fff3f3",
                    padding: "18px 24px",
                    fontSize: "0.95rem",
                    lineHeight: 1.5,
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                }}
            >
                <span style={{ flex: 1 }}>
                    The game's graphics stopped: the browser lost its WebGL context, usually because
                    the GPU ran out of memory. Reload the page to continue.
                </span>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    style={{
                        flex: "0 0 auto",
                        background: "#4a43ff",
                        color: "#ffffff",
                        border: "none",
                        padding: "12px 18px",
                        borderRadius: 10,
                        fontWeight: 600,
                    }}
                >
                    Reload
                </button>
            </div>
        );
    } else if (showInstallPrompt) {
        bannerContent = (
            <div
                style={{
                    background: "#0f0d25",
                    color: "#ffffff",
                    padding: "20px 24px",
                    fontSize: "0.95rem",
                    lineHeight: 1.4,
                }}
            >
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Install OSRS Client</div>
                <div style={{ marginBottom: 14 }}>
                    Add the app for faster launches and offline-ready assets.
                </div>
                <div style={{ display: "flex", gap: 12 }}>
                    <button
                        type="button"
                        onClick={handleInstallClick}
                        style={{
                            flex: 1,
                            background: "#4a43ff",
                            color: "#ffffff",
                            border: "none",
                            padding: "12px 18px",
                            borderRadius: 10,
                            fontWeight: 600,
                        }}
                    >
                        Install
                    </button>
                    <button
                        type="button"
                        onClick={dismissInstallPrompt}
                        style={{
                            flex: "0 0 auto",
                            background: "rgba(255,255,255,0.1)",
                            color: "#f8f9ff",
                            border: "none",
                            padding: "12px 18px",
                            borderRadius: 10,
                        }}
                    >
                        Maybe later
                    </button>
                </div>
            </div>
        );
    } else if (storageWarnings.length > 0) {
        bannerContent = (
            <div
                style={{
                    background: "#150f2e",
                    color: "#f2f2ff",
                    padding: "18px 24px",
                    fontSize: "0.92rem",
                    lineHeight: 1.5,
                    position: "relative",
                }}
            >
                <button
                    type="button"
                    aria-label="Close"
                    onClick={dismissStorageWarnings}
                    style={{
                        position: "absolute",
                        top: 10,
                        right: 12,
                        background: "transparent",
                        border: "none",
                        color: "#f2f2ff",
                        fontSize: "1.25rem",
                        lineHeight: 1,
                        padding: "4px 8px",
                        cursor: "pointer",
                    }}
                >
                    ×
                </button>
                {storageWarnings.map((msg, idx) => (
                    <p key={idx} style={{ margin: idx === 0 ? "0 28px 0 0" : "8px 28px 0 0" }}>
                        {msg}
                    </p>
                ))}
            </div>
        );
    }

    // The iOS "Add to Home Screen" hint: a small toast at the foot of the login screen, between
    // the server and music buttons. It was a full-width bar across the top, which on a phone in
    // landscape hid the logo and, once logged in, the chat buttons and the top of the minimap,
    // until the player found its close button.
    const iosInstallToast = showIosInstallHint && iosHintOnScreen && !bannerContent ? (
        <div
            role="status"
            style={{
                position: "absolute",
                left: "50%",
                // The app's own bottom edge: a portrait iPhone draws the app turned a quarter.
                bottom: 8 + getAppSafeAreaInsets().bottom,
                transform: "translateX(-50%)",
                zIndex: 1000,
                boxSizing: "border-box",
                width: "max-content",
                maxWidth: "min(340px, 60%)",
                background: "rgba(15, 13, 37, 0.92)",
                color: "#f8f9ff",
                padding: "6px 34px 6px 12px",
                borderRadius: 8,
                fontSize: "0.78rem",
                lineHeight: 1.35,
                boxShadow: "0 4px 14px rgba(0,0,0,0.45)",
            }}
        >
            Install: tap the share icon, then <strong>Add to Home Screen</strong>.
            <button
                type="button"
                aria-label="Close"
                onClick={dismissIosHint}
                style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    bottom: 0,
                    width: 34,
                    background: "transparent",
                    border: "none",
                    color: "#f8f9ff",
                    fontSize: "1.1rem",
                    lineHeight: 1,
                    padding: 0,
                    cursor: "pointer",
                }}
            >
                ×
            </button>
        </div>
    ) : null;

    const bannerWrapper = bannerContent ? (
        <div
            style={{
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                zIndex: 1000,
                pointerEvents: "auto",
                boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
            }}
        >
            {bannerContent}
        </div>
    ) : null;

    const appClassName = [
        "App",
        "max-height",
        safariLandscapeLock.enabled ? "ios-safari-force-landscape" : "",
        safariLandscapeLock.enabled && safariLandscapeLock.rotated
            ? "ios-safari-force-landscape-rotated"
            : "",
    ]
        .filter((name) => name.length > 0)
        .join(" ");

    // The editor is an overlay, not a replacement: the client only finishes loading its cache once
    // GameContainer has rendered, so hiding the game behind an early return leaves every preview
    // waiting for loaders that never arrive.
    const searchParams = new URLSearchParams(window.location.search);
    const cacheEditor = searchParams.get("cache") === "1";
    const showDiagnosticsUi = isDebugMode || searchParams.has("diagnostics");

    return (
        <div className={appClassName}>
            {bannerWrapper}
            {iosInstallToast}
            {content}
            {cacheEditor ? (
                <Suspense fallback={null}>
                    <CacheEditor client={osrsClient} />
                </Suspense>
            ) : null}
            {showDiagnosticsUi ? <DiagnosticsDebugOverlay /> : null}
        </div>
    );
}

interface BeforeInstallPromptEvent extends Event {
    prompt: () => void;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export default OsrsClientApp;

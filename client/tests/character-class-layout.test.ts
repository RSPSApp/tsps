import assert from "node:assert/strict";
import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";
import { loadGameframePaneRedirect } from "../game/widgets/gameframePanes";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { IndexType } from "../rs/cache/IndexType";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { BitmapFont } from "../rs/font/BitmapFont";
import { VarManager } from "../rs/config/vartype/VarManager";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { SpriteLoader } from "../rs/sprite/SpriteLoader";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { WidgetManager } from "../widgets/WidgetManager";
import { wrapTextToWidth } from "../widgets/components/TextRenderer";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";

const Layout = require("../../server/plugins/accounts/classes/Layout.CharacterClasses");
const { C, GROUP_ID, MAIN_MODAL_UID, MAIN_MODAL_EXPANSION, definition, groups, rows, adventurer, uid } = Layout;
const TUTORIAL_EXPERIENCE_INTERFACE = 929;

const info = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(info, loadCache(info).files);
const loaders = getCacheLoaderFactory(info, cache);
const scripts = new ClientScriptLoader({ getCacheSystem: () => cache });
const webFont = BitmapFont.tryLoad(cache, 494)!;
const nativeFont = BitmapFont.tryLoad(cache, 497)!;
setCustomInterface(definition);

const sprites = cache.getIndex(IndexType.DAT2.sprites);
const itemTypes = loaders.getObjTypeLoader();
const icons = new Set<string>();
for (const row of rows) {
    const { name, icon } = row.entry;
    const [kind, id] = Object.entries(icon)[0];
    const key = `${kind}:${id}`;
    assert.ok(!icons.has(key), `${name} has its own icon`);
    icons.add(key);
    if (kind === "itemId") {
        const item = itemTypes.load(id as number);
        assert.ok(item.name && item.model, `${name} item art is in the cache`);
    } else {
        assert.ok(SpriteLoader.loadIntoIndexedSprite(sprites, id as number), `${name} sprite is in the cache`);
    }
    for (const fileId of [row.row + 4, row.detailIcon]) {
        const widget = definition.widgets.find((entry: { fileId: number }) => entry.fileId === fileId);
        assert.equal(widget[kind], id);
    }
}

const [combat, skiller] = groups;
assert.equal(adventurer.entry.id, "adventurer");
assert.ok(nativeFont.measure(adventurer.entry.summary) <= 479);

for (const { entry } of rows) {
    for (const details of [entry.experience, entry.gameplay]) {
        const text = [entry.name, ...details].join("<br>");
        assert.ok(wrapTextToWidth(text, 479, nativeFont.measure.bind(nativeFont)).length <= 5, entry.name);
    }
}

function assertDetailsFit(widget: { width?: number; height?: number; lineHeight?: number }, details: "experience" | "gameplay") {
    for (const { entry } of rows) {
        const text = entry[details].join("<br>");
        const lines = wrapTextToWidth(text, widget.width!, webFont.measure.bind(webFont));
        assert.ok(lines.length * widget.lineHeight! <= widget.height!, `${entry.name} ${details} fits`);
    }
}

function gameframe(root: number, displayMode: number, redirectEnum: number) {
    const vars = new VarManager(loaders.getVarBitTypeLoader());
    vars.setVarbit(4606, displayMode);
    const manager = new WidgetManager(cache);
    const canvas = { width: 765, height: 503 };
    const camera = {
        viewportWidth: canvas.width, viewportHeight: canvas.height,
        computeViewportMetricsForSize: (viewportWidth: number, viewportHeight: number) => ({ viewportWidth, viewportHeight }),
    };
    (manager as any).osrsClient = { camera, renderer: { canvas } };
    const vm = new Cs2Vm({
        widgetManager: manager, varManager: vars, windowMode: displayMode === 0 ? 1 : 2,
        canvasWidth: canvas.width, canvasHeight: canvas.height,
        loadScript: (id: number) => scripts.load(id), enumTypeLoader: loaders.getEnumTypeLoader(),
        setViewportFovValues() {}, setViewportZoomRange() {}, setViewportClampFov() {},
    } as any);
    manager.resize(canvas.width, canvas.height);
    manager.setRootInterface(root);
    const redirect = loadGameframePaneRedirect(loaders.getEnumTypeLoader(), root);
    const paneChild = redirect?.get(MAIN_MODAL_UID & 0xffff) ?? (MAIN_MODAL_UID & 0xffff);
    const paneUid = (root << 16) | paneChild;
    const top = manager.getGroupRoot(root)!;
    assert.ok(top);

    function widget(widgetUid: number) {
        const node = manager.getWidgetByUid(widgetUid)!;
        assert.ok(node, `widget ${widgetUid} is mounted`);
        manager.ensureLayout(node);
        return node;
    }

    function resize(width: number, height: number) {
        Object.assign(canvas, { width, height });
        Object.assign(camera, { viewportWidth: width, viewportHeight: height });
        vm.context.canvasWidth = width;
        vm.context.canvasHeight = height;
        manager.resize(width, height);
        vm.execute(scripts.load(909)!, [top.uid, redirectEnum]); // The cache's gameframe resize procedure.
    }

    vm.execute(scripts.load(MAIN_MODAL_EXPANSION.scriptId)!, MAIN_MODAL_EXPANSION.args);
    manager.openSubInterface(paneUid, GROUP_ID);
    assert.equal(manager.interfaceParents.get(paneUid)?.group, GROUP_ID);
    vm.execute(scripts.load(MAIN_MODAL_EXPANSION.scriptId)!, MAIN_MODAL_EXPANSION.args);
    const runtime = new CustomInterfaceRuntime({
        widgetManager: manager,
        getCacheSystem: () => cache,
        runWidgetScopedClientScript: (_uid, scriptId, args) => vm.execute(scripts.load(scriptId)!, args as number[]),
        fetchContent: async () => ({}),
    });
    const skillerView = widget(uid(skiller.view));
    assert.equal(runtime.onInterfaceOpened(GROUP_ID), true);

    function dimensions() {
        const pane = widget(paneUid);
        const panel = widget(uid(C.PANEL));
        const description = widget(uid(C.DESCRIPTION));
        const experience = widget(uid(C.EXPERIENCE));
        const perks = widget(uid(C.PERKS));
        const confirm = widget(uid(C.CONFIRM));
        const confirmClick = widget(Layout.confirmButton);
        const vanillaRow = widget(uid(adventurer.row));
        manager.ensureLayout(skillerView);
        runtime.tick();
        assert.equal(panel.width, 494);
        assert.equal(pane.width, 512);
        assert.ok(panel.y >= 0 && panel.y + panel.height <= pane.height);
        assert.ok(webFont.measure(adventurer.entry.summary) <= description.width!);
        assert.ok(vanillaRow.y + vanillaRow.height < confirm.y);
        assert.equal(widget(adventurer.button).height, vanillaRow.height);
        assertDetailsFit(experience, "experience");
        assertDetailsFit(perks, "gameplay");
        assert.ok(experience.y + experience.height <= perks.y);
        assert.ok(perks.y + perks.height < confirm.y);
        assert.equal(panel.height - (confirm.y + confirm.height), 19);
        assert.deepEqual([confirmClick.height, confirmClick.width], [confirm.height, confirm.width]);
        for (const group of groups) {
            const view = widget(uid(group.view));
            const first = widget(uid(group.rows[0].row));
            const last = widget(uid(group.rows.at(-1).row));
            const hitbox = widget(group.rows.at(-1).button);
            assert.ok(last.y + last.height <= (view.scrollHeight || view.height));
            assert.ok(view.y + view.height < vanillaRow.y);
            assert.equal(hitbox.height, last.height);
            assert.equal(view.height - first.height >= 0, true);
            for (const row of group.rows) {
                const label = widget(uid(row.label));
                assert.ok(webFont.measure(row.entry.name) <= label.width!, `${row.entry.name} fits its row`);
            }
        }
        return {
            paneHeight: pane.height, panelHeight: panel.height, perkHeight: perks.height, confirmY: confirm.y,
            rosterHeight: widget(uid(combat.view)).height, rowHeight: widget(uid(combat.rows[0].row)).height,
            skillerOverflow: skillerView.scrollHeight - skillerView.height,
        };
    }

    return {
        dimensions, resize,
        scrollToLastSkiller() {
            skillerView.scrollY = skillerView.scrollHeight - skillerView.height;
            runtime.tick();
            const last = widget(uid(skiller.rows.at(-1).row));
            const scrollbar = widget(uid(skiller.scrollbar));
            assert.equal(scrollbar.scrollBarTargetUid, skillerView.uid);
            assert.equal(scrollbar.height, skillerView.height);
            assert.ok(scrollbar.children.length >= 6, "the native scrollbar has its controls");
            assert.ok(last.y >= skillerView.scrollY);
            assert.ok(last.y + last.height <= skillerView.scrollY + skillerView.height);
        },
        close() {
            runtime.onInterfaceClosed(GROUP_ID);
            manager.closeSubInterface(paneUid);
            vm.execute(scripts.load(MAIN_MODAL_EXPANSION.scriptId)!, [-1, -1]);
            manager.openSubInterface(paneUid, TUTORIAL_EXPERIENCE_INTERFACE);
            resize(canvas.width, canvas.height);
            assert.equal(widget(paneUid).height, 334, "the next stock modal uses the normal height");
            manager.closeSubInterface(paneUid);
        },
    };
}

const fixed = gameframe(548, 0, 1129);
assert.equal(fixed.dimensions().panelHeight, 316);
fixed.scrollToLastSkiller();
fixed.close();

for (const [root, displayMode, redirectEnum] of [[164, 1, 1131], [161, 2, 1130]]) {
    const frame = gameframe(root, displayMode, redirectEnum);
    frame.resize(765, 503);
    const minimum = frame.dimensions();
    assert.ok(minimum.skillerOverflow > 0);
    frame.scrollToLastSkiller();
    frame.resize(1100, 800);
    const tall = frame.dimensions();
    assert.equal(tall.skillerOverflow, 0, "the tall picker shows the entire Skiller roster");
    assert.ok(tall.paneHeight > minimum.paneHeight);
    for (const part of ["panelHeight", "perkHeight", "confirmY", "rosterHeight", "rowHeight"] as const) {
        assert.ok(tall[part] > minimum[part], `${part} grows with gameframe ${root}`);
    }
    frame.resize(765, 503);
    assert.deepEqual(frame.dimensions(), minimum, `gameframe ${root} can shrink while the picker is open`);
    frame.close();
}

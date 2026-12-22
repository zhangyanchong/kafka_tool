import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ConsumerLagChart from '@/components/ConsumerLagChart.vue';
import { loadBackgroundLag, saveBackgroundLag, listLagGroups } from '@/api/connections';
import { useConnectionStore } from '@/stores/connection';
import { decodeLagLayout, lagColors, lagTargetKey, uniqueLagTargets } from '@/utils/lagMonitor';
import { currentTheme, renderTheme } from '@/theme';
const store = useConnectionStore();
const storageKey = 'kafka-tool.consumer-lag-layout.v1';
const newPanel = () => ({ id: crypto.randomUUID(), targets: [], interval: 10, range: 5, enabled: false });
const panels = ref([newPanel()]);
const now = ref(Date.now());
const savedPanels = ref([]);
const panelHistory = ref({});
const panelSteps = ref({});
const savingPanel = ref(null);
const message = ref(''), storageMessage = ref('');
const history = ref({});
const targets = computed(() => uniqueLagTargets(panels.value));
const ready = ref(false), saving = ref(false), fetching = ref(false);
const revision = ref(0), serverError = ref('');
const normalizePanel = (panel) => ({ id: panel.id, name: panel.name?.trim() || '', targets: panel.targets.map(t => ({ ...t })), interval: panel.interval || 10, range: panel.range || 5, enabled: !!panel.enabled });
const panelSignature = (panel) => JSON.stringify(normalizePanel(panel));
const savedPanel = (panel) => savedPanels.value.find(p => p.id === panel.id);
const panelDirty = (panel) => !savedPanel(panel) || panelSignature(panel) !== panelSignature(savedPanel(panel));
const panelRunning = (panel) => !!savedPanel(panel)?.enabled;
const runningCount = computed(() => savedPanels.value.filter(p => p.enabled).length);
const chartTime = computed(() => now.value);
const pollSeconds = computed(() => Math.min(10, ...savedPanels.value.filter(p => p.enabled).map(p => p.interval || 10)));
const displayName = (panel) => panel.name || `图表 ${panels.value.findIndex(p => p.id === panel.id) + 1}`;
let timer;
let backgroundController;
let loadGeneration = 0, disposed = false, lastPoll = 0;
const lastUpdated = computed(() => {
    let latest = 0;
    for (const points of Object.values(panelHistory.value).flatMap(value => Object.values(value)))
        if (points.at(-1)?.time > latest)
            latest = points.at(-1).time;
    return latest ? new Date(latest).toLocaleTimeString('zh-CN', { hour12: false }) : '尚未采样';
});
const clusterName = (id) => store.connections.find(c => c.id === id)?.config.name || store.connections.find(c => c.id === id)?.config.brokers[0] || '集群已移除';
const targetName = (target) => `${clusterName(target.clusterId)} / ${target.groupId}`;
const color = (target) => lagColors[Math.max(0, targets.value.findIndex(t => lagTargetKey(t) === lagTargetKey(target))) % lagColors.length];
function series(panel) {
    return panel.targets.map(target => ({ key: lagTargetKey(target), name: targetName(target), color: color(target), points: panelHistory.value[panel.id]?.[lagTargetKey(target)] || history.value[lagTargetKey(target)] || [] }));
}
function payload(clusterId) {
    const saved = store.connections.find(c => c.id === clusterId);
    if (!saved)
        return undefined;
    return { ...(store.activeId === clusterId ? store.form : saved.config), connectionId: store.serverMode ? clusterId : undefined };
}
function markEdited(note = '当前图表已修改，点击该图表的“保存设置”生效。') { message.value = note; }
async function loadBackend(force = false) {
    if (fetching.value || saving.value || disposed)
        return;
    const request = ++loadGeneration;
    fetching.value = true;
    lastPoll = Date.now();
    const controller = new AbortController();
    backgroundController = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const result = await loadBackgroundLag(5, controller.signal, Object.fromEntries(panels.value.map(p => [p.id, p.range || 5])));
        if (disposed || request !== loadGeneration || result.config.revision < revision.value)
            return;
        const incoming = result.config.panels.map(normalizePanel);
        if (force || (!ready.value && incoming.length))
            panels.value = incoming.length ? incoming : [newPanel()];
        else {
            const before = new Set(savedPanels.value.map(p => p.id));
            const next = new Map(incoming.map(p => [p.id, p]));
            panels.value = panels.value.flatMap(panel => panelDirty(panel) ? [panel] : next.has(panel.id) ? [next.get(panel.id)] : before.has(panel.id) ? [] : [panel]);
            const existing = new Set(panels.value.map(p => p.id));
            panels.value.push(...incoming.filter(p => !existing.has(p.id)));
            if (!panels.value.length)
                panels.value = [newPanel()];
        }
        savedPanels.value = incoming.map(normalizePanel);
        revision.value = result.config.revision;
        history.value = result.history;
        panelHistory.value = result.panelHistory || {};
        panelSteps.value = result.panelSteps || {};
        now.value = result.now;
        storageMessage.value = result.storageError;
        serverError.value = '';
        ready.value = true;
    }
    catch (reason) {
        if (!disposed && request === loadGeneration)
            serverError.value = reason instanceof Error && reason.name !== 'AbortError' ? reason.message : '后台历史读取超时';
    }
    finally {
        clearTimeout(timeout);
        if (request === loadGeneration)
            fetching.value = false;
    }
}
async function persistPanels(next) {
    backgroundController?.abort();
    loadGeneration++;
    fetching.value = false;
    const result = await saveBackgroundLag({ version: 2, enabled: next.some(p => p.enabled), interval: 10, panels: next.map(normalizePanel), revision: revision.value });
    revision.value = result.config.revision;
    savedPanels.value = result.config.panels.map(normalizePanel);
    return result.config.panels;
}
async function savePanel(panel, enabled = !!panel.enabled) {
    if (saving.value || !ready.value)
        return;
    if (enabled && !panel.targets.length) {
        message.value = '请先为此图表添加消费组。';
        return;
    }
    const proposal = normalizePanel({ ...panel, enabled });
    const currentSignature = panelSignature(panel);
    const next = savedPanels.value.some(p => p.id === panel.id) ? savedPanels.value.map(p => p.id === panel.id ? proposal : p) : [...savedPanels.value, proposal];
    saving.value = true;
    savingPanel.value = panel.id;
    try {
        await persistPanels(next);
        if (panelSignature(panel) === currentSignature)
            Object.assign(panel, proposal);
        message.value = `${displayName(panel)}：已保存，${enabled ? '后台持续采样，关闭页面后仍会继续' : '已停止采样，保留历史数据'}。其他图表不受影响。`;
        serverError.value = '';
    }
    catch (reason) {
        serverError.value = reason instanceof Error ? reason.message : '此图表保存失败';
    }
    finally {
        saving.value = false;
        savingPanel.value = null;
        void loadBackend();
    }
}
function changeInterval(panel, seconds) { panel.interval = seconds; markEdited('此图表采样间隔已修改，点击此图表的“保存设置”生效。'); }
function addPanel() {
    if (panels.value.length >= 10) {
        message.value = '最多创建 10 张图表。';
        return;
    }
    panels.value.push(newPanel());
}
async function removePanel(panelId) {
    if (saving.value)
        return;
    saving.value = true;
    try {
        if (savedPanels.value.some(p => p.id === panelId))
            await persistPanels(savedPanels.value.filter(p => p.id !== panelId));
        panels.value = panels.value.filter(p => p.id !== panelId);
        if (!panels.value.length)
            panels.value = [newPanel()];
        pruneHistory();
        message.value = '图表已移除；其他图表继续按各自设置运行。';
    }
    catch (reason) {
        serverError.value = reason instanceof Error ? reason.message : '移除失败';
    }
    finally {
        saving.value = false;
        void loadBackend();
    }
}
function pruneHistory() { const keys = new Set(targets.value.map(lagTargetKey)); for (const key of Object.keys(history.value))
    if (!keys.has(key))
        delete history.value[key]; }
function removeTarget(panel, target) { markEdited(); panel.targets = panel.targets.filter(t => lagTargetKey(t) !== lagTargetKey(target)); pruneHistory(); }
const picker = ref(null), pickerCluster = ref(''), search = ref(''), options = ref([]), optionsLoading = ref(false), pickerError = ref('');
const draft = ref([]);
const optionCache = new Map();
let optionController;
let optionGeneration = 0;
const matchingOptions = computed(() => options.value.filter(name => name.toLowerCase().includes(search.value.trim().toLowerCase())).slice(0, 200));
const isPicked = (groupId) => draft.value.some(t => t.clusterId === pickerCluster.value && t.groupId === groupId);
function togglePicked(groupId) {
    const target = { clusterId: pickerCluster.value, groupId };
    if (isPicked(groupId))
        draft.value = draft.value.filter(t => lagTargetKey(t) !== lagTargetKey(target));
    else if (draft.value.length < 10)
        draft.value.push(target);
}
async function loadOptions(force = false) {
    const clusterId = pickerCluster.value;
    const config = payload(clusterId);
    optionController?.abort();
    const request = ++optionGeneration;
    options.value = [];
    pickerError.value = '';
    optionsLoading.value = false;
    if (!config)
        return;
    if (!force && optionCache.has(clusterId)) {
        options.value = optionCache.get(clusterId);
        return;
    }
    optionsLoading.value = true;
    const controller = new AbortController();
    optionController = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const result = await listLagGroups(config, controller.signal);
        if (request !== optionGeneration || !picker.value)
            return;
        options.value = [...new Set(result.items)].sort();
        optionCache.set(clusterId, options.value);
    }
    catch (reason) {
        if (request === optionGeneration)
            pickerError.value = reason instanceof Error && reason.name !== 'AbortError' ? reason.message : '消费组列表读取超时，请重试';
    }
    finally {
        clearTimeout(timeout);
        if (request === optionGeneration)
            optionsLoading.value = false;
    }
}
function openPicker(panel) {
    picker.value = panel.id;
    draft.value = panel.targets.map(t => ({ ...t }));
    search.value = '';
    pickerError.value = '';
    const initial = panel.targets.find(t => payload(t.clusterId))?.clusterId || (store.activeId && payload(store.activeId) ? store.activeId : store.connections[0]?.id || '');
    if (pickerCluster.value !== initial)
        pickerCluster.value = initial;
    else
        void loadOptions();
}
function closePicker() { optionGeneration++; optionController?.abort(); picker.value = null; }
function savePicker() {
    const panel = panels.value.find(p => p.id === picker.value);
    if (!panel)
        return;
    const proposed = panels.value.map(p => p.id === panel.id ? { ...p, targets: draft.value } : p);
    if (uniqueLagTargets(proposed).length > 50) {
        pickerError.value = '总共最多监控 50 个不同的消费组。';
        return;
    }
    markEdited('消费组已添加，点击“保存并后台监控”开始后台采样和存储。');
    panel.targets = draft.value.map(t => ({ ...t }));
    pruneHistory();
    closePicker();
}
watch(pickerCluster, () => { search.value = ''; if (picker.value)
    void loadOptions(); });
watch(panels, () => {
    try {
        localStorage.setItem(storageKey, JSON.stringify({ panels: panels.value, interval: 10 }));
    }
    catch {
        storageMessage.value = '浏览器无法保存布局，下次打开需要重新选择。';
    }
}, { deep: true });
watch(() => panels.value.map(p => `${p.id}:${p.range}`).join('|'), () => { if (ready.value) {
    backgroundController?.abort();
    loadGeneration++;
    fetching.value = false;
    void loadBackend();
} });
function visibility() { if (!document.hidden)
    void loadBackend(); }
onMounted(() => {
    renderTheme('light');
    try {
        const saved = decodeLagLayout(localStorage.getItem(storageKey));
        if (saved) {
            panels.value = saved.panels.map(p => normalizePanel({ ...p, interval: p.interval || saved.interval }));
        }
    }
    catch { /* Empty layout is usable without browser storage. */ }
    void loadBackend();
    timer = setInterval(() => { if (!document.hidden && Date.now() - lastPoll >= Math.max(1000, pollSeconds.value * 1000))
        void loadBackend(); }, 1000);
    document.addEventListener('visibilitychange', visibility);
});
onBeforeUnmount(() => { disposed = true; loadGeneration++; backgroundController?.abort(); clearInterval(timer); closePicker(); document.removeEventListener('visibilitychange', visibility); renderTheme(currentTheme.value); });
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['panel-monitor-toolbar']} */ ;
/** @type {__VLS_StyleScopedClasses['panel-monitor-controls']} */ ;
/** @type {__VLS_StyleScopedClasses['panel-monitor-controls']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-name']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-name']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-name']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-title']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-name']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel-title']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['brand']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-page-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-page-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['readonly-pill']} */ ;
/** @type {__VLS_StyleScopedClasses['readonly-pill']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-range']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-state']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-state']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-state']} */ ;
/** @type {__VLS_StyleScopedClasses['live']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panels']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-target-chips']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-target-chips']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-target-chips']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-empty-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-empty-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-empty-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-footnote']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-footnote']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-search']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-search']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['draft-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['draft-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['draft-selection']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panels']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-monitor-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['brand']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['brand']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-current']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-page-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['readonly-pill']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-monitor-toolbar']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
/** @type {__VLS_StyleScopedClasses['add-group']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-monitor-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-status-line']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-home']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.main, __VLS_intrinsics.main)({
    ...{ class: "cluster-home consumer-lag-home" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-lag-home']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({
    ...{ class: "cluster-home-header" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-header']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-brand-nav" },
});
/** @type {__VLS_StyleScopedClasses['lag-brand-nav']} */ ;
let __VLS_0;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_1 = __VLS_asFunctionalComponent1(__VLS_0, new __VLS_0({
    ...{ class: "brand" },
    to: "/",
}));
const __VLS_2 = __VLS_1({
    ...{ class: "brand" },
    to: "/",
}, ...__VLS_functionalComponentArgsRest(__VLS_1));
/** @type {__VLS_StyleScopedClasses['brand']} */ ;
const { default: __VLS_5 } = __VLS_3.slots;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "brand-mark" },
});
/** @type {__VLS_StyleScopedClasses['brand-mark']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
var __VLS_3;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "lag-current" },
});
/** @type {__VLS_StyleScopedClasses['lag-current']} */ ;
let __VLS_6;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_7 = __VLS_asFunctionalComponent1(__VLS_6, new __VLS_6({
    ...{ class: "tools-link-button" },
    to: "/",
}));
const __VLS_8 = __VLS_7({
    ...{ class: "tools-link-button" },
    to: "/",
}, ...__VLS_functionalComponentArgsRest(__VLS_7));
/** @type {__VLS_StyleScopedClasses['tools-link-button']} */ ;
const { default: __VLS_11 } = __VLS_9.slots;
var __VLS_9;
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "consumer-lag-page" },
});
/** @type {__VLS_StyleScopedClasses['consumer-lag-page']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({
    ...{ class: "lag-page-heading" },
});
/** @type {__VLS_StyleScopedClasses['lag-page-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "eyebrow" },
});
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.h1, __VLS_intrinsics.h1)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "readonly-pill" },
});
/** @type {__VLS_StyleScopedClasses['readonly-pill']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-monitor-toolbar" },
});
/** @type {__VLS_StyleScopedClasses['lag-monitor-toolbar']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "monitor-state" },
    ...{ class: ({ live: __VLS_ctx.runningCount > 0 }) },
});
/** @type {__VLS_StyleScopedClasses['monitor-state']} */ ;
/** @type {__VLS_StyleScopedClasses['live']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
(__VLS_ctx.ready ? `${__VLS_ctx.runningCount} 张图表后台运行中` : '连接后台中');
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-monitor-actions" },
});
/** @type {__VLS_StyleScopedClasses['lag-monitor-actions']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.loadBackend(true));
            // @ts-ignore
            [runningCount, runningCount, ready, loadBackend,];
        } },
    disabled: (__VLS_ctx.saving),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.addPanel) },
    ...{ class: "add-chart" },
    disabled: (__VLS_ctx.panels.length >= 10),
});
/** @type {__VLS_StyleScopedClasses['add-chart']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-status-line" },
});
/** @type {__VLS_StyleScopedClasses['lag-status-line']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.targets.length);
(__VLS_ctx.panels.length);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.lastUpdated);
if (__VLS_ctx.serverError) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "lag-notice" },
        role: "alert",
    });
    /** @type {__VLS_StyleScopedClasses['lag-notice']} */ ;
    (__VLS_ctx.serverError);
}
if (__VLS_ctx.message) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "lag-notice" },
        role: "status",
    });
    /** @type {__VLS_StyleScopedClasses['lag-notice']} */ ;
    (__VLS_ctx.message);
}
if (__VLS_ctx.storageMessage) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "lag-notice" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-notice']} */ ;
    (__VLS_ctx.storageMessage);
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-panels" },
    ...{ class: ({ single: __VLS_ctx.panels.length === 1 }) },
});
/** @type {__VLS_StyleScopedClasses['lag-panels']} */ ;
/** @type {__VLS_StyleScopedClasses['single']} */ ;
for (const [panel, index] of __VLS_vFor((__VLS_ctx.panels))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
        key: (panel.id),
        ...{ class: "lag-panel" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-panel']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
        ...{ class: "lag-panel-title" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-panel-title']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        ...{ onChange: (...[$event]) => {
                return (__VLS_ctx.markEdited('图表名称已修改，点击“保存设置”保存到服务器。'));
                // @ts-ignore
                [saving, addPanel, panels, panels, panels, panels, targets, lastUpdated, serverError, serverError, message, message, storageMessage, storageMessage, markEdited,];
            } },
        ...{ class: "lag-panel-name" },
        maxlength: "40",
        placeholder: (`积压趋势${__VLS_ctx.panels.length > 1 ? ` ${index + 1}` : ''}`),
        'aria-label': (`图表 ${index + 1} 名称`),
        title: "点击修改图表名称，最多40个字符",
    });
    (panel.name);
    /** @type {__VLS_StyleScopedClasses['lag-panel-name']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        'aria-hidden': "true",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (panel.targets.length);
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "panel-actions" },
    });
    /** @type {__VLS_StyleScopedClasses['panel-actions']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.openPicker(panel));
                // @ts-ignore
                [panels, openPicker,];
            } },
        ...{ class: "add-group" },
        disabled: (!__VLS_ctx.store.connections.length),
    });
    /** @type {__VLS_StyleScopedClasses['add-group']} */ ;
    if (__VLS_ctx.panels.length > 1 || panel.targets.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.panels.length > 1 || panel.targets.length))
                        throw 0;
                    return (__VLS_ctx.removePanel(panel.id));
                    // @ts-ignore
                    [panels, store, removePanel,];
                } },
            ...{ class: "remove-chart" },
            'aria-label': (`移除图表 ${index + 1}`),
            title: "移除图表，不会删除 Kafka 消费组",
        });
        /** @type {__VLS_StyleScopedClasses['remove-chart']} */ ;
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "panel-monitor-toolbar" },
    });
    /** @type {__VLS_StyleScopedClasses['panel-monitor-toolbar']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "lag-interval" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-interval']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        role: "group",
        'aria-label': (`${__VLS_ctx.displayName(panel)} 采样间隔`),
    });
    for (const [seconds] of __VLS_vFor(([1, 3, 5, 10, 30]))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    return (__VLS_ctx.changeInterval(panel, seconds));
                    // @ts-ignore
                    [displayName, changeInterval,];
                } },
            key: (seconds),
            ...{ class: ({ active: panel.interval === seconds }) },
            'aria-pressed': (panel.interval === seconds),
        });
        /** @type {__VLS_StyleScopedClasses['active']} */ ;
        (seconds);
        // @ts-ignore
        [];
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
        ...{ class: "lag-range" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-range']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (panel.range),
        'aria-label': (`${__VLS_ctx.displayName(panel)} 显示范围`),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (1),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (5),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (15),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (60),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (1440),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "panel-monitor-controls" },
    });
    /** @type {__VLS_StyleScopedClasses['panel-monitor-controls']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "monitor-state" },
        ...{ class: ({ live: __VLS_ctx.panelRunning(panel) }) },
    });
    /** @type {__VLS_StyleScopedClasses['monitor-state']} */ ;
    /** @type {__VLS_StyleScopedClasses['live']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
    (__VLS_ctx.panelRunning(panel) ? '后台运行中' : '已停止');
    if (__VLS_ctx.panelDirty(panel)) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            ...{ class: "panel-unsaved" },
        });
        /** @type {__VLS_StyleScopedClasses['panel-unsaved']} */ ;
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.savePanel(panel));
                // @ts-ignore
                [displayName, panelRunning, panelRunning, panelDirty, savePanel,];
            } },
        disabled: (__VLS_ctx.saving || !__VLS_ctx.ready || !__VLS_ctx.panelDirty(panel)),
    });
    (__VLS_ctx.savingPanel === panel.id ? '保存中…' : '保存设置');
    if (__VLS_ctx.panelRunning(panel)) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.panelRunning(panel)))
                        throw 0;
                    return (__VLS_ctx.savePanel(panel, false));
                    // @ts-ignore
                    [ready, saving, panelRunning, panelDirty, savePanel, savingPanel,];
                } },
            disabled: (__VLS_ctx.saving),
        });
    }
    else {
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!!(__VLS_ctx.panelRunning(panel)))
                        throw 0;
                    return (__VLS_ctx.savePanel(panel, true));
                    // @ts-ignore
                    [saving, savePanel,];
                } },
            ...{ class: "start-lag" },
            disabled: (__VLS_ctx.saving || !__VLS_ctx.ready || !panel.targets.length),
        });
        /** @type {__VLS_StyleScopedClasses['start-lag']} */ ;
    }
    if (panel.targets.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "lag-target-chips" },
        });
        /** @type {__VLS_StyleScopedClasses['lag-target-chips']} */ ;
        for (const [target] of __VLS_vFor((panel.targets))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                key: (__VLS_ctx.lagTargetKey(target)),
                ...{ style: ({ borderColor: `${__VLS_ctx.color(target)}55`, background: `${__VLS_ctx.color(target)}0c` }) },
            });
            __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({
                ...{ style: ({ background: __VLS_ctx.color(target) }) },
            });
            (__VLS_ctx.targetName(target));
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!(panel.targets.length))
                            throw 0;
                        return (__VLS_ctx.removeTarget(panel, target));
                        // @ts-ignore
                        [ready, saving, lagTargetKey, color, color, color, targetName, removeTarget,];
                    } },
                'aria-label': (`从图表移除 ${__VLS_ctx.targetName(target)}`),
            });
            // @ts-ignore
            [targetName,];
        }
    }
    else {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "lag-empty-selection" },
        });
        /** @type {__VLS_StyleScopedClasses['lag-empty-selection']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!!(panel.targets.length))
                        throw 0;
                    return (__VLS_ctx.openPicker(panel));
                    // @ts-ignore
                    [openPicker,];
                } },
            disabled: (!__VLS_ctx.store.connections.length),
        });
        (__VLS_ctx.store.connections.length ? '选择消费组' : '请先添加集群连接');
    }
    const __VLS_12 = ConsumerLagChart;
    // @ts-ignore
    const __VLS_13 = __VLS_asFunctionalComponent1(__VLS_12, new __VLS_12({
        series: (__VLS_ctx.series(panel)),
        now: (__VLS_ctx.chartTime),
        rangeMinutes: (panel.range || 5),
        intervalSeconds: (Math.max(panel.interval || 10, __VLS_ctx.panelSteps[panel.id] || 0)),
        paused: (!__VLS_ctx.panelRunning(panel)),
    }));
    const __VLS_14 = __VLS_13({
        series: (__VLS_ctx.series(panel)),
        now: (__VLS_ctx.chartTime),
        rangeMinutes: (panel.range || 5),
        intervalSeconds: (Math.max(panel.interval || 10, __VLS_ctx.panelSteps[panel.id] || 0)),
        paused: (!__VLS_ctx.panelRunning(panel)),
    }, ...__VLS_functionalComponentArgsRest(__VLS_13));
    // @ts-ignore
    [store, store, panelRunning, series, chartTime, panelSteps,];
}
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
    ...{ class: "lag-footnote" },
});
/** @type {__VLS_StyleScopedClasses['lag-footnote']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
    ...{ class: "lag-footnote" },
});
/** @type {__VLS_StyleScopedClasses['lag-footnote']} */ ;
if (__VLS_ctx.picker) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ onClick: (__VLS_ctx.closePicker) },
        ...{ onKeydown: (__VLS_ctx.closePicker) },
        ...{ class: "lag-picker-backdrop" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-picker-backdrop']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
        ...{ class: "lag-picker" },
        role: "dialog",
        'aria-modal': "true",
        'aria-labelledby': "lag-picker-title",
        tabindex: "-1",
    });
    /** @type {__VLS_StyleScopedClasses['lag-picker']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({
        id: "lag-picker-title",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.closePicker) },
        'aria-label': "关闭消费组选择",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (__VLS_ctx.pickerCluster),
    });
    for (const [item] of __VLS_vFor((__VLS_ctx.store.connections))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
            key: (item.id),
            value: (item.id),
        });
        (item.config.name || item.config.brokers[0]);
        // @ts-ignore
        [store, picker, closePicker, closePicker, closePicker, pickerCluster,];
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "lag-picker-search" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-picker-search']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        'aria-label': "搜索消费组",
        placeholder: "输入消费组名称搜索",
    });
    (__VLS_ctx.search);
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.picker))
                    throw 0;
                return (__VLS_ctx.loadOptions(true));
                // @ts-ignore
                [search, loadOptions,];
            } },
        disabled: (__VLS_ctx.optionsLoading || !__VLS_ctx.pickerCluster),
    });
    if (__VLS_ctx.pickerError) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            role: "alert",
            ...{ class: "picker-error" },
        });
        /** @type {__VLS_StyleScopedClasses['picker-error']} */ ;
        (__VLS_ctx.pickerError);
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "lag-picker-options" },
    });
    /** @type {__VLS_StyleScopedClasses['lag-picker-options']} */ ;
    if (__VLS_ctx.optionsLoading) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    }
    else if (!__VLS_ctx.matchingOptions.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        (__VLS_ctx.search ? '没有匹配的消费组' : '当前集群暂无可选择的消费组');
    }
    else {
        for (const [group] of __VLS_vFor((__VLS_ctx.matchingOptions))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
                key: (group),
            });
            __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
                ...{ onChange: (...[$event]) => {
                        if (!(__VLS_ctx.picker))
                            throw 0;
                        if (!!(__VLS_ctx.optionsLoading))
                            throw 0;
                        if (!!(!__VLS_ctx.matchingOptions.length))
                            throw 0;
                        return (__VLS_ctx.togglePicked(group));
                        // @ts-ignore
                        [pickerCluster, search, optionsLoading, optionsLoading, pickerError, pickerError, matchingOptions, matchingOptions, togglePicked,];
                    } },
                type: "checkbox",
                checked: (__VLS_ctx.isPicked(group)),
                disabled: (!__VLS_ctx.isPicked(group) && __VLS_ctx.draft.length >= 10),
            });
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
            (group);
            // @ts-ignore
            [isPicked, isPicked, draft,];
        }
    }
    if (__VLS_ctx.matchingOptions.length === 200) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    }
    if (__VLS_ctx.draft.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "draft-selection" },
        });
        /** @type {__VLS_StyleScopedClasses['draft-selection']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
        (__VLS_ctx.draft.length);
        for (const [target] of __VLS_vFor((__VLS_ctx.draft))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                key: (__VLS_ctx.lagTargetKey(target)),
            });
            (__VLS_ctx.targetName(target));
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!(__VLS_ctx.picker))
                            throw 0;
                        if (!(__VLS_ctx.draft.length))
                            throw 0;
                        return (__VLS_ctx.draft = __VLS_ctx.draft.filter(t => __VLS_ctx.lagTargetKey(t) !== __VLS_ctx.lagTargetKey(target)));
                        // @ts-ignore
                        [lagTargetKey, lagTargetKey, lagTargetKey, targetName, matchingOptions, draft, draft, draft, draft, draft,];
                    } },
                'aria-label': (`取消选择 ${__VLS_ctx.targetName(target)}`),
            });
            // @ts-ignore
            [targetName,];
        }
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.footer, __VLS_intrinsics.footer)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.closePicker) },
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.savePicker) },
        ...{ class: "save-lag-picker" },
    });
    /** @type {__VLS_StyleScopedClasses['save-lag-picker']} */ ;
}
// @ts-ignore
[closePicker, savePicker,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

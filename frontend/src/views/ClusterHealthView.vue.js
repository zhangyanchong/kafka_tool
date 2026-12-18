import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useConnectionStore } from '@/stores/connection';
import { loadClusterMonitor, saveClusterMonitor, listConsumers } from '@/api/connections';
import AppPagination from '@/components/AppPagination.vue';
import { currentTheme, renderTheme } from '@/theme';
const store = useConnectionStore();
const router = useRouter();
function openConsumer(groupId) {
    if (!store.activate(id.value)) {
        error.value = "集群连接已不存在，请刷新集群列表";
        return;
    }
    void router.push({ name: "consumer-detail", params: { groupId }, query: { cluster: id.value } });
}
const id = ref(store.activeId || store.connections[0]?.id || '');
const entry = ref(null);
const selectedCluster = computed(() => store.connections.find(c => c.id === id.value));
const error = ref('');
const storageError = ref('');
const loaded = ref(false);
const samples = computed(() => entry.value?.samples || []);
const latest = computed(() => samples.value.at(-1));
const stale = computed(() => latest.value ? Date.now() - Date.parse(latest.value.time) > 420000 : false);
const status = computed(() => !loaded.value ? '加载中' : !entry.value?.config.enabled ? '未开启' : stale.value || error.value ? '未知' : !latest.value ? '检查中' : latest.value.kafkaStatus || '等待下次检查');
const topicProblems = computed(() => {
    const grouped = new Map();
    for (const item of latest.value?.topicIssues || []) {
        const problems = grouped.get(item.topic) || [];
        problems.push(item.problem);
        grouped.set(item.topic, problems);
    }
    return Array.from(grouped, ([topic, problems]) => ({ topic, problems }));
});
const activeTab = ref('topics');
const consumerPage = ref(1);
const watchedGroups = computed(() => entry.value?.config.groups || []);
const consumerResults = computed(() => (latest.value?.groups || []).filter(g => watchedGroups.value.includes(g.id)));
const consumerProblems = computed(() => consumerResults.value.filter(g => g.error || g.issues?.length));
const visibleConsumers = computed(() => consumerProblems.value.slice((consumerPage.value - 1) * 5, consumerPage.value * 5));
const watchedStatus = computed(() => watchedGroups.value.map(id => {
    const result = consumerResults.value.find(g => g.id === id);
    return { id, result, label: !result ? '等待检查' : result.error ? '检查失败' : result.issues?.length ? '异常' : '暂无异常', };
}));
const consumerPending = computed(() => watchedGroups.value.some(id => !consumerResults.value.some(g => g.id === id)));
const showPicker = ref(false);
const pickerLoading = ref(false);
const pickerSaving = ref(false);
const pickerError = ref('');
const pickerSearch = ref('');
const pickerOptions = ref([]);
const picked = ref([]);
const filteredOptions = computed(() => pickerOptions.value.filter(name => name.toLowerCase().includes(pickerSearch.value.toLowerCase())));
let pickerGeneration = 0;
async function openPicker() {
    showPicker.value = true;
    pickerLoading.value = true;
    pickerError.value = '';
    pickerSearch.value = '';
    picked.value = [...watchedGroups.value];
    const target = id.value;
    const request = ++pickerGeneration;
    pickerOptions.value = [...picked.value];
    try {
        const cluster = selectedCluster.value;
        if (!cluster)
            throw new Error('请先选择集群');
        const result = await listConsumers({ ...cluster.config, connectionId: target });
        if (request !== pickerGeneration || target !== id.value)
            return;
        pickerOptions.value = [...new Set([...picked.value, ...result.items.map(g => g.groupId)])].sort();
    }
    catch (e) {
        if (request === pickerGeneration)
            pickerError.value = e instanceof Error ? e.message : '消费组读取失败';
    }
    finally {
        if (request === pickerGeneration)
            pickerLoading.value = false;
    }
}
function closePicker() { if (pickerSaving.value)
    return; pickerGeneration++; showPicker.value = false; }
async function savePicked() {
    if (picked.value.length > 50) {
        pickerError.value = '最多关注 50 个消费组';
        return;
    }
    pickerSaving.value = true;
    pickerError.value = '';
    const target = id.value;
    generation++;
    try {
        const result = await saveClusterMonitor(target, { enabled: true, expectedBrokers: entry.value?.config.expectedBrokers ?? selectedCluster.value?.brokerCount ?? 0, lagThreshold: 10000, groups: [...picked.value] });
        if (target === id.value) {
            entry.value = result;
            consumerPage.value = 1;
            showPicker.value = false;
        }
    }
    catch (e) {
        pickerError.value = e instanceof Error ? e.message : '保存失败';
    }
    finally {
        pickerSaving.value = false;
    }
}
watch(() => consumerProblems.value.length, total => { consumerPage.value = Math.min(consumerPage.value, Math.max(1, Math.ceil(total / 5))); });
const topicPage = ref(1);
const topicPageSize = 5;
const visibleTopics = computed(() => topicProblems.value.slice((topicPage.value - 1) * topicPageSize, topicPage.value * topicPageSize));
watch(() => topicProblems.value.length, total => { topicPage.value = Math.min(topicPage.value, Math.max(1, Math.ceil(total / topicPageSize))); });
let timer;
let generation = 0;
async function load(reset = false) {
    if (pickerSaving.value)
        return;
    const request = ++generation;
    const target = id.value;
    if (!target)
        return;
    if (reset) {
        loaded.value = false;
        entry.value = null;
        error.value = "";
        storageError.value = "";
    }
    try {
        const result = await loadClusterMonitor(target);
        if (request !== generation)
            return;
        entry.value = result.items[target] || null;
        storageError.value = result.storageError;
        error.value = '';
        loaded.value = true;
    }
    catch (e) {
        if (request === generation)
            error.value = e instanceof Error ? e.message : '读取失败';
    }
}
watch(id, () => { closePicker(); consumerPage.value = 1; topicPage.value = 1; void load(true); });
onMounted(() => { renderTheme('light'); void load(true); timer = setInterval(() => { void load(); }, 10000); });
onBeforeUnmount(() => { renderTheme(currentTheme.value); generation++; pickerGeneration++; clearInterval(timer); });
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['last-sampled']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['picker-options']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
/** @type {__VLS_StyleScopedClasses['tab-toolbar']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice-info']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice-info']} */ ;
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['kafka-status']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
/** @type {__VLS_StyleScopedClasses['problem-count']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
/** @type {__VLS_StyleScopedClasses['problem-count']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['pagination']} */ ;
/** @type {__VLS_StyleScopedClasses['active']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['pagination']} */ ;
/** @type {__VLS_StyleScopedClasses['kafka-status']} */ ;
/** @type {__VLS_StyleScopedClasses['kafka-status']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['healthy']} */ ;
/** @type {__VLS_StyleScopedClasses['health-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-toggle']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-toggle']} */ ;
/** @type {__VLS_StyleScopedClasses['health-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['health-current']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-stats']} */ ;
/** @type {__VLS_StyleScopedClasses['health-stats']} */ ;
/** @type {__VLS_StyleScopedClasses['health-stats']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.main, __VLS_intrinsics.main)({
    ...{ class: "cluster-home" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({
    ...{ class: "cluster-home-header" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-header']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "health-brand-nav" },
});
/** @type {__VLS_StyleScopedClasses['health-brand-nav']} */ ;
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
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
var __VLS_3;
let __VLS_6;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_7 = __VLS_asFunctionalComponent1(__VLS_6, new __VLS_6({
    ...{ class: "health-current" },
    to: "/health",
}));
const __VLS_8 = __VLS_7({
    ...{ class: "health-current" },
    to: "/health",
}, ...__VLS_functionalComponentArgsRest(__VLS_7));
/** @type {__VLS_StyleScopedClasses['health-current']} */ ;
const { default: __VLS_11 } = __VLS_9.slots;
var __VLS_9;
let __VLS_12;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_13 = __VLS_asFunctionalComponent1(__VLS_12, new __VLS_12({
    ...{ class: "tools-link-button" },
    to: "/",
}));
const __VLS_14 = __VLS_13({
    ...{ class: "tools-link-button" },
    to: "/",
}, ...__VLS_functionalComponentArgsRest(__VLS_13));
/** @type {__VLS_StyleScopedClasses['tools-link-button']} */ ;
const { default: __VLS_17 } = __VLS_15.slots;
var __VLS_15;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "health-layout" },
});
/** @type {__VLS_StyleScopedClasses['health-layout']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.aside, __VLS_intrinsics.aside)({
    ...{ class: "cluster-sidebar" },
});
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "cluster-sidebar-heading" },
});
/** @type {__VLS_StyleScopedClasses['cluster-sidebar-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.store.connections.length);
__VLS_asFunctionalElement1(__VLS_intrinsics.nav, __VLS_intrinsics.nav)({
    'aria-label': "选择监控集群",
});
for (const [cluster] of __VLS_vFor((__VLS_ctx.store.connections))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.id = cluster.id);
                // @ts-ignore
                [store, store, id,];
            } },
        key: (cluster.id),
        type: "button",
        ...{ class: "cluster-choice" },
        ...{ class: ({ selected: cluster.id === __VLS_ctx.id }) },
        'aria-current': (cluster.id === __VLS_ctx.id ? 'true' : undefined),
        disabled: (__VLS_ctx.pickerSaving),
    });
    /** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
    /** @type {__VLS_StyleScopedClasses['selected']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "cluster-choice-icon" },
        'aria-hidden': "true",
    });
    /** @type {__VLS_StyleScopedClasses['cluster-choice-icon']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "cluster-choice-info" },
    });
    /** @type {__VLS_StyleScopedClasses['cluster-choice-info']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    (cluster.config.name || cluster.config.brokers[0]);
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    (cluster.config.brokers[0]);
    if (cluster.id === __VLS_ctx.id) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            'aria-hidden': "true",
        });
    }
    // @ts-ignore
    [id, id, id, pickerSaving,];
}
if (!__VLS_ctx.store.connections.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "sidebar-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['sidebar-empty']} */ ;
}
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "health-page" },
});
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "eyebrow" },
});
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.h1, __VLS_intrinsics.h1)({});
(__VLS_ctx.selectedCluster?.config.name || __VLS_ctx.selectedCluster?.config.brokers[0] || '集群健康');
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
if (!__VLS_ctx.store.serverMode) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
}
if (__VLS_ctx.error) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        role: "alert",
        ...{ class: "error" },
    });
    /** @type {__VLS_StyleScopedClasses['error']} */ ;
    (__VLS_ctx.error);
}
if (__VLS_ctx.storageError) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        role: "alert",
        ...{ class: "error" },
    });
    /** @type {__VLS_StyleScopedClasses['error']} */ ;
    (__VLS_ctx.storageError);
}
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "kafka-status" },
    role: "status",
});
/** @type {__VLS_StyleScopedClasses['kafka-status']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({
    ...{ class: ({ healthy: __VLS_ctx.status === '正常', unhealthy: __VLS_ctx.status === '异常' }) },
});
/** @type {__VLS_StyleScopedClasses['healthy']} */ ;
/** @type {__VLS_StyleScopedClasses['unhealthy']} */ ;
(__VLS_ctx.status);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "last-sampled" },
});
/** @type {__VLS_StyleScopedClasses['last-sampled']} */ ;
(__VLS_ctx.latest ? new Date(__VLS_ctx.latest.time).toLocaleString() : '尚未更新');
if (__VLS_ctx.entry?.config.enabled && !__VLS_ctx.stale && __VLS_ctx.latest?.kafkaIssues?.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.ul, __VLS_intrinsics.ul)({
        ...{ class: "error" },
    });
    /** @type {__VLS_StyleScopedClasses['error']} */ ;
    for (const [problem] of __VLS_vFor((__VLS_ctx.latest.kafkaIssues))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.li, __VLS_intrinsics.li)({
            key: (problem),
        });
        (problem);
        // @ts-ignore
        [store, store, selectedCluster, selectedCluster, error, error, storageError, storageError, status, status, status, latest, latest, latest, latest, entry, stale,];
    }
}
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "panel monitor-panel" },
});
/** @type {__VLS_StyleScopedClasses['panel']} */ ;
/** @type {__VLS_StyleScopedClasses['monitor-panel']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "tab-toolbar" },
});
/** @type {__VLS_StyleScopedClasses['tab-toolbar']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "health-tabs" },
    role: "tablist",
    'aria-label': "异常分类",
});
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.activeTab = 'topics');
            // @ts-ignore
            [activeTab,];
        } },
    id: "topic-tab",
    type: "button",
    role: "tab",
    'aria-selected': (__VLS_ctx.activeTab === 'topics'),
    'aria-controls': "topic-panel",
    ...{ class: ({ active: __VLS_ctx.activeTab === 'topics' }) },
});
/** @type {__VLS_StyleScopedClasses['active']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.topicProblems.length);
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.activeTab = 'consumers');
            // @ts-ignore
            [activeTab, activeTab, activeTab, topicProblems,];
        } },
    id: "consumer-tab",
    type: "button",
    role: "tab",
    'aria-selected': (__VLS_ctx.activeTab === 'consumers'),
    'aria-controls': "consumer-panel",
    ...{ class: ({ active: __VLS_ctx.activeTab === 'consumers' }) },
});
/** @type {__VLS_StyleScopedClasses['active']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.consumerProblems.length);
if (__VLS_ctx.activeTab === 'consumers') {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.openPicker) },
        type: "button",
        ...{ class: "watch-button" },
        disabled: (!__VLS_ctx.loaded || __VLS_ctx.pickerSaving),
    });
    /** @type {__VLS_StyleScopedClasses['watch-button']} */ ;
}
if (!__VLS_ctx.loaded || __VLS_ctx.stale || __VLS_ctx.error || !__VLS_ctx.entry?.config.enabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "empty-state" },
    });
    /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    (!__VLS_ctx.loaded ? '正在读取检查结果…' : '当前检查结果不可用，请等待下一次检查。');
}
else if (__VLS_ctx.activeTab === 'topics') {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        id: "topic-panel",
        role: "tabpanel",
        'aria-labelledby': "topic-tab",
    });
    if (!__VLS_ctx.latest || !__VLS_ctx.latest.topicIssues) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "empty-state" },
        });
        /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    }
    else if (!__VLS_ctx.topicProblems.length && __VLS_ctx.latest.kafkaStatus !== '正常') {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "empty-state" },
        });
        /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    }
    else if (!__VLS_ctx.topicProblems.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "empty-state" },
        });
        /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    }
    else {
        for (const [item] of __VLS_vFor((__VLS_ctx.visibleTopics))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.details, __VLS_intrinsics.details)({
                key: (`${__VLS_ctx.id}-${__VLS_ctx.topicPage}-${item.topic}`),
                ...{ class: "topic-problem" },
            });
            /** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.summary, __VLS_intrinsics.summary)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
            (item.topic);
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                ...{ class: "problem-count" },
            });
            /** @type {__VLS_StyleScopedClasses['problem-count']} */ ;
            (item.problems.length);
            __VLS_asFunctionalElement1(__VLS_intrinsics.ul, __VLS_intrinsics.ul)({});
            for (const [problem] of __VLS_vFor((item.problems))) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.li, __VLS_intrinsics.li)({
                    key: (problem),
                });
                (problem);
                // @ts-ignore
                [id, pickerSaving, error, latest, latest, latest, entry, stale, activeTab, activeTab, activeTab, activeTab, topicProblems, topicProblems, consumerProblems, openPicker, loaded, loaded, loaded, visibleTopics, topicPage,];
            }
            // @ts-ignore
            [];
        }
        const __VLS_18 = AppPagination;
        // @ts-ignore
        const __VLS_19 = __VLS_asFunctionalComponent1(__VLS_18, new __VLS_18({
            page: (__VLS_ctx.topicPage),
            pageSize: (__VLS_ctx.topicPageSize),
            total: (__VLS_ctx.topicProblems.length),
        }));
        const __VLS_20 = __VLS_19({
            page: (__VLS_ctx.topicPage),
            pageSize: (__VLS_ctx.topicPageSize),
            total: (__VLS_ctx.topicProblems.length),
        }, ...__VLS_functionalComponentArgsRest(__VLS_19));
    }
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        id: "consumer-panel",
        role: "tabpanel",
        'aria-labelledby': "consumer-tab",
    });
    if (!__VLS_ctx.watchedGroups.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "empty-state" },
        });
        /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    }
    else {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "watch-note" },
        });
        /** @type {__VLS_StyleScopedClasses['watch-note']} */ ;
        (__VLS_ctx.watchedGroups.length);
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "watched-summary" },
        });
        /** @type {__VLS_StyleScopedClasses['watched-summary']} */ ;
        for (const [g] of __VLS_vFor((__VLS_ctx.watchedStatus))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
                key: (g.id),
                ...{ class: "watched-row" },
            });
            /** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!!(!__VLS_ctx.loaded || __VLS_ctx.stale || __VLS_ctx.error || !__VLS_ctx.entry?.config.enabled))
                            throw 0;
                        if (!!(__VLS_ctx.activeTab === 'topics'))
                            throw 0;
                        if (!!(!__VLS_ctx.watchedGroups.length))
                            throw 0;
                        return (__VLS_ctx.openConsumer(g.id));
                        // @ts-ignore
                        [topicProblems, topicPage, topicPageSize, watchedGroups, watchedGroups, watchedStatus, openConsumer,];
                    } },
                type: "button",
                ...{ class: "consumer-detail-link" },
                'aria-label': (`查看 ${g.id} 消费组详情`),
            });
            /** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
            (g.id);
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                'aria-hidden': "true",
            });
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                ...{ class: ({ healthy: g.label === '暂无异常' }) },
            });
            /** @type {__VLS_StyleScopedClasses['healthy']} */ ;
            (g.label);
            if (g.result && !g.result.error) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
                (g.result.members);
                (g.result.lag.toLocaleString());
            }
            // @ts-ignore
            [];
        }
        if (__VLS_ctx.consumerPending) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
                ...{ class: "empty-state" },
            });
            /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
        }
        else if (!__VLS_ctx.consumerProblems.length) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
                ...{ class: "empty-state" },
            });
            /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
        }
        for (const [g] of __VLS_vFor((__VLS_ctx.visibleConsumers))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.details, __VLS_intrinsics.details)({
                key: (`${__VLS_ctx.id}-${__VLS_ctx.consumerPage}-${g.id}`),
                ...{ class: "topic-problem" },
            });
            /** @type {__VLS_StyleScopedClasses['topic-problem']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.summary, __VLS_intrinsics.summary)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!!(!__VLS_ctx.loaded || __VLS_ctx.stale || __VLS_ctx.error || !__VLS_ctx.entry?.config.enabled))
                            throw 0;
                        if (!!(__VLS_ctx.activeTab === 'topics'))
                            throw 0;
                        if (!!(!__VLS_ctx.watchedGroups.length))
                            throw 0;
                        return (__VLS_ctx.openConsumer(g.id));
                        // @ts-ignore
                        [id, consumerProblems, openConsumer, consumerPending, visibleConsumers, consumerPage,];
                    } },
                type: "button",
                ...{ class: "consumer-detail-link" },
                'aria-label': (`查看 ${g.id} 消费组详情`),
            });
            /** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
            (g.id);
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                'aria-hidden': "true",
            });
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                ...{ class: "consumer-badge" },
            });
            /** @type {__VLS_StyleScopedClasses['consumer-badge']} */ ;
            (g.error ? '检查失败' : g.issues?.join(' · '));
            if (g.error) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
                (g.error);
            }
            else {
                __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
                (g.lag.toLocaleString());
                (g.members);
                __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
                (__VLS_ctx.latest ? new Date(__VLS_ctx.latest.time).toLocaleString() : '—');
            }
            // @ts-ignore
            [latest, latest,];
        }
        if (__VLS_ctx.consumerProblems.length) {
            const __VLS_23 = AppPagination;
            // @ts-ignore
            const __VLS_24 = __VLS_asFunctionalComponent1(__VLS_23, new __VLS_23({
                page: (__VLS_ctx.consumerPage),
                pageSize: (5),
                total: (__VLS_ctx.consumerProblems.length),
            }));
            const __VLS_25 = __VLS_24({
                page: (__VLS_ctx.consumerPage),
                pageSize: (5),
                total: (__VLS_ctx.consumerProblems.length),
            }, ...__VLS_functionalComponentArgsRest(__VLS_24));
        }
    }
}
if (__VLS_ctx.showPicker) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ onClick: (__VLS_ctx.closePicker) },
        ...{ onKeydown: (__VLS_ctx.closePicker) },
        ...{ class: "picker-backdrop" },
    });
    /** @type {__VLS_StyleScopedClasses['picker-backdrop']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
        ...{ class: "group-picker" },
        role: "dialog",
        'aria-modal': "true",
        'aria-labelledby': "picker-title",
        tabindex: "-1",
    });
    /** @type {__VLS_StyleScopedClasses['group-picker']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({
        id: "picker-title",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.closePicker) },
        type: "button",
        'aria-label': "关闭",
        disabled: (__VLS_ctx.pickerSaving),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        'aria-label': "搜索消费组",
        placeholder: "搜索消费组名称",
        disabled: (__VLS_ctx.pickerSaving),
    });
    (__VLS_ctx.pickerSearch);
    if (__VLS_ctx.pickerError) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            role: "alert",
            ...{ class: "error" },
        });
        /** @type {__VLS_StyleScopedClasses['error']} */ ;
        (__VLS_ctx.pickerError);
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "picker-options" },
    });
    /** @type {__VLS_StyleScopedClasses['picker-options']} */ ;
    if (__VLS_ctx.pickerLoading) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    }
    else if (!__VLS_ctx.filteredOptions.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    }
    for (const [name] of __VLS_vFor((__VLS_ctx.filteredOptions))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
            key: (name),
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
            type: "checkbox",
            value: (name),
            disabled: (__VLS_ctx.pickerSaving || (!__VLS_ctx.picked.includes(name) && __VLS_ctx.picked.length >= 50)),
        });
        (__VLS_ctx.picked);
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (name);
        // @ts-ignore
        [pickerSaving, pickerSaving, pickerSaving, consumerProblems, consumerProblems, consumerPage, showPicker, closePicker, closePicker, closePicker, pickerSearch, pickerError, pickerError, pickerLoading, filteredOptions, filteredOptions, picked, picked, picked,];
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.footer, __VLS_intrinsics.footer)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (__VLS_ctx.picked.length);
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.closePicker) },
        type: "button",
        disabled: (__VLS_ctx.pickerSaving),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.savePicked) },
        type: "button",
        ...{ class: "save-picker" },
        disabled: (__VLS_ctx.pickerSaving || __VLS_ctx.pickerLoading),
    });
    /** @type {__VLS_StyleScopedClasses['save-picker']} */ ;
    (__VLS_ctx.pickerSaving ? '保存中…' : '保存关注');
}
// @ts-ignore
[pickerSaving, pickerSaving, pickerSaving, closePicker, pickerLoading, picked, savePicked,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

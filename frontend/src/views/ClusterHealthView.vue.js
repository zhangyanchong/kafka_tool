import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useConnectionStore } from '@/stores/connection';
import { loadClusterMonitor } from '@/api/connections';
import AppPagination from '@/components/AppPagination.vue';
import { currentTheme, renderTheme } from '@/theme';
const store = useConnectionStore();
const router = useRouter();
const route = useRoute();
const id = ref(typeof route.query.cluster === 'string' && store.connections.some(c => c.id === route.query.cluster) ? route.query.cluster : store.activeId || store.connections[0]?.id || '');
const entries = ref({});
const entry = computed(() => entries.value[id.value] || null);
const onlyProblems = ref(false);
const checkedAt = ref(Date.now());
const summaries = computed(() => Object.fromEntries(store.connections.map(cluster => {
    const item = entries.value[cluster.id];
    const sample = item?.samples.at(-1);
    const topics = new Set(sample?.topicIssues?.map(issue => issue.topic) || []).size;
    const consumers = (sample?.groups || []).filter(group => item?.config.groups.includes(group.id) && (group.error || group.issues?.length)).length;
    const outdated = !!sample && (!Number.isFinite(Date.parse(sample.time)) || checkedAt.value - Date.parse(sample.time) > 420000);
    let label = '正常';
    let tone = 'healthy';
    if (error.value || storageError.value) {
        label = '更新失败';
        tone = 'unknown';
    }
    else if (!loaded.value) {
        label = '加载中';
        tone = 'unknown';
    }
    else if (!item?.config.enabled) {
        label = '未开启';
        tone = 'unknown';
    }
    else if (!sample) {
        label = '检查中';
        tone = 'unknown';
    }
    else if (outdated) {
        label = '已过期';
        tone = 'unknown';
    }
    else if (sample.kafkaStatus === '未知') {
        label = '检查失败';
        tone = 'unhealthy';
    }
    else if (sample.kafkaStatus === '异常') {
        label = '异常';
        tone = 'unhealthy';
    }
    else if (topics || consumers || sample.issues?.length || sample.status === '异常' || sample.status === '需关注') {
        label = '有异常';
        tone = 'attention';
    }
    else if (sample.kafkaStatus !== '正常' || sample.status === '未知' || (item.config.groups || []).some(group => !sample.groups?.some(result => result.id === group))) {
        label = '待确认';
        tone = 'unknown';
    }
    return [cluster.id, { label, tone, topics, consumers, sample, problem: tone === 'attention' || tone === 'unhealthy' }];
})));
const problemCount = computed(() => store.connections.filter(cluster => summaries.value[cluster.id]?.problem).length);
const visibleClusters = computed(() => store.connections.filter(cluster => !onlyProblems.value || summaries.value[cluster.id]?.problem));
const selectedSummary = computed(() => summaries.value[id.value]);
function selectCluster(clusterId, tab) {
    id.value = clusterId;
    if (tab === 'consumers')
        void router.push('/consumer-lag');
}
function summaryTitle(clusterId) {
    const summary = summaries.value[clusterId];
    return summary?.sample ? `上次检查：${new Date(summary.sample.time).toLocaleString()}${summary.tone === 'unknown' ? '（上次结果，仅供参考）' : ''}` : '尚无检查结果';
}
const selectedCluster = computed(() => store.connections.find(c => c.id === id.value));
const error = ref('');
const storageError = ref('');
const loaded = ref(false);
const samples = computed(() => entry.value?.samples || []);
const latest = computed(() => samples.value.at(-1));
const stale = computed(() => latest.value ? checkedAt.value - Date.parse(latest.value.time) > 420000 : false);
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
const topicPage = ref(1);
const topicPageSize = 5;
const visibleTopics = computed(() => topicProblems.value.slice((topicPage.value - 1) * topicPageSize, topicPage.value * topicPageSize));
watch(() => topicProblems.value.length, total => { topicPage.value = Math.min(topicPage.value, Math.max(1, Math.ceil(total / topicPageSize))); });
let timer;
let generation = 0;
async function load(reset = false) {
    const request = ++generation;
    const target = id.value;
    if (!target)
        return;
    if (reset) {
        error.value = "";
    }
    try {
        const result = await loadClusterMonitor();
        if (request !== generation)
            return;
        entries.value = result.items;
        storageError.value = result.storageError;
        error.value = '';
        checkedAt.value = Date.now();
        loaded.value = true;
    }
    catch (e) {
        if (request === generation) {
            error.value = e instanceof Error ? e.message : '读取失败';
            checkedAt.value = Date.now();
        }
    }
}
watch(id, () => { topicPage.value = 1; });
onMounted(() => { renderTheme('light'); void load(true); timer = setInterval(() => { void load(); }, 10000); });
onBeforeUnmount(() => { renderTheme(currentTheme.value); generation++; clearInterval(timer); });
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['sidebar-filters']} */ ;
/** @type {__VLS_StyleScopedClasses['sidebar-filters']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-select']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-select']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-select']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-overview']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-overview']} */ ;
/** @type {__VLS_StyleScopedClasses['last-sampled']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['consumer-detail-link']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['watched-row']} */ ;
/** @type {__VLS_StyleScopedClasses['healthy']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['health-page']} */ ;
/** @type {__VLS_StyleScopedClasses['health-tabs']} */ ;
/** @type {__VLS_StyleScopedClasses['active']} */ ;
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
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-sidebar']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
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
/** @type {__VLS_StyleScopedClasses['attention']} */ ;
/** @type {__VLS_StyleScopedClasses['unhealthy']} */ ;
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
    ...{ class: "lag-monitor-link" },
    to: "/consumer-lag",
}));
const __VLS_14 = __VLS_13({
    ...{ class: "lag-monitor-link" },
    to: "/consumer-lag",
}, ...__VLS_functionalComponentArgsRest(__VLS_13));
/** @type {__VLS_StyleScopedClasses['lag-monitor-link']} */ ;
const { default: __VLS_17 } = __VLS_15.slots;
var __VLS_15;
let __VLS_18;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_19 = __VLS_asFunctionalComponent1(__VLS_18, new __VLS_18({
    ...{ class: "tools-link-button" },
    to: "/",
}));
const __VLS_20 = __VLS_19({
    ...{ class: "tools-link-button" },
    to: "/",
}, ...__VLS_functionalComponentArgsRest(__VLS_19));
/** @type {__VLS_StyleScopedClasses['tools-link-button']} */ ;
const { default: __VLS_23 } = __VLS_21.slots;
var __VLS_21;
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
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "sidebar-filters" },
    'aria-label': "集群筛选",
});
/** @type {__VLS_StyleScopedClasses['sidebar-filters']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.onlyProblems = false);
            // @ts-ignore
            [store, onlyProblems,];
        } },
    type: "button",
    ...{ class: ({ active: !__VLS_ctx.onlyProblems }) },
    'aria-pressed': (!__VLS_ctx.onlyProblems),
});
/** @type {__VLS_StyleScopedClasses['active']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.onlyProblems = true);
            // @ts-ignore
            [onlyProblems, onlyProblems, onlyProblems,];
        } },
    type: "button",
    ...{ class: ({ active: __VLS_ctx.onlyProblems }) },
    'aria-pressed': (__VLS_ctx.onlyProblems),
});
/** @type {__VLS_StyleScopedClasses['active']} */ ;
(__VLS_ctx.problemCount);
__VLS_asFunctionalElement1(__VLS_intrinsics.nav, __VLS_intrinsics.nav)({
    'aria-label': "选择监控集群",
});
for (const [cluster] of __VLS_vFor((__VLS_ctx.visibleClusters))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        key: (cluster.id),
        ...{ class: "cluster-choice" },
        ...{ class: ({ selected: cluster.id === __VLS_ctx.id }) },
        title: (__VLS_ctx.summaryTitle(cluster.id)),
    });
    /** @type {__VLS_StyleScopedClasses['cluster-choice']} */ ;
    /** @type {__VLS_StyleScopedClasses['selected']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.selectCluster(cluster.id));
                // @ts-ignore
                [onlyProblems, onlyProblems, problemCount, visibleClusters, id, summaryTitle, selectCluster,];
            } },
        type: "button",
        ...{ class: "cluster-select" },
        'aria-current': (cluster.id === __VLS_ctx.id ? 'true' : undefined),
    });
    /** @type {__VLS_StyleScopedClasses['cluster-select']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "cluster-name" },
    });
    /** @type {__VLS_StyleScopedClasses['cluster-name']} */ ;
    (cluster.config.name || cluster.config.brokers[0]);
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "cluster-health" },
        ...{ class: (__VLS_ctx.summaries[cluster.id]?.tone) },
    });
    /** @type {__VLS_StyleScopedClasses['cluster-health']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        'aria-hidden': "true",
    });
    (__VLS_ctx.summaries[cluster.id]?.label);
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    (cluster.config.brokers[0]);
    if (__VLS_ctx.summaries[cluster.id]?.sample) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-issue-links" },
            ...{ class: ({ outdated: __VLS_ctx.summaries[cluster.id]?.tone === 'unknown' }) },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-issue-links']} */ ;
        /** @type {__VLS_StyleScopedClasses['outdated']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.summaries[cluster.id]?.sample))
                        throw 0;
                    return (__VLS_ctx.selectCluster(cluster.id, 'topics'));
                    // @ts-ignore
                    [id, selectCluster, summaries, summaries, summaries, summaries,];
                } },
            type: "button",
        });
        (__VLS_ctx.summaries[cluster.id]?.topics);
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.summaries[cluster.id]?.sample))
                        throw 0;
                    return (__VLS_ctx.selectCluster(cluster.id, 'consumers'));
                    // @ts-ignore
                    [selectCluster, summaries,];
                } },
            type: "button",
        });
        (__VLS_ctx.summaries[cluster.id]?.consumers);
    }
    // @ts-ignore
    [summaries,];
}
if (__VLS_ctx.onlyProblems && !__VLS_ctx.visibleClusters.length && __VLS_ctx.store.connections.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "sidebar-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['sidebar-empty']} */ ;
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
if (__VLS_ctx.selectedSummary) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "health-overview" },
        ...{ class: (__VLS_ctx.selectedSummary.tone) },
    });
    /** @type {__VLS_StyleScopedClasses['health-overview']} */ ;
    (__VLS_ctx.selectedSummary.label);
    if (__VLS_ctx.selectedSummary.sample) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (__VLS_ctx.selectedSummary.topics);
        (__VLS_ctx.selectedSummary.consumers);
    }
}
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
        [store, store, store, onlyProblems, visibleClusters, selectedCluster, selectedCluster, error, error, storageError, storageError, status, status, status, latest, latest, latest, latest, selectedSummary, selectedSummary, selectedSummary, selectedSummary, selectedSummary, selectedSummary, entry, stale,];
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
    id: "topic-tab",
    type: "button",
    role: "tab",
    'aria-selected': "true",
    'aria-controls': "topic-panel",
    ...{ class: "active" },
});
/** @type {__VLS_StyleScopedClasses['active']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.topicProblems.length);
if (!__VLS_ctx.loaded || __VLS_ctx.stale || __VLS_ctx.error || !__VLS_ctx.entry?.config.enabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "empty-state" },
    });
    /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    (!__VLS_ctx.loaded ? '正在读取检查结果…' : '当前检查结果不可用，请等待下一次检查。');
}
else {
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
                [id, error, latest, latest, latest, entry, stale, topicProblems, topicProblems, topicProblems, loaded, loaded, visibleTopics, topicPage,];
            }
            // @ts-ignore
            [];
        }
        const __VLS_24 = AppPagination;
        // @ts-ignore
        const __VLS_25 = __VLS_asFunctionalComponent1(__VLS_24, new __VLS_24({
            page: (__VLS_ctx.topicPage),
            pageSize: (__VLS_ctx.topicPageSize),
            total: (__VLS_ctx.topicProblems.length),
        }));
        const __VLS_26 = __VLS_25({
            page: (__VLS_ctx.topicPage),
            pageSize: (__VLS_ctx.topicPageSize),
            total: (__VLS_ctx.topicProblems.length),
        }, ...__VLS_functionalComponentArgsRest(__VLS_25));
    }
}
// @ts-ignore
[topicProblems, topicPage, topicPageSize,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

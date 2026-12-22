import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useConnectionStore } from "@/stores/connection";
import { loadClusterMonitor } from "@/api/connections";
import { alertDialog } from "@/dialog";
import { currentTheme, renderTheme } from "@/theme";
const store = useConnectionStore();
const router = useRouter();
const monitor = ref({});
let healthTimer;
async function loadHealth() { try {
    monitor.value = (await loadClusterMonitor()).items;
}
catch {
    monitor.value = {};
} }
function clusterHealth(id) {
    const entry = monitor.value[id];
    const latest = entry?.samples?.at(-1);
    if (!entry?.config.enabled || !latest)
        return { label: '未知', tone: 'unknown', detail: '尚无有效检查结果' };
    const timestamp = Date.parse(latest.time);
    if (!Number.isFinite(timestamp) || Date.now() - timestamp > 420000)
        return { label: '未知', tone: 'unknown', detail: '检查结果已过期' };
    const abnormal = latest.kafkaStatus === '异常' || ['异常', '需关注'].includes(latest.status) || latest.issues?.length || latest.kafkaIssues?.length || latest.topicIssues?.length || latest.groups?.some(g => g.error || g.issues?.length);
    if (abnormal) {
        const topicCount = new Set((latest.topicIssues || []).map(issue => issue.topic)).size;
        if (topicCount)
            return { label: `Topic 异常 · ${topicCount}`, tone: 'unhealthy', detail: `点击查看 ${topicCount} 个异常 Topic 及具体原因` };
        return { label: '异常', tone: 'unhealthy', detail: '点击查看异常情况及具体原因' };
    }
    if (latest.kafkaStatus === '正常' && latest.status === '正常')
        return { label: '正常', tone: 'healthy', detail: '检查通过，点击查看详情' };
    return { label: '未知', tone: 'unknown', detail: '检查未完成或失败，暂时无法确认健康状态' };
}
function healthLabel(id) {
    const latest = monitor.value[id]?.samples?.at(-1);
    if (!latest)
        return '等待健康检查';
    return `最近检查 ${new Date(latest.time).toLocaleTimeString()}`;
}
async function openHealth(id) {
    const health = clusterHealth(id);
    const latest = monitor.value[id]?.samples?.at(-1);
    if (health.tone === 'unhealthy' && latest?.topicIssues?.length) {
        enterCluster(id, true);
        return;
    }
    if (health.tone === 'healthy') {
        enterCluster(id);
        return;
    }
    const reasons = health.tone === 'unknown' ? [health.detail] : latest?.kafkaIssues?.length ? latest.kafkaIssues : latest?.issues || [health.detail];
    await alertDialog(health.tone === 'unknown' ? '当前状态未知' : '集群异常', reasons.join('\n'));
}
onMounted(() => { void loadHealth(); healthTimer = setInterval(() => { void loadHealth(); }, 15000); });
onBeforeUnmount(() => clearInterval(healthTimer));
const pendingDeletion = ref(null);
onMounted(() => renderTheme("light"));
onBeforeUnmount(() => renderTheme(currentTheme.value));
function enterCluster(id, abnormalOnly = false) {
    const destination = abnormalOnly ? `/dashboard/topics?cluster=${encodeURIComponent(id)}&status=abnormal` : "/dashboard";
    if (!store.activate(id))
        return;
    if (!store.serverMode && ((store.usesSasl && !store.form.password) || (store.form.sshEnabled && !store.form.sshPassword))) {
        router.push({ path: "/connect", query: { id, ...(abnormalOnly ? { returnTo: destination } : {}) } });
        return;
    }
    router.push(destination);
}
function editCluster(id) {
    router.push({ path: "/connect", query: { id, mode: "edit" } });
}
function deleteCluster(id, name) {
    pendingDeletion.value = { id, name };
}
async function confirmDeleteCluster() {
    if (!pendingDeletion.value)
        return;
    try {
        await store.deleteConnection(pendingDeletion.value.id);
    }
    catch (error) {
        store.error = error instanceof Error ? error.message : String(error);
        return;
    }
    pendingDeletion.value = null;
}
function formatTime(value) {
    if (!value)
        return "尚未验证";
    return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date(value));
}
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['healthy']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['unhealthy']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['unknown']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-card-identity']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-card-top']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-card-identity']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['healthy']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['unhealthy']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['unknown']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-home-brand-nav']} */ ;
/** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.main, __VLS_intrinsics.main)({
    ...{ class: "cluster-home" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({
    ...{ class: "cluster-home-header" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-header']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "cluster-home-brand-nav" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-brand-nav']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "brand" },
});
/** @type {__VLS_StyleScopedClasses['brand']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "brand-mark" },
});
/** @type {__VLS_StyleScopedClasses['brand-mark']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
if (__VLS_ctx.store.serverMode) {
    let __VLS_0;
    /** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
    RouterLink;
    // @ts-ignore
    const __VLS_1 = __VLS_asFunctionalComponent1(__VLS_0, new __VLS_0({
        ...{ class: "cluster-health-nav" },
        to: "/health",
    }));
    const __VLS_2 = __VLS_1({
        ...{ class: "cluster-health-nav" },
        to: "/health",
    }, ...__VLS_functionalComponentArgsRest(__VLS_1));
    /** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
    const { default: __VLS_5 } = __VLS_3.slots;
    // @ts-ignore
    [store,];
    var __VLS_3;
}
let __VLS_6;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_7 = __VLS_asFunctionalComponent1(__VLS_6, new __VLS_6({
    ...{ class: "cluster-health-nav" },
    to: "/consumer-lag",
}));
const __VLS_8 = __VLS_7({
    ...{ class: "cluster-health-nav" },
    to: "/consumer-lag",
}, ...__VLS_functionalComponentArgsRest(__VLS_7));
/** @type {__VLS_StyleScopedClasses['cluster-health-nav']} */ ;
const { default: __VLS_11 } = __VLS_9.slots;
// @ts-ignore
[];
var __VLS_9;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "cluster-home-actions" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-actions']} */ ;
let __VLS_12;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_13 = __VLS_asFunctionalComponent1(__VLS_12, new __VLS_12({
    ...{ class: "tools-link-button" },
    to: "/tools",
}));
const __VLS_14 = __VLS_13({
    ...{ class: "tools-link-button" },
    to: "/tools",
}, ...__VLS_functionalComponentArgsRest(__VLS_13));
/** @type {__VLS_StyleScopedClasses['tools-link-button']} */ ;
const { default: __VLS_17 } = __VLS_15.slots;
__VLS_asFunctionalElement1(__VLS_intrinsics.svg, __VLS_intrinsics.svg)({
    viewBox: "0 0 24 24",
    'aria-hidden': "true",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.path)({
    d: "M8 6h8M8 12h8M8 18h8",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.circle)({
    cx: "4",
    cy: "6",
    r: "1",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.circle)({
    cx: "4",
    cy: "12",
    r: "1",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.circle)({
    cx: "4",
    cy: "18",
    r: "1",
});
// @ts-ignore
[];
var __VLS_15;
let __VLS_18;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_19 = __VLS_asFunctionalComponent1(__VLS_18, new __VLS_18({
    ...{ class: "add-cluster-button" },
    to: "/connect",
}));
const __VLS_20 = __VLS_19({
    ...{ class: "add-cluster-button" },
    to: "/connect",
}, ...__VLS_functionalComponentArgsRest(__VLS_19));
/** @type {__VLS_StyleScopedClasses['add-cluster-button']} */ ;
const { default: __VLS_23 } = __VLS_21.slots;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
// @ts-ignore
[];
var __VLS_21;
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "cluster-home-content" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-content']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "cluster-home-heading" },
});
/** @type {__VLS_StyleScopedClasses['cluster-home-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "eyebrow" },
});
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.h1, __VLS_intrinsics.h1)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
if (__VLS_ctx.store.serverMode && __VLS_ctx.store.legacyConnections.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
        'aria-label': "旧版连接",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.ul, __VLS_intrinsics.ul)({});
    for (const [connection] of __VLS_vFor((__VLS_ctx.store.legacyConnections))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.li, __VLS_intrinsics.li)({
            key: (connection.id),
        });
        let __VLS_24;
        /** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
        RouterLink;
        // @ts-ignore
        const __VLS_25 = __VLS_asFunctionalComponent1(__VLS_24, new __VLS_24({
            to: ({ path: '/connect', query: { legacy: connection.id } }),
        }));
        const __VLS_26 = __VLS_25({
            to: ({ path: '/connect', query: { legacy: connection.id } }),
        }, ...__VLS_functionalComponentArgsRest(__VLS_25));
        const { default: __VLS_29 } = __VLS_27.slots;
        (connection.config.name || connection.config.brokers[0]);
        // @ts-ignore
        [store, store, store,];
        var __VLS_27;
        // @ts-ignore
        [];
    }
}
if (__VLS_ctx.store.error) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        role: "alert",
    });
    (__VLS_ctx.store.error);
}
if (__VLS_ctx.store.connections.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "cluster-grid" },
    });
    /** @type {__VLS_StyleScopedClasses['cluster-grid']} */ ;
    for (const [connection] of __VLS_vFor((__VLS_ctx.store.connections))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.enterCluster(connection.id));
                    // @ts-ignore
                    [store, store, store, store, enterCluster,];
                } },
            ...{ onKeydown: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.enterCluster(connection.id));
                    // @ts-ignore
                    [enterCluster,];
                } },
            ...{ onKeydown: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.enterCluster(connection.id));
                    // @ts-ignore
                    [enterCluster,];
                } },
            key: (connection.id),
            ...{ class: "cluster-card" },
            tabindex: "0",
            role: "button",
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-card-top" },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card-top']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-card-identity" },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card-identity']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            ...{ class: "cluster-icon" },
            ...{ class: (__VLS_ctx.clusterHealth(connection.id).tone) },
            'aria-hidden': "true",
        });
        /** @type {__VLS_StyleScopedClasses['cluster-icon']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.openHealth(connection.id));
                    // @ts-ignore
                    [clusterHealth, openHealth,];
                } },
            type: "button",
            ...{ class: "cluster-health-badge" },
            ...{ class: (__VLS_ctx.clusterHealth(connection.id).tone) },
            title: (__VLS_ctx.clusterHealth(connection.id).detail),
            'aria-label': (`${connection.config.name || connection.config.brokers[0]}：${__VLS_ctx.clusterHealth(connection.id).label}，查看检查详情`),
        });
        /** @type {__VLS_StyleScopedClasses['cluster-health-badge']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({
            'aria-hidden': "true",
        });
        (__VLS_ctx.clusterHealth(connection.id).label);
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-card-controls" },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card-controls']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-card-actions" },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card-actions']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.editCluster(connection.id));
                    // @ts-ignore
                    [clusterHealth, clusterHealth, clusterHealth, clusterHealth, editCluster,];
                } },
            type: "button",
            'aria-label': (`修改 ${connection.config.name || connection.config.brokers[0] || 'Kafka 集群'}`),
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.store.connections.length))
                        throw 0;
                    return (__VLS_ctx.deleteCluster(connection.id, connection.config.name || connection.config.brokers[0] || 'Kafka 集群'));
                    // @ts-ignore
                    [deleteCluster,];
                } },
            ...{ class: "danger" },
            type: "button",
            'aria-label': (`删除 ${connection.config.name || connection.config.brokers[0] || 'Kafka 集群'}`),
        });
        /** @type {__VLS_StyleScopedClasses['danger']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "cluster-card-main" },
        });
        /** @type {__VLS_StyleScopedClasses['cluster-card-main']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({});
        (connection.config.name || connection.config.brokers[0] || "Kafka 集群");
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        (connection.config.brokers.join(" · "));
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        (__VLS_ctx.healthLabel(connection.id));
        __VLS_asFunctionalElement1(__VLS_intrinsics.footer, __VLS_intrinsics.footer)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (connection.brokerCount || connection.config.brokers.length);
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (__VLS_ctx.formatTime(connection.lastConnectedAt));
        __VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
        // @ts-ignore
        [healthLabel, formatTime,];
    }
    let __VLS_30;
    /** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
    RouterLink;
    // @ts-ignore
    const __VLS_31 = __VLS_asFunctionalComponent1(__VLS_30, new __VLS_30({
        ...{ class: "cluster-card add-card" },
        to: "/connect",
    }));
    const __VLS_32 = __VLS_31({
        ...{ class: "cluster-card add-card" },
        to: "/connect",
    }, ...__VLS_functionalComponentArgsRest(__VLS_31));
    /** @type {__VLS_StyleScopedClasses['cluster-card']} */ ;
    /** @type {__VLS_StyleScopedClasses['add-card']} */ ;
    const { default: __VLS_35 } = __VLS_33.slots;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "add-card-icon" },
    });
    /** @type {__VLS_StyleScopedClasses['add-card-icon']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    // @ts-ignore
    [];
    var __VLS_33;
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "cluster-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['cluster-empty']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "add-card-icon" },
    });
    /** @type {__VLS_StyleScopedClasses['add-card-icon']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    let __VLS_36;
    /** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
    RouterLink;
    // @ts-ignore
    const __VLS_37 = __VLS_asFunctionalComponent1(__VLS_36, new __VLS_36({
        ...{ class: "add-cluster-button" },
        to: "/connect",
    }));
    const __VLS_38 = __VLS_37({
        ...{ class: "add-cluster-button" },
        to: "/connect",
    }, ...__VLS_functionalComponentArgsRest(__VLS_37));
    /** @type {__VLS_StyleScopedClasses['add-cluster-button']} */ ;
    const { default: __VLS_41 } = __VLS_39.slots;
    // @ts-ignore
    [];
    var __VLS_39;
}
if (__VLS_ctx.pendingDeletion) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.pendingDeletion))
                    throw 0;
                return (__VLS_ctx.pendingDeletion = null);
                // @ts-ignore
                [pendingDeletion, pendingDeletion,];
            } },
        ...{ class: "app-dialog-backdrop" },
        role: "presentation",
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-backdrop']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
        ...{ class: "app-dialog" },
        role: "alertdialog",
        'aria-modal': "true",
        'aria-labelledby': "delete-cluster-title",
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "app-dialog-kicker" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-kicker']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({
        id: "delete-cluster-title",
    });
    (__VLS_ctx.pendingDeletion.name);
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    (__VLS_ctx.store.serverMode ? "将删除服务端共享配置，所有浏览器都会生效。" : "将删除本地连接配置。");
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "app-dialog-actions" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-actions']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.pendingDeletion))
                    throw 0;
                return (__VLS_ctx.pendingDeletion = null);
                // @ts-ignore
                [store, pendingDeletion, pendingDeletion,];
            } },
        type: "button",
        ...{ class: "app-dialog-cancel" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-cancel']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.confirmDeleteCluster) },
        type: "button",
        ...{ class: "app-dialog-danger" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-danger']} */ ;
}
// @ts-ignore
[confirmDeleteCluster,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

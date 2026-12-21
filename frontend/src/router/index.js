import { createRouter, createWebHashHistory } from "vue-router";
import ConnectView from "@/views/ConnectView.vue";
import { useConnectionStore } from "@/stores/connection";
import ClusterHomeView from "@/views/ClusterHomeView.vue";
const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        { path: "/", name: "clusters", component: ClusterHomeView },
        { path: "/consumer-lag", name: "consumer-lag", component: () => import("@/views/ConsumerLagView.vue") },
        { path: "/health", name: "cluster-health", component: () => import("@/views/ClusterHealthView.vue") },
        { path: "/connect", name: "connect", component: ConnectView },
        {
            path: "/tools",
            name: "tools",
            component: () => import("@/views/ToolsView.vue"),
        },
        {
            path: "/dashboard",
            component: () => import("@/views/DashboardView.vue"),
            redirect: "/dashboard/topics",
            children: [
                { path: "health", redirect: "/health" },
                {
                    path: "topics",
                    name: "topics",
                    component: () => import("@/views/TopicListView.vue"),
                    meta: { keepAlive: true },
                },
                {
                    path: "topics/:topic",
                    name: "topic-detail",
                    component: () => import("@/views/TopicDetailView.vue"),
                    meta: { keepAlive: true },
                },
                {
                    path: "consumers",
                    name: "consumers",
                    component: () => import("@/views/ConsumerListView.vue"),
                    meta: { keepAlive: true },
                },
                {
                    path: "consumers/:groupId",
                    name: "consumer-detail",
                    component: () => import("@/views/ConsumerDetailView.vue"),
                    meta: { keepAlive: true },
                },
                {
                    path: "view",
                    name: "metrics-view",
                    component: () => import("@/views/MetricsView.vue"),
                    meta: { keepAlive: true },
                },
                {
                    path: "tools",
                    name: "dashboard-tools",
                    component: () => import("@/views/ToolsView.vue"),
                    props: { embedded: true },
                    meta: { keepAlive: true },
                },
            ],
        },
    ],
});
router.beforeEach(to => {
    if (!['topics', 'topic-detail'].includes(String(to.name)) || typeof to.query.cluster !== 'string')
        return;
    const store = useConnectionStore();
    if (store.activeId !== to.query.cluster && !store.activate(to.query.cluster))
        return '/';
    if (!store.serverMode && ((store.usesSasl && !store.form.password) || (store.form.sshEnabled && !store.form.sshPassword)))
        return { path: '/connect', query: { id: to.query.cluster, returnTo: to.fullPath } };
});
export default router;

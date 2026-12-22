<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useConnectionStore } from "@/stores/connection";
import { loadClusterMonitor, type HealthMonitorEntry } from "@/api/connections";
import { alertDialog } from "@/dialog";
import { currentTheme, renderTheme } from "@/theme";

const store = useConnectionStore();
const router = useRouter();
const cards = computed(() => store.supportsDesktopMigration()
  ? [...store.connections, ...store.legacyConnections]
  : store.connections);
function isPendingMigration(id: string) {
  return store.supportsDesktopMigration() && store.serverMode && store.legacyConnections.some(item => item.id === id);
}
const monitor = ref<Record<string, HealthMonitorEntry>>({});
let healthTimer: ReturnType<typeof setInterval> | undefined;
async function loadHealth() { try { monitor.value = (await loadClusterMonitor()).items; } catch { monitor.value = {}; } }
function clusterHealth(id: string) {
 const entry = monitor.value[id];
 const latest = entry?.samples?.at(-1);
 if (!entry?.config.enabled || !latest) return { label: '未知', tone: 'unknown', detail: '尚无有效检查结果' };
 const timestamp = Date.parse(latest.time);
 if (!Number.isFinite(timestamp) || Date.now() - timestamp > 420000) return { label: '未知', tone: 'unknown', detail: '检查结果已过期' };
 const abnormal = latest.kafkaStatus === '异常' || ['异常', '需关注'].includes(latest.status) || latest.issues?.length || latest.kafkaIssues?.length || latest.topicIssues?.length || latest.groups?.some(g => g.error || g.issues?.length);
 if (abnormal) {
  const topicCount = new Set((latest.topicIssues || []).map(issue => issue.topic)).size;
  if (topicCount) return { label: `Topic 异常 · ${topicCount}`, tone: 'unhealthy', detail: `点击查看 ${topicCount} 个异常 Topic 及具体原因` };
  return { label: '异常', tone: 'unhealthy', detail: '点击查看异常情况及具体原因' };
 }
 if (latest.kafkaStatus === '正常' && latest.status === '正常') return { label: '正常', tone: 'healthy', detail: '检查通过，点击查看详情' };
 return { label: '未知', tone: 'unknown', detail: '检查未完成或失败，暂时无法确认健康状态' };
}
function healthLabel(id: string) {
 const latest = monitor.value[id]?.samples?.at(-1);
 if (!latest) return '等待健康检查';
 return `最近检查 ${new Date(latest.time).toLocaleTimeString()}`;
}
async function openHealth(id: string) {
 if (store.serverMode && !isPendingMigration(id)) {
  await router.push({ name: "cluster-health", query: { cluster: id } });
  return;
 }
 const health = clusterHealth(id);
 const latest = monitor.value[id]?.samples?.at(-1);
 if (health.tone === 'unhealthy' && latest?.topicIssues?.length) { enterCluster(id, true); return; }
 if (health.tone === 'healthy') { enterCluster(id); return; }
 const reasons = health.tone === 'unknown' ? [health.detail] : latest?.kafkaIssues?.length ? latest.kafkaIssues : latest?.issues || [health.detail];
 await alertDialog(health.tone === 'unknown' ? '当前状态未知' : '集群异常', reasons.join('\n'));
}
onMounted(() => { void loadHealth(); healthTimer = setInterval(() => { void loadHealth(); }, 15000); });
onBeforeUnmount(() => clearInterval(healthTimer));
const pendingDeletion = ref<{ id: string; name: string } | null>(null);

onMounted(() => renderTheme("light"));
onBeforeUnmount(() => renderTheme(currentTheme.value));

function enterCluster(id: string, abnormalOnly = false) {
  const destination = abnormalOnly ? `/dashboard/topics?cluster=${encodeURIComponent(id)}&status=abnormal` : "/dashboard";
  if (isPendingMigration(id)) {
    editCluster(id);
    return;
  }
  if (store.needsCredentials(id)) {
    router.push({ path: "/connect", query: { id } });
    return;
  }
  if (!store.activate(id)) return;
  if (!store.serverMode && ((store.usesSasl && !store.form.password) || (store.form.sshEnabled && !store.form.sshPassword))) {
    router.push({ path: "/connect", query: { id, ...(abnormalOnly ? { returnTo: destination } : {}) } });
    return;
  }
  router.push(destination);
}

function editCluster(id: string) {
  router.push({ path: "/connect", query: isPendingMigration(id) ? { legacy: id } : { id, mode: "edit" } });
}

function deleteCluster(id: string, name: string) {
  pendingDeletion.value = { id, name };
}

async function confirmDeleteCluster() {
  if (!pendingDeletion.value) return;
  try {
    if (isPendingMigration(pendingDeletion.value.id)) store.removeLegacy(pendingDeletion.value.id);
    else await store.deleteConnection(pendingDeletion.value.id);
  }
  catch (error) { store.error = error instanceof Error ? error.message : String(error); return; }
  pendingDeletion.value = null;
}

function formatTime(value: string) {
  if (!value) return "尚未验证";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
</script>

<template>
  <main class="cluster-home">
    <header class="cluster-home-header">
      <div class="cluster-home-brand-nav">
      <div class="brand">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <span>Kafka Tool</span>
      </div>
      <RouterLink class="cluster-health-nav" to="/consumer-lag">消费组监控</RouterLink>
      </div>
      <div class="cluster-home-actions">
        <RouterLink class="tools-link-button" to="/tools">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 6h8M8 12h8M8 18h8" />
            <circle cx="4" cy="6" r="1" />
            <circle cx="4" cy="12" r="1" />
            <circle cx="4" cy="18" r="1" />
          </svg>
          常用工具
        </RouterLink>
        <RouterLink class="add-cluster-button" to="/connect">
          <span>＋</span> 添加集群
        </RouterLink>
      </div>
    </header>

    <section class="cluster-home-content">
      <div class="cluster-home-heading">
        <span class="eyebrow">CLUSTERS</span>
        <h1>选择 Kafka 集群</h1>
        <p>选择一个已保存的集群进入管理，或添加新的连接。</p>
      </div>

      <p v-if="store.error" role="alert">{{ store.error }}</p>
      <div v-if="cards.length" class="cluster-grid">
        <article
          v-for="connection in cards"
          :key="connection.id"
          class="cluster-card"
          tabindex="0"
          role="button"
          @click="enterCluster(connection.id)"
          @keydown.enter.self="enterCluster(connection.id)"
          @keydown.space.self.prevent="enterCluster(connection.id)"
        >
          <div class="cluster-card-top">
            <div class="cluster-card-identity">
            <span class="cluster-icon" :class="clusterHealth(connection.id).tone" aria-hidden="true">
              <i></i><i></i><i></i>
            </span>
            <button type="button" class="cluster-health-badge" :class="clusterHealth(connection.id).tone" :title="clusterHealth(connection.id).detail" :aria-label="`${connection.config.name || connection.config.brokers[0]}：${clusterHealth(connection.id).label}，查看检查详情`" @click.stop="openHealth(connection.id)"><i aria-hidden="true"></i>{{ clusterHealth(connection.id).label }}</button>
            </div>
            <div class="cluster-card-controls">
              <div class="cluster-card-actions">
                <button
                  type="button"
                  :aria-label="`修改 ${connection.config.name || connection.config.brokers[0] || 'Kafka 集群'}`"
                  @click.stop="editCluster(connection.id)"
                >修改</button>
                <button
                  class="danger"
                  type="button"
                  :aria-label="`删除 ${connection.config.name || connection.config.brokers[0] || 'Kafka 集群'}`"
                  @click.stop="deleteCluster(connection.id, connection.config.name || connection.config.brokers[0] || 'Kafka 集群')"
                >删除</button>
              </div>
            </div>
          </div>
          <div class="cluster-card-main">
            <h2>{{ connection.config.name || connection.config.brokers[0] || "Kafka 集群" }}</h2>
            <p>{{ connection.config.brokers.join(" · ") }}</p>
            <p>{{ healthLabel(connection.id) }}</p>
          </div>
          <footer>
            <span>{{ connection.brokerCount || connection.config.brokers.length }} 个 Broker</span>
            <span>上次连接 {{ formatTime(connection.lastConnectedAt) }}</span>
            <b>→</b>
          </footer>
        </article>

        <RouterLink class="cluster-card add-card" to="/connect">
          <span class="add-card-icon">＋</span>
          <strong>添加 Kafka 集群</strong>
          <small>配置 Broker 与连接认证</small>
        </RouterLink>
      </div>

      <div v-else class="cluster-empty">
        <span class="add-card-icon">＋</span>
        <h2>还没有 Kafka 集群</h2>
        <p>添加第一个连接后，它会显示在这里。</p>
        <RouterLink class="add-cluster-button" to="/connect">添加集群</RouterLink>
      </div>
    </section>

    <div v-if="pendingDeletion" class="app-dialog-backdrop" role="presentation" @click.self="pendingDeletion = null">
      <section class="app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-cluster-title">
        <span class="app-dialog-kicker">删除连接</span>
        <h2 id="delete-cluster-title">删除集群“{{ pendingDeletion.name }}”？</h2>
        <p>{{ store.serverMode ? "将删除服务端共享配置，所有浏览器都会生效。" : "将删除本地连接配置。" }}不会影响 Kafka 数据。</p>
        <div class="app-dialog-actions">
          <button type="button" class="app-dialog-cancel" @click="pendingDeletion = null">取消</button>
          <button type="button" class="app-dialog-danger" @click="confirmDeleteCluster">确认删除</button>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.cluster-icon.healthy{background:#edf7ef}.cluster-icon.healthy i{background:#218652}.cluster-icon.unhealthy{background:#fff0e9}.cluster-icon.unhealthy i{background:#c04c2d}.cluster-icon.unknown{background:#f1f4f2}.cluster-icon.unknown i{background:#7c8b82}

.cluster-card-identity{display:flex;align-items:center;gap:12px;min-width:0}.cluster-card-identity .cluster-icon{flex-shrink:0}.cluster-card-top{gap:12px}.cluster-card-controls{display:flex;align-items:center;flex-shrink:0;margin-left:auto}.cluster-card-top{flex-wrap:nowrap}.cluster-card-actions{align-items:center}.cluster-health-badge{max-width:170px}@media(max-width:420px){.cluster-card-identity{gap:8px}.cluster-health-badge{font-size:11px;padding:5px 7px}}
.cluster-health-badge{display:inline-flex;align-items:center;justify-content:center;gap:7px;margin:0;padding:5px 9px;border:1px solid transparent;border-radius:16px;font-size:12px;font-weight:600;line-height:1.4;cursor:pointer;white-space:nowrap}.cluster-health-badge i{width:6px;height:6px;border-radius:50%;background:currentColor}.cluster-health-badge.healthy{color:#218652;background:#edf7ef;border-color:#d4e9da}.cluster-health-badge.unhealthy{color:#c04c2d;background:#fff0e9;border-color:#f5ccbd}.cluster-health-badge.unknown{color:#7c8b82;background:#f1f4f2;border-color:#e0e7e2}.cluster-health-badge:hover{filter:brightness(.97)}.cluster-health-badge:focus-visible{outline:2px solid #ed815e;outline-offset:3px}

.cluster-home-brand-nav{display:flex;align-items:center;gap:32px}.cluster-health-nav{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 16px;border:1px solid #f1a48e;background:#fff3ee;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;color:#bd4325;cursor:pointer;transition:background .15s,border-color .15s}.cluster-health-nav svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.cluster-health-nav:hover{color:#a9361a;background:#ffe5da;border-color:#e66a46}.cluster-health-nav:focus-visible{outline:3px solid #f5b29b;outline-offset:3px}@media(max-width:600px){.cluster-home-brand-nav{gap:8px}.cluster-health-nav{padding:0 8px}}
</style>

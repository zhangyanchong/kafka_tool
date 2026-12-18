<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useConnectionStore } from "@/stores/connection";
import { currentTheme, renderTheme } from "@/theme";

const store = useConnectionStore();
const router = useRouter();
const pendingDeletion = ref<{ id: string; name: string } | null>(null);

onMounted(() => renderTheme("light"));
onBeforeUnmount(() => renderTheme(currentTheme.value));

function enterCluster(id: string) {
  if (!store.activate(id)) return;
  if (!store.serverMode && ((store.usesSasl && !store.form.password) || (store.form.sshEnabled && !store.form.sshPassword))) {
    router.push({ path: "/connect", query: { id } });
    return;
  }
  router.push("/dashboard");
}

function editCluster(id: string) {
  router.push({ path: "/connect", query: { id, mode: "edit" } });
}

function deleteCluster(id: string, name: string) {
  pendingDeletion.value = { id, name };
}

async function confirmDeleteCluster() {
  if (!pendingDeletion.value) return;
  try { await store.deleteConnection(pendingDeletion.value.id); }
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
      <div class="brand">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <span>Kafka Tool</span>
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
      <div v-if="store.connections.length" class="cluster-grid">
        <article
          v-for="connection in store.connections"
          :key="connection.id"
          class="cluster-card"
          tabindex="0"
          role="button"
          @click="enterCluster(connection.id)"
          @keydown.enter.self="enterCluster(connection.id)"
          @keydown.space.self.prevent="enterCluster(connection.id)"
        >
          <div class="cluster-card-top">
            <span class="cluster-icon">
              <i></i><i></i><i></i>
            </span>
            <div class="cluster-card-controls">
              <span class="cluster-status"><i></i> 已保存</span>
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

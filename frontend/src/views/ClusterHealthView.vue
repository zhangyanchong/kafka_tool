<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useConnectionStore } from '@/stores/connection';
import { loadClusterMonitor, saveClusterMonitor, listConsumers, type HealthMonitorEntry } from '@/api/connections';
import AppPagination from '@/components/AppPagination.vue';
import { currentTheme, renderTheme } from '@/theme';
const store = useConnectionStore();
const router = useRouter();
function openConsumer(groupId: string) {
 if (!store.activate(id.value)) { error.value = "集群连接已不存在，请刷新集群列表"; return; }
 void router.push({ name: "consumer-detail", params: { groupId }, query: { cluster: id.value } });
}
const id = ref(store.activeId || store.connections[0]?.id || '');
const entry = ref<HealthMonitorEntry | null>(null);
const selectedCluster = computed(() => store.connections.find(c => c.id === id.value));
const error = ref(''); const storageError = ref(''); const loaded = ref(false);
const samples = computed(() => entry.value?.samples || []);
const latest = computed(() => samples.value.at(-1));
const stale = computed(() => latest.value ? Date.now() - Date.parse(latest.value.time) > 420000 : false);
const status = computed(() => !loaded.value ? '加载中' : !entry.value?.config.enabled ? '未开启' : stale.value || error.value ? '未知' : !latest.value ? '检查中' : latest.value.kafkaStatus || '等待下次检查');
const topicProblems = computed(() => {
 const grouped = new Map<string, string[]>();
 for (const item of latest.value?.topicIssues || []) {
  const problems = grouped.get(item.topic) || []; problems.push(item.problem); grouped.set(item.topic, problems);
 }
 return Array.from(grouped, ([topic, problems]) => ({ topic, problems }));
});
const activeTab = ref<'topics' | 'consumers'>('topics');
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
const showPicker = ref(false); const pickerLoading = ref(false); const pickerSaving = ref(false);
const pickerError = ref(''); const pickerSearch = ref(''); const pickerOptions = ref<string[]>([]); const picked = ref<string[]>([]);
const filteredOptions = computed(() => pickerOptions.value.filter(name => name.toLowerCase().includes(pickerSearch.value.toLowerCase())));
let pickerGeneration = 0;
async function openPicker() {
 showPicker.value = true; pickerLoading.value = true; pickerError.value = ''; pickerSearch.value = ''; picked.value = [...watchedGroups.value];
 const target = id.value; const request = ++pickerGeneration;
 pickerOptions.value = [...picked.value];
 try {
  const cluster = selectedCluster.value; if (!cluster) throw new Error('请先选择集群');
  const result = await listConsumers({ ...cluster.config, connectionId: target });
  if (request !== pickerGeneration || target !== id.value) return;
  pickerOptions.value = [...new Set([...picked.value, ...result.items.map(g => g.groupId)])].sort();
 } catch(e) { if (request === pickerGeneration) pickerError.value = e instanceof Error ? e.message : '消费组读取失败'; }
 finally { if (request === pickerGeneration) pickerLoading.value = false; }
}
function closePicker() { if (pickerSaving.value) return; pickerGeneration++; showPicker.value = false; }
async function savePicked() {
 if (picked.value.length > 50) { pickerError.value = '最多关注 50 个消费组'; return; }
 pickerSaving.value = true; pickerError.value = ''; const target = id.value; generation++;
 try {
  const result = await saveClusterMonitor(target, { enabled: true, expectedBrokers: entry.value?.config.expectedBrokers ?? selectedCluster.value?.brokerCount ?? 0, lagThreshold: 10000, groups: [...picked.value] });
  if (target === id.value) { entry.value = result; consumerPage.value = 1; showPicker.value = false; }
 } catch(e) { pickerError.value = e instanceof Error ? e.message : '保存失败'; }
 finally { pickerSaving.value = false; }
}
watch(() => consumerProblems.value.length, total => { consumerPage.value = Math.min(consumerPage.value, Math.max(1, Math.ceil(total / 5))); });
const topicPage = ref(1);
const topicPageSize = 5;
const visibleTopics = computed(() => topicProblems.value.slice((topicPage.value - 1) * topicPageSize, topicPage.value * topicPageSize));
watch(() => topicProblems.value.length, total => { topicPage.value = Math.min(topicPage.value, Math.max(1, Math.ceil(total / topicPageSize))); });
let timer: ReturnType<typeof setInterval> | undefined;
let generation = 0;
async function load(reset = false) {
 if (pickerSaving.value) return;
 const request = ++generation; const target = id.value; if (!target) return;
 if (reset) { loaded.value = false; entry.value = null; error.value = ""; storageError.value = ""; }
 try { const result = await loadClusterMonitor(target); if (request !== generation) return;
 entry.value = result.items[target] || null; storageError.value = result.storageError; error.value = '';
 loaded.value = true;
 } catch (e) { if (request === generation) error.value = e instanceof Error ? e.message : '读取失败'; }
}
watch(id, () => { closePicker(); consumerPage.value = 1; topicPage.value = 1; void load(true); });
onMounted(() => { renderTheme('light'); void load(true); timer = setInterval(() => { void load(); }, 10000); });
onBeforeUnmount(() => { renderTheme(currentTheme.value); generation++; pickerGeneration++; clearInterval(timer); });
</script>
<template>
 <main class="cluster-home">
 <header class="cluster-home-header">
  <div class="health-brand-nav"><RouterLink class="brand" to="/"><span class="brand-mark"><i></i><i></i><i></i></span><span>Kafka Tool</span></RouterLink><RouterLink class="health-current" to="/health">集群健康</RouterLink></div>
  <RouterLink class="tools-link-button" to="/">返回集群列表</RouterLink>
 </header>
 <div class="health-layout">
 <aside class="cluster-sidebar">
  <div class="cluster-sidebar-heading"><strong>Kafka 集群</strong><span>{{ store.connections.length }}</span></div>
  <nav aria-label="选择监控集群">
   <button v-for="cluster in store.connections" :key="cluster.id" type="button" class="cluster-choice" :class="{ selected: cluster.id === id }" :aria-current="cluster.id === id ? 'true' : undefined" :disabled="pickerSaving" @click="id = cluster.id">
    <span class="cluster-choice-icon" aria-hidden="true">▥</span><span class="cluster-choice-info"><strong>{{ cluster.config.name || cluster.config.brokers[0] }}</strong><small>{{ cluster.config.brokers[0] }}</small></span><span v-if="cluster.id === id" aria-hidden="true">›</span>
   </button>
  </nav>
  <p v-if="!store.connections.length" class="sidebar-empty">暂无集群，请先添加连接。</p>
 </aside>
 <section class="health-page">
  <header><span class="eyebrow">CLUSTER HEALTH</span><h1>{{ selectedCluster?.config.name || selectedCluster?.config.brokers[0] || '集群健康' }}</h1><p>查看 Kafka 状态，按分类查看 Topic 和关注消费组的异常。</p></header>
  <p v-if="!store.serverMode">后台监控需要服务端保存的连接。现有 Topic 监控仍可正常使用。</p>

  <p v-if="error" role="alert" class="error">{{ error }}</p><p v-if="storageError" role="alert" class="error">{{ storageError }}</p>
  <section class="kafka-status" role="status"><span>Kafka</span><strong :class="{ healthy: status === '正常', unhealthy: status === '异常' }">{{ status }}</strong><span class="last-sampled">最后更新时间：{{ latest ? new Date(latest.time).toLocaleString() : '尚未更新' }}</span></section>
  <ul v-if="entry?.config.enabled && !stale && latest?.kafkaIssues?.length" class="error"><li v-for="problem in latest.kafkaIssues" :key="problem">{{ problem }}</li></ul>
  <section class="panel monitor-panel">
   <div class="tab-toolbar">
    <div class="health-tabs" role="tablist" aria-label="异常分类">
     <button id="topic-tab" type="button" role="tab" :aria-selected="activeTab === 'topics'" aria-controls="topic-panel" :class="{ active: activeTab === 'topics' }" @click="activeTab = 'topics'">Topic 异常 <span>{{ topicProblems.length }}</span></button>
     <button id="consumer-tab" type="button" role="tab" :aria-selected="activeTab === 'consumers'" aria-controls="consumer-panel" :class="{ active: activeTab === 'consumers' }" @click="activeTab = 'consumers'">消费组异常 <span>{{ consumerProblems.length }}</span></button>
    </div>
    <button v-if="activeTab === 'consumers'" type="button" class="watch-button" :disabled="!loaded || pickerSaving" @click="openPicker">关注消费组</button>
   </div>
   <p v-if="!loaded || stale || error || !entry?.config.enabled" class="empty-state">{{ !loaded ? '正在读取检查结果…' : '当前检查结果不可用，请等待下一次检查。' }}</p>
   <div v-else-if="activeTab === 'topics'" id="topic-panel" role="tabpanel" aria-labelledby="topic-tab">
    <p v-if="!latest || !latest.topicIssues" class="empty-state">等待首次检查结果…</p>
    <p v-else-if="!topicProblems.length && latest.kafkaStatus !== '正常'" class="empty-state">Kafka 检查未通过，暂时无法确认 Topic 状态。</p>
    <p v-else-if="!topicProblems.length" class="empty-state">暂无 Topic 异常</p>
    <template v-else><details v-for="item in visibleTopics" :key="`${id}-${topicPage}-${item.topic}`" class="topic-problem"><summary><strong>{{ item.topic }}</strong><span class="problem-count">{{ item.problems.length }} 项问题 · 点击展开</span></summary><ul><li v-for="problem in item.problems" :key="problem">{{ problem }}</li></ul></details>
    <AppPagination v-model:page="topicPage" :page-size="topicPageSize" :total="topicProblems.length" /></template>
   </div>
   <div v-else id="consumer-panel" role="tabpanel" aria-labelledby="consumer-tab">
    <p v-if="!watchedGroups.length" class="empty-state">选择需要关注的消费组，自动检查积压增长和消费者离线。</p>
    <template v-else><p class="watch-note">已关注 {{ watchedGroups.length }} 个消费组 · 连续确认后才提示异常</p>
     <div class="watched-summary"><div v-for="g in watchedStatus" :key="g.id" class="watched-row"><button type="button" class="consumer-detail-link" :aria-label="`查看 ${g.id} 消费组详情`" @click.stop.prevent="openConsumer(g.id)">{{ g.id }} <span aria-hidden="true">↗</span></button><span :class="{ healthy: g.label === '暂无异常' }">{{ g.label }}</span><small v-if="g.result && !g.result.error">{{ g.result.members }} 个在线消费者 · 积压 {{ g.result.lag.toLocaleString() }} 条</small></div></div>
     <p v-if="consumerPending" class="empty-state">已保存关注，正在安排检查，请稍候…</p>
     <p v-else-if="!consumerProblems.length" class="empty-state">暂无消费组异常</p>
     <details v-for="g in visibleConsumers" :key="`${id}-${consumerPage}-${g.id}`" class="topic-problem"><summary><button type="button" class="consumer-detail-link" :aria-label="`查看 ${g.id} 消费组详情`" @click.stop.prevent="openConsumer(g.id)">{{ g.id }} <span aria-hidden="true">↗</span></button><span class="consumer-badge">{{ g.error ? '检查失败' : g.issues?.join(' · ') }}</span></summary><p v-if="g.error">{{ g.error }}，无法确认消费状态。</p><template v-else><p>当前积压：{{ g.lag.toLocaleString() }} 条 · 在线消费者：{{ g.members }} 个</p><p>最近检查：{{ latest ? new Date(latest.time).toLocaleString() : '—' }}</p></template></details>
     <AppPagination v-if="consumerProblems.length" v-model:page="consumerPage" :page-size="5" :total="consumerProblems.length" />
    </template>
   </div>
  </section>
 </section>
 </div>
 <div v-if="showPicker" class="picker-backdrop" @click.self="closePicker" @keydown.esc="closePicker">
  <section class="group-picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" tabindex="-1">
   <header><div><h2 id="picker-title">关注消费组</h2><p>只检查选中的消费组，最多 50 个。</p></div><button type="button" aria-label="关闭" :disabled="pickerSaving" @click="closePicker">×</button></header>
   <input v-model="pickerSearch" aria-label="搜索消费组" placeholder="搜索消费组名称" :disabled="pickerSaving" />
   <p v-if="pickerError" role="alert" class="error">{{ pickerError }}</p>
   <div class="picker-options"><p v-if="pickerLoading">正在读取消费组…</p><p v-else-if="!filteredOptions.length">没有匹配的消费组</p>
    <label v-for="name in filteredOptions" :key="name"><input v-model="picked" type="checkbox" :value="name" :disabled="pickerSaving || (!picked.includes(name) && picked.length >= 50)" /><span>{{ name }}</span></label>
   </div>
   <footer><span>已选 {{ picked.length }} / 50</span><button type="button" :disabled="pickerSaving" @click="closePicker">取消</button><button type="button" class="save-picker" :disabled="pickerSaving || pickerLoading" @click="savePicked">{{ pickerSaving ? '保存中…' : '保存关注' }}</button></footer>
  </section>
 </div>
 </main>
</template>
<style scoped>
.kafka-status{flex-wrap:wrap}.last-sampled{margin-left:auto;font-size:12px;color:#718078;font-weight:400}@media(max-width:600px){.last-sampled{flex-basis:100%;margin-left:0}}

.health-page .consumer-detail-link{display:inline-flex;align-items:center;gap:6px;padding:0;background:transparent;color:#c24b2b;border:0;border-radius:2px;font:inherit;font-weight:600;text-align:left;overflow-wrap:anywhere;cursor:pointer;text-decoration:underline;text-underline-offset:3px}.health-page .consumer-detail-link:hover{color:#92351d}.health-page .consumer-detail-link:focus-visible{outline:2px solid #e78361;outline-offset:4px}

.watched-summary{max-height:180px;overflow:auto;border:1px solid #e3ebe5;border-radius:8px;margin:14px 0}.watched-row{display:flex;align-items:center;gap:14px;padding:10px 14px;font-size:12px;border-bottom:1px solid #edf1ee;flex-wrap:wrap}.watched-row:last-child{border:0}.watched-row strong{overflow-wrap:anywhere}.watched-row small{color:#718078}.watched-row>span{color:#b56a14}.watched-row>span.healthy{color:#218652}

.tab-toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid #e2e9e4;padding-bottom:14px}.health-tabs{display:flex;gap:8px}.health-page .health-tabs button{display:flex;align-items:center;gap:8px;background:transparent;color:#718078;padding:10px 12px;border-radius:8px;font-weight:600}.health-page .health-tabs button.active{color:#bd4325;background:#fff0e9}.health-tabs button span{font-size:12px;padding:2px 7px;background:#edf1ee;border-radius:12px}.health-page .watch-button{background:#fff;border:1px solid #e2a58f;color:#bd4325;font-size:13px}.empty-state{text-align:center;padding:40px 12px;font-size:14px}.watch-note{font-size:12px}.consumer-badge{display:inline-block;margin-left:12px;color:#b56a14;font-size:12px}.picker-backdrop{position:fixed;inset:0;z-index:1000;background:#15241c66;display:grid;place-items:center;padding:20px}.group-picker{width:min(540px,100%);max-height:85vh;display:flex;flex-direction:column;background:#fff;border-radius:16px;padding:24px;box-shadow:0 24px 80px #16251d33;color:#24372a}.group-picker header{display:flex;justify-content:space-between;align-items:start}.group-picker h2{margin:0;font-size:21px}.group-picker p{font-size:13px;color:#718078}.group-picker button{width:auto;padding:9px 14px;background:#f5f8f5;border:1px solid #d5e0d9;border-radius:8px;color:#435149;cursor:pointer}.group-picker button:disabled{opacity:.5;cursor:default}.group-picker>input{padding:12px;border:1px solid #d5e0d9;border-radius:8px;font:inherit;background:#fff;color:#24372a}.picker-options{overflow:auto;min-height:120px;max-height:40vh;margin:16px 0}.picker-options label{display:flex;align-items:center;gap:12px;padding:12px 8px;border-bottom:1px solid #edf1ee;cursor:pointer}.picker-options input[type=checkbox]{width:17px;height:17px;min-height:0;margin:0;flex:none;accent-color:#ee6540}.picker-options label span{font-size:13px;overflow-wrap:anywhere}.group-picker footer{display:flex;gap:10px;align-items:center;border-top:1px solid #e2e9e4;padding-top:16px}.group-picker footer>span{margin-right:auto;font-size:13px;color:#718078}.group-picker .save-picker{background:#ef643f;border-color:#ef643f;color:#fff}@media(max-width:700px){.tab-toolbar{flex-wrap:wrap}.health-page .health-tabs button{font-size:12px;padding:9px}.consumer-badge{margin:8px 0;display:block}}

.health-layout{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:calc(100vh - 78px)}
.cluster-sidebar{padding:28px 16px;background:#fbfdfc;border-right:1px solid #dce5df;position:sticky;top:0;align-self:start;height:calc(100vh - 78px);overflow:auto}
.cluster-sidebar-heading{display:flex;align-items:center;justify-content:space-between;padding:0 12px 20px;color:#46564c;font-size:13px}.cluster-sidebar-heading>span{font-size:12px;border-radius:12px;background:#edf2ee;padding:3px 9px}
.cluster-sidebar nav{display:grid;gap:8px}.cluster-choice{display:flex;align-items:center;gap:12px;width:100%;padding:14px 12px;background:transparent;border:1px solid transparent;border-radius:10px;text-align:left;color:#4b5c50;cursor:pointer}.cluster-choice:hover{background:#f0f5f1}.cluster-choice.selected{background:#fff0e9;border-color:#f5c7b7;color:#bc4526}.cluster-choice:focus-visible{outline:2px solid #ed815e;outline-offset:2px}.cluster-choice:disabled{opacity:.6;cursor:wait}.cluster-choice-icon{font-size:22px}.cluster-choice-info{display:grid;gap:5px;flex:1;min-width:0}.cluster-choice-info strong{font-size:14px;overflow-wrap:anywhere}.cluster-choice-info small{font-size:11px;color:#819086;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sidebar-empty{padding:12px;color:#718078;font-size:13px}
.health-layout>.health-page{width:100%;max-width:1200px;margin:0 auto;padding:36px 40px;min-width:0}.health-page h1{margin:12px 0}.health-page .panel{background:#fff}.health-page .monitor-actions button{min-width:100px;font-size:13px}.health-page .monitor-actions{margin:20px 0}.health-page .kafka-status{padding:22px 24px}.health-page .panel h2{font-size:20px;margin:0 0 12px}
@media(max-width:760px){.health-layout{grid-template-columns:190px minmax(0,1fr)}.cluster-sidebar{padding:24px 10px}.health-layout>.health-page{padding:24px 20px}}@media(max-width:520px){.health-layout{grid-template-columns:1fr}.cluster-sidebar{position:static;height:auto;border-right:0;border-bottom:1px solid #dce5df;padding:16px}.cluster-sidebar nav{display:flex;overflow:auto}.cluster-choice{min-width:160px;width:auto}.cluster-sidebar-heading{padding-bottom:12px}.health-layout>.health-page{padding:24px 16px}}

.panel h2 small{font-size:14px;font-weight:400;color:#718078}.topic-problem summary{cursor:pointer;overflow-wrap:anywhere}.problem-count{display:inline-block;margin-left:14px;font-size:13px;color:#9c6423}.topic-problem[open] .problem-count{font-size:0}.topic-problem[open] .problem-count::after{content:'点击收起';font-size:13px}.panel :deep(.pagination button){padding:0;background:#fff;color:#435149;border:1px solid #d1dbd4}.panel :deep(.pagination button.active){background:#fff0eb;color:#bd4325;border-color:#f1a48e}.panel :deep(.pagination){margin-top:16px}

.kafka-status{display:flex;align-items:center;gap:20px;padding:24px;background:#fff;border:1px solid #d5e0d9;border-radius:12px}.kafka-status strong{font-size:24px}.topic-problem{padding:16px 0;border-bottom:1px solid #e0e7e2}.topic-problem:last-child{border:0}.topic-problem ul{margin:10px 0 0;padding-left:22px;line-height:1.8}

.monitor-actions{display:flex;align-items:center;gap:16px;margin:24px 0}.health-page .monitor-actions button{width:auto;min-width:130px}.healthy{color:#218652}.attention{color:#b37513}.unhealthy{color:#c43f2b}summary{cursor:pointer;font-weight:600}.scope-note{font-size:13px}

.health-brand-nav{display:flex;align-items:center;gap:32px}.health-brand-nav .brand{text-decoration:none;color:inherit}.health-current{display:inline-flex;align-items:center;min-height:40px;padding:0 16px;color:#d94e2b;background:#fff0eb;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600}.health-page .monitor-toggle{display:block}.health-page .monitor-toggle span{display:flex;align-items:center;justify-content:flex-start;gap:10px}.health-page .monitor-toggle input{width:18px;height:18px;min-height:0;margin:0;flex:none}@media(max-width:600px){.health-brand-nav{gap:8px}.health-current{padding:0 8px}}

.health-page{max-width:1200px;margin:auto;padding:32px}.health-page h1{font-size:32px}.health-page p{color:var(--text-muted,#718078);line-height:1.7}.health-page label{display:grid;gap:8px;margin:14px 0}.health-page input:not([type=checkbox]),select,textarea{font:inherit;color:inherit;background:var(--surface,#fff);border:1px solid #cbd7d0;border-radius:8px;padding:10px;max-width:100%}.health-page form,.panel{padding:22px;border:1px solid #d5e0d9;border-radius:12px;margin:20px 0}.health-page button{padding:10px 18px;border:0;border-radius:8px;background:#ff603d;color:white;cursor:pointer}.health-page button:disabled{opacity:.5}.health-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.health-stats article{border:1px solid #d5e0d9;border-radius:10px;padding:20px;display:grid;gap:12px}.health-stats strong{font-size:24px}.table-scroll{overflow:auto}table{width:100%;border-collapse:collapse}td,th{padding:12px;text-align:left;border-bottom:1px solid #d5e0d9}.error{color:#c43f2b!important}@media(max-width:700px){.health-stats{grid-template-columns:1fr}.health-page{padding:16px}}
</style>

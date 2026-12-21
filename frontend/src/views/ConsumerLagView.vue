<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ConsumerLagChart from '@/components/ConsumerLagChart.vue';
import { loadBackgroundLag, saveBackgroundLag, listLagGroups, type ConnectionPayload } from '@/api/connections';
import { useConnectionStore } from '@/stores/connection';
import { decodeLagLayout, lagColors, lagTargetKey, uniqueLagTargets, type LagPanel, type LagPoint, type LagTarget } from '@/utils/lagMonitor';
import { currentTheme, renderTheme } from '@/theme';
const store = useConnectionStore();
const storageKey = 'kafka-tool.consumer-lag-layout.v1';
const newPanel = (): LagPanel => ({ id: crypto.randomUUID(), targets: [], interval: 10, range: 5, enabled: false });
const panels = ref<LagPanel[]>([newPanel()]);
const now = ref(Date.now());
const savedPanels = ref<LagPanel[]>([]);
const panelHistory = ref<Record<string, Record<string, LagPoint[]>>>({});
const panelSteps = ref<Record<string, number>>({});
const savingPanel = ref<string | null>(null);
const message = ref(''), storageMessage = ref('');
const history = ref<Record<string, LagPoint[]>>({});
const targets = computed(() => uniqueLagTargets(panels.value));
const ready = ref(false), saving = ref(false), fetching = ref(false);
const revision = ref(0), serverError = ref('');
const normalizePanel = (panel: LagPanel): LagPanel => ({ id: panel.id, name: panel.name?.trim() || '', targets: panel.targets.map(t => ({ ...t })), interval: panel.interval || 10, range: panel.range || 5, enabled: !!panel.enabled });
const panelSignature = (panel: LagPanel) => JSON.stringify(normalizePanel(panel));
const savedPanel = (panel: LagPanel) => savedPanels.value.find(p => p.id === panel.id);
const panelDirty = (panel: LagPanel) => !savedPanel(panel) || panelSignature(panel) !== panelSignature(savedPanel(panel)!);
const panelRunning = (panel: LagPanel) => !!savedPanel(panel)?.enabled;
const runningCount = computed(() => savedPanels.value.filter(p => p.enabled).length);
const chartTime = computed(() => now.value);
const pollSeconds = computed(() => Math.min(10, ...savedPanels.value.filter(p => p.enabled).map(p => p.interval || 10)));
const displayName = (panel: LagPanel) => panel.name || `图表 ${panels.value.findIndex(p => p.id === panel.id) + 1}`;
let timer: ReturnType<typeof setInterval> | undefined;
let backgroundController: AbortController | undefined;
let loadGeneration = 0, disposed = false, lastPoll = 0;
const lastUpdated = computed(() => {
 let latest = 0;
 for (const points of Object.values(panelHistory.value).flatMap(value => Object.values(value))) if (points.at(-1)?.time! > latest) latest = points.at(-1)!.time;
 return latest ? new Date(latest).toLocaleTimeString('zh-CN', { hour12: false }) : '尚未采样';
});
const clusterName = (id: string) => store.connections.find(c => c.id === id)?.config.name || store.connections.find(c => c.id === id)?.config.brokers[0] || '集群已移除';
const targetName = (target: LagTarget) => `${clusterName(target.clusterId)} / ${target.groupId}`;
const color = (target: LagTarget) => lagColors[Math.max(0, targets.value.findIndex(t => lagTargetKey(t) === lagTargetKey(target))) % lagColors.length];
function series(panel: LagPanel) {
 return panel.targets.map(target => ({ key: lagTargetKey(target), name: targetName(target), color: color(target), points: panelHistory.value[panel.id]?.[lagTargetKey(target)] || history.value[lagTargetKey(target)] || [] }));
}
function payload(clusterId: string): ConnectionPayload | undefined {
 const saved = store.connections.find(c => c.id === clusterId);
 if (!saved) return undefined;
 return { ...(store.activeId === clusterId ? store.form : saved.config), connectionId: store.serverMode ? clusterId : undefined };
}
function markEdited(note = '当前图表已修改，点击该图表的“保存设置”生效。') { message.value = note; }
async function loadBackend(force = false) {
 if (fetching.value || saving.value || disposed) return;
 const request = ++loadGeneration; fetching.value = true; lastPoll = Date.now();
 const controller = new AbortController(); backgroundController = controller;
 const timeout = setTimeout(() => controller.abort(), 15000);
 try {
  const result = await loadBackgroundLag(5, controller.signal, Object.fromEntries(panels.value.map(p => [p.id, p.range || 5])));
  if (disposed || request !== loadGeneration || result.config.revision < revision.value) return;
  const incoming = result.config.panels.map(normalizePanel);
  if (force || (!ready.value && incoming.length)) panels.value = incoming.length ? incoming : [newPanel()];
  else {
   const before = new Set(savedPanels.value.map(p => p.id));
   const next = new Map(incoming.map(p => [p.id, p]));
   panels.value = panels.value.flatMap(panel => panelDirty(panel) ? [panel] : next.has(panel.id) ? [next.get(panel.id)!] : before.has(panel.id) ? [] : [panel]);
   const existing = new Set(panels.value.map(p => p.id));
   panels.value.push(...incoming.filter(p => !existing.has(p.id)));
   if (!panels.value.length) panels.value = [newPanel()];
  }
  savedPanels.value = incoming.map(normalizePanel); revision.value = result.config.revision;
  history.value = result.history; panelHistory.value = result.panelHistory || {}; panelSteps.value = result.panelSteps || {}; now.value = result.now;
  storageMessage.value = result.storageError; serverError.value = ''; ready.value = true;
 } catch (reason) { if (!disposed && request === loadGeneration) serverError.value = reason instanceof Error && reason.name !== 'AbortError' ? reason.message : '后台历史读取超时'; }
 finally { clearTimeout(timeout); if (request === loadGeneration) fetching.value = false; }
}
async function persistPanels(next: LagPanel[]) {
 backgroundController?.abort(); loadGeneration++; fetching.value = false;
 const result = await saveBackgroundLag({ version: 2, enabled: next.some(p => p.enabled), interval: 10, panels: next.map(normalizePanel), revision: revision.value });
 revision.value = result.config.revision; savedPanels.value = result.config.panels.map(normalizePanel);
 return result.config.panels;
}
async function savePanel(panel: LagPanel, enabled = !!panel.enabled) {
 if (saving.value || !ready.value) return;
 if (enabled && !panel.targets.length) { message.value = '请先为此图表添加消费组。'; return; }
 const proposal = normalizePanel({ ...panel, enabled });
 const currentSignature = panelSignature(panel);
 const next = savedPanels.value.some(p => p.id === panel.id) ? savedPanels.value.map(p => p.id === panel.id ? proposal : p) : [...savedPanels.value, proposal];
 saving.value = true; savingPanel.value = panel.id;
 try {
  await persistPanels(next);
  if (panelSignature(panel) === currentSignature) Object.assign(panel, proposal);
  message.value = `${displayName(panel)}：已保存，${enabled ? '后台持续采样，关闭页面后仍会继续' : '已停止采样，保留历史数据'}。其他图表不受影响。`;
  serverError.value = '';
 } catch (reason) { serverError.value = reason instanceof Error ? reason.message : '此图表保存失败'; }
 finally { saving.value = false; savingPanel.value = null; void loadBackend(); }
}
function changeInterval(panel: LagPanel, seconds: number) { panel.interval = seconds; markEdited('此图表采样间隔已修改，点击此图表的“保存设置”生效。'); }
function addPanel() {
 if (panels.value.length >= 10) { message.value = '最多创建 10 张图表。'; return; }
 panels.value.push(newPanel());
}
async function removePanel(panelId: string) {
 if (saving.value) return;
 saving.value = true;
 try {
  if (savedPanels.value.some(p => p.id === panelId)) await persistPanels(savedPanels.value.filter(p => p.id !== panelId));
  panels.value = panels.value.filter(p => p.id !== panelId);
  if (!panels.value.length) panels.value = [newPanel()];
  pruneHistory(); message.value = '图表已移除；其他图表继续按各自设置运行。';
 } catch (reason) { serverError.value = reason instanceof Error ? reason.message : '移除失败'; }
 finally { saving.value = false; void loadBackend(); }
}
function pruneHistory() { const keys = new Set(targets.value.map(lagTargetKey)); for (const key of Object.keys(history.value)) if (!keys.has(key)) delete history.value[key]; }
function removeTarget(panel: LagPanel, target: LagTarget) { markEdited(); panel.targets = panel.targets.filter(t => lagTargetKey(t) !== lagTargetKey(target)); pruneHistory(); }
const picker = ref<string | null>(null), pickerCluster = ref(''), search = ref(''), options = ref<string[]>([]), optionsLoading = ref(false), pickerError = ref('');
const draft = ref<LagTarget[]>([]);
const optionCache = new Map<string, string[]>();
let optionController: AbortController | undefined;
let optionGeneration = 0;
const matchingOptions = computed(() => options.value.filter(name => name.toLowerCase().includes(search.value.trim().toLowerCase())).slice(0, 200));
const isPicked = (groupId: string) => draft.value.some(t => t.clusterId === pickerCluster.value && t.groupId === groupId);
function togglePicked(groupId: string) {
 const target = { clusterId: pickerCluster.value, groupId };
 if (isPicked(groupId)) draft.value = draft.value.filter(t => lagTargetKey(t) !== lagTargetKey(target));
 else if (draft.value.length < 10) draft.value.push(target);
}
async function loadOptions(force = false) {
 const clusterId = pickerCluster.value; const config = payload(clusterId);
 optionController?.abort(); const request = ++optionGeneration;
 options.value = []; pickerError.value = ''; optionsLoading.value = false;
 if (!config) return;
 if (!force && optionCache.has(clusterId)) { options.value = optionCache.get(clusterId)!; return; }
 optionsLoading.value = true;
 const controller = new AbortController(); optionController = controller;
 const timeout = setTimeout(() => controller.abort(), 15000);
 try {
  const result = await listLagGroups(config, controller.signal);
  if (request !== optionGeneration || !picker.value) return;
  options.value = [...new Set(result.items)].sort(); optionCache.set(clusterId, options.value);
 } catch (reason) { if (request === optionGeneration) pickerError.value = reason instanceof Error && reason.name !== 'AbortError' ? reason.message : '消费组列表读取超时，请重试'; }
 finally { clearTimeout(timeout); if (request === optionGeneration) optionsLoading.value = false; }
}
function openPicker(panel: LagPanel) {
 picker.value = panel.id; draft.value = panel.targets.map(t => ({ ...t })); search.value = ''; pickerError.value = '';
 const initial = panel.targets.find(t => payload(t.clusterId))?.clusterId || (store.activeId && payload(store.activeId) ? store.activeId : store.connections[0]?.id || '');
 if (pickerCluster.value !== initial) pickerCluster.value = initial;
 else void loadOptions();
}
function closePicker() { optionGeneration++; optionController?.abort(); picker.value = null; }
function savePicker() {
 const panel = panels.value.find(p => p.id === picker.value); if (!panel) return;
 const proposed = panels.value.map(p => p.id === panel.id ? { ...p, targets: draft.value } : p);
 if (uniqueLagTargets(proposed).length > 50) { pickerError.value = '总共最多监控 50 个不同的消费组。'; return; }
 markEdited('消费组已添加，点击“保存并后台监控”开始后台采样和存储。'); panel.targets = draft.value.map(t => ({ ...t }));
 
 pruneHistory(); closePicker();
}
watch(pickerCluster, () => { search.value = ''; if (picker.value) void loadOptions(); });
watch(panels, () => {
 try { localStorage.setItem(storageKey, JSON.stringify({ panels: panels.value, interval: 10 })); }
 catch { storageMessage.value = '浏览器无法保存布局，下次打开需要重新选择。'; }
}, { deep: true });
watch(() => panels.value.map(p => `${p.id}:${p.range}`).join('|'), () => { if (ready.value) { backgroundController?.abort(); loadGeneration++; fetching.value = false; void loadBackend(); } });
function visibility() { if (!document.hidden) void loadBackend(); }
onMounted(() => {
 renderTheme('light');
 try { const saved = decodeLagLayout(localStorage.getItem(storageKey)); if (saved) { panels.value = saved.panels.map(p => normalizePanel({ ...p, interval: p.interval || saved.interval })); } } catch { /* Empty layout is usable without browser storage. */ }
 void loadBackend();
 timer = setInterval(() => { if (!document.hidden && Date.now() - lastPoll >= Math.max(1000, pollSeconds.value * 1000)) void loadBackend(); }, 1000);
 document.addEventListener('visibilitychange', visibility);
});
onBeforeUnmount(() => { disposed = true; loadGeneration++; backgroundController?.abort(); clearInterval(timer); closePicker(); document.removeEventListener('visibilitychange', visibility); renderTheme(currentTheme.value); });
</script>

<template>
 <main class="cluster-home consumer-lag-home">
  <header class="cluster-home-header"><div class="lag-brand-nav"><RouterLink class="brand" to="/"><span class="brand-mark"><i></i><i></i><i></i></span>Kafka Tool</RouterLink><span class="lag-current">消费组监控</span></div><RouterLink class="tools-link-button" to="/">返回集群列表</RouterLink></header>
  <section class="consumer-lag-page">
   <header class="lag-page-heading"><div><span class="eyebrow">CONSUMER GROUP LAG</span><h1>消费组积压监控</h1><p>自己选择集群与消费组，查看积压数量随时间的变化。</p></div><span class="readonly-pill"><i></i>只读采样</span></header>
   <div class="lag-monitor-toolbar"><span class="monitor-state" :class="{ live: runningCount > 0 }"><i></i>{{ ready ? `${runningCount} 张图表后台运行中` : '连接后台中' }}</span><div class="lag-monitor-actions"><button :disabled="saving" @click="loadBackend(true)">重新加载</button><button class="add-chart" :disabled="panels.length >= 10" @click="addPanel">＋ 新增图表</button></div></div>
   <div class="lag-status-line"><span>已选择 {{ targets.length }} 个消费组 · {{ panels.length }} 张图表 · 历史保存24小时</span><span>最近采样：{{ lastUpdated }}</span></div>
   <p v-if="serverError" class="lag-notice" role="alert">{{ serverError }}</p>
   <p v-if="message" class="lag-notice" role="status">{{ message }}</p><p v-if="storageMessage" class="lag-notice">{{ storageMessage }}</p>
   <div class="lag-panels" :class="{ single: panels.length === 1 }">
    <article v-for="(panel, index) in panels" :key="panel.id" class="lag-panel">
     <header><div><label class="lag-panel-title"><input v-model.trim="panel.name" class="lag-panel-name" maxlength="40" :placeholder="`积压趋势${panels.length > 1 ? ` ${index + 1}` : ''}`" :aria-label="`图表 ${index + 1} 名称`" title="点击修改图表名称，最多40个字符" @change="markEdited('图表名称已修改，点击“保存设置”保存到服务器。')"><span aria-hidden="true">✎</span></label><span>{{ panel.targets.length }} 个消费组</span></div><div class="panel-actions"><button class="add-group" :disabled="!store.connections.length" @click="openPicker(panel)">＋ 添加消费组</button><button v-if="panels.length > 1 || panel.targets.length" class="remove-chart" :aria-label="`移除图表 ${index + 1}`" title="移除图表，不会删除 Kafka 消费组" @click="removePanel(panel.id)">×</button></div></header>
     <div class="panel-monitor-toolbar">
      <div class="lag-interval"><span>采样间隔</span><div role="group" :aria-label="`${displayName(panel)} 采样间隔`"><button v-for="seconds in [1,3,5,10,30]" :key="seconds" :class="{ active: panel.interval === seconds }" :aria-pressed="panel.interval === seconds" @click="changeInterval(panel, seconds)">{{ seconds }}秒</button></div></div>
      <label class="lag-range">显示范围<select v-model.number="panel.range" :aria-label="`${displayName(panel)} 显示范围`"><option :value="1">最近1分钟</option><option :value="5">最近5分钟</option><option :value="15">最近15分钟</option><option :value="60">最近1小时</option><option :value="1440">最近24小时</option></select></label>
      <div class="panel-monitor-controls"><span class="monitor-state" :class="{ live: panelRunning(panel) }"><i></i>{{ panelRunning(panel) ? '后台运行中' : '已停止' }}</span><span v-if="panelDirty(panel)" class="panel-unsaved">未保存修改</span><button :disabled="saving || !ready || !panelDirty(panel)" @click="savePanel(panel)">{{ savingPanel === panel.id ? '保存中…' : '保存设置' }}</button><button v-if="panelRunning(panel)" :disabled="saving" @click="savePanel(panel, false)">停止此图表</button><button v-else class="start-lag" :disabled="saving || !ready || !panel.targets.length" @click="savePanel(panel, true)">启动此图表</button></div>
     </div>
     <div v-if="panel.targets.length" class="lag-target-chips"><span v-for="target in panel.targets" :key="lagTargetKey(target)" :style="{ borderColor: `${color(target)}55`, background: `${color(target)}0c` }"><i :style="{ background: color(target) }"></i>{{ targetName(target) }}<button :aria-label="`从图表移除 ${targetName(target)}`" @click="removeTarget(panel, target)">×</button></span></div>
     <div v-else class="lag-empty-selection"><strong>先选你要查看的消费组</strong><p>同一张图可以放不同集群的消费组，需要分开看时再新增图表。</p><button :disabled="!store.connections.length" @click="openPicker(panel)">{{ store.connections.length ? '选择消费组' : '请先添加集群连接' }}</button></div>
     <ConsumerLagChart :series="series(panel)" :now="chartTime" :range-minutes="panel.range || 5" :interval-seconds="Math.max(panel.interval || 10, panelSteps[panel.id] || 0)" :paused="!panelRunning(panel)" />
    </article>
   </div>
   <p class="lag-footnote">每条曲线代表一个消费组全部已知分区的积压总量，以已提交位点计算。相同消费组复用采样；失败或无有效提交位点时显示缺口。设置和历史保存在服务器，保留最近 24 小时；重新打开页面会读取已有数据。长时间范围按时间桶显示最大积压，桶内采样失败优先显示缺口。</p>
   <p class="lag-footnote">默认每 10 秒采样，关闭或隐藏页面不影响后台采样。每张图独立保存与启停；同一消费组按运行图表的最短间隔采样、共享存储。停止单张图不会影响其他图表；服务器服务重启后恢复已保存的监控任务。</p>
  </section>
  <div v-if="picker" class="lag-picker-backdrop" @click.self="closePicker" @keydown.esc="closePicker"><section class="lag-picker" role="dialog" aria-modal="true" aria-labelledby="lag-picker-title" tabindex="-1"><header><div><h2 id="lag-picker-title">添加消费组</h2><p>先选集群，再搜索并勾选；可跨集群选择，每张图最多 10 个。</p></div><button aria-label="关闭消费组选择" @click="closePicker">×</button></header><label>集群<select v-model="pickerCluster"><option v-for="item in store.connections" :key="item.id" :value="item.id">{{ item.config.name || item.config.brokers[0] }}</option></select></label><div class="lag-picker-search"><input v-model="search" aria-label="搜索消费组" placeholder="输入消费组名称搜索"><button :disabled="optionsLoading || !pickerCluster" @click="loadOptions(true)">刷新</button></div><p v-if="pickerError" role="alert" class="picker-error">{{ pickerError }}</p><div class="lag-picker-options"><p v-if="optionsLoading">正在读取消费组列表…</p><p v-else-if="!matchingOptions.length">{{ search ? '没有匹配的消费组' : '当前集群暂无可选择的消费组' }}</p><label v-for="group in matchingOptions" v-else :key="group"><input type="checkbox" :checked="isPicked(group)" :disabled="!isPicked(group) && draft.length >= 10" @change="togglePicked(group)"><span>{{ group }}</span></label><small v-if="matchingOptions.length === 200">最多显示 200 个匹配结果，请输入名称缩小范围。</small></div><div v-if="draft.length" class="draft-selection"><strong>已选 {{ draft.length }} / 10</strong><span v-for="target in draft" :key="lagTargetKey(target)">{{ targetName(target) }}<button :aria-label="`取消选择 ${targetName(target)}`" @click="draft = draft.filter(t => lagTargetKey(t) !== lagTargetKey(target))">×</button></span></div><footer><span>仅添加到图表，不更改消费组</span><button @click="closePicker">取消</button><button class="save-lag-picker" @click="savePicker">确定选择</button></footer></section></div>
 </main>
</template>

<style scoped>
.panel-monitor-toolbar{display:flex;align-items:center;gap:20px;flex-wrap:wrap;padding:14px 0 20px;margin-bottom:16px;border-bottom:1px solid #edf1ee}.panel-monitor-controls{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-left:auto}.panel-unsaved{font-size:11px;color:#b37c2f}.panel-monitor-toolbar .lag-interval button{min-width:45px}.panel-monitor-controls button{font-size:12px}@media(max-width:1100px){.panel-monitor-controls{margin-left:0}}

.lag-panel-title{display:flex;align-items:center;gap:5px;min-width:0;max-width:440px}.lag-panel-name{width:240px;max-width:100%;min-width:0;padding:5px 6px;margin-left:-6px;border:1px solid transparent;border-radius:5px;background:transparent;color:#25372b;font:inherit;font-size:18px;font-weight:600;text-overflow:ellipsis}.lag-panel-name::placeholder{color:#25372b;opacity:1}.lag-panel-name:hover{border-color:#d5e1d9}.lag-panel-name:focus{outline:2px solid #f0bba6;outline-offset:1px;border-color:#e7a489;background:#fff}.lag-panel-title>span{font-size:13px;color:#94a196}.lag-panel>header>div:first-child{min-width:0}.lag-panel>header>div:first-child>span{white-space:nowrap}@media(max-width:650px){.lag-panel-name{width:170px;font-size:16px}.lag-panel-title{max-width:100%}}

.consumer-lag-home{min-height:100vh;background:#f4f7f5;color:#25372b}.lag-brand-nav{display:flex;align-items:center;gap:28px}.lag-brand-nav .brand{text-decoration:none;color:#213126;font-size:20px}.lag-brand-nav>a:not(.brand){font-size:14px;color:#687c6f;text-decoration:none}.lag-current{color:#ca5030;background:#fff0e9;border-radius:8px;padding:12px 16px;font-size:14px;font-weight:600}.consumer-lag-page{max-width:1640px;margin:auto;padding:34px 36px}.lag-page-heading{display:flex;align-items:center;justify-content:space-between;gap:20px}.lag-page-heading h1{font-size:29px;margin:10px 0}.lag-page-heading p{font-size:14px;color:#75857b;line-height:1.7}.readonly-pill{display:inline-flex;align-items:center;gap:7px;font-size:12px;color:#60826b;background:#edf5ee;border:1px solid #dce9df;border-radius:20px;padding:7px 12px;white-space:nowrap}.readonly-pill i,.monitor-state i{width:7px;height:7px;background:#8b9b91;border-radius:50%}.readonly-pill i{background:#5e9b70}.lag-monitor-toolbar{display:flex;align-items:center;gap:22px;flex-wrap:wrap;margin:24px 0 14px}.lag-interval{display:flex;gap:12px;align-items:center;font-size:13px}.lag-interval>div{display:flex;border:1px solid #d4dfd7;border-radius:7px;overflow:hidden}.consumer-lag-page button,.lag-picker button{border:1px solid #d4dfd7;background:#fff;color:#415b49;border-radius:7px;padding:9px 14px;font:inherit;font-size:13px;cursor:pointer}.consumer-lag-page button:disabled,.lag-picker button:disabled{opacity:.45;cursor:default}.consumer-lag-page button:focus-visible,.lag-picker button:focus-visible{outline:2px solid #e9805c;outline-offset:3px}.lag-interval button{border:0;border-right:1px solid #e1e8e3;border-radius:0;min-width:55px}.lag-interval button:last-child{border-right:0}.lag-interval button.active,.consumer-lag-page .start-lag{background:#ee704b;color:white;border-color:#ee704b}.lag-range{display:flex;align-items:center;gap:10px;font-size:13px;color:#52695b}.lag-range select,.lag-picker select,.lag-picker-search input{font:inherit;font-size:13px;background:#fff;color:#435a4b;border:1px solid #d4dfd7;border-radius:7px;padding:9px 12px}.lag-monitor-actions{display:flex;align-items:center;gap:12px;margin-left:auto}.monitor-state{display:flex;align-items:center;gap:7px;color:#7b8b80;font-size:12px;white-space:nowrap}.monitor-state.live{color:#478258}.monitor-state.live i{background:#55a46c}.consumer-lag-page .add-chart,.consumer-lag-page .add-group{color:#d2603d;border-color:#efbaa8;background:#fff}.lag-status-line{display:flex;justify-content:space-between;gap:12px;font-size:12px;color:#87938b;margin:16px 0 22px}.lag-notice{padding:12px 16px;background:#fff8ee;border:1px solid #eee0c6;border-radius:8px;color:#9e733c;font-size:12px;line-height:1.7}.lag-panels{display:grid;grid-template-columns:minmax(0,1fr);gap:20px}.lag-panels.single{grid-template-columns:1fr}.lag-panel{background:#fff;border:1px solid #d5e1d9;border-radius:12px;padding:22px;min-width:0}.lag-panel>header{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px}.lag-panel>header>div:first-child{display:flex;align-items:center;gap:12px}.lag-panel h2{font-size:18px;margin:0}.lag-panel>header span{font-size:12px;color:#8a978e}.panel-actions{display:flex;align-items:center;gap:8px}.consumer-lag-page .remove-chart{padding:4px 8px;font-size:20px;border-color:transparent;color:#91a095}.lag-target-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:22px}.lag-target-chips>span{display:inline-flex;align-items:center;gap:6px;font-size:11px;padding:5px 7px;border:1px solid;border-radius:6px;max-width:100%;overflow-wrap:anywhere}.lag-target-chips i{width:6px;height:6px;border-radius:50%;flex:none}.consumer-lag-page .lag-target-chips button{border:0;background:none;color:#718379;padding:0 2px;font-size:15px}.lag-empty-selection{padding:16px 20px;background:#f8faf8;border:1px dashed #d6e2d8;border-radius:9px;margin-bottom:18px;text-align:center}.lag-empty-selection strong{font-size:14px}.lag-empty-selection p{font-size:12px;color:#7b8e80;line-height:1.7}.consumer-lag-page .lag-empty-selection button{font-size:12px;padding:7px 12px}.lag-footnote{font-size:12px;color:#87958b;line-height:1.8;margin:20px 0 0}.lag-footnote+.lag-footnote{margin-top:4px}.lag-picker-backdrop{position:fixed;inset:0;background:#19342355;display:grid;place-items:center;z-index:1000;padding:20px}.lag-picker{width:min(600px,100%);max-height:90vh;display:flex;flex-direction:column;background:#fff;color:#25372b;border-radius:14px;padding:24px;box-shadow:0 20px 70px #17341e33}.lag-picker>header{display:flex;align-items:start;justify-content:space-between;gap:12px}.lag-picker h2{margin:0;font-size:21px}.lag-picker p{font-size:12px;color:#7e8c83;line-height:1.8}.lag-picker>header>button{font-size:20px;padding:0 6px;border:0}.lag-picker>label{display:grid;gap:8px;font-size:13px;margin:12px 0}.lag-picker-search{display:flex;gap:8px}.lag-picker-search input{flex:1;min-width:0}.lag-picker-options{min-height:100px;max-height:30vh;overflow:auto;margin:14px 0}.lag-picker-options>label{display:flex;align-items:center;gap:10px;padding:11px 8px;border-bottom:1px solid #edf1ee;font-size:12px;cursor:pointer}.lag-picker-options input{width:16px;height:16px;min-height:0;margin:0;accent-color:#ed7045;flex:none}.lag-picker-options span{overflow-wrap:anywhere}.lag-picker-options small{font-size:11px;color:#8a978f}.draft-selection{border-top:1px solid #e4ece6;padding-top:12px;display:flex;gap:7px;flex-wrap:wrap;overflow:auto;max-height:100px}.draft-selection>strong{width:100%;font-size:12px;color:#72877a}.draft-selection>span{font-size:11px;background:#f4f7f4;border-radius:5px;padding:4px 6px;overflow-wrap:anywhere}.draft-selection button{border:0;background:transparent;font-size:13px;padding:0 4px}.lag-picker>footer{display:flex;align-items:center;gap:10px;border-top:1px solid #e4ece6;padding-top:16px;margin-top:16px}.lag-picker footer>span{font-size:11px;color:#829187;margin-right:auto}.lag-picker .save-lag-picker{background:#ed7045;color:#fff;border-color:#ed7045}.lag-picker .picker-error{color:#c44d30}.lag-picker-options label:has(input:disabled){opacity:.5}
@media(max-width:1100px){.lag-panels{grid-template-columns:1fr}.lag-monitor-actions{margin-left:0}.consumer-lag-page{padding:28px 24px}}@media(max-width:650px){.consumer-lag-page{padding:22px 14px}.lag-brand-nav{gap:12px;flex-wrap:wrap}.lag-brand-nav .brand{font-size:17px}.lag-brand-nav>a:not(.brand){font-size:12px}.lag-current{padding:9px;font-size:12px}.lag-page-heading h1{font-size:24px}.readonly-pill{padding:5px 8px;font-size:10px}.lag-monitor-toolbar{gap:14px}.lag-interval{gap:7px}.lag-interval button{min-width:45px;padding:8px}.lag-panel{padding:16px 12px}.lag-panel>header{gap:8px}.lag-panel>header>div:first-child{display:grid;gap:5px}.lag-panel h2{font-size:16px}.lag-panel .add-group{font-size:12px;padding:7px 9px}.lag-monitor-actions{flex-wrap:wrap}.lag-status-line{font-size:11px}.lag-picker{padding:18px}.lag-picker>footer{flex-wrap:wrap}.lag-picker footer>span{width:100%;margin-bottom:3px}.consumer-lag-home .cluster-home-header{flex-wrap:wrap;gap:12px}}
</style>

<script setup lang="ts">
import { computed, nextTick, onActivated, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
	deleteConsumer,
  deleteTopic,
  fetchTopicDeletionPlan,
  fetchTopicHealth,
  fetchTopicMessageEstimate,
  fetchTopicMessageSearchStatus,
  readTopicMessage,
  produceTopicMessage,
	recreateTopic,
  startTopicMessageSearch,
  cancelTopicMessageSearch,
  type KafkaMessage,
  type TopicHealth,
  type TopicHealthIssue,
} from "@/api/connections";
import { useConnectionStore } from "@/stores/connection";
import { readMessageLines } from "@/utils/messageImport";
import MessageText from "@/components/MessageText.vue";
import AppPagination from "@/components/AppPagination.vue";
import { alertDialog, confirmDialog } from "@/dialog";

interface SearchCondition {
  id: number;
  value: string;
}

declare global {
  interface Window {
    go?: {
      main?: {
        App?: {
          BeginMessageExport?: (defaultFilename: string) => Promise<string>;
          AppendMessageExport?: (id: string, content: string) => Promise<void>;
          FinishMessageExport?: (id: string) => Promise<void>;
          CancelMessageExport?: (id: string) => Promise<void>;
        };
      };
    };
  }
}

const route = useRoute();
const router = useRouter();
const connection = useConnectionStore();
const topic = computed(() => String(route.params.topic || ""));
const messages = ref<KafkaMessage[]>([]);
const fromDate = ref("");
const fromClock = ref("");
const toDate = ref("");
const toClock = ref("");
const timeRangeEnabled = ref(false);
const limit = ref(20);
const scanLimit = ref(100000);
const compactResults = ref(false);
const conditions = ref<SearchCondition[]>([{ id: 1, value: "" }]);
const matchAny = ref(false);
const advancedSearchOpen = ref(false);
let nextConditionId = 2;
const loading = ref(false);
const exporting = ref(false);
const exportProgress = ref(0);
const loadError = ref("");
const scanned = ref(0);
const searchElapsedMS = ref<number | null>(null);
const truncated = ref(false);
const estimatedMessages = ref<number | null>(null);
const estimateLoading = ref(false);
const estimateError = ref("");
let activeSearchTaskID = "";
let searchProgressTimer: ReturnType<typeof window.setInterval> | null = null;
let searchStatusLoading = false;
const expanded = ref<Set<string>>(new Set());
const loadingMessageIDs = ref<Set<string>>(new Set());
const page = ref(1);
const pageSize = 10;
const copied = ref("");
const topicHealth = ref<TopicHealth | null>(null);
const healthLoading = ref(false);
const healthError = ref("");
const healthCollapsed = ref(route.query.focus !== 'health');
const healthSection = ref<HTMLElement | null>(null);
async function focusHealth() {
 if (route.query.focus !== 'health') return;
 healthCollapsed.value = false; showAllPartitions.value = false; healthPage.value = 1;
 await nextTick(); healthSection.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
const showAllPartitions = ref(false);
const healthPage = ref(1);
const healthPageSize = 10;
const deletingTopic = ref(false);
const recreatingTopic = ref(false);
const pendingTopicAction = ref<"delete" | "recreate" | null>(null);
const confirmedTopicAction = ref<"delete" | "recreate" | null>(null);
const showProduceForm = ref(false);
const producing = ref(false);
const produceMode = ref("text");
const partitionMode = ref("auto");
const messagePartition = ref(0);
const selectedPartition = () => partitionMode.value === "manual" ? messagePartition.value : undefined;
const importFile = ref<File | null>(null);
const importing = ref(false);
const importProgress = ref("");
const stopImport = ref(false);

function selectImportFile(event: Event) {
  importFile.value = (event.target as HTMLInputElement).files?.[0] ?? null;
  importProgress.value = "";
  produceError.value = "";
  produceSuccess.value = "";
}

async function importMessages() {
  const file = importFile.value;
  if (!file || producing.value) return;
  const targetTopic = topic.value;
  if (!await confirmDialog("确认导入文件？", `将文件“${file.name}”按每行一条消息写入 Topic “${targetTopic}”，跳过空白行。写入后无法撤销。`, "开始导入")) return;
  if (producing.value) return;
  const payload = { ...connection.form, brokers: [...connection.form.brokers] };
  const key = messageKey.value;
  const partition = selectedPartition();
  producing.value = true;
  importing.value = true;
  stopImport.value = false;
  produceError.value = "";
  produceSuccess.value = "";
  let sent = 0;
  let lineNumber = 0;
  let inFlight = false;
  try {
    for await (const line of readMessageLines(file)) {
      if (stopImport.value) break;
      lineNumber = line.lineNumber;
      if (!line.value.trim()) continue;
      importProgress.value = `正在发送第 ${lineNumber} 行，已成功 ${sent} 条`;
      inFlight = true;
      await produceTopicMessage(targetTopic, payload, key, line.value, partition);
      inFlight = false;
      sent++;
    }
    importProgress.value = `${stopImport.value ? "已停止" : "导入完成"}：已成功发送 ${sent} 条，已处理至第 ${lineNumber} 行`;
    if (sent) produceSuccess.value = `文件导入已写入 ${sent} 条消息`;
  } catch (reason) {
    const detail = reason instanceof Error ? reason.message : "文件读取或发送失败";
    produceError.value = `导入停止：已成功 ${sent} 条。${inFlight ? `第 ${lineNumber} 行发送失败，结果可能需要核实，请勿直接重复导入整个文件。` : "请检查文件编码、行大小及内容。"} ${detail}`;
  } finally {
    producing.value = false;
    importing.value = false;
    if (sent && topic.value === targetTopic) await Promise.all([search(), loadTopicHealth(), loadMessageEstimate()]);
  }
}

const messageKey = ref("");
const messageValue = ref("");
const produceError = ref("");
const produceSuccess = ref("");
const paginatedMessages = computed(() => {
  const start = (page.value - 1) * pageSize;
  return messages.value.slice(start, start + pageSize);
});
const visibleHealthPartitions = computed(() => {
  const items = topicHealth.value?.items || [];
  return showAllPartitions.value ? items : items.filter((item) => !item.healthy);
});
const paginatedHealthPartitions = computed(() => {
  const start = (healthPage.value - 1) * healthPageSize;
  return visibleHealthPartitions.value.slice(start, start + healthPageSize);
});

watch(() => messages.value.length, (total) => {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (page.value > lastPage) page.value = lastPage;
});
watch(showAllPartitions, () => {
  healthPage.value = 1;
});
watch(() => visibleHealthPartitions.value.length, () => {
  const lastPage = Math.max(1, Math.ceil(visibleHealthPartitions.value.length / healthPageSize));
  if (healthPage.value > lastPage) healthPage.value = lastPage;
});

const healthIssueLabels: Record<TopicHealthIssue, string> = {
  partition_error: "Metadata 错误",
  leader_unavailable: "Leader 不可用",
  under_replicated: "ISR 副本不足",
  offline_replicas: "存在离线副本",
};

function todayValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function activateStartTime() {
  if (!fromDate.value) fromDate.value = todayValue();
  if (!fromClock.value) fromClock.value = "00:00:00";
}

function activateEndTime() {
  if (!toDate.value) toDate.value = todayValue();
  if (!toClock.value) toClock.value = "23:59:59";
}

function enableTimeRange() {
  timeRangeEnabled.value = true;
}

function clearTimeRange() {
  timeRangeEnabled.value = false;
  fromDate.value = "";
  fromClock.value = "";
  toDate.value = "";
  toClock.value = "";
}

function closeNativePicker(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  requestAnimationFrame(() => input.blur());
}

function toRFC3339(date: string, clock: string, fallbackClock: string) {
  if (!date) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`日期格式必须是 YYYY-MM-DD，例如 2026-07-02：${date}`);
  }
  const time = clock || fallbackClock;
  const normalizedClock = /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time;
  const value = new Date(`${date}T${normalizedClock}`);
  const [year, month, day] = date.split("-").map(Number);
  if (
    Number.isNaN(value.getTime()) ||
    value.getFullYear() !== year ||
    value.getMonth() + 1 !== month ||
    value.getDate() !== day
  ) {
    throw new Error(`日期不存在或格式不正确：${date}`);
  }
  return value.toISOString();
}

function normalizeDateInput(value: string) {
  const normalized = value.trim().replace(/[/.]/g, "-");
  const match = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return normalized;
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function addSearchCondition() {
  conditions.value.push({ id: nextConditionId++, value: "" });
}

function removeSearchCondition(id: number) {
  if (conditions.value.length === 1) {
    conditions.value[0].value = "";
    return;
  }
  conditions.value = conditions.value.filter((condition) => condition.id !== id);
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hour12: false,
    });
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatSearchElapsed(ms: number) {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 10000) return `${(ms / 1000).toFixed(1)} 秒`;
  return `${Math.round(ms / 1000)} 秒`;
}

function preview(value: string) {
  return value.length > 240 ? `${value.slice(0, 240)}…` : value;
}

function displayedMessageValue(message: KafkaMessage) {
  return message.valueOmitted ? message.preview || "" : message.value;
}

function messageId(message: KafkaMessage) {
  return `${message.partition}-${message.offset}`;
}

function healthMetric(value?: number) {
  if (value !== undefined) return value.toLocaleString();
  return healthLoading.value ? "读取中" : "不可用";
}

function estimatedMessageMetric() {
  if (estimatedMessages.value != null) return estimatedMessages.value.toLocaleString("zh-CN");
  return estimateLoading.value ? "读取中" : "不可用";
}

async function loadMessageEstimate() {
  if (estimateLoading.value) return;
  estimateLoading.value = true;
  estimateError.value = "";
  try {
    const response = await fetchTopicMessageEstimate(topic.value, connection.form);
    estimatedMessages.value = response.estimatedMessages;
  } catch (reason) {
    estimatedMessages.value = null;
    estimateError.value = reason instanceof Error ? reason.message : "消息量估算失败";
  } finally {
    estimateLoading.value = false;
  }
}

function brokerList(values: number[]) {
  return values.length ? values.join(", ") : "无";
}

async function loadTopicHealth() {
  if (healthLoading.value) return;
  healthLoading.value = true;
  healthError.value = "";
  try {
    topicHealth.value = await fetchTopicHealth(topic.value, connection.form);
  } catch (reason) {
    topicHealth.value = null;
    healthError.value = reason instanceof Error ? reason.message : "Topic 健康状态读取失败";
  } finally {
    healthLoading.value = false;
  }
}

async function removeTopic() {
  if (deletingTopic.value) return;
  if (confirmedTopicAction.value !== "delete") {
    pendingTopicAction.value = "delete";
    return;
  }
  confirmedTopicAction.value = null;
  deletingTopic.value = true;
  loadError.value = "";
  try {
    const plan = await fetchTopicDeletionPlan(topic.value, connection.form);
    const deleting = plan.groupsToDelete.length
      ? `\n\n将同时删除仅消费此 Topic 的 ${plan.groupsToDelete.length} 个消费组：\n${plan.groupsToDelete.map((group) => `- ${group.groupId}`).join("\n")}`
      : "\n\n没有仅消费此 Topic 的消费组需要删除。";
    const keeping = plan.groupsKept.length
      ? `\n\n以下 ${plan.groupsKept.length} 个消费组还消费其他 Topic，将保留：\n${plan.groupsKept.map((group) => `- ${group.groupId}（${group.topics.join("、")}）`).join("\n")}`
      : "";
    const result = await deleteTopic(topic.value, connection.form);
    if (result.failedGroupDeletions?.length) {
      const failedGroups = result.failedGroupDeletions;
      const retry = await confirmDialog(
        "部分消费组未删除",
        `${result.message}\n未删除的消费组：${failedGroups.join("、")}\n\n这通常表示消费者仍在线并重新加入了消费组。是否立即再删除一次？`,
        "立即再试",
        true,
      );
      if (retry) {
        const retries = await Promise.allSettled(
          failedGroups.map((groupId) => deleteConsumer(groupId, connection.form)),
        );
        const stillFailed = failedGroups.filter((_, index) => retries[index].status === "rejected");
        await alertDialog(
          "消费组删除结果",
          stillFailed.length
            ? `以下消费组仍未删除，可能仍有客户端在线：${stillFailed.join("、")}`
            : "已完成消费组的再次删除。",
        );
      }
    }
    await router.push({ name: "topics" });
  } catch (reason) {
    loadError.value = reason instanceof Error ? reason.message : "Topic 删除失败";
  } finally {
    deletingTopic.value = false;
  }
}

async function recreateCurrentTopic() {
  if (recreatingTopic.value || deletingTopic.value) return;
  if (confirmedTopicAction.value !== "recreate") {
    pendingTopicAction.value = "recreate";
    return;
  }
  confirmedTopicAction.value = null;
  recreatingTopic.value = true;
  loadError.value = "";
  try {
    const plan = await fetchTopicDeletionPlan(topic.value, connection.form);
    const deleting = plan.groupsToDelete.length
      ? `\n\n将同时删除仅消费此 Topic 的 ${plan.groupsToDelete.length} 个消费组：\n${plan.groupsToDelete.map((group) => `- ${group.groupId}`).join("\n")}`
      : "\n\n没有仅消费此 Topic 的消费组需要删除。";
    const keeping = plan.groupsKept.length
      ? `\n\n以下 ${plan.groupsKept.length} 个消费组还消费其他 Topic，将保留：\n${plan.groupsKept.map((group) => `- ${group.groupId}（${group.topics.join("、")}）`).join("\n")}`
      : "";
    const result = await recreateTopic(topic.value, connection.form);
    await alertDialog("Topic 已重建", `${result.message}\n分区数：${result.partitions}；副本数：${result.replicationFactor}`);
    if (result.failedGroupDeletions?.length) {
      const failedGroups = result.failedGroupDeletions;
      if (await confirmDialog("部分消费组未删除", `以下消费组未删除，可能仍有客户端在线：${failedGroups.join("、")}\n\n是否立即再删除一次？`, "立即再试", true)) {
        const retries = await Promise.allSettled(failedGroups.map((groupId) => deleteConsumer(groupId, connection.form)));
        const stillFailed = failedGroups.filter((_, index) => retries[index].status === "rejected");
        await alertDialog("消费组删除结果", stillFailed.length ? `以下消费组仍未删除，可能仍有客户端在线：${stillFailed.join("、")}` : "已完成消费组的再次删除。");
      }
    }
    await Promise.all([search(), loadTopicHealth(), loadMessageEstimate()]);
  } catch (reason) {
    loadError.value = reason instanceof Error ? reason.message : "Topic 重建失败";
  } finally {
    recreatingTopic.value = false;
  }
}

function openProduceForm() {
  produceError.value = "";
  produceSuccess.value = "";
  showProduceForm.value = true;
}

async function produceMessage() {
  if (producing.value) return;
  if (produceMode.value === "file") return importMessages();
  if (!messageValue.value.trim()) {
    produceError.value = "消息内容不能为空";
    return;
  }
  if (!await confirmDialog("确认写入消息？", `确认向 Topic “${topic.value}”写入这条消息吗？写入后无法撤销。`, "确认写入")) return;

  producing.value = true;
  produceError.value = "";
  try {
    const result = await produceTopicMessage(topic.value, connection.form, messageKey.value, messageValue.value, selectedPartition());
    produceSuccess.value = `发送成功：已写入分区 ${result.partition}，Offset ${result.offset}`;
    messageKey.value = "";
    messageValue.value = "";
    // Kafka 已确认写入后立刻结束按钮的“保存中”状态；后续刷新不应让用户误以为写入还未完成。
    producing.value = false;
    await Promise.all([search(), loadTopicHealth(), loadMessageEstimate()]);
  } catch (reason) {
    produceError.value = reason instanceof Error ? reason.message : "消息写入失败";
  } finally {
    producing.value = false;
  }
}

async function toggleMessage(message: KafkaMessage) {
  const next = new Set(expanded.value);
  const id = messageId(message);
  if (next.has(id)) {
    next.delete(id);
    expanded.value = next;
    return;
  }
  if (message.valueOmitted) {
    const loading = new Set(loadingMessageIDs.value);
    loading.add(id);
    loadingMessageIDs.value = loading;
    try {
      await fullMessageValue(message);
    } catch (reason) {
      loadError.value = reason instanceof Error ? reason.message : "读取完整消息失败";
      return;
    } finally {
      const completed = new Set(loadingMessageIDs.value);
      completed.delete(id);
      loadingMessageIDs.value = completed;
    }
  }
  next.add(id);
  expanded.value = next;
}

async function copyText(text: string, id: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  copied.value = id;
  window.setTimeout(() => {
    if (copied.value === id) copied.value = "";
  }, 1400);
}

async function search() {
  if (loading.value) return;
  const requestedScanLimit = Number(scanLimit.value);
  if (!Number.isSafeInteger(requestedScanLimit) || requestedScanLimit < 0) {
    loadError.value = "扫描条数必须为非负整数，0 表示不限";
    return;
  }
  scanLimit.value = requestedScanLimit;
  fromDate.value = normalizeDateInput(fromDate.value);
  toDate.value = normalizeDateInput(toDate.value);
  let normalizedFromTime = "";
  let normalizedToTime = "";
  try {
    normalizedFromTime = toRFC3339(fromDate.value, fromClock.value, "00:00:00");
    normalizedToTime = toRFC3339(toDate.value, toClock.value, "23:59:59");
  } catch (reason) {
    loadError.value = reason instanceof Error ? reason.message : "日期或时间格式不正确";
    return;
  }
  loading.value = true;
  loadError.value = "";
  scanned.value = 0;
  searchElapsedMS.value = 0;
  truncated.value = false;
  expanded.value = new Set();
  try {
    const started = await startTopicMessageSearch(topic.value, connection.form, {
      fromTime: normalizedFromTime,
      toTime: normalizedToTime,
      conditions: conditions.value
        .map(({ value }) => ({ field: "value" as const, value: value.trim() }))
        .filter((condition) => condition.value),
      matchAny: matchAny.value,
      limit: limit.value,
      scanLimit: scanLimit.value,
      compactResults: compactResults.value,
    });
    activeSearchTaskID = started.taskId;
    await refreshSearchProgress(started.taskId);
    if (activeSearchTaskID === started.taskId && loading.value) {
      searchProgressTimer = window.setInterval(() => { void refreshSearchProgress(started.taskId); }, 500);
    }
  } catch (reason) {
    messages.value = [];
    loadError.value = reason instanceof Error ? reason.message : "消息读取失败";
    stopSearchProgress();
    loading.value = false;
  }
}

function stopSearchProgress() {
  if (searchProgressTimer != null) window.clearInterval(searchProgressTimer);
  searchProgressTimer = null;
}

async function refreshSearchProgress(taskID: string) {
  if (searchStatusLoading || activeSearchTaskID !== taskID) return;
  searchStatusLoading = true;
  try {
    const status = await fetchTopicMessageSearchStatus(topic.value, taskID);
    if (activeSearchTaskID !== taskID) return;
    scanned.value = status.scanned;
    searchElapsedMS.value = status.elapsedMs;
    if (!status.done) return;
    stopSearchProgress();
    if (status.canceled) {
      activeSearchTaskID = "";
      loading.value = false;
      return;
    }
    if (status.error) throw new Error(status.error);
    if (!status.response) throw new Error("搜索已完成，但没有返回结果");
    messages.value = status.response.items;
    page.value = 1;
    scanned.value = status.response.scanned;
    truncated.value = status.response.truncated;
    activeSearchTaskID = "";
    loading.value = false;
  } catch (reason) {
    if (activeSearchTaskID !== taskID) return;
    stopSearchProgress();
    activeSearchTaskID = "";
    loading.value = false;
    messages.value = [];
    loadError.value = reason instanceof Error ? reason.message : "读取搜索进度失败";
  } finally {
    searchStatusLoading = false;
  }
}

function cancelSearch() {
  const taskID = activeSearchTaskID;
  activeSearchTaskID = "";
  stopSearchProgress();
  loading.value = false;
  loadError.value = "";
  if (taskID) void cancelTopicMessageSearch(topic.value, taskID);
}

function resetSearch() {
  clearTimeRange();
  conditions.value = [{ id: nextConditionId++, value: "" }];
  matchAny.value = false;
  limit.value = 20;
  scanLimit.value = 100000;
  compactResults.value = false;
  search();
}

async function fullMessageValue(message: KafkaMessage) {
  if (!message.valueOmitted) return message.value;
  const complete = await readTopicMessage(topic.value, connection.form, message.partition, message.offset);
  message.value = complete.value;
  message.valueOmitted = false;
  message.preview = undefined;
  return complete.value;
}

async function exportMessages() {
  if (!messages.value.length || exporting.value) return;
  const exportedAt = new Date();
  const safeTopic = topic.value.replace(/[^a-zA-Z0-9._-]+/g, "_") || "topic";
  const timestamp = exportedAt.toISOString().replace(/[:.]/g, "-");
  const filename = `${safeTopic}-${timestamp}.jsonl`;
  const nativeExport = window.go?.main?.App;
  if (nativeExport?.BeginMessageExport && nativeExport.AppendMessageExport && nativeExport.FinishMessageExport) {
    exporting.value = true;
    exportProgress.value = 0;
    let exportID = "";
    try {
      exportID = await nativeExport.BeginMessageExport(filename);
      if (!exportID) return;
      for (let index = 0; index < messages.value.length; index += 1) {
        await nativeExport.AppendMessageExport(exportID, await fullMessageValue(messages.value[index]));
        exportProgress.value = index + 1;
        if (index % 5 === 4) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      await nativeExport.FinishMessageExport(exportID);
      exportID = "";
    } catch (reason) {
      if (exportID) await nativeExport.CancelMessageExport?.(exportID);
      loadError.value = reason instanceof Error ? reason.message : "导出文件失败";
    } finally {
      exporting.value = false;
    }
    return;
  }

  const values = await Promise.all(messages.value.map((message) => fullMessageValue(message)));
  const blob = new Blob(values.flatMap((value) => [value, "\n"]), {
    type: "application/x-ndjson;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

onMounted(() => {
  // 时间范围默认不启用，只有用户聚焦对应控件后才补入今天的起止时间。
  fromDate.value = "";
  fromClock.value = "";
  toDate.value = "";
  toClock.value = "";
  timeRangeEnabled.value = false;
  if (route.query.focus === 'health') { void loadTopicHealth().then(focusHealth); }
  else { loadTopicHealth(); loadMessageEstimate(); search(); }
});
onActivated(() => { if (route.query.focus === 'health') void focusHealth(); });

onUnmounted(() => { stopImport.value = true; cancelSearch(); });
watch(topic, () => { stopImport.value = true; });
</script>

<template>
  <section class="list-page">
    <RouterLink class="back-link" :to="route.query.from === 'abnormal' ? { path: '/dashboard/topics', query: { cluster: connection.activeId, status: 'abnormal' } } : '/dashboard/topics'">← 返回 Topic 列表</RouterLink>
    <div class="page-heading detail-heading">
      <div>
        <span class="section-kicker">MESSAGE EXPLORER</span>
        <h1>{{ topic }}</h1>
        <p>按时间和内容检索消息。默认展示最新 20 条，不会提交消费 Offset。</p>
      </div>
      <div class="topic-header-actions">
        <button class="topic-produce-button" type="button" :disabled="deletingTopic" @click="openProduceForm">添加数据</button>
      </div>
    </div>

    <form v-if="showProduceForm" class="produce-card" @submit.prevent="produceMessage">
      <div class="produce-card-heading">
        <div><strong>添加数据</strong><small>消息会写入 {{ topic }}；{{ partitionMode === "auto" ? "Kafka 将自动选择分区。" : "消息将写入指定分区。" }}</small></div>
        <button type="button" :disabled="producing" @click="showProduceForm = false">取消</button>
      </div>
      <label>
        <span>Key（可选）</span>
        <input v-model="messageKey" :disabled="producing" placeholder="留空则发送无 Key 消息" />
      </label>
      <label>
        <span>分区</span>
        <select v-model="partitionMode" :disabled="producing">
          <option value="auto">自动选择（默认）</option>
          <option value="manual">指定分区</option>
        </select>
      </label>
      <label v-if="partitionMode === 'manual'">
        <span>分区编号</span>
        <select v-model="messagePartition" :disabled="producing" required>
          <option v-for="item in topicHealth?.items || []" :key="item.partition" :value="item.partition">{{ item.partition }}</option>
        </select>
      </label>
      <label>
        <span>输入方式</span>
        <select v-model="produceMode" :disabled="producing">
          <option value="text">输入单条消息</option>
          <option value="file">文件导入（每行一条）</option>
        </select>
      </label>
      <label v-if="produceMode === 'text'">
        <span>消息内容</span>
        <textarea v-model="messageValue" :disabled="producing" rows="6" required placeholder="输入文本或 JSON 数据" />
      </label>
      <template v-else>
        <label>
          <span>选择文件</span>
          <input type="file" :disabled="producing" required @change="selectImportFile" />
        </label>
        <p>支持 UTF-8 文本 / JSONL，每行一条，跳过空白行，单行最大 20 MiB。所有消息使用上方 Key；多行排版的 JSON 请先转成一行一条。</p>
        <p v-if="importFile">{{ importFile.name }}（{{ formatBytes(importFile.size) }}）</p>
        <p v-if="importProgress" role="status">{{ importProgress }}</p>
      </template>
      <p v-if="produceError" class="produce-feedback error">{{ produceError }}</p>
      <p v-if="produceSuccess" class="produce-feedback success"><strong>✓ {{ produceSuccess }}</strong><span>消息已由 Kafka 确认接收。</span></p>
      <div class="produce-actions">
        <button v-if="importing" type="button" :disabled="stopImport" @click="stopImport = true; importProgress = '正在停止，等待当前消息发送结束…'">停止导入</button>
        <button class="topic-produce-button" type="submit" :disabled="producing">{{ producing ? (importing ? "导入中…" : "保存中…") : (produceMode === 'file' ? "导入并发送" : "保存并发送") }}</button>
      </div>
    </form>

    <div class="summary-grid topic-health-summary">
      <article class="message-estimate-card"><span>消息量（估算）</span><button class="message-estimate-refresh" type="button" :disabled="estimateLoading" aria-label="刷新消息量估算" @click="loadMessageEstimate">{{ estimateLoading ? "刷新中…" : "刷新" }}</button><strong>{{ estimatedMessageMetric() }}</strong><small>{{ estimateError || "分区起止 Offset 差值" }}</small></article>
      <article><span>分区总数</span><strong>{{ healthMetric(topicHealth?.partitions) }}</strong><small>Metadata 中的 Partition</small></article>
      <article><span>正常分区</span><strong>{{ healthMetric(topicHealth?.healthyPartitions) }}</strong><small>Leader 与副本同步正常</small></article>
      <article :class="{ warning: (topicHealth?.problemPartitions || 0) > 0 }"><span>异常分区</span><strong>{{ healthMetric(topicHealth?.problemPartitions) }}</strong><small>至少存在一项异常</small></article>
      <article :class="{ warning: (topicHealth?.noLeaderPartitions || 0) > 0 }"><span>无 Leader</span><strong>{{ healthMetric(topicHealth?.noLeaderPartitions) }}</strong><small>Leader 当前不可用</small></article>
    </div>

    <div ref="healthSection" style="scroll-margin-top:20px" class="data-card topic-health-card" :class="{ problem: (topicHealth?.problemPartitions || 0) > 0 }">
      <div class="table-toolbar topic-health-toolbar">
        <div>
          <strong>分区健康状态</strong>
          <small>单 Topic Metadata，只读查询</small>
        </div>
        <div class="topic-health-actions">
          <span v-if="healthLoading">读取中…</span>
          <span v-else-if="healthError">读取失败</span>
          <span v-else-if="topicHealth?.problemPartitions" class="health-problem">
            发现 {{ topicHealth.problemPartitions }} 个异常分区
          </span>
          <span v-else class="health-ok">全部分区正常</span>
          <button type="button" :disabled="healthLoading" @click="loadTopicHealth">刷新</button>
          <button type="button" :aria-expanded="!healthCollapsed" @click="healthCollapsed = !healthCollapsed">
            {{ healthCollapsed ? "展开" : "收起" }}
          </button>
        </div>
      </div>

      <template v-if="!healthCollapsed">
        <div class="health-filter-bar">
          <div>
            <button type="button" :class="{ active: !showAllPartitions }" @click="showAllPartitions = false">只看异常</button>
            <button type="button" :class="{ active: showAllPartitions }" @click="showAllPartitions = true">全部分区</button>
          </div>
          <span>{{ visibleHealthPartitions.length }} 个分区</span>
        </div>

        <div v-if="healthError" class="member-empty">
          <strong>健康状态读取失败</strong>
          <p>{{ healthError }}</p>
        </div>

        <table v-else-if="paginatedHealthPartitions.length">
          <thead>
            <tr>
              <th>Partition</th>
              <th>Leader</th>
              <th>Replicas</th>
              <th>ISR</th>
              <th>Offline Replicas</th>
              <th>诊断</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="partition in paginatedHealthPartitions" :key="partition.partition" :class="{ 'health-problem-row': !partition.healthy }">
              <td><span class="partition-tag">P{{ partition.partition }}</span></td>
              <td>
                <strong v-if="partition.leader >= 0">Broker {{ partition.leader }}</strong>
                <span v-else class="health-problem">不可用</span>
              </td>
              <td>{{ brokerList(partition.replicas) }}</td>
              <td>{{ brokerList(partition.isr) }}</td>
              <td>{{ brokerList(partition.offlineReplicas) }}</td>
              <td>
                <span v-if="partition.healthy" class="health-status healthy">正常</span>
                <div v-else class="health-issues">
                  <span v-for="issue in partition.issues" :key="issue">{{ healthIssueLabels[issue] }}</span>
                  <small v-if="partition.errorMessage">{{ partition.errorMessage }}</small>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <div v-else-if="!healthLoading" class="member-empty">
          <strong>{{ showAllPartitions ? "没有分区 Metadata" : "没有异常分区" }}</strong>
          <p>{{ showAllPartitions ? "Kafka 没有返回可展示的分区信息。" : "当前 Topic 的 Leader、ISR 和副本状态正常。" }}</p>
        </div>

        <AppPagination
          v-if="visibleHealthPartitions.length > healthPageSize"
          v-model:page="healthPage"
          :page-size="healthPageSize"
          :total="visibleHealthPartitions.length"
        />
      </template>
    </div>

    <form class="message-search-card" @submit.prevent="search">
      <div class="search-conditions-heading">
        <div><strong>检索条件</strong><small>同一条消息需满足以下条件</small></div>
        <select v-model="matchAny" aria-label="条件匹配方式">
          <option :value="false">同时满足所有条件</option>
          <option :value="true">满足任意一个条件</option>
        </select>
      </div>
      <div class="search-conditions">
        <div v-for="(condition, index) in conditions" :key="condition.id" class="search-condition-row">
          <span class="condition-joiner" :class="{ muted: index === 0 }">{{ index === 0 ? '当' : (matchAny ? '或' : '且') }}</span>
          <input v-model="condition.value" placeholder="输入要包含的文字，例如 D2_IP_202609221130_two_4" />
          <button type="button" class="remove-condition-button" :aria-label="`删除第 ${index + 1} 条条件`" @click="removeSearchCondition(condition.id)">×</button>
        </div>
      </div>
      <button type="button" class="add-condition-button" @click="addSearchCondition">＋ 添加条件</button>

      <div class="search-options-row">
        <label class="datetime-label">
          <span>开始时间（可选）</span>
          <div v-if="timeRangeEnabled" class="datetime-fields">
            <input v-model="fromDate" class="date-entry" type="date" name="message-search-from-date" autocomplete="off" lang="en-CA" aria-label="开始日期" @focus="activateStartTime" @change="closeNativePicker" />
            <input v-model="fromClock" class="clock-entry" type="time" name="message-search-from-clock" step="1" aria-label="开始时分秒" @focus="activateStartTime" />
          </div>
          <button v-else type="button" class="datetime-empty" @click="enableTimeRange">未设置</button>
        </label>
        <label class="datetime-label">
          <span>结束时间（可选）</span>
          <div v-if="timeRangeEnabled" class="datetime-fields">
            <input v-model="toDate" class="date-entry" type="date" name="message-search-to-date" autocomplete="off" lang="en-CA" aria-label="结束日期" @focus="activateEndTime" @change="closeNativePicker" />
            <input v-model="toClock" class="clock-entry" type="time" name="message-search-to-clock" step="1" aria-label="结束时分秒" @focus="activateEndTime" />
          </div>
          <button v-else type="button" class="datetime-empty" @click="enableTimeRange">未设置</button>
        </label>
        <div class="time-range-actions">
          <button type="button" class="advanced-search-toggle" @click="advancedSearchOpen = !advancedSearchOpen">{{ advancedSearchOpen ? '收起高级设置' : '高级设置' }}</button>
          <button v-if="timeRangeEnabled" type="button" class="clear-time-range" @click="clearTimeRange">清除时间</button>
        </div>
      </div>
      <div v-if="advancedSearchOpen" class="advanced-search-options">
        <label><span>显示前 N 条命中结果</span><select v-model.number="limit"><option :value="20">20 条</option><option :value="100">100 条</option><option :value="1000">1,000 条</option><option :value="10000">10,000 条</option><option :value="100000">100,000 条</option></select></label>
        <label><span>最多扫描 N 条消息</span><input v-model.number="scanLimit" type="number" min="0" step="1" inputmode="numeric" required /></label>
        <small>默认扫描 100,000 条，可继续调大；0 表示不限，搜索过程中可随时取消。</small>
      </div>
      <div class="message-search-actions">
        <button type="button" class="export-button" :disabled="loading || exporting || !messages.length" @click="exportMessages">
          {{ exporting ? `正在导出 ${exportProgress} / ${messages.length}` : "导出结果" }}
        </button>
        <button type="button" class="clear-button" :disabled="loading || exporting" @click="resetSearch">重置</button>
        <label class="compact-results-toggle">
          <input v-model="compactResults" type="checkbox" :disabled="loading || exporting" />
          <span>精简展示大消息（&gt; 1 MB）</span>
        </label>
        <button type="button" class="search-button" :disabled="exporting" @click="loading ? cancelSearch() : search()">
          {{ loading ? "取消搜索" : "搜索消息" }}
        </button>
      </div>
    </form>

    <div class="search-meta">
      <span>返回 <strong>{{ messages.length }}</strong> 条</span>
      <span>每页 <strong>{{ pageSize }}</strong> 条</span>
      <span>已扫描 <strong>{{ scanned.toLocaleString() }}</strong> 条</span>
      <span v-if="searchElapsedMS !== null">搜索用时 <strong>{{ formatSearchElapsed(searchElapsedMS) }}</strong></span>
      <span v-if="truncated" class="scan-warning">已达到 {{ scanLimit.toLocaleString() }} 条查询上限，请缩小时间范围或提高上限</span>
    </div>

    <div v-if="loadError" class="notice error message-error">
      <strong>读取失败</strong><span>{{ loadError }}</span>
    </div>

    <div v-if="messages.length" class="message-list">
      <article
        v-for="message in paginatedMessages"
        :key="messageId(message)"
        class="message-card"
        @click="toggleMessage(message)"
      >
        <header>
          <div>
            <span class="partition-tag">P{{ message.partition }}</span>
            <span class="offset-label">OFFSET {{ message.offset.toLocaleString() }}</span>
          </div>
          <div>
            <time>{{ formatTime(message.timestamp) }}</time>
            <span>{{ formatBytes(message.size) }}</span>
          </div>
        </header>
        <details class="message-headers" @click.stop>
          <summary>Headers（{{ message.headers?.length || 0 }}）</summary>
          <template v-if="message.headers?.length">
            <button type="button" @click.stop="copyText(JSON.stringify(message.headers.map(header => ({ key: header.key, value: header.binary ? '二进制内容' : header.null ? null : header.value })), null, 2), `headers-${messageId(message)}`)">{{ copied === `headers-${messageId(message)}` ? '已复制' : '复制全部 Headers' }}</button>
            <div class="message-headers-scroll">
              <table>
                <thead><tr><th>名称</th><th>值</th><th></th></tr></thead>
                <tbody>
                  <tr v-for="(header, index) in message.headers" :key="index">
                    <td><code>{{ header.key }}</code></td>
                    <td><pre>{{ header.binary ? '二进制内容' : header.null ? 'null（无值）' : header.value === '' ? '（空字符串）' : header.value }}</pre></td>
                    <td><button v-if="!header.binary && !header.null" type="button" @click.stop="copyText(header.value, `header-${messageId(message)}-${index}`)">{{ copied === `header-${messageId(message)}-${index}` ? '已复制' : '复制值' }}</button></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <p v-else>无 Headers</p>
        </details>
        <div v-if="message.key" class="message-key">
          <b>KEY</b>
          <code @click.stop>{{ message.key }}</code>
          <button type="button" @click.stop="copyText(message.key, `key-${messageId(message)}`)">
            {{ copied === `key-${messageId(message)}` ? "已复制" : "复制 Key" }}
          </button>
        </div>
        <div class="message-content">
          <MessageText :value="loadingMessageIDs.has(messageId(message)) ? '正在读取完整内容…' : (expanded.has(messageId(message)) ? message.value : preview(displayedMessageValue(message)))" />
          <button type="button" :disabled="message.valueOmitted" @click.stop="copyText(message.value, `value-${messageId(message)}`)">
            {{ copied === `value-${messageId(message)}` ? "已复制" : "复制内容" }}
          </button>
        </div>
        <footer v-if="message.valueOmitted || message.value.length > 240">
          {{ loadingMessageIDs.has(messageId(message)) ? "正在加载完整内容…" : (message.valueOmitted ? "内容较大，点击加载完整内容" : (expanded.has(messageId(message)) ? "收起内容" : "展开完整内容")) }}
        </footer>
      </article>
      <AppPagination
        v-model:page="page"
        :page-size="pageSize"
        :total="messages.length"
      />
    </div>

    <div v-else-if="!loading && !loadError" class="data-card">
      <div class="empty-state message-empty">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24"><path d="M5 7h14v10H5zM8 4h8M8 20h8" /><path d="M9 11h6M9 14h4" /></svg>
        </div>
        <strong>没有找到消息</strong>
        <p>可以调整时间范围、搜索内容或返回数量后再次搜索。</p>
      </div>
    </div>

    <div v-if="loading" class="data-card">
      <div class="empty-state message-empty">
        <div class="loading-ring"></div>
        <strong>正在读取 Kafka 消息</strong>
        <p>内容搜索需要顺序扫描消息，较大的时间范围可能需要几秒钟。</p>
      </div>
    </div>

    <div v-if="pendingTopicAction" class="app-dialog-backdrop" role="presentation" @click.self="pendingTopicAction = null">
      <section class="app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="topic-action-title">
        <span class="app-dialog-kicker">高风险操作</span>
        <h2 id="topic-action-title">{{ pendingTopicAction === 'recreate' ? '清空并重建这个 Topic？' : '永久删除这个 Topic？' }}</h2>
        <p>{{ pendingTopicAction === 'recreate' ? '全部消息会被清空，并按原分区数、副本数和自定义配置重建。专属消费组也会被删除。' : 'Topic、全部消息和专属消费组会被永久删除，无法恢复。' }}</p>
        <div class="app-dialog-actions">
          <button type="button" class="app-dialog-cancel" @click="pendingTopicAction = null">取消</button>
          <button type="button" class="app-dialog-danger" @click="confirmedTopicAction = pendingTopicAction; pendingTopicAction = null; confirmedTopicAction === 'delete' ? removeTopic() : recreateCurrentTopic()">{{ pendingTopicAction === 'recreate' ? '确认清空并重建' : '确认永久删除' }}</button>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.message-estimate-card { position: relative; }
.message-estimate-refresh { position: absolute; top: 12px; right: 12px; padding: 4px 8px; border: 1px solid #cbd8d0; border-radius: 6px; background: #f4f8f5; color: #34473b; font-size: 12px; cursor: pointer; }
.message-estimate-refresh:disabled { opacity: .6; cursor: wait; }
.message-headers { padding: 10px 15px; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); font-size: 12px; }
.message-headers summary { cursor: pointer; }
.message-headers button { margin: 8px 0; padding: 4px 8px; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); border-radius: 5px; color: inherit; background: transparent; cursor: pointer; }
.message-headers-scroll { overflow-x: auto; }
.message-headers table { width: 100%; border-collapse: collapse; text-align: left; }
.message-headers th, .message-headers td { padding: 6px 8px; vertical-align: top; border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent); }
.message-headers pre, .message-headers code { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.message-headers td:last-child { width: 70px; white-space: nowrap; }
</style>

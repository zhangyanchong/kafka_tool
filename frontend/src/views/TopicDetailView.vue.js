import { computed, nextTick, onActivated, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { deleteConsumer, deleteTopic, fetchTopicDeletionPlan, fetchTopicHealth, fetchTopicMessageEstimate, fetchTopicMessageSearchStatus, readTopicMessage, produceTopicMessage, recreateTopic, startTopicMessageSearch, cancelTopicMessageSearch, } from "@/api/connections";
import { useConnectionStore } from "@/stores/connection";
import { readMessageLines } from "@/utils/messageImport";
import MessageText from "@/components/MessageText.vue";
import AppPagination from "@/components/AppPagination.vue";
import { alertDialog, confirmDialog } from "@/dialog";
const route = useRoute();
const router = useRouter();
const connection = useConnectionStore();
const topic = computed(() => String(route.params.topic || ""));
const messages = ref([]);
const fromDate = ref("");
const fromClock = ref("");
const toDate = ref("");
const toClock = ref("");
const timeRangeEnabled = ref(false);
const limit = ref(20);
const scanLimit = ref(100000);
const compactResults = ref(false);
const conditions = ref([{ id: 1, value: "" }]);
const matchAny = ref(false);
const advancedSearchOpen = ref(false);
let nextConditionId = 2;
const loading = ref(false);
const exporting = ref(false);
const exportProgress = ref(0);
const loadError = ref("");
const scanned = ref(0);
const searchElapsedMS = ref(null);
const truncated = ref(false);
const estimatedMessages = ref(null);
const estimateLoading = ref(false);
const estimateError = ref("");
let activeSearchTaskID = "";
let searchProgressTimer = null;
let searchStatusLoading = false;
const expanded = ref(new Set());
const loadingMessageIDs = ref(new Set());
const page = ref(1);
const pageSize = 10;
const copied = ref("");
const topicHealth = ref(null);
const healthLoading = ref(false);
const healthError = ref("");
const healthCollapsed = ref(route.query.focus !== 'health');
const healthSection = ref(null);
async function focusHealth() {
    if (route.query.focus !== 'health')
        return;
    healthCollapsed.value = false;
    showAllPartitions.value = false;
    healthPage.value = 1;
    await nextTick();
    healthSection.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
const showAllPartitions = ref(false);
const healthPage = ref(1);
const healthPageSize = 10;
const deletingTopic = ref(false);
const recreatingTopic = ref(false);
const pendingTopicAction = ref(null);
const confirmedTopicAction = ref(null);
const showProduceForm = ref(false);
const producing = ref(false);
const produceMode = ref("text");
const partitionMode = ref("auto");
const messagePartition = ref(0);
const selectedPartition = () => partitionMode.value === "manual" ? messagePartition.value : undefined;
const importFile = ref(null);
const importing = ref(false);
const importProgress = ref("");
const stopImport = ref(false);
function selectImportFile(event) {
    importFile.value = event.target.files?.[0] ?? null;
    importProgress.value = "";
    produceError.value = "";
    produceSuccess.value = "";
}
async function importMessages() {
    const file = importFile.value;
    if (!file || producing.value)
        return;
    const targetTopic = topic.value;
    if (!await confirmDialog("确认导入文件？", `将文件“${file.name}”按每行一条消息写入 Topic “${targetTopic}”，跳过空白行。写入后无法撤销。`, "开始导入"))
        return;
    if (producing.value)
        return;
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
            if (stopImport.value)
                break;
            lineNumber = line.lineNumber;
            if (!line.value.trim())
                continue;
            importProgress.value = `正在发送第 ${lineNumber} 行，已成功 ${sent} 条`;
            inFlight = true;
            await produceTopicMessage(targetTopic, payload, key, line.value, partition);
            inFlight = false;
            sent++;
        }
        importProgress.value = `${stopImport.value ? "已停止" : "导入完成"}：已成功发送 ${sent} 条，已处理至第 ${lineNumber} 行`;
        if (sent)
            produceSuccess.value = `文件导入已写入 ${sent} 条消息`;
    }
    catch (reason) {
        const detail = reason instanceof Error ? reason.message : "文件读取或发送失败";
        produceError.value = `导入停止：已成功 ${sent} 条。${inFlight ? `第 ${lineNumber} 行发送失败，结果可能需要核实，请勿直接重复导入整个文件。` : "请检查文件编码、行大小及内容。"} ${detail}`;
    }
    finally {
        producing.value = false;
        importing.value = false;
        if (sent && topic.value === targetTopic)
            await Promise.all([search(), loadTopicHealth(), loadMessageEstimate()]);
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
    if (page.value > lastPage)
        page.value = lastPage;
});
watch(showAllPartitions, () => {
    healthPage.value = 1;
});
watch(() => visibleHealthPartitions.value.length, () => {
    const lastPage = Math.max(1, Math.ceil(visibleHealthPartitions.value.length / healthPageSize));
    if (healthPage.value > lastPage)
        healthPage.value = lastPage;
});
const healthIssueLabels = {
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
    if (!fromDate.value)
        fromDate.value = todayValue();
    if (!fromClock.value)
        fromClock.value = "00:00:00";
}
function activateEndTime() {
    if (!toDate.value)
        toDate.value = todayValue();
    if (!toClock.value)
        toClock.value = "23:59:59";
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
function closeNativePicker(event) {
    const input = event.currentTarget;
    requestAnimationFrame(() => input.blur());
}
function toRFC3339(date, clock, fallbackClock) {
    if (!date)
        return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error(`日期格式必须是 YYYY-MM-DD，例如 2026-07-02：${date}`);
    }
    const time = clock || fallbackClock;
    const normalizedClock = /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time;
    const value = new Date(`${date}T${normalizedClock}`);
    const [year, month, day] = date.split("-").map(Number);
    if (Number.isNaN(value.getTime()) ||
        value.getFullYear() !== year ||
        value.getMonth() + 1 !== month ||
        value.getDate() !== day) {
        throw new Error(`日期不存在或格式不正确：${date}`);
    }
    return value.toISOString();
}
function normalizeDateInput(value) {
    const normalized = value.trim().replace(/[/.]/g, "-");
    const match = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!match)
        return normalized;
    return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}
function addSearchCondition() {
    conditions.value.push({ id: nextConditionId++, value: "" });
}
function removeSearchCondition(id) {
    if (conditions.value.length === 1) {
        conditions.value[0].value = "";
        return;
    }
    conditions.value = conditions.value.filter((condition) => condition.id !== id);
}
function formatTime(value) {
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
function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes >= 1024 * 1024)
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
}
function formatSearchElapsed(ms) {
    if (ms < 1000)
        return `${ms} ms`;
    if (ms < 10000)
        return `${(ms / 1000).toFixed(1)} 秒`;
    return `${Math.round(ms / 1000)} 秒`;
}
function preview(value) {
    return value.length > 240 ? `${value.slice(0, 240)}…` : value;
}
function displayedMessageValue(message) {
    return message.valueOmitted ? message.preview || "" : message.value;
}
function messageId(message) {
    return `${message.partition}-${message.offset}`;
}
function healthMetric(value) {
    if (value !== undefined)
        return value.toLocaleString();
    return healthLoading.value ? "读取中" : "不可用";
}
function estimatedMessageMetric() {
    if (estimatedMessages.value != null)
        return estimatedMessages.value.toLocaleString("zh-CN");
    return estimateLoading.value ? "读取中" : "不可用";
}
async function loadMessageEstimate() {
    if (estimateLoading.value)
        return;
    estimateLoading.value = true;
    estimateError.value = "";
    try {
        const response = await fetchTopicMessageEstimate(topic.value, connection.form);
        estimatedMessages.value = response.estimatedMessages;
    }
    catch (reason) {
        estimatedMessages.value = null;
        estimateError.value = reason instanceof Error ? reason.message : "消息量估算失败";
    }
    finally {
        estimateLoading.value = false;
    }
}
function brokerList(values) {
    return values.length ? values.join(", ") : "无";
}
async function loadTopicHealth() {
    if (healthLoading.value)
        return;
    healthLoading.value = true;
    healthError.value = "";
    try {
        topicHealth.value = await fetchTopicHealth(topic.value, connection.form);
    }
    catch (reason) {
        topicHealth.value = null;
        healthError.value = reason instanceof Error ? reason.message : "Topic 健康状态读取失败";
    }
    finally {
        healthLoading.value = false;
    }
}
async function removeTopic() {
    if (deletingTopic.value)
        return;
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
            const retry = await confirmDialog("部分消费组未删除", `${result.message}\n未删除的消费组：${failedGroups.join("、")}\n\n这通常表示消费者仍在线并重新加入了消费组。是否立即再删除一次？`, "立即再试", true);
            if (retry) {
                const retries = await Promise.allSettled(failedGroups.map((groupId) => deleteConsumer(groupId, connection.form)));
                const stillFailed = failedGroups.filter((_, index) => retries[index].status === "rejected");
                await alertDialog("消费组删除结果", stillFailed.length
                    ? `以下消费组仍未删除，可能仍有客户端在线：${stillFailed.join("、")}`
                    : "已完成消费组的再次删除。");
            }
        }
        await router.push({ name: "topics" });
    }
    catch (reason) {
        loadError.value = reason instanceof Error ? reason.message : "Topic 删除失败";
    }
    finally {
        deletingTopic.value = false;
    }
}
async function recreateCurrentTopic() {
    if (recreatingTopic.value || deletingTopic.value)
        return;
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
    }
    catch (reason) {
        loadError.value = reason instanceof Error ? reason.message : "Topic 重建失败";
    }
    finally {
        recreatingTopic.value = false;
    }
}
function openProduceForm() {
    produceError.value = "";
    produceSuccess.value = "";
    showProduceForm.value = true;
}
async function produceMessage() {
    if (producing.value)
        return;
    if (produceMode.value === "file")
        return importMessages();
    if (!messageValue.value.trim()) {
        produceError.value = "消息内容不能为空";
        return;
    }
    if (!await confirmDialog("确认写入消息？", `确认向 Topic “${topic.value}”写入这条消息吗？写入后无法撤销。`, "确认写入"))
        return;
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
    }
    catch (reason) {
        produceError.value = reason instanceof Error ? reason.message : "消息写入失败";
    }
    finally {
        producing.value = false;
    }
}
async function toggleMessage(message) {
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
        }
        catch (reason) {
            loadError.value = reason instanceof Error ? reason.message : "读取完整消息失败";
            return;
        }
        finally {
            const completed = new Set(loadingMessageIDs.value);
            completed.delete(id);
            loadingMessageIDs.value = completed;
        }
    }
    next.add(id);
    expanded.value = next;
}
async function copyText(text, id) {
    try {
        await navigator.clipboard.writeText(text);
    }
    catch {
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
        if (copied.value === id)
            copied.value = "";
    }, 1400);
}
async function search() {
    if (loading.value)
        return;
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
    }
    catch (reason) {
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
                .map(({ value }) => ({ field: "value", value: value.trim() }))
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
    }
    catch (reason) {
        messages.value = [];
        loadError.value = reason instanceof Error ? reason.message : "消息读取失败";
        stopSearchProgress();
        loading.value = false;
    }
}
function stopSearchProgress() {
    if (searchProgressTimer != null)
        window.clearInterval(searchProgressTimer);
    searchProgressTimer = null;
}
async function refreshSearchProgress(taskID) {
    if (searchStatusLoading || activeSearchTaskID !== taskID)
        return;
    searchStatusLoading = true;
    try {
        const status = await fetchTopicMessageSearchStatus(topic.value, taskID);
        if (activeSearchTaskID !== taskID)
            return;
        scanned.value = status.scanned;
        searchElapsedMS.value = status.elapsedMs;
        if (!status.done)
            return;
        stopSearchProgress();
        if (status.canceled) {
            activeSearchTaskID = "";
            loading.value = false;
            return;
        }
        if (status.error)
            throw new Error(status.error);
        if (!status.response)
            throw new Error("搜索已完成，但没有返回结果");
        messages.value = status.response.items;
        page.value = 1;
        scanned.value = status.response.scanned;
        truncated.value = status.response.truncated;
        activeSearchTaskID = "";
        loading.value = false;
    }
    catch (reason) {
        if (activeSearchTaskID !== taskID)
            return;
        stopSearchProgress();
        activeSearchTaskID = "";
        loading.value = false;
        messages.value = [];
        loadError.value = reason instanceof Error ? reason.message : "读取搜索进度失败";
    }
    finally {
        searchStatusLoading = false;
    }
}
function cancelSearch() {
    const taskID = activeSearchTaskID;
    activeSearchTaskID = "";
    stopSearchProgress();
    loading.value = false;
    loadError.value = "";
    if (taskID)
        void cancelTopicMessageSearch(topic.value, taskID);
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
async function fullMessageValue(message) {
    if (!message.valueOmitted)
        return message.value;
    const complete = await readTopicMessage(topic.value, connection.form, message.partition, message.offset);
    message.value = complete.value;
    message.valueOmitted = false;
    message.preview = undefined;
    return complete.value;
}
async function exportMessages() {
    if (!messages.value.length || exporting.value)
        return;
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
            if (!exportID)
                return;
            for (let index = 0; index < messages.value.length; index += 1) {
                await nativeExport.AppendMessageExport(exportID, await fullMessageValue(messages.value[index]));
                exportProgress.value = index + 1;
                if (index % 5 === 4)
                    await new Promise((resolve) => window.setTimeout(resolve, 0));
            }
            await nativeExport.FinishMessageExport(exportID);
            exportID = "";
        }
        catch (reason) {
            if (exportID)
                await nativeExport.CancelMessageExport?.(exportID);
            loadError.value = reason instanceof Error ? reason.message : "导出文件失败";
        }
        finally {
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
    if (route.query.focus === 'health') {
        void loadTopicHealth().then(focusHealth);
    }
    else {
        loadTopicHealth();
        loadMessageEstimate();
        search();
    }
});
onActivated(() => { if (route.query.focus === 'health')
    void focusHealth(); });
onUnmounted(() => { stopImport.value = true; cancelSearch(); });
watch(topic, () => { stopImport.value = true; });
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['message-estimate-refresh']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
/** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "list-page" },
});
/** @type {__VLS_StyleScopedClasses['list-page']} */ ;
let __VLS_0;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_1 = __VLS_asFunctionalComponent1(__VLS_0, new __VLS_0({
    ...{ class: "back-link" },
    to: (__VLS_ctx.route.query.from === 'abnormal' ? { path: '/dashboard/topics', query: { cluster: __VLS_ctx.connection.activeId, status: 'abnormal' } } : '/dashboard/topics'),
}));
const __VLS_2 = __VLS_1({
    ...{ class: "back-link" },
    to: (__VLS_ctx.route.query.from === 'abnormal' ? { path: '/dashboard/topics', query: { cluster: __VLS_ctx.connection.activeId, status: 'abnormal' } } : '/dashboard/topics'),
}, ...__VLS_functionalComponentArgsRest(__VLS_1));
/** @type {__VLS_StyleScopedClasses['back-link']} */ ;
const { default: __VLS_5 } = __VLS_3.slots;
// @ts-ignore
[route, connection,];
var __VLS_3;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "page-heading detail-heading" },
});
/** @type {__VLS_StyleScopedClasses['page-heading']} */ ;
/** @type {__VLS_StyleScopedClasses['detail-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "section-kicker" },
});
/** @type {__VLS_StyleScopedClasses['section-kicker']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.h1, __VLS_intrinsics.h1)({});
(__VLS_ctx.topic);
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "topic-header-actions" },
});
/** @type {__VLS_StyleScopedClasses['topic-header-actions']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.openProduceForm) },
    ...{ class: "topic-produce-button" },
    type: "button",
    disabled: (__VLS_ctx.deletingTopic),
});
/** @type {__VLS_StyleScopedClasses['topic-produce-button']} */ ;
if (__VLS_ctx.showProduceForm) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.form, __VLS_intrinsics.form)({
        ...{ onSubmit: (__VLS_ctx.produceMessage) },
        ...{ class: "produce-card" },
    });
    /** @type {__VLS_StyleScopedClasses['produce-card']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "produce-card-heading" },
    });
    /** @type {__VLS_StyleScopedClasses['produce-card-heading']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    (__VLS_ctx.topic);
    (__VLS_ctx.partitionMode === "auto" ? "Kafka 将自动选择分区。" : "消息将写入指定分区。");
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.showProduceForm))
                    throw 0;
                return (__VLS_ctx.showProduceForm = false);
                // @ts-ignore
                [topic, topic, openProduceForm, deletingTopic, showProduceForm, showProduceForm, produceMessage, partitionMode,];
            } },
        type: "button",
        disabled: (__VLS_ctx.producing),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        disabled: (__VLS_ctx.producing),
        placeholder: "留空则发送无 Key 消息",
    });
    (__VLS_ctx.messageKey);
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (__VLS_ctx.partitionMode),
        disabled: (__VLS_ctx.producing),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "auto",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "manual",
    });
    if (__VLS_ctx.partitionMode === 'manual') {
        __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
            value: (__VLS_ctx.messagePartition),
            disabled: (__VLS_ctx.producing),
            required: true,
        });
        for (const [item] of __VLS_vFor((__VLS_ctx.topicHealth?.items || []))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
                key: (item.partition),
                value: (item.partition),
            });
            (item.partition);
            // @ts-ignore
            [partitionMode, partitionMode, producing, producing, producing, producing, messageKey, messagePartition, topicHealth,];
        }
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (__VLS_ctx.produceMode),
        disabled: (__VLS_ctx.producing),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "text",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "file",
    });
    if (__VLS_ctx.produceMode === 'text') {
        __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.textarea)({
            value: (__VLS_ctx.messageValue),
            disabled: (__VLS_ctx.producing),
            rows: "6",
            required: true,
            placeholder: "输入文本或 JSON 数据",
        });
    }
    else {
        __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
            ...{ onChange: (__VLS_ctx.selectImportFile) },
            type: "file",
            disabled: (__VLS_ctx.producing),
            required: true,
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        if (__VLS_ctx.importFile) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
            (__VLS_ctx.importFile.name);
            (__VLS_ctx.formatBytes(__VLS_ctx.importFile.size));
        }
        if (__VLS_ctx.importProgress) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
                role: "status",
            });
            (__VLS_ctx.importProgress);
        }
    }
    if (__VLS_ctx.produceError) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "produce-feedback error" },
        });
        /** @type {__VLS_StyleScopedClasses['produce-feedback']} */ ;
        /** @type {__VLS_StyleScopedClasses['error']} */ ;
        (__VLS_ctx.produceError);
    }
    if (__VLS_ctx.produceSuccess) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
            ...{ class: "produce-feedback success" },
        });
        /** @type {__VLS_StyleScopedClasses['produce-feedback']} */ ;
        /** @type {__VLS_StyleScopedClasses['success']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
        (__VLS_ctx.produceSuccess);
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "produce-actions" },
    });
    /** @type {__VLS_StyleScopedClasses['produce-actions']} */ ;
    if (__VLS_ctx.importing) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.showProduceForm))
                        throw 0;
                    if (!(__VLS_ctx.importing))
                        throw 0;
                    __VLS_ctx.stopImport = true;
                    __VLS_ctx.importProgress = '正在停止，等待当前消息发送结束…';
                    // @ts-ignore
                    [producing, producing, producing, produceMode, produceMode, messageValue, selectImportFile, importFile, importFile, importFile, formatBytes, importProgress, importProgress, importProgress, produceError, produceError, produceSuccess, produceSuccess, importing, stopImport,];
                } },
            type: "button",
            disabled: (__VLS_ctx.stopImport),
        });
    }
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ class: "topic-produce-button" },
        type: "submit",
        disabled: (__VLS_ctx.producing),
    });
    /** @type {__VLS_StyleScopedClasses['topic-produce-button']} */ ;
    (__VLS_ctx.producing ? (__VLS_ctx.importing ? "导入中…" : "保存中…") : (__VLS_ctx.produceMode === 'file' ? "导入并发送" : "保存并发送"));
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "summary-grid topic-health-summary" },
});
/** @type {__VLS_StyleScopedClasses['summary-grid']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-health-summary']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
    ...{ class: "message-estimate-card" },
});
/** @type {__VLS_StyleScopedClasses['message-estimate-card']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.loadMessageEstimate) },
    ...{ class: "message-estimate-refresh" },
    type: "button",
    disabled: (__VLS_ctx.estimateLoading),
    'aria-label': "刷新消息量估算",
});
/** @type {__VLS_StyleScopedClasses['message-estimate-refresh']} */ ;
(__VLS_ctx.estimateLoading ? "刷新中…" : "刷新");
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.estimatedMessageMetric());
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
(__VLS_ctx.estimateError || "分区起止 Offset 差值");
__VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.healthMetric(__VLS_ctx.topicHealth?.partitions));
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.healthMetric(__VLS_ctx.topicHealth?.healthyPartitions));
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
    ...{ class: ({ warning: (__VLS_ctx.topicHealth?.problemPartitions || 0) > 0 }) },
});
/** @type {__VLS_StyleScopedClasses['warning']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.healthMetric(__VLS_ctx.topicHealth?.problemPartitions));
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
    ...{ class: ({ warning: (__VLS_ctx.topicHealth?.noLeaderPartitions || 0) > 0 }) },
});
/** @type {__VLS_StyleScopedClasses['warning']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.healthMetric(__VLS_ctx.topicHealth?.noLeaderPartitions));
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ref: "healthSection",
    ...{ style: {} },
    ...{ class: "data-card topic-health-card" },
    ...{ class: ({ problem: (__VLS_ctx.topicHealth?.problemPartitions || 0) > 0 }) },
});
/** @type {__VLS_StyleScopedClasses['data-card']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-health-card']} */ ;
/** @type {__VLS_StyleScopedClasses['problem']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "table-toolbar topic-health-toolbar" },
});
/** @type {__VLS_StyleScopedClasses['table-toolbar']} */ ;
/** @type {__VLS_StyleScopedClasses['topic-health-toolbar']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "topic-health-actions" },
});
/** @type {__VLS_StyleScopedClasses['topic-health-actions']} */ ;
if (__VLS_ctx.healthLoading) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
}
else if (__VLS_ctx.healthError) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
}
else if (__VLS_ctx.topicHealth?.problemPartitions) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "health-problem" },
    });
    /** @type {__VLS_StyleScopedClasses['health-problem']} */ ;
    (__VLS_ctx.topicHealth.problemPartitions);
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "health-ok" },
    });
    /** @type {__VLS_StyleScopedClasses['health-ok']} */ ;
}
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.loadTopicHealth) },
    type: "button",
    disabled: (__VLS_ctx.healthLoading),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.healthCollapsed = !__VLS_ctx.healthCollapsed);
            // @ts-ignore
            [producing, producing, topicHealth, topicHealth, topicHealth, topicHealth, topicHealth, topicHealth, topicHealth, topicHealth, topicHealth, produceMode, importing, stopImport, loadMessageEstimate, estimateLoading, estimateLoading, estimatedMessageMetric, estimateError, healthMetric, healthMetric, healthMetric, healthMetric, healthLoading, healthLoading, healthError, loadTopicHealth, healthCollapsed, healthCollapsed,];
        } },
    type: "button",
    'aria-expanded': (!__VLS_ctx.healthCollapsed),
});
(__VLS_ctx.healthCollapsed ? "展开" : "收起");
if (!__VLS_ctx.healthCollapsed) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "health-filter-bar" },
    });
    /** @type {__VLS_StyleScopedClasses['health-filter-bar']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(!__VLS_ctx.healthCollapsed))
                    throw 0;
                return (__VLS_ctx.showAllPartitions = false);
                // @ts-ignore
                [healthCollapsed, healthCollapsed, healthCollapsed, showAllPartitions,];
            } },
        type: "button",
        ...{ class: ({ active: !__VLS_ctx.showAllPartitions }) },
    });
    /** @type {__VLS_StyleScopedClasses['active']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(!__VLS_ctx.healthCollapsed))
                    throw 0;
                return (__VLS_ctx.showAllPartitions = true);
                // @ts-ignore
                [showAllPartitions, showAllPartitions,];
            } },
        type: "button",
        ...{ class: ({ active: __VLS_ctx.showAllPartitions }) },
    });
    /** @type {__VLS_StyleScopedClasses['active']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (__VLS_ctx.visibleHealthPartitions.length);
    if (__VLS_ctx.healthError) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "member-empty" },
        });
        /** @type {__VLS_StyleScopedClasses['member-empty']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        (__VLS_ctx.healthError);
    }
    else if (__VLS_ctx.paginatedHealthPartitions.length) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.table, __VLS_intrinsics.table)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.thead, __VLS_intrinsics.thead)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.tr, __VLS_intrinsics.tr)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.tbody, __VLS_intrinsics.tbody)({});
        for (const [partition] of __VLS_vFor((__VLS_ctx.paginatedHealthPartitions))) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.tr, __VLS_intrinsics.tr)({
                key: (partition.partition),
                ...{ class: ({ 'health-problem-row': !partition.healthy }) },
            });
            /** @type {__VLS_StyleScopedClasses['health-problem-row']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                ...{ class: "partition-tag" },
            });
            /** @type {__VLS_StyleScopedClasses['partition-tag']} */ ;
            (partition.partition);
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            if (partition.leader >= 0) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
                (partition.leader);
            }
            else {
                __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                    ...{ class: "health-problem" },
                });
                /** @type {__VLS_StyleScopedClasses['health-problem']} */ ;
            }
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            (__VLS_ctx.brokerList(partition.replicas));
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            (__VLS_ctx.brokerList(partition.isr));
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            (__VLS_ctx.brokerList(partition.offlineReplicas));
            __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
            if (partition.healthy) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                    ...{ class: "health-status healthy" },
                });
                /** @type {__VLS_StyleScopedClasses['health-status']} */ ;
                /** @type {__VLS_StyleScopedClasses['healthy']} */ ;
            }
            else {
                __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
                    ...{ class: "health-issues" },
                });
                /** @type {__VLS_StyleScopedClasses['health-issues']} */ ;
                for (const [issue] of __VLS_vFor((partition.issues))) {
                    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
                        key: (issue),
                    });
                    (__VLS_ctx.healthIssueLabels[issue]);
                    // @ts-ignore
                    [healthError, healthError, showAllPartitions, visibleHealthPartitions, paginatedHealthPartitions, paginatedHealthPartitions, brokerList, brokerList, brokerList, healthIssueLabels,];
                }
                if (partition.errorMessage) {
                    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
                    (partition.errorMessage);
                }
            }
            // @ts-ignore
            [];
        }
    }
    else if (!__VLS_ctx.healthLoading) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "member-empty" },
        });
        /** @type {__VLS_StyleScopedClasses['member-empty']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
        (__VLS_ctx.showAllPartitions ? "没有分区 Metadata" : "没有异常分区");
        __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        (__VLS_ctx.showAllPartitions ? "Kafka 没有返回可展示的分区信息。" : "当前 Topic 的 Leader、ISR 和副本状态正常。");
    }
    if (__VLS_ctx.visibleHealthPartitions.length > __VLS_ctx.healthPageSize) {
        const __VLS_6 = AppPagination;
        // @ts-ignore
        const __VLS_7 = __VLS_asFunctionalComponent1(__VLS_6, new __VLS_6({
            page: (__VLS_ctx.healthPage),
            pageSize: (__VLS_ctx.healthPageSize),
            total: (__VLS_ctx.visibleHealthPartitions.length),
        }));
        const __VLS_8 = __VLS_7({
            page: (__VLS_ctx.healthPage),
            pageSize: (__VLS_ctx.healthPageSize),
            total: (__VLS_ctx.visibleHealthPartitions.length),
        }, ...__VLS_functionalComponentArgsRest(__VLS_7));
    }
}
__VLS_asFunctionalElement1(__VLS_intrinsics.form, __VLS_intrinsics.form)({
    ...{ onSubmit: (__VLS_ctx.search) },
    ...{ class: "message-search-card" },
});
/** @type {__VLS_StyleScopedClasses['message-search-card']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "search-conditions-heading" },
});
/** @type {__VLS_StyleScopedClasses['search-conditions-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
    value: (__VLS_ctx.matchAny),
    'aria-label': "条件匹配方式",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (false),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (true),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "search-conditions" },
});
/** @type {__VLS_StyleScopedClasses['search-conditions']} */ ;
for (const [condition, index] of __VLS_vFor((__VLS_ctx.conditions))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        key: (condition.id),
        ...{ class: "search-condition-row" },
    });
    /** @type {__VLS_StyleScopedClasses['search-condition-row']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "condition-joiner" },
        ...{ class: ({ muted: index === 0 }) },
    });
    /** @type {__VLS_StyleScopedClasses['condition-joiner']} */ ;
    /** @type {__VLS_StyleScopedClasses['muted']} */ ;
    (index === 0 ? '当' : (__VLS_ctx.matchAny ? '或' : '且'));
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        placeholder: "输入要包含的文字，例如 D2_IP_202609221130_two_4",
    });
    (condition.value);
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.removeSearchCondition(condition.id));
                // @ts-ignore
                [healthLoading, showAllPartitions, showAllPartitions, visibleHealthPartitions, visibleHealthPartitions, healthPageSize, healthPageSize, healthPage, search, matchAny, matchAny, conditions, removeSearchCondition,];
            } },
        type: "button",
        ...{ class: "remove-condition-button" },
        'aria-label': (`删除第 ${index + 1} 条条件`),
    });
    /** @type {__VLS_StyleScopedClasses['remove-condition-button']} */ ;
    // @ts-ignore
    [];
}
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.addSearchCondition) },
    type: "button",
    ...{ class: "add-condition-button" },
});
/** @type {__VLS_StyleScopedClasses['add-condition-button']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "search-options-row" },
});
/** @type {__VLS_StyleScopedClasses['search-options-row']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
    ...{ class: "datetime-label" },
});
/** @type {__VLS_StyleScopedClasses['datetime-label']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
if (__VLS_ctx.timeRangeEnabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "datetime-fields" },
    });
    /** @type {__VLS_StyleScopedClasses['datetime-fields']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        ...{ onFocus: (__VLS_ctx.activateStartTime) },
        ...{ onChange: (__VLS_ctx.closeNativePicker) },
        ...{ class: "date-entry" },
        type: "date",
        name: "message-search-from-date",
        autocomplete: "off",
        lang: "en-CA",
        'aria-label': "开始日期",
    });
    (__VLS_ctx.fromDate);
    /** @type {__VLS_StyleScopedClasses['date-entry']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        ...{ onFocus: (__VLS_ctx.activateStartTime) },
        ...{ class: "clock-entry" },
        type: "time",
        name: "message-search-from-clock",
        step: "1",
        'aria-label': "开始时分秒",
    });
    (__VLS_ctx.fromClock);
    /** @type {__VLS_StyleScopedClasses['clock-entry']} */ ;
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.enableTimeRange) },
        type: "button",
        ...{ class: "datetime-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['datetime-empty']} */ ;
}
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
    ...{ class: "datetime-label" },
});
/** @type {__VLS_StyleScopedClasses['datetime-label']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
if (__VLS_ctx.timeRangeEnabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "datetime-fields" },
    });
    /** @type {__VLS_StyleScopedClasses['datetime-fields']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        ...{ onFocus: (__VLS_ctx.activateEndTime) },
        ...{ onChange: (__VLS_ctx.closeNativePicker) },
        ...{ class: "date-entry" },
        type: "date",
        name: "message-search-to-date",
        autocomplete: "off",
        lang: "en-CA",
        'aria-label': "结束日期",
    });
    (__VLS_ctx.toDate);
    /** @type {__VLS_StyleScopedClasses['date-entry']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        ...{ onFocus: (__VLS_ctx.activateEndTime) },
        ...{ class: "clock-entry" },
        type: "time",
        name: "message-search-to-clock",
        step: "1",
        'aria-label': "结束时分秒",
    });
    (__VLS_ctx.toClock);
    /** @type {__VLS_StyleScopedClasses['clock-entry']} */ ;
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.enableTimeRange) },
        type: "button",
        ...{ class: "datetime-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['datetime-empty']} */ ;
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "time-range-actions" },
});
/** @type {__VLS_StyleScopedClasses['time-range-actions']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.advancedSearchOpen = !__VLS_ctx.advancedSearchOpen);
            // @ts-ignore
            [addSearchCondition, timeRangeEnabled, timeRangeEnabled, activateStartTime, activateStartTime, closeNativePicker, closeNativePicker, fromDate, fromClock, enableTimeRange, enableTimeRange, activateEndTime, activateEndTime, toDate, toClock, advancedSearchOpen, advancedSearchOpen,];
        } },
    type: "button",
    ...{ class: "advanced-search-toggle" },
});
/** @type {__VLS_StyleScopedClasses['advanced-search-toggle']} */ ;
(__VLS_ctx.advancedSearchOpen ? '收起高级设置' : '高级设置');
if (__VLS_ctx.timeRangeEnabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (__VLS_ctx.clearTimeRange) },
        type: "button",
        ...{ class: "clear-time-range" },
    });
    /** @type {__VLS_StyleScopedClasses['clear-time-range']} */ ;
}
if (__VLS_ctx.advancedSearchOpen) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "advanced-search-options" },
    });
    /** @type {__VLS_StyleScopedClasses['advanced-search-options']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (__VLS_ctx.limit),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (20),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (100),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (1000),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (10000),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: (100000),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        type: "number",
        min: "0",
        step: "1",
        inputmode: "numeric",
        required: true,
    });
    (__VLS_ctx.scanLimit);
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "message-search-actions" },
});
/** @type {__VLS_StyleScopedClasses['message-search-actions']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.exportMessages) },
    type: "button",
    ...{ class: "export-button" },
    disabled: (__VLS_ctx.loading || __VLS_ctx.exporting || !__VLS_ctx.messages.length),
});
/** @type {__VLS_StyleScopedClasses['export-button']} */ ;
(__VLS_ctx.exporting ? `正在导出 ${__VLS_ctx.exportProgress} / ${__VLS_ctx.messages.length}` : "导出结果");
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (__VLS_ctx.resetSearch) },
    type: "button",
    ...{ class: "clear-button" },
    disabled: (__VLS_ctx.loading || __VLS_ctx.exporting),
});
/** @type {__VLS_StyleScopedClasses['clear-button']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
    ...{ class: "compact-results-toggle" },
});
/** @type {__VLS_StyleScopedClasses['compact-results-toggle']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.input)({
    type: "checkbox",
    disabled: (__VLS_ctx.loading || __VLS_ctx.exporting),
});
(__VLS_ctx.compactResults);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ onClick: (...[$event]) => {
            return (__VLS_ctx.loading ? __VLS_ctx.cancelSearch() : __VLS_ctx.search());
            // @ts-ignore
            [search, timeRangeEnabled, advancedSearchOpen, advancedSearchOpen, clearTimeRange, limit, scanLimit, exportMessages, loading, loading, loading, loading, exporting, exporting, exporting, exporting, messages, messages, exportProgress, resetSearch, compactResults, cancelSearch,];
        } },
    type: "button",
    ...{ class: "search-button" },
    disabled: (__VLS_ctx.exporting),
});
/** @type {__VLS_StyleScopedClasses['search-button']} */ ;
(__VLS_ctx.loading ? "取消搜索" : "搜索消息");
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "search-meta" },
});
/** @type {__VLS_StyleScopedClasses['search-meta']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.messages.length);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.pageSize);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
(__VLS_ctx.scanned.toLocaleString());
if (__VLS_ctx.searchElapsedMS !== null) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    (__VLS_ctx.formatSearchElapsed(__VLS_ctx.searchElapsedMS));
}
if (__VLS_ctx.truncated) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "scan-warning" },
    });
    /** @type {__VLS_StyleScopedClasses['scan-warning']} */ ;
    (__VLS_ctx.scanLimit.toLocaleString());
}
if (__VLS_ctx.loadError) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "notice error message-error" },
    });
    /** @type {__VLS_StyleScopedClasses['notice']} */ ;
    /** @type {__VLS_StyleScopedClasses['error']} */ ;
    /** @type {__VLS_StyleScopedClasses['message-error']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (__VLS_ctx.loadError);
}
if (__VLS_ctx.messages.length) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "message-list" },
    });
    /** @type {__VLS_StyleScopedClasses['message-list']} */ ;
    for (const [message] of __VLS_vFor((__VLS_ctx.paginatedMessages))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.article, __VLS_intrinsics.article)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.messages.length))
                        throw 0;
                    return (__VLS_ctx.toggleMessage(message));
                    // @ts-ignore
                    [scanLimit, loading, exporting, messages, messages, pageSize, scanned, searchElapsedMS, searchElapsedMS, formatSearchElapsed, truncated, loadError, loadError, paginatedMessages, toggleMessage,];
                } },
            key: (__VLS_ctx.messageId(message)),
            ...{ class: "message-card" },
        });
        /** @type {__VLS_StyleScopedClasses['message-card']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            ...{ class: "partition-tag" },
        });
        /** @type {__VLS_StyleScopedClasses['partition-tag']} */ ;
        (message.partition);
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            ...{ class: "offset-label" },
        });
        /** @type {__VLS_StyleScopedClasses['offset-label']} */ ;
        (message.offset.toLocaleString());
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.time, __VLS_intrinsics.time)({});
        (__VLS_ctx.formatTime(message.timestamp));
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (__VLS_ctx.formatBytes(message.size));
        __VLS_asFunctionalElement1(__VLS_intrinsics.details, __VLS_intrinsics.details)({
            ...{ onClick: () => { } },
            ...{ class: "message-headers" },
        });
        /** @type {__VLS_StyleScopedClasses['message-headers']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.summary, __VLS_intrinsics.summary)({});
        (message.headers?.length || 0);
        if (message.headers?.length) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!(__VLS_ctx.messages.length))
                            throw 0;
                        if (!(message.headers?.length))
                            throw 0;
                        return (__VLS_ctx.copyText(JSON.stringify(message.headers.map(header => ({ key: header.key, value: header.binary ? '二进制内容' : header.null ? null : header.value })), null, 2), `headers-${__VLS_ctx.messageId(message)}`));
                        // @ts-ignore
                        [formatBytes, messageId, messageId, formatTime, copyText,];
                    } },
                type: "button",
            });
            (__VLS_ctx.copied === `headers-${__VLS_ctx.messageId(message)}` ? '已复制' : '复制全部 Headers');
            __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
                ...{ class: "message-headers-scroll" },
            });
            /** @type {__VLS_StyleScopedClasses['message-headers-scroll']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.table, __VLS_intrinsics.table)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.thead, __VLS_intrinsics.thead)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.tr, __VLS_intrinsics.tr)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.th, __VLS_intrinsics.th)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.tbody, __VLS_intrinsics.tbody)({});
            for (const [header, index] of __VLS_vFor((message.headers))) {
                __VLS_asFunctionalElement1(__VLS_intrinsics.tr, __VLS_intrinsics.tr)({
                    key: (index),
                });
                __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
                __VLS_asFunctionalElement1(__VLS_intrinsics.code, __VLS_intrinsics.code)({});
                (header.key);
                __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
                __VLS_asFunctionalElement1(__VLS_intrinsics.pre, __VLS_intrinsics.pre)({});
                (header.binary ? '二进制内容' : header.null ? 'null（无值）' : header.value === '' ? '（空字符串）' : header.value);
                __VLS_asFunctionalElement1(__VLS_intrinsics.td, __VLS_intrinsics.td)({});
                if (!header.binary && !header.null) {
                    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                        ...{ onClick: (...[$event]) => {
                                if (!(__VLS_ctx.messages.length))
                                    throw 0;
                                if (!(message.headers?.length))
                                    throw 0;
                                if (!(!header.binary && !header.null))
                                    throw 0;
                                return (__VLS_ctx.copyText(header.value, `header-${__VLS_ctx.messageId(message)}-${index}`));
                                // @ts-ignore
                                [messageId, messageId, copyText, copied,];
                            } },
                        type: "button",
                    });
                    (__VLS_ctx.copied === `header-${__VLS_ctx.messageId(message)}-${index}` ? '已复制' : '复制值');
                }
                // @ts-ignore
                [messageId, copied,];
            }
        }
        else {
            __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
        }
        if (message.key) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
                ...{ class: "message-key" },
            });
            /** @type {__VLS_StyleScopedClasses['message-key']} */ ;
            __VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
            __VLS_asFunctionalElement1(__VLS_intrinsics.code, __VLS_intrinsics.code)({
                ...{ onClick: () => { } },
            });
            (message.key);
            __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
                ...{ onClick: (...[$event]) => {
                        if (!(__VLS_ctx.messages.length))
                            throw 0;
                        if (!(message.key))
                            throw 0;
                        return (__VLS_ctx.copyText(message.key, `key-${__VLS_ctx.messageId(message)}`));
                        // @ts-ignore
                        [messageId, copyText,];
                    } },
                type: "button",
            });
            (__VLS_ctx.copied === `key-${__VLS_ctx.messageId(message)}` ? "已复制" : "复制 Key");
        }
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            ...{ class: "message-content" },
        });
        /** @type {__VLS_StyleScopedClasses['message-content']} */ ;
        const __VLS_11 = MessageText;
        // @ts-ignore
        const __VLS_12 = __VLS_asFunctionalComponent1(__VLS_11, new __VLS_11({
            value: (__VLS_ctx.loadingMessageIDs.has(__VLS_ctx.messageId(message)) ? '正在读取完整内容…' : (__VLS_ctx.expanded.has(__VLS_ctx.messageId(message)) ? message.value : __VLS_ctx.preview(__VLS_ctx.displayedMessageValue(message)))),
        }));
        const __VLS_13 = __VLS_12({
            value: (__VLS_ctx.loadingMessageIDs.has(__VLS_ctx.messageId(message)) ? '正在读取完整内容…' : (__VLS_ctx.expanded.has(__VLS_ctx.messageId(message)) ? message.value : __VLS_ctx.preview(__VLS_ctx.displayedMessageValue(message)))),
        }, ...__VLS_functionalComponentArgsRest(__VLS_12));
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (...[$event]) => {
                    if (!(__VLS_ctx.messages.length))
                        throw 0;
                    return (__VLS_ctx.copyText(message.value, `value-${__VLS_ctx.messageId(message)}`));
                    // @ts-ignore
                    [messageId, messageId, messageId, messageId, copyText, copied, loadingMessageIDs, expanded, preview, displayedMessageValue,];
                } },
            type: "button",
            disabled: (message.valueOmitted),
        });
        (__VLS_ctx.copied === `value-${__VLS_ctx.messageId(message)}` ? "已复制" : "复制内容");
        if (message.valueOmitted || message.value.length > 240) {
            __VLS_asFunctionalElement1(__VLS_intrinsics.footer, __VLS_intrinsics.footer)({});
            (__VLS_ctx.loadingMessageIDs.has(__VLS_ctx.messageId(message)) ? "正在加载完整内容…" : (message.valueOmitted ? "内容较大，点击加载完整内容" : (__VLS_ctx.expanded.has(__VLS_ctx.messageId(message)) ? "收起内容" : "展开完整内容")));
        }
        // @ts-ignore
        [messageId, messageId, messageId, copied, loadingMessageIDs, expanded,];
    }
    const __VLS_16 = AppPagination;
    // @ts-ignore
    const __VLS_17 = __VLS_asFunctionalComponent1(__VLS_16, new __VLS_16({
        page: (__VLS_ctx.page),
        pageSize: (__VLS_ctx.pageSize),
        total: (__VLS_ctx.messages.length),
    }));
    const __VLS_18 = __VLS_17({
        page: (__VLS_ctx.page),
        pageSize: (__VLS_ctx.pageSize),
        total: (__VLS_ctx.messages.length),
    }, ...__VLS_functionalComponentArgsRest(__VLS_17));
}
else if (!__VLS_ctx.loading && !__VLS_ctx.loadError) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "data-card" },
    });
    /** @type {__VLS_StyleScopedClasses['data-card']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "empty-state message-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    /** @type {__VLS_StyleScopedClasses['message-empty']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "empty-icon" },
    });
    /** @type {__VLS_StyleScopedClasses['empty-icon']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.svg, __VLS_intrinsics.svg)({
        viewBox: "0 0 24 24",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.path)({
        d: "M5 7h14v10H5zM8 4h8M8 20h8",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.path)({
        d: "M9 11h6M9 14h4",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
}
if (__VLS_ctx.loading) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "data-card" },
    });
    /** @type {__VLS_StyleScopedClasses['data-card']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "empty-state message-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['empty-state']} */ ;
    /** @type {__VLS_StyleScopedClasses['message-empty']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "loading-ring" },
    });
    /** @type {__VLS_StyleScopedClasses['loading-ring']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
}
if (__VLS_ctx.pendingTopicAction) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.pendingTopicAction))
                    throw 0;
                return (__VLS_ctx.pendingTopicAction = null);
                // @ts-ignore
                [loading, loading, messages, pageSize, loadError, page, pendingTopicAction, pendingTopicAction,];
            } },
        ...{ class: "app-dialog-backdrop" },
        role: "presentation",
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-backdrop']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
        ...{ class: "app-dialog" },
        role: "alertdialog",
        'aria-modal': "true",
        'aria-labelledby': "topic-action-title",
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
        ...{ class: "app-dialog-kicker" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-kicker']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({
        id: "topic-action-title",
    });
    (__VLS_ctx.pendingTopicAction === 'recreate' ? '清空并重建这个 Topic？' : '永久删除这个 Topic？');
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    (__VLS_ctx.pendingTopicAction === 'recreate' ? '全部消息会被清空，并按原分区数、副本数和自定义配置重建。专属消费组也会被删除。' : 'Topic、全部消息和专属消费组会被永久删除，无法恢复。');
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "app-dialog-actions" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-actions']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.pendingTopicAction))
                    throw 0;
                return (__VLS_ctx.pendingTopicAction = null);
                // @ts-ignore
                [pendingTopicAction, pendingTopicAction, pendingTopicAction,];
            } },
        type: "button",
        ...{ class: "app-dialog-cancel" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-cancel']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.pendingTopicAction))
                    throw 0;
                __VLS_ctx.confirmedTopicAction = __VLS_ctx.pendingTopicAction;
                __VLS_ctx.pendingTopicAction = null;
                __VLS_ctx.confirmedTopicAction === 'delete' ? __VLS_ctx.removeTopic() : __VLS_ctx.recreateCurrentTopic();
                // @ts-ignore
                [pendingTopicAction, pendingTopicAction, confirmedTopicAction, confirmedTopicAction, removeTopic, recreateCurrentTopic,];
            } },
        type: "button",
        ...{ class: "app-dialog-danger" },
    });
    /** @type {__VLS_StyleScopedClasses['app-dialog-danger']} */ ;
    (__VLS_ctx.pendingTopicAction === 'recreate' ? '确认清空并重建' : '确认永久删除');
}
// @ts-ignore
[pendingTopicAction,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

import test from "node:test";
import assert from "node:assert/strict";
import * as api from "./connections.js";

// Capture actual requests from the UI API helpers; a saved reference must reach
// all operations even though the browser no longer has either password.
test("Topic, consumer and message APIs preserve saved references and query parameters", async (t) => {
  const payload = { connectionId: "shared-cluster", brokers: ["broker:9092"], password: "", sshPassword: "" };
  const search = { fromTime: "2026-12-01T00:00:00Z", toTime: "2026-12-02T00:00:00Z", conditions: [{ field: "key", value: "订单" }], matchAny: true, limit: 50, scanLimit: 0, compactResults: true };
  const topic = "topic/name";
  const base = "/api/v1/topics/topic%2Fname";
  const controller = new AbortController();
  const cases = [
    [() => api.listTopics(payload), "/api/v1/topics/list", {}],
    [() => api.listConsumers(payload), "/api/v1/consumers/list", {}],
    [() => api.listConsumerPartitions("group/name", payload), "/api/v1/consumers/group%2Fname/partitions", {}],
    [() => api.fetchTopicHealth(topic, payload), `${base}/health`, {}],
    [() => api.fetchTopicMessageEstimate(topic, payload), `${base}/messages/estimate`, {}],
    [() => api.readTopicMessage(topic, payload, 2, 12345), `${base}/messages/read`, { partition: 2, offset: 12345 }],
    [() => api.searchTopicMessages(topic, payload, search, controller.signal), `${base}/messages/search`, search, controller.signal],
    [() => api.startTopicMessageSearch(topic, payload, search), `${base}/messages/search/start`, search],
    [() => api.fetchMetricSnapshot(payload, topic, "group-a"), "/api/v1/metrics/snapshot", { topic, groupId: "group-a" }],
  ];
  let current;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, current[1]);
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { ...payload, ...current[2] });
    assert.equal(init.signal, current[3]);
    return new Response(JSON.stringify({ items: [], total: 0, taskId: "task-1" }));
  });
  for (current of cases) {
    assert.deepEqual(await current[0](), { items: [], total: 0, taskId: "task-1" });
  }
});

test("saved connection operations retain backend errors and search polling/cancel behavior", async (t) => {
  const payload = { connectionId: "deleted-profile" };
  t.mock.method(globalThis, "fetch", async () => new Response('{"message":"集群配置不存在，请刷新列表"}', { status: 404 }));
  for (const run of [() => api.listTopics(payload), () => api.listConsumers(payload), () => api.searchTopicMessages("orders", payload, { limit: 10 })]) {
    await assert.rejects(run, /集群配置不存在，请刷新列表/);
  }
  t.mock.method(globalThis, "fetch", async (path, init) => {
    if (init?.method === "POST") {
      assert.equal(path, "/api/v1/topics/orders/messages/search/task-1/cancel");
      assert.deepEqual(JSON.parse(init.body), {});
      return new Response('{"success":true}');
    }
    assert.equal(path, "/api/v1/topics/orders/messages/search/task-1");
    return new Response('{"done":false,"scanned":100}');
  });
  assert.deepEqual(await api.fetchTopicMessageSearchStatus("orders", "task-1"), { done: false, scanned: 100 });
  assert.deepEqual(await api.cancelTopicMessageSearch("orders", "task-1"), { success: true });
});

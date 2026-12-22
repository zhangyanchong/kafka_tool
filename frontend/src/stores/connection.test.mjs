import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";

class MemoryStorage {
  #values = new Map();

  getItem(key) {
    return this.#values.get(key) ?? null;
  }

  setItem(key, value) {
    this.#values.set(key, String(value));
  }

  removeItem(key) {
    this.#values.delete(key);
  }
}

const savedConnections = [
  {
    id: "cluster-a",
    config: {
      name: "集群 A",
      brokers: ["a.example.com:9092"],
      securityProtocol: "PLAINTEXT",
      saslMechanism: "PLAIN",
      username: "",
      password: "",
      tlsSkipVerify: false,
      connectionTimeoutSeconds: 60,
    },
    brokerCount: 3,
    lastConnectedAt: "2026-08-01T00:00:00.000Z",
  },
  {
    id: "cluster-b",
    config: {
      name: "集群 B",
      brokers: ["b.example.com:9092"],
      securityProtocol: "PLAINTEXT",
      saslMechanism: "PLAIN",
      username: "",
      password: "",
      tlsSkipVerify: false,
      connectionTimeoutSeconds: 60,
    },
    brokerCount: 2,
    lastConnectedAt: "2026-08-02T00:00:00.000Z",
  },
];

const storage = new MemoryStorage();
storage.setItem("kafka-tool.connections", JSON.stringify(savedConnections));
storage.setItem("kafka-tool.active-connection", "cluster-a");
globalThis.localStorage = storage;
globalThis.fetch = async () => new Response(JSON.stringify({
  success: true,
  message: "ok",
  brokerCount: 4,
  durationMs: 8,
}), { status: 200, headers: { "Content-Type": "application/json" } });

const { useConnectionStore } = await import("./connection.js");

test("editing overwrites the saved connection without creating a duplicate", async () => {
  setActivePinia(createPinia());
  const store = useConnectionStore();

  assert.equal(store.beginEdit("cluster-b"), true);
  assert.equal(store.activeId, "cluster-a");
  store.form.name = "集群 B（修改）";
  assert.equal(await store.test(), true);

  assert.equal(store.connections.length, 2);
  assert.equal(store.connections.find((item) => item.id === "cluster-b")?.config.name, "集群 B（修改）");
  assert.equal(store.activeId, "cluster-b");
});

test("deleting another connection preserves the active one, then deleting active clears it", async () => {
  storage.setItem("kafka-tool.connections", JSON.stringify(savedConnections));
  storage.setItem("kafka-tool.active-connection", "cluster-a");
  setActivePinia(createPinia());
  const store = useConnectionStore();

  assert.equal(await store.deleteConnection("cluster-b"), true);
  assert.equal(store.activeId, "cluster-a");
  assert.equal(store.form.name, "集群 A");

  assert.equal(await store.deleteConnection("cluster-a"), true);
  assert.equal(store.activeId, "");
  assert.equal(storage.getItem("kafka-tool.active-connection"), null);
  assert.equal(store.connections.length, 0);
});

test("SSH password is persisted for the saved connection", async () => {
  storage.setItem("kafka-tool.connections", JSON.stringify(savedConnections));
  storage.setItem("kafka-tool.active-connection", "cluster-a");
  setActivePinia(createPinia());
  const store = useConnectionStore();

  assert.equal(store.form.sshEnabled, false);
  store.form.sshEnabled = true;
  store.form.sshAddress = "jump.example.com:22";
  store.form.sshUsername = "deploy";
  store.form.sshPassword = "ssh-secret";
  assert.equal(await store.test(), true);

  const persisted = JSON.parse(storage.getItem("kafka-tool.connections"));
  assert.equal(persisted.find((item) => item.id === "cluster-a").config.sshPassword, "ssh-secret");
  assert.equal(store.activate("cluster-a"), true);
  assert.equal(store.form.sshPassword, "ssh-secret");
});


test("server profiles load on another browser and keep credentials off browser storage", async () => {
  storage.setItem("kafka-tool.connections", JSON.stringify(savedConnections));
  setActivePinia(createPinia());
  const store = useConnectionStore();
  const remote = { ...savedConnections[0], id: "shared", hasPassword: true, hasSSHPassword: true };
  const requests = [];
  globalThis.fetch = async (path, init) => {
    requests.push({ path, init });
    if (init?.method === "DELETE") return new Response('{"success":true}');
    if (path === "/api/v1/connections/test") return new Response('{"success":true,"brokerCount":3}');
    if (init?.method === "POST") return new Response(JSON.stringify(remote));
    return new Response(JSON.stringify({ items: [remote] }));
  };
  await store.initialize();
  assert.equal(store.serverMode, true);
  assert.equal(store.activate("shared"), true);
  assert.equal(store.form.connectionId, "shared");
  assert.equal(store.form.password, "");
  assert.equal(store.form.sshPassword, "");
  store.form.password = "new-password";
  assert.equal(await store.test(), true);
  assert.equal(store.form.password, "");
  assert.equal(storage.getItem("kafka-tool.connections").includes("new-password"), false);
  await store.deleteConnection("shared");
  assert.equal(store.connections.length, 0);
  assert.equal(requests.at(-1).init.method, "DELETE");
});

test("Mac preserves remaining legacy SSH credentials until each import succeeds", async (t) => {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  t.after(() => {
    if (previousLocation) Object.defineProperty(globalThis, "location", previousLocation);
    else delete globalThis.location;
  });
  Object.defineProperty(globalThis, "location", { configurable: true, value: { protocol: "wails:" } });
  const legacy = savedConnections.map(({ config, ...profile }) => ({
    ...profile,
    config: { ...config, sshPassword: profile.id },
  }));
  const original = JSON.stringify(legacy);
  storage.setItem("kafka-tool.connections", original);
  t.mock.method(globalThis, "fetch", async () => new Response('{"items":[]}'));

  setActivePinia(createPinia());
  const store = useConnectionStore();
  await store.initialize();
  assert.equal(storage.getItem("kafka-tool.connections"), original);
  store.importLegacy("cluster-a");
  assert.equal(store.form.sshPassword, "cluster-a");

  store.removeLegacy("cluster-a");
  const remaining = JSON.parse(storage.getItem("kafka-tool.connections"));
  assert.deepEqual(remaining.map(item => [item.id, item.config.sshPassword]), [["cluster-b", "cluster-b"]]);
});

for (const [platform, location] of [
  ["Mac", { protocol: "wails:" }],
  ["Windows", { protocol: "http:", origin: "http://wails.localhost" }],
]) {
  test(`${platform} auto-migrates old connections into the regular list`, async (t) => {
    const previousLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
    t.after(() => {
      if (previousLocation) Object.defineProperty(globalThis, "location", previousLocation);
      else delete globalThis.location;
    });
    Object.defineProperty(globalThis, "location", { configurable: true, value: location });
    storage.setItem("kafka-tool.connections", JSON.stringify(savedConnections));
    storage.setItem("kafka-tool.active-connection", "cluster-a");
    t.mock.method(globalThis, "fetch", async (path, init) => {
      assert.equal(path, "/api/v1/connections");
      if (!init?.method) return new Response('{"items":[]}');
      const { legacyId, ...connection } = JSON.parse(init.body);
      return new Response(JSON.stringify({ ...connection, id: "legacy-" + legacyId }));
    });
    setActivePinia(createPinia());
    const store = useConnectionStore();
    await store.initialize();
    assert.deepEqual(store.connections.map(item => item.id), ["legacy-cluster-a", "legacy-cluster-b"]);
    assert.equal(store.activeId, "legacy-cluster-a");
    assert.deepEqual(store.legacyConnections, []);
    assert.equal(storage.getItem("kafka-tool.connections"), "[]");
  });
}

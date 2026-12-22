import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useConnectionStore } from "@/stores/connection";
import { currentTheme, renderTheme } from "@/theme";
const store = useConnectionStore();
const router = useRouter();
const route = useRoute();
const brokerText = ref("");
const showPassword = ref(false);
const copyStatus = ref("");
async function copyDiagnostics() {
    try {
        await navigator.clipboard.writeText(store.diagnostics);
        copyStatus.value = "已复制";
    }
    catch {
        copyStatus.value = "复制不可用，请选中下方详情手动复制";
    }
}
const showSSHPassword = ref(false);
const editing = computed(() => route.query.mode === "edit" && typeof route.query.id === "string");
const reconnecting = computed(() => !editing.value && typeof route.query.id === "string");
const brokerCount = computed(() => brokerText.value.split(/[\n,]/).map((v) => v.trim()).filter(Boolean).length);
onMounted(() => {
    renderTheme("light");
    const connectionId = typeof route.query.id === "string" ? route.query.id : "";
    const loaded = editing.value
        ? store.beginEdit(connectionId)
        : connectionId
            ? store.activate(connectionId)
            : false;
    if (!loaded) {
        if (typeof route.query.legacy === "string" && route.query.legacy !== "1")
            store.importLegacy(route.query.legacy);
        else if (route.query.legacy !== "1")
            store.beginAdd();
    }
    brokerText.value = store.form.brokers.join("\n");
});
onBeforeUnmount(() => renderTheme(currentTheme.value));
async function submit() {
    copyStatus.value = "";
    store.form.brokers = brokerText.value
        .split(/[\n,]/)
        .map((item) => item.trim())
        .filter(Boolean);
    if (await store.test()) {
        if (typeof route.query.legacy === "string")
            store.removeLegacy(route.query.legacy);
        const requested = typeof route.query.returnTo === 'string' ? route.query.returnTo : '';
        const destination = /^\/dashboard\/topics(?:[/?]|$)/.test(requested) ? requested : '/dashboard';
        window.setTimeout(() => router.push(editing.value ? "/" : destination), 900);
    }
}
const __VLS_ctx = {
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['connection-error-content']} */ ;
/** @type {__VLS_StyleScopedClasses['connection-error-content']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.main, __VLS_intrinsics.main)({
    ...{ class: "connect-page" },
});
/** @type {__VLS_StyleScopedClasses['connect-page']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "brand-panel" },
});
/** @type {__VLS_StyleScopedClasses['brand-panel']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({});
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
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "hero-copy" },
});
/** @type {__VLS_StyleScopedClasses['hero-copy']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "eyebrow" },
});
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.h1, __VLS_intrinsics.h1)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.br)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.em, __VLS_intrinsics.em)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "signal-card" },
});
/** @type {__VLS_StyleScopedClasses['signal-card']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "signal-heading" },
});
/** @type {__VLS_StyleScopedClasses['signal-heading']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "bars" },
});
/** @type {__VLS_StyleScopedClasses['bars']} */ ;
for (const [height] of __VLS_vFor(([25, 42, 34, 68, 54, 82, 64, 91, 72, 86, 58, 77]))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({
        key: (height),
        ...{ style: ({ height: `${height}%` }) },
    });
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "signal-foot" },
});
/** @type {__VLS_StyleScopedClasses['signal-foot']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
(__VLS_ctx.store.serverMode ? "共享集群 · 密码在服务端加密保存" : "Kafka 密码不会保存到本地");
__VLS_asFunctionalElement1(__VLS_intrinsics.section, __VLS_intrinsics.section)({
    ...{ class: "form-panel" },
});
/** @type {__VLS_StyleScopedClasses['form-panel']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "form-wrap" },
});
/** @type {__VLS_StyleScopedClasses['form-wrap']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.header, __VLS_intrinsics.header)({});
let __VLS_0;
/** @ts-ignore @type { | typeof __VLS_components.RouterLink | typeof __VLS_components.RouterLink} */
RouterLink;
// @ts-ignore
const __VLS_1 = __VLS_asFunctionalComponent1(__VLS_0, new __VLS_0({
    ...{ class: "back-link" },
    to: "/",
}));
const __VLS_2 = __VLS_1({
    ...{ class: "back-link" },
    to: "/",
}, ...__VLS_functionalComponentArgsRest(__VLS_1));
/** @type {__VLS_StyleScopedClasses['back-link']} */ ;
const { default: __VLS_5 } = __VLS_3.slots;
// @ts-ignore
[store,];
var __VLS_3;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "step" },
});
/** @type {__VLS_StyleScopedClasses['step']} */ ;
(__VLS_ctx.editing ? "EDIT CLUSTER" : __VLS_ctx.reconnecting ? "RECONNECT" : "ADD / CONNECT");
__VLS_asFunctionalElement1(__VLS_intrinsics.h2, __VLS_intrinsics.h2)({});
(__VLS_ctx.editing ? "修改 Kafka 集群" : __VLS_ctx.reconnecting ? "连接 Kafka 集群" : "添加 Kafka 集群");
if (__VLS_ctx.editing) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    (__VLS_ctx.store.serverMode ? "修改后重新测试并保存；密码留空则保留已保存的密码。" : "修改配置后需要重新测试连接；Kafka 密码不会保存在本地。");
}
else if (__VLS_ctx.reconnecting) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
    (__VLS_ctx.store.serverMode ? "服务端自动使用已保存的凭据；密码留空保持不变。" : "Kafka 密码需要重新输入。");
}
else {
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({});
}
__VLS_asFunctionalElement1(__VLS_intrinsics.form, __VLS_intrinsics.form)({
    ...{ onSubmit: (__VLS_ctx.submit) },
});
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.input)({
    placeholder: "例如：生产环境 Kafka",
    autocomplete: "off",
});
(__VLS_ctx.store.form.name);
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
(__VLS_ctx.brokerCount);
__VLS_asFunctionalElement1(__VLS_intrinsics.textarea, __VLS_intrinsics.textarea)({
    value: (__VLS_ctx.brokerText),
    rows: "3",
    required: true,
    spellcheck: "false",
    placeholder: "192.168.1.101:9092&#10;192.168.1.102:9092&#10;kafka-03.example.com:9092",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "grid" },
});
/** @type {__VLS_StyleScopedClasses['grid']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
    value: (__VLS_ctx.store.form.securityProtocol),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: "PLAINTEXT",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: "SSL",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: "SASL_PLAINTEXT",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: "SASL_SSL",
});
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
    value: (__VLS_ctx.store.form.connectionTimeoutSeconds),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (5),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (10),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (20),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (30),
});
__VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
    value: (60),
});
if (__VLS_ctx.store.usesSasl) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.select, __VLS_intrinsics.select)({
        value: (__VLS_ctx.store.form.saslMechanism),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "PLAIN",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "SCRAM-SHA-256",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.option, __VLS_intrinsics.option)({
        value: "SCRAM-SHA-512",
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "grid" },
    });
    /** @type {__VLS_StyleScopedClasses['grid']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        required: true,
        autocomplete: "username",
        placeholder: "Kafka username",
    });
    (__VLS_ctx.store.form.username);
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "password" },
    });
    /** @type {__VLS_StyleScopedClasses['password']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        type: (__VLS_ctx.showPassword ? 'text' : 'password'),
        autocomplete: "current-password",
        placeholder: "••••••••",
    });
    (__VLS_ctx.store.form.password);
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.store.usesSasl))
                    throw 0;
                return (__VLS_ctx.showPassword = !__VLS_ctx.showPassword);
                // @ts-ignore
                [store, store, store, store, store, store, store, store, store, editing, editing, editing, reconnecting, reconnecting, reconnecting, submit, brokerCount, brokerText, showPassword, showPassword, showPassword,];
            } },
        type: "button",
    });
    (__VLS_ctx.showPassword ? "隐藏" : "显示");
}
if (__VLS_ctx.store.usesTls) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
        ...{ class: "check" },
    });
    /** @type {__VLS_StyleScopedClasses['check']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        type: "checkbox",
    });
    (__VLS_ctx.store.form.tlsSkipVerify);
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
}
__VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({
    ...{ class: "check" },
});
/** @type {__VLS_StyleScopedClasses['check']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.input)({
    type: "checkbox",
});
(__VLS_ctx.store.form.sshEnabled);
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
__VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
if (__VLS_ctx.store.form.sshEnabled) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        required: true,
        autocomplete: "off",
        placeholder: "jump.example.com:22",
    });
    (__VLS_ctx.store.form.sshAddress);
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "grid" },
    });
    /** @type {__VLS_StyleScopedClasses['grid']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        required: true,
        autocomplete: "username",
        placeholder: "SSH username",
    });
    (__VLS_ctx.store.form.sshUsername);
    __VLS_asFunctionalElement1(__VLS_intrinsics.label, __VLS_intrinsics.label)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "password" },
    });
    /** @type {__VLS_StyleScopedClasses['password']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.input)({
        type: (__VLS_ctx.showSSHPassword ? 'text' : 'password'),
        required: (!__VLS_ctx.store.serverMode || !__VLS_ctx.store.form.connectionId),
        autocomplete: "current-password",
        placeholder: "••••••••",
    });
    (__VLS_ctx.store.form.sshPassword);
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                if (!(__VLS_ctx.store.form.sshEnabled))
                    throw 0;
                return (__VLS_ctx.showSSHPassword = !__VLS_ctx.showSSHPassword);
                // @ts-ignore
                [store, store, store, store, store, store, store, store, store, showPassword, showSSHPassword, showSSHPassword, showSSHPassword,];
            } },
        type: "button",
    });
    (__VLS_ctx.showSSHPassword ? "隐藏" : "显示");
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    (__VLS_ctx.store.serverMode ? "SSH 密码在服务端加密保存，留空保持不变。" : "SSH 密码保存在本机连接配置中。");
}
if (__VLS_ctx.store.result) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "notice success" },
    });
    /** @type {__VLS_StyleScopedClasses['notice']} */ ;
    /** @type {__VLS_StyleScopedClasses['success']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (__VLS_ctx.store.result.brokerCount);
    (__VLS_ctx.store.result.durationMs);
}
if (__VLS_ctx.store.error) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "notice error" },
    });
    /** @type {__VLS_StyleScopedClasses['notice']} */ ;
    /** @type {__VLS_StyleScopedClasses['error']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "connection-error-content" },
    });
    /** @type {__VLS_StyleScopedClasses['connection-error-content']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.p, __VLS_intrinsics.p)({
        ...{ class: "connection-error-message" },
    });
    /** @type {__VLS_StyleScopedClasses['connection-error-message']} */ ;
    (__VLS_ctx.store.error.split("\n")[0]);
    if (__VLS_ctx.store.diagnostics) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.details, __VLS_intrinsics.details)({
            open: true,
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.summary, __VLS_intrinsics.summary)({});
        __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
            ...{ onClick: (__VLS_ctx.copyDiagnostics) },
            type: "button",
            ...{ class: "diagnostic-copy" },
        });
        /** @type {__VLS_StyleScopedClasses['diagnostic-copy']} */ ;
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
            role: "status",
        });
        (__VLS_ctx.copyStatus);
        __VLS_asFunctionalElement1(__VLS_intrinsics.pre, __VLS_intrinsics.pre)({
            tabindex: "0",
        });
        (__VLS_ctx.store.diagnostics);
    }
}
__VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
    ...{ class: "submit" },
    type: "submit",
    disabled: (__VLS_ctx.store.testing),
});
/** @type {__VLS_StyleScopedClasses['submit']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
(__VLS_ctx.store.testing ? "正在连接…" : __VLS_ctx.editing ? "测试并保存" : "测试并连接");
__VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
(__VLS_ctx.store.testing ? "···" : "→");
// @ts-ignore
[store, store, store, store, store, store, store, store, store, store, store, editing, showSSHPassword, copyDiagnostics, copyStatus,];
const __VLS_export = (await import('vue')).defineComponent({});
export default {};

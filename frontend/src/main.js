import { createApp } from "vue";
import { createPinia } from "pinia";
import { useConnectionStore } from "./stores/connection";
import App from "./App.vue";
import router from "./router";
import { initializeTheme } from "./theme";
import "./styles.css";
initializeTheme();
const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
async function start() {
    try {
        await useConnectionStore(pinia).initialize();
        app.use(router).mount("#app");
    }
    catch (error) {
        const root = document.getElementById("app");
        if (root)
            root.textContent = `无法加载集群配置：${error instanceof Error ? error.message : String(error)}。请刷新重试。`;
    }
}
void start();

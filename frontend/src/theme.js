import { ref } from "vue";
const STORAGE_KEY = "kafka-tool.theme";
const supportedThemes = ["blue", "light", "sand"];
function loadTheme() {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        const saved = (stored === "dark" ? "blue" : stored === "forest" ? "sand" : stored);
        return saved && supportedThemes.includes(saved) ? saved : "light";
    }
    catch {
        return "light";
    }
}
export const currentTheme = ref(loadTheme());
export function renderTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = "light";
}
export function applyTheme(theme) {
    currentTheme.value = theme;
    renderTheme(theme);
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    }
    catch {
        // The theme still applies for this session when storage is unavailable.
    }
}
export function initializeTheme() {
    renderTheme(currentTheme.value);
}

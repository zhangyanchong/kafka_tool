import { computed, ref } from 'vue';
import { lagPaths } from '@/utils/lagMonitor';
const props = defineProps();
const hidden = ref([]);
const hover = ref(null);
const end = computed(() => props.now);
const start = computed(() => end.value - props.rangeMinutes * 60000);
const active = computed(() => props.series.filter(s => !hidden.value.includes(s.key)));
const maximum = computed(() => {
    let max = 0;
    for (const series of active.value)
        for (const point of series.points)
            if (point.time >= start.value && point.time <= end.value && point.lag !== null && point.lag > max)
                max = point.lag;
    return Math.max(4, Math.ceil(max * 1.15 / 4) * 4);
});
const traces = computed(() => active.value.map(series => ({ ...series, paths: lagPaths(series.points, start.value, end.value, maximum.value, Math.max(10000, props.intervalSeconds * 2500)) })));
const hasSamples = computed(() => active.value.some(s => s.points.some(p => p.time >= start.value && p.time <= end.value && p.lag !== null)));
const time = (value) => new Date(value).toLocaleTimeString('zh-CN', { hour12: false });
const number = (value) => value.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
const compact = (value) => new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
function latest(series) { return series.points.at(-1); }
function nearest(series, at) {
    let selected;
    for (const point of series.points)
        if (point.time >= start.value && point.time <= end.value && (!selected || Math.abs(point.time - at) < Math.abs(selected.time - at)))
            selected = point;
    return selected && Math.abs(selected.time - at) <= Math.max(10000, props.intervalSeconds * 2500) ? selected : undefined;
}
const hoverTime = computed(() => hover.value === null ? null : start.value + hover.value * (end.value - start.value));
const tooltip = computed(() => hoverTime.value === null ? [] : active.value.map(s => ({ name: s.name, color: s.color, point: nearest(s, hoverTime.value) })));
function move(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width * 1000;
    hover.value = Math.max(0, Math.min(1, (x - 74) / 886));
}
function toggle(key) { hidden.value = hidden.value.includes(key) ? hidden.value.filter(k => k !== key) : [...hidden.value, key]; }
const __VLS_ctx = {
    ...{},
    ...{},
    ...{},
    ...{},
};
let __VLS_components;
let __VLS_intrinsics;
let __VLS_directives;
/** @type {__VLS_StyleScopedClasses['lag-plot']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-plot']} */ ;
/** @type {__VLS_StyleScopedClasses['grid-line']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-plot']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-chart" },
});
/** @type {__VLS_StyleScopedClasses['lag-chart']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({
    ...{ class: "axis-caption" },
});
/** @type {__VLS_StyleScopedClasses['axis-caption']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ onPointerleave: (...[$event]) => {
            return (__VLS_ctx.hover = null);
            // @ts-ignore
            [hover,];
        } },
    ...{ class: "lag-plot" },
});
/** @type {__VLS_StyleScopedClasses['lag-plot']} */ ;
__VLS_asFunctionalElement1(__VLS_intrinsics.svg, __VLS_intrinsics.svg)({
    ...{ onPointermove: (__VLS_ctx.move) },
    viewBox: "0 0 1000 280",
    role: "img",
    'aria-label': "消费组积压趋势，横轴为时间，纵轴为积压条数",
});
for (const [i] of __VLS_vFor((5))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.g, __VLS_intrinsics.g)({
        key: (i),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.line)({
        x1: "74",
        x2: "960",
        y1: (30 + (i - 1) * 52.5),
        y2: (30 + (i - 1) * 52.5),
        ...{ class: "grid-line" },
    });
    /** @type {__VLS_StyleScopedClasses['grid-line']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.text, __VLS_intrinsics.text)({
        x: "62",
        y: (34 + (i - 1) * 52.5),
        'text-anchor': "end",
    });
    (__VLS_ctx.compact(__VLS_ctx.maximum * (5 - i) / 4));
    // @ts-ignore
    [move, compact, maximum,];
}
for (const [i] of __VLS_vFor((6))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.g, __VLS_intrinsics.g)({
        key: (`time-${i}`),
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.line)({
        x1: (74 + (i - 1) * 177.2),
        x2: (74 + (i - 1) * 177.2),
        y1: "30",
        y2: "240",
        ...{ class: "grid-line vertical" },
    });
    /** @type {__VLS_StyleScopedClasses['grid-line']} */ ;
    /** @type {__VLS_StyleScopedClasses['vertical']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.text, __VLS_intrinsics.text)({
        x: (74 + (i - 1) * 177.2),
        y: "265",
        'text-anchor': "middle",
    });
    (__VLS_ctx.time(__VLS_ctx.start + (__VLS_ctx.end - __VLS_ctx.start) * (i - 1) / 5));
    // @ts-ignore
    [time, start, start, end,];
}
for (const [series] of __VLS_vFor((__VLS_ctx.traces))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.g, __VLS_intrinsics.g)({
        key: (series.key),
    });
    for (const [path, index] of __VLS_vFor((series.paths))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.path)({
            key: (index),
            d: (path),
            fill: "none",
            stroke: (series.color),
            'stroke-width': "2.5",
            'stroke-linejoin': "round",
            'stroke-linecap': "round",
        });
        // @ts-ignore
        [traces,];
    }
    if (__VLS_ctx.latest(series)?.lag !== null && __VLS_ctx.latest(series) && __VLS_ctx.latest(series).time >= __VLS_ctx.start && __VLS_ctx.latest(series).time <= __VLS_ctx.end) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.circle)({
            cx: (74 + (__VLS_ctx.latest(series).time - __VLS_ctx.start) / (__VLS_ctx.end - __VLS_ctx.start) * 886),
            cy: (240 - __VLS_ctx.latest(series).lag / __VLS_ctx.maximum * 210),
            r: "3.5",
            fill: (series.color),
        });
    }
    // @ts-ignore
    [maximum, start, start, start, end, end, latest, latest, latest, latest, latest, latest,];
}
if (__VLS_ctx.hover !== null && __VLS_ctx.hasSamples) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.line)({
        x1: (74 + __VLS_ctx.hover * 886),
        x2: (74 + __VLS_ctx.hover * 886),
        y1: "30",
        y2: "240",
        stroke: "#9aa89f",
        'stroke-dasharray': "5 4",
    });
}
if (!__VLS_ctx.hasSamples) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "chart-empty" },
    });
    /** @type {__VLS_StyleScopedClasses['chart-empty']} */ ;
    (!__VLS_ctx.series.length ? '添加消费组后，在这里查看真实积压曲线' : __VLS_ctx.hidden.length === __VLS_ctx.series.length ? '点击下方图例显示曲线' : __VLS_ctx.paused ? '保存并启动后台监控后，在这里查看积压历史' : '等待有效采样；失败的数据不会显示为 0');
}
if (__VLS_ctx.hoverTime !== null && __VLS_ctx.hasSamples) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
        ...{ class: "lag-tooltip" },
        ...{ style: ({ left: `${Math.min(65, Math.max(5, (__VLS_ctx.hover || 0) * 85))}%` }) },
    });
    /** @type {__VLS_StyleScopedClasses['lag-tooltip']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    (__VLS_ctx.time(__VLS_ctx.hoverTime));
    for (const [item] of __VLS_vFor((__VLS_ctx.tooltip))) {
        __VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
            key: (item.name),
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({
            ...{ style: ({ background: item.color }) },
        });
        __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
        (item.name);
        __VLS_asFunctionalElement1(__VLS_intrinsics.b, __VLS_intrinsics.b)({});
        (item.point?.lag == null ? '无有效数据' : `${__VLS_ctx.number(item.point.lag)} 条`);
        // @ts-ignore
        [hover, hover, hover, hover, time, hasSamples, hasSamples, hasSamples, series, series, hidden, paused, hoverTime, hoverTime, tooltip, number,];
    }
}
__VLS_asFunctionalElement1(__VLS_intrinsics.div, __VLS_intrinsics.div)({
    ...{ class: "lag-legends" },
});
/** @type {__VLS_StyleScopedClasses['lag-legends']} */ ;
for (const [series] of __VLS_vFor((props.series))) {
    __VLS_asFunctionalElement1(__VLS_intrinsics.button, __VLS_intrinsics.button)({
        ...{ onClick: (...[$event]) => {
                return (__VLS_ctx.toggle(series.key));
                // @ts-ignore
                [toggle,];
            } },
        key: (series.key),
        ...{ class: ({ muted: __VLS_ctx.hidden.includes(series.key) }) },
        'aria-pressed': (!__VLS_ctx.hidden.includes(series.key)),
        title: (__VLS_ctx.latest(series)?.error || '点击隐藏或显示曲线'),
    });
    /** @type {__VLS_StyleScopedClasses['muted']} */ ;
    __VLS_asFunctionalElement1(__VLS_intrinsics.i, __VLS_intrinsics.i)({
        ...{ style: ({ background: series.color }) },
    });
    __VLS_asFunctionalElement1(__VLS_intrinsics.span, __VLS_intrinsics.span)({});
    (series.name);
    __VLS_asFunctionalElement1(__VLS_intrinsics.strong, __VLS_intrinsics.strong)({});
    (__VLS_ctx.latest(series)?.lag == null ? '—' : `${__VLS_ctx.number(__VLS_ctx.latest(series).lag)} 条`);
    __VLS_asFunctionalElement1(__VLS_intrinsics.small, __VLS_intrinsics.small)({});
    (__VLS_ctx.latest(series)?.error || (__VLS_ctx.latest(series) ? `${__VLS_ctx.time(__VLS_ctx.latest(series).time)} 更新` : '待采样'));
    // @ts-ignore
    [time, latest, latest, latest, latest, latest, latest, hidden, hidden, number,];
}
// @ts-ignore
[];
const __VLS_export = (await import('vue')).defineComponent({
    __typeProps: {},
});
export default {};

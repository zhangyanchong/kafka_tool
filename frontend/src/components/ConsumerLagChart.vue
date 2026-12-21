<script setup lang="ts">
import { computed, ref } from 'vue';
import { lagPaths, type LagPoint } from '@/utils/lagMonitor';
export interface LagSeries { key: string; name: string; color: string; points: LagPoint[] }
const props = defineProps<{ series: LagSeries[]; now: number; rangeMinutes: number; intervalSeconds: number; paused: boolean }>();
const hidden = ref<string[]>([]);
const hover = ref<number | null>(null);
const end = computed(() => props.now);
const start = computed(() => end.value - props.rangeMinutes * 60000);
const active = computed(() => props.series.filter(s => !hidden.value.includes(s.key)));
const maximum = computed(() => {
 let max = 0;
 for (const series of active.value) for (const point of series.points) if (point.time >= start.value && point.time <= end.value && point.lag !== null && point.lag > max) max = point.lag;
 return Math.max(4, Math.ceil(max * 1.15 / 4) * 4);
});
const traces = computed(() => active.value.map(series => ({ ...series, paths: lagPaths(series.points, start.value, end.value, maximum.value, Math.max(10000, props.intervalSeconds * 2500)) })));
const hasSamples = computed(() => active.value.some(s => s.points.some(p => p.time >= start.value && p.time <= end.value && p.lag !== null)));
const time = (value: number) => new Date(value).toLocaleTimeString('zh-CN', { hour12: false });
const number = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
const compact = (value: number) => new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
function latest(series: LagSeries) { return series.points.at(-1); }
function nearest(series: LagSeries, at: number) {
 let selected: LagPoint | undefined;
 for (const point of series.points) if (point.time >= start.value && point.time <= end.value && (!selected || Math.abs(point.time - at) < Math.abs(selected.time - at))) selected = point;
 return selected && Math.abs(selected.time - at) <= Math.max(10000, props.intervalSeconds * 2500) ? selected : undefined;
}
const hoverTime = computed(() => hover.value === null ? null : start.value + hover.value * (end.value - start.value));
const tooltip = computed(() => hoverTime.value === null ? [] : active.value.map(s => ({ name: s.name, color: s.color, point: nearest(s, hoverTime.value!) })));
function move(event: PointerEvent) {
 const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
 const x = (event.clientX - box.left) / box.width * 1000;
 hover.value = Math.max(0, Math.min(1, (x - 74) / 886));
}
function toggle(key: string) { hidden.value = hidden.value.includes(key) ? hidden.value.filter(k => k !== key) : [...hidden.value, key]; }
</script>
<template>
 <div class="lag-chart">
  <span class="axis-caption">积压（条）</span>
  <div class="lag-plot" @pointerleave="hover = null">
   <svg viewBox="0 0 1000 280" role="img" aria-label="消费组积压趋势，横轴为时间，纵轴为积压条数" @pointermove="move">
    <g v-for="i in 5" :key="i"><line x1="74" x2="960" :y1="30 + (i - 1) * 52.5" :y2="30 + (i - 1) * 52.5" class="grid-line"/><text x="62" :y="34 + (i - 1) * 52.5" text-anchor="end">{{ compact(maximum * (5 - i) / 4) }}</text></g>
    <g v-for="i in 6" :key="`time-${i}`"><line :x1="74 + (i - 1) * 177.2" :x2="74 + (i - 1) * 177.2" y1="30" y2="240" class="grid-line vertical"/><text :x="74 + (i - 1) * 177.2" y="265" text-anchor="middle">{{ time(start + (end - start) * (i - 1) / 5) }}</text></g>
    <g v-for="series in traces" :key="series.key"><path v-for="(path, index) in series.paths" :key="index" :d="path" fill="none" :stroke="series.color" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle v-if="latest(series)?.lag !== null && latest(series) && latest(series)!.time >= start && latest(series)!.time <= end" :cx="74 + (latest(series)!.time - start) / (end - start) * 886" :cy="240 - latest(series)!.lag! / maximum * 210" r="3.5" :fill="series.color"/></g>
    <line v-if="hover !== null && hasSamples" :x1="74 + hover * 886" :x2="74 + hover * 886" y1="30" y2="240" stroke="#9aa89f" stroke-dasharray="5 4"/>
   </svg>
   <div v-if="!hasSamples" class="chart-empty">{{ !series.length ? '添加消费组后，在这里查看真实积压曲线' : hidden.length === series.length ? '点击下方图例显示曲线' : paused ? '保存并启动后台监控后，在这里查看积压历史' : '等待有效采样；失败的数据不会显示为 0' }}</div>
   <div v-if="hoverTime !== null && hasSamples" class="lag-tooltip" :style="{ left: `${Math.min(65, Math.max(5, (hover || 0) * 85))}%` }"><strong>{{ time(hoverTime) }}</strong><div v-for="item in tooltip" :key="item.name"><i :style="{ background: item.color }"></i><span>{{ item.name }}</span><b>{{ item.point?.lag == null ? '无有效数据' : `${number(item.point.lag)} 条` }}</b></div></div>
  </div>
  <div class="lag-legends"><button v-for="series in props.series" :key="series.key" :class="{ muted: hidden.includes(series.key) }" :aria-pressed="!hidden.includes(series.key)" :title="latest(series)?.error || '点击隐藏或显示曲线'" @click="toggle(series.key)"><i :style="{ background: series.color }"></i><span>{{ series.name }}</span><strong>{{ latest(series)?.lag == null ? '—' : `${number(latest(series)!.lag!)} 条` }}</strong><small>{{ latest(series)?.error || (latest(series) ? `${time(latest(series)!.time)} 更新` : '待采样') }}</small></button></div>
 </div>
</template>
<style scoped>
.lag-chart{min-width:0}.axis-caption{font-size:12px;color:#728178}.lag-plot{position:relative;margin-top:8px}.lag-plot svg{width:100%;display:block;overflow:visible;touch-action:pan-y}.lag-plot text{font-size:12px;fill:#7c8981;font-variant-numeric:tabular-nums}.grid-line{stroke:#e4ebe6;stroke-width:1}.grid-line.vertical{stroke:#eff3f0}.chart-empty{position:absolute;inset:25% 10% 35%;display:grid;place-items:center;text-align:center;font-size:13px;color:#7d8b81;pointer-events:none;background:#ffffffcc}.lag-tooltip{position:absolute;top:12%;padding:12px 14px;border:1px solid #dce5df;background:#fffffff5;box-shadow:0 4px 18px #203b281a;border-radius:9px;z-index:2;pointer-events:none;max-width:90%;font-size:12px;min-width:220px}.lag-tooltip>strong{display:block;margin-bottom:8px}.lag-tooltip>div{display:flex;align-items:center;gap:8px;margin-top:7px}.lag-tooltip span{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lag-tooltip b{margin-left:auto;white-space:nowrap}.lag-legends{display:flex;flex-wrap:wrap;gap:8px 20px;padding:12px 8px 0}.lag-legends button{display:grid;grid-template-columns:8px minmax(0,1fr) auto;gap:6px 8px;align-items:center;background:none;border:0;border-radius:4px;text-align:left;cursor:pointer;color:#435b4b;font-size:12px;padding:6px;max-width:100%}.lag-legends button:hover{background:#f5f8f5}.lag-legends small{grid-column:2/-1;color:#7a8980;font-size:11px;overflow-wrap:anywhere}.lag-legends span{overflow-wrap:anywhere}.lag-legends strong{font-variant-numeric:tabular-nums}.lag-legends button.muted{opacity:.4}.lag-tooltip i,.lag-legends i{display:inline-block;flex:none;width:8px;height:8px;border-radius:50%}.lag-legends button:focus-visible{outline:2px solid #ed815e;outline-offset:2px}@media(max-width:650px){.lag-plot text{font-size:15px}.lag-tooltip{font-size:10px;min-width:180px}.lag-legends{gap:4px}.lag-legends button{width:100%}}
</style>

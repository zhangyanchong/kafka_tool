export interface LagTarget { clusterId: string; groupId: string }
export interface LagPanel { id: string; name?: string; enabled?: boolean; interval?: number; range?: number; targets: LagTarget[] }
export interface LagPoint { time: number; lag: number | null; error?: string }
export const lagColors = ['#ed7045', '#15a392', '#4b82dc', '#9870dc', '#c58a21', '#cf6397', '#3f96ad', '#788a3d'];
export const lagTargetKey = (target: LagTarget) => JSON.stringify([target.clusterId, target.groupId]);
export function uniqueLagTargets(panels: LagPanel[]): LagTarget[] {
 return Array.from(new Map(panels.flatMap(panel => panel.targets).map(target => [lagTargetKey(target), target])).values());
}
export function appendLagPoint(points: LagPoint[], point: LagPoint): LagPoint[] {
 const last = points.at(-1);
 if (last && point.time <= last.time) return points;
 return [...points.filter(p => p.time >= point.time - 15 * 60000), point].slice(-1000);
}
export function lagPaths(points: LagPoint[], from: number, to: number, maximum: number, maxGap: number) {
 const paths: string[] = [];
 let current = ''; let previous = 0;
 for (const point of points) {
  if (point.time < from || point.time > to) continue;
  if (point.lag === null || !Number.isFinite(point.lag) || point.lag < 0) { if (current) paths.push(current); current = ''; previous = 0; continue; }
  if (previous && point.time - previous > maxGap) { if (current) paths.push(current); current = ''; }
  const x = 74 + (point.time - from) / Math.max(1, to - from) * 886;
  const y = 240 - point.lag / Math.max(1, maximum) * 210;
  current += `${current ? ' L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
  previous = point.time;
 }
 if (current) paths.push(current);
 return paths;
}
export function decodeLagLayout(raw: string | null): { panels: LagPanel[]; interval: number } | null {
 try {
  const value = JSON.parse(raw || 'null');
  if (!value || !Array.isArray(value.panels)) return null;
  const ids = new Set<string>();
  const panels: LagPanel[] = value.panels.slice(0, 10).filter((p: LagPanel) => p && typeof p.id === 'string' && !ids.has(p.id) && !!ids.add(p.id)).map((p: LagPanel) => ({ id: p.id, ...(typeof p.enabled === 'boolean' ? { enabled: p.enabled } : {}), ...([1,3,5,10,30].includes(p.interval!) ? { interval: p.interval } : {}), ...([1,5,15,60,1440].includes(p.range!) ? { range: p.range } : {}), ...(typeof p.name === 'string' && p.name.trim() ? { name: p.name.trim().slice(0, 40) } : {}), targets: Array.from(new Map((Array.isArray(p.targets) ? p.targets : []).filter((t: LagTarget) => t && typeof t.clusterId === 'string' && typeof t.groupId === 'string' && t.groupId.length > 0).slice(0, 10).map((t: LagTarget) => [lagTargetKey(t), { clusterId: t.clusterId, groupId: t.groupId }])).values()) }));
  return panels.length ? { panels, interval: [1, 3, 5, 10, 30].includes(value.interval) ? value.interval : 3 } : null;
 } catch { return null; }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { lagTargetKey, uniqueLagTargets, appendLagPoint, lagPaths, decodeLagLayout } from './lagMonitor.js';
test('same group on two clusters is distinct; duplicate charts share sampling', () => {
 const a = { clusterId: 'a', groupId: 'orders' }, b = { clusterId: 'b', groupId: 'orders' };
 assert.notEqual(lagTargetKey(a), lagTargetKey(b));
 assert.equal(uniqueLagTargets([{ id: '1', targets: [a, b] }, { id: '2', targets: [a] }]).length, 2);
});
test('real zero is retained and missing data breaks a curve', () => {
 const paths = lagPaths([{ time: 100, lag: 0 }, { time: 200, lag: 5 }, { time: 300, lag: null }, { time: 400, lag: 8 }], 0, 500, 10, 1000);
 assert.equal(paths.length, 2);
 assert.ok(paths[0].includes('240.00'));
 assert.equal(lagPaths([{ time: 100, lag: 1 }, { time: 400, lag: 2 }], 0, 500, 10, 200).length, 2);
});
test('cached duplicate samples do not create extra data points', () => {
 const points = [{ time: 100, lag: 10 }];
 assert.deepEqual(appendLagPoint(points, { time: 100, lag: 20 }), points);
});
test('history is bounded and old samples are removed', () => {
 let points = [];
 for (let n = 0; n < 1300; n++) points = appendLagPoint(points, { time: n * 1000, lag: n });
 assert.ok(points.length <= 901);
 assert.equal(points.at(-1).lag, 1299);
});
test('invalid layout is ignored; saved entries contain only identifiers', () => {
 assert.equal(decodeLagLayout('{oops'), null);
 const saved = decodeLagLayout(JSON.stringify({ interval: 2, panels: [{ id: '1', targets: [{ clusterId: 'a', groupId: 'g', password: 'secret' }, { clusterId: 'a', groupId: 'g' }, null] }, { id: '1', targets: [] }] }));
 assert.equal(saved.interval, 3);
 assert.deepEqual(saved.panels, [{ id: '1', targets: [{ clusterId: 'a', groupId: 'g' }] }]);
});

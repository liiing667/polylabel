import precisionFlow, { formatPrecisionFlow } from '../precision-flow.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import water1 from './fixtures/water1.json' with {type: 'json'};
import water2 from './fixtures/water2.json' with {type: 'json'};

test('precision-flow: water1 — distance check and replay pass', () => {
    const result = precisionFlow(water1);
    console.log('\n' + formatPrecisionFlow(result));

    assert.ok(result.distanceOk, 'precision-1 must not be worse than precision-5');
    assert.ok(result.replayOk, 'precision-1 replay must be identical');
    assert.ok(result.surface.distance > 0, 'surface must have positive distance');
});

test('precision-flow: water2 — distance check and replay pass', () => {
    const result = precisionFlow(water2);
    console.log('\n' + formatPrecisionFlow(result));

    assert.ok(result.distanceOk, 'precision-1 must not be worse than precision-5');
    assert.ok(result.replayOk, 'precision-1 replay must be identical');
    assert.ok(result.surface.distance > 0, 'surface must have positive distance');
});

test('precision-flow: degenerate polygon — all distances zero', () => {
    const result = precisionFlow([[[0, 0], [1, 0], [2, 0], [0, 0]]]);
    console.log('\n' + formatPrecisionFlow(result));

    assert.ok(result.distanceOk);
    assert.ok(result.replayOk);
    assert.strictEqual(result.surface.distance, 0);
    assert.strictEqual(result.rows[0].distance, 0);
    assert.strictEqual(result.rows[1].distance, 0);
    assert.strictEqual(result.rows[2].distance, 0);
});

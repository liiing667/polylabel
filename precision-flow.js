import polylabel from './polylabel.js';

/**
 * Precision-flow: precision-5 → precision-1 → replay-1 → compare-distance.
 *
 * The same contour is searched three times. A table records precision, distance,
 * and center coordinates for each run.
 *
 * Business rules:
 * - Finer precision (1) must not return a worse boundary distance than coarser (5).
 * - Same input + same precision must produce reproducible results.
 * - Surface anchor uses precision-1's distance.
 * - Coordinates are only displayed when replay is inconsistent.
 */
export default function precisionFlow(polygon) {
    const r5 = polylabel(polygon, 5);
    const r1 = polylabel(polygon, 1);
    const r1r = polylabel(polygon, 1); // replay

    const distanceOk = r1.distance >= r5.distance;
    const replayOk = r1.distance === r1r.distance &&
        r1[0] === r1r[0] && r1[1] === r1r[1];

    const rows = [
        { precision: 5, distance: r5.distance, x: r5[0], y: r5[1] },
        { precision: 1, distance: r1.distance, x: r1[0], y: r1[1] },
        { precision: '1 (replay)', distance: r1r.distance, x: r1r[0], y: r1r[1] },
    ];

    const surface = { distance: r1.distance };
    if (!replayOk) {
        surface.x = r1[0];
        surface.y = r1[1];
    }

    return { rows, distanceOk, replayOk, surface };
}

export function formatPrecisionFlow(result) {
    const lines = [];
    const header = ' Precision     | Distance            | Center (X, Y)';
    const sep =    '---------------|---------------------|------------------------------';
    lines.push(header);
    lines.push(sep);
    for (const row of result.rows) {
        const p = String(row.precision).padEnd(13);
        const d = String(row.distance).padEnd(19);
        const c = `[${row.x}, ${row.y}]`;
        lines.push(` ${p} | ${d} | ${c}`);
    }
    lines.push(sep);
    lines.push(` distance check (1 >= 5): ${result.distanceOk ? 'PASS' : 'FAIL'}`);
    lines.push(` replay check:            ${result.replayOk ? 'PASS' : 'FAIL'}`);
    if (result.replayOk) {
        lines.push(` surface anchor: distance=${result.surface.distance} (coords consistent, not shown)`);
    } else {
        lines.push(` surface anchor: distance=${result.surface.distance}, coords=[${result.surface.x}, ${result.surface.y}]`);
    }
    return lines.join('\n');
}

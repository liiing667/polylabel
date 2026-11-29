
import Queue from 'tinyqueue';

// number of consecutive edges grouped under a single bounding box for block-skip
const K = 32;

// ── Ring-aware label helpers ─────────────────────────────────────────────

// Ray-cast: is (px, py) inside the ring coords[start..end)?
function pointInRing(px, py, coords, start, end) {
    let inside = false;
    let bx = coords[end - 2];
    let by = coords[end - 1];
    for (let i = start; i < end; i += 2) {
        const ax = coords[i];
        const ay = coords[i + 1];
        if ((ay > py) !== (by > py) &&
            (px < (bx - ax) * (py - ay) / (by - ay) + ax)) {
            inside = !inside;
        }
        bx = ax;
        by = ay;
    }
    return inside;
}

// Check whether the outer-ring centroid falls inside any hole.
// Returns { inside: boolean, x: number, y: number }
function centroidInHole(polygon) {
    const outer = polygon[0];
    let area = 0;
    let cx = 0;
    let cy = 0;
    const n = outer.length;

    for (let i = 0, j = n - 1; i < n; j = i, i++) {
        const ax = outer[i][0];
        const ay = outer[i][1];
        const bx = outer[j][0];
        const by = outer[j][1];
        const f = ax * by - bx * ay;
        cx += (ax + bx) * f;
        cy += (ay + by) * f;
        area += f * 3;
    }

    if (area === 0) return { inside: false, x: outer[0][0], y: outer[0][1] };

    cx /= area;
    cy /= area;

    // Is centroid inside the outer ring at all?
    if (!pointInRing(cx, cy, flattenRing(outer), 0, n * 2)) {
        return { inside: false, x: cx, y: cy };
    }

    // Is it inside any hole?
    for (let h = 1; h < polygon.length; h++) {
        const hole = polygon[h];
        const hcoords = flattenRing(hole);
        if (pointInRing(cx, cy, hcoords, 0, hcoords.length)) {
            return { inside: true, x: cx, y: cy };
        }
    }

    return { inside: false, x: cx, y: cy };
}

// Flatten a single ring into a Float64Array (no ringEnds needed for single ring)
function flattenRing(ring) {
    const coords = new Float64Array(ring.length * 2);
    for (let i = 0; i < ring.length; i++) {
        coords[i * 2] = ring[i][0];
        coords[i * 2 + 1] = ring[i][1];
    }
    return coords;
}

// Determine which ring (0 = outer, N = hole-N) the point is closest to
// and the signed distance to the polygon boundary.
// Returns { ring: number, ringLabel: string, distance: number }
function closestRing(x, y, coords, ringEnds) {
    let minDistSq = Infinity;
    let bestRing = -1;
    let ringStart = 0;

    for (let r = 0; r < ringEnds.length; r++) {
        const ringEnd = ringEnds[r];
        let bx = coords[ringEnd - 2];
        let by = coords[ringEnd - 1];

        for (let i = ringStart; i < ringEnd; i += 2) {
            const ax = coords[i];
            const ay = coords[i + 1];

            let dx = bx - ax;
            let dy = by - ay;
            let distSq;

            if (dx !== 0 || dy !== 0) {
                const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
                if (t > 1) {
                    distSq = (x - bx) * (x - bx) + (y - by) * (y - by);
                } else if (t > 0) {
                    const px = ax + dx * t;
                    const py = ay + dy * t;
                    distSq = (x - px) * (x - px) + (y - py) * (y - py);
                } else {
                    distSq = (x - ax) * (x - ax) + (y - ay) * (y - ay);
                }
            } else {
                distSq = (x - ax) * (x - ax) + (y - ay) * (y - ay);
            }

            if (distSq < minDistSq) {
                minDistSq = distSq;
                bestRing = r;
            }

            bx = ax;
            by = ay;
        }
        ringStart = ringEnd;
    }

    return {
        ring: bestRing,
        ringLabel: bestRing === 0 ? 'outer' : `hole-${bestRing}`,
        distance: Math.sqrt(minDistSq)
    };
}

// ── Ring-aware polylabel ─────────────────────────────────────────────────

/**
 * Find the best label position for a polygon that may contain holes
 * (e.g. an administrative area with lakes).
 *
 * Differs from the base polylabel in two ways:
 *   1. It explicitly reports whether the outer-ring centroid falls inside a hole.
 *   2. It guarantees the returned point lies in the *ring area* (inside the
 *      outer boundary but outside every hole).
 *
 * @param  {Array}   polygon   Array of rings (first = outer boundary, rest = holes)
 * @param  {number}  precision Grid cell size (default 1.0)
 * @return {Object}            Result with [x, y] coordinates plus metadata
 */
export function ringPolylabel(polygon, precision = 1.0) {
    // ── 1. centroid-in-hole check ────────────────────────────────────
    const centroidInfo = centroidInHole(polygon);

    // ── 2. find the best label position via polylabel ────────────────
    const labelPoint = polylabel(polygon, precision, false);
    const x = labelPoint[0];
    const y = labelPoint[1];
    const distance = labelPoint.distance;

    // verify the returned point is actually inside the ring area
    // (polylabel should guarantee this, but double-check)
    let insideRing = true;
    {
        // flatten coords for point-in-ring check
        let numPoints = 0;
        for (const ring of polygon) numPoints += ring.length;
        const coords = new Float64Array(numPoints * 2);
        const ringEnds = [];
        let c = 0;
        for (const ring of polygon) {
            for (let i = 0; i < ring.length; i++) {
                coords[c++] = ring[i][0];
                coords[c++] = ring[i][1];
            }
            ringEnds.push(c);
        }

        // point is inside the polygon if inside outer AND NOT inside any hole
        insideRing = pointInRing(x, y, coords, 0, ringEnds[0]);
        if (insideRing) {
            for (let h = 1; h < ringEnds.length; h++) {
                if (pointInRing(x, y, coords, ringEnds[h - 1], ringEnds[h])) {
                    insideRing = false;
                    break;
                }
            }
        }

        // ── 3. closest-ring identification ──────────────────────────
        const ringInfo = closestRing(x, y, coords, ringEnds);

        const result = [x, y];
        result.distance = distance;
        result.centroidInHole = centroidInfo.inside;
        result.centroidX = centroidInfo.x;
        result.centroidY = centroidInfo.y;
        result.ring = ringInfo.ring;
        result.ringLabel = ringInfo.ringLabel;
        result.insideRing = insideRing;

        return result;
    }
}

export default function polylabel(polygon, precision = 1.0, debug = false) {
    // find the bounding box of the outer ring
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const [x, y] of polygon[0]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
    }

    const width = maxX - minX;
    const height = maxY - minY;
    const cellSize = Math.max(precision, Math.min(width, height));

    if (cellSize === precision) {
        const result = [minX, minY];
        result.distance = 0;
        return result;
    }

    // flatten the polygon rings into a single contiguous coordinate buffer for
    // cache-friendly, pointer-chase-free access in the hot distance loop
    let numPoints = 0;
    for (const ring of polygon) numPoints += ring.length;
    const coords = new Float64Array(numPoints * 2);
    const ringEnds = []; // end offset into coords for each ring (start = previous end, or 0)
    let c = 0;
    for (const ring of polygon) {
        for (let i = 0; i < ring.length; i++) {
            coords[c++] = ring[i][0];
            coords[c++] = ring[i][1];
        }
        ringEnds.push(c);
    }

    const blocks = buildBlocks(coords, ringEnds);

    // a priority queue of cells in order of their "potential" (max distance to polygon)
    const cellQueue = new Queue([], (a, b) => b.max - a.max);

    // take centroid as the first best guess
    let bestCell = getCentroidCell(coords, ringEnds, blocks);

    // second guess: bounding box centroid
    const bboxCell = new Cell(minX + width / 2, minY + height / 2, 0, coords, ringEnds, blocks, -Infinity, null);
    if (bboxCell.d > bestCell.d) bestCell = bboxCell;

    let numProbes = 2;

    function potentiallyQueue(x, y, h, seed) {
        // a cell is only useful if it can beat the best (d > bestCell.d) or is
        // worth subdividing (max = d + h·√2 > bestCell.d + precision). Both fail
        // once d ≤ threshold, so the distance scan can bail there early.
        const threshold = bestCell.d - Math.max(0, h * Math.SQRT2 - precision);
        const cell = new Cell(x, y, h, coords, ringEnds, blocks, threshold, seed);
        numProbes++;
        if (cell.max > bestCell.d + precision) cellQueue.push(cell);

        // update the best cell if we found a better one
        if (cell.d > bestCell.d) {
            bestCell = cell;
            if (debug) console.log(`found best ${Math.round(1e4 * cell.d) / 1e4} after ${numProbes} probes`);
        }
    }

    // cover polygon with initial cells
    let h = cellSize / 2;
    for (let x = minX; x < maxX; x += cellSize) {
        for (let y = minY; y < maxY; y += cellSize) {
            potentiallyQueue(x + h, y + h, h, null);
        }
    }

    while (cellQueue.length) {
        // pick the most promising cell from the queue
        const cell = cellQueue.pop();

        // do not drill down further if there's no chance of a better solution
        if (cell.max - bestCell.d <= precision) break;

        // split the cell into four cells, seeding each with the parent's nearest segment
        h = cell.h / 2;
        potentiallyQueue(cell.x - h, cell.y - h, h, cell);
        potentiallyQueue(cell.x + h, cell.y - h, h, cell);
        potentiallyQueue(cell.x - h, cell.y + h, h, cell);
        potentiallyQueue(cell.x + h, cell.y + h, h, cell);
    }

    if (debug) {
        console.log(`num probes: ${numProbes}\nbest distance: ${bestCell.d}`);
    }

    const result = [bestCell.x, bestCell.y];
    result.distance = bestCell.d;
    return result;
}

function Cell(x, y, h, coords, ringEnds, blocks, maxD, seed) {
    this.x = x; // cell center x
    this.y = y; // cell center y
    this.h = h; // half the cell size
    // nsx1..nsy2 hold the nearest segment found below, so child cells can seed
    // their scan with it (a child is almost always nearest to the same segment)
    this.nsx1 = 0; this.nsy1 = 0; this.nsx2 = 0; this.nsy2 = 0;
    this.d = pointToPolygonDist(this, coords, ringEnds, blocks, maxD, seed); // distance from cell center to polygon
    this.max = this.d + h * Math.SQRT2; // max distance to polygon within a cell
}

// signed distance from cell center to polygon outline (negative if outside),
// also recording the nearest segment on the cell. maxD is a distance threshold:
// if a partial result proves the center is no farther than maxD from the outline,
// the scan bails out early and returns maxD, since the caller has already
// determined such a cell can't beat the best. seed is the parent cell (or null);
// its nearest segment is checked first so boundary cells reach the early-out
// threshold without scanning the whole outline.
function pointToPolygonDist(cell, coords, ringEnds, blocks, maxD, seed) {
    const x = cell.x;
    const y = cell.y;
    let inside = false;
    let minDistSq = Infinity;
    const thresholdSq = maxD > 0 ? maxD * maxD : -1;

    if (seed !== null) {
        cell.nsx1 = seed.nsx1; cell.nsy1 = seed.nsy1; cell.nsx2 = seed.nsx2; cell.nsy2 = seed.nsy2;
        minDistSq = getSegDistSq(x, y, seed.nsx1, seed.nsy1, seed.nsx2, seed.nsy2);
        if (minDistSq <= thresholdSq) return maxD;
    }

    const stride = K * 2;
    const numRings = ringEnds.length;
    let g = 0; // running block index into bboxes
    let ringStart = 0;

    for (let r = 0; r < numRings; r++) {
        const ringEnd = ringEnds[r];

        // previous vertex (b), starting from the last point in the ring; carried
        // across blocks so each block's first edge connects to the prior vertex
        let bx = coords[ringEnd - 2];
        let by = coords[ringEnd - 1];

        for (let s = ringStart; s < ringEnd; s += stride, g += 4) {
            let end = s + stride;
            if (end > ringEnd) end = ringEnd;
            const bminX = blocks[g], bminY = blocks[g + 1], bmaxX = blocks[g + 2], bmaxY = blocks[g + 3];

            // lower bound on the distance from (x, y) to any edge in this block
            const dx = x < bminX ? bminX - x : x > bmaxX ? x - bmaxX : 0;
            const dy = y < bminY ? bminY - y : y > bmaxY ? y - bmaxY : 0;
            const skipDist = dx * dx + dy * dy >= minDistSq;

            // this block's edges can only flip ray-cast parity if its bbox straddles
            // y and extends right of x; else no edge crosses the rightward ray
            const skipCross = y < bminY || y >= bmaxY || x > bmaxX;

            if (skipDist && skipCross) {
                bx = coords[end - 2];
                by = coords[end - 1];
                continue;
            }

            for (let i = s; i < end; i += 2) {
                const ax = coords[i];
                const ay = coords[i + 1];

                if (!skipCross && (ay > y !== by > y) &&
                    (x < (bx - ax) * (y - ay) / (by - ay) + ax)) inside = !inside;

                if (!skipDist) {
                    const distSq = getSegDistSq(x, y, ax, ay, bx, by);
                    if (distSq < minDistSq) {
                        minDistSq = distSq;
                        cell.nsx1 = ax; cell.nsy1 = ay; cell.nsx2 = bx; cell.nsy2 = by;

                        // the point is already close enough to the outline that this cell
                        // can't possibly contain a better label position — stop scanning
                        if (minDistSq <= thresholdSq) return maxD;
                    }
                }

                bx = ax;
                by = ay;
            }
        }
        ringStart = ringEnd;
    }

    return minDistSq === 0 ? 0 : (inside ? 1 : -1) * Math.sqrt(minDistSq);
}

// precompute one bounding box per block of K consecutive edges (over both
// endpoints of every edge in it) so the distance scan can skip whole blocks in
// O(1). The block layout mirrors the flattened coords/ringEnds and is re-derived
// in the scan, so only the bboxes need storing: a flat [minX,minY,maxX,maxY] run
// per block, sized upfront from the ring lengths.
function buildBlocks(coords, ringEnds) {
    const stride = K * 2;
    let numBlocks = 0;
    let ringStart = 0;
    for (let r = 0; r < ringEnds.length; r++) {
        numBlocks += Math.ceil((ringEnds[r] - ringStart) / stride);
        ringStart = ringEnds[r];
    }

    const blocks = new Float64Array(numBlocks * 4);
    let g = 0;
    ringStart = 0;
    for (let r = 0; r < ringEnds.length; r++) {
        const ringEnd = ringEnds[r];
        for (let s = ringStart; s < ringEnd; s += stride, g += 4) {
            const end = s + stride < ringEnd ? s + stride : ringEnd;
            const prev = s === ringStart ? ringEnd - 2 : s - 2;

            let minX = coords[prev], minY = coords[prev + 1];
            let maxX = minX, maxY = minY;
            for (let i = s; i < end; i += 2) {
                const px = coords[i], py = coords[i + 1];
                if (px < minX) minX = px; else if (px > maxX) maxX = px;
                if (py < minY) minY = py; else if (py > maxY) maxY = py;
            }
            blocks[g] = minX; blocks[g + 1] = minY; blocks[g + 2] = maxX; blocks[g + 3] = maxY;
        }
        ringStart = ringEnd;
    }

    return blocks;
}

// get polygon centroid (over the outer ring, coords[0..ringEnds[0]))
function getCentroidCell(coords, ringEnds, blocks) {
    let area = 0;
    let x = 0;
    let y = 0;
    const end = ringEnds[0];

    for (let i = 0, j = end - 2; i < end; j = i, i += 2) {
        const ax = coords[i];
        const ay = coords[i + 1];
        const bx = coords[j];
        const by = coords[j + 1];
        const f = ax * by - bx * ay;
        x += (ax + bx) * f;
        y += (ay + by) * f;
        area += f * 3;
    }
    const centroid = new Cell(x / area, y / area, 0, coords, ringEnds, blocks, -Infinity, null);
    if (area === 0 || centroid.d < 0) return new Cell(coords[0], coords[1], 0, coords, ringEnds, blocks, -Infinity, null);
    return centroid;
}

// get squared distance from a point to a segment
function getSegDistSq(px, py, x, y, bx, by) {
    let dx = bx - x;
    let dy = by - y;

    if (dx !== 0 || dy !== 0) {
        const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);

        if (t > 1) {
            x = bx;
            y = by;

        } else if (t > 0) {
            x += dx * t;
            y += dy * t;
        }
    }

    dx = px - x;
    dy = py - y;

    return dx * dx + dy * dy;
}

/**
 * Network Adjust engine — pure functions for plugins/net-adjust (no DOM).
 * plugins/net-adjust/net-engine.js
 *
 * Horizontal least squares (observation equations, Gauss-Newton) for angles, distances and bearings
 * from fixed control: adjusted coordinates, standard errors, error ellipses, residuals, standardized
 * residuals and the chi-square test. Also the compass (Bowditch) and transit rules for one traverse.
 *
 * Distances are horizontal, at the same scale as the control. Weights are 1/σ². Standard errors use
 * the entered σ's; when the chi-square test fails high they are multiplied by S0. A statistic with no
 * redundancy behind it is null. Method: Ghilani, Adjustment Computations. Exposes window.NetAdjust.
 */
(function () {
    "use strict";

    const K = window.FieldKit, C = window.COGO, RHO = 180 / Math.PI * 3600;
    const n360 = a => ((a % 360) + 360) % 360, n180 = a => n360(a + 180) - 180;

    // ── Observations ────────────────────────────────────────────────────────

    /**
     * One item per line (# starts a comment; names are any text without spaces or dashes):
     *   C name N E              fixed control          P name N E   approximate position
     *   A at-from-to angle [σ″] angle right at a point D a-b dist [σ ft]   horizontal distance
     *   B a-b direction [σ″]    bearing or azimuth     M at-from-to angle dist   angle and distance
     */
    function parse(text, decimalAs) {
        const fixed = new Map(), approx = new Map(), obs = [];
        String(text || "").split(/\r?\n/).forEach((raw, i) => {
            const l = raw.replace(/#.*/, "").trim();
            if (!l) return;
            const t = l.split(/[\s,]+/), kind = t[0].toUpperCase(), at = `Line ${i + 1}`;
            const stations = n => { const s = String(t[1] || "").split("-"); if (s.length !== n || s.some(x => !x) || new Set(s).size !== n) throw new Error(`${at}: ${kind} needs ${n} different points joined by dashes, like ${n === 3 ? "2-1-3" : "1-2"}.`); return s; };
            const sd = (v, what) => K.optNum(v, `${at} ${what} standard error`, { above: 0 });
            const angle = v => { let a; try { a = K.parseAngle(v, decimalAs); } catch (e) { throw new Error(`${at}: ${e.message}`); } if (a < 0 || a >= 360) throw new Error(`${at}: an angle must be from 0 to 360.`); return a; };
            const distance = v => K.num(v, `${at} distance`, { above: 0 });
            if (t.length > ({ C: 4, P: 4, A: 4, D: 4, B: 4, M: 4 })[kind]) throw new Error(`${at}: there is more on this line than ${kind} uses.`);
            if (kind === "C" || kind === "P") {
                const m = kind === "C" ? fixed : approx;
                if (!t[1] || /-/.test(t[1])) throw new Error(`${at}: give the point a name without dashes.`);
                if (m.has(t[1])) throw new Error(`${at}: point ${t[1]} is given twice.`);
                m.set(t[1], { n: K.num(t[2], `${at} northing`), e: K.num(t[3], `${at} easting`) });
            } else if (kind === "A" || kind === "M") {
                const [p, f, to] = stations(3);
                obs.push({ type: "A", at: p, from: f, to, value: angle(t[2]), sd: kind === "A" ? sd(t[3], "angle") : null, line: i + 1 });
                if (kind === "M") obs.push({ type: "D", from: p, to, value: distance(t[3]), sd: null, line: i + 1 });
            } else if (kind === "D") { const [a, b] = stations(2); obs.push({ type: "D", from: a, to: b, value: distance(t[2]), sd: sd(t[3], "distance"), line: i + 1 }); }
            else if (kind === "B") { const [a, b] = stations(2); let v; try { v = K.parseDirection(t[2], decimalAs); } catch (e) { throw new Error(`${at}: ${e.message}`); } obs.push({ type: "B", from: a, to: b, value: v, sd: sd(t[3], "bearing"), line: i + 1 }); }
            else throw new Error(`${at}: "${t[0]}" isn't a line type. Use C, P, A, D, B or M.`);
        });
        if (!fixed.size) throw new Error("No fixed control. Add at least one C line.");
        if (!obs.length) throw new Error("No observations. Add A, D, B or M lines.");
        return { fixed, approx, obs };
    }

    /** Starting coordinates for every point, carried out from the control by a direction and a distance. */
    function approximate(d) {
        const xy = new Map([...d.approx, ...d.fixed]), all = new Set(d.obs.flatMap(o => [o.at, o.from, o.to].filter(Boolean)));
        const dist = (a, b) => { const o = d.obs.find(x => x.type === "D" && ((x.from === a && x.to === b) || (x.from === b && x.to === a))); return o ? o.value : null; };
        const place = (from, to, az) => { const s = dist(from, to); if (s == null || xy.has(to)) return false; xy.set(to, C.advance(xy.get(from), az, s)); return true; };
        const az = (a, b) => C.azimuthDegBetween(xy.get(a), xy.get(b));
        for (let moved = true; moved;) {
            moved = false;
            d.obs.forEach(o => {
                const has = p => xy.has(p);
                if (o.type === "B") moved = (has(o.from) && place(o.from, o.to, o.value)) || (has(o.to) && place(o.to, o.from, o.value + 180)) || moved;
                if (o.type === "A" && has(o.at)) moved = (has(o.from) && place(o.at, o.to, az(o.at, o.from) + o.value)) || (has(o.to) && place(o.at, o.from, az(o.at, o.to) - o.value)) || moved;
            });
        }
        const lost = [...all].filter(p => !xy.has(p));
        if (lost.length) throw new Error(`Can't work out where ${lost.join(", ")} ${lost.length > 1 ? "are" : "is"} from the control. Check the point names, or add a P line with approximate coordinates.`);
        return xy;
    }

    // ── Matrix and statistics ───────────────────────────────────────────────

    /** Inverse of a symmetric positive definite matrix (Cholesky), or null when it is singular. */
    function invert(N) {
        const n = N.length, scale = N.map((r, i) => Math.sqrt(r[i]));
        if (scale.some(s => !(s > 0))) return null;
        const L = N.map((r, i) => r.map((v, j) => v / scale[i] / scale[j]));
        for (let j = 0; j < n; j++) {
            for (let k = 0; k < j; k++) for (let i = j; i < n; i++) L[i][j] -= L[i][k] * L[j][k];
            if (!(L[j][j] > 1e-13)) return null;
            const p = Math.sqrt(L[j][j]);
            for (let i = j; i < n; i++) L[i][j] /= p;
        }
        const inv = N.map(() => Array(n).fill(0));
        for (let c = 0; c < n; c++) {
            const y = Array(n).fill(0);
            for (let i = c; i < n; i++) { let s = i === c ? 1 : 0; for (let k = c; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
            for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * inv[k][c]; inv[i][c] = s / L[i][i]; }
        }
        return inv.map((r, i) => r.map((v, j) => v / scale[i] / scale[j]));
    }

    const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 1.208650973866179e-3, -5.395239384953e-6];
    const lnGamma = x => { let s = 1.000000000190015; LG.forEach((c, i) => { s += c / (x + 1 + i); }); return Math.log(2.5066282746310005 * s / x) - (x + 5.5 - (x + 0.5) * Math.log(x + 5.5)); };
    /** P(χ² ≤ x) for r degrees of freedom: the regularized lower incomplete gamma series. */
    function chi2Cdf(x, r) {
        if (x <= 0) return 0;
        const a = r / 2, h = x / 2; let term = 1 / a, sum = term;
        for (let n = 1; n < 10000 && term > sum * 1e-15; n++) { term *= h / (a + n); sum += term; }
        return Math.min(1, sum * Math.exp(-h + a * Math.log(h) - lnGamma(a)));
    }
    /** The χ² value with probability p below it. */
    function chi2(p, r) {
        let lo = 0, hi = r + 20 * Math.sqrt(2 * r) + 20;
        for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (chi2Cdf(m, r) < p) lo = m; else hi = m; }
        return (lo + hi) / 2;
    }

    // ── Least squares ───────────────────────────────────────────────────────

    /** set: { angleSec, dirSec, distFt, distPpm, centerFt }: standard errors for observations that don't carry their own. */
    function adjust(d, set) {
        const s = { angleSec: K.num(set.angleSec, "Angle standard error", { above: 0 }), dirSec: K.num(set.dirSec, "Bearing standard error", { above: 0 }), distFt: K.num(set.distFt, "Distance standard error", { above: 0 }), distPpm: K.num(set.distPpm, "Distance ppm", { min: 0 }), c: K.num(set.centerFt, "Centering error", { min: 0 }) };
        const xy = approximate(d), free = [...xy.keys()].filter(p => !d.fixed.has(p) && d.obs.some(o => [o.at, o.from, o.to].includes(p))), col = new Map(free.map((p, i) => [p, 2 * i])), u = 2 * free.length;
        if (!free.length) throw new Error("Every point is fixed control, so there is nothing to adjust.");
        if (u > 600) throw new Error("This adjustment is limited to 300 new points.");
        const vec = (a, b) => { const p = xy.get(a), q = xy.get(b), dn = q.n - p.n, de = q.e - p.e, L = Math.hypot(dn, de); if (L < 1e-6) throw new Error(`Points ${a} and ${b} are in the same place.`); return { dn, de, L }; };
        // σ of each observation, with instrument and target centering added to the entered defaults.
        const sds = d.obs.map(o => {
            if (o.sd != null) return o.sd;
            if (o.type === "D") return Math.sqrt(s.distFt * s.distFt + Math.pow(o.value * s.distPpm * 1e-6, 2) + 2 * s.c * s.c);
            if (o.type === "B") return Math.hypot(s.dirSec, s.c * Math.SQRT2 / vec(o.from, o.to).L * RHO);
            const a = vec(o.at, o.from).L, b = vec(o.at, o.to).L, f = vec(o.from, o.to).L;
            return Math.sqrt(s.angleSec * s.angleSec + Math.pow(s.c * RHO, 2) * (1 / (a * a) + 1 / (b * b) + f * f / (2 * a * a * b * b)));
        });
        /** Row of the design matrix, sparse: [[column, value]], and computed − observed in the observation's unit. */
        const equation = o => {
            const row = [], put = (p, n, e) => { const c = col.get(p); if (c != null) row.push([c, n], [c + 1, e]); };
            if (o.type === "D") { const v = vec(o.from, o.to); put(o.to, v.dn / v.L, v.de / v.L); put(o.from, -v.dn / v.L, -v.de / v.L); return { row, w: v.L - o.value }; }
            const dir = (a, b, sign) => { const v = vec(a, b), k = sign * RHO / (v.L * v.L); put(b, -v.de * k, v.dn * k); put(a, v.de * k, -v.dn * k); return C.azimuthDegBetween(xy.get(a), xy.get(b)); };
            const az = o.type === "B" ? dir(o.from, o.to, 1) : dir(o.at, o.to, 1) - dir(o.at, o.from, -1);
            return { row, w: n180(az - o.value) * 3600 };
        };
        let Q = null, steps = 0, done = false;
        while (!done && steps < 25) {
            steps++;
            const N = Array.from({ length: u }, () => Array(u).fill(0)), g = Array(u).fill(0);
            d.obs.forEach((o, i) => { const { row, w } = equation(o), p = 1 / (sds[i] * sds[i]); row.forEach(([a, x]) => { g[a] -= p * x * w; row.forEach(([b, y]) => { N[a][b] += p * x * y; }); }); });
            Q = invert(N);
            if (!Q) throw new Error("There aren't enough observations to fix every point. Each new point needs at least two that locate it, and the network needs an orientation.");
            const dx = Q.map(r => r.reduce((x, q, j) => x + q * g[j], 0));
            free.forEach(p => { const c = col.get(p), q = xy.get(p); xy.set(p, { n: q.n + dx[c], e: q.e + dx[c + 1] }); });
            const big = Math.max(...dx.map(Math.abs));
            if (!Number.isFinite(big) || big > 1e7) break;
            done = big < 1e-6;
        }
        if (!done) throw new Error("The adjustment doesn't settle. Look for a large blunder, or give better approximate coordinates (P lines).");

        const redundancy = d.obs.length - u, eq = d.obs.map(equation), wss = eq.reduce((x, q, i) => x + Math.pow(q.w / sds[i], 2), 0);
        const s0 = redundancy > 0 ? Math.sqrt(wss / redundancy) : null;
        const chi = redundancy > 0 ? { value: wss, low: chi2(0.025, redundancy), high: chi2(0.975, redundancy) } : null;
        if (chi) { chi.pass = chi.value >= chi.low && chi.value <= chi.high; chi.why = chi.pass ? "" : chi.value > chi.high ? "high" : "low"; }
        const scaled = !!chi && chi.why === "high", f = scaled ? s0 : 1;
        // 95% in two dimensions: χ² when the entered σ's stand, F when S0 has to be estimated from this data.
        const k95 = scaled ? Math.sqrt(redundancy * (Math.pow(0.05, -2 / redundancy) - 1)) : Math.sqrt(-2 * Math.log(0.05));
        const obs = d.obs.map((o, i) => {
            const { row, w } = eq[i]; let q = 0;
            row.forEach(([a, x]) => row.forEach(([b, y]) => { q += x * Q[a][b] * y; }));
            const red = 1 - q / (sds[i] * sds[i]);
            return Object.assign({}, o, { sd: sds[i], v: w, adjusted: o.type === "D" ? o.value + w : n360(o.value + w / 3600), redundancy: red, std: red > 1e-4 ? Math.abs(w) / (sds[i] * Math.sqrt(red)) : null });
        });
        const worst = obs.reduce((b, o, i) => (o.std != null && (b < 0 || o.std > obs[b].std) ? i : b), -1);
        const points = [...xy.keys()].filter(p => d.fixed.has(p) || col.has(p)).map(id => {
            const p = Object.assign({ id, fixed: d.fixed.has(id), sdN: null, sdE: null, a: null, b: null, az: null, a95: null, b95: null }, xy.get(id)), c = col.get(id);
            if (c == null) return p;
            const nn = Q[c][c], ee = Q[c + 1][c + 1], ne = Q[c][c + 1], m = (nn + ee) / 2, h = Math.hypot((nn - ee) / 2, ne);
            p.sdN = f * Math.sqrt(nn); p.sdE = f * Math.sqrt(ee); p.a = f * Math.sqrt(m + h); p.b = f * Math.sqrt(Math.max(0, m - h));
            p.az = ((Math.atan2(2 * ne, nn - ee) / 2 * 180 / Math.PI) + 180) % 180; p.a95 = p.a * k95; p.b95 = p.b * k95;
            return p;
        });
        return { points, obs, redundancy, s0, chi, scaled, worst, iterations: steps };
    }

    // ── Compass and transit rules ───────────────────────────────────────────

    /** Legs: "N 45-10-20 E 150.00 [name]", "AZ 123-10-20 150.00 [name]", or "AR 185-10-20 150.00 [name]" (angle right from the leg before). */
    function parseLegs(text, decimalAs) {
        const legs = [];
        String(text || "").split(/\r?\n/).forEach((raw, i) => {
            const l = raw.replace(/#.*/, "").trim();
            if (!l) return;
            const m = l.match(/^(AR|AZ)\s+(\S+)\s+([\d.,]+)(?:\s*(?:ft|feet|'))?(?:\s+(\S+))?$/i) || l.match(/^()([NS].*?[EW])\s+([\d.,]+)(?:\s*(?:ft|feet|'))?(?:\s+(\S+))?$/i);
            if (!m) throw new Error(`Line ${i + 1}: "${l}" isn't a leg. Use N 45-10-20 E 150.00, AZ 123-10-20 150.00 or AR 185-10-20 150.00.`);
            const dist = K.num(m[3], `Line ${i + 1} distance`, { above: 0 }), prev = legs[legs.length - 1]; let az;
            if (/^AR$/i.test(m[1])) { if (!prev) throw new Error("The first leg needs a bearing or an azimuth; an angle right has nothing to turn from."); az = n360(prev.az + 180 + K.parseAngle(m[2], decimalAs)); }
            else az = K.parseDirection(m[2], decimalAs);
            legs.push({ az, dist, name: m[4] || null });
        });
        if (!legs.length) throw new Error("No traverse legs.");
        return legs;
    }

    /** Balance a traverse from start to end (end null = back to start). rule: "compass" | "transit". */
    function traverse(legs, start, end, rule) {
        if (rule !== "compass" && rule !== "transit") throw new Error("Choose the compass rule or the transit rule.");
        const loop = !end;
        if (loop && legs.length < 3) throw new Error("A loop needs at least three legs. For a traverse between two known points, enter the ending coordinates.");
        const to = end || start, raw = legs.map(l => { const p = C.advance({ n: 0, e: 0 }, l.az, l.dist); return { lat: p.n, dep: p.e }; });
        const sum = k => raw.reduce((x, r) => x + k(r), 0), length = legs.reduce((x, l) => x + l.dist, 0);
        const dN = start.n + sum(r => r.lat) - to.n, dE = start.e + sum(r => r.dep) - to.e, miss = Math.hypot(dN, dE);
        const absN = sum(r => Math.abs(r.lat)), absE = sum(r => Math.abs(r.dep));
        if (rule === "transit" && ((Math.abs(dN) > 1e-9 && absN < 1e-9) || (Math.abs(dE) > 1e-9 && absE < 1e-9))) throw new Error("The transit rule can't balance this traverse: all of its legs run the same way. Use the compass rule.");
        const part = (d, v, tot) => (rule === "compass" ? null : tot > 0 ? -d * Math.abs(v) / tot : 0);
        let p = { n: start.n, e: start.e };
        const points = [Object.assign({ id: "Start" }, p)], out = [];
        legs.forEach((l, i) => {
            const cN = rule === "compass" ? -dN * l.dist / length : part(dN, raw[i].lat, absN), cE = rule === "compass" ? -dE * l.dist / length : part(dE, raw[i].dep, absE);
            const q = { n: p.n + raw[i].lat + cN, e: p.e + raw[i].dep + cE };
            out.push({ name: l.name, az: l.az, dist: l.dist, cN, cE, adjAz: C.azimuthDegBetween(p, q), adjDist: C.distanceBetween(p, q) });
            points.push(Object.assign({ id: l.name || `T${i + 1}` }, q)); p = q;
        });
        return { legs: out, points, dN, dE, misclosure: miss, length, ratio: miss > 1e-4 ? length / miss : null, loop, rule, areaSqFt: loop ? C.shoelaceArea(points.slice(0, -1)) : null };
    }

    // ── Reports ─────────────────────────────────────────────────────────────

    const nameOf = o => (o.type === "A" ? `Angle ${o.at}-${o.from}-${o.to}` : `${o.type === "D" ? "Distance" : "Bearing"} ${o.from}-${o.to}`);
    function report(r) {
        const { fx, sg } = K, L = [`Redundancy: ${r.redundancy}   S0: ${fx(r.s0)}   Iterations: ${r.iterations}`,
            r.chi ? `Chi-square (95%): ${fx(r.chi.value, 2)} against ${fx(r.chi.low, 2)} to ${fx(r.chi.high, 2)}: ${r.chi.pass ? "PASS" : `FAIL (${r.chi.why === "high" ? "errors are larger than entered, or there is a blunder" : "errors are smaller than entered"})`}` : "Chi-square: not scored (no redundancy)",
            `Standard errors: ${r.scaled ? "multiplied by S0 because the test failed high" : "from the entered values"}`, "", "Point            Northing        Easting    SD N    SD E   95% ellipse a, b, azimuth"];
        r.points.forEach(p => L.push(`${p.id.padEnd(10)}${p.n.toFixed(4).padStart(15)}${p.e.toFixed(4).padStart(15)}${p.fixed ? "   fixed" : `${fx(p.sdN).padStart(8)}${fx(p.sdE).padStart(8)}   ${fx(p.a95)}  ${fx(p.b95)}  ${fx(p.az, 0)}°`}`));
        L.push("", "Observation                 Residual     Entered SD   Standardized");
        r.obs.forEach((o, i) => L.push(`${nameOf(o).padEnd(26)}${(o.type === "D" ? sg(o.v) + " ft" : sg(o.v, 1) + " sec").padStart(12)}${(o.type === "D" ? fx(o.sd) : fx(o.sd, 1)).padStart(12)}${(o.std == null ? "no check" : fx(o.std, 2)).padStart(14)}${i === r.worst ? "  largest" : ""}`));
        return L.join("\r\n") + "\r\n";
    }
    function traverseReport(v) {
        const L = [`${v.rule === "compass" ? "Compass (Bowditch)" : "Transit"} rule, ${v.loop ? "closed loop" : "between known points"}`, `Length: ${v.length.toFixed(3)}   Misclosure: N ${K.sg(v.dN)}  E ${K.sg(v.dE)}  linear ${K.fx(v.misclosure)}`,
            `Precision: ${v.ratio == null ? "exact (no measurable misclosure)" : "1:" + Math.round(v.ratio).toLocaleString("en-US")}`, "", "Leg   Adjusted bearing        Adjusted distance"];
        v.legs.forEach((l, i) => L.push(`${String(i + 1).padEnd(6)}${C.azimuthToBearing(l.adjAz).padEnd(24)}${l.adjDist.toFixed(3)}`));
        L.push("", "Point           Northing        Easting"); v.points.forEach(p => L.push(`${p.id.padEnd(10)}${p.n.toFixed(4).padStart(14)}${p.e.toFixed(4).padStart(15)}`));
        return L.join("\r\n") + "\r\n";
    }

    window.NetAdjust = { parse, approximate, invert, chi2, adjust, parseLegs, traverse, nameOf, report, traverseReport };
})();

/**
 * Site Localization engine — pure functions for plugins/localize (no DOM).
 * plugins/localize/localize-engine.js
 *
 * Fits field (GNSS) coordinates to a site's control: a least-squares 2D conformal transformation
 * (shift, rotation and, if chosen, scale) and a vertical shift or tilted plane. Residuals, plus a
 * leave-one-out test: how far each mark misses when the others are held, which is what shows a
 * disturbed monument. Also grid ↔ ground scaling about a base point.
 *
 * Residual = fitted − control. Rotation is the change in azimuth, clockwise positive.
 * Exposes window.Localize.
 */
(function () {
    "use strict";

    const K = window.FieldKit, R2D = 180 / Math.PI;
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

    /** Field and control points matched by number. Each pair can be switched off for horizontal or vertical. */
    function pair(field, control) {
        const f = K.indexPoints(field, "Field points"), c = K.indexPoints(control, "Site control"), out = [];
        c.forEach((k, id) => {
            const m = f.get(id);
            if (m) out.push({ id: k.id, n: m.n, e: m.e, z: m.z, kn: k.n, ke: k.e, kz: k.z, useH: true, useV: m.z != null && k.z != null });
        });
        if (!out.length) throw new Error("No point numbers are in both lists. Field shots on control must use the control point's number.");
        return out;
    }

    /** Conformal fit about the centroids, so State Plane size numbers don't cost precision. */
    function fitH(ps, freeScale) {
        const c = { n: mean(ps.map(p => p.n)), e: mean(ps.map(p => p.e)), kn: mean(ps.map(p => p.kn)), ke: mean(ps.map(p => p.ke)) };
        let a = 0, b = 0, ss = 0;
        ps.forEach(p => { const n = p.n - c.n, e = p.e - c.e, kn = p.kn - c.kn, ke = p.ke - c.ke; a += n * kn + e * ke; b += n * ke - e * kn; ss += n * n + e * e; });
        if (ps.length < 2 || ss < 1e-6 || Math.hypot(a, b) < 1e-9) return null;
        const rot = Math.atan2(b, a), k = freeScale ? Math.hypot(a, b) / ss : 1, cos = k * Math.cos(rot), sin = k * Math.sin(rot);
        return { rot, k, c, to: p => { const n = p.n - c.n, e = p.e - c.e; return { n: c.kn + n * cos - e * sin, e: c.ke + e * cos + n * sin }; } };
    }

    /** dz = shift + slopeN·(N − n0) + slopeE·(E − e0). mode "shift" or "plane"; null when the marks can't fix it. */
    function fitV(ps, mode) {
        if (!ps.length) return null;
        const c = { n: mean(ps.map(p => p.n)), e: mean(ps.map(p => p.e)) }, d = ps.map(p => p.kz - p.z), shift = mean(d);
        let sn = 0, se = 0;
        if (mode === "plane") {
            let nn = 0, ee = 0, ne = 0, dn = 0, de = 0;
            ps.forEach((p, i) => { const n = p.n - c.n, e = p.e - c.e; nn += n * n; ee += e * e; ne += n * e; dn += n * d[i]; de += e * d[i]; });
            const det = nn * ee - ne * ne;
            if (ps.length < 3 || !(det > 1e-4 * Math.pow(nn + ee, 2))) return null;     // marks in (nearly) one line
            sn = (dn * ee - de * ne) / det; se = (de * nn - dn * ne) / det;
        }
        return { shift, slopeN: sn, slopeE: se, c, dz: p => shift + sn * (p.n - c.n) + se * (p.e - c.e) };
    }

    /** Solve. opts: { scale: "one" | "free", vertical: "none" | "shift" | "plane" }. */
    function solve(pairs, opts) {
        const o = opts || {}, free = o.scale === "free", warnings = [];
        if (!["one", "free"].includes(o.scale) || !["none", "shift", "plane"].includes(o.vertical)) throw new Error("Choose a scale and a vertical method.");
        const hs = pairs.filter(p => p.useH), vs = pairs.filter(p => p.useV && p.z != null && p.kz != null);
        if (hs.length < 2) throw new Error("A horizontal fit needs at least two control points; three or more let you check it.");
        const h = fitH(hs, free);
        if (!h) throw new Error("The control points are all in one spot, so there is no rotation to solve.");
        let v = null;
        if (o.vertical !== "none") {
            v = fitV(vs, o.vertical);
            if (!v) throw new Error(o.vertical === "plane" ? "A tilted plane needs at least three control elevations that aren't in a line." : "No control point has both a field and a control elevation.");
        }
        const out = pairs.map(p => {
            const f = h.to(p), rN = f.n - p.kn, rE = f.e - p.ke, r = Object.assign({}, p, { rN, rE, hr: Math.hypot(rN, rE), rZ: v && p.z != null && p.kz != null ? p.z + v.dz(p) - p.kz : null, dropH: null, dropV: null });
            if (p.useH && hs.length > 2) { const d = fitH(hs.filter(x => x !== p), free); if (d) { const q = d.to(p); r.dropH = Math.hypot(q.n - p.kn, q.e - p.ke); } }
            if (v && vs.includes(p) && vs.length > 1) { const d = fitV(vs.filter(x => x !== p), o.vertical); if (d) r.dropV = p.z + d.dz(p) - p.kz; }
            return r;
        });
        const redH = 2 * hs.length - (free ? 4 : 3), redV = v ? vs.length - (o.vertical === "plane" ? 3 : 1) : null;
        const hUsed = out.filter(p => p.useH), vUsed = out.filter(p => p.useV && p.rZ != null);
        // Two points leave next to nothing to check, and a fit statistic from them would only look reassuring.
        const okH = hs.length > 2, okV = v && redV > 0;
        if (!okH) warnings.push("Only two horizontal control points: there is no check on either of them. Tie a third.");
        if (v && !okV) warnings.push(`No check on the vertical fit: it uses the fewest elevations a ${o.vertical === "plane" ? "plane" : "shift"} needs.`);
        const deg = h.rot * R2D;
        return {
            pairs: out, warnings, scaleMode: o.scale, vertical: o.vertical,
            h: { rotationDeg: deg, scale: h.k, ppm: (h.k - 1) * 1e6, dN: h.c.kn - h.c.n, dE: h.c.ke - h.c.e, count: hs.length, redundancy: redH, rms: okH ? Math.sqrt(mean(hUsed.map(p => p.hr * p.hr))) : null },
            v: v ? { shift: v.shift, slopeN: v.slopeN, slopeE: v.slopeE, count: vs.length, redundancy: redV, rms: okV ? Math.sqrt(mean(vUsed.map(p => p.rZ * p.rZ))) : null } : null,
            _h: h, _v: v
        };
    }

    /** Field points moved to the site system. A point with no elevation stays without one. */
    const apply = (s, points) => points.map(p => Object.assign({}, p, s._h.to(p), { z: p.z == null ? null : s._v ? p.z + s._v.dz(p) : p.z }));

    /** Convex hull (field coordinates) of the horizontal control, then the points outside it: those are extrapolated. */
    function outside(s, points) {
        const ps = s.pairs.filter(p => p.useH).slice().sort((a, b) => a.e - b.e || a.n - b.n), cr = (o, a, b) => (a.e - o.e) * (b.n - o.n) - (a.n - o.n) * (b.e - o.e);
        const half = list => { const h = []; list.forEach(p => { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }); h.pop(); return h; };
        const hull = half(ps).concat(half(ps.slice().reverse()));
        return hull.length < 3 ? points.slice() : points.filter(p => hull.some((a, i) => cr(a, hull[(i + 1) % hull.length], p) < -1e-6));
    }

    // ── Grid and ground ─────────────────────────────────────────────────────

    /** Combined factor at a State Plane point (US ft) and height: { k, elevationFactor, csf }. */
    function siteFactor(o) {
        const C = window.COGO, n = K.num(o.n, "Base northing"), e = K.num(o.e, "Base easting"), h = K.num(o.height, "Project height");
        const ll = C.statePlaneToLatLon(n, e, o.zone, "sft"), k = C.latLonToStatePlane(ll.latDeg, ll.lonDeg, o.zone, "sft").k;
        return { k, elevationFactor: C.elevationFactor(h), csf: C.combinedScaleFactor(k, h) };
    }
    /** Scale points about a base point. to "ground" divides by the combined factor, to "grid" multiplies. Elevations don't change. */
    function gridGround(points, o) {
        const csf = K.num(o.csf, "Combined factor", { min: 0.99, max: 1.01 }), bn = K.num(o.baseN, "Base northing"), be = K.num(o.baseE, "Base easting");
        if (o.to !== "ground" && o.to !== "grid") throw new Error("Choose grid to ground or ground to grid.");
        const f = o.to === "ground" ? 1 / csf : csf;
        return points.map(p => Object.assign({}, p, { n: bn + (p.n - bn) * f, e: be + (p.e - be) * f }));
    }

    function report(s, name) {
        const { fx, sg } = K, L = [`Field file: ${name}`, "", "Horizontal",
            `  Control used: ${s.h.count}   Redundancy: ${s.h.redundancy}   RMS: ${fx(s.h.rms)}`,
            `  Rotation: ${K.formatDms(s.h.rotationDeg)}   ${s.scaleMode === "one" ? "Scale held at 1" : `Scale: ${s.h.scale.toFixed(9)} (${sg(s.h.ppm, 1)} ppm)`}`,
            `  Shift at the control's centre: N ${sg(s.h.dN)}   E ${sg(s.h.dE)}`, "", "Vertical"];
        L.push(s.v ? `  Control used: ${s.v.count}   Redundancy: ${s.v.redundancy}   RMS: ${fx(s.v.rms)}   Shift: ${sg(s.v.shift)}` : "  Not adjusted");
        if (s.v && s.vertical === "plane") L.push(`  Slope: north ${sg(s.v.slopeN * 1e6, 1)} ppm   east ${sg(s.v.slopeE * 1e6, 1)} ppm`);
        L.push("", "Point        Used   Res N     Res E     Horiz     Res Z     If not held: H     Z");
        s.pairs.forEach(p => L.push(`${p.id.padEnd(12)} ${(p.useH ? "H" : "-") + (p.useV ? "V" : "-")}  ${[sg(p.rN), sg(p.rE), fx(p.hr), sg(p.rZ)].map(x => x.padStart(8)).join("  ")}  ${fx(p.dropH).padStart(14)}  ${sg(p.dropV).padStart(8)}`));
        if (s.warnings.length) L.push("", ...s.warnings.map(w => "Note: " + w));
        return L.join("\r\n") + "\r\n";
    }

    window.Localize = { pair, solve, apply, outside, siteFactor, gridGround, report };
})();

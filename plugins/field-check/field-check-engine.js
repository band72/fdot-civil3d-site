/**
 * Field Check engine — pure functions for plugins/field-check (no DOM).
 * plugins/field-check/field-check-engine.js
 *
 * Reads what a crew brings back (point file, Carlson RW5, Trimble JobXML) and looks for what would
 * break the linework or the job: miscoded shots, lines never begun / ended, curves missing a PC or
 * PT, rod busts, duplicate and swapped points, weak GNSS solutions, and check shots that miss their
 * control. Suggests description fixes; applies only those it is given.
 *
 * Coding rules come from window.LineworkEngine (the live Civil 3D code set), so this agrees with
 * what the Linework Editor will draw. Exposes window.FieldCheck.
 */
(function () {
    "use strict";

    const K = window.FieldKit, E = window.LineworkEngine;
    const M_TO = { usft: 3937 / 1200, ift: 1 / 0.3048, m: 1 };
    const UNIT_NAME = { usft: "US survey feet", ift: "international feet", m: "metres" };

    // ── Raw files ───────────────────────────────────────────────────────────

    /** Carlson SurvCE / SurvPC raw file: SP and --GS coordinate records, with --HRMS quality lines. */
    function parseRw5(text) {
        const points = [], notes = [];
        let ts = 0, metric = false, last = null;
        String(text || "").split(/\r?\n/).forEach((raw, i) => {
            const line = raw.trim();
            if (/^MO,/i.test(line)) { metric = metric || /,UN1(,|$)/i.test(line); return; }
            if (/^(SS|TR|SD|BD|FD),/i.test(line)) { ts++; last = null; return; }
            if (/^--HRMS:/i.test(line)) {
                if (!last) return;
                const get = k => { const m = line.match(new RegExp(`\\b${k}:\\s*([^,\\s]+)`, "i")); return m ? m[1] : null; };
                const q = {};
                [["hrms", "HRMS"], ["vrms", "VRMS"], ["pdop", "PDOP"], ["sats", "SATS"]].forEach(([k, name]) => { const v = parseFloat(get(name)); if (Number.isFinite(v)) q[k] = v; });
                if (get("STATUS")) q.status = get("STATUS").toUpperCase();
                last.q = q;
                return;
            }
            const m = line.match(/^(?:SP|--GS),PN([^,]+),N\s*([-\d.]+),E\s*([-\d.]+)(?:,EL\s*([-\d.]*))?(?:,--(.*))?$/i);
            if (!m) { if (/^GPS,/i.test(line)) last = null; return; }
            last = { id: m[1].trim(), n: K.num(m[2], `Line ${i + 1} northing`), e: K.num(m[3], `Line ${i + 1} easting`), z: K.optNum(m[4], `Line ${i + 1} elevation`), desc: (m[5] || "").trim(), line: i + 1 };
            points.push(last);
        });
        if (ts) notes.push(`${ts} total-station shot(s) in this file are raw angles and distances. They aren't reduced here — export coordinates from the collector to check them.`);
        if (metric) notes.push("This job was recorded in metres. Enter the limits below in metres too.");
        if (!points.length) throw new Error("No coordinate records (SP or --GS) in this RW5 file.");
        return { points, notes };
    }

    const decode = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
    const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)); return m ? m[1] : null; };

    /** Trimble JobXML (.jxl): reduced grid points (stored in metres) with the shot's precision. unit overrides the file's display unit. */
    function parseJxl(text, unit) {
        const xml = String(text || ""), red = tag(xml, "Reductions");
        if (!red) throw new Error("This JobXML has no reduced points (<Reductions>). Export it again from Trimble Access with coordinates.");
        const shown = tag(xml, "DistanceUnits") || "";
        const u = unit || (/metre|meter/i.test(shown) ? "m" : /us\s*survey/i.test(shown) ? "usft" : /international|feet|foot/i.test(shown) ? "ift" : null);
        if (!M_TO[u]) throw new Error("This JobXML doesn't name its distance unit. JobXML stores metres; choose the unit to convert to.");
        const f = M_TO[u], quality = new Map();
        (xml.match(/<PointRecord\b[\s\S]*?<\/PointRecord>/g) || []).forEach(r => {
            const id = (r.match(/<PointRecord\b[^>]*\bID="([^"]+)"/) || [])[1], p = tag(r, "Precision") || "", q = {};
            const read = (k, src, name, scale) => { const v = parseFloat(tag(src, name)); if (Number.isFinite(v)) q[k] = v * scale; };
            read("hrms", p, "Horizontal", f); read("vrms", p, "Vertical", f); read("pdop", r, "PDOP", 1); read("sats", r, "NumberOfSatellites", 1);
            const method = tag(r, "Method") || "";
            if (/float|autonom|fixed/i.test(method)) q.status = method.toUpperCase();
            if (id && Object.keys(q).length) quality.set(id, q);
        });
        const points = [];
        (red.match(/<Point\b[^>]*>[\s\S]*?<\/Point>/g) || []).forEach((r, i) => {
            const g = tag(r, "Grid") || "", n = parseFloat(tag(g, "North")), e = parseFloat(tag(g, "East")), z = parseFloat(tag(g, "Elevation"));
            if (!Number.isFinite(n) || !Number.isFinite(e)) return;
            const pt = { id: decode(tag(r, "Name") || String(i + 1)), n: n * f, e: e * f, z: Number.isFinite(z) ? z * f : null, desc: decode(tag(r, "Code") || ""), line: i + 1 };
            const q = quality.get(decode(tag(r, "ID") || ""));
            if (q) pt.q = q;
            points.push(pt);
        });
        if (!points.length) throw new Error("This JobXML has no points with grid coordinates.");
        return { points, notes: [`JobXML coordinates are stored in metres; converted to ${UNIT_NAME[u]}.`], unit: u };
    }

    /** Any supported file → { points, bad, notes, format }. */
    function readFile(name, text, order, unit) {
        const ext = (/\.([a-z0-9]+)$/i.exec(name || "") || [])[1] || "";
        if (/^(jxl|jobxml)$/i.test(ext) || /<JOBFile\b/.test(text)) return Object.assign({ bad: [], format: "Trimble JobXML" }, parseJxl(text, unit));
        if (/^rw5$/i.test(ext) || /^(JB,NM|SP,PN|--GS,PN|MO,AD)/m.test(text)) return Object.assign({ bad: [], format: "Carlson RW5" }, parseRw5(text));
        return Object.assign({ notes: [], format: "Point file" }, K.parsePoints(text, order));
    }

    /** Points back to text, keeping GNSS quality columns when any point has them. */
    function toText(points) {
        if (!points.some(p => p.q)) return K.pnezd(points);
        const q = (p, k) => (p.q && p.q[k] != null ? p.q[k] : "");
        return K.toCsv([["Point", "Northing", "Easting", "Elevation", "Description", "HRMS", "VRMS", "PDOP", "Sats", "Status"]].concat(points.map(p => [p.id, p.n.toFixed(4), p.e.toFixed(4), p.z == null ? "" : p.z.toFixed(4), p.desc, q(p, "hrms"), q(p, "vrms"), q(p, "pdop"), q(p, "sats"), q(p, "status")])));
    }

    // ── Code lists ──────────────────────────────────────────────────────────

    /** code → "L" | "P" | "" (kind not given); `names` are the codes offered as corrections. */
    const listOf = (rows, extra) => ({ kind: new Map(rows.concat(extra || []).map(r => [r[0].toUpperCase(), r[1]])), names: rows.map(r => r[0].toUpperCase()) });
    /** The Easy Button standard list, with its one-word aliases (EP for EOP, …) accepted. */
    function standardCodes() {
        const own = window.EasyEngine.OUR_CODES, k = c => (c.kind === "line" ? "L" : "P");
        return listOf(own.map(c => [c.code, k(c)]), own.flatMap(c => c.aliases.filter(a => !/\s/.test(a) && !own.some(o => o.code === a)).map(a => [a, k(c)])));
    }
    const fdotCodes = () => listOf(window.FdotFeatureCodes.rows.map(r => [r.code, r.type]));
    /** An office list: one code per line, optionally followed by L (line) or P (point). */
    function parseCodes(text) {
        const rows = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^[#;]/.test(l)).map(l => {
            const c = K.cellsOf(l), k = c.slice(1).map(x => x.toUpperCase()).find(x => /^(L|LINE|P|POINT)$/.test(x));
            return [c[0], k ? k[0] : ""];
        }).filter(r => r[0] && !/^code$/i.test(r[0]));
        if (!rows.length) throw new Error("Your code list is empty. Enter one code per line, for example EOP,L.");
        return listOf(rows);
    }

    /** Edit distance counting a swap of neighbouring letters as one edit. */
    function distance(a, b) {
        const d = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(Array(b.length).fill(0)));
        for (let j = 0; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
        return d[a.length][b.length];
    }

    /** The list entry a code means: itself, or itself less a figure number (EOP2, EOP-2). null = not listed. */
    function lookup(codes, code) {
        if (codes.kind.has(code)) return { code, kind: codes.kind.get(code) };
        const base = code.replace(/[-_]?\d+$/, "");
        return base !== code && codes.kind.has(base) ? { code: base, kind: codes.kind.get(base) } : null;
    }

    /** A replacement for an unlisted code: { to, why, sure } or null when nothing is close enough to suggest. */
    function suggest(codes, code) {
        for (let i = code.length - 1; i > 0; i--) {
            const head = code.slice(0, i), tail = code.slice(i), c = E.classifyToken(tail);
            if (c && c.kind !== "fig" && lookup(codes, head)) return { to: `${head} ${tail}`, why: `no space between ${head} and ${tail}`, sure: true };
        }
        const m = code.match(/^(.*?)([-_]?\d*)$/), base = m[1];
        if (base.length < 3) return null;
        const near = codes.names.map(n => [n, distance(base, n)]).filter(x => x[1] <= (base.length >= 6 ? 2 : 1)).sort((a, b) => a[1] - b[1]);
        if (!near.length || (near[1] && near[1][1] === near[0][1])) return null;      // a tie would be a guess
        return { to: near[0][0] + m[2], why: `${base} isn't listed; ${near[0][0]} is the closest code`, sure: false };
    }

    // ── The checks ──────────────────────────────────────────────────────────

    const CHECK_SHOT = /^(?:CHK|CK|CHECK)(?:\b|(?=\d))[\s#_-]*(\w*)/i;
    const LIMITS = { hrms: "Horizontal precision limit", vrms: "Vertical precision limit", pdop: "PDOP limit", sats: "Fewest satellites", checkH: "Check shot horizontal tolerance", checkV: "Check shot vertical tolerance", zBust: "Elevation bust limit", maxGap: "Longest gap in a line", dupDist: "Same-spot distance" };
    const median = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const dist = (a, b) => Math.hypot(a.n - b.n, a.e - b.e);

    /**
     * Check points against a code list and limits (each limit a number, or null to skip that check).
     * opts: LIMITS keys, codes (default standardCodes()), control (points; default: the same file).
     * Returns { findings: [{ sev, rule, ids, msg }], fixes: [{ idx, id, from, to, why, sure }], checks, stats }.
     */
    function check(points, opts) {
        const o = Object.assign({}, opts), findings = [], fixes = [];
        Object.keys(LIMITS).forEach(k => { o[k] = o[k] == null ? null : K.num(o[k], LIMITS[k], { min: 0 }); });
        if (!points.length) throw new Error("No points to check.");
        const codes = o.codes || standardCodes();
        const add = (sev, rule, ids, msg) => findings.push({ sev, rule, ids: [].concat(ids), msg });
        const isCheck = p => CHECK_SHOT.test(p.desc);

        checkNumbers(points, add);
        checkPositions(points, o, isCheck, add);

        // Codes, and suggested descriptions
        points.forEach((p, idx) => {
            if (!p.desc) { add("WARNING", "No description", p.id, `Point ${p.id} has no description, so it won't get a layer or symbol.`); return; }
            if (isCheck(p)) return;
            const first = p.desc.split(/\s+/).find(w => !E.classifyToken(w.toUpperCase())) || p.desc.split(/\s+/)[0];
            const code = first.toUpperCase().split(E.CODESET.escape)[0];
            if (lookup(codes, code)) return;
            const s = suggest(codes, code);
            add("WARNING", "Unknown code", p.id, `Point ${p.id}: "${code}" isn't in the code list${s ? ` — did you mean "${s.to}"?` : "."}`);
            if (s) fixes.push({ idx, id: p.id, from: p.desc, to: p.desc.replace(first, () => s.to + first.slice(code.length)), why: s.why, sure: s.sure });
        });

        const lines = checkLines(points.filter(p => p.desc && !isCheck(p)), codes, o, add);
        lines.forEach(l => checkBusts(l, o.zBust, add));

        // GNSS quality
        const withQ = points.filter(p => p.q);
        withQ.forEach(p => {
            const q = p.q, over = (k, rule, text) => { if (o[k] != null && q[k] != null && (k === "sats" ? q[k] < o[k] : q[k] > o[k])) add(k === "hrms" || k === "vrms" ? "ERROR" : "WARNING", rule, p.id, `Point ${p.id}: ${text} (limit ${o[k]}).`); };
            over("hrms", "Horizontal precision", `HRMS ${K.fx(q.hrms)}`); over("vrms", "Vertical precision", `VRMS ${K.fx(q.vrms)}`);
            over("pdop", "PDOP", `PDOP ${q.pdop}`); over("sats", "Satellites", `only ${q.sats} satellites`);
            if (q.status && !/FIX/.test(q.status)) add("ERROR", "Not a fixed solution", p.id, `Point ${p.id}: solution is ${q.status}.`);
        });

        const checks = checkShots(points, isCheck, o, add);
        const rank = { ERROR: 0, WARNING: 1, INFO: 2 }, count = s => findings.filter(f => f.sev === s).length;
        findings.sort((a, b) => rank[a.sev] - rank[b.sev]);
        return { findings, fixes, checks, stats: { points: points.length, lines: lines.length, withQuality: withQ.length, checkShots: checks.length, errors: count("ERROR"), warnings: count("WARNING"), infos: count("INFO") } };
    }

    function checkNumbers(points, add) {
        const seen = new Map();
        points.forEach(p => seen.set(p.id, (seen.get(p.id) || 0) + 1));
        seen.forEach((c, id) => { if (c > 1) add("ERROR", "Duplicate point number", id, `Point number ${id} is used ${c} times.`); });
        const nums = [...seen.keys()].filter(id => /^\d+$/.test(id)).map(Number).sort((a, b) => a - b), gaps = [];
        for (let i = 1; i < nums.length; i++) if (nums[i] - nums[i - 1] > 1) gaps.push(nums[i] - nums[i - 1] === 2 ? `${nums[i] - 1}` : `${nums[i - 1] + 1}–${nums[i] - 1}`);
        if (gaps.length) add("INFO", "Missing point numbers", [], `Numbers not in the file: ${gaps.slice(0, 10).join(", ")}${gaps.length > 10 ? `, and ${gaps.length - 10} more gaps` : ""}. Fine if they were deleted on purpose.`);
    }

    function checkPositions(points, o, isCheck, add) {
        points.forEach(p => {
            if (p.z == null) add("WARNING", "No elevation", p.id, `Point ${p.id} has no elevation.`);
            else if (p.z === 0) add("WARNING", "Zero elevation", p.id, `Point ${p.id} has elevation 0.00 — usually a missed rod height or a 2D shot.`);
        });
        const mid = { n: median(points.map(p => p.n)), e: median(points.map(p => p.e)) };
        points.forEach(p => {
            const d = dist(p, mid);
            if (d <= 5280) return;
            if (dist({ n: p.e, e: p.n }, mid) < d / 100) add("ERROR", "N and E swapped?", p.id, `Point ${p.id} lands with the rest of the job if its northing and easting are swapped.`);
            else if (d > 52800) add("WARNING", "Far from the job", p.id, `Point ${p.id} is ${(d / 5280).toFixed(0)} miles from the middle of the job.`);
        });
        if (o.dupDist == null || o.dupDist === 0) return;
        // Same code, same spot: compare only with shots in neighbouring cells.
        const cells = new Map(), key = (a, b) => `${a}|${b}`;
        points.forEach(p => {
            if (isCheck(p) || !p.desc) return;
            const d = E.splitDesc(p.desc), cx = Math.floor((p.e - mid.e) / o.dupDist), cy = Math.floor((p.n - mid.n) / o.dupDist);
            if (d.control !== "close" && d.control !== "end") for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
                const hit = (cells.get(key(cx + i, cy + j)) || []).find(x => x.code === d.code && dist(x.p, p) < o.dupDist);
                if (hit) add("WARNING", "Same spot shot twice", [p.id, hit.p.id], `Points ${hit.p.id} and ${p.id} (${d.code}) are ${dist(hit.p, p).toFixed(3)} apart.`);
            }
            const k = key(cx, cy);
            cells.set(k, (cells.get(k) || []).concat({ p, code: d.code }));
        });
    }

    /** Follow every line the way the Linework engine builds it. Returns the lines as arrays of points. */
    function checkLines(points, codes, o, add) {
        const open = new Map(), done = [], num = p => ({ ptNum: /^\d+$/.test(p.id) ? Number(p.id) : p.id });
        const finish = (name, l, how) => {
            if (l.curve) add("WARNING", "Curve not ended", l.curve.id, `${name}: the curve begun at ${l.curve.id} has no PT / EC.`);
            const special = l.special, last = l.pts[l.pts.length - 1];
            if (l.pts.length === 1 && !special) add("WARNING", "One-shot line", last.id, `${name}: the line at ${last.id} has only one shot, so nothing will be drawn.`);
            else if (how === "close" && l.pts.length < 3 && !special) add("WARNING", "Close with two shots", last.id, `${name}: closed at ${last.id} with only ${l.pts.length} shots.`);
            done.push(l.pts); open.delete(name);
        };
        const step = (name, control, segs, p) => {
            let l = open.get(name);
            const E_ = E.CODESET, any = list => segs.some(s => list.includes(s));
            if (control === "begin" && l) { add("INFO", "Line restarted", p.id, `${name}: a new line begins at ${p.id}, but the one before it was never ended.`); finish(name, l, "restart"); l = null; }
            if (!l) {
                if (control === "end" || control === "close") { add("WARNING", "End without begin", p.id, `${name}: ${p.id} ends a line that was never begun.`); return; }
                if (control === "") add("WARNING", "Line not started", p.id, `${name}: ${p.id} has no B (begin), and no ${name} line is open. It will start a new line here.`);
                const prev = control === "continue" ? done.slice().reverse().find(d => d.name === name) : null;
                if (control === "continue" && !prev) add("WARNING", "Line not started", p.id, `${name}: ${p.id} continues a line, but there is no earlier ${name}.`);
                l = { pts: prev ? done.splice(done.indexOf(prev), 1)[0] : [], curve: null, special: false };
                l.pts.name = name;
                open.set(name, l);
            }
            const before = l.pts[l.pts.length - 1];
            if (before && o.maxGap != null && dist(before, p) > o.maxGap) add("WARNING", "Long jump", [p.id, before.id], `${name}: ${dist(before, p).toFixed(0)} from ${before.id} to ${p.id}. A missed E or B would draw a line across the job.`);
            l.pts.push(p);
            if (any(["RECT", "CIR"])) l.special = true;
            if (any(E_.curveEnd)) {
                if (!l.curve) add("WARNING", "Curve end without begin", p.id, `${name}: ${p.id} ends a curve that has no PC / BC.`);
                else if (l.pts.length - 1 - l.curve.at < 2) add("WARNING", "Curve needs a middle shot", p.id, `${name}: the curve ${l.curve.id}–${p.id} has no shot between its ends, so its radius can't be found from the shots.`);
                l.curve = null;
            }
            if (any(E_.curveBegin)) {
                if (l.curve) add("WARNING", "Curve not ended", l.curve.id, `${name}: the curve begun at ${l.curve.id} has no PT / EC.`);
                l.curve = { id: p.id, at: l.pts.length - 1 };
            }
            if (control === "end" || control === "close") finish(name, l, control);
        };
        const linear = (code, control) => { const k = lookup(codes, code); return k && k.kind ? k.kind === "L" : !!control; };
        points.slice().sort((a, b) => E.byNum(num(a), num(b))).forEach(p => {
            const d = E.splitDesc(p.desc);
            if (linear(d.code, d.control)) step(d.fig === "1" ? d.code : `${d.code} ${d.fig}`, d.control, d.segCodes, p);
            d.crossRefs.forEach(c => { if (linear(c.code, c.control)) step(c.code, c.control, c.segCodes, p); });
        });
        [...open.entries()].forEach(([name, l]) => {
            const last = l.pts[l.pts.length - 1];
            if (l.pts.length > 1) add("INFO", "Line left open", last.id, `${name}: the line is still open at its last shot, ${last.id}. Add E, or CLS to close it.`);
            finish(name, l, "eof");
        });
        return done;
    }

    /** A shot well off the grade between its neighbours. Only the worst of a run is blamed, not the good shots beside it. */
    function checkBusts(line, limit, add) {
        if (limit == null) return;
        const p = line.filter(x => x.z != null);
        const off = p.map((x, i) => {
            if (i === 0 || i === p.length - 1) return 0;
            const a = dist(p[i - 1], x), b = dist(x, p[i + 1]);
            return a + b > 0 ? x.z - (p[i - 1].z + (p[i + 1].z - p[i - 1].z) * a / (a + b)) : 0;
        });
        off.forEach((v, i) => {
            if (Math.abs(v) > limit && Math.abs(v) >= Math.abs(off[i - 1]) && Math.abs(v) > Math.abs(off[i + 1]))
                add("WARNING", "Elevation bust", p[i].id, `Point ${p[i].id} is ${K.sg(v, 2)} off the grade between ${p[i - 1].id} and ${p[i + 1].id}. Check the rod height.`);
        });
    }

    /** Check shots (CHK 101, CK101) against control. pass: true / false, or null when there was nothing to compare. */
    function checkShots(points, isCheck, o, add) {
        const ctl = new Map();
        (o.control || points.filter(p => !isCheck(p))).forEach(p => { if (!ctl.has(p.id)) ctl.set(p.id, p); });
        return points.filter(isCheck).map(p => {
            const to = CHECK_SHOT.exec(p.desc)[1], c = to ? ctl.get(to) : null, r = { id: p.id, to: to || null, dn: null, de: null, dh: null, dz: null, pass: null };
            if (!c) { add("WARNING", "Check shot not compared", p.id, to ? `Check shot ${p.id}: control point ${to} isn't in the ${o.control ? "control" : ""} file.` : `Check shot ${p.id} doesn't say which point it checks — code it CHK 101.`); return r; }
            r.dn = p.n - c.n; r.de = p.e - c.e; r.dh = Math.hypot(r.dn, r.de);
            r.dz = p.z != null && c.z != null ? p.z - c.z : null;
            const h = o.checkH == null ? null : r.dh <= o.checkH + 1e-9, v = o.checkV == null || r.dz == null ? null : Math.abs(r.dz) <= o.checkV + 1e-9;
            r.pass = h === null && v === null ? null : h !== false && v !== false;
            if (r.pass === false) add("ERROR", "Check shot failed", p.id, `Check shot ${p.id} misses ${to} by ${K.fx(r.dh)} horizontally and ${K.fx(r.dz)} vertically.`);
            return r;
        });
    }

    /** A copy of the points with the given fixes applied to their descriptions. */
    function applyFixes(points, fixes) {
        const by = new Map(fixes.map(f => [f.idx, f]));
        return points.map((p, i) => Object.assign({}, p, by.has(i) ? { desc: by.get(i).to } : null));
    }

    function report(r, name) {
        const L = [`File: ${name}`, `Points: ${r.stats.points}   Lines: ${r.stats.lines}`, `Errors: ${r.stats.errors}   Warnings: ${r.stats.warnings}   Notes: ${r.stats.infos}`,
            `GNSS quality: ${r.stats.withQuality ? `checked on ${r.stats.withQuality} of ${r.stats.points} point(s)` : "not in this file, so not checked"}`,
            `Check shots: ${r.checks.length ? "" : "none in this file"}`];
        r.checks.forEach(c => L.push(`  ${c.id} → ${c.to || "?"}   dN ${K.sg(c.dn)}  dE ${K.sg(c.de)}  horizontal ${K.fx(c.dh)}  dZ ${K.sg(c.dz)}  ${c.pass === null ? "not scored" : c.pass ? "PASS" : "FAIL"}`));
        L.push("", "Findings");
        r.findings.forEach(f => L.push(`  ${f.sev.padEnd(8)}${f.rule.padEnd(26)}${f.msg}`));
        if (!r.findings.length) L.push("  None.");
        return L.join("\r\n") + "\r\n";
    }

    window.FieldCheck = { parseRw5, parseJxl, readFile, toText, standardCodes, fdotCodes, parseCodes, distance, lookup, suggest, check, applyFixes, report };
})();

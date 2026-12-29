/**
 * Plugin: field-cogo (Field COGO tab)
 * plugins/field-cogo/field-cogo.js — the screen; the calculators are described in field-cogo-engine.js.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "field-cogo", version: "1.0.0", tab: "tab-field-cogo", icon: "fa-calculator", tier: "Free", dependencies: ["field-kit", "localize"],
        description: "Field calculator: inverse, sideshot, trig elevation, intersections, point to line, resection, curve and area, with a running tape and stored points."
    };
    const K = window.FieldKit, C = window.FieldCogo.calculators, { $, val } = K;
    const SAMPLE = "P,N,E,Z,D\n1,5000.000,10000.000,25.10,CP\n2,5400.000,10050.000,26.40,CP\n3,5350.000,10420.000,27.05,CP\n4,4980.000,10390.000,25.80,CP\n";
    const SAMPLE_VALUES = { inverse: { from: "1", to: "2" }, sideshot: { at: "1", bs: "2", ar: "85-30-00", d: "120.55" }, trig: { z: "25.10", hi: "5.32", ht: "6.00", za: "89-12-30", sd: "412.55" }, bb: { a: "1", da: "N 45 E", b: "4", db: "N 20 W" }, bd: { a: "1", da: "N 45 E", b: "3", rb: "150" }, dd: { a: "1", ra: "250", b: "2", rb: "300" }, pl: { a: "1", b: "2", p: "3" }, resect: { marks: "1, 0-00-00, 282.843\n2, 98-07-48, 250.000\n3, 190-42-47, 266.271" }, curve: { r: "500", delta: "40-00-00" }, area: { pts: "1 2 3 4" } };
    let current = C[0], last = null;
    const tape = [];

    // ── Render ──────────────────────────────────────────────────────────────

    function render() {
        K.mount("field-cogo-root", "field-cogo", `<div class="ft-cols"><div>
            ${K.card("Calculator", `<div class="ft-pick" role="group" aria-label="Choose a calculator">${C.map(c => `<button type="button" class="btn btn-secondary btn-sm" data-calc="${c.id}" aria-pressed="${c === current}"><i class="fa-solid ${c.icon}" aria-hidden="true"></i> ${c.title}</button>`).join("")}</div><div id="cg-form"></div><div id="cg-out" aria-live="polite"></div>`)}</div><div>
            ${K.card("Points", K.box("cg-pts", "Points you can use by number", { rows: 6, shared: true, ph: "1,5000.000,10000.000,25.10,CP" }) + K.row(K.select("cg-angles", "A plain decimal angle is", [["dd", "Decimal degrees (89.5042)"], ["dms", "DD.MMSS (89.3015)"]])) + K.row(K.button("cg-sample", "fa-flask", "Load sample"), K.button("cg-share", "fa-share-nodes", "Share with other tools"), K.button("cg-dl", "fa-download", "Download points")))}
            ${K.card("Tape", `<div id="cg-tape" class="ft-out">Nothing computed yet.</div>` + K.row(K.button("cg-report", "fa-file-lines", "Save tape"), K.button("cg-clear", "fa-eraser", "Clear tape")))}</div></div>`, "cg-out", ["cg-angles"], {
            get: () => (tape.length || current !== C[0] ? { calc: current.id, tape } : null),
            set: x => { current = C.find(c => x && c.id === x.calc) || C[0]; tape.length = 0; if (x) tape.push(...x.tape); form(); showTape(); }
        });
        form();
    }
    function form() {
        const box = $("cg-form");
        if (!box) return;
        last = null;
        window.setSafeHTML($("cg-out"), "");
        window.setSafeHTML(box, `<h4>${current.title}</h4><p class="ft-hint">${current.hint}</p>` + (current.fields[0].area ? `<div class="ft-box"><label for="cg-f-${current.fields[0].k}">${current.fields[0].label}</label><textarea id="cg-f-${current.fields[0].k}" rows="4" spellcheck="false" placeholder="${K.clean(current.fields[0].ph)}"></textarea></div>` : K.row(...current.fields.map(f => K.field(`cg-f-${f.k}`, f.label, { ph: f.ph, w: "12rem" }))))
            + K.row(K.button("cg-run", "fa-equals", "Compute", true)));
        document.querySelectorAll("#field-cogo-root [data-calc]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.calc === current.id)));
    }
    /** The point list; an unreadable row is an error here, so a typo can't make a point quietly vanish. */
    const store = () => (val("cg-pts").trim() ? K.requirePoints(val("cg-pts"), "NE", "Points") : []);
    const nextId = pts => pts.reduce((m, p) => (/^\d+$/.test(p.id) ? Math.max(m, Number(p.id)) : m), 0) + 1;

    function run(out) {
        last = null;
        const v = {}; current.fields.forEach(f => { v[f.k] = val(`cg-f-${f.k}`); });
        const pts = store(), r = current.run(v, pts, { angles: val("cg-angles") });
        last = r;
        tape.push({ title: current.title, input: current.fields.map(f => v[f.k].trim()).filter(Boolean).join(" | ").replace(/\n/g, "; "), lines: r.lines });
        showTape();
        window.setSafeHTML(out, `<div class="ft-out" id="cg-answer">${r.lines.map(K.clean).join("<br>")}</div>` + (r.points ? r.points.map((p, i) => K.row(K.field(`cg-id-${i}`, `Store ${r.points.length > 1 ? `solution ${i + 1}` : "it"} as point`, { value: nextId(pts) }), K.field(`cg-ds-${i}`, "Description", { ph: "e.g. PROP COR CALC" }), `<button type="button" class="btn btn-secondary btn-sm" data-store="${i}"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Store</button>`)).join("") : ""));
    }
    function showTape() { window.setSafeHTML($("cg-tape"), tape.length ? tape.slice().reverse().map(x => `<b>${x.title}</b> ${K.clean(x.input)}<br>${x.lines.map(K.clean).join("<br>")}`).join("<br><br>") : "Nothing computed yet."); }

    const Plugin = {
        init() { render(); },
        setupEvents(ctx) {
            const root = $("field-cogo-root");
            if (!root) return;
            K.wireBox("cg-pts", ctx);
            const go = () => K.attempt("cg-out", run);
            root.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.id.startsWith("cg-f-") && ev.target.tagName === "INPUT") { ev.preventDefault(); go(); } });
            root.addEventListener("click", ev => {
                const b = ev.target.closest("button");
                if (!b) return;
                if (b.dataset.calc) { current = C.find(c => c.id === b.dataset.calc); form(); }
                else if (b.id === "cg-run") go();
                else if (b.dataset.store && last) {
                    try {
                        const pts = store(), i = Number(b.dataset.store), id = val(`cg-id-${i}`).trim(), p = last.points[i];
                        if (!id || /[\s,]/.test(id)) throw new Error("Enter a point number without spaces.");
                        if (pts.some(q => q.id.toUpperCase() === id.toUpperCase())) throw new Error(`Point ${id} already exists. Use another number.`);
                        pts.push({ id, n: p.n, e: p.e, z: p.z, desc: val(`cg-ds-${i}`).trim() });
                        $("cg-pts").value = K.pnezd(pts);
                        ctx.showToast(`Stored point ${id}`);
                    } catch (err) { ctx.showToast(err.message, true); }
                }
                else if (b.id === "cg-sample") { K.setText("cg-pts", SAMPLE); current.fields.forEach(f => { $(`cg-f-${f.k}`).value = SAMPLE_VALUES[current.id][f.k] || ""; }); }
                else if (b.id === "cg-clear") { tape.length = 0; showTape(); }
                else if (b.id === "cg-report") {
                    if (!tape.length) { ctx.showToast("The tape is empty.", true); return; }
                    K.report("Field COGO Tape", "cogo_tape.txt", K.stamp("FIELD COGO TAPE") + tape.map(x => `${x.title}: ${x.input}\r\n${x.lines.map(l => "  " + l).join("\r\n")}`).join("\r\n\r\n") + "\r\n", { calculations: tape.length });
                    ctx.showToast("Tape saved, and added to the Reports Hub");
                }
                else if (b.id === "cg-dl" || b.id === "cg-share") {
                    try {
                        const pts = store();
                        if (!pts.length) throw new Error("There are no points yet.");
                        if (b.id === "cg-dl") K.download("cogo_points.csv", K.pnezd(pts));
                        else { K.share(pts, "Field COGO"); ctx.showToast(`${pts.length} point(s) shared with the other field tools`); }
                    } catch (err) { ctx.showToast(err.message, true); }
                }
            });
        }
    };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();

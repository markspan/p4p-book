/* Interactive parts of the book. Without JavaScript every example is still readable. */
(() => {
  "use strict";
  const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs";

  // ------------------------------------------------------------ helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const button = (text, cls, fn) => { const b = make("button", cls, text); b.type = "button"; b.addEventListener("click", fn); return b; };
  const esc = s => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const inline = s => esc(s).split(/(`[^`]+`)/).map(p => /^`.+`$/s.test(p) ? `<code class="literal">${p.slice(1, -1)}</code>` : p.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")).join("");

  // the same colouring rules as _ext/pyrun.py
  const FLOW = window.P4P.flow, KEY = new Set(window.P4P.key), FN = new Set(window.P4P.fn);
  const TOKEN = /(#[^\n]*)|("""[\s\S]*?"""|\b[fr]?"(?:\\.|[^"\\\n])*"|\b[fr]?'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d[\d_]*(?:\.\d+)?(?:e-?\d+)?\b)|([A-Za-z_]\w*)/g;
  const colour = code => {
    let out = "", pos = 0;
    for (const m of code.matchAll(TOKEN)) {
      out += esc(code.slice(pos, m.index));
      const kind = m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : Object.hasOwn(FLOW, m[0]) ? FLOW[m[0]] : KEY.has(m[0]) ? "k" : FN.has(m[0]) ? "b" : "";
      out += kind ? `<span class="t-${kind}">${esc(m[0])}</span>` : esc(m[0]);
      pos = m.index + m[0].length;
    }
    return out + esc(code.slice(pos));
  };

  // ------------------------------------------------------------ Python in the browser
  // Python runs in a separate worker, so an endless loop cannot freeze the page: Stop ends the worker.
  const WORKER = `
    import { loadPyodide } from "${PYODIDE}";
    const ready = loadPyodide({ env: { MPLBACKEND: "agg", HOME: "/home/pyodide" } }).then(py => { py.runPython(\`
import sys, io, os, ast, base64, importlib, shutil, tempfile, traceback, warnings
warnings.filterwarnings("ignore", message=".*non-interactive.*")
class _Out(io.TextIOBase):
    def __init__(self): self.parts, self.size = [], 0
    def write(self, s):
        self.parts.append(s); self.size += len(s)
        if self.size > 20000: raise RuntimeError("Stopped: more than 20,000 characters of output. Is this an endless loop?")
        return len(s)
def _figures():
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is None: return []
    found = []
    for n in plt.get_fignums():
        store = io.BytesIO(); plt.figure(n).savefig(store, format="png", dpi=160, bbox_inches="tight")
        found.append("data:image/png;base64," + base64.b64encode(store.getvalue()).decode())
    plt.close("all"); plt.rcdefaults()
    return found
def _run(code, typed, check, expect, files):
    os.chdir("/home/pyodide"); shutil.rmtree("/home/pyodide/work", ignore_errors=True); os.mkdir("work"); os.chdir("work")
    if os.getcwd() not in sys.path: sys.path.insert(0, os.getcwd())
    for name in [n for n, m in sys.modules.items() if str(getattr(m, "__file__", "")).startswith(os.getcwd())]: del sys.modules[name]
    importlib.invalidate_caches()
    for name, text in (files.to_py() if files else {}).items():
        if os.path.dirname(name): os.makedirs(os.path.dirname(name), exist_ok=True)
        binary = text.startswith("data:;base64,")
        with open(name, "wb") as f: f.write(base64.b64decode(text[13:]) if binary else text.encode("utf-8"))
    out, answers = _Out(), iter(typed.split("\\\\n")) if typed is not None else None
    def ask(prompt=""):
        if answers is None: raise RuntimeError("input() does not work on this page. Run this program in Jupyter.")
        try: a = next(answers)
        except StopIteration: raise RuntimeError("There are no more typed answers. Add a line in the box.") from None
        print(f"{prompt}{a}"); return a
    space = {"__name__": "__main__", "input": ask}
    old, sys.stdout, error, verdict = sys.stdout, out, "", ""
    try:
        tree = ast.parse(code, "<your code>")
        last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) and not code.rstrip().endswith(";") else None
        exec(compile(tree, "<your code>", "exec"), space)
        if last is not None:
            value = eval(compile(ast.Expression(last.value), "<your code>", "eval"), space)
            if value is not None: print(repr(value))
    except BaseException as err:
        line = next((f.lineno for f in reversed(traceback.extract_tb(err.__traceback__)) if f.filename == "<your code>"), None)
        if isinstance(err, SyntaxError): line, text = err.lineno, err.msg
        else: text = str(err)
        error = f"{type(err).__name__}: {text}".removesuffix(": ") + (f"   (line {line})" if line else "")
    finally: sys.stdout = old
    try: pictures = _figures()
    except Exception as err: pictures, error = [], error or f"{type(err).__name__}: {err}"
    text = "".join(out.parts)
    if not error and expect is not None:
        clean = lambda s: "\\\\n".join(" ".join(l.split()) for l in s.strip().splitlines())
        verdict = "ok" if clean(text) == clean(expect) else "Not yet: your output is different from the example. Compare them line by line."
    if not error and check:
        try: exec(compile(check, "<check>", "exec"), space); verdict = "ok"
        except AssertionError as err: verdict = str(err) or "Not yet."
        except NameError as err: verdict = f"Not yet: your program has no variable with the name {err.name}."
        except Exception as err: verdict = f"Not yet: {type(err).__name__}: {err}"
    return [text, error, verdict, pictures]
\`); return py; });
    ready.then(() => postMessage({ ready: true }), e => postMessage({ failed: String(e) }));
    onmessage = async e => {
      const py = await ready, d = e.data, run = py.globals.get("_run");
      if (/openpyxl|read_excel/.test(d.code)) try { await py.loadPackage("micropip"); await py.pyimport("micropip").install("openpyxl"); } catch {}
      try { await py.loadPackagesFromImports(d.imports, { messageCallback() {}, errorCallback() {} }); } catch {}
      const r = run(d.code, d.typed, d.check, d.expect, d.files);
      postMessage({ id: d.id, result: r.toJs() }); r.destroy(); run.destroy();
    };`;
  // The program, its check, and the helper files that they use, directly or through another helper file: all may need packages.
  const everything = ({ code, check, files }) => {
    let text = `${code}\n${check || ""}`;
    const left = new Map(Object.entries(files || {}).filter(([name]) => name.endsWith(".py")));
    for (let found = true; found;) {
      found = false;
      for (const [name, source] of left) if (text.includes(name.slice(0, -3))) { text += `\n${source}`; left.delete(name); found = true; }
    }
    return text;
  };
  const python = {
    worker: null, isReady: false, waiting: new Map(), next: 1,
    start() {
      if (this.worker) return;
      this.worker = new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(WORKER), { type: "module" });  // a data: address also works when the page is opened from disk
      this.worker.onmessage = e => {
        if (e.data.ready) { this.isReady = true; for (const w of this.waiting.values()) w.onReady(); return; }
        if (e.data.failed) { this.fail(); return; }
        const w = this.waiting.get(e.data.id); this.waiting.delete(e.data.id); w && w.done(e.data.result);
      };
      this.worker.onerror = e => { e.preventDefault(); this.fail(); };
    },
    fail() { const all = [...this.waiting.values()]; this.waiting.clear(); this.stopWorker(); all.forEach(w => w.done(null)); },
    stopWorker() { this.worker?.terminate(); this.worker = null; this.isReady = false; },
    run(job, onReady) {
      this.start();
      return new Promise(done => { const id = this.next++; this.waiting.set(id, { done, onReady }); if (this.isReady) onReady(); this.worker.postMessage({ ...job, id }); });
    },
    stop() { const all = [...this.waiting.values()]; this.waiting.clear(); this.stopWorker(); all.forEach(w => w.done("stopped")); },
  };

  // ------------------------------------------------------------ code you can change and run
  let stored = null;  // the data files on this page
  const fileStore = () => stored ??= Object.fromEntries($$("script.file").map(s => [s.dataset.name, JSON.parse(s.textContent)]));
  const setupCell = cell => {
    const ed = $(".ed", cell), pre = $("pre.hl", ed), code = $("code", pre), original = code.textContent.replace(/\n$/, "");
    const inner = make("div", "ed-in"), area = make("textarea");
    ed.classList.add("live"); ed.append(inner); inner.append(pre, area); pre.removeAttribute("tabindex");
    Object.assign(area, { value: original, spellcheck: false, autocapitalize: "off", autocomplete: "off", wrap: "off" });
    area.setAttribute("aria-label", "Python code. You can change it. Press Escape, then Tab, to leave.");
    const bar = make("div", "cell-bar"), status = make("span", "status");
    status.setAttribute("role", "status");
    const exercise = cell.closest(".exercise"), check = exercise && $(".check", exercise), expect = exercise && $(".expect", exercise);
    const typed = $(".typed textarea", cell);
    let running = false, free = false;

    const paint = () => { code.innerHTML = colour(area.value) + "\n"; reset.hidden = area.value === original; };
    const insert = text => { area.setRangeText(text, area.selectionStart, area.selectionEnd, "end"); paint(); };
    area.addEventListener("input", paint);
    area.addEventListener("keydown", e => {
      if (e.key === "Escape") { free = true; return; }
      if (e.key === "Tab" && !free) {
        e.preventDefault();
        const at = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
        if (!e.shiftKey) insert("    ");
        else if (area.value.startsWith("    ", at)) { const pos = area.selectionStart; area.setRangeText("", at, at + 4); area.selectionStart = area.selectionEnd = Math.max(at, pos - 4); paint(); }
      } else if (e.key === "Enter" && (e.shiftKey || e.ctrlKey || e.metaKey)) { e.preventDefault(); go(false); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const line = area.value.slice(area.value.lastIndexOf("\n", area.selectionStart - 1) + 1, area.selectionStart);
        insert("\n" + /^ */.exec(line)[0] + (/:\s*(#.*)?$/.test(line) ? "    " : ""));
      }
      if (e.key !== "Tab") free = false;
    });
    area.addEventListener("blur", () => { free = false; });
    area.addEventListener("focus", () => python.start(), { once: true });

    const files = cell.dataset.files ? Object.fromEntries(cell.dataset.files.split(" ").map(n => [n, fileStore()[n]])) : undefined;
    const show = (text, error, pictures) => {
      $("details.reveal", cell)?.remove(); $$(".plots", cell).forEach(p => p.remove());
      let out = $(".out", cell);
      if (!out) { out = make("div", "out"); out.append(make("span", "out-label", "Output"), make("pre")); bar.after(out); }
      const box = $("pre", out); box.textContent = text;
      if (error) box.append(make("span", "out-error", error));
      out.hidden = !text && !error && pictures.length > 0;
      let last = out;
      for (const src of pictures) { const p = make("div", "plots"), img = make("img"); img.src = src; img.alt = "The figure that your program made"; p.append(img); last.after(p); last = p; }
      if (!text && !error) box.append(make("span", "status", "The program ran, but printed nothing."));
    };
    const verdict = text => {
      $(".verdict-line", cell)?.remove();
      if (!text) return;
      const ok = text === "ok", p = make("p", `verdict-line ${ok ? "good" : "bad"}`);
      p.innerHTML = ok ? "✓ Correct. Well done." : inline(text);
      p.setAttribute("role", "status"); cell.append(p);
    };
    const go = async checking => {
      if (running) { python.stop(); return; }
      running = true; verdict(""); run.textContent = "Stop"; run.className = "btn stop"; if (test) test.disabled = true;
      status.textContent = python.isReady ? "Running…" : "Loading Python. The first time takes a few seconds…";
      const job = { code: area.value, files, typed: typed ? typed.value : undefined, check: checking && check ? check.dataset.check : undefined, expect: checking && expect && !check ? expect.dataset.expect : undefined };
      job.imports = everything(job);
      const heavy = /^\s*(import|from)\s+(numpy|matplotlib|scipy|pandas)/m.test(job.imports);
      const r = await python.run(job, () => { status.textContent = heavy ? "Running. The first time, Python also loads its packages…" : "Running…"; });
      running = false; run.textContent = "Run"; run.className = "btn go"; if (test) test.disabled = false;
      if (r === "stopped") { status.textContent = "Stopped."; return; }
      if (!r) { status.textContent = "Python could not be loaded. Check your internet connection, or use the Jupyter notebook."; return; }
      status.textContent = ""; show(r[0], r[1], r[3]);
      if (checking) verdict(r[1] ? "Not yet: the program stops with an error. Read the last line of the output." : r[2]);
    };
    const run = button("Run", "btn go", () => go(false));
    const test = check || expect ? button("Check my answer", "btn", () => go(true)) : null;
    const reset = button("Start again", "btn", () => { area.value = original; paint(); area.focus(); });
    const copy = button("Copy", "btn", async () => { await navigator.clipboard?.writeText(area.value); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1500); });
    reset.hidden = true;
    bar.append(run, ...(test ? [test] : []), copy, reset, status);
    ($(".typed", cell) || ed).after(bar);
  };

  // ------------------------------------------------------------ step through a program
  const setupTrace = fig => {
    const steps = JSON.parse(fig.dataset.steps), names = JSON.parse(fig.dataset.names), deep = fig.classList.contains("deep"), lines = $$(".ln", fig), text = $(".trace-text", fig), vars = $(".trace-vars", fig);
    const out = $(".trace-out pre", fig), count = $(".trace-count", fig), bar = $(".trace-bar", fig);
    const slider = make("input"); Object.assign(slider, { type: "range", min: 0, max: steps.length, value: 0 });
    slider.setAttribute("aria-label", "Step");
    let at = 0;
    const draw = () => {
      const s = steps[at - 1];
      lines.forEach(l => l.classList.toggle("now", !!s && +l.dataset.l === s.line));
      text.innerHTML = s ? inline(s.text) : "Press <strong>Next</strong> to run the program line by line. Try to say what the next line will do before you press.";
      const frames = s ? s.frames : [{ name: "", vars: names.map(n => [n, "", false]) }];
      vars.replaceChildren(...frames.map((frame, i) => {
        const box = make("div", `frame${i === frames.length - 1 ? " active" : ""}`);
        if (deep) box.append(make("p", "frame-name", frame.name ? `inside ${frame.name}()` : "main program"));
        frame.vars.forEach(([name, value, fresh]) => {
          const v = make("span", `var${fresh ? " new" : ""}${value === "" ? " empty" : ""}`); v.append(make("b", "", name), make("span", "", value === "" ? "–" : value)); box.append(v);
        });
        return box;
      }));
      out.textContent = s ? s.out : ""; out.scrollTop = out.scrollHeight;
      count.textContent = at ? `step ${at} of ${steps.length}` : `${steps.length} steps`;
      back.disabled = at === 0; next.disabled = at === steps.length; slider.value = at;
    };
    const to = n => { at = Math.max(0, Math.min(steps.length, n)); draw(); };
    const back = button("Back", "btn", () => to(at - 1)), next = button("Next", "btn go", () => to(at + 1));
    slider.addEventListener("input", () => to(+slider.value));
    bar.append(back, next, slider, button("Restart", "btn", () => to(0)));
    draw();
  };

  // ------------------------------------------------------------ slider for an if statement
  const setupExplore = fig => {
    const runs = JSON.parse(fig.dataset.runs), input = $("input", fig), output = $("output", fig), out = $(".out pre", fig), lines = $$(".ln", fig);
    const first = lines[0];
    const draw = () => {
      const v = +input.value, r = runs.find(r => r.from <= v && v <= r.to), unit = fig.dataset.unit;
      output.textContent = `${v} ${unit}`; input.setAttribute("aria-valuetext", `${v} ${unit}`);
      first.innerHTML = colour(`${fig.dataset.var} = ${v}`) + "\n";
      lines.forEach(l => {
        const n = +l.dataset.l, blank = !l.textContent.trim();
        $(".verdict", l)?.remove();
        const answer = r.answers[n], ran = r.lines.includes(n);
        l.classList.toggle("ran", ran && answer === undefined && n > 1);
        l.classList.toggle("off", !ran && !blank && !/^\s*else:/.test(l.textContent));
        if (answer !== undefined) l.append(make("span", `verdict${answer ? " t" : ""}`, answer ? "True" : "False"));
        else if (/^\s*elif /.test(l.textContent)) l.append(make("span", "verdict", "not checked"));
      });
      out.textContent = r.out;
    };
    input.addEventListener("input", draw); draw();
  };

  // ------------------------------------------------------------ find the best line by hand
  const setupFit = fig => {
    const d = JSON.parse(fig.dataset.fit), unit = fig.dataset.unit, W = 620, H = 340, L = 66, B = 46, T = 14, R = 16;
    const inputs = $$("input", fig), value = name => +inputs.find(i => i.dataset.p === name).value;
    const top = Math.ceil(Math.max(...d.y) * 1.15 / 100) * 100, right = Math.max(...d.x) * 1.06;
    const X = v => L + (v + right * .03) / (right * 1.03) * (W - L - R), Y = v => H - B - v / top * (H - B - T);
    const step = top > 500 ? 200 : 100, ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(`<path d="M${L} ${Y(v)} H${W - R}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${v}</text>`);
    for (let v = 0; v <= right; v++) ticks.push(`<text x="${X(v)}" y="${H - B + 20}" text-anchor="middle">${v}</text>`);
    const draw = () => {
      const a = value("intercept"), b = value("slope"), at = v => a + b * v;
      const sum = d.x.reduce((s, x, i) => s + (d.y[i] - at(x)) ** 2, 0), ratio = sum / d.best;
      const lines = d.x.map((x, i) => `<path d="M${X(x)} ${Y(d.y[i])} V${Y(at(x))}" stroke="var(--cho)" stroke-width="3"/>`).join("");
      const points = d.x.map((x, i) => `<circle cx="${X(x)}" cy="${Y(d.y[i])}" r="6.5" fill="var(--rep)" stroke="var(--paper)" stroke-width="2"/>`).join("");
      $(".fit-plot", fig).innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points with a line that you can move"><clipPath id="fit-clip"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - B - T}"/></clipPath>${ticks.join("")}
        <g clip-path="url(#fit-clip)">${lines}<path d="M${X(0)} ${Y(at(0))} L${X(right)} ${Y(at(right))}" stroke="var(--ink)" stroke-width="2.6"/></g>${points}
        <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${esc(d.xlabel)}</text><text transform="translate(16 ${(H - B + T) / 2}) rotate(-90)" text-anchor="middle">${esc(d.ylabel)}</text></svg>`;
      inputs.forEach(i => { i.nextElementSibling.textContent = `${i.value} ${unit}`; });
      const advice = ratio < 1.05 ? `That is the best you can get. The smallest possible sum is ${Math.round(d.best).toLocaleString("en")}.`
        : ratio < 2 ? "Very close. Can you find the last bit?" : "Move one slider until the sum stops falling. Then the other one. Repeat.";
      $(".fit-sum", fig).innerHTML = `Sum of squares: <b>${Math.round(sum).toLocaleString("en")}</b>. ${advice}`;
    };
    inputs.forEach(i => i.addEventListener("input", draw)); draw();
  };

  // ------------------------------------------------------------ quiz
  const setupQuiz = quiz => $$("button", quiz).forEach(b => b.addEventListener("click", () => {
    const ok = b.dataset.right === "1";
    b.classList.add(ok ? "right" : "wrong"); b.nextElementSibling.hidden = false;
    $(".sr", quiz).textContent = (ok ? "Correct. " : "Not correct. ") + b.nextElementSibling.textContent;
  }));

  // ------------------------------------------------------------ put the lines in order
  const setupParsons = box => {
    const data = JSON.parse(box.dataset.answer), list = $("ol", box), result = $(".result", box);
    const items = () => $$("li", list), depth = li => +(li.dataset.d || 0);
    const clear = () => items().forEach(li => li.classList.remove("ok", "no"));
    const indent = (li, n) => { li.dataset.d = Math.max(0, Math.min(4, n)); $("code", li).style.paddingLeft = `${li.dataset.d * 4}ch`; clear(); };
    let dragged = null;
    items().forEach(li => {
      const mini = (text, label, fn) => { const b = button(text, "mini", () => { fn(); b.focus(); }); b.setAttribute("aria-label", label); return b; };
      li.append(
        mini("⇤", "Less indentation", () => indent(li, depth(li) - 1)), mini("⇥", "More indentation", () => indent(li, depth(li) + 1)),
        mini("↑", "Move up", () => { li.previousElementSibling?.before(li); clear(); }), mini("↓", "Move down", () => { li.nextElementSibling?.after(li); clear(); }));
      li.addEventListener("dragstart", () => { dragged = li; li.classList.add("drag"); });
      li.addEventListener("dragend", () => { dragged = null; li.classList.remove("drag"); clear(); });
      li.addEventListener("dragover", e => {
        e.preventDefault(); if (!dragged || dragged === li) return;
        const r = li.getBoundingClientRect(); e.clientY < r.top + r.height / 2 ? li.before(dragged) : li.after(dragged);
      });
    });
    const tail = make("div", "tail"), message = make("span", "status");
    tail.append(button("Check", "btn go", () => {
      let good = 0;
      items().forEach((li, i) => {
        const n = +li.dataset.i, place = n === i || (data.free.includes(n) && data.free.includes(i)), ok = place && depth(li) === data.indent[n];
        li.classList.toggle("ok", ok); li.classList.toggle("no", !ok); good += ok;
      });
      const all = good === items().length;
      message.textContent = all ? `✓ ${data.done}` : `${good} of ${items().length} lines are right. Look at the order and at the indentation.`;
      result.textContent = message.textContent;
    }), message);
    box.append(tail);
  };

  // ------------------------------------------------------------ commands for the Prompt or the Terminal
  const setupCommand = box => {
    const copy = button("Copy", "btn", async () => { await navigator.clipboard?.writeText($("pre", box).textContent.trim()); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1500); });
    box.append(copy);
  };

  const start = () => {
    $$(".cell[data-run]").forEach(setupCell); $$(".trace").forEach(setupTrace); $$(".explore").forEach(setupExplore);
    $$(".fitline").forEach(setupFit); $$(".quiz").forEach(setupQuiz); $$(".parsons").forEach(setupParsons); $$(".command").forEach(setupCommand);
  };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();

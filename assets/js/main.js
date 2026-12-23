"use strict";
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const svg = (tag, attributes = {}, ...children) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
    node.append(...children);
    return node;
  };
  const icon = (id) => svg("svg", { "aria-hidden": "true" }, svg("use", { href: `#i-${id}` }));

  const config = window.PROJECT_CONFIG || {};
  const results = (window.PROJECT_DATA || {}).results || [];
  const traces = window.PROJECT_TRACES || {};
  const phases = ["Approach", "Enter", "Push", "Withdraw", "Return"];
  const colors = phases.map((_, k) => `var(--p${k})`);
  const compact = window.matchMedia("(max-width: 760px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const startsStill = () => reducedMotion.matches || Boolean(navigator.connection && navigator.connection.saveData);

  /* Links from site-config.js ---------------------------------------------- */
  if (config.arxivUrl) $("[data-link=arxiv]").href = config.arxivUrl;
  if (config.codeUrl) {
    const soon = $("[data-link=code]");
    const link = el("a", { className: "btn", href: config.codeUrl, target: "_blank", rel: "noopener noreferrer" }, $("svg", soon), "Code");
    soon.replaceWith(link);
  }

  /* Clips: play while on screen, stop when the visitor says so -------------- */
  const icons = {
    pause: { d: "M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z" },
    play: { d: "M8.5 5.2v13.6L19.5 12z" },
    expand: { d: "M14.5 4.5h5v5M19 5l-5.500 5.500M9.500 19.500h-5v-5M5 19l5.500-5.500", class: "icon-line" }
  };
  const clips = [];
  let playerOpen = false;

  function control(name, label, action) {
    const path = svg("path", icons[name]);
    const button = el("button", { type: "button", onclick: action }, svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, path));
    button.setAttribute("aria-label", label);
    button.change = (next, text) => { path.setAttribute("d", icons[next].d); button.setAttribute("aria-label", text); };
    return button;
  }
  function load(video) {
    if (!video.src && video.dataset.src) { video.preload = "auto"; video.src = video.dataset.src; }
  }
  function sync(clip) {
    if (clip.visible && !clip.stopped && !clip.held && !playerOpen) {
      load(clip.video);
      clip.video.play().catch((error) => { if (error.name === "NotAllowedError") { clip.stopped = true; clip.paintButton(); } });
    } else clip.video.pause();
  }
  const watchClips = new IntersectionObserver((entries) => entries.forEach((entry) => {
    const clip = clips.find((item) => item.screen === entry.target);
    clip.visible = entry.isIntersecting;
    sync(clip);
  }), { rootMargin: "80px 0px" });

  function addClip(host) {
    const screen = $(".screen", host);
    const video = $("video", screen);
    const clip = { screen, video, visible: false, held: false, stopped: startsStill() };

    const toggle = control("pause", "Pause", () => { clip.stopped = !clip.stopped; clip.paintButton(); sync(clip); });
    clip.paintButton = () => {
      toggle.change(clip.stopped ? "play" : "pause", clip.stopped ? "Play" : "Pause");
      screen.classList.toggle("is-stopped", clip.stopped);
    };
    const expand = control("expand", "Open the full clip", () => openPlayer(host.dataset.clip));
    screen.append(el("div", { className: "controls" }, toggle, expand));
    clip.paintButton();

    // On small screens the wrist view moves into a corner of the external view.
    const inset = el("canvas", { className: "inset", width: 447, height: 375 });
    inset.setAttribute("aria-hidden", "true");
    const pen = inset.getContext("2d");
    const copy = (source) => pen.drawImage(source, 716, 0, 596, 500, 0, 0, 447, 375);
    const still = new Image();
    still.onload = () => { if (video.readyState < 2) copy(still); };
    still.src = video.poster;
    clip.drawInset = () => { if (compact.matches && video.readyState > 1) copy(video); };
    const follow = () => {
      clip.drawInset();
      if (video.paused) return;
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(follow);
      else requestAnimationFrame(follow);
    };
    video.addEventListener("play", follow);
    video.addEventListener("seeked", clip.drawInset);
    screen.append(inset);

    clips.push(clip);
    watchClips.observe(screen);
    return clip;
  }

  /* Shapes shared by the live stages and the method sketches ---------------- */
  // Stacked weights: each phase is painted over the one before it, down to the
  // bottom edge, so no hairline shows between neighbours.
  function ribbon(steps) {
    const n = steps.length;
    const edges = steps.map((weights) => {
      const sum = weights.reduce((a, b) => a + b, 0);
      let height = 0;
      return weights.map((weight) => { const edge = height; height += weight / sum; return edge * 100; });
    });
    const shapes = phases.map((_, k) => {
      const points = edges.map((edge, i) => `${i + 0.5} ${edge[k].toFixed(2)}`);
      return svg("path", { d: `M0 ${edges[0][k].toFixed(2)}L${points.join("L")}L${n} ${edges[n - 1][k].toFixed(2)}V100H0z`, style: `fill:${colors[k]}` });
    });
    return svg("svg", { viewBox: `0 0 ${n} 100`, preserveAspectRatio: "none", "aria-hidden": "true" }, ...shapes);
  }
  const leader = (weights) => weights.indexOf(Math.max(...weights));

  /* Live stage: one rollout, its router signal, one shared time axis --------- */
  const ENTROPY_TOP = 900;

  function weightLane(trace) {
    const steps = trace.entropy.map((_, i) => trace.weights.map((series) => series[i]));
    const n = steps.length;
    const lane = el("div", { className: "lane lane-band lane-weights" }, el("div", { className: "future" }, ribbon(steps)), el("div", { className: "past" }, ribbon(steps)));
    phases.forEach((name, k) => {
      const held = steps.flatMap((weights, i) => leader(weights) === k ? [i] : []);
      const label = el("span", { className: "phase", textContent: name });
      label.style.left = `${(held[0] + held[held.length - 1] + 1) / 2 / n * 100}%`;
      lane.append(label);
    });
    return { lane, title: "Router", read: (i) => { const k = leader(steps[i]); return `${phases[k]} ${Math.round(steps[i][k] / 10)}%`; } };
  }

  function gateLane(trace) {
    const n = trace.entropy.length;
    const [from, to] = trace.handoff;
    const parts = [[0, from, "go", "Continue"], [from, to, "settle", ""], [to, trace.request, "go", ""], [trace.request, n, "ask", "Ask for help"]];
    const draw = (name) => el("div", { className: name }, ...parts.map(([start, end, kind, text]) => {
      const part = el("span", { className: `decision is-${kind}` }, ...(kind === "ask" ? [icon("person")] : []), text);
      part.style.left = `${start / n * 100}%`;
      part.style.width = `${(end - start) / n * 100}%`;
      return part;
    }));
    const read = (i) => i >= trace.request ? "Ask for help" : i >= from && i < to ? "Let it settle" : "Continue";
    return { lane: el("div", { className: "lane lane-band" }, draw("future"), draw("past")), title: "Gate", read };
  }

  function entropyLane(trace) {
    const n = trace.entropy.length;
    const y = (value) => (100 - value / ENTROPY_TOP * 100).toFixed(2);
    const line = trace.entropy.map((value, i) => `${i + 0.5} ${y(value)}`).join("L");
    const limit = y(trace.threshold);
    const area = `M0.5 ${limit}L${line}L${n - 0.5} ${limit}z`;
    const draw = (name) => {
      const id = `over-${trace.threshold}-${name}`;
      const cut = svg("clipPath", { id }, svg("rect", { x: 0, y: 0, width: trace.request || n, height: limit }));
      const root = svg("svg", { viewBox: `0 0 ${n} 100`, preserveAspectRatio: "none", "aria-hidden": "true" }, cut, svg("path", { d: area, class: "excess", "clip-path": `url(#${id})` }));
      if (trace.request) {
        const late = svg("clipPath", { id: `${id}-ask` }, svg("rect", { x: trace.request, y: 0, width: n - trace.request, height: limit }));
        root.append(late, svg("path", { d: area, class: "excess is-ask", "clip-path": `url(#${id}-ask)` }));
      }
      root.append(svg("path", { d: `M${line}`, class: "trace" }));
      return el("div", { className: name }, root);
    };
    const threshold = el("div", { className: "limit" }, el("span", { textContent: `Threshold ${(trace.threshold / 1000).toFixed(2)}` }));
    threshold.style.top = `${limit}%`;
    const lane = el("div", { className: "lane lane-line" }, threshold, draw("future"), draw("past"), el("i", { className: "dot" }));
    if (trace.handoff) {
      const note = el("span", { className: "mark-text", textContent: "Handoff" });
      const peak = Math.max(...trace.entropy.slice(...trace.handoff));
      note.style.cssText = `left:${(trace.handoff[0] + trace.handoff[1]) / 2 / n * 100}%;bottom:calc(${peak / ENTROPY_TOP * 100}% + 8px);transform:translateX(-50%)`;
      lane.append(note);
    }
    return { lane, title: trace.handoff ? "Entropy, averaged" : "Entropy", read: (i) => (trace.entropy[i] / 1000).toFixed(2) };
  }

  function addStage(figure) {
    const trace = traces[figure.dataset.trace];
    const clip = addClip(figure);
    if (!trace) return;
    const { video, screen } = clip;
    const plot = $(".plot", figure);
    const n = trace.entropy.length;
    const length = n * trace.step;

    const lanes = [trace.weights ? weightLane(trace) : gateLane(trace), entropyLane(trace)];
    const outputs = lanes.map(({ lane, title }) => {
      const value = el("b");
      const name = el("div", { className: "readout" }, el("span", { textContent: title }), value);
      name.setAttribute("aria-hidden", "true");
      plot.append(name, lane);
      return value;
    });
    const ticks = el("div", { className: "ticks" });
    for (let second = 0; second < length; second += 5) {
      const tick = el("span", { textContent: `${second} s` });
      tick.style.left = `${second / length * 100}%`;
      ticks.append(tick);
    }
    const range = el("input", { type: "range", min: 0, max: n - 1, step: 1, value: 0 });
    range.setAttribute("aria-label", "Move through the rollout");
    plot.append(ticks, el("div", { className: "scrub" }, range));
    if (trace.request) screen.append(el("span", { className: "chip" }, icon("person"), "Asks for help"));

    let still = Number(figure.dataset.still) || 0;      // the moment on the poster, until the video moves
    ["play", "seeking"].forEach((type) => video.addEventListener(type, () => { still = null; }, { once: true }));
    let goal = null;      // where the visitor is dragging to
    let step = -1;
    let frame = 0;
    const paint = () => {
      const time = Math.min(length, goal ?? still ?? video.currentTime);
      const at = time / trace.step;
      const i = Math.min(n - 1, Math.floor(at + 0.001));
      const left = Math.min(n - 1, Math.max(0, at - 0.5));
      const a = Math.floor(left);
      const entropy = trace.entropy[a] + (trace.entropy[Math.min(n - 1, a + 1)] - trace.entropy[a]) * (left - a);
      figure.style.setProperty("--p", (time / length).toFixed(5));
      figure.style.setProperty("--h", (entropy / ENTROPY_TOP).toFixed(4));
      if (i === step) return;
      step = i;
      lanes.forEach(({ read }, k) => { outputs[k].textContent = read(i); });
      if (goal === null) range.value = i;
      if (trace.request) figure.classList.toggle("is-asking", i >= trace.request);
    };
    const run = () => { paint(); frame = video.paused ? 0 : requestAnimationFrame(run); };
    video.addEventListener("play", () => { cancelAnimationFrame(frame); run(); });
    ["pause", "loadeddata"].forEach((type) => video.addEventListener(type, paint));

    // Seek once per finished seek, so dragging never piles up requests.
    const chase = () => { if (goal !== null && !video.seeking && Math.abs(video.currentTime - goal) > 0.02) video.currentTime = goal; };
    video.addEventListener("seeked", () => { chase(); paint(); });
    video.addEventListener("loadedmetadata", chase);
    const describe = () => range.setAttribute("aria-valuetext", `${(range.value * trace.step).toFixed(1)} seconds, ${lanes[0].read(+range.value)}, entropy ${lanes[1].read(+range.value)}`);
    const move = () => { goal = (+range.value + 0.5) * trace.step; load(video); describe(); paint(); if (video.readyState) chase(); };
    const release = () => { goal = null; clip.held = false; sync(clip); };
    range.addEventListener("pointerdown", () => { clip.held = true; sync(clip); });
    range.addEventListener("input", move);
    range.addEventListener("change", () => { if (video.seeking || !video.readyState) video.addEventListener("seeked", release, { once: true }); else release(); });
    range.addEventListener("pointercancel", release);
    range.addEventListener("pointerup", () => { if (goal === null) release(); });
    range.addEventListener("keydown", (event) => {
      const jump = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -20, PageUp: 20 }[event.key];
      if (!jump) return;
      event.preventDefault();
      range.value = +range.value + jump;
      range.dispatchEvent(new Event("input"));
      range.dispatchEvent(new Event("change"));
    });
    range.addEventListener("focus", describe);
    video.addEventListener("pause", describe);
    paint();
    describe();
  }

  $$(".stage").forEach(addStage);
  $$(".clip").forEach((card) => addClip(card).video.addEventListener("click", () => openPlayer(card.dataset.clip)));

  /* Method sketches --------------------------------------------------------- */
  const rise = (t, at, width = 0.016) => 1 / (1 + Math.exp((at - t) / width));
  const wave = (t, amount) => amount * Math.sin(t * 34) * Math.sin(t * 13 + 1);
  const share = (parts) => phases.map((_, k) => 0.025 + (parts[k] || 0));
  const sketches = {
    stays: { ask: 0.52, at: (t) => { const s = rise(t, 0.4) * (0.5 + wave(t, 0.05)); return share({ 0: 1 - s, 4: s }); } },
    stalls: { ask: 0.69, wait: [0.31, 0.69], at: (t) => { const s = rise(t, 0.31, 0.02) * (0.46 + wave(t, 0.05)); return share({ 1: 1 - s, 2: s }); } },
    back: { ask: 0.77, at: (t) => { const a = rise(t, 0.2), b = rise(t, 0.46), c = rise(t, 0.71); return share({ 0: 1 - a, 1: a * (1 - b) + c * 0.85, 2: b * (1 - c * 0.85) }); } }
  };
  $$(".sketch").forEach((box) => {
    const { ask, wait, at } = sketches[box.dataset.sketch];
    const steps = Array.from({ length: 160 }, (_, i) => at((i + 0.5) / 160));
    const band = (name) => el("div", { className: name }, ribbon(steps));
    const before = band("before");
    before.style.clipPath = `inset(0 ${100 - ask * 100}% 0 0)`;
    const pin = el("i", { className: "pin" }, icon("person"));
    pin.style.left = `${ask * 100}%`;
    box.setAttribute("aria-hidden", "true");
    box.append(el("div", { className: "sketch-band" }, band("after"), before), pin);
    if (wait) {
      const span = el("div", { className: "span" }, el("i", { textContent: "1.5 s" }));
      span.style.left = `${wait[0] * 100}%`;
      span.style.right = `calc(${100 - wait[1] * 100}% + 1px)`;
      box.append(span);
    }
  });

  /* Results: chart and table ------------------------------------------------ */
  const labels = {
    "BC-only": "Behavior cloning only",
    "ExtraDemo-BC": "Extra demonstrations",
    "Human-trigger DAgger": "Human-trigger DAgger",
    "Phase-matched Random": "Phase-matched random",
    "Phase-unaware filtered-H": "Entropy alone, phase-unaware",
    "ACT-Temporal-Disagreement": "ACT temporal disagreement",
    "Ensemble-Disagreement": "Ensemble disagreement"
  };
  const isOurs = (row) => row.method === "MoE-DAgger";
  const mean = (row) => (row.success_percent[0] + row.success_percent[1]) / 2;
  const across = (value) => (value - 30) / 70 * 100;          // the axis runs from 30% to 100%
  const chart = $("#chart");
  const tip = el("div", { className: "tip" });
  tip.setAttribute("aria-hidden", "true");
  document.body.append(tip);

  [...results].sort((a, b) => mean(b) - mean(a)).forEach((row) => {
    const name = el("th", { scope: "row", textContent: labels[row.method] || row.method });
    const line = el("tr", { className: isOurs(row) ? "is-ours" : "" }, name);
    ["Green", "Red"].forEach((task, k) => {
      const [low, high] = row.success_CI[k];
      const value = row.success_percent[k];
      const ci = el("i", { className: "ci" });
      ci.style.left = `${across(low)}%`;
      ci.style.width = `${across(high) - across(low)}%`;
      const point = el("i", { className: "pt" });
      point.style.left = `${across(value)}%`;
      const cube = icon("cube");
      cube.setAttribute("class", `cube is-${task.toLowerCase()}`);
      const cell = el("div", { className: "cell" }, cube, el("span", { className: "axis" }, ci, point), el("b", { textContent: `${value}%` }));
      cell.addEventListener("pointerenter", () => {
        const spent = row.human_seconds[k] ? `${row.human_seconds[k]} s of human control` : "No added human control";
        tip.replaceChildren(el("b", { textContent: `${value}% on ${task}` }), `95% interval ${low} to ${high}%`, el("br"), `${row.collision_percent[k]}% collisions`, el("br"), spent);
        const target = point.getBoundingClientRect();
        const box = tip.getBoundingClientRect();
        const x = Math.min(window.innerWidth - box.width - 12, Math.max(12, target.left + target.width / 2 - box.width / 2));
        const y = target.top - box.height - 10 < 70 ? target.bottom + 10 : target.top - box.height - 10;
        tip.style.transform = `translate(${x}px,${y}px)`;
        tip.classList.add("is-on");
      });
      cell.addEventListener("pointerleave", () => tip.classList.remove("is-on"));
      line.append(el("td", {}, cell));
    });
    $("tbody", chart).append(line);
  });
  window.addEventListener("scroll", () => tip.classList.remove("is-on"), { passive: true });
  const scale = () => el("span", { className: "scale" }, ...[40, 60, 80, 100].map((value) => {
    const mark = el("i", { textContent: value === 100 ? "100%" : value });
    mark.style.left = `${across(value)}%`;
    return mark;
  }));
  const foot = el("tfoot", {}, el("tr", {}, el("td"), el("td", {}, scale()), el("td", {}, scale())));
  foot.setAttribute("aria-hidden", "true");
  chart.append(foot);

  // Same columns and rounding as Table II; ties for the best rate all stay bold.
  const columns = [
    { key: "success_percent", digits: 1, best: Math.max },
    { key: "sequence_percent", digits: 1, best: Math.max },
    { key: "collision_percent", digits: 1, best: Math.min },
    { key: "margin_cm", digits: 2 },
    { key: "human_seconds", digits: 2 }
  ];
  results.forEach((row) => {
    const line = el("tr", { className: isOurs(row) ? "is-ours" : "" }, el("th", { scope: "row", textContent: row.method }));
    columns.forEach(({ key, digits, best }) => {
      const cell = el("td");
      row[key].forEach((value, k) => {
        const text = value.toFixed(digits).replace("-", "−");
        const top = best && value === best(...results.map((other) => other[key][k]));
        if (k) cell.append(" / ");
        cell.append(top ? el("strong", { textContent: text }) : text);
      });
      line.append(cell);
    });
    $("#results-table tbody").append(line);
  });

  /* Supplementary film: a poster and one button until it starts -------------- */
  const film = $(".film video");
  const start = el("button", { type: "button", className: "film-play" }, svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", icons.play)), "Play video", el("span", { textContent: "2:41" }));
  film.controls = false;
  film.after(start);
  start.addEventListener("click", () => {
    start.remove();
    film.controls = true;
    film.classList.add("is-on");
    film.play().catch(() => {});
    film.focus();
  });

  /* Player: the source clip with every signal, and its files ----------------- */
  const player = $("#player");
  const playerVideo = $("video", player);
  const media = {
    routing: { title: "Green rollout with every router signal", text: "Both cameras, the five phase probabilities and the entropy of the same successful rollout.", src: "clips/router-probabilities", mp4: "2.5 MB", gif: "router-probabilities", gifSize: "31.8 MB" },
    complete: { title: "The full rule on a Red collision", text: "Both cameras, causal entropy, the handoff window and the request. Played at 1.5× speed.", src: "clips/complete-rule", mp4: "2.2 MB", gif: "complete-rule", gifSize: "18.4 MB" },
    red: { title: "The Red task", text: "One rollout on the upper shelf, in real time.", src: "scenes/red-rollout", ratio: 2.624, mp4: "1.4 MB", gif: "tasks-red", gifSize: "30.9 MB" },
    retry: { title: "A second push, two rollouts", text: "Each row is one Red rollout. The first push does not move the cube far enough, so the robot returns for another.", src: "clips/red-second-push", ratio: 1.296, mp4: "3.3 MB", gif: "red-second-push", gifSize: "52.4 MB" },
    causal: { title: "No contact, with the gate’s signals", text: "The router stays split between Enter and Push, and the averaged entropy stays high. Played at half speed.", src: "clips/causal-entropy", mp4: "0.8 MB", gif: "causal-entropy", gifSize: "5.4 MB" },
    entropy: { title: "A partial push, with every router signal", text: "The cube stops short. During withdrawal the router gives weight to Approach, an earlier phase. Played at half speed.", src: "clips/high-entropy", mp4: "0.8 MB", gif: "high-entropy", gifSize: "11.4 MB" },
    without: { title: "Without room to settle", text: "A successful Green rollout replayed with the handoff rule switched off. The markers show where the gate would have asked for no reason. This illustrates the mechanism and is separate from the retraining experiment.", src: "clips/without-veto", mp4: "3.0 MB", gif: "without-veto", gifSize: "31.9 MB" }
  };
  $$("[data-clip]").forEach((host) => $(".controls button:last-child", host).setAttribute("aria-label", `Open the full clip: ${media[host.dataset.clip].title}`));

  function openPlayer(key) {
    const item = media[key];
    const source = `assets/videos/${item.src}.mp4`;
    $("#player-title").textContent = item.title;
    $(".player-foot p", player).textContent = item.text;
    $(".player-files", player).replaceChildren(
      el("a", { href: source, download: "", textContent: `MP4, ${item.mp4}` }),
      el("a", { href: `assets/gifs/${item.gif}.gif`, download: "", textContent: `GIF, ${item.gifSize}` })
    );
    playerVideo.setAttribute("aria-label", item.title);
    player.style.setProperty("--ratio", item.ratio || 1.778);
    playerVideo.src = source;
    playerOpen = true;
    clips.forEach(sync);
    player.showModal();
    if (!startsStill()) playerVideo.play().catch(() => {});
  }
  player.addEventListener("close", () => {
    playerVideo.pause();
    playerVideo.removeAttribute("src");
    playerVideo.load();
    playerOpen = false;
    clips.forEach(sync);
  });
  player.addEventListener("click", (event) => { if (event.target === player) player.close(); });
  $(".player-close", player).addEventListener("click", () => player.close());
  $$("[data-open]").forEach((button) => button.addEventListener("click", () => openPlayer(button.dataset.open)));

  /* Copy BibTeX ------------------------------------------------------------- */
  const copyButton = $("#copy-bib");
  copyButton.addEventListener("click", async () => {
    const code = $("#bibtex");
    let done = true;
    try {
      await navigator.clipboard.writeText(code.textContent);
    } catch {
      window.getSelection().selectAllChildren(code);
      done = document.execCommand("copy");
    }
    copyButton.textContent = done ? "Copied" : "Press Ctrl+C";
    $("#live").textContent = done ? "BibTeX copied" : "BibTeX selected. Press Ctrl+C to copy.";
    setTimeout(() => { copyButton.textContent = "Copy"; $("#live").textContent = ""; }, 2000);
  });

  /* Navigation and quiet entrances ------------------------------------------ */
  const nav = $(".nav");
  const stick = () => nav.classList.toggle("is-stuck", window.scrollY > 8);
  window.addEventListener("scroll", stick, { passive: true });
  stick();
  const links = new Map($$("nav a", nav).map((link) => [$(link.hash), link]));
  const watchSections = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
    if (isIntersecting) links.get(target).setAttribute("aria-current", "true");
    else links.get(target).removeAttribute("aria-current");
  }), { rootMargin: "-45% 0px -54% 0px" });
  links.forEach((_, section) => watchSections.observe(section));

  const watchEntrances = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add("is-in");
    watchEntrances.unobserve(entry.target);
  }), { rootMargin: "0px 0px -8% 0px" });
  $$(".reveal").forEach((node) => watchEntrances.observe(node));
  document.documentElement.classList.add("js", "ready");
})();

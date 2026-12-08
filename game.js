"use strict";

const $ = id => document.getElementById(id);
const desk = $("desk");
const viewport = $("drawing-viewport");
const drawing = new DrawingPage($("drawing"));
const MAX_PAGE_ZOOM = 3;
const pageView = { zoom: 1, x: 0, y: 0 };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const palette = [
  ["Red", "#f04450", "#ac183f"],
  ["Orange", "#ff8c34", "#c25917"],
  ["Yellow", "#ffd936", "#cc9718"],
  ["Green", "#83ce40", "#499220"],
  ["Blue", "#36a8f3", "#2076c3"],
  ["Purple", "#a464e9", "#6637af"],
  ["Pink", "#f36bbc", "#c22d85"],
];
const doodles = [
  "heart-doodle.png",
  "doodle-sun-sketch-illustration-hand-drawn-cute-orange-sunshine-scribble-doodle.png",
  "crayon-chalk-flower-drawing.png",
].map(file => `ui_assets/home-peek-book-cover-graphic/${file}`);
doodles.forEach(src => { const image = new Image(); image.src = src; });

function readSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`coloring-book/${key}`)) ?? fallback; }
  catch { return fallback; }
}

function writeSetting(key, value) {
  try { localStorage.setItem(`coloring-book/${key}`, JSON.stringify(value)); }
  catch { /* The current session still works when storage is unavailable. */ }
}

class ArtShelf {
  constructor() {
    this.memory = new Map();
    this.ready = new Promise(resolve => {
      try {
        const request = indexedDB.open("coloring-book", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("drawings", { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = request.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  async read(id) {
    if (this.memory.has(id)) return this.memory.get(id);
    const db = await this.ready;
    if (!db) return null;
    return new Promise(resolve => {
      const request = db.transaction("drawings").objectStore("drawings").get(id);
      request.onsuccess = () => resolve(this.memory.has(id) ? this.memory.get(id) : request.result);
      request.onerror = () => resolve(null);
    });
  }

  async list() {
    const db = await this.ready;
    const records = db ? await new Promise(resolve => {
      const request = db.transaction("drawings").objectStore("drawings").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve([]);
    }) : [];
    const merged = new Map(records.map(record => [record.id, record]));
    for (const [id, record] of this.memory) {
      if (record) merged.set(id, record);
      else merged.delete(id);
    }
    return [...merged.values()].filter(record => record.visible !== false).sort((a, b) => b.updated - a.updated);
  }

  put(id, record) {
    this.memory.set(id, record);
    this.ready.then(db => {
      if (!db) return;
      const transaction = db.transaction("drawings", "readwrite");
      const store = transaction.objectStore("drawings");
      if (record) store.put(record);
      else store.delete(id);
      transaction.oncomplete = () => {
        if (this.memory.get(id) === record) this.memory.delete(id);
      };
    });
  }
}

class GameSound {
  constructor() {
    this.music = $("music");
    this.finished = $("finished-sound");
    this.enabled = readSetting("sound", true);
    this.music.volume = .24;
    this.finished.volume = .55;
    this.lastStroke = 0;
    this.unlocked = false;
    this.sync();
  }

  unlock() {
    if (this.unlocked && !this.music.paused) return;
    this.unlocked = true;
    this.sync();
  }

  sync() {
    $("sound").setAttribute("aria-pressed", this.enabled);
    $("sound").firstElementChild.src = `ui_assets/cta/sound-${this.enabled ? "on" : "off"}.png`;
    if (this.enabled && this.unlocked && !document.hidden) {
      if (this.music.paused) this.music.play().catch(() => {});
    } else {
      this.music.pause();
      this.finished.pause();
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    this.unlocked = true;
    writeSetting("sound", this.enabled);
    this.sync();
    if (this.enabled) this.play("tap");
  }

  play(effect) {
    if (!this.enabled || document.hidden) return;
    if (effect === "complete") {
      this.finished.currentTime = 0;
      this.finished.play().catch(() => {});
      return;
    }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    this.context ||= new Audio();
    if (this.context.state === "suspended") this.context.resume().catch(() => {});
    const ctx = this.context;
    const now = ctx.currentTime;

    if (["crayon", "paint-brush", "eraser", "flip"].includes(effect)) {
      const flip = effect === "flip";
      if (!flip && performance.now() - this.lastStroke < 100) return;
      this.lastStroke = performance.now();
      const noise = ctx.createBufferSource();
      const duration = flip ? .23 : .085;
      if (!this.noise) {
        this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .3), ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      noise.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(effect === "crayon" ? 1900 : effect === "eraser" ? 410 : 620, now);
      filter.frequency.exponentialRampToValueAtTime(flip ? 1450 : 390, now + duration);
      const level = ctx.createGain();
      level.gain.setValueAtTime(.001, now);
      level.gain.linearRampToValueAtTime(flip ? .12 : .055, now + .027);
      level.gain.exponentialRampToValueAtTime(.001, now + duration);
      noise.connect(filter).connect(level).connect(ctx.destination);
      noise.start();
      noise.stop(now + duration);
      return;
    }

    const notes = {
      tap: [[490, 670, 0, .09]],
      play: [[480, 620, 0, .14], [660, 880, .075, .14]],
      bucket: [[220, 470, 0, .13], [440, 320, .055, .15]],
      giggle: [[540, 820, 0, .12], [730, 1020, .105, .105], [610, 850, .198, .105]],
    };
    for (const [from, to, delay, duration] of notes[effect] || []) {
      const start = now + delay;
      const tone = ctx.createOscillator();
      const level = ctx.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(from, start);
      tone.frequency.exponentialRampToValueAtTime(to, start + duration * .7);
      level.gain.setValueAtTime(.001, start);
      level.gain.linearRampToValueAtTime(.06, start + .018);
      level.gain.exponentialRampToValueAtTime(.001, start + duration);
      tone.connect(level).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + duration);
    }
  }
}

const shelf = new ArtShelf();
const sound = new GameSound();
const catalog = fetch("assets/index.json")
  .then(response => {
    if (!response.ok) throw new Error("Coloring catalog unavailable");
    return response.json();
  })
  .then(index => {
    const groups = ["animals", "fantasy", "dinosaurs", "ocean", "bugs-insects", "flowers", "food", "vehicles",
      "space", "nature", "seasons", "holidays", "shapes", "music", "alphabet", "numbers", "everyday-objects"];
    const starters = [
      ["animals", "Cute Cartoon Puppy"], ["fantasy", "Rainbow Unicorn"], ["dinosaurs", "Baby Dinosaur"],
      ["animals", "Cute Cartoon Cat"], ["bugs-insects", "Ladybug"], ["vehicles", "Hot Air Balloon"],
      ["ocean", "Clownfish"], ["flowers", "Tulip"], ["space", "Rocket"],
      ["animals", "Cute Cartoon Elephant"], ["food", "Cupcake"], ["fantasy", "Cute Cartoon Dragon"],
    ].map(([category, title]) => index.categories[category].assets.find(asset => asset.title === title)).filter(Boolean);
    const used = new Set(starters.map(asset => asset.id));
    const lists = groups.map(group => index.categories[group].assets.filter(asset =>
      !used.has(asset.id) && !/detailed realistic|pig slaughter|skull and bones/i.test(asset.title)));
    const deck = [...starters];
    const longest = Math.max(...lists.map(list => list.length));
    for (let i = 0; i < longest; i++) {
      for (const list of lists) {
        const asset = list[i];
        if (!asset || used.has(asset.id)) continue;
        deck.push(asset);
        used.add(asset.id);
      }
    }
    return deck;
  });

// Defer reporting catalog errors until a child opens the book.
catalog.catch(() => {});

let screen = "home";
let current = null;
let position = 0;
let visit = 0;
let busy = false;
let hasCelebrated = false;
let advanceTimer = 0;
let tool = "crayon";
let color = palette[0][1];
const guide = new ColoringGuide({ desk, viewport, drawing, view: pageView, tool: () => tool, readSetting, writeSetting });
const sizeInput = $("brush-size");
let brushSize = Number(sizeInput.value);
let draft = null;
let galleryVisit = 0;
let doodleIndex = 0;
let lastDoodle = performance.now();
let turnAnimation;
const unavailable = new Set();
const prepared = new Map();

function getPage(asset) {
  if (prepared.has(asset.id)) {
    const ready = prepared.get(asset.id);
    prepared.delete(asset.id);
    prepared.set(asset.id, ready);
    return ready;
  }
  const promise = preparePage(asset.file).catch(error => {
    prepared.delete(asset.id);
    unavailable.add(asset.id);
    throw error;
  });
  prepared.set(asset.id, promise);
  if (prepared.size > 3) prepared.delete(prepared.keys().next().value);
  return promise;
}

function setScreen(name, focus) {
  if (screen === "studio" && name !== "studio") {
    clearPointerCapture();
    finishDraft();
    visit++;
    busy = false;
    cancelAdvance();
    clearTurn();
    guide.leave();
  }
  screen = name;
  desk.dataset.screen = name;
  for (const id of ["home", "studio", "gallery"]) $(id).inert = id !== name;
  if (focus) $(focus).focus({ preventScroll: true, focusVisible: false });
  if (name === "studio") guide.enter();
  if (name === "gallery") showGallery();
}

function updateControls() {
  const disabled = busy || !current;
  $("undo").disabled = disabled || !drawing.actions.length;
  $("previous").disabled = busy;
  $("next").disabled = busy;
}

function clearTurn() {
  turnAnimation?.cancel();
  turnAnimation = null;
  for (const id of ["page-turn", "turn-underlay"]) {
    const layer = $(id);
    layer.hidden = true;
    layer.replaceChildren();
  }
}

function snapshotPage() {
  const snapshot = makeCanvas();
  snapshot.getContext("2d").drawImage(drawing.canvas, 0, 0);
  snapshot.style.transform = drawing.canvas.style.transform;
  return snapshot;
}

function animateTurn(outgoing, backward) {
  const sheet = $("page-turn");
  if (backward) {
    const underlay = $("turn-underlay");
    underlay.replaceChildren(outgoing);
    underlay.hidden = false;
  }
  sheet.replaceChildren(backward ? snapshotPage() : outgoing);
  sheet.hidden = false;
  const animation = sheet.animate([
    { transform: "perspective(950px) rotateY(0deg)", opacity: 1 },
    { transform: "perspective(950px) rotateY(-72deg)", opacity: 1, offset: .68 },
    { transform: "perspective(950px) rotateY(-97deg)", opacity: 0 },
  ], { duration: 460, easing: "cubic-bezier(.38,.03,.24,1)", direction: backward ? "reverse" : "normal" });
  turnAnimation = animation;
  animation.onfinish = () => {
    if (turnAnimation === animation) clearTurn();
  };
}

async function openPage({ id, step = 0 } = {}) {
  clearPointerCapture();
  finishDraft();
  cancelAdvance();
  const token = ++visit;
  busy = true;
  updateControls();
  const loading = setTimeout(() => {
    if (token === visit) $("page-status").textContent = "Turning the page…";
  }, 250);
  try {
    const deck = await catalog;
    const byId = id ? deck.findIndex(asset => asset.id === id) : -1;
    let index = byId < 0 ? position + step : byId;
    const direction = step || 1;
    for (let attempt = 0; attempt < deck.length && token === visit; attempt++, index += direction) {
      const nextPosition = (index % deck.length + deck.length) % deck.length;
      const asset = deck[nextPosition];
      if (unavailable.has(asset.id)) continue;
      const [page, saved] = await Promise.all([getPage(asset).catch(() => null), shelf.read(asset.id)]);
      if (token !== visit) return;
      if (!page) continue;
      clearTurn();
      const outgoing = step && current && !reduceMotion.matches ? snapshotPage() : null;
      position = nextPosition;
      current = asset;
      drawing.open(page, saved?.actions);
      setPageView(1, 0, 0);
      if (outgoing) animateTurn(outgoing, step < 0);
      hasCelebrated = saved?.celebrated || false;
      guide.pageOpened(asset, step, !readSetting("page", null));
      writeSetting("page", asset.id);
      $("drawing").setAttribute("aria-label", `Coloring picture: ${asset.title}`);
      $("announcement").textContent = asset.title;
      $("page-status").textContent = "";
      updateSizeControl();
      if (step) sound.play("flip");
      const upcoming = deck[(position + 1) % deck.length];
      if (!unavailable.has(upcoming.id)) setTimeout(() => {
        if (visit === token && screen === "studio") getPage(upcoming).catch(() => {});
      }, 320);
      return;
    }
    if (token === visit) $("page-status").textContent = "Try turning another page.";
  } catch {
    if (token === visit) $("page-status").textContent = location.protocol === "file:" ?
      "Open this book through a local web server." : "The book couldn’t open. Try again.";
  } finally {
    clearTimeout(loading);
    if (token === visit) {
      busy = false;
      updateControls();
    }
  }
}

function openStudio(id = readSetting("page", null)) {
  sound.play("play");
  setScreen("studio", "studio-home");
  openPage({ id });
}

function savePage() {
  if (!current) return;
  const visible = drawing.hasPaint();
  const record = drawing.actions.length ? {
    id: current.id,
    title: current.title,
    actions: [...drawing.actions],
    celebrated: hasCelebrated,
    visible,
    thumbnail: visible ? drawing.thumbnail() : null,
    updated: Date.now(),
  } : null;
  shelf.put(current.id, record);
  updateControls();
}

async function showGallery() {
  const token = ++galleryVisit;
  const grid = $("gallery-grid");
  const drawings = await shelf.list();
  if (token !== galleryVisit || screen !== "gallery") return;
  const frames = [["#ffdb68", "#e6ab36"], ["#e0c1ff", "#ac75df"], ["#adeca6", "#62ba63"], ["#ffd2e9", "#e58dbb"]];
  $("gallery-empty").hidden = drawings.length > 0;
  grid.replaceChildren(...drawings.map((record, index) => {
    const card = document.createElement("button");
    card.className = "gallery-card";
    card.setAttribute("aria-label", `Open ${record.title}`);
    const [frame, edge] = frames[index % frames.length];
    card.style.setProperty("--frame", frame);
    card.style.setProperty("--edge", edge);
    const image = new Image();
    image.alt = "";
    image.loading = "lazy";
    image.src = record.thumbnail;
    card.append(image);
    card.addEventListener("click", () => openStudio(record.id));
    return card;
  }));
  $("gallery-scroll").scrollTop = 0;
}

function cancelAdvance() {
  clearTimeout(advanceTimer);
  advanceTimer = 0;
}

function commit(erasing = false) {
  guide.painted(drawing.actions.at(-1));
  if (erasing) {
    if (hasCelebrated && !drawing.isComplete()) hasCelebrated = false;
  } else if (!guide.active && !hasCelebrated && drawing.isComplete()) {
    hasCelebrated = true;
    celebrate();
    advanceTimer = setTimeout(() => {
      if (screen === "studio" && !busy) openPage({ step: 1 });
    }, reduceMotion.matches ? 850 : 1650);
  }
  savePage();
}

function setDoodle(index, giggle = false) {
  doodleIndex = index % doodles.length;
  lastDoodle = performance.now();
  const image = new Image();
  image.alt = "";
  image.src = doodles[doodleIndex];
  const showImage = () => {
    if (image.src === new URL(doodles[doodleIndex], document.baseURI).href) $("doodle").replaceChildren(image);
  };
  if (image.complete) showImage();
  else image.addEventListener("load", showImage, { once: true });
  if (giggle) {
    const friends = $("friends");
    friends.classList.remove("giggle");
    void friends.offsetWidth;
    friends.classList.add("giggle");
    sound.play("giggle");
  }
}

function updateSizeControl() {
  const sizeControl = $("size-control");
  const scale = Math.min(viewport.clientWidth / PAGE_WIDTH, viewport.clientHeight / PAGE_HEIGHT);
  const fraction = (brushSize - Number(sizeInput.min)) / (Number(sizeInput.max) - Number(sizeInput.min));
  sizeInput.disabled = tool === "paint-bucket";
  sizeControl.style.setProperty("--size-progress", fraction);
  sizeControl.style.setProperty("--preview-size", `${Math.max(4, brushSize * scale)}px`);
  sizeControl.style.setProperty("--preview-color", tool === "eraser" ? "#f483ac" : color);
}

function canvasPoint(event, clamp = false) {
  // Undo the view transform and the letterboxing before painting.
  const rect = viewport.getBoundingClientRect();
  const scale = Math.min(rect.width / PAGE_WIDTH, rect.height / PAGE_HEIGHT) * pageView.zoom;
  const x = (event.clientX - rect.left - rect.width / 2 - pageView.x) / scale + PAGE_WIDTH / 2;
  const y = (event.clientY - rect.top - rect.height / 2 - pageView.y) / scale + PAGE_HEIGHT / 2;
  if (!clamp && (x < 0 || y < 0 || x >= PAGE_WIDTH || y >= PAGE_HEIGHT)) return null;
  return {
    x: Math.round(Math.max(0, Math.min(PAGE_WIDTH - .25, x)) * 4) / 4,
    y: Math.round(Math.max(0, Math.min(PAGE_HEIGHT - .25, y)) * 4) / 4,
    pressure: Math.round((event.pressure || .5) * 20) / 20,
  };
}

function setPageView(zoom, x, y, { width, height } = viewport.getBoundingClientRect()) {
  const scale = Math.min(width / PAGE_WIDTH, height / PAGE_HEIGHT) * zoom;
  const maxX = Math.max(0, (PAGE_WIDTH * scale - width) / 2);
  const maxY = Math.max(0, (PAGE_HEIGHT * scale - height) / 2);
  pageView.zoom = zoom;
  pageView.x = Math.max(-maxX, Math.min(maxX, x));
  pageView.y = Math.max(-maxY, Math.min(maxY, y));
  drawing.canvas.style.transform = zoom === 1 ? "" :
    `translate(${pageView.x}px, ${pageView.y}px) scale(${pageView.zoom})`;
  guide.requestRender();
}

let bucketPointer = null;
const touches = new Map();
let pinch = null;
let suppressTouchPaint = false;

function pinchPair() {
  if (touches.size < 2) return null;
  const [first, second] = touches.values();
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
  };
}

function startPinch() {
  const pair = pinchPair();
  pinch = pair && { ...pair, view: { ...pageView } };
}

function movePinch() {
  const next = pinchPair();
  if (!pinch || !next) return;
  const rect = viewport.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const zoom = Math.min(MAX_PAGE_ZOOM, Math.max(1, pinch.view.zoom * next.distance / pinch.distance));
  const ratio = zoom / pinch.view.zoom;
  setPageView(zoom,
    next.x - centerX - (pinch.x - centerX - pinch.view.x) * ratio,
    next.y - centerY - (pinch.y - centerY - pinch.view.y) * ratio, rect);
}

function clearPointerCapture() {
  const ids = new Set(touches.keys());
  if (draft) ids.add(draft.id);
  if (bucketPointer) ids.add(bucketPointer.id);
  bucketPointer = null;
  touches.clear();
  pinch = null;
  suppressTouchPaint = false;
  for (const id of ids) {
    if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
  }
}

function finishDraft(cancel = false) {
  if (!draft) return;
  const erasing = draft.action.tool === "eraser";
  if (cancel) {
    if (draft.started) drawing.replay();
  } else {
    if (!draft.started) {
      drawing.drawSegment(draft.action, 0);
      sound.play(draft.action.tool);
    }
    drawing.actions.push(draft.action);
  }
  draft = null;
  if (!cancel) commit(erasing);
}

viewport.addEventListener("pointerdown", event => {
  if (busy || turnAnimation || !current || screen !== "studio" || event.button !== 0) return;
  if (event.pointerType === "touch") {
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 2) {
      bucketPointer = null;
      finishDraft(true);
      cancelAdvance();
      suppressTouchPaint = true;
      startPinch();
    }
  }
  if (suppressTouchPaint || draft || bucketPointer || !event.isPrimary) return;
  const point = canvasPoint(event);
  if (!point || (tool === "eraser" && !drawing.hasPaint())) return;
  event.preventDefault();
  if (event.pointerType !== "touch") viewport.setPointerCapture(event.pointerId);
  cancelAdvance();
  if (tool === "paint-bucket") {
    bucketPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  } else {
    draft = {
      id: event.pointerId,
      started: event.pointerType !== "touch",
      action: { tool, color, size: brushSize, seed: Math.random() * 2 ** 32 >>> 0, points: [point] },
    };
    if (draft.started) {
      drawing.drawSegment(draft.action, 0);
      drawing.schedule();
      sound.play(tool);
    }
  }
});

viewport.addEventListener("pointermove", event => {
  if (touches.has(event.pointerId)) {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (suppressTouchPaint) {
      movePinch();
      return;
    }
  }
  if (draft?.id !== event.pointerId) return;
  const points = event.getCoalescedEvents?.();
  for (const sample of points?.length ? points : [event]) {
    const point = canvasPoint(sample, true);
    const list = draft.action.points;
    const last = list.at(-1);
    if (Math.hypot(point.x - last.x, point.y - last.y) < 1.9) continue;
    if (!draft.started) {
      drawing.drawSegment(draft.action, 0);
      draft.started = true;
    }
    list.push(point);
    drawing.drawSegment(draft.action, list.length - 1);
  }
  if (draft.started) {
    drawing.schedule();
    sound.play(draft.action.tool);
  }
});

function endPointer(event) {
  if (touches.delete(event.pointerId) && suppressTouchPaint) {
    startPinch();
    if (!touches.size) suppressTouchPaint = false;
    return;
  }
  if (draft?.id === event.pointerId) finishDraft();
  if (bucketPointer?.id !== event.pointerId) return;
  const tap = bucketPointer;
  bucketPointer = null;
  if (event.type !== "pointerup" || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 18) return;
  const point = canvasPoint(event);
  if (!point) return;
  if (drawing.fillAt(point, color)) {
    sound.play("bucket");
    commit();
  } else if (guide.active) {
    const last = drawing.actions.at(-1);
    if (last?.region === drawing.regionAt(point) && last?.color === color) guide.painted(last);
  }
}

viewport.addEventListener("pointerup", endPointer);
viewport.addEventListener("pointercancel", endPointer);
viewport.addEventListener("lostpointercapture", endPointer);
window.addEventListener("blur", () => { clearPointerCapture(); finishDraft(); });
window.addEventListener("resize", () => {
  setPageView(pageView.zoom, pageView.x, pageView.y);
  updateSizeControl();
});
window.addEventListener("pagehide", () => finishDraft());

function celebrate() {
  sound.play("complete");
  $("announcement").textContent = "Beautiful coloring!";
  if (reduceMotion.matches) return;
  const canvas = $("flowers");
  const box = desk.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  const context = canvas.getContext("2d");
  context.scale(dpr, dpr);
  const colors = ["#ff74ae", "#ffd35a", "#9be36a", "#6bd4ff", "#b98afd", "#ff9d60"];
  const particles = Array.from({ length: 52 }, (_, index) => {
    const side = index % 2 ? .2 : .8;
    return {
      x: box.width * side, y: box.height * (.48 + Math.random() * .19),
      vx: ((.5 - side) * (140 + Math.random() * 160)) + (Math.random() - .5) * 360,
      vy: -140 - Math.random() * 350, size: 3 + Math.random() * (index < 34 ? 12 : 6),
      spin: (Math.random() - .5) * 7, color: colors[index % colors.length], flower: index < 34,
    };
  });
  const start = performance.now();
  function frame(now) {
    const time = (now - start) / 1000;
    context.clearRect(0, 0, box.width, box.height);
    if (time >= 1.56 || screen !== "studio") return;
    context.globalAlpha = Math.min(1, (1.56 - time) * 2.2);
    for (const p of particles) {
      context.save();
      context.translate(p.x + p.vx * time, p.y + p.vy * time + 270 * time ** 2);
      context.rotate(p.spin * time);
      context.fillStyle = p.color;
      if (p.flower) {
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal / 5 * Math.PI * 2;
          mark(context, Math.cos(angle) * p.size * .7, Math.sin(angle) * p.size * .7, p.size * .54);
        }
        context.fillStyle = "#fff5b6";
        mark(context, 0, 0, p.size * .4);
      } else {
        context.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
      context.restore();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

for (const [name, paint, rim] of palette) {
  const button = document.createElement("button");
  button.className = "swatch";
  button.style.setProperty("--paint", paint);
  button.style.setProperty("--rim", rim);
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-pressed", paint === color);
  button.addEventListener("click", () => {
    color = paint;
    $("palette").querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", false);
    button.setAttribute("aria-pressed", true);
    updateSizeControl();
    guide.colorPicked();
    sound.play("tap");
  });
  $("palette").append(button);
}

const toolButtons = [...document.querySelectorAll(".tool")];
for (const button of toolButtons) {
  button.addEventListener("click", () => {
    tool = button.dataset.tool;
    for (const option of toolButtons) {
      const selected = option === button;
      option.setAttribute("aria-pressed", selected);
      option.firstElementChild.src = `ui_assets/cta/${option.dataset.tool}${selected ? "-highlighted" : ""}.png`;
    }
    updateSizeControl();
    guide.toolPicked(tool);
    sound.play("tap");
  });
}

sizeInput.addEventListener("input", () => {
  brushSize = Number(sizeInput.value);
  updateSizeControl();
});
updateSizeControl();

$("play").addEventListener("click", () => openStudio());
$("doodle").addEventListener("click", () => setDoodle(doodleIndex + 1, true));
$("sound").addEventListener("click", () => sound.toggle());
$("open-gallery").addEventListener("click", () => { sound.play("flip"); setScreen("gallery", "gallery-home"); });
$("gallery-home").addEventListener("click", () => { sound.play("tap"); setScreen("home", "open-gallery"); });
$("studio-home").addEventListener("click", () => { sound.play("tap"); setScreen("home", "play"); });
$("previous").addEventListener("click", () => openPage({ step: -1 }));
$("next").addEventListener("click", () => openPage({ step: 1 }));
$("undo").addEventListener("click", () => {
  cancelAdvance();
  clearPointerCapture();
  finishDraft(true);
  drawing.actions.pop();
  drawing.replay();
  if (!drawing.isComplete()) hasCelebrated = false;
  savePage();
  sound.play("tap");
});

document.addEventListener("click", event => {
  if (!event.target.closest("#sound")) sound.unlock();
}, true);
document.addEventListener("keydown", event => {
  if (!event.target.closest?.("#sound")) sound.unlock();
});
document.addEventListener("visibilitychange", () => sound.sync());
setDoodle(0);
setInterval(() => {
  if (screen === "home" && !document.hidden && performance.now() - lastDoodle >= 3250) setDoodle(doodleIndex + 1);
}, 1000);
catalog.then(deck => {
  const first = deck.find(asset => asset.id === readSetting("page", null)) || deck[0];
  if (first) getPage(first).catch(() => {});
}).catch(() => {});

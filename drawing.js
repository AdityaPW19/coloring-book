"use strict";

const PAGE_WIDTH = 560;
const PAGE_HEIGHT = 660;

function makeCanvas(width = PAGE_WIDTH, height = PAGE_HEIGHT) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not open ${src}`));
    image.src = src;
  });
}

function traceRegions(ink, width, height) {
  const labels = new Uint16Array(ink.length);
  const queue = new Int32Array(ink.length);
  const regions = [null];
  const blocked = 65535;

  for (let i = 0; i < ink.length; i++) {
    if (ink[i] > 110) labels[i] = blocked;
  }
  // Bridge one-pixel holes in nearly closed outlines.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (ink[i] > 110) continue;
      if ((ink[i - 1] > 155 && ink[i + 1] > 155) ||
          (ink[i - width] > 155 && ink[i + width] > 155)) labels[i] = blocked;
    }
  }

  for (let start = 0; start < labels.length && regions.length < blocked; start++) {
    if (labels[start]) continue;
    const id = regions.length;
    let head = 0;
    let tail = 1;
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    queue[0] = start;
    labels[start] = id;
    while (head < tail) {
      const i = queue[head++];
      const x = i % width;
      const y = (i / width) | 0;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x > 0 && !labels[i - 1]) { labels[i - 1] = id; queue[tail++] = i - 1; }
      if (x < width - 1 && !labels[i + 1]) { labels[i + 1] = id; queue[tail++] = i + 1; }
      if (y > 0 && !labels[i - width]) { labels[i - width] = id; queue[tail++] = i - width; }
      if (y < height - 1 && !labels[i + width]) { labels[i + width] = id; queue[tail++] = i + width; }
    }
    const edge = left === 0 || top === 0 || right === width - 1 || bottom === height - 1;
    const samples = [];
    if (!edge && tail >= 900) {
      const step = Math.max(1, Math.floor(tail / 36));
      for (let n = Math.floor(step / 2); n < tail; n += step) samples.push(queue[n]);
    }
    regions.push({ left, right, top, bottom, area: tail, edge, samples });
  }
  return { labels, regions };
}

async function preparePage(file) {
  const source = await loadImage(`assets/${file}`);
  const scale = 780 / Math.max(source.naturalWidth, source.naturalHeight);
  const scan = makeCanvas(
    Math.max(1, Math.round(source.naturalWidth * scale)),
    Math.max(1, Math.round(source.naturalHeight * scale)),
  );
  const scanContext = scan.getContext("2d", { willReadFrequently: true });
  scanContext.fillStyle = "#fff";
  scanContext.fillRect(0, 0, scan.width, scan.height);
  scanContext.drawImage(source, 0, 0, scan.width, scan.height);
  const pixels = scanContext.getImageData(0, 0, scan.width, scan.height).data;
  let left = scan.width;
  let right = 0;
  let top = scan.height;
  let bottom = 0;
  for (let y = 0; y < scan.height; y++) {
    for (let x = 0; x < scan.width; x++) {
      const i = (y * scan.width + x) * 4;
      if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 525) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;
  if (cropWidth < 10 || cropHeight < 10) throw new Error("Empty coloring picture");

  const outline = makeCanvas();
  const context = outline.getContext("2d", { willReadFrequently: true });
  const fit = Math.min((PAGE_WIDTH - 32) / cropWidth, (PAGE_HEIGHT - 32) / cropHeight);
  const width = cropWidth * fit;
  const height = cropHeight * fit;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  context.drawImage(scan, left, top, cropWidth, cropHeight, (PAGE_WIDTH - width) / 2, (PAGE_HEIGHT - height) / 2, width, height);
  const image = context.getImageData(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  const ink = new Uint8Array(PAGE_WIDTH * PAGE_HEIGHT);

  for (let i = 0; i < ink.length; i++) {
    const offset = i * 4;
    const lightness = (image.data[offset] + image.data[offset + 1] + image.data[offset + 2]) / 3;
    ink[i] = Math.max(0, Math.min(255, (250 - lightness) * 1.08));
    image.data[offset] = 48;
    image.data[offset + 1] = 31;
    image.data[offset + 2] = 43;
    image.data[offset + 3] = ink[i];
  }
  context.putImageData(image, 0, 0);
  const traced = traceRegions(ink, PAGE_WIDTH, PAGE_HEIGHT);
  if (!traced.regions.some(region => region && !region.edge && region.area >= 140)) {
    throw new Error("No enclosed coloring areas");
  }
  return { outline, ...traced };
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mark(context, x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function brushLine(context, a, b, width) {
  if (a.x === b.x && a.y === b.y) {
    mark(context, a.x, a.y, width / 2);
    return;
  }
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.stroke();
}

class DrawingPage {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.paint = makeCanvas();
    this.paintContext = this.paint.getContext("2d", { willReadFrequently: true });
    this.actions = [];
    this.page = null;
    this.frame = 0;
  }

  open(page, actions = []) {
    this.page = page;
    this.actions = [...actions];
    this.replay();
  }

  paintRegion(id, color) {
    const box = this.page.regions[id];
    if (!box || box.edge) return;
    const { left, right, top, bottom } = box;
    const width = right - left + 1;
    const height = bottom - top + 1;
    const image = this.paintContext.getImageData(left, top, width, height);
    const rgb = Number.parseInt(color.slice(1), 16);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (this.page.labels[(top + y) * PAGE_WIDTH + left + x] !== id) continue;
        const i = (y * width + x) * 4;
        image.data[i] = rgb >> 16;
        image.data[i + 1] = (rgb >> 8) & 255;
        image.data[i + 2] = rgb & 255;
        image.data[i + 3] = 255;
      }
    }
    this.paintContext.putImageData(image, left, top);
  }

  regionAt(point) {
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    return this.page?.labels[y * PAGE_WIDTH + x];
  }

  fillAt(point, color) {
    const id = this.regionAt(point);
    if (!id) return false;
    if (!this.page.regions[id] || this.page.regions[id].edge) return false;
    const previous = this.actions.at(-1);
    if (previous?.region === id && previous.color === color) return false;
    this.actions.push({ region: id, color });
    this.paintRegion(id, color);
    this.schedule();
    return true;
  }

  drawSegment(action, index) {
    const ctx = this.paintContext;
    const b = action.points[index];
    const a = action.points[index - 1] || b;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    ctx.fillStyle = action.color;
    ctx.strokeStyle = action.color;
    ctx.lineCap = "round";

    if (action.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      brushLine(ctx, a, b, action.size);
      ctx.globalCompositeOperation = "source-over";
    } else if (action.tool === "paint-brush") {
      const pressure = b.pressure || .48;
      const width = action.size === undefined ?
        18 + 19 * pressure + Math.max(0, 5 - distance * .3) :
        action.size * (.8 + .4 * pressure);
      ctx.globalAlpha = .79;
      brushLine(ctx, a, b, width);
      ctx.globalAlpha = .27;
      brushLine(ctx, { x: a.x - 2, y: a.y + 2 }, { x: b.x - 2, y: b.y + 2 }, width * .56);
    } else {
      const random = seededRandom(action.seed + Math.imul(index, 2654435761));
      const radius = action.size === undefined ?
        10.5 + 4 * (b.pressure || .45) : action.size / 2;
      ctx.globalAlpha = .25;
      brushLine(ctx, a, b, radius * 1.22);
      const count = Math.max(1, Math.ceil(distance / 3.3));
      for (let step = 1; step <= count; step++) {
        const x = a.x + (b.x - a.x) * step / count;
        const y = a.y + (b.y - a.y) * step / count;
        for (let grain = 0; grain < 16; grain++) {
          const angle = random() * Math.PI * 2;
          const offset = Math.sqrt(random()) * radius;
          ctx.globalAlpha = .18 + random() * .56;
          const grainSize = Math.min(1, radius / 10);
          ctx.fillRect(x + Math.cos(angle) * offset, y + Math.sin(angle) * offset,
            (.8 + random() * 2.2) * grainSize, (.8 + random() * 2.2) * grainSize);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  replay() {
    this.paintContext.clearRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    if (this.page) {
      for (const action of this.actions) {
        if (action.region) this.paintRegion(action.region, action.color);
        else action.points.forEach((_, index) => this.drawSegment(action, index));
      }
    }
    this.render();
  }

  schedule() {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.render());
  }

  render() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const ctx = this.context;
    ctx.clearRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    if (!this.page) return;
    ctx.drawImage(this.paint, 0, 0);
    ctx.drawImage(this.page.outline, 0, 0);
  }

  thumbnail() {
    this.render();
    const preview = makeCanvas(180, 212);
    const ctx = preview.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, preview.width, preview.height);
    ctx.drawImage(this.canvas, 0, 0, preview.width, preview.height);
    return preview.toDataURL("image/jpeg", .78);
  }

  hasPaint() {
    if (!this.actions.length) return false;
    if (this.actions.at(-1).tool !== "eraser") return true;
    const { data } = this.paintContext.getImageData(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return true;
    }
    return false;
  }

  isComplete() {
    const candidates = this.page.regions.filter(region => region?.samples.length);
    if (!candidates.length) return false;
    const biggest = Math.max(...candidates.map(region => region.area));
    const important = candidates.filter(region => region.area >= Math.max(900, biggest * .045));
    const data = this.paintContext.getImageData(0, 0, PAGE_WIDTH, PAGE_HEIGHT).data;
    return important.every(region => {
      const covered = region.samples.filter(index => data[index * 4 + 3] > 42).length;
      return covered / region.samples.length >= .69;
    });
  }
}

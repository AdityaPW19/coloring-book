"use strict";

const GUIDE_HINTS = {
  bucket: ["[data-tool='paint-bucket']", "Choose the paint bucket."],
  color: ["[aria-label='Orange']", "Tap any color you like."],
  fill: [null, "Tap the face to fill it with color."],
  crayon: ["[data-tool='crayon']", "Choose the crayon."],
  stroke: [null, "Rub the crayon across the body."],
  next: ["#next", "Tap the right arrow to turn the page."],
  previous: ["#previous", "Tap the left arrow to go back."],
};

class ColoringGuide {
  constructor({ desk, viewport, drawing, view, tool, readSetting, writeSetting }) {
    this.desk = desk;
    this.viewport = viewport;
    this.drawing = drawing;
    this.view = view;
    this.tool = tool;
    this.writeSetting = writeSetting;
    this.step = readSetting("guide-step", null);
    this.hud = document.getElementById("coloring-guide");
    this.instruction = document.getElementById("guide-instruction");
    this.targets = {};
    this.inStudio = false;
    this.readyAt = 0;
    this.praise = null;
    this.timer = 0;
    this.frame = 0;
  }

  get active() {
    return Object.hasOwn(GUIDE_HINTS, this.step);
  }

  enter() {
    this.inStudio = true;
    this.readyAt = performance.now() + 660;
    this.render();
  }

  leave() {
    this.inStudio = false;
    this.praise = null;
    this.render();
  }

  pageOpened(asset, direction, firstVisit) {
    if (!this.step && firstVisit) this.setStep("bucket");
    if (!this.active) return;
    if (direction === 1 && this.step === "next") this.setStep("previous", "next");
    else if (direction === -1 && this.step === "previous") this.setStep("done", "previous");
    else if (direction) {
      this.praise = null;
      this.setStep("done");
    }
    if (this.active && this.step !== "next" && this.step !== "previous") this.setTargets(asset);
    this.requestRender();
  }

  setTargets(asset) {
    const { labels, regions } = this.drawing.page;
    if (asset.id === "a-cute-cartoon-puppy-friendly-and-simple-5b4b9e") {
      this.targets = { fill: { x: 265, y: 244 }, stroke: { x: 284, y: 500 } };
    } else {
      const areas = regions.filter(region => region?.samples.length).sort((a, b) => b.area - a.area);
      this.targets = {};
      for (const [step, area] of [["fill", areas[0]], ["stroke", areas[1] || areas[0]]]) {
        const sample = area?.samples[Math.floor(area.samples.length / 2)];
        if (sample !== undefined) this.targets[step] = { x: sample % PAGE_WIDTH, y: Math.floor(sample / PAGE_WIDTH) };
      }
    }
    for (const point of Object.values(this.targets)) point.region = labels[point.y * PAGE_WIDTH + point.x];
    if (!this.targets.fill || !this.targets.stroke) this.setStep("done");
  }

  setStep(step, praiseTarget) {
    this.step = step;
    this.writeSetting("guide-step", step);
    if (praiseTarget) this.praise = { target: praiseTarget, until: performance.now() + 900 };
    this.requestRender();
  }

  toolPicked(tool) {
    if (tool === "paint-bucket" && this.step === "bucket") this.setStep("color");
    else if (tool === "crayon" && this.step === "crayon") this.setStep("stroke");
    else this.requestRender();
  }

  colorPicked() {
    if (this.step === "color" && this.tool() === "paint-bucket") this.setStep("fill");
  }

  painted(action) {
    if (this.step === "fill" && action?.region && this.targets.fill?.region === action.region) {
      this.setStep("crayon", "fill");
    } else if (this.step === "stroke" && action?.tool === "crayon") {
      const region = this.targets.stroke?.region;
      const labels = this.drawing.page.labels;
      let distance = 0;
      for (let i = 1; i < action.points.length; i++) {
        const point = action.points[i];
        if (labels[Math.floor(point.y) * PAGE_WIDTH + Math.floor(point.x)] !== region) continue;
        const previous = action.points[i - 1];
        distance += Math.hypot(point.x - previous.x, point.y - previous.y);
        if (distance >= 13) {
          this.setStep("next", "stroke");
          return;
        }
      }
    }
  }

  hint() {
    if (["color", "fill"].includes(this.step) && this.tool() !== "paint-bucket") return "bucket";
    if (this.step === "stroke" && this.tool() !== "crayon") return "crayon";
    return this.step;
  }

  requestRender() {
    if (!this.inStudio || this.frame || (!this.active && !this.praise && this.hud.hidden && !this.instruction.textContent)) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  targetPosition(step) {
    const [selector] = GUIDE_HINTS[step];
    if (selector) {
      const box = this.desk.querySelector(selector).getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height * (step === "bucket" ? .28 : .5) };
    }
    const anchor = this.targets[step];
    if (!anchor) return null;
    const box = this.viewport.getBoundingClientRect();
    const scale = Math.min(box.width / PAGE_WIDTH, box.height / PAGE_HEIGHT) * this.view.zoom;
    const project = (x, y) => ({
      x: box.left + box.width / 2 + this.view.x + (x - PAGE_WIDTH / 2) * scale,
      y: box.top + box.height / 2 + this.view.y + (y - PAGE_HEIGHT / 2) * scale,
    });
    const isVisible = point => point.x > box.left + 10 && point.x < box.right - 10 &&
      point.y > box.top + 10 && point.y < box.bottom - 10;
    const position = project(anchor.x, anchor.y);
    if (isVisible(position)) return position;
    return this.drawing.page.regions[anchor.region]?.samples
      .map(sample => project(sample % PAGE_WIDTH, Math.floor(sample / PAGE_WIDTH))).find(isVisible) || null;
  }

  render() {
    clearTimeout(this.timer);
    if (!this.inStudio || (!this.active && !this.praise)) {
      this.hud.hidden = true;
      this.instruction.textContent = "";
      return;
    }
    const now = performance.now();
    if (now < this.readyAt) {
      this.hud.hidden = true;
      this.timer = setTimeout(() => this.render(), this.readyAt - now);
      return;
    }
    if (this.praise && now >= this.praise.until) this.praise = null;
    if (!this.active && !this.praise) {
      this.hud.hidden = true;
      this.instruction.textContent = "";
      return;
    }
    const step = this.praise?.target || this.hint();
    const position = this.targetPosition(step);
    if (this.praise) this.timer = setTimeout(() => this.render(), this.praise.until - now);
    const message = this.praise ? "Great job!" : GUIDE_HINTS[step][1];
    if (this.instruction.textContent !== message) this.instruction.textContent = message;
    if (!position) {
      this.hud.hidden = true;
      return;
    }
    if (!this.images) {
      this.images = ["finger-pointer.png", "thumbs-up.png"].map(file => {
        const image = new Image();
        image.alt = "";
        image.src = `ui_assets/${file}`;
        return image;
      });
    }
    const image = this.images[this.praise ? 1 : 0];
    if (this.hud.firstElementChild !== image) this.hud.replaceChildren(image);
    const bounds = this.desk.getBoundingClientRect();
    this.hud.style.left = `${position.x - bounds.left}px`;
    this.hud.style.top = `${position.y - bounds.top}px`;
    this.hud.dataset.mode = this.praise ? "praise" : step === "stroke" ? "rub" : "tap";
    this.hud.dataset.target = step;
    this.hud.style.setProperty("--guide-angle", step === "previous" ? "120deg" : step === "next" ? "180deg" : "0deg");
    this.hud.style.setProperty("--guide-lift", step === "previous" || step === "next" ? "9px" : "-9px");
    this.hud.hidden = false;
  }
}

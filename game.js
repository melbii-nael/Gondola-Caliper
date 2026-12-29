const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreEl = document.getElementById("scoreValue");
const mistakesEl = document.getElementById("mistakesValue");
const accuracyEl = document.getElementById("accuracyValue");
const roundEl = document.getElementById("roundValue");
const gravityEl = document.getElementById("gravityValue");
const specEl = document.getElementById("specValue");
const energyEl = document.getElementById("energyValue");
const energyBarEl = document.getElementById("energyBar");
const readingEl = document.getElementById("readingValue");
const statusBanner = document.getElementById("statusBanner");

const levelSelect = document.getElementById("levelSelect");
const startBtn = document.getElementById("startBtn");
const acceptBtn = document.getElementById("acceptBtn");
const rejectBtn = document.getElementById("rejectBtn");
const nextBtn = document.getElementById("nextBtn");
const resetBtn = document.getElementById("resetBtn");

const TOTAL_ROUNDS = 5;
const PIXELS_PER_MM = 2.6;
const TOLERANCE_MM = 2.5;

const BEAM_ORIGIN_X = 160;
const BEAM_Y = 82;
const BEAM_H = 44;
const MAX_SCALE_MM = 220;
const MIN_GAP_MM = 2;

const WORKSTATIONS = [
  "Station A: Lower Dock",
  "Station B: Mid Tower",
  "Station C: Summit Bay",
];

const LEVELS = {
  training: {
    name: "Training (Easy)",
    maxEnergy: 150,
    energyCostPerMm: 0.15,
    windLabel: "0 km/h (Stable)",
    gravityLabel: "9.81 m/s² (Stable)",
    parts: [
      { type: "bushing", name: "Guide Bushing", minMm: 75, maxMm: 120, tolMm: 5.0 },
      { type: "sheave", name: "Cable Sheave", minMm: 85, maxMm: 135, tolMm: 5.0 },
    ],
    defectExtraMin: 8,
    defectExtraMax: 14,
    slideSpeed: 0.06,
    multiStation: false,
    gravityPull: 0,
  },
  standard: {
    name: "Standard",
    maxEnergy: 100,
    energyCostPerMm: 0.25,
    windLabel: "Variable",
    gravityLabel: "9.81 m/s²",
    parts: PART_CATALOG,
    defectExtraMin: 4,
    defectExtraMax: 14,
    slideSpeed: 0.075,
    multiStation: false,
    gravityPull: 0.14,
  },
  advanced: {
    name: "Advanced",
    maxEnergy: 85,
    energyCostPerMm: 0.3,
    windLabel: "Gusting",
    gravityLabel: "4-Dir Dynamic",
    parts: [
      { type: "sheave", name: "Cable Sheave", minMm: 70, maxMm: 155, tolMm: 1.5 },
      { type: "bushing", name: "Guide Bushing", minMm: 55, maxMm: 130, tolMm: 1.0 },
      { type: "collar", name: "Drive Collar", minMm: 65, maxMm: 145, tolMm: 1.0 },
      { type: "roller", name: "Track Roller", minMm: 80, maxMm: 165, tolMm: 1.5 },
    ],
    defectExtraMin: 2,
    defectExtraMax: 8,
    slideSpeed: 0.13,
    multiStation: true,
    gravityPull: 0.26,
  },
};

function currentLevel() {
  return LEVELS[state.level] || LEVELS.training;
}

const GRAVITY_DIRS = [
  { key: "DOWN", label: "DOWN ↓", arrow: "↓", x: 0, y: 1 },
  { key: "LEFT", label: "LEFT ←", arrow: "←", x: -1, y: 0 },
  { key: "UP", label: "UP ↑", arrow: "↑", x: 0, y: -1 },
  { key: "RIGHT", label: "RIGHT →", arrow: "→", x: 1, y: 0 },
];

const CORRECT_ENERGY_BONUS = 15;

const state = {
  phase: "idle", // idle | playing | checked | finished
  level: "training",
  gravity: GRAVITY_DIRS[0],
  gravityIndex: 0,
  actionCount: 0,
  round: 0,
  score: 0,
  correctCount: 0,
  mistakes: 0,
  energy: 150,
  sheave: null,
  leftJawMm: 46,
  rightJawMm: 166,
  activeJaw: null, // "left" | "right" | null
  dragOffsetX: 0,
  lastCheck: null,
  sheaveAngle: 0,
  gondolaT: 0.25,
  limitHitSide: null,
  limitHitUntil: 0,
};

function rotateGravityClockwise() {
  state.gravityIndex = (state.gravityIndex + 1) % GRAVITY_DIRS.length;
  state.gravity = GRAVITY_DIRS[state.gravityIndex];
  setBanner(`Gravity rotated 90° clockwise to <strong>${state.gravity.label}</strong> (every 5 actions in Level 2).`);
  updateHUD();
}

function registerPlayerAction() {
  state.actionCount += 1;
  if (state.level === "standard" && state.actionCount % 5 === 0) {
    rotateGravityClockwise();
  }
}

function moveJaw(side, targetMm) {
  if (state.energy <= 0) {
    state.limitHitSide = side;
    state.limitHitUntil = performance.now() + 260;
    setBanner("No adjustment <strong>energy</strong> left! Sort this part using <strong>Accept Part</strong> or <strong>Reject Part</strong>.", "error");
    return;
  }
  const snapped = Math.round(targetMm * 2) / 2;
  if (side === "left") {
    const maxLeft = state.rightJawMm - MIN_GAP_MM;
    const clamped = Math.max(0, Math.min(maxLeft, snapped));
    const delta = Math.abs(clamped - state.leftJawMm);
    if (clamped !== snapped) {
      state.limitHitSide = "left";
      state.limitHitUntil = performance.now() + 260;
    }
    if (delta > 0) {
      state.leftJawMm = clamped;
      state.energy = Math.max(0, state.energy - delta * currentLevel().energyCostPerMm);
      registerPlayerAction();
    }
  } else if (side === "right") {
    const minRight = state.leftJawMm + MIN_GAP_MM;
    const clamped = Math.min(MAX_SCALE_MM, Math.max(minRight, snapped));
    const delta = Math.abs(clamped - state.rightJawMm);
    if (clamped !== snapped) {
      state.limitHitSide = "right";
      state.limitHitUntil = performance.now() + 260;
    }
    if (delta > 0) {
      state.rightJawMm = clamped;
      state.energy = Math.max(0, state.energy - delta * currentLevel().energyCostPerMm);
      registerPlayerAction();
    }
  }
}

function currentMeasurementMm() {
  return Math.max(0, state.rightJawMm - state.leftJawMm);
}

function jawX(mm) {
  return BEAM_ORIGIN_X + mm * PIXELS_PER_MM;
}

const PART_CATALOG = [
  { type: "sheave", name: "Cable Sheave", minMm: 70, maxMm: 155, tolMm: 2.5 },
  { type: "bushing", name: "Guide Bushing", minMm: 55, maxMm: 125, tolMm: 2.0 },
  { type: "collar", name: "Drive Collar", minMm: 65, maxMm: 145, tolMm: 1.5 },
  { type: "roller", name: "Track Roller", minMm: 80, maxMm: 165, tolMm: 3.0 },
];

function createSheave() {
  const lvl = currentLevel();
  const def = lvl.parts[Math.floor(Math.random() * lvl.parts.length)];
  const targetMm = Math.round(def.minMm + Math.random() * (def.maxMm - def.minMm));
  const isInSpec = Math.random() < 0.6;
  let outerMm = targetMm;
  if (isInSpec) {
    // Small variation inside tolerance
    const drift = (Math.random() * 2 - 1) * (def.tolMm * 0.55);
    outerMm = Math.round((targetMm + drift) * 2) / 2;
  } else {
    // Defective part clearly outside tolerance
    const dir = Math.random() < 0.5 ? -1 : 1;
    const extra = lvl.defectExtraMin + Math.random() * (lvl.defectExtraMax - lvl.defectExtraMin);
    outerMm = Math.round(
      Math.max(40, Math.min(MAX_SCALE_MM - 20, targetMm + dir * (def.tolMm + extra))) * 2
    ) / 2;
  }
  const grooveDepthMm = Math.round(8 + Math.random() * 6);
  const centerMm = 110 + (Math.random() - 0.5) * 24;
  return {
    type: def.type,
    name: def.name,
    outerMm,
    targetMm,
    toleranceMm: def.tolMm,
    isInSpec: Math.abs(outerMm - targetMm) <= def.tolMm,
    outerPx: outerMm * PIXELS_PER_MM,
    grooveDepthPx: grooveDepthMm * PIXELS_PER_MM,
    centerX: jawX(centerMm),
    centerY: 265,
    spokes: 5 + Math.floor(Math.random() * 2),
    slideProgress: 0,
  };
}

function setBanner(html, type = "") {
  statusBanner.className = "status-banner" + (type ? ` ${type}` : "");
  statusBanner.innerHTML = html;
}

function accuracyPercent() {
  const total = state.correctCount + state.mistakes;
  if (total === 0) return null;
  return Math.round((state.correctCount / total) * 100);
}

function updateHUD() {
  scoreEl.textContent = state.score;
  mistakesEl.textContent = state.mistakes;
  const acc = accuracyPercent();
  accuracyEl.textContent = acc === null ? "—" : `${acc}%`;
  gravityEl.textContent = state.gravity.label;
  roundEl.textContent = `${state.round} / ${TOTAL_ROUNDS}`;
  readingEl.textContent = `${currentMeasurementMm().toFixed(1)} mm`;
  specEl.textContent = state.sheave
    ? `${state.sheave.targetMm.toFixed(1)} ±${state.sheave.toleranceMm.toFixed(1)} mm`
    : "—";

  const lvl = currentLevel();
  const energyRounded = Math.round(state.energy);
  const energyPct = Math.max(0, Math.min(100, (state.energy / lvl.maxEnergy) * 100));
  energyEl.textContent = `${energyRounded}`;
  energyBarEl.style.width = `${energyPct}%`;
  const levelClass = energyPct <= 15 ? "empty" : energyPct <= 45 ? "low" : "";
  energyEl.className = "hud-value energy" + (levelClass ? ` ${levelClass}` : "");
  energyBarEl.className = "energy-bar-fill" + (levelClass ? ` ${levelClass}` : "");

  startBtn.disabled = state.phase === "playing" || state.phase === "checked";
  acceptBtn.disabled = state.phase !== "playing";
  rejectBtn.disabled = state.phase !== "playing";
  nextBtn.disabled = state.phase !== "checked";
}

function resetJawsAroundSheave(sheave) {
  const centerMm = (sheave.centerX - BEAM_ORIGIN_X) / PIXELS_PER_MM;
  const half = sheave.outerMm / 2 + 18;
  state.leftJawMm = Math.max(0, Math.round((centerMm - half) * 2) / 2);
  state.rightJawMm = Math.min(MAX_SCALE_MM, Math.round((centerMm + half) * 2) / 2);
}

function pickGravityForLevel() {
  if (state.level === "training") return GRAVITY_DIRS[0];
  return GRAVITY_DIRS[Math.floor(Math.random() * GRAVITY_DIRS.length)];
}

function currentStationName() {
  if (!currentLevel().multiStation) return "Station A: Main Bay";
  return WORKSTATIONS[(Math.max(1, state.round) - 1) % WORKSTATIONS.length];
}

function startGame() {
  state.level = levelSelect ? levelSelect.value : "training";
  const lvl = currentLevel();
  state.gravity = pickGravityForLevel();
  state.gravityIndex = GRAVITY_DIRS.indexOf(state.gravity);
  state.actionCount = 0;
  state.score = 0;
  state.correctCount = 0;
  state.mistakes = 0;
  state.round = 1;
  state.energy = lvl.maxEnergy;
  state.phase = "playing";
  state.lastCheck = null;
  state.sheave = createSheave();
  resetJawsAroundSheave(state.sheave);
  setBanner(
    `<strong>${lvl.name}</strong> — <strong>${currentStationName()}</strong> (Round ${state.round}): Wind ${lvl.windLabel} | Gravity ${state.gravity.label}. Measure and accept or reject.`
  );
  updateHUD();
}

function nextRound() {
  if (state.round >= TOTAL_ROUNDS) {
    state.phase = "finished";
    const acc = accuracyPercent();
    setBanner(
      `Inspection complete! Score: <strong>${state.score}</strong> / ${TOTAL_ROUNDS * 100} | Mistakes: <strong>${state.mistakes}</strong> | Accuracy: <strong>${acc === null ? "—" : `${acc}%`}</strong>. Press <strong>Start Game</strong> to play again.`,
      "success"
    );
    updateHUD();
    return;
  }

  state.round += 1;
  state.phase = "playing";
  state.gravity = pickGravityForLevel();
  state.lastCheck = null;
  state.sheave = createSheave();
  resetJawsAroundSheave(state.sheave);
  setBanner(
    `<strong>${currentStationName()}</strong> — Round <strong>${state.round}</strong>: Gravity <strong>${state.gravity.label}</strong>. Measure and accept or reject.`
  );
  updateHUD();
}

function sortPart(playerAccepted) {
  if (state.phase !== "playing" || !state.sheave) return;
  const part = state.sheave;
  const measured = currentMeasurementMm();
  const actualError = Math.abs(part.outerMm - part.targetMm);
  const inSpec = part.isInSpec;
  const correctSort = playerAccepted === inSpec;

  const points = correctSort ? 100 : 0;
  state.score += points;
  if (correctSort) {
    state.correctCount += 1;
    state.energy = Math.min(currentLevel().maxEnergy, state.energy + CORRECT_ENERGY_BONUS);
  } else {
    state.mistakes += 1;
  }
  state.phase = "checked";
  registerPlayerAction();
  state.lastCheck = {
    error: actualError,
    passed: correctSort,
    inSpec,
    playerAccepted,
    points,
    measured,
  };

  const verdict = inSpec ? "IN SPEC" : "OUT OF SPEC";
  const action = playerAccepted ? "accepted" : "rejected";

  if (correctSort) {
    setBanner(
      `Correct! You ${action} this <strong>${part.name}</strong> (${verdict}). Actual: <strong>${part.outerMm.toFixed(1)} mm</strong> | Spec: <strong>${part.targetMm.toFixed(1)} ±${part.toleranceMm.toFixed(1)} mm</strong> — <strong>+${points} pts</strong>.`,
      "success"
    );
  } else {
    setBanner(
      `Wrong sort! You ${action} a <strong>${verdict}</strong> ${part.name}. Actual: <strong>${part.outerMm.toFixed(1)} mm</strong> | Spec: <strong>${part.targetMm.toFixed(1)} ±${part.toleranceMm.toFixed(1)} mm</strong> — <strong>+0 pts</strong>.`,
      "error"
    );
  }

  nextBtn.textContent = state.round >= TOTAL_ROUNDS ? "Finish" : "Next Part";
  updateHUD();
}

function resetGame() {
  state.phase = "idle";
  state.gravity = GRAVITY_DIRS[0];
  state.gravityIndex = 0;
  state.actionCount = 0;
  state.round = 0;
  state.score = 0;
  state.correctCount = 0;
  state.mistakes = 0;
  state.energy = currentLevel().maxEnergy;
  state.sheave = null;
  state.leftJawMm = 46;
  state.rightJawMm = 166;
  state.activeJaw = null;
  state.lastCheck = null;
  nextBtn.textContent = "Next Sheave";
  setBanner('Press <strong>Start Game</strong> to inspect a cable sheave.');
  updateHUD();
}

function getCanvasPoint(evt) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (evt.clientX - rect.left) * scaleX,
    y: (evt.clientY - rect.top) * scaleY,
  };
}

function hitTestJaw(pt) {
  if (pt.y < BEAM_Y - 24 || pt.y > 405) return null;
  const lx = jawX(state.leftJawMm);
  const rx = jawX(state.rightJawMm);
  const inLeft = pt.x >= lx - 52 && pt.x <= lx + 16;
  const inRight = pt.x >= rx - 16 && pt.x <= rx + 52;
  if (inLeft && inRight) {
    return Math.abs(pt.x - lx) <= Math.abs(pt.x - rx) ? "left" : "right";
  }
  if (inLeft) return "left";
  if (inRight) return "right";
  return null;
}

canvas.addEventListener("pointerdown", (evt) => {
  if (state.phase !== "playing") return;
  const pt = getCanvasPoint(evt);
  const hit = hitTestJaw(pt);
  if (hit) {
    state.activeJaw = hit;
    const currentX = hit === "left" ? jawX(state.leftJawMm) : jawX(state.rightJawMm);
    state.dragOffsetX = pt.x - currentX;
    canvas.setPointerCapture(evt.pointerId);
    canvas.style.cursor = "grabbing";
    return;
  }

  // Click directly on the measurement scale beam to move the nearest jaw
  if (pt.y >= BEAM_Y && pt.y <= BEAM_Y + BEAM_H && pt.x >= BEAM_ORIGIN_X && pt.x <= jawX(MAX_SCALE_MM)) {
    const clickedMm = (pt.x - BEAM_ORIGIN_X) / PIXELS_PER_MM;
    const side = Math.abs(clickedMm - state.leftJawMm) <= Math.abs(clickedMm - state.rightJawMm) ? "left" : "right";
    moveJaw(side, clickedMm);
    updateHUD();
  }
});

canvas.addEventListener("pointermove", (evt) => {
  const pt = getCanvasPoint(evt);

  if (state.activeJaw) {
    const newX = pt.x - state.dragOffsetX;
    moveJaw(state.activeJaw, (newX - BEAM_ORIGIN_X) / PIXELS_PER_MM);
    updateHUD();
    return;
  }

  canvas.style.cursor = state.phase === "playing" && hitTestJaw(pt) ? "grab" : "default";
});

canvas.addEventListener(
  "wheel",
  (evt) => {
    if (state.phase !== "playing") return;
    evt.preventDefault();
    const pt = getCanvasPoint(evt);
    const side =
      hitTestJaw(pt) ||
      (Math.abs(pt.x - jawX(state.leftJawMm)) <= Math.abs(pt.x - jawX(state.rightJawMm)) ? "left" : "right");
    const step = evt.shiftKey ? 0.5 : 2;
    const delta = evt.deltaY < 0 ? step : -step;
    const base = side === "left" ? state.leftJawMm : state.rightJawMm;
    moveJaw(side, base + delta);
    updateHUD();
  },
  { passive: false }
);

function stopDrag(evt) {
  if (!state.activeJaw) return;
  state.activeJaw = null;
  canvas.style.cursor = "default";
  try {
    canvas.releasePointerCapture(evt.pointerId);
  } catch (_) { }
}

canvas.addEventListener("pointerup", stopDrag);
canvas.addEventListener("pointercancel", stopDrag);

window.addEventListener("keydown", (evt) => {
  if (state.phase !== "playing") return;
  const step = evt.shiftKey ? 0.5 : 2;
  if (evt.key === "ArrowRight") {
    moveJaw("right", state.rightJawMm + step);
    updateHUD();
    evt.preventDefault();
  } else if (evt.key === "ArrowLeft") {
    moveJaw("right", state.rightJawMm - step);
    updateHUD();
    evt.preventDefault();
  } else if (evt.key === "d" || evt.key === "D") {
    moveJaw("left", state.leftJawMm + step);
    updateHUD();
  } else if (evt.key === "a" || evt.key === "A") {
    moveJaw("left", state.leftJawMm - step);
    updateHUD();
  } else if (evt.key === "y" || evt.key === "Y") {
    sortPart(true);
  } else if (evt.key === "n" || evt.key === "N") {
    sortPart(false);
  }
});

startBtn.addEventListener("click", startGame);
acceptBtn.addEventListener("click", () => sortPart(true));
rejectBtn.addEventListener("click", () => sortPart(false));
nextBtn.addEventListener("click", nextRound);
resetBtn.addEventListener("click", resetGame);

  function drawMountainTramwayBackground() {
    const w = canvas.width;
    const h = canvas.height;

      // Alpine twilight sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, "#0b192c");
      skyGrad.addColorStop(0.55, "#1d3557");
      skyGrad.addColorStop(1, "#334155");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle distant stars
      ctx.fillStyle = "rgba(241, 245, 249, 0.55)";
      const stars = [
        [65, 42], [140, 28], [230, 58], [340, 30], [450, 48],
        [560, 24], [690, 52], [780, 32], [855, 66], [190, 95],
      ];
      for (const [sx, sy] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Far mountain range
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, 320);
      ctx.lineTo(130, 210);
      ctx.lineTo(250, 285);
      ctx.lineTo(410, 175);
      ctx.lineTo(540, 260);
      ctx.lineTo(680, 155);
      ctx.lineTo(820, 240);
      ctx.lineTo(w, 190);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Snow caps on far peaks
      ctx.fillStyle = "rgba(226, 232, 240, 0.22)";
      const peaks = [
        [130, 210, 92, 244, 168, 244],
        [410, 175, 355, 215, 458, 215],
        [680, 155, 625, 198, 732, 198],
      ];
      for (const [px, py, lx, ly, rx, ry] of peaks) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(lx, ly);
        ctx.lineTo(rx, ry);
        ctx.closePath();
        ctx.fill();
      }

      // Mid-ground mountain slope (low left -> high right)
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, 395);
      ctx.lineTo(220, 365);
      ctx.lineTo(460, 325);
      ctx.lineTo(710, 265);
      ctx.lineTo(w, 225);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Tramway key points (left station -> tower 1 -> tower 2 -> right summit station)
      const pLeft = { x: 95, y: 382 };
      const t1Top = { x: 295, y: 292 };
      const t2Top = { x: 585, y: 222 };
      const pRight = { x: 805, y: 175 };

      // Helper to draw a simple lattice tramway tower
      function drawTower(topX, topY, baseY) {
        const halfTop = 8;
        const halfBase = 24;

        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(topX - halfTop, topY);
        ctx.lineTo(topX - halfBase, baseY);
        ctx.moveTo(topX + halfTop, topY);
        ctx.lineTo(topX + halfBase, baseY);
        ctx.stroke();

        // Cross-bracing
        ctx.lineWidth = 1.4;
        const steps = 4;
        for (let i = 0; i < steps; i++) {
          const f1 = i / steps;
          const f2 = (i + 1) / steps;
          const y1 = topY + (baseY - topY) * f1;
          const y2 = topY + (baseY - topY) * f2;
          const h1 = halfTop + (halfBase - halfTop) * f1;
          const h2 = halfTop + (halfBase - halfTop) * f2;
          ctx.beginPath();
          ctx.moveTo(topX - h1, y1);
          ctx.lineTo(topX + h2, y2);
          ctx.moveTo(topX + h1, y1);
          ctx.lineTo(topX - h2, y2);
          ctx.stroke();
        }

        // Cross-arm at top
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(topX - 20, topY);
        ctx.lineTo(topX + 20, topY);
        ctx.stroke();
      }

        // Helper to draw a station platform
        function drawPlatform(x, y, width, isRight) {
          ctx.fillStyle = "#334155";
          ctx.fillRect(x, y, width, 12);
          ctx.fillStyle = "#475569";
          ctx.fillRect(x + 8, y + 12, 8, 55);
          ctx.fillRect(x + width - 16, y + 12, 8, 55);

          // Simple shelter roof
          ctx.fillStyle = "#1e293b";
          ctx.strokeStyle = "#94a3b8";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x - 6, y - 34);
          ctx.lineTo(x + width + 6, y - 34);
          ctx.lineTo(x + width, y - 44);
          ctx.lineTo(x, y - 44);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Support pillars
          ctx.fillStyle = "#64748b";
          ctx.fillRect(x + 10, y - 34, 4, 34);
          ctx.fillRect(x + width - 14, y - 34, 4, 34);

          // Amber beacon light
          ctx.fillStyle = "#f59e0b";
          ctx.beginPath();
          ctx.arc(isRight ? x + 8 : x + width - 8, y - 38, 3, 0, Math.PI * 2);
          ctx.fill();
        }

        drawTower(t1Top.x, t1Top.y, 415);
        drawTower(t2Top.x, t2Top.y, 355);

        drawPlatform(22, pLeft.y + 8, 86, false);
        drawPlatform(790, pRight.y + 12, 88, true);

        // Main track cable (3 quadratic spans for slight sag)
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pLeft.x, pLeft.y);
        ctx.quadraticCurveTo((pLeft.x + t1Top.x) / 2, (pLeft.y + t1Top.y) / 2 + 12, t1Top.x, t1Top.y);
        ctx.quadraticCurveTo((t1Top.x + t2Top.x) / 2, (t1Top.y + t2Top.y) / 2 + 14, t2Top.x, t2Top.y);
        ctx.quadraticCurveTo((t2Top.x + pRight.x) / 2, (t2Top.y + pRight.y) / 2 + 10, pRight.x, pRight.y);
        ctx.stroke();

        // Secondary haul cable slightly below
        ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(pLeft.x, pLeft.y + 6);
        ctx.quadraticCurveTo((pLeft.x + t1Top.x) / 2, (pLeft.y + t1Top.y) / 2 + 19, t1Top.x, t1Top.y + 6);
        ctx.quadraticCurveTo((t1Top.x + t2Top.x) / 2, (t1Top.y + t2Top.y) / 2 + 21, t2Top.x, t2Top.y + 6);
        ctx.quadraticCurveTo((t2Top.x + pRight.x) / 2, (t2Top.y + pRight.y) / 2 + 17, pRight.x, pRight.y + 6);
        ctx.stroke();

        // Small animated gondola cabin along the cable
        state.gondolaT = (state.gondolaT + 0.0007) % 1;
        const gx = pLeft.x + (pRight.x - pLeft.x) * state.gondolaT;
        const gy = pLeft.y + (pRight.y - pLeft.y) * state.gondolaT + Math.sin(state.gondolaT * Math.PI * 3) * 5;

        ctx.save();
        ctx.translate(gx, gy);
        // Hanger arm
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 14);
        ctx.stroke();
        // Cabin body
        ctx.fillStyle = "#f59e0b";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(-12, 14, 24, 15, 4);
        ctx.fill();
        ctx.stroke();
        // Cabin window
        ctx.fillStyle = "#bae6fd";
        ctx.fillRect(-8, 17, 16, 6);
        ctx.restore();

        // Subtle dark tint so the foreground caliper & sheave stay crisp
        ctx.fillStyle = "rgba(11, 18, 32, 0.35)";
        ctx.fillRect(0, 0, w, h);
      }

      function drawMechanicalPart(part) {
        const ease = 1 - Math.pow(1 - part.slideProgress, 3);
        const slideOffsetX = (1 - ease) * -280;

        ctx.save();
        ctx.translate(slideOffsetX, 0);

        if (part.type === "sheave") {
          drawSheave(part);
        } else {
          const { centerX, centerY, outerPx } = part;
          const halfW = outerPx / 2;
          const bodyH = part.type === "roller" ? 132 : part.type === "collar" ? 108 : 96;
          const topY = centerY - bodyH / 2;

          // Subtle drop shadow
          ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
          ctx.beginPath();
          ctx.roundRect(centerX - halfW, topY + 10, outerPx, bodyH, 8);
          ctx.fill();

          // Metallic body gradient
          const bodyGrad = ctx.createLinearGradient(0, topY, 0, topY + bodyH);
          bodyGrad.addColorStop(0, "#cbd5e1");
          bodyGrad.addColorStop(0.28, "#64748b");
          bodyGrad.addColorStop(0.5, "#e2e8f0");
          bodyGrad.addColorStop(0.75, "#475569");
          bodyGrad.addColorStop(1, "#94a3b8");

          ctx.fillStyle = bodyGrad;
          ctx.strokeStyle = "#e2e8f0";
          ctx.lineWidth = 2;

          if (part.type === "bushing") {
            ctx.beginPath();
            ctx.roundRect(centerX - halfW, topY, outerPx, bodyH, 6);
            ctx.fill();
            ctx.stroke();
            // Flange bands
            ctx.fillStyle = "#334155";
            ctx.fillRect(centerX - halfW + 10, topY + 6, 12, bodyH - 12);
            ctx.fillRect(centerX + halfW - 22, topY + 6, 12, bodyH - 12);
          } else if (part.type === "collar") {
            const shoulder = outerPx * 0.14;
            ctx.beginPath();
            ctx.roundRect(centerX - halfW, topY + 14, outerPx, bodyH - 28, 6);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.roundRect(centerX - halfW + shoulder, topY, outerPx - shoulder * 2, bodyH, 6);
            ctx.fill();
            ctx.stroke();
            // Bolt holes
            ctx.fillStyle = "#0b1220";
            ctx.beginPath();
            ctx.arc(centerX - halfW + shoulder + 18, centerY, 6, 0, Math.PI * 2);
            ctx.arc(centerX + halfW - shoulder - 18, centerY, 6, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Track Roller
            ctx.beginPath();
            ctx.roundRect(centerX - halfW, topY, outerPx, bodyH, 8);
            ctx.fill();
            ctx.stroke();
            // Recessed inner band
            ctx.fillStyle = "#1e293b";
            ctx.fillRect(centerX - halfW + 18, topY + 18, outerPx - 36, bodyH - 36);
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(centerX - halfW + 18, topY + 18, outerPx - 36, bodyH - 36);
          }

          // Center axle bore
          ctx.fillStyle = "#0b1220";
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(centerX, centerY, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (state.phase === "checked") {
            const leftEdge = centerX - halfW;
            const rightEdge = centerX + halfW;
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.strokeStyle = state.lastCheck.passed ? "#22c55e" : "#ef4444";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(leftEdge, 95);
            ctx.lineTo(leftEdge, 420);
            ctx.moveTo(rightEdge, 95);
            ctx.lineTo(rightEdge, 420);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Spec badge at bottom-left of workbench
        const badgeX = 24;
        const badgeY = canvas.height - 54;
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(badgeX, badgeY, 276, 36, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`PART: ${part.name}`, badgeX + 12, badgeY + 15);
        ctx.fillStyle = "#fbbf24";
        ctx.font = "12px monospace";
        ctx.fillText(
          `SPEC: ${part.targetMm.toFixed(1)} ±${part.toleranceMm.toFixed(1)} mm`,
          badgeX + 12,
          badgeY + 29
        );

        ctx.restore();
      }

      function drawSheave(sheave) {
        const { centerX, centerY, outerPx, grooveDepthPx, spokes } = sheave;
        const outerR = outerPx / 2;
        const grooveR = outerR - grooveDepthPx * 0.45;
        const hubR = outerR * 0.24;

        ctx.save();
        ctx.translate(centerX, centerY);

        // Subtle drop shadow
        ctx.beginPath();
        ctx.arc(0, 8, outerR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
        ctx.fill();

        ctx.rotate(state.sheaveAngle);

        // Outer machined steel rim
        const rimGrad = ctx.createRadialGradient(-outerR * 0.25, -outerR * 0.25, hubR, 0, 0, outerR);
        rimGrad.addColorStop(0, "#cbd5e1");
        rimGrad.addColorStop(0.55, "#64748b");
        rimGrad.addColorStop(0.88, "#334155");
        rimGrad.addColorStop(1, "#94a3b8");

        ctx.beginPath();
        ctx.arc(0, 0, outerR, 0, Math.PI * 2);
        ctx.fillStyle = rimGrad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#e2e8f0";
        ctx.stroke();

        // Cable groove ring
        ctx.beginPath();
        ctx.arc(0, 0, grooveR, 0, Math.PI * 2);
        ctx.fillStyle = "#1e293b";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#0f172a";
        ctx.stroke();

        // Cutout web / spokes
        const innerWebR = grooveR - 10;
        ctx.beginPath();
        ctx.arc(0, 0, innerWebR, 0, Math.PI * 2);
        ctx.fillStyle = "#0f172a";
        ctx.fill();

        for (let i = 0; i < spokes; i++) {
          const a = (Math.PI * 2 * i) / spokes;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = "#475569";
          ctx.fillRect(-10, hubR - 4, 20, innerWebR - hubR + 6);
          ctx.strokeStyle = "#94a3b8";
          ctx.lineWidth = 1;
          ctx.strokeRect(-10, hubR - 4, 20, innerWebR - hubR + 6);
          ctx.restore();
        }

        // Center hub
        ctx.beginPath();
        ctx.arc(0, 0, hubR, 0, Math.PI * 2);
        ctx.fillStyle = "#64748b";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#cbd5e1";
        ctx.stroke();

        // Axle bore
        ctx.beginPath();
        ctx.arc(0, 0, hubR * 0.48, 0, Math.PI * 2);
        ctx.fillStyle = "#0b1220";
        ctx.fill();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.restore();

        // Reference guide lines on the actual sheave edges after checking
        if (state.phase === "checked") {
          const leftEdge = centerX - outerR;
          const rightEdge = centerX + outerR;
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = state.lastCheck.passed ? "#22c55e" : "#ef4444";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(leftEdge, 95);
          ctx.lineTo(leftEdge, 420);
          ctx.moveTo(rightEdge, 95);
          ctx.lineTo(rightEdge, 420);
          ctx.stroke();
          ctx.restore();
        }
      }

      function drawCaliper() {
        const beamX = BEAM_ORIGIN_X - 24;
        const beamW = MAX_SCALE_MM * PIXELS_PER_MM + 48;
        const lx = jawX(state.leftJawMm);
        const rx = jawX(state.rightJawMm);
        const measured = currentMeasurementMm();

        // Main horizontal measurement scale beam
        const beamGrad = ctx.createLinearGradient(beamX, BEAM_Y, beamX, BEAM_Y + BEAM_H);
        beamGrad.addColorStop(0, "#e2e8f0");
        beamGrad.addColorStop(0.5, "#cbd5e1");
        beamGrad.addColorStop(1, "#94a3b8");

        ctx.fillStyle = beamGrad;
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(beamX, BEAM_Y, beamW, BEAM_H, 6);
        ctx.fill();
        ctx.stroke();

        // Highlighted measurement span between the two jaws
        ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
        ctx.fillRect(lx, BEAM_Y + 2, rx - lx, BEAM_H - 4);

        // Ruler ticks (every 2 mm, medium every 10 mm, major labeled every 20 mm)
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = "#0f172a";
        ctx.font = "11px monospace";
        ctx.textAlign = "center";
        for (let mm = 0; mm <= MAX_SCALE_MM; mm += 2) {
          const tx = jawX(mm);
          const isMajor = mm % 20 === 0;
          const isMid = mm % 10 === 0;
          const tickH = isMajor ? 16 : isMid ? 11 : 6;
          ctx.lineWidth = isMajor ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(tx, BEAM_Y + BEAM_H);
          ctx.lineTo(tx, BEAM_Y + BEAM_H - tickH);
          ctx.stroke();

          if (isMajor) {
            ctx.fillText(String(mm), tx, BEAM_Y + 19);
          }
        }

        // Left adjustable jaw
        const now = performance.now();
        const leftLimitHit = state.limitHitSide === "left" && now < state.limitHitUntil;
        const leftActive = state.activeJaw === "left";
        ctx.fillStyle = "#cbd5e1";
        ctx.strokeStyle = leftLimitHit ? "#ef4444" : leftActive ? "#f59e0b" : "#334155";
        ctx.lineWidth = leftActive || leftLimitHit ? 2.8 : 2;
        ctx.beginPath();
        ctx.moveTo(lx, BEAM_Y + BEAM_H);
        ctx.lineTo(lx, 395);
        ctx.lineTo(lx - 18, 365);
        ctx.lineTo(lx - 36, 155);
        ctx.lineTo(lx - 36, BEAM_Y + BEAM_H);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Left jaw slider collar
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = leftLimitHit ? "#ef4444" : leftActive ? "#f59e0b" : "#64748b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(lx - 34, BEAM_Y - 8, 38, BEAM_H + 16, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = leftLimitHit ? "#ef4444" : "#f59e0b";
        ctx.beginPath();
        ctx.roundRect(lx - 24, BEAM_Y - 14, 18, 6, 2);
        ctx.fill();

        // Right adjustable jaw
        const rightLimitHit = state.limitHitSide === "right" && now < state.limitHitUntil;
        const rightActive = state.activeJaw === "right";
        ctx.fillStyle = "#e2e8f0";
        ctx.strokeStyle = rightLimitHit ? "#ef4444" : rightActive ? "#38bdf8" : "#334155";
        ctx.lineWidth = rightActive || rightLimitHit ? 2.8 : 2;
        ctx.beginPath();
        ctx.moveTo(rx, BEAM_Y + BEAM_H);
        ctx.lineTo(rx, 395);
        ctx.lineTo(rx + 18, 365);
        ctx.lineTo(rx + 36, 155);
        ctx.lineTo(rx + 36, BEAM_Y + BEAM_H);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Right jaw slider collar
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = rightLimitHit ? "#ef4444" : rightActive ? "#38bdf8" : "#64748b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(rx - 4, BEAM_Y - 8, 38, BEAM_H + 16, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = rightLimitHit ? "#ef4444" : "#38bdf8";
        ctx.beginPath();
        ctx.roundRect(rx + 6, BEAM_Y - 14, 18, 6, 2);
        ctx.fill();

        // Centered live measurement display above the beam between both jaws
        const midX = (lx + rx) / 2;
        const readoutW = 132;
        const readoutH = 34;
        const readoutX = Math.max(20, Math.min(canvas.width - readoutW - 20, midX - readoutW / 2));
        const readoutY = BEAM_Y - 52;

        ctx.fillStyle = "#0b1220";
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(readoutX, readoutY, readoutW, readoutH, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#38bdf8";
        ctx.font = "bold 16px monospace";
        ctx.textAlign = "center";
        ctx.fillText(`${measured.toFixed(1)} mm`, readoutX + readoutW / 2, readoutY + 23);

        // Dimension line connecting both jaw tips
        ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(lx, 412);
        ctx.lineTo(rx, 412);
        ctx.moveTo(lx, 404);
        ctx.lineTo(lx, 420);
        ctx.moveTo(rx, 404);
        ctx.lineTo(rx, 420);
        ctx.stroke();

        ctx.fillStyle = "#e2e8f0";
        ctx.font = "bold 12px monospace";
        ctx.fillText(`Δ ${measured.toFixed(1)} mm`, midX, 434);
      }

      function drawIdleMessage() {
        ctx.save();
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "bold 22px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Ready for Gondola Sheave Inspection", canvas.width / 2, 275);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "14px sans-serif";
        ctx.fillText("Click 'Start Game' below to load a cable sheave onto the workbench.", canvas.width / 2, 305);
        ctx.restore();
      }

      function render() {
        drawMountainTramwayBackground();

        if (state.sheave) {
          const lvl = currentLevel();
          if (state.sheave.slideProgress < 1) {
            state.sheave.slideProgress = Math.min(1, state.sheave.slideProgress + lvl.slideSpeed);
          }
          if (state.phase === "playing") {
            state.sheaveAngle += lvl.multiStation ? 0.0045 : 0.002;
            // Subtle gravity pull effect in Standard / Advanced modes
            if (lvl.gravityPull > 0) {
              const gPull = lvl.gravityPull;
              const halfW = state.sheave.outerPx / 2;
              state.sheave.centerX = Math.max(
                BEAM_ORIGIN_X + halfW + 10,
                Math.min(jawX(MAX_SCALE_MM) - halfW - 10, state.sheave.centerX + state.gravity.x * gPull)
              );
              state.sheave.centerY = Math.max(
                220,
                Math.min(310, state.sheave.centerY + state.gravity.y * gPull)
              );
            }
          }
          drawMechanicalPart(state.sheave);
        } else {
          drawIdleMessage();
        }

        drawCaliper();
        drawGravityBadge();
        requestAnimationFrame(render);
      }

      function drawGravityBadge() {
        const bx = canvas.width - 146;
        const by = 18;
        ctx.save();
        ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(bx, by, 128, 34, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#94a3b8";
        ctx.font = "bold 10px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("GRAVITY", bx + 10, by + 14);

        ctx.fillStyle = "#38bdf8";
        ctx.font = "bold 13px monospace";
        ctx.fillText(state.gravity.label, bx + 10, by + 28);
        ctx.restore();
      }

      updateHUD();
      render();

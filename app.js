(() => {
  "use strict";

  const SAMPLE_BOT_CODE = `// Write your own Chicken Road strategy inside decideMove(state)
// Return one of: "UP", "DOWN", "LEFT", "RIGHT", "STAY"

function decideMove(state) {
  const { chicken, goal, lanes } = state;

  // Check if moving UP is safe from obstacles on the target row
  const nextY = chicken.y - 1;
  const isSafeUp = !lanes.some(
    (obs) => obs.y === nextY && Math.abs(obs.x - chicken.x) <= 1
  );

  if (nextY >= goal.y && isSafeUp) {
    return "UP";
  }

  // Try moving horizontally toward goal if UP is blocked
  if (chicken.x < goal.x) {
    const safeRight = !lanes.some(
      (obs) => obs.y === chicken.y && obs.x === chicken.x + 1
    );
    if (safeRight) return "RIGHT";
  } else if (chicken.x > goal.x) {
    const safeLeft = !lanes.some(
      (obs) => obs.y === chicken.y && obs.x === chicken.x - 1
    );
    if (safeLeft) return "LEFT";
  }

  return "STAY";
}`;

  const GRID_COLS = 16;
  const GRID_ROWS = 9;
  const CELL_W = 640 / GRID_COLS;
  const CELL_H = 360 / GRID_ROWS;
  const VALID_MOVES = new Set(["UP", "DOWN", "LEFT", "RIGHT", "STAY"]);

  // DOM Elements
  const codeEditor = document.getElementById("codeEditor");
  const runBtn = document.getElementById("runBtn");
  const stopBtn = document.getElementById("stopBtn");
  const stepBtn = document.getElementById("stepBtn");
  const resetBtn = document.getElementById("resetBtn");
  const formatBtn = document.getElementById("formatBtn");
  const loadSampleBtn = document.getElementById("loadSampleBtn");
  const clearLogsBtn = document.getElementById("clearLogsBtn");

  const intervalInput = document.getElementById("intervalInput");
  const maxTicksInput = document.getElementById("maxTicksInput");
  const autoStopSelect = document.getElementById("autoStopSelect");
  const speedSelect = document.getElementById("speedSelect");

  const statusBadge = document.getElementById("statusBadge");
  const tickStat = document.getElementById("tickStat");
  const scoreStat = document.getElementById("scoreStat");
  const execMsStat = document.getElementById("execMsStat");
  const errorBanner = document.getElementById("errorBanner");
  const consoleOutput = document.getElementById("consoleOutput");

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // Runtime State
  let compiledStrategy = null;
  let loopTimer = null;
  let isRunning = false;

  let gameState = createInitialGameState();

  function createInitialGameState() {
    const obstacles = [];
    for (let row = 1; row < GRID_ROWS - 1; row++) {
      const dir = row % 2 === 0 ? 1 : -1;
      const speed = 0.25 + (row % 3) * 0.15;
      const startX = (row * 3) % GRID_COLS;
      obstacles.push({
        x: startX,
        y: row,
        vx: dir * speed
      });
      obstacles.push({
        x: (startX + 7) % GRID_COLS,
        y: row,
        vx: dir * speed
      });
    }

    return {
      tick: 0,
      score: 0,
      chicken: { x: Math.floor(GRID_COLS / 2), y: GRID_ROWS - 1 },
      goal: { x: Math.floor(GRID_COLS / 2), y: 0 },
      lanes: obstacles
    };
  }

  function logMessage(level, text) {
    const line = document.createElement("div");
    line.className = `log-line log-${level}`;
    const time = new Date().toLocaleTimeString();
    line.textContent = `[${time}] ${text}`;
    consoleOutput.appendChild(line);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  function showError(message) {
    errorBanner.textContent = message;
    errorBanner.classList.remove("hidden");
    setStatus("ERROR", "badge-error");
    logMessage("error", message);
  }

  function clearError() {
    errorBanner.textContent = "";
    errorBanner.classList.add("hidden");
  }

  function setStatus(label, badgeClass) {
    statusBadge.textContent = label;
    statusBadge.className = `badge ${badgeClass}`;
  }

  function compileUserCode(sourceCode) {
    clearError();
    if (typeof sourceCode !== "string" || !sourceCode.trim()) {
      throw new Error("Bot code editor is empty. Define decideMove(state).");
    }

    // Wrap user code so decideMove(state) is safely extracted without crashing host globals
    const factory = new Function(
      `"use strict";
      ${sourceCode}
      if (typeof decideMove !== "function") {
        throw new Error("Function decideMove(state) is not defined.");
      }
      return decideMove;`
    );

    return factory();
  }

  function validateCodeOnly() {
    try {
      compiledStrategy = compileUserCode(codeEditor.value);
      setStatus("VALID", "badge-running");
      logMessage("info", "Code syntax and decideMove(state) validated successfully.");
    } catch (err) {
      compiledStrategy = null;
      showError(`Validation Error: ${err.message}`);
    }
  }

  function advanceObstacles() {
    for (const obs of gameState.lanes) {
      obs.x += obs.vx;
      if (obs.x >= GRID_COLS) obs.x = 0;
      if (obs.x < 0) obs.x = GRID_COLS - 1;
    }
  }

  function checkCollision() {
    return gameState.lanes.some(
      (obs) => obs.y === gameState.chicken.y && Math.abs(obs.x - gameState.chicken.x) < 0.65
    );
  }

  function executeSingleTick() {
    const maxTicks = Math.max(1, Number(maxTicksInput.value) || 2000);
    if (gameState.tick >= maxTicks) {
      stopBot(`Reached max ticks limit (${maxTicks}).`);
      return;
    }

    const startPerf = performance.now();
    let move = "STAY";

    try {
      if (!compiledStrategy) {
        compiledStrategy = compileUserCode(codeEditor.value);
      }

      // Provide a cloned snapshot so user code cannot corrupt internal engine references
      const snapshot = {
        tick: gameState.tick,
        score: gameState.score,
        chicken: { ...gameState.chicken },
        goal: { ...gameState.goal },
        lanes: gameState.lanes.map((l) => ({
          x: Math.round(l.x),
          y: l.y,
          vx: l.vx
        }))
      };

      const rawMove = compiledStrategy(snapshot);
      if (typeof rawMove !== "string" || !VALID_MOVES.has(rawMove)) {
        throw new Error(
          `Invalid move "${String(rawMove)}". Expected one of: UP, DOWN, LEFT, RIGHT, STAY.`
        );
      }
      move = rawMove;
    } catch (err) {
      const elapsed = (performance.now() - startPerf).toFixed(2);
      execMsStat.textContent = `${elapsed} ms`;
      showError(`Runtime Error at tick ${gameState.tick}: ${err.message}`);
      if (autoStopSelect.value === "true") {
        stopBot("Stopped due to bot error.");
      }
      return;
    }

    // Apply validated move
    if (move === "UP") gameState.chicken.y = Math.max(0, gameState.chicken.y - 1);
    if (move === "DOWN") gameState.chicken.y = Math.min(GRID_ROWS - 1, gameState.chicken.y + 1);
    if (move === "LEFT") gameState.chicken.x = Math.max(0, gameState.chicken.x - 1);
    if (move === "RIGHT") gameState.chicken.x = Math.min(GRID_COLS - 1, gameState.chicken.x + 1);

    advanceObstacles();
    gameState.tick += 1;

    if (checkCollision()) {
      logMessage("warn", `Collision at tick ${gameState.tick}! Resetting chicken to start row.`);
      gameState.chicken.x = Math.floor(GRID_COLS / 2);
      gameState.chicken.y = GRID_ROWS - 1;
      gameState.score = Math.max(0, gameState.score - 10);
    } else if (
      gameState.chicken.x === gameState.goal.x &&
      gameState.chicken.y === gameState.goal.y
    ) {
      gameState.score += 100;
      logMessage("info", `Goal reached! Score is now ${gameState.score}.`);
      gameState.chicken.x = Math.floor(GRID_COLS / 2);
      gameState.chicken.y = GRID_ROWS - 1;
    } else {
      gameState.score += 1;
    }

    const elapsed = (performance.now() - startPerf).toFixed(2);
    execMsStat.textContent = `${elapsed} ms`;
    updateStats();
    renderArena();
  }

  function startBot() {
    if (isRunning) return;
    try {
      compiledStrategy = compileUserCode(codeEditor.value);
    } catch (err) {
      showError(`Cannot Start Bot: ${err.message}`);
      return;
    }

    isRunning = true;
    runBtn.disabled = true;
    stopBtn.disabled = false;
    setStatus("RUNNING", "badge-running");
    logMessage("info", "Bot execution started.");

    const intervalMs = Math.max(1, Number(intervalInput.value) || 16);
    const speedMult = Math.max(1, Number(speedSelect.value) || 1);

    loopTimer = window.setInterval(() => {
      for (let i = 0; i < speedMult; i++) {
        if (!isRunning) break;
        executeSingleTick();
      }
    }, intervalMs);
  }

  function stopBot(reason = "Bot stopped by user.") {
    if (loopTimer !== null) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    const wasRunning = isRunning;
    isRunning = false;
    runBtn.disabled = false;
    stopBtn.disabled = true;
    if (wasRunning) {
      setStatus("IDLE", "badge-idle");
      logMessage("info", reason);
    }
  }

  function resetArena() {
    stopBot("Arena reset.");
    gameState = createInitialGameState();
    clearError();
    updateStats();
    renderArena();
  }

  function updateStats() {
    tickStat.textContent = String(gameState.tick);
    scoreStat.textContent = String(gameState.score);
  }

  function renderArena() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Road lanes
    for (let r = 0; r < GRID_ROWS; r++) {
      ctx.fillStyle = r === 0 ? "#14532d" : r === GRID_ROWS - 1 ? "#1e3a8a" : r % 2 === 0 ? "#111827" : "#1f2937";
      ctx.fillRect(0, r * CELL_H, canvas.width, CELL_H);
    }

    // Grid lines
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let c = 0; c <= GRID_COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * CELL_W, 0);
      ctx.lineTo(c * CELL_W, canvas.height);
      ctx.stroke();
    }

    // Goal marker
    ctx.fillStyle = "#22c55e";
    ctx.fillRect(
      gameState.goal.x * CELL_W + 6,
      gameState.goal.y * CELL_H + 6,
      CELL_W - 12,
      CELL_H - 12
    );

    // Obstacles
    ctx.fillStyle = "#ef4444";
    for (const obs of gameState.lanes) {
      ctx.fillRect(obs.x * CELL_W + 5, obs.y * CELL_H + 7, CELL_W - 10, CELL_H - 14);
    }

    // Chicken ("N" bot marker)
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(
      gameState.chicken.x * CELL_W + CELL_W / 2,
      gameState.chicken.y * CELL_H + CELL_H / 2,
      Math.min(CELL_W, CELL_H) * 0.36,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Event Listeners
  runBtn.addEventListener("click", startBot);
  stopBtn.addEventListener("click", () => stopBot("Bot stopped."));
  stepBtn.addEventListener("click", () => {
    if (!isRunning) executeSingleTick();
  });
  resetBtn.addEventListener("click", resetArena);
  formatBtn.addEventListener("click", validateCodeOnly);
  loadSampleBtn.addEventListener("click", () => {
    codeEditor.value = SAMPLE_BOT_CODE;
    validateCodeOnly();
  });
  clearLogsBtn.addEventListener("click", () => {
    consoleOutput.innerHTML = "";
    clearError();
  });

  // Global uncaught error safety net
  window.addEventListener("error", (event) => {
    showError(`Unhandled Window Error: ${event.message || "Unknown error"}`);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
    showError(`Unhandled Promise Rejection: ${reason}`);
  });

  // Initialization
  codeEditor.value = SAMPLE_BOT_CODE;
  updateStats();
  renderArena();
  logMessage("info", "N — Chicken Road Bot Studio ready on PC.");
})();

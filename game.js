const MAP_W = 75;
const MAP_H = 30;
const VIEW_W = 34;
const VIEW_H = 19;
const TILE_SIZE = 28;
const TURN_SECONDS = 60;
const MAX_MOVE = 10;

// Заміни на свою адресу з Render, наприклад: "wss://canyon-warriors.onrender.com"
const WS_SERVER_URL = "wss://ВСТАВ_СЮДИ_АДРЕСУ.onrender.com";

const grid = Array.from({ length: MAP_H }, () => new Uint8Array(MAP_W));
const droppedGold = new Map();

const TEAM_ORDER_1V1 = ["blue", "red"];
const TEAM_ORDER_1V3 = ["blue", "red", "yellow", "green"];

const TEAM_META = {
  blue: { label: "Синій", hex: "#2563eb", slotClass: "slot-blue" },
  red: { label: "Червоний", hex: "#dc2626", slotClass: "slot-red" },
  yellow: { label: "Жовтий", hex: "#eab308", slotClass: "slot-yellow" },
  green: { label: "Зелений", hex: "#16a34a", slotClass: "slot-green" }
};

const ITEMS = {
  sword: { id: "sword", slot: "weapon", icon: "⚔", name: "Меч", cost: 4, statLabel: "Урон 5", rangeLabel: "Дальність 3", dmgMin: 5, dmgMax: 5, range: 3 },
  glaive: { id: "glaive", slot: "weapon", icon: "🌀", name: "Глефа", cost: 8, statLabel: "Урон 6 (коло)", rangeLabel: "Дальність 3", dmgMin: 6, dmgMax: 6, range: 3, radius: 3 },
  spear: { id: "spear", slot: "weapon", icon: "🔱", name: "Спис", cost: 10, statLabel: "Урон 6", rangeLabel: "Дальність 6", dmgMin: 6, dmgMax: 6, range: 6 },
  pickaxe: { id: "pickaxe", slot: "weapon", icon: "⛏", name: "Кайло", cost: 6, statLabel: "Урон 3 (+2 зол.)", rangeLabel: "Дальність 3", dmgMin: 3, dmgMax: 3, range: 3, bonusGold: 2 },
  bow: { id: "bow", slot: "weapon", icon: "🏹", name: "Лук", cost: 8, statLabel: "Урон 4–6", rangeLabel: "Дальність 12", dmgMin: 4, dmgMax: 6, range: 12, ranged: true },
  shield: { id: "shield", slot: "armor", icon: "🔰", name: "Щит", cost: 5, statLabel: "Захист -1", rangeLabel: "Броня", block: 1 },
  lightArmor: { id: "lightArmor", slot: "armor", icon: "🛡", name: "Легка броня", cost: 6, statLabel: "Захист -1", rangeLabel: "Броня", block: 1 },
  chainmail: { id: "chainmail", slot: "armor", icon: "🛡️", name: "Кольчуга", cost: 10, statLabel: "Захист -2", rangeLabel: "Броня", block: 2 }
};

const CASTLE_BLUE_CLASSIC = { x: Math.floor(MAP_W / 2) - 2, y: MAP_H - 7, size: 5 };
const CASTLE_RED_CLASSIC = { x: Math.floor(MAP_W / 2) - 2, y: 2, size: 5 };

const CASTLES_1V3 = {
  yellow: { x: 2, y: 2, size: 5 },
  red: { x: MAP_W - 7, y: 2, size: 5 },
  blue: { x: 2, y: MAP_H - 7, size: 5 },
  green: { x: MAP_W - 7, y: MAP_H - 7, size: 5 }
};

const clientId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
const seenMessageIds = new Set();

const lobbyState = {
  mode: "online_1v1",
  isHost: true,
  roomId: "canyon-room-1",
  hubName: "Каньйон",
  role: "blue",
  myName: "Гравець",
  myNameConfirmed: true,
  names: { blue: "Синій", red: "Червоний", yellow: "Жовтий", green: "Зелений" },
  gameStarted: false
};

let wsSocket = null;
let wsReconnectTimer = null;
let wsHeartbeatTimer = null;
let turnTimerId = null;
let actionMode = "move"; // "move" | "attack"
let state = {};

const canvas = document.getElementById("game-canvas");
const ctx = canvas ? canvas.getContext("2d") : null;

function byId(id) {
  return document.getElementById(id);
}

function getActiveTeams() {
  return lobbyState.mode === "online_1v3" ? TEAM_ORDER_1V3 : TEAM_ORDER_1V1;
}

function getActiveCastles() {
  return lobbyState.mode === "online_1v3"
    ? CASTLES_1V3
    : { blue: CASTLE_BLUE_CLASSIC, red: CASTLE_RED_CLASSIC };
}

function isOnlineMode() {
  return lobbyState.mode === "online_1v1" || lobbyState.mode === "online_1v3";
}

function getTeamDisplayName(team) {
  return (lobbyState.names && lobbyState.names[team]) || (TEAM_META[team] && TEAM_META[team].label) || team;
}

function canControlCurrentTurn() {
  if (!state || state.winner || state.isTransitioning) return false;
  if (!isOnlineMode()) return true;
  return state.currentTeam === lobbyState.role;
}

function getMyCamera() {
  if (!state.cameras) return { x: 0, y: 0 };
  const camKey = isOnlineMode() ? lobbyState.role : "shared";
  if (!state.cameras[camKey]) state.cameras[camKey] = { x: 0, y: 0 };
  return state.cameras[camKey];
}

function setMyCamera(x, y) {
  const cam = getMyCamera();
  cam.x = Math.max(0, Math.min(MAP_W - VIEW_W, x));
  cam.y = Math.max(0, Math.min(MAP_H - VIEW_H, y));
}

function getSelectedUnit() {
  if (!state || !Array.isArray(state.units)) return null;
  return state.units.find(u => u.id === state.selectedUnitId && u.hp > 0) || null;
}

function isInAnyCastle(x, y) {
  return Object.values(getActiveCastles()).some(
    c => x >= c.x && x < c.x + c.size && y >= c.y && y < c.y + c.size
  );
}

function getUnitAt(x, y) {
  return (state.units || []).find(u => u.hp > 0 && u.x === x && u.y === y) || null;
}

function chebyshevDist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function createTeamUnits(teamId, castle, baseColor) {
  const coords = [];
  for (let dy = 0; dy < castle.size; dy++) {
    for (let dx = 0; dx < castle.size; dx++) {
      coords.push({ x: castle.x + dx, y: castle.y + dy });
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [coords[i], coords[j]] = [coords[j], coords[i]];
  }
  return [0, 1, 2, 3].map(idx => ({
    id: `${teamId}_u${idx}`,
    owner: teamId,
    name: `Воїн ${idx + 1}`,
    x: coords[idx].x,
    y: coords[idx].y,
    hp: 10,
    maxHp: 10,
    color: baseColor,
    weapon: null,
    armor: null,
    movedThisTurn: 0,
    actedThisTurn: false
  }));
}

function generateCanyonMap() {
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      grid[y][x] = 1; // 1 = скеля, 0 = прохід
    }
  }
  droppedGold.clear();

  const lanes = [
    { cx: MAP_W * 0.24, halfW: 6, freq: 0.14, amp: 2.2 },
    { cx: MAP_W * 0.50, halfW: 7, freq: 0.12, amp: 2.5 },
    { cx: MAP_W * 0.76, halfW: 6, freq: 0.15, amp: 2.0 }
  ];

  for (let y = 2; y < MAP_H - 2; y++) {
    for (const lane of lanes) {
      const wave = Math.sin(y * lane.freq) * lane.amp + Math.cos(y * 0.08) * 1.1;
      const center = lane.cx + wave;
      const hw = lane.halfW + Math.sin(y * 0.18) * 1.0;
      for (let x = Math.max(1, Math.floor(center - hw)); x <= Math.min(MAP_W - 2, Math.ceil(center + hw)); x++) {
        grid[y][x] = 0;
      }
    }
  }

  for (const baseY of [8, 15, 22]) {
    for (let x = Math.floor(MAP_W * 0.18); x <= Math.floor(MAP_W * 0.82); x++) {
      const cy = Math.round(baseY + Math.sin(x * 0.16) * 1.4);
      const hw = 4 + Math.round(Math.cos(x * 0.11) * 1.0);
      for (let y = Math.max(2, cy - hw); y <= Math.min(MAP_H - 3, cy + hw); y++) {
        grid[y][x] = 0;
      }
    }
  }

  for (const c of Object.values(getActiveCastles())) {
    for (let y = c.y - 1; y < c.y + c.size + 1; y++) {
      for (let x = c.x - 1; x < c.x + c.size + 1; x++) {
        if (x >= 1 && x < MAP_W - 1 && y >= 1 && y < MAP_H - 1) {
          grid[y][x] = 0;
        }
      }
    }
  }

  for (let i = 0; i < 12; i++) {
    const gx = 4 + Math.floor(Math.random() * (MAP_W - 8));
    const gy = 3 + Math.floor(Math.random() * (MAP_H - 6));
    if (grid[gy][gx] === 0 && !isInAnyCastle(gx, gy) && !getUnitAt(gx, gy)) {
      droppedGold.set(`${gx},${gy}`, 2);
    }
  }
}

function serializeGameState() {
  return {
    mode: lobbyState.mode,
    hubName: lobbyState.hubName,
    names: { ...lobbyState.names },
    gridRows: grid.map(row => Array.from(row)),
    droppedGoldEntries: Array.from(droppedGold.entries()),
    stepNumber: state.stepNumber,
    currentTeam: state.currentTeam,
    teamSteps: { ...state.teamSteps },
    gold: { ...state.gold },
    units: JSON.parse(JSON.stringify(state.units)),
    selectedUnitId: state.selectedUnitId,
    timeLeft: state.timeLeft,
    isTransitioning: state.isTransitioning,
    winner: state.winner
  };
}

function applyGameStateFromNetwork(payload) {
  if (!payload || !payload.gridRows) return;
  const wasStarted = lobbyState.gameStarted;
  if (payload.mode) lobbyState.mode = payload.mode;
  if (payload.hubName) lobbyState.hubName = payload.hubName;
  if (payload.names) lobbyState.names = { ...lobbyState.names, ...payload.names };

  for (let y = 0; y < MAP_H; y++) {
    if (payload.gridRows[y]) {
      for (let x = 0; x < MAP_W; x++) {
        grid[y][x] = payload.gridRows[y][x];
      }
    }
  }

  droppedGold.clear();
  if (Array.isArray(payload.droppedGoldEntries)) {
    for (const [k, v] of payload.droppedGoldEntries) droppedGold.set(k, v);
  }

  const prevCams = state.cameras || {
    shared: { x: 0, y: 0 },
    blue: { x: 0, y: 0 },
    red: { x: 0, y: 0 },
    yellow: { x: 0, y: 0 },
    green: { x: 0, y: 0 }
  };

  state = {
    stepNumber: payload.stepNumber || 1,
    currentTeam: payload.currentTeam || "blue",
    teamSteps: payload.teamSteps || {},
    gold: payload.gold || {},
    units: payload.units || [],
    selectedUnitId: payload.selectedUnitId || null,
    timeLeft: payload.timeLeft ?? TURN_SECONDS,
    isTransitioning: Boolean(payload.isTransitioning),
    winner: payload.winner || null,
    cameras: prevCams
  };

  if (!wasStarted) {
    lobbyState.gameStarted = true;
    const lobbyEl = byId("lobby-screen");
    const appEl = byId("app");
    if (lobbyEl) lobbyEl.classList.add("hidden");
    if (appEl) appEl.classList.remove("hidden");
    const myFirstUnit = state.units.find(u => u.owner === lobbyState.role && u.hp > 0);
    if (myFirstUnit) {
      setMyCamera(myFirstUnit.x - Math.floor(VIEW_W / 2), myFirstUnit.y - Math.floor(VIEW_H / 2));
    }
  }

  const pauseEl = byId("pause-overlay");
  if (pauseEl) pauseEl.classList.toggle("hidden", !state.isTransitioning);

  if (state.winner) {
    showGameOver(state.winner === "draw" ? "Нічия!" : `Переміг ${getTeamDisplayName(state.winner)}!`);
  } else {
    const overEl = byId("game-over-banner");
    if (overEl) overEl.classList.add("hidden");
  }

  renderAll();
}

function sendRoomPacket(packet) {
  if (!lobbyState.roomId) return;
  const fullPacket = {
    ...packet,
    _pid: `${clientId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    _sender: clientId,
    roomId: lobbyState.roomId
  };
  seenMessageIds.add(fullPacket._pid);
  if (wsSocket && wsSocket.readyState === WebSocket.OPEN) {
    try { wsSocket.send(JSON.stringify(fullPacket)); } catch (_) {}
  }
}

function broadcastGameState() {
  if (!isOnlineMode()) return;
  sendRoomPacket({ type: "GAME_SYNC", state: serializeGameState() });
}

function connectWebSocketForRoom(roomId) {
  if (!roomId || !WS_SERVER_URL || WS_SERVER_URL.includes("ВСТАВ_СЮДИ_АДРЕСУ")) return;
  if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
  if (wsHeartbeatTimer) clearInterval(wsHeartbeatTimer);
  if (wsSocket) {
    try { wsSocket.close(); } catch (_) {}
    wsSocket = null;
  }

  try {
    wsSocket = new WebSocket(WS_SERVER_URL);
  } catch (_) {
    wsReconnectTimer = setTimeout(() => connectWebSocketForRoom(roomId), 2000);
    return;
  }

  wsSocket.addEventListener("open", () => {
    try {
      wsSocket.send(JSON.stringify({ type: "HELLO", roomId, _sender: clientId }));
    } catch (_) {}

    if (lobbyState.isHost && lobbyState.gameStarted && state && state.units) {
      broadcastGameState();
    }

    wsHeartbeatTimer = setInterval(() => {
      if (wsSocket && wsSocket.readyState === WebSocket.OPEN && lobbyState.roomId) {
        try {
          wsSocket.send(JSON.stringify({ type: "PING", roomId: lobbyState.roomId, _sender: clientId }));
        } catch (_) {}
      }
    }, 20000);
  });

  wsSocket.addEventListener("message", (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch (_) { return; }
    if (!msg || msg._sender === clientId) return;
    if (msg._pid && seenMessageIds.has(msg._pid)) return;
    if (msg._pid) seenMessageIds.add(msg._pid);
    if (msg.type === "GAME_SYNC" && msg.state) {
      applyGameStateFromNetwork(msg.state);
    }
  });

  wsSocket.addEventListener("close", () => {
    if (wsHeartbeatTimer) clearInterval(wsHeartbeatTimer);
    if (lobbyState.roomId === roomId) {
      wsReconnectTimer = setTimeout(() => connectWebSocketForRoom(roomId), 2000);
    }
  });

  wsSocket.addEventListener("error", () => {});
}

function showGameOver(text) {
  const banner = byId("game-over-banner");
  const label = byId("game-over-text");
  if (label) label.textContent = text;
  if (banner) banner.classList.remove("hidden");
}

function checkWinner() {
  const aliveTeams = getActiveTeams().filter(t =>
    state.units.some(u => u.owner === t && u.hp > 0)
  );
  if (aliveTeams.length === 1) {
    state.winner = aliveTeams[0];
    return true;
  }
  if (aliveTeams.length === 0) {
    state.winner = "draw";
    return true;
  }
  return false;
}

function endTurn() {
  if (!canControlCurrentTurn()) return;
  const teams = getActiveTeams();
  const idx = teams.indexOf(state.currentTeam);
  const nextTeam = teams[(idx + 1) % teams.length];

  state.currentTeam = nextTeam;
  if (idx + 1 >= teams.length) {
    state.stepNumber = (state.stepNumber || 1) + 1;
  }
  state.timeLeft = TURN_SECONDS;
  actionMode = "move";

  for (const u of state.units) {
    u.movedThisTurn = 0;
    u.actedThisTurn = false;
  }

  const nextUnit = state.units.find(u => u.owner === nextTeam && u.hp > 0);
  state.selectedUnitId = nextUnit ? nextUnit.id : null;
  if (nextUnit) {
    setMyCamera(nextUnit.x - Math.floor(VIEW_W / 2), nextUnit.y - Math.floor(VIEW_H / 2));
  }

  broadcastGameState();
  renderAll();
}

function moveOrMineTo(tx, ty) {
  if (!canControlCurrentTurn()) return;
  if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) return;

  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam) return;
  if (unit.movedThisTurn >= MAX_MOVE) return;

  const dist = chebyshevDist(unit, { x: tx, y: ty });
  if (dist === 0 || dist > 1) return; // покроковий рух на 1 клітинку

  const occupant = getUnitAt(tx, ty);
  if (occupant) return;

  if (grid[ty][tx] === 1) {
    // Розбиваємо скелю
    grid[ty][tx] = 0;
    unit.movedThisTurn += 1;
    state.teamSteps[state.currentTeam] = (state.teamSteps[state.currentTeam] || 0) + 1;
    if (Math.random() < 0.25) {
      droppedGold.set(`${tx},${ty}`, 1);
    }
    broadcastGameState();
    renderAll();
    return;
  }

  unit.x = tx;
  unit.y = ty;
  unit.movedThisTurn += 1;
  state.teamSteps[state.currentTeam] = (state.teamSteps[state.currentTeam] || 0) + 1;

  const key = `${tx},${ty}`;
  if (droppedGold.has(key)) {
    const amount = droppedGold.get(key);
    droppedGold.delete(key);
    state.gold[state.currentTeam] = (state.gold[state.currentTeam] || 0) + amount;
  }

  setMyCamera(unit.x - Math.floor(VIEW_W / 2), unit.y - Math.floor(VIEW_H / 2));
  broadcastGameState();
  renderAll();
}

function attackTarget(tx, ty) {
  if (!canControlCurrentTurn()) return;
  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam || unit.actedThisTurn) return;

  const weapon = unit.weapon ? ITEMS[unit.weapon] : null;
  const range = weapon ? weapon.range : 1;
  const dist = chebyshevDist(unit, { x: tx, y: ty });
  if (dist > range) return;

  const hitTargets = [];
  if (weapon && weapon.radius) {
    for (const u of state.units) {
      if (u.hp > 0 && u.owner !== unit.owner && chebyshevDist({ x: tx, y: ty }, u) <= weapon.radius) {
        hitTargets.push(u);
      }
    }
  } else {
    const target = getUnitAt(tx, ty);
    if (target && target.owner !== unit.owner) hitTargets.push(target);
  }

  if (hitTargets.length === 0) return;

  const baseMin = weapon ? weapon.dmgMin : 2;
  const baseMax = weapon ? weapon.dmgMax : 2;

  for (const target of hitTargets) {
    const rawDmg = baseMin + Math.floor(Math.random() * (baseMax - baseMin + 1));
    const armor = target.armor ? ITEMS[target.armor] : null;
    const block = armor ? armor.block : 0;
    const finalDmg = Math.max(1, rawDmg - block);
    target.hp = Math.max(0, target.hp - finalDmg);
    if (weapon && weapon.bonusGold) {
      state.gold[unit.owner] = (state.gold[unit.owner] || 0) + weapon.bonusGold;
    }
  }

  unit.actedThisTurn = true;
  actionMode = "move";
  checkWinner();
  broadcastGameState();
  renderAll();
}

function buyItem(itemId) {
  if (!canControlCurrentTurn()) return;
  const item = ITEMS[itemId];
  const unit = getSelectedUnit();
  if (!item || !unit || unit.owner !== state.currentTeam) return;

  const currentGold = state.gold[state.currentTeam] || 0;
  if (currentGold < item.cost) return;

  state.gold[state.currentTeam] = currentGold - item.cost;
  if (item.slot === "weapon") unit.weapon = item.id;
  if (item.slot === "armor") unit.armor = item.id;

  broadcastGameState();
  renderAll();
}

function renderShop() {
  const shopEl = byId("shop-items");
  if (!shopEl) return;
  const unit = getSelectedUnit();
  const teamGold = (state.gold && state.gold[state.currentTeam]) || 0;

  shopEl.innerHTML = Object.values(ITEMS).map(item => {
    const canAfford = canControlCurrentTurn() && unit && teamGold >= item.cost;
    return `<button class="shop-btn" ${canAfford ? "" : "disabled"} onclick="buyItem('${item.id}')">${item.icon} ${item.name} (${item.cost} зол.) — ${item.statLabel}</button>`;
  }).join("");
}

function renderHud() {
  const turnEl = byId("turn-info");
  const goldEl = byId("gold-info");
  const timerEl = byId("timer-info");
  const unitEl = byId("unit-info");

  if (turnEl) {
    turnEl.textContent = `Хід ${state.stepNumber || 1}: ${getTeamDisplayName(state.currentTeam)} (${canControlCurrentTurn() ? "Ваш хід" : "Очікування"})`;
  }
  if (goldEl) {
    goldEl.textContent = `Золото: ${(state.gold && state.gold[state.currentTeam]) || 0}`;
  }
  if (timerEl) {
    timerEl.textContent = `Час: ${state.timeLeft ?? TURN_SECONDS}с`;
  }
  if (unitEl) {
    const u = getSelectedUnit();
    if (u) {
      const w = u.weapon ? ITEMS[u.weapon].name : "Кулаки";
      const a = u.armor ? ITEMS[u.armor].name : "Без броні";
      unitEl.textContent = `${u.name} | HP: ${u.hp}/${u.maxHp} | Кроки: ${u.movedThisTurn}/${MAX_MOVE} | Зброя: ${w} | ${a}`;
    } else {
      unitEl.textContent = "Юніта не обрано";
    }
  }
  renderShop();
}

function renderCanvas() {
  if (!canvas || !ctx) return;
  canvas.width = VIEW_W * TILE_SIZE;
  canvas.height = VIEW_H * TILE_SIZE;

  const cam = getMyCamera();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let vy = 0; vy < VIEW_H; vy++) {
    for (let vx = 0; vx < VIEW_W; vx++) {
      const mx = cam.x + vx;
      const my = cam.y + vy;
      if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H) continue;

      const px = vx * TILE_SIZE;
      const py = vy * TILE_SIZE;

      ctx.fillStyle = grid[my][mx] === 1 ? "#4b5563" : "#d6c7a1";
      ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

      ctx.strokeStyle = "rgba(0,0,0,0.12)";
      ctx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);

      if (droppedGold.has(`${mx},${my}`)) {
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(px + TILE_SIZE / 2, py + TILE_SIZE / 2, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  for (const [team, c] of Object.entries(getActiveCastles())) {
    const sx = (c.x - cam.x) * TILE_SIZE;
    const sy = (c.y - cam.y) * TILE_SIZE;
    ctx.strokeStyle = TEAM_META[team] ? TEAM_META[team].hex : "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, c.size * TILE_SIZE, c.size * TILE_SIZE);
    ctx.lineWidth = 1;
  }

  const selected = getSelectedUnit();
  for (const u of state.units || []) {
    if (u.hp <= 0) continue;
    const sx = (u.x - cam.x) * TILE_SIZE;
    const sy = (u.y - cam.y) * TILE_SIZE;
    if (sx < -TILE_SIZE || sy < -TILE_SIZE || sx > canvas.width || sy > canvas.height) continue;

    ctx.fillStyle = u.color || (TEAM_META[u.owner] && TEAM_META[u.owner].hex) || "#3b82f6";
    ctx.beginPath();
    ctx.arc(sx + TILE_SIZE / 2, sy + TILE_SIZE / 2, TILE_SIZE * 0.36, 0, Math.PI * 2);
    ctx.fill();

    if (selected && selected.id === u.id) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    ctx.fillStyle = "#111827";
    ctx.fillRect(sx + 3, sy - 6, TILE_SIZE - 6, 4);
    ctx.fillStyle = "#22c55e";
    ctx.fillRect(sx + 3, sy - 6, Math.max(0, ((TILE_SIZE - 6) * u.hp) / u.maxHp), 4);
  }
}

function renderAll() {
  renderHud();
  renderCanvas();
}

function initGame(skipBroadcast = false) {
  const teams = getActiveTeams();
  const castles = getActiveCastles();
  generateCanyonMap();

  const allUnits = [];
  const goldMap = {};
  const stepsMap = {};

  for (const t of teams) {
    goldMap[t] = 3;
    stepsMap[t] = 0;
    allUnits.push(...createTeamUnits(t, castles[t], TEAM_META[t].hex));
  }

  const firstUnit = allUnits[0];
  const initX = firstUnit ? Math.max(0, Math.min(MAP_W - VIEW_W, firstUnit.x - Math.floor(VIEW_W / 2))) : 0;
  const initY = firstUnit ? Math.max(0, Math.min(MAP_H - VIEW_H, firstUnit.y - Math.floor(VIEW_H / 2))) : 0;

  state = {
    stepNumber: 1,
    currentTeam: teams[0],
    teamSteps: stepsMap,
    gold: goldMap,
    units: allUnits,
    selectedUnitId: firstUnit ? firstUnit.id : null,
    timeLeft: TURN_SECONDS,
    isTransitioning: false,
    winner: null,
    cameras: {
      shared: { x: initX, y: initY },
      blue: { x: initX, y: initY },
      red: { x: initX, y: initY },
      yellow: { x: initX, y: initY },
      green: { x: initX, y: initY }
    }
  };

  lobbyState.gameStarted = true;
  if (turnTimerId) clearInterval(turnTimerId);
  turnTimerId = setInterval(() => {
    if (!state || state.winner || state.isTransitioning) return;
    if (state.timeLeft > 0) {
      state.timeLeft -= 1;
      renderHud();
    } else if (canControlCurrentTurn()) {
      endTurn();
    }
  }, 1000);

  if (lobbyState.roomId) {
    connectWebSocketForRoom(lobbyState.roomId);
  }
  if (!skipBroadcast) {
    broadcastGameState();
  }
  renderAll();
}

if (canvas) {
  canvas.addEventListener("click", (e) => {
    const cam = getMyCamera();
    const rect = canvas.getBoundingClientRect();
    const vx = Math.floor(((e.clientX - rect.left) / rect.width) * VIEW_W);
    const vy = Math.floor(((e.clientY - rect.top) / rect.height) * VIEW_H);
    const mx = cam.x + vx;
    const my = cam.y + vy;

    const clickedUnit = getUnitAt(mx, my);
    if (clickedUnit && clickedUnit.owner === state.currentTeam && (!isOnlineMode() || clickedUnit.owner === lobbyState.role)) {
      state.selectedUnitId = clickedUnit.id;
      renderAll();
      return;
    }

    if (actionMode === "attack") {
      attackTarget(mx, my);
    } else {
      moveOrMineTo(mx, my);
    }
  });
}

window.addEventListener("keydown", (e) => {
  const unit = getSelectedUnit();
  if (!unit || !canControlCurrentTurn()) return;
  let dx = 0, dy = 0;
  if (e.key === "ArrowUp" || e.key.toLowerCase() === "w") dy = -1;
  else if (e.key === "ArrowDown" || e.key.toLowerCase() === "s") dy = 1;
  else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "a") dx = -1;
  else if (e.key === "ArrowRight" || e.key.toLowerCase() === "d") dx = 1;
  else if (e.key.toLowerCase() === "f") {
    actionMode = actionMode === "attack" ? "move" : "attack";
    renderHud();
    return;
  } else if (e.key === "Enter") {
    endTurn();
    return;
  } else {
    return;
  }

  e.preventDefault();
  moveOrMineTo(unit.x + dx, unit.y + dy);
});

window.addEventListener("DOMContentLoaded", () => {
  const startBtn = byId("start-game-btn");
  if (startBtn) {
    startBtn.addEventListener("click", () => {
      const lobbyEl = byId("lobby-screen");
      const appEl = byId("app");
      if (lobbyEl) lobbyEl.classList.add("hidden");
      if (appEl) appEl.classList.remove("hidden");
      initGame(false);
    });
  }

  const endTurnBtn = byId("end-turn-btn");
  if (endTurnBtn) endTurnBtn.addEventListener("click", endTurn);

  const atkBtn = byId("attack-mode-btn");
  if (atkBtn) {
    atkBtn.addEventListener("click", () => {
      actionMode = actionMode === "attack" ? "move" : "attack";
      renderHud();
    });
  }

  // Якщо лобі немає або воно вже приховане — запускаємо одразу
  if (!byId("lobby-screen")) {
    initGame(false);
  }
});
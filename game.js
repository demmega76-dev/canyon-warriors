const MAP_W = 75;
const MAP_H = 30;
const VIEW_W = 34;
const VIEW_H = 19;
const TURN_SECONDS = 60;
const MAX_MOVE = 10;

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
  sword: {
    id: "sword",
    slot: "weapon",
    icon: "⚔",
    name: "Меч",
    cost: 4,
    statLabel: "Урон 5",
    rangeLabel: "Дальність 3",
    maxDur: Infinity
  },
  glaive: {
    id: "glaive",
    slot: "weapon",
    icon: "🌀",
    name: "Глефа",
    cost: 8,
    statLabel: "Урон 6 (коло)",
    rangeLabel: "Дальність 3",
    radius: 3,
    maxDur: Infinity
  },
  spear: {
    id: "spear",
    slot: "weapon",
    icon: "🔱",
    name: "Спис",
    cost: 10,
    statLabel: "Урон 6",
    rangeLabel: "Дальність 6",
    maxDur: Infinity
  },
  pickaxe: {
    id: "pickaxe",
    slot: "weapon",
    icon: "⛏",
    name: "Кайло",
    cost: 6,
    statLabel: "Урон 3 (+2 зол.)",
    rangeLabel: "Дальність 3",
    maxDur: Infinity
  },
  bow: {
    id: "bow",
    slot: "weapon",
    icon: "🏹",
    name: "Лук",
    cost: 8,
    statLabel: "Урон 4–6 (∞)",
    rangeLabel: "Дальність 12",
    maxDur: Infinity
  },
  shield: {
    id: "shield",
    slot: "armor",
    icon: "🔰",
    name: "Щит",
    cost: 5,
    statLabel: "Захист -1",
    rangeLabel: "Броня",
    block: 1
  },
  lightArmor: {
    id: "lightArmor",
    slot: "armor",
    icon: "🛡",
    name: "Легка броня",
    cost: 6,
    statLabel: "Захист -1",
    rangeLabel: "Броня",
    block: 1
  },
  chainmail: {
    id: "chainmail",
    slot: "armor",
    icon: "🛡️",
    name: "Кольчуга",
    cost: 10,
    statLabel: "Захист -2",
    rangeLabel: "Броня",
    block: 2
  }
};

const CASTLE_BLUE_CLASSIC = { x: Math.floor(MAP_W / 2) - 2, y: MAP_H - 7, size: 5 };
const CASTLE_RED_CLASSIC = { x: Math.floor(MAP_W / 2) - 2, y: 2, size: 5 };

const CASTLES_1V3 = {
  yellow: { x: 2, y: 2, size: 5 },
  red: { x: MAP_W - 7, y: 2, size: 5 },
  blue: { x: 2, y: MAP_H - 7, size: 5 },
  green: { x: MAP_W - 7, y: MAP_H - 7, size: 5 }
};

const PEER_OPTIONS = {
  host: "0.peerjs.com",
  port: 443,
  path: "/",
  secure: true,
  debug: 1,
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun2.l.google.com:19302" },
      { urls: "stun:stun3.l.google.com:19302" }
    ]
  }
};

const lobbyState = {
  mode: "local",
  isHost: false,
  roomId: null,
  hubName: "",
  role: "blue",
  myName: "",
  myNameConfirmed: false,
  names: { blue: null, red: null, yellow: null, green: null },
  gameStarted: false
};

let hubChannel = null;
let peerInstance = null;
let hostConn = null;
let guestRetryTimer = null;
let reconnectBackoffTimer = null;
const guestConns = new Map();
let state = {};
const keysDown = new Set();

const canvas = document.getElementById("game-canvas");
const ctx = canvas ? canvas.getContext("2d") : null;

let audioCtx = null;
let musicEnabled = true;
let musicIntervalId = null;
let musicStep = 0;

function ensureAudioCtx() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = "sine", gainVal = 0.08, slideTo = null) {
  try {
    const aCtx = ensureAudioCtx();
    if (!aCtx) return;
    const now = aCtx.currentTime;
    const osc = aCtx.createOscillator();
    const gain = aCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(aCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (_) {}
}

const ADVENTURE_MELODY = [
  { lead: 293.66, bass: 73.42, dur: 0.28 },
  { lead: 349.23, bass: 73.42, dur: 0.24 },
  { lead: 440.00, bass: 110.00, dur: 0.28 },
  { lead: 523.25, bass: 110.00, dur: 0.24 },
  { lead: 587.33, bass: 87.31, dur: 0.34 },
  { lead: 440.00, bass: 87.31, dur: 0.24 },
  { lead: 392.00, bass: 98.00, dur: 0.28 },
  { lead: 349.23, bass: 98.00, dur: 0.28 },
  { lead: 329.63, bass: 82.41, dur: 0.28 },
  { lead: 392.00, bass: 82.41, dur: 0.24 },
  { lead: 493.88, bass: 123.47, dur: 0.28 },
  { lead: 587.33, bass: 123.47, dur: 0.24 },
  { lead: 659.25, bass: 73.42, dur: 0.34 },
  { lead: 587.33, bass: 73.42, dur: 0.24 },
  { lead: 523.25, bass: 110.00, dur: 0.28 },
  { lead: 440.00, bass: 110.00, dur: 0.28 }
];

function playAdventureTick() {
  if (!musicEnabled || !audioCtx || audioCtx.state !== "running") return;
  const note = ADVENTURE_MELODY[musicStep % ADVENTURE_MELODY.length];
  musicStep += 1;
  playTone(note.lead, note.dur, "triangle", 0.032, null);
  if (musicStep % 2 === 1) {
    playTone(note.bass, note.dur * 1.35, "sine", 0.04, null);
  }
}

function startAdventureMusic() {
  if (musicIntervalId) return;
  musicIntervalId = setInterval(playAdventureTick, 310);
}

function toggleMusic() {
  musicEnabled = !musicEnabled;
  if (musicEnabled) {
    ensureAudioCtx();
    startAdventureMusic();
  }
  const btn = document.getElementById("music-toggle-btn");
  if (btn) {
    btn.textContent = musicEnabled ? "Музика: ВКЛ" : "Музика: ВИКЛ";
    btn.classList.toggle("muted", !musicEnabled);
  }
}

const sfx = {
  step: () => playTone(190, 0.06, "triangle", 0.05, 130),
  mine: () => playTone(140, 0.14, "square", 0.07, 65),
  pickaxe: () => {
    playTone(170, 0.12, "square", 0.08, 75);
    setTimeout(() => playTone(740, 0.09, "sine", 0.07, 980), 60);
  },
  gold: () => {
    playTone(660, 0.08, "sine", 0.07, 880);
    setTimeout(() => playTone(990, 0.11, "sine", 0.07, 1180), 65);
  },
  sword: () => playTone(320, 0.12, "sawtooth", 0.075, 110),
  glaive: () => playTone(260, 0.18, "sawtooth", 0.09, 80),
  spear: () => playTone(460, 0.11, "triangle", 0.08, 170),
  punch: () => playTone(150, 0.1, "triangle", 0.08, 70),
  bow: () => playTone(520, 0.12, "triangle", 0.07, 240),
  hit: () => playTone(110, 0.18, "sawtooth", 0.1, 45),
  buy: () => playTone(540, 0.1, "sine", 0.07, 720),
  turn: () => playTone(400, 0.12, "sine", 0.05, 500)
};

function getActiveTeams() {
  return lobbyState.mode === "online_1v3" ? TEAM_ORDER_1V3 : TEAM_ORDER_1V1;
}

function getActiveCastles() {
  if (lobbyState.mode === "online_1v3") {
    return CASTLES_1V3;
  }
  return {
    blue: CASTLE_BLUE_CLASSIC,
    red: CASTLE_RED_CLASSIC
  };
}

function isOnlineMode() {
  return lobbyState.mode === "online_1v1" || lobbyState.mode === "online_1v3";
}

function canControlCurrentTurn() {
  if (!state || state.winner || state.isTransitioning) return false;
  if (!isOnlineMode()) return true;
  return state.currentTeam === lobbyState.role;
}

function getMyCamera() {
  if (!state.cameras) return { x: 0, y: 0 };
  const camKey = isOnlineMode() ? lobbyState.role : "shared";
  if (!state.cameras[camKey]) {
    state.cameras[camKey] = { x: 0, y: 0 };
  }
  return state.cameras[camKey];
}

function setMyCamera(x, y) {
  const cam = getMyCamera();
  cam.x = Math.max(0, Math.min(MAP_W - VIEW_W, x));
  cam.y = Math.max(0, Math.min(MAP_H - VIEW_H, y));
}

function triggerShake(intensity = 6, durationMs = 280) {
  state.shakeUntil = Math.max(state.shakeUntil || 0, performance.now() + durationMs);
  state.shakeIntensity = Math.max(state.shakeIntensity || 0, intensity);
}

function spawnDamagePopup(target, amount) {
  if (!state.damagePopups) state.damagePopups = [];
  state.damagePopups.push({
    x: target.x + 0.5,
    y: target.y + 0.1,
    amount,
    createdAt: performance.now(),
    duration: 950
  });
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
    pendingDelivery: null,
    actedThisTurn: false,
    stuckArrows: []
  }));
}

function isInAnyCastle(x, y) {
  const castles = Object.values(getActiveCastles());
  return castles.some(c => x >= c.x && x < c.x + c.size && y >= c.y && y < c.y + c.size);
}

function generateCanyonMap() {
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      grid[y][x] = 1;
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

  for (let i = 0; i < 8; i++) {
    const rx = 6 + Math.floor(Math.random() * (MAP_W - 12));
    const ry = 4 + Math.floor(Math.random() * (MAP_H - 8));
    if (isInAnyCastle(rx, ry)) continue;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = rx + dx;
        const ny = ry + dy;
        if (nx > 1 && nx < MAP_W - 2 && ny > 1 && ny < MAP_H - 2 && !isInAnyCastle(nx, ny)) {
          grid[ny][nx] = 1;
        }
      }
    }
  }
}

function serializeGameState() {
  const rows = [];
  for (let y = 0; y < MAP_H; y++) {
    rows.push(Array.from(grid[y]));
  }
  const goldEntries = [];
  droppedGold.forEach((v, k) => goldEntries.push([k, v]));

  return {
    mode: lobbyState.mode,
    hubName: lobbyState.hubName,
    names: { ...lobbyState.names },
    gridRows: rows,
    droppedGoldEntries: goldEntries,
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
    for (const [k, v] of payload.droppedGoldEntries) {
      droppedGold.set(k, v);
    }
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
    bowAimTarget: null,
    arrowTraces: [],
    slashAnims: [],
    damagePopups: [],
    shakeUntil: 0,
    shakeIntensity: 0,
    hoverPath: null,
    winner: payload.winner || null,
    cameras: prevCams
  };

  if (!wasStarted) {
    lobbyState.gameStarted = true;
    document.getElementById("lobby-screen").classList.add("hidden");
    document.getElementById("app").classList.remove("hidden");
    const myFirstUnit = state.units.find(u => u.owner === lobbyState.role && u.hp > 0);
    if (myFirstUnit) {
      setMyCamera(myFirstUnit.x - Math.floor(VIEW_W / 2), myFirstUnit.y - Math.floor(VIEW_H / 2));
    }
  }

  document.getElementById("pause-overlay").classList.toggle("hidden", !state.isTransitioning);
  if (state.winner) {
    showGameOver(state.winner === "draw" ? "Нічия!" : `Переміг ${getTeamDisplayName(state.winner)}!`);
  } else {
    document.getElementById("game-over-banner").classList.add("hidden");
  }
  renderAll();
}

function broadcastGameState() {
  if (!isOnlineMode()) return;
  const msg = {
    type: "GAME_SYNC",
    roomId: lobbyState.roomId,
    state: serializeGameState()
  };
  if (hubChannel) hubChannel.postMessage(msg);
  guestConns.forEach(conn => {
    if (conn && conn.open) conn.send(msg);
  });
  if (hostConn && hostConn.open) {
    hostConn.send(msg);
  }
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
  const initX = Math.max(0, Math.min(MAP_W - VIEW_W, firstUnit.x - Math.floor(VIEW_W / 2)));
  const initY = Math.max(0, Math.min(MAP_H - VIEW_H, firstUnit.y - Math.floor(VIEW_H / 2)));

  state = {
    stepNumber: 1,
    currentTeam: teams[0],
    teamSteps: stepsMap,
    gold: goldMap,
    units: allUnits,
    selectedUnitId: firstUnit ? firstUnit.id : null,
    timeLeft: TURN_SECONDS,
    isTransitioning: false,
    bowAimTarget: null,
    arrowTraces: [],
    slashAnims: [],
    damagePopups: [],
    shakeUntil: 0,
    shakeIntensity: 0,
    hoverPath: null,
    winner: null,
    cameras: {
      shared: { x: initX, y: initY },
      blue: { x: initX, y: initY },
      red: { x: initX, y: initY },
      yellow: { x: initX, y: initY },
      green: { x: initX, y: initY }
    }
  };

  if (isOnlineMode()) {
    const myFirstUnit = allUnits.find(u => u.owner === lobbyState.role && u.hp > 0);
    if (myFirstUnit) {
      setMyCamera(myFirstUnit.x - Math.floor(VIEW_W / 2), myFirstUnit.y - Math.floor(VIEW_H / 2));
    }
  }

  document.getElementById("game-over-banner").classList.add("hidden");
  document.getElementById("pause-overlay").classList.add("hidden");
  renderAll();
  if (!skipBroadcast) {
    broadcastGameState();
  }
}

function getLivingUnitAt(x, y) {
  return state.units.find(u => u.hp > 0 && u.x === x && u.y === y) || null;
}

function getSelectedUnit() {
  return state.units.find(u => u.id === state.selectedUnitId && u.hp > 0) || null;
}

function isWalkable(x, y, ignoreUnitId = null) {
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return false;
  if (grid[y][x] === 1) return false;
  const occ = state.units.find(u => u.hp > 0 && u.id !== ignoreUnitId && u.x === x && u.y === y);
  return !occ;
}

function findFullShortestPath(startX, startY, goalX, goalY, unitId) {
  if (startX === goalX && startY === goalY) return [];
  if (!isWalkable(goalX, goalY, unitId)) return null;

  const queue = [{ x: startX, y: startY }];
  const visited = Array.from({ length: MAP_H }, () => new Uint8Array(MAP_W));
  const parent = new Map();
  visited[startY][startX] = 1;

  const dirs = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 }
  ];

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const d of dirs) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      if (visited[ny][nx]) continue;
      if (!isWalkable(nx, ny, unitId)) continue;

      visited[ny][nx] = 1;
      parent.set(`${nx},${ny}`, `${cur.x},${cur.y}`);

      if (nx === goalX && ny === goalY) {
        const path = [];
        let key = `${goalX},${goalY}`;
        while (key !== `${startX},${startY}`) {
          const [px, py] = key.split(",").map(Number);
          path.push({ x: px, y: py });
          key = parent.get(key);
        }
        path.reverse();
        return path;
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

function findPathToStone(unit, stoneX, stoneY) {
  if (Math.abs(stoneX - unit.x) <= 1 && Math.abs(stoneY - unit.y) <= 1) {
    return { approachPath: [], canBreakNow: true };
  }

  const neighbors = [
    { x: stoneX + 1, y: stoneY },
    { x: stoneX - 1, y: stoneY },
    { x: stoneX, y: stoneY + 1 },
    { x: stoneX, y: stoneY - 1 }
  ];

  let bestPath = null;
  for (const nb of neighbors) {
    if (!isWalkable(nb.x, nb.y, unit.id)) continue;
    const p = findFullShortestPath(unit.x, unit.y, nb.x, nb.y, unit.id);
    if (p && (!bestPath || p.length < bestPath.length)) {
      bestPath = p;
    }
  }

  if (!bestPath) return null;
  if (bestPath.length <= MAX_MOVE) {
    return { approachPath: bestPath, canBreakNow: true };
  }
  return { approachPath: bestPath.slice(0, MAX_MOVE), canBreakNow: false };
}

function collectGoldIfPresent(unit) {
  const key = `${unit.x},${unit.y}`;
  if (droppedGold.has(key)) {
    const amount = droppedGold.get(key);
    state.gold[unit.owner] += amount;
    droppedGold.delete(key);
    sfx.gold();
  }
}

function isShopOpen() {
  return !state.winner && !state.isTransitioning && canControlCurrentTurn();
}

function buyItemForSelected(itemId) {
  if (!isShopOpen()) return;
  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam) return;
  if (unit.pendingDelivery) return;

  const item = ITEMS[itemId];
  if (!item) return;
  if (state.gold[state.currentTeam] < item.cost) return;
  if (item.slot === "weapon" && unit.weapon) return;
  if (item.slot === "armor" && unit.armor) return;

  state.gold[state.currentTeam] -= item.cost;
  unit.pendingDelivery = { itemId: item.id, turnsLeft: 2 };
  sfx.buy();
  renderAll();
  broadcastGameState();
}

function destroyEquippedItem(unitId, slot) {
  if (!canControlCurrentTurn()) return;
  const unit = state.units.find(u => u.id === unitId);
  if (!unit || unit.hp <= 0 || unit.owner !== state.currentTeam) return;
  if (slot === "weapon") {
    unit.weapon = null;
    state.bowAimTarget = null;
  }
  if (slot === "armor") unit.armor = null;
  renderAll();
  broadcastGameState();
}

function applyDamageToUnit(target, rawDmg, stuckArrowAngle = null) {
  const block = target.armor ? target.armor.block : 0;
  const finalDmg = Math.max(0, rawDmg - block);
  target.hp = Math.max(0, target.hp - finalDmg);
  spawnDamagePopup(target, finalDmg);
  if (stuckArrowAngle !== null) {
    target.stuckArrows.push({ angle: stuckArrowAngle });
  }
}

function traceBowRay(startX, startY, endX, endY, attackerOwner) {
  const dx = endX - startX;
  const dy = endY - startY;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist * 3));

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const cx = Math.round(startX + dx * t);
    const cy = Math.round(startY + dy * t);
    if (cx === Math.round(startX) && cy === Math.round(startY)) continue;
    if (cx < 0 || cx >= MAP_W || cy < 0 || cy >= MAP_H) {
      return { type: "wall", x: startX + dx * t, y: startY + dy * t };
    }
    if (grid[cy][cx] === 1) {
      return { type: "stone", x: cx, y: cy };
    }
    const unitHere = getLivingUnitAt(cx, cy);
    if (unitHere && unitHere.owner !== attackerOwner) {
      return { type: "enemy", unit: unitHere, x: cx, y: cy };
    }
  }
  return { type: "clear", x: endX, y: endY };
}

function computeMissEndpoint(attacker, target) {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.max(0.5, Math.hypot(dx, dy));
  const baseAngle = Math.atan2(dy, dx);
  const side = Math.random() < 0.5 ? -1 : 1;
  const maxHalfAngle = Math.atan2(0.5, 12);
  const offsetAngle = side * (maxHalfAngle * (0.7 + Math.random() * 0.6));
  const flightDist = Math.min(12, dist * (0.95 + Math.random() * 0.2));
  const missAngle = baseAngle + offsetAngle;

  return {
    x: Math.max(0, Math.min(MAP_W - 1, attacker.x + Math.cos(missAngle) * flightDist)),
    y: Math.max(0, Math.min(MAP_H - 1, attacker.y + Math.sin(missAngle) * flightDist))
  };
}

function fireBowAt(attacker, target) {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.hypot(dx, dy);
  const directAngle = Math.atan2(dy, dx);

  sfx.bow();

  if (dist > 12) {
    const ratio = 12 / dist;
    const endX = attacker.x + dx * ratio;
    const endY = attacker.y + dy * ratio;
    state.arrowTraces.push({
      x1: attacker.x,
      y1: attacker.y,
      x2: endX,
      y2: endY,
      flashUntil: performance.now() + 550
    });
    state.bowAimTarget = null;
    markUnitActed(attacker);
    return;
  }

  const obstacle = traceBowRay(attacker.x, attacker.y, target.x, target.y, attacker.owner);

  if (obstacle.type === "enemy" && obstacle.unit) {
    const rollDmg = 4 + Math.floor(Math.random() * 3);
    state.arrowTraces.push({
      x1: attacker.x,
      y1: attacker.y,
      x2: obstacle.unit.x,
      y2: obstacle.unit.y,
      flashUntil: performance.now() + 550
    });
    applyDamageToUnit(obstacle.unit, rollDmg, directAngle + Math.PI);
    sfx.hit();
    triggerShake(6, 280);
  } else if (obstacle.type === "stone" || obstacle.type === "wall") {
    state.arrowTraces.push({
      x1: attacker.x,
      y1: attacker.y,
      x2: obstacle.x,
      y2: obstacle.y,
      flashUntil: performance.now() + 550
    });
  } else {
    const missPt = computeMissEndpoint(attacker, target);
    const missRay = traceBowRay(attacker.x, attacker.y, missPt.x, missPt.y, attacker.owner);
    state.arrowTraces.push({
      x1: attacker.x,
      y1: attacker.y,
      x2: missRay.x,
      y2: missRay.y,
      flashUntil: performance.now() + 550
    });
  }

  state.bowAimTarget = null;
  markUnitActed(attacker);
}

function performAttack(attacker, target) {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const wepId = attacker.weapon ? attacker.weapon.id : null;

  if (wepId === "glaive") {
    const radius = 3;
    if (dist > radius) return false;
    state.slashAnims.push({
      kind: "glaive",
      fromX: attacker.x,
      fromY: attacker.y,
      toX: target.x,
      toY: target.y,
      angle,
      radius,
      expiresAt: performance.now() + 300
    });
    sfx.glaive();

    let hitAny = false;
    for (const u of state.units) {
      if (u.hp <= 0 || u.owner === attacker.owner) continue;
      if (Math.hypot(u.x - attacker.x, u.y - attacker.y) <= radius) {
        applyDamageToUnit(u, 6);
        hitAny = true;
      }
    }
    if (hitAny) {
      setTimeout(sfx.hit, 55);
      triggerShake(8, 300);
    }
    markUnitActed(attacker);
    return true;
  }

  if (wepId === "spear") {
    if (dist > 6) return false;
    state.slashAnims.push({
      kind: "spear",
      fromX: attacker.x,
      fromY: attacker.y,
      toX: target.x,
      toY: target.y,
      angle,
      expiresAt: performance.now() + 250
    });
    sfx.spear();
    applyDamageToUnit(target, 6);
    setTimeout(sfx.hit, 55);
    triggerShake(6, 240);
    markUnitActed(attacker);
    return true;
  }

  if (wepId === "sword") {
    if (dist > 3) return false;
    state.slashAnims.push({
      kind: "sword",
      fromX: attacker.x,
      fromY: attacker.y,
      toX: target.x,
      toY: target.y,
      angle,
      expiresAt: performance.now() + 220
    });
    sfx.sword();
    applyDamageToUnit(target, 5);
    setTimeout(sfx.hit, 55);
    triggerShake(6, 220);
    markUnitActed(attacker);
    return true;
  }

  if (wepId === "pickaxe") {
    if (dist > 3) return false;
    state.slashAnims.push({
      kind: "pickaxe",
      fromX: attacker.x,
      fromY: attacker.y,
      toX: target.x,
      toY: target.y,
      angle,
      expiresAt: performance.now() + 220
    });
    sfx.mine();
    applyDamageToUnit(target, 3);
    setTimeout(sfx.hit, 55);
    triggerShake(5, 200);
    markUnitActed(attacker);
    return true;
  }

  if (dist > 2) return false;
  state.slashAnims.push({
    kind: "punch",
    fromX: attacker.x,
    fromY: attacker.y,
    toX: target.x,
    toY: target.y,
    angle,
    expiresAt: performance.now() + 200
  });
  sfx.punch();
  applyDamageToUnit(target, 2);
  setTimeout(sfx.hit, 55);
  triggerShake(4, 170);
  markUnitActed(attacker);
  return true;
}

function breakStoneWithPickaxe(unit, stoneX, stoneY) {
  const sx = Math.sign(stoneX - unit.x);
  const sy = Math.sign(stoneY - unit.y);
  const dirX = Math.abs(sx) >= Math.abs(sy) ? (sx || 1) : 0;
  const dirY = dirX === 0 ? (sy || -1) : 0;

  let lastValidPos = { x: unit.x, y: unit.y };
  let brokeAny = false;

  for (let i = 1; i <= 3; i++) {
    const tx = unit.x + dirX * i;
    const ty = unit.y + dirY * i;
    if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) break;
    if (grid[ty][tx] === 1) {
      grid[ty][tx] = 0;
      brokeAny = true;
    }
    if (!getLivingUnitAt(tx, ty)) {
      lastValidPos = { x: tx, y: ty };
    } else {
      break;
    }
  }

  unit.x = lastValidPos.x;
  unit.y = lastValidPos.y;
  collectGoldIfPresent(unit);

  if (brokeAny) {
    state.gold[unit.owner] += 2;
    sfx.pickaxe();
    triggerShake(6, 220);
  } else {
    sfx.mine();
  }
}

function markUnitActed(unit) {
  unit.actedThisTurn = true;
  state.hoverPath = null;
  if (checkVictory()) {
    renderAll();
    broadcastGameState();
    return;
  }

  const ownLiving = state.units.filter(u => u.owner === state.currentTeam && u.hp > 0);
  if (ownLiving.length > 0 && ownLiving.every(u => u.actedThisTurn)) {
    renderAll();
    broadcastGameState();
    scheduleStepSwitch(true);
  } else {
    renderAll();
    broadcastGameState();
  }
}

function getTeamDisplayName(teamId) {
  const base = TEAM_META[teamId] ? TEAM_META[teamId].label : teamId;
  const custom = isOnlineMode() ? lobbyState.names[teamId] : null;
  return custom ? `${custom} (${base})` : base;
}

function checkVictory() {
  const teams = getActiveTeams();
  const aliveTeams = teams.filter(t => state.units.some(u => u.owner === t && u.hp > 0));
  if (aliveTeams.length === 1) {
    const winTeam = aliveTeams[0];
    state.winner = winTeam;
    showGameOver(`Переміг ${getTeamDisplayName(winTeam)}!`);
    return true;
  }
  if (aliveTeams.length === 0) {
    state.winner = "draw";
    showGameOver("Нічия!");
    return true;
  }
  return false;
}

function showGameOver(text) {
  document.getElementById("winner-text").textContent = text;
  document.getElementById("game-over-banner").classList.remove("hidden");
}

function scheduleStepSwitch(forceInternal = false) {
  if (!forceInternal && !canControlCurrentTurn()) return;
  if (state.winner || state.isTransitioning) return;
  state.isTransitioning = true;
  state.bowAimTarget = null;
  state.hoverPath = null;
  sfx.turn();
  document.getElementById("pause-overlay").classList.remove("hidden");
  renderHud();
  broadcastGameState();

  setTimeout(() => {
    if (state.winner) return;
    finishStepSwitch();
  }, 1500);
}

function finishStepSwitch() {
  state.teamSteps[state.currentTeam] += 1;

  for (const u of state.units) {
    if (u.owner === state.currentTeam && u.hp > 0 && u.pendingDelivery) {
      u.pendingDelivery.turnsLeft -= 1;
      if (u.pendingDelivery.turnsLeft <= 0) {
        const baseItem = ITEMS[u.pendingDelivery.itemId];
        if (baseItem.slot === "weapon" && !u.weapon) {
          u.weapon = {
            id: baseItem.id,
            name: baseItem.name,
            dur: Infinity,
            maxDur: Infinity
          };
        } else if (baseItem.slot === "armor" && !u.armor) {
          u.armor = {
            id: baseItem.id,
            name: baseItem.name,
            block: baseItem.block
          };
        }
        u.pendingDelivery = null;
      }
    }
    if (u.owner === state.currentTeam && u.hp <= 0 && u.pendingDelivery) {
      u.pendingDelivery = null;
    }
  }

  const teams = getActiveTeams();
  const curIdx = teams.indexOf(state.currentTeam);
  let nextTeam = teams[(curIdx + 1) % teams.length];
  for (let i = 1; i <= teams.length; i++) {
    const candidate = teams[(curIdx + i) % teams.length];
    if (state.units.some(u => u.owner === candidate && u.hp > 0)) {
      nextTeam = candidate;
      break;
    }
  }

  state.stepNumber += 1;
  state.currentTeam = nextTeam;
  state.timeLeft = TURN_SECONDS;
  state.isTransitioning = false;
  document.getElementById("pause-overlay").classList.add("hidden");

  for (const u of state.units) {
    u.actedThisTurn = false;
  }

  const firstAlive = state.units.find(u => u.owner === state.currentTeam && u.hp > 0);
  if (firstAlive) {
    state.selectedUnitId = firstAlive.id;
    if (!isOnlineMode()) {
      setMyCamera(firstAlive.x - Math.floor(VIEW_W / 2), firstAlive.y - Math.floor(VIEW_H / 2));
    }
  }

  renderAll();
  broadcastGameState();
}

function getGridCellFromMouse(e) {
  const rect = canvas.getBoundingClientRect();
  const cam = getMyCamera();
  const tileW = rect.width / VIEW_W;
  const tileH = rect.height / VIEW_H;
  const gx = cam.x + Math.floor((e.clientX - rect.left) / tileW);
  const gy = cam.y + Math.floor((e.clientY - rect.top) / tileH);
  if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return null;
  return { x: gx, y: gy };
}

function handleCanvasClick(e) {
  if (musicEnabled) {
    ensureAudioCtx();
    startAdventureMusic();
  }
  if (!canControlCurrentTurn()) return;
  const cell = getGridCellFromMouse(e);
  if (!cell) return;

  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam || unit.actedThisTurn) {
    state.bowAimTarget = null;
    renderCanvas();
    return;
  }

  if (unit.weapon && unit.weapon.id === "bow") {
    const clickedEnemy = getLivingUnitAt(cell.x, cell.y);
    if (clickedEnemy && clickedEnemy.owner !== state.currentTeam) {
      if (state.bowAimTarget && state.bowAimTarget.targetId === clickedEnemy.id) {
        fireBowAt(unit, clickedEnemy);
      } else {
        state.bowAimTarget = { targetId: clickedEnemy.id, x: clickedEnemy.x, y: clickedEnemy.y };
        renderCanvas();
      }
      return;
    } else if (state.bowAimTarget) {
      state.bowAimTarget = null;
      renderCanvas();
    }
  }
}

function handleCanvasDblClick(e) {
  if (musicEnabled) {
    ensureAudioCtx();
    startAdventureMusic();
  }
  if (!canControlCurrentTurn()) return;
  const cell = getGridCellFromMouse(e);
  if (!cell) return;

  const clickedUnit = getLivingUnitAt(cell.x, cell.y);

  if (clickedUnit && clickedUnit.owner === state.currentTeam) {
    state.selectedUnitId = clickedUnit.id;
    state.bowAimTarget = null;
    state.hoverPath = null;
    renderAll();
    broadcastGameState();
    return;
  }

  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam || unit.actedThisTurn) return;

  if (clickedUnit && clickedUnit.owner !== state.currentTeam) {
    if (unit.weapon && unit.weapon.id === "bow") {
      fireBowAt(unit, clickedUnit);
    } else {
      performAttack(unit, clickedUnit);
    }
    return;
  }

  if (grid[cell.y][cell.x] === 1) {
    const stonePlan = findPathToStone(unit, cell.x, cell.y);
    if (!stonePlan) return;

    for (const step of stonePlan.approachPath) {
      unit.x = step.x;
      unit.y = step.y;
      collectGoldIfPresent(unit);
    }
    if (stonePlan.approachPath.length > 0) sfx.step();

    if (stonePlan.canBreakNow) {
      if (unit.weapon && unit.weapon.id === "pickaxe") {
        breakStoneWithPickaxe(unit, cell.x, cell.y);
      } else {
        grid[cell.y][cell.x] = 0;
        sfx.mine();
        triggerShake(4, 160);
        if (Math.random() <= 0.75) {
          const key = `${cell.x},${cell.y}`;
          droppedGold.set(key, (droppedGold.get(key) || 0) + 1);
        }
        unit.x = cell.x;
        unit.y = cell.y;
        collectGoldIfPresent(unit);
      }
    }
    markUnitActed(unit);
    return;
  }

  const fullPath = findFullShortestPath(unit.x, unit.y, cell.x, cell.y, unit.id);
  if (fullPath && fullPath.length > 0) {
    const stepsToTake = fullPath.slice(0, MAX_MOVE);
    for (const step of stepsToTake) {
      unit.x = step.x;
      unit.y = step.y;
      collectGoldIfPresent(unit);
    }
    sfx.step();
    markUnitActed(unit);
  }
}

function handleCanvasMove(e) {
  if (!canControlCurrentTurn()) {
    state.hoverPath = null;
    return;
  }
  const cell = getGridCellFromMouse(e);
  if (!cell) {
    state.hoverPath = null;
    return;
  }

  const unit = getSelectedUnit();
  if (!unit || unit.owner !== state.currentTeam || unit.actedThisTurn) {
    state.hoverPath = null;
    return;
  }

  if (grid[cell.y][cell.x] === 0 && !getLivingUnitAt(cell.x, cell.y)) {
    const full = findFullShortestPath(unit.x, unit.y, cell.x, cell.y, unit.id);
    state.hoverPath = full ? full.slice(0, MAX_MOVE) : null;
  } else {
    state.hoverPath = null;
  }
}

function drawCastle(castle, label, borderColor, cam, tileW, tileH) {
  const sx = (castle.x - cam.x) * tileW;
  const sy = (castle.y - cam.y) * tileH;
  const sw = castle.size * tileW;
  const sh = castle.size * tileH;
  if (sx + sw < 0 || sy + sh < 0 || sx > canvas.width || sy > canvas.height) return;

  ctx.save();
  ctx.fillStyle = "rgba(148, 163, 184, 0.2)";
  ctx.fillRect(sx, sy, sw, sh);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 10px Arial";
  ctx.fillText(label, sx + 3, sy + 11);
  ctx.restore();
}

function renderCanvas() {
  if (!canvas || !ctx || !state || !state.units) return;
  const rect = canvas.getBoundingClientRect();
  if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
    canvas.width = Math.max(1, Math.floor(rect.width));
    canvas.height = Math.max(1, Math.floor(rect.height));
  }

  const cam = getMyCamera();
  const tileW = canvas.width / VIEW_W;
  const tileH = canvas.height / VIEW_H;
  const now = performance.now();

  ctx.save();
  if (now < state.shakeUntil) {
    const mag = state.shakeIntensity || 5;
    ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let vy = 0; vy < VIEW_H; vy++) {
    const my = cam.y + vy;
    for (let vx = 0; vx < VIEW_W; vx++) {
      const mx = cam.x + vx;
      const px = vx * tileW;
      const py = vy * tileH;

      ctx.fillStyle = grid[my][mx] === 1 ? "#475569" : "#161d27";
      ctx.fillRect(px, py, tileW + 0.4, tileH + 0.4);

      ctx.strokeStyle = "rgba(255,255,255,0.04)";
      ctx.strokeRect(px, py, tileW, tileH);

      const goldAmt = droppedGold.get(`${mx},${my}`);
      if (goldAmt) {
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(px + tileW / 2, py + tileH / 2, Math.min(tileW, tileH) * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const castles = getActiveCastles();
  for (const t of getActiveTeams()) {
    const c = castles[t];
    if (c) {
      drawCastle(c, `ЗАМОК: ${TEAM_META[t].label.toUpperCase()}`, TEAM_META[t].hex, cam, tileW, tileH);
    }
  }

  if (state.hoverPath && state.hoverPath.length > 0) {
    ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
    for (const step of state.hoverPath) {
      const px = (step.x - cam.x) * tileW;
      const py = (step.y - cam.y) * tileH;
      ctx.fillRect(px + 2, py + 2, tileW - 4, tileH - 4);
    }
  }

  const selUnit = getSelectedUnit();
  if (selUnit && selUnit.weapon && selUnit.weapon.id === "bow" && state.bowAimTarget) {
    const ax = (selUnit.x - cam.x + 0.5) * tileW;
    const ay = (selUnit.y - cam.y + 0.5) * tileH;
    const tx = (state.bowAimTarget.x - cam.x + 0.5) * tileW;
    const ty = (state.bowAimTarget.y - cam.y + 0.5) * tileH;
    const angle = Math.atan2(ty - ay, tx - ax);
    const halfAngle = Math.atan2(0.5, 12);
    const rangePx = 12 * ((tileW + tileH) / 2);

    ctx.save();
    ctx.fillStyle = "rgba(250, 204, 21, 0.22)";
    ctx.strokeStyle = "rgba(250, 204, 21, 0.75)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.arc(ax, ay, rangePx, angle - halfAngle, angle + halfAngle);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  for (const tr of state.arrowTraces) {
    const x1 = (tr.x1 - cam.x + 0.5) * tileW;
    const y1 = (tr.y1 - cam.y + 0.5) * tileH;
    const x2 = (tr.x2 - cam.x + 0.5) * tileW;
    const y2 = (tr.y2 - cam.y + 0.5) * tileH;
    const isFlashing = now < tr.flashUntil;

    ctx.save();
    if (isFlashing) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x2 - Math.cos(ang) * 10, y2 - Math.sin(ang) * 10);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  const orderedUnits = [...state.units].sort((a, b) => (a.hp > 0 ? 1 : 0) - (b.hp > 0 ? 1 : 0));
  for (const u of orderedUnits) {
    const vx = u.x - cam.x;
    const vy = u.y - cam.y;
    if (vx < -1 || vy < -1 || vx > VIEW_W + 1 || vy > VIEW_H + 1) continue;

    const cx = (vx + 0.5) * tileW;
    const cy = (vy + 0.5) * tileH;
    const r = Math.min(tileW, tileH) * 0.36;
    const isDead = u.hp <= 0;

    if (!isDead && u.id === state.selectedUnitId) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isDead ? "#64748b" : u.color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    for (const arr of u.stuckArrows) {
      ctx.save();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(arr.angle) * (r * 0.6), cy + Math.sin(arr.angle) * (r * 0.6));
      ctx.lineTo(cx + Math.cos(arr.angle) * (r + 9), cy + Math.sin(arr.angle) * (r + 9));
      ctx.stroke();
      ctx.restore();
    }

    if (!isDead) {
      const barW = Math.max(26, tileW * 0.88);
      const barH = 5;
      const barX = cx - barW / 2;
      const barY = cy - r - 18;
      const ratio = Math.max(0, Math.min(1, u.hp / u.maxHp));

      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
      ctx.fillStyle = ratio > 0.4 ? "#22c55e" : ratio > 0 ? "#f59e0b" : "#ef4444";
      ctx.fillRect(barX, barY, barW * ratio, barH);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 9px Arial";
      ctx.textAlign = "center";
      ctx.fillText(`${u.hp}/${u.maxHp}`, cx, barY - 2);
      ctx.textAlign = "left";
    }
  }

  state.slashAnims = state.slashAnims.filter(a => now < a.expiresAt);
  for (const s of state.slashAnims) {
    const duration = s.kind === "glaive" ? 300 : 220;
    const progress = 1 - Math.max(0, s.expiresAt - now) / duration;
    const ax = (s.fromX - cam.x + 0.5) * tileW;
    const ay = (s.fromY - cam.y + 0.5) * tileH;
    const tx = (s.toX - cam.x + 0.5) * tileW;
    const ty = (s.toY - cam.y + 0.5) * tileH;
    const unitPx = (tileW + tileH) / 2;

    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - progress);

    if (s.kind === "glaive") {
      const radPx = (s.radius || 3) * unitPx;
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ax, ay, radPx * (0.35 + progress * 0.65), 0, Math.PI * 2);
      ctx.stroke();

      const sweepAngle = progress * Math.PI * 2;
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.cos(sweepAngle) * radPx, ay + Math.sin(sweepAngle) * radPx);
      ctx.stroke();
    } else if (s.kind === "spear") {
      const reach = Math.min(6 * unitPx, Math.hypot(tx - ax, ty - ay) + tileW * 0.35);
      const thrust = reach * (0.35 + progress * 0.65);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.cos(s.angle) * thrust, ay + Math.sin(s.angle) * thrust);
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.arc(ax + Math.cos(s.angle) * thrust, ay + Math.sin(s.angle) * thrust, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === "sword") {
      const reach = Math.hypot(tx - ax, ty - ay) + tileW * 0.25;
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ax, ay, reach * 0.78, s.angle - 0.35, s.angle + 0.35);
      ctx.stroke();
    } else {
      const reach = Math.hypot(tx - ax, ty - ay) + tileW * 0.25;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.cos(s.angle) * reach * (0.4 + progress * 0.6), ay + Math.sin(s.angle) * reach * (0.4 + progress * 0.6));
      ctx.stroke();
    }
    ctx.restore();
  }

  state.damagePopups = (state.damagePopups || []).filter(p => now - p.createdAt < p.duration);
  for (const p of state.damagePopups) {
    const t = (now - p.createdAt) / p.duration;
    const px = (p.x - cam.x) * tileW;
    const py = (p.y - cam.y) * tileH - t * 24;

    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.font = "bold 14px Arial";
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
    ctx.lineWidth = 3;
    const label = `-${p.amount}`;
    ctx.strokeText(label, px, py);
    ctx.fillStyle = "#fb923c";
    ctx.fillText(label, px, py);
    ctx.restore();
  }

  ctx.restore();
}

function buildTeamPanelHtml(teamId) {
  const meta = TEAM_META[teamId];
  const goldVal = state.gold[teamId] ?? 0;
  const turnsVal = state.teamSteps[teamId] ?? 0;

  return `
    <h3 style="color:${meta.hex}">${getTeamDisplayName(teamId)}</h3>
    <div class="gold-line">Золото: ${goldVal} | Кроків: ${turnsVal}</div>
    <div id="units-list-${teamId}"></div>
  `;
}

function populateTeamUnits(teamId) {
  const container = document.getElementById(`units-list-${teamId}`);
  if (!container) return;
  const isActiveTeam = state.currentTeam === teamId && canControlCurrentTurn();
  container.innerHTML = "";

  for (const u of state.units.filter(item => item.owner === teamId)) {
    const isDead = u.hp <= 0;
    const card = document.createElement("div");
    card.className = "unit-card" + (u.id === state.selectedUnitId && !isDead ? " selected" : "") + (isDead ? " dead" : "");

    card.ondblclick = () => {
      if (!isDead && isActiveTeam) {
        state.selectedUnitId = u.id;
        state.bowAimTarget = null;
        if (!isOnlineMode()) {
          setMyCamera(u.x - Math.floor(VIEW_W / 2), u.y - Math.floor(VIEW_H / 2));
        }
        renderAll();
        broadcastGameState();
      }
    };

    const wepText = u.weapon
      ? (u.weapon.id === "bow" ? `${u.weapon.name} (∞)` : u.weapon.name)
      : "Немає (рука 2)";
    const armText = u.armor ? `${u.armor.name} (-${u.armor.block})` : "Немає";

    card.innerHTML = `
      <div class="unit-header">
        <span>${u.name}${u.actedThisTurn && !isDead ? ` <span class="acted-dot" title="Вже зробив крок"></span>` : ""}</span>
        <span>${isDead ? "МЕРТВИЙ" : `HP: ${u.hp}/${u.maxHp}`}</span>
      </div>
      <div>Коорд: ${u.x}, ${u.y}</div>
      <div class="slot-row">
        <span>Зброя: ${wepText}</span>
        ${isActiveTeam && !isDead && u.weapon ? `<button class="mini-btn" type="button" data-del="weapon">Зняти</button>` : ""}
      </div>
      <div class="slot-row">
        <span>Броня: ${armText}</span>
        ${isActiveTeam && !isDead && u.armor ? `<button class="mini-btn" type="button" data-del="armor">Зняти</button>` : ""}
      </div>
      ${!isDead && u.pendingDelivery ? `<div class="delivery-tag">Доставка: через ${u.pendingDelivery.turnsLeft} крок(и)</div>` : ""}
    `;

    const delW = card.querySelector('[data-del="weapon"]');
    if (delW) {
      delW.onclick = ev => {
        ev.stopPropagation();
        destroyEquippedItem(u.id, "weapon");
      };
    }
    const delA = card.querySelector('[data-del="armor"]');
    if (delA) {
      delA.onclick = ev => {
        ev.stopPropagation();
        destroyEquippedItem(u.id, "armor");
      };
    }

    container.appendChild(card);
  }
}

function renderSidePanels() {
  const lt = document.getElementById("left-top-panel");
  const lb = document.getElementById("left-bottom-panel");
  const rt = document.getElementById("right-top-panel");
  const rb = document.getElementById("right-bottom-panel");

  if (lobbyState.mode === "online_1v3") {
    lt.className = "player-panel";
    lb.className = "player-panel";
    rt.className = "player-panel";
    rb.className = "player-panel";
    lt.classList.remove("hidden");
    lb.classList.remove("hidden");
    rt.classList.remove("hidden");
    rb.classList.remove("hidden");

    lt.innerHTML = buildTeamPanelHtml("yellow");
    lb.innerHTML = buildTeamPanelHtml("blue");
    rt.innerHTML = buildTeamPanelHtml("red");
    rb.innerHTML = buildTeamPanelHtml("green");

    populateTeamUnits("yellow");
    populateTeamUnits("blue");
    populateTeamUnits("red");
    populateTeamUnits("green");
  } else {
    lt.className = "player-panel solo-panel";
    rt.className = "player-panel solo-panel";
    lt.classList.remove("hidden");
    rt.classList.remove("hidden");
    lb.classList.add("hidden");
    rb.classList.add("hidden");

    lt.innerHTML = buildTeamPanelHtml("blue");
    rt.innerHTML = buildTeamPanelHtml("red");

    populateTeamUnits("blue");
    populateTeamUnits("red");
  }
}

function createShopButton(it, sel, shopOpen, teamGold) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "shop-btn";
  btn.innerHTML = `
    <span class="shop-icon">${it.icon}</span>
    <span class="shop-meta">
      <span class="shop-item-name">${it.name} — ${it.cost} зол.</span>
      <span class="shop-item-stats">${it.statLabel} | ${it.rangeLabel}</span>
    </span>
  `;
  const slotBusy = sel && ((it.slot === "weapon" && sel.weapon) || (it.slot === "armor" && sel.armor));
  const canBuy = shopOpen && sel && sel.owner === state.currentTeam && !sel.pendingDelivery && !slotBusy && teamGold >= it.cost;
  btn.disabled = !canBuy;
  btn.onclick = () => buyItemForSelected(it.id);
  return btn;
}

function renderHud() {
  if (!state || !state.units) return;
  document.getElementById("timer-val").textContent = state.timeLeft;
  document.getElementById("turn-info").textContent = `Крок #${state.stepNumber} — ${getTeamDisplayName(state.currentTeam)}`;
  document.getElementById("end-turn-btn").disabled = !canControlCurrentTurn();

  renderSidePanels();

  const sel = getSelectedUnit();
  document.getElementById("selected-unit-hud").textContent = sel
    ? `Обрано: ${sel.name} (${getTeamDisplayName(sel.owner)}) | HP ${sel.hp}/${sel.maxHp}${sel.actedThisTurn ? " [Вже зробив крок]" : ""}`
    : "Даблклік ЛКМ по воїну для вибору";

  const shopOpen = isShopOpen();
  const teamGold = state.gold[state.currentTeam] ?? 0;
  document.getElementById("shop-status").textContent = shopOpen
    ? `Магазин (${TEAM_META[state.currentTeam].label}) ВІДКРИТО`
    : (isOnlineMode() && state.currentTeam !== lobbyState.role
      ? `Хід: ${TEAM_META[state.currentTeam].label}`
      : "Магазин недоступний");

  const weaponsEl = document.getElementById("shop-weapons-list");
  const armorEl = document.getElementById("shop-armor-list");
  weaponsEl.innerHTML = "";
  armorEl.innerHTML = "";

  for (const key of Object.keys(ITEMS)) {
    const it = ITEMS[key];
    const btn = createShopButton(it, sel, shopOpen, teamGold);
    if (it.slot === "weapon") {
      weaponsEl.appendChild(btn);
    } else {
      armorEl.appendChild(btn);
    }
  }
}

function renderAll() {
  renderHud();
  renderCanvas();
}

function getRoomIdFromUrl() {
  return new URLSearchParams(window.location.search).get("room");
}

function getModeFromUrl() {
  return new URLSearchParams(window.location.search).get("mode");
}

function getHubNameFromUrl() {
  return new URLSearchParams(window.location.search).get("hub") || "";
}

function createRoomId() {
  return Math.random().toString(36).slice(2, 8);
}

function getInviteUrl(roomId, mode, hubName) {
  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  url.searchParams.set("mode", mode);
  if (hubName) {
    url.searchParams.set("hub", hubName);
  }
  return url.toString();
}

function getExpectedJoinOrder() {
  return lobbyState.mode === "online_1v3" ? TEAM_ORDER_1V3 : TEAM_ORDER_1V1;
}

function assignGuestRole() {
  const guestOrder = getExpectedJoinOrder().filter(r => r !== "blue");
  for (const role of guestOrder) {
    if (!lobbyState.names[role]) {
      return role;
    }
  }
  return guestOrder[0] || "red";
}

function setNetStatus(text) {
  const el = document.getElementById("net-status-line");
  if (el) el.textContent = text;
  const nameStatusEl = document.getElementById("name-step-status");
  if (nameStatusEl) nameStatusEl.textContent = text;
}

function showLobbyView(viewId) {
  for (const id of ["mode-select-view", "hub-name-view", "player-name-view", "online-hub-view"]) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", id !== viewId);
  }
}

function broadcastHubState() {
  if (!lobbyState.roomId) return;
  const msg = {
    type: "HUB_SYNC",
    roomId: lobbyState.roomId,
    mode: lobbyState.mode,
    hubName: lobbyState.hubName,
    names: { ...lobbyState.names },
    gameStarted: lobbyState.gameStarted
  };
  if (hubChannel) hubChannel.postMessage(msg);
  guestConns.forEach(conn => {
    if (conn && conn.open) conn.send(msg);
  });
  if (hostConn && hostConn.open) {
    hostConn.send(msg);
  }
}

function sendGuestJoinIfReady() {
  if (lobbyState.isHost) return;
  if (!lobbyState.myNameConfirmed || !lobbyState.myName) return;
  if (hostConn && hostConn.open) {
    hostConn.send({
      type: "JOIN_REQUEST",
      roomId: lobbyState.roomId,
      preferredRole: lobbyState.role,
      playerName: lobbyState.myName
    });
  }
}

function handleIncomingNetworkMessage(msg, senderConn = null) {
  if (!msg || msg.roomId !== lobbyState.roomId) return;

  if (msg.type === "HUB_REQUEST_SYNC") {
    broadcastHubState();
    return;
  }

  if (msg.type === "JOIN_REQUEST") {
    const guestOrder = getExpectedJoinOrder().filter(r => r !== "blue");
    let assigned = guestOrder.includes(msg.preferredRole) && !lobbyState.names[msg.preferredRole]
      ? msg.preferredRole
      : (guestOrder.find(r => !lobbyState.names[r]) || null);

    if (assigned && msg.playerName) {
      lobbyState.names[assigned] = msg.playerName;
      if (senderConn) {
        senderConn.peerRole = assigned;
        guestConns.set(assigned, senderConn);
        senderConn.send({
          type: "ROLE_ASSIGNED",
          roomId: lobbyState.roomId,
          role: assigned,
          hubName: lobbyState.hubName,
          mode: lobbyState.mode
        });
      }
      setNetStatus(`Мережа: ${msg.playerName} (${TEAM_META[assigned].label}) у хабі`);
      renderHubUi();
      broadcastHubState();
    }
    return;
  }

  if (msg.type === "ROLE_ASSIGNED") {
    if (msg.role && msg.role !== "blue") {
      lobbyState.role = msg.role;
      if (lobbyState.myNameConfirmed && lobbyState.myName) {
        lobbyState.names[lobbyState.role] = lobbyState.myName;
      }
    }
    if (msg.hubName) {
      lobbyState.hubName = msg.hubName;
    }
    renderPlayerNameView();
    renderHubUi();
    return;
  }

  if (msg.type === "HUB_SYNC") {
    if (msg.mode) lobbyState.mode = msg.mode;
    if (msg.hubName) lobbyState.hubName = msg.hubName;
    if (msg.names) {
      for (const k of Object.keys(msg.names)) {
        if (msg.names[k]) lobbyState.names[k] = msg.names[k];
      }
    }
    if (!lobbyState.isHost) {
      if (!lobbyState.myNameConfirmed) {
        lobbyState.role = assignGuestRole();
        renderPlayerNameView();
      } else if (lobbyState.myName) {
        lobbyState.names[lobbyState.role] = lobbyState.myName;
        sendGuestJoinIfReady();
      }
    }
    renderHubUi();
    if (msg.gameStarted && !lobbyState.gameStarted) {
      enterGameScreen(lobbyState.mode, true);
    }
    return;
  }

  if (msg.type === "GAME_SYNC" && msg.state) {
    applyGameStateFromNetwork(msg.state);
    if (lobbyState.isHost) {
      guestConns.forEach(conn => {
        if (conn && conn !== senderConn && conn.open) {
          conn.send(msg);
        }
      });
    }
  }
}

function connectGuestToHost(hostPeerId, roomId) {
  if (!peerInstance || peerInstance.destroyed || !peerInstance.open) return;
  if (hostConn && hostConn.open) return;

  try {
    if (hostConn) {
      try { hostConn.close(); } catch (_) {}
      hostConn = null;
    }
    const conn = peerInstance.connect(hostPeerId, { reliable: true });
    hostConn = conn;

    conn.on("open", () => {
      if (guestRetryTimer) {
        clearInterval(guestRetryTimer);
        guestRetryTimer = null;
      }
      setNetStatus("Мережа: з'єднано з хабом");
      sendGuestJoinIfReady();
      conn.send({ type: "HUB_REQUEST_SYNC", roomId });
    });

    conn.on("data", data => handleIncomingNetworkMessage(data, conn));

    conn.on("close", () => {
      if (hostConn === conn) hostConn = null;
    });

    conn.on("error", () => {
      setNetStatus("Мережа: повторна спроба з'єднання з хабом...");
    });
  } catch (_) {
    setNetStatus("Мережа: очікування каналу зв'язку...");
  }
}

function initPeerNetworking(roomId, isHost) {
  if (guestRetryTimer) {
    clearInterval(guestRetryTimer);
    guestRetryTimer = null;
  }
  if (reconnectBackoffTimer) {
    clearTimeout(reconnectBackoffTimer);
    reconnectBackoffTimer = null;
  }
  if (peerInstance) {
    try { peerInstance.destroy(); } catch (_) {}
    peerInstance = null;
  }
  hostConn = null;
  guestConns.clear();

  if (typeof Peer === "undefined") {
    setNetStatus("Мережа: локальний режим (PeerJS не завантажено)");
    return;
  }

  const hostPeerId = `canyon_warriors_v1_${roomId}_blue`;
  const myPeerId = isHost ? hostPeerId : `canyon_warriors_v1_${roomId}_${Math.random().toString(36).slice(2, 7)}`;

  try {
    peerInstance = new Peer(myPeerId, PEER_OPTIONS);
  } catch (_) {
    setNetStatus("Мережа: помилка ініціалізації PeerJS");
    return;
  }

  setNetStatus(isHost ? "Мережа: створення хабу..." : "Мережа: підключення до хабу...");

  peerInstance.on("open", () => {
    if (isHost) {
      setNetStatus("Мережа: хаб готовий до підключення гравців");
      broadcastHubState();
    } else {
      setNetStatus("Мережа: пошук хабу...");
      connectGuestToHost(hostPeerId, roomId);
      guestRetryTimer = setInterval(() => {
        if (hostConn && hostConn.open) {
          sendGuestJoinIfReady();
          return;
        }
        connectGuestToHost(hostPeerId, roomId);
      }, 2200);
    }
  });

  peerInstance.on("connection", conn => {
    conn.on("open", () => {
      setNetStatus("Мережа: гравець підключився до каналу");
      conn.send({
        type: "HUB_SYNC",
        roomId: lobbyState.roomId,
        mode: lobbyState.mode,
        hubName: lobbyState.hubName,
        names: { ...lobbyState.names },
        gameStarted: lobbyState.gameStarted
      });
    });
    conn.on("data", data => handleIncomingNetworkMessage(data, conn));
  });

  peerInstance.on("disconnected", () => {
    setNetStatus("Мережа: зв'язок з брокером перервано, перепідключаємо...");
    reconnectBackoffTimer = setTimeout(() => {
      if (peerInstance && !peerInstance.destroyed) {
        try { peerInstance.reconnect(); } catch (_) {}
      }
    }, 1500);
  });

  peerInstance.on("error", err => {
    const errType = err && err.type ? err.type : "unknown";
    if (!isHost && errType === "peer-unavailable") {
      setNetStatus("Мережа: хаб ще не відкрито або очікує (peer-unavailable)");
      return;
    }
    setNetStatus(`Мережа: стан зв'язку (${errType})`);
  });
}

function initHubChannel(roomId, isHost) {
  if (hubChannel) hubChannel.close();
  if ("BroadcastChannel" in window) {
    hubChannel = new BroadcastChannel(`canyon_hub_${roomId}`);
    hubChannel.onmessage = event => handleIncomingNetworkMessage(event.data, null);
    hubChannel.postMessage({ type: "HUB_REQUEST_SYNC", roomId });
  }
  initPeerNetworking(roomId, isHost);
}

function renderPlayerNameView() {
  const modeLabel = lobbyState.mode === "online_1v3" ? "1vs3" : "1vs1";
  document.getElementById("player-step-title").textContent =
    lobbyState.isHost ? `Крок 2: Ім'я (${modeLabel})` : `Вхід у лоббі (${modeLabel})`;

  const infoEl = document.getElementById("player-step-hub-info");
  infoEl.textContent = lobbyState.hubName
    ? `Лоббі: ${lobbyState.hubName} (код: ${lobbyState.roomId})`
    : `Код лоббі: ${lobbyState.roomId || ""}`;

  document.getElementById("name-input-label").textContent =
    `Введіть ім'я для команди «${TEAM_META[lobbyState.role].label}»:`;
}

function renderHubUi() {
  const order = getExpectedJoinOrder();
  document.getElementById("hub-title").textContent =
    lobbyState.mode === "online_1v3" ? "Онлайн-хаб (1vs3)" : "Онлайн-хаб (1vs1)";

  const tagEl = document.getElementById("hub-tag-display");
  tagEl.textContent = lobbyState.hubName
    ? `Лоббі: ${lobbyState.hubName} (код: ${lobbyState.roomId})`
    : `Код лоббі: ${lobbyState.roomId || ""}`;

  const playersBox = document.getElementById("hub-players");
  playersBox.innerHTML = "";
  for (const role of order) {
    const row = document.createElement("div");
    row.className = `player-slot ${TEAM_META[role].slotClass}`;
    row.innerHTML = `<span>${TEAM_META[role].label}:</span><strong>${lobbyState.names[role] || "очікується"}</strong>`;
    playersBox.appendChild(row);
  }

  const allJoined = order.every(r => Boolean(lobbyState.names[r]));
  const canStart = allJoined && lobbyState.isHost;
  document.getElementById("start-online-game-btn").disabled = !canStart;
}

function startHostCreationFlow(mode) {
  lobbyState.mode = mode;
  lobbyState.isHost = true;
  lobbyState.roomId = createRoomId();
  lobbyState.hubName = "";
  lobbyState.role = "blue";
  lobbyState.myName = "";
  lobbyState.myNameConfirmed = false;
  lobbyState.names = { blue: null, red: null, yellow: null, green: null };
  lobbyState.gameStarted = false;

  document.getElementById("name-step-mode-title").textContent =
    mode === "online_1v3" ? "Крок 1: Назва лоббі (1vs3)" : "Крок 1: Назва лоббі (1vs1)";
  document.getElementById("hub-name-input").value = "";

  showLobbyView("hub-name-view");
  document.getElementById("hub-name-input").focus();
}

function confirmHubNameStep() {
  const hubInput = document.getElementById("hub-name-input");
  const trimmedHub = hubInput.value.trim();
  if (!trimmedHub) {
    hubInput.focus();
    return;
  }

  lobbyState.hubName = trimmedHub;
  try {
    window.history.replaceState({}, "", getInviteUrl(lobbyState.roomId, lobbyState.mode, lobbyState.hubName));
  } catch (_) {}

  initHubChannel(lobbyState.roomId, true);

  document.getElementById("player-name-input").value = "";
  renderPlayerNameView();
  showLobbyView("player-name-view");
  document.getElementById("player-name-input").focus();
}

function openGuestJoinFlow(mode) {
  lobbyState.mode = mode;
  lobbyState.isHost = false;
  lobbyState.roomId = getRoomIdFromUrl() || createRoomId();
  lobbyState.hubName = getHubNameFromUrl();
  lobbyState.role = assignGuestRole();
  lobbyState.myName = "";
  lobbyState.myNameConfirmed = false;
  lobbyState.names = { blue: null, red: null, yellow: null, green: null };
  lobbyState.gameStarted = false;

  initHubChannel(lobbyState.roomId, false);

  document.getElementById("player-name-input").value = "";
  renderPlayerNameView();
  showLobbyView("player-name-view");
  document.getElementById("player-name-input").focus();
}

function confirmPlayerNameStep() {
  const input = document.getElementById("player-name-input");
  const trimmedName = input.value.trim();
  if (!trimmedName) {
    input.focus();
    return;
  }

  if (!lobbyState.isHost && lobbyState.names[lobbyState.role]) {
    lobbyState.role = assignGuestRole();
  }

  lobbyState.myName = trimmedName;
  lobbyState.myNameConfirmed = true;
  lobbyState.names[lobbyState.role] = trimmedName;

  if (lobbyState.isHost) {
    try {
      window.history.replaceState({}, "", getInviteUrl(lobbyState.roomId, lobbyState.mode, lobbyState.hubName));
    } catch (_) {}
  }

  document.getElementById("copy-feedback").textContent = "";
  renderHubUi();
  showLobbyView("online-hub-view");

  sendGuestJoinIfReady();
  broadcastHubState();
}

function copyInviteLink() {
  if (!lobbyState.roomId) lobbyState.roomId = createRoomId();
  const url = getInviteUrl(lobbyState.roomId, lobbyState.mode, lobbyState.hubName);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).catch(() => {});
  }
  document.getElementById("copy-feedback").textContent = "Посилання скопійовано!";
}

function enterGameScreen(mode, fromRemoteSync = false) {
  if (guestRetryTimer) {
    clearInterval(guestRetryTimer);
    guestRetryTimer = null;
  }
  lobbyState.mode = mode;
  lobbyState.gameStarted = true;
  document.getElementById("lobby-screen").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  if (!fromRemoteSync) {
    initGame(false);
  }
}

function bindLobbyEvents() {
  const localBtn = document.getElementById("play-local-btn");
  const online1v1Btn = document.getElementById("play-online-1v1-btn");
  const online1v3Btn = document.getElementById("play-online-1v3-btn");
  const backFromHubNameBtn = document.getElementById("back-from-hub-name-btn");
  const confirmHubNameBtn = document.getElementById("confirm-hub-name-btn");
  const hubNameInput = document.getElementById("hub-name-input");
  const backFromPlayerNameBtn = document.getElementById("back-from-player-name-btn");
  const okBtn = document.getElementById("confirm-name-btn");
  const nameInput = document.getElementById("player-name-input");
  const backToMenuBtn = document.getElementById("back-to-menu-btn");
  const copyBtn = document.getElementById("copy-invite-btn");
  const startOnlineBtn = document.getElementById("start-online-game-btn");

  if (localBtn) {
    localBtn.onclick = () => {
      lobbyState.isHost = false;
      lobbyState.names = { blue: null, red: null, yellow: null, green: null };
      lobbyState.hubName = "";
      enterGameScreen("local", false);
    };
  }

  if (online1v1Btn) {
    online1v1Btn.onclick = () => startHostCreationFlow("online_1v1");
  }

  if (online1v3Btn) {
    online1v3Btn.onclick = () => startHostCreationFlow("online_1v3");
  }

  if (backFromHubNameBtn) {
    backFromHubNameBtn.onclick = () => showLobbyView("mode-select-view");
  }

  if (confirmHubNameBtn) {
    confirmHubNameBtn.onclick = confirmHubNameStep;
  }

  if (hubNameInput) {
    hubNameInput.onkeydown = e => {
      if (e.key === "Enter") confirmHubNameStep();
    };
  }

  if (backFromPlayerNameBtn) {
    backFromPlayerNameBtn.onclick = () => {
      if (lobbyState.isHost) {
        showLobbyView("hub-name-view");
      } else {
        showLobbyView("mode-select-view");
      }
    };
  }

  if (okBtn) {
    okBtn.onclick = confirmPlayerNameStep;
  }

  if (nameInput) {
    nameInput.onkeydown = e => {
      if (e.key === "Enter") confirmPlayerNameStep();
    };
  }

  if (backToMenuBtn) {
    backToMenuBtn.onclick = () => showLobbyView("mode-select-view");
  }

  if (copyBtn) {
    copyBtn.onclick = copyInviteLink;
  }

  if (startOnlineBtn) {
    startOnlineBtn.onclick = () => {
      enterGameScreen(lobbyState.mode, false);
    };
  }

  if (getRoomIdFromUrl()) {
    const urlMode = getModeFromUrl() === "online_1v3" ? "online_1v3" : "online_1v1";
    openGuestJoinFlow(urlMode);
  }
}

window.addEventListener("keydown", e => {
  if (musicEnabled) {
    ensureAudioCtx();
    startAdventureMusic();
  }
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    keysDown.add(e.key);
  }
});

window.addEventListener("keyup", e => {
  keysDown.delete(e.key);
});

if (canvas) {
  canvas.addEventListener("mousemove", handleCanvasMove);
  canvas.addEventListener("click", handleCanvasClick);
  canvas.addEventListener("dblclick", handleCanvasDblClick);
}

document.getElementById("end-turn-btn").addEventListener("click", () => scheduleStepSwitch(false));
document.getElementById("restart-btn").addEventListener("click", () => initGame(false));
document.getElementById("music-toggle-btn").addEventListener("click", toggleMusic);

setInterval(() => {
  if (!state || !state.units || state.winner) return;
  const cam = getMyCamera();
  let needsRedraw = false;
  if (keysDown.has("ArrowLeft")) { cam.x = Math.max(0, cam.x - 1); needsRedraw = true; }
  if (keysDown.has("ArrowRight")) { cam.x = Math.min(MAP_W - VIEW_W, cam.x + 1); needsRedraw = true; }
  if (keysDown.has("ArrowUp")) { cam.y = Math.max(0, cam.y - 1); needsRedraw = true; }
  if (keysDown.has("ArrowDown")) { cam.y = Math.min(MAP_H - VIEW_H, cam.y + 1); needsRedraw = true; }

  const now = performance.now();
  const hasPopups = Array.isArray(state.damagePopups) && state.damagePopups.length > 0;
  if (now < state.shakeUntil + 50 || state.arrowTraces.some(t => now < t.flashUntil + 50) || state.slashAnims.length > 0 || hasPopups) {
    needsRedraw = true;
  }
  if (needsRedraw) renderCanvas();
}, 35);

setInterval(() => {
  if (!state || !state.units || state.winner || state.isTransitioning) return;
  if (isOnlineMode() && lobbyState.role !== "blue") return;
  state.timeLeft -= 1;
  if (state.timeLeft <= 0) {
    scheduleStepSwitch(true);
  } else {
    document.getElementById("timer-val").textContent = state.timeLeft;
  }
}, 1000);

window.addEventListener("DOMContentLoaded", () => {
  bindLobbyEvents();
});
// server/ludo.js
const COLORS = ["red", "green", "yellow", "blue"];

// A simple circular track of 52 cells + home stretch not fully modeled (MVP).
// Each player has a "start" index. Tokens start at -1 (base). To enter: roll 6.
const TRACK_LEN = 52;
const START_INDEX = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39
};

// Safe tiles (common Ludo safe spots; can tweak)
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

function makePlayer(color, name) {
  return {
    color,
    name,
    tokens: [-1, -1, -1, -1], // -1 = in base, otherwise track index 0..51
    finished: 0
  };
}

export function createGame(roomId, hostName) {
  return {
    roomId,
    players: [makePlayer("red", hostName)],
    status: "lobby", // lobby | playing | ended
    turnIndex: 0,
    lastRoll: null,
    mustMove: false,
    message: "Waiting for players...",
    captureEnabled: true
  };
}

export function canJoin(game) {
  return game.status === "lobby" && game.players.length < 4;
}

export function addPlayer(game, name) {
  const used = new Set(game.players.map(p => p.color));
  const color = COLORS.find(c => !used.has(c));
  if (!color) return null;
  const p = makePlayer(color, name);
  game.players.push(p);
  return p;
}

export function startGame(game) {
  if (game.players.length < 2) {
    game.message = "Need at least 2 players to start.";
    return false;
  }
  game.status = "playing";
  game.turnIndex = 0;
  game.lastRoll = null;
  game.mustMove = false;
  game.message = `${game.players[0].name} (${game.players[0].color}) turn`;
  return true;
}

export function currentPlayer(game) {
  return game.players[game.turnIndex];
}

export function rollDice(game, socketIdToPlayerIndex) {
  if (game.status !== "playing") return { ok: false, error: "Game not started." };

  const roll = 1 + Math.floor(Math.random() * 6);
  game.lastRoll = roll;
  game.mustMove = true;
  return { ok: true, roll };
}

// Check if token can move "roll" steps.
// - If token in base (-1): can enter only if roll==6, goes to start index.
// - If on track: moves forward mod 52.
export function getLegalMoves(game) {
  const p = currentPlayer(game);
  const roll = game.lastRoll;
  if (!game.mustMove || !roll) return [];

  const legal = [];
  for (let i = 0; i < 4; i++) {
    const pos = p.tokens[i];
    if (pos === -1) {
      if (roll === 6) legal.push({ tokenIndex: i, from: -1, to: START_INDEX[p.color] });
    } else {
      legal.push({ tokenIndex: i, from: pos, to: (pos + roll) % TRACK_LEN });
    }
  }
  return legal;
}

function captureIfNeeded(game, moverColor, landingIndex) {
  if (!game.captureEnabled) return [];

  // If landing on SAFE, no capture.
  if (SAFE.has(landingIndex)) return [];

  const captured = [];
  for (const pl of game.players) {
    if (pl.color === moverColor) continue;
    for (let t = 0; t < 4; t++) {
      if (pl.tokens[t] === landingIndex) {
        pl.tokens[t] = -1;
        captured.push({ color: pl.color, tokenIndex: t });
      }
    }
  }
  return captured;
}

export function moveToken(game, tokenIndex) {
  if (game.status !== "playing") return { ok: false, error: "Game not started." };
  const p = currentPlayer(game);
  const roll = game.lastRoll;

  if (!game.mustMove || !roll) return { ok: false, error: "Roll first." };

  const legal = getLegalMoves(game).find(m => m.tokenIndex === tokenIndex);
  if (!legal) return { ok: false, error: "Illegal move." };

  p.tokens[tokenIndex] = legal.to;

  const captured = captureIfNeeded(game, p.color, legal.to);

  // Turn rules (MVP): if roll != 6 => next player, else same player continues
  if (roll !== 6) game.turnIndex = (game.turnIndex + 1) % game.players.length;

  game.lastRoll = null;
  game.mustMove = false;
  const next = currentPlayer(game);
  game.message = `${next.name} (${next.color}) turn`;

  return { ok: true, move: legal, captured };
}


const socket = io();

const el = (id) => document.getElementById(id);

const statusPill = el("statusPill");
const nameInput = el("name");
const roomInput = el("roomId");
const createRoomBtn = el("createRoom");
const joinRoomBtn = el("joinRoom");
const startGameBtn = el("startGame");
const rollBtn = el("rollBtn");
const chatLog = el("chatLog");
const chatInput = el("chatInput");
const sendChatBtn = el("sendChat");

const roomLabel = el("roomLabel");
const youLabel = el("youLabel");
const turnText = el("turnText");
const diceNum = el("diceNum");
const tokenBtns = el("tokenBtns");
const hint = el("hint");
const board = el("board");

let myColor = null;
let currentRoom = null;
let lastLegalMoves = [];
let gameState = null;

function addChat({ system, name, color, text }) {
  const div = document.createElement("div");
  div.className = "msg" + (system ? " system" : "");
  const who = document.createElement("div");
  who.className = "who";
  who.textContent = system ? "System" : `${name} (${color})`;
  const body = document.createElement("div");
  body.textContent = text;
  div.appendChild(who);
  div.appendChild(body);
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function setStatus(connected) {
  statusPill.textContent = connected ? "Connected" : "Disconnected";
  statusPill.style.borderColor = connected ? "rgba(34,197,94,.35)" : "rgba(239,68,68,.35)";
  statusPill.style.background = connected ? "rgba(34,197,94,.15)" : "rgba(239,68,68,.12)";
}

socket.on("connect", () => setStatus(true));
socket.on("disconnect", () => setStatus(false));

socket.on("error:msg", (msg) => addChat({ system: true, text: msg }));

socket.on("chat:msg", (msg) => addChat(msg));

socket.on("room:state", ({ roomId, game }) => {
  currentRoom = roomId;
  gameState = game;

  // determine my color from stored sessions? MVP: infer by matching name not safe.
  // We'll set myColor by asking server via join/create flow events; so we set locally there.
  roomLabel.textContent = roomId;
  youLabel.textContent = myColor ? myColor : "—";

  startGameBtn.disabled = !(myColor === "red" && game.status === "lobby");
  rollBtn.disabled = !(game.status === "playing" && myColor === game.players[game.turnIndex].color);

  turnText.textContent = game.message || "—";
  renderBoard(game);
});

socket.on("game:rolled", ({ roll, legalMoves }) => {
  diceNum.textContent = roll;
  lastLegalMoves = legalMoves || [];
  renderTokenButtons();
  hint.textContent = lastLegalMoves.length ? "Pick a token to move." : "No legal moves.";
});

socket.on("game:moved", ({ move, captured }) => {
  diceNum.textContent = "—";
  lastLegalMoves = [];
  renderTokenButtons();
  if (captured?.length) {
    addChat({ system: true, text: `Capture! ${captured.map(c => `${c.color} token #${c.tokenIndex+1}`).join(", ")}` });
  }
});

function renderTokenButtons() {
  tokenBtns.innerHTML = "";
  for (let i = 0; i < 4; i++) {
    const b = document.createElement("button");
    b.textContent = `Token ${i + 1}`;
    const legal = lastLegalMoves.find(m => m.tokenIndex === i);
    b.disabled = !legal;
    b.onclick = () => socket.emit("game:move", { tokenIndex: i });
    tokenBtns.appendChild(b);
  }
}

function renderBoard(game) {
  // simple 13x? grid visual; we map 52 cells into 52 displayed cells
  // We'll render 52 cells then fill remaining spots to make grid look nice.
  board.innerHTML = "";

  const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

  const cellsToRender = 65; // 13x5 grid
  for (let i = 0; i < cellsToRender; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";

    if (SAFE.has(i)) cell.classList.add("safe");

    // Put pips if any token is on index i (track only 0..51)
    if (i < 52) {
      for (const p of game.players) {
        p.tokens.forEach((pos) => {
          if (pos === i) {
            const pip = document.createElement("div");
            pip.className = `pip ${p.color}`;
            // offset multiple pips
            pip.style.left = `${6 + Math.floor(Math.random()*8)}px`;
            pip.style.top = `${6 + Math.floor(Math.random()*8)}px`;
            cell.appendChild(pip);
          }
        });
      }
    } else {
      cell.style.opacity = ".25";
    }

    board.appendChild(cell);
  }

  renderTokenButtons();
}

function ensureBasics() {
  const name = nameInput.value.trim();
  const roomId = roomInput.value.trim();
  if (!name) {
    addChat({ system: true, text: "Enter your name first." });
    return null;
  }
  if (!roomId) {
    addChat({ system: true, text: "Enter a Room ID (e.g. team8)." });
    return null;
  }
  return { name, roomId };
}

createRoomBtn.onclick = () => {
  const v = ensureBasics();
  if (!v) return;
  myColor = "red";
  currentRoom = v.roomId;
  youLabel.textContent = myColor;
  socket.emit("room:create", v);
};

joinRoomBtn.onclick = () => {
  const v = ensureBasics();
  if (!v) return;
  // color assigned by server; we’ll infer once state comes in by matching name is not robust.
  // Quick MVP: ask user to remember their color from system message; but we can do better:
  // We'll temporarily set unknown and update from system "joined as X" message isn't structured.
  // For now, set to null; user sees it when state refreshes? We'll keep null.
  currentRoom = v.roomId;
  socket.emit("room:join", v);

  // Small helper: once state arrives, if myColor is null, try match by name.
  // (Not perfect if duplicate names.)
  socket.once("room:state", ({ game }) => {
    if (!myColor) {
      const me = game.players.find(p => p.name === v.name);
      if (me) myColor = me.color;
      youLabel.textContent = myColor || "—";
    }
  });
};

startGameBtn.onclick = () => socket.emit("game:start");
rollBtn.onclick = () => socket.emit("game:roll");

sendChatBtn.onclick = sendChat;
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendChat();
});

function sendChat() {
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit("chat:send", { text });
  chatInput.value = "";
}


// server/server.js
import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import { fileURLToPath } from "url";

import { createGame, canJoin, addPlayer, startGame, rollDice, getLegalMoves, moveToken } from "./ludo.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);

const PORT = process.env.PORT || 3000;

// Serve frontend
app.use(express.static(path.join(__dirname, "..", "public")));

// In-memory games: roomId -> game
const games = new Map();

// socket.id -> { roomId, playerColor }
const sessions = new Map();

function emitRoomState(roomId) {
  const game = games.get(roomId);
  if (!game) return;
  io.to(roomId).emit("room:state", {
    roomId,
    game
  });
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ roomId, name }) => {
    if (!roomId || !name) return socket.emit("error:msg", "Room ID and name required.");
    if (games.has(roomId)) return socket.emit("error:msg", "Room already exists.");

    const game = createGame(roomId, name);
    games.set(roomId, game);

    sessions.set(socket.id, { roomId, playerColor: "red" });
    socket.join(roomId);

    io.to(roomId).emit("chat:msg", { system: true, text: `${name} created the room.` });
    emitRoomState(roomId);
  });

  socket.on("room:join", ({ roomId, name }) => {
    const game = games.get(roomId);
    if (!game) return socket.emit("error:msg", "Room not found.");
    if (!name) return socket.emit("error:msg", "Name required.");
    if (!canJoin(game)) return socket.emit("error:msg", "Room is full or game already started.");

    const p = addPlayer(game, name);
    if (!p) return socket.emit("error:msg", "Could not join.");

    sessions.set(socket.id, { roomId, playerColor: p.color });
    socket.join(roomId);

    io.to(roomId).emit("chat:msg", { system: true, text: `${name} joined as ${p.color}.` });
    emitRoomState(roomId);
  });

  socket.on("chat:send", ({ text }) => {
    const s = sessions.get(socket.id);
    if (!s) return;
    const game = games.get(s.roomId);
    if (!game) return;

    const player = game.players.find(p => p.color === s.playerColor);
    const name = player?.name || "Unknown";
    io.to(s.roomId).emit("chat:msg", { name, color: s.playerColor, text: String(text || "").slice(0, 500) });
  });

  socket.on("game:start", () => {
    const s = sessions.get(socket.id);
    if (!s) return;
    const game = games.get(s.roomId);
    if (!game) return;

    // only host (red) can start in this MVP
    if (s.playerColor !== "red") return socket.emit("error:msg", "Only host can start.");

    const ok = startGame(game);
    if (!ok) return socket.emit("error:msg", game.message);

    io.to(s.roomId).emit("chat:msg", { system: true, text: `Game started!` });
    emitRoomState(s.roomId);
  });

  socket.on("game:roll", () => {
    const s = sessions.get(socket.id);
    if (!s) return;
    const game = games.get(s.roomId);
    if (!game) return;

    const current = game.players[game.turnIndex];
    if (current.color !== s.playerColor) return socket.emit("error:msg", "Not your turn.");

    const r = rollDice(game);
    if (!r.ok) return socket.emit("error:msg", r.error);

    io.to(s.roomId).emit("game:rolled", { roll: r.roll, legalMoves: getLegalMoves(game) });
    emitRoomState(s.roomId);
  });

  socket.on("game:move", ({ tokenIndex }) => {
    const s = sessions.get(socket.id);
    if (!s) return;
    const game = games.get(s.roomId);
    if (!game) return;

    const current = game.players[game.turnIndex];
    if (current.color !== s.playerColor) return socket.emit("error:msg", "Not your turn.");

    const res = moveToken(game, Number(tokenIndex));
    if (!res.ok) return socket.emit("error:msg", res.error);

    io.to(s.roomId).emit("game:moved", res);
    emitRoomState(s.roomId);
  });

  socket.on("disconnect", () => {
    const s = sessions.get(socket.id);
    if (!s) return;
    const game = games.get(s.roomId);
    sessions.delete(socket.id);

    if (!game) return;

    const player = game.players.find(p => p.color === s.playerColor);
    if (player) {
      io.to(s.roomId).emit("chat:msg", { system: true, text: `${player.name} (${player.color}) disconnected.` });
    }
    // MVP: we don't remove player or reassign turns; keep it simple.
    emitRoomState(s.roomId);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});


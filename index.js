// index.js
const { createServer } = require('http');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3001;

const httpServer = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); res.end('OK'); return; }
  res.writeHead(200);
  res.end('Literature Game Server running!');
});

const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

const rooms = {};

function generateCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function broadcastRoom(code) {
  const room = rooms[code];
  if (!room) return;
  io.to(code).emit('room:update', { players: room.players });
}

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);
  let currentRoom = null;

  socket.on('room:create', ({ playerName }, callback) => {
    const code = generateCode();
    rooms[code] = {
      code, host: socket.id,
      players: [{ id: socket.id, name: playerName, team: 'A', isHost: true }],
      gameStarted: false,
    };
    socket.join(code);
    currentRoom = code;
    callback({ code });
    broadcastRoom(code);
  });

  socket.on('room:join', ({ playerName, code }, callback) => {
    const room = rooms[code];
    if (!room) { callback({ error: 'Room not found. Check the code.' }); return; }
    if (room.gameStarted) { callback({ error: 'Game already started!' }); return; }
    if (room.players.length >= 8) { callback({ error: 'Room is full (max 8)' }); return; }
    const team = room.players.length % 2 === 0 ? 'A' : 'B';
    room.players.push({ id: socket.id, name: playerName, team, isHost: false });
    socket.join(code);
    currentRoom = code;
    callback({});
    broadcastRoom(code);
  });

  socket.on('room:start', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.host !== socket.id) return;
    if (room.players.length < 6) { socket.emit('error', { message: 'Need at least 6 players!' }); return; }
    const n = Math.min(room.players.length, 8);
    room.gameStarted = true;
    io.to(currentRoom).emit('game:start', {
      playerNames: room.players.slice(0, n).map(p => p.name),
      playerCount: n, mode: 'online',
      bots: Array(n).fill(false),
    });
  });

  socket.on('game:action', (data) => {
    if (!currentRoom) return;
    socket.to(currentRoom).emit('game:action', { ...data, from: socket.id });
  });

  socket.on('chat:message', ({ message }) => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    const player = room?.players.find(p => p.id === socket.id);
    if (!player) return;
    io.to(currentRoom).emit('chat:message', { player: player.name, message, timestamp: Date.now() });
  });

  socket.on('disconnect', () => {
    if (!currentRoom || !rooms[currentRoom]) return;
    const room = rooms[currentRoom];
    room.players = room.players.filter(p => p.id !== socket.id);
    if (room.players.length === 0) { delete rooms[currentRoom]; return; }
    if (room.host === socket.id) { room.host = room.players[0].id; room.players[0].isHost = true; }
    broadcastRoom(currentRoom);
  });
});

httpServer.listen(PORT, () => console.log(`Server on port ${PORT}`));

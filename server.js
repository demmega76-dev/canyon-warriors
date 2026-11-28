const http = require("http");
const WebSocket = require("ws");

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Canyon Warriors WebSocket server is running");
});

const wss = new WebSocket.Server({ server });
const rooms = new Map();

wss.on("connection", (ws) => {
  let currentRoom = null;

  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch (_) {
      return;
    }

    if (!data || typeof data.roomId !== "string" || !data.roomId.trim()) {
      return;
    }

    const roomId = data.roomId.trim();
    if (currentRoom && currentRoom !== roomId && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
    }

    currentRoom = roomId;
    if (!rooms.has(currentRoom)) {
      rooms.set(currentRoom, new Set());
    }
    rooms.get(currentRoom).add(ws);

    const payload = JSON.stringify(data);
    for (const client of rooms.get(currentRoom)) {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        try {
          client.send(payload);
        } catch (_) {}
      }
    }
  });

  ws.on("close", () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) {
        rooms.delete(currentRoom);
      }
    }
  });

  ws.on("error", () => {});
});

server.listen(PORT, () => {
  console.log("Server running on " + PORT);
});
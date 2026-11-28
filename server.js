const WebSocket = require("ws");
const wss = new WebSocket.Server({ port: 8080 });
const rooms = new Map();

wss.on("connection", (ws) => {
  let currentRoom = null;
  ws.on("message", (raw) => {
    let data;
    try { data = JSON.parse(raw.toString()); } catch (_) { return; }
    if (data.roomId) {
      currentRoom = data.roomId;
      if (!rooms.has(currentRoom)) rooms.set(currentRoom, new Set());
      rooms.get(currentRoom).add(ws);
      for (const client of rooms.get(currentRoom)) {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(data));
        }
      }
    }
  });
  ws.on("close", () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
    }
  });
});

console.log("Server running on 8080");
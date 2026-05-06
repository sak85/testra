import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";

const WS_BASE = import.meta.env.VITE_WS_BASE ?? "";

export function useLiveSession(sessionId: string | null) {
  const [lastEvent, setLastEvent] = useState<unknown>(null);

  useEffect(() => {
    if (!sessionId) return;

    const socket: Socket = WS_BASE
      ? io(`${WS_BASE}/realtime`, { path: "/socket.io", transports: ["websocket"] })
      : io("/realtime", { path: "/socket.io", transports: ["websocket"] });

    socket.on("connect", () => {
      socket.emit("subscribe", { sessionId });
    });

    socket.on("run:progress", (payload: unknown) => {
      setLastEvent(payload);
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionId]);

  return lastEvent;
}

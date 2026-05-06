import { Logger } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";

@WebSocketGateway({
  cors: { origin: "*" },
  namespace: "/realtime",
})
export class RunsGateway {
  private readonly logger = new Logger(RunsGateway.name);

  @WebSocketServer()
  server!: Server;

  emitSessionProgress(sessionId: string, payload: unknown) {
    this.server.to(`session:${sessionId}`).emit("run:progress", payload);
  }

  @SubscribeMessage("subscribe")
  handleSubscribe(@ConnectedSocket() client: Socket, @MessageBody() body: { sessionId?: string }) {
    const sessionId = body?.sessionId;
    if (!sessionId) {
      client.emit("error", { message: "sessionId required" });
      return;
    }
    void client.join(`session:${sessionId}`);
    this.logger.log(`Client ${client.id} subscribed ${sessionId}`);
    client.emit("subscribed", { sessionId });
  }
}

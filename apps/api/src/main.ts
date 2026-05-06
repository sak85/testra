import { NestFactory } from "@nestjs/core";
import { IoAdapter } from "@nestjs/platform-socket.io";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useWebSocketAdapter(new IoAdapter(app));
  const origin = process.env.CORS_ORIGIN ?? "http://localhost:5173";
  app.enableCors({ origin: origin.split(",").map((s) => s.trim()), credentials: true });
  app.setGlobalPrefix("api/v1");
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port);
  console.log(`Testra API listening on http://localhost:${port}/api/v1`);
}

bootstrap();

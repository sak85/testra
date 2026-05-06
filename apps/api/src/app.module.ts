import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { DatabaseModule } from "./database/database.module";
import { RunsModule } from "./runs/runs.module";
import { RealtimeModule } from "./realtime/realtime.module";

@Module({
  imports: [
    MongooseModule.forRoot(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/test_reporter"),
    DatabaseModule,
    RunsModule,
    RealtimeModule,
  ],
})
export class AppModule {}

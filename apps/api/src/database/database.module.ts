import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { RUN_REPOSITORY, RunRepository } from "./run.repository";
import { MongoRunRepository } from "./mongo-run.repository";
import { RunAttempt, RunAttemptSchema } from "./schemas/run-attempt.schema";

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: RunAttempt.name, schema: RunAttemptSchema }])],
  providers: [
    {
      provide: RUN_REPOSITORY,
      useClass: MongoRunRepository,
    },
  ],
  exports: [RUN_REPOSITORY, MongooseModule],
})
export class DatabaseModule {}

export { RunRepository };

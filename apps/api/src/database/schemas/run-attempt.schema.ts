import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Schema as MongooseSchema } from "mongoose";

export type RunAttemptDocument = HydratedDocument<RunAttempt>;

@Schema({ _id: false })
export class StepResult {
  @Prop() keyword!: string;
  @Prop() text!: string;
  @Prop() status!: string;
  @Prop() durationMs?: number;
  @Prop() errorMessage?: string;
  @Prop() stackTrace?: string;
}

@Schema()
export class AttachmentRef {
  @Prop() id!: string;
  @Prop() filename!: string;
  @Prop() mimeType!: string;
  @Prop() dataBase64?: string;
  @Prop() url?: string;
}

@Schema()
export class ScenarioResult {
  @Prop() featureUri!: string;
  @Prop() featureName!: string;
  @Prop() scenarioName!: string;
  @Prop() pickleId?: string;
  @Prop({ type: [String], default: [] }) tags!: string[];
  @Prop() status!: string;
  @Prop() durationMs?: number;
  @Prop({ type: [StepResult], default: [] }) steps!: StepResult[];
  @Prop() errorMessage?: string;
  @Prop() stackTrace?: string;
  @Prop({ type: [AttachmentRef], default: [] }) attachments!: AttachmentRef[];
  @Prop() startedAt?: string;
  @Prop() finishedAt?: string;
}

@Schema()
export class Summary {
  @Prop() passed!: number;
  @Prop() failed!: number;
  @Prop() skipped!: number;
  @Prop() pending!: number;
  @Prop() total!: number;
}

@Schema({ collection: "run_attempts", timestamps: true })
export class RunAttempt {
  @Prop({ required: true, index: true }) sessionId!: string;
  @Prop({ required: true }) attemptNumber!: number;
  @Prop({ required: true, index: true }) projectKey!: string;
  @Prop({ index: true, sparse: true, unique: true }) clientRunKey?: string;
  @Prop({ default: "running" }) status!: string;
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} }) environment!: Record<string, unknown>;
  @Prop({ type: [ScenarioResult], default: [] }) scenarios!: ScenarioResult[];
  @Prop({ type: Summary }) summary?: Summary;
  @Prop() startedAt!: Date;
  @Prop() finishedAt?: Date;
}

export const RunAttemptSchema = SchemaFactory.createForClass(RunAttempt);
RunAttemptSchema.index({ sessionId: 1, attemptNumber: 1, projectKey: 1 }, { unique: true });

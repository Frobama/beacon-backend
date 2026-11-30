import {
  Field,
  ID,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';
import { RiskLevel } from '../../incidents/models/diagnosis.model.js';

/**
 * Lifecycle of a runbook execution, mirroring the incidents contract:
 * PENDING_APPROVAL -> APPROVED -> RUNNING -> SUCCEEDED | FAILED.
 * It can also terminate as REJECTED or EXPIRED.
 */
export enum RunbookExecutionStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  APPROVED = 'APPROVED',
  RUNNING = 'RUNNING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  REJECTED = 'REJECTED',
  EXPIRED = 'EXPIRED',
}

registerEnumType(RunbookExecutionStatus, { name: 'RunbookExecutionStatus' });

@ObjectType('RunbookParameterSpec')
export class RunbookParameterSpecModel {
  @Field()
  name: string;

  @Field()
  type: string;

  @Field()
  required: boolean;

  @Field()
  description: string;

  @Field(() => Int, { nullable: true })
  minimum?: number | null;

  @Field(() => Int, { nullable: true })
  maximum?: number | null;

  @Field(() => String, { nullable: true })
  pattern?: string | null;
}

@ObjectType('RunbookDefinition')
export class RunbookDefinitionModel {
  @Field()
  id: string;

  @Field()
  description: string;

  @Field(() => RiskLevel)
  risk: RiskLevel;

  @Field(() => [RunbookParameterSpecModel])
  params: RunbookParameterSpecModel[];

  @Field()
  kubectlEquivalent: string;

  @Field()
  requiresPreviousRevision: boolean;
}

@ObjectType('RunbookParam')
export class RunbookParamModel {
  @Field()
  key: string;

  @Field()
  value: string;
}

@InputType('RunbookParamInput')
export class RunbookParamInput {
  @Field()
  @IsString()
  @IsNotEmpty()
  key: string;

  @Field()
  @IsString()
  value: string;
}

@ObjectType('RunbookVerification')
export class RunbookVerificationModel {
  @Field()
  passed: boolean;

  @Field()
  details: string;
}

@ObjectType('RunbookResult')
export class RunbookResultModel {
  @Field(() => ID)
  executionId: string;

  @Field()
  runbookId: string;

  @Field()
  success: boolean;

  @Field()
  statusBefore: string;

  @Field()
  statusAfter: string;

  @Field()
  summary: string;

  @Field(() => RunbookVerificationModel)
  verification: RunbookVerificationModel;

  @Field()
  dryRun: boolean;

  @Field(() => Int)
  durationMs: number;
}

@ObjectType('RunbookExecution')
export class RunbookExecutionModel {
  @Field(() => ID)
  id: string;

  @Field(() => ID)
  incidentId: string;

  @Field()
  runbookId: string;

  @Field(() => [RunbookParamModel])
  params: RunbookParamModel[];

  @Field(() => RiskLevel)
  risk: RiskLevel;

  @Field(() => RunbookExecutionStatus)
  status: RunbookExecutionStatus;

  @Field()
  requestedBy: string;

  @Field()
  approvedBy: string;

  @Field()
  reason: string;

  @Field()
  resultSummary: string;

  @Field(() => Date, { nullable: true })
  requestedAt?: Date | null;

  @Field(() => Date, { nullable: true })
  approvedAt?: Date | null;

  @Field(() => Date, { nullable: true })
  startedAt?: Date | null;

  @Field(() => Date, { nullable: true })
  finishedAt?: Date | null;

  /** Structured outcome of the MCP execution, when known by this process. */
  @Field(() => RunbookResultModel, { nullable: true })
  result?: RunbookResultModel | null;
}

@InputType('RequestRunbookInput')
export class RequestRunbookInput {
  @Field(() => ID)
  @IsString()
  @IsNotEmpty()
  incidentId: string;

  @Field()
  @IsString()
  @IsNotEmpty()
  runbookId: string;

  @Field(() => [RunbookParamInput])
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RunbookParamInput)
  params: RunbookParamInput[];
}

import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import {
  RunbookExecution as ProtoRunbookExecution,
  RunbookExecutionStatus as ProtoStatus,
  RunbookRisk as ProtoRisk,
} from '../gen/beacon/incidents/v1/incidents.js';
import { Timestamp } from '../gen/google/protobuf/timestamp.js';
import {
  RunbookExecutionModel,
  RunbookExecutionStatus,
  RunbookParamModel,
} from './models/runbook.model.js';

/**
 * The gRPC client is configured with `enums: Number`, so enum fields arrive as
 * numbers. Tests (and any future client) may pass the string form, so the
 * helpers below accept both representations.
 */
function normalizeEnum<T extends Record<string, string | number>>(
  enumType: T,
  value: number | string,
): number {
  if (typeof value === 'number') {
    return value;
  }
  const numeric = enumType[value];
  return typeof numeric === 'number' ? numeric : -1;
}

const RISK_FROM_PROTO: Record<number, RiskLevel> = {
  [ProtoRisk.RUNBOOK_RISK_LOW]: RiskLevel.LOW,
  [ProtoRisk.RUNBOOK_RISK_MEDIUM]: RiskLevel.MEDIUM,
  [ProtoRisk.RUNBOOK_RISK_HIGH]: RiskLevel.HIGH,
};

const STATUS_FROM_PROTO: Record<number, RunbookExecutionStatus> = {
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_PENDING_APPROVAL]:
    RunbookExecutionStatus.PENDING_APPROVAL,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_APPROVED]: RunbookExecutionStatus.APPROVED,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_RUNNING]: RunbookExecutionStatus.RUNNING,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_SUCCEEDED]: RunbookExecutionStatus.SUCCEEDED,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_FAILED]: RunbookExecutionStatus.FAILED,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_REJECTED]: RunbookExecutionStatus.REJECTED,
  [ProtoStatus.RUNBOOK_EXECUTION_STATUS_EXPIRED]: RunbookExecutionStatus.EXPIRED,
};

const RISK_TO_PROTO: Record<RiskLevel, ProtoRisk> = {
  [RiskLevel.LOW]: ProtoRisk.RUNBOOK_RISK_LOW,
  [RiskLevel.MEDIUM]: ProtoRisk.RUNBOOK_RISK_MEDIUM,
  [RiskLevel.HIGH]: ProtoRisk.RUNBOOK_RISK_HIGH,
};

const STATUS_TO_PROTO: Record<RunbookExecutionStatus, ProtoStatus> = {
  [RunbookExecutionStatus.PENDING_APPROVAL]:
    ProtoStatus.RUNBOOK_EXECUTION_STATUS_PENDING_APPROVAL,
  [RunbookExecutionStatus.APPROVED]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_APPROVED,
  [RunbookExecutionStatus.RUNNING]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_RUNNING,
  [RunbookExecutionStatus.SUCCEEDED]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_SUCCEEDED,
  [RunbookExecutionStatus.FAILED]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_FAILED,
  [RunbookExecutionStatus.REJECTED]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_REJECTED,
  [RunbookExecutionStatus.EXPIRED]: ProtoStatus.RUNBOOK_EXECUTION_STATUS_EXPIRED,
};

export function riskFromProto(value: number | string): RiskLevel {
  return RISK_FROM_PROTO[normalizeEnum(ProtoRisk, value)] ?? RiskLevel.LOW;
}

export function statusFromProto(value: number | string): RunbookExecutionStatus {
  return (
    STATUS_FROM_PROTO[normalizeEnum(ProtoStatus, value)] ??
    RunbookExecutionStatus.PENDING_APPROVAL
  );
}

export function riskToProto(value: RiskLevel): ProtoRisk {
  return RISK_TO_PROTO[value];
}

export function statusToProto(value: RunbookExecutionStatus): ProtoStatus {
  return STATUS_TO_PROTO[value];
}

/** Converts a proto Timestamp to a Date, treating the epoch as "unset". */
export function timestampToDate(timestamp: Timestamp | undefined | null): Date | null {
  if (!timestamp) {
    return null;
  }
  const seconds = Number(timestamp.seconds ?? 0);
  const nanos = Number(timestamp.nanos ?? 0);
  if (seconds === 0 && nanos === 0) {
    return null;
  }
  return new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
}

export function toRunbookExecutionModel(
  execution: ProtoRunbookExecution,
): RunbookExecutionModel {
  return Object.assign(new RunbookExecutionModel(), {
    id: execution.id,
    incidentId: execution.incidentId,
    runbookId: execution.runbookId,
    params: Object.entries(execution.params ?? {}).map(([key, value]) =>
      Object.assign(new RunbookParamModel(), { key, value }),
    ),
    risk: riskFromProto(execution.risk),
    status: statusFromProto(execution.status),
    requestedBy: execution.requestedBy,
    approvedBy: execution.approvedBy,
    reason: execution.reason,
    resultSummary: execution.resultSummary,
    requestedAt: timestampToDate(execution.requestedAt),
    approvedAt: timestampToDate(execution.approvedAt),
    startedAt: timestampToDate(execution.startedAt),
    finishedAt: timestampToDate(execution.finishedAt),
  });
}

/** Turns the GraphQL param list back into the wire map. */
export function paramsToRecord(
  params: { key: string; value: string }[],
): Record<string, string> {
  const record: Record<string, string> = {};
  for (const param of params ?? []) {
    record[param.key] = param.value;
  }
  return record;
}

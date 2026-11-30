import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import {
  RunbookExecution as ProtoRunbookExecution,
  RunbookExecutionStatus as ProtoStatus,
  RunbookRisk as ProtoRisk,
} from '../gen/beacon/incidents/v1/incidents.js';
import {
  paramsToRecord,
  riskFromProto,
  riskToProto,
  statusFromProto,
  statusToProto,
  timestampToDate,
  toRunbookExecutionModel,
} from './runbook.mapper.js';
import { RunbookExecutionStatus } from './models/runbook.model.js';

describe('runbook mapper', () => {
  describe('riskFromProto', () => {
    it('maps numeric values from the gRPC client', () => {
      expect(riskFromProto(ProtoRisk.RUNBOOK_RISK_LOW)).toBe(RiskLevel.LOW);
      expect(riskFromProto(ProtoRisk.RUNBOOK_RISK_MEDIUM)).toBe(RiskLevel.MEDIUM);
      expect(riskFromProto(ProtoRisk.RUNBOOK_RISK_HIGH)).toBe(RiskLevel.HIGH);
    });

    it('maps string values and defaults unknown ones to LOW', () => {
      expect(riskFromProto('RUNBOOK_RISK_HIGH')).toBe(RiskLevel.HIGH);
      expect(riskFromProto('SOMETHING_ELSE')).toBe(RiskLevel.LOW);
      expect(riskFromProto(999)).toBe(RiskLevel.LOW);
    });
  });

  describe('statusFromProto', () => {
    it('maps numeric statuses', () => {
      expect(statusFromProto(ProtoStatus.RUNBOOK_EXECUTION_STATUS_PENDING_APPROVAL)).toBe(
        RunbookExecutionStatus.PENDING_APPROVAL,
      );
      expect(statusFromProto(ProtoStatus.RUNBOOK_EXECUTION_STATUS_SUCCEEDED)).toBe(
        RunbookExecutionStatus.SUCCEEDED,
      );
      expect(statusFromProto(ProtoStatus.RUNBOOK_EXECUTION_STATUS_EXPIRED)).toBe(
        RunbookExecutionStatus.EXPIRED,
      );
    });

    it('maps string statuses and defaults unknown ones to PENDING_APPROVAL', () => {
      expect(statusFromProto('RUNBOOK_EXECUTION_STATUS_FAILED')).toBe(
        RunbookExecutionStatus.FAILED,
      );
      expect(statusFromProto('UNKNOWN')).toBe(RunbookExecutionStatus.PENDING_APPROVAL);
    });
  });

  it('maps model enums back to proto values', () => {
    expect(riskToProto(RiskLevel.HIGH)).toBe(ProtoRisk.RUNBOOK_RISK_HIGH);
    expect(statusToProto(RunbookExecutionStatus.RUNNING)).toBe(
      ProtoStatus.RUNBOOK_EXECUTION_STATUS_RUNNING,
    );
  });

  describe('timestampToDate', () => {
    it('treats missing and epoch timestamps as unset', () => {
      expect(timestampToDate(undefined)).toBeNull();
      expect(timestampToDate(null)).toBeNull();
      expect(timestampToDate({ seconds: 0, nanos: 0 })).toBeNull();
    });

    it('converts seconds and nanos into a Date', () => {
      const date = timestampToDate({ seconds: 1_700_000_000, nanos: 500_000_000 });
      expect(date?.toISOString()).toBe('2023-11-14T22:13:20.500Z');
    });
  });

  it('converts a proto execution into a GraphQL model', () => {
    const proto = {
      id: 'exec-1',
      incidentId: 'inc-1',
      runbookId: 'restart_deployment',
      params: { namespace: 'demo-apps', deployment: 'demo-app' },
      risk: ProtoRisk.RUNBOOK_RISK_MEDIUM,
      status: ProtoStatus.RUNBOOK_EXECUTION_STATUS_SUCCEEDED,
      requestedBy: 'ana',
      approvedBy: 'bob',
      reason: '',
      resultSummary: 'done',
      requestedAt: { seconds: 1_700_000_000, nanos: 0 },
      approvedAt: { seconds: 1_700_000_060, nanos: 0 },
      startedAt: { seconds: 0, nanos: 0 },
      finishedAt: { seconds: 1_700_000_120, nanos: 0 },
    } as unknown as ProtoRunbookExecution;

    const model = toRunbookExecutionModel(proto);
    expect(model.id).toBe('exec-1');
    expect(model.incidentId).toBe('inc-1');
    expect(model.runbookId).toBe('restart_deployment');
    expect(model.risk).toBe(RiskLevel.MEDIUM);
    expect(model.status).toBe(RunbookExecutionStatus.SUCCEEDED);
    expect(model.params).toEqual([
      { key: 'namespace', value: 'demo-apps' },
      { key: 'deployment', value: 'demo-app' },
    ]);
    expect(model.requestedAt?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(model.approvedAt?.toISOString()).toBe('2023-11-14T22:14:20.000Z');
    expect(model.startedAt).toBeNull();
    expect(model.finishedAt?.toISOString()).toBe('2023-11-14T22:15:20.000Z');
  });

  it('tolerates executions without params', () => {
    const proto = {
      id: 'exec-2',
      incidentId: 'inc-2',
      runbookId: 'x',
      risk: ProtoRisk.RUNBOOK_RISK_LOW,
      status: ProtoStatus.RUNBOOK_EXECUTION_STATUS_PENDING_APPROVAL,
    } as unknown as ProtoRunbookExecution;
    expect(toRunbookExecutionModel(proto).params).toEqual([]);
  });

  describe('paramsToRecord', () => {
    it('turns the GraphQL param list into a wire map', () => {
      expect(
        paramsToRecord([
          { key: 'namespace', value: 'demo-apps' },
          { key: 'replicas', value: '3' },
        ]),
      ).toEqual({ namespace: 'demo-apps', replicas: '3' });
    });

    it('tolerates a missing list', () => {
      expect(paramsToRecord(undefined as unknown as { key: string; value: string }[])).toEqual({});
    });
  });
});

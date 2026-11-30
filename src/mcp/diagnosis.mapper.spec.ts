import { plainToInstance } from 'class-transformer';
import {
  DiagnosisDeploymentEvidenceModel,
  DiagnosisEvidenceModel,
  DiagnosisFindingModel,
  DiagnosisModel,
  DiagnosisPodEvidenceModel,
  DiagnosisRecommendationModel,
  RiskLevel,
} from '../incidents/models/diagnosis.model.js';
import { Severity } from '../incidents/models/enums.js';
import { mapDiagnosis } from './diagnosis.mapper.js';
import type { McpDiagnosisResponse } from './mcp.types.js';

const response: McpDiagnosisResponse = {
  incident_id: 'inc-1',
  namespace: 'demo-apps',
  deployment: 'payments-api',
  generated_at: '2026-11-30T12:00:00.000Z',
  healthy: false,
  findings: [
    {
      id: 'oom-killed',
      title: 'Container terminated with OOMKilled',
      probable_cause: 'Memory limit too low',
      confidence: 0.92,
      severity: Severity.CRITICAL,
      evidence_refs: ['pod:payments-api-abc', 'event:BackOff'],
    },
  ],
  recommendations: [
    {
      runbook_id: 'set_memory_limit',
      reason: 'Raise the limit above peak usage',
      risk: 'MEDIUM',
      params: { deployment: 'payments-api', memory: '512Mi' },
    },
  ],
  evidence: {
    deployment: {
      desired_replicas: 2,
      ready_replicas: 1,
      available_replicas: 1,
      updated_replicas: 2,
      revision: 5,
      previous_revision: 4,
      conditions: [
        {
          type: 'Available',
          status: 'False',
          reason: 'MinimumReplicasUnavailable',
          message: 'Deployment does not have minimum availability.',
        },
      ],
    },
    pods: [
      {
        name: 'payments-api-abc',
        phase: 'Running',
        ready: false,
        restarts: 7,
        current_state: 'running',
        last_termination: {
          reason: 'OOMKilled',
          exit_code: 137,
          finished_at: '2026-11-30T11:58:00.000Z',
        },
        containers: [
          {
            name: 'payments-api',
            image: 'ghcr.io/frobama/payments-api:demo',
            memory_limit: '128Mi',
            cpu_limit: '250m',
          },
        ],
      },
    ],
    events: [
      {
        type: 'Warning',
        reason: 'BackOff',
        message: 'Back-off restarting failed container',
        count: 12,
        involved_object: 'Pod/payments-api-abc',
        last_seen: '2026-11-30T11:59:30.000Z',
      },
      {
        type: 'Warning',
        reason: 'Unhealthy',
        message: 'Readiness probe failed',
        count: 3,
        involved_object: null,
        last_seen: 'not-a-date',
      },
    ],
    logs: [
      {
        pod: 'payments-api-abc',
        container: 'payments-api',
        current: 'booting',
        previous: 'FATAL: out of memory',
      },
    ],
  },
};

describe('mapDiagnosis', () => {
  it('maps a full MCP response into the GraphQL model', () => {
    const model = mapDiagnosis(response);

    expect(model).toBeInstanceOf(DiagnosisModel);
    expect(model.incidentId).toBe('inc-1');
    expect(model.namespace).toBe('demo-apps');
    expect(model.deployment).toBe('payments-api');
    expect(model.generatedAt.toISOString()).toBe('2026-11-30T12:00:00.000Z');
    expect(model.healthy).toBe(false);

    const [finding] = model.findings;
    expect(finding).toBeInstanceOf(DiagnosisFindingModel);
    expect(finding).toMatchObject({
      id: 'oom-killed',
      title: 'Container terminated with OOMKilled',
      probableCause: 'Memory limit too low',
      confidence: 0.92,
      severity: Severity.CRITICAL,
      evidenceRefs: ['pod:payments-api-abc', 'event:BackOff'],
    });

    const [recommendation] = model.recommendations;
    expect(recommendation).toBeInstanceOf(DiagnosisRecommendationModel);
    expect(recommendation.runbookId).toBe('set_memory_limit');
    expect(recommendation.risk).toBe(RiskLevel.MEDIUM);
    expect(recommendation.params).toEqual([
      { key: 'deployment', value: 'payments-api' },
      { key: 'memory', value: '512Mi' },
    ]);

    expect(model.evidence).toBeInstanceOf(DiagnosisEvidenceModel);
    expect(model.evidence.deployment).toBeInstanceOf(
      DiagnosisDeploymentEvidenceModel,
    );
    expect(model.evidence.deployment).toMatchObject({
      desiredReplicas: 2,
      readyReplicas: 1,
      availableReplicas: 1,
      revision: 5,
      previousRevision: 4,
    });

    const [pod] = model.evidence.pods;
    expect(pod).toBeInstanceOf(DiagnosisPodEvidenceModel);
    expect(pod).toMatchObject({
      name: 'payments-api-abc',
      phase: 'Running',
      ready: false,
      restarts: 7,
      currentState: 'running',
      lastTerminationReason: 'OOMKilled',
    });

    const [backOff, unhealthy] = model.evidence.events;
    expect(backOff.lastSeen?.toISOString()).toBe('2026-11-30T11:59:30.000Z');
    expect(backOff.count).toBe(12);
    // Invalid dates degrade to null instead of throwing.
    expect(unhealthy.lastSeen).toBeNull();

    const [log] = model.evidence.logs;
    expect(log).toMatchObject({
      pod: 'payments-api-abc',
      container: 'payments-api',
      current: 'booting',
      previous: 'FATAL: out of memory',
    });
  });

  it('handles a healthy diagnosis with no findings and null termination', () => {
    const model = mapDiagnosis({
      ...response,
      healthy: true,
      findings: [],
      recommendations: [],
      evidence: {
        ...response.evidence,
        pods: [
          {
            name: 'payments-api-xyz',
            phase: 'Running',
            ready: true,
            restarts: 0,
            current_state: null,
            last_termination: null,
            containers: [],
          },
        ],
        events: [],
        logs: [],
      },
    });

    expect(model.findings).toEqual([]);
    expect(model.recommendations).toEqual([]);
    expect(model.evidence.pods[0].lastTerminationReason).toBeNull();
    expect(model.evidence.deployment.conditions).toBeUndefined();
    expect(model.evidence.events).toEqual([]);
  });

  it('produces plain objects that can be transformed back into instances', () => {
    const model = mapDiagnosis(response);
    const roundTrip = plainToInstance(DiagnosisModel, model);
    expect(roundTrip).toBeInstanceOf(DiagnosisModel);
    expect(roundTrip.findings[0]).toBeInstanceOf(DiagnosisFindingModel);
  });
});
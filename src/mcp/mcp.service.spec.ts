import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlertsService } from '../alerts/alerts.service.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import {
  IncidentStatus,
  Severity,
  TimelineEventKind,
} from '../incidents/models/enums.js';
import { IncidentModel } from '../incidents/models/incident.model.js';
import { McpService } from './mcp.service.js';

const baseIncident: IncidentModel = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Checkout 502 spike',
  service: 'checkout-api',
  status: IncidentStatus.RESOLVED,
  severity: Severity.HIGH,
  alertIds: ['a1'],
  timeline: [
    {
      id: 't1',
      kind: TimelineEventKind.ALERT_ATTACHED,
      message: 'Alert attached',
      actor: 'system',
      createdAt: new Date('2026-11-29T10:00:00.000Z'),
    },
  ],
  createdAt: new Date('2026-11-29T10:00:00.000Z'),
  updatedAt: new Date('2026-11-29T10:30:00.000Z'),
  resolvedAt: new Date('2026-11-29T10:30:00.000Z'),
};

describe('McpService', () => {
  let incidents: jest.Mocked<
    Pick<IncidentsService, 'get' | 'list' | 'addTimelineEntry'>
  >;
  let alerts: jest.Mocked<Pick<AlertsService, 'byIncident'>>;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    incidents = {
      get: jest.fn().mockResolvedValue(baseIncident),
      list: jest.fn().mockResolvedValue([]),
      addTimelineEntry: jest.fn().mockResolvedValue(undefined),
    };
    alerts = {
      byIncident: jest.fn().mockResolvedValue([
        {
          id: '22222222-2222-4222-8222-222222222222',
          source: 'alertmanager',
          fingerprint: 'fp1',
          title: '502 rate high',
          service: 'checkout-api',
          severity: Severity.CRITICAL,
          labels: [{ key: 'env', value: 'prod' }],
          occurrences: 3,
          firstReceivedAt: new Date('2026-11-29T10:00:00.000Z'),
          lastReceivedAt: new Date('2026-11-29T10:05:00.000Z'),
        },
      ]),
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function makeService(env: Record<string, string>) {
    const config = {
      get: (key: string, def = '') => env[key] ?? def,
    } as unknown as ConfigService;
    return new McpService(
      config,
      incidents as unknown as IncidentsService,
      alerts as unknown as AlertsService,
    );
  }

  it('uses mock mode when MCP_URL is empty and caches analyzeIncident', async () => {
    const mcp = makeService({});
    expect(mcp.isMockMode()).toBe(true);

    const analysis1 = await mcp.analyzeIncident(baseIncident);
    expect(analysis1).not.toBeNull();
    expect(analysis1?.severitySuggestion.severity).toBe(Severity.CRITICAL);
    expect(analysis1?.alertGroups).toHaveLength(1);
    expect(incidents.addTimelineEntry).toHaveBeenCalledWith(
      baseIncident.id,
      TimelineEventKind.MCP_ANALYSIS,
      expect.stringContaining('Análisis MCP ejecutado'),
      'mcp',
    );

    // Second call hits 60s cache and does not re-record timeline entry
    const analysis2 = await mcp.analyzeIncident(baseIncident);
    expect(analysis2).toBe(analysis1);
    expect(incidents.addTimelineEntry).toHaveBeenCalledTimes(1);
  });

  it('drafts a postmortem in mock mode and logs audit entry', async () => {
    const mcp = makeService({});
    const draft = await mcp.draftPostmortem(baseIncident);
    expect(draft?.markdown).toContain('Checkout 502 spike');
    expect(incidents.addTimelineEntry).toHaveBeenCalledTimes(1);
  });

  it('calls remote MCP HTTP endpoints with Bearer token when MCP_URL is set', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/v1/tools/correlate-alerts')) {
        return new Response(JSON.stringify({ groups: [] }), { status: 200 });
      }
      if (url.endsWith('/v1/tools/suggest-severity')) {
        return new Response(
          JSON.stringify({
            severity: 'HIGH',
            justification: 'Remote check',
            confidence: 0.9,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v1/tools/find-similar-incidents')) {
        return new Response(JSON.stringify({ matches: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock;

    const mcp = makeService({
      MCP_URL: 'http://mcp.local:8090/',
      MCP_API_TOKEN: 'secret-tok',
    });
    expect(mcp.isMockMode()).toBe(false);

    const analysis = await mcp.analyzeIncident(baseIncident);
    expect(analysis?.severitySuggestion.justification).toBe('Remote check');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://mcp.local:8090/v1/tools/suggest-severity',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret-tok',
        }),
      }),
    );
  });

  it('degrades gracefully and returns null when MCP returns HTTP 500 or rejects', async () => {
    globalThis.fetch = jest
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('error', { status: 500 }));

    const mcp = makeService({ MCP_URL: 'http://mcp.local:8090' });
    await expect(mcp.analyzeIncident(baseIncident)).resolves.toBeNull();

    globalThis.fetch = jest
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(mcp.draftPostmortem(baseIncident)).resolves.toBeNull();
  });

  describe('diagnoseIncident', () => {
    const diagnosisResponse = {
      incident_id: baseIncident.id,
      namespace: 'demo-apps',
      deployment: 'checkout-api',
      generated_at: '2026-11-30T12:00:00.000Z',
      healthy: false,
      findings: [
        {
          id: 'oom-killed',
          title: 'OOMKilled',
          probable_cause: 'Memory limit too low',
          confidence: 0.9,
          severity: 'CRITICAL',
          evidence_refs: [],
        },
      ],
      recommendations: [],
      evidence: {
        deployment: {
          desired_replicas: 2,
          ready_replicas: 1,
          available_replicas: 1,
          updated_replicas: 2,
          revision: 3,
          previous_revision: 2,
          conditions: [],
        },
        pods: [],
        events: [],
        logs: [],
      },
    };

    it('throws a clear error in mock mode (no MCP_URL)', async () => {
      const mcp = makeService({});
      await expect(mcp.diagnoseIncident(baseIncident)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });

    it('calls the diagnose endpoint and caches the result unless forced', async () => {
      const fetchMock = jest
        .fn<typeof fetch>()
        .mockImplementation(async () =>
          new Response(JSON.stringify(diagnosisResponse), { status: 200 }),
        );
      globalThis.fetch = fetchMock;

      const mcp = makeService({
        MCP_URL: 'http://mcp.local:8090',
        MCP_API_TOKEN: 'secret-tok',
        MCP_DIAGNOSIS_NAMESPACE: 'demo-apps',
      });

      const first = await mcp.diagnoseIncident(baseIncident);
      expect(first.deployment).toBe('checkout-api');
      expect(first.findings[0].probableCause).toBe('Memory limit too low');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        'http://mcp.local:8090/v1/tools/diagnose-incident',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer secret-tok',
          }),
        }),
      );
      expect(incidents.addTimelineEntry).toHaveBeenCalledWith(
        baseIncident.id,
        TimelineEventKind.MCP_ANALYSIS,
        expect.stringContaining('Diagnóstico MCP ejecutado'),
        'mcp',
      );

      // Cached result is reused without another HTTP call.
      const cached = await mcp.diagnoseIncident(baseIncident);
      expect(cached).toBe(first);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // force bypasses the cache.
      await mcp.diagnoseIncident(baseIncident, { force: true });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('honours MCP_DIAGNOSIS_DEPLOYMENT override and surfaces upstream failures', async () => {
      const fetchMock = jest
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('boom', { status: 502 }));
      globalThis.fetch = fetchMock;

      const mcp = makeService({
        MCP_URL: 'http://mcp.local:8090',
        MCP_DIAGNOSIS_DEPLOYMENT: 'payments-api',
      });

      await expect(mcp.diagnoseIncident(baseIncident)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      const [, init] = fetchMock.mock.calls[0];
      const body = JSON.parse(String(init?.body)) as {
        target: { namespace: string; deployment: string };
      };
      expect(body.target).toEqual({
        namespace: 'demo-apps',
        deployment: 'payments-api',
      });
    });
  });
});

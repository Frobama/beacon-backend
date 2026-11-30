import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import { RunbookMcpClient } from './runbook-mcp.client.js';

function makeClient(env: Record<string, string> = {}): RunbookMcpClient {
  const config = {
    get: (key: string, def = '') => env[key] ?? def,
  } as unknown as ConfigService;
  return new RunbookMcpClient(config);
}

const request = {
  execution_id: 'exec-1',
  incident_id: 'inc-1',
  runbook_id: 'restart_deployment',
  params: { namespace: 'demo-apps', deployment: 'demo-app' },
  risk: RiskLevel.MEDIUM,
  approval_token: 'tok',
};

describe('RunbookMcpClient', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('runs in mock mode when MCP_URL is unset', async () => {
    const client = makeClient();
    expect(client.isMockMode()).toBe(true);
    expect(await client.fetchCatalog()).toBeNull();

    const result = await client.execute(request);
    expect(result.success).toBe(true);
    expect(result.runbook_id).toBe('restart_deployment');
    expect(result.summary).toContain('Simulador');
  });

  it('simulates sensible defaults for missing params', async () => {
    const client = makeClient();
    const result = await client.execute({ ...request, params: {} });
    expect(result.summary).toContain('demo-apps/demo-app');
  });

  it('fetches and caches the catalog from the MCP', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ runbooks: [] }), { status: 200 }),
    );
    globalThis.fetch = fetchMock;

    const client = makeClient({ MCP_URL: 'http://mcp.local:8090/', MCP_API_TOKEN: 'tok' });
    expect(client.isMockMode()).toBe(false);

    const first = await client.fetchCatalog();
    expect(first).toEqual({ runbooks: [] });
    await client.fetchCatalog();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://mcp.local:8090/v1/runbooks',
      expect.objectContaining({
        headers: { Authorization: 'Bearer tok' },
      }),
    );
  });

  it('returns null when the catalog request fails', async () => {
    globalThis.fetch = jest.fn<typeof fetch>().mockResolvedValue(new Response('x', { status: 500 }));
    const client = makeClient({ MCP_URL: 'http://mcp.local:8090' });
    expect(await client.fetchCatalog()).toBeNull();

    globalThis.fetch = jest.fn<typeof fetch>().mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await makeClient({ MCP_URL: 'http://mcp.local:8090' }).fetchCatalog()).toBeNull();
  });

  it('posts a runbook execution to the MCP', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    globalThis.fetch = fetchMock;

    const client = makeClient({ MCP_URL: 'http://mcp.local:8090', MCP_API_TOKEN: 'tok' });
    const result = await client.execute(request);
    expect(result).toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://mcp.local:8090/v1/tools/run-book',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
        body: JSON.stringify(request),
      }),
    );
  });

  it('surfaces a clear error when the MCP is unreachable or returns an error', async () => {
    globalThis.fetch = jest.fn<typeof fetch>().mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(
      makeClient({ MCP_URL: 'http://mcp.local:8090' }).execute(request),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    globalThis.fetch = jest
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('boom', { status: 503 }));
    await expect(
      makeClient({ MCP_URL: 'http://mcp.local:8090' }).execute(request),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
import type { ClientGrpc } from '@nestjs/microservices';
import { jest } from '@jest/globals';
import { status } from '@grpc/grpc-js';
import { of, throwError } from 'rxjs';
import { IncidentStatus as ProtoIncidentStatus } from '../gen/beacon/common/v1/common.js';
import { IncidentServiceClient } from '../gen/beacon/incidents/v1/incidents.js';
import {
  Postmortem as ProtoPostmortem,
  PostmortemOrigin as ProtoOrigin,
  PostmortemStatus as ProtoStatus,
} from '../gen/beacon/incidents/v1/postmortems.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import { IncidentStatus, Severity } from '../incidents/models/enums.js';
import { PostmortemOrigin, PostmortemStatus } from './models/enums.js';
import { PostmortemsService } from './postmortems.service.js';

const protoPm: ProtoPostmortem = {
  incidentId: 'inc-1',
  contentMarkdown: '# Postmortem',
  status: ProtoStatus.POSTMORTEM_STATUS_DRAFT,
  origin: ProtoOrigin.POSTMORTEM_ORIGIN_MCP,
  createdAt: { seconds: 1_700_000_000, nanos: 0 },
  updatedAt: { seconds: 1_700_000_100, nanos: 0 },
  publishedAt: undefined,
  updatedBy: 'mcp',
};

describe('PostmortemsService', () => {
  let client: jest.Mocked<IncidentServiceClient>;
  let incidents: jest.Mocked<Pick<IncidentsService, 'list'>>;
  let service: PostmortemsService;

  beforeEach(() => {
    client = {
      createIncident: jest.fn(),
      reportAlert: jest.fn(),
      getIncident: jest.fn(),
      listIncidents: jest.fn(),
      updateStatus: jest.fn(),
      addTimelineEntry: jest.fn(),
      getPostmortem: jest.fn(),
      savePostmortem: jest.fn(),
      publishPostmortem: jest.fn(),
      updateSeverity: jest.fn(),
    };
    incidents = {
      list: jest.fn().mockResolvedValue([]),
    };
    const grpc = { getService: () => client } as unknown as ClientGrpc;
    service = new PostmortemsService(grpc, incidents as unknown as IncidentsService);
    service.onModuleInit();
  });

  it('gets a postmortem and maps it', async () => {
    client.getPostmortem.mockReturnValue(of({ postmortem: protoPm }));
    const pm = await service.get('inc-1');
    expect(pm?.status).toBe(PostmortemStatus.DRAFT);
    expect(pm?.origin).toBe(PostmortemOrigin.MCP);
  });

  it('returns null when postmortem is NOT_FOUND', async () => {
    client.getPostmortem.mockReturnValue(
      throwError(() => ({ code: status.NOT_FOUND, details: 'missing' })),
    );
    await expect(service.get('missing')).resolves.toBeNull();
  });

  it('saves a postmortem draft', async () => {
    client.savePostmortem.mockReturnValue(
      of({
        postmortem: { ...protoPm, origin: ProtoOrigin.POSTMORTEM_ORIGIN_HUMAN },
      }),
    );
    const pm = await service.save('inc-1', '# Edited', PostmortemOrigin.HUMAN, 'ana');
    expect(pm.origin).toBe(PostmortemOrigin.HUMAN);
    expect(client.savePostmortem).toHaveBeenCalledWith({
      incidentId: 'inc-1',
      contentMarkdown: '# Edited',
      origin: ProtoOrigin.POSTMORTEM_ORIGIN_HUMAN,
      actor: 'ana',
    });
  });

  it('publishes a postmortem', async () => {
    client.publishPostmortem.mockReturnValue(
      of({
        postmortem: {
          ...protoPm,
          status: ProtoStatus.POSTMORTEM_STATUS_PUBLISHED,
          publishedAt: { seconds: 1_700_000_200, nanos: 0 },
        },
        incidentStatus: ProtoIncidentStatus.INCIDENT_STATUS_POSTMORTEM,
      }),
    );

    const pm = await service.publish('inc-1', 'ana');
    expect(pm.status).toBe(PostmortemStatus.PUBLISHED);
    expect(pm.publishedAt).toBeInstanceOf(Date);
  });

  it('lists postmortems across incidents', async () => {
    incidents.list.mockResolvedValue([
      {
        id: 'inc-1',
        title: 'DB spike',
        service: 'checkout',
        status: IncidentStatus.RESOLVED,
        severity: Severity.HIGH,
        alertIds: [],
        timeline: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'inc-2',
        title: 'No pm',
        service: 'orders',
        status: IncidentStatus.TRIGGERED,
        severity: Severity.LOW,
        alertIds: [],
        timeline: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    client.getPostmortem.mockImplementation(({ incidentId }) =>
      incidentId === 'inc-1'
        ? of({ postmortem: protoPm })
        : throwError(() => ({ code: status.NOT_FOUND, details: 'none' })),
    );

    const list = await service.listAll();
    expect(list).toHaveLength(1);
    expect(list[0]?.incidentTitle).toBe('DB spike');
    expect(list[0]?.service).toBe('checkout');
  });

  it('throws InternalServerErrorException on empty save response', async () => {
    client.savePostmortem.mockReturnValue(of({ postmortem: undefined }));
    await expect(
      service.save('inc-1', '# x', PostmortemOrigin.HUMAN, 'ana'),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('propagates non-404 errors on get', async () => {
    client.getPostmortem.mockReturnValue(
      throwError(() => ({ code: status.UNAVAILABLE, details: 'down' })),
    );
    await expect(service.get('inc-1')).rejects.not.toBeInstanceOf(NotFoundException);
  });
});

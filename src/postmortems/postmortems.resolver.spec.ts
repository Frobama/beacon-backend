import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { IncidentsService } from '../incidents/incidents.service.js';
import { IncidentStatus, Severity } from '../incidents/models/enums.js';
import { IncidentModel } from '../incidents/models/incident.model.js';
import { McpService } from '../mcp/mcp.service.js';
import { PostmortemOrigin, PostmortemStatus } from './models/enums.js';
import { PostmortemModel } from './models/postmortem.model.js';
import { PostmortemsResolver } from './postmortems.resolver.js';
import { PostmortemsService } from './postmortems.service.js';

describe('PostmortemsResolver', () => {
  let postmortems: jest.Mocked<
    Pick<PostmortemsService, 'get' | 'listAll' | 'save' | 'publish'>
  >;
  let incidents: jest.Mocked<Pick<IncidentsService, 'get'>>;
  let mcp: jest.Mocked<Pick<McpService, 'draftPostmortem'>>;
  let resolver: PostmortemsResolver;

  const pm: PostmortemModel = {
    incidentId: 'inc-1',
    contentMarkdown: '# PM',
    status: PostmortemStatus.DRAFT,
    origin: PostmortemOrigin.MCP,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    postmortems = {
      get: jest.fn().mockResolvedValue(pm),
      listAll: jest.fn().mockResolvedValue([pm]),
      save: jest.fn().mockResolvedValue(pm),
      publish: jest.fn().mockResolvedValue({ ...pm, status: PostmortemStatus.PUBLISHED }),
    };
    incidents = {
      get: jest.fn().mockResolvedValue({
        id: 'inc-1',
        title: 'Outage',
        service: 'api',
        status: IncidentStatus.RESOLVED,
        severity: Severity.HIGH,
        alertIds: [],
        timeline: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as IncidentModel),
    };
    mcp = {
      draftPostmortem: jest.fn().mockResolvedValue({
        markdown: '# Draft',
        origin: 'mcp',
        model: 'rules',
        generated_at: new Date().toISOString(),
      }),
    };
    resolver = new PostmortemsResolver(
      postmortems as unknown as PostmortemsService,
      incidents as unknown as IncidentsService,
      mcp as unknown as McpService,
    );
  });

  it('queries a single postmortem and lists all', async () => {
    await expect(resolver.getPostmortem('inc-1')).resolves.toBe(pm);
    await expect(resolver.listPostmortems()).resolves.toEqual([pm]);
  });

  it('generates and saves a postmortem for a resolved incident', async () => {
    const res = await resolver.generatePostmortem('inc-1');
    expect(res).toBe(pm);
    expect(postmortems.save).toHaveBeenCalledWith(
      'inc-1',
      '# Draft',
      PostmortemOrigin.MCP,
      'mcp',
    );
  });

  it('rejects generation when incident is missing or not resolved', async () => {
    incidents.get.mockResolvedValueOnce(null);
    await expect(resolver.generatePostmortem('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    incidents.get.mockResolvedValueOnce({
      id: 'inc-1',
      status: IncidentStatus.TRIGGERED,
    } as IncidentModel);
    await expect(resolver.generatePostmortem('inc-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('throws 503 when MCP is unavailable during generatePostmortem', async () => {
    mcp.draftPostmortem.mockResolvedValueOnce(null);
    await expect(resolver.generatePostmortem('inc-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('updates and publishes a postmortem', async () => {
    await resolver.updatePostmortem('inc-1', '# Updated');
    expect(postmortems.save).toHaveBeenCalledWith(
      'inc-1',
      '# Updated',
      PostmortemOrigin.HUMAN,
      expect.any(String),
    );

    const pub = await resolver.publishPostmortem('inc-1');
    expect(pub.status).toBe(PostmortemStatus.PUBLISHED);
  });
});

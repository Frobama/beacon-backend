import { IncidentsResolver } from './incidents.resolver';
import { IncidentsService } from './incidents.service';
import { DEFAULT_ACTOR } from './incidents.constants';
import { IncidentStatus, Severity } from './models/enums';
import { IncidentModel } from './models/incident.model';
import { jest } from '@jest/globals';
import { AlertsService } from '../alerts/alerts.service';
import { IncidentsEventsService } from './incidents-events.service.js';
import { McpService } from '../mcp/mcp.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PostmortemsService } from '../postmortems/postmortems.service.js';
import { AiAnalysisModel } from './models/ai-analysis.model.js';

describe('IncidentsResolver', () => {
  let service: jest.Mocked<
    Pick<IncidentsService, 'list' | 'get' | 'create' | 'updateStatus' | 'updateSeverity'>
  >;
  let resolver: IncidentsResolver;
  let alerts: jest.Mocked<Pick<AlertsService, 'byIncident'>>;
  let events: jest.Mocked<Pick<IncidentsEventsService, 'iterator'>>;
  let mcp: jest.Mocked<Pick<McpService, 'analyzeIncident'>>;
  let postmortems: jest.Mocked<Pick<PostmortemsService, 'get'>>;
  let notifications: jest.Mocked<Pick<NotificationsService, 'forceEscalation'>>;
  const incident = { id: 'abc' } as IncidentModel;
  const mockAnalysis: AiAnalysisModel = {
    summary: '1 grupo',
    alertGroups: [],
    severitySuggestion: {
      severity: Severity.HIGH,
      justification: 'Alerta HIGH',
      confidence: 0.8,
    },
    similarIncidents: [],
  };

  beforeEach(() => {
    service = {
      list: jest.fn().mockResolvedValue([incident]),
      get: jest.fn().mockResolvedValue(incident),
      create: jest.fn().mockResolvedValue(incident),
      updateStatus: jest.fn().mockResolvedValue(incident),
      updateSeverity: jest.fn().mockResolvedValue(incident),
    };
    alerts = { byIncident: jest.fn().mockResolvedValue([]) };
    events = { iterator: jest.fn().mockReturnValue({}) };
    mcp = { analyzeIncident: jest.fn().mockResolvedValue(mockAnalysis) };
    postmortems = { get: jest.fn().mockResolvedValue(null) };
    notifications = { forceEscalation: jest.fn().mockResolvedValue({ currentLevel: 2 }) };
    resolver = new IncidentsResolver(
      service as unknown as IncidentsService,
      alerts as unknown as AlertsService,
      events as unknown as IncidentsEventsService,
      mcp as unknown as McpService,
      postmortems as unknown as PostmortemsService,
      notifications as unknown as NotificationsService,
    );
  });

  it('resolves incident alerts', async () => {
    await expect(resolver.alertsForIncident(incident)).resolves.toEqual([]);
    expect(alerts.byIncident).toHaveBeenCalledWith('abc');
  });

  it('resolves AI analysis fields', async () => {
    await expect(resolver.aiAnalysisForIncident(incident)).resolves.toBe(mockAnalysis);
    await expect(resolver.aiSummaryForIncident(incident)).resolves.toBe('1 grupo');
    await expect(resolver.suggestedSeverityForIncident(incident)).resolves.toEqual(
      mockAnalysis.severitySuggestion,
    );
    await expect(resolver.similarIncidentsForIncident(incident)).resolves.toEqual([]);
  });

  it('returns null for postmortem field when service rejects', async () => {
    postmortems.get.mockRejectedValue(new Error('grpc down'));
    await expect(resolver.postmortemForIncident(incident)).resolves.toBeNull();
  });

  it('lists incidents passing the filters through', async () => {
    await resolver.listIncidents(IncidentStatus.TRIGGERED, undefined, 'checkout');
    expect(service.list).toHaveBeenCalledWith({
      status: IncidentStatus.TRIGGERED,
      severity: undefined,
      service: 'checkout',
    });
  });

  it('gets an incident by id', async () => {
    await expect(resolver.getIncident('abc')).resolves.toBe(incident);
    expect(service.get).toHaveBeenCalledWith('abc');
  });

  it('creates an incident attributed to the default actor', async () => {
    const input = { title: 't', service: 's', severity: Severity.LOW };
    await resolver.createIncident(input);
    expect(service.create).toHaveBeenCalledWith(input, DEFAULT_ACTOR);
  });

  it('acknowledges an incident', async () => {
    await resolver.acknowledgeIncident('abc');
    expect(service.updateStatus).toHaveBeenCalledWith(
      'abc',
      IncidentStatus.ACKNOWLEDGED,
      DEFAULT_ACTOR,
    );
  });

  it('resolves an incident', async () => {
    await resolver.resolveIncident('abc');
    expect(service.updateStatus).toHaveBeenCalledWith(
      'abc',
      IncidentStatus.RESOLVED,
      DEFAULT_ACTOR,
    );
  });

  it('applies suggested severity', async () => {
    await resolver.applySuggestedSeverity('abc', Severity.CRITICAL);
    expect(service.updateSeverity).toHaveBeenCalledWith(
      'abc',
      Severity.CRITICAL,
      DEFAULT_ACTOR,
    );
  });

  it('forces an escalation and returns the refreshed incident', async () => {
    await expect(resolver.escalateIncident('abc')).resolves.toBe(incident);
    expect(notifications.forceEscalation).toHaveBeenCalledWith('abc');
    expect(service.get).toHaveBeenCalledWith('abc');
  });

  it('creates both incident subscriptions', () => {
    resolver.incidentOpened();
    resolver.incidentUpdated('abc');
    expect(events.iterator).toHaveBeenNthCalledWith(1, 'incidentOpened');
    expect(events.iterator).toHaveBeenNthCalledWith(2, 'incidentUpdated');
  });
});

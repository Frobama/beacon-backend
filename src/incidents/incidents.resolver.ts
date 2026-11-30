import { NotFoundException } from '@nestjs/common';
import {
  Args,
  ID,
  Mutation,
  Query,
  ResolveField,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { AlertModel } from '../alerts/models/alert.model.js';
import { AlertsService } from '../alerts/alerts.service.js';
import { McpService } from '../mcp/mcp.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PostmortemModel } from '../postmortems/models/postmortem.model.js';
import { PostmortemsService } from '../postmortems/postmortems.service.js';
import { DEFAULT_ACTOR } from './incidents.constants.js';
import { IncidentsEventsService } from './incidents-events.service.js';
import { IncidentsService } from './incidents.service.js';
import {
  AiAnalysisModel,
  SeveritySuggestionModel,
  SimilarIncidentModel,
} from './models/ai-analysis.model.js';
import { CreateIncidentInput } from './models/create-incident.input.js';
import { DiagnosisModel } from './models/diagnosis.model.js';
import { IncidentStatus, Severity } from './models/enums.js';
import { IncidentModel } from './models/incident.model.js';

@Resolver(() => IncidentModel)
export class IncidentsResolver {
  constructor(
    private readonly service: IncidentsService,
    private readonly alerts: AlertsService,
    private readonly events: IncidentsEventsService,
    private readonly mcp: McpService,
    private readonly postmortems: PostmortemsService,
    private readonly notifications: NotificationsService,
  ) {}

  @ResolveField(() => [AlertModel], { name: 'alerts', nullable: true })
  alertsForIncident(incident: IncidentModel) {
    return this.alerts.byIncident(incident.id);
  }

  @ResolveField(() => AiAnalysisModel, { name: 'aiAnalysis', nullable: true })
  aiAnalysisForIncident(incident: IncidentModel) {
    return this.mcp.analyzeIncident(incident);
  }

  @ResolveField(() => String, { name: 'aiSummary', nullable: true })
  async aiSummaryForIncident(incident: IncidentModel): Promise<string | null> {
    const analysis = await this.mcp.analyzeIncident(incident);
    return analysis?.summary ?? null;
  }

  @ResolveField(() => SeveritySuggestionModel, {
    name: 'suggestedSeverity',
    nullable: true,
  })
  async suggestedSeverityForIncident(
    incident: IncidentModel,
  ): Promise<SeveritySuggestionModel | null> {
    const analysis = await this.mcp.analyzeIncident(incident);
    return analysis?.severitySuggestion ?? null;
  }

  @ResolveField(() => [SimilarIncidentModel], {
    name: 'similarIncidents',
    nullable: true,
  })
  async similarIncidentsForIncident(
    incident: IncidentModel,
  ): Promise<SimilarIncidentModel[] | null> {
    const analysis = await this.mcp.analyzeIncident(incident);
    return analysis?.similarIncidents ?? null;
  }

  @ResolveField(() => PostmortemModel, { name: 'postmortem', nullable: true })
  postmortemForIncident(incident: IncidentModel) {
    return this.postmortems.get(incident.id).catch(() => null);
  }

  @Query(() => [IncidentModel], { name: 'incidents' })
  listIncidents(
    @Args('status', { type: () => IncidentStatus, nullable: true })
    status?: IncidentStatus,
    @Args('severity', { type: () => Severity, nullable: true })
    severity?: Severity,
    @Args('service', { type: () => String, nullable: true })
    service?: string,
  ) {
    return this.service.list({
      status: status ?? undefined,
      severity: severity ?? undefined,
      service: service ?? undefined,
    });
  }

  @Query(() => IncidentModel, { name: 'incident', nullable: true })
  getIncident(@Args('id', { type: () => ID }) id: string) {
    return this.service.get(id);
  }

  @Mutation(() => IncidentModel)
  createIncident(@Args('input') input: CreateIncidentInput) {
    return this.service.create(input, DEFAULT_ACTOR);
  }

  @Mutation(() => IncidentModel)
  acknowledgeIncident(@Args('id', { type: () => ID }) id: string) {
    return this.service.updateStatus(id, IncidentStatus.ACKNOWLEDGED, DEFAULT_ACTOR);
  }

  @Mutation(() => IncidentModel)
  resolveIncident(@Args('id', { type: () => ID }) id: string) {
    return this.service.updateStatus(id, IncidentStatus.RESOLVED, DEFAULT_ACTOR);
  }

  @Mutation(() => IncidentModel, { nullable: true })
  async escalateIncident(@Args('id', { type: () => ID }) id: string) {
    await this.notifications.forceEscalation(id);
    return this.service.get(id);
  }

  @Mutation(() => IncidentModel)
  applySuggestedSeverity(
    @Args('id', { type: () => ID }) id: string,
    @Args('severity', { type: () => Severity }) severity: Severity,
  ) {
    return this.service.updateSeverity(id, severity, DEFAULT_ACTOR);
  }

  /**
   * Read-only cluster diagnosis for an incident. Always forces a fresh run so
   * the operator sees the current state when they click "Diagnosticar".
   */
  @Mutation(() => DiagnosisModel)
  async diagnoseIncident(@Args('id', { type: () => ID }) id: string) {
    const incident = await this.service.get(id);
    if (!incident) {
      throw new NotFoundException(`Incident ${id} not found`);
    }
    return this.mcp.diagnoseIncident(incident, { force: true });
  }

  @Subscription(() => IncidentModel, {
    name: 'incidentOpened',
    resolve: (payload: { incident: IncidentModel }) => payload.incident,
  })
  incidentOpened() {
    return this.events.iterator('incidentOpened');
  }

  @Subscription(() => IncidentModel, {
    name: 'incidentUpdated',
    filter: (
      payload: { incident: IncidentModel },
      variables: { id?: string },
    ) => !variables.id || payload.incident.id === variables.id,
    resolve: (payload: { incident: IncidentModel }) => payload.incident,
  })
  incidentUpdated(@Args('id', { type: () => ID, nullable: true }) _id?: string) {
    return this.events.iterator('incidentUpdated');
  }
}

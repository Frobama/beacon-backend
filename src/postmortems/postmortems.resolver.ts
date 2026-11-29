import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { DEFAULT_ACTOR } from '../incidents/incidents.constants.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import { IncidentStatus } from '../incidents/models/enums.js';
import { McpService } from '../mcp/mcp.service.js';
import { PostmortemOrigin } from './models/enums.js';
import { PostmortemModel } from './models/postmortem.model.js';
import { PostmortemsService } from './postmortems.service.js';

@Resolver(() => PostmortemModel)
export class PostmortemsResolver {
  constructor(
    private readonly postmortems: PostmortemsService,
    private readonly incidents: IncidentsService,
    private readonly mcp: McpService,
  ) {}

  @Query(() => PostmortemModel, { name: 'postmortem', nullable: true })
  getPostmortem(@Args('incidentId', { type: () => ID }) incidentId: string) {
    return this.postmortems.get(incidentId);
  }

  @Query(() => [PostmortemModel], { name: 'postmortems' })
  listPostmortems() {
    return this.postmortems.listAll();
  }

  @Mutation(() => PostmortemModel)
  async generatePostmortem(
    @Args('incidentId', { type: () => ID }) incidentId: string,
  ): Promise<PostmortemModel> {
    const incident = await this.incidents.get(incidentId);
    if (!incident) {
      throw new NotFoundException(`Incident ${incidentId} not found`);
    }
    if (
      incident.status !== IncidentStatus.RESOLVED &&
      incident.status !== IncidentStatus.POSTMORTEM
    ) {
      throw new BadRequestException(
        'Solo se puede generar un postmortem cuando el incidente está resuelto',
      );
    }

    const draft = await this.mcp.draftPostmortem(incident);
    if (!draft) {
      throw new ServiceUnavailableException(
        'El servicio de análisis MCP no está disponible para generar el postmortem',
      );
    }

    return this.postmortems.save(
      incidentId,
      draft.markdown,
      PostmortemOrigin.MCP,
      'mcp',
    );
  }

  @Mutation(() => PostmortemModel)
  updatePostmortem(
    @Args('incidentId', { type: () => ID }) incidentId: string,
    @Args('content') content: string,
  ) {
    return this.postmortems.save(
      incidentId,
      content,
      PostmortemOrigin.HUMAN,
      DEFAULT_ACTOR,
    );
  }

  @Mutation(() => PostmortemModel)
  publishPostmortem(
    @Args('incidentId', { type: () => ID }) incidentId: string,
  ) {
    return this.postmortems.publish(incidentId, DEFAULT_ACTOR);
  }
}

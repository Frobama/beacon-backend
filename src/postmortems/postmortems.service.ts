import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { ClientGrpc } from '@nestjs/microservices';
import { catchError, firstValueFrom, Observable, throwError } from 'rxjs';
import {
  INCIDENT_SERVICE_NAME,
  IncidentServiceClient,
} from '../gen/beacon/incidents/v1/incidents.js';
import { toHttpException } from '../incidents/grpc-errors.js';
import { INCIDENTS_GRPC_CLIENT } from '../incidents/incidents.constants.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import { PostmortemOrigin } from './models/enums.js';
import { PostmortemModel } from './models/postmortem.model.js';
import { ORIGIN_TO_PROTO, toPostmortemModel } from './postmortems.mapper.js';

@Injectable()
export class PostmortemsService implements OnModuleInit {
  private client: IncidentServiceClient;

  constructor(
    @Inject(INCIDENTS_GRPC_CLIENT) private readonly grpc: ClientGrpc,
    private readonly incidents: IncidentsService,
  ) {}

  onModuleInit() {
    this.client = this.grpc.getService<IncidentServiceClient>(INCIDENT_SERVICE_NAME);
  }

  async get(incidentId: string): Promise<PostmortemModel | null> {
    try {
      const response = await this.call(this.client.getPostmortem({ incidentId }));
      if (!response.postmortem) {
        return null;
      }
      return toPostmortemModel(response.postmortem);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return null;
      }
      throw error;
    }
  }

  async listAll(): Promise<PostmortemModel[]> {
    const allIncidents = await this.incidents.list();
    const results = await Promise.all(
      allIncidents.map(async (incident): Promise<PostmortemModel | null> => {
        const pm = await this.get(incident.id);
        if (!pm) return null;
        pm.incidentTitle = incident.title;
        pm.service = incident.service;
        return pm;
      }),
    );

    return results
      .filter((pm): pm is PostmortemModel => pm !== null)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async save(
    incidentId: string,
    contentMarkdown: string,
    origin: PostmortemOrigin,
    actor: string,
  ): Promise<PostmortemModel> {
    const response = await this.call(
      this.client.savePostmortem({
        incidentId,
        contentMarkdown,
        origin: ORIGIN_TO_PROTO[origin],
        actor,
      }),
    );
    if (!response.postmortem) {
      throw new InternalServerErrorException(
        'Empty response from incidents service (savePostmortem)',
      );
    }
    return toPostmortemModel(response.postmortem);
  }

  async publish(incidentId: string, actor: string): Promise<PostmortemModel> {
    const response = await this.call(
      this.client.publishPostmortem({ incidentId, actor }),
    );
    if (!response.postmortem) {
      throw new InternalServerErrorException(
        'Empty response from incidents service (publishPostmortem)',
      );
    }
    return toPostmortemModel(response.postmortem);
  }

  private call<T>(request: Observable<T>): Promise<T> {
    return firstValueFrom(
      request.pipe(catchError((error) => throwError(() => toHttpException(error)))),
    );
  }
}

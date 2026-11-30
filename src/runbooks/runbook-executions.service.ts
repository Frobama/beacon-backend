import { Inject, Injectable, InternalServerErrorException, OnModuleInit } from '@nestjs/common';
import type { ClientGrpc } from '@nestjs/microservices';
import { catchError, firstValueFrom, Observable, throwError } from 'rxjs';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import { toHttpException } from '../incidents/grpc-errors.js';
import { INCIDENTS_GRPC_CLIENT } from '../incidents/incidents.constants.js';
import {
  INCIDENT_SERVICE_NAME,
  IncidentServiceClient,
  RunbookExecution as ProtoRunbookExecution,
  RunbookExecutionStatus as ProtoStatus,
} from '../gen/beacon/incidents/v1/incidents.js';
import {
  riskToProto,
  statusToProto,
  toRunbookExecutionModel,
} from './runbook.mapper.js';
import {
  RunbookExecutionModel,
  RunbookExecutionStatus,
} from './models/runbook.model.js';

const MAX_PAGE_SIZE = 100;

/**
 * Thin client over the incidents gRPC service for the runbook execution
 * lifecycle. Incidents is the source of truth; this service never decides
 * transitions, it only asks for them (the server enforces the rules).
 */
@Injectable()
export class RunbookExecutionsService implements OnModuleInit {
  private client: IncidentServiceClient;

  constructor(@Inject(INCIDENTS_GRPC_CLIENT) private readonly grpc: ClientGrpc) {}

  onModuleInit(): void {
    this.client = this.grpc.getService<IncidentServiceClient>(INCIDENT_SERVICE_NAME);
  }

  async create(input: {
    incidentId: string;
    runbookId: string;
    params: Record<string, string>;
    risk: RiskLevel;
    requestedBy: string;
  }): Promise<RunbookExecutionModel> {
    const response = await this.call(
      this.client.createRunbookExecution({
        incidentId: input.incidentId,
        runbookId: input.runbookId,
        params: input.params,
        risk: riskToProto(input.risk),
        requestedBy: input.requestedBy,
      }),
    );
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  async get(id: string): Promise<RunbookExecutionModel> {
    const response = await this.call(this.client.getRunbookExecution({ id }));
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  async list(filter: {
    incidentId?: string;
    status?: RunbookExecutionStatus;
  } = {}): Promise<RunbookExecutionModel[]> {
    const response = await this.call(
      this.client.listRunbookExecutions({
        incidentId: filter.incidentId ?? '',
        status: filter.status
          ? statusToProto(filter.status)
          : ProtoStatus.RUNBOOK_EXECUTION_STATUS_UNSPECIFIED,
        pageSize: MAX_PAGE_SIZE,
        pageToken: '',
      }),
    );
    return response.executions.map(toRunbookExecutionModel);
  }

  async approve(id: string, approvedBy: string): Promise<RunbookExecutionModel> {
    const response = await this.call(
      this.client.approveRunbookExecution({ id, approvedBy }),
    );
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  async reject(
    id: string,
    rejectedBy: string,
    reason: string,
  ): Promise<RunbookExecutionModel> {
    const response = await this.call(
      this.client.rejectRunbookExecution({ id, rejectedBy, reason }),
    );
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  async start(id: string, actor: string): Promise<RunbookExecutionModel> {
    const response = await this.call(
      this.client.startRunbookExecution({ id, actor }),
    );
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  async complete(input: {
    id: string;
    success: boolean;
    resultSummary: string;
    actor: string;
  }): Promise<RunbookExecutionModel> {
    const response = await this.call(
      this.client.completeRunbookExecution({
        id: input.id,
        success: input.success,
        resultSummary: input.resultSummary,
        actor: input.actor,
      }),
    );
    return toRunbookExecutionModel(this.requireExecution(response.execution));
  }

  private call<T>(request: Observable<T>): Promise<T> {
    return firstValueFrom(
      request.pipe(catchError((error) => throwError(() => toHttpException(error)))),
    );
  }

  private requireExecution(
    execution: ProtoRunbookExecution | undefined,
  ): ProtoRunbookExecution {
    if (!execution) {
      throw new InternalServerErrorException('Empty response from incidents service');
    }
    return execution;
  }
}

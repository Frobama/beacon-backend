import { UnauthorizedException } from '@nestjs/common';
import {
  Args,
  ID,
  Mutation,
  Query,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  RequestRunbookInput,
  RunbookDefinitionModel,
  RunbookExecutionModel,
} from './models/runbook.model.js';
import { RunbookEventsService } from './runbook-events.service.js';
import { RunbooksService } from './runbooks.service.js';

function requireUser(user: AuthUser | undefined): AuthUser {
  if (!user) {
    throw new UnauthorizedException('Authentication is required for this action');
  }
  return user;
}

@Resolver()
export class RunbooksResolver {
  constructor(
    private readonly service: RunbooksService,
    private readonly events: RunbookEventsService,
  ) {}

  @Query(() => [RunbookDefinitionModel], { name: 'runbooks' })
  runbooks(): Promise<RunbookDefinitionModel[]> {
    return this.service.catalog();
  }

  @Query(() => [RunbookExecutionModel], { name: 'runbookExecutions' })
  runbookExecutions(
    @Args('incidentId', { type: () => ID }) incidentId: string,
  ): Promise<RunbookExecutionModel[]> {
    return this.service.executionsForIncident(incidentId);
  }

  @Query(() => [RunbookExecutionModel], { name: 'pendingApprovals' })
  pendingApprovals(): Promise<RunbookExecutionModel[]> {
    return this.service.pendingApprovals();
  }

  @Roles('operator')
  @Mutation(() => RunbookExecutionModel, { name: 'requestRunbook' })
  requestRunbook(
    @Args('input') input: RequestRunbookInput,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<RunbookExecutionModel> {
    return this.service.request(input, requireUser(user));
  }

  @Roles('approver')
  @Mutation(() => RunbookExecutionModel, { name: 'approveRunbook' })
  approveRunbook(
    @Args('executionId', { type: () => ID }) executionId: string,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<RunbookExecutionModel> {
    return this.service.approve(executionId, requireUser(user));
  }

  @Roles('approver')
  @Mutation(() => RunbookExecutionModel, { name: 'rejectRunbook' })
  rejectRunbook(
    @Args('executionId', { type: () => ID }) executionId: string,
    @Args('reason') reason: string,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<RunbookExecutionModel> {
    return this.service.reject(executionId, reason, requireUser(user));
  }

  @Subscription(() => RunbookExecutionModel, {
    name: 'runbookExecutionUpdated',
    filter: (
      payload: { runbookExecutionUpdated: RunbookExecutionModel },
      variables: { incidentId?: string },
    ) =>
      !variables.incidentId ||
      payload.runbookExecutionUpdated.incidentId === variables.incidentId,
    resolve: (payload: { runbookExecutionUpdated: RunbookExecutionModel }) =>
      payload.runbookExecutionUpdated,
  })
  runbookExecutionUpdated(
    @Args('incidentId', { type: () => ID, nullable: true }) _incidentId?: string,
  ) {
    return this.events.iterator('runbookExecutionUpdated');
  }
}

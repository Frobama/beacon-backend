import { BadRequestException } from '@nestjs/common';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import type { RunbookDefinitionModel } from './models/runbook.model.js';

/**
 * Closed catalog of runbooks, mirroring `beacon-mcp/src/runbooks/catalog.ts`.
 *
 * The backend keeps its own copy so it can validate a request (and work in mock
 * mode) without a round-trip to the MCP. The MCP re-validates everything before
 * touching the cluster, so a drift here can only make the backend stricter,
 * never more permissive.
 */

export interface RunbookParameterSpec {
  name: string;
  type: 'string' | 'integer';
  required: boolean;
  description: string;
  minimum?: number;
  maximum?: number;
  pattern?: string;
}

export interface RunbookDefinition {
  id: string;
  description: string;
  risk: RiskLevel;
  params: RunbookParameterSpec[];
  kubectlEquivalent: string;
  requiresPreviousRevision?: boolean;
}

const NAMESPACE_PARAM: RunbookParameterSpec = {
  name: 'namespace',
  type: 'string',
  required: true,
  description: 'Namespace del workload (solo se permite demo-apps por defecto).',
  pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$',
};

const DEPLOYMENT_PARAM: RunbookParameterSpec = {
  name: 'deployment',
  type: 'string',
  required: true,
  description: 'Nombre del Deployment a modificar.',
  pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$',
};

const CATALOG: readonly RunbookDefinition[] = [
  {
    id: 'restart_deployment',
    description:
      'Reinicio progresivo del deployment anotando la plantilla del pod con la hora actual.',
    risk: RiskLevel.MEDIUM,
    params: [NAMESPACE_PARAM, DEPLOYMENT_PARAM],
    kubectlEquivalent: 'kubectl -n {namespace} rollout restart deployment/{deployment}',
  },
  {
    id: 'scale_deployment',
    description:
      'Cambia el número de réplicas del deployment dentro de los límites configurados.',
    risk: RiskLevel.MEDIUM,
    params: [
      NAMESPACE_PARAM,
      DEPLOYMENT_PARAM,
      {
        name: 'replicas',
        type: 'integer',
        required: true,
        description: 'Número de réplicas deseadas (entre 1 y el máximo configurado).',
        minimum: 1,
      },
    ],
    kubectlEquivalent:
      'kubectl -n {namespace} scale deployment/{deployment} --replicas={replicas}',
  },
  {
    id: 'rollback_deployment',
    description:
      'Vuelve a la revisión anterior copiando la plantilla del ReplicaSet previo (la API no tiene "undo").',
    risk: RiskLevel.HIGH,
    params: [NAMESPACE_PARAM, DEPLOYMENT_PARAM],
    kubectlEquivalent: 'kubectl -n {namespace} rollout undo deployment/{deployment}',
    requiresPreviousRevision: true,
  },
  {
    id: 'set_memory_limit',
    description: 'Sube el límite de memoria de un contenedor hasta un tope configurable.',
    risk: RiskLevel.HIGH,
    params: [
      NAMESPACE_PARAM,
      DEPLOYMENT_PARAM,
      {
        name: 'container',
        type: 'string',
        required: true,
        description: 'Nombre del contenedor a modificar.',
        pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$',
      },
      {
        name: 'limit',
        type: 'string',
        required: true,
        description: 'Nuevo límite de memoria (por ejemplo 256Mi).',
        pattern: '^[0-9]+(Ki|Mi|Gi)$',
      },
    ],
    kubectlEquivalent:
      'kubectl -n {namespace} set resources deployment/{deployment} -c {container} --limits=memory={limit}',
  },
];

const BY_ID = new Map(CATALOG.map((definition) => [definition.id, definition]));

/** Returns the closed catalog as GraphQL models. */
export function runbookDefinitions(): RunbookDefinitionModel[] {
  return CATALOG.map((definition) => ({
    id: definition.id,
    description: definition.description,
    risk: definition.risk,
    params: definition.params.map((spec) => ({ ...spec })),
    kubectlEquivalent: definition.kubectlEquivalent,
    requiresPreviousRevision: definition.requiresPreviousRevision ?? false,
  }));
}

export function getRunbookDefinition(id: string): RunbookDefinition {
  const definition = BY_ID.get(id);
  if (!definition) {
    throw new BadRequestException(`Unknown runbook "${id}"`);
  }
  return definition;
}

/**
 * Validates `params` against the runbook schema, mirroring the MCP rules:
 * rejects unknown parameters, missing required ones, non-integer values and
 * values that break `minimum`, `maximum` or `pattern`.
 */
export function validateRunbookParams(
  id: string,
  params: Record<string, string>,
): Record<string, string> {
  const definition = getRunbookDefinition(id);
  const specs = new Map(definition.params.map((spec) => [spec.name, spec]));

  for (const key of Object.keys(params)) {
    if (!specs.has(key)) {
      throw new BadRequestException(`Unknown parameter "${key}" for runbook "${definition.id}"`);
    }
  }

  for (const spec of definition.params) {
    const raw = params[spec.name];
    if (raw === undefined || raw === '') {
      if (spec.required) {
        throw new BadRequestException(
          `Missing required parameter "${spec.name}" for runbook "${definition.id}"`,
        );
      }
      continue;
    }

    if (spec.type === 'integer') {
      if (!/^-?[0-9]+$/.test(raw)) {
        throw new BadRequestException(`Parameter "${spec.name}" must be an integer`);
      }
      const value = Number.parseInt(raw, 10);
      if (spec.minimum !== undefined && value < spec.minimum) {
        throw new BadRequestException(`Parameter "${spec.name}" must be >= ${spec.minimum}`);
      }
      if (spec.maximum !== undefined && value > spec.maximum) {
        throw new BadRequestException(`Parameter "${spec.name}" must be <= ${spec.maximum}`);
      }
    }

    if (spec.pattern && !new RegExp(spec.pattern).test(raw)) {
      throw new BadRequestException(
        `Parameter "${spec.name}" does not match the expected format`,
      );
    }
  }

  return { ...params };
}

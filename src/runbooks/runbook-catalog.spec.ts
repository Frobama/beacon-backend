import { BadRequestException } from '@nestjs/common';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import {
  getRunbookDefinition,
  runbookDefinitions,
  validateRunbookParams,
} from './runbook-catalog.js';

describe('runbook catalog', () => {
  it('exposes the closed catalog with four runbooks', () => {
    const definitions = runbookDefinitions();
    expect(definitions.map((definition) => definition.id).sort()).toEqual([
      'restart_deployment',
      'rollback_deployment',
      'scale_deployment',
      'set_memory_limit',
    ]);
  });

  it('carries the risk level for each runbook', () => {
    const byId = new Map(runbookDefinitions().map((definition) => [definition.id, definition]));
    expect(byId.get('restart_deployment')?.risk).toBe(RiskLevel.MEDIUM);
    expect(byId.get('scale_deployment')?.risk).toBe(RiskLevel.MEDIUM);
    expect(byId.get('rollback_deployment')?.risk).toBe(RiskLevel.HIGH);
    expect(byId.get('set_memory_limit')?.risk).toBe(RiskLevel.HIGH);
  });

  it('marks only the rollback as requiring a previous revision', () => {
    const byId = new Map(runbookDefinitions().map((definition) => [definition.id, definition]));
    expect(byId.get('rollback_deployment')?.requiresPreviousRevision).toBe(true);
    expect(byId.get('restart_deployment')?.requiresPreviousRevision).toBe(false);
    expect(byId.get('scale_deployment')?.requiresPreviousRevision).toBe(false);
    expect(byId.get('set_memory_limit')?.requiresPreviousRevision).toBe(false);
  });

  it('provides a kubectl equivalent for every runbook', () => {
    for (const definition of runbookDefinitions()) {
      expect(definition.kubectlEquivalent).toMatch(/^kubectl /);
      expect(definition.description.length).toBeGreaterThan(0);
      expect(definition.params.length).toBeGreaterThan(0);
    }
  });

  it('rejects an unknown runbook id', () => {
    expect(() => getRunbookDefinition('nope')).toThrow(BadRequestException);
  });

  describe('validateRunbookParams', () => {
    it('accepts a valid restart request', () => {
      expect(
        validateRunbookParams('restart_deployment', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
        }),
      ).toEqual({ namespace: 'demo-apps', deployment: 'demo-app' });
    });

    it('rejects an unknown parameter', () => {
      expect(() =>
        validateRunbookParams('restart_deployment', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          extra: 'x',
        }),
      ).toThrow(/Unknown parameter/);
    });

    it('rejects missing or empty required parameters', () => {
      expect(() =>
        validateRunbookParams('restart_deployment', { namespace: 'demo-apps' }),
      ).toThrow(/Missing required parameter "deployment"/);
      expect(() =>
        validateRunbookParams('restart_deployment', {
          namespace: 'demo-apps',
          deployment: '',
        }),
      ).toThrow(/Missing required parameter "deployment"/);
    });

    it('rejects a deployment name that breaks the pattern', () => {
      expect(() =>
        validateRunbookParams('restart_deployment', {
          namespace: 'demo-apps',
          deployment: 'Demo App',
        }),
      ).toThrow(/does not match/);
    });

    it('requires an integer for the replicas parameter', () => {
      expect(() =>
        validateRunbookParams('scale_deployment', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          replicas: 'two',
        }),
      ).toThrow(/must be an integer/);
    });

    it('enforces the replicas minimum', () => {
      expect(() =>
        validateRunbookParams('scale_deployment', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          replicas: '0',
        }),
      ).toThrow(/must be >= 1/);
    });

    it('accepts a valid scale request', () => {
      expect(
        validateRunbookParams('scale_deployment', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          replicas: '3',
        }).replicas,
      ).toBe('3');
    });

    it('validates the set_memory_limit limit format', () => {
      expect(
        validateRunbookParams('set_memory_limit', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          container: 'app',
          limit: '256Mi',
        }).limit,
      ).toBe('256Mi');

      expect(() =>
        validateRunbookParams('set_memory_limit', {
          namespace: 'demo-apps',
          deployment: 'demo-app',
          container: 'app',
          limit: '256MB',
        }),
      ).toThrow(/does not match/);
    });

    it('rejects a request for an unknown runbook', () => {
      expect(() => validateRunbookParams('nope', {})).toThrow(BadRequestException);
    });
  });
});

import {
  Field,
  Float,
  ID,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { Severity } from './enums.js';

export enum RiskLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

registerEnumType(RiskLevel, { name: 'RiskLevel' });

@ObjectType('DiagnosisFinding')
export class DiagnosisFindingModel {
  @Field()
  id: string;

  @Field()
  title: string;

  @Field()
  probableCause: string;

  @Field(() => Float)
  confidence: number;

  @Field(() => Severity)
  severity: Severity;

  @Field(() => [String])
  evidenceRefs: string[];
}

@ObjectType('DiagnosisParam')
export class DiagnosisParamModel {
  @Field()
  key: string;

  @Field()
  value: string;
}

@ObjectType('DiagnosisRecommendation')
export class DiagnosisRecommendationModel {
  @Field()
  runbookId: string;

  @Field()
  reason: string;

  @Field(() => RiskLevel)
  risk: RiskLevel;

  @Field(() => [DiagnosisParamModel])
  params: DiagnosisParamModel[];
}

@ObjectType('DiagnosisDeploymentEvidence')
export class DiagnosisDeploymentEvidenceModel {
  @Field(() => Int)
  desiredReplicas: number;

  @Field(() => Int)
  readyReplicas: number;

  @Field(() => Int)
  availableReplicas: number;

  @Field(() => Int)
  revision: number;

  @Field(() => Int, { nullable: true })
  previousRevision?: number | null;
}

@ObjectType('DiagnosisPodEvidence')
export class DiagnosisPodEvidenceModel {
  @Field()
  name: string;

  @Field()
  phase: string;

  @Field()
  ready: boolean;

  @Field(() => Int)
  restarts: number;

  @Field(() => String, { nullable: true })
  currentState?: string | null;

  @Field(() => String, { nullable: true })
  lastTerminationReason?: string | null;
}

@ObjectType('DiagnosisEventEvidence')
export class DiagnosisEventEvidenceModel {
  @Field()
  type: string;

  @Field()
  reason: string;

  @Field()
  message: string;

  @Field(() => Int)
  count: number;

  @Field(() => String, { nullable: true })
  involvedObject?: string | null;

  @Field(() => Date, { nullable: true })
  lastSeen?: Date | null;
}

@ObjectType('DiagnosisLogEvidence')
export class DiagnosisLogEvidenceModel {
  @Field()
  pod: string;

  @Field()
  container: string;

  @Field()
  current: string;

  @Field(() => String, { nullable: true })
  previous?: string | null;
}

@ObjectType('DiagnosisEvidence')
export class DiagnosisEvidenceModel {
  @Field(() => DiagnosisDeploymentEvidenceModel)
  deployment: DiagnosisDeploymentEvidenceModel;

  @Field(() => [DiagnosisPodEvidenceModel])
  pods: DiagnosisPodEvidenceModel[];

  @Field(() => [DiagnosisEventEvidenceModel])
  events: DiagnosisEventEvidenceModel[];

  @Field(() => [DiagnosisLogEvidenceModel])
  logs: DiagnosisLogEvidenceModel[];
}

@ObjectType('Diagnosis')
export class DiagnosisModel {
  @Field(() => ID)
  incidentId: string;

  @Field()
  namespace: string;

  @Field()
  deployment: string;

  @Field()
  generatedAt: Date;

  @Field()
  healthy: boolean;

  @Field(() => [DiagnosisFindingModel])
  findings: DiagnosisFindingModel[];

  @Field(() => [DiagnosisRecommendationModel])
  recommendations: DiagnosisRecommendationModel[];

  @Field(() => DiagnosisEvidenceModel)
  evidence: DiagnosisEvidenceModel;
}

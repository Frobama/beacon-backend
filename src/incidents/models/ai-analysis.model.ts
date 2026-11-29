import { Field, Float, ID, ObjectType } from '@nestjs/graphql';
import { Severity } from './enums.js';

@ObjectType('SimilarIncident')
export class SimilarIncidentModel {
  @Field(() => ID)
  incidentId: string;

  @Field()
  title: string;

  @Field()
  service: string;

  @Field(() => Severity)
  severity: Severity;

  @Field(() => Date, { nullable: true })
  resolvedAt?: Date;

  @Field(() => Float)
  similarity: number;

  @Field(() => String, { nullable: true })
  resolutionSummary?: string;
}

@ObjectType('AlertGroup')
export class AlertGroupModel {
  @Field()
  key: string;

  @Field()
  reason: string;

  @Field(() => String, { nullable: true })
  service?: string;

  @Field(() => [String])
  alertIds: string[];
}

@ObjectType('SeveritySuggestion')
export class SeveritySuggestionModel {
  @Field(() => Severity)
  severity: Severity;

  @Field()
  justification: string;

  @Field(() => Float)
  confidence: number;
}

@ObjectType('AiAnalysis')
export class AiAnalysisModel {
  @Field()
  summary: string;

  @Field(() => [AlertGroupModel])
  alertGroups: AlertGroupModel[];

  @Field(() => SeveritySuggestionModel)
  severitySuggestion: SeveritySuggestionModel;

  @Field(() => [SimilarIncidentModel])
  similarIncidents: SimilarIncidentModel[];
}

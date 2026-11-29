import { Field, ID, ObjectType } from '@nestjs/graphql';
import { PostmortemOrigin, PostmortemStatus } from './enums.js';

@ObjectType('Postmortem')
export class PostmortemModel {
  @Field(() => ID)
  incidentId: string;

  @Field()
  contentMarkdown: string;

  @Field(() => PostmortemStatus)
  status: PostmortemStatus;

  @Field(() => PostmortemOrigin)
  origin: PostmortemOrigin;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;

  @Field(() => Date, { nullable: true })
  publishedAt?: Date;

  @Field({ nullable: true })
  updatedBy?: string;

  @Field({ nullable: true })
  incidentTitle?: string;

  @Field({ nullable: true })
  service?: string;
}

import { registerEnumType } from '@nestjs/graphql';

export enum PostmortemStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
}

export enum PostmortemOrigin {
  MCP = 'MCP',
  HUMAN = 'HUMAN',
}

registerEnumType(PostmortemStatus, { name: 'PostmortemStatus' });
registerEnumType(PostmortemOrigin, { name: 'PostmortemOrigin' });

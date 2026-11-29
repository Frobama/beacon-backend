import {
  Postmortem as ProtoPostmortem,
  PostmortemOrigin as ProtoPostmortemOrigin,
  PostmortemStatus as ProtoPostmortemStatus,
} from '../gen/beacon/incidents/v1/postmortems.js';
import { timestampToDate } from '../incidents/incidents.mapper.js';
import { PostmortemOrigin, PostmortemStatus } from './models/enums.js';
import { PostmortemModel } from './models/postmortem.model.js';

const STATUS_FROM_PROTO: Partial<Record<ProtoPostmortemStatus, PostmortemStatus>> = {
  [ProtoPostmortemStatus.POSTMORTEM_STATUS_DRAFT]: PostmortemStatus.DRAFT,
  [ProtoPostmortemStatus.POSTMORTEM_STATUS_PUBLISHED]: PostmortemStatus.PUBLISHED,
};

const ORIGIN_FROM_PROTO: Partial<Record<ProtoPostmortemOrigin, PostmortemOrigin>> = {
  [ProtoPostmortemOrigin.POSTMORTEM_ORIGIN_MCP]: PostmortemOrigin.MCP,
  [ProtoPostmortemOrigin.POSTMORTEM_ORIGIN_HUMAN]: PostmortemOrigin.HUMAN,
};

export const ORIGIN_TO_PROTO: Record<PostmortemOrigin, ProtoPostmortemOrigin> = {
  [PostmortemOrigin.MCP]: ProtoPostmortemOrigin.POSTMORTEM_ORIGIN_MCP,
  [PostmortemOrigin.HUMAN]: ProtoPostmortemOrigin.POSTMORTEM_ORIGIN_HUMAN,
};

export function toPostmortemModel(proto: ProtoPostmortem): PostmortemModel {
  const status = STATUS_FROM_PROTO[proto.status];
  if (!status) {
    throw new Error(`Unexpected postmortem status: ${proto.status}`);
  }
  const origin = ORIGIN_FROM_PROTO[proto.origin];
  if (!origin) {
    throw new Error(`Unexpected postmortem origin: ${proto.origin}`);
  }
  return {
    incidentId: proto.incidentId,
    contentMarkdown: proto.contentMarkdown,
    status,
    origin,
    createdAt: timestampToDate(proto.createdAt) ?? new Date(0),
    updatedAt: timestampToDate(proto.updatedAt) ?? new Date(0),
    publishedAt: timestampToDate(proto.publishedAt),
    updatedBy: proto.updatedBy || undefined,
  };
}

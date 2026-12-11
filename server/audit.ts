import crypto from 'node:crypto';

const FORBIDDEN_AUDIT_KEYS = new Set([
  'raw_text',
  'note_text',
  'draft_text',
  'approved_text',
  'brief_text',
  'matched_phrase',
  'phrase',
  'jwt',
  'token',
  'api_key',
  'password',
  'secret',
]);

export function sanitizeAuditMetadata(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_AUDIT_KEYS.has(k.toLowerCase())) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = sanitizeAuditMetadata(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export interface AuditEntry {
  seq: number;
  occurred_at: string;
  actor_ref: string;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata_json: Record<string, unknown>;
  prev_hash: string;
  row_hash: string;
}

function stableStringify(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const ordered: Record<string, unknown> = {};
  for (const k of keys) ordered[k] = obj[k];
  return JSON.stringify(ordered);
}

function computeRowHash(params: {
  prevHash: string;
  seq: number;
  occurredAt: string;
  actorRef: string;
  action: string;
  entityType: string;
  entityId: string;
  metadataJson: Record<string, unknown>;
}): string {
  const payload = [
    params.prevHash,
    String(params.seq),
    params.occurredAt,
    params.actorRef,
    params.action,
    params.entityType,
    params.entityId,
    stableStringify(params.metadataJson),
  ].join('|');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

export class AppendOnlyAuditChain {
  private entriesList: AuditEntry[] = [];

  append(params: {
    occurredAt: Date;
    actorRef: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
  }): AuditEntry {
    const seq = this.entriesList.length + 1;
    const prevHash = this.entriesList.length
      ? this.entriesList[this.entriesList.length - 1].row_hash
      : 'GENESIS';
    const occurredIso = params.occurredAt.toISOString();
    const safeMeta = sanitizeAuditMetadata(params.metadata);
    const rowHash = computeRowHash({
      prevHash,
      seq,
      occurredAt: occurredIso,
      actorRef: params.actorRef,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      metadataJson: safeMeta,
    });
    const entry: AuditEntry = {
      seq,
      occurred_at: occurredIso,
      actor_ref: params.actorRef,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      metadata_json: safeMeta,
      prev_hash: prevHash,
      row_hash: rowHash,
    };
    this.entriesList.push(entry);
    return entry;
  }

  entries(): AuditEntry[] {
    return [...this.entriesList];
  }

  clearForDemoReset(): void {
    this.entriesList = [];
  }

  verifyChain(): { valid: boolean; count: number } {
    let expectedPrev = 'GENESIS';
    for (let i = 0; i < this.entriesList.length; i += 1) {
      const entry = this.entriesList[i];
      if (entry.seq !== i + 1 || entry.prev_hash !== expectedPrev) {
        return { valid: false, count: i + 1 };
      }
      const expectedHash = computeRowHash({
        prevHash: entry.prev_hash,
        seq: entry.seq,
        occurredAt: entry.occurred_at,
        actorRef: entry.actor_ref,
        action: entry.action,
        entityType: entry.entity_type,
        entityId: entry.entity_id,
        metadataJson: entry.metadata_json,
      });
      if (entry.row_hash !== expectedHash) {
        return { valid: false, count: i + 1 };
      }
      expectedPrev = entry.row_hash;
    }
    return { valid: true, count: this.entriesList.length };
  }
}

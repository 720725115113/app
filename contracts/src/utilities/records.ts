import type { JsonRecordEnvelope } from "../types/common.js";

export function createRecordEnvelope<T>(
  id: string,
  data: T,
  schemaVersion = 1,
  now: Date = new Date()
): JsonRecordEnvelope<T> {
  const iso = now.toISOString();
  return {
    id,
    schema_version: schemaVersion,
    created_at: iso,
    updated_at: iso,
    revision: 1,
    data
  };
}

export function updateRecordEnvelope<T>(
  existing: JsonRecordEnvelope<T>,
  updater: (current: T) => T,
  now: Date = new Date()
): JsonRecordEnvelope<T> {
  return {
    id: existing.id,
    schema_version: existing.schema_version,
    created_at: existing.created_at,
    updated_at: now.toISOString(),
    revision: existing.revision + 1,
    data: updater(existing.data)
  };
}

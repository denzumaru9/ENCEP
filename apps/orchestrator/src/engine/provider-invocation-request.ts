import { createHash } from 'node:crypto';

const MAX_CANONICAL_BYTES = 12 * 1024;
const MAX_DEPTH = 12;
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_KEYS = 100;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export type InvocationRequestBinding = {
  creatorId: string;
  connectionId: string;
  providerId: string;
  capabilityId: string;
  input: unknown;
};

function canonicalize(value: unknown, depth: number): string {
  if (depth > MAX_DEPTH) throw new Error('Invocation input exceeds maximum nesting depth');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invocation input contains a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_ITEMS) throw new Error('Invocation input contains too many array items');
    return `[${value.map((item) => canonicalize(item, depth + 1)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error('Invocation input must contain only plain JSON objects');
    }
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > MAX_OBJECT_KEYS) throw new Error('Invocation input contains too many object keys');
    for (const [key, item] of entries) {
      if (FORBIDDEN_KEYS.has(key) || item === undefined || typeof item === 'function' || typeof item === 'symbol' || typeof item === 'bigint') {
        throw new Error('Invocation input contains an unsupported object property');
      }
    }
    // Use UTF-16 code-unit ordering so canonical hashes do not depend on runtime locale.
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item, depth + 1)}`).join(',')}}`;
  }
  throw new Error('Invocation input must be JSON-compatible');
}

/**
 * Produces a deterministic digest over the exact server-validated invocation
 * binding. Call only after capability-schema validation; callers must not
 * accept a client-provided digest as proof of approval.
 */
export function createInvocationRequestHash(binding: InvocationRequestBinding): string {
  for (const value of [binding.creatorId, binding.connectionId, binding.providerId, binding.capabilityId]) {
    if (typeof value !== 'string' || value.length < 1 || value.length > 128) {
      throw new Error('Invocation binding identifiers are invalid');
    }
  }
  if (!binding.capabilityId.startsWith(`${binding.providerId}.`)) {
    throw new Error('Capability does not belong to the selected provider');
  }
  const canonical = canonicalize({
    capabilityId: binding.capabilityId,
    connectionId: binding.connectionId,
    creatorId: binding.creatorId,
    input: binding.input,
    providerId: binding.providerId,
  }, 0);
  if (Buffer.byteLength(canonical, 'utf8') > MAX_CANONICAL_BYTES) {
    throw new Error('Canonical invocation request exceeds maximum size');
  }
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

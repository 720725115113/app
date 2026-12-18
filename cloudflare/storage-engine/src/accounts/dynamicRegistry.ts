import {
  createRecordEnvelope,
  sha256Hex,
  type JsonRecordEnvelope,
  type MediaCategory,
  type R2AccountConfig
} from "@superapp/contracts";
import type { R2BucketClient } from "../buckets/s3Adapter.js";

const REGISTRY_KEY = "app/system/accounts/registry.enc.json";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface EncryptedRegistryEnvelope {
  alg: "AES-GCM";
  ivBase64: string;
  ciphertextBase64: string;
}

export interface StoredRegistryAccount {
  id: string;
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpointUrl: string;
  enabled: boolean;
  priority: number;
  maxBytes: number;
  preferredCategories?: MediaCategory[];
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const hashHex = await sha256Hex(`superapp-r2-registry:${secret}`);
  const raw = new Uint8Array(hashHex.match(/.{1,2}/g)!.map((h) => parseInt(h, 16)));
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt"
  ]);
}

async function encryptRegistry(
  accounts: StoredRegistryAccount[],
  secret: string
): Promise<EncryptedRegistryEnvelope> {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(accounts));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, plaintext as BufferSource)
  );
  return {
    alg: "AES-GCM",
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(encrypted)
  };
}

async function decryptRegistry(
  envelope: EncryptedRegistryEnvelope,
  secret: string
): Promise<StoredRegistryAccount[]> {
  const key = await deriveAesKey(secret);
  const iv = fromBase64(envelope.ivBase64);
  const ciphertext = fromBase64(envelope.ciphertextBase64);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return JSON.parse(decoder.decode(decrypted)) as StoredRegistryAccount[];
}

export async function loadDynamicRegistry(
  controlClient: R2BucketClient,
  secret: string
): Promise<R2AccountConfig[]> {
  if (!secret) return [];
  const obj = await controlClient.getObject(REGISTRY_KEY);
  if (!obj) return [];

  const parsed = JSON.parse(decoder.decode(obj.body)) as JsonRecordEnvelope<EncryptedRegistryEnvelope>;
  const accounts = await decryptRegistry(parsed.data, secret);
  return accounts.map((a) => ({
    ...a,
    region: "auto"
  }));
}

export async function saveDynamicRegistry(
  controlClient: R2BucketClient,
  secret: string,
  accounts: StoredRegistryAccount[]
): Promise<void> {
  const encrypted = await encryptRegistry(accounts, secret);
  const record = createRecordEnvelope("r2-registry", encrypted);
  await controlClient.putObject(REGISTRY_KEY, JSON.stringify(record), {
    contentType: "application/json"
  });
}

export async function upsertDynamicRegistryAccount(
  controlClient: R2BucketClient,
  secret: string,
  account: StoredRegistryAccount
): Promise<StoredRegistryAccount[]> {
  const existing = (await loadDynamicRegistry(controlClient, secret)) as StoredRegistryAccount[];
  const idx = existing.findIndex(
    (a) => a.accountId === account.accountId && a.bucketName === account.bucketName
  );
  if (idx >= 0) {
    existing[idx] = account;
  } else {
    existing.push(account);
  }
  const sorted = existing.sort((a, b) => a.priority - b.priority);
  await saveDynamicRegistry(controlClient, secret, sorted);
  return sorted;
}

export async function removeDynamicRegistryAccount(
  controlClient: R2BucketClient,
  secret: string,
  accountId: string,
  bucketName: string
): Promise<StoredRegistryAccount[]> {
  const existing = (await loadDynamicRegistry(controlClient, secret)) as StoredRegistryAccount[];
  const next = existing.filter(
    (a) => !(a.accountId === accountId && a.bucketName === bucketName)
  );
  await saveDynamicRegistry(controlClient, secret, next);
  return next;
}

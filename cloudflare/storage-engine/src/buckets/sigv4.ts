import { sha256Hex, toHex } from "@superapp/contracts";

const encoder = new TextEncoder();

async function hmacSha256(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data));
}

async function getSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

export function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8)
  };
}

export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function canonicalizePath(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join("/");
}

export function canonicalizeQuery(params: URLSearchParams): string {
  const pairs: Array<[string, string]> = [];
  params.forEach((value, key) => {
    pairs.push([encodeRfc3986(key), encodeRfc3986(value)]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

export interface SigV4SignInput {
  method: string;
  url: URL;
  headers: Record<string, string>;
  payload: Uint8Array | string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  service?: string;
  now?: Date;
}

export async function signSigV4Headers(
  input: SigV4SignInput
): Promise<Record<string, string>> {
  const region = input.region ?? "auto";
  const service = input.service ?? "s3";
  const now = input.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = await sha256Hex(input.payload);

  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers)) {
    normalizedHeaders[k.toLowerCase()] = v.trim();
  }
  normalizedHeaders["host"] = input.url.host;
  normalizedHeaders["x-amz-date"] = amzDate;
  normalizedHeaders["x-amz-content-sha256"] = payloadHash;

  const sortedKeys = Object.keys(normalizedHeaders).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${normalizedHeaders[k]}\n`).join("");
  const signedHeaders = sortedKeys.join(";");

  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalizePath(input.url.pathname),
    canonicalizeQuery(input.url.searchParams),
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest)
  ].join("\n");

  const signingKey = await getSigningKey(input.secretAccessKey, dateStamp, region, service);
  const signature = toHex(new Uint8Array(await hmacSha256(signingKey, stringToSign)));

  return {
    ...normalizedHeaders,
    Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
}

export async function createSigV4PresignedUrl(params: {
  method: "GET" | "PUT";
  url: URL;
  accessKeyId: string;
  secretAccessKey: string;
  expiresInSeconds: number;
  region?: string;
  service?: string;
  now?: Date;
}): Promise<string> {
  const region = params.region ?? "auto";
  const service = params.service ?? "s3";
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const signedUrl = new URL(params.url.toString());
  signedUrl.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  signedUrl.searchParams.set("X-Amz-Credential", `${params.accessKeyId}/${credentialScope}`);
  signedUrl.searchParams.set("X-Amz-Date", amzDate);
  signedUrl.searchParams.set("X-Amz-Expires", String(params.expiresInSeconds));
  signedUrl.searchParams.set("X-Amz-SignedHeaders", "host");

  const canonicalRequest = [
    params.method,
    canonicalizePath(signedUrl.pathname),
    canonicalizeQuery(signedUrl.searchParams),
    `host:${signedUrl.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD"
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest)
  ].join("\n");

  const signingKey = await getSigningKey(params.secretAccessKey, dateStamp, region, service);
  const signature = toHex(new Uint8Array(await hmacSha256(signingKey, stringToSign)));
  signedUrl.searchParams.set("X-Amz-Signature", signature);
  return signedUrl.toString();
}

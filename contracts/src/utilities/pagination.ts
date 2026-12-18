import type { PaginationCursor } from "../types/common.js";

export function encodeCursor(cursor: PaginationCursor): string {
  const json = JSON.stringify(cursor);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCursor(encoded: string): PaginationCursor | null {
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as PaginationCursor;
    if (
      typeof parsed.shard !== "number" ||
      typeof parsed.offset !== "number" ||
      parsed.shard < 0 ||
      parsed.offset < 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

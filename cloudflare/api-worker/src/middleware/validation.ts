import type { z, ZodTypeAny } from "zod";
import { HttpError } from "../types.js";

export async function parseJsonBody<S extends ZodTypeAny>(
  request: Request,
  schema: S
): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
  return schema.parse(raw) as z.output<S>;
}

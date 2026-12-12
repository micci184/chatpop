import type { z } from "zod";

/** Readable one-line summary of schema issues, for build / start-up errors in src/config. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

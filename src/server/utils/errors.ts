/** Error indicating an operation should not be retried (e.g. auth/permission 4xx or missing credentials). */
export class NonRetryableError extends Error {
  readonly retryable = false;
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "NonRetryableError";
    this.statusCode = statusCode;
  }
}

/** Return true for 4xx client errors except transient 408 (timeout) and 429 (rate limit). */
export function isNonRetryableHttpStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Detect errors marked non-retryable via NonRetryableError or `retryable === false`. */
export function isNonRetryableError(err: unknown): boolean {
  if (err instanceof NonRetryableError) {
    return true;
  }
  return (
    typeof err === "object" &&
    err !== null &&
    "retryable" in err &&
    (err as { retryable?: unknown }).retryable === false
  );
}

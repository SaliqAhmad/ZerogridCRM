export const AUTH_UNAVAILABLE = "The authentication service is unavailable. Try again.";

// Only the household list uses this retry policy. Never replay a mutation.
export function retryHouseholdRead(failures: number, error: unknown) {
  return failures === 0 && error instanceof Error && error.message === AUTH_UNAVAILABLE;
}

export function apiError(error: string, message: string, details?: unknown) {
  return { error, message, ...(details !== undefined && { details }) }
}

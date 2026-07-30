const SENSITIVE_FIELD = /(?:authorization|api[_-]?key|token|secret|signature|password|access[_-]?key)/i

/** Returns a log-safe copy without credentials or signed URL parameters. */
export function redactSensitiveData(value: unknown): unknown {
  return redactValue(value, new WeakSet<object>())
}

function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactString(value)
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) }
  if (!value || typeof value !== "object") return value
  if (seen.has(value)) return "[Circular]"
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => redactValue(item, seen))
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return String(value)
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_FIELD.test(key) ? "[REDACTED]" : redactValue(item, seen),
    ]),
  )
}

function redactString(value: string): string {
  try {
    const url = new URL(value)
    for (const key of [...url.searchParams.keys()]) {
      if (SENSITIVE_FIELD.test(key)) url.searchParams.set(key, "[REDACTED]")
    }
    return url.toString()
  } catch {
    return value.replace(
      /(\b(?:api[_-]?key|token|secret|signature|password|access[_-]?key)=)[^&#\s]*/gi,
      "$1[REDACTED]",
    )
  }
}

/**
 * The shape of `t` for components and helpers that take it as an argument,
 * whatever its key prefix. Overloads instead of an optional second parameter,
 * because i18next's own `TFunction` types the two calls separately.
 */
export interface Translate {
  (key: string): string;
  (key: string, options: Record<string, unknown>): string;
}

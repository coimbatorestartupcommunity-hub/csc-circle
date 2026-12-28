/** For database functions that are newer than the generated types. */
export type LooseRpc = { rpc: (name: string, values: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };

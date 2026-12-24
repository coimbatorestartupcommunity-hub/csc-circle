import { vi } from "vitest";

/**
 * A small in-memory stand-in for the parts of the database that the sign-in code uses: the table that holds one-time
 * codes, the account lookups and the account service. It applies the same filters as the real queries, so rules such as
 * "a code works once" and "the whole number is compared" are really exercised.
 */
export type FakeAccount = { id: string; email: string; name?: string | null; phone?: string | null; verified?: boolean; confirmed?: boolean; password?: string };
type Row = Record<string, unknown> & { id: string; created_at: string };

export function createAccountStore() {
  const state = {
    outbox: [] as Row[],
    accounts: [] as FakeAccount[],
    admins: [] as string[],
    joins: [] as { from: string; to: string }[],
    limits: new Map<string, number>(),
    limitsOff: true,
    failInsert: false,
    joinError: null as string | null,
  };
  const key = (phone: unknown) => {
    const digits = String(phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
    return digits.length === 10 ? `91${digits}` : digits;
  };
  const phoneOnly = (email: string) => /^phone_\d+@login\.csc\.internal$/.test(email);

  function table(name: string) {
    const filters: ((row: Record<string, unknown>) => boolean)[] = [];
    let action: "select" | "insert" | "update" | "upsert" = "select";
    let values: Record<string, unknown> = {};
    let max = Infinity;
    const rows = (): Record<string, unknown>[] =>
      name === "whatsapp_message_outbox" ? state.outbox
      : name === "admin_roles" ? state.admins.map((user_id) => ({ user_id, role: "super_admin" }))
      : name === "profiles" ? state.accounts.map((a) => ({ id: a.id, email: a.email, full_name: a.name ?? null, whatsapp: a.phone ?? null }))
      : [];
    const run = () => {
      if (action === "insert") {
        if (state.failInsert) return { data: null, error: { code: "XX000", message: "database unavailable" } };
        const row = { id: `row-${state.outbox.length + 1}`, created_at: new Date().toISOString(), ...values } as Row;
        if (name === "whatsapp_message_outbox") state.outbox.push(row);
        return { data: [row], error: null };
      }
      if (action === "upsert") return { data: null, error: null };
      const found = rows().filter((row) => filters.every((f) => f(row)));
      if (action === "update") {
        if (name === "profiles") found.forEach((row) => Object.assign(state.accounts.find((a) => a.id === row.id)!, { phone: values.whatsapp }));
        else found.forEach((row) => Object.assign(row, values));
      }
      // Copies, like a real database: later changes to a row must not reach a result that was already read.
      return { data: [...found].reverse().slice(0, max).map((row) => structuredClone(row)), error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      order: () => chain,
      limit: (n: number) => ((max = n), chain),
      insert: (v: Record<string, unknown>) => ((action = "insert"), (values = v), chain),
      update: (v: Record<string, unknown>) => ((action = "update"), (values = v), chain),
      upsert: (v: Record<string, unknown>) => ((action = "upsert"), (values = v), chain),
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), chain),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), chain),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), chain),
      gte: (c: string, v: string) => (filters.push((r) => String(r[c]) >= v), chain),
      single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
    };
    return chain;
  }

  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === "csc_check_rate_limit") {
      if (state.limitsOff) return { data: { allowed: true, remaining: 1 }, error: null };
      const id = `${args.p_scope}:${args.p_key}`;
      const count = (state.limits.get(id) ?? 0) + 1;
      state.limits.set(id, count);
      return { data: { allowed: count <= Number(args.p_limit), retry_after: 30 }, error: null };
    }
    if (name === "csc_accounts_for_phone") {
      const wanted = key(args.p_phone);
      const list = state.accounts.filter((a) => a.phone && key(a.phone) === wanted);
      const order = (a: FakeAccount) => (a.verified ? 0 : 2) + (phoneOnly(a.email) ? 1 : 0);
      return { data: [...list].sort((a, b) => order(a) - order(b)).map((a) => ({ account_id: a.id, email: a.email, full_name: a.name ?? null, verified: Boolean(a.verified), phone_only: phoneOnly(a.email) })), error: null };
    }
    if (name === "csc_account_id_by_email") {
      const wanted = String(args.p_email).trim().toLowerCase();
      return { data: state.accounts.find((a) => a.email.toLowerCase() === wanted)?.id ?? null, error: null };
    }
    if (name === "csc_confirm_phone") {
      const wanted = key(args.p_phone);
      state.accounts.forEach((a) => { if (a.id !== args.p_account && a.verified && key(a.phone) === wanted) Object.assign(a, { phone: null, verified: false }); });
      Object.assign(state.accounts.find((a) => a.id === args.p_account)!, { phone: wanted, verified: true });
      return { data: wanted, error: null };
    }
    if (name === "csc_join_phone_account") {
      if (state.joinError) return { data: null, error: { code: state.joinError } };
      const from = state.accounts.find((a) => a.id === args.p_phone_account)!;
      Object.assign(state.accounts.find((a) => a.id === args.p_email_account)!, { phone: from.phone, verified: from.verified });
      state.accounts = state.accounts.filter((a) => a.id !== from.id);
      state.joins.push({ from: from.id, to: String(args.p_email_account) });
      return { data: null, error: null };
    }
    return { data: null, error: { code: "PGRST202", message: `unknown function ${name}` } };
  });

  const user = (a: FakeAccount) => ({ id: a.id, email: a.email, email_confirmed_at: a.confirmed === false ? null : "2026-01-01T00:00:00Z", user_metadata: { full_name: a.name } });
  const admin = {
    from: table,
    rpc,
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => {
          const found = state.accounts.find((a) => a.id === id);
          return found ? { data: { user: user(found) }, error: null } : { data: { user: null }, error: { code: "user_not_found" } };
        }),
        createUser: vi.fn(async (input: { email: string }) => {
          if (state.accounts.some((a) => a.email === input.email)) return { data: { user: null }, error: { code: "email_exists", message: "already registered" } };
          const account = { id: `new-${state.accounts.length + 1}`, email: input.email, name: "CSC Member" };
          state.accounts.push(account);
          return { data: { user: user(account) }, error: null };
        }),
        updateUserById: vi.fn(async (id: string, change: { email?: string; password?: string; email_confirm?: boolean }) => {
          const found = state.accounts.find((a) => a.id === id)!;
          if (change.email) found.email = change.email;
          if (change.password) found.password = change.password;
          if (change.email_confirm) found.confirmed = true;
          return { data: { user: user(found) }, error: null };
        }),
        generateLink: vi.fn(async ({ email }: { type: string; email: string }) => ({ data: { properties: { hashed_token: `token-for-${email}` }, user: { id: "linked" } }, error: null })),
      },
    },
  };
  /** The newest open code for a key, as the person reading the message would see it. */
  const latestCode = () => (state.outbox.at(-1)?.message_payload as { code?: string } | undefined)?.code ?? "";
  return { state, admin, rpc, latestCode };
}

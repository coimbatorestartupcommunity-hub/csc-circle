/** Supabase "or" filter that leaves out unlisted events, which open only through their direct link. */
export const LISTED_EVENTS = "settings->>visibility.is.null,settings->>visibility.neq.unlisted";

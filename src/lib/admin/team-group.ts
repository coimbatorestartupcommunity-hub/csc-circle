import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { LooseClient } from "@/lib/finance/finance-settings";

const KEY = "team_whatsapp_group";
const table = () => (createAdminClient() as unknown as LooseClient).from("team_settings");

/** The invite link without the tracking part, or null when it is not a WhatsApp group link. */
export function groupLink(text: string): string | null {
  const code = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9]{16,40})(?:[/?#]\S*)?$/.exec(text.trim())?.[1];
  return code ? `https://chat.whatsapp.com/${code}` : null;
}

/** The link of the team's WhatsApp group. Only for people who hold an administrator role: whoever has it can join. */
export async function teamGroupLink(): Promise<string | null> {
  const { data, error } = await table().select("value").eq("key", KEY).maybeSingle();
  if (error) {
    console.error("[admin] team group link unavailable:", error.message);
    return null;
  }
  return data?.value ?? null;
}

export async function saveTeamGroupLink(link: string | null, userId: string): Promise<boolean> {
  const { error } = link
    ? await table().upsert({ key: KEY, value: link, updated_at: new Date().toISOString(), updated_by: userId }, { onConflict: "key" })
    : await table().delete().eq("key", KEY);
  if (error) console.error("[admin] team group link not saved:", error.message);
  return !error;
}

/** The address of an organisation's logo on the website, for a stored path such as "collaboration-logos/<id>.webp". */
export function organizationLogoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const stored = /^collaboration-logos\/([0-9a-f-]{36})\.webp$/i.exec(path);
  return stored ? `/api/collaborations/logo/${stored[1]}` : path;
}

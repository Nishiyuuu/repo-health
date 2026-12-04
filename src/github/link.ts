function isApiUrl(link: string, origin: string): boolean {
  try {
    const url = new URL(link);
    return url.origin === origin;
  } catch {
    return false;
  }
}

export function parseNextLink(
  header: string | null,
  origin = 'https://api.github.com',
): string | null {
  if (header === null || header === '') return null;
  const array = header.split(',');
  for (const part of array) {
    const parts = part.split(';');
    const link = parts[0]?.trim();
    const rel = parts[1]?.trim();

    if (rel !== 'rel="next"') continue;
    if (!link?.startsWith('<') || !link?.endsWith('>')) continue;
    if (isApiUrl(link.slice(1, -1), origin)) {
      return link.slice(1, -1);
    }
  }
  return null;
}

function isGitHubApiUrl(link: string): boolean {
  try {
    const url = new URL(link);
    return url.origin === 'https://api.github.com';
  } catch {
    return false;
  }
}

export function parseNextLink(header: string | null): string | null {
  if (header === null || header === '') return null;
  const array = header.split(',');
  for (const part of array) {
    const parts = part.split(';');
    const link = parts[0]?.trim();
    const rel = parts[1]?.trim();

    if (rel !== 'rel="next"') continue;
    if (!link?.startsWith('<') || !link?.endsWith('>')) continue;
    if (isGitHubApiUrl(link.slice(1, -1))) {
      return link.slice(1, -1);
    }
  }
  return null;
}

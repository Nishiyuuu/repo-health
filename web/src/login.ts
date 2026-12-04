// Accepts what people actually paste: a name, @name, or a link to a profile or repository.
export function normalizeLogin(input: string): string {
  const trimmed = input.trim();
  const fromUrl = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i.exec(trimmed);
  const name = fromUrl?.[1] ?? trimmed;

  return name.replace(/^@/, '');
}

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export function isPlausibleLogin(login: string): boolean {
  return LOGIN.test(login);
}

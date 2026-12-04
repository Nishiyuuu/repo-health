export type RequestOptions = {
  token?: string;
  fetchFn?: typeof fetch;
};

export type RequestResult = {
  body: unknown;
  headers: Headers;
};

export async function request(url: string, options: RequestOptions = {}): Promise<RequestResult> {
  const fetchFn = options.fetchFn ?? fetch;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'repo-health',
  };

  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const response = await fetchFn(url, { headers });
  const body: unknown = await response.json();

  return { body, headers: response.headers };
}

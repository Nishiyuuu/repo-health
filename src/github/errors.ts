export class GitHubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitHubError';
  }
}

export class NotFoundError extends GitHubError {
  readonly resource: string;

  constructor(resource: string) {
    super(`GitHub resource not found: ${resource}`);
    this.name = 'NotFoundError';
    this.resource = resource;
  }
}

export class RateLimitError extends GitHubError {
  readonly resetAt: Date;

  constructor(resetAtSeconds: number) {
    super(`GitHub rate limit exceeded, resets at ${new Date(resetAtSeconds * 1000).toISOString()}`);
    this.name = 'RateLimitError';
    this.resetAt = new Date(resetAtSeconds * 1000);
  }
}

export class GitHubApiError extends GitHubError {
  readonly status: number;

  constructor(status: number, message: string) {
    super(`${message}, status: ${status}`);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export class NetworkError extends GitHubError {
  constructor(url: string, options?: ErrorOptions) {
    super(`Network request failed: ${url}`);
    this.name = 'NetworkError';
    this.cause = options?.cause;
  }
}

export class InvalidLoginError extends GitHubError {
  readonly login: string;

  constructor(login: string) {
    super(`Invalid GitHub login: ${JSON.stringify(login)}`);
    this.name = 'InvalidLoginError';
    this.login = login;
  }
}

export function isValidLogin(login: string): boolean {
  return /^[a-z\d][a-z\d-]{0,38}$/i.test(login);
}

export function isValidRepoName(name: string): boolean {
  return /^[\w.-]{1,100}$/.test(name) && name !== '.' && name !== '..';
}

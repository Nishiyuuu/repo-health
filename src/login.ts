export function isValidLogin(login: string): boolean {
  return /^[a-z\d][a-z\d-]{0,38}$/i.test(login);
}

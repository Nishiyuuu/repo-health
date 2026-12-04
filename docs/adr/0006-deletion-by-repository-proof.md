# 0006. Prove ownership with a repository to delete data

## Problem

Anyone can type any username, so the service stores data about people who never asked for it.
Those people must be able to have it removed, and nobody else may remove it. The service has no
accounts and no GitHub sign-in, and adding OAuth only for this would add a login, a session and
a stored credential to a service that is otherwise anonymous.

## Decision

The owner shows control of the account by creating a public repository with a name the service
chose. `POST /api/accounts/:login/deletion` returns a random 128-bit code and the name
`repo-health-delete-<code>`. The code is valid for 30 minutes, only its SHA-256 hash is stored,
and a newer code replaces the older one. `DELETE /api/accounts/:login` with the code checks the
hash and then asks GitHub whether `<login>/repo-health-delete-<code>` exists, comparing the
`full_name` in the answer, so a repository that was moved to another owner does not count. Only
the owner of an account can create a repository on it. The account row is then deleted and the
foreign keys remove the analyses, snapshots, rule results and jobs. Saved GitHub answers about
the account are removed in the same transaction.

The route is refused while an analysis of the account is running, and it has its own limit per
address.

## Consequences

- No new credentials and no session. The proof is public and harmless, because the code is only
  useful for one account and expires.
- The owner has to create and then delete a repository. That is a small cost for a rare action.
- It proves control of a GitHub account, which is what the data is about.

## Left out

- **GitHub OAuth.** More code, a stored secret and a login flow for one rare action.
- **E-mail confirmation.** The service does not read or store e-mail addresses, on purpose.
- **A manual request to the maintainer.** It does not scale and makes the maintainer the judge.

# GitHub rules and privacy: what Repo Health follows and why

This is an engineering check, not legal advice. It was written on 4 December 2026 from the
public GitHub documents named below. If a rule matters for a decision, read the current text.

## What GitHub's documents say

| Source                                                     | What it says, in short                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Terms of Service, section H (API Terms)                    | Requests that are abusive or too frequent can lead to the API access being suspended. API tokens must not be shared to get around rate limits. The API must not be used to download data for spam, which includes selling personal information of GitHub users to recruiters, headhunters or job boards. All API use is also subject to the Terms and the Privacy Statement.                                  |
| Terms of Service, section D.8                              | Content of public repositories is open to lawful access by third parties, except where the Terms say otherwise.                                                                                                                                                                                                                                                                                               |
| Acceptable Use Policies, scraping and personal information | Information obtained from the service has to be used in line with the Privacy Statement. A person who collects personal data may use it only for the purpose the user authorised, has to keep it reasonably secure, and has to answer complaints, removal requests and "do not contact" requests. The policy separates scraping from collecting data through the API, which falls under the Terms of Service. |
| Acceptable Use Policies, spam                              | Information from the service must not be used for unsolicited messages.                                                                                                                                                                                                                                                                                                                                       |
| Acceptable Use Policies, excessive automated activity      | Automated bulk activity that puts undue load on the service is not allowed.                                                                                                                                                                                                                                                                                                                                   |

Sources:

- https://docs.github.com/en/site-policy/github-terms/github-terms-of-service
- https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies
- https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api

## What this means for the service

| Rule                              | What Repo Health does                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the API, not scraping         | Only `api.github.com` is called, and the client refuses to leave that host. No HTML page of github.com is read.                                                                          |
| No excessive requests             | One request at a time, a budget check before every request, conditional requests with ETags, and a pause until the reset time when the budget runs low. See `docs/adr/` for the details. |
| No token sharing                  | A single server token without any scopes. It is read from the environment, never logged and never sent to the browser.                                                                   |
| No spam, no sale of personal data | No e-mail address is read or stored. There is no export of people, no search for candidates and no ranking of people. One username is analysed per request.                              |
| Purpose limitation                | Data is used for one purpose, to score the repositories of the account that was entered.                                                                                                 |
| Reasonable security               | See `docs/security.md`.                                                                                                                                                                  |
| Removal requests                  | The owner of an account can delete everything stored about it, see below.                                                                                                                |

## What is stored

- The username, and the GitHub numeric id that GitHub returns for it.
- For each analysed repository: its name, description, language, topics, default branch, dates,
  whether it is a fork or archived, and the list of paths that the rules need. File contents are
  never stored. Workflow files are read in memory to check whether CI runs tests and are then
  discarded.
- The result of every rule with its evidence and advice.
- A short-lived cache of GitHub answers, kept so that the same data is not requested again.

A username can be personal data. That is why only public data is kept, why there is a deletion
route, and why nothing is collected about a person beyond the repositories that they published.

## Deleting data

Anyone can enter any username, so deleting data must be limited to the owner of the account.

1. `POST /api/accounts/:login/deletion` returns a random code, valid for 30 minutes. Only a hash
   of the code is stored.
2. The owner creates a public repository named `repo-health-delete-<code>` on the account. Only
   the account owner can create a repository there.
3. `DELETE /api/accounts/:login` with the code checks that the repository exists under that
   account, then removes the account and, through foreign keys, its analyses, snapshots, rule
   results, jobs and challenges. Cached GitHub answers about the account are removed too.

A deletion is refused while an analysis of the account is still running. After a deletion nothing
is collected again unless someone enters the username again.

## Open questions

- The service has not been reviewed by a lawyer. If it were run as a business, the GDPR duties of
  a data controller (a legal basis, a record of processing, retention limits) would have to be
  settled properly.
- Results are kept until the owner deletes them. A fixed retention period would be a sensible
  next step.
- GitHub may change its terms. The sources above should be read again before any larger change of
  how data is collected.

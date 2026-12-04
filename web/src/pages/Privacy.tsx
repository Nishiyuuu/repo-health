import { DeleteData } from '../components/DeleteData.js';

export function Privacy() {
  return (
    <article className="prose">
      <h1>Privacy</h1>
      <p className="lede">
        Repo Health works on public GitHub data. You do not sign in and no account is created.
      </p>

      <h2>What is read</h2>
      <ul>
        <li>The public profile and repository list of the username you enter.</li>
        <li>The list of file paths in each analysed repository.</li>
        <li>
          The latest CI run of a repository and, only to check whether CI runs tests, its workflow
          files.
        </li>
        <li>The dates of recent commits.</li>
      </ul>

      <h2>What is stored</h2>
      <ul>
        <li>The username, repository names, descriptions, languages and topics.</li>
        <li>The result of every rule, with its evidence and advice.</li>
        <li>
          A short-lived copy of GitHub answers, kept so the same data is not requested again within
          a few hours.
        </li>
        <li>Your IP address is used for rate limiting and is not stored with the results.</li>
      </ul>

      <h2>What is never stored</h2>
      <ul>
        <li>Source code or the content of any file.</li>
        <li>Private repositories. This service cannot see them.</li>
        <li>Cookies, accounts or tracking of any kind.</li>
      </ul>

      <h2>How long it is kept</h2>
      <p>
        Results stay until the owner of the account deletes them, using the form at the bottom of
        this page. Saved GitHub answers expire on their own after a few hours.
      </p>

      <h2>Who can see a result</h2>
      <p>
        A result is public data about a public account, and anyone who has the link to it can open
        it. Nothing in it is private to you.
      </p>

      <DeleteData />
    </article>
  );
}

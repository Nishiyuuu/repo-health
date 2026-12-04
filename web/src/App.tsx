import { Link, NavLink, Route, Routes } from 'react-router';
import { Home } from './pages/Home.js';
import { Methodology } from './pages/Methodology.js';
import { Privacy } from './pages/Privacy.js';
import { RepoPage } from './pages/RepoPage.js';
import { Result } from './pages/Result.js';

function NotFound() {
  return (
    <div className="stack">
      <h1>Page not found</h1>
      <p className="lede">
        There is nothing at this address. <Link to="/">Check an account</Link> instead.
      </p>
    </div>
  );
}

export function App() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="shell">
          <Link to="/" className="wordmark">
            Repo Health
          </Link>
          <nav className="site-nav" aria-label="Main">
            <NavLink to="/methodology">How it scores</NavLink>
            <NavLink to="/privacy">Privacy</NavLink>
          </nav>
        </div>
      </header>
      <main id="main" className="shell">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/a/:id" element={<Result />} />
          <Route path="/a/:id/r/:repoId" element={<RepoPage />} />
          <Route path="/methodology" element={<Methodology />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="site-footer">
        <div className="shell">
          Repo Health reads public GitHub data only. The score is a heuristic, not a verdict.
        </div>
      </footer>
    </>
  );
}

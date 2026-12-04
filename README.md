# Repo Health

[![CI](https://github.com/Nishiyuuu/repo-health/actions/workflows/ci.yml/badge.svg)](https://github.com/Nishiyuuu/repo-health/actions/workflows/ci.yml)

Serwis, który ocenia publiczne repozytoria z konta GitHub i tłumaczy każdy punkt. Wpisujesz nazwę
użytkownika, a dostajesz wynik od 0 do 100, wynik w pięciu kategoriach, listę rzeczy do
poprawienia (od tych, które dają najwięcej punktów za najmniejszy wysiłek) i szczegóły każdego
repozytorium: która reguła dała ile punktów, na jakiej podstawie i co poprawić.

![Wynik analizy konta](docs/screenshots/result.png)

_English summary is at the end of this file._

## Co sprawdza

Ocena nie czyta kodu. Opiera się na drzewie plików i metadanych repozytorium, więc da się ją
sprawdzić i powtórzyć. Szczegóły każdej reguły (metoda i ograniczenia) są w aplikacji na stronie
„How it scores” i w `GET /api/methodology`.

| Kategoria     | Punkty | Reguły                                                                                              |
| ------------- | ------ | --------------------------------------------------------------------------------------------------- |
| Documentation | 25     | README, jego zawartość, licencja, opis i tematy, pliki społeczności (CONTRIBUTING, CODE_OF_CONDUCT) |
| CI            | 20     | workflow GitHub Actions, wynik ostatniego uruchomienia na domyślnej gałęzi                          |
| Tests         | 20     | katalog lub pliki testów, uruchamianie testów w CI                                                  |
| Activity      | 20     | świeżość ostatniego pushu, regularność commitów w ostatnich 26 tygodniach                           |
| Hygiene       | 15     | `.gitignore`, plik lock, brak `node_modules` i `dist` w repozytorium, brak podejrzanych plików      |

Zasady, których trzyma się ocena:

- Reguła, która nie dotyczy repozytorium (na przykład testy w repozytorium z samymi dokumentami),
  jest pomijana, a jej waga rozkłada się na pozostałe. Wynik nadal jest z 100.
- Wynik konta to średnia ważona: większe repozytorium z kodem liczy się bardziej (waga od 1 do 3).
- Forki i repozytoria zarchiwizowane domyślnie nie liczą się do wyniku.
- Każdy wynik ma numer wersji reguł. Historia porównuje tylko wyniki tej samej wersji.

## Jak to działa

```mermaid
flowchart LR
    B[Przeglądarka<br/>React] -->|HTTP, SSE| A[API<br/>Fastify]
    A -->|zlecenie| P[(PostgreSQL<br/>kolejka, wyniki, cache)]
    W[Worker] -->|pobiera zadania| P
    W -->|żądania z ETag i limitem| G[api.github.com]
    A -->|sprawdzenie konta| G
```

1. `POST /api/analyses` sprawdza, czy konto istnieje, i zapisuje zlecenie. Jeśli świeży wynik już
   jest, zwraca go od razu.
2. Worker bierze zadania z kolejki w Postgresie: lista repozytoriów, potem po jednym zadaniu na
   repozytorium, na końcu zebranie wyniku. Gdy kończy się limit GitHuba, zadania czekają do chwili
   jego odnowienia.
3. Przeglądarka śledzi postęp przez Server-Sent Events i po zakończeniu pokazuje wynik.

Powody najważniejszych decyzji są opisane w [docs/adr](docs/adr/README.md).

## Uruchomienie

Potrzebne: Docker.

```bash
cp .env.example .env          # opcjonalnie wpisz GITHUB_TOKEN (token bez uprawnień)
docker compose up --build
```

Aplikacja działa pod adresem http://localhost:3000. Bez tokenu GitHub pozwala na 60 żądań na
godzinę, z tokenem na 5000. Serwis pokazuje, kiedy czeka na odnowienie limitu.

### Praca nad kodem

Potrzebne: Node.js 24 i Postgres (najprościej `docker compose up db`).

```bash
npm ci && npm ci --prefix web
export DATABASE_URL=postgres://repohealth:repohealth@localhost:5432/repohealth

npm run dev            # API na porcie 3000, migracje uruchamiają się same
npm run dev:worker     # worker, w drugim terminalu
npm --prefix web run dev   # front na http://localhost:5173, /api idzie do API
```

### Testy i kontrola jakości

| Polecenie                          | Co robi                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `npm run check`                    | format, lint, typy i testy serwera (potrzebuje `DATABASE_URL`)            |
| `npm run check:web`                | to samo dla aplikacji webowej, razem z kontrolą dostępności (axe-core)    |
| `npm run test:coverage`            | testy z progami pokrycia (90% dla ocen i klienta GitHuba)                 |
| `npm run build:web && npm run e2e` | test przeglądarkowy: prawdziwe API, worker i Postgres, podstawiony GitHub |

Testy bazodanowe tworzą osobny schemat w bazie z `DATABASE_URL`. Bez tej zmiennej są pomijane.
Test przeglądarkowy używa osobnej bazy o nazwie kończącej się na `_e2e`.

## Konfiguracja

| Zmienna                | Znaczenie                                                            | Domyślnie               |
| ---------------------- | -------------------------------------------------------------------- | ----------------------- |
| `DATABASE_URL`         | adres Postgresa (wymagany)                                           |                         |
| `GITHUB_TOKEN`         | token GitHuba bez uprawnień                                          | brak (60 żądań/h)       |
| `PORT`                 | port API                                                             | `3000`                  |
| `CACHE_TTL_HOURS`      | jak długo wynik jest „świeży” i używany ponownie                     | `6`                     |
| `RATE_LIMIT_THRESHOLD` | poniżej tylu pozostałych żądań serwis wstrzymuje nowe zadania        | `50`                    |
| `FRONTEND_ORIGIN`      | adres strony, któremu wolno wołać API (CORS)                         | `http://localhost:5173` |
| `TRUST_PROXY`          | `true` tylko za zaufanym proxy, żeby czytać adres klienta z nagłówka | `false`                 |
| `WEB_DIR`              | katalog z zbudowaną aplikacją webową (ustawiony w obrazie Dockera)   | brak                    |

## API

Opis w formacie OpenAPI 3.1: [docs/openapi.yaml](docs/openapi.yaml). Test sprawdza, że opis
zgadza się z zarejestrowanymi trasami.

| Metoda i adres                            | Opis                                                      |
| ----------------------------------------- | --------------------------------------------------------- |
| `POST /api/analyses`                      | start analizy konta (lub użycie świeżego wyniku)          |
| `GET /api/analyses/:id`                   | status, wynik, kategorie, lista poprawek                  |
| `GET /api/analyses/:id/events`            | postęp na żywo (Server-Sent Events)                       |
| `GET /api/analyses/:id/repos`             | repozytoria z wynikami, filtry i sortowanie               |
| `GET /api/analyses/:id/repos/:repoId`     | wszystkie reguły jednego repozytorium z dowodami i radami |
| `GET /api/accounts/:login/history`        | historia wyników konta                                    |
| `POST /api/accounts/:login/deletion`      | kod do usunięcia danych konta                             |
| `DELETE /api/accounts/:login`             | usunięcie danych po potwierdzeniu własności konta         |
| `GET /api/methodology`, `GET /api/status` | reguły i wagi, stan limitu GitHuba                        |

## Prywatność, bezpieczeństwo, ograniczenia

- Serwis czyta tylko publiczne dane przez oficjalne API GitHuba. Nie zapisuje adresów e-mail ani
  treści plików. Właściciel konta może usunąć wszystkie dane o nim, udowadniając własność
  publicznym repozytorium o podanej nazwie. Zasady GitHuba i przechowywane dane: [docs/legal.md](docs/legal.md).
- Zagrożenia, zabezpieczenia i lista kontrolna przed wydaniem: [docs/security.md](docs/security.md).
- Wynik to heurystyka, a nie wyrok. Nie mierzy jakości kodu, a tylko to, co widać z zewnątrz.
  Repozytorium o ogromnym drzewie plików GitHub zwraca w skróconej postaci, a serwis oznacza to
  przy wyniku.
- Domyślnie analizowanych jest do 30 najnowszych repozytoriów konta.

## Struktura

```
src/api        trasy HTTP, błędy, serwowanie aplikacji webowej
src/analysis   zlecenia i zadania potoku (lista, repozytorium, podsumowanie)
src/scoring    reguły, wagi, wynik konta, poprawki, opis metody
src/github     klient GitHuba: limity, ETag, przekierowania, błędy
src/queue      kolejka w Postgresie
src/worker     pętla workera, ponowienia, odzyskiwanie zadań
src/db         dostęp do bazy i migracje (katalog migrations)
web            aplikacja React (Vite)
e2e            test przeglądarkowy i podstawiony GitHub
docs           ADR, OpenAPI, bezpieczeństwo, zasady GitHuba
```

## Licencja

MIT, patrz [LICENSE](LICENSE).

---

## English summary

Repo Health scores the public repositories of a GitHub account from 0 to 100 and explains every
point. Enter a username and get a profile score, five category scores (documentation, CI, tests,
activity, hygiene), a list of fixes ordered by points gained per effort, and a per-repository view
with every rule, its evidence and its advice. It reads the file tree and metadata only, never the
code, and every result carries the version of the rules that produced it.

- **Stack:** TypeScript (strict), Fastify, PostgreSQL, React and Vite, Vitest, Playwright, Docker,
  GitHub Actions.
- **Design:** a Postgres-backed job queue with a worker, a hand-written GitHub client (ETag cache,
  rate-limit guard shared through the database, same-origin redirects only), pure and versioned
  scoring rules, live progress over Server-Sent Events, and owner-verified deletion of stored data.
- **Quality:** almost 700 tests with coverage thresholds, axe accessibility checks, a browser test
  against a fake GitHub, an OpenAPI description checked against the real routes, a latency budget
  test, Dependabot, secret scanning and `npm audit` in CI.
- **Run it:** `cp .env.example .env && docker compose up --build`, then open http://localhost:3000.
- **Read more:** [docs/adr](docs/adr/README.md) for decisions, [docs/security.md](docs/security.md),
  [docs/legal.md](docs/legal.md) and [docs/openapi.yaml](docs/openapi.yaml).

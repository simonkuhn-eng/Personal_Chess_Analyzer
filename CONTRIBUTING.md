# Contributing to Personal Chess Analyzer

Thanks for checking out the codebase! Contributions, bug reports, and architecture suggestions are welcome.

## Development Workflow

1. Branch off `main` using a descriptive prefix:
   - `feat/<short-name>` for new capabilities
   - `fix/<short-name>` for bug fixes
   - `refactor/<short-name>`, `docs/<short-name>`, or `ci/<short-name>` for maintenance
2. Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(scope): ...`, `fix(scope): ...`, `ci(scope): ...`, `docs: ...`).
3. Keep PRs focused on one logical change and run the verification suite locally before pushing.
4. Open a pull request against `main` — GitHub Actions CI (`Typecheck, Tests & Production Build`) must pass before merging.

## Local Setup & Checks

```bash
npm ci
npm run dev
```

Run the full verification pipeline before opening a PR:

```bash
npm run typecheck
npm test
npx tsx tests/aiCoach.mts
npx tsx tests/trainingDeckUpgrade.mts
npm run build
```

## Privacy & Licensing Notes

- Never commit personal PGN archives, local SQLite/JSON backups, API keys, or Stockfish executables (`.gitignore` excludes common paths).
- This project is licensed under the GNU General Public License v3.0 (GPL-3.0-or-later), matching the bundled Stockfish binaries.

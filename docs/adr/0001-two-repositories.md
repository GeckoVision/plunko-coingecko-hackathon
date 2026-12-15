# ADR 0001: A public hackathon repository, separate from the private product repository

- Status: Accepted (14 Dec 2026)
- Date: 2026-12-12
- Deciders: Plunko founders

## Context

The Long Tail "Seeker Mobile Apps with CoinGecko Data" track requires a public GitHub
repository, an installable APK, a README with setup steps and an `.env.example`, and a
working wallet flow that judges run themselves. The deadline is 15 Dec 2026, 23:59 UTC.

The product code lives in a private repository. That repository also holds material that
must stay private:

- research notes, validation notes, plans and to-do lists;
- payment-partner integrations and treasury operations (Pix, cross-chain sweeps, wallet
  addresses we operate);
- partner names and terms that were shared with us in confidence;
- the full commit history, which mentions all of the above.

Making the private repository public would publish all of it, including the history.

## Decision

We keep two repositories.

1. **Private product repository** (unchanged). All work continues here. It stays the
   source of truth.
2. **Public hackathon repository** (`plunko-coingecko-hackathon`, new). One repository holds the Android app,
   the small backend it calls, and the docs. It starts with a fresh history. It contains
   only what a judge needs to install, run, read and verify the app.

We copy code from private to public in one direction, file by file, with an explicit
allowlist. We never push the private history.

## What goes public

- The Expo / React Native app: screens, components, wallet code, translations, tests.
- The backend routes the app calls: CoinGecko proxy, Solana RPC proxy, vault reads, the
  relay that pays network fees, profile sync.
- `.env.example` with names only, the README, these ADRs, the PRD, screenshots.

## What stays private

- `docs/RESEARCH_NOTES.md`, `VALIDATION.md`, `plan.md`, `TODO.md`, `BUILD_PROGRESS.md`,
  `UX-UI.md`, and anything under research or business folders.
- Pix and on-ramp integrations, cross-chain bridge and sweep jobs, treasury addresses.
- Pricing rationale, partner terms, user numbers, pitch material.
- Real keys of any kind. Keys live in the hosting provider's environment settings.

## Consequences

- Judges see a clean repository whose scope matches the submission.
- The README must state that the project was built during the hackathon (first commit
  5 Dec 2026) and that the public repository is a curated copy of a private one.
- A fix made in one repository must be copied to the other. After 15 Dec we freeze the
  public repository except for submission fixes.
- Before every push to the public repository we run a secret scan and a check that no
  file outside the allowlist was added.

## Acceptance note (14 Dec 2026)

The founders confirmed the split: business internals stay in the private repository, and
the public repository is a monolith built for the hackathon. Its template commit (`2dc8030`) is the
untouched Solana Mobile template output (`sample-expo-kit-privy`, the same tree as the
private repository's template commit of 6 Dec 2026); the curated copy lands on top of it.

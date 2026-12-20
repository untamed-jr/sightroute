# Contributing to Sightroute

Thanks for helping. Sightroute is a free, open-source, privacy-first navigation app, and
contributions of every size are welcome: code, camera data, docs, design, testing on foldables,
and bug reports.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ground rules

These come from the project's design and are not up for negotiation in a pull request:

- **No tracking.** No analytics, ads, crash-reporting SDKs, remote config or third-party SDKs that
  phone home. Nothing about a user's trips or searches is stored on any server.
- **Only route points and search text leave the phone**, through the no-log relay. Any new
  network destination needs a strong reason and an update to `docs/privacy-data-flows.md`.
- **Privacy and awareness wording.** UI text, docs and store copy never say "evade", "beat",
  "avoid police" or "avoid tickets". The route option is called **Privacy route**.
- **No "Flock" or "DeFlock" branding** in the app name, icon or UI.
- **Camera data comes from OpenStreetMap only**, under the ODbL, with attribution.

## Fixing camera data

The quickest and most useful contribution needs no code at all. Camera locations come from
[OpenStreetMap](https://www.openstreetmap.org). If a camera is missing or wrong, fix it there and
the nightly build picks it up (it tries three public Overpass servers and falls back to the
snapshot bundled with the app if all are down). The
["Missing or incorrect camera" issue form](https://github.com/untamed-jr/sightroute/issues/new?template=camera_data.yml)
explains the tags we read.

## Setting up

You need **Node 22** (see `.nvmrc`; `nvm use` picks it up) and npm 10 or later.

```bash
git clone https://github.com/untamed-jr/sightroute.git
cd sightroute
npm ci            # installs every workspace
npm run check     # format check, lint, typecheck and tests: must pass before you push
```

Workspaces:

| Path                | What it is                                   | Tests                                   |
| ------------------- | -------------------------------------------- | --------------------------------------- |
| `packages/core`     | Pure TypeScript logic (geo, alerts, routing) | Vitest: `npm test -w packages/core`     |
| `apps/mobile`       | Expo / React Native app                      | jest-expo: `npm test -w apps/mobile`    |
| `workers/relay`     | Cloudflare Worker relay                      | Vitest: `npm test -w workers/relay`     |
| `tools/camera-data` | OpenStreetMap → camera dataset builder       | Vitest: `npm test -w tools/camera-data` |

### Running the app

The app uses native modules (MapLibre, background location, the foldable posture module), so it
does **not** run in Expo Go. Use a development build:

```bash
cd apps/mobile
npx expo run:ios       # macOS with Xcode 27.1+ (iPhone Duo support needs the iOS 27.1 SDK)
npx expo run:android   # Android Studio with an emulator, or a USB device
# later, to restart only the JavaScript side:
npx expo start
```

See Expo's [development builds guide](https://docs.expo.dev/develop/development-builds/introduction/).
The app talks to the relay at `EXPO_PUBLIC_RELAY_URL` with the token in `EXPO_PUBLIC_RELAY_TOKEN`.
For routing and search during development, run the relay locally with Wrangler (see
`workers/relay`) or ask a maintainer for a development token. The map, camera layer and alerts
work without the relay.

Read `apps/mobile/AGENTS.md` before changing the app: Expo APIs change with every SDK, so check
the [versioned docs](https://docs.expo.dev/versions/v58.0.0/) rather than memory.

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Create a branch from `main`.
3. Write a failing test first where there is logic, then make it pass.
4. Keep UI strings in `apps/mobile/src/i18n/` (`en.ts`, and the per-area files `map.ts`, `nav.ts`
   and `routing.ts`). No inline string literals in components. Every English object has a
   Spanish one in `apps/mobile/src/i18n/es/`, typed to have exactly the same keys, so a string
   you add fails `npm run typecheck` until it is translated. Don't change the English wording
   to fit the Spanish; the app follows the phone's language (Settings → Language).
5. Run `npm run check`. Format with `npm run format` if the check complains. CI also exports the
   JS bundles on every pull request, and builds the Android debug app and the iOS simulator app
   on pushes to `main` (and on manual runs), so a native build problem shows up there.
6. Open a pull request and fill in the template.

### Code style

- TypeScript in strict mode. No `any` unless unavoidable, never `@ts-ignore`.
- Prettier (100 columns, single quotes, trailing commas) and ESLint, both run by `npm run check`.
- No `console.log` in shipped code.
- Other languages have their own formatter or linter, checked by the `other-languages` CI job
  (and the iOS job for Swift):
  - Python: [ruff](https://docs.astral.sh/ruff/) (`ruff format`, `ruff check`; config in `ruff.toml`).
  - Kotlin: [ktlint](https://pinterest.github.io/ktlint/) (config in `.editorconfig`). Fix with
    `ktlint --format`.
  - Swift: [swift-format](https://github.com/swiftlang/swift-format), shipped with Xcode (config in
    `.swift-format`). Fix with `xcrun swift-format format --in-place <file>`.
  - TOML: [taplo](https://taplo.tamasfe.dev/) (`npx taplo fmt`, `npx taplo lint`).
  - GitHub workflows: [actionlint](https://github.com/rhysd/actionlint), which also runs
    shellcheck on `run:` blocks. Install it and run `actionlint` if you edit a workflow.
- Accessibility: Dynamic Type and font scaling, VoiceOver and TalkBack labels, 44 pt touch
  targets, WCAG AA contrast, Reduce Motion respected.

### Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). release-please
reads them to choose the next version and write the changelog, so the type matters:

| Type                                                               | Use for                | Version effect while below 1.0 |
| ------------------------------------------------------------------ | ---------------------- | ------------------------------ |
| `feat:`                                                            | A user-visible feature | Minor: 0.1.0 → 0.2.0           |
| `fix:`, `perf:`                                                    | A bug fix, a speed-up  | Patch: 0.1.0 → 0.1.1           |
| `docs:`, `test:`, `refactor:`, `chore:`, `ci:`, `build:`, `style:` | Everything else        | None on its own                |

Add a scope when it helps: `feat(core): …`, `fix(relay): …`, `docs(store): …`. Mark breaking
changes with `!` (`feat!: …`) and a `BREAKING CHANGE:` footer. Pull requests are squash-merged,
so the **PR title** becomes the commit message and must follow the same format.

### Pull request checklist

The template repeats this:

- [ ] Conventional Commit PR title.
- [ ] `npm run check` passes.
- [ ] Tests for new logic.
- [ ] No new tracking, SDKs or network destinations, or a clear justification and an updated
      `docs/privacy-data-flows.md`.
- [ ] UI changes checked with large text, a screen reader, dark mode and a foldable or resizable
      emulator.
- [ ] Docs updated.

## Reporting bugs and security issues

- Bugs and ideas: [open an issue](https://github.com/untamed-jr/sightroute/issues/new/choose).
  Never post your home address or a screenshot that shows where you live.
- Security or privacy vulnerabilities: report privately as described in [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your code is released under the [Apache License 2.0](LICENSE), and that
camera data you add to OpenStreetMap is released under OpenStreetMap's terms (ODbL).

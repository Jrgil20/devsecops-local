# Real scenario fixtures — Arrow Maze Backend

Vendored local copies of a real pull request and its architecture diagram from
[`NRC25783-G4-ArrowMaze/arrowmaze-backend`](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend) (MIT License,
Copyright (c) 2026 NRC25783-G4-ArrowMaze). They power the `ESCENARIO REAL` UI preset so the demo stays
100 % offline at runtime; no request is made to GitHub.

## Contents

| File | Origin | SHA-256 |
|---|---|---|
| `arrowmaze-pr-22.diff` | PR [#22](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/pull/22), base `224880016d9426693bbc4d3abca55dbc30779f86` → head `8e11ee56a6cba0c0c7842e1038b62d09d61fbd60` (merged at `cd8787cb30fc4affd7e9aaa9d3461db73434e7c7`) | `51311d5d2b4057dbef8a65a1f66890e732ec89c757408274f88be4eea84d2673` |
| `arrowmaze-auth-architecture.mmd` | Mermaid translation of [`docs/diagram.puml`](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/blob/main/docs/diagram.puml) at commit `4f604b2440bbad664bf83333f6d8ee2fd559adf3` | — (derived) |
| `arrowmaze-auth-architecture.png` | PNG render of [`docs/diagram.svg`](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/blob/main/docs/diagram.svg) from the same commit | `7ad3377d7ca36c0ebc9b97637bc3f6989ed2fa6cacda2e4d52925668ddf375a2` |

Fetched on 2026-12-17. The PR diff is verbatim (`git diff base..head`). The PR is a real change to the
Auth module: local-development authentication bypass behind `LEVELS_SKIP_ROLE_CHECK=true`, disabled when
`NODE_ENV=production`, touching `Login`, `AuthMiddleware` and `RequireRoleMiddleware`. It contains the
placeholder `JWT_SECRET=cambia-esto-secreto-solo-dev` in `.env.local.example`; it is not a live credential.

## Diagram conversion

`docs/diagram.puml` is PlantUML and the local parser consumes Mermaid flowcharts, so the diagram was
translated preserving all 21 components and 29 directed relations (including the 5 `implements` links as
dotted edges). Mermaid `class` statements assign each component to its layer (`domain`, `application`,
`infrastructure`) so `validateLayering` can check the Clean Architecture dependency rule; `main` and
`presentation` classes document the remaining layers. The PNG was rendered from the repository SVG with:

```bash
convert -background white -density 72 docs/diagram.svg -strip -depth 8 \
  -define png:compression-level=9 arrowmaze-auth-architecture.png
```

## Reuse

The preset is defined in `packages/web/src/service/ReviewWorkspaceService.ts` (`getPresets`, id
`real-arrowmaze`). It combines the PR diff, the Mermaid diagram and the diagram PNG for the deterministic
layering check plus the VLM vision path.

# SPOTLIGHT — App Shell Architecture

## Overview
Base 9:16 portrait web application shell for **SPOTLIGHT** (`390 x 844` baseline, centered on desktop viewports, full-width and free of horizontal scrolling down to `360px` wide).

## Directory Map
- `src/screens/`: Five empty tab screens (`Home`, `Activities`, `Career`, `Social`, `Story`), each displaying its screen title.
- `src/components/`: Reusable shell primitives (`AppShell`, `TopHud`, `BottomTabBar`, `ScreenScaffold`).
- `src/shared/rules/`: Pure domain types, HUD formatting/clamping rules, tab navigation rules, and `node:test` unit tests.
- `src/data/`: Static mock HUD values (`AP 60/180`, `Cash 500`, `Stress 0`) and tab metadata.
- `server/`: Express + Vite Node.js server (`server/app.ts`, `server/index.ts`, bootstrapped by root `server.ts`).
- `docs/`: Architecture notes and shared design tokens.

## Shared Everyday Color Variables (`src/index.css`)
| Token | Value | Role |
| --- | --- | --- |
| `--color-pearl-white` | `#FAF8F5` | Primary screen canvas (trắng ngọc trai) |
| `--color-warm-cream` | `#F4ECE1` | HUD & tab bar structural surface (kem ấm) |
| `--color-blush-pink` | `#EBC7C9` | Soft blush accent & stress cue (hồng phấn) |
| `--color-beige` | `#E5DACB` | Subtle secondary surface & outer framing (be) |
| `--color-calm-sea` | `#8AB2C4` | Calm sea-blue active accent & AP gauge (xanh biển dịu) |

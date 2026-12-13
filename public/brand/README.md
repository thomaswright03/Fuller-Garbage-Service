# The Garbage Service — official logo ("Wheels Up")

- `logo.svg` — the official logo (static, 100×100 viewBox, rounded tile).
- `logo-animated.svg` — the official animated logo (self-contained; plays once, ~2.5s; static for reduced motion).
- `logo-512.png`, `logo-192.png` — rounded-tile PNGs.
- `logo-square-512.png` — full-bleed square (for app stores / iOS, which round corners themselves).
- In the app: `src/components/BrandLogo.tsx` (`<BrandLogo animate />`), styles under `.wu` in `src/app/globals.css`.
- Favicon: `src/app/icon.svg`; iOS home screen: `src/app/apple-icon.png`.
- Brand green: #15803d (gradient #22a052 → #15803d → #0f6b32), speed lines #bbf7d0.
- Explorations and the preview page live in `docs/brand/`.

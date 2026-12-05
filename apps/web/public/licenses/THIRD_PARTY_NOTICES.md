# React Bits component attribution

One Standart incorporates adapted React Bits components as part of this application.

- Upstream project and author: [React Bits — David Haz](https://github.com/DavidHDev/react-bits).
- License: **MIT + Commons Clause**, copyright (c) 2026 David Haz. The complete upstream text is preserved in [LICENSE.react-bits.md](./LICENSE.react-bits.md).
- Retrieved on 2026-12-05 from the official free TypeScript + CSS registry.
- Upstream license source: <https://raw.githubusercontent.com/DavidHDev/react-bits/main/LICENSE.md>.
- These files are application components, not a standalone component distribution.

## Sources and local adaptations

### Stepper

Source: <https://reactbits.dev/r/Stepper-TS-CSS.json> (Stepper.tsx and Stepper.css).

Retains the upstream controlled step model, labelled indicators, responsive measurement, moving selection indicator, and Web Animations transitions. Replaces Hugeicons with the existing lucide-react dependency; scopes CSS; omits Next.js-only use-client directives in the Vite app; uses Russian defaults; reduces animation distance and duration; fully disables transitions for reduced motion; and keeps only the active content pane so form controls are never duplicated during transitions. Form validation and submission are managed by NewReport, outside the generic Stepper.

### SpotlightCard

Source: <https://reactbits.dev/r/SpotlightCard-TS-CSS.json> (SpotlightCard.tsx and SpotlightCard.css).

Retains the upstream pointer position, gradient falloff, smoothing, focus handling, and animation lifecycle. Scopes CSS; defaults to a restrained blue light on a light surface; removes padding for application-owned card layout; disables ambient movement, flare, and proximity by default; and disables effects for touch input and reduced-motion users. The outer element remains a non-interactive div; callers supply their own semantic content or button.

## Retrieved source SHA-256

Hashes identify the source inputs, before local modifications.

- `Stepper.registry.json`: `08eed0e3905c9bf5738c183d37f5e5ec4868de4cc5f5a030a2b3981763148cb1`
- `SpotlightCard.registry.json`: `b4170cce661dadb74d5b0e3ddaf25e0b160ca8ea772be3aa14400f0ade01452f`
- `Stepper.tsx`: `d61797e7565611157ba912d9dda26d43937698f2fe2701d2271aa2380a00a2f0`
- `Stepper.css`: `417223c9c56157b27bae7d7214e3fb3a3c8da65e69c6935c6a199fc22b151436`
- `SpotlightCard.tsx`: `581d8859b8b780a61f3710b5d39b9e37a365742626cf30858a5fdbfbfb4d8807`
- `SpotlightCard.css`: `b646b7da4bb46f0a4d819d0af275804c49a845a5c2dc848700aaf9282db13a92`
- `LICENSE.md`: `4bdd1fa59a6b7d5954bc3b213dbc34e455c635a94bbcecf9293553797d0fad02`

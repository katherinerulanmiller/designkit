# DesignKit handoff for Darren

**Katie, Darren and Grace · Stanford CS193T Thinking with AI · December 1, 2026**

Open [the editable poster brief](Poster%20handoff.docx) for editable copy, the project pivot, the agent workflow, a one-minute demo and results with their limitations. The four PNGs in [figures](figures/) are ready to place. The [repository root](../) contains the complete public DesignKit release, including its saved sheets, tests, dependency lockfile, deployment configuration and Chrome clipper source.

## Links to share

- [Live app](https://designkit-sable.vercel.app/)
- [What DesignKit does](https://designkit-sable.vercel.app/how-it-works.html)
- [Saved Bootstrap sheet with its four reviewed notes](https://designkit-sable.vercel.app/?sheet=bootstrap#notes)
- [GOV.UK with its earlier font rejection](https://designkit-sable.vercel.app/?sheet=govuk#notes)
- [Download source and poster files together](https://github.com/katherinerulanmiller/designkit/archive/refs/heads/main.zip)
- [Project on GitHub](https://github.com/katherinerulanmiller/designkit)
- [Exact source for this handoff](https://github.com/katherinerulanmiller/designkit/tree/7feb20728413020de3d44d7fa2c89603bfa9c7a8)

## Suggested figure captions

1. [01-homepage.png](figures/01-homepage.png) — A designer can start with a public URL or explore a saved reference. AI notes are optional.
2. [02-bootstrap-sheet.png](figures/02-bootstrap-sheet.png) — DesignKit’s Bootstrap sheet exposes captured assets. Select a swatch or type sample in the live sheet to inspect the evidence.
3. [03-bootstrap-review.png](figures/03-bootstrap-review.png) — The saved Bootstrap run records four approvals covering logo color, heading type, navigation width and the main content column. This figure shows what the reviewer decided on that capture.
4. [04-example-board.png](figures/04-example-board.png) — An example board assembled for this handoff from Google and Bootstrap. The selections and note illustrate the workflow. They come from a demonstration browser session.

The images show DesignKit and the named websites. Credit the respective sites for their imagery and marks.

## Numbers Darren can check

- The four Bootstrap decisions in Figure 3 are in [public/gallery/bootstrap.json](../public/gallery/bootstrap.json). GOV.UK’s earlier rejection and its later CSS-based wording are in [public/gallery/govuk.json](../public/gallery/govuk.json).
- [review-study.json](review-study.json) contains the 11 proposals and all 22 AI grades from the five-site screenshot experiment. Its unit is one proposed change. The two grader labels per claim support the counts in the brief. No independent human grades were collected.
- [RISD](https://designkit-sable.vercel.app/?example=risd-vision) and [OpenStreetMap](https://designkit-sable.vercel.app/?example=openstreetmap-vision) open the saved results of reviewing narrower visual claims. The two records are under [public/examples/](../public/examples/).
- The current gallery has 11 saved website sheets. The public release passed 62 software checks with zero failures. Those checks cover application behavior, including capture, saved references and exports. Whether designers develop better taste through using DesignKit remains a question for a user study.

## Run the code

Unzip the GitHub download and open a terminal in the directory containing `package.json`. With a current Node.js 22.x and npm installed, run these commands in order.

```sh
npm ci
npx playwright install chromium
npm start
```

Open `http://localhost:3000`. You can also add `/?sheet=bootstrap#notes` to open the recorded review. For development checks, run `npm test`. To build the static gallery, run `npm run build:pages`. The hosted link is the quickest way to demo opt-in AI notes. For a private deployment, the optional Hopscotch integration needs its own server-side credentials. See [the project README](../README.md) for the project's setup details.

## Code map

| Question | Where to look |
| --- | --- |
| Where do desktop and mobile evidence come from? | `lib/website-scout.js`, `lib/hosted-browser.js` |
| What does the live service do with a submitted URL? | `api/scout/research.js` |
| What do the analysts and reviewer see? | `lib/website-analysis.js`, `lib/kit-schema.js` |
| How do screenshot comparisons work? | `lib/visual-comparison.js` |
| Where do the main page and saved-sheet interactions live? | `public/index.html`, `public/app.js`, `public/styles.css` |
| How do cutouts and personal boards work? | `public/pick-detail.js`, `public/draw-cutout.js`, `public/personal-board.js` |
| Where is the Figma writer? | `lib/figma-file.js`, `scripts/build-figma.mjs` |
| How do I find the tests? | `tests/integration/` and `tests/unit/` |

All paths in this table are relative to the repository root. Release commit `7feb20728413020de3d44d7fa2c89603bfa9c7a8`.

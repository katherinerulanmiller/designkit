# DesignKit handoff for Darren

**Katie, Darren and Grace · Stanford CS193T Thinking with AI · December 1, 2026**

Open [the editable poster brief](Poster%20handoff.docx) for the problem statement, our ethical choices, the agent workflow, and a one-minute demo. The four PNGs in [figures](figures/) are ready to place. The [repository root](../) contains the complete public DesignKit release, including its saved sheets, tests, dependency lockfile, deployment configuration and Chrome clipper source.

## Poster copy

### Problem statement

A designer saves a screenshot because something about a website works. A week later, it can be hard to remember what caught their eye. Was it the heading, the color of a button, or the way the menu changed on a phone? DesignKit lets designers save the specific detail, trace it back to its source, and write down why they chose it.

### Why we changed what the AI does

Our first prototype, Clubkit, generated social media posts. We worried that making it easier to fill a feed could add more content for people to scroll past. We wanted AI to help someone look more closely at work people had already made.

Cropping a detail can hide who made the original work. DesignKit keeps the source link beside each saved item and shows logos as they appeared on the site. AI notes are optional and point to evidence the designer can inspect. The designer chooses what to keep and writes the reason in their own words.

### How we checked the AI

We asked a simple question. When the AI describes a change between desktop and mobile, can you actually see it in the highlighted area? Across five websites, the AI proposed 11 changes. DesignKit’s reviewer approved eight and withheld three. Those counts tell us what the reviewer decided. They do not establish how often it was right.

On the Rhode Island School of Design site, the reviewer approved a note about Search and Menu, but the highlight showed only Search. We changed the reviewer to check each part of a note against its highlight. On the same screenshots, it kept the observation that the search icon moved down 32 pixels and dropped the unsupported mention of Menu.

Whether DesignKit helps people develop their own taste is still open. A next study could ask designers to revisit a saved screenshot and an annotated board item a week later and explain which detail they would borrow for a new design and why.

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

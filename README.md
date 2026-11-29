# DesignKit

[Open DesignKit](https://katherinerulanmiller.github.io/designkit/)

DesignKit turns a website into a visual reference for designers. A browser measures the colors, rendered type, original marks, layout and components. Each swatch, font sample and layout observation links to its source. The measured kit can be downloaded for Figma or exported as CSS.

The public GitHub Pages gallery contains real, dated brand sheets for Google, Python and The A11Y Project. Their recorded AI observations have already been checked against the cited measurements. Visitors can explore the evidence, download the kits, or sample the colors of their own desktop and mobile screenshots locally. Responsive screenshot review is an optional example under the gallery.

## Run the full scanner

For a new website, clone this repository and start the Node app. GitHub Pages serves the gallery. The full app runs Chromium and an Express server.

```sh
npm ci
npx playwright install chromium
npm start
```

Open http://localhost:3000, enter a public URL and choose **Extract**. A key is optional for extraction. The private server-side Hopscotch integration powers **Explain design**, **Ask this sheet** and **Compare**. Read the setup prompt with `npm run check:hopscotch` if you are configuring your own account. Keep credentials outside version control.

You can also run **Actions → Scan a website → Run workflow** in a writable copy of this repository. Enter a permitted public homepage. Download the resulting artifact for an offline HTML reference and a Figma kit. The workflow runs the real scanner without AI credentials. To run the same scan locally:

```sh
npm run scan:sheet -- https://www.python.org/
```

## How it works

Chromium requests each device’s page independently, beginning at the top of the page. The scanner checks robots rules, restricts public network destinations, and bounds resource sizes and execution time. Some sites serve different layouts by session or restrict automated extraction. Apple uses the screenshot input path.

For recorded explanations, identity and layout analysts propose claims from measured evidence. A separate reviewer validates the citations. The optional visual reviewer checks proposed desktop and mobile changes against original screenshots and the exact pixels inside their highlights.

## Test and build

```sh
npm test
npm run build:pages
```

The static site is written to `dist/`. It runs under a repository subpath without a backend. When opening a saved sheet, the public gallery makes no model calls. Screenshots supplied by visitors stay in their browser.

Katie, Darren and Grace · Stanford CS193T Thinking with AI. Original website imagery and marks belong to their respective owners.

# DesignKit

[Scan a website on DesignKit](https://designkit-sable.vercel.app/) · [GitHub Pages gallery](https://katherinerulanmiller.github.io/designkit/) · [Poster handoff](handoff/)

Paste a website link into DesignKit to see what gives the page its look. It opens the page at computer and phone sizes and collects the colors, fonts, and logos it can find. Turn on AI notes and one helper picks out colors and lettering, another looks at how the page is arranged, and a third checks their notes against the page. You get a sheet with pictures and design details you can save.

Click a swatch or type sample to see where it came from. You can download the screenshots, available marks, type samples, CSS, or an editable Figma file. On a saved or freshly scanned sheet, choose **Download Figma file** and drag the `.fig` file into Figma Drafts. The file includes a board per captured view, a reusable component library, local color variables, and embedded screenshot and mark images. Fonts are referenced by name and may need to be installed. The optional developer plugin still accepts the separate JSON download under **How to open**.

The [saved examples](https://designkit-sable.vercel.app/?sheet=bootstrap) open the Bootstrap, GOV.UK Design System and CSS Zen Garden scans directly. Each sheet includes its recorded reviewer decisions and downloadable assets. The GOV.UK sheet also links to its earlier font rejection. The gallery also includes Google, Python, The A11Y Project, Stanford University, AMD, NVIDIA, Smitten Kitchen and Major League Baseball. Their recorded AI observations have already been checked against the cited measurements. Visitors can explore the evidence, download the kits, or sample the colors of their own desktop and mobile screenshots locally. Responsive screenshot review is an optional example under the gallery.

## Save a personal board

Open a sheet and choose **Pick a detail**. Choose **Select block** to save a measured element, or **Draw cutout** to trace any shape with a mouse, finger, or pen. Lift to preview and save. You can also tap points and choose **Finish outline**. With the drawing area focused, arrow keys move the cursor, Space adds a point, and Enter finishes. **Full page** appears when a longer capture is available. Colors, fonts and marks also have individual Save buttons. **My board** keeps your selections in this browser with the source and device. Add a short note about what caught your eye, search your notes, or download a cutout as a transparent PNG.

To clip from an open website, download the Chrome clipper from **My board → Clip from a website**, unzip it and load the folder at `chrome://extensions` using **Load unpacked**. Click the extension on the source page, pick an element, and review the crop before saving. You can also download a clip file from the source tab and import it into a board. Captures and saves run locally without model calls.

## Run the full scanner

Visitors can paste a public URL into the Vercel app without signing in. The GitHub Pages URL field opens the same live scanner. Production uses a short-lived Vercel Sandbox with a clean Chromium snapshot for each scan. The browser loads permitted presentation scripts and assets, including the site’s static asset hosts, and waits for visible content before measuring. The Hopscotch credential stays in the calling function. Sites that block automation or depend on unsupported external services can still produce partial sheets. Each visitor’s scan returns to their browser and is not added to the public gallery.

For Stanford’s homepage, each scan measures the current page and captures both screen sizes. When the visible video requests the exact recorded publisher poster, the scanner renders those saved image bytes in the live layout and labels the still beside the preview. A different poster URL never matches.

The optional **Add AI design notes** checkbox appears only when the production project has a private HOPSCOTCH_API_KEY environment variable. It sends measured values to two analysts in parallel. One looks for a color used on two elements or a measured heading/body size difference, and can also select individual samples. The other looks for one layout detail, checking that a cross-view comparison refers to the same measured section. The reviewer checks each note against its own citations. The live scan reports each stage as it runs. Saved sheets keep AI notes collapsed until opened. Public examples already contain recorded, reviewed observations. Production is configured for fresh reviews. The private production variable DESIGNKIT_BROWSER_SNAPSHOT identifies the clean runtime image. A deployment without a snapshot uses the limited HTML/CSS renderer and labels the result.

For the interactive local app, clone this repository and start the Node server.

```sh
npm ci
npx playwright install chromium
npm start
```

Open http://localhost:3000, enter a public URL and choose **Extract**. A key is optional for extraction. The private server-side Hopscotch integration powers **Explain design**, **Ask this sheet** and **Compare**. Read the setup prompt with `npm run check:hopscotch` if you are configuring your own account. Keep credentials outside version control.

You can also run **Actions → Scan a website → Run workflow** in a writable copy of this repository. Enter a permitted public homepage. Download the resulting artifact for an offline HTML reference and an importable `website.fig` file. The workflow runs the real scanner without AI credentials. To run the same scan locally:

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

Spotify player and short links open the local screenshot color sampler. The result also links to Spotify’s official design guidelines. For other sites, DesignKit checks each captured viewport before measuring it. A blank viewport or a failed stylesheet with no remaining page styling is excluded from the sheet and AI notes. A successfully captured second view can still be used.

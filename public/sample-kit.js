// SAMPLE DATA for a fictional club. It exists only to preview the display template.
// It is NOT an API result. Stage 2 asks the API to return an object with this same shape.
//
// Shape (the "contract" between the API and the template):
//   meta       { source: 'sample' | 'api', ... }
//   identity   { name, descriptor, concept, whyItFits }
//   palette    { balanceNote, colors: [{ role, name, hex, usage, why }] }
//              roles: 'dominant' (60%), 'secondary' (30%), 'accent' (10%), 'neutral' (text/paper)
//   typography { heading: { family, why }, body: { family, why }, hierarchy: [{ level, size, usage }] }
//   motifs     [{ name, shape, inspiredBy, usage }]
//              shape is one of: circle, arch, wave, stripes, dots, grid, triangle, zigzag
//   guidelines [{ category, rule }]   categories: contrast, typography, spacing, layout, imagery, motifs
//   avoid      [string]

export const SAMPLE_KIT = {
  meta: {
    source: 'sample',
    label: 'Sample kit for a fictional club (Foothill Seed Library)',
  },
  identity: {
    name: 'Foothill Seed Library',
    descriptor: 'Fictional student club that shares seeds and gardening know-how',
    concept:
      'Everything looks like it came out of a seed packet drawer: sturdy kraft paper, a dark leafy green, and one loud tomato-stake red used like a stamp.',
    whyItFits:
      'The club shares seeds, so the identity borrows from seed packets (arched windows, row-planting stripes, scattered seed dots) instead of generic leaf icons that any garden brand could use.',
  },
  palette: {
    balanceNote:
      'Dark green carries the feed (about 60%), kraft fills supporting areas (about 30%), and red appears only on one element per post (about 10%). Treat these as a starting point, not a law.',
    colors: [
      {
        role: 'dominant',
        name: 'Compost Green',
        hex: '#1F3D2B',
        usage: 'Backgrounds, big headlines, the profile grid base.',
        why: 'Deep and earthy, like soil and leaf shade. It makes kraft and chalk pop.',
      },
      {
        role: 'secondary',
        name: 'Packet Kraft',
        hex: '#D9C5A0',
        usage: 'Alternate post backgrounds, photo frames, quiet panels.',
        why: 'Echoes the paper of seed packets and gives the feed a calm second tone.',
      },
      {
        role: 'accent',
        name: 'Tomato Stake Red',
        hex: '#E4472C',
        usage: 'One highlight per post: a stamp, a date badge, a button shape.',
        why: 'Garden labels and stakes are often painted bright so you can spot them in the beds.',
      },
      {
        role: 'neutral',
        name: 'Chalk',
        hex: '#F7F4EC',
        usage: 'Text on dark backgrounds and light post backgrounds.',
        why: 'A soft white that reads cleanly on green without glaring.',
      },
    ],
  },
  typography: {
    heading: {
      family: 'Young Serif',
      why: 'A sturdy, friendly serif with the feel of printed seed packet labels.',
    },
    body: {
      family: 'Work Sans',
      why: 'Plain and legible at small sizes, so instructions and captions stay easy to read.',
    },
    hierarchy: [
      { level: 'Headline', size: '72 to 96 px on a 1080 px wide post', usage: 'One per post, 6 words or fewer when possible.' },
      { level: 'Subhead', size: '40 px', usage: 'One supporting line under the headline.' },
      { level: 'Body', size: '30 px minimum', usage: 'Short details only. Put the rest in the caption.' },
      { level: 'Caption text', size: '24 px minimum', usage: 'Credits and small print.' },
    ],
  },
  motifs: [
    {
      name: 'Packet window',
      shape: 'arch',
      inspiredBy: 'The arched window on a seed packet (sample reference)',
      usage: 'Frame photos and key words inside an arch shape.',
    },
    {
      name: 'Planting rows',
      shape: 'stripes',
      inspiredBy: 'Rows in a garden bed (sample reference)',
      usage: 'Section dividers and edge borders on posts.',
    },
    {
      name: 'Scattered seeds',
      shape: 'dots',
      inspiredBy: 'Seeds spread by hand (sample reference)',
      usage: 'Light texture in one corner of a post. Never behind text.',
    },
  ],
  guidelines: [
    { category: 'contrast', rule: 'Use Chalk on Compost Green for most text. Use Compost Green on Packet Kraft. Keep red for shapes and large type.' },
    { category: 'typography', rule: 'One headline per post in the heading font. Everything else in the body font.' },
    { category: 'spacing', rule: 'Keep a margin of at least 80 px on all sides of a 1080 px post, and use the same margin on every post.' },
    { category: 'layout', rule: 'Reuse three layouts (announcement, spotlight, key point) and rotate their backgrounds across green, kraft and chalk.' },
    { category: 'imagery', rule: 'Use real photos of the club\'s own seeds, beds and members whenever possible.' },
    { category: 'motifs', rule: 'Use at most one motif per post, in one corner or one edge.' },
  ],
  // SAMPLE post templates (normally designed by the Art Director agent).
  posts: [
    { name: 'Seed swap announcement', contentType: 'Events', purpose: 'Tell people when and where the next swap is.', layout: 'type-poster', background: 'dominant', text: 'neutral', accent: 'badge', motif: 'Packet window', motifPlacement: 'corner', motifScale: 'large', photo: 'none', photoNeeded: 'none', eyebrow: '[Date]', headline: '[Event name]', subline: '[Place and time]', points: [], headlineSize: 'xl', why: 'Big type on Compost Green with the packet-window arch in the corner. The red badge is the one accent.' },
    { name: 'Member spotlight', contentType: 'Member spotlights', purpose: 'Introduce one member.', layout: 'photo-top', background: 'secondary', text: 'dominant', accent: 'underline', motif: 'none', motifPlacement: 'none', motifScale: 'small', photo: 'arch', photoNeeded: 'The member with their favorite seed packet', eyebrow: 'Member spotlight', headline: '[Member’s first name]', subline: '[What they grow, in their words]', points: [], headlineSize: 'l', why: 'The arched photo frame echoes the packet window. Kraft background keeps it calm.' },
    { name: 'Growing tip', contentType: 'Educational content', purpose: 'Share one practical tip.', layout: 'list', background: 'neutral', text: 'dominant', accent: 'none', motif: 'Planting rows', motifPlacement: 'edge', motifScale: 'medium', photo: 'none', photoNeeded: 'none', eyebrow: 'Growing tip', headline: '[Tip title]', subline: '', points: ['[First step]', '[Second step]', '[Third step]'], headlineSize: 'm', why: 'Planting-row stripes along the top. Numbered steps in red circles are easy to scan.' },
    { name: 'Garden day', contentType: 'Behind-the-scenes', purpose: 'Show the club at work.', layout: 'photo-full', background: 'dominant', text: 'neutral', accent: 'none', motif: 'none', motifPlacement: 'none', motifScale: 'small', photo: 'full-bleed', photoNeeded: 'Members sorting seeds at the library table', eyebrow: 'Behind the scenes', headline: '[What happened]', subline: '[One real detail]', points: [], headlineSize: 'l', why: 'A full photo with a green fade keeps text readable on any picture.' },
  ],
  avoid: [
    'Stock clip-art leaves and sprouts',
    'Red text on green at small sizes',
    'More than one accent-colored element per post',
  ],
};

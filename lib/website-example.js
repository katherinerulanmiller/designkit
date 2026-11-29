import { WEBSITE_EXAMPLES } from '../public/website-examples.js';
import { scoutWebsite } from './website-scout.js';

export async function scoutExample(index) {
  const [title, type, paper, ink, accent, font, layout] = WEBSITE_EXAMPLES[index];
  const origin = 'https://clubkit-fixture.example';
  const showArt = layout === 'split';
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title.replace('&', '&amp;')}</title>
<link rel="icon" href="/mark.svg">
<style>
*{box-sizing:border-box} body{margin:0;background:${paper};color:${ink};font-family:Arial,sans-serif}
header,main,footer{max-width:1120px;margin:auto;padding:clamp(18px,5vw,46px)}
header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid ${ink}}
header img{width:40px;height:40px;vertical-align:middle;margin-right:10px} nav a{color:${accent};margin-left:14px}
.hero{display:${showArt ? 'grid' : 'block'};grid-template-columns:1.18fr 1fr;gap:24px;align-items:center;text-align:${layout === 'center' ? 'center' : 'left'};padding:48px 0}
h1,h2{font-family:'${font}',serif;line-height:1.04;margin:.2em 0}
h1{font-size:clamp(3rem,8vw,6rem)} h2{font-size:clamp(1.8rem,5vw,3rem)}
p{line-height:1.5}.eyebrow{color:${accent};text-transform:uppercase;letter-spacing:.14em;font-size:.78rem}
button{font:inherit;background:${ink};color:${paper};border:0;border-radius:4px;padding:12px 18px}
.art{aspect-ratio:1;background:${accent};border-radius:${index % 2 ? '50%' : '6px'};display:grid;place-items:center;color:${paper};font-size:clamp(4rem,12vw,8rem)}
.entries{display:grid;grid-template-columns:repeat(${layout === 'cards' ? '3' : '2'},minmax(0,1fr));gap:14px}
article{border:1px solid ${accent};padding:16px} footer{border-top:1px solid ${ink}}
@media(max-width:600px){.hero,.entries{grid-template-columns:1fr}.hero{padding:24px 0}header{align-items:start;gap:12px}}
</style>
<header><b><img src="/mark.svg" alt="Example site mark">${title}</b><nav><a href="#work">Explore</a></nav></header>
<main><section class="hero"><div><p class="eyebrow">${type}</p><h1>${title}</h1><p>A fictional website for comparing visual patterns across screen sizes.</p><button type="button">Explore the collection</button></div>${showArt ? '<div class="art" aria-hidden="true">◒</div>' : ''}</section>
<section id="work"><h2>Selected work</h2><div class="entries"><article><h3>First feature</h3><p>Sample editorial copy for the reference sheet.</p></article><article><h3>Second feature</h3><p>Sample editorial copy for the reference sheet.</p></article>${layout === 'cards' ? '<article><h3>Third feature</h3><p>Sample editorial copy for the reference sheet.</p></article>' : ''}</div></section></main>
<footer>Fictional Clubkit example</footer></html>`;
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="8" fill="${ink}"/><circle cx="24" cy="24" r="${10 + index % 5}" fill="${paper}"/><path d="M24 10v28" stroke="${accent}" stroke-width="4"/></svg>`;
  const fetchResource = async (url) => {
    const entry = url.origin === origin && ({
      '/': ['text/html', html],
      '/mark.svg': ['image/svg+xml', icon],
      '/robots.txt': ['text/plain', 'User-agent: *\nDisallow:'],
    })[url.pathname];
    return entry ? { status: 200, headers: { 'content-type': entry[0] }, body: Buffer.from(entry[1]) } :
      { status: 404, headers: {}, body: Buffer.alloc(0) };
  };
  return { ...await scoutWebsite(origin, { fetchResource }), example: title };
}

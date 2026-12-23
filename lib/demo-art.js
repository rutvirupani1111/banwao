// Pictures for the demo shop, drawn as small SVGs so the demo needs no photo uploads.
// They are stored like any other file and served with a sandboxing Content-Security-Policy.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SERIF = "Georgia, 'Times New Roman', serif";
const DEVA = "'Noto Sans Devanagari', 'Nirmala UI', 'Kohinoor Devanagari', 'Mangal', sans-serif";

function flower(x, y, r, petal, core, turn = 0) {
  let p = '';
  for (let i = 0; i < 5; i++) {
    p += `<ellipse cx="0" cy="${-r}" rx="${r * 0.55}" ry="${r}" transform="rotate(${turn + i * 72})"/>`;
  }
  return `<g transform="translate(${x} ${y})" fill="${petal}">${p}<circle r="${r * 0.45}" fill="${core}"/></g>`;
}

function flakes(seed, x0, y0, w, h, n, color) {
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + rnd() * w;
    const y = y0 + rnd() * h;
    const r = 2 + rnd() * 5;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${r.toFixed(1)}" height="${(r * 0.7).toFixed(1)}" transform="rotate(${(rnd() * 90).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }
  return `<g fill="${color}" opacity=".9">${out}</g>`;
}

function plate({ from, to, rim, words, font = SERIF, size = 64, ink = '#ffffff', caption = '' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
<rect width="800" height="600" fill="#f4ece2"/><rect y="470" width="800" height="130" fill="#dcc7b0"/>
<rect x="140" y="132" width="540" height="330" rx="34" fill="#3b2a1e" opacity=".16"/>
<rect x="126" y="116" width="540" height="330" rx="34" fill="url(#g)"/>
<rect x="126" y="116" width="540" height="330" rx="34" fill="none" stroke="${rim}" stroke-width="9"/>
${flakes(7, 150, 140, 490, 70, 26, rim)}${flakes(19, 150, 380, 490, 50, 18, rim)}
${flower(196, 186, 20, '#f3b7c3', '#e9a23b', 10)}${flower(236, 222, 13, '#ffffff', '#e9a23b', 40)}${flower(600, 384, 19, '#f3b7c3', '#e9a23b', 25)}${flower(560, 404, 12, '#ffffff', '#e9a23b', 5)}
<text x="396" y="${290 + size * 0.32}" text-anchor="middle" font-family="${font}" font-size="${size}" font-weight="700" fill="${ink}">${esc(words)}</text>
${caption ? `<text x="772" y="582" text-anchor="end" font-family="Arial, sans-serif" font-size="20" fill="#5b4e45">${esc(caption)}</text>` : ''}
</svg>`;
}

function keychain({ letter, flake, caption = '' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
<rect width="800" height="600" fill="#efe6f3"/><rect y="480" width="800" height="120" fill="#d9cbe0"/>
<circle cx="400" cy="92" r="46" fill="none" stroke="#9a9aa3" stroke-width="12"/>
<path d="M400 138v40" stroke="#9a9aa3" stroke-width="10" stroke-linecap="round"/>
<rect x="290" y="176" width="220" height="250" rx="44" fill="#3b2a1e" opacity=".14" transform="translate(10 12)"/>
<rect x="290" y="176" width="220" height="250" rx="44" fill="#fdf7ff" stroke="#c9b7d6" stroke-width="6"/>
${flakes(31, 306, 192, 188, 220, 34, flake)}
<text x="400" y="358" text-anchor="middle" font-family="${SERIF}" font-size="150" font-weight="700" fill="#6b3f84">${esc(letter)}</text>
${caption ? `<text x="772" y="582" text-anchor="end" font-family="Arial, sans-serif" font-size="20" fill="#5b4e45">${esc(caption)}</text>` : ''}
</svg>`;
}

function frame({ words }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
<rect width="800" height="600" fill="#f1ebe1"/><rect y="490" width="800" height="110" fill="#d7c2a8"/>
<rect x="216" y="70" width="380" height="440" rx="18" fill="#3b2a1e" opacity=".15" transform="translate(10 12)"/>
<rect x="216" y="70" width="380" height="440" rx="18" fill="#fffdf8" stroke="#e2d6c6" stroke-width="6"/>
<rect x="256" y="112" width="300" height="260" rx="10" fill="#f6c87e"/>
<circle cx="470" cy="186" r="38" fill="#fff1c9"/>
<path d="M256 330 Q330 260 400 316 T556 300 V372 H256Z" fill="#7aa67f"/>
<circle cx="360" cy="262" r="22" fill="#5b3b2c"/><path d="M330 372 q30 -84 60 0z" fill="#5b3b2c"/>
<circle cx="424" cy="256" r="22" fill="#5b3b2c"/><path d="M394 372 q30 -90 60 0z" fill="#8c4a3c"/>
${flower(262, 118, 18, '#f3b7c3', '#e9a23b', 15)}${flower(548, 366, 18, '#ffffff', '#e9a23b', 30)}${flower(520, 384, 11, '#f3b7c3', '#e9a23b')}
<text x="406" y="440" text-anchor="middle" font-family="${SERIF}" font-size="30" fill="#5b3b2c">${esc(words)}</text>
</svg>`;
}

function photo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
<rect width="800" height="600" fill="#f2b880"/><circle cx="560" cy="200" r="90" fill="#fde3b3"/>
<path d="M0 420 Q200 330 400 400 T800 380 V600 H0Z" fill="#6f9a72"/>
<circle cx="350" cy="300" r="46" fill="#4a2f24"/><path d="M290 600 q60 -230 120 0z" fill="#4a2f24"/>
<circle cx="460" cy="290" r="46" fill="#4a2f24"/><path d="M400 600 q60 -240 120 0z" fill="#9b4d3c"/>
</svg>`;
}

export function demoArt() {
  return {
    plate: plate({ from: '#1f7a8c', to: '#a9dcd5', rim: '#c9a24a', words: 'Your Name' }),
    frame: frame({ words: 'Asha & Vikram' }),
    keychain: keychain({ letter: 'K', flake: '#c9a24a' }),
    photo: photo(),
    previewDsouza: plate({ from: '#16536e', to: '#7cc3d6', rim: '#d8dde3', words: "The D'Souzas", size: 60, caption: 'Design preview 1' }),
    previewKeyA: keychain({ letter: 'A', flake: '#c9a24a', caption: 'Design preview 1' }),
    previewPatel: plate({ from: '#c2577a', to: '#f6c6d4', rim: '#c9a24a', words: 'पटेल परिवार', font: DEVA, size: 66, caption: 'Design preview 1' }),
  };
}

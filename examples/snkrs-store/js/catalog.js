export const CATEGORIES = [
  { id: 'all', label: 'Todos' },
  { id: 'jordan-1-high', label: 'Jordan 1 High' },
  { id: 'jordan-1-mid', label: 'Jordan 1 Mid' },
  { id: 'jordan-1-low', label: 'Jordan 1 Low' },
  { id: 'dunk-sb', label: 'Dunk SB' },
  { id: 'jordan-4', label: 'Jordan 4' },
];

export const SNKRS_CATALOG = [
  {
    id: 'aj1-high-chicago',
    name: 'Air Jordan 1 Retro High OG',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-high',
    silhouetteLabel: 'Jordan 1 High',
    colorway: 'Chicago Lost & Found',
    priceEur: 380,
    sizesEu: [39, 40, 41, 42, 43, 44, 45],
    badge: 'Archive Drop',
    sku: 'DZ5485-612',
    year: 2022,
    featuredRank: 1,
    description:
      'Reinterpretación del clásico de 1985 en piel envejecida, cuello craquelado negro y mediasuela Sail con estética de archivo.',
    palette: {
      upper: '#F7F3EA',
      overlay: '#B82924',
      swoosh: '#191918',
      midsole: '#EAE2CE',
      outsole: '#B82924',
      accent: '#191918',
      laces: '#191918',
    },
  },
  {
    id: 'aj1-high-mocha',
    name: 'Air Jordan 1 Retro High OG',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-high',
    silhouetteLabel: 'Jordan 1 High',
    colorway: 'Dark Mocha',
    priceEur: 420,
    sizesEu: [38.5, 40, 41, 42, 42.5, 44, 45],
    badge: 'Grail',
    sku: '555088-105',
    year: 2020,
    featuredRank: 3,
    description:
      'Bloqueo de color tipo Black Toe con talón en ante Dark Mocha y paneles de piel Sail de grano fino.',
    palette: {
      upper: '#F4F1EA',
      overlay: '#1C1B1A',
      heel: '#5B4334',
      swoosh: '#1C1B1A',
      midsole: '#F1ECE1',
      outsole: '#1C1B1A',
      accent: '#5B4334',
      laces: '#1C1B1A',
    },
  },
  {
    id: 'aj1-mid-bred-toe',
    name: 'Air Jordan 1 Mid',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-mid',
    silhouetteLabel: 'Jordan 1 Mid',
    colorway: 'Bred Toe',
    priceEur: 155,
    sizesEu: [38, 39, 40, 41, 42, 43, 44, 45, 46],
    badge: 'En Stock',
    sku: '554724-079',
    year: 2023,
    featuredRank: 6,
    description:
      'Silueta Mid versátil con puntera roja Fire Red, guardabarros negro y laterales blancos para uso diario sin perder ADN Jordan.',
    palette: {
      upper: '#F6F5F1',
      overlay: '#181817',
      heel: '#C42824',
      swoosh: '#181817',
      midsole: '#F6F5F1',
      outsole: '#C42824',
      accent: '#C42824',
      laces: '#181817',
    },
  },
  {
    id: 'aj1-mid-smoke-grey',
    name: 'Air Jordan 1 Mid',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-mid',
    silhouetteLabel: 'Jordan 1 Mid',
    colorway: 'Light Smoke Grey',
    priceEur: 165,
    sizesEu: [38.5, 40, 41, 42, 43, 44, 45],
    badge: 'Best Seller',
    sku: '554724-092',
    year: 2023,
    featuredRank: 7,
    description:
      'Combinación limpia en gris neutro, piel blanca lisa y Swoosh negro contrastado con pespunte minimalista.',
    palette: {
      upper: '#F6F6F4',
      overlay: '#9B9EA3',
      heel: '#9B9EA3',
      swoosh: '#19191A',
      midsole: '#F6F6F4',
      outsole: '#262729',
      accent: '#19191A',
      laces: '#F6F6F4',
    },
  },
  {
    id: 'aj1-low-reverse-mocha',
    name: 'Air Jordan 1 Low OG SP',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-low',
    silhouetteLabel: 'Jordan 1 Low',
    colorway: 'Reverse Mocha',
    priceEur: 1150,
    sizesEu: [40, 41, 42, 43, 44],
    badge: 'Edición Limitada',
    sku: 'DM7866-162',
    year: 2022,
    featuredRank: 2,
    description:
      'Corte bajo OG con base en nobuck marrón topo, superposiciones blanco roto y Swoosh invertido sobredimensionado en tono crema.',
    reverseSwoosh: true,
    palette: {
      upper: '#6E5A4B',
      overlay: '#F2EEE6',
      heel: '#F2EEE6',
      swoosh: '#E7DEC9',
      midsole: '#E7DEC9',
      outsole: '#6E5A4B',
      accent: '#B82924',
      laces: '#E7DEC9',
    },
  },
  {
    id: 'aj1-low-unc',
    name: 'Air Jordan 1 Low OG',
    brand: 'Jordan Brand',
    silhouette: 'jordan-1-low',
    silhouetteLabel: 'Jordan 1 Low',
    colorway: 'Dark Powder Blue UNC',
    priceEur: 210,
    sizesEu: [39, 40, 41, 42, 43, 44, 45],
    badge: 'OG Cut',
    sku: 'CZ0790-104',
    year: 2022,
    featuredRank: 8,
    description:
      'Homenaje universitario en azul Powder Blue en el talón, puntera negra clásica y lengüeta de nailon con etiqueta Nike Air.',
    palette: {
      upper: '#F7F6F2',
      overlay: '#191A1C',
      heel: '#4A8EC7',
      swoosh: '#191A1C',
      midsole: '#F7F6F2',
      outsole: '#4A8EC7',
      accent: '#4A8EC7',
      laces: '#191A1C',
    },
  },
  {
    id: 'dunk-sb-jarritos',
    name: 'Nike SB Dunk Low Pro',
    brand: 'Nike SB',
    silhouette: 'dunk-sb',
    silhouetteLabel: 'Dunk SB',
    colorway: 'Jarritos Phantom',
    priceEur: 490,
    sizesEu: [40, 41, 42, 42.5, 43, 44],
    badge: 'Collab SB',
    sku: 'FD0860-001',
    year: 2023,
    featuredRank: 4,
    description:
      'Paneles de lona de cáñamo desgastable sobre piel Phantom, Swoosh verde Malachite y detalles naranja inspirados en las botellas clásicas.',
    palette: {
      upper: '#F3EFE6',
      overlay: '#CBB89D',
      heel: '#CBB89D',
      swoosh: '#267A4D',
      midsole: '#F3EFE6',
      outsole: '#E06D2B',
      accent: '#E06D2B',
      laces: '#F3EFE6',
    },
  },
  {
    id: 'dunk-sb-born-raised',
    name: 'Nike SB Dunk Low Pro',
    brand: 'Nike SB',
    silhouette: 'dunk-sb',
    silhouetteLabel: 'Dunk SB',
    colorway: 'Born x Raised One Block',
    priceEur: 560,
    sizesEu: [40, 41, 42, 43, 44, 45],
    badge: 'Collab SB',
    sku: 'FN7819-400',
    year: 2023,
    featuredRank: 9,
    description:
      'Nobuck azul Dodger de alta densidad, piel blanca perforada en puntera, Swoosh iridiscente perlado y lengüeta acolchada SB.',
    palette: {
      upper: '#F5F6F8',
      overlay: '#255CA8',
      heel: '#255CA8',
      swoosh: '#D9DDE4',
      midsole: '#F5F6F8',
      outsole: '#255CA8',
      accent: '#D17EA1',
      laces: '#F5F6F8',
    },
  },
  {
    id: 'aj4-bred-reimagined',
    name: 'Air Jordan 4 Retro',
    brand: 'Jordan Brand',
    silhouette: 'jordan-4',
    silhouetteLabel: 'Jordan 4',
    colorway: 'Bred Reimagined',
    priceEur: 285,
    sizesEu: [39, 40, 41, 42, 43, 44, 45, 46],
    badge: 'Icono 89',
    sku: 'FV5029-006',
    year: 2024,
    featuredRank: 5,
    description:
      'El colorway Bred de 1989 renovado en piel plena negra, rejilla lateral clásica, alas en gris cemento y unidad Air visible.',
    palette: {
      upper: '#1B1B1D',
      overlay: '#262629',
      heel: '#8D9197',
      swoosh: '#8D9197',
      midsole: '#F3F2EE',
      outsole: '#B92924',
      accent: '#B92924',
      laces: '#1B1B1D',
    },
  },
  {
    id: 'aj4-sb-pine-green',
    name: 'Air Jordan 4 Retro SP',
    brand: 'Jordan Brand × Nike SB',
    silhouette: 'jordan-4',
    silhouetteLabel: 'Jordan 4',
    colorway: 'Nike SB Pine Green',
    priceEur: 440,
    sizesEu: [40, 41, 42, 43, 44, 45],
    badge: 'SB Crossover',
    sku: 'DR5415-103',
    year: 2023,
    featuredRank: 10,
    description:
      'Geometría ajustada para skate con puntera en ante gris neutro, piel blanca Sail, acentos Pine Green y suela de goma Gum.',
    palette: {
      upper: '#F4F1E8',
      overlay: '#D5D2CA',
      heel: '#1F6A44',
      swoosh: '#1F6A44',
      midsole: '#F4F1E8',
      outsole: '#B27C47',
      accent: '#1F6A44',
      laces: '#F4F1E8',
    },
  },
];

export function formatEur(amount) {
  const num = Number(amount) || 0;
  return `${new Intl.NumberFormat('es-ES', {
    maximumFractionDigits: 0,
  }).format(num)} €`;
}

export function renderSneakerSvg(product) {
  const p = {
    upper: '#F4F1EA',
    overlay: '#191918',
    heel: null,
    swoosh: '#191918',
    midsole: '#EFECE4',
    outsole: '#191918',
    accent: '#B82924',
    laces: '#191918',
    ...(product?.palette || {}),
  };
  const heelColor = p.heel || p.overlay;
  const silhouette = product?.silhouette || 'jordan-1-high';
  const title = `${product?.name || 'Sneaker'} ${product?.colorway || ''}`.trim();

  if (silhouette === 'jordan-4') {
    return `
      <svg class="sneaker-svg" viewBox="0 0 360 220" role="img" aria-label="${escapeAttr(title)}" xmlns="http://www.w3.org/2000/svg">
        <ellipse cx="182" cy="190" rx="132" ry="12" fill="rgba(21,21,19,0.10)"/>
        <!-- Outsole -->
        <path d="M46 174 C46 181 58 184 96 184 L288 184 C314 184 324 176 322 169 L46 174 Z" fill="${p.outsole}" stroke="#151513" stroke-width="2"/>
        <!-- Midsole -->
        <path d="M44 156 L316 153 C325 153 328 164 322 171 L52 174 C44 174 42 164 44 156 Z" fill="${p.midsole}" stroke="#151513" stroke-width="2"/>
        <!-- Midsole color block + Air Unit -->
        <path d="M52 157 L146 156 L138 172 L52 173 Z" fill="${p.accent}" stroke="#151513" stroke-width="1.6"/>
        <rect x="74" y="161" width="38" height="8" rx="4" fill="#F7F5F0" stroke="#151513" stroke-width="1.5"/>
        <line x1="88" y1="161" x2="88" y2="169" stroke="#151513" stroke-width="1.3"/>
        <line x1="99" y1="161" x2="99" y2="169" stroke="#151513" stroke-width="1.3"/>
        <!-- Main Upper -->
        <path d="M56 156 L58 84 L92 66 L136 86 L186 68 L244 114 L306 128 C320 132 324 144 318 154 L56 156 Z" fill="${p.upper}" stroke="#151513" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Toe Mudguard -->
        <path d="M226 154 L244 126 L308 130 C320 133 324 144 318 154 Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
        <!-- Heel Tab -->
        <path d="M56 84 L48 64 C47 59 54 55 62 58 L82 68 L74 90 Z" fill="${heelColor}" stroke="#151513" stroke-width="2"/>
        <!-- Iconic AJ4 Side Netting -->
        <path d="M138 112 L198 104 L214 134 L142 138 Z" fill="#EFECE5" stroke="#151513" stroke-width="1.8"/>
        <path d="M148 111 L158 137 M162 109 L172 136 M176 107 L186 135 M190 105 L200 134 M140 122 L205 116 M142 130 L210 125" stroke="#151513" stroke-width="1.1" opacity="0.55"/>
        <!-- AJ4 Wing + Waffle Eyestay -->
        <path d="M108 148 L156 104 L172 106 L136 148 Z" fill="${heelColor}" stroke="#151513" stroke-width="2"/>
        <rect x="166" y="88" width="16" height="16" rx="2" fill="${p.accent}" stroke="#151513" stroke-width="1.8"/>
        <rect x="216" y="114" width="15" height="14" rx="2" fill="${p.accent}" stroke="#151513" stroke-width="1.8"/>
        <!-- Laces -->
        <path d="M180 76 L204 86 M192 86 L216 96 M205 97 L228 106" stroke="${p.laces}" stroke-width="3.5" stroke-linecap="round"/>
      </svg>
    `;
  }

  if (silhouette === 'dunk-sb') {
    return `
      <svg class="sneaker-svg" viewBox="0 0 360 220" role="img" aria-label="${escapeAttr(title)}" xmlns="http://www.w3.org/2000/svg">
        <ellipse cx="182" cy="190" rx="132" ry="12" fill="rgba(21,21,19,0.10)"/>
        <!-- Outsole -->
        <path d="M48 175 L314 172 C320 172 322 180 312 182 L56 184 C48 184 46 179 48 175 Z" fill="${p.outsole}" stroke="#151513" stroke-width="2"/>
        <!-- Midsole -->
        <path d="M46 158 L318 156 C324 156 324 170 316 173 L50 176 C44 176 43 164 46 158 Z" fill="${p.midsole}" stroke="#151513" stroke-width="2"/>
        <!-- Chunky SB Tongue -->
        <path d="M142 98 C154 68 184 64 202 82 L222 108 L156 116 Z" fill="${p.upper}" stroke="#151513" stroke-width="2.2"/>
        <rect x="168" y="75" width="22" height="10" rx="3" fill="${p.accent}" stroke="#151513" stroke-width="1.4"/>
        <!-- Upper Base -->
        <path d="M54 158 L62 104 C84 96 110 108 138 110 L198 92 L246 124 L306 132 C320 135 324 147 318 156 L54 158 Z" fill="${p.upper}" stroke="#151513" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Heel Overlay -->
        <path d="M54 158 L62 104 L106 106 L124 158 Z" fill="${heelColor}" stroke="#151513" stroke-width="2"/>
        <!-- Toe Overlay -->
        <path d="M234 156 L246 124 L306 132 C320 135 324 147 318 156 Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
        <!-- Eyestay -->
        <path d="M170 100 L204 88 L250 124 L232 132 Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
        <!-- SB Swoosh -->
        <path d="M108 134 C146 146 206 138 242 114 C216 146 158 156 114 146 C100 143 96 136 108 134 Z" fill="${p.swoosh}" stroke="#151513" stroke-width="1.8"/>
        <!-- Fat SB Oval Laces -->
        <path d="M188 92 L212 96 M198 102 L222 106 M210 112 L232 116" stroke="${p.laces}" stroke-width="4.4" stroke-linecap="round"/>
      </svg>
    `;
  }

  // Air Jordan 1 family: high, mid, low
  const collarY = silhouette === 'jordan-1-high' ? 46 : silhouette === 'jordan-1-mid' ? 66 : 98;
  const ankleDipY = silhouette === 'jordan-1-high' ? 76 : silhouette === 'jordan-1-mid' ? 88 : 108;
  const reverseSwoosh = Boolean(product?.reverseSwoosh);

  const swooshPath = reverseSwoosh
    ? `<path d="M254 128 C212 148 154 144 124 118 C148 150 202 158 248 144 C262 140 264 130 254 128 Z" fill="${p.swoosh}" stroke="#151513" stroke-width="1.8"/>`
    : `<path d="M104 132 C144 144 202 136 238 112 C214 144 156 154 112 145 C98 142 94 135 104 132 Z" fill="${p.swoosh}" stroke="#151513" stroke-width="1.8"/>`;

  const wingsBadge =
    silhouette !== 'jordan-1-low'
      ? `<circle cx="94" cy="${collarY + 26}" r="9" fill="none" stroke="${p.accent}" stroke-width="1.6" opacity="0.85"/>
         <path d="M84 ${collarY + 26} L104 ${collarY + 26}" stroke="${p.accent}" stroke-width="1.4" opacity="0.85"/>`
      : '';

  return `
    <svg class="sneaker-svg" viewBox="0 0 360 220" role="img" aria-label="${escapeAttr(title)}" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="182" cy="190" rx="132" ry="12" fill="rgba(21,21,19,0.10)"/>
      <!-- Outsole -->
      <path d="M48 175 L316 173 C321 173 322 181 312 183 L54 184 C47 184 46 179 48 175 Z" fill="${p.outsole}" stroke="#151513" stroke-width="2"/>
      <!-- Midsole -->
      <path d="M46 159 L318 157 C324 157 324 170 316 173 L50 175 C44 175 43 165 46 159 Z" fill="${p.midsole}" stroke="#151513" stroke-width="2"/>
      <!-- Upper Body -->
      <path d="M56 159 L64 ${collarY} L124 ${collarY - 4} L152 ${ankleDipY} L196 ${ankleDipY + 12} L248 124 L308 133 C321 136 324 148 318 157 L56 159 Z" fill="${p.upper}" stroke="#151513" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Ankle Collar Flap -->
      <path d="M64 ${collarY} L124 ${collarY - 4} L138 ${ankleDipY + 8} L62 ${ankleDipY + 14} Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
      <!-- Heel Counter -->
      <path d="M56 159 L60 116 L108 118 L124 159 Z" fill="${heelColor}" stroke="#151513" stroke-width="2"/>
      <!-- Toe Overlay -->
      <path d="M236 157 L248 124 L308 133 C321 136 324 148 318 157 Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
      <!-- Eyestay -->
      <path d="M136 ${ankleDipY} L162 ${ankleDipY - 4} L248 124 L232 132 Z" fill="${p.overlay}" stroke="#151513" stroke-width="2"/>
      <!-- Swoosh -->
      ${swooshPath}
      <!-- Wings hint for High/Mid -->
      ${wingsBadge}
      <!-- Laces -->
      <path d="M160 ${ankleDipY + 6} L184 ${ankleDipY + 11} M176 ${ankleDipY + 18} L200 ${ankleDipY + 23} M194 ${ankleDipY + 30} L218 ${ankleDipY + 34}" stroke="${p.laces}" stroke-width="3.2" stroke-linecap="round"/>
    </svg>
  `;
}

function escapeAttr(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

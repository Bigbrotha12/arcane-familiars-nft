const LOGO_TEXT = 'Arcane Familiars';

export function logoMarkup(prefix = 'af'): string {
  const outerLayers = (cls: string, extra = '') => `
    <text class="logo-text ${cls}" ${extra}>
      <textPath href="#${prefix}-logo-arc" startOffset="50%" text-anchor="middle">${LOGO_TEXT}</textPath>
    </text>`;
  return `
  <svg class="title-logo" viewBox="0 0 660 232" role="img" aria-label="Arcane Familiars">
    <defs>
      <linearGradient id="${prefix}-logo-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#FFFDF6"/>
        <stop offset="0.42" stop-color="#FFF1BC"/>
        <stop offset="1" stop-color="#FFC23E"/>
      </linearGradient>
      <linearGradient id="${prefix}-logo-spark" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#FFF8F0"/>
        <stop offset="1" stop-color="#F472B6"/>
      </linearGradient>
      <path id="${prefix}-logo-arc" d="M 26 150 Q 330 50 634 150" fill="none"/>
      <filter id="${prefix}-logo-shadow" x="-10%" y="-20%" width="120%" height="150%">
        <feDropShadow dx="0" dy="9" stdDeviation="7" flood-color="#1E1B4B" flood-opacity="0.34"/>
      </filter>
    </defs>
    <g filter="url(#${prefix}-logo-shadow)">
      ${outerLayers('logo-outer', 'fill="#1E1B4B" stroke="#1E1B4B" stroke-width="28"')}
      ${outerLayers('logo-cream', 'fill="#FFF8F0" stroke="#FFF8F0" stroke-width="18"')}
      <text class="logo-text logo-fill" fill="url(#${prefix}-logo-fill)" stroke="#1E1B4B" stroke-width="5">
        <textPath href="#${prefix}-logo-arc" startOffset="50%" text-anchor="middle">${LOGO_TEXT}</textPath>
      </text>
      <g class="logo-gems"></g>
    </g>
    <g class="logo-sparkles" fill="none" stroke="#1E1B4B" stroke-width="2.6" stroke-linejoin="round">
      <path d="M46 50c.7 6.6 3.2 9.1 9.8 9.8-6.6.7-9.1 3.2-9.8 9.8-.7-6.6-3.2-9.1-9.8-9.8 6.6-.7 9.1-3.2 9.8-9.8z" fill="#FBBF24"/>
      <path d="M616 60c.5 4.8 2.4 6.7 7.2 7.2-4.8.5-6.7 2.4-7.2 7.2-.5-4.8-2.4-6.7-7.2-7.2 4.8-.5 6.7-2.4 7.2-7.2z" fill="#2DD4BF"/>
    </g>
  </svg>`;
}

export function placeLogoGems(logo: HTMLElement): void {
  const group = logo.querySelector('.logo-gems');
  const text = logo.querySelector('.logo-fill') as SVGTextElement | null;
  if (!group || !text) return;
  const holders = Array.from(group.children) as SVGGElement[];
  const indices = [10, 12];
  const colors = ['#F472B6', '#2DD4BF'];
  indices.forEach((idx, n) => {
    let g = holders[n];
    if (!g) {
      const ns = 'http://www.w3.org/2000/svg';
      g = document.createElementNS(ns, 'g');
      g.innerHTML = `
        <path d="M0 -11 L7 -4 L0 11 L-7 -4 Z" fill="${colors[n]}" stroke="#1E1B4B" stroke-width="3" stroke-linejoin="round"/>
        <path d="M0 -11 L7 -4 L0 -1 L-7 -4 Z" fill="#FFF8F0" opacity=".88"/>
        <path d="M0 -1 L7 -4 L0 11 Z" fill="#1E1B4B" opacity=".22"/>`;
      group.appendChild(g);
    }
    try {
      const ext = text.getExtentOfChar(idx);
      const x = ext.x + ext.width * 0.5;
      const y = ext.y + ext.height * 0.168;
      g.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(1.14)`);
    } catch {
      g.setAttribute('transform', n === 0 ? 'translate(455 52) scale(1.14)' : 'translate(505 58) scale(1.14)');
    }
  });
}

/** Pinguinul cu căciulă de Moș Crăciun din design, desenat în SVG. */
export default function Penguin({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 360 420" role="img" aria-label="Pinguin cu căciulă de Moș Crăciun, pe patine">
      {/* urme pe gheață */}
      <g fill="none" stroke="#fff" strokeLinecap="round">
        <path d="M18 352 C 90 372, 170 378, 250 360" strokeWidth="5" opacity=".9" />
        <path d="M30 368 C 100 384, 170 388, 230 376" strokeWidth="3" opacity=".5" />
      </g>
      <ellipse cx="190" cy="378" rx="80" ry="9" fill="#000" opacity=".14" />

      {/* aripi */}
      <path d="M92 196 L8 150 L104 262 Z" fill="#1b2433" stroke="#11161f" strokeWidth="3" strokeLinejoin="round" />
      <path d="M262 196 L346 120 L252 262 Z" fill="#1b2433" stroke="#11161f" strokeWidth="3" strokeLinejoin="round" />

      {/* picior din spate + patină ridicată */}
      <path d="M222 318 L282 300" stroke="#f59e0b" strokeWidth="13" strokeLinecap="round" />
      <g transform="rotate(-22 300 300)">
        <rect x="270" y="280" width="62" height="34" rx="10" fill="#ffe94d" stroke="#c9a400" strokeWidth="3" />
        <path d="M284 292 h30 M284 301 h22" stroke="#c9a400" strokeWidth="3" strokeLinecap="round" />
        <path d="M268 330 h78 q8 0 8 -8" fill="none" stroke="#e8edf5" strokeWidth="4" strokeLinecap="round" />
        <path d="M284 314 v16 M318 314 v16" stroke="#e8edf5" strokeWidth="3" />
      </g>

      {/* corp */}
      <ellipse cx="177" cy="236" rx="96" ry="118" fill="#1b2433" stroke="#11161f" strokeWidth="4" />
      <ellipse cx="177" cy="262" rx="64" ry="88" fill="#fff" />
      {/* fața */}
      <path d="M118 168 C 118 130, 158 120, 177 140 C 196 120, 236 130, 236 168 C 236 196, 206 208, 177 204 C 148 208, 118 196, 118 168 Z" fill="#fff" />

      {/* sprâncene încruntate */}
      <path d="M137 150 L163 158" stroke="#1b2433" strokeWidth="8" strokeLinecap="round" />
      <path d="M217 150 L191 158" stroke="#1b2433" strokeWidth="8" strokeLinecap="round" />
      {/* ochi */}
      <circle cx="155" cy="174" r="11" fill="#1b2433" />
      <circle cx="199" cy="174" r="11" fill="#1b2433" />
      <circle cx="158" cy="170" r="3.5" fill="#fff" />
      <circle cx="202" cy="170" r="3.5" fill="#fff" />
      {/* obraji */}
      <ellipse cx="133" cy="190" rx="10" ry="6" fill="#ff9fb0" opacity=".85" />
      <ellipse cx="221" cy="190" rx="10" ry="6" fill="#ff9fb0" opacity=".85" />
      {/* cioc */}
      <path d="M163 184 L191 184 L177 204 Z" fill="#f59e0b" stroke="#d97706" strokeWidth="2" strokeLinejoin="round" />

      {/* picior din față + patină */}
      <path d="M172 346 v20" stroke="#f59e0b" strokeWidth="12" strokeLinecap="round" />
      <rect x="140" y="350" width="70" height="34" rx="10" fill="#ffe94d" stroke="#c9a400" strokeWidth="3" />
      <path d="M154 362 h40 M154 371 h30" stroke="#c9a400" strokeWidth="3" strokeLinecap="round" />
      <path d="M134 398 h96 q9 0 9 -9" fill="none" stroke="#e8edf5" strokeWidth="4" strokeLinecap="round" />
      <path d="M156 384 v14 M194 384 v14" stroke="#e8edf5" strokeWidth="3" />

      {/* căciula */}
      <path d="M116 112 C 112 52, 176 22, 226 40 C 250 48, 258 66, 252 98 L 248 112 Z" fill="#ef3b3b" stroke="#8f1010" strokeWidth="4" strokeLinejoin="round" />
      <path d="M140 52 C 112 40, 86 52, 78 74" fill="none" stroke="#ef3b3b" strokeWidth="26" strokeLinecap="round" />
      <path d="M140 52 C 112 40, 86 52, 78 74" fill="none" stroke="#8f1010" strokeWidth="2" opacity=".25" />
      <circle cx="74" cy="82" r="18" fill="#fff" stroke="#8f1010" strokeWidth="3" />
      <rect x="102" y="102" width="160" height="30" rx="15" fill="#fff" stroke="#8f1010" strokeWidth="4" />
    </svg>
  );
}

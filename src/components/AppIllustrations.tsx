import React from 'react';

export const SchoolEmblem: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <path
      d="M32 4L54 12V30C54 44.5 44.4 55.3 32 60C19.6 55.3 10 44.5 10 30V12L32 4Z"
      fill="#0D47A1"
      stroke="#FACC15"
      strokeWidth="3"
    />
    <path
      d="M32 9L49 15.2V30C49 41.6 41.4 50.4 32 54.4C22.6 50.4 15 41.6 15 30V15.2L32 9Z"
      fill="#1565C0"
    />
    <path
      d="M21 26C25 24 29 24.5 32 27C35 24.5 39 24 43 26V40C39 38.2 35 38.6 32 40.8C29 38.6 25 38.2 21 40V26Z"
      fill="#FFFFFF"
    />
    <path d="M32 27V40.8" stroke="#0D47A1" strokeWidth="2" />
    <path d="M32 14L34.2 18.6L39.2 19.3L35.6 22.8L36.5 27.8L32 25.4L27.5 27.8L28.4 22.8L24.8 19.3L29.8 18.6L32 14Z" fill="#FACC15" />
  </svg>
);

export const HeroTeachersIllustration: React.FC<{ className?: string }> = ({ className = 'w-56 h-36' }) => (
  <svg viewBox="0 0 260 170" className={className} fill="none" aria-hidden="true">
    {/* Male teacher */}
    <circle cx="82" cy="46" r="22" fill="#F3C6A5" />
    <path d="M60 44C60 28 72 20 84 20C96 20 104 28 104 42C97 34 70 33 60 44Z" fill="#1E293B" />
    <rect x="69" y="42" width="10" height="7" rx="2" stroke="#1E293B" strokeWidth="2" fill="#FFFFFF" fillOpacity="0.4" />
    <rect x="85" y="42" width="10" height="7" rx="2" stroke="#1E293B" strokeWidth="2" fill="#FFFFFF" fillOpacity="0.4" />
    <line x1="79" y1="45" x2="85" y2="45" stroke="#1E293B" strokeWidth="2" />
    <path d="M76 56C79 59 85 59 88 56" stroke="#9A5B3E" strokeWidth="2" strokeLinecap="round" />
    <path d="M46 168V106C46 88 60 76 82 76C104 76 118 88 118 106V168H46Z" fill="#B5946B" />
    <path d="M74 76L82 96L90 76" fill="#FFFFFF" />
    <path d="M80 86L82 126L84 86" fill="#1E293B" />
    {/* Thumbs up hand */}
    <rect x="38" y="106" width="16" height="18" rx="6" fill="#F3C6A5" />
    <rect x="44" y="94" width="6" height="14" rx="3" fill="#F3C6A5" />

    {/* Female teacher with hijab */}
    <path d="M138 58C138 30 154 20 172 20C190 20 206 32 206 60V98H138V58Z" fill="#C4A57B" />
    <circle cx="172" cy="52" r="20" fill="#F6CFB2" />
    <path d="M166 60C169 63 175 63 178 60" stroke="#9A5B3E" strokeWidth="2" strokeLinecap="round" />
    <circle cx="164" cy="50" r="2" fill="#1E293B" />
    <circle cx="180" cy="50" r="2" fill="#1E293B" />
    <path d="M134 168V108C134 90 150 80 172 80C194 80 210 90 210 108V168H134Z" fill="#B5946B" />
    <path d="M148 84C156 108 188 108 196 84" fill="#C4A57B" />
    {/* Folder */}
    <rect x="160" y="114" width="42" height="50" rx="4" fill="#334155" />
    <rect x="166" y="122" width="20" height="4" rx="2" fill="#94A3B8" />
  </svg>
);

export const SchoolBuildingIllustration: React.FC<{ className?: string }> = ({ className = 'w-60 h-40' }) => (
  <svg viewBox="0 0 260 170" className={className} fill="none" aria-hidden="true">
    {/* Sky arc accent */}
    <path d="M40 165C40 85 100 20 180 10H260V165H40Z" fill="#2563EB" fillOpacity="0.16" />
    <path d="M70 165C70 102 120 48 195 36H260V165H70Z" fill="#0284C7" fillOpacity="0.18" />
    {/* Building base */}
    <rect x="30" y="76" width="200" height="82" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2" />
    {/* Roof */}
    <path d="M22 76L44 48H216L238 76H22Z" fill="#B91C1C" />
    <path d="M96 66L130 40L164 66H96Z" fill="#DC2626" />
    <rect x="102" y="66" width="56" height="92" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
    {/* Windows */}
    {[44, 66, 174, 196].map((x) => (
      <g key={x}>
        <rect x={x} y="90" width="16" height="22" rx="2" fill="#38BDF8" fillOpacity="0.45" stroke="#64748B" strokeWidth="1.2" />
        <rect x={x} y="122" width="16" height="22" rx="2" fill="#38BDF8" fillOpacity="0.45" stroke="#64748B" strokeWidth="1.2" />
      </g>
    ))}
    {/* School entrance & sign */}
    <rect x="116" y="122" width="28" height="36" rx="2" fill="#1E3A8A" />
    <rect x="108" y="84" width="44" height="20" rx="2" fill="#EFF6FF" stroke="#93C5FD" />
    <text x="130" y="97" textAnchor="middle" fill="#1E3A8A" fontSize="7" fontWeight="bold" fontFamily="sans-serif">
      SEKOLAH
    </text>
    {/* Trees */}
    <circle cx="24" cy="136" r="18" fill="#16A34A" />
    <circle cx="238" cy="132" r="20" fill="#15803D" />
    <rect x="10" y="156" width="240" height="8" rx="4" fill="#22C55E" />
  </svg>
);

export const BooksAndPencilsIllustration: React.FC<{ className?: string }> = ({ className = 'w-32 h-32' }) => (
  <svg viewBox="0 0 140 140" className={className} fill="none" aria-hidden="true">
    {/* Book stack */}
    <rect x="18" y="106" width="88" height="18" rx="4" fill="#F59E0B" />
    <rect x="24" y="110" width="74" height="10" rx="2" fill="#FEF3C7" />
    <rect x="24" y="88" width="82" height="18" rx="4" fill="#10B981" />
    <rect x="30" y="92" width="68" height="10" rx="2" fill="#D1FAE5" />
    <rect x="20" y="70" width="84" height="18" rx="4" fill="#EF4444" />
    <rect x="26" y="74" width="70" height="10" rx="2" fill="#FEE2E2" />
    {/* Pencils in blue cup */}
    <g transform="rotate(-12 62 42)">
      <rect x="46" y="14" width="7" height="38" rx="2" fill="#F97316" />
      <polygon points="46,14 53,14 49.5,6" fill="#FDE68A" />
    </g>
    <g transform="rotate(6 68 40)">
      <rect x="64" y="10" width="7" height="42" rx="2" fill="#22C55E" />
      <polygon points="64,10 71,10 67.5,2" fill="#FDE68A" />
    </g>
    <g transform="rotate(16 78 44)">
      <rect x="76" y="16" width="7" height="36" rx="2" fill="#EAB308" />
      <polygon points="76,16 83,16 79.5,8" fill="#FDE68A" />
    </g>
    <rect x="44" y="34" width="40" height="38" rx="6" fill="#2563EB" />
    <ellipse cx="64" cy="34" rx="20" ry="5" fill="#1D4ED8" />
    <circle cx="84" cy="54" r="6" fill="#1D4ED8" stroke="#2563EB" strokeWidth="3" />
  </svg>
);

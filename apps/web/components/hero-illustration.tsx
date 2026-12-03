/**
 * Home page illustration: two people pairing at laptops, the logo's speech
 * bubbles between them, a shared code card, and a feedback chip. Neutral
 * shapes use theme classes (see `.hero-art` in styles.css) so the drawing
 * follows light and dark mode; brand colors match the logo.
 */
export default function HeroIllustration() {
  return <svg className="hero-art" viewBox="0 0 560 460" role="img"
    aria-label="Two people practicing a coding interview together" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="hero-blue" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0EA5E9" /><stop offset="100%" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="hero-green" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#10B981" /><stop offset="100%" stopColor="#0D9488" />
      </linearGradient>
      <linearGradient id="hero-glow" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0EA5E9" stopOpacity=".18" /><stop offset="100%" stopColor="#10B981" stopOpacity=".16" />
      </linearGradient>
      <clipPath id="hero-weave"><rect x="35" y="0" width="30" height="32" /></clipPath>
      <filter id="hero-shadow" x="-20%" y="-20%" width="140%" height="160%">
        <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#0f1b2d" floodOpacity=".14" />
      </filter>
    </defs>

    {/* Soft backdrop */}
    <ellipse cx="280" cy="250" rx="262" ry="196" fill="url(#hero-glow)" />
    <g className="hero-sparkles">
      <path d="M78 214v14M71 221h14" stroke="#0EA5E9" />
      <path d="M494 196v12M488 202h12" stroke="#10B981" />
      <path d="M268 40v10M263 45h10" stroke="#10B981" />
      <circle cx="510" cy="300" r="4" fill="#0EA5E9" opacity=".5" />
      <circle cx="52" cy="330" r="3" fill="#10B981" opacity=".6" />
    </g>

    {/* Left person: blue */}
    <path d="M98 374C98 304 124 264 170 264s72 40 72 110Z" fill="url(#hero-blue)" />
    <rect x="160" y="238" width="20" height="30" rx="9" fill="#F1C7A3" />
    <circle cx="170" cy="216" r="34" fill="#F1C7A3" />
    <path d="M136 214c-3-30 16-42 35-42 22 0 37 14 35 40-9-13-22-18-35-16-15 2-27 8-35 18Z" fill="#2B2F3A" className="art-hair" />
    <circle cx="158" cy="222" r="3.2" fill="#25364F" />
    <circle cx="182" cy="222" r="3.2" fill="#25364F" />
    <path d="M160 234q10 8 20 0" stroke="#25364F" strokeWidth="3" strokeLinecap="round" fill="none" />

    {/* Right person: green */}
    <path d="M318 374c0-70 26-110 72-110s72 40 72 110Z" fill="url(#hero-green)" />
    <rect x="380" y="238" width="20" height="30" rx="9" fill="#B97A56" />
    <circle cx="390" cy="216" r="34" fill="#B97A56" />
    <circle cx="390" cy="174" r="15" fill="#1F2937" className="art-hair" />
    <path d="M356 216c-2-28 15-40 34-40s36 12 34 40c-8-12-20-17-34-17s-26 5-34 17Z" fill="#1F2937" className="art-hair" />
    <circle cx="378" cy="222" r="3.2" fill="#25364F" />
    <circle cx="402" cy="222" r="3.2" fill="#25364F" />
    <path d="M380 234q10 8 20 0" stroke="#25364F" strokeWidth="3" strokeLinecap="round" fill="none" />

    {/* Desk and laptops */}
    <ellipse cx="280" cy="400" rx="236" ry="12" className="art-shadow" />
    <rect x="34" y="372" width="492" height="16" rx="8" className="art-desk" />
    <rect x="112" y="296" width="116" height="78" rx="10" className="art-laptop" />
    <circle cx="170" cy="335" r="9" fill="url(#hero-blue)" />
    <rect x="332" y="296" width="116" height="78" rx="10" className="art-laptop" />
    <circle cx="390" cy="335" r="9" fill="url(#hero-green)" />

    {/* The logo's two speech bubbles, between the pair */}
    <g transform="translate(236 100) scale(1.12)" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M34 15C20.2 15 9 25.1 9 37.5c0 5.9 2.5 11.3 6.6 15.3L12 63l11.4-4.7c3.3 1.1 6.9 1.7 10.6 1.7 13.8 0 25-10.1 25-22.5S47.8 15 34 15Z" className="art-bubble" stroke="url(#hero-blue)" strokeWidth="6.5" />
      <path d="M66 15c13.8 0 25 10.1 25 22.5 0 5.9-2.5 11.3-6.6 15.3L88 63l-11.4-4.7c-3.3 1.1-6.9 1.7-10.6 1.7-13.8 0-25-10.1-25-22.5S52.2 15 66 15Z" className="art-bubble" stroke="url(#hero-green)" strokeWidth="6.5" />
      <path d="M34 15c13.8 0 25 10.1 25 22.5" stroke="url(#hero-blue)" strokeWidth="6.5" clipPath="url(#hero-weave)" />
      <path d="M29.5 31l-8 6.5 8 6.5M70.5 31l8 6.5-8 6.5" className="art-ink" strokeWidth="4.5" />
    </g>

    {/* Shared code card */}
    <g className="hero-float-a" filter="url(#hero-shadow)">
      <rect x="28" y="38" width="204" height="110" rx="14" className="art-card" />
      <circle cx="46" cy="56" r="4" fill="#F87171" />
      <circle cx="60" cy="56" r="4" fill="#FBBF24" />
      <circle cx="74" cy="56" r="4" fill="#34D399" />
      <rect x="44" y="76" width="112" height="8" rx="4" fill="#0EA5E9" opacity=".85" />
      <rect x="58" y="94" width="72" height="8" rx="4" fill="#10B981" opacity=".85" />
      <rect x="58" y="112" width="96" height="8" rx="4" className="art-line" />
      <rect x="44" y="130" width="54" height="8" rx="4" className="art-line" />
      <path d="M162 108v18" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="162" y="88" width="46" height="18" rx="5" fill="#10B981" />
      <text x="185" y="101" textAnchor="middle" className="art-tag">Riley</text>
    </g>

    {/* Feedback chip */}
    <g className="hero-float-b" filter="url(#hero-shadow)">
      <rect x="318" y="62" width="214" height="48" rx="24" className="art-card" />
      <circle cx="344" cy="86" r="14" fill="url(#hero-green)" />
      <path d="M337 86l5 5 9-10" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <text x="368" y="91" className="art-chip">Clear approach!</text>
    </g>
  </svg>
}

import Link from 'next/link'

/** The PairPrep mark: two overlapping speech bubbles holding code brackets. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return <svg className="logo-mark" viewBox="4 10 92 58" width={size * 92 / 58} height={size} aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="pp-pair" x1="8" y1="12" x2="58" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0EA5E9" /><stop offset="100%" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="pp-prep" x1="42" y1="12" x2="94" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#10B981" /><stop offset="100%" stopColor="#0D9488" />
      </linearGradient>
      <clipPath id="pp-weave"><rect x="35" y="0" width="30" height="32" /></clipPath>
    </defs>
    <path d="M 34 15 C 20.193 15 9 25.074 9 37.5 C 9 43.39 11.515 48.75 15.63 52.76 L 12 63 L 23.36 58.31 C 26.64 59.41 30.23 60 34 60 C 47.807 60 59 49.926 59 37.5 C 59 25.074 47.807 15 34 15 Z" stroke="url(#pp-pair)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M 66 15 C 79.807 15 91 25.074 91 37.5 C 91 43.39 88.485 48.75 84.37 52.76 L 88 63 L 76.64 58.31 C 73.36 59.41 69.77 60 66 60 C 52.193 60 41 49.926 41 37.5 C 41 25.074 52.193 15 66 15 Z" stroke="url(#pp-prep)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M 34 15 C 47.807 15 59 25.074 59 37.5" stroke="url(#pp-pair)" strokeWidth="6.5" strokeLinecap="round" clipPath="url(#pp-weave)" />
    <path d="M 29.5 31 L 21.5 37.5 L 29.5 44" className="logo-ink-stroke" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M 70.5 31 L 78.5 37.5 L 70.5 44" className="logo-ink-stroke" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export default function Brand() {
  return <Link href="/" className="brand" aria-label="PairPrep home">
    <LogoMark />
    <span className="brand-word"><span className="brand-pair">Pair</span><span className="brand-prep">Prep</span></span>
  </Link>
}

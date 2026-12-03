// Small inline icons. They inherit the text color and are hidden from
// assistive technology; every control that uses one also has a text label.
type IconProps = { size?: number }
const base = (size = 18) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
})

export const SunIcon = ({ size }: IconProps) => <svg {...base(size)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>
export const MoonIcon = ({ size }: IconProps) => <svg {...base(size)}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg>
export const PlusIcon = ({ size }: IconProps) => <svg {...base(size)}><path d="M12 5v14M5 12h14" /></svg>
export const SidebarIcon = ({ size }: IconProps) => <svg {...base(size)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
export const UserIcon = ({ size }: IconProps) => <svg {...base(size)}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
export const ClockIcon = ({ size }: IconProps) => <svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
export const LogOutIcon = ({ size }: IconProps) => <svg {...base(size)}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
export const CopyIcon = ({ size }: IconProps) => <svg {...base(size)}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
export const CheckIcon = ({ size }: IconProps) => <svg {...base(size)}><path d="M20 6 9 17l-5-5" /></svg>
export const ChevronIcon = ({ size, direction = 'left' }: IconProps & { direction?: 'left' | 'right' }) =>
  <svg {...base(size)}><path d={direction === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} /></svg>
export const SearchIcon = ({ size }: IconProps) => <svg {...base(size)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
export const LinkIcon = ({ size }: IconProps) => <svg {...base(size)}><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1" /></svg>

type P = { size?: number; color?: string }

const base = (size: number, color: string, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9}
    strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)

export const IGrid = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>)
export const ILift = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M5 21V3M19 21V3" /><path d="M5 12h4M19 12h-4" /><rect x="8" y="9" width="8" height="4" rx="1" /><path d="M3 21h18" /></>)
export const IBell = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>)
export const ICpu = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="5" y="5" width="14" height="14" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" /></>)
export const IZap = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M13 2 3 14h9l-1 8 10-12h-9z" />)
export const IClock = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>)
export const IRupee = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10" /></>)
export const IGauge = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></>)
export const IActivity = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M22 12h-4l-3 9L9 3l-3 9H2" />)
export const IWrench = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z" />)
export const ISpark = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><path d="m6 6 2 2M16 16l2 2M6 18l2-2M16 8l2-2" /></>)
export const IShield = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" /><path d="M12 8v4M12 16h.01" /></>)
export const IAlert = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4M12 17h.01" /></>)
export const IInfo = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" /></>)
export const IWifi = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" /></>)
export const IBack = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="m15 18-6-6 6-6" />)
export const IDroplet = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />)
export const ICode = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />)
export const ITicket = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z" /><path d="M13 5v2M13 17v2M13 11v2" /></>)

export const IUsers = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>)
export const IPhone = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />)
export const IMsg = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />)
export const IMail = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>)
export const IQr = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h3v3M20 20h.01" /></>)
export const ICalendar = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>)
export const IPlus = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M12 5v14M5 12h14" />)
export const IHome = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M10 21v-6h4v6" /></>)
export const IFile = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></>)
export const IImage = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></>)
export const IUpload = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5M12 3v12" /></>)
export const ICamera = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></>)
export const ICheck = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M20 6 9 17l-5-5" />)
export const ICheckCircle = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="9.5" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></>)
export const IClipboard = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="5" y="4" width="14" height="18" rx="2" /><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9 12l2 2 4-4M9 18h6" /></>)
export const ITablet = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M18 12h.01" /></>)
export const IPaperclip = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />)
export const IX = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <path d="M18 6 6 18M6 6l12 12" />)

/** Line icon per equipment category (replaces emoji in the register and the shop-floor screens). */
export function CatIcon({ id, size = 18, color = 'currentColor' }: { id?: string | null; size?: number; color?: string }) {
  switch (id) {
    case 'lift-2p': return <ILift size={size} color={color} />
    case 'lift-4p': return base(size, color, <><path d="M4 21V5M20 21V5M8 21V9M16 21V9" /><path d="M2 13h20" /><path d="M3 21h18" /></>)
    case 'lift-sc': return base(size, color, <><path d="M3 7h18M3 21h18M5 7l14 14M19 7 5 21" /></>)
    case 'comp': return base(size, color, <><rect x="2" y="10" width="15" height="9" rx="4.5" /><circle cx="19" cy="6" r="3" /><path d="M19 6l1.2-1.2M19 9v1M6 19v2M13 19v2" /></>)
    case 'gas': return base(size, color, <><rect x="3" y="4" width="13" height="12" rx="2" /><path d="M6 8h7M6 12h4M16 10h3a2 2 0 0 1 2 2v8M9 16v4" /></>)
    case 'align': return base(size, color, <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" /><path d="M12 1v5M12 18v5M1 12h5M18 12h5" /></>)
    case 'balance': return base(size, color, <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /><rect x="10.5" y="3" width="3" height="3" rx="0.5" /></>)
    case 'tyre': return base(size, color, <><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="5" /><path d="M12 2.5v4.5M12 17v4.5M2.5 12H7M17 12h4.5" /></>)
    case 'n2': return base(size, color, <><rect x="7" y="6" width="10" height="16" rx="4" /><path d="M10 6V3h4v3M10 3H8M12 12v4" /></>)
    case 'acm': return base(size, color, <path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9" />)
    case 'batt': return base(size, color, <><rect x="2" y="7" width="18" height="12" rx="2" /><path d="M22 11v4M6 7V5h3v2M13 7V5h3v2M6 13h3M13 13h4M15 11v4" /></>)
    case 'wrench': return <IWrench size={size} color={color} />
    case 'oil': return base(size, color, <><path d="M3 10h12l4-3h2v3l-4 3v6H5a2 2 0 0 1-2-2z" /><path d="M7 10V7h4v3M21 15c0 1.2-.8 2-1.5 2s-1.5-.8-1.5-2 1.5-3 1.5-3 1.5 1.8 1.5 3" /></>)
    case 'booth': return base(size, color, <><path d="M4 21V9l8-6 8 6v12" /><path d="M8 21v-8h8v8" /></>)
    case 'mixer': return base(size, color, <><path d="M5 8h14l-1.5 13h-11z" /><path d="M5 8l2-5h10l2 5M12 3v13" /></>)
    case 'dg': return base(size, color, <><rect x="2" y="7" width="20" height="13" rx="2" /><path d="m13 10-3 4h4l-3 4M6 7V4h4v3" /></>)
    case 'ups': return base(size, color, <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="m13 6-3 4h4l-3 4M9 18h6" /></>)
    case 'hvac': return base(size, color, <><rect x="2" y="4" width="20" height="9" rx="2" /><path d="M6 9h12M7 17c0 1.5-1 2-1 3M12 17v4M17 17c0 1.5 1 2 1 3" /></>)
    case 'earth': return base(size, color, <path d="M12 2v10M5 12h14M7.5 16h9M10 20h4" />)
    case 'pump': return base(size, color, <><circle cx="10" cy="13" r="6" /><path d="M16 13h6M10 7V3h6M10 13l3-3" /></>)
    case 'etp': return base(size, color, <><path d="M3 14c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 3-2" /><path d="M3 19c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 3-2" /><path d="M12 3s-4 4.5-4 7a4 4 0 0 0 8 0c0-2.5-4-7-4-7" /></>)
    default: return <IGrid size={size} color={color} />
  }
}

export const AstrikosMark = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32"><path d="M4 28 16 4l12 24h-6.6L16 16.8 10.6 28z" fill="#1D1D1B" /></svg>
)

// ---- shop-floor and status icons
export const IList = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M9 6h12M9 12h12M9 18h12" /><circle cx="4.5" cy="6" r="1.2" /><circle cx="4.5" cy="12" r="1.2" /><circle cx="4.5" cy="18" r="1.2" /></>)
export const IHelp = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="9.5" /><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.4-2.7 4.3" /><path d="M12 17.6h.01" /></>)
export const IMic = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7" /></>)
export const IHourglass = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M6 2.5h12M6 21.5h12" /><path d="M7 2.5c0 5 10 6 10 9.5s-10 4.5-10 9.5M17 2.5c0 5-10 6-10 9.5s10 4.5 10 9.5" /></>)
export const IXCircle = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="9.5" /><path d="m15 9-6 6M9 9l6 6" /></>)
export const IStop = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8z" /><path d="M8 12h8" /></>)
export const IUndo = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>)
export const ILogout = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" /></>)
export const ISettings = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>)
export const IReport = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5z" /><path d="M14 2.5v6h6M8 17v-3M12 17v-6M16 17v-4" /></>)
export const IDatabase = ({ size = 16, color = 'currentColor' }: P) =>
  base(size, color, <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>)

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

export const AstrikosMark = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32"><path d="M4 28 16 4l12 24h-6.6L16 16.8 10.6 28z" fill="#1D1D1B" /></svg>
)

// Small inline stroke icons (16px grid), shared by the header, rail and panels.
// Decorative: every icon is aria-hidden; the control next to it carries the label.

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

function Svg({ size = 16, children }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {children}
    </svg>
  );
}

// FlowPilot mark: a rounded square with an "F" (same as the favicon)
export function LogoMark({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#000" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      <path d="M11 23V9h11M11 16h8" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SparkIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2 2M10.6 10.6l2 2M12.6 3.4l-2 2M5.4 10.6l-2 2" />
    </Svg>
  );
}

export function StackIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M8 2l6 3-6 3-6-3 6-3zM2 8l6 3 6-3M2 11l6 3 6-3" />
    </Svg>
  );
}

export function InboxIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M2 9.5l1.8-6h8.4l1.8 6V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9.5zM2 9.5h3.5l1 1.5h3l1-1.5H14" />
    </Svg>
  );
}

export function PanelIcon(props) {
  return (
    <Svg {...props}>
      <rect {...stroke} x="2" y="3" width="12" height="10" rx="2" />
      <path {...stroke} d="M6 3v10" />
    </Svg>
  );
}

export function ChevronRight(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M6 4l4 4-4 4" />
    </Svg>
  );
}

export function FlowIcon(props) {
  return (
    <Svg {...props}>
      <circle {...stroke} cx="4" cy="4" r="2" />
      <circle {...stroke} cx="12" cy="12" r="2" />
      <path {...stroke} d="M4 6v2a2 2 0 0 0 2 2h4M10 8l2 2-2 2" />
    </Svg>
  );
}

export function UserIcon(props) {
  return (
    <Svg {...props}>
      <circle {...stroke} cx="8" cy="5.5" r="2.5" />
      <path {...stroke} d="M3 14c.6-2.6 2.6-4 5-4s4.4 1.4 5 4" />
    </Svg>
  );
}

export function TickIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} strokeWidth="2" d="M3 8.5l3 3 7-7" />
    </Svg>
  );
}

export function CrossIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} strokeWidth="2" d="M4 4l8 8M12 4l-8 8" />
    </Svg>
  );
}

export function FileIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M4 1.5h5l3 3V14a.5.5 0 0 1-.5.5h-7.5a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5zM9 1.5V5h3" />
    </Svg>
  );
}

export function RequestsIcon(props) {
  return (
    <Svg {...props}>
      <rect {...stroke} x="2" y="2.5" width="12" height="11" rx="2" />
      <path {...stroke} d="M4.5 6h1M7.5 6h4M4.5 9.5h1M7.5 9.5h4" />
    </Svg>
  );
}

export function HistoryIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M3.3 5.5A5.5 5.5 0 1 1 2.5 8M3.3 2.5v3h3" />
      <path {...stroke} d="M8 4.5V8l2.5 1.5" />
    </Svg>
  );
}

export function FolderIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M2 4.5a1 1 0 0 1 1-1h3.5l1.4 1.5H13a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.5z" />
    </Svg>
  );
}

export function PlusIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M8 3.5v9M3.5 8h9" />
    </Svg>
  );
}

export function RefreshIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.8h-2.8" />
    </Svg>
  );
}

export function TrashIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M3 4.5h10M6 4.5V3h4v1.5M5 4.5l.5 8.5h5l.5-8.5" />
    </Svg>
  );
}

export function AlertIcon(props) {
  return (
    <Svg {...props}>
      <path {...stroke} d="M8 2.5L14 13H2L8 2.5zM8 6.5v3M8 11.2v.3" />
    </Svg>
  );
}

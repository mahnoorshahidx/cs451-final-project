// TripJar logo mark: a savings jar with coins inside and a paper plane taking off.
// The jar's outline uses the surrounding text color, so it works in light and dark mode;
// the coins, plane and flight path use the accent color.
export default function TripbudgetMark({ size = 24, color = "#E9AB42" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M2.8 8.4C3.6 4.6 7.6 1.9 12.6 2.4" stroke={color} strokeWidth="1.3" strokeLinecap="round" strokeDasharray="0.1 2.3" />
      <path d="M14.2 3.3 21.6.9l-2.5 7.2-1.9-2.6z" fill={color} />
      <path d="M17.2 5.5 21.6.9" stroke="#B9822A" strokeWidth=".8" strokeLinecap="round" />
      <rect x="7.3" y="5.6" width="9.4" height="2.6" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M8.4 8.2v.7C6.3 10 5.6 11.6 5.6 13.6v4.6A2.6 2.6 0 0 0 8.2 20.8h7.6a2.6 2.6 0 0 0 2.6-2.6v-4.6c0-2-.7-3.6-2.8-4.7v-.7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <g fill={color}>
        <rect x="7.4" y="18" width="4.3" height="1.8" rx=".9" />
        <rect x="7.4" y="15.7" width="4.3" height="1.8" rx=".9" />
        <rect x="7.4" y="13.4" width="4.3" height="1.8" rx=".9" />
        <rect x="12.3" y="18" width="4.3" height="1.8" rx=".9" />
        <rect x="12.3" y="15.7" width="4.3" height="1.8" rx=".9" />
      </g>
    </svg>
  );
}

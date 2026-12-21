// interface LogoProps {
//   tone?: "green" | "dark"; // "dark" is for use on a green background
//   className?: string;
// }

// export default function Logo({ tone = "green", className = "" }: LogoProps) {
//   const tile = tone === "green" ? "#15cea5" : "#0b3d33";
//   const ink = tone === "green" ? "#0b3d33" : "#15cea5";

//   return (
//     <span className={`inline-flex items-center gap-2.5 ${className}`}>
//       <svg width="34" height="34" viewBox="0 0 48 48" aria-hidden="true">
//         <rect width="48" height="48" rx="14" fill={tile} />
//         <text x="22" y="34" textAnchor="middle" fontFamily="Unbounded Variable, Arial Black, sans-serif" fontWeight="800" fontSize="27" fill={ink}>
//           2
//         </text>
//         <circle cx="36" cy="13" r="5" fill="#ffc93c" />
//       </svg>
//       <span className="font-display text-xl font-bold tracking-tight">2kay</span>
//     </span>
//   );
// }



interface LogoProps {
  tone?: "green" | "dark"; // "dark" is for use on a dark background
  className?: string;
}

export default function Logo({ tone = "green", className = "" }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className="relative grid size-9 place-items-center rounded-[11px] bg-pay font-display text-lg font-extrabold text-bottle" aria-hidden="true">
        2
        <span className={`absolute -right-[3px] -top-[3px] size-2.5 rounded-full border-2 bg-marigold ${tone === "dark" ? "border-night" : "border-mist"}`} />
      </span>
      <span className="font-display text-xl font-extrabold tracking-tight">2kay</span>
    </span>
  );
}


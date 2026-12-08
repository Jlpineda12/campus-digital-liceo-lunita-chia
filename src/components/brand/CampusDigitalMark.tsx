import { useId } from "react";
import "./campus-digital-mark.css";

/**
 * Símbolo del Campus Digital: un portátil con una estrella que gira a su
 * alrededor, en el estilo «sticker» a dos tonos del sitio web (baldosa clara,
 * azul cielo). Es el mismo dibujo que `name="campus"` en Sticker.astro del sitio.
 * Animación CSS sutil; con «reducir movimiento» queda quieto.
 * Aún no se usa: queda listo para /login.
 */
const M = "#1cb0f6";
const D = "#1899d6";
const L = "#ddf4ff";
const Y = "#ffc800";
const STAR =
  "M0 -6.8 1.7 -2.35 6.47 -2.1 2.76 0.9 4 5.5 0 2.9 -4 5.5 -2.76 0.9 -6.47 -2.1 -1.7 -2.35z";

export function CampusDigitalMark({
  size = 56,
  title = "Campus Digital",
  decorative = false,
  className,
}: {
  size?: number;
  title?: string;
  decorative?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      className={["campus-mark", className].filter(Boolean).join(" ")}
      width={size}
      height={size}
      viewBox="-9 -9 66 66"
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-labelledby={decorative ? undefined : `${uid}-t`}
      focusable="false"
    >
      {!decorative && <title id={`${uid}-t`}>{title}</title>}
      <defs>
        <clipPath id={`${uid}-tile`}>
          <rect x="-9" y="-9" width="66" height="66" rx="21" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}-tile)`}>
        <rect x="-9" y="-9" width="66" height="66" fill={L} />
        <rect x="-9" y="53" width="66" height="4" fill={M} opacity="0.22" />
      </g>
      <ellipse
        cx="24"
        cy="28"
        rx="22.5"
        ry="9.5"
        fill="none"
        stroke={D}
        strokeWidth="3.2"
        strokeDasharray="5 4.5"
        strokeLinecap="round"
        opacity="0.5"
      />
      <g transform="translate(24 22) scale(.94) translate(-24 -22)">
        <rect x="8" y="7" width="32" height="24" rx="4" fill={M} />
        <rect x="12" y="11" width="24" height="16" rx="2" fill="#fff" />
        <path d="M17 16.5h9M17 21.5h14" stroke={M} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M3 34h42l-3 5H6z" fill={D} />
      </g>
      <path
        d="M1.5 28A22.5 9.5 0 0 0 46.5 28"
        fill="none"
        stroke={D}
        strokeWidth="3.2"
        strokeDasharray="5 4.5"
        strokeLinecap="round"
      />
      <g transform="translate(24 28) scale(1 0.4222)">
        <g className="cm-spin">
          <g transform="translate(22.5 0)">
            <g className="cm-unspin">
              <g transform="scale(1 2.3684)">
                <path className="cm-star" d={STAR} fill={Y} stroke="#e5a400" strokeWidth="2" strokeLinejoin="round" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

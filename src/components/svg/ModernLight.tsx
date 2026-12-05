import * as React from "react";
import type { SVGProps } from "react";

const SvgModernLight = (props: SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 200 120"
    {...props}
  >
    <rect width={200} height={120} fill="#F3F4F6" />
    <rect width={200} height={15} fill="#FFFFFF" />
    <rect width={200} height={1} x={0} y={14.5} fill="#E5E7EB" />
    <rect width={12} height={5} x={9} y={5} fill="#D95B38" rx={2.5} />
    <rect width={18} height={4} x={27} y={5.5} fill="#D1D5DB" rx={2} />
    <rect width={16} height={4} x={50} y={5.5} fill="#E5E7EB" rx={2} />
    <rect width={16} height={4} x={71} y={5.5} fill="#E5E7EB" rx={2} />
    <rect
      width={184}
      height={16}
      x={8}
      y={19.5}
      fill="#FFFFFF"
      stroke="#E5E7EB"
      strokeWidth={1.2}
      rx={5}
    />
    <rect
      width={16}
      height={6}
      x={14}
      y={24.5}
      fill="#D95B38"
      fillOpacity={0.18}
      rx={2}
    />
    <rect width={22} height={6} x={35} y={24.5} fill="#E5E7EB" rx={2} />
    <rect width={18} height={6} x={62} y={24.5} fill="#E5E7EB" rx={2} />
    <rect width={14} height={6} x={85} y={24.5} fill="#E5E7EB" rx={2} />
    <rect width={26} height={6} x={160} y={24.5} fill="#E5E7EB" rx={2} />
    <rect width={22} height={81} x={0} y={39} fill="#FAFAFA" />
    <rect width={1} height={81} x={21.5} y={39} fill="#E5E7EB" />
    <rect width={8} height={8} x={7} y={48} fill="#9CA3AF" rx={2.5} />
    <rect width={8} height={8} x={7} y={61} fill="#D1D5DB" rx={2.5} />
    <rect width={8} height={8} x={7} y={74} fill="#D1D5DB" rx={2.5} />
    <rect
      width={146}
      height={75}
      x={38}
      y={47}
      fill="#FFFFFF"
      stroke="#E5E7EB"
      strokeWidth={1.2}
      rx={4}
    />
    <rect width={54} height={6.5} x={52} y={59} fill="#374151" rx={2.5} />
    <rect width={116} height={4} x={52} y={73} fill="#D1D5DB" rx={2} />
    <rect width={102} height={4} x={52} y={82} fill="#E5E7EB" rx={2} />
    <rect width={110} height={4} x={52} y={91} fill="#E5E7EB" rx={2} />
    <rect width={76} height={4} x={52} y={100} fill="#E5E7EB" rx={2} />
  </svg>
);

export default SvgModernLight;

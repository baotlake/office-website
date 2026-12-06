import * as React from "react";
import type { SVGProps } from "react";

const SvgModernDark = (props: SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 200 120"
    {...props}
  >
    <rect width={200} height={120} fill="#141416" />
    <rect width={200} height={15} fill="#1C1C20" />
    <rect width={200} height={1} x={0} y={14.5} fill="#2A2A30" />
    <rect width={12} height={5} x={9} y={5} fill="#E86A42" rx={2.5} />
    <rect width={18} height={4} x={27} y={5.5} fill="#52525B" rx={2} />
    <rect width={16} height={4} x={50} y={5.5} fill="#3A3A42" rx={2} />
    <rect width={16} height={4} x={71} y={5.5} fill="#3A3A42" rx={2} />
    <rect
      width={184}
      height={16}
      x={8}
      y={19.5}
      fill="#242429"
      stroke="#34343C"
      strokeWidth={1.2}
      rx={5}
    />
    <rect
      width={16}
      height={6}
      x={14}
      y={24.5}
      fill="#E86A42"
      fillOpacity={0.32}
      rx={2}
    />
    <rect width={22} height={6} x={35} y={24.5} fill="#3A3A42" rx={2} />
    <rect width={18} height={6} x={62} y={24.5} fill="#3A3A42" rx={2} />
    <rect width={14} height={6} x={85} y={24.5} fill="#3A3A42" rx={2} />
    <rect width={26} height={6} x={160} y={24.5} fill="#3A3A42" rx={2} />
    <rect width={22} height={81} x={0} y={39} fill="#1A1A1E" />
    <rect width={1} height={81} x={21.5} y={39} fill="#2A2A30" />
    <rect width={8} height={8} x={7} y={48} fill="#8E8E9A" rx={2.5} />
    <rect width={8} height={8} x={7} y={61} fill="#464650" rx={2.5} />
    <rect width={8} height={8} x={7} y={74} fill="#464650" rx={2.5} />
    <rect
      width={146}
      height={75}
      x={38}
      y={47}
      fill="#222227"
      stroke="#34343C"
      strokeWidth={1.2}
      rx={4}
    />
    <rect width={54} height={6.5} x={52} y={59} fill="#E4E4E7" rx={2.5} />
    <rect width={116} height={4} x={52} y={73} fill="#52525B" rx={2} />
    <rect width={102} height={4} x={52} y={82} fill="#3F3F46" rx={2} />
    <rect width={110} height={4} x={52} y={91} fill="#3F3F46" rx={2} />
    <rect width={76} height={4} x={52} y={100} fill="#3F3F46" rx={2} />
  </svg>
);

export default SvgModernDark;

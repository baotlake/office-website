import * as React from "react";
import type { SVGProps } from "react";

const SvgDark = (props: SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 200 120"
    {...props}
  >
    <rect width={200} height={120} fill="#2D2D30" />
    <rect width={200} height={15} fill="#3B3B40" />
    <rect width={12} height={5} x={9} y={5} fill="#A1A1AA" rx={2} />
    <rect width={18} height={4} x={27} y={5.5} fill="#71717A" rx={2} />
    <rect width={16} height={4} x={50} y={5.5} fill="#52525B" rx={2} />
    <rect width={16} height={4} x={71} y={5.5} fill="#52525B" rx={2} />
    <rect width={200} height={23} x={0} y={15} fill="#44444A" />
    <rect width={200} height={1.2} x={0} y={37.5} fill="#585860" />
    <rect width={18} height={7} x={10} y={22.5} fill="#6E6E77" rx={2} />
    <rect
      width={24}
      height={7}
      x={33}
      y={22.5}
      fill="#343439"
      stroke="#585860"
      strokeWidth={1}
      rx={2}
    />
    <rect width={18} height={7} x={62} y={22.5} fill="#5C5C64" rx={2} />
    <rect width={16} height={7} x={85} y={22.5} fill="#5C5C64" rx={2} />
    <rect
      width={28}
      height={7}
      x={162}
      y={22.5}
      fill="#343439"
      stroke="#585860"
      strokeWidth={1}
      rx={2}
    />
    <rect width={22} height={81.5} x={0} y={38.5} fill="#38383D" />
    <rect width={1.2} height={81.5} x={21.5} y={38.5} fill="#505058" />
    <rect width={8} height={8} x={7} y={48} fill="#B4B4BC" rx={2} />
    <rect width={8} height={8} x={7} y={61} fill="#6E6E77" rx={2} />
    <rect width={8} height={8} x={7} y={74} fill="#6E6E77" rx={2} />
    <rect
      width={146}
      height={75}
      x={38}
      y={47}
      fill="#E4E4E7"
      stroke="#52525B"
      strokeWidth={1.2}
      rx={3}
    />
    <rect width={54} height={6.5} x={52} y={59} fill="#3F3F46" rx={2} />
    <rect width={116} height={4} x={52} y={73} fill="#A1A1AA" rx={2} />
    <rect width={102} height={4} x={52} y={82} fill="#B8B8C0" rx={2} />
    <rect width={110} height={4} x={52} y={91} fill="#B8B8C0" rx={2} />
    <rect width={76} height={4} x={52} y={100} fill="#B8B8C0" rx={2} />
  </svg>
);

export default SvgDark;

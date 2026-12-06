import * as React from "react";
import type { SVGProps } from "react";

const SvgContrastDark = (props: SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 200 120"
    {...props}
  >
    <rect width={200} height={120} fill="#000000" />
    <rect width={200} height={15} fill="#000000" />
    <rect width={200} height={1.5} x={0} y={14.5} fill="#FFFFFF" />
    <rect width={12} height={5} x={9} y={5} fill="#FACC15" rx={2} />
    <rect width={18} height={4} x={27} y={5.5} fill="#FFFFFF" rx={2} />
    <rect width={16} height={4} x={50} y={5.5} fill="#A3A3A3" rx={2} />
    <rect width={16} height={4} x={71} y={5.5} fill="#A3A3A3" rx={2} />
    <rect width={200} height={22} x={0} y={16} fill="#000000" />
    <rect width={200} height={1.5} x={0} y={37.5} fill="#FFFFFF" />
    <rect width={18} height={7} x={10} y={23} fill="#FACC15" rx={2} />
    <rect
      width={24}
      height={7}
      x={33}
      y={23}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.5}
      rx={2}
    />
    <rect width={18} height={7} x={62} y={23} fill="#FFFFFF" rx={2} />
    <rect
      width={16}
      height={7}
      x={85}
      y={23}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.5}
      rx={2}
    />
    <rect
      width={28}
      height={7}
      x={162}
      y={23}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.5}
      rx={2}
    />
    <rect width={22} height={81} x={0} y={39} fill="#000000" />
    <rect width={1.5} height={81} x={21} y={39} fill="#FFFFFF" />
    <rect width={8} height={8} x={7} y={48} fill="#FACC15" rx={2} />
    <rect
      width={8}
      height={8}
      x={7}
      y={61}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.5}
      rx={2}
    />
    <rect
      width={8}
      height={8}
      x={7}
      y={74}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.5}
      rx={2}
    />
    <rect
      width={146}
      height={75}
      x={38}
      y={47}
      fill="#000000"
      stroke="#FFFFFF"
      strokeWidth={1.6}
      rx={3}
    />
    <rect width={54} height={6.5} x={52} y={59} fill="#FFFFFF" rx={2} />
    <rect width={116} height={4} x={52} y={73} fill="#E5E5E5" rx={2} />
    <rect width={102} height={4} x={52} y={82} fill="#A3A3A3" rx={2} />
    <rect width={110} height={4} x={52} y={91} fill="#A3A3A3" rx={2} />
    <rect width={76} height={4} x={52} y={100} fill="#A3A3A3" rx={2} />
  </svg>
);

export default SvgContrastDark;

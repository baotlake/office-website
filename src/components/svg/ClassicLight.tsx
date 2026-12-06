import * as React from "react";
import type { SVGProps } from "react";

const SvgClassicLight = (props: SVGProps<SVGSVGElement>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 200 120"
    {...props}
  >
    <rect width={200} height={120} fill="#DCE2EA" />
    <rect width={200} height={15} fill="#446995" />
    <rect
      width={12}
      height={5}
      x={9}
      y={5}
      fill="#FFFFFF"
      fillOpacity={0.9}
      rx={2}
    />
    <rect
      width={18}
      height={4}
      x={27}
      y={5.5}
      fill="#FFFFFF"
      fillOpacity={0.7}
      rx={2}
    />
    <rect
      width={16}
      height={4}
      x={50}
      y={5.5}
      fill="#FFFFFF"
      fillOpacity={0.4}
      rx={2}
    />
    <rect
      width={16}
      height={4}
      x={71}
      y={5.5}
      fill="#FFFFFF"
      fillOpacity={0.4}
      rx={2}
    />
    <rect width={200} height={23} x={0} y={15} fill="#F3F4F6" />
    <rect width={200} height={1.2} x={0} y={37.5} fill="#CBD5E1" />
    <rect
      width={18}
      height={7}
      x={10}
      y={22.5}
      fill="#446995"
      fillOpacity={0.22}
      rx={2}
    />
    <rect
      width={24}
      height={7}
      x={33}
      y={22.5}
      fill="#FFFFFF"
      stroke="#CBD5E1"
      strokeWidth={1}
      rx={2}
    />
    <rect width={18} height={7} x={62} y={22.5} fill="#D1D5DB" rx={2} />
    <rect width={16} height={7} x={85} y={22.5} fill="#D1D5DB" rx={2} />
    <rect
      width={28}
      height={7}
      x={162}
      y={22.5}
      fill="#FFFFFF"
      stroke="#CBD5E1"
      strokeWidth={1}
      rx={2}
    />
    <rect width={22} height={81.5} x={0} y={38.5} fill="#EAECEF" />
    <rect width={1.2} height={81.5} x={21.5} y={38.5} fill="#CBD5E1" />
    <rect width={8} height={8} x={7} y={48} fill="#446995" rx={2} />
    <rect width={8} height={8} x={7} y={61} fill="#9AA8B8" rx={2} />
    <rect width={8} height={8} x={7} y={74} fill="#9AA8B8" rx={2} />
    <rect
      width={146}
      height={75}
      x={38}
      y={47}
      fill="#FFFFFF"
      stroke="#CBD5E1"
      strokeWidth={1.2}
      rx={3}
    />
    <rect width={54} height={6.5} x={52} y={59} fill="#446995" rx={2} />
    <rect width={116} height={4} x={52} y={73} fill="#CBD5E1" rx={2} />
    <rect width={102} height={4} x={52} y={82} fill="#E2E8F0" rx={2} />
    <rect width={110} height={4} x={52} y={91} fill="#E2E8F0" rx={2} />
    <rect width={76} height={4} x={52} y={100} fill="#E2E8F0" rx={2} />
  </svg>
);

export default SvgClassicLight;

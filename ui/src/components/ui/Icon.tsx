import type { SVGProps } from "react";

export type IconName =
  | "home"
  | "compass"
  | "map"
  | "pin"
  | "spark"
  | "route"
  | "landmark"
  | "download"
  | "search"
  | "heart"
  | "arrowRight"
  | "chevronDown"
  | "chevronRight"
  | "close"
  | "menu"
  | "globe"
  | "sliders"
  | "check"
  | "external"
  | "camera"
  | "clock"
  | "mic"
  | "send"
  | "leaf"
  | "users"
  | "calendar"
  | "book"
  | "wifiOff"
  | "alert"
  | "info";

const paths: Record<IconName, string> = {
  home: "M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5l-2 5-5 2 2-5 5-2Z",
  map: "M9 4 3.8 6v14L9 18l6 2 5.2-2V4L15 6 9 4Zm0 0v14m6-12v14",
  pin: "M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  spark: "M12 3v4m0 10v4M3 12h4m10 0h4M6.3 6.3l2.8 2.8m5.8 5.8 2.8 2.8m0-11.4-2.8 2.8m-5.8 5.8-2.8 2.8",
  route: "M6.5 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm11 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm0-5V10a5 5 0 0 0-5-5h-1.5M6.5 8.5V14a5 5 0 0 0 5 5h1",
  landmark: "M3 21h18M5 21V10m4 11V10m6 11V10m4 11V10M3 10h18L12 4 3 10Z",
  download: "M12 3v11m0 0 4-4m-4 4-4-4M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm4.7.2L20 22",
  heart: "M12 20s-7.5-4.7-7.5-10A4.5 4.5 0 0 1 12 6.6 4.5 4.5 0 0 1 19.5 10c0 5.3-7.5 10-7.5 10Z",
  arrowRight: "M4 12h15m0 0-6-6m6 6-6 6",
  chevronDown: "m7 10 5 5 5-5",
  chevronRight: "m10 7 5 5-5 5",
  close: "M6 6l12 12M18 6 6 18",
  menu: "M4 7h16M4 12h16M4 17h16",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 0c2.5-2.4 4-5.6 4-9s-1.5-6.6-4-9c-2.5 2.4-4 5.6-4 9s1.5 6.6 4 9ZM3.5 9h17m-17 6h17",
  sliders: "M4 8h10m4 0h2M4 16h4m4 0h8M14 5.5v5M8 13.5v5",
  check: "m5 12.5 4.5 4.5L19 7",
  external: "M14 4h6v6M20 4l-8.5 8.5M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10",
  camera: "M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm8 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3.5 2",
  mic: "M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 1 0-7 0v5A3.5 3.5 0 0 0 12 15Zm0 0v3m0 0H9m3 0h3M6.5 11.5a5.5 5.5 0 0 0 11 0",
  send: "m4 12 16-8-6.5 16-2.5-6.5L4 12Z",
  leaf: "M20 4C10 4 4 9 4 16c0 2 .7 3.5.7 3.5S8 15 14 13c-4 2.5-6.5 6.5-6.5 6.5S12 21 16 17c3-3 4-8.5 4-13Z",
  users: "M8.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.5.5a3 3 0 1 0 0-6M2.5 20c0-3.3 2.7-6 6-6s6 2.7 6 6m2.5-6c2.8.4 4.5 2.7 4.5 6",
  calendar: "M4 6.5h16V20H4V6.5Zm0 4h16M8 3.5V6m8-2.5V6",
  book: "M4 5.5A2 2 0 0 1 6 3.5h5v17H6a2 2 0 0 0-2 2v-17Zm16 0a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2v-17Z",
  wifiOff: "M3 3l18 18M8.5 15.5a5 5 0 0 1 7 0M5 12a10 10 0 0 1 5-2.7m3.5-.2A10 10 0 0 1 19 12M12 19.5h.01",
  alert: "M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13h.01M11.5 12v5",
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, strokeWidth = 1.7, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={paths[name]} />
    </svg>
  );
}

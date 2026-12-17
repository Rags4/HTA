import { NavLink } from "react-router-dom";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useAppState } from "@/context/AppStateContext";

/**
 * App-style bottom navigation for phones and tablets.
 *
 * Desktop keeps the top navigation; this bar is hidden from `lg` upwards.
 * The pattern follows the mobile reference: five destinations, always visible,
 * reachable with the thumb, with the active tab marked by colour and weight.
 */
const tabs: { to: string; label: string; icon: IconName }[] = [
  { to: "/explore", label: "Explore", icon: "compass" },
  { to: "/map", label: "Map", icon: "map" },
  { to: "/assistant", label: "HTA AI", icon: "spark" },
  { to: "/nearby", label: "Nearby", icon: "pin" },
  { to: "/offline", label: "Saved", icon: "heart" },
];

export function MobileTabBar() {
  const { favourites } = useAppState();

  return (
    <nav
      aria-label="Primary mobile"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line/90 bg-ivory/95 backdrop-blur-md lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-lg items-stretch justify-between px-2">
        {tabs.map((tab) => (
          <li key={tab.to} className="flex-1">
            <NavLink
              to={tab.to}
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-1 rounded-xl px-1 pb-2.5 pt-2 text-[0.625rem] font-semibold transition-colors ${
                  isActive ? "text-maroon" : "text-ink-soft/85"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`grid h-9 w-12 place-items-center rounded-full transition-colors ${
                      isActive ? "bg-sandstone" : ""
                    }`}
                  >
                    <Icon name={tab.icon} size={19} strokeWidth={isActive ? 2.1 : 1.7} />
                    {tab.to === "/offline" && favourites.length > 0 && (
                      <span className="absolute right-2 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-terracotta px-1 text-[0.5625rem] font-bold text-ivory">
                        {favourites.length}
                      </span>
                    )}
                  </span>
                  {tab.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

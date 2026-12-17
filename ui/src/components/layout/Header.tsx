import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAppState } from "@/context/AppStateContext";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LanguageSelect } from "@/components/layout/LanguageSelect";

interface NavItem {
  to: string;
  key:
    | "nav.home"
    | "nav.explore"
    | "nav.map"
    | "nav.assistant"
    | "nav.planner"
    | "nav.nearby"
    | "nav.offline";
  icon: IconName;
}

const primaryNav: NavItem[] = [
  { to: "/", key: "nav.home", icon: "home" },
  { to: "/explore", key: "nav.explore", icon: "compass" },
  { to: "/map", key: "nav.map", icon: "map" },
  { to: "/planner", key: "nav.planner", icon: "route" },
  { to: "/nearby", key: "nav.nearby", icon: "pin" },
  { to: "/assistant", key: "nav.assistant", icon: "spark" },
];

const secondaryNav: NavItem[] = [{ to: "/offline", key: "nav.offline", icon: "download" }];

function BrandMark() {
  return (
    <span className="grid h-10 w-10 place-items-center rounded-[0.85rem] bg-maroon text-gold shadow-[0_8px_18px_-10px_rgb(94_31_39/0.9)]">
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
        <path d="M12 3.2 19 9v11.2h-4.4V13H9.4v7.2H5V9l7-5.8Z" fill="currentColor" />
      </svg>
    </span>
  );
}

export function Header() {
  const { t, favourites } = useAppState();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-colors duration-300 ${
        scrolled ? "border-line/90 bg-ivory/92 backdrop-blur-md" : "border-transparent bg-ivory/70 backdrop-blur-sm"
      }`}
    >
      <div className="container-h flex h-[4.5rem] items-center justify-between gap-4">
        <Link to="/" className="group flex items-center gap-3" aria-label="HTA — Heritage Tourism Assistant, home">
          <BrandMark />
          <span className="leading-none">
            <span className="block font-display text-[1.35rem] font-semibold tracking-tight text-maroon">HTA</span>
            <span className="mt-1 hidden text-[0.625rem] font-semibold uppercase tracking-[0.2em] text-bronze sm:block">
              Heritage Tourism Assistant
            </span>
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden xl:block">
          <ul className="flex items-center gap-0.5">
            {primaryNav.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    `relative flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.8125rem] font-medium transition-colors ${
                      isActive ? "bg-sandstone/80 text-maroon" : "text-ink-soft hover:bg-sandstone/45 hover:text-ink"
                    }`
                  }
                >
                  <Icon name={item.icon} size={15} />
                  {t(item.key)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <LanguageSelect />
          </div>

          <Link
            to="/offline"
            className="relative grid h-10 w-10 place-items-center rounded-full border border-line bg-ivory/80 text-maroon transition-colors hover:border-bronze/60"
            aria-label={`${t("nav.offline")} and saved items`}
            title={t("nav.offline")}
          >
            <Icon name="heart" size={17} />
            {favourites.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-[1.1rem] min-w-[1.1rem] place-items-center rounded-full bg-terracotta px-1 text-[0.625rem] font-bold text-ivory">
                {favourites.length}
              </span>
            )}
          </Link>

          <Link
            to="/explore"
            className="hidden h-10 items-center gap-2 rounded-full bg-maroon px-4 text-[0.8125rem] font-medium text-ivory transition-colors hover:bg-terracotta-deep lg:flex"
          >
            <Icon name="search" size={15} />
            Explore
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-expanded={menuOpen}
            aria-controls="hta-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="grid h-10 w-10 place-items-center rounded-full border border-line bg-ivory/80 text-maroon xl:hidden"
          >
            <Icon name={menuOpen ? "close" : "menu"} size={18} />
          </button>
        </div>
      </div>

      {/* Mobile / tablet drawer */}
      <div
        id="hta-mobile-menu"
        hidden={!menuOpen}
        className="border-t border-line/80 bg-ivory xl:hidden"
      >
        <div className="container-h max-h-[calc(100dvh-4.5rem)] overflow-y-auto py-4">
          <nav aria-label="Mobile">
            <ul className="grid gap-1">
              {[...primaryNav, ...secondaryNav].map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === "/"}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-3 text-[0.9375rem] font-medium transition-colors ${
                        isActive ? "bg-sandstone text-maroon" : "text-ink-soft hover:bg-sandstone/50"
                      }`
                    }
                  >
                    <Icon name={item.icon} size={18} />
                    {t(item.key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-4 border-t border-line/70 pt-4 sm:hidden">
            <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-[0.16em] text-bronze">
              {t("common.language")}
            </p>
            <LanguageSelect compact />
          </div>
        </div>
      </div>
    </header>
  );
}

import { Link } from "react-router-dom";
import { catalogueStats } from "@/services/heritageService";
import { Icon } from "@/components/ui/Icon";

const columns = [
  {
    title: "Discover",
    links: [
      { label: "Heritage Explorer", to: "/explore" },
      { label: "Interactive Map", to: "/map" },
      { label: "Nearby & experiences", to: "/nearby" },
      { label: "AI assistant", to: "/assistant" },
    ],
  },
  {
    title: "Plan",
    links: [
      { label: "Trip planner", to: "/planner" },
      { label: "Offline guides", to: "/offline" },
      { label: "Saved places", to: "/offline" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-24 border-t border-line/80 bg-sandstone/35">
      <div className="container-h py-14">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
          <div>
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-maroon text-gold">
                <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                  <path d="M12 3.2 19 9v11.2h-4.4V13H9.4v7.2H5V9l7-5.8Z" fill="currentColor" />
                </svg>
              </span>
              <span className="font-display text-lg font-semibold text-maroon">HTA</span>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-soft">
              Heritage Tourism Assistant — a prototype for discovering, understanding and planning visits to the
              heritage of Tamil Nadu and India.
            </p>
            <p className="mt-4 text-[0.75rem] leading-relaxed text-ink-soft/85">
              {catalogueStats.total} records · {catalogueStats.tamilNadu} Tamil Nadu entries ·{" "}
              {catalogueStats.verified} from the project datasets.
            </p>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-bronze">{column.title}</h3>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      to={link.to}
                      className="text-sm text-ink-soft transition-colors hover:text-maroon hover:underline underline-offset-4"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-bronze">Data & status</h3>
            <ul className="mt-4 space-y-3 text-[0.8125rem] leading-relaxed text-ink-soft">
              <li className="flex items-start gap-2">
                <Icon name="check" size={14} className="mt-0.5 shrink-0 text-forest" />
                UNESCO WHC001 &amp; ICH001 records are read directly from the project datasets.
              </li>
              <li className="flex items-start gap-2">
                <Icon name="book" size={14} className="mt-0.5 shrink-0 text-bronze" />
                Curated Tamil Nadu entries are pending review against the HTA RAG corpus.
              </li>
              <li className="flex items-start gap-2">
                <Icon name="wifiOff" size={14} className="mt-0.5 shrink-0 text-terracotta" />
                No live weather, crowd, transport or ticketing service is connected yet.
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line/70 pt-6 text-[0.75rem] text-ink-soft sm:flex-row sm:items-center sm:justify-between">
          <p>Prototype build · UI implementation phase. Not an official government service.</p>
          <p>
            Photography via Wikimedia Commons contributors; map tiles © OpenStreetMap contributors © CARTO.
          </p>
        </div>
      </div>
    </footer>
  );
}

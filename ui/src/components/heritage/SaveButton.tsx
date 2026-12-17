import { useAppState } from "@/context/AppStateContext";
import { Icon } from "@/components/ui/Icon";

export function SaveButton({
  siteId,
  siteName,
  variant = "icon",
  className = "",
}: {
  siteId: string;
  siteName: string;
  variant?: "icon" | "full";
  className?: string;
}) {
  const { isFavourite, toggleFavourite, t } = useAppState();
  const saved = isFavourite(siteId);

  if (variant === "full") {
    return (
      <button
        type="button"
        onClick={() => toggleFavourite(siteId)}
        aria-pressed={saved}
        className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium transition-all duration-300 ${
          saved
            ? "border-terracotta/40 bg-terracotta/10 text-terracotta-deep"
            : "border-bronze/45 bg-ivory/70 text-maroon hover:border-bronze hover:bg-white"
        } ${className}`}
      >
        <Icon name="heart" size={17} />
        {saved ? t("common.saved") : t("common.save")}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggleFavourite(siteId)}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${siteName} from saved places` : `Save ${siteName} to your places`}
      title={saved ? "Remove from saved" : "Save this place"}
      className={`grid h-9 w-9 place-items-center rounded-full border backdrop-blur-md transition-all duration-300 ${
        saved
          ? "border-transparent bg-terracotta text-ivory"
          : "border-white/50 bg-ivory/85 text-maroon hover:bg-white"
      } ${className}`}
    >
      <Icon name="heart" size={16} strokeWidth={saved ? 2.4 : 1.8} />
    </button>
  );
}

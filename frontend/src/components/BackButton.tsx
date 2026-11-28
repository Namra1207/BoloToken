// Global top-left Back button: returns to the page visited just before this one; when the
// page was opened directly (no in-app history) it falls back to the home page.
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLang } from "@/i18n";
import { cn } from "@/lib/utils";

export function BackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLang();
  if (location.pathname === "/") return null;
  const dark = location.pathname === "/tv";
  const back = () => {
    // "default" key = first entry of this tab's in-app history → nothing to go back to
    if (location.key !== "default" && window.history.length > 1) navigate(-1);
    else navigate("/", { replace: true });
  };
  return (
    <button type="button" onClick={back} data-testid="global-back-button" aria-label={t("back")}
      className={cn(
        "fixed left-3 top-3 z-[60] inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium shadow-sm backdrop-blur-md",
        "transition-[transform,background-color,box-shadow] duration-200 hover:-translate-x-0.5 hover:shadow-md active:scale-95",
        dark ? "border-white/20 bg-white/10 text-white hover:bg-white/20" : "border-[#E2E8F0] bg-white/85 text-[#092957] hover:bg-white",
      )}>
      <ArrowLeft className="h-4 w-4" /> {t("back")}
    </button>
  );
}

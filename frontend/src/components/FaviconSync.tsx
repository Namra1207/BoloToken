// Keeps the browser-tab icon in sync with the admin's choice:
// tab icon (Settings) → clinic logo → the default BoloToken healthcare icon.
import { useEffect } from "react";
import { useBranding } from "@/components/Logo";

export const DEFAULT_FAVICON =
  "https://customer-assets-agu9un31.emergentagent.net/job_bolotoken--0n7lzsdu/artifacts/52c02a0dc6ee2f09_Healthcare%20Communication%20Logo.png";

export function FaviconSync() {
  const { data: b } = useBranding();
  const href = b?.favicon_data || b?.logo_data || DEFAULT_FAVICON;
  useEffect(() => {
    for (const rel of ["icon", "apple-touch-icon"]) {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement("link");
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.removeAttribute("type"); // data URLs may be png/jpeg/svg
      link.href = href;
    }
  }, [href]);
  return null;
}

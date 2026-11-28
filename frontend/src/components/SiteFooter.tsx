// Public website footer — text and links are edited by the admin (Settings → Website footer).
import { Link } from "react-router-dom";
import { Logo, useBranding } from "@/components/Logo";

export function SiteFooter() {
  const { data: b } = useBranding();
  if (!b || !b.show_footer) return null;
  return (
    <footer className="border-t border-[#E2E8F0] bg-white/80 backdrop-blur" data-testid="site-footer">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Logo size={28} />
          <p className="text-sm text-[#505F79]" data-testid="site-footer-text">{b.footer_text}</p>
        </div>
        {b.footer_images.length > 0 && (
          <div className="flex flex-wrap items-center gap-3" data-testid="site-footer-images">
            {b.footer_images.map((img, i) => {
              const el = <img src={img.data} alt={img.alt || "Footer image"} className="h-10 w-auto max-w-32 rounded-md object-contain" data-testid={`site-footer-image-${i}`} />;
              return img.url ? (
                <a key={i} href={img.url} target={img.url.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="transition-opacity duration-150 hover:opacity-80">{el}</a>
              ) : <span key={i}>{el}</span>;
            })}
          </div>
        )}
        {b.footer_links.length > 0 && (
          <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm" data-testid="site-footer-links">
            {b.footer_links.map((l, i) =>
              l.url.startsWith("/") ? (
                <Link key={i} to={l.url} className="text-[#123B78] transition-colors duration-150 hover:text-[#08AFA0]" data-testid={`site-footer-link-${i}`}>{l.label}</Link>
              ) : (
                <a key={i} href={l.url} target={l.url.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer"
                  className="text-[#123B78] transition-colors duration-150 hover:text-[#08AFA0]" data-testid={`site-footer-link-${i}`}>{l.label}</a>
              ),
            )}
          </nav>
        )}
      </div>
    </footer>
  );
}

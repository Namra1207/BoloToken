// Staff layout + route guard: redirects to /staff when signed out, and to the right
// workspace when the role doesn't match (server still enforces every permission).

import { useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { SkeletonBlock } from "@/components/bits";
import { endSession, useMe } from "@/lib/session";
import type { Role, StaffUser } from "@/lib/types";

export function StaffShell({ role, children }: { role: Role; children: (me: StaffUser) => ReactNode }) {
  const navigate = useNavigate();
  const { data: me, isLoading, isError } = useMe();

  useEffect(() => {
    if (isError || me?.must_change_password) navigate("/staff", { replace: true });
    else if (me && me.role !== role) navigate(me.role === "admin" ? "/admin" : "/doctor", { replace: true });
  }, [isError, me, navigate, role]);

  const logout = async () => { await endSession(); navigate("/staff", { replace: true }); };

  return (
    <div className="min-h-svh bg-[#F6F8FA]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#092957] text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <Logo tone="light" size={36} />
          <div className="flex items-center gap-3">
            {me && (
              <span className="hidden text-right text-sm sm:block" data-testid="staff-identity">
                <span className="block font-medium">{me.name}</span>
                <span className="block text-xs uppercase tracking-wider text-[#7CF5E5]">{me.role}</span>
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => void logout()} data-testid="logout-button"
              className="border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white">
              <LogOut className="me-1.5 h-4 w-4" /> Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        {isLoading || !me || me.role !== role ? <SkeletonBlock className="h-96" /> : children(me)}
      </main>
    </div>
  );
}

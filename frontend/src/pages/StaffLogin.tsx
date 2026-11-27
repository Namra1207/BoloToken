// Shared staff sign-in: admins (ID 123456, empty password allowed) land on the admin
// console; doctors (admin-assigned username + password) land on their workspace.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLang } from "@/i18n";
import { loginStaff, useMe } from "@/lib/session";
import type { StaffUser } from "@/lib/types";

export default function StaffLogin() {
  const navigate = useNavigate();
  const { t } = useLang();
  const { data: me } = useMe();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me) navigate(me.role === "admin" ? "/admin" : "/doctor", { replace: true });
  }, [me, navigate]);

  const submit = async () => {
    setBusy(true);
    try {
      const user: StaffUser = await loginStaff(username.trim(), password);
      toast.success(`Welcome, ${user.name}`);
      navigate(user.role === "admin" ? "/admin" : "/doctor", { replace: true });
    } catch {
      toast.error(t("loginError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hero-gradient flex min-h-svh items-center justify-center px-4 py-10" data-testid="staff-login-page">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo size={52} /></div>

        <div className="glass rounded-3xl border border-[#E2E8F0] bg-white/85 p-8 shadow-xl">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#092957] text-[#7CF5E5]">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <div>
              <h1 className="font-heading text-xl font-bold text-[#092957]">{t("staffLoginTitle")}</h1>
              <p className="text-xs text-[#718096]">{t("staffLoginSub")}</p>
            </div>
          </div>

          <form
            className="mt-6 space-y-4"
            data-testid="staff-login-form"
            onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(); }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="staff-username">{t("usernameLabel")}</Label>
              <Input
                id="staff-username"
                data-testid="staff-username-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="123456"
                autoComplete="username"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="staff-password">{t("passwordLabel")}</Label>
              <Input
                id="staff-password"
                data-testid="staff-password-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                autoComplete="current-password"
              />
              <p className="flex items-center gap-1 text-xs text-[#718096]">
                <KeyRound className="h-3 w-3" /> {t("passwordHint")}
              </p>
            </div>
            <Button
              type="submit"
              disabled={busy}
              data-testid="staff-login-button"
              className="w-full rounded-xl bg-[#123B78] py-3 hover:bg-[#092957]"
            >
              <LogIn className="mr-2 h-4 w-4" /> {t("loginBtn")}
            </Button>
          </form>

          <details className="mt-6 rounded-xl border border-[#E2E8F0] bg-[#F6F8FA] p-4 text-xs text-[#505F79]">
            <summary className="cursor-pointer font-semibold text-[#092957]">{t("adminHint")}</summary>
            <ul className="mt-2 space-y-1 font-mono">
              <li>Admin — ID 123456, password 123456 (or empty)</li>
              <li>Dr. Arjun Mehta — dr.mehta / mehta123</li>
              <li>Dr. Kavita Shah — dr.shah / shah123</li>
              <li>Dr. Rajesh Mehra — dr.mehra / mehra123</li>
              <li>Dr. Priya Patel — dr.patel / patel123</li>
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}

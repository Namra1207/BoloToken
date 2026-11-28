// Shared staff sign-in: admins land on the admin
// console; doctors (admin-assigned username + password) land on their workspace.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { LogIn, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLang } from "@/i18n";
import { loginStaff, useMe } from "@/lib/session";
import { apiPost } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { StaffUser } from "@/lib/types";

export default function StaffLogin() {
  const navigate = useNavigate();
  const { t } = useLang();
  const { data: me } = useMe();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const mustChange = Boolean(me?.must_change_password);

  useEffect(() => {
    if (me && !me.must_change_password) navigate(me.role === "admin" ? "/admin" : "/doctor", { replace: true });
  }, [me, navigate]);

  const changePw = async () => {
    if (newPw.length < 8) { toast.error("New password must be at least 8 characters"); return; }
    if (newPw !== confirmPw) { toast.error("Passwords do not match"); return; }
    setBusy(true);
    try {
      await apiPost("/auth/change-password", { old_password: password, new_password: newPw });
      toast.success("Password set — welcome!");
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch {
      toast.error("Could not change password — sign in again and choose a different password");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const user: StaffUser = await loginStaff(username.trim(), password);
      if (user.must_change_password) { toast.message("Please set your own password to continue"); return; }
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

          {mustChange ? (
            <form className="mt-6 space-y-4" data-testid="force-password-change-form"
              onSubmit={(e) => { e.preventDefault(); if (!busy) void changePw(); }}>
              <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]" data-testid="force-password-change-note">
                For security, set your own password before continuing. The one you used was a starting password.
              </p>
              {!password && (
                <div className="space-y-1.5">
                  <Label htmlFor="old-pw">Current password</Label>
                  <Input id="old-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="force-old-password-input" autoComplete="current-password" />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">New password (min 8 characters)</Label>
                <Input id="new-pw" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} data-testid="force-new-password-input" autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-pw">Confirm new password</Label>
                <Input id="confirm-pw" type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} data-testid="force-confirm-password-input" autoComplete="new-password" />
              </div>
              <Button type="submit" disabled={busy} data-testid="force-password-change-button" className="w-full bg-[#123B78] hover:bg-[#092957]">Set password &amp; continue</Button>
            </form>
          ) : (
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
                placeholder="Username"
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
          )}
        </div>
      </div>
    </div>
  );
}

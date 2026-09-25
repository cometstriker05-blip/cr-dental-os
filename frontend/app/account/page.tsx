"use client";

import { useEffect, useState } from "react";
import { api, setToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PasswordField, { passwordIsValid } from "@/components/PasswordField";
import { useToast } from "@/components/Toast";

export default function AccountPage() {
  const { toast } = useToast();
  const [me, setMe] = useState<any>(null);
  const [profile, setProfile] = useState({ name: "", phone: "", specialization: "", qualification: "", registration_number: "" });
  const [savingProfile, setSavingProfile] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    api.me().then((u) => {
      setMe(u);
      setProfile({
        name: u.name || "", phone: u.phone || "", specialization: u.specialization || "",
        qualification: u.qualification || "", registration_number: u.registration_number || "",
      });
    });
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const data: any = { name: profile.name, phone: profile.phone };
      if (me?.role === "doctor") {
        data.specialization = profile.specialization;
        data.qualification = profile.qualification;
        data.registration_number = profile.registration_number;
      }
      setMe(await api.updateMe(data));
      toast("Profile saved", "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      setPwError("The two new passwords don't match.");
      return;
    }
    setPwError(null);
    setSavingPw(true);
    try {
      const res = await api.changePassword(current, next);
      setToken(res.access_token);
      setCurrent(""); setNext(""); setConfirm("");
      toast("Password changed. You've been signed out on other devices.", "success");
    } catch (err: any) {
      setPwError(err.message);
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink">My account</h2>
      <p className="text-sm text-muted mb-8">
        {me ? <>Signed in as <span className="text-ink">{me.email}</span> · <span className="capitalize">{me.role}</span></> : "Loading…"}
      </p>

      <section className="border border-line rounded-xl bg-surface shadow-card p-6 mb-6">
        <h3 className="font-semibold text-ink mb-1">Profile</h3>
        <p className="text-xs text-muted mb-5">Shown on appointments, prescriptions and the staff list.</p>
        <form onSubmit={saveProfile} className="space-y-4">
          <div>
            <Label htmlFor="acc-name">Full name</Label>
            <Input id="acc-name" required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="acc-phone">Phone</Label>
              <Input id="acc-phone" inputMode="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
            </div>
            {me?.role === "doctor" && (
              <>
                <div>
                  <Label htmlFor="acc-spec">Specialization</Label>
                  <Input id="acc-spec" value={profile.specialization} onChange={(e) => setProfile({ ...profile, specialization: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="acc-qual">Qualification</Label>
                  <Input id="acc-qual" placeholder="e.g. BDS, MDS" value={profile.qualification} onChange={(e) => setProfile({ ...profile, qualification: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="acc-reg">Dental Council registration no.</Label>
                  <Input id="acc-reg" placeholder="Printed on your prescriptions" value={profile.registration_number} onChange={(e) => setProfile({ ...profile, registration_number: e.target.value })} />
                </div>
              </>
            )}
          </div>
          <Button type="submit" disabled={savingProfile || !me}>{savingProfile ? "Saving…" : "Save profile"}</Button>
        </form>
      </section>

      <section className="border border-line rounded-xl bg-surface shadow-card p-6">
        <h3 className="font-semibold text-ink mb-1">Change password</h3>
        <p className="text-xs text-muted mb-5">Changing it signs you out everywhere else.</p>
        <form onSubmit={savePassword} className="space-y-4 max-w-sm">
          <PasswordField label="Current password" value={current} onChange={setCurrent} />
          <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" showRules />
          <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {pwError && <p role="alert" className="text-sm text-danger">{pwError}</p>}
          <Button type="submit" disabled={savingPw || !passwordIsValid(next) || !current}>
            {savingPw ? "Updating…" : "Update password"}
          </Button>
        </form>
      </section>
    </div>
  );
}

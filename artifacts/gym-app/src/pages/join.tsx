import { useState } from "react";
import { CheckCircle, ChevronRight, ChevronLeft, User, Phone, Mail, Heart, Package, Calendar, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PACKAGES = [
  { name: "Monthly Basic",   price: 2500,  months: 1,  desc: "Full gym access · 1 month" },
  { name: "Monthly Premium", price: 4500,  months: 1,  desc: "Full access + classes · 1 month" },
  { name: "Quarterly",       price: 10000, months: 3,  desc: "Full access + classes · 3 months" },
  { name: "Annual",          price: 35000, months: 12, desc: "All-in · 12 months · best value" },
];

interface FormData {
  name: string;
  phone: string;
  email: string;
  packagePreference: string;
  preferredStartDate: string;
  emergencyName: string;
  emergencyPhone: string;
}

const EMPTY: FormData = {
  name: "", phone: "", email: "",
  packagePreference: "", preferredStartDate: "",
  emergencyName: "", emergencyPhone: "",
};

const STEPS = [
  { num: 1, label: "Personal Info" },
  { num: 2, label: "Package" },
  { num: 3, label: "Emergency Contact" },
  { num: 4, label: "Review" },
];

function Field({ label, value, onChange, type = "text", placeholder = "", icon, required }: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string; icon?: React.ReactNode; required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
        {icon}{label}{required && <span className="text-destructive">*</span>}
      </label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="bg-card border-border font-mono text-sm focus-visible:border-primary" />
    </div>
  );
}

export default function JoinPage() {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof FormData, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const today = new Date().toISOString().slice(0, 10);

  const canNext = () => {
    if (step === 1) return form.name.trim().length >= 2 && form.phone.trim().length >= 9;
    if (step === 2) return !!form.packagePreference;
    return true;
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("Submission failed");
      setSubmitted(true);
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-8 text-center">
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-full bg-primary/10 border-2 border-primary/40 flex items-center justify-center">
              <CheckCircle className="h-10 w-10 text-primary" />
            </div>
          </div>
          <div>
            <h1 className="text-3xl font-display font-bold text-primary tracking-wide">We'll See You Soon!</h1>
            <p className="mt-3 font-mono text-sm text-muted-foreground leading-relaxed">
              Your registration has been received, <span className="text-foreground font-bold">{form.name}</span>.<br />
              Our front desk team will review your details and get you set up shortly.
            </p>
          </div>
          <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 text-left space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">What Happens Next</div>
            {["Front desk reviews your application", "Your membership package is confirmed and payment processed", "You receive your access credential (QR/card/biometric)", "Start training!"].map((s, i) => (
              <div key={i} className="flex items-start gap-2.5 text-xs font-mono text-muted-foreground">
                <span className="flex-shrink-0 w-5 h-5 rounded-full border border-primary/40 bg-primary/10 text-primary text-[10px] flex items-center justify-center font-bold">{i + 1}</span>
                {s}
              </div>
            ))}
          </div>
          <p className="text-xs font-mono text-muted-foreground/50">You may now close this tab.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <div className="border-b border-border bg-card/80 px-6 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-sm bg-primary/10 border border-primary/30 flex items-center justify-center">
          <span className="text-primary font-display font-bold text-sm">iS</span>
        </div>
        <div>
          <div className="font-display font-bold text-foreground tracking-wide text-sm">iSHIELD GYM</div>
          <div className="text-[10px] font-mono text-muted-foreground tracking-widest uppercase">Membership Registration</div>
        </div>
      </div>

      <div className="flex-1 flex items-start justify-center p-6 pt-10">
        <div className="w-full max-w-lg space-y-6">

          {/* Step indicators */}
          <div className="flex items-center gap-0">
            {STEPS.map((s, i) => (
              <div key={s.num} className="flex items-center flex-1">
                <div className="flex flex-col items-center flex-1">
                  <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center text-xs font-mono font-bold transition-all ${
                    step > s.num ? "border-primary bg-primary text-black" :
                    step === s.num ? "border-primary text-primary bg-primary/10" :
                    "border-border text-muted-foreground/40"
                  }`}>
                    {step > s.num ? <CheckCircle className="h-4 w-4" /> : s.num}
                  </div>
                  <div className={`text-[9px] font-mono uppercase tracking-wider mt-1 text-center leading-tight ${step === s.num ? "text-primary" : "text-muted-foreground/40"}`}>
                    {s.label}
                  </div>
                </div>
                {i < STEPS.length - 1 && (
                  <div className={`h-px flex-1 mx-1 mb-4 transition-all ${step > s.num ? "bg-primary" : "bg-border"}`} />
                )}
              </div>
            ))}
          </div>

          {/* Form card */}
          <div className="border border-border bg-card rounded-sm p-6 space-y-5">

            {/* Step 1 — Personal Info */}
            {step === 1 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Personal Information</h2>
                <Field label="Full Name" value={form.name} onChange={(v) => set("name", v)} placeholder="Kwame Mensah" icon={<User className="h-3 w-3" />} required />
                <Field label="Phone Number" value={form.phone} onChange={(v) => set("phone", v)} type="tel" placeholder="024 123 4567" icon={<Phone className="h-3 w-3" />} required />
                <Field label="Email Address" value={form.email} onChange={(v) => set("email", v)} type="email" placeholder="kwame@email.com (optional)" icon={<Mail className="h-3 w-3" />} />
              </div>
            )}

            {/* Step 2 — Package */}
            {step === 2 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Choose a Package</h2>
                <div className="grid grid-cols-1 gap-3">
                  {PACKAGES.map((pkg) => {
                    const selected = form.packagePreference === pkg.name;
                    return (
                      <button key={pkg.name} onClick={() => set("packagePreference", pkg.name)}
                        className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/80"}`}>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className={`font-display font-bold text-sm ${selected ? "text-primary" : "text-foreground"}`}>{pkg.name}</div>
                            <div className="text-xs font-mono text-muted-foreground mt-0.5">{pkg.desc}</div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <div className={`font-display font-bold text-lg ${selected ? "text-primary" : "text-foreground"}`}>GH₵{pkg.price.toLocaleString()}</div>
                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ml-auto mt-1 ${selected ? "border-primary bg-primary/20" : "border-border"}`}>
                              {selected && <div className="w-2 h-2 rounded-full bg-primary" />}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" /> Preferred Start Date (optional)
                  </label>
                  <Input type="date" value={form.preferredStartDate} min={today}
                    onChange={(e) => set("preferredStartDate", e.target.value)}
                    className="bg-background border-border font-mono text-sm [color-scheme:dark] focus-visible:border-primary" />
                </div>
              </div>
            )}

            {/* Step 3 — Emergency Contact */}
            {step === 3 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Emergency Contact</h2>
                <p className="text-xs font-mono text-muted-foreground">Who should we contact in case of an emergency? (Optional but recommended)</p>
                <Field label="Contact Name" value={form.emergencyName} onChange={(v) => set("emergencyName", v)} placeholder="Ama Mensah" icon={<Heart className="h-3 w-3" />} />
                <Field label="Contact Phone" value={form.emergencyPhone} onChange={(v) => set("emergencyPhone", v)} type="tel" placeholder="054 987 6543" icon={<Phone className="h-3 w-3" />} />
              </div>
            )}

            {/* Step 4 — Review */}
            {step === 4 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Review & Submit</h2>
                <div className="space-y-3">
                  {[
                    { label: "Name", value: form.name },
                    { label: "Phone", value: form.phone },
                    { label: "Email", value: form.email || "—" },
                    { label: "Package", value: form.packagePreference || "—" },
                    { label: "Preferred Start", value: form.preferredStartDate ? new Date(form.preferredStartDate).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" }) : "Flexible" },
                    { label: "Emergency Contact", value: form.emergencyName ? `${form.emergencyName}${form.emergencyPhone ? " · " + form.emergencyPhone : ""}` : "—" },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-start gap-3 py-2 border-b border-border/50 last:border-0">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground w-28 flex-shrink-0 pt-0.5">{label}</span>
                      <span className="font-mono text-sm text-foreground">{value}</span>
                    </div>
                  ))}
                </div>

                {error && (
                  <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
                    <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
                  </div>
                )}

                <div className="border border-primary/10 bg-primary/3 rounded-sm p-3 text-xs font-mono text-muted-foreground">
                  By submitting, our front desk team will review your application and contact you shortly to complete payment and set up your access.
                </div>
              </div>
            )}
          </div>

          {/* Navigation buttons */}
          <div className="flex gap-3">
            {step > 1 && (
              <Button variant="outline" onClick={() => setStep((s) => s - 1)}
                className="flex-1 rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
                <ChevronLeft className="h-3.5 w-3.5 mr-1.5" /> Back
              </Button>
            )}
            {step < 4 ? (
              <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext()}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
                Next <ChevronRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={submitting}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-50">
                {submitting ? "Submitting…" : "Submit Registration"}
              </Button>
            )}
          </div>

          <p className="text-center text-[10px] font-mono text-muted-foreground/40">
            iSHIELD Gym & Fitness Center · Accra, Ghana
          </p>
        </div>
      </div>
    </div>
  );
}

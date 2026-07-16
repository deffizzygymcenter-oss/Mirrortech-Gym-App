import { useState } from "react";
import {
  CheckCircle, ChevronRight, ChevronLeft, User, Phone, Mail, Heart, Package, Calendar,
  AlertTriangle, Camera, RotateCcw, FileText, Stethoscope, Pill, ShieldAlert, Target,
  Users, UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { WebcamCapture } from "@/components/webcam-capture";
import { PACKAGES, usePackages, packageDesc } from "@/lib/packages-store";
import { DeffizzyLogo } from "@/components/deffizzy-logo";

const FITNESS_GOALS = ["Weight Loss", "Muscle Gain", "General Fitness", "Bodybuilding", "Rehabilitation"];

const TERMS_SECTIONS: { title: string; items: string[] }[] = [
  { title: "1. Membership", items: [
    "Membership becomes active only after full payment has been received.",
    "Membership cards remain the property of Deffizzy Gym and must be presented upon request.",
    "Lost membership cards should be reported immediately. Replacement cards may attract a fee.",
    "Memberships are strictly non-transferable.",
  ]},
  { title: "2. Payment Policy", items: [
    "Membership fees are non-refundable.",
    "Membership cannot be frozen, paused or suspended.",
    "Installment payments are not accepted unless approved by management.",
    "Failure to renew membership results in automatic suspension of gym access.",
  ]},
  { title: "3. Health & Safety", items: [
    "Members must disclose any medical conditions before training.",
    "Members exercise entirely at their own risk.",
    "Members should consult a physician before beginning any exercise programme.",
    "The gym accepts no responsibility for injuries arising from misuse of equipment or failure to follow staff instructions.",
    "Members must immediately report any injury or accident.",
  ]},
  { title: "4. Equipment Usage", items: [
    "Members must wipe equipment after use.",
    "Return all weights and accessories to their designated places.",
    "Do not drop weights unnecessarily.",
    "Do not misuse or intentionally damage equipment.",
    "Report faulty equipment immediately.",
  ]},
  { title: "5. Behaviour", items: [
    "Members must treat staff and other members respectfully.",
    "Foul language, intimidation, fighting or harassment will not be tolerated.",
    "Smoking, vaping, alcohol and illegal drugs are prohibited.",
    "Proper gym attire and clean athletic footwear are mandatory.",
    "Shirts and appropriate footwear must be worn at all times.",
  ]},
  { title: "6. Mobile Phones", items: [
    "Phone conversations should be brief and quiet.",
    "Playing music aloud is prohibited.",
    "Photography or video recording of other members without consent is prohibited.",
  ]},
  { title: "7. Personal Belongings", items: [
    "Members are responsible for their valuables.",
    "Deffizzy Gym is not liable for lost or stolen property.",
    "Lockers should be emptied after every workout.",
  ]},
  { title: "8. Guests", items: [
    "Guests are permitted only with management approval.",
    "Guest fees must be paid before entry.",
    "Guests must comply with all gym rules.",
  ]},
  { title: "9. Personal Trainers", items: [
    "External personal trainers are not permitted without written approval from management.",
  ]},
  { title: "10. Membership Suspension or Termination", items: [
    "Management reserves the right to suspend or terminate membership without refund for fighting, theft, harassment, intentional property damage, drug or alcohol abuse, threatening staff or members, or repeated violation of gym rules.",
  ]},
  { title: "11. Children", items: [
    "Children under 16 years are not permitted in the gym unless participating in an approved supervised programme.",
  ]},
  { title: "12. Lost & Found", items: [
    "Unclaimed items may be disposed of after 30 days.",
  ]},
  { title: "13. Liability Waiver", items: [
    "I acknowledge that participation in physical exercise carries inherent risks. I voluntarily assume all responsibility for any injury, illness or loss arising from my use of Deffizzy Gym facilities.",
  ]},
];

interface FormData {
  name: string;
  phone: string;
  email: string;
  packagePreference: string;
  preferredStartDate: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelationship: string;
  medicalConditions: string;
  currentMedication: string;
  allergies: string;
  bloodPressureHistory: string;
  heartCondition: string;
  doctorName: string;
  doctorPhone: string;
  fitnessGoals: string[];
  preferredWorkoutTime: string;
  termsAgreed: boolean;
  termsSignatureName: string;
  // Group / family
  primaryPayerRole: "primary" | "sub-member" | "";
  primaryPayerRef: string;
}

const EMPTY: FormData = {
  name: "", phone: "", email: "",
  packagePreference: "", preferredStartDate: "",
  emergencyName: "", emergencyPhone: "", emergencyRelationship: "",
  medicalConditions: "", currentMedication: "", allergies: "",
  bloodPressureHistory: "", heartCondition: "", doctorName: "", doctorPhone: "",
  fitnessGoals: [], preferredWorkoutTime: "",
  termsAgreed: false, termsSignatureName: "",
  primaryPayerRole: "", primaryPayerRef: "",
};

const STEPS = [
  { num: 1, label: "Personal" },
  { num: 2, label: "Package" },
  { num: 3, label: "Emergency" },
  { num: 4, label: "Health" },
  { num: 5, label: "Photo" },
  { num: 6, label: "Terms" },
  { num: 7, label: "Review" },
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
  usePackages();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(EMPTY);
  const [facePhoto, setFacePhoto] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof FormData>(k: K, v: FormData[K]) => setForm((f) => ({ ...f, [k]: v }));
  const today = new Date().toISOString().slice(0, 10);

  const toggleGoal = (goal: string) => {
    setForm((f) => ({
      ...f,
      fitnessGoals: f.fitnessGoals.includes(goal)
        ? f.fitnessGoals.filter((g) => g !== goal)
        : [...f.fitnessGoals, goal],
    }));
  };

  // Split packages into individual and group
  const individualPkgs = PACKAGES.filter((p) => p.packageType !== "group");
  const groupPkgs = PACKAGES.filter((p) => p.packageType === "group");
  const selectedPkg = PACKAGES.find((p) => p.name === form.packagePreference);
  const isGroupPkg = selectedPkg?.packageType === "group";

  const canNext = () => {
    if (step === 1) return form.name.trim().length >= 2 && form.phone.trim().length >= 9;
    if (step === 2) {
      if (!form.packagePreference) return false;
      if (isGroupPkg) {
        if (!form.primaryPayerRole) return false;
        if (form.primaryPayerRole === "sub-member" && form.primaryPayerRef.trim().length < 2) return false;
      }
      return true;
    }
    if (step === 5) return !!facePhoto;
    if (step === 6) return form.termsAgreed && form.termsSignatureName.trim().length >= 2;
    return true;
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          facePhoto,
          primaryPayerRole: isGroupPkg ? form.primaryPayerRole : "",
          primaryPayerRef: isGroupPkg && form.primaryPayerRole === "sub-member" ? form.primaryPayerRef : "",
        }),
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
          <div className="border border-primary/20 bg-primary/5 rounded-sm p-4 space-y-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Gym Rules &amp; Regulations</div>
            <p className="text-xs font-mono text-muted-foreground leading-relaxed">
              Download and keep a copy of the Deffizzy Gym Rules &amp; Regulations.
              Your email and WhatsApp will also receive them once your membership is approved.
            </p>
            <a
              href="/api/terms-and-conditions.png"
              download="Deffizzy-Gym-Rules-and-Regulations.png"
              className="inline-flex items-center gap-2 bg-primary text-black font-mono text-xs font-bold px-4 py-2 rounded-sm hover:bg-primary/90 transition-colors"
            >
              <FileText className="h-3.5 w-3.5" /> Download Rules &amp; Regulations
            </a>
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
        <DeffizzyLogo size="sm" />
        <div>
          <div className="font-display font-bold text-foreground tracking-wide text-sm">DEFFIZZY GYM</div>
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
                  <div className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-mono font-bold transition-all ${
                    step > s.num ? "border-primary bg-primary text-black" :
                    step === s.num ? "border-primary text-primary bg-primary/10" :
                    "border-border text-muted-foreground/40"
                  }`}>
                    {step > s.num ? <CheckCircle className="h-3.5 w-3.5" /> : s.num}
                  </div>
                  <div className={`text-[8px] font-mono uppercase tracking-wider mt-1 text-center leading-tight ${step === s.num ? "text-primary" : "text-muted-foreground/40"}`}>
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
              <div className="space-y-5">
                <h2 className="font-display font-bold text-foreground text-lg">Choose a Package</h2>

                {/* Individual plans */}
                {individualPkgs.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <User className="h-3 w-3" /> Individual Plans
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      {individualPkgs.map((pkg) => {
                        const selected = form.packagePreference === pkg.name;
                        return (
                          <button key={pkg.name} onClick={() => { set("packagePreference", pkg.name); set("primaryPayerRole", ""); set("primaryPayerRef", ""); }}
                            className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/80"}`}>
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <div className={`font-display font-bold text-sm ${selected ? "text-primary" : "text-foreground"}`}>{pkg.name}</div>
                                <div className="text-xs font-mono text-muted-foreground mt-0.5">{packageDesc(pkg)}</div>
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
                  </div>
                )}

                {/* Group / family plans */}
                {groupPkgs.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Users className="h-3 w-3 text-amber-400" />
                      <span className="text-amber-400">Group &amp; Family Plans</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      {groupPkgs.map((pkg) => {
                        const selected = form.packagePreference === pkg.name;
                        const sizeLabel = pkg.maxMembers
                          ? pkg.minMembers === pkg.maxMembers ? `${pkg.minMembers} members` : `${pkg.minMembers}–${pkg.maxMembers} members`
                          : `${pkg.minMembers}+ members`;
                        return (
                          <button key={pkg.name} onClick={() => { set("packagePreference", pkg.name); set("primaryPayerRole", ""); set("primaryPayerRef", ""); }}
                            className={`p-4 rounded-sm border text-left transition-all ${selected ? "bg-amber-400/5 border-amber-400/50" : "border-border hover:border-amber-400/20"}`}>
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <div className={`font-display font-bold text-sm ${selected ? "text-amber-400" : "text-foreground"}`}>{pkg.name}</div>
                                <div className="text-xs font-mono text-muted-foreground mt-0.5">{packageDesc(pkg)}</div>
                                <div className={`text-[10px] font-mono mt-1 ${selected ? "text-amber-400/70" : "text-muted-foreground/60"}`}>{sizeLabel}</div>
                              </div>
                              <div className="text-right flex-shrink-0">
                                <div className={`font-display font-bold text-lg ${selected ? "text-amber-400" : "text-foreground"}`}>GH₵{pkg.price.toLocaleString()}</div>
                                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ml-auto mt-1 ${selected ? "border-amber-400 bg-amber-400/20" : "border-border"}`}>
                                  {selected && <div className="w-2 h-2 rounded-full bg-amber-400" />}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Group role selection — shown when a group package is selected */}
                {isGroupPkg && (
                  <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-4 space-y-3">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
                      <Users className="h-3 w-3" /> Group Registration
                    </div>
                    <p className="text-xs font-mono text-muted-foreground">Are you the first person registering for this group, or are you joining an existing group?</p>
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        onClick={() => { set("primaryPayerRole", "primary"); set("primaryPayerRef", ""); }}
                        className={`flex items-center gap-3 p-3 rounded-sm border text-left transition-all ${form.primaryPayerRole === "primary" ? "bg-amber-400/10 border-amber-400/50" : "border-border hover:border-amber-400/20"}`}
                      >
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${form.primaryPayerRole === "primary" ? "border-amber-400" : "border-border"}`}>
                          {form.primaryPayerRole === "primary" && <div className="w-2 h-2 rounded-full bg-amber-400" />}
                        </div>
                        <div>
                          <div className={`font-mono text-xs font-bold ${form.primaryPayerRole === "primary" ? "text-amber-400" : "text-foreground"}`}>I am the Primary Payer</div>
                          <div className="font-mono text-[10px] text-muted-foreground mt-0.5">First to register — others will join under your name</div>
                        </div>
                        <UserCheck className={`h-4 w-4 ml-auto flex-shrink-0 ${form.primaryPayerRole === "primary" ? "text-amber-400" : "text-muted-foreground/30"}`} />
                      </button>
                      <button
                        onClick={() => set("primaryPayerRole", "sub-member")}
                        className={`flex items-center gap-3 p-3 rounded-sm border text-left transition-all ${form.primaryPayerRole === "sub-member" ? "bg-amber-400/10 border-amber-400/50" : "border-border hover:border-amber-400/20"}`}
                      >
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${form.primaryPayerRole === "sub-member" ? "border-amber-400" : "border-border"}`}>
                          {form.primaryPayerRole === "sub-member" && <div className="w-2 h-2 rounded-full bg-amber-400" />}
                        </div>
                        <div>
                          <div className={`font-mono text-xs font-bold ${form.primaryPayerRole === "sub-member" ? "text-amber-400" : "text-foreground"}`}>I'm joining an existing group</div>
                          <div className="font-mono text-[10px] text-muted-foreground mt-0.5">Someone else in my family or group is already registered</div>
                        </div>
                        <Users className={`h-4 w-4 ml-auto flex-shrink-0 ${form.primaryPayerRole === "sub-member" ? "text-amber-400" : "text-muted-foreground/30"}`} />
                      </button>
                    </div>

                    {/* Sub-member: ask for primary payer's phone or name */}
                    {form.primaryPayerRole === "sub-member" && (
                      <div className="space-y-1.5 pt-1">
                        <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                          <Phone className="h-3 w-3" /> Primary Payer's Phone Number or Full Name <span className="text-destructive">*</span>
                        </label>
                        <Input
                          value={form.primaryPayerRef}
                          onChange={(e) => set("primaryPayerRef", e.target.value)}
                          placeholder="e.g. 024 123 4567 or Kwame Mensah"
                          className="bg-background border-amber-400/30 font-mono text-sm focus-visible:border-amber-400"
                        />
                        <p className="text-[10px] font-mono text-muted-foreground/60">
                          Our staff will use this to link you to the correct primary payer at the front desk.
                        </p>
                      </div>
                    )}
                  </div>
                )}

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
                <Field label="Relationship" value={form.emergencyRelationship} onChange={(v) => set("emergencyRelationship", v)} placeholder="Spouse, Parent, Sibling…" icon={<Heart className="h-3 w-3" />} />
              </div>
            )}

            {/* Step 4 — Health & Fitness */}
            {step === 4 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Health & Fitness</h2>
                <p className="text-xs font-mono text-muted-foreground">All fields are optional but help us keep you safe while training.</p>
                <Field label="Medical Conditions" value={form.medicalConditions} onChange={(v) => set("medicalConditions", v)} placeholder="e.g. Asthma, diabetes…" icon={<Stethoscope className="h-3 w-3" />} />
                <Field label="Current Medication" value={form.currentMedication} onChange={(v) => set("currentMedication", v)} placeholder="e.g. None" icon={<Pill className="h-3 w-3" />} />
                <Field label="Allergies" value={form.allergies} onChange={(v) => set("allergies", v)} placeholder="e.g. None" icon={<ShieldAlert className="h-3 w-3" />} />
                <Field label="Blood Pressure History" value={form.bloodPressureHistory} onChange={(v) => set("bloodPressureHistory", v)} placeholder="e.g. Normal" icon={<Heart className="h-3 w-3" />} />
                <Field label="Heart Condition" value={form.heartCondition} onChange={(v) => set("heartCondition", v)} placeholder="e.g. None" icon={<Heart className="h-3 w-3" />} />
                <Field label="Doctor's Name" value={form.doctorName} onChange={(v) => set("doctorName", v)} placeholder="Dr. Osei" icon={<Stethoscope className="h-3 w-3" />} />
                <Field label="Doctor's Contact" value={form.doctorPhone} onChange={(v) => set("doctorPhone", v)} type="tel" placeholder="030 123 4567" icon={<Phone className="h-3 w-3" />} />
                <div className="space-y-1.5">
                  <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                    <Target className="h-3 w-3" /> Fitness Goals
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {FITNESS_GOALS.map((goal) => {
                      const selected = form.fitnessGoals.includes(goal);
                      return (
                        <button key={goal} onClick={() => toggleGoal(goal)}
                          className={`px-3 py-1.5 rounded-full border text-[11px] font-mono transition-all ${selected ? "bg-primary/10 border-primary text-primary" : "border-border text-muted-foreground hover:border-border/80"}`}>
                          {goal}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Field label="Preferred Workout Time" value={form.preferredWorkoutTime} onChange={(v) => set("preferredWorkoutTime", v)} placeholder="e.g. Mornings, Evenings…" icon={<Calendar className="h-3 w-3" />} />
              </div>
            )}

            {/* Step 5 — Face Photo */}
            {step === 5 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Take Your Photo</h2>
                <p className="text-xs font-mono text-muted-foreground">We use this for your membership ID and face recognition access. Please look straight at the camera in good lighting.</p>
                {showCamera ? (
                  <WebcamCapture
                    onCapture={(dataUrl) => { setFacePhoto(dataUrl); setShowCamera(false); }}
                    onCancel={() => setShowCamera(false)}
                  />
                ) : facePhoto ? (
                  <div className="space-y-3">
                    <div className="relative bg-black rounded-sm overflow-hidden aspect-video">
                      <img src={facePhoto} alt="Captured face" className="w-full h-full object-cover" />
                    </div>
                    <Button variant="outline" onClick={() => setShowCamera(true)}
                      className="w-full rounded-none border-border text-muted-foreground hover:text-primary hover:border-primary font-mono text-xs">
                      <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Retake Photo
                    </Button>
                  </div>
                ) : (
                  <Button onClick={() => setShowCamera(true)}
                    className="w-full rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs">
                    <Camera className="h-3.5 w-3.5 mr-1.5" /> Open Camera
                  </Button>
                )}
              </div>
            )}

            {/* Step 6 — Terms & Conditions */}
            {step === 6 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" /> Terms, Conditions & Gym Rules
                </h2>
                <div className="border border-border rounded-sm bg-background max-h-72 overflow-y-auto p-4 space-y-3">
                  {TERMS_SECTIONS.map((section) => (
                    <div key={section.title}>
                      <div className="font-mono text-xs font-bold text-foreground mb-1">{section.title}</div>
                      <ul className="space-y-1">
                        {section.items.map((item, i) => (
                          <li key={i} className="text-[11px] font-mono text-muted-foreground leading-relaxed pl-3 relative before:content-['•'] before:absolute before:left-0">
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-border/50">
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                      I confirm that I have read and understood the rules and regulations of Deffizzy Gym and Fitness Center and agree to abide by them.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 pt-1">
                  <Checkbox id="terms-agree" checked={form.termsAgreed} onCheckedChange={(v) => set("termsAgreed", v === true)} className="mt-0.5" />
                  <label htmlFor="terms-agree" className="text-xs font-mono text-foreground leading-relaxed cursor-pointer">
                    I have read and agree to the Terms, Conditions & Gym Rules above, including the liability waiver.
                  </label>
                </div>
                <Field label="Type Your Full Name as Signature" value={form.termsSignatureName} onChange={(v) => set("termsSignatureName", v)} placeholder="Kwame Mensah" icon={<User className="h-3 w-3" />} required />
              </div>
            )}

            {/* Step 7 — Review */}
            {step === 7 && (
              <div className="space-y-4">
                <h2 className="font-display font-bold text-foreground text-lg">Review & Submit</h2>
                <div className="space-y-3">
                  {[
                    { label: "Name", value: form.name },
                    { label: "Phone", value: form.phone },
                    { label: "Email", value: form.email || "—" },
                    { label: "Package", value: form.packagePreference || "—" },
                    ...(isGroupPkg ? [
                      { label: "Group Role", value: form.primaryPayerRole === "primary" ? "Primary Payer" : form.primaryPayerRole === "sub-member" ? "Sub-Member" : "—" },
                      ...(form.primaryPayerRole === "sub-member" ? [{ label: "Primary Payer Ref", value: form.primaryPayerRef || "—" }] : []),
                    ] : []),
                    { label: "Preferred Start", value: form.preferredStartDate ? new Date(form.preferredStartDate).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" }) : "Flexible" },
                    { label: "Emergency Contact", value: form.emergencyName ? `${form.emergencyName}${form.emergencyPhone ? " · " + form.emergencyPhone : ""}` : "—" },
                    { label: "Fitness Goals", value: form.fitnessGoals.length ? form.fitnessGoals.join(", ") : "—" },
                    { label: "Photo", value: facePhoto ? "Captured ✓" : "—" },
                    { label: "Terms Signed", value: form.termsAgreed ? `Yes — ${form.termsSignatureName}` : "Not yet" },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-start gap-3 py-2 border-b border-border/50 last:border-0">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground w-32 flex-shrink-0 pt-0.5">{label}</span>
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
                  By submitting, our front desk team will review your application and contact you shortly to complete payment and set up your access. A copy of your signed Terms & Conditions will be downloaded, emailed, and sent to your WhatsApp.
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
            {step < STEPS.length ? (
              <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext()}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-40">
                Next <ChevronRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={submitting || !form.termsAgreed}
                className="flex-1 rounded-none bg-primary text-black hover:bg-primary/90 font-mono text-xs disabled:opacity-50">
                {submitting ? "Submitting…" : "Submit Registration"}
              </Button>
            )}
          </div>

          <p className="text-center text-[10px] font-mono text-muted-foreground/40">
            Deffizzy Gym & Fitness Center · Accra, Ghana
          </p>
        </div>
      </div>
    </div>
  );
}

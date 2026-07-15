import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const TERMS_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: "1. Membership",
    items: [
      "Membership becomes active only after full payment has been received.",
      "Membership cards remain the property of Deffizzy Gym and must be presented upon request.",
      "Lost membership cards should be reported immediately. Replacement cards may attract a fee.",
      "Memberships are strictly non-transferable.",
    ],
  },
  {
    title: "2. Payment Policy",
    items: [
      "Membership fees are non-refundable.",
      "Membership cannot be frozen, paused or suspended.",
      "Installment payments are not accepted unless approved by management.",
      "Failure to renew membership results in automatic suspension of gym access.",
    ],
  },
  {
    title: "3. Health & Safety",
    items: [
      "Members must disclose any medical conditions before training.",
      "Members exercise entirely at their own risk.",
      "Members should consult a physician before beginning any exercise programme.",
      "The gym accepts no responsibility for injuries arising from misuse of equipment or failure to follow staff instructions.",
      "Members must immediately report any injury or accident.",
    ],
  },
  {
    title: "4. Equipment Usage",
    items: [
      "Members must wipe equipment after use.",
      "Return all weights and accessories to their designated places.",
      "Do not drop weights unnecessarily.",
      "Do not misuse or intentionally damage equipment.",
      "Report faulty equipment immediately.",
    ],
  },
  {
    title: "5. Behaviour",
    items: [
      "Members must treat staff and other members respectfully.",
      "Foul language, intimidation, fighting or harassment will not be tolerated.",
      "Smoking, vaping, alcohol and illegal drugs are prohibited.",
      "Proper gym attire and clean athletic footwear are mandatory.",
      "Shirts and appropriate footwear must be worn at all times.",
    ],
  },
  {
    title: "6. Mobile Phones",
    items: [
      "Phone conversations should be brief and quiet.",
      "Playing music aloud is prohibited.",
      "Photography or video recording of other members without consent is prohibited.",
    ],
  },
  {
    title: "7. Personal Belongings",
    items: [
      "Members are responsible for their valuables.",
      "Deffizzy Gym is not liable for lost or stolen property.",
      "Lockers should be emptied after every workout.",
    ],
  },
  {
    title: "8. Guests",
    items: [
      "Guests are permitted only with management approval.",
      "Guest fees must be paid before entry.",
      "Guests must comply with all gym rules.",
    ],
  },
  {
    title: "9. Personal Trainers",
    items: ["External personal trainers are not permitted without written approval from management."],
  },
  {
    title: "10. Membership Suspension or Termination",
    items: [
      "Management reserves the right to suspend or terminate membership without refund for: fighting, theft, harassment, intentional property damage, drug or alcohol abuse, threatening staff or members, or repeated violation of gym rules.",
    ],
  },
  {
    title: "11. Children",
    items: ["Children under 16 years are not permitted in the gym unless participating in an approved supervised programme."],
  },
  {
    title: "12. Lost & Found",
    items: ["Unclaimed items may be disposed of after 30 days."],
  },
  {
    title: "13. Liability Waiver",
    items: [
      "I acknowledge that participation in physical exercise carries inherent risks. I voluntarily assume all responsibility for any injury, illness or loss arising from my use of Deffizzy Gym facilities.",
    ],
  },
];

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const MAX_W = PAGE_W - MARGIN * 2;

interface Ctx {
  doc: PDFDocument;
  font: PDFFont;
  bold: PDFFont;
  page: PDFPage;
  y: number;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const attempt = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(attempt, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = attempt;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function newPage(ctx: Ctx): void {
  ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.y = PAGE_H - MARGIN;
}

function ensureSpace(ctx: Ctx, needed: number): void {
  if (ctx.y - needed < MARGIN) newPage(ctx);
}

function drawText(ctx: Ctx, text: string, opts: { size: number; font?: PDFFont; color?: ReturnType<typeof rgb>; gap?: number; indent?: number }): void {
  const font = opts.font ?? ctx.font;
  const color = opts.color ?? rgb(0.1, 0.1, 0.12);
  const indent = opts.indent ?? 0;
  const lines = wrapText(text, font, opts.size, MAX_W - indent);
  for (const line of lines) {
    ensureSpace(ctx, opts.size + 4);
    ctx.page.drawText(line, { x: MARGIN + indent, y: ctx.y, size: opts.size, font, color });
    ctx.y -= opts.size + 4;
  }
  ctx.y -= opts.gap ?? 2;
}

export interface TermsPdfData {
  name: string;
  phone: string;
  email: string;
  packagePreference: string;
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
  termsSignatureName: string;
  termsAcceptedAt: string;
}

export async function generateTermsPdf(data: TermsPdfData): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ctx: Ctx = { doc, font, bold, page: doc.addPage([PAGE_W, PAGE_H]), y: PAGE_H - MARGIN };

  drawText(ctx, "DEFFIZZY GYM & FITNESS CENTER", { size: 18, font: bold, color: rgb(0, 0.55, 0.55), gap: 2 });
  drawText(ctx, "Terms, Conditions & Gym Rules — Signed Member Agreement", { size: 11, font, color: rgb(0.35, 0.35, 0.4), gap: 14 });

  drawText(ctx, "Member Details", { size: 12, font: bold, gap: 4 });
  const fields: [string, string][] = [
    ["Name", data.name],
    ["Phone", data.phone],
    ["Email", data.email || "—"],
    ["Package", data.packagePreference || "—"],
    ["Emergency Contact", data.emergencyName ? `${data.emergencyName} (${data.emergencyRelationship || "n/a"}) — ${data.emergencyPhone}` : "—"],
    ["Medical Conditions", data.medicalConditions || "None declared"],
    ["Current Medication", data.currentMedication || "None declared"],
    ["Allergies", data.allergies || "None declared"],
    ["Blood Pressure History", data.bloodPressureHistory || "None declared"],
    ["Heart Condition", data.heartCondition || "None declared"],
    ["Doctor", data.doctorName ? `${data.doctorName} — ${data.doctorPhone || "n/a"}` : "—"],
    ["Fitness Goals", data.fitnessGoals.length ? data.fitnessGoals.join(", ") : "—"],
    ["Preferred Workout Time", data.preferredWorkoutTime || "—"],
  ];
  for (const [label, value] of fields) {
    drawText(ctx, `${label}: ${value}`, { size: 9.5, gap: 3 });
  }
  ctx.y -= 8;

  drawText(ctx, "Membership Rules", { size: 13, font: bold, gap: 8 });
  for (const section of TERMS_SECTIONS) {
    ensureSpace(ctx, 20);
    drawText(ctx, section.title, { size: 10.5, font: bold, gap: 3 });
    for (const item of section.items) {
      drawText(ctx, `•  ${item}`, { size: 9.5, indent: 8, gap: 3 });
    }
    ctx.y -= 4;
  }

  ensureSpace(ctx, 90);
  ctx.y -= 6;
  drawText(ctx, "Member Declaration", { size: 12, font: bold, gap: 4 });
  drawText(
    ctx,
    "I confirm that I have read and understood the rules and regulations of Deffizzy Gym and Fitness Center and agree to abide by them.",
    { size: 9.5, gap: 8 }
  );
  drawText(ctx, `Signed by: ${data.termsSignatureName}`, { size: 10, font: bold, gap: 3 });
  drawText(ctx, `Date: ${data.termsAcceptedAt}`, { size: 10, gap: 3 });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

import { pgTable, text, numeric, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";

export interface RenewalEntry {
  date: string;
  oldEndDate: string;
  newEndDate: string;
  packageName: string;
  paymentAmount: number;
  paymentMethod: string;
  paymentRef: string;
  approvedBy?: string;
}

export const membersTable = pgTable("members", {
  id:              text("id").primaryKey(),
  employeeNo:      text("employee_no").notNull().unique(),
  name:            text("name").notNull().default(""),
  phone:           text("phone").notNull().default(""),
  email:           text("email").notNull().default(""),
  emergencyName:   text("emergency_name").notNull().default(""),
  emergencyPhone:  text("emergency_phone").notNull().default(""),
  packageName:     text("package_name").notNull().default(""),
  startDate:       text("start_date").notNull().default(""),
  endDate:         text("end_date").notNull().default(""),
  credentialType:  text("credential_type").notNull().default("qr"),
  paymentMethod:   text("payment_method").notNull().default(""),
  paymentAmount:   numeric("payment_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  registrationFeeCharged: numeric("registration_fee_charged", { precision: 12, scale: 2 }),
  paymentRef:      text("payment_ref").notNull().default(""),
  paymentDate:     text("payment_date").notNull().default(""),
  cardNo:          text("card_no"),
  hasFaceEnrolled: boolean("has_face_enrolled").notNull().default(false),
  hasFingerprintEnrolled: boolean("has_fingerprint_enrolled").notNull().default(false),
  lastSyncedAt:    text("last_synced_at"),
  photoUrl:        text("photo_url"),
  emergencyRelationship: text("emergency_relationship").notNull().default(""),
  medicalConditions:     text("medical_conditions").notNull().default(""),
  currentMedication:     text("current_medication").notNull().default(""),
  allergies:             text("allergies").notNull().default(""),
  bloodPressureHistory:  text("blood_pressure_history").notNull().default(""),
  heartCondition:        text("heart_condition").notNull().default(""),
  doctorName:            text("doctor_name").notNull().default(""),
  doctorPhone:           text("doctor_phone").notNull().default(""),
  fitnessGoals:          text("fitness_goals").array().notNull().default([]),
  preferredWorkoutTime:  text("preferred_workout_time").notNull().default(""),
  facePhotoUrl:          text("face_photo_url"),
  termsAcceptedAt:       timestamp("terms_accepted_at", { withTimezone: true }),
  termsSignatureName:    text("terms_signature_name").notNull().default(""),
  termsPdfUrl:           text("terms_pdf_url"),
  dateOfBirth:     text("date_of_birth").notNull().default(""),
  renewalHistory:  jsonb("renewal_history").$type<RenewalEntry[]>().notNull().default([]),
  // ── Group / family membership ──────────────────────────────────────────────
  // groupId: the shared ID for all members in a group (set to the primary payer's own `id`).
  // primaryPayerId: points to the primary payer's `id`; NULL means this member IS the primary payer.
  groupId:         text("group_id"),
  primaryPayerId:  text("primary_payer_id"),
  enrolledBy:      text("enrolled_by"),
  // ── Paystack integration ────────────────────────────────────────────────────
  paystackCustomerCode:     text("paystack_customer_code"),
  paystackSubscriptionCode: text("paystack_subscription_code"),
  paystackPlanCode:         text("paystack_plan_code"),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true }),
});

export type Member = typeof membersTable.$inferSelect;
export type InsertMember = typeof membersTable.$inferInsert;

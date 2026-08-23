import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const applicationsTable = pgTable("applications", {
  id:                     text("id").primaryKey(),
  status:                 text("status").$type<"pending" | "approved" | "declined">().notNull().default("pending"),
  submittedAt:            timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:              timestamp("updated_at", { withTimezone: true }),
  name:                   text("name").notNull(),
  phone:                  text("phone").notNull().default(""),
  email:                  text("email").notNull().default(""),
  packagePreference:      text("package_preference").notNull().default(""),
  preferredStartDate:     text("preferred_start_date").notNull().default(""),
  emergencyName:          text("emergency_name").notNull().default(""),
  emergencyPhone:         text("emergency_phone").notNull().default(""),
  emergencyRelationship:  text("emergency_relationship").notNull().default(""),
  medicalConditions:      text("medical_conditions").notNull().default(""),
  currentMedication:      text("current_medication").notNull().default(""),
  allergies:              text("allergies").notNull().default(""),
  bloodPressureHistory:   text("blood_pressure_history").notNull().default(""),
  heartCondition:         text("heart_condition").notNull().default(""),
  doctorName:             text("doctor_name").notNull().default(""),
  doctorPhone:            text("doctor_phone").notNull().default(""),
  fitnessGoals:           text("fitness_goals").array().notNull().default([]),
  preferredWorkoutTime:   text("preferred_workout_time").notNull().default(""),
  facePhotoUrl:           text("face_photo_url"),
  termsAcceptedAt:        timestamp("terms_accepted_at", { withTimezone: true }),
  termsSignatureName:     text("terms_signature_name").notNull().default(""),
  termsPdfUrl:            text("terms_pdf_url"),
  employeeNo:             text("employee_no"),
  credentialType:         text("credential_type"),
  startDate:              text("start_date"),
  endDate:                text("end_date"),
  paymentMethod:          text("payment_method"),
  paymentAmount:          numeric("payment_amount", { precision: 12, scale: 2 }),
  paymentRef:             text("payment_ref"),
  registrationFeeCharged: numeric("registration_fee_charged", { precision: 12, scale: 2 }),
  // ── Group / family membership ──────────────────────────────────────────────
  // primaryPayerRole: 'primary' = this person pays for the group,
  //                   'sub-member' = joining an existing group.
  // primaryPayerRef: the phone number OR full name the applicant typed for their primary payer.
  primaryPayerRole:       text("primary_payer_role"),
  primaryPayerRef:        text("primary_payer_ref"),
  approvedBy:             text("approved_by"),
  // ── Self-service renewal requests ─────────────────────────────────────────
  // When set, this application is a renewal request for an existing member.
  // On approval the existing member is renewed instead of a new member being created.
  renewalMemberId:        text("renewal_member_id"),
});

export type Application = typeof applicationsTable.$inferSelect;
export type InsertApplication = typeof applicationsTable.$inferInsert;

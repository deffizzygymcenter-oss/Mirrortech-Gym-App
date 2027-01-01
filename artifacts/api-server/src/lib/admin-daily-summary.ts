import cron, { type ScheduledTask } from "node-cron";
import {
  applicationsTable,
  db,
  membersTable,
} from "@workspace/db";
import { logger } from "./logger.js";
import { getGymName, getSmsSenderId } from "./notifications.js";
import { isSmsConfigured, sendSms } from "./sms.js";
import {
  buildDailyMembershipSummary,
  DAILY_SUMMARY_TIMEZONE,
  formatDailyMembershipSummary,
  getAccraDateKey,
  splitDailySummarySms,
} from "./daily-membership-summary.js";

const DEFAULT_HOUR = 22;
const DEFAULT_MINUTE = 0;

let dailySummaryTask: ScheduledTask | null = null;

function readClockValue(name: string, fallback: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer from 0 to ${max}`);
  const value = Number(raw);
  if (value < 0 || value > max) {
    throw new Error(`${name} must be an integer from 0 to ${max}`);
  }
  return value;
}

export async function runAdminDailySummary(date = getAccraDateKey()): Promise<{
  date: string;
  newMemberCount: number;
  renewalCount: number;
  totalRevenueCents: number;
  smsParts: number;
}> {
  const recipient = process.env.ADMIN_SMS_PHONE?.trim();
  if (!recipient) throw new Error("ADMIN_SMS_PHONE is not configured");
  if (!isSmsConfigured()) throw new Error("Arkesel SMS is not configured");

  const [memberRows, applicationRows] = await Promise.all([
    db.select({
      id: membersTable.id,
      employeeNo: membersTable.employeeNo,
      name: membersTable.name,
      phone: membersTable.phone,
      paymentAmount: membersTable.paymentAmount,
      createdAt: membersTable.createdAt,
      renewalHistory: membersTable.renewalHistory,
    }).from(membersTable),
    db.select({
      status: applicationsTable.status,
      employeeNo: applicationsTable.employeeNo,
      name: applicationsTable.name,
      phone: applicationsTable.phone,
      paymentAmount: applicationsTable.paymentAmount,
      updatedAt: applicationsTable.updatedAt,
      renewalMemberId: applicationsTable.renewalMemberId,
    }).from(applicationsTable),
  ]);

  const summary = buildDailyMembershipSummary(memberRows, applicationRows, date);
  const report = formatDailyMembershipSummary(summary, await getGymName());
  const parts = splitDailySummarySms(report);
  const senderId = await getSmsSenderId();

  for (let index = 0; index < parts.length; index++) {
    const result = await sendSms(
      recipient,
      parts[index],
      senderId,
      `admin-daily-summary-${date}-${index + 1}`,
    );
    if (!result.ok) {
      throw new Error(`Arkesel rejected daily summary part ${index + 1}/${parts.length}: ${result.error ?? "unknown error"}`);
    }
  }

  logger.info({
    date,
    newMemberCount: summary.newMembers.length,
    renewalCount: summary.renewedMembers.length,
    totalRevenueCents: summary.totalRevenueCents,
    smsParts: parts.length,
  }, "Admin daily membership summary sent");

  return {
    date,
    newMemberCount: summary.newMembers.length,
    renewalCount: summary.renewedMembers.length,
    totalRevenueCents: summary.totalRevenueCents,
    smsParts: parts.length,
  };
}

export function initAdminDailySummaryScheduler(): void {
  if (dailySummaryTask) {
    dailySummaryTask.stop();
    dailySummaryTask = null;
  }

  if (!process.env.ADMIN_SMS_PHONE?.trim()) {
    logger.warn("Admin daily summary scheduler is disabled because ADMIN_SMS_PHONE is not configured");
    return;
  }
  if (!isSmsConfigured()) {
    logger.warn("Admin daily summary scheduler is disabled because Arkesel SMS is not configured");
    return;
  }

  let hour: number;
  let minute: number;
  try {
    hour = readClockValue("ADMIN_DAILY_SUMMARY_HOUR", DEFAULT_HOUR, 23);
    minute = readClockValue("ADMIN_DAILY_SUMMARY_MINUTE", DEFAULT_MINUTE, 59);
  } catch (error) {
    logger.error({ err: error }, "Admin daily summary scheduler has invalid time settings");
    return;
  }

  const expression = `${minute} ${hour} * * *`;
  if (!cron.validate(expression)) {
    logger.error({ expression }, "Admin daily summary scheduler has an invalid cron expression");
    return;
  }

  dailySummaryTask = cron.schedule(expression, async () => {
    try {
      await runAdminDailySummary();
    } catch (error) {
      logger.error({ err: error }, "Admin daily membership summary failed");
    }
  }, {
    timezone: DAILY_SUMMARY_TIMEZONE,
    name: "admin-daily-membership-summary",
  });

  logger.info({
    hour,
    minute,
    timezone: DAILY_SUMMARY_TIMEZONE,
  }, "Admin daily summary scheduler started");
}

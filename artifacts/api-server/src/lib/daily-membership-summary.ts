import { ARKESEL_UNICODE_SMS_MAX_CHARACTERS } from "@workspace/api-zod";

export const DAILY_SUMMARY_TIMEZONE = "Africa/Accra";

export interface DailySummaryMember {
  id: string;
  employeeNo: string;
  name: string;
  phone: string;
  paymentAmount: string | number | null;
  createdAt: Date | string;
  renewalHistory: unknown;
}

export interface DailySummaryApplication {
  status: string;
  employeeNo: string | null;
  name: string;
  phone: string;
  paymentAmount: string | number | null;
  updatedAt: Date | string | null;
  renewalMemberId: string | null;
}

export interface DailySummaryPerson {
  id: string;
  name: string;
  phone: string;
}

export interface DailyMembershipSummary {
  date: string;
  newMembers: DailySummaryPerson[];
  renewedMembers: DailySummaryPerson[];
  newRevenueCents: number;
  renewalRevenueCents: number;
  totalRevenueCents: number;
}

interface RenewalRecord {
  date?: unknown;
  paymentAmount?: unknown;
}

interface PersonWithAmount extends DailySummaryPerson {
  amountCents: number;
}

function dateKeyAtAccra(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DAILY_SUMMARY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getAccraDateKey(value: Date = new Date()): string {
  return dateKeyAtAccra(value);
}

function dateKeyForStoredValue(value: Date | string | null | undefined): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : dateKeyAtAccra(value);
  }

  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : dateKeyAtAccra(parsed);
}

function toCents(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;
}

function safeContactText(value: string | null | undefined, fallback: string): string {
  const safe = (value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return safe || fallback;
}

function sortPeople(people: PersonWithAmount[]): PersonWithAmount[] {
  return people.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export function buildDailyMembershipSummary(
  members: DailySummaryMember[],
  applications: DailySummaryApplication[],
  date: string,
): DailyMembershipSummary {
  const membersByEmployeeNo = new Map(
    members
      .filter((member) => member.employeeNo.trim())
      .map((member) => [member.employeeNo.trim(), member]),
  );
  const renewalEntriesByMember = new Map<string, RenewalRecord[]>();

  for (const member of members) {
    const entries = Array.isArray(member.renewalHistory)
      ? (member.renewalHistory as RenewalRecord[])
      : [];
    const todaysEntries = entries.filter((entry) => dateKeyForStoredValue(
      typeof entry.date === "string" || entry.date instanceof Date ? entry.date : null,
    ) === date);
    if (todaysEntries.length) renewalEntriesByMember.set(member.id, todaysEntries);
  }

  const newMembersById = new Map<string, PersonWithAmount>();
  const approvedNewEmployeeNos = new Set<string>();

  for (const application of applications) {
    const employeeNo = application.employeeNo?.trim();
    if (
      application.status !== "approved" ||
      application.renewalMemberId ||
      !employeeNo ||
      dateKeyForStoredValue(application.updatedAt) !== date
    ) {
      continue;
    }

    approvedNewEmployeeNos.add(employeeNo);
    const member = membersByEmployeeNo.get(employeeNo);
    if (!member || newMembersById.has(member.id)) continue;

    const amount = application.paymentAmount == null && !renewalEntriesByMember.has(member.id)
      ? member.paymentAmount
      : application.paymentAmount;
    newMembersById.set(member.id, {
      id: member.id,
      name: safeContactText(member.name, "Unknown member"),
      phone: safeContactText(member.phone, "Phone not recorded"),
      amountCents: toCents(amount),
    });
  }

  for (const member of members) {
    const employeeNo = member.employeeNo.trim();
    if (
      dateKeyForStoredValue(member.createdAt) !== date ||
      newMembersById.has(member.id) ||
      (employeeNo && approvedNewEmployeeNos.has(employeeNo))
    ) {
      continue;
    }

    // A same-day renewal overwrites the member row's current payment amount.
    // Do not count that amount again as new-registration revenue.
    const amount = renewalEntriesByMember.has(member.id) ? 0 : member.paymentAmount;
    newMembersById.set(member.id, {
      id: member.id,
      name: safeContactText(member.name, "Unknown member"),
      phone: safeContactText(member.phone, "Phone not recorded"),
      amountCents: toCents(amount),
    });
  }

  const renewedMembersById = new Map<string, PersonWithAmount>();
  for (const member of members) {
    const entries = renewalEntriesByMember.get(member.id);
    if (!entries) continue;

    renewedMembersById.set(member.id, {
      id: member.id,
      name: safeContactText(member.name, "Unknown member"),
      phone: safeContactText(member.phone, "Phone not recorded"),
      amountCents: entries.reduce((sum, entry) => sum + toCents(entry.paymentAmount), 0),
    });
  }

  const newPeople = sortPeople([...newMembersById.values()]);
  const renewedPeople = sortPeople([...renewedMembersById.values()]);
  const newRevenueCents = newPeople.reduce((sum, person) => sum + person.amountCents, 0);
  const renewalRevenueCents = renewedPeople.reduce((sum, person) => sum + person.amountCents, 0);

  return {
    date,
    newMembers: newPeople.map(({ id, name, phone }) => ({ id, name, phone })),
    renewedMembers: renewedPeople.map(({ id, name, phone }) => ({ id, name, phone })),
    newRevenueCents,
    renewalRevenueCents,
    totalRevenueCents: newRevenueCents + renewalRevenueCents,
  };
}

function formatGhs(cents: number): string {
  return new Intl.NumberFormat("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

function formatDateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, 12));
  return value.toLocaleDateString("en-GH", {
    timeZone: DAILY_SUMMARY_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function wrapLine(line: string, maxLength: number): string[] {
  const result: string[] = [];
  let remaining = line;

  while (remaining.length > maxLength) {
    const characters = Array.from(remaining);
    let length = 0;
    let count = 0;
    let lastSpace = 0;

    for (const character of characters) {
      if (length + character.length > maxLength) break;
      length += character.length;
      count++;
      if (/\s/.test(character)) lastSpace = count;
    }

    const cutAt = lastSpace || count || 1;
    result.push(characters.slice(0, cutAt).join("").trimEnd());
    remaining = characters.slice(cutAt).join("").trimStart();
  }

  if (remaining || result.length === 0) result.push(remaining);
  return result;
}

export function formatDailyMembershipSummary(
  summary: DailyMembershipSummary,
  gymName: string,
): string {
  const newLines = summary.newMembers.length
    ? summary.newMembers.map((person) =>
        `- ${safeContactText(person.name, "Unknown member")} | ${safeContactText(person.phone, "Phone not recorded")}`,
      )
    : ["- None"];
  const renewalLines = summary.renewedMembers.length
    ? summary.renewedMembers.map((person) =>
        `- ${safeContactText(person.name, "Unknown member")} | ${safeContactText(person.phone, "Phone not recorded")}`,
      )
    : ["- None"];

  return [
    `${safeContactText(gymName, "Gym")} daily report`,
    `Date: ${formatDateLabel(summary.date)}`,
    `New memberships: ${summary.newMembers.length} people | GHS ${formatGhs(summary.newRevenueCents)}`,
    `Renewals: ${summary.renewedMembers.length} people | GHS ${formatGhs(summary.renewalRevenueCents)}`,
    `Total received: GHS ${formatGhs(summary.totalRevenueCents)}`,
    "",
    "New members:",
    ...newLines,
    "",
    "Renewed members:",
    ...renewalLines,
  ].join("\n");
}

export function splitDailySummarySms(
  message: string,
  maxCharacters = ARKESEL_UNICODE_SMS_MAX_CHARACTERS,
): string[] {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 32) {
    throw new Error("SMS part limit must be an integer of at least 32 characters");
  }

  const bodyLimit = maxCharacters - 24;
  const lines = message.split("\n").flatMap((line) => wrapLine(line, bodyLimit));
  const bodies: string[] = [];
  let current = "";

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > bodyLimit && current) {
      bodies.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current || bodies.length === 0) bodies.push(current);

  return bodies.map((body, index) => `Part ${index + 1}/${bodies.length}\n${body}`);
}

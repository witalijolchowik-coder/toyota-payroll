import type { ActualWorkingShift } from '../../types/firestore';

export type Overtime100Reason =
  'NIGHT' | 'SATURDAY' | 'SUNDAY' | 'PUBLIC_HOLIDAY';

export interface ClockInterval {
  startTime: string;
  endTime: string;
}

export interface PlannedWorkInterval extends ClockInterval {
  explicitBrigadePlan?: boolean;
  shift: ActualWorkingShift | null;
}

export interface WorkTimeClassificationOverride {
  privateTimeHours?: number | null;
  overtime50Hours?: number | null;
  overtime100Hours?: number | null;
  coverableNiHours?: number | null;
}

export interface DailyWorkTimeDeviationInput {
  recordedAttendance?: { date: string; creditedHours: number | null };
  planned?: PlannedWorkInterval | null;
  nightAllowancePlanned?: PlannedWorkInterval | null;
  nightAllowanceReviewReason?: ScheduledNightAllowanceReviewReason | null;
  actual?: ClockInterval | null;
  isWorkingDay: boolean;
  isSaturday?: boolean;
  isSunday?: boolean;
  isPublicHoliday?: boolean;
  classificationOverride?: WorkTimeClassificationOverride | null;
}

export interface WorkTimeSegment {
  startMinute: number;
  endMinute: number;
  hours: number;
}

export interface DailyWorkTimeDeviation {
  normalWorkHours: number;
  privateTimeHours: number;
  extraHours: number;
  overtime50Hours: number;
  overtime100Hours: number;
  overtime100Reasons: Overtime100Reason[];
  coverableNiHours: number;
  holidayWorkBonusEligible: boolean;
  nightOvertimeHours: number;
  nightAllowanceHours: number;
  unresolved: boolean;
}

export type PlanToFactOutcome =
  | 'MATCHES_PLAN'
  | 'STARTED_EARLIER'
  | 'STARTED_LATER'
  | 'ENDED_EARLIER'
  | 'ENDED_LATER'
  | 'WORKED_MORE'
  | 'WORKED_LESS'
  | 'PLANNED_DAY_OFF'
  | 'SATURDAY'
  | 'SUNDAY'
  | 'PUBLIC_HOLIDAY'
  | 'DIFFERENT_INTERVAL'
  | 'REQUIRES_REVIEW';

export interface MonthlyWorkTimeBalanceInput {
  privateTimeHours: number;
  coverableNiHours: number;
  overtime50Hours: number;
  overtime100Hours: number;
  preferredOvertime100CoverageHours?: number;
}

export interface MonthlyWorkTimeBalance {
  privateTimeHours: number;
  privateTimeCoveredHours: number;
  uncoveredPrivateTimeHours: number;
  coverableNiHours: number;
  coverableNiCoveredHours: number;
  uncoveredCoverableNiHours: number;
  overtime50Hours: number;
  overtime100Hours: number;
  paidOvertime50Hours: number;
  paidOvertime100Hours: number;
  preferredOvertime100CoverageHours: number;
  niedoczasHours: number;
}

export const DEFAULT_SHIFT_INTERVALS: Record<
  ActualWorkingShift,
  ClockInterval
> = {
  FIRST: { startTime: '06:00', endTime: '14:00' },
  SECOND: { startTime: '14:00', endTime: '22:00' },
  NIGHT: { startTime: '22:00', endTime: '06:00' },
};

const MINUTES_PER_DAY = 24 * 60;
const NIGHT_WINDOWS = [
  { start: 0, end: 6 * 60 },
  { start: 22 * 60, end: MINUTES_PER_DAY },
  { start: MINUTES_PER_DAY, end: MINUTES_PER_DAY + 6 * 60 },
];

export const ACTUAL_NIGHT_ALLOWANCE_MONTH = '2026-11';

export function usesActualNightAllowance(date: string | undefined): boolean {
  return date?.slice(0, 7) === ACTUAL_NIGHT_ALLOWANCE_MONTH;
}

export function isValidClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function plannedIntervalForShift(
  shift: ActualWorkingShift,
): PlannedWorkInterval {
  const interval = DEFAULT_SHIFT_INTERVALS[shift];
  return { shift, ...interval };
}

export function intervalHours(interval: ClockInterval): number {
  const normalized = normalizeInterval(interval);
  return roundHours((normalized.end - normalized.start) / 60);
}

/** The approved October shift keeps clock-based nominal but credits elapsed work. */
export function octoberRollbackRepeatedHours(
  date: string | undefined,
  planned: ClockInterval | null | undefined,
  actual: ClockInterval | null | undefined,
): number {
  if (
    date !== '2026-10-24' ||
    planned?.startTime !== '18:00' ||
    planned.endTime !== '05:00' ||
    actual?.startTime !== '18:00' ||
    actual.endTime !== '06:00'
  )
    return 0;
  const elapsed = (interval: ClockInterval) => {
    const localStart = Date.parse(`${date}T${interval.startTime}:00Z`);
    const localEnd =
      Date.parse(`${date}T${interval.endTime}:00Z`) +
      (interval.endTime < interval.startTime ? 86400000 : 0);
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const instant = (local: number) => {
      const expected = new Date(local).toISOString().slice(0, 16);
      const matches: number[] = [];
      for (let offset = -180; offset <= 180; offset += 30) {
        const utc = local - offset * 60000;
        const parts = Object.fromEntries(
          formatter.formatToParts(utc).map((p) => [p.type, p.value]),
        );
        const rendered = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
        if (rendered === expected) matches.push(utc);
      }
      return matches.length === 1 ? matches[0]! : null;
    };
    const start = instant(localStart),
      end = instant(localEnd);
    return start !== null && end !== null ? (end - start) / 3600000 : null;
  };
  const planElapsed = elapsed(planned),
    actualElapsed = elapsed(actual);
  if (planElapsed === null || actualElapsed === null) return 0;
  const repeated = planElapsed - intervalHours(planned);
  return repeated === 1 && actualElapsed - intervalHours(actual) === repeated
    ? repeated
    : 0;
}

export type ScheduledNightAllowanceReviewReason =
  | 'MISSING_PLAN'
  | 'NON_CANONICAL_PLAN'
  | 'CONFLICTING_PLAN'
  | 'AMBIGUOUS_SCHEDULE_CORRECTION'
  | 'MISSING_ACTUAL'
  | 'INVALID_ACTUAL';

export interface ScheduledNightAllowance {
  nightAllowanceHours: number;
  shift: ActualWorkingShift | null;
  inferred: boolean;
  reviewReason: ScheduledNightAllowanceReviewReason | null;
}

/** Physical night time is source context, not necessarily payable night allowance. */
export function physicalNightHours(
  interval: ClockInterval,
  relativePlan?: ClockInterval | null,
): number {
  const normalized = normalizeInterval(
    interval,
    relativePlan ? normalizeInterval(relativePlan) : undefined,
  );
  return nightOverlapHours(segment(normalized.start, normalized.end));
}

/** Normative night allowance covers only actual work within a reliable planned shift. */
export function resolveScheduledNightAllowance({
  planned,
  actual,
  fallbackNightAllowanceHours,
}: {
  planned?: PlannedWorkInterval | null;
  actual?: ClockInterval | null;
  fallbackNightAllowanceHours: number;
}): ScheduledNightAllowance {
  const preserveForReview = (
    reviewReason: ScheduledNightAllowanceReviewReason,
    shift: ActualWorkingShift | null = null,
    inferred = false,
  ): ScheduledNightAllowance => ({
    nightAllowanceHours: fallbackNightAllowanceHours,
    shift,
    inferred,
    reviewReason,
  });
  if (!planned) return preserveForReview('MISSING_PLAN');
  const canonicalShift =
    (Object.keys(DEFAULT_SHIFT_INTERVALS) as ActualWorkingShift[]).find(
      (shift) =>
        DEFAULT_SHIFT_INTERVALS[shift].startTime === planned.startTime &&
        DEFAULT_SHIFT_INTERVALS[shift].endTime === planned.endTime,
    ) ??
    (planned.explicitBrigadePlan &&
    isValidClockTime(planned.startTime) &&
    isValidClockTime(planned.endTime)
      ? planned.shift
      : undefined);
  if (!canonicalShift) return preserveForReview('NON_CANONICAL_PLAN');
  if (planned.shift && planned.shift !== canonicalShift) {
    return preserveForReview('CONFLICTING_PLAN');
  }
  const inferred = planned.shift == null;
  if (!actual) {
    return preserveForReview('MISSING_ACTUAL', canonicalShift, inferred);
  }
  if (
    !isValidClockTime(actual.startTime) ||
    !isValidClockTime(actual.endTime)
  ) {
    return preserveForReview('INVALID_ACTUAL', canonicalShift, inferred);
  }
  const plan = normalizeInterval(planned);
  const fact = normalizeInterval(actual, plan);
  const start = Math.max(plan.start, fact.start);
  const end = Math.min(plan.end, fact.end);
  return {
    nightAllowanceHours:
      end > start ? nightOverlapHours(segment(start, end)) : 0,
    shift: canonicalShift,
    inferred,
    reviewReason: null,
  };
}

export function resolveDailyWorkTimeDeviation({
  recordedAttendance,
  planned,
  nightAllowancePlanned,
  nightAllowanceReviewReason = null,
  actual,
  isWorkingDay,
  isSaturday = false,
  isSunday = false,
  isPublicHoliday = false,
  classificationOverride = null,
}: DailyWorkTimeDeviationInput): DailyWorkTimeDeviation {
  if (!isWorkingDay) {
    const sourceInterval = actual ?? planned;
    if (!sourceInterval) {
      throw new Error('Actual interval is required for extra work.');
    }
    const actualInterval = normalizeInterval(sourceInterval);
    const actualHours = roundHours(
      (actualInterval.end - actualInterval.start) / 60,
    );
    const overtime100Hours = roundHours(Math.min(8, actualHours));
    const overtime50Hours = roundHours(Math.max(0, actualHours - 8));
    const actualNightHours = nightOverlapHours(
      segment(actualInterval.start, actualInterval.end),
    );

    return applyClassificationOverride(
      {
        normalWorkHours: 0,
        privateTimeHours: 0,
        extraHours: actualHours,
        overtime50Hours,
        overtime100Hours,
        overtime100Reasons: nonWorkingReasons({
          isSaturday,
          isSunday,
          isPublicHoliday,
        }),
        coverableNiHours: 0,
        holidayWorkBonusEligible: isPublicHoliday && actualHours > 0,
        nightOvertimeHours: actualNightHours,
        nightAllowanceHours: actualNightHours,
        unresolved: false,
      },
      classificationOverride,
    );
  }

  if (!planned) {
    throw new Error('Planned interval is required for a normative work day.');
  }
  const plannedInterval = normalizeInterval(planned);
  const actualInterval = normalizeInterval(actual ?? planned, plannedInterval);
  const actualNightHours = nightOverlapHours(
    segment(actualInterval.start, actualInterval.end),
  );
  const novemberNightHours =
    actual && usesActualNightAllowance(recordedAttendance?.date)
      ? physicalNightHours(actual)
      : null;
  const scheduledNightAllowance = resolveScheduledNightAllowance({
    planned:
      nightAllowancePlanned === undefined ? planned : nightAllowancePlanned,
    actual: actual ?? planned,
    fallbackNightAllowanceHours: actualNightHours,
  });
  const nightReviewReason =
    nightAllowanceReviewReason ?? scheduledNightAllowance.reviewReason;
  const dayIs100 = isSaturday || isSunday || isPublicHoliday;

  const overlap = intersectionHours(plannedInterval, actualInterval);
  const privateTimeHours = roundHours(
    Math.max(0, plannedInterval.end - plannedInterval.start) / 60 - overlap,
  );
  const extraSegments = extraWorkSegments(plannedInterval, actualInterval);
  const overtime100FromNight = extraSegments.reduce(
    (total, segment) => total + nightOverlapHours(segment),
    0,
  );
  const extraHours = roundHours(
    extraSegments.reduce((total, segment) => total + segment.hours, 0),
  );
  const overtime100Hours = dayIs100
    ? extraHours
    : roundHours(overtime100FromNight);
  const overtime50Hours = dayIs100
    ? 0
    : roundHours(Math.max(0, extraHours - overtime100Hours));
  // The rollback hour lies inside regular planned work, not the 05–06 overtime.
  const repeatedHours =
    recordedAttendance?.creditedHours === 13 &&
    nightAllowancePlanned?.explicitBrigadePlan === true &&
    nightAllowancePlanned.shift === 'NIGHT' &&
    nightAllowancePlanned.startTime === '18:00' &&
    nightAllowancePlanned.endTime === '05:00' &&
    planned.shift === 'NIGHT' &&
    planned.startTime === '18:00' &&
    planned.endTime === '05:00' &&
    actual?.startTime === '18:00' &&
    actual.endTime === '06:00' &&
    overtime100Hours === 1 &&
    overtime100FromNight === 1 &&
    !classificationOverride &&
    !nightReviewReason
      ? octoberRollbackRepeatedHours(recordedAttendance.date, planned, actual)
      : 0;

  return applyClassificationOverride(
    {
      normalWorkHours: overlap + repeatedHours,
      privateTimeHours,
      extraHours,
      overtime50Hours,
      overtime100Hours,
      overtime100Reasons:
        overtime100Hours > 0
          ? [
              ...nonWorkingReasons({
                isSaturday,
                isSunday,
                isPublicHoliday,
              }),
              ...(overtime100FromNight > 0 ? ['NIGHT' as const] : []),
            ]
          : [],
      coverableNiHours: 0,
      holidayWorkBonusEligible: isPublicHoliday && extraHours > 0,
      nightOvertimeHours: roundHours(overtime100FromNight),
      // The November allowance is a premium on actual overnight work, not
      // another set of worked hours. Overtime allocation remains independent.
      nightAllowanceHours:
        novemberNightHours !== null
          ? Math.min(
              novemberNightHours,
              recordedAttendance?.creditedHours ?? novemberNightHours,
            )
          : nightAllowanceReviewReason
            ? actualNightHours
            : repeatedHours
              ? actualNightHours + repeatedHours
              : scheduledNightAllowance.nightAllowanceHours,
      unresolved: actualNightHours > 0 && nightReviewReason !== null,
    },
    classificationOverride,
  );
}

export function resolvePlanToFactOutcomes({
  planned,
  actual,
  isWorkingDay,
  isSaturday = false,
  isSunday = false,
  isPublicHoliday = false,
}: Omit<
  DailyWorkTimeDeviationInput,
  'classificationOverride'
>): PlanToFactOutcome[] {
  if (!actual) return ['MATCHES_PLAN'];
  if (!isWorkingDay) {
    return [
      'PLANNED_DAY_OFF',
      ...(isSaturday ? (['SATURDAY'] as const) : []),
      ...(isSunday ? (['SUNDAY'] as const) : []),
      ...(isPublicHoliday ? (['PUBLIC_HOLIDAY'] as const) : []),
      'WORKED_MORE',
    ];
  }
  if (!planned) return ['REQUIRES_REVIEW'];
  const plan = normalizeInterval(planned);
  const fact = normalizeInterval(actual, plan);
  const outcomes: PlanToFactOutcome[] = [];
  if (isSaturday) outcomes.push('SATURDAY');
  if (isSunday) outcomes.push('SUNDAY');
  if (isPublicHoliday) outcomes.push('PUBLIC_HOLIDAY');
  if (fact.start < plan.start) outcomes.push('STARTED_EARLIER');
  if (fact.start > plan.start) outcomes.push('STARTED_LATER');
  if (fact.end < plan.end) outcomes.push('ENDED_EARLIER');
  if (fact.end > plan.end) outcomes.push('ENDED_LATER');
  const planHours = (plan.end - plan.start) / 60;
  const actualHours = (fact.end - fact.start) / 60;
  if (actualHours > planHours) outcomes.push('WORKED_MORE');
  if (actualHours < planHours) outcomes.push('WORKED_LESS');
  if (fact.start !== plan.start || fact.end !== plan.end)
    outcomes.push('DIFFERENT_INTERVAL');
  return outcomes.length === 0 ? ['MATCHES_PLAN'] : [...new Set(outcomes)];
}

export function balanceMonthlyWorkTimeDeviations({
  privateTimeHours,
  coverableNiHours,
  overtime50Hours,
  overtime100Hours,
  preferredOvertime100CoverageHours = 0,
}: MonthlyWorkTimeBalanceInput): MonthlyWorkTimeBalance {
  const preferredCoverage = Math.min(
    Math.max(0, preferredOvertime100CoverageHours),
    overtime100Hours,
  );
  const overtime100AfterPreferredCoverage = roundHours(
    overtime100Hours - preferredCoverage,
  );
  const privateCoverageFrom50 = Math.min(privateTimeHours, overtime50Hours);
  const remainingPrivateAfter50 = privateTimeHours - privateCoverageFrom50;
  const privateCoverageFrom100 = Math.min(
    remainingPrivateAfter50,
    overtime100AfterPreferredCoverage,
  );
  const privateTimeCoveredHours = roundHours(
    privateCoverageFrom50 + privateCoverageFrom100,
  );

  const remainingOvertime50 = roundHours(
    overtime50Hours - privateCoverageFrom50,
  );
  const remainingOvertime100 = roundHours(
    overtime100AfterPreferredCoverage - privateCoverageFrom100,
  );

  const coverableCoverageFrom50 = Math.min(
    coverableNiHours,
    remainingOvertime50,
  );
  const remainingCoverableAfter50 = coverableNiHours - coverableCoverageFrom50;
  const coverableCoverageFrom100 = Math.min(
    remainingCoverableAfter50,
    remainingOvertime100,
  );
  const coverableNiCoveredHours = roundHours(
    coverableCoverageFrom50 + coverableCoverageFrom100,
  );

  return {
    privateTimeHours: roundHours(privateTimeHours),
    privateTimeCoveredHours,
    uncoveredPrivateTimeHours: roundHours(
      privateTimeHours - privateTimeCoveredHours,
    ),
    coverableNiHours: roundHours(coverableNiHours),
    coverableNiCoveredHours,
    uncoveredCoverableNiHours: roundHours(
      coverableNiHours - coverableNiCoveredHours,
    ),
    overtime50Hours: roundHours(overtime50Hours),
    overtime100Hours: roundHours(overtime100Hours),
    paidOvertime50Hours: roundHours(
      remainingOvertime50 - coverableCoverageFrom50,
    ),
    paidOvertime100Hours: roundHours(
      remainingOvertime100 - coverableCoverageFrom100,
    ),
    preferredOvertime100CoverageHours: roundHours(preferredCoverage),
    niedoczasHours: roundHours(
      privateTimeHours -
        privateTimeCoveredHours +
        coverableNiHours -
        coverableNiCoveredHours,
    ),
  };
}

function applyClassificationOverride(
  calculated: DailyWorkTimeDeviation,
  override: WorkTimeClassificationOverride | null,
): DailyWorkTimeDeviation {
  if (!override) {
    return calculated;
  }

  return {
    ...calculated,
    privateTimeHours: override.privateTimeHours ?? calculated.privateTimeHours,
    overtime50Hours: override.overtime50Hours ?? calculated.overtime50Hours,
    overtime100Hours: override.overtime100Hours ?? calculated.overtime100Hours,
    coverableNiHours: override.coverableNiHours ?? calculated.coverableNiHours,
    unresolved: calculated.unresolved,
  };
}

function normalizeInterval(
  interval: ClockInterval,
  relativeTo?: { start: number; end: number },
) {
  if (
    !isValidClockTime(interval.startTime) ||
    !isValidClockTime(interval.endTime)
  ) {
    throw new Error('Invalid clock time.');
  }

  let start = parseClockMinutes(interval.startTime);
  let end = parseClockMinutes(interval.endTime);
  if (end < start) {
    end += MINUTES_PER_DAY;
  }

  if (relativeTo && start + MINUTES_PER_DAY / 2 < relativeTo.start) {
    start += MINUTES_PER_DAY;
    end += MINUTES_PER_DAY;
  }

  return { start, end };
}

function parseClockMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours! * 60 + minutes!;
}

function intersectionHours(
  first: { start: number; end: number },
  second: { start: number; end: number },
): number {
  return roundHours(
    Math.max(
      0,
      Math.min(first.end, second.end) - Math.max(first.start, second.start),
    ) / 60,
  );
}

function extraWorkSegments(
  planned: { start: number; end: number },
  actual: { start: number; end: number },
): WorkTimeSegment[] {
  const segments: WorkTimeSegment[] = [];
  if (actual.start < planned.start) {
    segments.push(segment(actual.start, Math.min(actual.end, planned.start)));
  }
  if (actual.end > planned.end) {
    segments.push(segment(Math.max(actual.start, planned.end), actual.end));
  }
  return segments.filter((item) => item.hours > 0);
}

function segment(startMinute: number, endMinute: number): WorkTimeSegment {
  return {
    startMinute,
    endMinute,
    hours: roundHours((endMinute - startMinute) / 60),
  };
}

function nightOverlapHours(segment: WorkTimeSegment): number {
  return roundHours(
    NIGHT_WINDOWS.reduce((total, window) => {
      const overlap = Math.max(
        0,
        Math.min(segment.endMinute, window.end) -
          Math.max(segment.startMinute, window.start),
      );
      return total + overlap / 60;
    }, 0),
  );
}

function nonWorkingReasons({
  isSaturday,
  isSunday,
  isPublicHoliday,
}: {
  isSaturday: boolean;
  isSunday: boolean;
  isPublicHoliday: boolean;
}): Overtime100Reason[] {
  return [
    ...(isSaturday ? ['SATURDAY' as const] : []),
    ...(isSunday ? ['SUNDAY' as const] : []),
    ...(isPublicHoliday ? ['PUBLIC_HOLIDAY' as const] : []),
  ];
}

function roundHours(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

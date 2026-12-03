import type {
  Absence,
  Employee,
  IsoDate,
  MonthId,
} from '../../types/firestore';
import {
  resolveEmploymentCoveredAbsence,
  type GoverningAbsenceResolution,
} from '../absences';

const tetaNumberForCorrection = 'WT-07832532';
const correctionDate = '2026-11-05';

/**
 * Coordinator-approved one-day payroll allocation. The imported L4 period
 * remains intact; only the hourly allocation of November 5 is replaced.
 */
export function resolveNovemberSmuszCorrection(
  tetaNumber: string | null | undefined,
  date: IsoDate,
  absence: GoverningAbsenceResolution,
) {
  if (
    tetaNumber !== tetaNumberForCorrection ||
    date !== correctionDate ||
    absence.kind !== 'governed' ||
    absence.code !== 'L4' ||
    absence.confirmation !== 'confirmed' ||
    absence.records.length !== 1
  ) {
    return null;
  }
  const [record] = absence.records;
  if (record?.startDate !== date || record.endDate !== '2026-11-06') {
    return null;
  }
  return { date, l4Id: record.id, workedHours: 5.5, niHours: 2.5 };
}

export function resolveNovemberSmuszMonthlyCorrection(
  monthId: MonthId,
  employee: Employee,
  absences: readonly Absence[],
) {
  if (
    monthId !== '2026-11' ||
    employee.tetaNumber !== tetaNumberForCorrection
  ) {
    return null;
  }
  return resolveNovemberSmuszCorrection(
    employee.tetaNumber,
    correctionDate,
    resolveEmploymentCoveredAbsence(employee, absences, correctionDate),
  );
}

export function novemberSmuszCalendarLabel(
  correction: NonNullable<ReturnType<typeof resolveNovemberSmuszCorrection>>,
) {
  return `${correction.workedHours.toLocaleString('pl-PL')} h + NI ${correction.niHours.toLocaleString('pl-PL')} h`;
}
